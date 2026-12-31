import { WorkerFilm } from "./worker-film.js";
import { PresentationMonitor } from "./presentation-monitor.js";
// Quien reproduce en la página: el <video> del navegador. Los MP4 los abre directo; los MKV se los va dando ya convertidos (mkv.js).
import { Film, Mp4Film, Links, Mal, Remote } from "./mkv.js";
import { APPLE, Host } from "./puente.js";
import { Cast } from "./tv.js";
import { audioStatus, currentAudioStatus, previewStream } from "./audio-diagnostics.js";
import { BUFFER, MIB, ByteLedger, aheadSeconds, appendWithRecovery, bufferRanges, evictionPlan, targetSeconds, prefetchRange } from "../../WebCore/src/playback-buffer.js";
export { Peek } from "../../Windows/ui/motor.js";

const Media = window.ManagedMediaSource || window.MediaSource, works = m => !!Media && Media.isTypeSupported(m), wait = ms => new Promise(r => setTimeout(r, ms));
/** Cuánto se baja por adelantado, en segundos. */
const AHEAD = BUFFER.target;

// Un solo <video> para todo: Safari le da permiso de sonar con el primer toque, y ese permiso es de ese elemento
export const video = document.createElement("video"); video.className = "sample"; video.playsInline = true; video.setAttribute("webkit-playsinline", ""); video.preload = "auto"; video.hidden = true; document.body.prepend(video); Host.light.wear();
let blessed = false, words = null;
const bless = () => { if (blessed) return; blessed = true; if (!video.currentSrc) { video.play().catch(() => {}); video.load(); } };
for (const k of ["pointerup", "click", "keydown"]) window.addEventListener(k, bless, true);
video.addEventListener("error", () => { if (!video.getAttribute("src")) blessed = true; });

