import { readTrackPrefs, saveTrackPref } from "./track-preferences.js";
import { Addon, Cloud, Library, NOTHING, Profile, Progress, Standard, Ticket, Times, Title, Trouble, cloudConfigured, lun, uuid, zip } from "./nucleo.js";
import { KIND, Secret, Store, system, Credentials } from "./platform.js";
import { StremioSync } from "./stremio-sync.js";
export const VERSION = "0.1.0-alpha";

const json = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const session = s => { const o = s && json(s); return o && o.access && o.refresh ? o : null; };
const pause = ms => new Promise(r => setTimeout(r, ms));
export const DIRECT_PROFILE = "00000000-0000-4000-8000-000000000001";
const CATALOG_PROFILE = "00000000-0000-4000-8000-000000000002";

/** Todo el estado de la app. Quien quiera enterarse de un cambio se apunta con watch. */
export class AppModel {
  constructor() {
    this.watchers = new Set(); this.lists = {}; this.platformRows = {}; this.learned = {}; this.art = json(Store.get("fondosGeneros")) || {}; this.day = this.today; this.lastTaste = null; this.checkedIn = 0; this.syncing = false; this.again = false; this.planned = null; this.saving = null;
    const s = session(Secret.get("sesion"));
    this.email = s ? s.email : null; this.guest = !!Store.get("sinCuenta");
    // Al abrir siempre se pregunta quién está viendo; el de la última vez queda señalado
    this.profiles = (json(Store.get("perfiles")) || []).map(Profile.of).filter(Boolean); this.profile = null; this.last = (json(Store.get("perfil")) || {}).id || null; this.left = 0;
    this.library = s ? new Library() : Library.of(Store.get("biblioteca")); this.speech = Store.get("audio") || "latino";
    this.manifest = null; this.manifestError = null; this.forYou = NOTHING; this.forYouReady = false; this.notice = null; this.syncProblem = null; this.playing = null; this.addon = Standard; this.source = "standard"; this.covers = {};
    this.cloud = new Cloud(s, n => { Secret.set("sesion", n ? JSON.stringify(n) : null); if (!n) setTimeout(() => this.closed(), 0); }); this.pickAddon();
    this.stremioState = null;
    this.direct = false; this.imported = []; this.customCatalog = null;
    this.stremio = new StremioSync({ credentials: Credentials, changed: state => this.put({ stremioState: state }),
      addonsChanged: urls => { this.imported = urls; this.configureCatalogs(); } });
    Credentials.get(CATALOG_PROFILE).then(v => { this.customCatalog = v?.url || null; this.configureCatalogs(); }).catch(() => {});
    const saved = json(Store.get("directProfile"));
    if (saved && !s) {
      this.direct = true; this.profile = { id: DIRECT_PROFILE, name: saved.name || "Stremio", color: 0, tastes: [], avatar: null, photo: null };
      this.stremio.activate(DIRECT_PROFILE).then(() => {
        if (!this.stremio.session && this.direct) { this.direct = false; this.put({ profile: null }); Store.set("directProfile", null); }
      });
    }
  }
  get library() {
    return this.stremioState ? this._library.copy({ watched: this.stremioState.progress,
      ...(this.direct ? { likes: this.stremioState.likes } : {}) }) : this._library;
  }
  set library(value) { this._library = value; }
  watch(f) { this.watchers.add(f); return () => this.watchers.delete(f); }
  /** Cambia algo y avisa una sola vez por cuadro. */
  put(o) { Object.assign(this, o); if (!this.told) { this.told = true; Promise.resolve().then(() => { this.told = false; for (const f of Array.from(this.watchers)) f(); }); } }
  get stage() { return this.direct && this.profile ? "app" : this.email === null && !this.guest ? "entrar" : this.email !== null && !this.profile ? "perfiles" : "app"; }
  get cloudConfigured() { return cloudConfigured; }
  configureCatalogs() {
    if (!Standard.configure || !Standard.configure(this.imported || [], this.customCatalog || Secret.get("addon") || Secret.get("compartido"))) return;
    this.lists = {}; this.platformRows = {}; this.covers = {}; this.lastTaste = null;
    if (this.addon === Standard) { this.put({ manifest: null, manifestError: null, forYou: NOTHING, forYouReady: false }); this.loadManifest(); }
  }
  async setCatalog(value) {
    const url = value ? Addon.of(value) : null;
    if (value && !url) throw new Error("Escribe una URL de manifest válida.");
    await Credentials.set(CATALOG_PROFILE, url ? { url: url.base } : null);
    this.customCatalog = url?.base || null; this.configureCatalogs();
  }
  async connect(value) {
    if (this.direct || this.cloudConfigured === false) return this.setCatalog(value);
    const a = Addon.of(value); if (!a) throw new Error("Escribe una URL de addon válida.");
    if (this.email !== null) await this.cloud.saveAddon(a.base);
    Secret.set("addon", a.base); Store.set("addonDeCuenta", this.email ? "1" : null);
    this.pickAddon(); this.configureCatalogs(); await this.loadManifest(true);
  }
  async enterDirect(authKey, user) {
    await this.stremio.activate(DIRECT_PROFILE);
    await this.stremio.attach(DIRECT_PROFILE, this.stremio.generation, authKey, user);
    const name = user.email || "Stremio";
    Store.set("directProfile", JSON.stringify({ name })); Store.set("sinCuenta", null);
    this.put({ direct: true, guest: false, profile: { id: DIRECT_PROFILE, name, color: 0, tastes: [], avatar: null, photo: null },
      library: new Library(), notice: null });
    this.pickAddon(); this.loadManifest();
  }
  async directLogin(email, password) {
    const s = await this.stremio.api.login(email.trim(), password);
    await this.enterDirect(s.authKey, s.user);
  }
  async directClaim(code) {
    const key = await this.stremio.api.claimLink(code);
    if (!key) return false;
    await this.enterDirect(key, await this.stremio.api.getUser(key)); return true;
  }
  get today() { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }

