// Lee un MKV por internet sin bajarlo completo y lo va convirtiendo en pedazos de MP4, que es lo que abre Safari. El video y el audio pasan tal cual.
import { Turner, canTurn } from "./sonido.js";
// Es lo mismo que Matroska.swift y Fragment.swift.

export class Mal extends Error {}
const NOT_MKV = "Esta versión no se puede ver en la página. Prueba con otra.", NO_INDEX = "Esta versión no trae índice y no se puede ver en la página. Prueba con otra.", NO_NET = "Se cortó la conexión con el video";
const wait = ms => new Promise(r => setTimeout(r, ms));

/** Los links de los buscadores no se dejan leer desde una página; el addon los sigue y dice en qué dirección quedó el archivo. */
export const Links = {
  base: null, kept: new Map(),
  real(url, again) {
    const k = this.kept.get(url); if (k && !again && Date.now() - k.at < 1.5e6) return k.p; if (!this.base || !/\/(resolve|playback)\//.test(url)) return Promise.resolve({ url, size: 0 });
    const p = (async () => { for (let n = 0; n < 2; n++) try { const r = await fetch(this.base + "/luneta/abrir", { method: "POST", body: JSON.stringify({ url }), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined }); if (r.ok) { const j = await r.json(); if (j.url) return j; } } catch (e) { /* otra vez */ } this.kept.delete(url); return { url, size: 0 }; })();
    this.kept.set(url, { p, at: Date.now() }); return p;
  },
};

/** Un archivo en internet del que se piden pedazos. */
export class Remote {
  constructor(url) { this.origin = url; this.direct = null; this.size = 0; this.warming = null; this.cached = null; this.throughputMbps = 0; }
  cancelWarm() { this.warming?.controller.abort(); this.warming = this.cached = null; }
  warm(from, count, signal) {
    if (this.warming || count <= 0 || signal?.aborted || this.cached && from >= this.cached.from &&
        from < this.cached.from + this.cached.data.length) return;
    const controller = new AbortController(), stop = () => controller.abort();
    signal?.addEventListener("abort", stop, { once: true });
    const job = { controller, from, end: from + Math.min(count, 16 * 1024 * 1024) };
    this.warming = job;
    job.promise = this.fetch(from, job.end - from, controller.signal).then(data => {
      if (!controller.signal.aborted && this.warming === job) this.cached = { from, data };
    }).catch(() => {}).finally(() => {
      signal?.removeEventListener("abort", stop); if (this.warming === job) this.warming = null;
    });
  }
  async read(from, count, signal) {
    if (this.warming && from >= this.warming.from && from < this.warming.end) await this.warming.promise;
    if (signal?.aborted) throw signal.reason;
    const c = this.cached;
    if (c && from >= c.from && from < c.from + c.data.length) {
      const prefix = c.data.subarray(from - c.from, Math.min(c.data.length, from - c.from + count));
      if (prefix.length === count) return prefix;
      const rest = await this.fetch(from + prefix.length, count - prefix.length, signal);
      return join(prefix, rest);
    }
    return this.fetch(from, count, signal);
  }
  async fetch(from, count, signal) {
    if (this.size && from >= this.size) return new Uint8Array(0); let blocked = false, again = false;
    for (let n = 0; n < 3; n++) {
      if (!this.direct) { const l = await Links.real(this.origin, again); if (signal && signal.aborted) throw signal.reason; if (l.url !== this.origin) this.direct = l.url; if (l.size && !this.size) this.size = l.size; }
      const c = new AbortController(), stop = () => c.abort(), t = setTimeout(stop, 25000 + count / 400); if (signal) { if (signal.aborted) throw signal.reason; signal.addEventListener("abort", stop, { once: true }); }
      try {
        const began = performance.now(), r = await fetch(this.direct || this.origin, { headers: { Range: `bytes=${from}-${from + Math.max(1, count) - 1}` }, signal: c.signal, cache: "no-store", referrerPolicy: "no-referrer" });
        if (r.status === 416) return new Uint8Array(0);
        if (r.status === 206) { if (!this.direct) this.direct = r.url; const z = /\/(\d+)$/.exec(r.headers.get("content-range") || ""); if (z) this.size = Number(z[1]); const data = new Uint8Array(await r.arrayBuffer()), rate = data.length * 8 / Math.max(1, performance.now() - began) / 1000; this.throughputMbps = this.throughputMbps ? this.throughputMbps * .7 + rate * .3 : rate; return data; }
        c.abort();
      } catch (e) { if (signal && signal.aborted) throw signal.reason; if (e instanceof TypeError && !this.size) blocked = true; } finally { clearTimeout(t); if (signal) signal.removeEventListener("abort", stop); }
      this.direct = null; again = true; if (n < 2) await wait((n + 1) * 500); // la dirección pudo vencer
    }
    throw Object.assign(new Mal(NO_NET), { blocked });
  }
}
const join = (a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };

/** Las cajitas de las que está hecho un MKV. */
class Boxes {
  constructor(b, i = 0) { this.b = b; this.i = i; }
  id() { const { b } = this; if (this.i >= b.length || !b[this.i]) return null; const n = Math.clz32(b[this.i]) - 23; if (n > 4 || this.i + n > b.length) return null; let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[this.i++]; return v; }
  /** -1: no dice cuánto mide. */
  size() { const { b } = this; if (this.i >= b.length || !b[this.i]) return null; const n = Math.clz32(b[this.i]) - 23; if (this.i + n > b.length) return null; const top = (1 << (8 - n)) - 1; let v = b[this.i++] & top, full = v === top; for (let k = 1; k < n; k++) { if (b[this.i] !== 255) full = false; v = v * 256 + b[this.i++]; } return full ? -1 : v; }
  items(a = 0, z = this.b.length) { const l = []; this.i = a; while (this.i < z) { const id = this.id(); if (id === null) break; const s = this.size(); if (s === null) break; const e = s < 0 ? z : Math.min(z, this.i + s); l.push({ id, a: this.i, z: e }); this.i = e; } return l; }
  num(x) { let v = 0; for (let k = x.a; k < Math.min(x.z, x.a + 8); k++) v = v * 256 + this.b[k]; return v; }
  real(x) { const d = new DataView(this.b.buffer, this.b.byteOffset + x.a, x.z - x.a); return x.z - x.a === 4 ? d.getFloat32(0) : x.z - x.a === 8 ? d.getFloat64(0) : 0; }
  text(x) { let e = x.a; while (e < x.z && this.b[e]) e++; return new TextDecoder().decode(this.b.subarray(x.a, e)); }
  bytes(x) { return this.b.slice(x.a, x.z); }
}
const CLUSTER = 0x1f43b675, SEEK = 0x114d9b74, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CUES = 0x1c53bb6b, WANTED = [SEEK, INFO, TRACKS, CUES], NONE = new Uint8Array(0);

function readTrack(c, e) {
  const t = { number: 0, sort: "", codec: "", name: "", language: "eng", setup: NONE, forced: false, frame: 0, width: 0, height: 0, shownWidth: 0, shownHeight: 0, rate: 48000, channels: 2, color: null, dolby: NONE, strip: NONE, squeezed: false }; let type = 0, ietf = null;
  for (const x of c.items(e.a, e.z)) switch (x.id) {
    case 0xd7: t.number = c.num(x); break; case 0x83: type = c.num(x); break; case 0x86: t.codec = c.text(x); break; case 0x63a2: t.setup = c.bytes(x); break;
    case 0x22b59c: t.language = c.text(x); break; case 0x22b59d: ietf = c.text(x); break; case 0x536e: t.name = c.text(x); break; case 0x23e383: t.frame = c.num(x); break; case 0x55aa: t.forced = c.num(x) !== 0; break;
    case 0xe0: for (const y of c.items(x.a, x.z)) switch (y.id) { case 0xb0: t.width = c.num(y); break; case 0xba: t.height = c.num(y); break; case 0x54b0: t.shownWidth = c.num(y); break; case 0x54ba: t.shownHeight = c.num(y); break;
      case 0x55b0: t.color = { primaries: 2, transfer: 2, matrix: 2, full: false }; for (const z of c.items(y.a, y.z)) { const v = c.num(z); if (z.id === 0x55b1) t.color.matrix = v; else if (z.id === 0x55ba) t.color.transfer = v; else if (z.id === 0x55bb) t.color.primaries = v; else if (z.id === 0x55b9) t.color.full = v === 2; } } break;
    case 0xe1: for (const y of c.items(x.a, x.z)) if (y.id === 0xb5) t.rate = c.real(y); else if (y.id === 0x9f) t.channels = c.num(y); break;
    case 0x41e4: { let kind = 0, extra = NONE; for (const y of c.items(x.a, x.z)) if (y.id === 0x41e7) kind = c.num(y); else if (y.id === 0x41ed) extra = c.bytes(y); if (kind === 0x64766343 || kind === 0x64767643) t.dolby = extra; break; }
    case 0x6d80: for (const y of c.items(x.a, x.z)) if (y.id === 0x6240) for (const z of c.items(y.a, y.z)) if (z.id === 0x5034) { let algo = 0, set = NONE; for (const w of c.items(z.a, z.z)) if (w.id === 0x4254) algo = c.num(w); else if (w.id === 0x4255) set = c.bytes(w); if (algo === 3) t.strip = set; else t.squeezed = true; } break;
  }
  if (ietf) t.language = ietf; t.sort = { 1: "video", 2: "audio", 17: "text" }[type]; return t.number && t.sort ? t : null;
}

export class Mkv {
  constructor(file) { this.file = file; this.tracks = []; this.duration = 0; this.scale = 1e6; this.cues = []; this.end = Infinity; }
  get video() { return this.tracks.find(t => t.sort === "video"); }
  static async open(file, head, signal) {
    const m = new Mkv(file), h = new Boxes(head); if (h.id() !== 0x1a45dfa3) throw new Mal(NOT_MKV); const skip = h.size(); h.i += skip; if (h.id() !== 0x18538067 || h.size() === null) throw new Mal(NOT_MKV); const base = h.i, places = {}, done = new Set(); let index = null;
    const whole = async at => {
      let b = at + 16 <= head.length ? head.subarray(at) : await file.read(at, 65536, signal); const c = new Boxes(b), id = c.id(), s = c.size(), k = c.i; if (id === null || s === null) return null; if (id === CLUSTER || s < 0) return [id, NONE, at];
      const next = at + k + s; if (!WANTED.includes(id) || s >= 64e6) return [id, NONE, next]; if (b.length - k < s) b = join(b, await file.read(at + b.length, s - (b.length - k), signal)); return b.length - k < s ? null : [id, b.slice(k, k + s), next];
    };
    const take = (id, b) => { if (!b.length || (id !== SEEK && done.has(id))) return; done.add(id); const c = new Boxes(b);
      if (id === SEEK) { for (const s of c.items()) if (s.id === 0x4dbb) { let what = 0, at = -1; for (const x of c.items(s.a, s.z)) if (x.id === 0x53ab) what = c.num(x); else if (x.id === 0x53ac) at = c.num(x); if (at >= 0 && !(what in places)) places[what] = base + at; } }
      else if (id === INFO) { let d = 0; for (const x of c.items()) if (x.id === 0x2ad7b1) m.scale = Math.max(1, c.num(x)); else if (x.id === 0x4489) d = c.real(x); m.duration = d * m.scale / 1e9; }
      else if (id === TRACKS) m.tracks = c.items().filter(x => x.id === 0xae).map(x => readTrack(c, x)).filter(Boolean); else if (id === CUES) index = b; };
    let at = base; for (let n = 0; n < 40; n++) { const e = await whole(at); if (!e || e[2] <= at) break; take(e[0], e[1]); at = e[2]; }
    for (const id of WANTED) if (!done.has(id) && places[id]) { const e = await whole(places[id]); if (e && e[0] === id) take(id, e[1]); }
    const v = m.video; if (!v) throw new Mal(NOT_MKV); if (index) { const c = new Boxes(index), mine = [], any = [];
      for (const p of c.items()) if (p.id === 0xbb) { let tick = 0; for (const x of c.items(p.a, p.z)) { if (x.id === 0xb3) tick = c.num(x); if (x.id !== 0xb7) continue; let t = 0, w = -1, inside = null; for (const y of c.items(x.a, x.z)) if (y.id === 0xf7) t = c.num(y); else if (y.id === 0xf1) w = c.num(y); else if (y.id === 0xf0) inside = c.num(y); if (w >= 0) { const q = { time: tick * m.scale / 1e9, tick, cluster: base + w, inside }; if (t === v.number) mine.push(q); any.push(q); } } }
      const seen = new Set(); m.cues = (mine.length ? mine : any).sort((a, b) => a.tick - b.tick).filter(q => !seen.has(q.tick) && seen.add(q.tick)); }
    if (m.cues.length < 2 || m.duration <= 1) throw new Mal(NO_INDEX);
    // El índice suele ir al final: ahí ya no hay video
    if (file.size) m.end = file.size; if (places[CUES] > m.cues[m.cues.length - 1].cluster) m.end = Math.min(m.end, places[CUES]); return m;
  }
}

/** Recorre los bloques de un pedazo que empieza en un cluster. La función regresa false para parar. */
function walk(b, see) {
  const c = new Boxes(b); let now = 0;
  const block = (from, to, key) => {
    c.i = from; const track = c.size(); if (track === null || c.i + 3 > to) return null; const tick = now + ((b[c.i] << 8 | b[c.i + 1]) << 16 >> 16), flags = b[c.i + 2], lace = flags & 6, frames = []; c.i += 3;
    if (!lace) frames.push([c.i, to]); else {
      if (c.i >= to) return null; const n = b[c.i++] + 1, sizes = [];
      if (lace === 2) for (let k = 1; k < n; k++) { let s = 0; while (c.i < to) { const v = b[c.i++]; s += v; if (v !== 255) break; } sizes.push(s); } else if (lace === 4) for (let k = 1, s = Math.floor((to - c.i) / n); k < n; k++) sizes.push(s);
      else for (let k = 0; k < n - 1; k++) { const at = c.i, v = c.size(); if (v === null) return null; sizes.push(k ? sizes[k - 1] + v - (2 ** (7 * (c.i - at) - 1) - 1) : v); }
      for (const s of sizes) { if (s < 0 || c.i + s > to) return null; frames.push([c.i, c.i + s]); c.i += s; } frames.push([c.i, to]);
    }
    return { track, tick, key: key === null ? !!(flags & 0x80) : key, frames, long: null };
  };
  while (c.i < b.length) {
    const id = c.id(); if (id === null) return; const s = c.size(); if (s === null) return; if (id === CLUSTER) continue; const from = c.i, to = from + s; if (s < 0 || to > b.length) return;
    if (id === 0xe7) now = c.num({ a: from, z: to }); else if (id === 0xa3) { const k = s >= 4 && block(from, to, null); if (k && see(k) === false) return; }
    else if (id === 0xa0) { let body = null, long = null, refers = false; for (const x of c.items(from, to)) if (x.id === 0xa1) body = x; else if (x.id === 0x9b) long = c.num(x); else if (x.id === 0xfb) refers = true; const k = body && block(body.a, body.z, !refers); if (k) { k.long = long; if (see(k) === false) return; } }
    c.i = to;
  }
}

// Escribir el MP4

class Out {
  constructor(n = 4096) { this.b = new Uint8Array(n); this.n = 0; }
  room(k) { if (this.n + k > this.b.length) { const c = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); c.set(this.b); this.b = c; } }
  u8(...l) { this.room(l.length); for (const v of l) this.b[this.n++] = v; } u16(v) { this.u8(v >> 8, v); } u32(...l) { for (const v of l) this.u8(v >>> 24, v >>> 16, v >>> 8, v); } u64(v) { this.u32(Math.floor(v / 4294967296), v >>> 0); }
  text(s) { for (const k of s) this.u8(k.charCodeAt(0)); } zeros(k) { this.room(k); this.b.fill(0, this.n, this.n += k); } put(x) { this.room(x.length); this.b.set(x, this.n); this.n += x.length; }
  set32(at, v) { for (let k = 0; k < 4; k++) this.b[at + k] = v >>> (24 - 8 * k); }
  box(name, f) { const at = this.n; this.u32(0); this.text(name); f(); this.set32(at, this.n - at); } full(name, version, flags, f) { this.box(name, () => { this.u32((version << 24 | flags) >>> 0); f(); }); }
  done() { return this.b.slice(0, this.n); }
}
class Bits { constructor(b, from = 0) { this.b = b; this.from = from; this.at = 0; } take(n) { let v = 0; while (n--) { v = v << 1 | ((this.b[this.from + (this.at >> 3)] || 0) >> (7 - this.at % 8) & 1); this.at++; } return v; } }
const hex = v => v.toString(16).toUpperCase(), two = v => String(v).padStart(2, "0");

