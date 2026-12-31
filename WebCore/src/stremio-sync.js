import { StremioAPI, cloneLibraryItem } from "./stremio.js";
import { WatchedBitfield, stremioVideoOrder } from "./watched-bitfield.js";
import { preview } from "./preview.js";
import { addonURLs } from "./catalogs.js";

const copy = x => JSON.parse(JSON.stringify(x));
const iso = n => new Date(n).toISOString();
const stamp = x => Number.isFinite(Date.parse(x)) ? Date.parse(x) : 0;
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");
const order = title => stremioVideoOrder((title.episodes || []).map(e => ({ id: e.id, season: e.season, episode: e.number, released: e.released })));
const empty = () => ({ items: {}, titles: {}, files: {}, pending: [], lastSync: null, userId: null });

/** Count real playing time. Discontinuities, pauses and buffering reset the sample. */
export class PlaybackClock {
  constructor() { this.previous = null; this.elapsed = 0; this.sent = 0; }
  sample(position, playing, now, rate = 1) {
    if (!playing || !Number.isFinite(position)) { this.previous = null; return; }
    const p = this.previous; this.previous = { position, now, rate };
    if (!p) return;
    const wall = Math.max(0, (now - p.now) / 1000), advance = position - p.position;
    if (wall > 2 || advance <= 0 || advance > wall * Math.max(rate, p.rate) + 0.75) return;
    this.elapsed += Math.min(wall, advance / Math.max(0.1, p.rate));
  }
  checkpoint() { const delta = this.elapsed - this.sent; this.sent = this.elapsed; return { elapsed: this.elapsed, delta }; }
}

/** Only playback fields are changed. Unknown server fields survive every write. */
export function applyOperation(original, op) {
  const t = op.title, at = iso(op.at);
  const item = original ? cloneLibraryItem(original) : {
    _id: t.id, name: t.name, type: t.kind, poster: t.poster || null,
    posterShape: "poster", removed: true, temp: true, _ctime: at,
    state: { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0,
      timesWatched: 0, flaggedWatched: 0, duration: 0, video_id: null, watched: null, noNotif: false },
  };
  const s = item.state;
  if (op.kind === "library") {
    item.removed = !op.liked; item.temp = !op.liked;
  } else if (op.kind === "historyClear") {
    s.lastWatched = null;
  } else if (op.kind === "clear") {
    if (s.video_id === op.videoID) s.timeOffset = 0;
  } else if (op.kind === "mark") {
    if (t.kind === "movie") s.flaggedWatched = op.watched ? 1 : 0;
    else {
      const ids = order(t);
      const field = WatchedBitfield.parse(s.watched, ids);
      field.setVideo(op.videoID, op.watched);
      s.watched = field.serialize();
    }
    if (op.watched) s.lastWatched = at;
    if (s.video_id === op.videoID) s.timeOffset = 0;
  } else {
    s.video_id = op.videoID;
    s.duration = Math.max(0, Math.round(op.duration * 1000));
    s.timeOffset = op.finished ? 0 : Math.max(0, Math.round(op.position * 1000));
    s.timeWatched = Math.max(0, Math.round(op.elapsed * 1000));
    s.overallTimeWatched = (Number(s.overallTimeWatched) || 0) + Math.max(0, Math.round(op.delta * 1000));
    s.lastWatched = at;
    if (op.finished) {
      if (t.kind === "movie") s.flaggedWatched = 1;
      else {
        const field = WatchedBitfield.parse(s.watched, order(t));
        field.setVideo(op.videoID, true); s.watched = field.serialize();
      }
    }
  }
  item._mtime = at;
  return item;
}