  // Addon

  pickAddon() {
    const read = k => { const l = Secret.get(k); return l ? Addon.of(l) : null; }, own = read("addon"), shared = read("compartido"), old = this.addon, a = Standard.configure ? Standard : own || shared || Standard;
    this.put({ source: own ? "own" : shared ? "shared" : "standard" }); if (a.base !== old.base) { this.lists = {}; this.put({ addon: a, manifest: null, manifestError: null }); }
  }
  async disconnect() {
    if (this.direct) return this.setCatalog(null);
    if (this.email !== null) try { await this.cloud.saveAddon(null); } catch (e) { return this.put({ notice: "No se pudo quitar el link de tu cuenta. " + e.message }); }
    Store.set("addonDeCuenta", null); Secret.set("addon", null); this.pickAddon(); this.loadManifest();
  }
  async loadManifest(force = false) {
    if (this.manifest && !force) return; const a = this.addon, ticket = this.manifestTicket = (this.manifestTicket || 0) + 1; this.put({ manifestError: null });
    if (force && a === Standard && Standard.refreshProviders) {
      Standard.refreshProviders(); this.lists = {}; this.covers = {};
    }
    try { const m = await a.manifest(); if (a === this.addon && ticket === this.manifestTicket) this.put({ manifest: m }); } catch (e) { if (a === this.addon && ticket === this.manifestTicket) this.put({ manifestError: e.message }); }
  }
  async loadShared() {
    let l; try { l = await this.cloud.addons(); } catch (e) { return; } // sin conexión se queda como estaba
    if (this.email === null) return; const mine = Secret.get("addon"), before = this.addon.base;
    // Tu link vive en tu cuenta: el de aquí se sube si la cuenta no tenía; si lo cambiaste o quitaste en otro aparato, aquí también
    if (l.own) { if (mine !== l.own) Secret.set("addon", l.own); Store.set("addonDeCuenta", "1"); }
    else if (mine && Store.get("addonDeCuenta")) { Secret.set("addon", null); Store.set("addonDeCuenta", null); }
    else if (mine) await this.keepAddon(mine);
    Secret.set("compartido", l.shared); this.pickAddon(); if (this.addon.base !== before) await this.loadManifest();
  }
  /** Guarda tu link en tu cuenta. Si no se pudo, se queda aquí y se intenta la próxima vez. */
  async keepAddon(link) { if (this.email === null) return; try { await this.cloud.saveAddon(link); Store.set("addonDeCuenta", "1"); } catch (e) { Store.set("addonDeCuenta", null); } }
  /** Las listas de géneros y categorías siempre salen del addon de fábrica. */
  sourceOf(c) { return c.id.startsWith("lun.") || c.provider !== undefined ? Standard : this.addon; }
  async titles(c) { const k = c.id; if (this.lists[k]) return this.lists[k]; const l = await this.sourceOf(c).titles(c); if (l.length) this.lists[k] = l; return l; }
  cached(c) { return this.lists[c.id] || null; }
  /** Al volver otro día, las listas se piden de nuevo e Inicio se arma con lo de hoy. */
  newDay() { if (this.day !== this.today) { this.lists = {}; this.platformRows = {}; this.lastTaste = null; this.put({ day: this.today }); } }
  /** La foto de cada género sale de su Top 10 de hoy. Cambia cada día, no se repite entre géneros y se guarda para que salga de inmediato. */
  async loadArt(g) {
    const d = this.day, now = () => this.art[g.id] && this.art[g.id].day === d; if (now()) return; let l; try { l = await this.titles(lun(g.movies ? "movie" : "series", "top", g.id)); } catch (e) { return; }
    if (now()) return; const used = Object.values(this.art).filter(x => x.day === d).map(x => x.id), good = l.filter(x => x.background && !used.includes(x.id)).slice(0, 5), t = good[d % good.length]; if (!t) return;
    this.art = { ...this.art, [g.id]: { image: t.background, id: t.id, day: d } }; Store.set("fondosGeneros", JSON.stringify(this.art)); this.put({});
  }
  async loadCovers(shelves) {
    await Promise.all(shelves.map(async s => {
      if (this.covers[s.name]?.day === this.day || s.available === false) return;
      try {
        const titles = await this.titles(s.lists[0][1]), t = titles.find(x => x.background) || titles[0];
        if (t) { this.covers = { ...this.covers, [s.name]: { title: t.name, image: t.background || t.poster, day: this.day } }; this.put({}); }
      } catch { /* Keep the platform tile available without artwork. */ }
    }));
  }
  /** La portada pasa por lo mejor de "Para ti"; sin gustos todavía, por lo más visto. Cada día empieza en otro título. */
  async heroes() {
    for (let i = 0; i < 75 && !this.forYouReady; i++) await pause(80);
    let l = this.forYou.mixed.slice(0, 12); if (l.length < 4) { const [m, s] = await Promise.all([this.titles(lun("movie", "top")), this.titles(lun("series", "top"))]); l = zip(m, s); }
    l = l.slice(0, 10); const n = l.length ? this.day % l.length : 0; return l.slice(n).concat(l.slice(0, n));
  }
  /** De qué plataforma es lo que dejaste a medias, cuando el guardado no lo dice. */
  platforms(t) { return t.platforms.length ? t.platforms : this.learned[t.id] || []; }
  async learnPlatforms() { for (const { title: t } of this.library.continueWatching.slice(0, 20)) if (!t.platforms.length && !this.learned[t.id]) try { this.learned[t.id] = (await this.addon.details(t.kind, t.id)).platforms; this.put({}); } catch (e) { /* se intenta la próxima vez */ } }

