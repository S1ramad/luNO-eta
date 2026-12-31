// Preview-only range relay. URLs can contain private addon credentials.
import https from "node:https";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { RangeCache } from "./range-cache.mjs";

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

export function upstream(target, method, range, signal) {
  return new Promise((resolve, reject) => {
    const { url, address } = target;
    const req = https.request(url, {
      method, agent: false, family: 4, signal,
      lookup: (_host, _options, cb) => cb(null, address, 4),
      headers: { ...(range ? { Range: range } : {}), "Accept-Encoding": "identity" }
    }, resolve);
    req.setTimeout(30000, () => req.destroy(new Error("Stream timeout")));
    req.on("error", reject);
    req.end();
  });
}

const cacheMiB = (name, fallback) => {
  const n = Number(process.env[name]);
  return (Number.isFinite(n) && n > 0 ? Math.max(16, Math.min(384, n)) : fallback) * 1024 * 1024;
};
export function createRelay({ validate = publicTarget, request = upstream, cache = new RangeCache({
  max: cacheMiB("LUNETA_RELAY_CACHE_MB", 384), ahead: cacheMiB("LUNETA_RELAY_AHEAD_MB", 352)
}) } = {}) {
  const entries = new Map();
  let activeRanges = 0;
  const ttl = 2 * 60 * 60 * 1000;
  const fail = (res, status = 502) => {
    if (!res.headersSent) res.writeHead(status, { "Cache-Control": "no-store" });
    res.end();
  };
  async function follow(entry, method, range, signal) {
    let address = entry.finalUrl || entry.url, refreshed = false;
    for (let i = 0; i <= 5; i++) {
      const target = await validate(address);
      const response = await request(target, method, range, signal);
      if ([401, 403, 404].includes(response.statusCode) && address !== entry.url && !refreshed) {
        response.destroy(); entry.finalUrl = null; address = entry.url; refreshed = true; continue;
      }
      if (![301, 302, 303, 307, 308].includes(response.statusCode)) {
        entry.finalUrl = address; return response;
      }
      const location = response.headers.location; response.destroy();
      if (!location || i === 5) throw new Error("Redirect limit");
      address = new URL(location, target.url).href;
    }
  }
  async function block(entry, start, end, signal) {
    const response = await follow(entry, "GET", `bytes=${start}-${end}`, signal);
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers["content-range"] || "");
    if (response.statusCode === 416) {
      const error = new Error("Range outside stream");
      error.total = Number(/\/(\d+)$/.exec(response.headers["content-range"] || "")?.[1]); response.destroy(); throw error;
    }
    if (response.statusCode !== 206 || !match || Number(match[1]) !== start || Number(match[2]) > end) {
      response.destroy(); throw new Error("Invalid upstream range");
    }
    const expected = Number(match[2]) - start + 1, total = Number(match[3]);
    if (expected < 1 || expected > cache.block || Number(match[2]) !== Math.min(end, total - 1)) {
      response.destroy(); throw new Error("Invalid upstream range size");
    }
    const chunks = []; let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > expected) { response.destroy(); throw new Error("Oversized upstream range"); }
      chunks.push(chunk);
    }
    if (size !== expected) throw new Error("Incomplete upstream range");
    entry.type = response.headers["content-type"] || "application/octet-stream";
    return { data: Buffer.concat(chunks, size), total };
  }
  async function cachedRange(entry, req, res, range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    const start = Number(match[1]), requestedEnd = match[2] ? Number(match[2]) : Infinity;
    if (!Number.isSafeInteger(start) || requestedEnd < start ||
        requestedEnd !== Infinity && !Number.isSafeInteger(requestedEnd)) { fail(res, 416); return; }
    const s = entry.session, signal = cache.begin(s, start), local = new AbortController();
    const stop = () => { local.abort(); if (!res.writableEnded && !signal.aborted) cache.close(s); };
    res.on("close", stop);
    const combined = AbortSignal.any([signal, local.signal]);
    try {
      let index = Math.floor(start / cache.block), data = await cache.get(s, index);
      const total = s.total;
      if (start >= total) { res.writeHead(416, { "Content-Range": "bytes */" + total }).end(); return; }
      const end = Math.min(requestedEnd, total - 1);
      res.writeHead(206, { "Content-Type": entry.type || "application/octet-stream",
        "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes", "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" });
      if (s.requests > 1 || end - start >= 1024 * 1024) cache.warm(s, index + 1);
      for (let pos = start; pos <= end;) {
        if (combined.aborted) throw combined.reason;
        const offset = pos - index * cache.block, n = Math.min(data.length - offset, end - pos + 1);
        if (n <= 0) throw new Error("Incomplete cached range");
        const ok = res.write(data.subarray(offset, offset + n)); pos += n; cache.advance(s, pos);
        if (!ok) await once(res, "drain", { signal: combined });
        if (pos <= end) { index++; data = await cache.get(s, index); }
      }
      res.end();
    } catch (e) {
      if (!res.headersSent && Number.isSafeInteger(e.total)) res.writeHead(416, { "Content-Range": "bytes */" + e.total }).end();
      else if (!res.headersSent) fail(res);
      else res.destroy();
    }
  }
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
        for (const [key, entry] of entries) if (now - entry.at > ttl) { cache.close(entry.session); entries.delete(key); }
        if (entries.size >= 128) {
          const key = entries.keys().next().value; cache.close(entries.get(key).session); entries.delete(key);
        }
        const id = randomBytes(24).toString("hex");
        const entry = { url: value, at: now };
        entry.session = cache.open((start, end, signal) => block(entry, start, end, signal));
        entries.set(id, entry);
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ url: "/__stream/" + id }));
      } catch { fail(res, 400); }
      return;
    }
    const id = /^\/__stream\/([a-f0-9]{48})(?:\/stats)?$/.exec(url.pathname)?.[1];
    const entry = entries.get(id);
    if (!entry || Date.now() - entry.at > ttl) { fail(res, 404); return; }
    if (!["GET", "HEAD"].includes(req.method)) { fail(res, 405); return; }
    if (url.pathname.endsWith("/stats")) {
      const bitrate = Number(url.searchParams.get("bitrate"));
      if (bitrate > 0) cache.setBitrate(entry.session, bitrate);
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ aheadBytes: cache.aheadBytes(entry.session), targetBytes: entry.session.target, throughputMbps: entry.session.throughputMbps })); return;
    }
    const range = req.headers.range;
    if (range && !/^bytes=\d+-\d*$/.test(range)) { fail(res, 416); return; }
    entry.at = Date.now();
    const bounds = range && /^bytes=(\d+)-(\d*)$/.exec(range);
    if (req.method === "GET" && bounds && (!bounds[2] || Number(bounds[2]) - Number(bounds[1]) >= 65536)) {
      if (activeRanges >= 8) { fail(res, 503); return; }
      activeRanges++;
      try { await cachedRange(entry, req, res, range); } finally { activeRanges--; }
      return;
    }
    try {
      const response = await follow(entry, req.method, range);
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
