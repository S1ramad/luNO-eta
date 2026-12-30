// Saca de Material Design los trazos que usa Luneta para Windows: node herramientas/iconos.mjs
import { readFileSync, writeFileSync } from "node:fs";
const names = "account_circle add arrow_back aspect_ratio brightness_6 airplay casino cast check check_circle chevron_left chevron_right close computer edit favorite favorite_border forward_10 fullscreen fullscreen_exit graphic_eq grid_view hd history home info link mark_email_unread pause picture_in_picture_alt play_arrow qr_code_scanner remove replay_10 search settings skip_next smartphone speed subtitles tablet text_decrease text_increase theater_comedy tv video_library visibility visibility_off volume_down volume_off volume_up".split(" "), out = {};
for (const n of names) {
  const svg = readFileSync(new URL(`../../WebCore/node_modules/@material-design-icons/svg/round/${n}.svg`, import.meta.url), "utf8"), d = [];
  for (const m of svg.matchAll(/<(path|circle|rect|polygon)\b([^>]*)>/g)) { if (/fill="none"/.test(m[2])) continue; const a = k => (new RegExp(`\\b${k}="([^"]*)"`).exec(m[2]) || [])[1]; if (m[1] === "path") d.push(a("d")); else if (m[1] === "circle") { const [x, y, r] = ["cx", "cy", "r"].map(k => +a(k)); d.push(`M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`); } else throw new Error(n + ": " + m[1]); }
  out[n] = d.join("");
}
writeFileSync(new URL("../ui/iconos.json", import.meta.url), JSON.stringify(out));
