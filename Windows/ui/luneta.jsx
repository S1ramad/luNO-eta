import { render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Avatar, Field, Icon, PageContext, Pill, Problem, Round, ShelfMark, Spinner, app, useWork } from "./kit.jsx";
import { Actor, AllGenres, AllOf, Catalogs, Detail, History, Home, MyList, OneGenre, Platform, Search, Tastes } from "./paginas.jsx";
import { Profiles, Settings, LinkForm } from "./cuenta.jsx";
import { Entry } from "./entrada.jsx";
import { UpdateNotice } from "./actualizaciones.jsx";
import { Modal } from "./kit.jsx";
import { PlayerScreen } from "./reproductor.jsx";
import { Host } from "./puente.js";

const TABS = [["inicio", "Inicio", "home"], ["generos", "Géneros", "theater_comedy"]], MINE = [["lista", "Mi lista", "favorite"], ["historial", "Historial", "history"]];
const SCREENS = { inicio: Home, buscar: Search, generos: AllGenres, catalogos: Catalogs, lista: MyList, historial: History, plataforma: Platform, ficha: Detail, actor: Actor, genero: OneGenre, todo: AllOf, gustos: Tastes };

class Nav {
  constructor() { this.count = 0; this.sheet = null; this.pop_ = null; this.ventana = null; this.query = ""; this.stack = [this.page({ to: "inicio" })]; }
  page(route) { return { route, nav: this, id: ++this.count, kept: {} }; }
  get top() { return this.stack[this.stack.length - 1]; }
  push(route) { this.stack = this.stack.concat(this.page(route)); if (this.stack.length > 12) this.stack.splice(1, 1); app.put({}); }
  pop() { if (this.stack.length > 1) { this.stack = this.stack.slice(0, -1); app.put({}); } }
  /** Picar una sección siempre lleva a su pantalla principal. */
  go(route) { if (route.to !== "buscar") this.query = ""; this.stack = [this.page(route)]; app.put({}); }
  search(q) { this.query = q; const r = this.stack[0].route; if (q && r.to !== "buscar") { this.before = r; this.stack = [this.page({ to: "buscar" })]; } else if (!q && r.to === "buscar") this.stack = [this.page(this.before || { to: "inicio" })]; else if (q && this.stack.length > 1) this.stack = this.stack.slice(0, 1); app.put({}); }
  ask(sheet) { this.sheet = sheet; app.put({}); }
  menu(m) { this.pop_ = m; app.put({}); }
  open(w) { this.ventana = w; app.put({}); }
}
function Page({ p, shown }) { const S = SCREENS[p.route.to], { to, ...rest } = p.route; return <PageContext.Provider value={p}><main class={"page " + (shown ? "" : "away")} data-page={to}><S {...rest} {...(to === "buscar" ? { query: p.nav.query } : {})} /></main></PageContext.Provider>; }