  // Para ti

  get tastes() { return this.profile ? this.profile.tastes : []; }
  get moreSeries() { const l = this.library.progress.slice(0, 20); return l.filter(p => p.title.kind === "series").length > l.filter(p => p.title.kind === "movie").length; }
  async loadForYou() {
    const s = this.library.signals(this.tastes), known = this.library.known(this.tastes), key = s.map(x => x.id + Math.trunc(x.weight * 4)).join("") + "|" + known.length, who = this.profile;
    if (key === this.lastTaste) return; this.lastTaste = key;
    if (!s.some(x => x.weight > 0) && !Standard.configure) { this.platformRows = {}; return this.put({ forYou: NOTHING, forYouReady: true }); }
    try { const f = await Standard.forYou(s, known); if (who !== this.profile) return; this.platformRows = {}; this.put({ forYou: f, forYouReady: true }); } catch (e) { this.lastTaste = null; this.put({ forYouReady: true }); } // se queda lo que había
  }
  async forYouOn(platform) {
    if (this.platformRows[platform]) return this.platformRows[platform]; const s = this.library.signals(this.tastes); if (!s.some(x => x.weight > 0)) return NOTHING;
    try { return this.platformRows[platform] = await Standard.forYou(s, this.library.known(this.tastes), platform); } catch (e) { return NOTHING; }
  }
  async saveTastes(l) {
    if (!this.profile) return; const p = { ...this.profile, tastes: l.slice(0, 20).map(t => Title.of({ id: t.id, type: t.kind, name: t.name, poster: t.poster })) };
    this.put({ profile: p }); this.keepProfile(); try { await this.cloud.update(p); } catch (e) { this.put({ notice: e.message }); } this.loadForYou();
  }
  /** Si la app se quedó abierta atrás un buen rato, al volver también pregunta. */
  away() { this.left = Date.now(); }
  back() { const long = this.left && Date.now() - this.left > 600000; this.left = 0; if (long && this.profile && !this.playing) this.switchProfile(); }
  keepProfile() { if (this.profile) this.last = this.profile.id; Store.set("perfil", this.profile ? JSON.stringify(Profile.json(this.profile)) : null); }

