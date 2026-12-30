import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon, Photo, Pill, Spinner, Tap, app } from "./kit.jsx";
import { Vista } from "./vista.js";
import { Episode, Progress, Skipper, Title, Version, clock, sized, skipping, uuid } from "./nucleo.js";
import { Pick, Subs, fileTracks, head, matchTracks } from "./pistas.js";
import { screen } from "./pantalla.js";
import { Focus } from "./foco.js";

class Player {
  constructor(r, draw) {
    this.r = r; this.draw = draw; const p = app.library.progressFor(r.videoID); this.from = p && !Progress.finished(p) && p.position > 61 ? Math.max(0, p.position - 5) : 0;
    Object.assign(this, { position: this.from, duration: 0, playing: true, waiting: true, problem: null, aim: null, controls: true, panel: null, audio: [], audioID: null, captions: [], captionID: null, online: [], onlineID: null, onlineNote: "Buscando…", line: null, shift: 0, note: null });
    Object.assign(this, { cues: [], own: null, ownUntil: 0, ownSeen: false, started: false, closed: false, watched: 0, tick0: performance.now(), lastSave: 0, watch: null, landed: 0, decided: false, searched: false, tracks: null, picked: false });
    const n = r.episode && Title.after(r.title, r.episode); this.following = n && Episode.isOut(n) ? n : null; this.skips = new Skipper(r, this.following); this.offer = null; this.original = r.title.original || (r.title.genres.some(g => g === "Animación" || g === "Anime") ? "ja" : null);
    this.screen = screen({ ready: () => { this.live = true; this.settle(); this.show(); setTimeout(() => { if (!this.closed && this.vista) this.vista.warm(); }, 4000); }, wait: v => { this.waiting = v; this.show(); }, end: () => this.ended(), error: (t, d) => { this.problem = t; this.detail = d; this.controls = true; this.waiting = false; this.show(); }, text: (t, ms) => this.told(t, ms), stuck: () => this.tell("Este archivo no deja adelantar en esta TV. Prueba con otra versión.") });
    this.timer = setInterval(() => this.tick(), 250); this.begin(); this.subs(); this.poke();
  }
  show() { if (!this.closed) this.draw(); }
  /** Antes de abrir se piden los primeros bytes: dan la dirección final y los nombres de las pistas. */
  async begin() {
    const first = await head(this.r.version.url, 262144, 8000); if (this.closed) return; this.url = first.url || this.r.version.url; this.vista = new Vista(this.url, () => this.show());
    this.file = fileTracks(this.url, first.bytes ? first : null).catch(() => null); this.screen.open(this.url, this.from);
  }
  async settle() {
    const tele = this.screen.tracks(), file = await Promise.race([this.file || null, new Promise(r => setTimeout(r, 6000, null))]); if (this.closed || this.problem) return;
    const a = matchTracks(tele, file, "AUDIO"), s = matchTracks(tele, file, "TEXT"); this.rawAudio = a; this.rawText = s; this.audio = Pick.tidy(a, this.original); this.captions = Pick.tidy(s, null, true);
    const now = this.screen.current(); this.audioID = now !== null && a.some(t => t.id === now) ? now : a.length ? a[0].id : null;
    if (!this.picked) { this.picked = true; const want = Pick.audio(a, app.speech, this.original); if (want !== null && want !== this.audioID) this.pickAudio(want); }
    const t = a.find(x => x.id === this.audioID); if (t && t.mute) this.tell("El audio de esta versión viene en un formato que las Samsung casi nunca reproducen. Si no se oye, elige otra versión.");
    if (!this.decided) this.decide(); this.show();
  }
  async subs() {
    try { this.online = await Subs.find(this.r.title.kind, this.r.videoID, this.r.version.filename || this.r.version.name); this.onlineNote = this.online.length ? null : "No hay en español ni inglés"; } catch (e) { this.onlineNote = "No se pudieron cargar"; }
    this.searched = true; if (this.decided) this.autoOnline(); this.show();
  }
  get tongue() { const t = (this.rawAudio || []).find(x => x.id === this.audioID); return t ? Pick.language(t) : null; }
  get spanish() { const l = this.tongue; return l ? l === "es" : Version.latino(this.r.version); }
  /** Si el audio no está en español se ponen solos en español: primero los del archivo; si no, los de OpenSubtitles. */
  decide() { this.decided = true; if (this.spanish || !app.captions) return; const own = Pick.spanish(this.rawText.filter(t => this.captions.some(c => c.id === t.id))); if (own !== null) { this.pickText(own); this.ownSince = this.watched; this.auto = true; } else if (this.searched) this.autoOnline(); }
  async autoOnline() {
    if (this.onlineID || this.captionID !== null || !app.captions || this.spanish) return; const token = this.job = {};
    const r = await Subs.firstComplete(this.online.filter(h => h.spanish), this.r.title.kind); if (r && this.job === token && !this.closed) { this.cues = r.cues; this.onlineID = r.hit.id; this.show(); }
  }
  told(t, ms) { if (this.captionID === null) return; this.ownSeen = true; this.own = Subs.clean(t) || null; this.ownUntil = performance.now() + ms; this.tick(); }
  tick() {
    if (this.closed) return; const now = performance.now(), step = Math.min(2, (now - this.tick0) / 1000), was = this.position, old = this.line; this.tick0 = now; if (!this.live || this.problem) return;
    const d = this.screen.duration(); if (d > 0) this.duration = d; this.position = this.screen.time(); if (this.playing && !this.waiting && this.position !== was) { this.watched += step; this.started = true; }
    if (this.captionID !== null && !this.playing) this.ownUntil += step * 1000;
    this.line = this.cues.length ? Subs.line(this.position - this.shift, this.cues) : this.captionID !== null && now < this.ownUntil ? this.own : null;
    // Hay archivos cuyos subtítulos la tele no entrega: si pasan dos minutos en blanco se buscan en OpenSubtitles
    if (this.auto && !this.ownSeen && this.captionID !== null && this.watched - this.ownSince > 120) { this.auto = false; this.captionID = null; if (this.searched) this.autoOnline(); }
    if (this.started && this.playing && Date.now() - this.lastSave > 8000) this.save(); if (this.offering() || this.controls || this.line !== old) this.show();
  }
  save(finished = false) {
    if (!this.started || this.duration <= 0) return; this.lastSave = Date.now(); const { r } = this;
    if (this.watched >= 30) { this.watch = { ...(this.watch || { id: uuid(), videoID: r.videoID, title: r.title, episode: r.episode, started: Date.now() - Math.round(this.watched * 1000), device: "Samsung TV" }), seconds: Math.round(this.watched) }; app.log(this.watch); }
    app.save({ videoID: r.videoID, title: r.title, episode: r.episode, position: finished ? this.duration : this.position, duration: this.duration, updated: Date.now(), deleted: false, file: Version.key(r.version) });
  }
  ended() { if (!this.started) return; this.save(true); this.over = true; if (this.following) this.next(); else app.put({ playing: null }); }
  close() { if (this.closed) return; if (!this.over) this.save(); this.closed = true; clearInterval(this.timer); clearTimeout(this.hide); clearTimeout(this.noteTimer); if (this.vista) this.vista.close(); this.screen.close(); }
  retry() { this.problem = null; this.waiting = true; this.live = false; this.playing = true; this.screen.want = true; this.screen.open(this.url, this.position > 5 ? this.position : 0); this.show(); }
  tell(t) { this.note = t; clearTimeout(this.noteTimer); this.noteTimer = setTimeout(() => { this.note = null; this.show(); }, 9000); this.show(); }

