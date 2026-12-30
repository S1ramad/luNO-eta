// Los navegadores de CarPlay (CarFlix) no son un dedo ni un mouse de verdad: mueven una flecha y hacen el clic desde un script.
// Aquí se completa lo que a ese clic le falta. A los toques y clics de verdad (isTrusted) no se les hace nada.
import { Host } from "./puente.js";
let at = [0, 0], down = null, mine = false, last = 0, swallow = 0;
const fake = e => !e.isTrusted && !mine, element = t => t && t.nodeType === 1 ? t : t && t.parentElement;
const press = el => { mine = true; try { el.click(); } finally { mine = false; } };

// Un dibujo SVG no sabe hacer .click(); un avatar y todos los íconos son SVG
if (!SVGElement.prototype.click) SVGElement.prototype.click = function () { this.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, view: window })); };
// Un puntero inventado no se puede capturar: que no tumbe la barra del tiempo
const capture = Element.prototype.setPointerCapture; Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch (_) {} };

const spot = e => { const t = e.changedTouches && e.changedTouches[0] || e; return [t.clientX || 0, t.clientY || 0]; };
const move = e => { if (fake(e)) { const p = spot(e); if (p[0] || p[1]) at = p; } };
for (const k of ["mousemove", "pointermove", "touchmove"]) window.addEventListener(k, move, { capture: true, passive: true });
for (const k of ["mousedown", "pointerdown", "touchstart"]) window.addEventListener(k, e => { if (fake(e)) { move(e); const now = performance.now(), kin = down && now - down.when < 300 ? down.kinds : []; if (down) clearTimeout(down.timer); down = { el: element(e.target), at: spot(e), when: now, kinds: [...kin, k] }; } }, { capture: true, passive: true });
// Bajó y subió, pero nunca mandó el clic
for (const k of ["mouseup", "pointerup", "touchend"]) window.addEventListener(k, e => {
  if (!fake(e) || !down) return; const d = down, p = spot(e); if (Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) > 14 || !d.el) { down = null; return; }
  clearTimeout(d.timer); d.timer = setTimeout(() => { if (last >= d.when || !d.el.isConnected) return; swallow = performance.now() + 600; down = null; finish(d.el, d.at, d.kinds); press(d.el); }, 260);
}, { capture: true, passive: true });

const send = (el, e) => { mine = true; try { el.dispatchEvent(e); } finally { mine = false; } };
const finish = (el, p, kinds) => {
  const field = el.closest("input, textarea"), where = { bubbles: true, cancelable: true, button: 0, clientX: p[0], clientY: p[1] }; if (field) field.focus();
  if (el.classList.contains("veil") && !kinds.includes("mousedown")) send(el, new MouseEvent("mousedown", where));
  const bar = el.closest(".scrub"); if (bar && !kinds.includes("pointerdown") && (p[0] || p[1])) for (const k of ["pointerdown", "pointerup"]) send(bar, new PointerEvent(k, { ...where, pointerId: 1 }));
};
window.addEventListener("click", e => {
  if (!fake(e)) return; if (performance.now() < swallow) { swallow = 0; e.stopImmediatePropagation(); e.preventDefault(); return; }
  last = performance.now(); const el = element(e.target); if (!el) return; let p = spot(e); if (!p[0] && !p[1]) p = at; const kinds = down ? down.kinds : []; if (down) clearTimeout(down.timer); down = null; finish(el, p, kinds);
  if (!e.bubbles) { const b = el.closest("button, a, label, .tapzone"); if (b && b !== el) press(b); }
}, true);

