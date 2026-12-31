import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { StremioAPI } from "../src/stremio.js";
import { StremioSync, PlaybackClock, applyOperation } from "../src/stremio-sync.js";
import { WatchedBitfield } from "../src/watched-bitfield.js";

let server, base, api;
before(async () => {
  server = spawn(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
    ["-B", "Pruebas/servidor.py", "--port", "0"], { cwd: fileURLToPath(new URL("../../", import.meta.url)), stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Mock startup timed out")), 10000);
    server.once("error", reject);
    createInterface({ input: server.stdout }).on("line", line => {
      const m = /^READY (\d+)$/.exec(line);
      if (m) { clearTimeout(timer); base = "http://127.0.0.1:" + m[1]; resolve(); }
    });
  });
  api = new StremioAPI({ apiBase: base + "/api/", linkBase: base + "/link/api/v2/" });
});
after(async () => { if (server && server.exitCode === null) { const end = once(server, "exit"); server.kill(); await end; } });
const control = async (method, data = {}) => (await fetch(base + "/prueba/stremio/" + method,
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })).json();
const memory = () => {
  const m = new Map(); return { getItem: k => m.get(k) || null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
};
const vault = () => {
  const m = new Map(); return { get: async k => m.get(k) || null, set: async (k, v) => { if (v) m.set(k, v); else m.delete(k); } };
};
const movie = { id: "tt123", kind: "movie", name: "Movie", poster: null, episodes: [] };
const series = { id: "tt456", kind: "series", name: "Series", episodes: [
  { id: "tt456:1:1", season: 1, number: 1 }, { id: "tt456:1:2", season: 1, number: 2 },
] };
const progress = (title = movie, videoID = title.id) => ({ kind: "progress", title, videoID,
  position: 123.456, duration: 3600, elapsed: 10, delta: 10, finished: false });
async function settle(sync) { await sync.sync(); await sync.sync(); }

test("TV resume pulls and exact millisecond playback pushes without losing unknown fields", async () => {
  await control("reset");
  const s = await api.login("test@stremio.local", "test-password");
  const item = applyOperation(null, { ...progress(), at: Date.now() - 10000 });
  item.state.extra = { preserve: true }; item.future = 42;
  await api.datastorePut(s.authKey, [item]);
  const credentials = vault(), storage = memory();
  await credentials.set("one", { authKey: s.authKey, email: s.user.email, userId: s.user._id });
  const sync = new StremioSync({ api, credentials, storage, locks: null });
  await sync.activate("one"); await settle(sync);
  assert.equal(sync.view().progress.tt123.position, 123.456);
  sync.enqueue({ ...progress(), position: 987.654 }); await settle(sync);
  const [remote] = await api.datastoreGet(s.authKey, [movie.id]);
  assert.equal(remote.state.timeOffset, 987654);
  assert.deepEqual(remote.state.extra, { preserve: true }); assert.equal(remote.future, 42);
});

test("watched and unwatched episodes round trip without changing other bits", async () => {
  await control("reset");
  const s = await api.login("test@stremio.local", "test-password"), credentials = vault();
  await credentials.set("one", { authKey: s.authKey, email: s.user.email, userId: s.user._id });
  const sync = new StremioSync({ api, credentials, storage: memory(), locks: null });
  await sync.activate("one"); await settle(sync);
  sync.mark(series, "tt456:1:1", true); sync.mark(series, "tt456:1:2", true); await settle(sync);
  sync.mark(series, "tt456:1:1", false); await settle(sync);
  const [item] = await api.datastoreGet(s.authKey, [series.id]);
  const bits = WatchedBitfield.parse(item.state.watched, series.episodes.map(e => e.id));
  assert.equal(bits.getVideo("tt456:1:1"), false); assert.equal(bits.getVideo("tt456:1:2"), true);
});

test("offline queue survives restart, rebases on remote changes and isolates profiles", async () => {
  await control("reset");
  const a = await api.login("test@stremio.local", "test-password"), b = await api.login("other@stremio.local", "test-password");
  const credentials = vault(), storage = memory();
  for (const [p, s] of [["one", a], ["two", b]])
    await credentials.set(p, { authKey: s.authKey, email: s.user.email, userId: s.user._id });
  let offline = true;
  const transport = Object.create(api);
  transport.datastoreMeta = (...args) => { if (offline) throw Object.assign(new Error("offline"), { kind: "offline" }); return api.datastoreMeta(...args); };
  const sync = new StremioSync({ api: transport, credentials, storage, locks: null });
  await sync.activate("one"); await settle(sync); sync.enqueue(progress()); await settle(sync);
  assert.equal(sync.view().pending, 1);
  await sync.activate("two"); await settle(sync); assert.equal(sync.view().pending, 0);
  const remote = applyOperation(null, { ...progress(), at: Date.now() + 10000, position: 222 });
  remote.state.extra = "TV"; await api.datastorePut(a.authKey, [remote]);
  offline = false;
  const restarted = new StremioSync({ api: transport, credentials, storage, locks: null });
  await restarted.activate("one"); await settle(restarted);
  assert.equal(restarted.view().pending, 0);
  assert.equal(restarted.view().progress.tt123.position, 222);
  assert.equal((await api.datastoreGet(a.authKey, [movie.id]))[0].state.extra, "TV");
  assert.deepEqual(await api.datastoreGet(b.authKey, [], true), []);
});

test("direct library and addon imports stay isolated from plaintext cache", async () => {
  await control("reset");
  const s = await api.login("test@stremio.local", "test-password"), credentials = vault(), storage = memory();
  await credentials.set("one", { authKey: s.authKey, email: s.user.email, userId: s.user._id });
  const transport = Object.create(api);
  transport.addonCollectionGet = async () => [{ transportUrl: "https://example.org/private-token/manifest.json" }];
  let imported = [];
  const sync = new StremioSync({ api: transport, credentials, storage, locks: null, addonsChanged: urls => { imported = urls; } });
  await sync.activate("one"); await settle(sync);
  assert.equal(imported.length, 1);
  assert.equal((await credentials.get("one")).addons[0], imported[0]);
  sync.setLibrary(movie, true); await settle(sync);
  assert.ok(sync.view().likes[movie.id]);
  assert.ok(!storage.getItem(sync.key("one")).includes("private-token"));
  sync.setLibrary(movie, false); await settle(sync);
  assert.equal(sync.view().likes[movie.id], undefined);
});

test("storage failures are surfaced without claiming a checkpoint was saved", async () => {
  await control("reset");
  const s = await api.login("test@stremio.local", "test-password"), credentials = vault(), storage = memory();
  await credentials.set("one", { authKey: s.authKey, email: s.user.email, userId: s.user._id });
  const sync = new StremioSync({ api, credentials, storage, locks: null });
  await sync.activate("one"); await settle(sync);
  storage.setItem = () => { throw new Error("quota"); };
  assert.equal(sync.enqueue(progress()), false);
  assert.match(sync.view().error, /guardar la biblioteca local/);
  assert.equal(sync.view().pending, 0);
});

test("clock excludes seeks, buffering and pauses", () => {
  const c = new PlaybackClock();
  c.sample(0, true, 0); c.sample(1, true, 1000); c.sample(100, true, 1200);
  c.sample(100, false, 2200); c.sample(100, true, 3000); c.sample(101, true, 4000);
  assert.deepEqual(c.checkpoint(), { elapsed: 2, delta: 2 });
  assert.deepEqual(c.checkpoint(), { elapsed: 2, delta: 0 });
});
