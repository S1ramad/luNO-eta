import { useEffect, useState } from "preact/hooks";
import { Field, Password, Pill, Round, app, useTask } from "./kit.jsx";
import { SignIn } from "./cuenta.jsx";
import { Host } from "./puente.js";

export function Entry() {
  const [cloud, setCloud] = useState(false), [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [link, setLink] = useState(null), job = useTask();
  useEffect(() => {
    if (!link) return;
    let live = true, checking = false;
    const poll = async () => {
      if (!live || checking) return;
      checking = true;
      try { if (await app.directClaim(link.code)) { if (live) setLink(null); } }
      catch (e) { if (live) { job.setError(e.message); setLink(null); } }
      finally { checking = false; }
    };
    const timer = setInterval(poll, 3000);
    return () => { live = false; clearInterval(timer); };
  }, [link]);
  const open = url => {
    if (Host.real) Host.tell("openStremioLink", { url });
    else window.open(url, "_blank", "noopener,noreferrer");
  };
  if (cloud) return <><SignIn /><div class="entry-switch"><Pill text="Entrar con Stremio" onClick={() => setCloud(false)} /></div></>;
  return <div class="enter"><div class="card">
    <img class="moon" src="luna.png" alt="" /><h1>luNO-eta</h1>
    {link ? <><p>Aprueba el acceso en Stremio con el código <b>{link.code}</b>.</p>
      <Pill text="Abrir link.stremio.com" strong wide class="big" onClick={() => open(link.link)} />
      <Pill text="Cancelar" onClick={() => setLink(null)} /></> :
      <><p>Entra con tu cuenta de Stremio para sincronizar tu biblioteca.</p>
        <Pill text="Vincular con código" strong wide class="big" busy={job.busy} onClick={() => job.run(async () => {
          const l = await app.stremio.startLink(); setLink(l); open(l.link);
        })} />
        <form onSubmit={e => { e.preventDefault(); job.run(() => app.directLogin(email, password)); }}>
          <Field type="email" placeholder="Correo de Stremio" aria-label="Correo de Stremio" value={email} set={setEmail} autocomplete="username" />
          <Password value={password} set={setPassword} label="Contraseña de Stremio" autocomplete="current-password" />
          <Pill type="submit" text="Entrar con Stremio" wide class="big" busy={job.busy} disabled={!email.trim() || !password} />
        </form></>}
    {job.error && <p class="bad">{job.error}</p>}
    {app.cloudConfigured && <button type="button" class="plain" onClick={() => setCloud(true)}>Cuenta luNO-eta</button>}
  </div></div>;
}