// La página no se recorre entera, se recorre lo de adentro. Estos navegadores sólo saben mover la página entera, así que en el carro
// la página se hace igual de larga que lo que se está viendo, y las dos cosas se mueven juntas.
const root = document.documentElement, KEY = "luneta.carro", ua = navigator.userAgent;
const roomy = (el, x) => x ? el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX) : el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);
const current = () => root.classList.contains("watching") || document.querySelector(".player") ? null : [...document.querySelectorAll(".modal > .body")].pop() || document.querySelector("main.page:not(.away)") || document.querySelector(".profiles, .enter");
let car = false, watch = null, seen = null, tall = 0; const long = document.createElement("div"), keys = document.createElement("div"); long.className = "tramo"; keys.className = "sube-baja";
for (const [way, name, d] of [[-1, "Subir", "M6 15l6-6 6 6"], [1, "Bajar", "M6 9l6 6 6-6"]]) {
  const b = document.createElement("button"); b.type = "button"; b.tabIndex = -1; b.setAttribute("aria-label", name); b.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  b.onclick = () => { const el = current(); if (el) el.scrollBy({ top: way * el.clientHeight * 0.7, behavior: "smooth" }); }; keys.append(b);
}
// Quién mueve a quién: lo que uno le puso al otro llega de regreso como si fuera nuevo, y no cuenta
let put = -9, got = -9; const near = (a, b) => Math.abs(a - b) < 1.5, lead = y => { got = -9; window.scrollTo(0, y); put = window.scrollY; };
const match = () => {
  const el = current(), extra = el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0; if (extra !== tall || !long.style.height) { tall = extra; long.style.height = `calc(100vh + ${extra}px)`; }
  if (el !== seen) { seen = el; got = -9; lead(el ? el.scrollTop : 0); }
  keys.hidden = !extra; if (el) { keys.firstChild.disabled = el.scrollTop < 4; keys.lastChild.disabled = el.scrollTop > extra - 4; }
};
window.addEventListener("scroll", () => { if (!car) return; const el = current(); if (!el || el !== seen || near(window.scrollY, put)) return; put = -9; el.scrollTop = window.scrollY; got = el.scrollTop; });
document.addEventListener("scroll", e => { if (car && e.target === seen && e.target !== document) { match(); if (!near(seen.scrollTop, got)) lead(seen.scrollTop); } }, true);
const mode = on => {
  if (on === car) return; car = on; root.classList.toggle("carro", on); try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch (_) {}
  if (on) { document.body.append(long, keys); seen = null; tall = -1; match(); watch = setInterval(match, 250); } else { clearInterval(watch); long.remove(); keys.remove(); window.scrollTo(0, 0); }
};
// Es el carro si los clics vienen de un script; si alguien toca de verdad, no lo es
for (const k of ["mousemove", "mousedown", "pointermove", "pointerdown", "touchstart", "click", "wheel"]) window.addEventListener(k, e => { if (fake(e)) mode(true); }, { capture: true, passive: true });
window.addEventListener("pointerdown", e => { if (e.isTrusted) mode(false); }, { capture: true, passive: true });
try { if (localStorage.getItem(KEY) || (/iPhone/.test(ua) && !/Safari\//.test(ua) && navigator.standalone !== true && innerWidth > innerHeight)) mode(true); } catch (_) {}

const shift = (x, y, behavior) => {
  const side = Math.abs(x) > Math.abs(y); let el = null; if (at[0] || at[1]) for (el = document.elementFromPoint(at[0], at[1]); el && !roomy(el, side); el = el.parentElement); if (!el && !side) el = current();
  if (el) el.scrollBy(side ? { left: x, behavior } : { top: y, behavior });
};
const args = a => typeof a[0] === "object" && a[0] ? [a[0].left || 0, a[0].top || 0, a[0].behavior] : [+a[0] || 0, +a[1] || 0];
window.scrollBy = (...a) => shift(...args(a));
window.addEventListener("wheel", e => { if (fake(e)) { move(e); shift(e.deltaX, e.deltaY); } }, { capture: true, passive: true });

// Pantalla completa. CarFlix quita su barra cuando reconoce que un video la pidió, y entonces esconde todo menos ese video
// (web.css deja a la vista la película y sus controles). Se prueban las maneras de avisarle, de la más tranquila a la más fuerte;
// vale la que de verdad hizo más grande la página, y se recuerda para la próxima vez.
const video = () => document.querySelector("video.sample"), FULL = "luneta.completa2", said = [], wire = [];
// Lo que CarFlix le manda a su app: sólo se anota el nombre y el mensaje, para saber si nos entendió
try {
  const real = window.webkit; if (real && real.messageHandlers) {
    const wrap = new Proxy(real.messageHandlers, { get(o, k) { const h = o[k]; if (!h || typeof k !== "string") return h; return { postMessage: m => { let t = ""; try { t = JSON.stringify(m); } catch (_) {} if (wire.length < 40) wire.push(k + ": " + String(t).slice(0, 120)); return h.postMessage(m); } }; } });
    Object.defineProperty(window, "webkit", { configurable: true, value: new Proxy(real, { get: (o, k) => k === "messageHandlers" ? wrap : o[k] }) });
  }
} catch (e) { wire.push("! " + e.message); }
let shown = null, wide = null, note = null, busy = false; const pause = ms => new Promise(r => setTimeout(r, ms));
const inside = () => document.fullscreenElement || document.webkitFullscreenElement || null, native = () => { const v = video(); return !!v && v.webkitDisplayingFullscreen === true; };
/** Dice que el video está en pantalla completa, sin pedírsela al iPhone. */
const pretend = on => {
  const v = video(); shown = on ? v : null;
  for (const k of ["fullscreenElement", "webkitFullscreenElement", "webkitCurrentFullScreenElement"]) try { Object.defineProperty(document, k, { configurable: true, get: () => shown }); } catch (_) {}
  for (const k of ["webkitIsFullScreen", "fullscreen"]) try { Object.defineProperty(document, k, { configurable: true, get: () => !!shown }); } catch (_) {}
  if (v) { v.dispatchEvent(new Event(on ? "webkitbeginfullscreen" : "webkitendfullscreen", { bubbles: true })); for (const k of ["fullscreenchange", "webkitfullscreenchange"]) v.dispatchEvent(new Event(k, { bubbles: true })); }
};
const honest = () => { shown = null; for (const k of ["fullscreenElement", "webkitFullscreenElement", "webkitCurrentFullScreenElement", "webkitIsFullScreen", "fullscreen"]) try { delete document[k]; } catch (_) {} };
/** Un botón como el de los reproductores que CarFlix ya conoce. */
const knock = (cls, label, more = {}) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.setAttribute("aria-label", label); b.title = label; for (const k in more) b.setAttribute(k, more[k]); b.style.cssText = "position:fixed;right:20px;bottom:20px;width:40px;height:40px;opacity:.01;z-index:80"; (document.querySelector(".player") || document.body).append(b); const r = b.getBoundingClientRect(), w = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.x + 20, clientY: r.y + 20 }; mine = true; try { for (const k of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) b.dispatchEvent(new (k[0] === "p" ? PointerEvent : MouseEvent)(k, w)); } finally { mine = false; } setTimeout(() => b.remove(), 400); };
const ask = (el, f) => { const r = el()[f](); if (r && r.catch) r.catch(e => said.push(f + " " + (e && e.name))); };
const leave = () => { const v = video(); for (const f of [() => inside() && document.exitFullscreen && document.exitFullscreen(), () => document.webkitExitFullscreen && document.webkitExitFullscreen(), () => native() && v.webkitExitFullscreen()]) try { const r = f(); if (r && r.catch) r.catch(() => {}); } catch (_) {} };
const WAYS = [
  { on: () => pretend(true), off: () => { pretend(false); honest(); } },
  { on: () => knock("ytp-fullscreen-button ytp-button", "Full screen (f)", { "data-title-no-tooltip": "Full screen" }), off: () => knock("ytp-fullscreen-button ytp-button", "Exit full screen (f)", { "data-title-no-tooltip": "Exit full screen" }) },
  { on: () => knock("fullscreen-icon icon-button player-control-fullscreen vjs-fullscreen-control", "Fullscreen", { "data-a-target": "player-fullscreen-button" }), off: () => knock("fullscreen-icon icon-button player-control-fullscreen vjs-fullscreen-control", "Exit Fullscreen", { "data-a-target": "player-fullscreen-button" }) },
  { hard: true, on: () => ask(video, "requestFullscreen"), off: leave }, { hard: true, on: () => ask(video, "webkitRequestFullscreen"), off: leave },
  { hard: true, on: () => ask(() => document.documentElement, "requestFullscreen"), off: leave }, { hard: true, on: () => ask(video, "webkitEnterFullscreen"), off: leave },
];
const say = t => { if (!note) { note = document.createElement("div"); note.className = "aviso-carro"; } note.textContent = t; (document.querySelector(".player") || document.body).append(note); clearTimeout(say.t); say.t = setTimeout(() => note.remove(), 9000); };
// Lo que pasó al intentarlo, sin nada de la cuenta ni de lo que se ve
const post = o => fetch("https://tu-addon.example.com/luneta/reporte", { method: "POST", body: JSON.stringify(o) }).catch(() => {});
let told = 0; const report = log => { if (told++ < 6) post({ log: log.join(" "), medidas: [innerWidth, innerHeight, visualViewport && visualViewport.scale], clase: root.className, marca: [...document.querySelectorAll("video")].map(v => v.className + (v.hasAttribute("data-carflix-full") ? "*" : "") + " " + v.offsetWidth + "x" + v.offsetHeight), manda: wire.splice(0), dijo: said.splice(0) }); };
/** Las funciones con las que CarFlix pone su pantalla completa, para entenderle. */
const peek = async () => {
  if (peek.done || !window.__carflix) return; peek.done = true; let t = ""; for (const k of Object.getOwnPropertyNames(window.__carflix)) try { t += k + " = " + window.__carflix[k] + "\n"; } catch (_) {}
  for (let i = 0; i * 1300 < t.length && i < 12; i++) await post({ parte: i, t: t.slice(i * 1300, i * 1300 + 1300) }); await post({ manda: wire.slice() });
};
// Prueba por pasos, con letrero en pantalla: dice en cuál se esconde la película y en cuál se quita la barra. Queda anotado lo que cambia
const diary = []; let t0 = 0; const jot = x => { if (t0 && diary.length < 160) diary.push(((performance.now() - t0) / 1000).toFixed(1) + " " + x); };
for (const k of ["fullscreenchange", "webkitfullscreenchange", "fullscreenerror", "webkitfullscreenerror", "webkitbeginfullscreen", "webkitendfullscreen", "webkitpresentationmodechanged", "visibilitychange", "pause", "play", "emptied"]) document.addEventListener(k, e => jot(k + (e.isTrusted ? "" : "~")), true);
window.addEventListener("resize", () => jot("mide " + innerWidth + "x" + innerHeight));
new MutationObserver(l => { for (const m of l) jot(m.target.tagName + "." + m.attributeName + "=" + String(m.target.getAttribute(m.attributeName)).slice(0, 60)); }).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ["data-carflix-full", "data-carflix-anc"] });
new MutationObserver(() => jot("html " + root.className)).observe(root, { attributes: true, attributeFilter: ["class"] });
const look = () => { const v = video(); if (!v) return "sin video"; const c = getComputedStyle(v), r = v.getBoundingClientRect(), e = document.elementFromPoint(innerWidth / 2, innerHeight / 3); let q = "?"; try { q = JSON.stringify(window.__carflix && window.__carflix.scan()); } catch (x) { q = "! " + x.message; } return [c.visibility, c.display, c.position, "z" + c.zIndex, "op" + c.opacity, Math.round(r.x) + "," + Math.round(r.y) + "," + Math.round(r.width) + "x" + Math.round(r.height), "t" + v.currentTime.toFixed(1), v.paused ? "pausa" : "anda", "rs" + v.readyState, v.webkitPresentationMode, native() ? "NATIVO" : "", inside() ? "dentro:" + inside().tagName : "", "arriba:" + (e ? e.tagName + "." + String(e.className).slice(0, 20) : "-"), "ve" + q].join(" "); };
const label = t => { let e = document.querySelector(".letrero-carro"); if (!t) { if (e) e.remove(); return; } if (!e) { e = document.createElement("div"); e.className = "letrero-carro"; (document.querySelector(".player") || document.body).append(e); } e.textContent = t; };
const STEPS = [
  ["1", () => window.__carflix && window.__carflix.full(true), () => window.__carflix && window.__carflix.full(false)],
  ["2", () => pretend(true), () => { pretend(false); honest(); }],
  ["3", () => ask(video, "requestFullscreen"), leave], ["4", () => ask(() => document.documentElement, "requestFullscreen"), leave],
];
const full = async heard => {
  if (wide) { heard(true); return; } busy = true; t0 = performance.now(); diary.length = 0; const alive = () => !!document.querySelector(".player"), h = innerHeight, w = innerWidth, grew = () => innerHeight / innerWidth > h / w * 1.03; let won = null; jot("antes " + innerWidth + "x" + innerHeight + " " + look());
  for (const [n, on, off] of STEPS) {
    if (!alive()) break; label("Prueba " + n); jot("== " + n); try { jot("contesta " + JSON.stringify(on())); } catch (e) { jot("! " + e.name + " " + e.message); }
    for (let t = 0; t < 7 && alive(); t++) { await pause(1000); jot(look()); if (grew()) { won = n; break; } } if (won) { wide = { off, ratio: h / w, heard }; break; }
    try { off(); } catch (e) { jot("! " + e.message); } label("Fin " + n); await pause(2500); jot("después " + look());
  }
  label(null); busy = false; heard(!!won); jot("ganó " + won); const t = diary.join("\n"); for (let i = 0; i * 1300 < t.length && i < 14; i++) await post({ d: i, t: t.slice(i * 1300, i * 1300 + 1300) }); if (!won) say("Listo, ya me llegó la prueba. Mándame qué viste.");
};
const narrow = heard => { const w = wide; wide = null; if (w) w.off(); (heard || w && w.heard || (() => {}))(false); };
window.addEventListener("resize", () => { if (!busy && wide && innerHeight / innerWidth <= wide.ratio * 1.01) { const w = wide; wide = null; honest(); w.heard(false); } });
/** Que abra sola en pantalla completa queda apagado hasta saber cómo lo toma CarFlix. */
Host.wide = () => {};
Host.full = (on, heard) => { if (!car) return false; if (busy) return true; if (on) full(heard); else narrow(heard); return true; };
