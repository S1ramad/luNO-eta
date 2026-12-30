import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Avatar, Bar, CatalogRow, Facts, Heart, Icon, More, Photo, Pill, Poster, PosterStrip, Problem, Progress, Rows, Sheetful, Spinner, Strip, Tap, TitleArt, Used, app, likeItem, useKept, usePage, useWork } from "./kit.jsx";
import { Addon, Episode, Genres, NOTHING, Standard, Title, Version, categories, genreRows, lun, sized, unique, zip } from "./nucleo.js";
import { SPEECH } from "./pistas.js";
import { DOUBT, digText, versionsHook } from "./versiones.js";
import { Focus } from "./foco.js";
import { VERSION } from "./modelo.js";

const useActive = () => { const p = usePage(); return p.nav.top === p && !app.playing; };

/** Pasa sola cada 10 segundos. Las bolitas se seleccionan y con izquierda y derecha se pasa a mano. */
function Hero({ titles }) {
  const p = usePage(), [n, setN] = useKept("portada", 0), [full, setFull] = useKept("fichas", {}), play = useRef(null), active = useActive(), i = titles.length ? n % titles.length : 0, now = titles[i], [layers, setLayers] = useState([]);
  useWork(async on => { if (!now || !active) return; for (const t of [now, titles[(i + 1) % titles.length]]) if (!p.kept.fichas[t.id]) try { const f = await app.addon.details(t.kind, t.id); if (!on()) return; setFull({ ...p.kept.fichas, [t.id]: f }); } catch (e) { /* se queda con lo básico */ } }, [now && now.id, active]);
  useEffect(() => { if (titles.length < 2 || !active) return; const t = setTimeout(() => setN(i + 1), 10000); return () => clearTimeout(t); }, [i, titles.length, active]);
  useEffect(() => { if (!now) return; setLayers(l => l.filter(x => x.id !== now.id).slice(-1).concat({ id: now.id, url: sized(now.background || now.poster, "w1280") })); const t = setTimeout(() => setLayers(l => l.slice(-1)), 900); return () => clearTimeout(t); }, [now && now.id]);
  const t = now && (full[now.id] || now), turn = d => setN((i + d + titles.length) % titles.length), from = Math.min(Math.max(0, i - 4), Math.max(0, titles.length - 8));
  return <div class="hero" data-loading={now ? undefined : ""}>
    {layers.map(l => <div class="back" key={l.id}><Photo url={l.url} eager /></div>)}<div class="shade" />
    {t && <div class="about" key={t.id}><TitleArt t={t} /><Facts t={t} />{t.overview && <p>{t.overview}</p>}</div>}
    {t && <div class="g acts"><Pill el={play} text="Reproducir" icon="play_arrow" strong first onPick={() => p.nav.push({ to: "ficha", title: t, play: true })} /><Heart t={t} /><Pill text="Más información" onPick={() => p.nav.push({ to: "ficha", title: t })} /></div>}
    {titles.length > 1 && <div class="g dots"><Tap class="dotbar" label={`Recomendación ${i + 1} de ${titles.length}`} onPick={() => p.nav.push({ to: "ficha", title: t })} onWay={e => { if (e.detail === "left" || e.detail === "right") { e.preventDefault(); turn(e.detail === "left" ? -1 : 1); } else if (e.detail === "up") { e.preventDefault(); Focus.to(play.current); } }}>
      <Icon name="chevron_left" size={16} />{titles.slice(from, from + 8).map((x, k) => from + k === i ? <i class={"dot on " + (active ? "run" : "")} key={x.id}><b /></i> : <i class="dot" key={x.id} />)}<Icon name="chevron_right" size={16} /></Tap></div>}
  </div>;
}