function Side({ nav }) {
  const r = nav.stack[0].route, p = app.profile, shelves = (app.manifest && app.manifest.shelves) || [], field = useRef(null);
  useEffect(() => { const f = e => { if ((e.ctrlKey || e.metaKey) && "fk".includes(e.key.toLowerCase()) && !app.playing) { e.preventDefault(); field.current.focus(); field.current.select(); } }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);
  const item = (key, name, icon, on, go) => <button type="button" key={key} class={"item " + (on ? "on" : "")} aria-current={on ? "page" : undefined} onClick={go}>{icon}<span>{name}</span></button>, tab = t => item(t[0], t[1], <Icon name={t[2]} />, r.to === t[0], () => nav.go({ to: t[0] }));
  return <nav class="side"><div class="brand"><img src="luna.png" alt="" /><b>luNO-eta</b></div><Field icon="search" el={field} placeholder="Título, actor o director" aria-label="Buscar películas y series" value={nav.query} set={q => nav.search(q)} onKeyDown={e => { if (e.key === "Escape") { nav.search(""); e.currentTarget.blur(); } }} class="find" />
    <div class="items">{TABS.map(tab)}<h6>Catálogos</h6>{item("catalogos", "Todos", <Icon name="grid_view" />, r.to === "catalogos", () => nav.go({ to: "catalogos" }))}<h6>Plataformas</h6>{shelves.map(s => item(s.name, s.name, <ShelfMark name={s.name} />, r.to === "plataforma" && r.shelf.name === s.name, () => nav.go({ to: "plataforma", shelf: s })))}<h6>Tu biblioteca</h6>{MINE.filter(t => t[0] !== "historial" || app.profile).map(tab)}</div>
    <button type="button" class="me" onClick={() => nav.open("ajustes")} title="Ajustes">{p ? <Avatar p={p} size={34} /> : <Icon name="account_circle" size={34} />}<span>{p ? p.name : "Ajustes"}</span><Icon name="settings" /></button></nav>;
}
function Shell({ nav, hidden }) {
  useEffect(() => { app.loadManifest(); }, [app.addon]);
  useEffect(() => { // atrás con el teclado y con el botón del mouse
    const k = e => { if (app.playing || nav.sheet || nav.ventana) return; const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName); if ((e.altKey && e.key === "ArrowLeft") || e.key === "BrowserBack" || (!typing && (e.key === "Escape" || e.key === "Backspace"))) { e.preventDefault(); nav.pop(); } }, m = e => { if (e.button === 3 && !app.playing) { e.preventDefault(); nav.pop(); } };
    window.addEventListener("keydown", k); window.addEventListener("mouseup", m); return () => { window.removeEventListener("keydown", k); window.removeEventListener("mouseup", m); };
  }, [nav]);
  return <div class={"shell " + (hidden ? "away" : "")} inert={hidden}><Side nav={nav} /><div class={"stage " + (nav.stack.length > 1 ? "deep" : "")}>{nav.stack.map(p => <Page key={p.id} p={p} shown={p === nav.top} />)}{nav.stack.length > 1 && <Round class="glass goback" icon="arrow_back" label="Regresar" onClick={() => nav.pop()} />}</div>
    {nav.ventana === "ajustes" && <Settings nav={nav} close={() => nav.open(null)} />}{nav.ventana === "link" && <Modal title="Link para ver" close={() => nav.open(null)}><p class="soft">El addon que trae luNO-eta muestra catálogos y fichas. Para reproducir, pega tu link personal. Se guarda cifrado en esta computadora.</p><LinkForm button="Agregar" done={() => nav.open(null)} /></Modal>}
    {nav.sheet && <Sheet nav={nav} s={nav.sheet} />}{nav.pop_ && <Menu nav={nav} m={nav.pop_} />}{app.notice && <div class="toast" role="status"><span>{app.notice}</span><Round icon="close" label="Cerrar aviso" size={16} onClick={() => app.put({ notice: null })} /></div>}</div>;
}
function Sheet({ nav, s }) { const close = () => nav.ask(null); return <Modal title={s.title} close={close}>{s.text && <p class="soft">{s.text}</p>}<div class="answers"><Pill text="Cancelar" onClick={close} />{s.items.map(i => <Pill key={i.text} text={i.text} danger={i.danger} strong={!i.danger} onClick={() => { close(); if (i.go) i.go(); }} />)}</div></Modal>; }
function Menu({ nav, m }) {
  const r = useRef(null), close = () => nav.menu(null), [at, set] = useState([m.x, m.y]);
  useLayoutEffect(() => { const b = r.current.getBoundingClientRect(); set([Math.min(m.x, innerWidth - b.width - 8), Math.min(m.y, innerHeight - b.height - 8)]); r.current.querySelector("button").focus(); const k = e => { const l = Array.from(r.current.querySelectorAll("button")), i = l.indexOf(document.activeElement); if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length].focus(); } }; window.addEventListener("keydown", k, true); window.addEventListener("blur", close); return () => { window.removeEventListener("keydown", k, true); window.removeEventListener("blur", close); }; }, [m]);
  return <div class="cover" onMouseDown={close} onContextMenu={e => { e.preventDefault(); close(); }} onWheel={close}><div class="menu" ref={r} style={{ left: at[0], top: at[1] }} onMouseDown={e => e.stopPropagation()}>{m.items.map(i => <button type="button" key={i.text} onClick={() => { close(); i.go(); }}><Icon name={i.icon} size={18} />{i.text}</button>)}</div></div>;
}

let nav = null, owner = null;
function Root() {
  const [, tick] = useState(0); useEffect(() => app.watch(() => tick(n => n + 1)), []); const s = app.stage, who = s + (app.profile ? app.profile.id : "") + app.day; if (owner !== who) { owner = who; nav = new Nav(); } const r = app.playing;
  useLayoutEffect(() => { document.documentElement.classList.toggle("watching", !!r); }, [!!r]);
  return <>{s === "entrar" ? <Entry /> : s === "perfiles" ? <Profiles /> : <><Shell key={who} nav={nav} hidden={!!r} />{r && <PlayerScreen key={r.videoID + r.version.url} request={r} />}</>}<UpdateNotice /></>;
}

render(<Root />, document.getElementById("luneta")); app.sync(); Host.tell("lista");
document.addEventListener("visibilitychange", () => { if (document.hidden) { if (app.saving) app.keepLibrary(true); } else app.newDay(); app.sync(); });
window.addEventListener("focus", () => { app.newDay(); if (!app.syncing && Date.now() - (app.lastSync || 0) > 60000) app.sync(); });
// Al cerrar el programa se guarda en qué minuto vas y se sube, si da tiempo
setTimeout(() => { const e = document.getElementById("entrada"); if (e) e.remove(); }, 3400);
Host.on("cerrando", async () => { app.put({ playing: null }); await new Promise(r => setTimeout(r, 60)); if (app.saving) app.keepLibrary(true); try { await app.sync(); } catch (e) { /* se sube la próxima vez */ } Host.tell("cerrado"); });
window.addEventListener("contextmenu", e => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); });
if (window.PRUEBA) window.APP = app;
