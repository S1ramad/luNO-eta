import { StreamRow } from "./stream-row.jsx";
import { chooseAudio, chooseSubtitle } from "../../WebCore/src/track-preferences.js";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Facts, Icon, Photo, Pill, Round, Spinner, app } from "./kit.jsx";
import { Portrait } from "./paginas.jsx";
import { Vista } from "../../WebCore/src/vista.js";
import { Episode, Progress, Skipper, Title, Version, clock, sized, skipping, uuid } from "../../WebCore/src/nucleo.js";
import { Pick, Subs, head } from "../../WebCore/src/pistas.js";
import { Peek, engine } from "./motor.js";
import { Host, KIND, Store } from "./puente.js";
import { PlaybackClock } from "../../WebCore/src/stremio-sync.js";
import { aheadSeconds } from "../../WebCore/src/playback-buffer.js";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2], speedName = r => r === 1 ? "1x" : r + "x";
/** Pantalla completa. La pone y la quita el programa. */
const Screen = { on: false, ears: new Set(), set(v) { if (Host.real) Host.tell("pantalla", { on: v }); else if (Host.full && Host.full(v, Screen.heard)) return; else if (v) { const e = document.documentElement, w = document.querySelector("video.sample"); if (e.requestFullscreen) e.requestFullscreen().catch(() => {}); else if (w && w.webkitEnterFullscreen) try { w.webkitEnterFullscreen(); } catch (x) { /* todavía no hay video */ } } else if (document.fullscreenElement) document.exitFullscreen(); }, heard(v) { Screen.on = v; for (const f of Screen.ears) f(); } };
Host.on("pantalla", o => Screen.heard(!!o.on)); document.addEventListener("fullscreenchange", () => { if (!Host.real) Screen.heard(!!document.fullscreenElement); });