function ContinueRow({ only }) {
  const p = usePage(), l = app.library.continueWatching.filter(only || (() => true)); if (!l.length) return null;
  const ask = x => p.nav.ask({ title: x.title.name, items: [{ text: "Quitar de Seguir viendo", icon: "close", first: true, go: () => app.forget(x.title) }, likeItem(x.title), { text: "Cancelar" }] });
  return <section><h2>Seguir viendo</h2><Strip id="seguir">{l.slice(0, 20).map(x => <div class="cell still" key={x.title.id}><Tap class="wide" label={"Seguir viendo " + x.title.name} onPick={() => p.nav.push({ to: "ficha", title: x.title, resume: true })} onLong={() => ask(x)}><Photo url={sized((x.episode && x.episode.thumbnail) || x.title.background, "w500")} /><Bar value={Progress.fraction(x)} /></Tap><strong>{x.title.name}</strong><small>{Progress.caption(x)}</small></div>)}</Strip></section>;
}
const TitleRow = ({ id, name, l, tastes }) => { const p = usePage(); return <section><h2>{name}</h2><PosterStrip id={id} titles={l} end={tastes && <More text="＋ Ajustar gustos" onPick={() => p.nav.push({ to: "gustos" })} />} /></section>; };

export function Home() {
  const p = usePage(), [heroes, setHeroes] = useKept("heroes", []), [problem, setProblem] = useState(null), [round, again] = useState(0), mine = app.forYou;
  useWork(async on => { if (heroes.length) return; setProblem(null); try { const l = await app.heroes(); if (on()) setHeroes(l); } catch (e) { if (on()) setProblem(e.message); } }, [app.addon, round]);
  useEffect(() => { if (!app.playing) app.loadForYou(); }, [app.library, app.playing, app.profile]);
  const used = useMemo(() => new Used(), []), rest = useMemo(() => { used.keep("parati", mine.mixed.slice(0, 24)); return homeRows(mine, used); }, [mine, app.moreSeries, app.library.liked.length]), rows = [["portada", problem && !heroes.length ? <div class="gone"><Problem text={problem} first retry={() => again(round + 1)} /></div> : <Hero titles={heroes} />, true], ["seguir", <ContinueRow />],
    ["parati", mine.mixed.length ? <TitleRow id="parati" name="Para ti" l={mine.mixed} tastes={!!app.profile} /> : app.forYouReady && app.profile ? <section class="invite"><h2>Para ti</h2><p>Escoge algunos títulos que te gusten y aquí aparecen recomendaciones para ti.</p><div class="g edge"><Pill text="Escoger lo que me gusta" icon="add" onPick={() => p.nav.push({ to: "gustos" })} /></div></section> : null]];
  for (const k of app.moreSeries ? ["series", "movie"] : ["movie", "series"]) rows.push(["top" + k, <CatalogRow name={k === "movie" ? "Top 10 películas en México hoy" : "Top 10 series en México hoy"} c={lun(k, "top")} ranked />]);
  return <Rows rows={rows.concat(rest)} />;
}
/** Una fila que sale de lo que ves y una general, y así. Las generales cambian de lugar cada día. */
function homeRows(mine, used) {
  const list = (n, c) => [c.id, <CatalogRow name={n} c={c} used={used} />], yours = [];
  for (const [id, l] of mine.because) { const seen = app.library.progress.find(x => x.title.id === id), like = app.library.liked.concat(app.tastes).find(t => t.id === id), n = seen ? "Porque viste " + seen.title.name : like ? "Porque te gusta " + like.name : null; if (n && l.length) yours.push(["por" + id, <TitleRow id={"por" + id} name={n} l={l} />]); }
  const some = yours.length ? 1 : 0; categories(mine.taste, app.day).slice(0, 10).forEach((r, i) => yours.splice(Math.min(i * 2 + some, yours.length), 0, list(r.name, r.catalog)));
  const pair = (m, s, w) => { const l = [list(m, lun("movie", w)), list(s, lun("series", w))]; return app.moreSeries ? l.reverse() : l; };
  const g = [["generos", <GenreRow />], ...pair("Novedades en películas", "Novedades en series", "nuevo"), ...pair("Películas aclamadas por la crítica", "Series aclamadas por la crítica", "crit"), list("Películas poco conocidas que valen la pena", lun("movie", "joyas"))];
  const turn = app.day % g.length; return zip(yours, g.slice(turn).concat(g.slice(0, turn)));
}
/** Igual que Inicio, pero solo con lo de aquí. */
export function Platform({ shelf: s }) {
  const [heroes, setHeroes] = useKept("heroes", []), [pool, setPool] = useKept("todo", []), [mine, setMine] = useKept("mio", NOTHING), [problem, setProblem] = useState(null), [round, again] = useState(0), code = s.isNewest ? null : s.code, used = useMemo(() => new Used(), []); useEffect(() => { app.learnPlatforms(); }, []);
  useWork(async on => { setProblem(null); try { const l = await app.titles(s.lists[s.lists.length - 1][1]); if (!on()) return; setHeroes(l.filter(t => t.background).slice(0, 10)); 
      const more = []; if (!code) for (const n of [40, 80]) try { more.push(...await app.addon.titles(s.lists[s.lists.length - 1][1], n)); } catch (e) { /* con lo que haya */ }
      const m = await app.titles(s.lists[0][1]); if (on()) setPool(unique(more.concat(m, l), t => t.id)); } catch (e) { if (on() && !heroes.length) setProblem(e.message); } }, [round]);
  useWork(async on => { if (code) { const f = await app.forYouOn(code); if (on()) { used.keep("parati", f.mixed.slice(0, 16)); setMine(f); } } }, [app.library.liked.length]);
  const rows = [["portada", problem ? <div class="gone"><Problem text={problem} first retry={() => again(round + 1)} /></div> : <Hero titles={heroes} />, true], ["seguir", <ContinueRow only={p => app.platforms(p.title).includes(s.code) || pool.some(t => t.id === p.title.id)} />]], add = (n, c, o) => rows.push([c.id, <CatalogRow name={n} c={c} {...o} />]);
  if (code) { rows.push(["parati", mine.mixed.length ? <TitleRow id="parati" name="Para ti" l={mine.mixed} /> : null]); add(`Top 10 películas en ${s.name} hoy`, lun("movie", "en", code), { ranked: true }); add(`Top 10 series en ${s.name} hoy`, lun("series", "en", code), { ranked: true }); }
  for (const [n, c] of s.lists) add(n, c);
  if (code) { const l = [["Novedades en películas", "movie", "nuevo"], ["Novedades en series", "series", "nuevo"], ["Películas aclamadas por la crítica", "movie", "crit"], ["Series aclamadas por la crítica", "series", "crit"]].map(([name, k, w]) => ({ name, catalog: lun(k, w, "todo", code) })); categories(app.forYou.taste, app.day, code).forEach((r, i) => l.splice(Math.min(i * 2, l.length), 0, r)); for (const r of l) add(r.name, r.catalog, { least: 5, used }); }
  // "Lo Más Nuevo" junta todas las plataformas: sus filas salen de lo que ya se bajó
  else for (const [n, l] of [["Películas", pool.filter(t => t.kind === "movie")], ["Series", pool.filter(t => t.kind === "series")], ["Mejor calificadas", pool.filter(t => t.rating >= 7.5 && t.rating < 10).sort((a, b) => b.rating - a.rating)]]) if (l.length >= 4) rows.push([n, <TitleRow id={n} name={n} l={l.slice(0, 30)} />]);
  return <Rows rows={rows} />;
}

