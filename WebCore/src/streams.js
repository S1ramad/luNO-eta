// Stremio addon descriptions vary considerably. Keep presentation separate from the stream URL.
const flags = { "🇲🇽": "ES-LAT", "🇪🇸": "ES", "🇺🇸": "EN", "🇬🇧": "EN", "🇫🇷": "FR", "🇯🇵": "JA", "🇧🇷": "PT" };
const languages = [
  [/\b(?:latino|latina|latam|lat|es[-_ ]?419|mexican|spanish latino)\b/i, "ES-LAT"],
  [/\b(?:castellano|castilian|es[-_ ]?es|spanish|espanol|esp|spa)\b/i, "ES"],
  [/\b(?:english|ingles|eng|en)\b/i, "EN"],
  [/\b(?:japanese|japones|jpn|jap|ja)\b/i, "JA"],
  [/\b(?:french|frances|fre|fra)\b/i, "FR"],
  [/\b(?:portuguese|portugues|por)\b/i, "PT"],
  [/\b(?:multi(?:lang(?:uage)?)?|dual(?: audio)?)\b/i, "MULTI"]
];
const features = [
  [/\b(?:2160p|4k|uhd)\b/i, "4K"], [/\b1080[pi]?\b/i, "1080p"], [/\b720p\b/i, "720p"], [/\b480p\b/i, "480p"],
  [/\b(?:dolby vision|dovi|dv)\b/i, "DV"], [/\bhdr10\+/i, "HDR10+"], [/\bhdr(?:10)?\b(?!\+)/i, "HDR"],
  [/\bremux\b/i, "REMUX"], [/\bweb[ ._-]?dl\b/i, "WEB-DL"], [/\b(?:hevc|x265|h[ .]?265)\b/i, "HEVC"],
  [/\batmos\b/i, "Atmos"], [/\btrue[ ._-]?hd\b/i, "TrueHD"], [/\bdts[ ._-]?hd(?:[ ._-]?ma)?\b/i, "DTS-HD"],
  [/\b(?:ddp|eac3|dd\+)(?:[ ._-]?5[ .]1)?/i, "DDP"], [/\b(?:7[ .]1|5[ .]1|aac)\b/gi, null]
];
const clean = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function streamMetadata(o = {}) {
  const h = o.behaviorHints || {}, raw = [o.name, o.title, o.description, h.filename].filter(x => typeof x === "string").join("\n");
  const s = clean(raw).replace(/[._]/g, " "), langs = new Set();
  for (const [flag, lang] of Object.entries(flags)) if (raw.includes(flag)) langs.add(lang);
  // A Latin label already identifies Spanish. MULTI remains useful when languages are unspecified.
  for (const [re, lang] of languages) if (re.test(s)) langs.add(lang);
  if (langs.has("ES-LAT") && !/castellano|castilian|es[-_ ]es/i.test(s)) langs.delete("ES");
  const tags = [];
  for (const [re, label] of features) {
    if (label && re.test(s)) tags.push(label);
    else if (!label) for (const m of s.matchAll(re)) tags.push(m[0].toUpperCase().replace(" ", "."));
  }
  if (tags.includes("DDP") && tags.includes("5.1")) { tags.splice(tags.indexOf("DDP"), 1, "DDP 5.1"); tags.splice(tags.indexOf("5.1"), 1); }
  if (tags.includes("HDR10+")) { const i = tags.indexOf("HDR"); if (i >= 0) tags.splice(i, 1); }
  const first = String(o.name || "").split(/\r?\n/)[0].trim();
  const cache = first.match(/\[(TB\+|RD\+|AD\+|PM\+|DL|NC)\]/i)?.[1]?.toUpperCase() || "";
  const provider = first.replace(/\[[^\]]*\]/g, "").replace(/\b(?:4k|2160p|1080p|720p|480p|uhd|hd|latino|english|multi|dual)\b/gi, "")
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F]/gu, "").trim() || first || "Addon";
  let size = Number(h.videoSize);
  if (!Number.isFinite(size) || size <= 0) {
    const m = raw.match(/(\d+(?:[.,]\d+)?)\s*(GB|GiB|MB|MiB)\b/i);
    size = m ? Number(m[1].replace(",", ".")) * ({ gb: 1e9, gib: 1073741824, mb: 1e6, mib: 1048576 }[m[2].toLowerCase()]) : 0;
  }
  const release = h.filename || String(o.title || o.description || "").split(/\r?\n/).map(x => x.trim()).find(x => /[a-z0-9]/i.test(x) && !/^https?:/i.test(x)) || null;
  return { provider, cache, release, tags: [...new Set(tags)], languages: [...langs], size,
    sizeLabel: size ? size >= 1e9 ? (size / 1e9).toFixed(1) + " GB" : Math.round(size / 1e6) + " MB" : null,
    heavy: size >= 35e9 };
}
