import { useEffect, useState } from "preact/hooks";
import { Modal, Pill } from "./kit.jsx";
import { Host } from "./puente.js";
import { VERSION } from "../../WebCore/src/modelo.js";
import { checkUpdate, selectInstaller } from "../../WebCore/src/updates.js";

export function UpdateNotice() {
  const [release, setRelease] = useState(null), [show, setShow] = useState(false), [dismissed, dismiss] = useState(false);
  useEffect(() => {
    if (!Host.real) return;
    let live = true;
    checkUpdate(VERSION).then(r => { if (live) setRelease(r); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!release || dismissed) return null;
  const asset = selectInstaller(release.assets);
  return <div class="update-notice" role="status">
    <span>Disponible luNO-eta {release.tag_name}</span>
    <Pill text="Ver versión" onClick={() => setShow(true)} />
    <button type="button" class="plain" onClick={() => dismiss(true)}>Cerrar</button>
    {show && <Modal title={"luNO-eta " + release.tag_name} close={() => setShow(false)}>
      <p class="release-notes">{release.body || "Sin notas de publicación."}</p>
      {asset && <p class="note">Instalador disponible en GitHub.</p>}
      <Pill text="Abrir publicación en GitHub" strong onClick={() => Host.tell("openRelease", { tag: release.tag_name })} />
    </Modal>}
  </div>;
}