// Géneros

const TONES = { accion: "FFB36B E2412E", comedia: "7DE8FF 7CD85A", drama: "D9CDB8 3E8FE0", terror: "FF8A7A 9E1230", scifi: "7FE3FF 4B5BEF", romance: "FFC2D6 E8507F", suspenso: "B9D3E6 2F7C8F", animacion: "FFE07A F07F2D", anime: "FF9DF0 6A35E8", fantasia: "8FF0E4 F08A4B", crimen: "F2C46D 8C3B2A", aventura: "B5EE8E 1F9A7A", familia: "FFD98A 4FB6E8",
  documentales: "CDE9C4 3C8C6B", coreanas: "FFB8C9 5B6FE6", mexicanas: "FFC46B D8366E", independiente: "A9C0FF D9705C", reality: "FFF08A E8478F", historia: "E9D2A6 9A6A35", guerra: "C9CFAE 5F6B3A", musica: "F3A6FF 3F63F0", western: "FFD08A B5532A" };
function GenreArt({ g, wide }) { const [a, b] = (TONES[g.id] || "C9D2E8 5A6A9A").split(" "), s = `linear-gradient(${wide ? "90deg" : "180deg"},#${a},#${b})`; useEffect(() => { app.loadArt(g); }, [g.id, app.day]); return <div class="duo" style={{ background: s }}><Photo url={sized((app.art[g.id] || {}).image, wide ? "w1280" : "w300")} class="gray" /><i style={{ background: s }} /></div>; }
const GenreCard = ({ g, first }) => { const p = usePage(); return <Tap class="genre" first={first} label={g.name} onPick={() => p.nav.push({ to: "genero", genre: g })}><GenreArt g={g} /><span>{g.name}</span></Tap>; };
const GenreRow = () => <section><h2>Buscar por género</h2><Strip id="generos">{Genres.map(g => <div class="cell" key={g.id}><GenreCard g={g} /></div>)}</Strip></section>;
export const AllGenres = () => <Sheetful cols={6} low cells={Genres.map((g, i) => <GenreCard key={g.id} g={g} first={!i} />)} />;
export const OneGenre = ({ genre: g }) => <Rows rows={[["titulo", <div class="banner"><GenreArt g={g} wide /><h1>{g.name}</h1></div>, true]].concat(genreRows(g).map((r, i) => [r.catalog.id, <CatalogRow name={r.name} c={r.catalog} ranked={r.ranked} />, i === 0]))} />;

