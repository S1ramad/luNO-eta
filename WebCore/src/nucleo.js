// Lo mismo que LunetaCore en Swift y que la app de Google TV: los nombres de los campos son los del addon y los de la base de datos.
import { generateKeyPairFromSeed, sharedKey } from "@stablelib/x25519";
import { ChaCha20Poly1305 } from "@stablelib/chacha20poly1305";
import { HKDF } from "@stablelib/hkdf";
import { SHA256 } from "@stablelib/sha256";
import { preview } from "./preview.js";
import { catalogProvider } from "./catalogs.js";
import { streamMetadata } from "./streams.js";

/** Un problema que se le puede contar a la persona. what: offline, signedOut, blocked, qrExpired, server, data. */
export class Trouble extends Error { constructor(what, message, detail = "") { super(message); this.what = what; this.detail = detail; } }

export const Net = {
  /** Regresa { code, text, url } o, con raw, { code, bytes }. */
  send(url, { method = "GET", headers = {}, body = null, raw = false, wait = 45000 } = {}) {
    return new Promise((ok, no) => {
      const x = new XMLHttpRequest(), off = () => no(new Trouble("offline", "No hay conexión. Revisa el internet e intenta de nuevo."));
      x.open(method, url, true); x.timeout = wait; if (raw) x.responseType = "arraybuffer";
      for (const k in headers) x.setRequestHeader(k, headers[k]);
      x.onerror = off; x.ontimeout = off; x.onabort = off;
      x.onload = () => ok({ code: x.status, text: raw ? "" : x.responseText, bytes: raw ? new Uint8Array(x.response || 0) : null, url: x.responseURL || url });
      try { x.send(body); } catch (e) { off(); }
    });
  },
};

const text = v => v === null || v === undefined || v === "" ? null : String(v);
const num = v => { const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v); return v === null || v === undefined || !isFinite(n) ? null : n; };
const list = v => Array.isArray(v) ? v : [];
const words = v => list(v).filter(x => x !== null && typeof x !== "object").map(String);
/** Ignora los elementos dañados en vez de fallar completa. */
export const each = (l, f) => { const out = []; for (const e of list(l)) if (e && typeof e === "object") try { const r = f(e); if (r) out.push(r); } catch (x) { /* dañado */ } return out; };
export const unique = (l, k) => { const s = new Set(); return l.filter(x => !s.has(k(x)) && s.add(k(x))); };
const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };

const PAD = n => (n < 10 ? "0" : "") + n;
export const Times = { read: s => { const t = Date.parse(String(s).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")); return isNaN(t) ? null : t; }, write: t => new Date(t).toISOString() };
export function clock(s) { s = Math.max(0, isFinite(s) ? Math.floor(s) : 0); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${PAD(m)}:${PAD(s % 60)}` : `${m}:${PAD(s % 60)}`; }
export function leftText(p, d) { const l = Math.max(1, Math.round((d - p) / 60)); return l >= 60 ? `${Math.floor(l / 60)} h ${l % 60} min` : `${l} min`; }
const bytes = n => crypto.getRandomValues(new Uint8Array(n));
export function uuid() { const b = bytes(16); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = Array.from(b, x => (x < 16 ? "0" : "") + x.toString(16)).join(""); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-"); }
/** TMDB entrega fondos gigantes en "original"; se pide el tamaño justo. */
export const sized = (u, s) => u && u.includes("image.tmdb.org/t/p/") ? u.replace(/\/t\/p\/[^/]+\//, `/t/p/${s}/`) : u;

// Títulos

export const Episode = {
  of: o => { const n = num(o.episode) || 0; return text(o.id) && { id: String(o.id), name: text(o.title) || text(o.name) || `Episodio ${n}`, season: num(o.season) || 0, number: n, overview: text(o.overview), thumbnail: text(o.thumbnail), released: text(o.released) }; },
  json: e => clean({ id: e.id, title: e.name, season: e.season, episode: e.number, overview: e.overview, thumbnail: e.thumbnail, released: e.released }),
  code: e => `T${e.season} E${e.number}`,
  /** ¿Ya se estrenó? Sin fecha se asume que sí. */
  isOut: e => { const t = e.released && Times.read(e.released); return !t || t <= Date.now(); },
};
const clean = o => { for (const k in o) if (o[k] === null || o[k] === undefined) delete o[k]; return o; };
export const Title = {
  of: o => text(o.id) && (o.type === "movie" || o.type === "series") ? {
    id: String(o.id), kind: o.type, name: text(o.name) || "Sin título", poster: text(o.poster), background: text(o.background), logo: text(o.logo), overview: text(o.description),
    year: text(o.releaseInfo), rating: text(o.imdbRating), runtime: text(o.runtime), genres: words(o.genres), cast: words(o.cast), episodes: each(o.videos, Episode.of), platforms: words(o.platforms), original: text(o.original) } : null,
  json: t => clean({ id: t.id, type: t.kind, name: t.name, poster: t.poster, background: t.background, logo: t.logo, description: t.overview, releaseInfo: t.year, imdbRating: t.rating, runtime: t.runtime, original: t.original,
    genres: t.genres || [], cast: t.cast || [], videos: (t.episodes || []).map(Episode.json), platforms: t.platforms || [] }),
  /** Ligero, para guardar: sin episodios. */
  summary: t => t.episodes && t.episodes.length ? { ...t, episodes: [] } : t,
  /** Los especiales (temporada 0) van al final. */
  seasons: t => { const s = Array.from(new Set((t.episodes || []).map(e => e.season))).sort((a, b) => a - b); return s.filter(n => n > 0).concat(s.filter(n => n <= 0)); },
  inSeason: (t, n) => (t.episodes || []).filter(e => e.season === n).sort((a, b) => a.number - b.number),
  after: (t, e) => { const l = [].concat(...Title.seasons(t).filter(n => n > 0).map(n => Title.inSeason(t, n))); const i = l.findIndex(x => x.id === e.id); return i < 0 ? null : l[i + 1] || null; },
  facts: t => [(t.genres || [])[0], t.year, t.runtime].filter(Boolean).join("  ·  "),
};
const lite = (id, kind, name, poster, year) => ({ id, kind, name, poster, year, background: null, logo: null, overview: null, rating: null, runtime: null, genres: [], cast: [], episodes: [], platforms: [], original: null });
export const Version = {
  of: o => { const u = text(o.url); if (!u || !/^https?:\/\//i.test(u)) return null; const h = o.behaviorHints || {}; const name = (text(o.name) || text(o.title) || "Ver").replace(/\n/g, " "), file = text(h.filename), meta = streamMetadata(o); return { name, url: u, filename: file, size: meta.size, meta, doubt: !!o.dudoso, limit: Version.limit(`${name} ${file}`, u) }; },
  /** Por qué este aparato no puede con un formato ({ text, turns }), si se sabe por el nombre del archivo. En las TVs no se marca nada. */
  limit: () => null,
  /** Las que aquí no se van a ver bien, al final. */
  last: l => l.filter(v => !v.limit || v.limit.turns).concat(l.filter(v => v.limit && !v.limit.turns)),
  /** Con qué se reconoce el archivo la próxima vez. Nunca el link, que trae tu acceso. */
  key: v => (v.filename || v.name).slice(0, 300),
  size: v => v.size <= 0 ? null : v.size >= 1e9 ? (v.size / 1e9).toFixed(1) + " GB" : Math.round(v.size / 1e6) + " MB",
  latino: v => /latino/i.test(v.name),
  /** Lo que ya había más lo que salió al buscar otra vez, latino primero. */
  merge(old, fresh) {
    const id = v => v.name + "|" + (v.filename || v.url) + "|" + v.size, have = new Set(fresh.map(id)), tongue = v => { const i = ["latino", "varios", "castellano", "ingl"].findIndex(x => v.name.toLowerCase().includes(x)); return i < 0 ? 4 : i; };
    return fresh.concat(old.filter(v => !have.has(id(v)))).map((v, i) => [tongue(v), i, v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  },
};

// Plataformas y listas

export const NEWEST = "Lo Más Nuevo";
const ORDER = [NEWEST, "Netflix", "Disney+", "HBO Max", "Prime Video", "Paramount+", "ViX", "Crunchyroll", "Apple TV+"];
export const Manifest = { of: o => {
  const catalogs = each(o.catalogs, c => text(c.id) && text(c.type) && text(c.name) && { id: c.id, type: c.type, name: c.name }), by = new Map();
  for (const c of catalogs) { const p = c.name.split(" · "); if (p.length === 2) { if (!by.has(p[0])) by.set(p[0], []); by.get(p[0]).push([p[1], c]); } }
  const shelves = Array.from(by, ([name, lists], i) => { const p = lists[0][1].id.split("."), n = ORDER.indexOf(name); return { name, lists, code: p.length === 3 && p[0] === "mix" ? p[1] : null, isNewest: name === NEWEST, at: n < 0 ? 100 + i : n }; }).sort((a, b) => a.at - b.at);
  return { name: text(o.name) || "Addon", catalogs, shelves, hasStreams: list(o.resources).some(r => (typeof r === "string" ? r : r && r.name) === "stream") };
} };

/** Las arma el addon con el mismo código. Con "on", solo lo de esa plataforma. */
export const lun = (kind, what, genre = "todo", on = null) => ({ id: `lun.${kind === "movie" ? "m" : "t"}.${what}.${genre}${on ? "." + on : ""}`, type: "Todo", name: "" });
const G = (id, name, only) => ({ id, name, movies: only !== "series", series: only !== "movie" });
export const Genres = [G("accion", "Acción"), G("comedia", "Comedia"), G("drama", "Drama"), G("terror", "Terror"), G("scifi", "Ciencia ficción"), G("romance", "Romance"), G("suspenso", "Suspenso"), G("animacion", "Animación"), G("anime", "Anime"),
  G("fantasia", "Fantasía"), G("crimen", "Crimen"), G("aventura", "Aventura"), G("familia", "Familia"), G("documentales", "Documentales"), G("coreanas", "Coreanas"), G("mexicanas", "Mexicanas"), G("independiente", "Independiente", "movie"),
  G("reality", "Reality", "series"), G("historia", "Historia"), G("guerra", "Guerra"), G("musica", "Música", "movie"), G("western", "Western")];
export const genreRows = g => [["Top 10 películas", "movie", "top", true], ["Top 10 series", "series", "top", true], ["Novedades en películas", "movie", "nuevo"], ["Novedades en series", "series", "nuevo"], ["Películas aclamadas por la crítica", "movie", "crit"],
  ["Series aclamadas por la crítica", "series", "crit"], ["Películas poco conocidas", "movie", "joyas"], ["Series poco conocidas", "series", "joyas"]].filter(r => r[1] === "movie" ? g.movies : g.series).map(([name, k, w, ranked]) => ({ name, catalog: lun(k, w, g.id), ranked: !!ranked }));
const CATS = { movie: [["suspenso", "Suspenso que te atrapa", "suspenso crimen"], ["comedia", "Para reírte un rato", "comedia"], ["accion", "Acción sin descanso", "accion aventura"], ["hechos", "Basadas en hechos reales", "historia drama guerra"], ["terror", "Terror para no dormir", "terror"],
    ["mente", "Ciencia ficción alucinante", "scifi"], ["romcom", "Comedias románticas", "romance comedia"], ["familia", "Para ver en familia", "familia animacion"], ["clasicos", "Clásicos que hay que ver", "drama crimen"]],
  series: [["maraton", "Terminadas, para maratonear", "drama suspenso"], ["crimen", "Crimen y misterio", "crimen suspenso"], ["comedias", "Series de comedia", "comedia"], ["miniseries", "Miniseries para un fin de semana", "drama historia"], ["fantasia", "Otros mundos", "fantasia scifi aventura"],
    ["kdrama", "Dramas coreanos", "romance drama"], ["anime", "Anime imperdible", "animacion anime"], ["drama", "Dramas que enganchan", "drama"]] };
/** Primero lo que más va con el perfil; el resto rota cada día. Alterna películas y series. */
export function categories(taste, day, on = null) {
  const sorted = k => CATS[k].map(([code, name, g], i, l) => { const best = Math.max(0, ...g.split(" ").map(x => taste.indexOf(x)).filter(n => n >= 0).map(n => 1 / (n + 1))); return [best + (i * 7 + day) % l.length / l.length * 0.3, { name, catalog: lun(k, "cat", code, on) }]; }).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  return zip(sorted("movie"), sorted("series"));
}
/** Una y una. */
export const zip = (a, b) => { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) { if (i < a.length) out.push(a[i]); if (i < b.length) out.push(b[i]); } return out; };

// Addon

const esc = s => encodeURIComponent(s).replace(/%3A/g, ":");
/** base puede traer la clave privada: nunca se imprime ni se registra. */
export class Addon {
  constructor(base) { this.base = base; }
  toString() { return "Addon"; }
  read(r) {
    if (r.code !== 200) throw new Trouble("server", r.code === 404 ? "El addon no encontró esto (404)." : `El addon respondió con un error (${r.code}). Intenta de nuevo.`);
    const o = parse(r.text); if (!o || typeof o !== "object") throw new Trouble("data", "El addon mandó datos que la app no entiende."); return o;
  }
  async get(path) { return this.read(await Net.send(this.base + path)); }
  async manifest() { return Manifest.of(await this.get("/manifest.json")); }
  async titles(c, skip = 0) { return unique(each((await this.get(`/catalog/${esc(c.type)}/${esc(c.id)}${skip ? `/skip=${skip}` : ""}.json`)).metas, Title.of), t => t.id); }
  async details(kind, id) { const o = (await this.get(`/meta/${kind}/${esc(id)}.json`)).meta, t = o && Title.of(o); if (!t) throw new Trouble("server", "El addon no encontró esto (404)."); return t; }
  /** videoID es el id de la película o del episodio (tt123:1:2). */
  /** luneta=1: solo archivos de ese título, no de otro que se llame igual. file: el que se estaba viendo. more: la búsqueda larga. Otros addons no hacen caso de esto. */
  async versions(kind, videoID, { file = null, more = false } = {}) { return Version.last(each((await this.get(`/stream/${kind}/${esc(videoID)}.json?luneta=1${more ? "&mas=1" : ""}${file ? "&mismo=" + encodeURIComponent(file) : ""}`)).streams, Version.of)); }
  search(q) { return q.trim() ? this.hits("/search/" + esc(q.trim())) : Promise.resolve([]); }
  /** Por título, por quien actúa o por quien dirige: { titles, people }. */
  async find(q) { const o = await Standard.get(`/luneta/buscar/${esc(q.trim())}.json`); return { titles: each(o.results, Addon.hit), people: each(o.people, Addon.person) }; }
  /** Lo más conocido de todos los tiempos, para escoger gustos. */
  wellKnown() { return this.hits("/popular"); }
  async hits(path) { return each((await this.get(path)).results, Addon.hit); }
  static hit(o) { return text(o.name) && num(o.id) !== null && lite("tmdb:" + o.id, o.t === "movie" ? "movie" : "series", o.name, sized(text(o.poster), "w500"), text(o.year)); }
  static person(o) { return text(o.name) && { key: num(o.id), name: o.name, role: text(o.role), photo: text(o.photo) }; }
  /** { cast, directors }. En una serie, directors trae a quien la creó y a quienes más episodios dirigieron. */
  async people(kind, id) { const o = await this.get(`/luneta/reparto/${kind}/${esc(id)}.json`); return { cast: each(o.cast, Addon.person), directors: each(o.directors, Addon.person) }; }
  async artist(key) { const o = await this.get(`/luneta/persona/${key}/aparte.json`); return { name: text(o.name) || "", photo: text(o.photo), bio: text(o.bio), born: text(o.born), died: text(o.died), place: text(o.place), movies: each(o.movies, Title.of), series: each(o.series, Title.of), directed: each(o.directed, Title.of), leads: !!o.leads }; }
  /** Las filas de su página. A quien se dedica a dirigir le va primero lo que dirigió. */
  static works(a) { const led = ["Dirigió", a.directed]; return [a.leads && led, ["Películas", a.movies], ["Series", a.series], !a.leads && led].filter(r => r && r[1].length); }
  /** Dónde van el resumen, la entrada y los créditos: [{ kind, from, to }], en segundos. to: null es hasta el final. */
  async skips(kind, id) { return each((await this.get(`/luneta/saltos/${kind}/${esc(id)}.json`)).skips, o => num(o.from) !== null && { kind: text(o.kind), from: num(o.from), to: num(o.to) }); }
  /** Las señales van en cada consulta: el addon no guarda quién ve qué. */
  async forYou(signals, known, platform = null) {
    const b = { s: signals.slice(0, 30).map(s => [s.id, s.kind, Math.round(s.weight * 100) / 100]), x: known.slice(-1500) }; if (platform) b.p = platform;
    const o = this.read(await Net.send(this.base + "/luneta/parati", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })), movies = each(o.movies, Title.of), series = each(o.series, Title.of);
    return { movies, series, mixed: zip(movies, series), because: each(o.because, x => text(x.id) && [x.id, each(x.metas, Title.of)]), taste: words(o.taste) };
  }
  static of(link) {
    let s = String(link).trim(); if (/^stremio:\/\//i.test(s)) s = "https://" + s.slice(10); if (!/^http/i.test(s)) s = "https://" + s;
    for (const t of ["/manifest.json", "/configure", "/"]) if (s.endsWith(t)) s = s.slice(0, -t.length);
    const m = /^https?:\/\/([^/?#:]+)/i.exec(s); return m && !s.includes("?") && (m[1].includes(".") || m[1] === "localhost") ? new Addon(s) : null;
  }
}
/** El que trae la app de fábrica: catálogos y fichas, sin claves. */
export const Standard = preview?.stremioMock ? new Addon(preview.base) : catalogProvider(Addon, Title, Version, zip, lun);
export const NOTHING = { movies: [], series: [], mixed: [], because: [], taste: [] };

// Entrar con el teléfono

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const random = () => Array.from(bytes(43), b => LETTERS[b & 63]).join("");
const plainBytes = s => Uint8Array.from(unescape(encodeURIComponent(s)), c => c.charCodeAt(0));
/** Lo que guarda la tele mientras enseña el QR. El secreto y la llave privada nunca salen de aquí. */
export class Ticket {
  constructor() {
    this.code = random(); this.secret = random(); this.made = Date.now(); this.pair = generateKeyPairFromSeed(bytes(32));
    this.url = `luneta://tv?c=${this.code}&k=` + btoa(String.fromCharCode(...this.pair.publicKey)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  /** El link viaja cerrado con la llave del QR: 32 de llave pública, 12 de número, el texto y 16 de sello. */
  open(box) {
    try {
      const d = Uint8Array.from(atob(box), c => c.charCodeAt(0)); if (d.length <= 60) return null;
      const lock = new HKDF(SHA256, sharedKey(this.pair.secretKey, d.subarray(0, 32), true), plainBytes(this.code), plainBytes("luneta-link")).expand(32);
      const out = new ChaCha20Poly1305(lock).open(d.subarray(32, 44), d.subarray(44)); return out && decodeURIComponent(escape(String.fromCharCode(...out)));
    } catch (e) { return null; }
  }
}

/** Lo que trae el QR de otro aparato, o null si no es de Luneta. */
export function invite(s) {
  const m = /^luneta:\/\/tv\/?\?(.*)$/.exec(s || ""); if (!m) return null; const q = {}; for (const x of m[1].split("&")) { const k = x.indexOf("="); q[x.slice(0, k)] = decodeURIComponent(x.slice(k + 1)); }
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(q.c || "")) return null; let key; try { key = Uint8Array.from(atob((q.k || "").replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)); } catch (e) { return null; } return key.length === 32 ? { code: q.c, key } : null;
}
/** Cierra el link con la llave que venía en el QR: solo lo abre el aparato que lo enseñó. */
export function seal(link, i) {
  const mine = generateKeyPairFromSeed(bytes(32)), lock = new HKDF(SHA256, sharedKey(mine.secretKey, i.key, true), plainBytes(i.code), plainBytes("luneta-link")).expand(32), once = bytes(12), out = new ChaCha20Poly1305(lock).seal(once, plainBytes(link));
  return btoa(String.fromCharCode(...mine.publicKey, ...once, ...out));
}

// Cuenta

export const Profile = {
  LIMIT: 6,
  of: o => text(o.id) && { id: o.id, name: text(o.name) || "", color: num(o.color) || 0, tastes: each(o.tastes, Title.of), avatar: o.avatar && typeof o.avatar === "object" ? o.avatar : null, photo: /^data:image\/jpeg;base64,/.test(text(o.photo) || "") ? o.photo : null },
  json: p => ({ id: p.id, name: p.name, color: p.color, tastes: p.tastes.map(Title.json), avatar: p.avatar, photo: p.photo || null }),
};
const config = globalThis.LUNETA_CONFIG || {};
export const HOME = preview?.base || config.supabaseUrl || "https://tu-proyecto.supabase.co";
const KEY = config.supabaseKey || (preview ? "local" : "sb_publishable_TU_CLAVE");
export const cloudConfigured = !!preview || /^https:\/\/.+/.test(config.supabaseUrl || "") && !!config.supabaseKey;
const query = l => l.length ? "?" + l.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&") : "";
/** Para las versiones con teclado, que agregan más llamadas (Windows/ui/cuentas.js). */
export const HELP = { query, list, parse, num, text };
/** Las cuentas, en Supabase. La clave es la pública: los permisos los cuida la base de datos. */
export class Cloud {
  constructor(session, onSession, base = HOME) { this.session = session; this.onSession = onSession; this.base = base; this.renewing = null; }
  set(s) { this.session = s; this.onSession(s); }

  async qrStart(t) { await this.qr("start", { code: t.code, secret: t.secret, kind: "Tele" }); }
  /** En cuanto la aprueban abre su propia sesión y regresa la caja con el link, si venía. null: todavía no. */
  async qrClaim(t) {
    const o = await this.qr("claim", { code: t.code, secret: t.secret }); if (!o.token) return null;
    let r; try { r = await this.call("POST", "auth/v1/verify", { body: { type: "magiclink", token_hash: o.token }, auth: false }); } catch (e) { if (e.what === "offline") throw e; throw expired(); }
    this.set(this.readSession(r)); return { box: text(o.box), email: this.session.email };
  }
  async signIn(email, password) {
    try { this.set(this.readSession(await this.call("POST", "auth/v1/token", { q: [["grant_type", "password"]], body: { email, password }, auth: false }))); }
    catch (e) { throw /invalid_credentials/.test(e.detail) ? new Trouble("cuenta", "El correo o la contraseña no son correctos.") : /email_not_confirmed/.test(e.detail) ? new Trouble("cuenta", "Falta confirmar ese correo. Entra una vez en Luneta de tu teléfono.") : e; }
  }
  async qr(action, body) { return parse((await this.call("POST", "functions/v1/qr", { body: { ...body, action }, auth: false })).text) || {}; }

  async signOut() { if (this.session) try { await this.call("POST", "auth/v1/logout", { q: [["scope", "local"]] }); } catch (e) { /* se cierra aquí de todos modos */ } this.set(null); }
  /** El link compartido, si este correo está en la lista de invitados. */
  async sharedAddon() { const v = parse((await this.call("POST", "rest/v1/rpc/my_addon", { body: {} })).text); return typeof v === "string" && v ? v : null; }
  /** El link que guarda tu cuenta y el compartido. */
  async addons() { const v = parse((await this.call("POST", "rest/v1/rpc/my_addons", { body: {} })).text) || {}; return { own: v.own || null, shared: v.shared || null }; }
  async saveAddon(link) { await this.call("POST", "rest/v1/rpc/save_addon", { body: { p_link: link } }); }
  /** Avisa que este aparato sigue en uso. */
  async touch(device, kind, system, app, profile) {
    const b = { p_id: device, p_kind: kind, p_system: system, p_app: app }; if (profile) b.p_profile = profile;
    try { await this.call("POST", "rest/v1/rpc/touch_device", { body: b }); } catch (e) {
      if (/device_blocked/.test(e.detail)) { this.set(null); throw new Trouble("blocked", "Este aparato está bloqueado en Luneta. Pídele a quien te invitó que lo desbloquee."); }
      if (/session_closed/.test(e.detail)) { this.set(null); throw signedOut(); } throw e;
    }
  }
  async profiles() { return each(await this.rows("rest/v1/profiles", [["select", "id,name,color,tastes,avatar,photo"], ["order", "created_at,id"]]), Profile.of); }
  async addProfile(p) {
    try { await this.call("POST", "rest/v1/profiles", { body: { id: p.id, name: p.name, color: p.color }, prefer: "return=minimal" }); } catch (e) { if (/profile_limit/.test(e.detail)) throw new Trouble("cuenta", `Puedes tener hasta ${Profile.LIMIT} perfiles.`); throw e; }
    if (p.avatar || p.photo) await this.update(p, true);
  }
  async removeProfile(p) { await this.call("DELETE", "rest/v1/profiles", { q: [["id", "eq." + p.id]], prefer: "return=minimal" }); }
  /** La foto sólo se manda al editar el perfil: así un aparato que no ha visto la nueva no regresa la anterior. */
  async update(p, photo) { const b = Profile.json(p); delete b.id; if (!photo) delete b.photo; await this.call("PATCH", "rest/v1/profiles", { q: [["id", "eq." + p.id]], body: b, prefer: "return=minimal" }); }

  /** Lo que cambió desde la última vez. Se pide medio minuto de más por si dos aparatos guardaron al mismo tiempo. */
  async pull(profile, since) {
    const l = await this.table("likes", "title_id", profile, since), p = await this.table("progress", "video_id", profile, since);
    return { likes: each(l, Like.of), progress: each(p, Progress.of), cursor: l.concat(p).map(o => Times.read(o.synced_at)).filter(Boolean).reduce((a, b) => Math.max(a, b), 0) || null };
  }
  async table(name, key, profile, since) {
    const all = [];
    for (;;) {
      const q = [["select", "*"], ["profile_id", "eq." + profile], ["order", "synced_at," + key], ["limit", "500"], ["offset", String(all.length)]]; if (since) q.push(["synced_at", "gte." + Times.write(since - 30000)]);
      const part = await this.rows("rest/v1/" + name, q); all.push(...part); if (part.length < 500) return all;
    }
  }
  async push(c, profile) { await this.upsert("likes", "profile_id,title_id", c.likes.map(x => Like.json(x, profile))); await this.upsert("progress", "profile_id,video_id", c.progress.map(x => Progress.json(x, profile))); }
  add(w, profile) { return this.upsert("history", "id", w.map(x => Watch.json(x, profile))); }
  async history(profile, before) {
    const q = [["select", "*"], ["profile_id", "eq." + profile], ["order", "started_at.desc"], ["limit", "100"]];
    if (before) q.push(["started_at", "lt." + Times.write(before)]);
    return each(await this.rows("rest/v1/history", q), Watch.of);
  }
  async deleteHistory(profile, id) {
    const q = [["profile_id", "eq." + profile]]; if (id) q.push(["id", "eq." + id]);
    await this.call("DELETE", "rest/v1/history", { q });
  }
  async upsert(table, keys, rows) {
    const send = l => this.call("POST", "rest/v1/" + table, { q: [["on_conflict", keys]], body: l, prefer: "resolution=merge-duplicates,return=minimal" });
    for (let i = 0; i < rows.length; i += 100) { const part = rows.slice(i, i + 100);
      try { await send(part); } catch (e) {
        if (e.what !== "server" || !e.detail.startsWith("400")) throw e;
        // un renglón que la base no acepta no debe detener a los demás
        for (const r of part) try { await send([r]); } catch (x) { if (!x.detail || !x.detail.startsWith("400")) throw x; }
      } }
  }

  async rows(path, q) { return list(parse((await this.call("GET", path, { q })).text)); }
  async call(method, path, { q = [], body = null, prefer = null, auth = true } = {}) {
    let token = auth ? await this.access() : null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const h = { apikey: KEY }; if (token) h.Authorization = "Bearer " + token; if (prefer) h.Prefer = prefer; if (body) h["Content-Type"] = "application/json";
      const r = await Net.send(`${path[0] === "/" ? "" : this.base + "/"}${path}${query(q)}`, { method, headers: h, body: body && JSON.stringify(body) });
      if (r.code >= 200 && r.code < 300) return r;
      if (r.code === 401 && auth && !attempt) { token = (await this.renew(token)).access; continue; } // el permiso venció antes de tiempo
      throw this.problem(r);
    }
    throw signedOut();
  }
  async access() { const s = this.session; if (!s) throw signedOut(); return s.expires > Date.now() + 60000 ? s.access : (await this.renew(s.access)).access; }
  /** Renueva una sola vez aunque la pidan varios al mismo tiempo. */
  renew(old) {
    if (this.renewing) return this.renewing;
    if (this.session && this.session.access !== old) return Promise.resolve(this.session);
    const go = async () => {
      const s = this.session; if (!s) throw signedOut();
      try {
        const n = this.readSession(await this.call("POST", "auth/v1/token", { q: [["grant_type", "refresh_token"]], body: { refresh_token: s.refresh }, auth: false }));
        if (!this.session || this.session.refresh !== s.refresh) throw signedOut(); this.set(n); return n;
      } catch (e) { if (e.what === "server" && ["400", "401", "403"].includes(e.detail.slice(0, 3))) { if (this.session && this.session.refresh === s.refresh) this.set(null); throw signedOut(); } throw e; }
    };
    const done = () => { this.renewing = null; }; this.renewing = go(); this.renewing.then(done, done); return this.renewing;
  }
  readSession(r) { const o = parse(r.text) || {}; if (!o.access_token || !o.refresh_token) throw this.problem(r); return { access: o.access_token, refresh: o.refresh_token, expires: Date.now() + (num(o.expires_in) || 3600) * 1000, email: (o.user && o.user.email) || "" }; }
  problem(r) {
    const o = parse(r.text) || {}, code = text(o.error_code) || ""; if (code === "qr_expired" || code === "qr_bad") return expired();
    if (r.code === 429 || code.endsWith("rate_limit")) return new Trouble("server", "Demasiados intentos. Espera un momento.", "429");
    return new Trouble("server", `Tu cuenta no respondió bien (${r.code}). Intenta en un momento.`, [r.code, code, o.msg, o.message].filter(Boolean).join(" "));
  }
}
const expired = () => new Trouble("qrExpired", "Ese código ya venció."), signedOut = () => new Trouble("signedOut", "Tu sesión se cerró. Vuelve a entrar.");

// Lo que ves

export const Like = {
  of: o => { const t = o.title && Title.of(o.title), a = Times.read(o.added_at), u = Times.read(o.updated_at); return t && a && u && { title: t, added: a, updated: u, deleted: !!o.deleted }; },
  json: (l, p) => ({ profile_id: p, title_id: l.title.id, title: Title.json(l.title), added_at: Times.write(l.added), updated_at: Times.write(l.updated), deleted: l.deleted }),
};
export const Progress = {
  of: o => { const t = o.title && Title.of(o.title), u = Times.read(o.updated_at); return text(o.video_id) && t && u && { videoID: o.video_id, title: t, episode: (o.episode && Episode.of(o.episode)) || null, position: num(o.position) || 0, duration: num(o.duration) || 0, updated: u, deleted: !!o.deleted, file: text(o.title.file) }; },
  /** En un envío de varios renglones todos deben traer las mismas columnas. */
  json: (x, p) => ({ profile_id: p, video_id: x.videoID, title: x.file ? { ...Title.json(x.title), file: x.file } : Title.json(x.title), episode: x.episode ? Episode.json(x.episode) : null, position: x.position, duration: x.duration, updated_at: Times.write(x.updated), deleted: x.deleted }),
  fraction: p => p.duration > 0 ? Math.min(1, Math.max(0, p.position / p.duration)) : 0,
  finished: p => Progress.fraction(p) >= 0.93,
  caption: p => { const t = leftText(p.position, p.duration); return p.episode ? `${Episode.code(p.episode)}, quedan ${t}` : `Quedan ${t}`; },
};
export const Watch = {
  of: o => { const t = o.title && Title.of(o.title), s = Times.read(o.started_at); return text(o.id) && text(o.video_id) && t && s && { id: o.id, videoID: o.video_id, title: t, episode: (o.episode && Episode.of(o.episode)) || null, started: s, seconds: num(o.seconds) || 0, device: text(o.device) || "" }; },
  json: (w, p) => ({ id: w.id, profile_id: p, video_id: w.videoID, title: Title.json(w.title), episode: w.episode ? Episode.json(w.episode) : null, started_at: Times.write(w.started), seconds: Math.min(172800, Math.max(0, Math.round(w.seconds))), device: w.device.slice(0, 60) }),
};

const by = (l, k) => { const o = {}; for (const x of l) o[k(x)] = x; return o; };
const down = (f, g) => (a, b) => f(b) - f(a) || (g(a) < g(b) ? 1 : g(a) > g(b) ? -1 : 0);
/** Mi lista y lo que se quedó a medias. No cambia: cada cambio regresa una biblioteca nueva. */
export class Library {
  constructor(o = {}) { this.likes = {}; this.watched = {}; this.newLikes = []; this.newProgress = []; this.watches = {}; this.cursor = null; Object.assign(this, o); }
  copy(o) { return new Library({ likes: this.likes, watched: this.watched, newLikes: this.newLikes, newProgress: this.newProgress, watches: this.watches, cursor: this.cursor, ...o }); }
  get liked() { return this._l || Object.defineProperty(this, "_l", { value: Object.values(this.likes).filter(l => !l.deleted).sort(down(l => l.added, l => l.title.id)).map(l => l.title) })._l; }
  isLiked(id) { const l = this.likes[id]; return !!l && !l.deleted; }
  toggleLike(t) { const on = !this.isLiked(t.id), now = Date.now(), old = this.likes[t.id]; return this.copy({ likes: { ...this.likes, [t.id]: { title: Title.summary(t), added: on || !old ? now : old.added, updated: now, deleted: !on } }, newLikes: plus(this.newLikes, [t.id]) }); }

  get progress() { return this._p || Object.defineProperty(this, "_p", { value: Object.values(this.watched).filter(p => !p.deleted).sort(down(p => p.updated, p => p.videoID)) })._p; }
  progressFor(id) { const p = this.watched[id]; return p && !p.deleted ? p : null; }
  save(p) { return p.duration > 0 && isFinite(p.duration) && isFinite(p.position) ? this.copy({ watched: { ...this.watched, [p.videoID]: { ...p, title: Title.summary(p.title), position: Math.max(0, p.position), deleted: false } }, newProgress: plus(this.newProgress, [p.videoID]) }).trim() : this; }
  /** Lo último de cada título, sin terminar y con más de un minuto visto. */
  get continueWatching() { return this._c || Object.defineProperty(this, "_c", { value: unique(this.progress, p => p.title.id).filter(p => !Progress.finished(p) && p.position > 60) })._c; }
  forget(id) { const gone = Object.values(this.watched).filter(p => p.title.id === id && !p.deleted), now = Date.now(); return this.copy({ watched: { ...this.watched, ...by(gone.map(p => ({ ...p, deleted: true, updated: now })), p => p.videoID) }, newProgress: plus(this.newProgress, gone.map(p => p.videoID)) }); }
  trim() { const all = Object.values(this.watched); if (all.length <= 450) return this; const keep = new Set(this.newProgress); return this.copy({ watched: by(all.sort((a, b) => b.updated - a.updated).filter((p, i) => i < 400 || keep.has(p.videoID)), p => p.videoID) }); }

  /** Lo que más pesa va primero; lo de hace meses pesa menos. */
  signals(tastes, now = Date.now()) {
    const age = d => (now - d) / 86400000, fresh = d => 0.4 + 0.6 * Math.pow(2, -Math.max(0, age(d)) / 60), out = new Map();
    const add = (t, w) => { if (/^(tt|tmdb:)/.test(t.id)) { const o = out.get(t.id) || { id: t.id, kind: t.kind, weight: 0 }; o.weight += w; out.set(t.id, o); } };
    for (const l of Object.values(this.likes)) if (!l.deleted) add(l.title, 3 * fresh(l.updated));
    const groups = new Map(); for (const p of this.progress) { if (!groups.has(p.title.id)) groups.set(p.title.id, []); groups.get(p.title.id).push(p); }
    for (const seen of groups.values()) {
      const last = seen[0], done = seen.filter(Progress.finished).length, f = Progress.fraction(last);
      let w = last.title.kind === "series" ? (done ? Math.min(4, 1.2 + 0.4 * done) : f > 0.5 ? 0.8 : 0) : done ? 2.5 : f > 0.3 ? 1.2 : 0;
      if (!done && f < 0.12 && last.position > 60 && age(last.updated) > 10 && !this.isLiked(last.title.id)) w = -1;
      if (w) add(last.title, w > 0 ? w * fresh(last.updated) : w);
    }
    const picked = out.size >= 8 ? 1.2 : 3; for (const t of tastes) add(t, picked);
    return Array.from(out.values()).filter(s => Math.abs(s.weight) > 0.05).sort(down(s => s.weight, s => s.id));
  }
  /** Lo que no hace falta recomendar porque ya lo conoce. */
  known(tastes) { return Array.from(new Set(this.liked.map(t => t.id).concat(this.progress.filter(p => p.position > 60).map(p => p.title.id), tastes.map(t => t.id)))).sort(); }

  log(w) { const n = { ...this.watches, [w.id]: { ...w, title: Title.summary(w.title) } }, all = Object.values(n); if (all.length > 300) delete n[all.reduce((a, b) => a.started <= b.started ? a : b).id]; return this.copy({ watches: n }); }
  confirmWatches(sent) { const n = { ...this.watches }; for (const w of sent) if (n[w.id] && n[w.id].seconds === w.seconds) delete n[w.id]; return this.copy({ watches: n }); }
  get hasPending() { return this.newLikes.length > 0 || this.newProgress.length > 0 || Object.keys(this.watches).length > 0; }
  get pending() { return { likes: this.newLikes.slice().sort().map(k => this.likes[k]).filter(Boolean), progress: this.newProgress.slice().sort().map(k => this.watched[k]).filter(Boolean) }; }
  /** En cada título gana el cambio más reciente. */
  merge(c) {
    const l = by(c.likes.filter(x => !this.likes[x.title.id] || x.updated > this.likes[x.title.id].updated), x => x.title.id), p = by(c.progress.filter(x => !this.watched[x.videoID] || x.updated > this.watched[x.videoID].updated), x => x.videoID);
    return this.copy({ likes: { ...this.likes, ...l }, newLikes: this.newLikes.filter(k => !l[k]), watched: { ...this.watched, ...p }, newProgress: this.newProgress.filter(k => !p[k]), cursor: Math.max(c.cursor || 0, this.cursor || 0) || null }).trim();
  }
  /** Ya se subió. Si cambió mientras viajaba, se queda pendiente. */
  confirm(c) {
    const l = new Set(c.likes.filter(x => this.likes[x.title.id] && this.likes[x.title.id].updated === x.updated).map(x => x.title.id)), p = new Set(c.progress.filter(x => this.watched[x.videoID] && this.watched[x.videoID].updated === x.updated).map(x => x.videoID));
    return this.copy({ newLikes: this.newLikes.filter(k => !l.has(k)), newProgress: this.newProgress.filter(k => !p.has(k)) });
  }
  json() { return JSON.stringify({ likes: Object.values(this.likes).map(x => Like.json(x, "")), watched: Object.values(this.watched).map(x => Progress.json(x, "")), newLikes: this.newLikes, newProgress: this.newProgress, watches: Object.values(this.watches).map(x => Watch.json(x, "")), cursor: this.cursor }); }
  static of(s) {
    const o = s && parse(s); if (!o) return new Library();
    return new Library({ likes: by(each(o.likes, Like.of), x => x.title.id), watched: by(each(o.watched, Progress.of), x => x.videoID), newLikes: words(o.newLikes), newProgress: words(o.newProgress), watches: by(each(o.watches, Watch.of), x => x.id), cursor: num(o.cursor) });
  }
}
const plus = (l, more) => Array.from(new Set(l.concat(more)));

// Saltar la entrada

/** Dice cuándo ofrecer "Saltar intro". Los tiempos los pone la gente (IntroDB); si no hay de ese capítulo, no sale nada. */
export class Skipper {
  constructor(r, next) { this.l = []; this.next = !!next; this.used = null; this.on = null; this.since = 0; if (r.episode) Standard.skips(r.title.kind, r.videoID).then(l => { this.l = l; }, () => {}); }
  /** Lo que toca ofrecer en ese segundo: { text, to }, con to null para pasar al siguiente. fresh: acaba de empezar y se enseña aunque no haya controles. */
  at(t, duration) {
    let o = null; const s = duration > 0 && this.l.find(x => t >= x.from && t < (x.to === null ? duration : Math.min(x.to, duration)) - 2);
    if (s && s !== this.used) { if (s.kind === "credits") { if (s.from > duration / 2) o = this.next ? { text: "Siguiente episodio", to: null } : s.to !== null && duration - s.to > 20 ? { text: "Saltar créditos", to: s.to } : null; } else if (s.to < duration * 0.6) o = { text: s.kind === "recap" ? "Saltar resumen" : "Saltar intro", to: s.to }; }
    if (!o) { this.on = null; return null; } if (this.on !== s) { this.on = s; this.since = Date.now(); } return { ...o, s, fresh: Date.now() - this.since < 12000 };
  }
}
/** Lo que comparten los reproductores: revisar en cada paso y saltar. */
export const skipping = {
  offering() { const o = this.problem ? null : this.skips.at(this.position, this.duration), a = this.offer, same = a === o || (a && o && a.s === o.s && a.fresh === o.fresh); this.offer = o; return !same; },
  skip() { const o = this.offer; if (!o) return; this.skips.used = o.s; this.offer = null; if (o.to === null) this.next(); else this.go(o.to); if (!this.panel) { this.controls = false; clearTimeout(this.hide); } this.show(); },
};