/** Una pista lista para mandarse: cómo se anuncia (codec) y cómo se describe (entry). */
class Lane {
  constructor(track, codec, scale, samples, entry) { Object.assign(this, { track, codec, scale, samples, entry }); this.video = track.sort === "video"; this.mime = `${this.video ? "video" : "audio"}/mp4; codecs="${codec}"`; }
  opening(duration) {
    const o = new Out(), t = this.track, matrix = () => o.u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
    o.box("ftyp", () => { o.text("iso6"); o.u32(1); o.text("iso6mp41cmfcdash"); });
    o.box("moov", () => {
      o.full("mvhd", 0, 0, () => { o.u32(0, 0, 1000, 0, 0x10000); o.u16(0x100); o.zeros(10); matrix(); o.zeros(24); o.u32(2); });
      o.box("trak", () => {
        o.full("tkhd", 0, 7, () => { o.u32(0, 0, 1, 0, 0); o.zeros(12); o.u16(this.video ? 0 : 0x100); o.u16(0); matrix(); const w = t.shownHeight && t.shownWidth ? Math.round(t.height * t.shownWidth / t.shownHeight) : t.width; o.u32(this.video ? w * 65536 : 0, this.video ? t.height * 65536 : 0); });
        o.box("mdia", () => {
          o.full("mdhd", 0, 0, () => { o.u32(0, 0, this.scale, 0); o.u16(0x55c4); o.u16(0); }); o.full("hdlr", 0, 0, () => { o.u32(0); o.text(this.video ? "vide" : "soun"); o.zeros(12); o.text("Luneta"); o.u8(0); });
          o.box("minf", () => { if (this.video) o.full("vmhd", 0, 1, () => o.zeros(8)); else o.full("smhd", 0, 0, () => o.zeros(4)); o.box("dinf", () => o.full("dref", 0, 0, () => { o.u32(1); o.full("url ", 0, 1, () => {}); }));
            o.box("stbl", () => { o.full("stsd", 0, 0, () => { o.u32(1); o.put(this.entry); }); o.full("stts", 0, 0, () => o.u32(0)); o.full("stsc", 0, 0, () => o.u32(0)); o.full("stsz", 0, 0, () => o.u32(0, 0)); o.full("stco", 0, 0, () => o.u32(0)); }); });
        });
      });
      o.box("mvex", () => o.full("trex", 0, 0, () => o.u32(1, 1, 0, 0, 0)));
    });
    return o.done();
  }
  /** l: { a, z, long, shift, key }. from: cuándo empieza, en la medida de la pista. */
  piece(n, from, l, b) {
    const { strip } = this.track, o = new Out(l.reduce((s, x) => s + x.z - x.a + strip.length, 0) + 2000 + l.length * 16); o.box("styp", () => { o.text("msdh"); o.u32(0); o.text("msdhmsixcmfs"); }); const moof = o.n; let fix = 0;
    o.box("moof", () => { o.full("mfhd", 0, 0, () => o.u32(n + 1)); o.box("traf", () => { o.full("tfhd", 0, 0x20000, () => o.u32(1)); o.full("tfdt", 1, 0, () => o.u64(from));
      o.full("trun", 1, this.video ? 0xf01 : 0x301, () => { o.u32(l.length); fix = o.n; o.u32(0); for (const s of l) { o.u32(s.long, s.z - s.a + strip.length); if (this.video) o.u32(s.key ? 0x02000000 : 0x01010000, s.shift); } }); }); });
    o.set32(fix, o.n - moof + 8); o.box("mdat", () => { for (const s of l) { if (strip.length) o.put(strip); o.put(b.subarray(s.a, s.z)); } }); return o.done();
  }
  static video(t) {
    const s = t.setup; let name, code;
    if (t.codec === "V_MPEG4/ISO/AVC" && s.length > 6) { name = "avc1"; code = "avc1." + [1, 2, 3].map(k => hex(s[k]).padStart(2, "0")).join(""); }
    else if (t.codec === "V_MPEGH/ISO/HEVC" && s.length > 22) {
      // Dolby Vision de una sola capa: sin avisarlo se ve morado y verde
      if (t.dolby.length >= 4 && t.dolby[2] >> 1 === 5) { name = "dvh1"; code = "dvh1.05." + two((t.dolby[2] & 1) << 5 | t.dolby[3] >> 3); }
      else { name = "hvc1"; let c = 0, r = 0; for (let k = 2; k < 6; k++) c = (c << 8 | s[k]) >>> 0; for (let k = 0; k < 32; k++) r = (r << 1 | (c >>> k & 1)) >>> 0; const more = Array.from(s.subarray(6, 12)); while (more.length && !more[more.length - 1]) more.pop(); code = `hvc1.${["", "A", "B", "C"][s[1] >> 6]}${s[1] & 31}.${hex(r)}.${s[1] & 32 ? "H" : "L"}${s[12]}${more.map(x => "." + hex(x)).join("")}`; }
    } else if (t.codec === "V_AV1" && s.length >= 4) { name = "av01"; code = `av01.${s[1] >> 5}.${two(s[1] & 31)}${s[2] & 0x80 ? "H" : "M"}.${s[2] & 0x40 ? "10" : "08"}`; } else return null;
    const o = new Out(), c = t.color; o.box(name, () => {
      o.zeros(6); o.u16(1); o.zeros(16); o.u16(t.width); o.u16(t.height); o.u32(0x480000, 0x480000, 0); o.u16(1); o.zeros(32); o.u16(24); o.u16(0xffff); o.box({ avc1: "avcC", av01: "av1C" }[name] || "hvcC", () => o.put(s)); if (name === "dvh1") o.box("dvcC", () => o.put(t.dolby));
      if (c && (c.transfer !== 2 || c.primaries !== 2)) o.box("colr", () => { o.text("nclx"); o.u16(c.primaries); o.u16(c.transfer); o.u16(c.matrix); o.u8(c.full ? 0x80 : 0); });
      if (t.shownWidth && t.shownHeight && Math.abs(t.shownWidth * t.height - t.shownHeight * t.width) > t.height * 4) o.box("pasp", () => o.u32(t.shownWidth * t.height, t.shownHeight * t.width));
    }); return new Lane(t, code, 90000, 0, o.done());
  }
  static canSend(t) { return ["A_AAC", "A_AC3", "A_EAC3", "A_OPUS"].some(k => t.codec === k || t.codec.startsWith(k + "/")) && !t.squeezed && (!t.codec.startsWith("A_AAC") || t.setup.length >= 2) && (t.codec !== "A_OPUS" || t.setup.length >= 19); }
  /** Un audio que se convierte a estéreo: sale como FLAC. */
  static async turned(t, some) {
    if (!some.length) return null; let turner; try { turner = await Turner.open(t); } catch (_) { throw new Mal("No se pudo convertir el audio de esta versión. Prueba con otra."); } let rate; try { rate = await turner.rate(some); } catch (e) { turner.close(); throw e; } if (!rate) { turner.close(); return null; } const o = new Out();
    o.box("fLaC", () => { o.zeros(6); o.u16(1); o.zeros(8); o.u16(2); o.u16(16); o.u32(0, Math.min(rate, 65535) * 65536); o.full("dfLa", 0, 0, () => { o.u8(0x80, 0, 0, 34); o.u16(16); o.u16(4096); o.zeros(6); o.u8(rate >> 12, rate >> 4 & 255, (rate & 15) << 4 | 1 << 1 | 0, 15 << 4); o.zeros(4); o.zeros(16); }); });
    const l = new Lane({ sort: "audio", number: t.number, strip: new Uint8Array(0) }, "flac", rate, 4096, o.done()); l.turner = turner; return l;
  }
  /** first: el primer cuadro; ahí viene escrito cómo está hecho el audio Dolby. */
  static audio(t, first) {
    const o = new Out(); let rate = Math.round(t.rate), channels = t.channels, samples, codec; const head = () => { o.zeros(6); o.u16(1); o.zeros(8); o.u16(channels); o.u16(16); o.u32(0, rate * 65536); };
    if (t.codec.startsWith("A_AAC")) {
      const x = new Bits(t.setup); let kind = x.take(5); if (kind === 31) kind = 32 + x.take(6); const k = x.take(4), z = t.setup.length; rate = k === 15 ? x.take(24) : [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][k] || rate; const c = x.take(4); channels = c === 7 ? 8 : c || channels; samples = 1024; codec = "mp4a.40." + kind;
      o.box("mp4a", () => { head(); o.full("esds", 0, 0, () => { o.u8(3, 23 + z); o.u16(1); o.u8(0, 4, 15 + z, 0x40, 0x15); o.zeros(3); o.u32(0, 0); o.u8(5, z); o.put(t.setup); o.u8(6, 1, 2); }); });
    } else if (t.codec === "A_OPUS") {
      if (!first || !first.length) return null; const h = t.setup, k = first[0] >> 3, long = k < 12 ? [480, 960, 1920, 2880][k & 3] : k < 16 ? [480, 960][k & 1] : [120, 240, 480, 960][k & 3], many = [1, 2, 2, first[1] & 63][first[0] & 3] || 1;
      rate = 48000; channels = h[9]; samples = long * many; codec = "opus";
      o.box("Opus", () => { head(); o.box("dOps", () => { o.u8(0, h[9]); o.u8(h[11], h[10], h[15], h[14], h[13], h[12], h[17], h[16], h[18]); if (h[18]) o.put(h.subarray(19, 21 + h[9])); }); });
    } else {
      if (!first || first.length <= 8 || first[0] !== 0x0b || first[1] !== 0x77) return null; const rates = [48000, 44100, 32000, 24000], wide = [2, 1, 2, 3, 3, 4, 4, 5];
      if (first[5] >> 3 <= 10) {
        const x = new Bits(first, 4), f = x.take(2), size = x.take(6), id = x.take(5), mode = x.take(3), a = x.take(3); if (a & 1 && a !== 1) x.take(2); if (a & 4) x.take(2); if (a === 2) x.take(2); const low = x.take(1); rate = rates[Math.min(f, 2)]; channels = wide[a] + low; samples = 1536; codec = "ac-3";
        o.box("ac-3", () => { head(); o.box("dac3", () => { const v = f << 22 | id << 17 | mode << 14 | a << 11 | low << 10 | size >> 1 << 5; o.u8(v >> 16); o.u16(v); }); });
      } else {
        // Un cuadro puede traer un segundo pedazo con los canales de más (7.1)
        let i = 0, bytes = 0, f = 0, id = 16, a = 0, low = 0, extra = 0, place = 0, blocks = 6;
        while (i + 8 < first.length && first[i] === 0x0b && first[i + 1] === 0x77) {
          const x = new Bits(first, i + 2), type = x.take(2); x.take(3); const n = (x.take(11) + 1) * 2, f1 = x.take(2), f2 = x.take(2), a1 = x.take(3), l1 = x.take(1), d1 = x.take(5);
          if (type === 1) { extra++; x.take(5); if (x.take(1)) x.take(8); if (!a1) { x.take(5); if (x.take(1)) x.take(8); } if (x.take(1)) { const m = x.take(16); for (const [bit, to] of [[5, 0], [6, 1], [7, 2], [8, 3], [9, 4], [10, 5], [11, 6], [12, 7], [14, 8]]) if (m >> (15 - bit) & 1) place |= 1 << to; } }
          else if (i === 0) { f = f1; a = a1; low = l1; id = d1; blocks = f1 === 3 ? 6 : [1, 2, 3, 6][f2]; rate = f1 === 3 ? [24000, 22050, 16000, 24000][f2] : rates[f1]; } else break; bytes += n; i += n;
        }
        samples = 256 * blocks; channels = Math.max(t.channels, wide[a] + low); codec = "ec-3"; const speed = Math.min(8191, Math.floor(bytes * 8 * rate / samples / 1000));
        o.box("ec-3", () => { head(); o.box("dec3", () => { o.u16(speed << 3); const v = f << 22 | id << 17 | a << 9 | low << 8; o.u8(v >> 16); o.u16((v & 0xff00) | extra << 1 | place >> 8); if (extra) o.u8(place); }); });
      }
    }
    return new Lane(t, codec, rate, samples, o.done());
  }
}
const plain = (s, drawn) => { let t = s; if (drawn) { const p = s.split(","); t = (p.length > 8 ? p.slice(8).join(",") : s).replace(/\\[Nn]/g, "\n").replace(/\\h/g, " "); } return t.replace(/\{[^}]*\}/g, "").replace(/<[^>]*>/g, "").split("\n").map(x => x.trim()).filter(Boolean).join("\n"); };

