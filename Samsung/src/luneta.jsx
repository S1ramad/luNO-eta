import { render } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import QR from "qrcode-generator";
import { Avatar, Icon, PageContext, Pill, Problem, ShelfMark, Spinner, Tap, app, useScope, useWork } from "./kit.jsx";
import { Actor, AllGenres, AllOf, Detail, Home, MyList, OneGenre, Platform, Search, Settings, Tastes } from "./paginas.jsx";
import { PlayerScreen } from "./reproductor.jsx";
import { Ticket } from "./modelo.js";
import { Profile, uuid } from "./nucleo.js";
import { EYES, FACE, HAIR, MOUTHS, ROOMS, TONES, WEAR, chance, drawing, tint, toggleWear } from "./avatar.js";
import PARTS from "./piezas.json";
import { Focus, listen } from "./foco.js";
import { exit, setup } from "./tele.js";

const TABS = [["buscar", "Buscar", "search"], ["inicio", "Inicio", "home"], ["generos", "Géneros", "theater_comedy"], ["lista", "Mi lista", "favorite"], ["ajustes", "Ajustes", "settings"]];
const SCREENS = { inicio: Home, buscar: Search, generos: AllGenres, lista: MyList, ajustes: Settings, plataforma: Platform, ficha: Detail, actor: Actor, genero: OneGenre, todo: AllOf, gustos: Tastes };

class Nav {
  constructor() { this.side = false; this.sheet = null; this.count = 0; this.stack = [this.page({ to: "inicio" })]; }
  page(route) { const p = { route, nav: this, id: ++this.count, kept: {}, high: true, top: v => { if (p.high !== v) { p.high = v; app.put({}); } } }; return p; }
  get top() { return this.stack[this.stack.length - 1]; }
  push(route) { this.stack = this.stack.concat(this.page(route)); if (this.stack.length > 7) this.stack.splice(1, 1); app.put({}); }
  pop() { if (this.stack.length > 1) { this.stack = this.stack.slice(0, -1); app.put({}); } }
  /** Picar una sección siempre lleva a su pantalla principal. */
  go(route) { this.side = false; this.stack = [this.page(route)]; app.put({}); }
  open() { if (this.stack.length === 1 && !this.side) { this.side = true; app.put({}); } }
  close() { this.side = false; app.put({}); }
  ask(sheet) { this.sheet = sheet; app.put({}); }
  back() { if (this.stack.length > 1) this.pop(); else if (!this.side) this.open(); else if (this.top.route.to !== "inicio") this.go({ to: "inicio" }); else exit(); }
}

