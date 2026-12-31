import { Film } from "./mkv.js";
export const workerAudioTypes = () => ['flac', 'ac-3', 'ec-3', 'opus', ...Array.from({ length: 64 }, (_, i) => "mp4a.40." + (i + 1))].map(c => 'audio/mp4; codecs="' + c + '"');

// The worker owns parsing, WASM and fragment construction. Segment buffers transfer to MSE.
export class WorkerFilm {
  static async open(url, head, works, signal, base) {
    if (typeof Worker === "undefined" || !head) return null;
    const w = new WorkerFilm(signal);
    try {
      const supported = workerAudioTypes().filter(works);
      const copy = head.slice();
      const data = await w.call("open", { url, head: copy, supported, base }, [copy.buffer]);
      if (!data) { w.close(); return null; }
      Object.assign(w, data);
      w.blind = w.blind || !works(w.video.mime);
      const opening = w.video.opening;
      w.video.opening = () => opening;
      w.mkv = { tracks: data.tracks };
      w.said = new Map(w.texts.map(t => [t.number, []]));
      w.lanes = new Map();
      return w;
    } catch (e) { w.close(); throw e; }
  }
  constructor(signal) {
    this.pending = new Map(); this.serial = 0; this.signal = signal;
    this.worker = new Worker(new URL("remux-worker.js", document.baseURI), { type: "module" });
    this.abort = () => this.close();
    signal?.addEventListener("abort", this.abort, { once: true });
    this.worker.onmessage = ({ data }) => {
      const p = this.pending.get(data.id); if (!p) return;
      this.pending.delete(data.id);
      data.error ? p.reject(new Error(data.error)) : p.resolve(data.result);
    };
    this.worker.onerror = () => this.close();
  }
  call(op, data, transfer = []) {
    if (!this.worker || this.signal?.aborted) return Promise.reject(new Error("Worker closed"));
    return new Promise((resolve, reject) => {
      const id = ++this.serial; this.pending.set(id, { resolve, reject });
      try { this.worker.postMessage({ id, op, ...data }, transfer); }
      catch (e) { this.pending.delete(id); reject(e); }
    });
  }
  index(t) { return Film.prototype.index.call(this, t); }
  async lane(number, index) {
    if (this.lanes.has(number)) return this.lanes.get(number);
    const lane = await this.call("lane", { number, index });
    if (!lane) return null;
    const opening = lane.opening; lane.opening = () => opening;
    lane.turner = lane.wasm ? { stats: null } : null;
    this.lanes.set(number, lane); return lane;
  }
  async piece(index, lane) {
    const p = await this.call("piece", { index, number: lane?.track.number });
    for (const [id, cues] of p.said) this.said.set(id, cues);
    if (lane?.turner) lane.turner.stats = p.decode;
    this.throughput = p.throughput; this.cachedBytes = p.cached;
    return { video: p.video, audio: p.audio };
  }
  cancelWarm() { if (this.worker) this.call("seek", {}).catch(() => {}); }
  close() {
    this.signal?.removeEventListener("abort", this.abort);
    this.worker?.terminate(); this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error("Worker closed"));
    this.pending.clear();
  }
}
