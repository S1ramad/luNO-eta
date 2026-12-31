import { createContext, options } from "preact";
import { translateLabel, setLanguage, getLanguage, localGenre } from "../../WebCore/src/i18n.js";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { WinModel } from "./cuentas.js";
import { NEWEST, Progress, Title, sized } from "../../WebCore/src/nucleo.js";
import { drawing, tint } from "../../WebCore/src/avatar.js";
import ICONS from "./iconos.json";

// Las medidas en número son pixeles: esta versión de Preact ya no les pone la unidad
const before = options.vnode; options.vnode = v => { if (v.props && v.props.translate !== "no") { for (const k of ["children", "text", "label", "placeholder", "aria-label", "title"]) if (typeof v.props[k] === "string") v.props[k] = translateLabel(v.props[k]); else if (k === "children" && Array.isArray(v.props[k])) v.props[k] = v.props[k].map(x => typeof x === "string" ? translateLabel(x) : x); } const s = typeof v.type === "string" && v.props.style; if (s && typeof s === "object") for (const k in s) if (typeof s[k] === "number") s[k] += "px"; if (before) before(v); };
export const app = new WinModel();
export const changeAppLanguage = value => { if (setLanguage(value)) app.put({}); };
export { getLanguage };
export const PageContext = createContext(null);
export const usePage = () => useContext(PageContext);
/** Trabajo que se abandona si la pantalla se cierra o cambia lo que se pidió. */
export function useWork(f, deps) { useEffect(() => { let on = true; f(() => on); return () => { on = false; }; }, deps); }
/** Un valor que la pantalla recuerda al volver a ella. */
export function useKept(k, first) { const p = usePage(), [, tick] = useState(0); if (!(k in p.kept)) p.kept[k] = typeof first === "function" ? first() : first; return [p.kept[k], v => { p.kept[k] = v; tick(n => n + 1); }]; }
export const useActive = () => { const p = usePage(); return p.nav.top === p && !app.playing; };

export const Icon = ({ name, size = 20 }) => <svg class="ic" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={ICONS[name]} /></svg>;
const eye = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { eye.unobserve(e.target); e.target.src = e.target.dataset.src; } }, { rootMargin: "500px 700px" });
/** Se pide cuando está por verse y entra suave. */
export function Photo({ url, class: c = "", eager = false, onBad }) {
  const r = useRef(null);
  useLayoutEffect(() => { const i = r.current; if (!i || !url) return; i.classList.remove("ok"); i.dataset.src = url; if (eager) { i.src = url; return; } eye.observe(i); return () => eye.unobserve(i); }, [url, eager]);
  return url ? <img ref={r} class={"ph " + c} decoding="async" alt="" draggable={false} onLoad={e => e.currentTarget.classList.add("ok")} onError={e => { e.currentTarget.classList.remove("ok"); if (onBad) onBad(); }} /> : null;
}
export const Pill = ({ text, icon, strong, chosen, danger, wide, busy, class: c = "", ...p }) => <button type="button" class={`pill ${strong ? "strong" : ""} ${chosen ? "chosen" : ""} ${danger ? "danger" : ""} ${wide ? "wide" : ""} ${c}`} aria-pressed={chosen === undefined ? undefined : !!chosen} {...p} disabled={busy || p.disabled}>{busy ? <Spinner size={18} /> : icon && <Icon name={icon} />}<span>{text}</span></button>;
export const Round = ({ icon, label, size = 22, class: c = "", ...p }) => <button type="button" class={"round " + c} aria-label={label} title={label} {...p}><Icon name={icon} size={size} /></button>;
export const Heart = ({ t }) => { const on = app.library.isLiked(t.id); return <Round class={on ? "liked" : ""} icon={on ? "favorite" : "favorite_border"} label={on ? "Quitar de Mi lista" : "Agregar a Mi lista"} aria-pressed={on} onClick={e => { e.stopPropagation(); app.toggleLike(t); }} />; };
export const Spinner = ({ size = 34 }) => <div class="spin" style={{ width: size, height: size, borderWidth: Math.max(2, size * 0.1) }} />;
export const Bar = ({ value }) => <div class="bar"><i style={{ width: Math.min(1, Math.max(0, value)) * 100 + "%" }} /></div>;
export const Avatar = ({ p, size }) => <div class="avatar" aria-hidden="true" style={{ width: size, height: size, background: tint(p.color), fontSize: size * 0.44 }} {...(p.photo ? { children: <img src={p.photo} alt="" draggable={false} /> } : p.avatar ? { dangerouslySetInnerHTML: { __html: drawing(p.avatar) } } : { children: p.name.trim().slice(0, 1).toUpperCase() })} />;

