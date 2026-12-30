// Mandar a un Chromecast desde la página. Lo da el navegador: Chrome, Edge y los de Android. La TV abre el archivo por su cuenta y la página se queda de control.
import { APPLE } from "./puente.js";
const RECEIVER = "CC1AD845", able = !!window.chrome && !APPLE; let asked = false;
const context = () => window.cast.framework.CastContext.getInstance(), pic = u => u ? [new window.chrome.cast.Image(u)] : [];
export const Cast = {
  ready: false, ears: new Set(),
  /** Lo de Google se pide hasta que se abre un video. */
  wake() {
    if (asked || !able) return; asked = true;
    window.__onGCastApiAvailable = ok => { if (!ok || !window.cast) return; const f = window.cast.framework; context().setOptions({ receiverApplicationId: RECEIVER, autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED }); context().addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, () => this.tell()); this.ready = true; this.tell(); };
    const s = document.createElement("script"); s.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1"; s.async = true; s.onerror = () => { asked = false; }; document.head.append(s);
  },
  tell() { for (const f of Array.from(this.ears)) f(); },
  get session() { return this.ready ? context().getCurrentSession() : null; },
  get on() { const s = this.session; return !!s && /STARTED|RESUMED/.test(s.getSessionState()); },
  get name() { const s = this.session, d = s && s.getCastDevice(); return (d && d.friendlyName) || "la TV"; },
  /** La ventana del navegador para escoger la TV; si ya hay una, para dejar de mandar. */
  ask: () => context().requestSession(),
  volume(v) { const s = this.session; if (s) s.setVolume(v).catch(() => {}); },
  async load(o) {
    const k = window.chrome.cast.media, m = new k.MediaInfo(o.url, o.type), d = m.metadata = new k.GenericMediaMetadata(); m.contentUrl = o.url; m.streamType = k.StreamType.BUFFERED; d.title = o.title; if (o.sub) d.subtitle = o.sub; d.images = pic(o.image); if (o.duration > 0) m.duration = o.duration;
    m.tracks = o.texts.map((t, i) => { const x = new k.Track(i + 1, k.TrackType.TEXT); x.trackContentId = t.url; x.trackContentType = "text/vtt"; x.subtype = k.TextTrackType.SUBTITLES; x.name = t.name; x.language = t.lang; return x; });
    const st = m.textTrackStyle = new k.TextTrackStyle(); st.foregroundColor = "#FFFFFFFF"; st.backgroundColor = "#00000099"; st.fontScale = 1;
    const r = new k.LoadRequest(m); r.currentTime = o.at; r.autoplay = true; r.activeTrackIds = o.active ? [o.active] : []; const s = this.session, bad = await s.loadMedia(r); if (bad) throw new Error(String(bad));
    const media = s.getMediaSession(); if (!media) throw new Error("sin video"); return media;
  },
  words(media, id) { const k = window.chrome.cast.media; media.editTracksInfo(new k.EditTracksInfoRequest(id ? [id] : []), () => {}, () => {}); },
  seek(media, t) { const r = new window.chrome.cast.media.SeekRequest(); r.currentTime = t; media.seek(r, () => {}, () => {}); },
};
