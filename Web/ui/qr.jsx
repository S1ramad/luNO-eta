// La cámara de la página: lee el QR que enseña la TV o la Mac y ese aparato entra solo a tu cuenta. Lo mismo que ScanView en el iPhone.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, Pill, Round, Spinner, app } from "../../Windows/ui/kit.jsx";
import { invite, seal } from "../../WebCore/src/nucleo.js";
import { Secret } from "./puente.js";

export const EYE = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const pause = ms => new Promise(r => setTimeout(r, ms)), off = s => { if (s) for (const t of s.getTracks()) t.stop(); }, name = k => "tu " + (k === "Tele" ? "TV" : k || "aparato");
/** Pasa por nuestra misma página (web/vercel.json): la función de Supabase no contesta directo a los navegadores. */
async function approve(i) { const link = app.source === "own" ? Secret.get("addon") : null, box = link ? seal(link, i) : null, r = JSON.parse((await app.cloud.call("POST", "/qr", { body: { action: "approve", code: i.code, box } })).text); return { kind: r.kind, link: !!box }; }

let script = null;
const lector = () => script = script || new Promise((ok, no) => { const s = document.createElement("script"); s.src = "lector.js"; s.onload = () => ok(window.LectorQR); s.onerror = () => { script = null; s.remove(); no(new Error("No se pudo abrir el lector. Revisa el internet e intenta de nuevo.")); }; document.head.append(s); });
/** El lector del navegador si lo trae; si no, el nuestro. Uno sí y uno no se acerca al centro, para leer la TV desde el sillón. */
async function reader() {
  try { if (window.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) { const d = new BarcodeDetector({ formats: ["qr_code"] }); return async v => { const l = await d.detect(v); return l.length ? l[0].rawValue : null; }; } } catch (e) { /* el nuestro */ }
  const read = await lector(), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }); let n = 0; c.width = c.height = 600;
  return async v => { const side = Math.min(v.videoWidth, v.videoHeight) * (n++ % 2 ? .5 : 1); if (!side) return null; g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, 600, 600); const r = read(g.getImageData(0, 0, 600, 600).data, 600, 600, { inversionAttempts: "dontInvert" }); return r && r.data; };
}

export function Scanner({ close }) {
  const [stage, set] = useState({ at: "looking" }), [hint, setHint] = useState(null), [round, again] = useState(0), film = useRef(null), shut = useRef(close); shut.current = close;
  useEffect(() => { const k = e => { if (e.key === "Escape") { e.stopPropagation(); shut.current(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, []);
  useEffect(() => {
    let on = true, s = null; set({ at: "looking" }); setHint(null);
    (async () => {
      try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }); } catch (e) { if (on) set({ at: "denied", none: /NotFound|Overconstrained/.test(e.name) }); return; }
      if (!on) { off(s); return; } const v = film.current; v.srcObject = s;
      try {
        v.play().catch(() => {}); const read = await reader();
        while (on) {
          await pause(130); if (!on || document.hidden || v.readyState < 2) continue; let t = null; try { t = await read(v); } catch (e) { /* el cuadro no estaba listo */ } if (!on || !t) continue;
          const i = invite(t); if (!i) { setHint("Ese código no es de luNO-eta."); continue; }
          set({ at: "working" }); const r = await approve(i); if (navigator.vibrate) navigator.vibrate(60); if (on) set({ at: "done", ...r }); break;
        }
      } catch (e) { if (on) set({ at: "failed", text: e.what === "qrExpired" ? "Ese código ya venció. Pide uno nuevo en la pantalla y escanéalo otra vez." : e.message }); }
      off(s);
    })();
    return () => { on = false; off(s); };
  }, [round]);
  const end = (icon, title, text, button, go) => <div class="said"><Icon name={icon} size={64} /><h2>{title}</h2><p>{text}</p><Pill text={button} strong class="big" onClick={go} /></div>, seeing = stage.at === "looking" || stage.at === "working";
  return <div class="scanner" role="dialog" aria-label="Escanear QR">{seeing && <><video ref={film} playsInline muted autoPlay /><div class="aim">{stage.at === "working" && <Spinner size={44} />}</div><p class="tip" role="status">{hint || "Apunta al código de tu TV. Escanea solo códigos de aparatos tuyos."}</p></>}
    {stage.at === "done" && end("check_circle", "Ya entraste en " + name(stage.kind), (stage.link ? "También le pasamos tu link para reproducir. " : "") + "Si no fuiste tú, cierra esa sesión en Ajustes, Mis aparatos.", "Listo", close)}
    {stage.at === "failed" && end("info", "No se pudo", stage.text, "Escanear otra vez", () => again(round + 1))}
    {stage.at === "denied" && end("qr_code_scanner", stage.none ? "No encontré una cámara" : "luNO-eta no puede usar la cámara", stage.none ? "Abre luNO-eta en un aparato con cámara para leer el código." : "Dale permiso de cámara a esta página en los ajustes de tu navegador y vuelve a intentar.", "Intentar otra vez", () => again(round + 1))}
    <Round class="glass" icon="close" label="Cerrar" onClick={close} /></div>;
}