/** Project the last resume position into the existing UI model. */
export function projectProgress(record) {
  const result = {};
  for (const item of Object.values(record.items)) {
    const s = item.state, title = record.titles[item._id] || {
      id: item._id, kind: item.type, name: item.name, poster: item.poster || null,
      background: null, logo: null, overview: null, year: null, rating: null,
      runtime: null, genres: [], cast: [], episodes: [], platforms: [], original: null,
    };
    if (!["movie", "series"].includes(title.kind) || item.removed && !item.temp) continue;
    const id = s.video_id || (title.kind === "movie" ? title.id : null);
    if (!id) continue;
    let episode = (title.episodes || []).find(e => e.id === id) || null;
    if (!episode && title.kind === "series") {
      const parts = id.match(/:(\d+):(\d+)$/);
      if (parts) episode = { id, season: +parts[1], number: +parts[2], name: "Episodio " + parts[2] };
    }
    let watched = title.kind === "movie" && !!s.flaggedWatched && !s.timeOffset;
    if (title.kind === "series" && !s.timeOffset && title.episodes?.length) {
      try { watched = WatchedBitfield.parse(s.watched, order(title)).getVideo(id); } catch { /* incomplete metadata */ }
    }
    const duration = (Number(s.duration) || 0) / 1000;
    if (!duration && !watched) continue;
    result[id] = { videoID: id, title, episode, duration: duration || 1,
      position: watched ? duration || 1 : (Number(s.timeOffset) || 0) / 1000,
      updated: stamp(item._mtime), deleted: false, file: record.files?.[id] || null };
  }
  return result;
}

/** Durable queue per profile. Storage is synchronous so playback can persist
 * before navigation or shutdown. Network work is serialized per instance and,
 * where available, across browser tabs with Web Locks. */