class Engine {
  constructor(on) {
    this.monitor = new PresentationMonitor(video); this.on = on; this.stop = new AbortController(); this.live = false; this.start = 0; this.gen = 0; this.wish = null; this.lag = 0; this.tv = null; this.home = false; const v = video, s = { signal: this.stop.signal }, add = (k, f) => v.addEventListener(k, f, s);
    for (const k of ["progress", "timeupdate", "seeking", "seeked"]) add(k, () => on.buffer?.());
    add("playing", () => { this.stalled = false; this.begin(); on.espera(false); }); add("waiting", () => { if (this.live && !this.stalled && !v.seeking) this.stalls++; this.stalled = true; on.espera(true); }); add("seeking", () => { on.espera(true); this.wake(); }); add("seeked", () => { if (v.readyState > 2) on.espera(false); }); add("canplay", () => { if (this.live) on.espera(false); });
    add("ended", () => on.fin()); add("pause", () => { if (this.live && !this.tv && !v.ended && !this.mine && on.puesta) on.puesta(false); }); add("play", () => { if (this.live && on.puesta) on.puesta(true); });
    add("error", () => { if (v.error) audioStatus({ error: "Error de reproducción " + v.error.code }); if (this.missed && v.error && v.getAttribute("src")) return this.missed(v.error); if (v.error && v.getAttribute("src") && !this.stop.signal.aborted) this.fail(this.film ? "Se cortó el video. Intenta de nuevo." : "No se pudo leer esta versión desde la página. Prueba con otra."); });
    add("timeupdate", () => { this.wake(); if (v.webkitAudioDecodedByteCount === 0 && this.live && !this.film && !this.turned && !this.tv && !v.paused && this.deaf !== this.source && v.currentTime - this.start > 2.5) this.mute(); }); for (const k of ["enterpictureinpicture", "leavepictureinpicture", "webkitpresentationmodechanged"]) add(k, () => { this.said = undefined; if (on.flota) on.flota(); });
    this.ear = () => { if (this.tv && this.tv.media) this.follow(); else if (on.flota) on.flota(); }; Cast.ears.add(this.ear); Cast.wake();
  }
  /** Un formato que este navegador no trae: se ve la copia que convierte Real-Debrid, con el audio y los subtítulos que se hayan escogido. */
  async rescue(film, mine) {
    this.sound = film.sounds.some(t => t.number === this.sound) ? this.sound : film.sounds.length ? film.sounds[0].number : null; this.tracks(film); const sub = this.shown === undefined ? null : this.shown; let o;
    try { o = await this.convert(sub); } catch (e) { if (mine !== this.gen) return; throw new Mal(e instanceof Mal && /casa/.test(e.message) ? "Este navegador no puede con esta versión, y convertirla solo funciona desde tu casa. Prueba con otra." : "Este navegador no puede con esta versión y no se pudo convertir. Prueba con otra."); }
    if (mine !== this.gen) return; film.close(); this.film = null; this.turned = o; this.sub = sub; await this.stream(o.url, this.start);
  }
  /** El video convertido viene en HLS. Safari lo abre solo; a los demás les ayuda hls.js, que nada más se baja si hace falta. */
  async stream(url, start) {
    audioStatus({ engine: "HLS", codec: null, channels: null, wasm: false });
    const mine = this.gen; if (APPLE || !Media) return this.direct(url, start);
    if (!window.Hls) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "hls.js?1.7.5"; s.onload = ok; s.onerror = () => { s.remove(); no(new Mal("No hay internet. Intenta de nuevo.")); }; document.head.append(s); }); if (mine !== this.gen) return;
    const H = window.Hls, h = this.hls = new H({ startPosition: start > 0 ? start : 0, maxBufferLength: 12, maxMaxBufferLength: 300, maxBufferSize: BUFFER.bytes, backBufferLength: BUFFER.behind, fragLoadPolicy: { default: { maxTimeToFirstByteMs: 45000, maxLoadTimeMs: 120000, timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 0 }, errorRetry: { maxNumRetry: 6, retryDelayMs: 1000, maxRetryDelayMs: 8000 } } } }); let tries = 0;
    h.on(H.Events.ERROR, (e, d) => { if (!d.fatal || mine !== this.gen) return; audioStatus({ error: "HLS: " + [d.type, d.details].map(x => /^[a-z0-9_]+$/i.test(String(x)) ? x : "unknown").join(" / ") }); if (d.type === H.ErrorTypes.MEDIA_ERROR && tries++ < 3) h.recoverMediaError(); else if (this.missed) this.missed(d); else this.fail("Se cortó el video. Intenta de nuevo."); }); video.disableRemotePlayback = true; h.loadSource(url); h.attachMedia(video); this.go();
  }
  /** Un MP4 con audio Dolby o DTS: Chrome y Edge enseñan la imagen y se quedan callados sin avisar. Se cambia por la convertida. */
  mute() { this.deaf = this.source; audioStatus({ error: "El navegador no decodificó audio." }); this.on.flota("El navegador no está decodificando el audio. Prueba otra versión o revisa los diagnósticos de audio."); }
  tracks(film) { this.on.pistas(film.sounds.map(t => ({ id: t.number, type: "AUDIO", name: t.name, code: t.language })).concat(film.texts.map(t => ({ id: t.number, type: "TEXT", name: (t.forced ? "forced " : "") + t.name, code: t.language })), film.mute ? [{ id: 0, type: "AUDIO", name: "", code: "" }] : [])); }
  begin() { if (this.live) return; this.live = true; this.on.listo(); if (!this.film && !this.known) this.native(); }
  fail(t) { if (this.dead || this.tv) return; this.dead = true; this.on.error(t); }
  /** La dirección que sí se puede leer desde aquí. */
  async real(url) { return (await Links.real(url)).url; }
  async open(url, start) {
    this.reset(); if (this.source !== url) this.known = this.straight = null; this.source = url; this.start = start; this.live = false; this.dead = false; const mine = this.gen, signal = this.cut.signal, old = () => mine !== this.gen; video.hidden = false; video.playbackRate = 1;
    audioStatus({ engine: "Analizando", codec: null, channels: null, wasm: false, error: null });
    try {
      const stream = await previewStream(url, signal); if (old()) return;
      this.relayStats(stream, signal);
      const file = this.file = new Remote(stream); let head = null; try { head = await file.read(0, 393216, signal); } catch (e) { if (old()) return; if (!e.blocked) throw e; audioStatus({ error: "El acceso por rangos fue bloqueado por CORS o la red." }); } if (old()) return;
      let film;
      if (head && typeof Worker !== "undefined") {
        try { film = await WorkerFilm.open(stream, head, works, signal, Links.base); }
        catch (e) { if (signal.aborted) return; film = undefined; }
      }
      if (film === undefined) film = head?.[0] === 0x1a ? await Film.open(file, head, works, signal) :
        head ? await Mp4Film.open(file, head, works, signal) : null;
      if (old()) return;
      if (!film) { this.straight = file.direct; return this.direct(file.direct || stream, start); }
      this.film = film; this.monitor.expect(film.mkv.tracks.find(t => t.sort === "video")?.frame); this.straight = file.direct; const all = k => film.mkv.tracks.filter(t => t.sort === k).map(t => t.number); this.known = { audio: all("audio"), text: all("text") }; if (film.blind) return await this.rescue(film, mine); await this.mix(film, mine, signal);
    } catch (e) { if (!old()) { audioStatus({ error: "Falló la reproducción o conversión de audio." }); this.fail(e instanceof Mal ? e.message : "No se pudo abrir esta versión. Prueba con otra."); } }
  }
  /** Un MP4: lo abre el navegador por su cuenta. */
  direct(url, start) { audioStatus({ engine: "Video directo", wasm: false }); const v = video; v.disableRemotePlayback = false; v.src = url; v.addEventListener("loadedmetadata", () => { if (start > 0) v.currentTime = start; }, { once: true, signal: this.cut.signal }); this.go(); }
  native() { const l = Array.from(video.audioTracks || []); this.on.pistas(l.length ? l.map((t, i) => ({ id: i + 1, type: "AUDIO", name: t.label || "", code: t.language || "" })) : [{ id: 1, type: "AUDIO", name: "", code: "" }]); }
  go() { if (this.calm) { this.calm = false; this.begin(); this.on.espera(false); return; } if (Cast.on && !this.home && !this.tv) { this.begin(); this.lend(); return; } video.play().catch(e => { if (e.name === "NotAllowedError" && !this.stop.signal.aborted) { this.begin(); this.on.espera(false); if (this.on.puesta) this.on.puesta(false); } }); }

  /** Un MKV: se baja y convierte por pedazos, siempre un poco adelante de donde vas. */
  async mix(film, mine, signal) {
    const v = video, old = () => mine !== this.gen, m = this.media = new Media(); v.disableRemotePlayback = true; const opened = new Promise(r => m.addEventListener("sourceopen", r, { once: true })); this.url = URL.createObjectURL(m); v.src = this.url; await opened; if (old()) return;
    m.duration = film.duration; this.sound = !film.sounds.length ? null : film.sounds.some(t => t.number === this.sound) ? this.sound : film.sounds[0].number; let n = film.index(this.start);
    // El reproductor escoge el audio en cuanto sabe cuáles hay; así no se baja uno de más
    this.tracks(film);
    // Las dos entradas se crean antes de dar el primer pedazo: después ya no se deja
    let lane = this.sound === null ? null : await film.lane(this.sound, n, signal), last = -1, times = 0; if (old()) return; const track = film.sounds.find(t => t.number === this.sound);
    audioStatus({ engine: (film.container || "MKV") + " + MSE", codec: track?.codec || null, channels: track?.channels || null, wasm: !!lane?.turner });
    const pics = m.addSourceBuffer(film.video.mime), ears = lane && m.addSourceBuffer(lane.mime);
    await this.feed(pics, film.video.opening()); if (ears) { ears.timestampOffset = this.lag; await this.feed(ears, lane.opening()); } this.shifted = false; v.currentTime = this.start; this.target = this.start; this.go();
    while (!old()) {
      if (this.flushSeek) {
        this.flushSeek = false; await this.trim(pics, 0, Infinity); if (ears) await this.trim(ears, 0, Infinity);
        this.ledger = new ByteLedger(); last = -1;
      }
      if (ears && (lane.track.number !== this.sound || this.shifted)) {
        const next = await film.lane(this.sound, n, signal); if (old()) return; this.shifted = false;
        await this.trim(ears, 0, Infinity); if (next.mime !== lane.mime && ears.changeType) ears.changeType(next.mime); lane = next; const track = film.sounds.find(t => t.number === this.sound); audioStatus({ codec: track?.codec || null, channels: track?.channels || null, wasm: !!lane.turner }); ears.timestampOffset = this.lag; await this.feed(ears, lane.opening()); last = -1;
      }
      const t = v.seeking || !this.live ? v.currentTime || this.target : v.currentTime, e = this.reach(t); this.hopGap(t);
      if (t - this.lastTrim >= 3) {
        await this.evict(pics, t); if (ears) await this.evict(ears, t);
        this.ledger.retain(bufferRanges(pics.buffered, film.duration)); this.lastTrim = t;
      }
      if (e >= film.duration - 0.5) { if (m.readyState === "open" && !pics.updating) m.endOfStream(); await this.nap(signal); continue; }
      if (e - t >= targetSeconds(this.bitrate * 1e6, this.limit) || this.ledger.bytes >= this.limit || (m.streaming === false && e - t > 12)) { await this.nap(signal); continue; }
      n = film.index(e > t ? e + 0.15 : t); if (n === last) { if (++times > 1 && n + 1 < film.pieces.length) n++; } else times = 0; // ya se puso y no cubrió: sigue el de adelante
      const from = this.seekCount, began = performance.now(), p = await this.fetch(film, n, lane, signal); if (old()) return; if (this.seekCount !== from) continue;
      this.remuxMs = performance.now() - began; this.decode = lane?.turner?.stats || null;
      const end = film.pieces[n].to?.time ?? film.duration, start = film.pieces[n].from.time;
      const rate = p.video.byteLength * 8 / Math.max(.01, end - start) / 1e6;
      this.bitrate = this.bitrate ? this.bitrate * .8 + rate * .2 : rate;
      if (p.video.byteLength > this.limit) throw new Mal("El segmento de video supera el límite de memoria.");
      while (!old() && this.seekCount === from && this.ledger.bytes + p.video.byteLength > this.limit) {
        await this.evict(pics, v.currentTime); if (ears) await this.evict(ears, v.currentTime);
        this.ledger.retain(bufferRanges(pics.buffered, film.duration));
        if (this.ledger.bytes + p.video.byteLength <= this.limit) break;
        await wait(250);
      }
      if (old()) return; if (this.seekCount !== from) continue;
      last = n; await this.feed(pics, p.video); this.ledger.add(start, end, p.video.byteLength);
      if (p.audio && ears) await this.feed(ears, p.audio);
    }
  }
  /** Si se cae el internet se sigue intentando mientras quede video guardado. */
  async fetch(film, n, lane, signal) { for (let k = 0; ; k++) try { return await film.piece(n, lane, signal); } catch (e) { if (signal.aborted || k > 5 || (k > 2 && this.reach(video.currentTime) - video.currentTime < 1)) throw e; await wait(1500 * (k + 1)); } }
  /** Hasta dónde hay video seguido desde ese segundo. */
  reach(t) { const b = video.buffered; let c = t; for (let i = 0; i < b.length; i++) if (b.start(i) <= c + 0.3 && b.end(i) > c) c = b.end(i); return c; }
  /** Un hueco chiquito entre pedazos no debe trabar la película. */
  hopGap(t) { const b = video.buffered; if (video.readyState > 2 || video.seeking) return; for (let i = 0; i < b.length; i++) { const s = b.start(i); if (s > t && s - t < 1.2) { video.currentTime = s + 0.02; return; } } }
  async done(sb) {
    if (!sb.updating) return;
    await new Promise((resolve, reject) => {
      const clear = () => { sb.removeEventListener("updateend", ok); sb.removeEventListener("error", bad); sb.removeEventListener("abort", bad); };
      const ok = () => { clear(); resolve(); };
      const bad = () => { clear(); audioStatus({ error: "El navegador rechazó un segmento MSE." }); reject(new Mal("El navegador rechazó el audio o video de esta versión.")); };
      sb.addEventListener("updateend", ok); sb.addEventListener("error", bad); sb.addEventListener("abort", bad);
    });
  }
  async feed(sb, bytes) {
    await appendWithRecovery(async () => {
      await this.done(sb); if (this.media.readyState === "closed") throw new Mal("Se cortó el video. Intenta de nuevo.");
      sb.appendBuffer(bytes); await this.done(sb);
    }, async attempt => {
      this.quota++; this.limit = Math.max(32 * MIB, Math.floor(this.limit * .75)); const t = video.currentTime;
      await this.evict(sb, t, true, Math.max(3, 15 / (attempt + 1))); await wait(150);
    });
  }
  async evict(sb, t, emergency = false, keepAhead = 15) {
    await this.done(sb);
    const ranges = bufferRanges(sb.buffered, this.film?.duration || video.duration);
    for (const [a, z] of evictionPlan(ranges, t, emergency, keepAhead)) await this.trim(sb, a, z);
  }
  async trim(sb, a, z) { await this.done(sb); if (this.media.readyState === "closed" || !sb.buffered.length) return; try { sb.remove(a, z); await this.done(sb); } catch (e) { /* no había nada */ } }
  nap(signal) { return new Promise(r => { const t = setTimeout(done, 1000), me = this; function done() { clearTimeout(t); me.wake_ = null; r(); } this.wake_ = done; if (signal.aborted) done(); }); }
  wake() { if (this.wake_ && this.film && this.reach(video.currentTime) - video.currentTime < AHEAD) this.wake_(); }
  relayStats(stream, signal) {
    this.relay = null;
    let url; try { url = new URL(stream, location.href); } catch { return; }
    if (url.origin !== location.origin || !/^\/__stream\/[a-f0-9]{48}$/.test(url.pathname)) return;
    const poll = async () => {
      if (signal.aborted) return;
      try { const r = await fetch(url.href + "/stats" + (this.bitrate ? "?bitrate=" + this.bitrate.toFixed(3) : ""), { signal, cache: "no-store" }); if (r.ok) this.relay = await r.json(); }
      catch { /* Stream may have closed. */ }
      if (!signal.aborted) this.statsTimer = setTimeout(poll, 2000);
    };
    void poll();
  }
  get buffered() { return this.tv ? [] : bufferRanges(video.buffered, this.duration); }
  get prefetched() {
    const seconds = this.bitrate > 0 ? (this.relay?.aheadBytes || 0) * 8 / (this.bitrate * 1e6) : 0;
    return prefetchRange(this.buffered, video.currentTime, this.duration, seconds);
  }
  get diagnostics() {
    const quality = video.getVideoPlaybackQuality?.(), audio = currentAudioStatus();
    return { ...audio, ...this.monitor.snapshot(quality), ahead: aheadSeconds(this.buffered, video.currentTime),
      relayMB: this.relay ? this.relay.aheadBytes / 1048576 : null,
      prefetchMB: (this.film?.cachedBytes || this.file?.cached?.data.length || 0) / 1048576,
      throughput: this.relay?.throughputMbps || this.film?.throughput || this.file?.throughputMbps || 0, bitrate: this.bitrate || 0,
      dropped: quality?.droppedVideoFrames ?? null, stalls: this.stalls, quota: this.quota,
      decodeMs: this.decode?.decodeMs ?? null, frames: this.decode?.frames ?? null, remuxMs: this.remuxMs ?? null };
  }

  get time() { if (this.tv) return this.tv.media ? this.tv.at = Math.max(0, this.tv.media.getEstimatedTime()) || this.tv.at : this.tv.at; return this.live ? video.currentTime : this.start; }
  get duration() { if (this.tv) { const m = this.tv.media && this.tv.media.media; return (m && m.duration > 0 && m.duration) || this.tv.long; } const d = this.film ? this.film.duration : video.duration; return isFinite(d) ? d : 0; }
  play(on) { if (this.tv) { const m = this.tv.media, no = () => {}; if (m) on ? m.play(null, no, no) : m.pause(null, no, no); return; } if (on) this.go(); else { this.mine = true; video.pause(); setTimeout(() => { this.mine = false; }, 50); } }
  seek(t) { if (this.tv) { this.tv.at = t; if (this.tv.media) { this.on.espera(true); Cast.seek(this.tv.media, t); } return; } this.seekCount++; this.target = t; this.file?.cancelWarm(); this.film?.cancelWarm?.(); this.monitor.reset(); if (this.film && aheadSeconds(this.buffered, t) === 0) this.flushSeek = true; this.lastTrim = -Infinity; if (!this.live) this.start = t; video.currentTime = t; this.wake(); }
  volume(v) { if (this.tv && this.tv.media) return Cast.volume(Math.min(1, v)); video.volume = Math.min(1, v); video.muted = v === 0; } speed(v) { video.playbackRate = v; } fill(v) { video.style.setProperty("object-fit", v ? "cover" : "contain", "important"); }
  audio(id) { if (this.tv) { if (id !== this.sound) { this.sound = id; if (this.known) this.again(["turned"]); } return; } if (this.turned) { if (id !== this.sound) { this.sound = id; this.on.espera(true); this.turn(this.sub).catch(e => this.on.flota(e.message)); } return; } if (this.film) { if (this.film.sounds.some(t => t.number === id) && id !== this.sound) { this.sound = id; if (this.wake_) this.wake_(); } } else if (video.audioTracks) Array.from(video.audioTracks).forEach((t, i) => { t.enabled = i + 1 === id; }); }
  delay(v) { this.lag = v; if (this.film) { this.shifted = true; if (this.wake_) this.wake_(); } }
  text(id) { this.shown = id; if (this.turned && !this.tv && (id === undefined ? null : id) !== (this.sub || null)) { this.on.espera(true); this.turn(id).catch(e => this.on.flota(e.message)); } } // en la convertida, los del archivo van pegados a la imagen

  /** Ventana flotante. En el iPhone y en Safari se llama distinto que en los demás. */
  get canFloat() { return this.live && !this.tv && (video.webkitSupportsPresentationMode ? video.webkitSupportsPresentationMode("picture-in-picture") : !!(document.pictureInPictureEnabled && video.requestPictureInPicture)); }
  get floating() { return document.pictureInPictureElement === video || video.webkitPresentationMode === "picture-in-picture"; }
  float() { const on = !this.floating; try { if (video.webkitSupportsPresentationMode && video.webkitSetPresentationMode) video.webkitSetPresentationMode(on ? "picture-in-picture" : "inline"); else (on ? video.requestPictureInPicture() : document.exitPictureInPicture()).catch(() => {}); } catch (e) { /* no se dejó */ } }
  /** Cómo se manda a la TV desde este navegador: Safari tiene AirPlay; Chrome, Edge y Android, Chromecast. */
  get far() { return !this.live && !this.turned ? null : video.webkitShowPlaybackTargetPicker ? "airplay" : Cast.ready ? "cast" : null; }
  /** Safari solo manda lo que la TV puede abrir sola, y eso es un MP4: un MKV se convierte aquí mismo. */
  get canAir() { return this.live && this.far === "airplay" && !this.film; }
  air() { try { video.webkitShowPlaybackTargetPicker(); } catch (e) { /* no hay */ } }
  send() { if (this.far !== "cast") return; if (Cast.on && !this.tv) { this.home = false; this.lend(); } else { const had = !!this.tv; Cast.ask().then(() => { if (!had && Cast.on && !this.tv && !this.stop.signal.aborted) { this.home = false; this.lend(); } }).catch(() => {}); } }
  /** El mismo video ya convertido (HLS), con el audio que está puesto. Lo da Real-Debrid, a través del addon. */
  async convert(sub) {
    if (!Links.base) throw new Mal("Esta versión no ofrece conversión para la TV.");
    const k = this.known, r = await fetch(Links.base + "/luneta/tv", { method: "POST", body: JSON.stringify({ url: this.source, real: this.straight || "", audio: k ? Math.max(0, k.audio.indexOf(this.sound)) : 0, sub: k && sub ? k.text.indexOf(sub) : -1 }), signal: this.stop.signal }), o = r.ok ? await r.json() : {};
    if (!o.url) throw new Mal(o.error === "fuera" ? "Esto solo funciona desde tu casa." : "No se pudo convertir esta versión. Prueba con otra."); return o;
  }
  /** Para AirPlay: el video de aquí se cambia por el convertido, que la TV sí puede abrir. */
  async turn(sub) {
    const mine = this.gen, o = await this.convert(sub); if (mine !== this.gen) return; const at = this.time, was = video.paused; this.reset(); this.start = at; this.live = false; this.turned = o; this.sub = sub; if (was) this.on.puesta(true);
    await new Promise((ok, no) => { const cut = this.cut.signal, t = setTimeout(() => no(new Error("tardó")), 45000); this.missed = no; video.addEventListener("playing", ok, { once: true, signal: cut }); video.addEventListener("pause", ok, { once: true, signal: cut }); cut.addEventListener("abort", () => { clearTimeout(t); ok(); }); this.stream(o.url, at).catch(no); })
      .catch(() => { this.missed = null; this.home = true; this.open(this.source, at); throw new Mal(APPLE ? "Safari no pudo abrir la versión convertida. Prueba con otra." : "No se pudo abrir la versión convertida. Prueba con otra."); }); this.missed = null;
  }
  /** El video sigue en la TV desde este segundo y aquí se deja de bajar. */
  async lend() {
    if (this.tv || this.stop.signal.aborted) return; const k = this.known, tv = { name: Cast.name, at: this.time, long: this.duration, media: null, word: null, texts: [] }; this.tv = tv; video.pause(); this.on.espera(true); this.on.puesta(true);
    // El archivo tal cual se ve mejor, pero la TV solo toca su primer audio; con otro, o si no lo abre, va el convertido
    if (await this.put(tv, !k ? ["raw"] : k.audio.indexOf(this.sound) > 0 ? ["turned", "raw"] : ["raw", "turned"])) this.reset(); else if (this.tv === tv) this.back("Tu TV no pudo abrir esta versión. Prueba con otra, de preferencia 1080p.", true);
  }
  async put(tv, ways) {
    tv.media = null; this.on.espera(true); this.on.flota(); const o = await this.on.ficha(); tv.texts = o.texts.map(t => t.id); tv.word = tv.texts.includes(o.active) ? o.active : null; const film = !!this.known;
    for (const way of ways) try {
      const c = way === "turned" ? await this.convert() : { url: new URL(this.straight || (await Links.real(this.source)).url, location.href).href, type: film ? "video/x-matroska" : "video/mp4" }; if (this.tv !== tv) return false;
      const media = await Promise.race([Cast.load({ ...o, url: c.url, type: c.type, at: tv.at, duration: tv.long, active: tv.texts.indexOf(tv.word) + 1 }), wait(60000).then(() => { throw new Error("tardó"); })]);
      if (this.tv !== tv) { media.stop(null, () => {}, () => {}); return false; } tv.media = media; tv.way = way; tv.other = way === "raw" && film && this.known.audio.indexOf(this.sound) > 0; media.addUpdateListener(() => { if (this.tv === tv && tv.media === media) this.follow(); }); this.on.espera(false); this.on.flota(); return true;
    } catch (e) { if (this.tv !== tv) return false; }
    return false;
  }
  /** Lo que va pasando en la TV, también si le pican con su control. */
  follow() {
    const tv = this.tv, m = tv.media; if (!Cast.on) return this.back(); const s = m.playerState;
    if (s === "IDLE") { if (m.idleReason === "FINISHED") { tv.at = tv.long; this.on.fin(); } else if (m.idleReason === "ERROR") this.again(["turned"], tv.way === "raw" && this.known); else if (m.idleReason) this.back(); return; }
    this.on.espera(s === "BUFFERING"); if (s !== "BUFFERING") this.on.puesta(s === "PLAYING"); this.on.flota();
  }
  /** Otra vez a la misma TV, en el mismo segundo: con otro audio, o convertido si así no pudo. */
  async again(ways, may = true) { const tv = this.tv; if (!(may && await this.put(tv, ways)) && this.tv === tv) this.back("Tu TV no pudo seguir con esta versión. Prueba con otra, de preferencia 1080p."); }
  /** Regresa aquí, en pausa y en el mismo segundo. */
  back(note, still) { const { at } = this.tv; this.tv = null; this.home = true; this.on.puesta(false); if (still && this.live && video.getAttribute("src")) this.on.espera(false); else { this.calm = true; this.open(this.source, at); } this.on.flota(note); }
  /** Los subtítulos que se escogen aquí se ponen allá. */
  words(id) { const tv = this.tv; if (!tv || !tv.media) return; const w = tv.texts.includes(id) ? id : null; if (w === tv.word) return; tv.word = w; Cast.words(tv.media, tv.texts.indexOf(w) + 1); }
  /** En la ventana flotante no se ven los letreros de la página: ahí los subtítulos los pone el propio video, en los navegadores que lo permiten. */
  say(line) {
    const on = this.floating; if (!on && !words) return; if (!words) { words = video.addTextTrack("subtitles", "luNO-eta", "es"); } const mode = on ? "showing" : "hidden"; if (words.mode !== mode) words.mode = mode; if (this.said === line) return; this.said = line;
    for (const c of Array.from(words.cues || [])) words.removeCue(c); if (line && on) words.addCue(new VTTCue(Math.max(0, video.currentTime - 0.2), video.currentTime + 20, line));
  }
  /** Los subtítulos que vienen en el archivo. */
  line(t) { const l = this.film && this.shown !== null && this.shown !== undefined && this.film.said.get(this.shown); if (!l) return null; const now = l.filter(c => c.start <= t && c.end > t); return now.length ? now.map(c => c.text).join("\n") : null; }
  reset() { this.gen++; this.monitor.expect(0); this.monitor.reset(); if (this.cut) this.cut.abort(); this.film?.close(); this.file?.cancelWarm(); clearTimeout(this.statsTimer); this.cut = new AbortController(); this.ledger = new ByteLedger(); this.limit = BUFFER.bytes; this.lastTrim = -Infinity; this.bitrate = this.stalls = this.quota = 0; this.decode = this.remuxMs = this.relay = this.file = null; this.flushSeek = this.stalled = false; if (this.hls) { this.hls.destroy(); this.hls = null; } this.film = null; this.turned = null; this.media = null; this.seekCount = 0; if (this.wake_) this.wake_(); if (video.getAttribute("src")) { video.pause(); video.removeAttribute("src"); video.load(); } if (this.url) { URL.revokeObjectURL(this.url); this.url = null; } }
  close() { Cast.ears.delete(this.ear); if (this.tv) { const m = this.tv.media; this.tv = null; if (m && m.playerState !== "IDLE") m.stop(null, () => {}, () => {}); } this.stop.abort(); this.monitor.close(); this.reset(); video.hidden = true; video.style.objectFit = ""; }
}
export const engine = on => new Engine(on);
