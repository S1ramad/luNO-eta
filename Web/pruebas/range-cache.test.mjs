import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { RangeCache } from "../range-cache.mjs";
import { createRelay } from "../relay.mjs";

test("sliding cache hits, bounds memory and invalidates on seek", async () => {
  const cache = new RangeCache({ block: 4, ahead: 16, max: 16, loads: 2 });
  let calls = 0;
  const s = cache.open(async (a, z, signal) => {
    assert.equal(signal.aborted, false); calls++;
    return { data: Buffer.alloc(z - a + 1, a), total: 200 };
  });
  const old = cache.begin(s, 0);
  await cache.get(s, 0); cache.advance(s, 4); cache.warm(s, 1);
  while (s.warming) await turn();
  assert.equal(cache.aheadBytes(s), 16); assert.ok(cache.bytes <= 16);
  const before = calls; await cache.get(s, 2); assert.equal(calls, before);
  const fresh = cache.begin(s, 100); assert.equal(old.aborted, true); assert.equal(fresh.aborted, false);
  assert.equal(cache.bytes, 0); await cache.get(s, 25); assert.equal(calls, before + 1);
  cache.close(s); assert.equal(cache.bytes, 0);
});
test("cancelled in-flight reads cannot repopulate the cache", async () => {
  const cache = new RangeCache({ block: 4, max: 16 }); let finish;
  const s = cache.open(() => new Promise(r => { finish = r; }));
  const pending = cache.get(s, 0); cache.close(s);
  finish({ data: Buffer.alloc(4), total: 20 });
  await assert.rejects(pending); assert.equal(cache.bytes, 0);
});
test("relay serves overlapping ranges from bounded blocks", async t => {
  const bytes = Buffer.alloc(200000, 42); let calls = 0;
  const cache = new RangeCache({ block: 65536, ahead: 65536, max: 131072 });
  const relay = createRelay({ cache, validate: async url => ({ url: new URL(url) }),
    request: async (_target, _method, range) => {
      calls++; const [, a, z] = /bytes=(\d+)-(\d+)/.exec(range);
      const start = +a, end = Math.min(+z, bytes.length - 1);
      return Object.assign(Readable.from([bytes.subarray(start, end + 1)]), {
        statusCode: 206, headers: { "content-range": `bytes ${start}-${end}/${bytes.length}` }
      });
    } });
  const server = createServer((req, res) => relay(req, res, new URL(req.url, "http://localhost")));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = "http://127.0.0.1:" + server.address().port;
  const reg = await fetch(base + "/__stream", { method: "POST", headers: { origin: base, "content-type": "application/json" },
    body: JSON.stringify({ url: "https://example.test/file" }) });
  const { url } = await reg.json();
  const r = await fetch(base + url, { headers: { range: "bytes=0-99999" } });
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 100000);
  const count = calls;
  const again = await fetch(base + url, { headers: { range: "bytes=100-90000" } });
  assert.equal((await again.arrayBuffer()).byteLength, 89901); assert.equal(calls, count);
  assert.ok(cache.bytes <= cache.max);
});