class Player {
  constructor(r, draw) {
    this.clock = new PlaybackClock();
    this.r = r; this.draw = draw; const p = app.library.progressFor(r.videoID); this.from = p && !Progress.finished(p) && p.position > 61 ? Math.max(0, p.position - 5) : 0;
    Object.assign(this, { position: this.from, duration: 0, playing: true, waiting: true, problem: null, drag: null, look: null, controls: true, panel: null, audio: [], audioID: null, captions: [], captionID: null, online: [], onlineID: null, onlineNote: "Buscando…", line: null, shift: 0, lag: 0, rate: 1, filled: false, flash: null });
    Object.assign(this, { rawAudio: [], rawText: [], cues: [], started: false, closed: false, watched: 0, tick0: performance.now(), lastSave: 0, watch: null, decided: false, searched: false, picked: false });
    const v = Store.get("volumen"); this.vol = v === null ? 1 : Math.min(1.5, Math.max(0, Number(v))); this.muted = false;
    const n = r.episode && Title.after(r.title, r.episode); this.following = n && Episode.isOut(n) ? n : null; this.skips = new Skipper(r, this.following); this.offer = null; this.original = Pick.language({ code: r.title.original, name: r.title.original }) || (r.title.genres.some(g => g === "Animación" || g === "Anime") ? "ja" : null);
    this.engine = engine({ buffer: () => { if (this.controls || this.hud) this.show(); }, listo: () => { this.live = true; this.engine.volume(this.muted ? 0 : this.vol); if (this.rate !== 1) this.engine.speed(this.rate); if (this.lag) this.engine.delay(this.lag); if (this.filled) this.engine.fill(true); if (!this.playing) this.engine.play(false); this.poke(); setTimeout(() => { if (!this.closed && this.vista) this.vista.warm(); }, 3000); }, espera: v => { if (this.waiting !== v) { this.waiting = v; this.show(); } }, fin: () => this.ended(), error: (t, d) => this.fail(t, d), pistas: l => this.found(l), flota: note => { if (note) { this.notice = note; clearTimeout(this.noticing); this.noticing = setTimeout(() => { this.notice = null; this.show(); }, 7000); } this.poke(); }, mudo: () => this.hush(), ficha: () => this.card(), puesta: v => { if (this.playing !== v && !this.closed) { this.playing = v; if (!v) this.save(); this.poke(); } } });
    this.timer = setInterval(() => this.tick(), 200); this.begin(); this.subs(); this.poke();
  }
  show() { if (!this.closed) this.draw(); }
  /** VLC no pudo abrir el audio de este archivo: se cambia por la copia que convierte Real-Debrid, en el mismo minuto. */
  async hush() {
    if (this.hushed || this.closed) return; this.hushed = true; const i = this.rawAudio.findIndex(t => t.id === this.audioID); let o = {};
    try { o = await (await fetch(app.addon.base + "/luneta/tv", { method: "POST", body: JSON.stringify({ url: this.r.version.url, audio: Math.max(0, i), sub: -1 }) })).json(); } catch (e) { /* sin internet */ } if (this.closed) return;
    this.notice = o.url ? "Se convirtió para que se escuche aquí." : o.error === "fuera" ? "Aquí no se puede abrir el audio de esta versión, y convertirla solo funciona desde tu casa. Prueba con otra." : "Aquí no se puede abrir el audio de esta versión. Prueba con otra."; clearTimeout(this.noticing); this.noticing = setTimeout(() => { this.notice = null; this.show(); }, 9000);
    if (o.url) { this.waiting = true; this.engine.open(o.url, this.position, app.captionSize); } this.poke();
  }
  /** AirPlay con un MKV: primero se convierte. Los subtítulos del archivo van pegados a la imagen; los de internet no pasan a la TV. */
  async air() {
    this.loading = "air"; this.airing = null; this.show(); const t = this.captionID !== null ? this.captionID : this.onlineID ? Pick.spanish(this.rawText.filter(x => this.captions.some(c => c.id === x.id))) : null;
    try { await this.engine.turn(t); } catch (e) { this.airing = e.message; } this.loading = null; this.poke();
  }
  /** Lo que la TV necesita saber para enseñar esta película. */
  async card() {
    for (let i = 0; i < 25 && !this.searched && !this.closed; i++) await new Promise(f => setTimeout(f, 200)); // al empezar todavía no llegan los subtítulos
    const { r } = this, own = this.captionID !== null && !this.onlineID && this.online.find(h => h.spanish), seen = {}, texts = [];
    for (const h of this.online) { const m = /\/file\/(\d+)$/.exec(h.url); if (!m) continue; const n = seen[h.label] = (seen[h.label] || 0) + 1; texts.push({ id: h.id, lang: h.spanish ? "es" : "en", name: n > 1 ? `${h.label} ${n}` : h.label, url: `https://tu-addon.example.com/luneta/letras/${m[1]}/${Math.round(this.shift * 1000)}.vtt` }); }
    return { title: r.episode ? r.episode.name : r.title.name, sub: r.episode ? `${r.title.name}, ${Episode.code(r.episode)}` : "", image: sized((r.episode && r.episode.thumbnail) || r.title.background || r.title.poster, "w780"), texts, active: this.onlineID || (own ? own.id : null) };
  }
  /** Antes de abrir se piden los primeros bytes: dan la dirección final y dicen si es MKV, para la vista previa. */
  async begin() {
    this.engine.open(this.r.version.url, this.from, app.captionSize); const start = this.engine.real ? await this.engine.real(this.r.version.url) : this.r.version.url, first = await head(start, 4096, 9000); if (this.closed) return; const url = first.url || start, mkv = first.bytes && first.bytes[0] === 0x1a;
    this.vista = mkv ? new Vista(url, () => this.show()) : new Peek(url, () => this.show()); if (this.live) this.vista.warm();
  }
  fail(t) { if (this.closed) return; if (this.started) this.save(); this.problem = t; this.controls = true; this.waiting = false; this.panel = null; this.show(); }
  found(l) {
    if (this.closed) return; const all = l.map(t => ({ id: t.id, type: t.type, name: t.name || "", code: t.code || "", mute: !!t.mute })), a = all.filter(t => t.type === "AUDIO"), s = all.filter(t => t.type === "TEXT"); this.rawAudio = a; this.rawText = s; this.audio = Pick.tidy(a, this.original); this.captions = Pick.tidy(s, null, true);
    if (!this.picked && a.length) { this.picked = true; const want = chooseAudio(a, app.trackPrefs.audioPref, this.original); this.audioID = want !== null ? want : a[0].id; this.engine.audio(this.audioID); this.decide(); } this.show();
  }
  async subs() {
    try { this.online = await Subs.find(this.r.title.kind, this.r.videoID, this.r.version.filename || this.r.version.name); this.onlineNote = this.online.length ? null : "No hay en español ni inglés"; } catch (e) { this.onlineNote = "No se pudieron cargar"; }
    this.searched = true; if (this.decided) this.autoOnline(); this.show();
  }
  get tongue() { const t = this.rawAudio.find(x => x.id === this.audioID); return t ? Pick.language(t) : null; }
  get spanish() { const l = this.tongue; return l ? l === "es" : Version.latino(this.r.version); }
  /** Si el audio no está en español se ponen solos en español: primero los del archivo; si no, los de OpenSubtitles. */
  decide() {
    this.decided = true;
    if (this.manualSub) return;
    const prefs = app.trackPrefs, audio = this.rawAudio.find(t => t.id === this.audioID);
    const own = chooseSubtitle(this.rawText.filter(t => this.captions.some(c => c.id === t.id)), prefs.subtitlePref, prefs.audioPref, audio, this.original);
    this.pickText(own);
    if (own === null && this.searched) this.autoOnline();
  }
  async autoOnline() {
    if (this.manualSub || this.onlineID || this.captionID !== null) return;
    const prefs = app.trackPrefs, audio = this.rawAudio.find(t => t.id === this.audioID);
    const hits = this.online.map(h => ({ ...h, code: h.lang, name: h.label || "", id: h.id }));
    const id = chooseSubtitle(hits, prefs.subtitlePref, prefs.audioPref, audio, this.original);
    if (id === null) return;
    const token = this.job = {};
    const r = await Subs.firstComplete(this.online.filter(h => h.id === id), this.r.title.kind);
    if (r && this.job === token && !this.closed && !this.manualSub) { this.cues = r.cues; this.onlineID = r.hit.id; this.show(); }
  }
  tick() {
    if (this.closed) return; const now = performance.now(), step = Math.min(2, (now - this.tick0) / 1000), was = this.position, old = this.line; this.tick0 = now; if (!this.live || this.problem) return;
    const d = this.engine.duration; if (d > 0) this.duration = d; this.position = Math.min(this.engine.time, d || Infinity);
    this.clock.sample(this.position, this.playing && !this.waiting, now, this.rate);
    if (this.playing && !this.waiting && this.position !== was) { const first = !this.started; this.watched += step; this.started = true; if (first && app.stremioState) this.save(); }
    const tv = this.engine.tv; if (tv) this.engine.words(this.onlineID || (this.captionID !== null && tv.word) || null); this.line = tv || (this.engine.turned && this.engine.turned.burned) ? null : this.cues.length ? Subs.line(this.position - this.shift, this.cues) : this.engine.line ? this.engine.line(this.position) : null; if (this.engine.say) this.engine.say(this.line); if (this.started && this.playing && Date.now() - this.lastSave > 8000) this.save(); if (this.offering() || this.controls || this.hud || this.line !== old) this.show();
  }
  save(finished = false) {
    if (!this.started || this.duration <= 0) return; this.lastSave = Date.now(); const { r } = this;
    if (this.watched >= 30 && !app.stremioState) { this.watch = { ...(this.watch || { id: uuid(), videoID: r.videoID, title: r.title, episode: r.episode, started: Date.now() - Math.round(this.watched * 1000), device: KIND }), seconds: Math.round(this.watched) }; app.log(this.watch); }
    const timing = this.clock.checkpoint();
    app.playback({ videoID: r.videoID, title: r.title, episode: r.episode, position: finished ? this.duration : this.position, duration: this.duration, updated: Date.now(), deleted: false, file: Version.key(r.version) }, timing.elapsed, timing.delta, finished);
  }
  ended() { if (this.closed) return; if (this.duration > 60 && this.position < this.duration - 60) return this.fail("La conexión se cortó."); this.save(true); this.over = true; if (this.following) this.next(); else this.leave(); }
  leave() { app.put({ playing: null }); }
  close() { if (this.closed) return; if (!this.over) this.save(); this.closed = true; clearInterval(this.timer); clearTimeout(this.hide); clearTimeout(this.flashing); clearTimeout(this.noticing); if (this.vista) this.vista.close(); this.engine.close(); }
  retry() { this.problem = null; this.waiting = true; this.live = false; this.playing = true; this.picked = this.decided = false; this.engine.open(this.r.version.url, this.position > 5 ? this.position : 0, app.captionSize); this.show(); }