function Page({ p, shown }) { const S = SCREENS[p.route.to], el = useScope({ back: () => p.nav.back(), left: () => p.nav.open() }), { to, ...rest } = p.route; return <PageContext.Provider value={p}><div class="page" ref={el} style={{ display: shown ? "block" : "none" }}><S {...rest} /></div></PageContext.Provider>; }
function Shell({ nav, hidden }) {
  useEffect(() => { app.loadManifest(); }, [app.addon]); const r = nav.stack[0].route, root = nav.stack.length === 1;
  return <div class="shell" style={{ display: hidden ? "none" : "block" }}>
    {nav.stack.map(p => <Page key={p.id} p={p} shown={p === nav.top} />)}
    {root && !nav.side && nav.top.high && <div class="here"><Icon name="chevron_left" size={18} />{r.to === "plataforma" ? <><ShelfMark name={r.shelf.name} /><b>{r.shelf.name}</b></> : TABS.filter(t => t[0] === r.to).map(t => <><Icon name={t[2]} size={18} /><b>{t[1]}</b></>)}</div>}
    {root && nav.side && <Side nav={nav} />}{nav.sheet && <Sheet nav={nav} s={nav.sheet} />}
  </div>;
}
const time = () => new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
function Clock() { const [t, set] = useState(time()); useEffect(() => { const i = setInterval(() => set(time()), 5000); return () => clearInterval(i); }, []); return <em>{t}</em>; }
/** El menú: un panel de vidrio que flota sobre la pantalla. */
function Side({ nav }) {
  const el = useScope({ back: () => nav.back(), right: () => nav.close() }), list = useRef(null), r = nav.stack[0].route, p = app.profile, shelves = (app.manifest && app.manifest.shelves) || [];
  useLayoutEffect(() => { Focus.to(el.current.querySelector(".here-now") || el.current.querySelector(".tap")); }, []);
  const item = (key, name, icon, here, go, end) => <div class="g" key={key}><Tap class={"item " + (here ? "here-now" : "")} label={name} onPick={go} onSeen={e => { const b = list.current, t = e.currentTarget; if (b.contains(t)) b.scrollTop = t.offsetTop - b.clientHeight / 2; }}>{icon}<span>{name}</span>{end}</Tap></div>;
  return <div class="side" ref={el}>{p ? item("perfil", p.name, <Avatar p={p} size={26} />, false, () => { nav.side = false; app.switchProfile(); }, <Clock />) : <div class="brand"><img src="luna.png" alt="" /><span>Luneta</span><Clock /></div>}
    <div class="items" ref={list}>{TABS.map(t => item(t[0], t[1], <i class="disc"><Icon name={t[2]} size={15} /></i>, r.to === t[0], () => nav.go({ to: t[0] })))}{shelves.length > 0 && <h6>Plataformas</h6>}{shelves.map(s => item(s.name, s.name, <ShelfMark name={s.name} size={26} />, r.to === "plataforma" && r.shelf.name === s.name, () => nav.go({ to: "plataforma", shelf: s })))}</div></div>;
}
/** Una pregunta encima de la pantalla. */
const Sheet = ({ nav, s }) => <Question s={s} close={() => nav.ask(null)} />;
function Question({ s, close }) { const el = useScope({ back: close }); return <div class="veil"><div class="sheet" ref={el}><h3>{s.title}</h3>{s.text && <p>{s.text}</p>}{s.items.map(i => <div class="g" key={i.text}><Pill wide text={i.text} icon={i.icon} first={i.first} onPick={() => { close(); if (i.go) i.go(); }} /></div>)}</div></div>; }

