// luNO-eta en el navegador. Las pantallas son las de Windows; aquí cambia el menú, la entrada y todo lo que es para el dedo.
import { Links } from "./mkv.js";
import { render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Avatar, Field, Icon, Modal, PageContext, Password, Pill, Round, ShelfMark, app, useTask } from "../../Windows/ui/kit.jsx";
import { Actor, AllGenres, AllOf, Catalogs, Detail, History, Home, MyList, OneGenre, Platform, Search, Tastes } from "../../Windows/ui/paginas.jsx";
import { LinkForm, Profiles, Settings } from "../../Windows/ui/cuenta.jsx";
import { Entry } from "../../Windows/ui/entrada.jsx";
import { PlayerScreen } from "../../Windows/ui/reproductor.jsx";
import { Addon, Standard } from "../../WebCore/src/nucleo.js";
import { ALONE, APPLE, Store, TOUCH } from "./puente.js";
import { EYE, Scanner } from "./qr.jsx";
import "./motor.js";
import "./carro.js";

// A la página el addon le manda solo archivos que un navegador puede leer
const get = Addon.prototype.get; Addon.prototype.get = function (path) {
  if (!path.startsWith("/stream/") || Standard.configure) return get.call(this, path);
  Links.base = this.base; return get.call(this, path + "&web=1");
};

const SCREENS = { inicio: Home, buscar: Search, generos: AllGenres, catalogos: Catalogs, lista: MyList, historial: History, plataforma: Platform, ficha: Detail, actor: Actor, genero: OneGenre, todo: AllOf, gustos: Tastes };
const TABS = [["inicio", "Inicio", "home"], ["catalogos", "Catálogos", "grid_view"], ["lista", "Mi lista", "favorite"], ["buscar", "Buscar", "search"]];

class Nav {
  constructor() { this.count = 0; this.sheet = null; this.pop_ = null; this.ventana = null; this.query = ""; this.stack = [this.page({ to: "inicio" })]; }
  page(route) { return { route, nav: this, id: ++this.count, kept: {} }; }
  get top() { return this.stack[this.stack.length - 1]; }
  push(route) { this.stack = this.stack.concat(this.page(route)); if (this.stack.length > 12) this.stack.splice(1, 1); app.put({}); }
  pop() { if (this.stack.length > 1) { this.stack = this.stack.slice(0, -1); app.put({}); return true; } return false; }
  back() { if (!this.pop() && this.stack[0].route.to !== "inicio") this.go({ to: "inicio" }); }
  go(route) { if (route.to !== "buscar") this.query = ""; this.stack = [this.page(route)]; app.put({}); }
  search(q) { this.query = q; if (this.stack[0].route.to !== "buscar") this.stack = [this.page({ to: "buscar" })]; else if (this.stack.length > 1) this.stack = this.stack.slice(0, 1); app.put({}); }
  ask(sheet) { this.sheet = sheet; app.put({}); } menu(m) { this.pop_ = m; app.put({}); } open(w) { this.ventana = w; app.put({}); }
}
function Page({ p, shown }) { const S = SCREENS[p.route.to], { to, ...rest } = p.route; return <PageContext.Provider value={p}><main class={"page " + (shown ? "" : "away")} data-page={to}>{to === "buscar" && <Finder nav={p.nav} />}{to === "inicio" && EYE && TOUCH && app.email !== null && <Round class="scan" icon="qr_code_scanner" size={26} label="Escanear QR para entrar en otro aparato" onClick={() => p.nav.open("qr")} />}<S {...rest} {...(to === "buscar" ? { query: p.nav.query } : {})} /></main></PageContext.Provider>; }
const Finder = ({ nav }) => <form class="finder" onSubmit={e => { e.preventDefault(); document.activeElement.blur(); }}><Field icon="search" type="search" enterkeyhint="search" placeholder="Título, actor o director" aria-label="Buscar películas y series" autocapitalize="none" value={nav.query} set={q => nav.search(q)} />{nav.query && <Round icon="close" label="Borrar" size={18} onClick={() => nav.search("")} />}</form>;

