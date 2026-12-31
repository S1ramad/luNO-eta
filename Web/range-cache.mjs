// Shared memory budget for preview range blocks. Sessions are invalidated on seeks and idle close.
const MiB = 1024 * 1024;
export class RangeCache {
  constructor({ block = 4 * MiB, ahead = 128 * MiB, max = 160 * MiB, loads = 4, idle = 20000 } = {}) {
    Object.assign(this, { block, ahead: Math.min(ahead, max), max, loads, idle });
    this.blocks = new Map(); this.pending = new Map(); this.bytes = 0; this.serial = 0;
  }
  open(load) {
    return { id: ++this.serial, load, generation: 0, controller: new AbortController(),
      cursor: 0, total: null, target: Math.min(this.ahead, 64 * MiB), throughputMbps: 0, warming: false, requests: 0 };
  }
  close(s) {
    clearTimeout(s.timer); s.controller.abort(); s.generation++; s.controller = new AbortController();
    s.warming = false; s.requests = 0; s.total = null;
    for (const [k, v] of this.blocks) if (v.session === s) { this.blocks.delete(k); this.bytes -= v.data.length; }
  }
  touch(s) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => this.close(s), this.idle); s.timer.unref?.();
  }
  begin(s, start) {
    if (s.requests && (start < s.cursor - 2 * this.block || start > s.cursor + 4 * this.block)) this.close(s);
    s.cursor = start; s.requests++; this.touch(s);
    return s.controller.signal;
  }
  advance(s, end) { s.cursor = Math.max(s.cursor, end); this.touch(s); }
  setBitrate(s, mbps, seconds = 120) {
    if (!Number.isFinite(mbps) || mbps <= 0 || mbps > 1000) return;
    s.target = Math.min(this.ahead, Math.ceil(mbps * 1e6 / 8 * seconds));
    if (s.requests && s.total) this.warm(s, Math.floor(s.cursor / this.block));
  }
  async get(s, index) {
    const signal = s.controller.signal, key = s.id + ":" + s.generation + ":" + index;
    if (signal.aborted) throw signal.reason;
    const cached = this.blocks.get(key);
    if (cached) { this.blocks.delete(key); this.blocks.set(key, cached); return cached.data; }
    if (this.pending.has(key)) return this.pending.get(key);
    while (this.pending.size >= this.loads) {
      await Promise.race([...this.pending.values()].map(p => p.catch(() => {})));
      if (signal.aborted) throw signal.reason;
      if (this.pending.has(key)) return this.pending.get(key);
    }
    const job = (async () => {
      const start = index * this.block, began = performance.now();
      const { data, total } = await s.load(start, start + this.block - 1, signal);
      if (signal.aborted) throw signal.reason;
      if (!Buffer.isBuffer(data) || data.length > this.block || !(total > start)) throw new Error("Invalid range block");
      s.total = total;
      const rate = data.length * 8 / Math.max(1, performance.now() - began) / 1000;
      s.throughputMbps = s.throughputMbps ? s.throughputMbps * .7 + rate * .3 : rate;
      while (this.bytes + data.length > this.max && this.blocks.size) {
        const [k, v] = this.blocks.entries().next().value; this.blocks.delete(k); this.bytes -= v.data.length;
      }
      if (data.length <= this.max) { this.blocks.set(key, { session: s, data }); this.bytes += data.length; }
      return data;
    })();
    this.pending.set(key, job);
    try { return await job; } finally { this.pending.delete(key); }
  }
  aheadBytes(s) {
    let pos = s.cursor;
    for (;;) {
      const key = s.id + ":" + s.generation + ":" + Math.floor(pos / this.block);
      const data = this.blocks.get(key)?.data;
      if (!data) break;
      const end = Math.floor(pos / this.block) * this.block + data.length;
      if (end <= pos) break;
      pos = end;
      if (data.length < this.block) break;
    }
    return Math.max(0, pos - s.cursor);
  }
  warm(s, next) {
    if (s.warming) return;
    const signal = s.controller.signal; s.warming = true;
    void (async () => {
      try {
        for (let index = next; !signal.aborted; index++) {
          const start = index * this.block;
          if (start >= s.cursor + s.target || s.total !== null && start >= s.total) break;
          if (start < s.cursor - this.block) continue;
          await this.get(s, index);
        }
      } catch { /* A demand request can retry a failed prefetch. */ }
      finally { if (!signal.aborted) s.warming = false; }
    })();
  }
}
