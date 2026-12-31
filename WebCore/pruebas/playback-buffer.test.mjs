import test from "node:test";
import assert from "node:assert/strict";
import { BUFFER, MIB, ByteLedger, aheadSeconds, appendWithRecovery, bufferRanges, evictionPlan, targetSeconds, prefetchRange } from "../src/playback-buffer.js";

test("buffer ranges preserve gaps, clamp to duration and follow seeks", () => {
  const ranges = { length: 3, start: i => [0, 30, 80][i], end: i => [12, 45, 120][i] };
  const result = bufferRanges(ranges, 100);
  assert.deepEqual(result, [[0, 12], [30, 45], [80, 100]]);
  assert.equal(aheadSeconds(result, 5), 7);
  assert.equal(aheadSeconds(result, 35), 10);
  assert.equal(aheadSeconds(result, 20), 0);
  assert.equal(aheadSeconds(result, 90), 10);
  assert.deepEqual(bufferRanges(ranges, Infinity), []);
});
test("byte limits and eviction preserve a rewind window and recover quota", async () => {
  assert.equal(targetSeconds(1e6), 120);
  assert.ok(targetSeconds(8e6) > 60);
  assert.deepEqual(prefetchRange([[0, 30]], 10, 100, 90), [[30, 100]]);
  assert.deepEqual(prefetchRange([[0, 30], [60, 80]], 40, 100, 12), [[40, 52]]);
  assert.equal(targetSeconds(100e6), BUFFER.bytes * 8 / 100e6);
  assert.deepEqual(evictionPlan([[0, 100]], 50), [[0, 38]]);
  assert.deepEqual(evictionPlan([[0, 100]], 50, true), [[0, 48], [65, Infinity]]);
  const ledger = new ByteLedger(); ledger.add(0, 4, MIB); ledger.add(4, 8, MIB);
  ledger.retain([[4, 8]]); assert.equal(ledger.bytes, MIB);
  let calls = 0, evictions = 0;
  const value = await appendWithRecovery(() => {
    if (++calls < 3) throw Object.assign(new Error(), { name: "QuotaExceededError" });
    return "ok";
  }, () => { evictions++; });
  assert.equal(value, "ok"); assert.equal(evictions, 2);
  await assert.rejects(appendWithRecovery(() => { throw Object.assign(new Error(), { name: "QuotaExceededError" }); },
    () => {}, 2), { name: "QuotaExceededError" });
  await assert.rejects(appendWithRecovery(() => { throw new Error("other"); }, () => assert.fail()), /other/);
});
