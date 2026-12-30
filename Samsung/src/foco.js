// El control remoto. Una pantalla es una lista de grupos (.g): una fila, una cuadrícula (data-cols) o un botón solo. Arriba y abajo cambian de grupo; izquierda y derecha, dentro de él.
import { KEYS } from "./tele.js";

const taps = g => Array.prototype.filter.call(g.querySelectorAll(".tap"), e => !e.hasAttribute("data-off") && e.offsetWidth > 0);
const groups = s => Array.prototype.filter.call(s.querySelectorAll(".g"), g => taps(g).length > 0);
const scopes = []; let spot = null, now = null, pressed = null, timer = 0, long = false; const last = new WeakMap();

export const Focus = {
  get now() { return now; },
  /** Cada pantalla, menú o pregunta es un ámbito; manda el que llegó al último. on: { back, left, key(k, held) } */
  enter(el, on) { const s = { el, on, kept: null }; if (scopes.length) scopes[scopes.length - 1].kept = now; scopes.push(s); return () => { const i = scopes.indexOf(s), top = i === scopes.length - 1; if (i >= 0) scopes.splice(i, 1); if (top) { if (now && !document.contains(now)) now = null; const b = scopes[scopes.length - 1]; if (now && el.contains(now)) Focus.to(null); if (b && b.kept) Promise.resolve().then(() => { if (Focus.scope === b && document.contains(b.kept)) Focus.to(b.kept); }); } }; },
  get scope() { return scopes[scopes.length - 1] || null; },
  has(el) { const s = Focus.scope; return !!(s && s.el === el && now && el.contains(now) && document.contains(now)); },
  to(e) {
    if (e === now) { if (e) seen(e); return true; } if (now) now.removeAttribute("data-on"); now = e; if (!e) return false; e.setAttribute("data-on", ""); const g = e.closest(".g"); if (g) last.set(g, e); spot = { g, i: g ? taps(g).indexOf(e) : 0 }; seen(e); return true;
  },
  remember(g, e) { last.set(g, e); },
  /** Si lo que tenía el foco ya no existe, pasa al de junto; si la pantalla apenas cargó, empieza en lo primero. Una fila que sigue cargando arriba se espera. */
  settle() {
    const s = Focus.scope; if (!s || Focus.has(s.el) || !s.el.offsetWidth) return;
    if (s.kept && document.contains(s.kept) && s.kept.offsetWidth) { const k = s.kept; s.kept = null; Focus.to(k); return; }
    if (spot && spot.g && s.el.contains(spot.g)) { const l = taps(spot.g); if (l.length) { Focus.to(l[Math.min(l.length - 1, spot.i)]); return; } }
    const e = s.el.querySelector(".tap[data-first]") || s.el.querySelector(".g .tap"), w = s.el.querySelector("[data-loading]"); if (!e || (w && !e.hasAttribute("data-first") && w.compareDocumentPosition(e) & 4)) return; Focus.first(s.el);
  },
  first(el) { const e = el.querySelector(".tap[data-first]"); return Focus.to(e && e.offsetWidth ? e : (groups(el)[0] && taps(groups(el)[0])[0]) || null); },
  into(g, from) {
    const l = taps(g); if (!l.length) return false; const k = last.get(g); if (g.hasAttribute("data-strip")) return Focus.to(k && l.includes(k) ? k : l[0]);
    const x = from ? center(from) : 0; return Focus.to(l.reduce((a, b) => g.hasAttribute("data-cols") && Math.abs(a.offsetTop - l[0].offsetTop) !== Math.abs(b.offsetTop - l[0].offsetTop) ? a : Math.abs(center(b) - x) < Math.abs(center(a) - x) ? b : a));
  },
  move(way) {
    const s = Focus.scope; if (!s) return false; if (!Focus.has(s.el)) return Focus.first(s.el);
    const w = new CustomEvent("way", { detail: way, cancelable: true }); now.dispatchEvent(w); if (w.defaultPrevented) return true;
    const g = now.closest(".g"), l = taps(g), i = l.indexOf(now), cols = Number(g.getAttribute("data-cols")) || 0;
    if (way === "left" || way === "right") { const d = way === "left" ? -1 : 1; if (cols && (d < 0 ? i % cols === 0 : i % cols === cols - 1)) return false; return l[i + d] ? Focus.to(l[i + d]) : false; }
    const d = way === "up" ? -1 : 1;
    if (cols) { const r = Math.floor(i / cols), rows = Math.ceil(l.length / cols); if (r + d >= 0 && r + d < rows) return Focus.to(l[Math.min(l.length - 1, i + d * cols)]); }
    const all = groups(s.el), j = all.indexOf(g) + d, n = all[j]; if (!n) return false;
    if (d < 0 && n.hasAttribute("data-cols")) { const c = Number(n.getAttribute("data-cols")), t = taps(n), from = Math.floor((t.length - 1) / c) * c; return Focus.to(t.slice(from).reduce((a, b) => Math.abs(center(b) - center(now)) < Math.abs(center(a) - center(now)) ? b : a)); }
    return Focus.into(n, now);
  },
  click(e) { e.dispatchEvent(new CustomEvent("pick", { bubbles: false })); },
};
const center = e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
function seen(e) { e.dispatchEvent(new CustomEvent("focused", { bubbles: true })); }

