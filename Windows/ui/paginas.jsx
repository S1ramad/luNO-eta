import { locale } from "../../WebCore/src/i18n.js";
import { StreamRow } from "./stream-row.jsx";
import "./formatos.js";
import { DOUBT, digText, versionsHook } from "../../WebCore/src/versiones.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Avatar, Bar, CatalogRow, Facts, Field, Heart, Icon, Photo, Pill, Poster, PosterStrip, Problem, Progress, Round, RowTitle, SHADES, Spinner, Strip, TitleArt, Used, app, likeItem, menu, useActive, useKept, usePage, useWork } from "./kit.jsx";
import { Addon, Episode, Genres, NEWEST, NOTHING, Standard, Title, Version, categories, genreRows, lun, sized, unique, zip } from "../../WebCore/src/nucleo.js";
import { WatchedButton } from "./stremio.jsx";

const BIG = screen.width * devicePixelRatio > 1500 ? "original" : "w1280";
/** Pasa sola cada 10 segundos; se detiene mientras el mouse está encima de los botones. Con el dedo, el mouse o el trackpad se jala de lado y la que viene se va viendo. */
function Hero({ titles, name }) {
  const p = usePage(), [n, setN] = useKept("portada", 0), [full, setFull] = useKept("fichas", {}), active = useActive(), [hold, setHold] = useState(false), many = titles.length, i = many ? n % many : 0, now = titles[i], [layers, setLayers] = useState([]), [pull, setPull] = useState(null), run = active && !hold && !pull, box = useRef(null), calm = useRef(null), live = useRef({});
  const at = k => titles[(k + many) % many], turn = d => setN((i + d + many) % many), paint = t => ({ id: t.id, url: sized(full[t.id]?.background || t.background || t.poster, BIG) });
  useWork(async on => { if (!now || !active) return; for (const t of [now, at(i + 1), at(i - 1)]) if (!p.kept.fichas[t.id]) try { const f = await app.addon.details(t.kind, t.id); if (!on()) return; setFull({ ...p.kept.fichas, [t.id]: f }); } catch (e) { /* se queda con lo básico */ } }, [now && now.id, active]);
  useEffect(() => { if (many < 2 || !run) return; const t = setTimeout(() => setN(i + 1), 10000); return () => clearTimeout(t); }, [i, many, run]);
  useEffect(() => { if (!now) return; if (calm.current !== now.id) calm.current = null; setLayers(l => l.filter(x => x.id !== now.id).slice(-1).concat(paint(now))); const t = setTimeout(() => setLayers(l => l.slice(-1)), 1200); return () => clearTimeout(t); }, [now && now.id, now && full[now.id]?.background]);
  // Las de los lados ya bajadas, para que no aparezcan a medias
  useEffect(() => { if (many < 2 || !active) return; const t = setTimeout(() => { for (const x of [at(i + 1), at(i - 1)]) new Image().src = paint(x).url; }, 900); return () => clearTimeout(t); }, [now && now.id, active]);
  live.current = { many, turn, land: step => { calm.current = at(i + step).id; turn(step); } };
  useEffect(() => {
    const e = box.current; let from = null, drag = null, block = false, ending = null, acc = 0, quiet = null, spent = false;
    const settle = () => { if (ending) { clearTimeout(ending.timer); const f = ending.go; ending = null; f(); } };
    const drop = yes => { const d = drag; from = drag = null; setTimeout(() => { block = false; }, 60); if (!d) return; const go = () => { if (yes) live.current.land(d.step); setPull(null); }; setPull({ step: d.step, mix: yes ? 1 : 0, end: true }); ending = { go, timer: setTimeout(() => { ending = null; go(); }, 340) }; };
    const down = v => { block = false; if (v.button || !v.isPrimary || !v.isTrusted || live.current.many < 2) return; from = { x: v.clientX, y: v.clientY, id: v.pointerId, was: [[v.timeStamp, v.clientX]] }; };
    const move = v => {
      if (!from || v.pointerId !== from.id) return; const x = v.clientX - from.x, y = v.clientY - from.y;
      if (!drag) { if (Math.abs(x) < 10 && Math.abs(y) < 10) return; if (Math.abs(x) <= Math.abs(y)) { from = null; return; } settle(); block = true; try { e.setPointerCapture(from.id); } catch (z) { /* ya soltó */ } }
      from.was = from.was.filter(w => v.timeStamp - w[0] < 90).concat([[v.timeStamp, v.clientX]]); drag = { step: x < 0 ? 1 : -1, mix: Math.min(1, Math.abs(x) / (e.clientWidth * .7)), x }; setPull({ step: drag.step, mix: drag.mix });
    };
    const up = v => { if (!drag) { from = null; return; } const w = from.was[0], speed = (v.clientX - w[1]) / Math.max(1, v.timeStamp - w[0]); drop(drag.mix > .3 || (Math.abs(speed) > .28 && (speed < 0) === (drag.x < 0))); };
    const cancel = () => { if (drag) drop(false); from = null; }, click = v => { if (block && v.isTrusted) { v.preventDefault(); v.stopPropagation(); } };
    const wheel = v => { if (Math.abs(v.deltaX) <= Math.abs(v.deltaY) || live.current.many < 2) return; v.preventDefault(); clearTimeout(quiet); quiet = setTimeout(() => { acc = 0; spent = false; }, 160); acc += v.deltaX; if (!spent && Math.abs(acc) > 50) { spent = true; live.current.turn(acc > 0 ? 1 : -1); } };
    const l = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["click", click, true], ["wheel", wheel, { passive: false }]]; for (const x of l) e.addEventListener(...x); return () => { for (const x of l) e.removeEventListener(...x); clearTimeout(quiet); if (ending) clearTimeout(ending.timer); };
  }, []);
  const next = pull && many > 1 ? at(i + pull.step) : null, mix = pull ? pull.mix : 0, backs = (now && !layers.some(l => l.id === now.id) ? layers.slice(-1).concat(paint(now)) : layers).filter(l => !next || l.id !== next.id).concat(next ? { ...paint(next), next: true } : []);
  const about = (x, style, quiet) => { const t = full[x.id] || x; return <div class={"about" + (quiet ? " calm" : "")} key={x.id} style={style} inert={!!next && x === next}><TitleArt t={t} /><Facts t={t} />{t.overview && <p>{t.overview}</p>}<div class="acts" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}><Pill text="Reproducir" icon="play_arrow" strong class="big" onClick={() => p.nav.push({ to: "ficha", title: t, play: true })} /><Heart t={t} /><Pill text="Más información" class="big" onClick={() => p.nav.push({ to: "ficha", title: t })} /></div></div>; };
  const abouts = !now ? [] : !next || next === now ? [about(now, null, calm.current === now.id)] : [about(now, { opacity: String(Math.max(0, 1 - mix * 2)), transform: `translateX(${-pull.step * mix * 44}px)` }, true), about(next, { opacity: String(Math.max(0, mix * 2 - 1)), transform: `translateX(${pull.step * (1 - mix) * 44}px)` }, true)], shown = next && mix > .5 ? (i + pull.step + many) % many : i;
  return <div class={"hero" + (pull && pull.end ? " ending" : "")} ref={box}>
    {backs.map(l => <div class={"back" + (l.next ? " next" : "")} key={l.id} style={l.next ? { opacity: String(mix) } : null}><Photo url={l.url} eager /></div>)}<div class="shade" />{name && <h1 class="shelfname">{name}</h1>}
    {abouts}
    {many > 1 && <><button type="button" class="turn l" aria-label="Anterior" onClick={() => turn(-1)}><Icon name="chevron_left" size={34} /></button><button type="button" class="turn r" aria-label="Siguiente" onClick={() => turn(1)}><Icon name="chevron_right" size={34} /></button>
      <div class="dots">{titles.map((x, k) => <button type="button" key={x.id} aria-label={`Recomendación ${k + 1}`} onClick={() => setN(k)}><i class={"dot " + (k === shown ? "on " + (run ? "live" : "") : "")}><b /></i></button>)}</div></>}
  </div>;
}
function ContinueRow({ only }) {
  const p = usePage(), l = app.library.continueWatching.filter(only || (() => true)); if (!l.length) return null;
  return <section><RowTitle name="Seguir viendo" /><Strip>{l.slice(0, 20).map(x => <button type="button" class="still" key={x.title.id} aria-label={"Seguir viendo " + x.title.name} onClick={() => p.nav.push({ to: "ficha", title: x.title, resume: true })} onContextMenu={menu(p, [{ text: "Ver ficha", icon: "info", go: () => p.nav.push({ to: "ficha", title: x.title }) }, likeItem(x.title), { text: "Quitar de Seguir viendo", icon: "close", go: () => app.forget(x.title) }])}><div class="art"><Photo url={sized((x.episode && x.episode.thumbnail) || x.title.background, "w780")} /><i class="go"><Icon name="play_arrow" size={34} /></i><Bar value={Progress.fraction(x)} /></div><strong>{x.title.name}</strong><small>{Progress.caption(x)}</small></button>)}</Strip></section>;
}
const TitleRow = ({ name, l, tastes }) => { const p = usePage(); return <section><RowTitle name={name} /><PosterStrip titles={l} end={tastes && <button type="button" class="poster more" onClick={() => p.nav.push({ to: "gustos" })}><div class="art"><span><Icon name="add" size={30} />Ajustar gustos</span></div></button>} /></section>; };