  pickAudio(id) { this.screen.audio(id); this.audioID = id; this.show(); }
  pickText(id) { this.captionID = id; this.own = null; this.screen.text(id); }
  drop() { this.job = null; this.auto = false; this.cues = []; this.onlineID = null; }
  captionsOff() { this.drop(); this.pickText(null); app.captions = false; this.show(); }
  caption(id) { this.drop(); this.pickText(id); app.captions = true; this.show(); }
  async fetched(h) { this.drop(); app.captions = true; const token = this.job = {}; this.onlineNote = "Cargando…"; this.show(); try { const c = await Subs.cues(h); if (this.job !== token) return; this.pickText(null); this.cues = c; this.onlineID = h.id; this.onlineNote = null; } catch (e) { if (this.job === token) this.onlineNote = "Ese no se pudo cargar"; } this.show(); }
  nudge(d) { this.shift = Math.min(60, Math.max(-60, this.shift + d)); this.show(); }

  toggle() { if (this.problem) return this.retry(); if (this.aim !== null) return this.land(); this.playing = !this.playing; this.screen.play(this.playing); if (!this.playing) this.save(); this.poke(); }
  go(s) { const t = Math.min(Math.max(0, s), Math.max(0, this.duration - 1)); this.landed = Date.now(); this.aim = null; this.position = t; this.waiting = true; this.screen.seek(t); clearTimeout(this.waited); this.waited = setTimeout(() => { this.waiting = false; this.show(); }, 4000); this.show(); }
  /** Modo línea de tiempo: la película espera en pausa. Cada toque suma y, si lo dejas apretado, avanza más rápido. No salta hasta que piques OK; con Atrás se queda donde ibas. */
  hop(way, held) { if (this.duration <= 0) return; const step = held > 40 ? 120 : held > 20 ? 60 : held > 6 ? 30 : 10; if (this.aim === null && this.playing) this.screen.play(false); this.aim = Math.min(this.duration - 1, Math.max(0, (this.aim === null ? this.position : this.aim) + way * step)); if (this.vista) this.vista.ask(this.aim); this.poke(); }
  land() { if (this.aim === null) return; if (this.vista) this.vista.rest(); this.playing = true; this.screen.want = true; const t = this.aim; this.go(t); this.screen.play(true); this.poke(); }
  cancelAim() { this.aim = null; if (this.vista) this.vista.rest(); if (this.playing) this.screen.play(true); this.poke(); }
  /** OK sobre la línea: en modo línea de tiempo confirma el salto; si no, pausa o sigue. */
  press() { if (this.aim !== null) this.land(); else if (Date.now() - this.landed > 600) this.toggle(); }
  next() { if (this.following) this.jump(this.following); }
  async jump(e) {
    if (this.closed) return; this.panel = null; this.screen.play(false); this.waiting = true; this.show();
    try { const v = await app.addon.versions("series", e.id), pick = v.find(x => x.name === this.r.version.name && !x.doubt) || Pick.best(v, app.speech); if (this.closed) return; if (!pick) { this.problem = `Todavía no hay versiones de ${Episode.code(e)}.`; this.waiting = false; this.show(); } else app.put({ playing: { title: this.r.title, episode: e, version: pick, videoID: e.id } }); }
    catch (x) { this.problem = x.message; this.waiting = false; this.show(); }
  }
  /** Enseña los controles y los esconde solos. */
  poke() { this.controls = true; clearTimeout(this.hide); const go = () => { if (!this.playing || this.panel || this.aim !== null || this.problem) this.hide = setTimeout(go, 1000); else { this.controls = false; this.show(); } }; this.hide = setTimeout(go, 4500); this.show(); }
  back() { if (this.aim !== null) this.cancelAim(); else if (this.panel) { this.panel = null; this.poke(); } else if (this.controls && this.playing && !this.problem) { this.controls = false; this.show(); } else app.put({ playing: null }); }
  key(k, held) {
    if (k === "toggle") { if (!held) this.toggle(); return true; } if (k === "play") { if (!this.playing) this.toggle(); return true; } if (k === "pause") { if (this.playing) this.toggle(); return true; }
    if (k === "forward" || k === "rewind") { this.hop(k === "forward" ? 1 : -1, held); return true; } if (k === "next") { if (!held) this.next(); return true; } if (k === "stop") { app.put({ playing: null }); return true; } if (k === "back") return false;
    if (this.panel || this.problem) return false; if (k === "ok" && !this.controls && this.offer && this.offer.fresh) { if (!held) this.skip(); return true; } const bar = !this.controls || (Focus.now && Focus.now.classList.contains("scrub"));
    if (bar && (k === "left" || k === "right")) { this.hop(k === "left" ? -1 : 1, held); return true; } if (bar && k === "ok") { if (!held) this.press(); return true; } if (!this.controls) { this.poke(); return true; } if (this.aim !== null) return true; this.poke(); return false;
  }
}

