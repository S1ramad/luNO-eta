// Shared calculations for the scrubber and bounded MSE buffering.
export const MIB = 1024 * 1024;
export const BUFFER = Object.freeze({ target: 120, bytes: 144 * MIB, behind: 12 });
export function prefetchRange(ranges, time, duration, seconds) {
  if (!(duration > 0) || !(seconds > 0)) return [];
  const start = Math.min(duration, time + aheadSeconds(ranges, time));
  return start < duration ? [[start, Math.min(duration, start + seconds)]] : [];
}

export function bufferRanges(ranges, duration) {
  if (!ranges || !(duration > 0) || !Number.isFinite(duration)) return [];
  const result = [];
  for (let i = 0; i < ranges.length; i++) {
    const start = Math.max(0, ranges.start(i)), end = Math.min(duration, ranges.end(i));
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) result.push([start, end]);
  }
  return result;
}
export function aheadSeconds(ranges, time, gap = 0.15) {
  let end = time;
  for (const [a, z] of ranges) {
    if (a > end + gap) break;
    if (z > end) end = z;
  }
  return Math.max(0, end - time);
}
export function targetSeconds(bitsPerSecond, bytes = BUFFER.bytes) {
  return bitsPerSecond > 0 ? Math.min(BUFFER.target, bytes * 8 / bitsPerSecond) : BUFFER.target;
}
export function evictionPlan(ranges, time, emergency = false, keepAhead = 15) {
  const behind = Math.max(0, time - (emergency ? 2 : BUFFER.behind));
  const ahead = time + keepAhead;
  const plan = [];
  if (behind > 0 && ranges.some(([a]) => a < behind)) plan.push([0, behind]);
  if (emergency && ranges.some(([, z]) => z > ahead)) plan.push([ahead, Infinity]);
  return plan;
}
export class ByteLedger {
  constructor() { this.parts = []; }
  get bytes() { return this.parts.reduce((n, p) => n + p.bytes, 0); }
  add(start, end, bytes) { this.parts.push({ start, end, bytes }); }
  retain(ranges) { this.parts = this.parts.filter(p => ranges.some(([a, z]) => a < p.end && z > p.start)); }
}
export async function appendWithRecovery(append, recover, retries = 4) {
  for (let attempt = 0; ; attempt++) {
    try { return await append(); }
    catch (e) {
      if (e.name !== "QuotaExceededError" || attempt >= retries) throw e;
      await recover(attempt);
    }
  }
}
