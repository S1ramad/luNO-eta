import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { StremioAPI, StremioError, cloneLibraryItem } from "../src/stremio.js";

let server, base, api;
const root = fileURLToPath(new URL("../../", import.meta.url));
const control = async (method, body = {}) => {
  const r = await fetch(base + "/prueba/stremio/" + method, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: r.status, ...await r.json() };
};
before(async () => {
  server = spawn(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
    ["-B", "Pruebas/servidor.py", "--port", "0"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  server.stderr.on("data", d => { stderr += d; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Mock server startup timed out: " + stderr)), 10000);
    const lines = createInterface({ input: server.stdout });
    const fail = e => { clearTimeout(timer); reject(e); };
    server.once("error", fail);
    server.once("exit", code => fail(new Error("Mock exited " + code + ": " + stderr)));
    lines.on("line", line => {
      const match = /^READY (\d+)$/.exec(line);
      if (match) { clearTimeout(timer); base = "http://127.0.0.1:" + match[1]; resolve(); }
    });
  });
  api = new StremioAPI({ apiBase: base + "/api/", linkBase: base + "/link/api/v2/" });
});
after(async () => {
  if (server && server.exitCode === null) {
    const done = once(server, "exit"); server.kill(); await done;
  }
});
const login = (email = "test@stremio.local") => api.login(email, "test-password");
const item = {
  _id: "tt1234567", type: "series", name: "Example", poster: "https://example.com/p.jpg",
  _ctime: "2026-01-01T00:00:00.000Z", _mtime: "2026-02-01T00:00:00.000Z",
  removed: true, temp: true,
  state: { video_id: "tt1234567:2:5", timeOffset: 1234567, duration: 2800000,
    watched: "opaque", noNotif: true, futureState: { values: [1, 2] } },
  behaviorHints: { future: true }, futureTopLevel: { nested: ["keep"] },
};

test("login, getUser, logout and invalid credentials", async () => {
  await control("reset");
  await assert.rejects(api.login("test@stremio.local", "wrong"), e => e instanceof StremioError && e.kind === "api");
  const s = await login();
  assert.equal((await api.getUser(s.authKey)).email, "test@stremio.local");
  assert.deepEqual(await api.logout(s.authKey), { success: true });
  await assert.rejects(api.getUser(s.authKey), e => e.kind === "api");
});

test("link creation and approval return a usable session", async () => {
  await control("reset");
  const link = await api.startLink();
  assert.equal(new URL(link.link).origin, base);
  assert.equal(await api.claimLink(link.code), null);
  assert.equal((await control("approve", { code: link.code, email: "test@stremio.local" })).status, 200);
  const key = await api.claimLink(link.code);
  assert.equal((await api.getUser(key)).email, "test@stremio.local");
});

test("datastore round trip preserves unknown fields and isolates accounts", async () => {
  await control("reset");
  const a = await login(), b = await login("other@stremio.local");
  assert.deepEqual(await api.datastoreMeta(a.authKey), []);
  await api.datastorePut(a.authKey, [item]);
  assert.deepEqual(await api.datastoreGet(a.authKey, [], true), [item]);
  assert.deepEqual(await api.datastoreGet(a.authKey, ["tt1234567"], false), [item]);
  assert.deepEqual(await api.datastoreGet(a.authKey, ["missing"], false), []);
  assert.deepEqual(await api.datastoreMeta(a.authKey), [[item._id, Date.parse(item._mtime)]]);
  assert.deepEqual(await api.datastoreGet(b.authKey, [], true), []);
  const copy = cloneLibraryItem(item);
  copy.state.timeOffset = 1234999; copy._mtime = "2026-02-02T00:00:00.000Z";
  copy.state.futureState.values.push(3);
  assert.deepEqual(item.state.futureState.values, [1, 2]);
  await api.datastorePut(a.authKey, [copy]);
  assert.deepEqual(await api.datastoreGet(a.authKey, [item._id]), [copy]);
  assert.equal((await api.datastoreMeta(a.authKey))[0][1], Date.parse(copy._mtime));
});

test("injected API failures leave stored items unchanged and can be retried", async () => {
  await control("reset");
  const s = await login();
  await control("seed", { email: "test@stremio.local", items: [item] });
  await control("fail", { method: "datastorePut", count: 1, message: "Temporary failure" });
  await assert.rejects(api.datastorePut(s.authKey, [{ ...item, name: "Changed" }]),
    e => e.kind === "api" && e.code === 42);
  assert.deepEqual(await api.datastoreGet(s.authKey, [], true), [item]);
  await api.datastorePut(s.authKey, [{ ...item, name: "Changed" }]);
  assert.equal((await api.datastoreGet(s.authKey, [], true))[0].name, "Changed");
  await control("fail", { method: "datastoreMeta", count: 1, status: 503 });
  await assert.rejects(api.datastoreMeta(s.authKey), e => e.status === 503);
  assert.equal((await api.datastoreMeta(s.authKey)).length, 1);
});

test("existing local stream and account endpoints still respond", async () => {
  const streams = await fetch(base + "/stream/movie/tt123.json");
  assert.equal(streams.status, 200);
  assert.equal((await streams.json()).streams.length, 4);
  const settings = await fetch(base + "/auth/v1/settings", { headers: { apikey: "test" } });
  assert.equal((await settings.json()).external.email, true);
});

test("transport and malformed envelope errors are distinguished", async () => {
  const offline = new StremioAPI({ fetch: async () => { throw new Error("network"); } });
  await assert.rejects(offline.getUser("secret"), e => e.kind === "offline" && !e.message.includes("secret"));
  const bad = new StremioAPI({ fetch: async () => new Response('{"unexpected":true}') });
  await assert.rejects(bad.getUser("secret"), e => e.kind === "data");
  const unavailable = new StremioAPI({ fetch: async () => new Response("Unavailable", { status: 503 }) });
  await assert.rejects(unavailable.getUser("secret"), e => e.kind === "http" && e.status === 503);
  const wrongOrigin = new StremioAPI({ fetch: async () => Response.json({ result: {
    code: "abc", link: "https://untrusted.example/approve",
  } }) });
  await assert.rejects(wrongOrigin.startLink(), e => e.kind === "data");
});
