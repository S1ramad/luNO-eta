// La vista previa de la línea de tiempo. Con el índice del MKV se baja solo el cuadro de ese minuto y se convierte en imagen aparte. La película no se toca.
const STEP = 10, SEEK = 0x114d9b74, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CUES = 0x1c53bb6b, CLUSTER = 0x1f43b675;
function bytes(url, from, n) {
  return new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("GET", url, true); x.responseType = "arraybuffer"; x.timeout = 15000; x.setRequestHeader("Range", `bytes=${from}-${from + n - 1}`);
    x.onreadystatechange = () => { if (x.readyState === 2 && x.status !== 206) { no(new Error("respuesta " + x.status)); x.abort(); } }; x.onload = () => ok(new Uint8Array(x.response)); x.onerror = x.ontimeout = () => no(new Error("red")); x.send(); });
}
const join = (a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
class Scan {
  constructor(b, i = 0) { this.b = b; this.i = i; }
  id() { const { b } = this; if (this.i >= b.length || !b[this.i]) return null; const n = Math.clz32(b[this.i]) - 23; if (n > 4 || this.i + n > b.length) return null; let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[this.i++]; return v; }
  /** -1: no dice cuánto mide. */
  size() { const { b } = this; if (this.i >= b.length || !b[this.i]) return null; const n = Math.clz32(b[this.i]) - 23; if (this.i + n > b.length) return null; const top = (1 << (8 - n)) - 1; let v = b[this.i++] & top, full = v === top; for (let k = 1; k < n; k++) { if (b[this.i] !== 255) full = false; v = v * 256 + b[this.i++]; } return full ? -1 : v; }
  num(x) { let v = 0; for (let k = x.a; k < Math.min(x.z, x.a + 8); k++) v = v * 256 + this.b[k]; return v; }
  boxes(a = 0, z = this.b.length) { const l = []; this.i = a; while (this.i < z) { const id = this.id(); if (id === null) break; const s = this.size(); if (s === null) break; const e = s < 0 ? z : Math.min(z, this.i + s); l.push({ id, a: this.i, z: e }); this.i = e; } return l; }
  get(l, id) { const x = l.find(y => y.id === id); return x ? this.num(x) : null; }
}
export class Vista {
  constructor(url, tell) { this.url = url; this.tell = tell; this.made = new Map(); this.failed = new Set(); this.want = null; this.busy = false; this.dead = false; this.tries = 0; this.waiting = {}; this.count = 0; }
  slot(t) { return Math.round(t / STEP); }
  /** La que se tenga más cerca; si no hay ninguna cerca, nada: una de lejos confunde. */
  near(t) { const s = this.slot(t); for (let d = 0; d < 5; d++) for (const k of [s - d, s + d]) if (this.made.has(k)) return this.made.get(k); return null; }
  rest() { this.want = null; }
  close() { this.dead = true; this.want = null; if (this.worker) this.worker.terminate(); }
  ask(t) { this.want = this.slot(t); if (!this.busy && !this.dead) this.run(); }
  async run() {
    this.busy = true;
    while (this.want !== null && !this.dead) {
      const w = this.want, s = [w, w + 1, w - 1, w + 2, w - 2, w + 3, w - 3].find(k => k >= 0 && !this.made.has(k) && !this.failed.has(k)); if (s === undefined) break;
      let img = null; try { img = await this.still(s * STEP); } catch (e) { console.warn("vista previa", e.message); if (!this.film && ++this.tries > 3) this.dead = true;  this.tell(); }
      if (img) { this.made.set(s, img); if (this.made.size > 60) this.made.delete(this.made.keys().next().value); this.tell(); } else { this.failed.add(s); await new Promise(r => setTimeout(r, 200)); }
    }
    this.busy = false;
  }
  /** Deja todo listo antes de que haga falta. */
  async warm() { try { await this.engine(); await this.load(); } catch (e) { /* se intenta otra vez al pedirla */ } }
  async engine() {
    if (this.worker) return; const w = new Worker("cuadros.js");
    w.onmessage = e => { if (e.data.mal) { w.onerror(); return; } const f = this.waiting[e.data.n]; delete this.waiting[e.data.n]; if (f) f(e.data.img); }; w.onerror = () => { this.dead = true; for (const k in this.waiting) this.waiting[k](null); this.tell(); };
    const wasm = await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("GET", "cuadro.wasm", true); x.responseType = "arraybuffer"; x.onload = () => ok(x.response); x.onerror = () => no(new Error("wasm")); x.send(); }); w.postMessage({ wasm }); this.worker = w;
  }
  async load() {
    if (this.film) return this.film; const { url } = this, h = await bytes(url, 0, 393216), s = new Scan(h), none = () => { this.dead = true; throw new Error("sin índice"); };
    if (s.id() !== 0x1a45dfa3) none(); const first = s.size(); s.i += first; if (s.id() !== 0x18538067) none(); s.size(); const base = s.i, places = {}, got = {};
    const whole = async at => {
      let b = at + 16 <= h.length ? h.subarray(at) : await bytes(url, at, 65536); const c = new Scan(b), id = c.id(), n = c.size(); if (id === null || n === null) return null; if (id === CLUSTER || n < 0) return [id, null, at];
      const next = at + c.i + n, i = c.i; if (![SEEK, INFO, TRACKS, CUES].includes(id) || n > 48e6) return [id, null, next]; if (b.length - i < n) b = join(b, await bytes(url, at + b.length, n - (b.length - i))); return [id, b.slice(i, i + n), next];
    };
    let at = base; for (let k = 0; k < 40; k++) { const e = await whole(at); if (!e || e[2] <= at) break; at = e[2]; if (!e[1]) continue;
      if (e[0] === SEEK) { const c = new Scan(e[1]); for (const x of c.boxes()) if (x.id === 0x4dbb) { const l = c.boxes(x.a, x.z), w = c.get(l, 0x53ab), p = c.get(l, 0x53ac); if (p !== null && !(w in places)) places[w] = base + p; } } else if (!got[e[0]]) got[e[0]] = e[1]; }
    for (const id of [INFO, TRACKS, CUES]) if (!got[id] && places[id]) { const e = await whole(places[id]); if (e && e[0] === id) got[id] = e[1]; }
    if (!got[TRACKS] || !got[CUES]) none(); const i = got[INFO] && new Scan(got[INFO]), scale = (i && i.get(i.boxes(), 0x2ad7b1)) || 1e6, t = new Scan(got[TRACKS]); let track = null;
    for (const x of t.boxes()) if (x.id === 0xae && !track) { const l = t.boxes(x.a, x.z); if (t.get(l, 0x83) === 1) { const c = l.find(y => y.id === 0x86), p = l.find(y => y.id === 0x63a2), codec = String.fromCharCode(...t.b.subarray(c.a, c.z)).replace(/\0/g, ""); track = { number: t.get(l, 0xd7), hevc: codec === "V_MPEGH/ISO/HEVC", ok: /AVC$|HEVC$/.test(codec) && !!p, setup: p && t.b.slice(p.a, p.z), strip: this.stripped(t, l) }; } }
    if (!track || !track.ok) none(); const q = new Scan(got[CUES]), cues = [];
    for (const x of q.boxes()) if (x.id === 0xbb) { const l = q.boxes(x.a, x.z), tick = q.get(l, 0xb3); for (const y of l) if (y.id === 0xb7) { const p = q.boxes(y.a, y.z); if (q.get(p, 0xf7) === track.number) cues.push({ tick, time: tick * scale / 1e9, at: base + q.get(p, 0xf1), inside: q.get(p, 0xf0) }); } }
    if (!cues.length) none(); return this.film = { track, cues };
  }
  /** Lo que cada cuadro trae recortado al principio. */
  stripped(t, l) { for (const [id, next] of [[0x6d80, 0x6240]]) { const a = l.find(x => x.id === id); if (!a) return null; const b = t.boxes(a.a, a.z).find(x => x.id === next); if (!b) return null; const c = t.boxes(b.a, b.z).find(x => x.id === 0x5034); if (!c) return null; const s = t.boxes(c.a, c.z).find(x => x.id === 0x4255); return s ? t.b.slice(s.a, s.z) : null; } }
  async frame({ track }, c) {
    let b = await bytes(this.url, c.at, (c.inside || 0) + 327680);
    for (let n = 0; n < 5; n++) {
      const s = new Scan(b); let now = 0, stop = 0;
      while (s.i < b.length) {
        stop = s.i; const id = s.id(), z = id === null ? null : s.size(); if (z === null) break; if (id === CLUSTER) continue; if (z < 0) return null; const a = s.i, e = a + z; if (e > b.length) break;
        if (id === 0xe7) now = s.num({ a, z: e }); let k = id === 0xa3 ? { a, z: e } : null; if (id === 0xa0) { const l = s.boxes(a, e); k = l.some(x => x.id === 0xfb) ? null : l.find(x => x.id === 0xa1); }
        if (k) { s.i = k.a; const t = s.size(), rel = (b[s.i] << 8 | b[s.i + 1]) << 16 >> 16; if (t === track.number && (id === 0xa0 || b[s.i + 2] & 0x80) && now + rel >= c.tick) { const d = b.slice(s.i + 3, k.z); return track.strip ? join(track.strip, d) : d; } } s.i = e;
      }
      const r = new Scan(b, stop); r.id(); const z = r.size(), more = await bytes(this.url, c.at + b.length, z > 0 && z < 6e7 ? Math.max(65536, r.i + z - b.length) : 1e6); if (!more.length) return null; b = join(b, more);
    }
    return null;
  }
  async still(t) {
    await this.engine(); const f = await this.load(), c = f.cues.reduce((a, x) => Math.abs(x.time - t) < Math.abs(a.time - t) ? x : a), data = await this.frame(f, c); if (!data || this.dead) return null;
    const n = ++this.count; return new Promise(ok => { this.waiting[n] = ok; setTimeout(() => { if (this.waiting[n]) { delete this.waiting[n]; ok(null); } }, 12000); this.worker.postMessage({ n, pista: this.url, hevc: f.track.hevc, setup: f.track.setup, data }); });
  }
}