/** Una lista completa que va pidiendo más conforme bajas. */
export function AllOf({ name, catalog: c }) {
  const p = usePage(), [l, set] = useKept("lista", []), [done, setDone] = useKept("fin", false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), lock = useRef(false);
  const load = async () => { if (lock.current || p.kept.fin) return; lock.current = true; setBusy(true); setProblem(null); const skip = p.kept.salto || 0;
    try { const r = skip ? await app.sourceOf(c).titles(c, skip) : await app.titles(c), have = new Set(p.kept.lista.map(t => t.id)), fresh = r.filter(t => !have.has(t.id)); p.kept.salto = skip + 40; set(p.kept.lista.concat(fresh)); if (!fresh.length) setDone(true); } catch (e) { setProblem(e.message); } lock.current = false; setBusy(false); };
  useEffect(() => { if (!l.length) load(); }, []);
  return <Sheetful cols={6} head={<h1 class="page">{name}</h1>} cells={l.map((t, i) => <Poster key={t.id} t={t} first={!i} onSeen={i > l.length - 13 ? load : undefined} />)} tail={<div>{busy && <div class="wait"><Spinner /></div>}{problem && <Problem text={problem} retry={load} />}{done && !l.length && <p class="soft">No hay nada en esta lista por ahora.</p>}</div>} />;
}
export const MyList = () => { const l = app.library.liked; return <Sheetful cols={6} low head={!l.length && <p class="soft">Aquí aparece todo lo que marques con el corazón.</p>} cells={l.map((t, i) => <Poster key={t.id} t={t} first={!i} />)} />; };

/** Al picar el campo se abre el teclado de la tele, que también tiene dictado. */
export function Search() {
  const p = usePage(), [text, setText] = useKept("texto", ""), [found, setFound] = useKept("hallado", null), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), field = useRef(null);
  useEffect(() => { const q = text.trim(); if (q.length < 2) { setFound(null); setBusy(false); p.kept.ultimo = null; return; } if (p.kept.ultimo === q) return; let on = true;
    const t = setTimeout(async () => { setBusy(true); setProblem(null); try { const r = await app.addon.find(q); if (!on) return; p.kept.ultimo = q; setFound(r); } catch (e) { if (on) setProblem(e.message); } if (on) setBusy(false); }, 450); return () => { on = false; clearTimeout(t); }; }, [text]);
  return <Sheetful cols={6} low head={<div class="finder"><div class="g"><Tap class="field" first label="Buscar películas y series" onPick={() => field.current.focus()}><Icon name="search" size={22} /><input ref={field} value={text} placeholder="Buscar por título, actor o director" onInput={e => setText(e.currentTarget.value)} /></Tap></div>
    {problem && <p class="bad">{problem}</p>}{busy ? <Spinner size={26} /> : found && !found.titles.length && !found.people.length ? <p class="soft">No encontré nada con “{text.trim()}”.</p> : !found && <h2>Géneros</h2>}</div>}
    cells={found ? found.titles.length > 0 && found.titles.map(t => <Poster key={t.kind + t.id} t={t} />) : Genres.map(g => <GenreCard key={g.id} g={g} />)}
    tail={found && found.people.length > 0 && <div class="persons"><Faces key={p.kept.ultimo} id={"personas " + p.kept.ultimo} name="Personas" l={found.people} /></div>} />;
}