  pickAudio(id) { this.manualAudio = true; this.audioID = id; this.engine.audio(id); this.show(); }
  pickText(id) { this.captionID = id; this.engine.text(id); }
  drop() { this.job = null; this.cues = []; this.onlineID = null; }
  captionsOff() { this.manualSub = true; this.drop(); this.pickText(null); this.show(); }
  caption(id) { this.manualSub = true; this.drop(); this.pickText(id); this.show(); }
  async fetched(h) { this.manualSub = true; this.drop(); const token = this.job = {}; this.loading = h.id; this.show(); try { const c = await Subs.cues(h); if (this.job !== token) return; this.pickText(null); this.cues = c; this.onlineID = h.id; this.onlineNote = null; } catch (e) { if (this.job === token) this.onlineNote = "Ese no se pudo cargar"; } this.loading = null; this.show(); }
  nudge(d) { this.shift = d ? Math.min(60, Math.max(-60, Math.round((this.shift + d) * 100) / 100)) : 0; this.show(); }
  nudgeAudio(d) { this.lag = d ? Math.min(10, Math.max(-10, Math.round((this.lag + d) * 100) / 100)) : 0; this.engine.delay(this.lag); this.show(); }
  pace(r) { this.rate = r; this.engine.speed(r); this.show(); }
  fill() { this.filled = !this.filled; this.engine.fill(this.filled); this.poke(); }

