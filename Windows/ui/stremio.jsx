import { locale } from "../../WebCore/src/i18n.js";
import { useState } from "preact/hooks";
import { app, Field, Password, Pill, useTask } from "./kit.jsx";

/** Shared by the Web and Windows settings screens. */
export function StremioSettings() {
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState(false), job = useTask(), s = app.stremioState;
  const link = e => {
    e.preventDefault();
    job.run(async () => { await app.stremio.link(email, password); setPassword(""); });
  };
  const unlink = () => job.run(async () => { await app.stremio.unlink(); setConfirm(false); });
  return <section>
    <h4>Stremio Sync</h4>
    {s ? <>
      <div class="group">
        <div class="line"><b>Cuenta vinculada</b><span>{s.email || "Stremio"}</span></div>
        <div class="line"><b>Última sincronización</b><span>{s.lastSync ? new Date(s.lastSync).toLocaleString(locale()) : "Todavía no"}</span></div>
        <div class="line"><b>Pendientes</b><span>{s.pending}</span></div>
      </div>
      <div class="answers"><Pill text="Sincronizar ahora" strong busy={s.busy} onClick={() => job.run(() => app.stremio.sync())} />
        <Pill text="Desvincular" danger onClick={() => setConfirm(true)} /></div>
      {confirm && <div><p class="note">Se borrará el acceso local y cualquier cambio pendiente de este perfil.</p>
        <div class="answers"><Pill text="Cancelar" onClick={() => setConfirm(false)} /><Pill text="Desvincular cuenta" danger busy={job.busy} onClick={unlink} /></div></div>}
    </> : <form onSubmit={link}>
      <p class="note">Vincula Stremio a este perfil para sincronizar el progreso y los episodios vistos.</p>
      <Field type="email" placeholder="Correo de Stremio" aria-label="Correo de Stremio" autocomplete="username" value={email} set={setEmail} />
      <Password value={password} set={setPassword} label="Contraseña de Stremio" autocomplete="current-password" />
      <div class="answers"><Pill type="submit" text="Vincular Stremio" strong busy={job.busy} disabled={!email.trim() || !password} /></div>
    </form>}
    {(job.error || s?.error || (!s && app.stremio.error)) && <p class="note bad">{job.error || s?.error || app.stremio.error}</p>}
  </section>;
}

export function WatchedButton({ title, videoID }) {
  if (!app.stremioState || !videoID) return null;
  const on = app.stremio.isWatched(title, videoID);
  return <Pill text={on ? "Marcar como no visto" : "Marcar como visto"} icon={on ? "check_circle" : "check"}
    onClick={() => { try { app.markWatched(title, videoID, !on); } catch (e) { app.put({ notice: e.message }); } }} />;
}
