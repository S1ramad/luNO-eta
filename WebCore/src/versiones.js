// Las versiones de una película o episodio: la búsqueda rápida, la larga y cuál es el archivo que ya se estaba viendo. Lo usan Samsung y Windows.
import { useRef, useState } from "preact/hooks";
import { Version } from "./nucleo.js";

const tag = v => v.url + "|" + Version.key(v);
export const versionsHook = ({ app, usePage, useKept, useWork }) => function useVersions(kind, video, ready) {
  const p = usePage(), [list, setList] = useKept("versiones", []), [searching, setSearching] = useState(false), [none, setNone] = useState(null), [digging, setDigging] = useState(false), [note, setNote] = useState(null), [round, again] = useState(0), now = useRef(video); now.current = video;
  useWork(async on => {
    if (!video || !ready || p.kept.de === video) return; setList([]); setNone(null); setNote(null); setDigging(false); setSearching(true);
    try { const v = await app.addon.versions(kind, video, { file: app.fileFor(video) }); if (!on()) return; p.kept.de = video; setList(v); } catch (e) { if (!on()) return; setNone(e.message); } setSearching(false);
  }, [video, app.addon, ready, round]);
  /** "Buscar más opciones": tarda unos 20 segundos y pone el latino primero. */
  const dig = async () => {
    if (digging || searching || !video) return; const id = video, same = () => now.current === id; setDigging(true); setNote(null);
    try { const v = await app.addon.versions(kind, id, { more: true, file: app.fileFor(id) }); if (!same()) return; const had = p.kept.versiones, l = Version.last(Version.merge(had, v)), n = l.length - had.length; p.kept.de = id; setNone(null); setList(l); setNote(n > 1 ? `Salieron ${n} más` : n ? "Salió una más" : "No salió nada nuevo"); }
    catch (e) { if (same()) setNote(e.message); } if (same()) { p.kept.hondo = id; setDigging(false); }
  };
  const [link, choose] = useKept("version", null), file = app.fileFor(video), busy = searching || !!(video && ready && p.kept.de !== video && !none);
  const mine = (!busy && file && list.find(v => Version.key(v) === file)) || null, chosen = (!busy && list.find(v => tag(v) === link)) || mine;
  return { list, busy, chosen, choose: v => choose(tag(v)), none, note, digging, dig, again: () => { p.kept.de = null; setNone(null); again(round + 1); }, file, mine, dug: p.kept.hondo === video };
};
/** Lo que dice abajo cada versión, y el botón de buscar más, que va al final de la misma sección. */
export const DOUBT = "Puede ser otro título";
export const digText = vs => vs.digging ? ["Buscando…", "Unos 20 s"] : ["Buscar más", vs.note || "Latino primero"];