  volume(v, quiet) { this.vol = Math.min(1.5, Math.max(0, v)); this.muted = false; Store.set("volumen", String(this.vol)); this.engine.volume(this.vol); if (!quiet) this.note(this.vol === 0 ? "volume_off" : "volume_up", Math.round(this.vol * 100) + "%"); this.poke(); }
  mute() { this.muted = !this.muted; this.engine.volume(this.muted ? 0 : this.vol); this.note(this.muted ? "volume_off" : "volume_up", this.muted ? "Sin sonido" : Math.round(this.vol * 100) + "%"); this.poke(); }
  note(icon, text) { this.flash = { icon, text }; clearTimeout(this.flashing); this.flashing = setTimeout(() => { this.flash = null; this.show(); }, 900); }
  toggle() { if (this.problem) return this.retry(); this.playing = !this.playing; if (this.live) this.engine.play(this.playing); if (!this.playing) this.save(); this.poke(); }
  go(s) { if (!this.live || this.duration <= 0) return; const t = Math.min(Math.max(0, s), Math.max(0, this.duration - 2)); this.clock.previous = null; this.position = t; this.engine.seek(t); this.poke(); }
  hop(d) { if (!this.live) return; this.note(d < 0 ? "replay_10" : "forward_10", `${d < 0 ? "-" : "+"}${Math.abs(d)} s`); this.go(this.position + d); }
  next() { if (this.following) this.jump(this.following); }
  async jump(e) {
    if (this.closed) return; if (!this.over) this.save(); this.panel = null; this.engine.play(false); this.playing = false; this.waiting = true; this.show();
    try { const v = await app.addon.versions("series", e.id), pick = v.find(x => x.name === this.r.version.name && !x.doubt) || Pick.best(v, app.speech); if (this.closed) return; if (!pick) this.fail(`Todavía no hay versiones de ${Episode.code(e)}.`); else app.put({ playing: { ...this.r, episode: e, version: pick, versions: v, videoID: e.id } }); } catch (x) { this.fail(x.message); }
  }
  change(v) { this.save(); app.put({ playing: { ...this.r, version: v } }); }
  open(k) { this.panel = this.panel === k ? null : k; this.poke(); }
  /** Enseña los controles y los esconde solos, con todo y cursor. */
  poke() { this.controls = true; clearTimeout(this.hide); const go = () => { if (!this.playing || !this.live || this.panel || this.drag !== null || this.look !== null || this.problem || this.engine.tv) this.hide = setTimeout(go, 700); else { this.controls = false; this.show(); } }; this.hide = setTimeout(go, 3000); this.show(); }
  /** Con el dedo: un toque enseña o esconde los controles; dos a un lado saltan 10 segundos. */
  tap(e) {
    if (!Host.touch) { if (this.panel) this.open(this.panel); else this.toggle(); return; } if (this.panel) { this.panel = null; this.poke(); return; }
    const now = performance.now(), side = e.clientX < innerWidth / 2 ? -1 : 1; clearTimeout(this.tapping); if (this.tapped && now - this.tapped.at < 320 && this.tapped.side === side) { this.tapped.at = now; this.hop(side * 10); return; }
    this.tapped = { at: now, side }; this.tapping = setTimeout(() => { if (this.closed) return; if (this.controls) { this.controls = false; clearTimeout(this.hide); this.show(); } else this.poke(); }, 240);
  }
  escape() { if (this.panel) { this.panel = null; this.poke(); } else if (Screen.on) Screen.set(false); else this.leave(); }
}

Object.assign(Player.prototype, skipping);