  // Mi lista y progreso

  toggleLike(t) {
    if (this.direct && this.stremioState) return this.stremio.setLibrary(t, !this.library.isLiked(t.id));
    this.change(2000, l => l.toggleLike(t));
  }
  save(p) { if (this.stremioState) return; this.change(30000, l => l.save(p)); }
  playback(p, elapsed, delta, finished = false) {
    if (!this.stremioState) return this.save(p);
    this.stremio.enqueue({ kind: "progress", title: p.title, videoID: p.videoID,
      position: p.position, duration: p.duration, elapsed, delta, finished, file: p.file });
  }
  markWatched(title, videoID, watched) {
    if (!this.stremioState) return false;
    return this.stremio.mark(title, videoID, watched);
  }
  /** El archivo con el que se quedó a medias, para seguir con el mismo. */
  fileFor(id) { const p = id && this.library.progressFor(id); return p && p.file && !Progress.finished(p) && p.position > 60 ? p.file : null; }
  forget(t) {
    if (this.stremioState) {
      for (const p of this.library.progress.filter(p => p.title.id === t.id))
        this.stremio.enqueue({ kind: "clear", title: t, videoID: p.videoID });
      return;
    }
    this.change(2000, l => l.forget(t.id));
  }
  log(w) { if (this.profile) this.change(30000, l => l.log(w)); }
  change(soon, f) { this.put({ library: f(this._library) }); this.keepLibrary(); this.plan(soon); }
  file(p) { return "biblioteca" + (p ? "-" + p.id : ""); }
  keepLibrary(now = false) { const go = () => { clearTimeout(this.saving); this.saving = null; Store.set(this.file(this.profile), this._library.json()); }; if (now) go(); else if (!this.saving) this.saving = setTimeout(go, 400); }

  // Entrar y salir