export class StremioSync {
  constructor({ credentials, storage = localStorage, api = null, changed = () => {}, addonsChanged = () => {}, now = Date.now, locks = globalThis.navigator?.locks } = {}) {
    this.scope = preview?.stremioMock ? "mock:" : "";
    this.credentials = { get: p => credentials.get(this.scope + p), set: (p, v) => credentials.set(this.scope + p, v) };
    this.storage = storage; this.api = api || new StremioAPI(preview?.stremioMock ? {
      apiBase: preview.base + "/api/", linkBase: preview.base + "/link/api/v2/",
    } : {});
    this.changed = changed; this.addonsChanged = addonsChanged; this.now = now; this.locks = locks;
    this.profile = null; this.session = null; this.error = null; this.busy = false;
    this.generation = 0; this.chain = Promise.resolve();
    globalThis.addEventListener?.("online", () => this.sync());
    globalThis.addEventListener?.("focus", () => this.sync());
    globalThis.document?.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.sync();
    });
    globalThis.addEventListener?.("storage", e => {
      if (this.profile && e.key === this.key(this.profile)) this.notify();
    });
  }
  key(p) { return "luneta.stremio.v1:" + this.scope + p; }
  read(p) {
    const raw = this.storage.getItem(this.key(p));
    if (!raw) return empty();
    const r = JSON.parse(raw);
    if (!r.items || !r.titles || !Array.isArray(r.pending)) throw new Error("La caché de Stremio no es válida.");
    return r;
  }
  write(p, r) {
    try { this.storage.setItem(this.key(p), JSON.stringify(r)); }
    catch { throw new Error("No se pudo guardar la biblioteca local. Revisa el espacio disponible."); }
  }
  view() {
    if (!this.profile || !this.session) return null;
    const r = this.read(this.profile), projected = copy(r.items);
    for (const op of r.pending) {
      try { projected[op.title.id] = applyOperation(projected[op.title.id], op); }
      catch { this.error = "No se pudo reconciliar el historial de episodios. Revisa los metadatos antes de reintentar."; }
    }
    const likes = {}, history = [];
    for (const item of Object.values(projected)) {
      const title = r.titles[item._id] || { id: item._id, kind: item.type, name: item.name,
        poster: item.poster || null, background: null, logo: null, overview: null, year: null,
        rating: null, runtime: null, genres: [], cast: [], episodes: [], platforms: [], original: null };
      const updated = stamp(item._mtime), added = stamp(item._ctime) || updated;
      if (!item.removed) likes[item._id] = { title, added, updated, deleted: false };
      const started = stamp(item.state.lastWatched);
      if (started) history.push({ id: item._id, videoID: item.state.video_id || item._id, title,
        episode: title.episodes?.find(e => e.id === item.state.video_id) || null,
        started, seconds: (Number(item.state.timeWatched) || 0) / 1000, device: "Stremio" });
    }
    return { email: this.session.email, lastSync: r.lastSync, pending: r.pending.length,
      busy: this.busy, error: this.error, addonsError: this.addonsError || null, likes, history: history.sort((a, b) => b.started - a.started),
      progress: projectProgress({ ...r, items: projected }) };
  }
  notify() { this.changed(this.view()); }
  async activate(profile) {
    const gen = ++this.generation; this.profile = profile || null; this.session = null; this.error = null; this.busy = false;
    this.addonsError = null; this.changed(null); this.addonsChanged([]);
    if (!profile) return;
    try {
      const s = await this.credentials.get(profile);
      if (gen !== this.generation) return;
      this.session = s; this.addonsChanged(s?.addons || []); this.notify();
      if (s) this.sync();
    } catch (e) { if (gen === this.generation) { this.error = e.message; this.changed(null); } }
  }
  async link(email, password) {
    const p = this.profile, gen = this.generation;
    if (!p) throw new Error("Selecciona un perfil primero.");
    const s = await this.api.login(email.trim(), password);
    if (gen !== this.generation) { await this.api.logout(s.authKey).catch(() => {}); throw new Error("El perfil cambió."); }
    await this.attach(p, gen, s.authKey, s.user);
  }
  async startLink() { return this.api.startLink(); }
  async claimLink(code) {
    const p = this.profile, gen = this.generation, key = await this.api.claimLink(code);
    if (!key) return false;
    const user = await this.api.getUser(key);
    await this.attach(p, gen, key, user); return true;
  }
  async attach(p, gen, authKey, user) {
    if (!p || gen !== this.generation || typeof user._id !== "string") throw new Error("No se pudo identificar la cuenta.");
    const r = this.read(p);
    if (r.userId && r.userId !== user._id && r.pending.length) throw new Error("Hay cambios pendientes de otra cuenta. Desvincula primero.");
    if (r.userId !== user._id) this.write(p, { ...empty(), userId: user._id });
    await this.credentials.set(p, { authKey, email: user.email || "", userId: user._id });
    if (gen !== this.generation) return;
    this.session = { authKey, email: user.email || "", userId: user._id }; this.error = null; this.notify(); await this.sync();
  }
  async unlink() {
    const p = this.profile, s = this.session; if (!p) return;
    ++this.generation; this.session = null; this.busy = false; this.error = null; this.changed(null); this.addonsChanged([]);
    await this.credentials.set(p, null);
    this.storage.removeItem(this.key(p));
    if (s) await this.api.logout(s.authKey).catch(() => {});
  }
  async forgetProfile(p) {
    const s = await this.credentials.get(p);
    await this.credentials.set(p, null);
    this.storage.removeItem(this.key(p));
    if (s) await this.api.logout(s.authKey).catch(() => {});
  }
  rememberTitle(title) {
    if (!this.profile || !this.session) return;
    const r = this.read(this.profile), old = r.titles[title.id];
    if (JSON.stringify(old) === JSON.stringify(title)) return;
    r.titles[title.id] = copy(title);
    try { this.write(this.profile, r); } catch (e) { this.error = e.message; }
    this.notify();
  }
  enqueue(op) {
    const p = this.profile; if (!p || !this.session) return false;
    const r = this.read(p), at = this.now(), next = { ...copy(op), id: uid(), at };
    r.titles[op.title.id] = copy(op.title);
    if (op.file) { r.files ||= {}; r.files[op.videoID] = op.file; }
    // Coalesce adjacent checkpoints without replacing an in-flight operation.
    const last = r.pending.at(-1);
    if (!this.busy && next.kind === "progress" && last?.kind === "progress" && last.videoID === next.videoID && last.title.id === next.title.id && !last.finished) {
      next.delta += last.delta || 0;
      r.pending.pop();
    }
    r.pending.push(next);
    try { this.write(p, r); } catch (e) { this.error = e.message; this.notify(); return false; }
    this.notify(); this.sync(); return true;
  }
  mark(title, videoID, watched) {
    if (!this.profile || !this.session) return false;
    const r = this.read(this.profile); let item = r.items[title.id];
    for (const op of r.pending.filter(o => o.title.id === title.id)) item = applyOperation(item, op);
    applyOperation(item, { kind: "mark", title, videoID, watched, at: this.now() });
    return this.enqueue({ kind: "mark", title, videoID, watched });
  }
  setLibrary(title, liked) { return this.enqueue({ kind: "library", title, liked }); }
  clearHistory(title) { return this.enqueue({ kind: "historyClear", title }); }
  isWatched(title, videoID) {
    if (!this.profile || !this.session) return false;
    const r = this.read(this.profile); let item = r.items[title.id];
    for (const op of r.pending.filter(o => o.title.id === title.id)) item = applyOperation(item, op);
    if (!item) return false;
    if (title.kind === "movie") return !!item.state.flaggedWatched;
    try { return WatchedBitfield.parse(item.state.watched, order(title)).getVideo(videoID); } catch { return false; }
  }
  sync() {
    const p = this.profile, s = this.session, gen = this.generation;
    if (!p || !s) return Promise.resolve();
    if (this.running && this.running.p === p && this.running.gen === gen) { this.again = true; return this.running.promise; }
    const run = async () => {
      if (gen !== this.generation) return;
      this.busy = true; this.error = null; this.notify();
      try {
        const work = () => this.reconcile(p, s, gen);
        if (this.locks) await this.locks.request(this.key(p), work); else await work();
      } catch (e) {
        if (gen === this.generation) {
          this.error = e.kind === "offline" ? "Sin conexión. Los cambios quedan pendientes." : e.message;
          if (e.kind === "offline") {
            clearTimeout(this.retry);
            this.retry = setTimeout(() => { if (gen === this.generation) this.sync(); }, 30000);
            this.retry.unref?.();
          }
        }
      }
      finally { if (gen === this.generation) { this.busy = false; this.notify(); } }
    };
    const promise = this.chain.then(run).finally(() => {
      if (this.running?.promise === promise) {
        this.running = null;
        if (this.again) { this.again = false; this.sync(); }
      }
    });
    this.running = { p, gen, promise }; this.chain = promise.catch(() => {}); return promise;
  }
  async reconcile(p, s, gen) {
    const active = () => gen === this.generation;
    const user = await this.api.getUser(s.authKey);
    if (!active()) return;
    if (user._id !== s.userId) throw new Error("La cuenta de Stremio cambió. Desvincula y vuelve a conectar.");
    // Import is read-only and must never interrupt playback synchronization.
    try {
      const urls = addonURLs(await this.api.addonCollectionGet(s.authKey));
      if (!active()) return;
      this.addonsError = null;
      if (JSON.stringify(urls) !== JSON.stringify(s.addons || [])) {
        const next = { ...s, addons: urls };
        await this.credentials.set(p, next);
        if (!active()) return;
        this.session = next; this.addonsChanged(urls);
      }
    } catch { if (active()) this.addonsError = "No se pudieron actualizar los addons de Stremio. Se conservan los anteriores."; }
    const meta = new Map(await this.api.datastoreMeta(s.authKey));
    if (!active()) return;
    let r = this.read(p);
    if (r.userId && r.userId !== s.userId) throw new Error("La caché pertenece a otra cuenta.");
    const changed = Array.from(meta).filter(([id, m]) => !r.items[id] || stamp(r.items[id]._mtime) !== m).map(([id]) => id);
    const fetched = changed.length ? await this.api.datastoreGet(s.authKey, changed) : [];
    if (!active()) return;
    if (changed.some(id => !fetched.some(item => item._id === id))) throw new Error("Stremio devolvió una biblioteca incompleta. Intenta de nuevo.");
    r = this.read(p); r.userId = s.userId;
    for (const id of Object.keys(r.items)) if (!meta.has(id)) delete r.items[id];
    for (const item of fetched) r.items[item._id] = item;
    this.write(p, r); this.notify();
    const snapshot = r.pending.slice(), updates = {}, done = [];
    for (const op of snapshot) {
      const id = op.title.id, remote = updates[id] || r.items[id];
      // Preserve a newer remote resume position when the same fields changed
      // after an offline checkpoint. Explicit marks always apply to latest state.
      if (op.kind === "progress" && remote && !updates[id] && stamp(remote._mtime) >= op.at) { done.push(op.id); continue; }
      updates[id] = applyOperation(remote, op); done.push(op.id);
    }
    if (Object.keys(updates).length) {
      await this.api.datastorePut(s.authKey, Object.values(updates));
      if (!active()) return;
    }
    if (!active()) return;
    r = this.read(p); const ack = new Set(done);
    r.items = { ...r.items, ...updates }; r.pending = r.pending.filter(op => !ack.has(op.id)); r.lastSync = this.now();
    this.write(p, r);
  }
}