export function PlayerScreen({ request: r }) {
  const [, tick] = useState(0), m = useRef(null); if (!m.current) m.current = new Player(r, () => tick(n => n + 1)); const p = m.current;
  useLayoutEffect(() => () => p.close(), []); useEffect(() => { if (Host.wide) Host.wide(Screen.heard); }, []);
  useEffect(() => {
    const f = () => tick(n => n + 1); Screen.ears.add(f); Host.tell("viendo", { on: true, titulo: r.episode ? `${r.title.name}, ${Episode.code(r.episode)}` : r.title.name }); if (document.activeElement) document.activeElement.blur();
    const keys = e => { if (e.ctrlKey || e.altKey || e.metaKey) return; const k = e.key.toLowerCase(); if (e.shiftKey && k === "d") { e.preventDefault(); if (!e.repeat) { p.hud = !p.hud; p.show(); } return; } const slider = document.activeElement && document.activeElement.tagName === "INPUT", acts = { " ": () => p.toggle(), k: () => p.toggle(), mediaplaypause: () => p.toggle(), arrowleft: () => p.hop(-10), arrowright: () => p.hop(10), j: () => p.hop(-10), l: () => p.hop(10), arrowup: () => p.volume(p.vol + 0.05), arrowdown: () => p.volume(p.vol - 0.05), m: () => p.mute(), f: () => Screen.set(!Screen.on), f11: () => Screen.set(!Screen.on), n: () => p.next(), s: () => p.skip(), mediatracknext: () => p.next(), escape: () => p.escape(), backspace: () => p.leave(), browserback: () => p.leave(), home: () => p.go(0) }; const a = acts[k];
      if (!a || (slider && k.startsWith("arrow")) || (p.panel && (k === "arrowup" || k === "arrowdown"))) return; if (k !== "home" && document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); if (e.repeat && !k.startsWith("arrow")) return; e.preventDefault(); a(); };
    const back = e => { if (e.button === 3) { e.preventDefault(); p.leave(); } }; window.addEventListener("keydown", keys); window.addEventListener("mouseup", back);
    return () => { Screen.ears.delete(f); window.removeEventListener("keydown", keys); window.removeEventListener("mouseup", back); setTimeout(() => { if (!app.playing) { Host.tell("viendo", { on: false }); Screen.set(false); } }, 0); };
  }, []);
  const b = (k, icon, label, on) => <Round class={"glass " + (p.panel === k || on ? "on" : "")} icon={icon} label={label} onClick={() => p.open(k)} />, stop = e => e.stopPropagation();
  return <div class={"player " + (p.controls ? "" : "quiet ") + (p.waiting && p.playing ? "espera " : "") + (p.drag !== null ? "arrastra" : "")} onMouseMove={e => { if (!Host.touch && (e.movementX || e.movementY)) p.poke(); }} onMouseLeave={() => { if (!Host.touch && p.playing && !p.panel && p.live && !p.problem) { p.controls = false; p.show(); } }} onWheel={e => { if (!p.panel) p.volume(p.vol - Math.sign(e.deltaY) * 0.05); }}>
    {(!p.live || p.engine.tv) && <div class="before"><Photo url={sized(r.title.background, "w1280")} eager /><i /></div>}
    <div class="tapzone" onClick={e => p.tap(e)} onDblClick={() => { if (!Host.touch) Screen.set(!Screen.on); }} />
    {p.hud && <PlaybackHud p={p} />}
    {p.line && !p.problem && <div class={"caption " + (p.controls ? "up" : "")} style={{ fontSize: `calc(${app.captionSize / 26} * clamp(20px, 2.35vw, 64px))` }}><span>{p.line}</span></div>}
    {p.offer && !p.problem && !p.panel && (p.offer.fresh || p.controls) && <button type="button" class={"skip " + (p.controls ? "up" : "")} onClick={() => p.skip()}><Icon name="skip_next" />{p.offer.text}</button>}
    {p.waiting && p.playing && !p.problem && <div class="mid"><Spinner size={64} /></div>}{p.engine.tv && !p.problem && <div class="lejos"><Icon name="cast" size={22} /><b>{p.engine.tv.media ? "Viendo en " : "Mandando a "}{p.engine.tv.name}</b>{p.engine.tv.other && <small>Allá suena el audio principal del archivo.</small>}</div>}{p.notice && !p.problem && <div class="lejos"><small>{p.notice}</small></div>}{p.flash && <div class="mid"><div class="flash"><Icon name={p.flash.icon} size={40} /><b>{p.flash.text}</b></div></div>}
    {p.problem ? <div class="fail"><h3>{p.problem}</h3><p>{r.version.name}</p><div class="answers"><Pill text="Intentar de nuevo" strong onClick={() => p.retry()} />{r.versions && r.versions.length > 1 && <Pill text="Probar otra versión" onClick={() => { p.problem = null; p.panel = "versiones"; p.show(); }} />}<Pill text="Regresar" onClick={() => p.leave()} /></div></div>
      : <div class="controls" onClick={e => { if (e.target === e.currentTarget) p.tap(e); }} onDblClick={e => { if (e.target === e.currentTarget && !Host.touch) Screen.set(!Screen.on); }}><div class="head"><Round class="glass" icon="arrow_back" label="Regresar" onClick={() => p.leave()} /><div class="gap" />{p.engine.far && <Round class={"glass flota " + (p.engine.tv || p.panel === "tv" ? "on" : "")} icon={p.engine.far} label={p.engine.tv ? "Dejar de mandar a la TV" : "Mandar a la TV"} onClick={() => p.engine.far === "airplay" ? p.open("tv") : p.engine.send()} />}{p.engine.canFloat && <Round class={"glass flota " + (p.engine.floating ? "on" : "")} icon="picture_in_picture_alt" label={p.engine.floating ? "Quitar la ventana flotante" : "Ventana flotante"} onClick={() => p.engine.float()} />}{!p.engine.tv && <Round class="glass" icon={p.filled ? "fullscreen_exit" : "aspect_ratio"} label={p.filled ? "Ver completo" : "Llenar la pantalla, sin barras negras"} onClick={() => p.fill()} />}</div>
        <div class="deck"><div class="names"><div>{r.episode && <h5>{r.title.name}, {Episode.code(r.episode)}</h5>}<h2>{r.episode ? r.episode.name : r.title.name}</h2></div></div><button type="button" class="stats-toggle" aria-pressed={!!p.hud} onClick={() => { p.hud = !p.hud; p.show(); }}>Stats</button><Timeline p={p} />
          <div class="keys"><Round icon={p.playing ? "pause" : "play_arrow"} size={34} label={p.playing ? "Pausar" : "Reproducir"} onClick={() => p.toggle()} /><Round icon="replay_10" size={27} label="Retroceder 10 segundos" onClick={() => p.hop(-10)} /><Round icon="forward_10" size={27} label="Adelantar 10 segundos" onClick={() => p.hop(10)} />{p.following && <Round icon="skip_next" size={29} label="Siguiente episodio" onClick={() => p.next()} />}
            <div class="sound"><Round icon={p.muted || p.vol === 0 ? "volume_off" : p.vol < 0.5 ? "volume_down" : "volume_up"} size={25} label={p.muted ? "Activar sonido" : "Silenciar"} onClick={() => p.mute()} /><input type="range" min="0" max="1.5" step="0.01" value={p.muted ? 0 : p.vol} aria-label="Volumen" style={{ "--v": (p.muted ? 0 : p.vol) / 1.5 * 100 + "%" }} onInput={e => p.volume(Number(e.currentTarget.value), true)} onChange={e => e.currentTarget.blur()} /></div>
            <span class="clock">{clock(p.drag ?? p.position)}{p.duration > 0 && <em> / {clock(p.duration)}</em>}</span><div class="gap" />
            {r.title.episodes.length > 0 && b("episodios", "video_library", "Episodios")}{b("info", "info", "Información")}{r.versions && r.versions.length > 1 && b("versiones", "hd", "Versión")}{!p.engine.tv && b("velocidad", "speed", "Velocidad", p.rate !== 1)}{Host.light && !p.engine.tv && b("brillo", "brightness_6", "Brillo", Host.light.now !== "normal")}{b("audio", "graphic_eq", "Audio")}{b("subtitulos", "subtitles", "Subtítulos", p.captionID !== null || !!p.onlineID)}<Round class="entera" icon={Screen.on ? "fullscreen_exit" : "fullscreen"} size={29} label={Screen.on ? "Salir de pantalla completa" : "Pantalla completa"} onClick={() => Screen.set(!Screen.on)} /></div></div>
        {p.panel && <div class={"panel " + p.panel} onClick={stop} onDblClick={stop} onWheel={stop}><Panel p={p} /></div>}</div>}
  </div>;
}
function PlaybackHud({ p }) {
  const d = p.engine.diagnostics || {}, ranges = p.engine.buffered || [];
  const num = (n, unit, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) + " " + unit : "—";
  const ahead = aheadSeconds(ranges, p.position);
  return <aside class="playback-hud" aria-label="Estadísticas de reproducción" onClick={e => e.stopPropagation()}>
    <header><strong>Estadísticas de reproducción</strong><button type="button" aria-label="Cerrar diagnósticos" onClick={() => { p.hud = false; p.show(); }}>×</button></header>
    <dl>
      <dt>{d.estimated ? "VLC cache estimate" : "Búfer disponible"}</dt><dd>{num(ahead, "s")}</dd>
      <dt>Precarga local (estimada)</dt><dd>{num((p.engine.prefetched || []).reduce((n, [a,z]) => n + z - a, 0), "s")}</dd>
      <dt>Caché del relay</dt><dd>{num(d.relayMB, "MiB")}</dd>
      <dt>Precarga del navegador</dt><dd>{num(d.prefetchMB, "MiB")}</dd>
      <dt>Descarga / flujo</dt><dd>{num(d.throughput || null, "Mbps")} / {num(d.bitrate || null, "Mbps")}</dd>
      <dt>FPS renderizados / esperados</dt><dd>{num(d.renderedFps, "", 2)} / {num(d.expectedFps, "", 2)}</dd>
      <dt>Fotogramas perdidos / totales</dt><dd>{num(d.dropped, "", 0)} / {num(d.total, "", 0)} {Number.isFinite(d.dropPercent) && "(" + d.dropPercent.toFixed(1) + "%)"}</dd>
      <dt>Fotogramas tardíos / omitidos</dt><dd>{d.late ?? "—"} / {d.skipped ?? "—"}</dd>
      <dt>Salto máximo / tareas largas</dt><dd>{num(d.maxGap, "ms")} / {d.longTasks ?? "—"}</dd>
      <dt>Motor de audio</dt><dd>{d.engine || "—"}{d.wasm ? " · FLAC estéreo WASM" : ""}</dd>
      <dt>Códec / canales</dt><dd>{d.codec || "—"} / {d.channels || "—"}</dd>
      <dt>Decodificación de audio</dt><dd>{num(d.decodeMs, "ms")} · {num(d.frames, "frames", 0)}</dd>
      <dt>Descarga + remux</dt><dd>{num(d.remuxMs, "ms")}</dd>
      <dt>Atascos / cuota</dt><dd>{d.stalls ?? "—"} / {d.quota ?? "—"}</dd>
      {d.error && <><dt>Error de reproducción</dt><dd>{d.error}</dd></>}
    </dl>
  </aside>;
}
function Timeline({ p }) {
  const bar = useRef(null), at = p.drag ?? p.position, f = p.duration ? at / p.duration * 100 : 0, spot = e => { const b = bar.current.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)) * p.duration; }, look = p.drag ?? p.look;
  const watch = t => { p.look = t; if (p.vista) if (t === null) p.vista.rest(); else p.vista.ask(t); p.poke(); };
  return <div class={"scrub " + (p.drag !== null ? "held" : "")} ref={bar} role="slider" aria-label="Posición" aria-valuemin={0} aria-valuemax={Math.round(p.duration)} aria-valuenow={Math.round(at)} aria-valuetext={clock(at)} onPointerDown={e => { if (!p.duration || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); p.drag = spot(e); watch(p.drag); }}
    onPointerMove={e => { if (!p.duration) return; const t = spot(e); if (p.drag !== null) p.drag = t; watch(t); }} onPointerUp={() => { if (p.drag !== null) { const t = p.drag; p.drag = null; p.go(t); if (Host.touch) setTimeout(() => { if (!p.closed && p.drag === null) watch(null); }, 900); } }} onPointerCancel={() => { p.drag = null; p.look = null; p.show(); }} onPointerLeave={() => { if (p.drag === null) watch(null); }}><u />{(p.engine.buffered || []).map(([start, end], i) => p.duration > 0 && <u key={i} class="buffered" title={p.engine.diagnostics?.estimated ? "VLC cache estimate" : "Buffered media"} style={{ left: start / p.duration * 100 + "%", width: (end - start) / p.duration * 100 + "%" }} />)}{(p.engine.prefetched || []).map(([start, end], i) => p.duration > 0 && <u key={"pre" + i} class="prefetched" title="Precarga local (estimada)" style={{ left: start / p.duration * 100 + "%", width: (end - start) / p.duration * 100 + "%" }} />)}<u class="done" style={{ width: f + "%" }} />{p.look !== null && p.drag === null && p.duration > 0 && <s style={{ left: p.look / p.duration * 100 + "%" }} />}<b style={{ left: f + "%" }} />{look !== null && p.duration > 0 && <Preview p={p} at={look} />}</div>;
}
/** El cuadrito con la imagen de ese minuto, encima de la línea. */
function Preview({ p, at }) {
  const c = useRef(null), img = p.vista && p.vista.near(at), { r } = p;
  useLayoutEffect(() => { if (!img || !c.current) return; const e = c.current; e.width = img.width; e.height = img.height; const g = e.getContext("2d"); if (img instanceof ImageData) g.putImageData(img, 0, 0); else g.drawImage(img, 0, 0); }, [img]);
  return <div class="peek" style={{ left: `clamp(124px, ${at / p.duration * 100}%, calc(100% - 124px))` }}><div>{img ? <canvas ref={c} /> : <><Photo url={sized((r.episode && r.episode.thumbnail) || r.title.background, "w300")} eager />{!(p.vista && p.vista.dead) && <i><Spinner size={26} /></i>}</>}</div><b>{clock(at)}</b></div>;
}
function Panel({ p }) {
  const r = p.r, seen = {}, el = useRef(null), row = (k, text, on, go, extra) => <button type="button" key={k} class={"opt " + (on ? "on" : "")} aria-pressed={on} onClick={go}><span>{text}{extra && <small>{extra}</small>}</span>{p.loading === k ? <Spinner size={17} /> : on && <Icon name="check" />}</button>, sub = (t, n) => <div class="sub" key={"h" + t}><span>{t}</span><small>{n}</small></div>;
  const step = (name, v, d, f) => <div class="step"><span>{name}</span><button type="button" aria-label="Adelantar" onClick={() => f(-d)}><Icon name="remove" size={18} /></button><button type="button" class="val" title="Dejar en cero" onClick={() => f(0)}>{v ? `${v > 0 ? "+" : ""}${v.toFixed(2)} s` : "0 s"}</button><button type="button" aria-label="Atrasar" onClick={() => f(d)}><Icon name="add" size={18} /></button></div>;
  useLayoutEffect(() => { const x = el.current.querySelector(".opt.on"); if (x) x.scrollIntoView({ block: "center" }); }, [p.panel]);
  const what = {
    audio: ["Audio", () => <>{(p.audio.length ? p.audio : [{ id: p.audioID, name: "Una sola pista" }]).map(t => row("a" + t.id, t.name, t.id === p.audioID, () => p.pickAudio(t.id)))}{!p.engine.tv && !p.engine.turned && step("Sincronía", p.lag, 0.05, d => p.nudgeAudio(d))}</>],
    subtitulos: ["Subtítulos", () => <>{row("no", "Desactivados", p.captionID === null && !p.onlineID, () => p.captionsOff())}{p.captions.map(t => row("s" + t.id, t.name, t.id === p.captionID && !p.onlineID, () => p.caption(t.id)))}{sub("OpenSubtitles", p.onlineNote)}{p.online.map(o => { seen[o.label] = (seen[o.label] || 0) + 1; return row(o.id, seen[o.label] > 1 ? `${o.label} ${seen[o.label]}` : o.label, o.id === p.onlineID, () => p.fetched(o)); })}
      {p.onlineID && <>{step("Sincronía", p.shift, 0.25, d => p.nudge(d))}<div class="step"><span>Tamaño</span><button type="button" aria-label="Letra más chica" onClick={() => { app.captionSize = Math.max(16, app.captionSize - 2); p.show(); }}><Icon name="text_decrease" size={18} /></button><button type="button" aria-label="Letra más grande" onClick={() => { app.captionSize = Math.min(48, app.captionSize + 2); p.show(); }}><Icon name="text_increase" size={18} /></button></div></>}</>],
    velocidad: ["Velocidad", () => SPEEDS.map(s => row("v" + s, s === 1 ? "Normal" : speedName(s), p.rate === s, () => p.pace(s)))],
    brillo: ["Brillo", () => [["bajo", "Bajo"], ["normal", "Normal"], ["alto", "Alto"]].map(([k, t]) => row("b" + k, t, Host.light.now === k, () => { Host.light.set(k); p.show(); }))],
    tv: ["Mandar a la TV", () => <>{p.engine.canAir && p.loading !== "air" ? row("air", "Escoger mi TV", false, () => p.engine.air(), p.engine.turned ? "Ya está lista para AirPlay" : "Apple TV y TVs con AirPlay") : row("air", "AirPlay", false, () => { if (p.loading !== "air") p.air(); }, p.loading === "air" ? "Preparando el video…" : p.airing || "Apple TV y TVs con AirPlay. Tarda unos segundos en prepararse.")}
      <button type="button" class="opt" onClick={() => { p.save(); if (p.playing) p.toggle(); location.href = "luneta://ver"; }}><span>Abrir la app de luNO-eta<small>Tiene AirPlay y Chromecast. Pica Seguir viendo y continúa donde ibas.</small></span></button>
      <div class="nota"><b>Duplicar pantalla</b>{Host.mac ? "En la barra de arriba de tu Mac abre el Centro de control, pica Duplicar pantalla y escoge tu TV." : "Abre el Centro de control de tu " + Host.gadget + ", pica Duplicar pantalla, escoge tu TV y regresa aquí."}</div></>],
    versiones: ["Versión", () => <div class="versions">{r.versions.map(v => <StreamRow key={v.url} version={v} active={v.url === r.version.url} onClick={() => { if (v.url !== r.version.url) p.change(v); }} />)}</div>],
    info: ["Información", () => <div class="info"><h3>{r.episode ? r.episode.name : r.title.name}</h3><Facts t={r.title} /><p>{(r.episode && r.episode.overview) || r.title.overview || "Sin descripción."}</p>{r.people && r.people.length > 0 && <div class="folks">{r.people.slice(0, 12).map((x, i) => <div key={i}><Portrait name={x.name} photo={x.photo} size={46} /><span><b>{x.name}</b>{x.role && <small>{x.role}</small>}</span></div>)}</div>}</div>],
    episodios: ["Episodios", () => Title.seasons(r.title).filter(n => n > 0).map(n => [sub(`Temporada ${n}`), ...Title.inSeason(r.title, n).filter(Episode.isOut).map(e => row(e.id, `${e.number}. ${e.name}`, r.episode && e.id === r.episode.id, () => p.jump(e)))])],
  }[p.panel];
  return <><h4>{what[0]}</h4><div class="list" ref={el}>{what[1]()}</div></>;
}
