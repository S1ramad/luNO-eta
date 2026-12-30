import { createContext } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { AppModel } from "./modelo.js";
import { NEWEST, Progress, Title, sized } from "./nucleo.js";
import { Focus, Settled } from "./foco.js";
import { drawing, tint } from "./avatar.js";
import ICONS from "./iconos.json";

export const app = new AppModel();
export const PageContext = createContext(null);
export const usePage = () => useContext(PageContext);
/** Trabajo que se abandona si la pantalla se cierra o cambia lo que se pidió. */
export function useWork(f, deps) { useEffect(() => { let on = true; f(() => on); return () => { on = false; }; }, deps); }
/** Un valor que la pantalla recuerda aunque su fila se quite. */
export function useKept(k, first) { const p = usePage(), [, tick] = useState(0); if (!(k in p.kept)) p.kept[k] = typeof first === "function" ? first() : first; return [p.kept[k], v => { p.kept[k] = v; tick(n => n + 1); }]; }
/** Una pantalla, menú o pregunta que se queda con el control. Usa siempre lo último que dijo quien la pinta. */
export function useScope(on) { const el = useRef(null), now = useRef(on); now.current = on; useLayoutEffect(() => { const pass = k => (...a) => now.current[k] ? now.current[k](...a) : undefined, s = {}; for (const k of Object.keys(on)) s[k] = pass(k); return Focus.enter(el.current, s); }, []); return el; }
export const u = n => n * 2 + "px";

export const Icon = ({ name, size = 20 }) => <svg class="ic" viewBox="0 0 24 24" style={{ width: u(size), height: u(size) }}><path d={ICONS[name]} /></svg>;

// Las fotos se piden cuando están por verse y se sueltan cuando quedan lejos: la tele tiene poca memoria
const eye = new IntersectionObserver(l => { for (const e of l) { const i = e.target; if (e.isIntersecting) { if (i.getAttribute("src") !== i.dataset.src) i.src = i.dataset.src; } else if (e.boundingClientRect.width > 0) { i.removeAttribute("src"); i.classList.remove("ok"); } } }, { rootMargin: "700px 900px 700px 900px" });
export function Photo({ url, class: c = "", eager = false, onBad }) {
  const r = useRef(null);
  useLayoutEffect(() => { const i = r.current; if (!i || !url) return; i.classList.remove("ok"); i.dataset.src = url; if (eager) { i.src = url; return; } eye.observe(i); return () => eye.unobserve(i); }, [url, eager]);
  return url ? <img ref={r} class={"ph " + c} decoding="async" alt="" onLoad={e => e.currentTarget.classList.add("ok")} onError={e => { e.currentTarget.classList.remove("ok"); if (onBad && e.currentTarget.getAttribute("src")) onBad(); }} /> : null;
}

/** Todo lo que se puede picar con el control. first: donde empieza el foco. */
export function Tap({ class: c = "", first, off, onPick, onLong, onWay, onSeen, label, style, el, children }) {
  return <div ref={el} class={"tap " + c} style={style} role="button" aria-label={label} data-first={first ? "" : undefined} data-off={off ? "" : undefined} data-long={onLong ? "" : undefined} onpick={onPick} onlong={onLong} onway={onWay} onfocused={onSeen}>{children}</div>;
}
export const Pill = ({ text, icon, strong, chosen, wide, class: c = "", ...p }) => <Tap class={`pill ${strong ? "strong" : ""} ${chosen ? "chosen" : ""} ${wide ? "wide" : ""} ${c}`} label={text} {...p}>{icon && <Icon name={icon} />}<span>{text}</span></Tap>;
export const Heart = ({ t }) => { const on = app.library.isLiked(t.id); return <Tap class={"round " + (on ? "liked" : "")} label={on ? "Quitar de Mi lista" : "Agregar a Mi lista"} onPick={() => app.toggleLike(t)}><Icon name={on ? "favorite" : "favorite_border"} /></Tap>; };
export const Spinner = ({ size = 34 }) => <div class="spin" style={{ width: u(size), height: u(size), borderWidth: u(size * 0.1) }} />;
export const Bar = ({ value }) => <div class="bar"><i style={{ width: Math.min(1, Math.max(0, value)) * 100 + "%" }} /></div>;
export const Avatar = ({ p, size }) => <div class="avatar" style={{ width: u(size), height: u(size), background: tint(p.color), fontSize: u(size * 0.44) }} {...(p.photo ? { children: <img src={p.photo} alt="" draggable={false} /> } : p.avatar ? { dangerouslySetInnerHTML: { __html: drawing(p.avatar) } } : { children: p.name.trim().slice(0, 1).toUpperCase() })} />;

