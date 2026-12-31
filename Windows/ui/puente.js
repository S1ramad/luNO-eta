// Lo que es propio de Windows. Ocupa el lugar de tele.js: el código compartido con Samsung pide lo mismo de aquí.
const W = window.chrome && window.chrome.webview, start = window.INICIO || {}, ears = {};
/** Le habla al programa de Windows. En un navegador normal no hace nada: así se prueban las pantallas. */
export const Host = {
  real: !!W,
  tell: (what, o = {}) => { if (W) W.postMessage({ que: what, ...o }); },
  on: (what, f) => { (ears[what] = ears[what] || new Set()).add(f); return () => ears[what].delete(f); },
  hear: o => { for (const f of Array.from(ears[o.que] || [])) f(o); },
};
if (W) W.addEventListener("message", e => Host.hear(e.data));

const quiet = f => { try { return f(); } catch (e) { return undefined; } };
export const KIND = "Windows", HERE = "esta computadora";
export const system = () => start.sistema || "Windows";
export const exit = () => Host.tell("cerrar");
export const Store = {
  get: k => quiet(() => localStorage.getItem("l." + k)) || null,
  set: (k, v) => { quiet(() => v === null || v === undefined ? localStorage.removeItem("l." + k) : localStorage.setItem("l." + k, v)); },
};
/** El link privado y la sesión los guarda el programa, cifrados con tu usuario de Windows. */
const kept = start.llaves || {};
export const Secret = {
  get: k => W ? kept[k] || null : Store.get("s." + k),
  set(k, v) { kept[k] = v || null; if (W) Host.tell("llave", { k, v: v || null }); else Store.set("s." + k, v); },
};
import { browserCredentials } from "../../WebCore/src/secure-store.js";
let serial = 0;
export const Credentials = W ? {
  async request(action, profile, value) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const off = Host.on("stremioVault", o => {
        if (o.id !== id) return;
        clearTimeout(timer); off();
        if (o.ok) resolve(o.value || null); else reject(new Error("No se pudo acceder al almacén seguro."));
      });
      const timer = setTimeout(() => { off(); reject(new Error("El almacén seguro no respondió.")); }, 10000);
      Host.tell("stremioVault", { id, action, profile, value: value || null });
    });
  },
  async get(profile) { const v = await this.request("get", profile); return v ? JSON.parse(v) : null; },
  set(profile, value) { return this.request("set", profile, value ? JSON.stringify(value) : null); },
} : browserCredentials;
