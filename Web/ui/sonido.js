// El audio que este navegador no trae (Dolby, DTS, TrueHD) se convierte aquí mismo a estéreo, conforme se va viendo. sonido.wasm sólo se baja si hace falta.
let kit = null;
const load = () => kit = kit || (typeof document === "undefined" ? import(new URL("sonido-module.js", self.location.href).href).then(m => m.default({ locateFile: f => new URL(f, self.location.href).href })) : new Promise((r, no) => { const s = document.createElement("script"); s.src = "sonido.js"; s.onload = () => window.Sonido({ locateFile: f => new URL(f, s.src).href }).then(r, no); s.onerror = no; document.head.append(s); })).catch(e => { kit = null; throw e; });
const KINDS = [["A_AC3", 0], ["A_EAC3", 1], ["A_DTS", 2], ["A_TRUEHD", 3], ["A_MLP", 4]], kindOf = t => { const k = KINDS.find(x => t.codec === x[0] || t.codec.startsWith(x[0] + "/")); return k ? k[1] : -1; };
export const canTurn = t => kindOf(t) >= 0 && !t.squeezed;

/** Un audio que se va convirtiendo. Los pedazos seguidos se pegan sin hueco. */
export class Turner {
  static async open(t) { const w = await load(), o = new Turner(); o.w = w; o.t = t; o.s = w._abre(kindOf(t)); if (!o.s) throw new Error("audio"); o.last = -2; o.end = 0; o.size = 65536; o.p = w._pide(o.size); return o; }
  close() { if (!this.s) return; this.w._suelta(this.p); this.w._cierra(this.s); this.s = this.p = 0; }
  /** frames: [bytes, …] */
  put(frames) { const w = this.w, { strip } = this.t; let n = 0; for (const f of frames) { const z = f.length + strip.length; if (z > this.size) { w._suelta(this.p); this.size = z * 2; this.p = w._pide(this.size); } w.HEAPU8.set(strip, this.p); w.HEAPU8.set(f, this.p + strip.length); w.HEAPU8.fill(0, this.p + z, this.p + z + 64); n = w._mete(this.s, this.p, z); } return n; }
  /** El ritmo se sabe hasta convertir algo. */
  async rate(frames) { this.put(frames); const r = this.w._ritmo(this.s); this.w._limpia(this.s); return r; }
  /** Convierte un pedazo. at: en qué segundo empieza. Contesta { from, list, bytes } en muestras. */
  piece(n, at, frames, rate) {
    const began = performance.now(), w = this.w, near = n === this.last + 1 && Math.abs(at * rate - this.end) < rate * 0.06; if (!near) w._limpia(this.s); const have = this.put(frames), from = near ? this.end : Math.max(0, Math.round(at * rate)), list = [], parts = []; let a = 0;
    for (let i = 0; i < have; i += 4096) { const k = Math.min(4096, have - i), z = w._cuadro(this.s, i, k, from + i), o = w._salida(this.s); parts.push(w.HEAPU8.slice(o, o + z)); list.push({ a, z: a + z, long: k }); a += z; }
    w._vacia(this.s); this.last = n; this.end = from + have; const bytes = new Uint8Array(a); a = 0; for (const x of parts) { bytes.set(x, a); a += x.length; } this.stats = { frames: frames.length, decodeMs: performance.now() - began }; return { from, list, bytes };
  }
}