export function Home() {
  const p = usePage(), [heroes, setHeroes] = useKept("heroes", []), [problem, setProblem] = useState(null), [round, again] = useState(0), mine = app.forYou;
  useWork(async on => { if (heroes.length) return; setProblem(null); try { const l = await app.heroes(); if (on()) setHeroes(l); } catch (e) { if (on()) setProblem(e.message); } }, [app.addon, round]);
  useEffect(() => { if (!app.playing) app.loadForYou(); }, [app.library, app.playing, app.profile]);
  const used = useMemo(() => new Used(), []), rest = useMemo(() => { used.keep("parati", mine.mixed.slice(0, 24)); return homeRows(mine, used); }, [mine, app.moreSeries, app.library.liked.length]);
  return <>{problem && !heroes.length ? <div class="gone"><Problem text={problem} retry={() => again(round + 1)} /></div> : <Hero titles={heroes} />}<ContinueRow />
    {mine.mixed.length ? <TitleRow name="Para ti" l={mine.mixed} tastes={!!app.profile} /> : app.forYouReady && app.profile ? <section class="invite"><h2>Para ti</h2><p>Escoge algunos títulos que te gusten y aquí aparecen recomendaciones para ti.</p><Pill text="Escoger lo que me gusta" icon="add" onClick={() => p.nav.push({ to: "gustos" })} /></section> : null}
    {(app.moreSeries ? ["series", "movie"] : ["movie", "series"]).map(k => <CatalogRow key={k} name={Standard.configure ? (k === "movie" ? "Top 10 películas populares" : "Top 10 series populares") : (k === "movie" ? "Top 10 películas en México hoy" : "Top 10 series en México hoy")} c={lun(k, "top")} ranked />)}{rest}</>;
}
/** Una fila que sale de lo que ves y una general, y así. Las generales cambian de lugar cada día. */
function homeRows(mine, used) {
  const list = (n, c) => <CatalogRow key={c.id} name={n} c={c} used={used} />, yours = [];
  for (const [id, l] of mine.because) { const seen = app.library.progress.find(x => x.title.id === id), like = app.library.liked.concat(app.tastes).find(t => t.id === id), n = seen ? "Porque viste " + seen.title.name : like ? "Porque te gusta " + like.name : null; if (n && l.length) yours.push(<TitleRow key={"por" + id} name={n} l={l} />); }
  const some = yours.length ? 1 : 0; categories(mine.taste, app.day).slice(0, 10).forEach((r, i) => yours.splice(Math.min(i * 2 + some, yours.length), 0, list(r.name, r.catalog)));
  const pair = (m, s, w) => { const l = [list(m, lun("movie", w)), list(s, lun("series", w))]; return app.moreSeries ? l.reverse() : l; };
  const g = [<GenreRow key="generos" />, ...pair("Novedades en películas", "Novedades en series", "nuevo"), ...pair("Películas aclamadas por la crítica", "Series aclamadas por la crítica", "crit"), list("Películas poco conocidas que valen la pena", lun("movie", "joyas"))];
  const turn = app.day % g.length; return zip(yours, g.slice(turn).concat(g.slice(0, turn)));
}
/** Igual que Inicio, pero solo con lo de aquí. */
export function Platform({ shelf: s }) {
  s = app.manifest?.shelves.find(x => x.name === s.name) || s;
  return s.providerView && !s.isNewest ? <ProviderPlatform shelf={s} /> : <LegacyPlatform shelf={s} />;
}
function ProviderPlatform({ shelf: s }) {
  const [heroes, setHeroes] = useState([]), [problem, setProblem] = useState(null), [round, again] = useState(0);
  const signature = s.lists.map(([, c]) => c.id + ":" + c.original + ":" + c.type).join("|");
  useWork(async on => {
    setHeroes([]); setProblem(null);
    if (!s.lists.length) return;
    for (const [, c] of s.lists) {
      try { const titles = await app.titles(c); if (!on()) return; if (titles.length) { setHeroes(titles.slice(0, 10)); return; } }
      catch (e) { if (on()) setProblem(e.message); }
    }
  }, [round, signature]);
  return <>{heroes.length ? <Hero titles={heroes} name={s.name} /> : <h1 class="page">{s.name}</h1>}
    {!s.available && <p class="note">No se encontró un catálogo para esta plataforma en tus addons. Revisa los addons en Ajustes.</p>}
    {problem && <Problem text={problem} retry={() => again(round + 1)} />}
    {s.lists.map(([name, c]) => <CatalogRow key={c.id} name={name} c={c} />)}
  </>;
}
function LegacyPlatform({ shelf: s }) {
  const [heroes, setHeroes] = useKept("heroes", []), [pool, setPool] = useKept("todo", []), [mine, setMine] = useKept("mio", NOTHING), [problem, setProblem] = useState(null), [round, again] = useState(0), code = s.isNewest ? null : s.code, used = useMemo(() => new Used(), []); useEffect(() => { app.learnPlatforms(); }, []);
  useWork(async on => { if (pool.length) return; setProblem(null); try { const last = s.lists[s.lists.length - 1][1], l = await app.titles(last); if (!on()) return; setHeroes(l.slice(0, 10));
      const more = []; if (!code) for (const n of [40, 80]) try { more.push(...await app.addon.titles(last, n)); } catch (e) { /* con lo que haya */ }
      const m = await app.titles(s.lists[0][1]); if (on()) setPool(unique(more.concat(m, l), t => t.id)); } catch (e) { if (on() && !heroes.length) setProblem(e.message); } }, [round]);
  useWork(async on => { if (code) { const f = await app.forYouOn(code); if (on()) { used.keep("parati", f.mixed.slice(0, 16)); setMine(f); } } }, [app.library.liked.length]);
  const rows = [], add = (n, c, o) => rows.push(<CatalogRow key={c.id} name={n} c={c} {...o} />);
  if (code) { if (mine.mixed.length) rows.push(<TitleRow key="parati" name="Para ti" l={mine.mixed} />); add(`Top 10 películas en ${s.name} hoy`, lun("movie", "en", code), { ranked: true }); add(`Top 10 series en ${s.name} hoy`, lun("series", "en", code), { ranked: true }); }
  for (const [n, c] of s.lists) add(n, c);
  if (code) { const l = [["Novedades en películas", "movie", "nuevo"], ["Novedades en series", "series", "nuevo"], ["Películas aclamadas por la crítica", "movie", "crit"], ["Series aclamadas por la crítica", "series", "crit"]].map(([name, k, w]) => ({ name, catalog: lun(k, w, "todo", code) })); categories(app.forYou.taste, app.day, code).forEach((r, i) => l.splice(Math.min(i * 2, l.length), 0, r)); for (const r of l) add(r.name, r.catalog, { least: 5, used }); }
  else for (const [n, l] of [["Películas", pool.filter(t => t.kind === "movie")], ["Series", pool.filter(t => t.kind === "series")], ["Mejor calificadas", pool.filter(t => t.rating >= 7.5 && t.rating < 10).sort((a, b) => b.rating - a.rating)]]) if (l.length >= 4) rows.push(<TitleRow key={n} name={n} l={l.slice(0, 30)} />);
  return <>{problem ? <div class="gone"><h1 class="page">{s.name}</h1><Problem text={problem} retry={() => again(round + 1)} /></div> : <Hero titles={heroes} name={s.name} />}{s.available === false && <p class="note">Tu colección no incluye un catálogo específico de esta plataforma. Se muestran títulos populares generales. Puedes añadir un catálogo en Ajustes.</p>}<ContinueRow only={x => app.platforms(x.title).includes(s.code) || pool.some(t => t.id === x.title.id)} />{rows}</>;
}

