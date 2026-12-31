// Lo que es propio de la página. Ocupa el lugar de tele.js y del puente de Windows: el código compartido pide lo mismo de aquí.
const ua = navigator.userAgent, pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), phone = /iPhone|iPod/.test(ua), ears = {};
export const TOUCH = matchMedia("(pointer: coarse)").matches || pad || phone;
/** Ya está agregada al inicio y abrió como app. */
export const ALONE = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
export const APPLE = phone || pad;
export const Host = {
  real: false, gadget: pad ? "iPad" : "iPhone", mac: !pad && !phone, touch: TOUCH, alone: ALONE,
  tell(what, o = {}) { if (what === "viendo" && navigator.mediaSession) navigator.mediaSession.metadata = o.on ? new MediaMetadata({ title: o.titulo, artist: "luNO-eta" }) : null; },
  on: (what, f) => { (ears[what] = ears[what] || new Set()).add(f); return () => ears[what].delete(f); },
};
const quiet = f => { try { return f(); } catch (e) { return undefined; } };
export const KIND = phone ? "Web en iPhone" : pad ? "Web en iPad" : /Android/.test(ua) ? "Web en Android" : "Web", HERE = "este navegador";
export const system = () => { const m = /(?:Version|Chrome|Firefox)\/(\d+(?:\.\d+)?)/.exec(ua); return (ALONE ? "App web" : "Navegador") + (m ? " " + m[1] : ""); };
export const exit = () => {};
export const Store = {
  get: k => quiet(() => localStorage.getItem("l." + k)) || null,
  set: (k, v) => { quiet(() => v === null || v === undefined ? localStorage.removeItem("l." + k) : localStorage.setItem("l." + k, v)); },
};
/** El brillo del video, para pantallas que no dejan subirlo (la del carro). Se queda guardado en cada aparato. */
const LIGHTS = { bajo: "brightness(.7)", normal: "", alto: "brightness(1.9) saturate(1.12)" };
Host.light = { now: LIGHTS[Store.get("brillo")] === undefined ? "normal" : Store.get("brillo"), set(k) { this.now = k; Store.set("brillo", k); this.wear(); }, wear() { const v = document.querySelector("video.sample"); if (v) v.style.filter = LIGHTS[this.now]; } };
export const Secret = { get: k => Store.get("s." + k), set: (k, v) => Store.set("s." + k, v) };
export { browserCredentials as Credentials } from "../../WebCore/src/secure-store.js";