Object.assign(Player.prototype, skipping);

export function PlayerScreen({ request: r }) {
  const [, tick] = useState(0), m = useRef(null), el = useRef(null), from = useRef(null);
  if (!m.current) m.current = new Player(r, () => tick(n => n + 1)); const p = m.current;
  useLayoutEffect(() => { const leave = Focus.enter(el.current, { back: () => p.back(), key: (k, h) => p.key(k, h) }); return () => { p.close(); leave(); }; }, []);
  // Al enseñar los controles el foco empieza en la línea de tiempo; al cerrar una lista vuelve al botón que la abrió
  useLayoutEffect(() => { if (p.problem) { Focus.first(el.current.querySelector(".fail")); return; } if (p.panel) return;
    if (p.controls) { const b = from.current && el.current.querySelector(`[data-b="${from.current}"] .tap`); from.current = null; Focus.to(b || el.current.querySelector(".scrub")); } else Focus.to(null); }, [p.panel, p.controls, !!p.problem]);
  const at = p.aim === null ? p.position : p.aim, f = p.duration ? at / p.duration * 100 : 0, was = p.duration ? p.position / p.duration * 100 : 0, open = k => () => { from.current = k; p.panel = k; p.show(); };
  return <div class="player" ref={el}>
    {p.line && <div class={"caption " + (p.controls ? "up" : "")} style={{ fontSize: app.captionSize * 2 + "px" }}><span>{p.line}</span></div>}
    {p.waiting && p.playing && !p.problem && <div class="mid"><Spinner size={56} /></div>}
    {p.offer && p.offer.fresh && !p.controls && <div class="skip"><Icon name="skip_next" size={20} />{p.offer.text}</div>}
    {p.note && <div class="toast">{p.note}</div>}
    <div class={"controls " + (p.controls && !p.problem ? "" : "off")}>
      {!p.playing && p.aim === null && <div class="mid"><div class="paused"><Icon name="play_arrow" size={50} /></div></div>}
      <div class="deck">{p.aim === null ? <>{r.episode && <h5>{r.title.name}, {Episode.code(r.episode)}</h5>}<h2>{r.episode ? r.episode.name : r.title.name}</h2></> : <Preview p={p} />}
        <div class="g time"><Icon name={p.playing ? "pause" : "play_arrow"} size={22} /><span>{clock(at)}</span><Tap class="scrub" label="Línea de tiempo"><u /><u class="done" style={{ width: f + "%" }} />{p.aim !== null && <s style={{ left: was + "%" }} />}<b style={{ left: f + "%" }} /></Tap><span class="left">{p.duration > 0 && "-" + clock(p.duration - at)}</span></div>
        {p.aim !== null && <p class="hint">OK para ver desde aquí&nbsp;&nbsp;·&nbsp;&nbsp;Atrás para quedarte donde ibas</p>}
        <div class="g keys" data-strip style={p.aim !== null ? { visibility: "hidden" } : undefined}>{p.offer && p.offer.to !== null && <B k="saltar" text={p.offer.text} icon="skip_next" onPick={() => p.skip()} />}
          <B k="audio" text="Audio" icon="graphic_eq" onPick={open("audio")} /><B k="subs" text="Subtítulos" icon="subtitles" chosen={p.captionID !== null || !!p.onlineID} onPick={open("subs")} />
          {r.title.episodes.length > 0 && <B k="episodios" text="Episodios" icon="video_library" onPick={open("episodios")} />}{p.following && <B k="siguiente" text="Siguiente" icon="skip_next" onPick={() => p.next()} />}<B k="inicio" text="Desde el inicio" icon="replay" onPick={() => p.go(0)} /></div></div></div>
    {p.problem && <div class="fail"><h3>{p.problem}</h3><div class="g"><Pill text="Intentar de nuevo" first onPick={() => p.retry()} /><Pill text="Elegir otra versión" onPick={() => app.put({ playing: null, choosing: p.r.videoID })} /></div></div>}
    {p.panel && <Panel p={p} />}
  </div>;
}
/** El cuadrito con la imagen de ese minuto, encima de la línea. */
function Preview({ p }) {
  const c = useRef(null), img = p.vista && p.vista.near(p.aim), { r } = p, at = p.duration ? p.aim / p.duration : 0;
  useLayoutEffect(() => { if (img && c.current) { c.current.width = img.width; c.current.height = img.height; c.current.getContext("2d").putImageData(img, 0, 0); } }, [img]);
  return <div class="peek" style={{ left: `calc(${104 * 2}px + (100% - ${104 * 2 + 78 * 2}px) * ${at})` }}><div>{img ? <canvas ref={c} /> : <><Photo url={sized((r.episode && r.episode.thumbnail) || r.title.background, "w300")} eager />{!(p.vista && p.vista.dead) && <i><Spinner size={26} /></i>}</>}</div><b>{clock(p.aim)}</b></div>;
}
const B = ({ k, ...o }) => <div class="cell" data-b={k}><Pill {...o} /></div>;

