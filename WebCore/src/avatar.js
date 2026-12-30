import P from "./piezas.json";
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return "rgb(" + x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",") + ")"; };
const pick = (l, i) => l[Math.min(l.length - 1, Math.max(0, i))], num = (v, d) => typeof v === "number" ? v : d;
const fill = (d, c) => d ? `<path d="${d}" fill="${c}"/>` : "", stroke = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const paint = l => (l || []).map(([d, c, w]) => w ? stroke(d, c, w) : fill(d, c)).join("");
let n = 0;
function face(f) {
  const s = num(f.skin, 1), t = num(f.tone, 1), wear = Array.isArray(f.wear) ? f.wear : [], mouth = num(f.mouth, 1), skin = pick(P.skins, s), tone = pick(P.tones, t), iris = pick(P.eyes, num(f.eyes, 0)), h = pick(P.hair, num(f.hair, 2)), o = P.one;
  const dark = s >= 4, shade = mix(skin, "#5A1E10", 0.22), line = dark ? mix(skin, "#000000", 0.62) : mix(skin, "#4A140C", 0.55);
  // Con sombrero, el cabello no sale por arriba
  const brim = wear.includes("gorra") ? 39 : wear.includes("sombrero") ? 36 : 0, id = "c" + ++n;
  const clips = brim ? `<clipPath id="${id}a"><rect x="13" y="${brim - 5}" width="74" height="80" rx="14"/></clipPath><clipPath id="${id}b"><rect x="0" y="${brim}" width="100" height="80"/></clipPath>` : "", hair = (d, c, k) => brim ? `<g clip-path="url(#${id}${k})">${fill(d, c)}</g>` : fill(d, c);
  let x = clips + hair(h[0], mix(tone, "#000000", 0.18), "a") + fill(o.shirt, "#fff") + fill(o.neck, shade) + fill(o.ears, skin) + fill(o.head, skin);
  for (const e of [41.5, 58.5]) x += `<ellipse cx="${e}" cy="48.5" rx="4.3" ry="3.7" fill="#fff"/><circle cx="${e}" cy="48.7" r="3.1" fill="${iris}"/><circle cx="${e}" cy="48.7" r="1.55" fill="#120C0C"/><circle cx="${e + 1.1}" cy="47.5" r=".85" fill="#fff"/>`;
  x += stroke(o.brows, t === 3 || t === 5 ? mix(tone, "#3A2410", 0.35) : mix(tone, "#000000", 0.25), 1.9) + stroke(o.nose, dark ? mix(skin, "#000000", 0.35) : shade, 1.6);
  x += mouth === 0 ? stroke(o.neutral, line, 1.9) : mouth === 1 ? stroke(o.smile, line, 2) : fill(o.mouth, "#6B1E22") + fill(o.teeth, "#fff");
  x += hair(h[1], tone, "b"); for (const w of ["aretes", "lentes", "sol", "sombrero", "gorra"]) if (wear.includes(w)) x += paint(P.wear[w]);
  return `<g transform="translate(50 60) scale(1.12) translate(-50 -60)">${x}</g>`;
}
export const tint = c => P.tints[((c % P.tints.length) + P.tints.length) % P.tints.length];
export const drawing = a => `<svg viewBox="0 0 100 100" width="100%" height="100%">${a.room ? paint(P.rooms[a.room]) : face(a)}</svg>`;

// Los nombres de cada pieza, para escogerlas
export const HAIR = ["Calvo", "Rapado", "Corto", "Copete", "Rizado", "Afro", "Lacio largo", "Ondulado", "Fleco", "Coleta", "Chongo", "Rizado largo"], WEAR = { lentes: "Lentes", sol: "Lentes de sol", aretes: "Aretes", sombrero: "Sombrero", gorra: "Gorra" }, RIVAL = { lentes: "sol", sol: "lentes", sombrero: "gorra", gorra: "sombrero" }, TONES = ["Negro", "Castaño oscuro", "Castaño", "Rubio", "Pelirrojo", "Canoso", "Morado", "Rosa"], EYES = ["Café", "Miel", "Verde", "Azul", "Gris", "Negro"], MOUTHS = ["Neutro", "Sonrisa", "Con dientes"];
export const ROOMS = { sala: "Sala", recamara: "Recámara", comedor: "Comedor", cocina: "Cocina", oficina: "Oficina", juegos: "Juegos", ninos: "Niños", jardin: "Jardín", cochera: "Cochera", gimnasio: "Gimnasio" }, FACE = { skin: 1, hair: 2, tone: 1, eyes: 0, mouth: 1, wear: [] };
/** Lentes con lentes no se puede, ni gorra con sombrero. */
export const toggleWear = (wear, k) => { const w = wear || []; return w.includes(k) ? w.filter(x => x !== k) : w.filter(x => x !== RIVAL[k]).concat(k); };
export function chance() {
  const any = l => Math.floor(Math.random() * l.length), wear = []; for (const g of [["lentes", "sol"], ["sombrero", "gorra"], ["aretes"]]) if (Math.random() < 0.25) wear.push(g[any(g)]);
  return { skin: any(P.skins), hair: any(HAIR), tone: any(P.tones), eyes: any(P.eyes), mouth: any(MOUTHS), wear };
}