export function Tastes() {
  const p = usePage(), [l, setL] = useKept("lista", []), [on, setOn] = useKept("escogidos", () => app.tastes.slice()), [problem, setProblem] = useState(null), [round, again] = useState(0);
  useWork(async live => { if (l.length) return; setProblem(null); try { const r = await Standard.wellKnown(); if (live()) setL(unique(app.tastes.concat(r), t => t.id)); } catch (e) { if (live()) setProblem(e.message); } }, [round]);
  const [text, setText] = useKept("texto", ""), [found, setFound] = useKept("hallado", null), [busy, setBusy] = useState(false), field = useRef(null);
  useEffect(() => { const q = text.trim(); if (q.length < 2) { setFound(null); setBusy(false); p.kept.ultimo = null; return; } if (p.kept.ultimo === q) return; let live = true;
    const t = setTimeout(async () => { setBusy(true); try { const r = await Standard.search(q); if (!live) return; p.kept.ultimo = q; setFound(r); } catch (e) { /* se queda lo que había */ } if (live) setBusy(false); }, 450); return () => { live = false; clearTimeout(t); }; }, [text]);
  const flip = t => { const now = p.kept.escogidos, has = now.some(x => x.id === t.id); if (has) setOn(now.filter(x => x.id !== t.id)); else if (now.length < 20) setOn(now.concat(t)); };
  return <Sheetful cols={7} head={<div class="tastes" data-loading={l.length || problem ? undefined : ""}><div><h1>¿Qué te gusta?</h1><p>Escoge hasta 20. Entre más escojas, mejor le atina.</p></div><div class="g"><Pill text={`Listo (${on.length})`} strong onPick={() => { app.saveTastes(p.kept.escogidos); p.nav.pop(); }} /></div><div class="finder"><div class="g"><Tap class="field" label="Buscar películas y series" onPick={() => field.current.focus()}><Icon name="search" size={22} /><input ref={field} value={text} placeholder="Buscar películas y series" onInput={e => setText(e.currentTarget.value)} /></Tap></div>{busy ? <Spinner size={26} /> : found && !found.length && <p class="soft">No encontré nada con “{text.trim()}”.</p>}</div></div>} tail={problem && <Problem text={problem} retry={() => again(round + 1)} />}
    cells={(found || l).map((t, i) => { const yes = on.some(x => x.id === t.id); return <Poster key={t.id} t={t} first={!i && !found} open={() => flip(t)} class={yes ? "chosen" : ""}>{yes && <i class="yes"><Icon name="favorite" size={34} /></i>}</Poster>; })} />;
}

