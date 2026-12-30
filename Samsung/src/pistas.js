// Escoge y nombra pistas de audio y subtítulos: solo español, inglés y el idioma original.
import { Net, Trouble, Version, each, unique } from "./nucleo.js";

export const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const SPEECH = [["latino", "Español latino"], ["ingles", "Inglés"], ["original", "Idioma original"]];
const T = (code, name, forms) => ({ code, name, forms: forms.split(" ") });
const TONGUES = [T("es", "Español", "spa esp spanish espanol castellano castilian latino latam"), T("en", "Inglés", "eng english ingles"), T("ja", "Japonés", "jpn jap japanese japones"), T("ko", "Coreano", "kor korean coreano"), T("fr", "Francés", "fre fra french frances"),
  T("pt", "Portugués", "por portuguese portugues"), T("de", "Alemán", "ger deu german aleman"), T("it", "Italiano", "ita italian italiano"), T("zh", "Chino", "chi zho chinese chino mandarin cantonese cn"), T("ru", "Ruso", "rus russian ruso"), T("hi", "Hindi", "hin hindi"),
  T("tr", "Turco", "tur turkish turco"), T("sv", "Sueco", "swe swedish sueco"), T("da", "Danés", "dan danish danes"), T("no", "Noruego", "nor nob norwegian noruego"), T("pl", "Polaco", "pol polish polaco"), T("th", "Tailandés", "tha thai tailandes"), T("ar", "Árabe", "ara arabic arabe"), T("nl", "Neerlandés", "dut nld dutch")];
const EXTRA = /coment|comment|audio ?desc|descrip/, FORCED = /forced|forzad/;

/** Una pista es { id, name, code, mute }. mute: su formato no suena en esta tele. */
export const Pick = {
  language(t) {
    if (t.code) { const c = plain(t.code).split(/[-_]/)[0], f = TONGUES.find(x => x.code === c || x.forms.includes(c)); if (f) return f.code; }
    for (const w of plain(t.name).split(/[^a-z]+/)) if (w.length > 2) { const f = TONGUES.find(x => x.forms.includes(w)); if (f) return f.code; }
    return null;
  },
  /** 2: latino; 1: no dice; 0: de España. */
  variant(t) {
    const n = plain(t.name).replace("castilian", ""), c = plain(t.code);
    if (/419$|-mx$/.test(c) || /latin|latam|\blat\b|mexic/.test(n)) return 2; return /-es$/.test(c) || /castellano|espana|spain|europe/.test(n) ? 0 : 1;
  },
  /** Si no hay ninguna conocida quedan todas numeradas, o con strict solo las que no dicen su idioma. */
  tidy(all, keep = null, strict = false) {
    const known = all.map(t => [t, Pick.language(t)]).filter(([, l]) => l && (l === "es" || l === "en" || l === keep));
    if (!known.length) { const l = strict ? all.filter(t => !Pick.language(t)) : all; return l.map((t, i) => ({ id: t.id, name: l.length === 1 ? "Única pista" : `Pista ${i + 1}`, mute: t.mute })); }
    const mixed = new Set(known.filter(x => x[1] === "es").map(x => Pick.variant(x[0]))).size > 1, used = {};
    return known.map(([t, code]) => {
      let n = TONGUES.find(x => x.code === code).name; const x = plain(t.name); if (code === "es" && mixed) n += [" de España", "", " latino"][Pick.variant(t)];
      n += /coment|comment/.test(x) ? " (comentarios)" : /audio ?desc|descrip/.test(x) ? " (audiodescripción)" : FORCED.test(x) ? " (forzados)" : /\bsdh\b|sordos|hearing/.test(x) ? " (para sordos)" : "";
      used[n] = (used[n] || 0) + 1; return { id: t.id, name: used[n] > 1 ? `${n} ${used[n]}` : n, mute: t.mute };
    });
  },
  /** En español gana siempre el latino, luego el que no dice de dónde es y al final el de España. Las que no suenan aquí, solo si no hay otra. */
  audio(l, prefer, original) {
    const main = l.filter(t => !EXTRA.test(plain(t.name))), id = x => x ? x.id : null, some = t => (t.mute ? 1 : 0);
    const first = c => c ? id(main.filter(t => Pick.language(t) === c).sort((a, b) => some(a) - some(b) || a.id - b.id)[0]) : null;
    const es = id(main.filter(t => Pick.language(t) === "es").sort((a, b) => some(a) - some(b) || Pick.variant(b) - Pick.variant(a) || a.id - b.id)[0]), or = (...x) => { for (const v of x) if (v !== null) return v; return null; };
    return prefer === "ingles" ? or(first("en"), first(original), es) : prefer === "original" ? or(first(original), first("en"), es) : or(es, first(original), first("en"));
  },
  /** Los subtítulos en español que se ponen solos cuando el audio no lo está. */
  spanish(l) { const t = l.filter(x => Pick.language(x) === "es" && !FORCED.test(plain(x.name))).sort((a, b) => Pick.variant(b) - Pick.variant(a) || a.id - b.id)[0]; return t ? t.id : null; },
  /** La que se abre sola: primero el idioma y, en ese idioma, la mejor calidad. 4K Latino, 1080p Latino, 4K Inglés, 1080p Inglés. Si en Ajustes escogiste otro audio, el inglés va antes. */
  best(v, prefer = "latino") {
    const latin = prefer === "latino", points = x => { const n = x.name.toLowerCase(), voice = Version.latino(x) ? (latin ? 4 : 2) : /ingl|english/.test(n) ? (latin ? 3 : 4) : /varios/.test(n) ? (latin ? 2 : 3) : 1; return (x.doubt ? -100 : 0) + (!x.limit ? 0 : x.limit.turns ? -6 : -200) + voice * 10 + (/4k|2160/.test(n) ? 4 : /2k|1440/.test(n) ? 3 : /1080/.test(n) ? 2 : /720/.test(n) ? 1 : 0); };
    return v.reduce((a, x) => !a || points(x) > points(a) ? x : a, null);
  },
};