/** La película partida en pedazos de unos 4 segundos, siempre donde hay un cuadro completo. */
export class Film {
  close() { for (const lane of this.lanes?.values() || []) lane.turner?.close(); this.lanes?.clear(); this.mkv?.file?.cancelWarm(); }
  static async open(file, head, works, signal) {
    const f = new Film(), m = f.mkv = await Mkv.open(file, head, signal); f.video = Lane.video(m.video); if (!f.video) throw new Mal(NOT_MKV); f.blind = !works(f.video.mime); // el navegador no trae ese formato: hay que pedirla convertida
    f.pieces = []; let a = m.cues[0]; for (const c of m.cues.slice(1)) if (c.time - a.time >= 4 && m.duration - c.time > 1) { f.pieces.push({ from: a, to: c }); a = c; } f.pieces.push({ from: a, to: null });
    f.texts = m.tracks.filter(t => t.sort === "text" && t.codec.startsWith("S_TEXT") && !t.squeezed); f.said = new Map(f.texts.map(t => [t.number, []]));
    f.turned = new Set(); f.sounds = m.tracks.filter(t => { if (t.sort !== "audio") return false; const route = audioRoute(t, works); if (route === "wasm") f.turned.add(t.number); return !!route; }); f.mute = !m.tracks.some(t => t.sort === "audio"); f.works = works; f.lanes = new Map(); f.kept = null;
    if (f.blind) { f.sounds = m.tracks.filter(t => t.sort === "audio"); return f; }
    if (!f.sounds.length && !f.mute) throw new Mal("La página no puede abrir el audio de esta versión. Prueba con otra."); return f;
  }
  get duration() { return this.mkv.duration; }
  prefetch(n, signal) {
    const p = this.pieces[n]; if (!p || !this.mkv.file) return;
    const end = p.to ? p.to.cluster + (p.to.inside ?? 65536) + 16 : this.mkv.end;
    this.mkv.file.warm(p.from.cluster, end - p.from.cluster, signal);
  }
  index(t) { let a = 0, z = this.pieces.length - 1; while (a < z) { const k = (a + z + 1) >> 1; if (this.pieces[k].from.time <= t + 0.001) a = k; else z = k - 1; } return a; }
  async bytes(n, signal) { if (this.kept && this.kept.n === n) return this.kept; const p = this.pieces[n], end = p.to ? Math.min(this.mkv.end, p.to.cluster + (p.to.inside === null ? 65536 : p.to.inside) + 16) : this.mkv.end, b = await this.mkv.file.read(p.from.cluster, Math.min(2e8, end - p.from.cluster), signal); return this.kept = { n, b, end: p.from.cluster + b.length }; }
  /** Cómo se anuncia un audio; el Dolby lo dice en su primer cuadro. */
  async lane(number, n, signal) {
    if (this.lanes.has(number)) return this.lanes.get(number); const t = this.sounds.find(x => x.number === number); if (!t) return null; let first = null;
    if (!t.codec.startsWith("A_AAC")) for (const k of [n, n + 1, 0]) if (!first && this.pieces[k]) { const { b } = await this.bytes(k, signal); walk(b, x => { if (x.track === number && x.frames[0]) { const [a, z] = x.frames[0]; first = t.strip.length ? join(t.strip, b.subarray(a, z)) : b.slice(a, z); return false; } }); }
    // Para convertirlo hacen falta varios cuadros: el TrueHD sólo dice cómo está hecho cada cierto tiempo
    const some = []; if (this.turned.has(number)) { const { b } = await this.bytes(this.pieces[n] ? n : 0, signal); walk(b, x => { if (x.track === number) for (const [a, z] of x.frames) some.push(b.slice(a, z)); return some.length < 260; }); }
    const l = this.turned.has(number) ? await Lane.turned(t, some) : Lane.audio(t, first); if (signal?.aborted) { l?.turner?.close(); throw signal.reason; } if (!l || !this.works(l.mime)) { l?.turner?.close(); throw new Mal("La página no puede abrir el audio de esta versión. Prueba con otra."); } this.lanes.set(number, l); return l;
  }
  /** Baja el pedazo y lo arma. */
  async piece(n, sound, signal) {
    const p = this.pieces[n], { scale } = this.mkv, v = this.video.track, unit = scale / 1e9; let { b, end } = await this.bytes(n, signal), frames, heard, said;
    this.prefetch(n + 1, signal);
    for (let round = 0; round < 12; round++) {
      frames = []; heard = []; said = []; let open = n === 0, closed = false;
      walk(b, k => {
        if (k.track === v.number && k.key) { if (p.to && k.tick >= p.to.tick) { closed = true; return false; } if (k.tick >= p.from.tick) open = true; } if (!open) return true;
        if (k.track === v.number) for (const [a, z] of k.frames) frames.push({ tick: k.tick, key: k.key, a, z }); else if (sound && k.track === sound.track.number) for (const [a, z] of k.frames) heard.push({ tick: k.tick, a, z });
        else if (this.said.has(k.track) && k.frames[0]) { const t = this.texts.find(x => x.number === k.track), [a, z] = k.frames[0], raw = t.strip.length ? join(t.strip, b.subarray(a, z)) : b.subarray(a, z), s = plain(new TextDecoder().decode(raw), /(ASS|SSA)$/.test(t.codec)); if (s) said.push([k.track, { start: k.tick * unit, end: k.tick * unit + (k.long === null ? 3000 : k.long) * unit, text: s }]); }
        return true;
      });
      // Algunos archivos no dicen en qué punto del bloque está el cuadro: se lee un poco más hasta dar con él
      if (closed || !p.to || p.to.inside !== null || end >= this.mkv.end) break; const more = await this.mkv.file.read(end, 1e6, signal); if (!more.length) break; b = join(b, more); end += more.length;
    }
    this.kept = null; if (!frames.length) throw new Mal(NO_NET);
    for (const [k, c] of said) { const l = this.said.get(k); if (!l.some(x => x.start === c.start && x.text === c.text)) { l.push(c); l.sort((x, y) => x.start - y.start); } }
    // El MKV dice cuándo se ve cada cuadro; falta cuándo se decodifica: los mismos tiempos, en orden
    const clock = scale * 90000 / 1e9, usual = v.frame ? v.frame * 90000 / 1e9 : 0, time = t => { const x = t * clock; if (!usual) return Math.round(x); const y = Math.round(x / usual) * usual; return Math.round(Math.abs(y - x) <= clock * 1.01 ? y : x); };
    const shown = frames.map(f => time(f.tick)), order = shown.slice().sort((x, y) => x - y), last = usual ? Math.round(usual) : order.length > 1 ? order[order.length - 1] - order[order.length - 2] : 3750;
    const video = this.video.piece(n, order[0], frames.map((f, i) => ({ a: f.a, z: f.z, key: f.key, long: i + 1 < order.length ? order[i + 1] - order[i] : last, shift: shown[i] - order[i] })), b); let audio = null;
    if (sound && sound.turner && heard.length) { const x = sound.turner.piece(n, heard[0].tick * unit, heard.map(h => b.subarray(h.a, h.z)), sound.scale); if (x.list.length) audio = sound.piece(n, x.from, x.list, x.bytes); }
    else if (sound && heard.length) { const x = heard[0].tick * unit * sound.scale, y = Math.round(x / sound.samples) * sound.samples; audio = sound.piece(n, Math.max(0, Math.round(Math.abs(y - x) <= sound.scale * 0.0015 ? y : x)), heard.map(h => ({ a: h.a, z: h.z, long: sound.samples })), b); }
    return { video, audio };
  }
}