/** Todas las plataformas, con tres portadas de cada una. */
export function Catalogs() {
  const p = usePage(), shelves = (app.manifest && app.manifest.shelves) || []; useEffect(() => { app.loadCovers(shelves); }, [shelves.length, app.day]);
  const catalogs = Standard.configure ? app.manifest?.catalogs || [] : [];
  return <div class="pad aurora"><h1 class="page">Catálogos</h1>{app.manifestError && <Problem text={app.manifestError} retry={() => app.loadManifest(true)} />}<div class="tiles">{shelves.map(s => <Tile key={s.name} s={s} open={() => p.nav.go({ to: "plataforma", shelf: s })} />)}</div>
    {catalogs.map(c => <CatalogRow key={c.id} name={c.sourceName + " · " + c.name} c={c} />)}</div>;
}
/** Una escena de lo más visto ahí hoy, con el color de la plataforma subiendo desde abajo. */
function Tile({ s, open }) {
  const first = s.name === NEWEST, c = app.covers[s.name], tint = SHADES[s.name] || "#4A4D5C", small = first ? "Estrenos de todas las plataformas" : c && c.title;
  return <button type="button" class={"tile " + (first ? "first" : "")} style={{ "--tint": tint }} aria-label={s.name} onClick={open}><Photo key={c && c.image} url={sized(c && c.image, first ? "w1280" : "w780")} /><i class="wash" /><div><b>{first ? "Lo más nuevo" : s.name}</b>{small && <small>{small}</small>}</div></button>;
}