const pause = ms => new Promise(r => setTimeout(r, ms));
function Code({ text }) { const d = useMemo(() => { const q = QR(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(); let p = ""; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) p += `M${x} ${y}h1v1h-1z`; return [n, p]; }, [text]); return <svg class="code" viewBox={`0 0 ${d[0]} ${d[0]}`} shape-rendering="crispEdges"><path d={d[1]} /></svg>; }
function SignIn() {
  const [ticket, setTicket] = useState(null), [problem, setProblem] = useState(null), [round, again] = useState(0), el = useScope({ back: exit });
  const [typing, setTyping] = useState(false);
  // Cambia el código antes de que venza y pregunta cada 2 segundos
  useWork(async on => { setProblem(null); while (on()) { const t = new Ticket();
      try { await app.cloud.qrStart(t); if (!on()) return; setTicket(t); while (on() && Date.now() - t.made < 270000) { await pause(2000); if (!on()) return; try { if (await app.claim(t)) return; } catch (e) { if (e.what !== "offline") throw e; } } }
      catch (e) { if (!on()) return; if (e.what !== "qrExpired") { setProblem(e.message); setTicket(null); return; } await pause(1500); } } }, [round]);
  if (typing) return <ByHand key="mano" close={() => setTyping(false)} />;
  return <div class="enter" ref={el}><div class="steps"><img src="luna.png" alt="" /><h1>Entra con tu teléfono</h1>{["Abre Luneta en tu iPhone.", "Toca el ícono del QR, arriba en Inicio.", "Apunta a este código. La TV entra sola."].map((t, i) => <p key={i}><b>{i + 1}</b>{t}</p>)}{(problem || app.notice) && <p class="bad">{problem || app.notice}</p>}
      <div class="g acts">{problem && <Pill text="Intentar de nuevo" first onPick={() => again(round + 1)} />}<Pill text="Entrar con correo" icon="mail" first={!problem} onPick={() => setTyping(true)} /><Pill text="Usar sin cuenta" onPick={() => app.useWithoutAccount()} /></div></div>
    <div class="qr"><div>{ticket ? <Code text={ticket.url} /> : !problem && <i><Spinner /></i>}</div><p>{problem ? "Sin conexión" : "Esperando a tu teléfono…"}</p></div></div>;
}
/** Entrar escribiendo el correo y la contraseña con el control. */
function ByHand({ close }) {
  const [mail, setMail] = useState(""), [pass, setPass] = useState(""), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), a = useRef(null), b = useRef(null), el = useScope({ back: () => busy ? 0 : close() });
  const go = async () => { if (busy) return; if (!mail.includes("@") || !pass) return setProblem("Escribe tu correo y tu contraseña."); setBusy(true); setProblem(null); try { await app.signIn(mail, pass); } catch (e) { setProblem(e.message); setBusy(false); } };
  return <div class="enter" ref={el}><div class="byhand"><img src="luna.png" alt="" /><h1>Entra con tu correo</h1>
    <div class="g"><Tap class="field" first label="Tu correo" onPick={() => a.current.focus()}><Icon name="mail" size={20} /><input ref={a} type="email" value={mail} placeholder="Tu correo" autocapitalize="off" onInput={e => setMail(e.currentTarget.value)} /></Tap></div>
    <div class="g"><Tap class="field" label="Tu contraseña" onPick={() => b.current.focus()}><Icon name="lock" size={20} /><input ref={b} type={show ? "text" : "password"} value={pass} placeholder="Tu contraseña" onInput={e => setPass(e.currentTarget.value)} /></Tap></div>
    <div class="g acts" data-strip><Pill text="Entrar" strong onPick={go} /><Pill text={show ? "Ocultar contraseña" : "Ver contraseña"} onPick={() => setShow(!show)} /><Pill text="Usar el QR" onPick={close} />{busy && <Spinner size={26} />}</div>{problem && <p class="bad">{problem}</p>}<p class="soft">¿Todavía no tienes cuenta o se te olvidó la contraseña? Eso se arregla en Luneta de tu teléfono.</p></div></div>;
}
function Profiles() {
  const [problem, setProblem] = useState(null), [round, again] = useState(0), [ready, setReady] = useState(false), [edit, setEdit] = useState(false), [form, setForm] = useState(null), l = app.profiles, el = useScope({ back: () => edit ? setEdit(false) : exit() });
  useWork(async on => { setProblem(null); try { await app.loadProfiles(); if (on()) setReady(true); } catch (e) { if (on()) setProblem(e.message); } }, [round]);
  const fresh = () => setForm({ id: uuid(), name: "", color: l.length % 8, tastes: [], avatar: null });
  return <><div class="profiles" ref={el}><h1>{edit ? "¿Cuál quieres editar?" : "¿Quién está viendo?"}</h1>{l.length ? <><div class="g">{l.map((p, i) => <Tap class="person" key={p.id} first={l.some(x => x.id === app.last) ? p.id === app.last : !i} label={(edit ? "Editar a " : "") + p.name} onPick={() => edit ? setForm(p) : app.choose(p)}><div class="pic"><Avatar p={p} size={l.length > 5 ? 104 : 124} />{edit && <i><Icon name="edit" size={34} /></i>}</div><span>{p.name}</span></Tap>)}</div>
      <div class="g below"><Pill text={edit ? "Listo" : "Editar"} icon={edit ? "check" : "edit"} onPick={() => { setEdit(!edit); Focus.first(el.current); }} />{edit && l.length < Profile.LIMIT && <Pill text="Agregar perfil" icon="add" onPick={fresh} />}</div></>
    : problem ? <Problem text={problem} first retry={() => again(round + 1)} /> : ready ? <><p>Todavía no hay perfiles en tu cuenta.</p><div class="g"><Pill text="Crear perfil" icon="add" strong first onPick={fresh} /></div></> : <Spinner />}</div>
    {form && <ProfileForm key={form.id} p={form} isNew={!l.some(x => x.id === form.id)} close={() => setForm(null)} />}</>;
}
/** Una fila para escoger: lo que tiene el foco siempre se ve. */
function Choices({ label, l, on, go, tile, class: c }) {
  const box = useRef(null); return <section><h5>{label}</h5><div class="g options" ref={box}>{l.map(([k, name]) => <Tap key={k} class={`option ${c} ${on(k) ? "on" : ""}`} label={name} onPick={() => go(k)} onSeen={e => { const b = box.current, x = e.currentTarget; b.scrollLeft = x.offsetLeft - (b.clientWidth - x.offsetWidth) / 2; }}>{tile(k, name)}</Tap>)}</div></section>;
}
const numbered = l => l.map((n, i) => [i, n]);
/** Editar un perfil con el control: a la izquierda cómo va quedando, a la derecha todo lo que se puede cambiar. */
function ProfileForm({ p, isNew, close }) {
  const [name, setName] = useState(p.name), [color, setColor] = useState(p.color), [a, setA] = useState(p.avatar), [photo, setPhoto] = useState(p.photo || null), [ask, setAsk] = useState(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState(null), field = useRef(null), box = useRef(null), kept = useRef({ face: p.avatar && !p.avatar.room ? p.avatar : FACE, room: (p.avatar && p.avatar.room) || "sala" });
  const kind = photo ? "Foto" : !a ? "Inicial" : a.room ? "Cuarto" : "Avatar", n = name.trim().slice(0, 24), changed = n !== p.name || color !== p.color || JSON.stringify(a) !== JSON.stringify(p.avatar) || photo !== (p.photo || null), el = useScope({ back: () => busy ? 0 : changed && n ? setAsk("salir") : close() });
  const put = o => { const f = { ...FACE, ...a, ...o }; delete f.room; kept.current.face = f; setA(f); }, turn = k => { setPhoto(k === "Foto" ? p.photo : null); if (k !== "Foto") setA(k === "Inicial" ? null : k === "Avatar" ? kept.current.face : { ...kept.current.face, room: kept.current.room }); };
  const work = async f => { if (busy) return; setAsk(null); setBusy(true); setProblem(null); try { await f(); close(); } catch (e) { setProblem(e.message); setBusy(false); } }, save = () => { if (n) work(() => app.saveProfile({ ...p, name: n, color, avatar: a, photo }, isNew)); else setProblem("Escribe un nombre para guardar."); };
  const dot = l => k => <i style={{ background: l[k] }} />, face = make => k => <i style={{ background: tint(color) }} dangerouslySetInnerHTML={{ __html: drawing(make(k)) }} />;
  return <div class="profiles editor" ref={el}><div class="look"><Avatar p={{ name: n || "?", color, avatar: a, photo }} size={170} /><h2>{n || "Sin nombre"}</h2>{problem && <p class="bad">{problem}</p>}{busy && <Spinner size={28} />}</div>
    <div class="parts" ref={box} onfocused={e => { const s = e.target.closest("section"); if (s) box.current.scrollTop = s.offsetTop - (box.current.clientHeight - s.offsetHeight) / 2; }}>
      <section><h1>{isNew ? "Perfil nuevo" : "Editar perfil"}</h1><div class="g"><Tap class="field" first={isNew} label="Nombre" onPick={() => field.current.focus()}><Icon name="edit" size={20} /><input ref={field} value={name} placeholder="Nombre" maxLength={24} onInput={e => setName(e.currentTarget.value)} /></Tap></div></section>
      <section><div class="g acts"><Pill text={isNew ? "Crear" : "Guardar"} icon="check" strong first={!isNew} onPick={save} />{kind === "Avatar" && <Pill text="Al azar" icon="casino" onPick={() => put(chance())} />}{!isNew && <Pill text="Borrar perfil" onPick={() => setAsk("borrar")} />}</div></section>
      <Choices label="Imagen" class="word" l={["Inicial", "Avatar", "Cuarto"].concat(p.photo ? "Foto" : []).map(k => [k, k])} on={k => kind === k} go={turn} tile={k => k} />
      <Choices label="Color" class="color" l={PARTS.tints.map((c, i) => [i, `Color ${i + 1}`])} on={k => color === k} go={setColor} tile={k => <i style={{ background: tint(k) }} />} />
      {kind === "Avatar" && [<Choices key="c" label="Cabello" l={numbered(HAIR)} on={k => a.hair === k} go={k => put({ hair: k })} tile={face(k => ({ ...a, hair: k, wear: [] }))} />, <Choices key="t" label="Color de cabello" class="color" l={numbered(TONES)} on={k => a.tone === k} go={k => put({ tone: k })} tile={dot(PARTS.tones)} />,
        <Choices key="p" label="Piel" class="color" l={PARTS.skins.map((c, i) => [i, `Piel ${i + 1}`])} on={k => a.skin === k} go={k => put({ skin: k })} tile={dot(PARTS.skins)} />, <Choices key="o" label="Ojos" class="color" l={numbered(EYES)} on={k => a.eyes === k} go={k => put({ eyes: k })} tile={dot(PARTS.eyes)} />,
        <Choices key="b" label="Boca" l={numbered(MOUTHS)} on={k => a.mouth === k} go={k => put({ mouth: k })} tile={face(k => ({ ...a, mouth: k }))} />, <Choices key="a" label="Accesorios" l={Object.entries(WEAR)} on={k => (a.wear || []).includes(k)} go={k => put({ wear: toggleWear(a.wear, k) })} tile={face(k => ({ ...a, wear: [k] }))} />]}
      {kind === "Cuarto" && <Choices label="Cuarto" l={Object.entries(ROOMS)} on={k => a.room === k} go={k => { kept.current.room = k; setA({ ...a, room: k }); if (isNew && (!n || Object.values(ROOMS).includes(n))) setName(ROOMS[k]); }} tile={face(k => ({ room: k }))} />}
    </div>
    {ask && <Question close={() => setAsk(null)} s={ask === "borrar" ? { title: `¿Borrar a ${p.name}?`, text: "Se borran su lista y lo que lleva visto en todos los aparatos.", items: [{ text: "Cancelar", first: true }, { text: "Borrar perfil", go: () => work(() => app.removeProfile(p)) }] } : { title: "¿Guardar los cambios?", items: [{ text: "Guardar", icon: "check", first: true, go: save }, { text: "Salir sin guardar", go: close }] }} />}</div>;
}

let nav = null, owner = null;
function Root() {
  const [, tick] = useState(0); useEffect(() => app.watch(() => tick(n => n + 1)), []); const s = app.stage, who = s + (app.profile ? app.profile.id : "") + app.day; if (owner !== who) { owner = who; nav = new Nav(); } window.NAV = nav; const r = app.playing;
  return s === "entrar" ? <SignIn /> : s === "perfiles" ? <Profiles /> : <><Shell key={who} nav={nav} hidden={!!r} />{r && <PlayerScreen key={r.videoID + r.version.url} request={r} />}</>;
}

setup(); const root = document.getElementById("luneta"); listen(root); render(<Root />, root);
app.sync();
document.addEventListener("visibilitychange", () => { if (document.hidden) { app.away(); if (app.playing) app.put({ playing: null }); if (app.saving) app.keepLibrary(true); } else { app.back(); app.newDay(); } app.sync(); });
setTimeout(() => { const e = document.getElementById("entrada"); if (e) e.remove(); }, 3400);
if (window.PRUEBA) window.APP = app;