// Read ordinary, non-fragmented MP4 sample tables for files with Dolby/DTS audio.
// Video is remuxed without re-encoding. The same stereo decoder handles its audio.
const ascii = (b, p, n = 4) => String.fromCharCode(...b.subarray(p, p + n));
function atoms(b, start = 0, end = b.length) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  for (let p = start; p + 8 <= end;) {
    let size = v.getUint32(p), head = 8;
    if (size === 1 && p + 16 <= end) { size = Number(v.getBigUint64(p + 8)); head = 16; }
    if (!size) size = end - p;
    if (!Number.isSafeInteger(size) || size < head || p + size > end) break;
    out.push({ type: ascii(b, p + 4), start: p, body: p + head, end: p + size }); p += size;
  }
  return out;
}
const child = (b, a, name) => a && atoms(b, a.body, a.end).find(x => x.type === name);
function sampleEntryType(b, trak) {
  const mdia = child(b, trak, "mdia"), handler = child(b, mdia, "hdlr");
  if (!handler || ascii(b, handler.body + 8) !== "soun") return null;
  const stbl = child(b, child(b, mdia, "minf"), "stbl"), stsd = child(b, stbl, "stsd");
  return stsd && atoms(b, stsd.body + 8, stsd.end)[0]?.type;
}
const mp4Audio = { "ac-3": "A_AC3", "ec-3": "A_EAC3", dtsc: "A_DTS", dtsh: "A_DTS", dtsl: "A_DTS", mlpa: "A_TRUEHD" };
export function audioRoute(track, works) {
  if (works('audio/mp4; codecs="flac"') && canTurn(track)) return "wasm";
  if (!Lane.canSend(track)) return null;
  const codec = track.codec.startsWith("A_AC3") ? "ac-3" : track.codec.startsWith("A_EAC3") ? "ec-3" : "";
  return !codec || works('audio/mp4; codecs="' + codec + '"') ? "native" : null;
}
const mp4Video = { avc1: ["V_MPEG4/ISO/AVC", "avcC"], avc3: ["V_MPEG4/ISO/AVC", "avcC"],
  hvc1: ["V_MPEGH/ISO/HEVC", "hvcC"], hev1: ["V_MPEGH/ISO/HEVC", "hvcC"], av01: ["V_AV1", "av1C"] };