// Géneros

const TONES = { accion: "FFB36B E2412E", comedia: "7DE8FF 7CD85A", drama: "D9CDB8 3E8FE0", terror: "FF8A7A 9E1230", scifi: "7FE3FF 4B5BEF", romance: "FFC2D6 E8507F", suspenso: "B9D3E6 2F7C8F", animacion: "FFE07A F07F2D", anime: "FF9DF0 6A35E8", fantasia: "8FF0E4 F08A4B", crimen: "F2C46D 8C3B2A", aventura: "B5EE8E 1F9A7A", familia: "FFD98A 4FB6E8",
  documentales: "CDE9C4 3C8C6B", coreanas: "FFB8C9 5B6FE6", mexicanas: "FFC46B D8366E", independiente: "A9C0FF D9705C", reality: "FFF08A E8478F", historia: "E9D2A6 9A6A35", guerra: "C9CFAE 5F6B3A", musica: "F3A6FF 3F63F0", western: "FFD08A B5532A" };
function GenreArt({ g, wide }) { const [a, b] = (TONES[g.id] || "C9D2E8 5A6A9A").split(" "), s = `linear-gradient(${wide ? "90deg" : "180deg"},#${a},#${b})`; useEffect(() => { app.loadArt(g); }, [g.id, app.day]); return <div class="duo" style={{ background: s }}><Photo url={sized((app.art[g.id] || {}).image, wide ? "w1280" : "w500")} class="gray" /><i style={{ background: s }} /></div>; }
const GenreCard = ({ g }) => { const p = usePage(); return <button type="button" class="genre" onClick={() => p.nav.push({ to: "genero", genre: g })}><GenreArt g={g} /><span>{g.name}</span></button>; };
const GenreRow = () => <section><RowTitle name="Buscar por género" /><Strip>{Genres.map(g => <GenreCard key={g.id} g={g} />)}</Strip></section>;
const GenreGrid = () => <div class="grid genres">{Genres.map(g => <GenreCard key={g.id} g={g} />)}</div>;
export const AllGenres = () => <div class="pad"><h1 class="page">Géneros</h1><GenreGrid /></div>;
export const OneGenre = ({ genre: g }) => <><div class="banner"><GenreArt g={g} wide /><h1>{g.name}</h1></div>{genreRows(g).map(r => <CatalogRow key={r.catalog.id} name={r.name} c={r.catalog} ranked={r.ranked} />)}</>;

