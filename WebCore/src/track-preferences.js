import { Pick, plain } from "./pistas.js";

export const AUDIO_PREFS = ["original", "en", "es-419", "es-ES"];
export const SUBTITLE_PREFS = ["off", "auto", "en", "es-419", "es-ES"];
const key = profile => "track-preferences:" + (profile || "device");
export function readTrackPrefs(storage, profile) {
  let saved;
  try { saved = JSON.parse(storage.get(key(profile)) || "null"); } catch {}
  const legacy = storage.get("audio");
  return {
    audioPref: AUDIO_PREFS.includes(saved?.audioPref) ? saved.audioPref : ({ latino: "es-419", ingles: "en", original: "original" }[legacy] || "es-419"),
    subtitlePref: SUBTITLE_PREFS.includes(saved?.subtitlePref) ? saved.subtitlePref : storage.get("subtitulosApagados") ? "off" : "auto"
  };
}
export function saveTrackPref(storage, profile, field, value) {
  const allowed = field === "audioPref" ? AUDIO_PREFS : field === "subtitlePref" ? SUBTITLE_PREFS : [];
  if (!allowed.includes(value)) return false;
  storage.set(key(profile), JSON.stringify({ ...readTrackPrefs(storage, profile), [field]: value }));
  return true;
}
function match(t, pref) {
  const lang = Pick.language(t);
  if (pref === "en") return lang === "en" ? 10 : 0;
  if (!pref.startsWith("es") || lang !== "es") return 0;
  const variant = Pick.variant(t), wanted = pref === "es-419" ? 2 : 0;
  return variant === wanted ? 12 : variant === 1 ? 10 : 8;
}
const extra = t => /comment|coment|descrip|forced|forzad/.test(plain(t.name));
export function chooseAudio(tracks, pref, original) {
  const main = tracks.filter(t => !extra(t)), usable = main.filter(t => !t.mute);
  const pool = usable.length ? usable : main.length ? main : tracks;
  if (!pool.length) return null;
  const score = t => (pref === "original" ? (Pick.language(t) === original ? 10 : 0) : match(t, pref)) * 10
    + (Pick.language(t) === original ? 1 : 0) - (t.mute ? 1000 : 0);
  return pool.slice().sort((a,b) => score(b) - score(a))[0].id;
}
export function chooseSubtitle(tracks, pref, audioPref, audio, original) {
  if (pref === "off") return null;
  const target = pref === "auto" ? (audioPref === "original" ? original : audioPref) : pref;
  if (pref === "auto") {
    const wanted = audioPref === "original" ? original : target === "en" ? "en" : "es";
    if (!wanted || Pick.language(audio || {}) === wanted) return null;
  }
  if (!target) return null;
  const subMatch = t => target === "en" || target.startsWith("es") ? match(t, target) : Pick.language(t) === target ? 10 : 0;
  const candidates = tracks.filter(t => !extra(t) && subMatch(t) > 0);
  return candidates.sort((a,b) => subMatch(b) - subMatch(a))[0]?.id ?? null;
}
