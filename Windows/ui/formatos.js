// Qué formatos no se ven bien aquí, por lo que dice el nombre del archivo.
import { Version } from "../../WebCore/src/nucleo.js";
import { Host } from "./puente.js";
const Media = window.ManagedMediaSource || window.MediaSource, can = c => !!Media && Media.isTypeSupported(`video/mp4; codecs="${c}"`), heavy = Host.real || can("hvc1.2.4.L150.B0") || can("hev1.2.4.L150.B0"), dolby = !Host.real && can("dvh1.05.06"), av1 = Host.real || can("av01.0.12M.10");
/** turns: en la web, Real-Debrid la puede convertir (solo con sus links, que son los de la casa). */
Version.limit = (s, url) => {
  const n = s.replace(/[._]/g, " "), dv = /\b(dv|dovi|dolby ?vision)\b/i.test(n), turns = !Host.real && /\/realdebrid\/|\/playback\/[0-9a-f]+\/0\//i.test(url || ""), say = x => ({ text: x + (turns ? ": se convierte para verla aquí" : ": este navegador no puede"), turns });
  // Aun convertida, la que solo trae Dolby Vision puede salir morada y verde: se deja al final
  if (dv && !/hdr/i.test(n) && !dolby) return { text: Host.real ? "Dolby Vision: aquí se ven mal los colores" : turns ? "Dolby Vision: puede verse con mal color" : "Dolby Vision: este navegador no puede", turns: false };
  if (!heavy && (dv || /\b(hevc|[xh] ?265)\b/i.test(n))) return say("HEVC"); if (!av1 && /\bav1\b/i.test(n)) return say("AV1"); return null;
};