const kind = t => (t.kind === "movie" ? "Película" : "Serie") + (t.year ? ", " + t.year : "");
/** Una lista completa que va pidiendo más conforme bajas. */
export function AllOf({ name, catalog: c }) {
  const p = usePage(), [l, set] = useKept("lista", []), [done, setDone] = useKept("fin", false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), lock = useRef(false), foot = useRef(null);
  const load = async () => { if (lock.current || p.kept.fin) return; lock.current = true; setBusy(true); setProblem(null); const skip = p.kept.salto || 0; let more = false;
    try { const r = skip ? await app.sourceOf(c).titles(c, skip) : await app.titles(c), have = new Set(p.kept.lista.map(t => t.id)), fresh = r.filter(t => !have.has(t.id)); p.kept.salto = skip + 40; set(p.kept.lista.concat(fresh)); if (!fresh.length) setDone(true); else more = true; } catch (e) { setProblem(e.message); }
    lock.current = false; setBusy(false); if (more) requestAnimationFrame(() => { const f = foot.current; if (f && f.offsetParent && f.getBoundingClientRect().top < innerHeight + 600) next.current(); }); };
  const next = useRef(load); next.current = load;
  useEffect(() => { const o = new IntersectionObserver(x => { if (x[0].isIntersecting) next.current(); }, { rootMargin: "700px" }); o.observe(foot.current); return () => o.disconnect(); }, []);
  return <div class="pad"><h1 class="page">{name}</h1><div class="grid">{l.map(t => <Poster key={t.id} t={t} caption={kind(t)} />)}</div><div ref={foot} class="foot">{busy && <Spinner />}{problem && <Problem text={problem} retry={load} />}{done && !l.length && <p class="soft">No hay nada en esta lista por ahora.</p>}</div></div>;
}
export function MyList() {
  const [only, set] = useKept("tipo", null), all = app.library.liked, l = all.filter(t => !only || t.kind === only);
  return <div class="pad"><h1 class="page">Mi lista</h1>{all.length > 0 && <div class="chips">{[[null, "Todo"], ["movie", "Películas"], ["series", "Series"]].map(([k, n]) => <Pill key={n} text={n} strong={only === k} aria-pressed={only === k} onClick={() => set(k)} />)}</div>}
    {l.length ? <div class="grid">{l.map(t => <Poster key={t.id} t={t} caption={kind(t)} />)}</div> : <p class="soft">{all.length ? "No tienes nada de este tipo en tu lista." : "Aquí aparece todo lo que marques con el corazón."}</p>}</div>;
}
export function Search({ query }) {
  const p = usePage(), q = query.trim(), [found, setFound] = useKept("hallado", null), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), [round, again] = useState(0);
  useEffect(() => { if (q.length < 2) { setFound(null); setBusy(false); p.kept.ultimo = null; return; } if (p.kept.ultimo === q) return; let on = true; setBusy(true); setProblem(null);
    const t = setTimeout(async () => { try { const r = await app.addon.find(q); if (!on) return; p.kept.ultimo = q; setFound(r); } catch (e) { if (on) setProblem(e.message); } if (on) setBusy(false); }, 300); return () => { on = false; clearTimeout(t); }; }, [q, round]);
  return <div class="pad"><h1 class="page">{q.length < 2 ? "Buscar" : `Resultados de “${q}”`}{busy && <Spinner size={24} />}</h1>{problem ? <Problem text={problem} retry={() => again(round + 1)} /> : found ? found.titles.length + found.people.length ? <>{found.titles.length > 0 && <div class="grid">{found.titles.map(t => <Poster key={t.kind + t.id} t={t} caption={kind(t)} />)}</div>}{found.people.length > 0 && <div class="persons"><Faces name="Personas" l={found.people} /></div>}</> : !busy && <p class="soft">No encontré nada con “{q}”.</p> : q.length < 2 && <GenreGrid />}</div>;
}