function mp4Track(b, trak, number) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u = p => v.getUint32(p), h = p => v.getUint16(p);
  const mdia = child(b, trak, "mdia"), mdhd = child(b, mdia, "mdhd"), handler = child(b, mdia, "hdlr");
  const stbl = child(b, child(b, mdia, "minf"), "stbl"), stsd = child(b, stbl, "stsd");
  if (!mdhd || !handler || !stsd) return null;
  const sort = { vide: "video", soun: "audio" }[ascii(b, handler.body + 8)];
  if (!sort) return null;
  const entry = atoms(b, stsd.body + 8, stsd.end)[0]; if (!entry) return null;
  const scale = u(mdhd.body + (b[mdhd.body] === 1 ? 20 : 12));
  if (!scale) return null;
  const lang = h(mdhd.body + (b[mdhd.body] === 1 ? 32 : 20));
  const language = String.fromCharCode(96 + (lang >> 10 & 31), 96 + (lang >> 5 & 31), 96 + (lang & 31));
  const t = { number, sort, scale, language, strip: new Uint8Array(), entry: b.slice(entry.start, entry.end),
    codec: mp4Audio[entry.type] || entry.type, channels: sort === "audio" ? h(entry.body + 16) : null };
  if (sort === "video") {
    const spec = mp4Video[entry.type]; if (!spec) return null;
    const config = atoms(b, entry.body + 78, entry.end).find(x => x.type === spec[1]); if (!config) return null;
    Object.assign(t, { codec: spec[0], setup: b.slice(config.body, config.end), width: h(entry.body + 24),
      height: h(entry.body + 26), dolby: new Uint8Array() });
  }
  const stsz = child(b, stbl, "stsz"), stts = child(b, stbl, "stts"), stsc = child(b, stbl, "stsc");
  const offsets = child(b, stbl, "stco") || child(b, stbl, "co64");
  if (!stsz || !stts || !stsc || !offsets) return null;
  const fixed = u(stsz.body + 4), count = u(stsz.body + 8);
  if (!count || count > 2000000) return null;
  const samples = Array.from({ length: count }, (_, i) => ({ size: fixed || u(stsz.body + 12 + i * 4), key: true }));
  const runs = (box, f) => { if (!box) return; const n = u(box.body + 4); if (n > count + 1) throw new Mal("Invalid MP4 table."); for (let i = 0; i < n; i++) f(box.body + 8 + i * 8, i); };
  let at = 0, tick = 0;
  runs(stts, p => { const n = u(p), delta = u(p + 4); if (n > count - at || !delta) throw new Mal("Invalid MP4 timing.");
    for (let i = 0; i < n; i++) { Object.assign(samples[at++], { dts: tick, duration: delta, shift: 0 }); tick += delta; } });
  if (at !== count) return null;
  const ctts = child(b, stbl, "ctts"); at = 0;
  runs(ctts, p => { const n = u(p), shift = b[ctts.body] === 1 ? v.getInt32(p + 4) : u(p + 4);
    if (n > count - at) throw new Mal("Invalid MP4 timing."); for (let i = 0; i < n; i++) samples[at++].shift = shift; });
  const stss = child(b, stbl, "stss");
  if (stss) { for (const s of samples) s.key = false; const n = u(stss.body + 4);
    for (let i = 0; i < n; i++) { const s = samples[u(stss.body + 8 + i * 4) - 1]; if (s) s.key = true; } }
  const chunks = []; runs(stsc, p => chunks.push([u(p), u(p + 4)]));
  const total = u(offsets.body + 4), wide = offsets.type === "co64"; at = 0; let run = 0;
  if (total > count || !chunks.length) return null;
  for (let c = 0; c < total && at < count; c++) {
    while (run + 1 < chunks.length && chunks[run + 1][0] <= c + 1) run++;
    let pos = wide ? Number(v.getBigUint64(offsets.body + 8 + c * 8)) : u(offsets.body + 8 + c * 4);
    for (let j = 0; j < chunks[run][1] && at < count; j++) { const s = samples[at++]; s.pos = pos; pos += s.size; }
  }
  if (at !== count) return null;
  return Object.assign(t, { samples, duration: tick / scale });
}

