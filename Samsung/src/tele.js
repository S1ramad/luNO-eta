// Lo que es propio de la tele: teclas, guardado, y salir. En una computadora hay un reemplazo para probar.
const T = window.tizen, W = window.webapis;
const quiet = f => { try { return f(); } catch (e) { return undefined; } };

export const KEYS = { 13: "ok", 37: "left", 38: "up", 39: "right", 40: "down", 10009: "back", 27: "back", 10252: "toggle", 415: "play", 19: "pause", 413: "stop", 417: "forward", 412: "rewind", 10233: "next", 32: "toggle", 65376: "done", 65385: "cancel" };
export function setup() { for (const k of ["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind", "MediaTrackNext"]) quiet(() => T.tvinputdevice.registerKey(k)); }
/** Cómo se llama este aparato en tu cuenta y en los avisos. */
export const KIND = "Samsung TV", HERE = "esta TV";
export const exit = () => quiet(() => T.application.getCurrentApplication().exit());
export const system = () => "Tizen " + (quiet(() => T.systeminfo.getCapability("http://tizen.org/feature/platform.version")) || (/Tizen (\S+)/.exec(navigator.userAgent) || [])[1] || "?");
/** Mientras hay video la tele no pone su protector de pantalla. */
export const awake = on => quiet(() => W.appcommon.setScreenSaver(on ? W.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF : W.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON));

export const Store = {
  get: k => quiet(() => localStorage.getItem("l." + k)) || null,
  set: (k, v) => { quiet(() => v === null || v === undefined ? localStorage.removeItem("l." + k) : localStorage.setItem("l." + k, v)); },
};
/** El link privado y la sesión van en el almacén de claves de la tele, que solo le abre a esta app. */
const safe = T && T.keymanager; const kept = {}; let queue = Promise.resolve();
const own = k => quiet(() => safe.getDataAliasList().find(a => a.name === k || a.name.endsWith(" " + k)));
export const Secret = {
  get(k) { if (k in kept) return kept[k]; const a = safe && own(k), v = (a && quiet(() => { const r = safe.getData(a); return typeof r === "string" ? r : String.fromCharCode(...new Uint8Array(r)); })) || Store.get("s." + k); return kept[k] = v || null; },
  set(k, v) {
    kept[k] = v || null; if (!safe) return Store.set("s." + k, v);
    queue = queue.then(() => new Promise(ok => {
      const a = own(k); if (a) quiet(() => safe.removeData(a)); if (!v) { Store.set("s." + k, null); return ok(); }
      // Si el almacén de claves falla, se queda en el espacio propio de la app
      const plan = () => { Store.set("s." + k, v); ok(); }, t = setTimeout(plan, 5000);
      try { safe.saveData(k, v, null, () => { clearTimeout(t); Store.set("s." + k, null); ok(); }, () => { clearTimeout(t); plan(); }); } catch (e) { clearTimeout(t); plan(); }
    }));
  },
};
