// Quien pone el video. En la tele es AVPlay, el reproductor propio de Samsung, que dibuja detrás de la página. En una computadora se usa <video>, solo para probar.
import { awake } from "./tele.js";
const quiet = f => { try { return f(); } catch (e) { return undefined; } };
const say = t => /CONNECTION|TIMEOUT/i.test(t) ? "Se cortó la conexión con el video." : /NOT_SUPPORTED/i.test(t) ? "Esta TV no puede abrir esta versión. Prueba con otra." : "No se pudo abrir este archivo. Prueba con otra versión.";

/** on: { ready(), wait(sí), end(), error(texto, detalle), text(línea, milisegundos) } */
class AVPlay {
  constructor(on) { this.on = on; this.av = window.webapis.avplay; this.busy = false; this.target = null; this.want = true; this.at = 0; this.live = false; this.closed = false; this.audioTry = 0; }
  open(url, from) {
    const av = this.av; this.url = url; this.live = false; this.busy = false; this.target = null; quiet(() => av.stop()); quiet(() => av.close()); awake(true);
    const fail = e => { if (!this.closed) { const n = (e && (e.name || e.message)) || String(e); this.live = false; this.on.error(say(n), n); } };
    try {
      av.open(url);
      av.setListener({
        onbufferingstart: () => this.on.wait(true), onbufferingprogress: () => {}, onbufferingcomplete: () => this.on.wait(false), oncurrentplaytime: t => { if (!this.busy) this.at = t / 1000; },
        onstreamcompleted: () => { if (!this.closed && this.live) this.on.end(); }, onerror: fail, onevent: () => {}, onsubtitlechange: (ms, t, type) => { if (String(type) !== "1") this.on.text(typeof t === "string" ? t : "", Number(ms) || 3000); }, ondrmevent: () => {},
      });
      quiet(() => av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX")); av.setDisplayRect(0, 0, 1920, 1080);
      quiet(() => av.setBufferingParam("PLAYER_BUFFER_FOR_PLAY", "PLAYER_BUFFER_SIZE_IN_SECOND", 5)); quiet(() => av.setBufferingParam("PLAYER_BUFFER_FOR_RESUME", "PLAYER_BUFFER_SIZE_IN_SECOND", 8));
      av.prepareAsync(() => {
        if (this.closed) return; quiet(() => av.setSilentSubtitle(false));
        const go = () => { if (this.closed || this.live) return; this.live = true; if (this.want) quiet(() => av.play()); this.on.ready(); this.on.wait(false); if (from > 60) setTimeout(() => this.check(from), 2500); };
        const d = this.duration(); if (d && from > d - 30) from = 0; if (from > 0) this.jump(from, go); else go();
      }, fail);
    } catch (e) { fail(e); }
  }
  /** Mientras salta no se le puede pedir nada más; si llega otro salto, se hace al terminar este. */
  jump(s, then) {
    if (this.busy) { this.target = [s, then]; return; } this.busy = true; this.at = s; let over = false; const go = s;
    const done = ok => { if (over || this.closed) return; over = true; clearTimeout(t); this.busy = false; const n = this.target; this.target = null; if (n) this.jump(n[0], n[1]); else { this.follow(); } if (then) then(ok); };
    const t = setTimeout(() => done(true), 9000); try { this.av.seekTo(Math.round(go * 1000), () => done(true), () => done(false)); } catch (e) { done(false); }
  }
  follow() { if (!this.live || this.busy) return; const s = quiet(() => this.av.getState()); if (this.want && s !== "PLAYING") quiet(() => this.av.play()); else if (!this.want && s === "PLAYING") quiet(() => this.av.pause()); }
  seek(s) { this.jump(s, () => setTimeout(() => this.check(s), 2500)); }
  /** Algunos archivos no traen índice: se pide un minuto y la tele regresa al inicio. */
  check(s) { if (this.closed || this.busy || !this.live) return; if (s > 90 && this.time() < 20) this.on.stuck(); }
  play(on) { this.want = on; awake(on); this.follow(); }
  time() { if (this.busy || !this.live) return this.at; const t = quiet(() => this.av.getCurrentTime()); return typeof t === "number" && t >= 0 ? this.at = t / 1000 : this.at; }
  duration() { if (this.busy) return 0; const d = quiet(() => this.av.getDuration()); return d > 0 ? d / 1000 : 0; }
  tracks() {
    const l = quiet(() => this.av.getTotalTrackInfo()) || [];
    return Array.from(l).map(t => { const x = quiet(() => JSON.parse(t.extra_info)) || {}; return { id: Number(t.index), type: t.type, name: "", code: x.language || x.track_lang || null, mute: /dts|truehd|mlp/i.test(x.fourCC || "") }; });
  }
  current() { const l = quiet(() => this.av.getCurrentStreamInfo()) || [], a = Array.from(l).find(t => t.type === "AUDIO"); return a ? Number(a.index) : null; }
  audio(id, left = 6) { if (this.closed) return; try { if (this.busy || this.av.getState() !== "PLAYING") throw 0; this.av.setSelectTrack("AUDIO", id); } catch (e) { clearTimeout(this.audioTry); if (left) this.audioTry = setTimeout(() => this.audio(id, left - 1), 700); } }
  text(id) { if (id !== null) { quiet(() => this.av.setSilentSubtitle(false)); quiet(() => this.av.setSelectTrack("TEXT", id)); } }
  close() { this.closed = true; clearTimeout(this.audioTry); quiet(() => this.av.stop()); quiet(() => this.av.close()); awake(false); }
}

class Plain {
  constructor(on) { this.on = on; this.v = document.createElement("video"); this.v.className = "plain"; document.body.insertBefore(this.v, document.body.firstChild); }
  open(url, from) { const v = this.v; v.src = url; v.onloadedmetadata = () => { if (from && from < v.duration - 30) v.currentTime = from; this.on.ready(); }; v.onwaiting = () => this.on.wait(true); v.onplaying = v.oncanplay = () => this.on.wait(false); v.onended = () => this.on.end(); v.onerror = () => { if (v.getAttribute("src")) this.on.error(say("NOT_SUPPORTED"), "video"); }; this.play(true); }
  seek(s) { this.v.currentTime = s; } play(on) { if (on) this.v.play().catch(() => {}); else this.v.pause(); } time() { return this.v.currentTime; } duration() { return this.v.duration || 0; }
  tracks() { return window.PISTAS || []; } current() { return window.PISTAS ? window.PISTAS.find(t => t.type === "AUDIO").id : null; } audio(id) { window.AUDIO = id; } text(id) { window.TEXTO = id; } close() { this.v.pause(); this.v.removeAttribute("src"); this.v.remove(); }
}
export const screen = on => window.webapis && window.webapis.avplay ? new AVPlay(on) : new Plain(on);
