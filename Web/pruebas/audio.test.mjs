import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { audioRoute, Mp4Film } from "../ui/mkv.js";
import { createRelay, publicTarget } from "../relay.mjs";

const file = p => fileURLToPath(new URL(p, import.meta.url));
test("WASM assets are valid, standalone modules and audio decoders open", async () => {
  for (const name of ["sonido", "cuadro"]) {
    const bytes = readFileSync(file("../app/" + name + ".wasm"));
    assert.doesNotThrow(() => new WebAssembly.Module(bytes));
    assert.equal(WebAssembly.Module.imports(new WebAssembly.Module(bytes)).some(x => x.kind === "memory"), false);
  }
  const code = readFileSync(file("../app/sonido.js"), "utf8");
  const mod = { exports: {} }, require = createRequire(import.meta.url);
  new Function("module", "exports", "require", "__dirname", code)(mod, mod.exports, require, file("../app"));
  const wasm = await mod.exports({ locateFile: () => file("../app/sonido.wasm") });
  for (let kind = 0; kind < 5; kind++) {
    const decoder = wasm._abre(kind); assert.ok(decoder, "decoder " + kind); wasm._cierra(decoder);
  }
});

test("audio selection converts surround codecs and preserves supported AAC", () => {
  const yes = () => true, no = () => false;
  for (const codec of ["A_AC3", "A_EAC3", "A_DTS", "A_TRUEHD", "A_MLP"]) {
    assert.equal(audioRoute({ codec }, yes), "wasm");
    assert.equal(audioRoute({ codec }, no), null);
  }
  assert.equal(audioRoute({ codec: "A_AAC", setup: new Uint8Array([0x12, 0x10]) }, yes), "native");
  assert.equal(audioRoute({ codec: "A_AAC", setup: new Uint8Array(), squeezed: true }, yes), null);
});

test("non-fragmented MP4 with Dolby sample entry selects conversion", async () => {
  const bytes = readFileSync(file("../../Pruebas/prueba.mp4"));
  const at = bytes.indexOf("mp4a"); assert.ok(at > 0); bytes.write("ac-3", at);
  const source = { size: bytes.length, read: async (p, n) => new Uint8Array(bytes.subarray(p, p + n)) };
  const film = await Mp4Film.open(source, new Uint8Array(bytes.subarray(0, 393216)), () => true);
  assert.equal(film.container, "MP4"); assert.equal(film.sounds[0].codec, "A_AC3");
  assert.ok(film.pieces.length > 1); assert.ok(film.video.mime.startsWith("video/mp4"));
});

const dns = async host => [{ address: host === "private.test" ? "127.0.0.1" : "93.184.216.34", family: 4 }];
const validate = url => publicTarget(url, dns);
test("relay rejects private targets, unsafe schemes and mixed DNS answers", async () => {
  for (const url of ["http://example.test/a", "https://127.0.0.1/", "https://169.254.169.254/",
    "https://private.test/", "https://[::1]/", "https://example.test:444/", "https://a:b@example.test/"])
    await assert.rejects(validate(url));
  await assert.rejects(publicTarget("https://mixed.test/", async () => [
    { address: "93.184.216.34" }, { address: "10.0.0.1" }]));
});

test("loopback relay forwards ranges across redirects and rejects private redirects", async t => {
  const requests = [];
  const response = (statusCode, headers, data = "") => Object.assign(Readable.from([data]), { statusCode, headers });
  const relay = createRelay({ validate, request: async (target, method, range) => {
    requests.push([target.url.hostname, method, range]);
    if (target.url.hostname === "redirect.test") return response(307, { location: "https://cdn.test/file" });
    if (target.url.hostname === "bad.test") return response(302, { location: "https://private.test/file" });
    return response(206, { "content-range": "bytes 2-4/10", "content-length": "3" }, "abc");
  } });
  const server = createServer((req, res) => relay(req, res, new URL(req.url, "http://localhost")));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = "http://127.0.0.1:" + server.address().port;
  const register = url => fetch(base + "/__stream", { method: "POST",
    headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ url }) });
  assert.equal((await fetch(base + "/__stream", { method: "POST", body: "{}" })).status, 403);
  const { url } = await (await register("https://redirect.test/file")).json();
  const r = await fetch(base + url, { headers: { range: "bytes=2-4" } });
  assert.equal(r.status, 206); assert.equal(r.headers.get("content-range"), "bytes 2-4/10");
  assert.equal(await r.text(), "abc"); assert.deepEqual(requests.map(x => x[0]), ["redirect.test", "cdn.test"]);
  assert.ok(requests.every(x => x[2] === "bytes=2-4"));
  const bad = await (await register("https://bad.test/file")).json();
  assert.equal((await fetch(base + bad.url)).status, 502);
  assert.equal((await fetch(base + url, { headers: { range: "bytes=1-2,4-5" } })).status, 416);
});
