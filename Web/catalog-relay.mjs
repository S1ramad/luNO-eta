import { publicTarget, upstream } from "./relay.mjs";

// Preview-only JSON requests. Each redirect is validated and DNS-pinned.
export function createCatalogRelay({ validate = publicTarget, request = upstream } = {}) {
  return async (req, res) => {
    const fail = status => { if (!res.headersSent) res.writeHead(status, { "Cache-Control": "no-store" }); res.end(); };
    if (req.method !== "POST" || req.headers.origin !== "http://" + req.headers.host ||
        !req.headers["content-type"]?.startsWith("application/json")) return fail(403);
    try {
      let body = "";
      for await (const chunk of req) { body += chunk; if (body.length > 8192) return fail(413); }
      let url = new URL(JSON.parse(body).url);
      if (!/\/(?:manifest|catalog\/.+)\.json$/.test(url.pathname)) return fail(400);
      const signal = AbortSignal.timeout(45000);
      for (let i = 0; i <= 5; i++) {
        const target = await validate(url.href), response = await request(target, "GET", null, signal);
        if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
          const location = response.headers.location; response.destroy();
          if (!location || i === 5) return fail(502);
          url = new URL(location, url); continue;
        }
        if (response.statusCode !== 200) { response.destroy(); return fail(502); }
        const chunks = []; let size = 0;
        for await (const chunk of response) {
          size += chunk.length; if (size > 8 * 1024 * 1024) { response.destroy(); return fail(502); }
          chunks.push(chunk);
        }
        const data = Buffer.concat(chunks, size); JSON.parse(data.toString("utf8"));
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(data); return;
      }
      fail(502);
    } catch { fail(502); }
  };
}