export const SHADES = { [NEWEST]: "#047F5E", Netflix: "#D0000B", "Disney+": "#001CA8", "HBO Max": "#5A00BA", "Prime Video": "#009BCF", "Paramount+": "#003FE8", ViX: "#FA4600", Crunchyroll: "#FF6F00", "Apple TV+": "#383A48" };
const SEAL = (() => { let d = ""; for (let i = 0; i <= 180; i++) { const a = i / 90 * Math.PI, r = 50 * (0.89 + 0.11 * Math.cos(a * 10)); d += (i ? "L" : "M") + (50 + r * Math.cos(a)).toFixed(1) + " " + (50 + r * Math.sin(a)).toFixed(1); } return d + "Z"; })();
export function ShelfMark({ name, size = 20 }) {
  const box = { width: size, height: size }; if (name === NEWEST) return <div class="mark" style={box}><svg viewBox="-6 -6 112 112"><path d={SEAL} /></svg></div>;
  return <div class="mark" style={{ ...box, background: SHADES[name] || "#4A4D5C", fontSize: size * 0.6, borderRadius: size * 0.27 }}>{name.startsWith("Apple") ? <img src="manzana.png" alt="" /> : name.slice(0, 1).toUpperCase()}</div>;
}

/** Una fila que se recorre con la rueda, el trackpad o las flechas que salen al pasar el mouse. */
export function Strip({ children, class: c = "", gap = 16, at }) {
  const r = useRef(null), [edge, setEdge] = useState([true, true]);
  const look = () => { const e = r.current; if (!e) return; const n = [e.scrollLeft < 8, e.scrollLeft + e.clientWidth > e.scrollWidth - 8]; if (n[0] !== edge[0] || n[1] !== edge[1]) setEdge(n); };
  useLayoutEffect(() => { look(); const o = new ResizeObserver(look); o.observe(r.current); return () => o.disconnect(); });
  useLayoutEffect(() => { const e = r.current, x = at > 0 && e.children[at]; if (x) e.scrollLeft = x.offsetLeft - 56; }, [at]);
  const go = way => { const e = r.current; e.scrollBy({ left: way * Math.max(240, e.clientWidth * 0.82), behavior: "smooth" }); };
  return <div class={"strip " + c}><div class="run" ref={r} style={{ gap }} onScroll={look}>{children}</div>
    {!edge[0] && <button type="button" class="arrow l" tabIndex={-1} aria-label="Anteriores" onClick={() => go(-1)}><Icon name="chevron_left" size={30} /></button>}{!edge[1] && <button type="button" class="arrow r" tabIndex={-1} aria-label="Siguientes" onClick={() => go(1)}><Icon name="chevron_right" size={30} /></button>}</div>;
}

export const likeItem = t => { const on = app.library.isLiked(t.id); return { text: on ? "Quitar de Mi lista" : "Agregar a Mi lista", icon: on ? "favorite" : "favorite_border", go: () => app.toggleLike(t) }; };
/** El menú del clic derecho. */
export const menu = (p, items) => e => { e.preventDefault(); e.stopPropagation(); p.nav.menu({ x: e.clientX, y: e.clientY, items }); };
/** Recuerda qué enseñó cada fila para no repetirlo en las siguientes. */
export class Used {
  constructor() { this.rows = {}; }
  keep(row, l) { this.rows[row] = l.map(t => t.id); }
  fresh(l, row) { const others = new Set(Object.keys(this.rows).filter(k => k !== row).reduce((a, k) => a.concat(this.rows[k]), [])), n = l.filter(t => !others.has(t.id)), out = n.length >= 8 ? n : l; this.keep(row, out.slice(0, 8)); return out; }
}