export function Settings() {
  const p = usePage(), nav = p.nav, line = (name, value, go, first) => <div class="g"><Tap class="line" first={first} onPick={go}><b>{name}</b><span>{value}</span></Tap></div>, i = SPEECH.findIndex(s => s[0] === app.speech);
  const out = async () => { if (!await app.signOut(false)) nav.ask({ title: "Hay cambios sin subir", text: "No hay conexión con tu cuenta. Si sales ahora se pierde lo último que guardaste en esta TV.", items: [{ text: "Salir de todos modos", go: () => app.signOut(true) }, { text: "Cancelar", first: true }] }); };
  return <Rows rows={[["ajustes", <div class="settings">
    {app.profile && <div class="who"><Avatar p={app.profile} size={54} /><div><h3>{app.profile.name}</h3><p>{app.email}</p></div></div>}
    {line("Audio que se pone solo", SPEECH[Math.max(0, i)][1], () => app.prefer(SPEECH[(i + 1) % 3][0]), true)}
    {app.profile && line("Cambiar de perfil", "", () => app.switchProfile())}{app.profile && line("Lo que me gusta", app.tastes.length, () => nav.push({ to: "gustos" }))}
    {app.email !== null && line("Sincronizar ahora", app.syncProblem || "", () => app.sync())}
    {line("Addon", app.manifest && app.manifest.hasStreams ? `${app.manifest.name}, listo para reproducir` : "Solo catálogos: falta tu link", () => nav.ask({ title: "Tu link", text: "Pégalo una sola vez con tu misma cuenta en tu teléfono o en tu-luneta.example.com, en Ajustes. Llega solo a esta TV al abrir Luneta.", items: [{ text: "Entendido", first: true }] }))}
    {app.source === "own" && line("Quitar mi link", "", () => nav.ask({ title: "¿Quitar tu link?", text: "Se quita de tu cuenta y de todos tus aparatos. Se quedan los catálogos.", items: [{ text: "Quitar", go: () => app.disconnect() }, { text: "Cancelar", first: true }] }))}
    {app.email !== null ? line("Cerrar sesión", "", out) : line("Entrar con mi teléfono", "", () => app.leaveGuest())}<small>Luneta {VERSION}</small></div>, true]]} />;
}

// Ficha

