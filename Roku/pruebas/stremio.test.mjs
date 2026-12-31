import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { runBrightScript } from "./runtime.mjs";

const literal = s => '"' + s.replaceAll('"', '""') + '"';
test("BrightScript client requests and envelopes against the local Stremio mock", { timeout: 120000 }, async () => {
  const server = spawn("python", ["-B", fileURLToPath(new URL("../../Pruebas/servidor.py", import.meta.url)), "--port", "0"],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  try {
    const port = await new Promise((resolve, reject) => {
      let out = "";
      server.stdout.on("data", b => { out += b; const m = out.match(/READY (\d+)/); if (m) resolve(+m[1]); });
      server.once("error", reject);
      server.once("exit", code => reject(new Error("Mock server exited " + code)));
    });
    const origin = "http://127.0.0.1:" + port;
    function native(call, response) {
      const transport = `function red(url as string, o = {} as object) as object
        print "TEST:REQ"; formatJson({url:url, opts:o})
        return {codigo:200, texto:${literal(JSON.stringify(response))}}
      end function`;
      const lines = runBrightScript(`sub Main()
        r = ${call}
        print "TEST:RES"; formatJson(r)
      end sub`, ["stremio"], { transport });
      return Object.fromEntries(lines.map(l => [l.slice(0, 3), JSON.parse(l.slice(3))]));
    }
    async function request(method, body, link = false, code = "") {
      const base = origin + (link ? "/link/api/v2/" : "/api/");
      const call = link ? `stLinkAt(${literal(base)}, ${literal(method)}, ${literal(code)})`
        : `stApiAt(${literal(base)}, ${literal(method)}, parseJson(${literal(JSON.stringify(body))}))`;
      const req = native(call, { result: true }).REQ;
      const res = await fetch(req.url, req.opts.metodo === "POST" ? {
        method: "POST", headers: req.opts.cabeceras, body: req.opts.cuerpo
      } : {});
      const data = await res.json();
      const decoded = native(call, data).RES;
      assert.equal(decoded.ok, !data.error);
      return decoded.result;
    }
    const login = await request("login", { type: "Login", email: "test@stremio.local", password: "test-password" });
    const authKey = login.authKey;
    assert.equal((await request("getUser", { type: "GetUser", authKey })).email, "test@stremio.local");
    assert.ok((await request("addonCollectionGet", { type: "AddonCollectionGet", authKey, update: false })).addons.length);
    const item = { _id: "tt1", type: "movie", _mtime: "2026-01-01T00:00:00Z", state: { timeOffset: 12345 }, extra: 42 };
    await request("datastorePut", { authKey, collection: "libraryItem", changes: [item] });
    assert.equal((await request("datastoreMeta", { authKey, collection: "libraryItem" }))[0][0], "tt1");
    assert.deepEqual((await request("datastoreGet", { authKey, collection: "libraryItem", ids: ["tt1"], all: false }))[0], item);
    const other = (await request("login", { type: "Login", email: "other@stremio.local", password: "test-password" })).authKey;
    assert.deepEqual(await request("datastoreGet", { authKey: other, collection: "libraryItem", ids: ["tt1"], all: false }), []);
    const link = await request("create", {}, true);
    assert.deepEqual(await request("read", {}, true, link.code), {});
    await fetch(origin + "/api/approve", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: link.code, email: "test@stremio.local" }) });
    assert.ok((await request("read", {}, true, link.code)).authKey);
    await request("logout", { type: "Logout", authKey });
    await request("getUser", { type: "GetUser", authKey });
  } finally {
    server.kill();
    if (server.exitCode === null) await once(server, "exit").catch(() => {});
  }
});
