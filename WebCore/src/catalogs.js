import { getLanguage } from "./i18n.js";
// Provider URLs can contain debrid credentials. Keep them in memory only.
const PLATFORMS = [
  ["Netflix", "netflix"], ["Disney+", "disney"], ["HBO Max", "hbo"],
  ["Prime Video", "prime"], ["Paramount+", "paramount"], ["ViX", "vix"],
  ["Crunchyroll", "crunchyroll"], ["Apple TV+", "apple"]
];
const genres = { accion: "Action", comedia: "Comedy", drama: "Drama", terror: "Horror",
  scifi: "Sci-Fi", romance: "Romance", suspenso: "Thriller", animacion: "Animation",
  fantasia: "Fantasy", crimen: "Crime", aventura: "Adventure", familia: "Family",
  documentales: "Documentary", historia: "History", guerra: "War", western: "Western" };
// Send language only to addons that advertise this catalog extra.
export function catalogLanguage(extra = [], language = getLanguage()) {
  const field = extra.find(e => e.name === "language" || e.name === "lang");
  if (!field) return "";
  const options = field.options || [], value = options.length ? options.find(x => x.toLowerCase().split(/[-_]/)[0] === language) : language;
  return value ? "/" + field.name + "=" + encodeURIComponent(value) : "";
}
export const CINEMETA = "https://v3-cinemeta.strem.io/manifest.json";
export function manifestURL(value) {
  try {
    const u = new URL(String(value).replace(/^stremio:\/\//i, "https://"));
    if (u.username || u.password || u.hash || !(u.protocol === "https:" ||
      u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) return null;
    const path = u.pathname.replace(/\/+$/, "");
    u.pathname = path.endsWith("/manifest.json") ? path : path + "/manifest.json";
    return u.href;
  } catch { return null; }
}
export function addonURLs(descriptors) {
  return [...new Set((Array.isArray(descriptors) ? descriptors : [])
    .map(d => manifestURL(d?.transportUrl)).filter(Boolean))];
}

/** Adapt standard Stremio catalogs to the existing home and platform screens. */
export function catalogProvider(Addon, Title, Version, zip, lun) {
  return new class extends Addon {
    constructor() { super("https://v3-cinemeta.strem.io"); this.urls = []; this.providers = []; this.loading = null; }
    configure(urls = [], custom = null) {
      const next = [...new Set([custom, ...urls, CINEMETA].map(manifestURL).filter(Boolean))];
      if (JSON.stringify(next) === JSON.stringify(this.urls)) return false;
      this.urls = next; this.providers = []; this.loading = null; return true;
    }
    async providersReady() {
      if (!this.urls.length) this.configure();
      if (!this.loading) {
        const urls = this.urls;
        this.loading = Promise.all(urls.map(async url => {
          const u = new URL(url), base = u.origin + u.pathname.slice(0, -"/manifest.json".length);
          const a = new Addon(base);
          if (u.search) a.get = async path => {
            const target = new URL(a.base + path); target.search = u.search;
            const { Net } = await import("./nucleo.js"); return a.read(await Net.send(target.href));
          };
          try { const manifest = await a.get("/manifest.json"); return { a, manifest }; }
          catch { return null; }
        })).then(p => { const valid = p.filter(Boolean); if (this.urls === urls) this.providers = valid; return valid; });
      }
      return this.loading;
    }
    async manifest() {
      const providers = await this.providersReady();
      if (!providers.length) { this.loading = null; throw new Error("No hay catálogos disponibles."); }
      const catalogs = [];
      providers.forEach(({ manifest: m }, i) => (m.catalogs || []).forEach((c, j) => {
        if (["movie", "series"].includes(c.type) && !(c.extra || []).some(e => e.isRequired))
          catalogs.push({ ...c, id: "provider." + i + "." + j, provider: i, original: c.id,
            name: c.name || c.id, sourceName: m.name });
      }));
      const shelves = [[ "Lo Más Nuevo", null ], ...PLATFORMS].map(([name, code]) => {
        const matches = catalogs.filter(c => code && (c.name + " " + c.sourceName).toLowerCase().includes(code));
        const lists = matches.length ? matches.map(c => [c.name, c]) :
          [["Películas", lun("movie", code ? "top" : "nuevo")],
           ["Series", lun("series", code ? "top" : "nuevo")]];
        return { name, code: null, isNewest: !code, available: !code || !!matches.length, lists };
      });
      return { name: providers[0].manifest.name || "Stremio", catalogs, shelves,
        hasStreams: providers.some(p => this.resource(p.manifest, "stream")) };
    }
    resource(m, name, kind = null, id = null) {
      if (kind && m.types?.length && !m.types.includes(kind)) return false;
      return (m.resources || []).some(r => {
        if ((typeof r === "string" ? r : r.name) !== name) return false;
        if (typeof r === "string") return !id || !m.idPrefixes?.length || m.idPrefixes.some(p => id.startsWith(p));
        return (!kind || !r.types?.length || r.types.includes(kind)) &&
          (!id || !r.idPrefixes?.length || r.idPrefixes.some(p => id.startsWith(p)));
      });
    }
    async titles(c, skip = 0) {
      const p = await this.providersReady();
      if (c.provider !== undefined) {
        const a = p[c.provider]?.a; if (!a) return [];
        const extra = catalogLanguage(c.extra);
        if (!extra) return a.titles({ type: c.type, id: c.original }, skip);
        const raw = await a.get("/catalog/" + encodeURIComponent(c.type) + "/" + encodeURIComponent(c.original) + extra + (skip ? "&skip=" + skip : "") + ".json");
        return (raw.metas || []).map(Title.of).filter(Boolean);
      }
      if (!c.id.startsWith("lun.")) return [];
      const [, k, what, genre, platform] = c.id.split("."), type = k === "m" ? "movie" : "series";
      const all = await Promise.all(p.map(async ({ a, manifest: m }) => {
        const choices = (m.catalogs || []).filter(x => x.type === type && !(x.extra || []).some(e => e.isRequired && e.name !== "genre"));
        const preferred = choices.find(x => platform && (x.name + " " + m.name).toLowerCase().includes(platform)) ||
          (!platform && (choices.find(x => x.id === (what === "crit" ? "imdbRating" : what === "nuevo" ? "year" : "top")) || choices[0]));
        if (!preferred) return [];
        try {
          const g = genres[genre], options = preferred.genres || [];
          const filter = what === "nuevo" && preferred.id === "year" ? String(new Date().getFullYear()) : g;
          const extra = filter && (preferred.genres || options).includes(filter) ? "/genre=" + encodeURIComponent(filter) : "";
          const path = "/catalog/" + encodeURIComponent(type) + "/" + encodeURIComponent(preferred.id) +
            (extra || (skip ? "/skip=" + skip : "")) +
            ((extra || skip) ? catalogLanguage(preferred.extra).replace(/^\//, "&") : catalogLanguage(preferred.extra)) + ".json";
          const raw = await a.get(path);
          return (raw.metas || []).map(Title.of).filter(Boolean);
        } catch { return []; }
      }));
      return [...new Map(all.flat().map(t => [t.id, t])).values()].slice(0, 40);
    }
    async details(kind, id) {
      for (const { a, manifest: m } of await this.providersReady()) if (this.resource(m, "meta", kind, id)) {
        try { return await a.details(kind, id); } catch {}
      }
      throw new Error("No se encontró la ficha en los catálogos instalados.");
    }
    async versions(kind, id, opts) {
      const lists = await Promise.all((await this.providersReady()).filter(p => this.resource(p.manifest, "stream", kind, id))
        .map(async ({ a }) => {
          try {
            const video = encodeURIComponent(id).replace(/%3A/g, ":");
            return ((await a.get("/stream/" + encodeURIComponent(kind) + "/" + video + ".json")).streams || [])
              .map(Version.of).filter(Boolean);
          } catch { return []; }
        }));
      return Version.last([...new Map(lists.flat().map(v => [v.url, v])).values()]);
    }
    async search(q) {
      if (!q.trim()) return [];
      const lists = await Promise.all((await this.providersReady()).flatMap(({ a, manifest: m }) =>
        (m.catalogs || []).filter(c => ["movie", "series"].includes(c.type) && (c.extra || []).some(e => e.name === "search"))
          .map(async c => { try { return (await a.get("/catalog/" + encodeURIComponent(c.type) + "/" +
            encodeURIComponent(c.id) + "/search=" + encodeURIComponent(q) + ".json")).metas.map(Title.of).filter(Boolean); } catch { return []; } })));
      return [...new Map(lists.flat().map(t => [t.id, t])).values()];
    }
    async wellKnown() { return zip(await this.titles(lun("movie", "top")), await this.titles(lun("series", "top"))); }
    async find(q) { return { titles: await this.search(q), people: [] }; }
    async forYou(signals, known) {
      const all = await this.wellKnown(), skip = new Set(known);
      const details = await Promise.all(signals.slice(0, 5).map(async s => {
        try { return [await this.details(s.kind, s.id), s.weight]; } catch { return [null, 0]; }
      }));
      const weights = new Map();
      for (const [t, weight] of details) for (const g of t?.genres || []) weights.set(g, (weights.get(g) || 0) + weight);
      const score = t => (t.genres || []).reduce((n, g) => n + (weights.get(g) || 0), 0);
      all.sort((a, b) => score(b) - score(a));
      const movies = all.filter(t => t.kind === "movie" && !skip.has(t.id));
      const series = all.filter(t => t.kind === "series" && !skip.has(t.id));
      return { movies, series, mixed: zip(movies, series), because: [], taste: [] };
    }
    async people() { return { cast: [], directors: [] }; }
    async artist() { throw new Error("Este catálogo no ofrece fichas de personas."); }
    async skips() { return []; }
  }();
}