export function Tastes() {
  const p = usePage(), [l, setL] = useKept("lista", []), [on, setOn] = useKept("escogidos", () => app.tastes.slice()), [problem, setProblem] = useState(null), [round, again] = useState(0), [text, setText] = useState(""), [found, setFound] = useState(null);
  useWork(async live => { if (l.length) return; setProblem(null); try { const r = await Standard.wellKnown(); if (live()) setL(unique(app.tastes.concat(r), t => t.id)); } catch (e) { if (live()) setProblem(e.message); } }, [round]);
  useEffect(() => { const q = text.trim(); if (q.length < 2) { setFound(null); return; } let live = true; const t = setTimeout(async () => { try { const r = await Standard.search(q); if (live) setFound(r); } catch (e) { /* se queda la lista */ } }, 300); return () => { live = false; clearTimeout(t); }; }, [text]);
  const flip = t => { const now = p.kept.escogidos, has = now.some(x => x.id === t.id); if (has) setOn(now.filter(x => x.id !== t.id)); else if (now.length < 20) { setOn(now.concat(t)); if (!l.some(x => x.id === t.id)) setL([t].concat(l)); } };
  return <div class="pad"><div class="top"><div><h1 class="page">¿Qué te gusta?</h1><p class="soft">Escoge hasta 20. Entre más escojas, mejor le atina.</p></div><Pill text={`Listo (${on.length})`} strong class="big" onClick={() => { app.saveTastes(p.kept.escogidos); p.nav.pop(); }} /></div><Field icon="search" placeholder="Buscar un título" aria-label="Buscar un título" value={text} set={setText} />
    {problem && <Problem text={problem} retry={() => again(round + 1)} />}{!l.length && !problem && <div class="foot"><Spinner /></div>}<div class="grid small">{(found || l).map(t => { const yes = on.some(x => x.id === t.id); return <Poster key={t.id} t={t} open={() => flip(t)} class={yes ? "chosen" : ""}>{yes && <i class="yes"><Icon name="favorite" size={44} /></i>}</Poster>; })}</div></div>;
}

// Ficha