function Panel({ p }) {
  const el = useRef(null);
  useLayoutEffect(() => { const leave = Focus.enter(el.current, { back: () => p.back(), key: (k, h) => ["left", "right"].includes(k) ? true : p.key(k, h) }); const o = el.current.querySelector(".tap.chosen") || el.current.querySelector(".tap"); Focus.to(o); return leave; }, []);
  const l = (text, on, go, k) => <div class="g" key={k || text}><Tap class={"opt " + (on ? "chosen" : "")} label={text} onPick={() => go()} onSeen={e => { const b = el.current.querySelector(".list"), t = e.currentTarget; b.scrollTop = t.offsetTop - (b.clientHeight - t.offsetHeight) / 2; }}><span>{text}</span>{on && <Icon name="check" size={19} />}</Tap></div>, h = (text, note) => <div class="sub" key={"h" + text}><span>{text}</span><small>{note}</small></div>, r = p.r, seen = {};
  const what = { audio: ["Audio", () => (p.audio.length ? p.audio : [{ id: p.audioID, name: "Una sola pista" }]).map(t => l(t.name + (t.mute ? " (puede no oírse)" : ""), t.id === p.audioID, () => p.pickAudio(t.id), "a" + t.id))],
    subs: ["Subtítulos", () => [l("Desactivados", p.captionID === null && !p.onlineID, () => p.captionsOff()), ...p.captions.map(t => l(t.name, t.id === p.captionID, () => p.caption(t.id), "s" + t.id)), h("OpenSubtitles", p.onlineNote), ...p.online.map(o => { seen[o.label] = (seen[o.label] || 0) + 1; return l(seen[o.label] > 1 ? `${o.label} ${seen[o.label]}` : o.label, o.id === p.onlineID, () => p.fetched(o), "o" + o.id); }),
      ...(p.onlineID ? [h("Sincronía", p.shift ? `${p.shift > 0 ? "+" : ""}${p.shift.toFixed(1)} s` : "A tiempo"), l("Adelantar medio segundo", false, () => p.nudge(-0.5)), l("Atrasar medio segundo", false, () => p.nudge(0.5))] : []), h("Tamaño"), ...[["Chico", 21], ["Normal", 26], ["Grande", 32]].map(([n, s]) => l(n, app.captionSize === s, () => { app.captionSize = s; p.show(); }))]],
    episodios: [`Temporada ${r.episode ? r.episode.season : 1}`, () => Title.inSeason(r.title, r.episode ? r.episode.season : 1).filter(Episode.isOut).map(e => l(`${e.number}. ${e.name}`, r.episode && e.id === r.episode.id, () => p.jump(e), e.id))] }[p.panel];
  return <div class="veil right"><div class="panel" ref={el}><h4>{what[0]}</h4><div class="list">{what[1]()}</div></div></div>;
}