/** Donde te quedaste; si terminaste ese episodio, el que sigue; si no has visto nada, el primero. */
function pickEpisode(t) {
  if (t.kind !== "series") return null; const s = Title.seasons(t), first = Title.inSeason(t, s.find(n => n > 0) || 0)[0] || null, last = app.library.progress.find(p => p.title.id === t.id); if (!last || !last.episode) return first;
  if (!Progress.finished(last)) return last.episode; const n = Title.after(t, last.episode); return n && Episode.isOut(n) ? n : last.episode;
}
const useVersions = versionsHook({ app, usePage, useKept, useWork });
/** play: lleva a las versiones en cuanto llegan. Nada se reproduce hasta que se escoge. resume: sigue con el mismo archivo de la otra vez. */
export function Detail({ title: preview, play, resume }) {
  const p = usePage(), active = useActive(), [full, setFull] = useKept("ficha", null), [episode, setEpisode] = useKept("episodio", null), [season, setSeason] = useKept("temporada", 1), [people, setPeople] = useKept("reparto", []), [led, setLed] = useKept("dirige", []);
  const [problem, setProblem] = useState(null), [round, again] = useState(0), [going, setGoing] = useKept("sigue", !!resume), [choosing, setChoosing] = useKept("escoge", !!play), above = useRef(null), t = full || preview, video = !full ? null : t.kind === "movie" ? full.id : episode && episode.id, streams = app.manifest && app.manifest.hasStreams, vs = useVersions(t.kind, video, !!streams);
  const start = v => { setGoing(false); setChoosing(false); p.kept.regreso = true; app.put({ playing: { title: p.kept.ficha || t, episode: p.kept.episodio, version: v, videoID: p.kept.episodio ? p.kept.episodio.id : t.id } }); };
  useWork(async on => { if (full) return; setProblem(null); try { const f = await app.addon.details(preview.kind, preview.id); if (!on()) return; const e = pickEpisode(f); setEpisode(e); if (e) setSeason(e.season); setFull(f); } catch (e) { if (on()) setProblem(e.message); } }, [round]);
  useEffect(() => { if (active && p.kept.regreso && p.kept.ficha) { p.kept.regreso = false; if (app.choosing) { app.choosing = null; setChoosing(true); return; } const e = pickEpisode(p.kept.ficha); if (e && (!episode || e.id !== episode.id)) { setEpisode(e); setSeason(e.season); } } }, [active]);
  useWork(async on => { if (full && !people.length) try { const l = await Standard.people(full.kind, full.id); if (on()) { setPeople(l.cast); setLed(l.directors); } } catch (e) { /* queda el reparto de la ficha */ } }, [full && full.id]);
  // Seguir viendo: arranca solo con el mismo archivo. Si no sale en la búsqueda rápida se busca en la larga; si ya no está o no se sabe cuál era, se escoge
  useEffect(() => { if (!going || !active || !video || !streams) return; if (vs.mine) start(vs.mine); else if (vs.file && (vs.busy || vs.digging)) return; else if (vs.file && !vs.dug) vs.dig(); else { p.kept.perdido = vs.file ? video : null; setGoing(false); setChoosing(true); } }, [going, active, video, streams, vs.busy, vs.mine, vs.digging, vs.dug]);
  // Escoger: el control se va a la sección de versiones, sin tapar nada
  const show = () => { const e = above.current && above.current.querySelector(".versions .tap"); if (e) { setChoosing(false); Focus.to(e); } };
  useEffect(() => { if (choosing && active && full && streams && !vs.busy) show(); }, [choosing, active, full, streams, vs.busy]);
  const had = useRef(0); useEffect(() => { if (had.current && vs.list.length > had.current) show(); had.current = vs.busy ? 0 : vs.list.length; }, [vs.list, vs.busy]);
  const at = video && app.library.progressFor(video), half = at && !Progress.finished(at) && at.position > 61, seasons = Title.seasons(t), cast = people.length ? people : t.cast.map(name => ({ key: null, name })), can = !!(full && streams);
  const text = problem ? "Intentar de nuevo" : can ? vs.chosen ? `${half ? "Seguir" : "Ver"} ${episode ? Episode.code(episode) + " " : ""}en ${vs.chosen.name}` : vs.busy ? "Buscando versiones…" : vs.list.length ? "Elige una versión" : vs.none || "No hay versiones por ahora" : app.manifest && !streams ? "Falta tu link: entra con tu teléfono" : app.manifestError ? "No hay conexión con tu addon" : "Cargando…";
  const main = () => { if (problem) again(round + 1); else if (can) { if (vs.chosen) start(vs.chosen); else if (vs.list.length) show(); else if (!vs.busy) vs.again(); } else if (!app.manifest) app.loadManifest(); };
  const list = Title.inSeason(t, season), rows = [["arriba", <div class={"detail " + (can && !vs.busy ? "more" : "")} ref={above}><div class="back"><Photo url={sized(t.background || t.poster, "w1280")} eager /></div><div class="shade" />
    <div class="about"><TitleArt t={t} /><Facts t={t} />{t.overview && <p>{t.overview}</p>}{problem ? <p class="bad">{problem}</p> : p.kept.perdido && p.kept.perdido === video && !vs.busy && !vs.chosen && <p class="bad">El archivo de la otra vez ya no está. Elige otro.</p>}<div class="g acts"><Pill text={text} icon={can && vs.chosen && !problem && "play_arrow"} strong={can && !!vs.chosen} first onPick={main} /><Heart t={t} />{(going || (can && vs.busy)) && <Spinner size={26} />}</div></div>
    {can && !vs.busy && <Strip id={"v" + video} gap={10} class="versions">{vs.list.map(v => <div class="cell" key={v.url}><Tap class={"version " + (v === vs.chosen ? "chosen" : "")} label={v.name} onPick={() => { if (v === vs.chosen) start(v); else { vs.choose(v); setTimeout(() => { const e = above.current && above.current.querySelector(".acts .tap"); if (e) Focus.to(e); }, 60); } }}><div><b>{v.name}</b>{v.doubt ? <small class="bad">{DOUBT}</small> : Version.size(v) && <small>{Version.size(v)}</small>}</div>{v === vs.chosen && <Icon name="check_circle" size={17} />}</Tap></div>)}
      <div class="cell" key="mas"><Tap class="version" label="Buscar más opciones" onPick={vs.dig}><div><b>{digText(vs)[0]}</b><small>{digText(vs)[1]}</small></div>{vs.digging ? <Spinner size={16} /> : <Icon name="search" size={17} />}</Tap></div></Strip>}</div>, true]];
  if (seasons.length > 1) rows.push(["temporadas", <Strip id="temporadas" gap={10} class="seasons" at={seasons.indexOf(season)}>{seasons.map(n => <div class="cell" key={n}><Pill text={n > 0 ? "Temporada " + n : "Especiales"} chosen={n === season} onPick={() => setSeason(n)} /></div>)}</Strip>]);
  if (t.episodes.length) rows.push(["episodios", <section><Strip key={season} id={"t" + season} gap={16} at={Math.max(0, list.findIndex(e => episode && e.id === episode.id))}>{list.map(e => { const s = app.library.progressFor(e.id), out = Episode.isOut(e), mine = episode && episode.id === e.id;
    return <div class={"cell still " + (out ? "" : "later")} key={e.id}><Tap class="wide" label={`${Episode.code(e)}, ${e.name}`} onPick={() => { if (!out) return; if (mine && vs.chosen) return start(vs.chosen); if (!mine) setEpisode(e); if (app.fileFor(e.id)) setGoing(true); else setChoosing(true); }}><Photo url={sized(e.thumbnail || t.background, "w500")} />{s && s.position > 60 && <Bar value={Progress.fraction(s)} />}{going && mine && <div class="over"><Spinner /></div>}</Tap><small>Episodio {e.number}{out ? "" : ", próximamente"}</small><strong>{e.name}</strong>{e.overview && <p>{e.overview}</p>}</div>; })}</Strip></section>]);
  if (cast.length) rows.push(["reparto", <Faces id="reparto" name="Reparto" l={cast.slice(0, 24)} />]); if (led.length) rows.push(["dirige", <Faces id="dirige" name="Dirección" l={led} />]);
  return <Rows rows={rows} />;
}
function Faces({ id, name, l }) { const p = usePage(); return <section><h2>{name}</h2><Strip id={id} gap={12} class="cast">{l.map((x, i) => <div class="cell" key={i}><Tap class="face" label={x.name} onPick={() => { if (x.key !== null) p.nav.push({ to: "actor", person: x }); }}><Portrait name={x.name} photo={x.photo} size={88} /></Tap><strong>{x.name}</strong>{x.role && <small>{x.role}</small>}</div>)}</Strip></section>; }
const FACES = ["#8C404D", "#593670", "#2B4578", "#2E6B66"];
const Portrait = ({ name, photo, size }) => <div class="portrait" style={{ width: size * 2 + "px", height: size * 2 + "px", fontSize: size * 0.6 + "px", background: FACES[Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % 4] }}>{name.split(" ").slice(0, 2).map(w => w[0]).join("")}<Photo url={photo} /></div>;

const MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
function life(a) {
  const day = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ""); return m && m.slice(1).map(Number); }, n = new Date(), say = d => `${d[2]} de ${MONTHS[d[1] - 1]} de ${d[0]}`, b = day(a.born), d = day(a.died), e = d || [n.getFullYear(), n.getMonth() + 1, n.getDate()];
  const years = b && e[0] - b[0] - (e[1] < b[1] || (e[1] === b[1] && e[2] < b[2]) ? 1 : 0); return [b && (d ? `${say(b)} - ${say(d)} (${years} años)` : `${say(b)} (${years} años)`), a.place].filter(Boolean).join("  ·  ");
}
export function Actor({ person: x }) {
  const [a, set] = useKept("actor", null), [problem, setProblem] = useState(null), [round, again] = useState(0);
  useWork(async on => { if (a) return; setProblem(null); try { const r = await Standard.artist(x.key); if (on()) set(r); } catch (e) { if (on()) setProblem(e.message); } }, [round]);
  const works = a ? Addon.works(a) : [], rows = [["quien", <div><div class="actor"><Portrait name={x.name} photo={(a && a.photo) || x.photo} size={160} /><div><h1>{x.name}</h1>{a && <h4>{life(a)}</h4>}{a && a.bio && <p>{a.bio}</p>}{!a && !problem && <Spinner />}</div></div>{problem && <Problem text={problem} first retry={() => again(round + 1)} />}
    {works[0] && <section><h2>{works[0][0]}</h2><PosterStrip id="p" titles={works[0][1]} /></section>}</div>, true]];
  for (const [n, l] of works.slice(1)) rows.push([n, <section><h2>{n}</h2><PosterStrip id={n} titles={l} /></section>]); return <Rows rows={rows} />;
}