  useWithoutAccount() { Store.set("sinCuenta", "1"); this.put({ guest: true, profile: null, library: Library.of(Store.get("biblioteca")), notice: null }); }
  leaveGuest() { Store.set("sinCuenta", null); this.put({ guest: false }); }
  /** true cuando el teléfono ya dijo que sí y la tele quedó adentro. */
  async claim(t) {
    const pass = await this.cloud.qrClaim(t); if (!pass) return false; const link = pass.box && t.open(pass.box);
    if (link && Addon.of(link)) { Secret.set("addon", Addon.of(link).base); this.pickAddon(); }
    this.leaveGuest(); this.put({ profiles: [], profile: null, library: new Library(), notice: null, email: pass.email });
    await this.checkIn(true); if (this.email === null) return true;
    await this.loadShared(); try { await this.loadProfiles(); } catch (e) { this.put({ notice: e.message }); } this.loadManifest(); return true;
  }
  /** Con correo y contraseña, escritos con el control. */
  async signIn(mail, password) {
    await this.cloud.signIn(mail.trim().toLowerCase(), password); this.leaveGuest(); this.put({ profiles: [], profile: null, library: new Library(), notice: null, email: this.cloud.session.email }); await this.checkIn(true); if (this.email === null) return;
    await this.loadShared(); try { await this.loadProfiles(); } catch (e) { this.put({ notice: e.message }); } this.loadManifest();
  }
  async checkIn(force = false) {
    if (this.email === null || (!force && Date.now() - this.checkedIn < 600000)) return; let id = Store.get("aparato"); if (!id) Store.set("aparato", id = uuid());
    try { await this.cloud.touch(id, KIND, system(), VERSION, this.profile && this.profile.id); this.checkedIn = Date.now(); }
    catch (e) { if (e.what === "blocked") { this.put({ playing: null }); Secret.set("addon", null); Secret.set("compartido", null); this.pickAddon(); this.clear(); this.put({ notice: e.message }); } }
  }
  /** La cerraron o venció: el link compartido no se queda en la tele. */
  closed() { if (this.email !== null) { Secret.set("compartido", null); if (Store.get("addonDeCuenta")) Secret.set("addon", null); this.pickAddon(); this.clear(); } }
  clear() {
    this.stremio.activate(null);
    Store.set("addonDeCuenta", null);
    clearTimeout(this.planned); this.planned = null; clearTimeout(this.saving); this.saving = null; for (const p of this.profiles.concat(this.profile || [])) Store.set(this.file(p), null);
    Store.set("perfil", null); Store.set("perfiles", null); this.lastTaste = null; this.platformRows = {}; this.checkedIn = 0;
    this.put({ email: null, profile: null, profiles: [], library: Library.of(Store.get("biblioteca")), forYou: NOTHING, forYouReady: false, syncProblem: null });
  }
  async signOut(force) {
    if (this.direct) {
      if (!force && this.stremioState?.pending) { await this.stremio.sync(); if (this.stremioState?.pending) return false; }
      await this.stremio.unlink(); this.stremio.activate(null); Store.set("directProfile", null);
      this.put({ direct: false, profile: null, library: new Library(), forYou: NOTHING }); return true;
    }
    const pending = () => this.profiles.some(p => this.stremio.read(p.id).pending.length);
    if (!force && (this._library.hasPending || pending())) {
      await this.sync(); await this.stremio.sync();
      if (this._library.hasPending || pending()) return false;
    }
    for (const p of this.profiles) await this.stremio.forgetProfile(p.id);
    const c = this.cloud.signOut(); await Promise.race([c, pause(6000)]); this.cloud.session = null; Secret.set("sesion", null); Secret.set("compartido", null); Secret.set("addon", null); this.pickAddon(); this.clear(); return true;
  }

  // Perfiles