/** Avisa cuando algo cambió de lugar en la pantalla. */
export const Settled = new Set(); let soon = false;
export function settleSoon() { if (!soon) { soon = true; Promise.resolve().then(() => { soon = false; for (const f of Array.from(Settled)) f(); Focus.settle(); }); } }

let held = 0, last_key = null;
export function listen(root) {
  new MutationObserver(settleSoon).observe(root, { childList: true, subtree: true });
  addEventListener("keydown", ev => {
    const k = KEYS[ev.keyCode]; const typing = document.activeElement && document.activeElement.tagName === "INPUT"; if (!k) return;
    if (typing) { const t = document.activeElement; if (k === "done" || k === "ok" || k === "down") { ev.preventDefault(); t.blur(); Focus.move("down"); } else if (k === "cancel" || k === "back") { ev.preventDefault(); if (ev.keyCode === 27 || k === "cancel" || ev.keyCode === 10009) t.blur(); } return; }
    ev.preventDefault(); held = k === last_key ? held + 1 : 0; last_key = k; const s = Focus.scope; if (!s) return;
    if (s.on.key && s.on.key(k, held)) return;
    if (k === "ok") { if (held) return; if (!Focus.has(s.el)) { Focus.first(s.el); return; } pressed = now; long = false; clearTimeout(timer); if (now.hasAttribute("data-long")) timer = setTimeout(() => { if (pressed === now && now) { long = true; now.dispatchEvent(new CustomEvent("long")); } }, 650); return; }
    if (k === "back") return; // al soltar
    if (k === "left" || k === "right" || k === "up" || k === "down") { if (Focus.move(k)) return; if (k === "left" && !held && s.on.left) s.on.left(); if (k === "right" && s.on.right) s.on.right(); }
  });
  addEventListener("keyup", ev => {
    const k = KEYS[ev.keyCode]; last_key = null; held = 0; const s = Focus.scope; if (!s || !k) return;
    if (k === "ok") { clearTimeout(timer); const p = pressed; pressed = null; if (p && p === now && !long && document.contains(p)) Focus.click(p); long = false; }
    if (k === "back" && !skipped) { if (s.on.back) s.on.back(); } skipped = false;
  });
  // El Atrás que cierra el teclado no debe además salir de la pantalla
  addEventListener("keydown", ev => { if (KEYS[ev.keyCode] === "back" || KEYS[ev.keyCode] === "cancel") skipped = !!(document.activeElement && document.activeElement.tagName === "INPUT"); }, true);
  // Las Samsung también tienen puntero en el control
  addEventListener("mousemove", ev => { const e = ev.target.closest && ev.target.closest(".tap"), s = Focus.scope; if (e && e !== now && s && s.el.contains(e) && !e.hasAttribute("data-off") && (ev.movementX || ev.movementY)) Focus.to(e); });
  addEventListener("click", ev => { const e = ev.target.closest && ev.target.closest(".tap"), s = Focus.scope; if (e && s && s.el.contains(e) && ev.detail > 0) { Focus.to(e); Focus.click(e); } });
}
let skipped = false;
