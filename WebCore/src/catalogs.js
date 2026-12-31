import { getLanguage } from "./i18n.js";
// Provider URLs can contain debrid credentials. Keep them in memory only.
const PLATFORMS = [
  ["Netflix", "netflix"], ["Disney+", "disney"], ["HBO Max", "hbo"],
  ["Prime Video", "prime"], ["Paramount+", "paramount"], ["ViX", "vix"],
  ["Crunchyroll", "crunchyroll"], ["Apple TV+", "apple"]
];
const aliases = {
  netflix: ["netflix", "nf", "nfx"], disney: ["disney", "disneyplus", "dis", "dnp"],
  hbo: ["hbo max", "hbo", "max", "hbm"], prime: ["prime video", "amazon prime", "amazon", "prime", "amz", "amp"],
  paramount: ["paramount plus", "paramount", "par", "pmp"], vix: ["vix"],
  crunchyroll: ["crunchyroll", "cr"], apple: ["apple tv plus", "apple tv", "atv", "atp"]
};
const normalized = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, " ").trim();
export function catalogPlatform(c) {
  const name = " " + normalized(c.name) + " ", id = String(c.id || "").toLowerCase().split(/[._-]/);
  for (const [code, words] of Object.entries(aliases)) {
    if (words.some(w => name.includes(" " + normalized(w) + " ") && (normalized(w).length > 3 || ["max", "hbo", "vix"].includes(w)))) return code;
  }
  const token = id[0] === "mix" ? id[1] : id[0];
  return Object.entries(aliases).find(([, words]) => words.includes(token))?.[0] || null;
}
export function catalogShelfKind(c) {
  const s = normalized(c.name) + " " + normalized(c.id);
  if (/\b(nuevo|nueva|nuevos|nuevas|new|recent|latest|year)\b/.test(s)) return "new";
  if (/\b(critica|criticas|critic|critics|acclaimed|rating)\b/.test(s)) return "crit";
  if (/\b(popular|populares|top|trending)\b/.test(s)) return "popular";
  return "other";
}
function catalogTitles(raw, type, Title) {
  return (raw.metas || []).map(m => {
    const declared = normalized(m.type || type);
    const kind = /series|serie|show|tv/.test(declared) || Array.isArray(m.videos) && m.videos.length ? "series" :
      /movie|film|pelicula/.test(declared) ? "movie" : null;
    // Mixed catalogs often omit the media type on individual items.
    return Title.of({ ...m, type: kind || "movie" });
  }).filter(Boolean);
}
function catalogExtras(c, skip) {
  const parts = [];
  for (const e of c.extra || []) {
    if (e.name === "language" || e.name === "lang") {
      const lang = catalogLanguage([e]); if (lang) parts.push(lang.slice(1));
    } else if (e.name === "skip" && skip) parts.push("skip=" + skip);
    else if (e.isRequired && !["search", "skip"].includes(e.name)) {
      const options = e.options || [], value = options.find(x => /^(todo|all|todos)$/i.test(x)) || options[0];
      if (value != null) parts.push(encodeURIComponent(e.name) + "=" + encodeURIComponent(value));
    }
  }
  return parts.length ? "/" + parts.join("&") : "";
}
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
    constructor() { super("https://v3-cinemeta.strem.io"); this.urls = []; this.providers = []; this.loading = null; this.revision = 0; }
    configure(urls = [], custom = null) {
      const next = [...new Set([custom, ...urls, CINEMETA].map(manifestURL).filter(Boolean))];
      if (JSON.stringify(next) === JSON.stringify(this.urls)) return false;
      this.urls = next; this.providers = []; this.loading = null; this.revision++; return true;
    }
    refreshProviders() { this.providers = []; this.loading = null; this.revision++; }
    async providersReady() {
      if (!this.urls.length) this.configure();
      if (!this.loading) {
        const urls = this.urls, revision = this.revision;
        this.loading = Promise.all(urls.map(async url => {
          const u = new URL(url), base = u.origin + u.pathname.slice(0, -"/manifest.json".length);
          const a = new Addon(base);
          if (u.search) a.get = async path => {
            const target = new URL(a.base + path); target.search = u.search;
            const { Net } = await import("./nucleo.js"); return a.read(await Net.send(target.href));
          };
          const direct = a.get.bind(a);
          if (globalThis.LUNETA_PREVIEW?.enabled && u.protocol === "https:") a.get = async path => {
            if (!path.startsWith("/manifest.json") && !path.startsWith("/catalog/")) return direct(path);
            const target = new URL(a.base + path); target.search = u.search;
            try {
              const r = await fetch("/__catalog", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: target.href }), signal: AbortSignal.timeout(45000) });
              if (!r.ok) throw new Error("Catalog relay unavailable");
              return await r.json();
            } catch { return direct(path); }
          };
          try { const manifest = await a.get("/manifest.json"); return { a, manifest }; }
          catch { return { unavailable: true }; }
        })).then(p => { const valid = p.filter(x => !x.unavailable); if (this.urls === urls && this.revision === revision) {
          this.providers = valid; this.failedProviders = p.length - valid.length;
        } return valid; });
      }
      return this.loading;
    }
    async manifest() {
      const providers = await this.providersReady();
      if (!providers.length) { this.loading = null; throw new Error("No hay catálogos disponibles."); }
      const catalogs = [];
      providers.forEach(({ manifest: m }, i) => (m.catalogs || []).forEach((c, j) => {
        if (typeof c.type === "string" && typeof c.id === "string" && !(c.extra || []).some(e => e.isRequired && e.name === "search"))
          catalogs.push({ ...c, id: "provider." + i + "." + j, provider: i, original: c.id,
            name: c.name || c.id, sourceName: m.name, platform: catalogPlatform(c), shelfKind: catalogShelfKind(c) });
      }));
      const shelves = [[ "Lo Más Nuevo", null ], ...PLATFORMS].map(([name, code]) => {
        const matches = catalogs.filter(c => code && c.platform === code);
        const rank = { popular: 0, new: 1, crit: 2, other: 3 };
        matches.sort((a, b) => rank[a.shelfKind] - rank[b.shelfKind]);
        const lists = code ? matches.map(c => [c.name, c]) :
          [["Películas", lun("movie", "nuevo")], ["Series", lun("series", "nuevo")]];
        return { name, code, providerView: true, isNewest: !code, available: !code || !!matches.length, lists };
      });
      return { name: providers[0].manifest.name || "Stremio", catalogs, shelves,
        catalogDiagnostics: { failed: this.failedProviders || 0, addons: providers.map(({ manifest: m }, i) => ({
          name: m.name || "Addon " + (i + 1), types: [...new Set(catalogs.filter(c => c.provider === i).map(c => c.type))],
          platforms: [...new Set(catalogs.filter(c => c.provider === i && c.platform).map(c => PLATFORMS.find(p => p[1] === c.platform)?.[0]))],
          shelves: catalogs.filter(c => c.provider === i && c.platform).map(c => ({
            name: c.name, type: c.type, platform: PLATFORMS.find(p => p[1] === c.platform)?.[0], kind: c.shelfKind
          }))
        })) },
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
        const extra = catalogExtras(c, skip);
        const raw = await a.get("/catalog/" + encodeURIComponent(c.type) + "/" + encodeURIComponent(c.original) + extra + ".json");
        return catalogTitles(raw, c.type, Title);
      }
      if (!c.id.startsWith("lun.")) return [];
      const [, k, what, genre, platform] = c.id.split("."), type = k === "m" ? "movie" : "series";
      if (platform) return [];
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