/** Donde te quedaste; si terminaste ese episodio, el que sigue; si no has visto nada, el primero. */
function pickEpisode(t) {
  if (t.kind !== "series") return null; const s = Title.seasons(t), first = Title.inSeason(t, s.find(n => n > 0) || 0)[0] || null, last = app.library.progress.find(p => p.title.id === t.id); if (!last || !last.episode) return first;
  if (!Progress.finished(last)) return last.episode; const n = Title.after(t, last.episode); return n && Episode.isOut(n) ? n : last.episode;
}
const useVersions = versionsHook({ app, usePage, useKept, useWork });
/** play: enseña las versiones. Nada se reproduce hasta que se escoge. resume: sigue con el mismo archivo de la otra vez. */
export function Detail({ title: preview, play, resume }) {
  const p = usePage(), active = useActive(), [full, setFull] = useKept("ficha", null), [episode, setEpisode] = useKept("episodio", null), [season, setSeason] = useKept("temporada", 1), [people, setPeople] = useKept("reparto", []), [led, setLed] = useKept("dirige", []), [more, setMore] = useState(false);
  const [problem, setProblem] = useState(null), [round, again] = useState(0), [going, setGoing] = useKept("sigue", !!resume), [choosing, setChoosing] = useKept("escoge", !!play), t = full || preview, video = !full ? null : t.kind === "movie" ? full.id : episode && episode.id, streams = app.manifest && app.manifest.hasStreams, vs = useVersions(t.kind, video, !!streams);
  const start = v => { setGoing(false); setChoosing(false); p.kept.regreso = true; app.put({ playing: { title: p.kept.ficha || t, episode: p.kept.episodio, version: v, versions: p.kept.versiones, people: p.kept.reparto, videoID: p.kept.episodio ? p.kept.episodio.id : t.id } }); };
  useWork(async on => { if (full) return; setProblem(null); try { const f = await app.addon.details(preview.kind, preview.id); if (!on()) return; app.stremio.rememberTitle(f); const e = pickEpisode(f); setEpisode(e); if (e) setSeason(e.season); setFull(f); } catch (e) { if (on()) setProblem(e.message); } }, [round]);
  useEffect(() => { if (active && p.kept.regreso && p.kept.ficha) { p.kept.regreso = false; const e = pickEpisode(p.kept.ficha); if (e && (!episode || e.id !== episode.id)) { setEpisode(e); setSeason(e.season); } } }, [active]);
  useWork(async on => { if (full && !people.length) try { const l = await Standard.people(full.kind, full.id); if (on()) { setPeople(l.cast); setLed(l.directors); } } catch (e) { /* queda el reparto de la ficha */ } }, [full && full.id]);
  // Seguir viendo: arranca solo con el mismo archivo. Si no sale en la búsqueda rápida se busca en la larga; si ya no está o no se sabe cuál era, se escoge
  useEffect(() => { if (!going || !active || !video || !streams) return; if (vs.mine) start(vs.mine); else if (vs.file && (vs.busy || vs.digging)) return; else if (vs.file && !vs.dug) vs.dig(); else { p.kept.perdido = vs.file ? video : null; setGoing(false); setChoosing(true); } }, [going, active, video, streams, vs.busy, vs.mine, vs.digging, vs.dug]);
  // Escoger: la pantalla sube a la sección de versiones, sin tapar nada
  const above = useRef(null), show = () => { setChoosing(false); above.current.scrollIntoView({ block: "center", behavior: "smooth" }); };
  useEffect(() => { if (choosing && active && above.current && !vs.busy) show(); }, [choosing, active, full, streams, vs.busy]);
  const at = video && app.library.progressFor(video), half = at && !Progress.finished(at) && at.position > 61, seasons = Title.seasons(t), cast = people.length ? people : t.cast.map(name => ({ key: null, name })), needs = app.manifest && !streams, can = !!(full && streams);
  const text = problem ? "Intentar de nuevo" : can ? vs.chosen ? `${half ? "Seguir" : "Ver"} ${episode ? Episode.code(episode) + " " : ""}en ${vs.chosen.name}` : vs.busy ? "Buscando versiones…" : vs.list.length ? "Elige una versión" : vs.none || "No hay versiones por ahora" : needs ? "Pegar mi link para ver" : app.manifestError ? "No hay conexión con tu addon" : "Cargando…";
  const main = () => { if (problem) again(round + 1); else if (can) { if (vs.chosen) start(vs.chosen); else if (vs.list.length) show(); else if (!vs.busy) vs.again(); } else if (needs) p.nav.open("link"); else if (!app.manifest) app.loadManifest(); }, list = Title.inSeason(t, season);
  return <div class="detail"><div class="back"><Photo url={sized(t.background || t.poster, BIG)} eager /></div><div class="shade" />
    <div class="about"><TitleArt t={t} /><Facts t={t} /><div class="acts"><Pill text={text} icon={can && vs.chosen && !problem ? "play_arrow" : needs ? "link" : null} strong={(can && !!vs.chosen) || !!needs} class="big" busy={going || (can && vs.busy)} onClick={main} /><Heart t={t} /><WatchedButton title={t} videoID={video} /></div>{at && half && <div class="left"><Bar value={Progress.fraction(at)} /><small>{Progress.caption(at)}</small></div>}
      {t.overview && <p class={more ? "" : "short"} onClick={() => setMore(!more)}>{t.overview}</p>}{problem && <p class="bad">{problem}</p>}
      {can && !vs.busy && <div ref={above}><h4>Versión</h4>{p.kept.perdido && p.kept.perdido === video && !vs.chosen && <p class="soft">El archivo de la otra vez ya no está. Elige otro.</p>}<div class="versions">{vs.list.map(v => <StreamRow key={v.url} version={v} active={v === vs.chosen} onClick={() => v === vs.chosen ? start(v) : vs.choose(v)} />)}
        <button type="button" class="version" onClick={vs.dig}><div><b>{digText(vs)[0]}</b><small>{digText(vs)[1]}</small></div>{vs.digging ? <Spinner size={20} /> : <Icon name="search" />}</button></div></div>}</div>
    {seasons.length > 0 && t.episodes.length > 0 && <section class="eps">{seasons.length > 1 ? <div class="chips edge">{seasons.map(n => <Pill key={n} text={n > 0 ? "Temporada " + n : "Especiales"} strong={n === season} aria-pressed={n === season} onClick={() => setSeason(n)} />)}</div> : <h2>Episodios</h2>}
      <Strip key={season} at={Math.max(0, list.findIndex(e => episode && e.id === episode.id))}>{list.map(e => { const s = app.library.progressFor(e.id), out = Episode.isOut(e), mine = episode && episode.id === e.id; return <button type="button" key={e.id} disabled={!out} class={"still ep " + (mine ? "mine" : "")} aria-label={`${Episode.code(e)}, ${e.name}`} onClick={() => { if (mine && vs.chosen) return start(vs.chosen); if (!mine) setEpisode(e); if (app.fileFor(e.id)) setGoing(true); else setChoosing(true); }}>
        <div class="art"><Photo url={sized(e.thumbnail || t.background, "w780")} /><i class="go"><Icon name="play_arrow" size={34} /></i>{s && s.position > 60 && <Bar value={Progress.fraction(s)} />}{going && mine && <div class="over"><Spinner /></div>}</div><small>Episodio {e.number}{out ? "" : ", próximamente"}</small><strong>{e.name}</strong>{e.overview && <p>{e.overview}</p>}</button>; })}</Strip></section>}
    <Faces name="Reparto" l={cast.slice(0, 24)} /><Faces name="Dirección" l={led} /></div>;
}
function Faces({ name, l }) { const p = usePage(); return l.length > 0 && <section><h2>{name}</h2><Strip class="cast">{l.map((x, i) => <button type="button" class="face" key={i} disabled={x.key === null} onClick={() => p.nav.push({ to: "actor", person: x })}><Portrait name={x.name} photo={x.photo} size={104} /><strong>{x.name}</strong>{x.role && <small>{x.role}</small>}</button>)}</Strip></section>; }
const FACES = ["#8C404D", "#593670", "#2B4578", "#2E6B66"];
export const Portrait = ({ name, photo, size }) => <div class="portrait" style={{ width: size, height: size, fontSize: size * 0.3, background: FACES[Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % 4] }}>{name.split(" ").slice(0, 2).map(w => w[0]).join("")}<Photo url={photo} /></div>;
const MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
function life(a) {
  const day = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ""); return m && m.slice(1).map(Number); }, n = new Date(), say = d => `${d[2]} de ${MONTHS[d[1] - 1]} de ${d[0]}`, b = day(a.born), d = day(a.died), e = d || [n.getFullYear(), n.getMonth() + 1, n.getDate()];
  const years = b && e[0] - b[0] - (e[1] < b[1] || (e[1] === b[1] && e[2] < b[2]) ? 1 : 0); return [b && (d ? `${say(b)} - ${say(d)} (${years} años)` : `${say(b)} (${years} años)`), a.place].filter(Boolean).join("  ·  ");
}
export function Actor({ person: x }) {
  const [a, set] = useKept("actor", null), [problem, setProblem] = useState(null), [round, again] = useState(0), [more, setMore] = useState(false);
  useWork(async on => { if (a) return; setProblem(null); try { const r = await Standard.artist(x.key); if (on()) set(r); } catch (e) { if (on()) setProblem(e.message); } }, [round]);
  return <><div class="actor"><Portrait name={x.name} photo={(a && a.photo) || x.photo} size={190} /><div><h1 class="page">{x.name}</h1>{a && <h4>{life(a)}</h4>}{a && a.bio && <p class={more ? "" : "short"} onClick={() => setMore(!more)}>{a.bio}</p>}{!a && !problem && <Spinner />}</div></div>{problem && <div class="edge"><Problem text={problem} retry={() => again(round + 1)} /></div>}
    {a && Addon.works(a).map(([n, l]) => <TitleRow key={n} name={n} l={l} />)}</>;
}

