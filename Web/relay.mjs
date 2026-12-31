// Preview-only range relay. URLs can contain private addon credentials.
import https from "node:https";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { randomBytes } from "node:crypto";

const denied = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
]) denied.addSubnet(ip, bits, "ipv4");

export async function publicTarget(value, resolveHost = lookup) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port && url.port !== "443" ||
      url.username || url.password || url.hash || url.hostname.includes(":"))
    throw new Error("Invalid stream address");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: 4 }] : await resolveHost(host, { all: true, family: 4 });
  if (!addresses.length || addresses.some(a => isIP(a.address) !== 4 || denied.check(a.address, "ipv4")))
    throw new Error("Private stream address");
  return { url, address: addresses[0].address };
}

function upstream(target, method, range) {
  return new Promise((resolve, reject) => {
    const { url, address } = target;
    const req = https.request(url, {
      method, agent: false, family: 4,
      lookup: (_host, _options, cb) => cb(null, address, 4),
      headers: { ...(range ? { Range: range } : {}), "Accept-Encoding": "identity" }
    }, resolve);
    req.setTimeout(30000, () => req.destroy(new Error("Stream timeout")));
    req.on("error", reject);
    req.end();
  });
}

export function createRelay({ validate = publicTarget, request = upstream } = {}) {
  const entries = new Map();
  const ttl = 2 * 60 * 60 * 1000;
  const fail = (res, status = 502) => {
    if (!res.headersSent) res.writeHead(status, { "Cache-Control": "no-store" });
    res.end();
  };
  return async function relay(req, res, url) {
    if (url.pathname === "/__stream") {
      if (req.method !== "POST" || req.headers.origin !== "http://" + req.headers.host ||
          !req.headers["content-type"]?.startsWith("application/json")) { fail(res, 403); return; }
      try {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8192) { fail(res, 413); return; }
        }
        const value = JSON.parse(body).url;
        await validate(value);
        const now = Date.now();
        for (const [key, entry] of entries) if (now - entry.at > ttl) entries.delete(key);
        if (entries.size >= 128) entries.delete(entries.keys().next().value);
        const id = randomBytes(24).toString("hex");
        entries.set(id, { url: value, at: now });
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ url: "/__stream/" + id }));
      } catch { fail(res, 400); }
      return;
    }
    const id = /^\/__stream\/([a-f0-9]{48})$/.exec(url.pathname)?.[1];
    const entry = entries.get(id);
    if (!entry || Date.now() - entry.at > ttl) { fail(res, 404); return; }
    if (!["GET", "HEAD"].includes(req.method)) { fail(res, 405); return; }
    const range = req.headers.range;
    if (range && !/^bytes=\d+-\d*$/.test(range)) { fail(res, 416); return; }
    entry.at = Date.now();
    try {
      let address = entry.url, response;
      for (let i = 0; i <= 5; i++) {
        const target = await validate(address);
        response = await request(target, req.method, range);
        if (![301, 302, 303, 307, 308].includes(response.statusCode)) break;
        const location = response.headers.location;
        response.destroy();
        if (!location || i === 5) throw new Error("Redirect limit");
        address = new URL(location, target.url).href;
      }
      const status = response.statusCode;
      if (range && status === 200) { response.destroy(); fail(res, 502); return; }
      if (![200, 206, 416].includes(status)) { response.destroy(); fail(res); return; }
      const headers = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "http://" + req.headers.host,
        "Cross-Origin-Resource-Policy": "same-origin", "Content-Type": "application/octet-stream" };
      for (const name of ["content-type", "content-length", "content-range", "accept-ranges"])
        if (response.headers[name]) headers[name] = response.headers[name];
      res.writeHead(status, headers);
      res.on("close", () => response.destroy());
      response.on("error", () => res.destroy());
      response.pipe(res);
    } catch { fail(res); }
  };
}
