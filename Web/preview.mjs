import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { dirname, extname, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { createRelay } from "./relay.mjs";
import { createCatalogRelay } from "./catalog-relay.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, ".."), out = resolve(here, "salida");
const live = process.argv.includes("--live-stremio"), port = Number(process.env.PORT || 7020);
const relay = createRelay();
const catalogRelay = createCatalogRelay();
const build = spawnSync(process.execPath, [resolve(here, "armar.mjs")], { cwd: here, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status || 1);
const child = spawn(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
  ["-B", resolve(root, "Pruebas/servidor.py"), "--port", "0", "--preview"], { stdio: ["ignore", "pipe", "inherit"] });
let mockPort, server, stopping = false;
const stop = () => { stopping = true; server?.close(); child.kill(); };
if (process.env.LUNETA_PREVIEW_TEST === "1") {
  process.stdin.resume();
  process.stdin.on("end", () => { stop(); process.exit(0); });
}
process.on("SIGINT", () => { stop(); process.exit(); });
process.on("SIGTERM", () => { stop(); process.exit(); });
process.on("exit", () => child.kill());
child.on("error", e => { console.error(e.message); process.exit(1); });
child.on("exit", () => { if (!stopping && server) { console.error("Mock server stopped."); process.exit(1); } });
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm",
  ".png": "image/png", ".ttf": "font/ttf" };
child.stdout.on("data", async data => {
  const m = /READY (\d+)/.exec(String(data)); if (!m || mockPort) return;
  mockPort = Number(m[1]);
  const post = (path, body) => fetch("http://127.0.0.1:" + mockPort + path, { method: "POST",
    headers: { "Content-Type": "application/json", apikey: "local" }, body: JSON.stringify(body) });
  await post("/auth/v1/signup", { email: "kevin@prueba.mx", password: "una-clave-larga",
    code_challenge: "local", code_challenge_method: "s256" });
  await post("/auth/v1/verify", { email: "kevin@prueba.mx", token: "12345678", type: "signup" });
  server = http.createServer((req, res) => {
    const host = req.headers.host;
    if (host !== "127.0.0.1:" + port && host !== "localhost:" + port ||
      req.headers.origin && req.headers.origin !== "http://" + host ||
      req.headers["sec-fetch-site"] === "cross-site") { res.writeHead(403).end(); return; }
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__catalog") { void catalogRelay(req, res); return; }
    if (url.pathname === "/__stream" || url.pathname.startsWith("/__stream/")) {
      void relay(req, res, url); return;
    }
    if (url.pathname.startsWith("/__mock/")) {
      const proxy = http.request({ hostname: "127.0.0.1", port: mockPort, method: req.method,
        path: req.url.slice("/__mock".length), headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      proxy.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); }); req.pipe(proxy); return;
    }
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
    if (process.env.LUNETA_PREVIEW_TEST === "1" && url.pathname === "/__test/decoder-worker.js") {
      res.writeHead(200, { "Content-Type": mime[".js"] }); createReadStream(resolve(here, "pruebas/decoder-worker.js")).pipe(res); return;
    }
    if (url.pathname === "/__config.js") {
      res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
      res.end("window.LUNETA_PREVIEW=" + JSON.stringify({ enabled: true, stremioMock: !live }) + ";"); return;
    }
    let path;
    try { path = resolve(out, "." + decodeURIComponent(url.pathname)); } catch { res.writeHead(400).end(); return; }
    const rel = relative(out, path);
    if (rel.startsWith("..") || isAbsolute(rel)) { res.writeHead(403).end(); return; }
    if (url.pathname === "/") path = resolve(out, "index.html");
    try {
      if (extname(path) === ".html") {
        const html = readFileSync(path, "utf8").replace("<script src=\"luneta.js", "<script src=\"__config.js\"></script><script src=\"luneta.js");
        res.writeHead(200, { "Content-Type": mime[".html"], "Cache-Control": "no-store" }); res.end(html); return;
      }
      if (!statSync(path).isFile()) throw new Error();
      res.writeHead(200, { "Content-Type": mime[extname(path)] || "application/octet-stream" });
      if (req.method === "HEAD") res.end(); else createReadStream(path).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(port, "127.0.0.1", () => console.log("Preview http://127.0.0.1:" + port +
    " — luNO-eta login kevin@prueba.mx / una-clave-larga; Stremio " + (live ? "live" : "test@stremio.local / test-password")));
  server.on("error", e => { console.error(e.message); stop(); process.exit(1); });
});