/** Teléfono: menú abajo. Tablet, computadora y pantalla del carro: a un lado. */
function Menu_({ nav }) {
  const r = nav.stack[0].route, p = app.profile, shelves = (app.manifest && app.manifest.shelves) || [], on = t => t === r.to || (t === "catalogos" && r.to === "plataforma");
  const item = (key, name, icon, yes, go) => <button type="button" key={key} class={"item " + (yes ? "on" : "")} aria-current={yes ? "page" : undefined} aria-label={name} onClick={go}>{icon}<span>{name}</span></button>;
  const me = e => { const b = e.currentTarget.getBoundingClientRect(); nav.menu({ x: b.left, y: b.top, items: [{ text: "Ajustes", icon: "settings", go: () => nav.open("ajustes") }, ...(p ? [{ text: "Historial", icon: "history", go: () => nav.go({ to: "historial" }) }, { text: "Cambiar de perfil", icon: "account_circle", go: () => app.switchProfile() }] : [])] }); };
  return <nav class="side"><div class="brand"><img src="luna.png" alt="" /><b>luNO-eta</b></div>
    <div class="items"><div class="tabs">{TABS.map(t => item(t[0], t[1], <Icon name={t[2]} size={24} />, on(t[0]), () => { if (t[0] === "buscar") nav.query = ""; nav.go({ to: t[0] }); }))}</div><div class="shelves"><h6>Plataformas</h6>{shelves.map(s => item(s.name, s.name, <ShelfMark name={s.name} />, r.to === "plataforma" && r.shelf.name === s.name, () => nav.go({ to: "plataforma", shelf: s })))}</div></div>
    <button type="button" class="me" onClick={me} aria-label="Tu perfil y ajustes">{p ? <Avatar p={p} size={36} /> : <Icon name="account_circle" size={36} />}<span>{p ? p.name : "Ajustes"}</span></button></nav>;
}
function Shell({ nav, hidden }) {
  useEffect(() => { app.loadManifest(); }, [app.addon]); useBack(nav, hidden);
  const root = nav.stack.length === 1;
  return <div class={"shell " + (hidden ? "away" : "") + (root ? " root" : "")} inert={hidden}><Menu_ nav={nav} /><div class={"stage " + (root ? "" : "deep")}>{nav.stack.map(p => <Page key={p.id} p={p} shown={p === nav.top} />)}{!root && <Round class="glass goback" icon="arrow_back" label="Regresar" onClick={() => nav.pop()} />}</div>
    {nav.ventana === "ajustes" && <Settings nav={nav} close={() => nav.open(null)} scan={EYE ? () => nav.open("qr") : null} />}{nav.ventana === "qr" && <Scanner close={() => nav.open(null)} />}{nav.ventana === "link" && <Modal title="Link para ver" close={() => nav.open(null)}><p class="soft">El addon que trae luNO-eta muestra catálogos y fichas. Para reproducir, pega tu link personal. Se queda en este navegador.</p><LinkForm button="Agregar" done={() => nav.open(null)} /></Modal>}
    {nav.sheet && <Sheet nav={nav} s={nav.sheet} />}{nav.pop_ && <Pop nav={nav} m={nav.pop_} />}{app.notice ? <div class="toast" role="status"><span>{app.notice}</span><Round icon="close" label="Cerrar aviso" size={18} onClick={() => app.put({ notice: null })} /></div> : root && nav.stack[0].route.to === "inicio" && !nav.ventana && !nav.pop_ && !nav.sheet && <Install />}</div>;
}
/** El botón o el gesto de atrás del navegador cierra lo de encima; en Catálogos, Mi lista o Buscar regresa a Inicio. Nunca se sale de luNO-eta antes. */
function useBack(nav, hidden) {
  useEffect(() => {
    const deep = () => !!app.playing || !!nav.pop_ || !!nav.sheet || !!nav.ventana || nav.stack.length > 1 || nav.stack[0].route.to !== "inicio"; if (!history.state) history.replaceState({ l: 0 }, "");
    const back = () => { if (app.playing) app.put({ playing: null }); else if (nav.pop_) nav.menu(null); else if (nav.sheet) nav.ask(null); else if (nav.ventana) nav.open(null); else nav.back(); arm(); };
    const arm = () => { if (deep() && history.state.l === 0) history.pushState({ l: 1 }, ""); }; window.addEventListener("popstate", back); const off = app.watch(arm); arm(); return () => { window.removeEventListener("popstate", back); if (typeof off === "function") off(); };
  }, [nav]);
  useEffect(() => { const k = e => { if (app.playing || nav.sheet || nav.ventana || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); nav.back(); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [nav]);
}
function Install() {
  const [gone, set] = useState(() => !!Store.get("agregada")); if (ALONE || !APPLE || gone || matchMedia("(min-width: 701px) and (max-height: 620px)").matches) return null; const close = () => { Store.set("agregada", "1"); set(true); };
  return <div class="toast install" role="status"><span><b>Tenla como app.</b> Pica Compartir y luego "Agregar a inicio".</span><Round icon="close" label="Cerrar" size={18} onClick={close} /></div>;
}
function Sheet({ nav, s }) { const close = () => nav.ask(null); return <Modal title={s.title} close={close}>{s.text && <p class="soft">{s.text}</p>}<div class="answers"><Pill text="Cancelar" onClick={close} />{s.items.map(i => <Pill key={i.text} text={i.text} danger={i.danger} strong={!i.danger} onClick={() => { close(); if (i.go) i.go(); }} />)}</div></Modal>; }
function Pop({ nav, m }) {
  const r = useRef(null), close = () => nav.menu(null), [at, set] = useState(null);
  useLayoutEffect(() => { const b = r.current.getBoundingClientRect(); set([Math.max(12, Math.min(m.x, innerWidth - b.width - 12)), Math.max(12, Math.min(m.y, innerHeight - b.height - 24))]); }, [m]);
  return <div class="cover" onClick={close} onContextMenu={e => { e.preventDefault(); close(); }}><div class="menu" ref={r} style={at ? { left: at[0], top: at[1] } : { visibility: "hidden" }} onClick={e => e.stopPropagation()}>{m.items.map(i => <button type="button" key={i.text} onClick={() => { close(); i.go(); }}><Icon name={i.icon} size={20} />{i.text}</button>)}</div></div>;
}

/** Entrar. Crear la cuenta y recuperar la contraseña están en /cuenta, que también abre el link del correo. */
function SignIn() {
  const [mail, setMail] = useState(""), [pass, setPass] = useState(""), job = useTask(), w = app.waiting;
  if (w) return <div class="enter"><div class="card"><img class="moon" src="luna.png" alt="" /><h1>Revisa tu correo</h1><p>Falta confirmar tu cuenta. Te mandamos un link a <b>{w.email}</b>; ábrelo y regresa aquí.</p><Pill text="Ya lo abrí" strong wide class="big" onClick={() => app.wait(null)} /></div></div>;
  return <div class="enter"><div class="card"><img class="moon" src="luna.png" alt="" /><h1>luNO-eta</h1><form onSubmit={e => { e.preventDefault(); document.activeElement.blur(); if (mail && pass) job.run(() => app.signIn(mail, pass)); }}><Field type="email" name="email" placeholder="Tu correo" aria-label="Tu correo" autocomplete="username" inputmode="email" autocapitalize="none" value={mail} set={setMail} /><Password value={pass} set={setPass} autocomplete="current-password" name="password" autocapitalize="none" />{(job.error || app.notice) && <p class="bad">{job.error || app.notice}</p>}<Pill type="submit" text="Iniciar sesión" strong wide class="big" busy={job.busy} /></form>
    <a class="pill wide big" href="/cuenta">Crear cuenta</a><a class="plain" href="/cuenta#olvide">Olvidé mi contraseña</a></div></div>;
}

let nav = null, owner = null;
function Root() {
  const [, tick] = useState(0); useEffect(() => app.watch(() => tick(n => n + 1)), []); const s = app.stage, who = s + (app.profile ? app.profile.id : "") + app.day; if (owner !== who) { owner = who; nav = new Nav(); } const r = app.playing;
  useLayoutEffect(() => { document.documentElement.classList.toggle("watching", !!r); }, [!!r]);
  return s === "entrar" ? <Entry /> : s === "perfiles" ? <Profiles /> : <><Shell key={who} nav={nav} hidden={!!r} />{r && <PlayerScreen key={r.videoID + r.version.url} request={r} />}</>;
}

document.documentElement.classList.toggle("dedo", TOUCH); document.documentElement.classList.toggle("sola", ALONE);
render(<Root />, document.getElementById("luneta")); app.sync();
document.addEventListener("visibilitychange", () => { if (document.hidden) { if (app.saving) app.keepLibrary(true); } else app.newDay(); app.sync(); });
window.addEventListener("focus", () => { app.newDay(); if (!app.syncing && Date.now() - (app.lastSync || 0) > 60000) app.sync(); });
window.addEventListener("pagehide", () => { if (app.saving) app.keepLibrary(true); });
setTimeout(() => { const e = document.getElementById("entrada"); if (e) e.remove(); }, 3400);

// Dejar el dedo puesto abre el mismo menú que el clic derecho
if (TOUCH) {
  let timer = null, from = null, held = false; const cancel = () => { clearTimeout(timer); timer = null; };
  window.addEventListener("touchstart", e => { held = false; cancel(); if (e.touches.length > 1) return; const t = e.touches[0]; from = [t.clientX, t.clientY]; const el = e.target.closest(".poster, .still"); if (el) timer = setTimeout(() => { held = true; el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: from[0], clientY: from[1] })); }, 480); }, { passive: true });
  window.addEventListener("touchmove", e => { const t = e.touches[0]; if (from && Math.hypot(t.clientX - from[0], t.clientY - from[1]) > 9) cancel(); }, { passive: true }); window.addEventListener("touchend", e => { cancel(); if (held && e.cancelable) e.preventDefault(); }, { passive: false }); window.addEventListener("touchcancel", cancel);
}
window.addEventListener("contextmenu", e => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); });
if (window.PRUEBA) window.APP = app;