  async loadProfiles() {
    const l = await this.cloud.profiles(); if (this.email === null) return; Store.set("perfiles", JSON.stringify(l.map(Profile.json))); const mine = this.profile, now = mine && l.find(p => p.id === mine.id);
    this.put({ profiles: l }); if (!mine) return;
    if (!now) { Store.set(this.file(mine), null); this.switchProfile(); } else if (JSON.stringify(now) !== JSON.stringify(mine)) { this.put({ profile: now }); this.keepProfile(); }
  }
  choose(p) { this.lastTaste = null; this.platformRows = {}; this.checkedIn = 0; this.put({ library: Library.of(Store.get(this.file(p))), profile: p, forYou: NOTHING, forYouReady: false }); this.keepProfile(); this.stremio.activate(p.id); this.plan(0); }
  async saveProfile(p, isNew) {
    if (isNew) await this.cloud.addProfile(p); else await this.cloud.update(p, true); try { await this.loadProfiles(); } catch (e) { /* se baja la próxima vez */ }
    this.put({ profiles: this.profiles.some(x => x.id === p.id) ? this.profiles.map(x => x.id === p.id ? { ...x, name: p.name, color: p.color, avatar: p.avatar, photo: p.photo } : x) : this.profiles.concat(p) }); if (this.profile && this.profile.id === p.id) { this.put({ profile: p }); this.keepProfile(); }
  }
  async removeProfile(p) { await this.cloud.removeProfile(p); await this.stremio.forgetProfile(p.id); Store.set(this.file(p), null); this.put({ profiles: this.profiles.filter(x => x.id !== p.id) }); if (this.profile && this.profile.id === p.id) { clearTimeout(this.saving); this.saving = null; this.switchProfile(); } }
  switchProfile() {
    const p = this.profile; if (p) { if (this.saving) this.keepLibrary(true); const c = this._library.pending;
      if (this.stremioState) c.progress = [];
      if (c.likes.length || c.progress.length) this.cloud.push(c, p.id).then(() => { const f = this.file(p), s = Store.get(f); if (s && !(this.profile && this.profile.id === p.id)) Store.set(f, Library.of(s).confirm(c).json()); }, () => {}); }
    this.stremio.activate(null);
    clearTimeout(this.planned); this.planned = null; this.put({ profile: null, library: new Library() }); this.keepProfile();
  }

  // Sincronizar

  plan(after) { if (this.email === null || !this.profile || (this.planned && after > 5000)) return; clearTimeout(this.planned); this.planned = setTimeout(() => { this.planned = null; this.sync(); }, after); }
  /** Baja lo nuevo, lo junta con lo de aquí y sube lo que falte. Sin internet se intenta después. */
  async sync() {
    this.stremio.sync();
    const p = this.profile; if (!p || this.email === null) return; if (this.syncing) { this.again = true; return; } this.syncing = true; const same = () => this.profile && this.profile.id === p.id;
    try {
      await this.loadProfiles(); if (!same()) return; await this.checkIn(); await this.loadShared(); if (!same()) return;
      const news = await this.cloud.pull(p.id, this._library.cursor); if (!same()) return;
      if (this.stremioState) news.progress = [];
      if (news.likes.length || news.progress.length) this.put({ library: this._library.merge(news) });
      const out = this._library.pending; if (this.stremioState) out.progress = [];
      if (out.likes.length || out.progress.length) { await this.cloud.push(out, p.id); if (!same()) return; this.put({ library: this._library.confirm(out) }); }
      const seen = Object.values(this._library.watches); if (seen.length) { await this.cloud.add(seen, p.id); if (!same()) return; this.put({ library: this._library.confirmWatches(seen) }); }
      this.keepLibrary(); this.put({ syncProblem: null });
    } catch (e) { if (!(e instanceof Trouble)) console.warn("sincronizar", e.name); this.put({ syncProblem: e.message }); } finally { this.syncing = false; if (this.again) { this.again = false; this.plan(0); } }
  }

  async history(before) {
    if (this.direct) return (this.stremioState?.history || []).filter(w => !before || w.started < before).slice(0, 100);
    return this.cloud.history(this.profile.id, before);
  }
  get trackPrefs() { return readTrackPrefs(Store, this.profile?.id); }
  setTrackPref(field, value) { if (saveTrackPref(Store, this.profile?.id, field, value)) this.put({}); }
  prefer(s) { Store.set("audio", s); this.put({ speech: s }); }
  get captions() { return !Store.get("subtitulosApagados"); } set captions(v) { Store.set("subtitulosApagados", v ? null : "1"); }
  get captionSize() { return Number(Store.get("tamanoSubtitulos")) || 26; } set captionSize(v) { Store.set("tamanoSubtitulos", String(v)); this.put({}); }
}
export { Ticket, Times };
