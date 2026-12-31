// Quien reproduce. En Windows es VLC, dentro del programa y detrás de esta página; en un navegador normal, para las pruebas, un <video>.
import { Host } from "./puente.js";
import { bufferRanges, prefetchRange } from "../../WebCore/src/playback-buffer.js";
let count = 0;
class Vlc {
  constructor(on) {
    this.on = on; this.n = ++count; this.t = 0; this.d = 0; this.at = performance.now(); this.moving = false;
    this.off = Host.on("video", o => { if (o.n !== this.n) return; if (o.d > 0) this.d = o.d; if (o.t !== undefined) { this.t = o.t; this.at = performance.now(); } if (o.moving !== undefined) { this.t = this.time; this.at = performance.now(); this.moving = o.moving; } if (o.tipo === "buffer") this.cache = o.valor; if (o.tipo === "stats") this.stats = o.valor; const f = on[o.tipo]; if (f) f(o.valor, o.detalle); });
  }
  tell(orden, o) { Host.tell("video", { orden, n: this.n, ...o }); }
  open(url, start, size) { this.t = start; this.d = 0; this.moving = false; this.cache = null; this.stats = {}; this.network = /^https?:/i.test(url); this.tell("abrir", { url, start, size }); }
  /** VLC avisa cada cuarto de segundo; entre aviso y aviso se calcula, para que los subtítulos entren a tiempo. */
  get time() { return this.moving ? this.t + Math.min(1, (performance.now() - this.at) / 1000) * (this.rate || 1) : this.t; }
  get duration() { return this.d; }
  // VLC reports cache-fill percentage, not buffered TimeRanges.
  get buffered() { const end = Math.min(this.d, this.time + (this.cache || 0) / 100 * (this.network ? 4 : 3)); return end > this.time ? [[this.time, end]] : []; }
  get prefetched() { return prefetchRange(this.buffered, this.time, this.d, this.stats?.cache?.aheadSeconds || 0); }
  get diagnostics() { return { engine: "libVLC", ...this.stats, throughput: this.stats?.cache?.throughputMbps || this.stats?.throughput,
    prefetchMB: this.stats?.cache ? this.stats.cache.cacheBytes / 1048576 : null, estimated: true }; }
  play(v) { this.tell(v ? "seguir" : "pausa"); }
  seek(t) { this.t = t; this.at = performance.now(); this.cache = null; this.tell("ir", { t }); }
  volume(v) { this.tell("volumen", { v }); }
  speed(v) { this.t = this.time; this.at = performance.now(); this.rate = v; this.tell("velocidad", { v }); }
  audio(id) { this.tell("audio", { id }); }
  delay(v) { this.tell("retraso", { v }); }
  text(id) { this.tell("texto", { id: id === null ? -1 : id }); }
  fill(v) { this.tell("llenar", { v }); }
  close() { this.off(); this.tell("cerrar"); }
}
class Web {
  constructor(on) {
    const v = this.v = document.createElement("video"); v.className = "sample"; document.body.prepend(v); this.on = on; let live = false;
    for (const k of ["progress", "timeupdate", "seeking", "seeked"]) v.addEventListener(k, () => on.buffer?.());
    v.onplaying = () => { if (!live) { live = true; on.listo(); on.pistas(window.PISTAS || [{ id: 1, type: "AUDIO", name: "", code: "" }]); } on.espera(false); }; v.onwaiting = v.onseeking = () => on.espera(true); v.onseeked = v.oncanplay = () => on.espera(false); v.onended = () => on.fin(); v.onerror = () => on.error("No se pudo abrir el video.");
  }
  open(url, start) { this.v.src = url; this.v.currentTime = start; this.v.play().catch(() => {}); }
  get time() { return this.v.currentTime; } get duration() { return isFinite(this.v.duration) ? this.v.duration : 0; }
  get buffered() { return bufferRanges(this.v.buffered, this.duration); }
  get diagnostics() { return { engine: "Direct Video", dropped: this.v.getVideoPlaybackQuality?.().droppedVideoFrames }; }
  play(v) { if (v) this.v.play(); else this.v.pause(); } seek(t) { this.v.currentTime = t; } volume(v) { this.v.volume = Math.min(1, v); } speed(v) { this.v.playbackRate = v; }
  audio() {} delay() {} text() {} fill(v) { this.v.style.objectFit = v ? "cover" : "contain"; } close() { this.v.remove(); }
}
export const engine = on => Host.real ? new Vlc(on) : new Web(on);

/** Vista previa de los MP4: otra copia muda del video, que solo salta de cuadro en cuadro. */
export class Peek {
  constructor(url, tell) { this.tell = tell; this.made = new Map(); this.want = null; this.busy = false; this.dead = false; this.url = url; }
  slot(t) { return Math.round(t / 10); }
  near(t) { const s = this.slot(t); for (let d = 0; d < 5; d++) for (const k of [s - d, s + d]) if (this.made.has(k)) return this.made.get(k); return null; }
  warm() { if (this.v || this.dead) return; const v = this.v = document.createElement("video"); v.muted = true; v.preload = "metadata"; v.crossOrigin = null; v.onerror = () => { this.dead = true; this.tell(); }; v.src = this.url; }
  rest() { this.want = null; }
  ask(t) { this.want = this.slot(t); if (!this.busy && !this.dead) this.run(); }
  async run() {
    this.busy = true; this.warm();
    while (this.want !== null && !this.dead) {
      const s = this.want; if (this.made.has(s)) break; const ok = await new Promise(r => { const v = this.v, t = setTimeout(() => r(false), 9000); v.onseeked = () => { clearTimeout(t); r(true); }; v.currentTime = s * 10; });
      if (this.dead) break; if (ok && this.v.videoWidth) { try { this.made.set(s, await createImageBitmap(this.v, { resizeWidth: 480, resizeHeight: Math.round(480 * this.v.videoHeight / this.v.videoWidth) })); } catch (e) { this.dead = true; } if (this.made.size > 80) this.made.delete(this.made.keys().next().value); this.tell(); } else if (this.want === s) break;
    }
    this.busy = false;
  }
  close() { this.dead = true; this.want = null; if (this.v) { this.v.onerror = null; this.v.removeAttribute("src"); this.v.load(); } }
}