export function Poster({ t, rank, open, class: c = "", caption, children }) {
  const p = usePage();
  return <button type="button" class={"poster " + c} aria-label={rank ? `Número ${rank}, ${t.name}` : t.name} onClick={open || (() => p.nav.push({ to: "ficha", title: t }))} onContextMenu={open ? undefined : menu(p, [{ text: "Ver ficha", icon: "info", go: () => p.nav.push({ to: "ficha", title: t }) }, likeItem(t)])}>
    <div class="art"><span class="name">{t.name}</span><Photo url={sized(t.poster, "w342")} />{rank && <b class="rank">{rank}</b>}{children}</div>{caption && <><strong>{t.name}</strong><small>{caption}</small></>}</button>;
}
export const PosterStrip = ({ titles, ranked, end }) => <Strip>{(ranked ? titles.slice(0, 10) : titles).map((t, i) => <Poster key={t.id} t={t} rank={ranked ? i + 1 : 0} />)}{end}</Strip>;
export const RowTitle = ({ name, all }) => <h2>{all ? <button type="button" onClick={all}>{name}<Icon name="chevron_right" size={24} /></button> : name}</h2>;
/** Una fila que baja su lista sola. Sin nada que enseñar no ocupa lugar. */
export function CatalogRow({ name, c, ranked, least = 1, used }) {
  const p = usePage(), mine = l => l && used ? used.fresh(l, c.id) : l, [l, set] = useState(() => mine(app.cached(c))), [bad, setBad] = useState(false), [round, again] = useState(0), box = useRef(null), [near, setNear] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(x => { if (x[0].isIntersecting) { setNear(true); o.disconnect(); } }, { rootMargin: "900px" }); if (box.current) o.observe(box.current); return () => o.disconnect(); }, []);
  useWork(async on => { if (l || !near) return; setBad(false); try { const r = await app.titles(c); if (on()) set(mine(r)); } catch (e) { if (on()) setBad(true); } }, [c.id, round, near]);
  if (l && l.length < least) return null;
  return <section ref={box}><RowTitle name={name} all={!ranked && l ? () => p.nav.push({ to: "todo", name, catalog: c }) : null} />{bad ? <div class="edge"><Pill text="No cargó. Intentar de nuevo" onClick={() => again(round + 1)} /></div> : l ? <PosterStrip titles={l} ranked={ranked} /> : <div class="ghosts">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>}</section>;
}
export function TitleArt({ t }) { const [bad, set] = useState(null); return t.logo && bad !== t.logo ? <div class="logo" role="heading" aria-label={t.name}><Photo url={sized(t.logo, "w500")} eager onBad={() => set(t.logo)} /></div> : <h1 class="name">{t.name}</h1>; }
export const Facts = ({ t }) => <div class="facts"><span>{[(t.genres || [])[0] && localGenre(t.genres[0]), t.year, t.runtime].filter(Boolean).join("  ·  ")}</span>{t.rating && <em>★ {t.rating}</em>}</div>;
export const Problem = ({ text, retry }) => <div class="problem"><p>{text}</p>{retry && <Pill text="Intentar de nuevo" onClick={retry} />}</div>;

const open = [];
window.addEventListener("keydown", e => { if (e.key === "Escape" && open.length) { e.preventDefault(); e.stopImmediatePropagation(); open[open.length - 1].current(); } }, true);
/** Una ventana encima de la pantalla. Se cierra con Esc o picando afuera; si hay dos, primero la de arriba. */
export function Modal({ title, close, children, wide, calm }) {
  const r = useRef(null), shut = useRef(close); shut.current = close;
  useLayoutEffect(() => { const old = document.activeElement; open.push(shut); const x = !calm && r.current.querySelector("input"); (x || r.current).focus({ preventScroll: true }); return () => { open.splice(open.indexOf(shut), 1); if (old && old.isConnected) old.focus({ preventScroll: true }); }; }, []);
  return <div class="veil" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}><div class={"modal " + (wide ? "wide" : "")} role="dialog" aria-label={title} tabIndex={-1} ref={r}><header><h3>{title}</h3><Round icon="close" label="Cerrar" size={18} onClick={close} /></header><div class="body">{children}</div></div></div>;
}
export const Field = ({ icon, class: c = "", value, set, el, ...p }) => <label class={"field " + c}>{icon && <Icon name={icon} />}<input ref={el} value={value} spellcheck={false} autocomplete="off" {...p} onInput={e => set(e.currentTarget.value)} /></label>;
export function Password({ value, set, label = "Contraseña", ...p }) { const [show, flip] = useState(false); return <label class="field"><input type={show ? "text" : "password"} value={value} placeholder={label} aria-label={label} spellcheck={false} {...p} onInput={e => set(e.currentTarget.value)} /><button type="button" class="eye" aria-label={show ? "Ocultar contraseña" : "Ver contraseña"} onClick={() => flip(!show)}><Icon name={show ? "visibility_off" : "visibility"} /></button></label>; }
/** Un botón que trabaja: se bloquea mientras y enseña lo que salga mal. */
export function useTask() { const [busy, setBusy] = useState(false), [error, setError] = useState(null), alive = useRef(true); useEffect(() => () => { alive.current = false; }, []); return { busy, error, setError, run: async f => { if (busy) return; setBusy(true); setError(null); try { await f(); } catch (e) { if (alive.current) setError(e.message); } if (alive.current) setBusy(false); } }; }
export { Progress };