export class Mp4Film extends Film {
  static async open(file, head, works, signal) {
    if (ascii(head, 4) !== "ftyp") return null;
    let moov = null, pos = 0;
    for (let i = 0; i < 1000; i++) {
      const h = pos + 16 <= head.length ? head.subarray(pos, pos + 16) : await file.read(pos, 16, signal);
      if (h.length < 8) return null;
      const v = new DataView(h.buffer, h.byteOffset, h.byteLength);
      let size = v.getUint32(0), type = ascii(h, 4);
      if (size === 1 && h.length >= 16) size = Number(v.getBigUint64(8));
      if (!Number.isSafeInteger(size) || size < 8) return null;
      if (type === "moof") return null;
      if (type === "moov") {
        if (size > 32e6) throw new Mal("MP4 index is too large.");
        moov = pos + size <= head.length ? head.slice(pos, pos + size) : await file.read(pos, size, signal); break;
      }
      pos += size;
      if (file.size && pos >= file.size) return null;
    }
    if (!moov) return null;
    const root = atoms(moov)[0]; if (!root) return null;
    const traks = atoms(moov, root.body, root.end).filter(x => x.type === "trak");
    if (!traks.some(x => mp4Audio[sampleEntryType(moov, x)])) return null;
    if (child(moov, root, "mvex")) throw new Mal("El audio de este MP4 fragmentado no se puede convertir aquí. Prueba con otra versión.");
    const tracks = traks
      .map((x, i) => mp4Track(moov, x, i + 1)).filter(Boolean);
    if (!tracks.some(t => t.sort === "audio" && canTurn(t))) return null;
    const video = tracks.find(t => t.sort === "video"), f = new Mp4Film();
    if (!video) throw new Mal("MP4 video codec is unsupported.");
    f.video = Lane.video(video); if (!f.video || !works(f.video.mime)) throw new Mal("MP4 video codec is unsupported.");
    f.video.entry = video.entry; f.video.scale = video.scale;
    f.file = file; f.vtrack = video; f.sounds = tracks.filter(t => t.sort === "audio" && canTurn(t));
    if (!works('audio/mp4; codecs="flac"')) throw new Mal("Stereo FLAC playback is unsupported.");
    f.turned = new Set(f.sounds.map(t => t.number)); f.works = works; f.lanes = new Map();
    f.mkv = { tracks, duration: video.duration }; f.texts = []; f.said = new Map(); f.container = "MP4";
    f.pieces = []; let last = 0;
    for (const s of video.samples) if (s.key && s.dts / video.scale - last >= 4) {
      f.pieces.push({ from: { time: last }, to: { time: s.dts / video.scale } }); last = s.dts / video.scale;
    }
    f.pieces.push({ from: { time: last }, to: null }); return f;
  }
  async sampleBytes(track, from, to, signal) {
    const samples = track.samples.filter(s => s.dts / track.scale >= from - 0.000001 && s.dts / track.scale < to - 0.000001);
    if (!samples.length) return { samples, bytes: new Uint8Array(), base: 0 };
    const base = samples[0].pos, end = samples[samples.length - 1].pos + samples[samples.length - 1].size;
    if (end - base > 2e8) throw new Mal("MP4 fragment is too large.");
    const bytes = await this.file.read(base, end - base, signal);
    if (bytes.length !== end - base) throw new Mal(NO_NET);
    return { samples, bytes, base };
  }
  async lane(number, n, signal) {
    if (this.lanes.has(number)) return this.lanes.get(number);
    const t = this.sounds.find(x => x.number === number); if (!t) return null;
    const s = t.samples.slice(0, 64), first = s[0], last = s[s.length - 1];
    const bytes = await this.file.read(first.pos, last.pos + last.size - first.pos, signal);
    const frames = s.map(x => bytes.subarray(x.pos - first.pos, x.pos - first.pos + x.size));
    const lane = await Lane.turned(t, frames); if (signal?.aborted) { lane?.turner?.close(); throw signal.reason; } if (!lane || !this.works(lane.mime)) { lane?.turner?.close(); throw new Mal("Audio conversion failed."); }
    this.lanes.set(number, lane); return lane;
  }
  async piece(n, sound, signal) {
    const p = this.pieces[n], from = p.from.time, to = p.to?.time ?? Infinity;
    const v = await this.sampleBytes(this.vtrack, from, to, signal);
    if (!v.samples.length) throw new Mal(NO_NET);
    const video = this.video.piece(n, v.samples[0].dts, v.samples.map(s => ({
      a: s.pos - v.base, z: s.pos - v.base + s.size, long: s.duration, shift: s.shift, key: s.key
    })), v.bytes);
    let audio = null;
    if (sound) {
      const t = this.sounds.find(x => x.number === sound.track.number), a = await this.sampleBytes(t, from, to, signal);
      if (a.samples.length) {
        const frames = a.samples.map(s => a.bytes.subarray(s.pos - a.base, s.pos - a.base + s.size));
        const x = sound.turner.piece(n, a.samples[0].dts / t.scale, frames, sound.scale);
        if (x.list.length) audio = sound.piece(n, x.from, x.list, x.bytes);
      }
    }
    return { video, audio };
  }
}