const SHADES = { [NEWEST]: "#047F5E", Netflix: "#D0000B", "Disney+": "#001CA8", "HBO Max": "#5A00BA", "Prime Video": "#009BCF", "Paramount+": "#003FE8", ViX: "#FA4600", Crunchyroll: "#FF6F00", "Apple TV+": "#383A48" };
const SEAL = (() => { let d = ""; for (let i = 0; i <= 180; i++) { const a = i / 90 * Math.PI, r = 50 * (0.89 + 0.11 * Math.cos(a * 10)); d += (i ? "L" : "M") + (50 + r * Math.cos(a)).toFixed(1) + " " + (50 + r * Math.sin(a)).toFixed(1); } return d + "Z"; })();
export function ShelfMark({ name, size = 22 }) {
  const box = { width: u(size), height: u(size) }; if (name === NEWEST) return <div class="mark" style={box}><svg viewBox="-8 -8 116 116"><path d={SEAL} /></svg></div>;
  return <div class="mark" style={{ ...box, background: SHADES[name] || "#4A4D5C", fontSize: u(size * 0.54) }}>{name.startsWith("Apple") ? <img src="manzana.png" alt="" /> : name.slice(0, 1).toUpperCase()}</div>;
}

/** El que tiene el foco queda pegado a la izquierda, y los demás se recorren. */
export function Strip({ id, start = 56, gap = 14, at = 0, class: c = "", children }) {
  const g = useRef(null), p = usePage(), k = "tira/" + id;
  const go = (cell, still) => { const e = g.current; if (!e || !cell) return; if (still) e.style.transition = "none"; e.style.transform = `translate3d(${-cell.offsetLeft + start * 2}px,0,0)`; if (still) { e.offsetWidth; e.style.transition = ""; } };
  useLayoutEffect(() => { const i = k in p.kept ? p.kept[k] : at, cell = g.current.children[i]; if (i > 0 && cell) { go(cell, true); const t = cell.querySelector(".tap"); if (t) Focus.remember(g.current, t); } }, [id]);
  return <div class={"g strip " + c} data-strip ref={g} style={{ paddingLeft: u(start), "--gap": u(gap) }} onfocused={e => { let x = e.target; while (x && x.parentNode !== g.current) x = x.parentNode; if (x) { p.kept[k] = Array.prototype.indexOf.call(g.current.children, x); go(x); } }}>{children}</div>;
}

const offsetIn = (e, box) => { let y = 0; while (e && e !== box) { y += e.offsetTop; e = e.offsetParent; } return y; };
/** Mueve la pantalla completa para que se vea lo que tiene el foco. */
function useScroller(where) {
  const box = useRef(null), y = useRef(0), p = usePage();
  const place = () => { const b = box.current, f = Focus.now; if (!b || !f || !b.contains(f) || !b.offsetWidth) return; const n = Math.max(0, Math.round(where(b, f))); if (n !== y.current) { y.current = n; b.style.transform = `translate3d(0,${-n}px,0)`; } p.top(n < 120); };
  const now = useRef(place); now.current = place;
  useLayoutEffect(() => { const f = () => now.current(); Settled.add(f); return () => Settled.delete(f); }, []);
  return [box, place];
}
/** Una pantalla hecha de filas: la que tiene el foco sube a su lugar. Solo existen las que están cerca. rows: [clave, contenido, pegadaArriba]. */
export function Rows({ rows }) {
  const [at, setAt] = useKept("fila", 0), tall = useRef({}).current;
  const [box, place] = useScroller((b, f) => { const r = f.closest(".row"); return r && r.dataset.top === undefined ? r.offsetTop - 236 : 0; });
  let i = Math.min(at, rows.length - 1); const near = new Set([i]);
  for (let n = 0, j = i - 1; j >= 0 && n < 2; j--) { near.add(j); if (tall[rows[j][0]] !== 0) n++; }
  for (let n = 0, j = i + 1; j < rows.length && n < 3; j++) { near.add(j); if (tall[rows[j][0]] !== 0) n++; }
  const [, tick] = useState(0);
  const measure = () => { const b = box.current; if (!b || !b.offsetWidth) return; let more = false; for (const e of b.children) if (e.dataset.near !== undefined) { const k = e.dataset.k, h = e.offsetHeight; if (tall[k] !== h) { if (h === 0 || tall[k] === 0) more = true; tall[k] = h; } } if (more) tick(n => n + 1); };
  const m = useRef(measure); m.current = measure; useLayoutEffect(() => { m.current(); }); useLayoutEffect(() => { const f = () => m.current(); Settled.add(f); return () => Settled.delete(f); }, []);
  return <div class="scroll" ref={box} onfocused={e => { const r = e.target.closest(".row"), n = r ? rows.findIndex(x => x[0] === r.dataset.k) : -1; if (n >= 0 && n !== at) setAt(n); place(); }}>
    {rows.map(([k, body, top], j) => near.has(j) ? <div class="row" key={k} data-k={k} data-near="" data-top={top ? "" : undefined}>{body}</div> : <div class="row" key={k} data-k={k} style={{ height: (tall[k] || 0) + "px" }} />)}
  </div>;
}
/** Cuadrícula: lo que tiene el foco queda hacia el centro. */
export function Sheetful({ cols, head, tail, cells, low }) {
  const [box, place] = useScroller((b, f) => { const y = offsetIn(f, b); return f.closest("[data-cols], .persons") ? y - (1080 - f.offsetHeight) * 0.45 : 0; });
  return <div class={"scroll grids " + (low ? "low" : "")} ref={box} onfocused={place}>{head}{cells && <div class={"g grid c" + cols} data-cols={cols}>{cells}</div>}{tail}</div>;
}