// OpenSubtitles

const bag = s => new Set(String(s).toLowerCase().split(/[\s._\-\[\](){}+,:;'"!¡?¿&/\\]+/).filter(Boolean));
function source(s) { const w = bag(s), any = l => l.split(" ").some(x => w.has(x)); return any("web webrip webdl hmax amzn nf dsnp") ? "web" : any("bluray bdrip brrip remux bdremux uhd") || /blu-ray/i.test(s) ? "bluray" : any("dvd dvdrip") ? "dvd" : any("hdtv dsr") ? "tv" : null; }
const TAGS = /<[^>]+>|\{\\[^}]*\}/g, ADS = /opensubtitles|osdb\.link|subdivx|www\.[a-z0-9-]+\.(com|org|net)/i;
export const Subs = {
  hit(o) {
    if (!o.url) return null; const h = { id: String(o.id || o.url), url: o.url, lang: o.lang || "", file: o.subtitleFileName || "", release: o.movieReleaseName || "", group: o.releaseGroup || "", format: o.releaseFormat || "" };
    h.spanish = ["spa", "spl", "es"].includes(h.lang); h.latino = h.spanish && (h.lang === "spl" || /latin|latam|es-419|es-mx|(^|[ ._\-[(])lat([ ._\-\])]|$)/.test(plain(h.file + " " + h.release))); h.label = h.latino ? "Español latino" : h.spanish ? "Español" : "Inglés"; return h;
  },
  /** Mismo grupo y mismo origen suelen estar en sincronía. */
  score(h, filename) {
    const t = plain(h.file + " " + h.release), f = bag(filename), mine = bag(h.file + " " + h.release), a = source(filename), b = source(`${h.format} ${h.file} ${h.release}`); let s = 0;
    if (h.group && f.has(h.group.toLowerCase())) s += 60; if (a && b) s += a === b ? 35 : -10; s += Math.min(30, Array.from(f).filter(w => mine.has(w)).length * 3);
    if (h.latino) s += 45; else if (/castellano|espana|spain|es-es|european/.test(t)) s -= 15; return FORCED.test(t) ? s - 200 : s; // los forzados solo traducen letreros
  },
  rank(all, filename) { const top = (l, n) => unique(l.map(h => [h, Subs.score(h, filename)]).sort((a, b) => b[1] - a[1]).map(x => x[0]), h => h.url).slice(0, n); return top(all.filter(h => h.spanish), 8).concat(top(all.filter(h => h.lang === "eng" || h.lang === "en"), 3)); },
  async find(kind, videoID, filename) {
    if (!videoID.startsWith("tt")) return [];
    const r = await Net.send(`https://opensubtitles-v3.strem.io/subtitles/${kind}/${encodeURIComponent(videoID).replace(/%3A/g, ":")}.json`); if (r.code !== 200) throw new Trouble("server", "No se pudieron cargar");
    let o; try { o = JSON.parse(r.text); } catch (e) { throw new Trouble("data", "No se pudieron cargar"); } return Subs.rank(each(o.subtitles, Subs.hit), filename);
  },
  async cues(h) { const r = await Net.send(h.url, { raw: true }), c = r.code === 200 ? Subs.parse(Subs.text(r.bytes)) : []; if (!c.length) throw new Trouble("data", "No se pudieron cargar"); return c; },
  /** Los que traen muy pocas líneas solo traducen letreros. */
  async firstComplete(hits, kind) { for (const h of hits.slice(0, 5)) try { const c = await Subs.cues(h); if (c.length >= (kind === "movie" ? 200 : 90)) return { hit: h, cues: c }; } catch (e) { /* el que sigue */ } return null; },
  text(b) { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("windows-1252").decode(b); } },
  /** Entiende SRT y VTT, y limpia etiquetas de formato. */
  parse(s) {
    const l = s.replace(/\uFEFF/g, "").replace(/\r\n?/g, "\n").split("\n"), out = []; let i = 0;
    const time = t => { const p = t.trim().split(" ")[0].replace(",", ".").split(":").map(x => x === "" ? NaN : Number(x)); return p.length < 2 || p.length > 3 || p.some(isNaN) ? null : p.reduce((a, b) => a * 60 + b, 0); };
    while (i < l.length) {
      const p = l[i++].split("-->"); if (p.length !== 2) continue; const a = time(p[0]), b = time(p[1]); if (a === null || b === null || b <= a) continue; const body = [];
      while (i < l.length && l[i].trim()) { if (l[i].includes("-->")) { if (/^\d+$/.test(body[body.length - 1] || "")) body.pop(); break; } body.push(l[i++].trim()); }
      const t = Subs.clean(body.join("\n")); if (t && !ADS.test(t)) out.push({ start: a, end: b, text: t });
    }
    return out.sort((a, b) => a.start - b.start);
  },
  clean: t => t.replace(/<br\s*\/?>/gi, "\n").replace(TAGS, "").replace(/\\N/g, "\n").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").trim(),
  /** Lo que se lee en ese segundo (puede haber dos a la vez). */
  line(t, c) { let lo = 0, hi = c.length; while (lo < hi) { const m = lo + hi >> 1; if (c[m].start <= t) lo = m + 1; else hi = m; } return c.slice(Math.max(0, lo - 4), lo).filter(x => x.end > t).map(x => x.text).join("\n") || null; },
};

// La tele solo dice "spa" en cada pista. Para saber cuál es la latina se leen los nombres que trae el archivo MKV.

const vint = (d, p, keep) => { const b = d[p]; if (!b) return null; let n = 1, m = 128; while (!(b & m)) { m >>= 1; n++; } let v = keep ? b : b & (m - 1); let all = !keep && v === m - 1; for (let i = 1; i < n; i++) { v = v * 256 + d[p + i]; if (d[p + i] !== 255) all = false; } return { v: all ? Infinity : v, n }; };
/** Regresa las pistas en orden: { type: "AUDIO" | "TEXT" | "VIDEO", name, code, codec, forced }. */
export function mkvTracks(d) {
  if (!(d[0] === 0x1a && d[1] === 0x45 && d[2] === 0xdf && d[3] === 0xa3)) return null;
  const out = [], str = (a, b) => { let e = b; while (e > a && !d[e - 1]) e--; try { return decodeURIComponent(escape(String.fromCharCode(...d.subarray(a, e)))); } catch (x) { return String.fromCharCode(...d.subarray(a, e)); } }; let whole = false;
  const walk = (p, end, f) => { while (p < end - 1) { const i = vint(d, p, true); if (!i) return; const s = vint(d, p + i.n); if (!s) return; const a = p + i.n + s.n, b = s.v === Infinity ? end : a + s.v; if (f(i.v, a, Math.min(b, end), b <= end) === false) return; p = b; } };
  walk(0, d.length, (id, a, b) => { if (id !== 0x18538067) return; walk(a, d.length, (id2, a2, b2, full) => {
    if (id2 === 0x1f43b675) return false; if (id2 !== 0x1654ae6b) return; whole = full;
    walk(a2, b2, (id3, a3, b3) => { if (id3 !== 0xae) return; const t = { type: "", name: "", code: null, codec: "", forced: false }; let lang = null, better = null;
      walk(a3, b3, (k, x, y) => { if (k === 0x83) t.type = { 1: "VIDEO", 2: "AUDIO", 17: "TEXT" }[d[x]] || ""; else if (k === 0x536e) t.name = str(x, y); else if (k === 0x22b59c) lang = str(x, y); else if (k === 0x22b59d) better = str(x, y); else if (k === 0x86) t.codec = str(x, y); else if (k === 0x55aa) t.forced = d[y - 1] === 1; });
      t.code = better || lang; if (t.type) out.push(t); }); return false; }); return false; });
  return whole ? out : null;
}
const MUTE = /^A_(DTS|TRUEHD|FLAC|MLP)/;
/** Junta lo que dice la tele con lo que dice el archivo. */
export function matchTracks(tele, file, type) {
  const mine = tele.filter(t => t.type === type), f = file ? file.filter(t => t.type === type) : [];
  const l = f.length === mine.length ? f : f.filter(t => !MUTE.test(t.codec)).length === mine.length ? f.filter(t => !MUTE.test(t.codec)) : [];
  return mine.map((t, i) => { const x = l[i]; return x ? { id: t.id, name: x.name + (x.forced && !FORCED.test(plain(x.name)) ? " forced" : ""), code: x.code || t.code, mute: MUTE.test(x.codec) || !!t.mute } : t; });
}
/** Los primeros bytes del archivo y su dirección final. Si el servidor no sabe mandar pedazos se corta ahí, para no bajarlo completo. */
export function head(url, n, wait = 12000) {
  return new Promise(ok => {
    const x = new XMLHttpRequest(); let done = false; const end = v => { if (!done) { done = true; ok(v); } };
    x.open("GET", url, true); x.responseType = "arraybuffer"; x.timeout = wait; x.setRequestHeader("Range", `bytes=0-${n - 1}`);
    x.onreadystatechange = () => { if (x.readyState === 2 && x.status !== 206) { end({ url: x.status === 200 ? x.responseURL : null, bytes: null }); x.abort(); } };
    x.onload = () => end({ url: x.responseURL, bytes: new Uint8Array(x.response || 0) }); x.onerror = x.ontimeout = x.onabort = () => end({ url: null, bytes: null });
    try { x.send(); } catch (e) { end({ url: null, bytes: null }); }
  });
}
/** Las pistas del archivo; null si no es MKV o no se pudo leer. */
export async function fileTracks(url, first) {
  const a = first || await head(url, 262144); if (!a.bytes || a.bytes[0] !== 0x1a) return null;
  return mkvTracks(a.bytes) || (await head(a.url || url, 4194304).then(b => b.bytes && mkvTracks(b.bytes)));
}