/** Lo que has visto, por día. */
export function History() {
  const p = usePage(), [l, set] = useKept("lista", null), [more, setMore] = useKept("mas", true), [problem, setProblem] = useState(null), [busy, setBusy] = useState(false);
  const load = async before => { setBusy(true); setProblem(null); try { const r = await app.history(before); set((before ? p.kept.lista : []).concat(r)); setMore(r.length === 100); } catch (e) { setProblem(e.message); } setBusy(false); };
  useEffect(() => { load(); }, []); const days = []; for (const w of l || []) { const d = new Date(w.started).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }); if (!days.length || days[days.length - 1][0] !== d) days.push([d, []]); days[days.length - 1][1].push(w); }
  useEffect(() => { if (app.direct) load(); }, [app.stremioState?.history]);
  const remove = async w => { try { if (app.direct) app.stremio.clearHistory(w.title); else await app.cloud.deleteHistory(app.profile.id, w.id); set(p.kept.lista.filter(x => x.id !== w.id)); } catch (e) { setProblem(e.message); } };
  const clear = () => p.nav.ask({ title: "¿Borrar todo el historial de este perfil?", text: "Seguir viendo y Mi lista no cambian.", items: [{ text: "Borrar todo", danger: true, go: async () => { try { if (app.direct) for (const w of app.stremioState?.history || []) app.stremio.clearHistory(w.title); else await app.cloud.deleteHistory(app.profile.id); set([]); } catch (e) { setProblem(e.message); } } }] });
  return <div class="pad narrow"><div class="top"><h1 class="page">Historial</h1>{l && l.length > 0 && <Pill text="Borrar todo" onClick={clear} />}</div>{problem && <Problem text={problem} retry={() => load()} />}{l && !l.length && !problem && <p class="soft">Lo que veas a partir de ahora aparece aquí con su fecha y hora.</p>}{!l && !problem && <Spinner />}
    {days.map(([d, items]) => <div class="day" key={d}><h3>{d}</h3>{items.map(w => <div class="seen" key={w.id}><button type="button" onClick={() => p.nav.push({ to: "ficha", title: w.title })}><div class="art"><Photo url={sized(w.title.poster, "w154")} /></div><div><strong>{w.title.name}</strong>{w.episode && <small>{Episode.code(w.episode)}, {w.episode.name}</small>}<small>{new Date(w.started).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}, {Math.max(1, Math.round(w.seconds / 60))} min{w.device && " en " + w.device}</small></div></button><Round icon="close" label="Borrar del historial" size={18} onClick={() => remove(w)} /></div>)}</div>)}
    {l && l.length > 0 && more && <div class="foot"><Pill text="Ver más" busy={busy} onClick={() => load(l[l.length - 1].started)} /></div>}</div>;
}