/** En el menú que sale al dejar apretado OK. */
export const likeItem = (t, first) => { const on = app.library.isLiked(t.id); return { text: on ? "Quitar de Mi lista" : "Agregar a Mi lista", icon: on ? "favorite" : "favorite_border", first, go: () => app.toggleLike(t) }; };
/** Recuerda qué enseñó cada fila para no repetirlo en las siguientes. */
export class Used {
  constructor() { this.rows = {}; }
  keep(row, l) { this.rows[row] = l.map(t => t.id); }
  fresh(l, row) { const others = new Set(Object.keys(this.rows).filter(k => k !== row).reduce((a, k) => a.concat(this.rows[k]), [])), n = l.filter(t => !others.has(t.id)), out = n.length >= 8 ? n : l; this.keep(row, out.slice(0, 8)); return out; } // mejor repetir que dejar la fila casi vacía
}

export function Poster({ t, rank, first, open, onSeen, class: c = "", children }) {
  const p = usePage();
  const ask = () => p.nav.ask({ title: t.name, items: [likeItem(t, true), { text: "Cancelar" }] });
  return <Tap class={"poster " + c} onLong={open ? undefined : ask} first={first} label={rank ? `Número ${rank}, ${t.name}` : t.name} onPick={open || (() => p.nav.push({ to: "ficha", title: t }))} onSeen={onSeen}><span class="name">{t.name}</span><Photo url={sized(t.poster, "w342")} />{rank && <b class="rank">{rank}</b>}{children}</Tap>;
}
export const PosterStrip = ({ id, titles, ranked, end }) => <Strip id={id}>{(ranked ? titles.slice(0, 10) : titles).map((t, i) => <div class="cell" key={t.id}><Poster t={t} rank={ranked ? i + 1 : 0} /></div>)}{end && <div class="cell" key="fin">{end}</div>}</Strip>;
export const More = ({ text = "Ver todo", onPick }) => <Tap class="poster more" label={text} onPick={onPick}><span>{text}</span></Tap>;
/** Una fila que baja su lista sola. Sin nada que enseñar no ocupa lugar. */
export function CatalogRow({ name, c, ranked, least = 1, used }) {
  const p = usePage(), mine = l => l && used ? used.fresh(l, c.id) : l, [l, set] = useState(() => mine(app.cached(c))), [bad, setBad] = useState(false), [round, again] = useState(0);
  useWork(async on => { if (l) return; setBad(false); try { const r = await app.titles(c); if (on()) set(mine(r)); } catch (e) { if (on()) setBad(true); } }, [c.id, round]);
  if (l && l.length < least) return null;
  return <section data-loading={l || bad ? undefined : ""}><h2>{name}</h2>{bad ? <div class="g edge"><Pill text="No cargó. Intentar de nuevo" onPick={() => again(round + 1)} /></div> : l ? <PosterStrip id={c.id} titles={l} ranked={ranked} end={!ranked && (app.cached(c) || l).length >= 20 && <More onPick={() => p.nav.push({ to: "todo", name, catalog: c })} />} /> : <div class="ghosts">{[1, 2, 3, 4, 5, 6, 7].map(i => <i key={i} />)}</div>}</section>;
}
/** El logotipo del título; sin logotipo, su nombre. */
export function TitleArt({ t }) { const [bad, set] = useState(null); return t.logo && bad !== t.logo ? <div class="logo"><Photo url={sized(t.logo, "w500")} eager onBad={() => set(t.logo)} /></div> : <h1 class="art">{t.name}</h1>; }
export const Facts = ({ t }) => <div class="facts"><span>{Title.facts(t)}</span>{t.rating && <em>★ {t.rating}</em>}</div>;
export const Problem = ({ text, first, retry }) => <div class="problem"><p>{text}</p><div class="g"><Pill text="Intentar de nuevo" first={first} onPick={retry} /></div></div>;
export { Progress };
