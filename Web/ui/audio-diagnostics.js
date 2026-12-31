// Never include stream URLs or upstream error messages. They may contain tokens.
let enabled = false;
let state = { engine: "idle", codec: null, channels: null, wasm: false, error: null };
export function audioStatus(update = {}) {
  state = { ...state, ...update };
  if (enabled) console.info("[luNO-eta audio]", { ...state });
  return { ...state };
}
export const currentAudioStatus = () => ({ ...state });
if (typeof window !== "undefined") {
  window.lunetaAudioDiagnostics = (on = true) => {
    enabled = !!on;
    if (enabled) audioStatus();
    return { ...state };
  };
}

export async function previewStream(url, signal) {
  if (!window.LUNETA_PREVIEW?.enabled) return url;
  let target;
  try { target = new URL(url); } catch { return url; }
  if (target.protocol !== "https:" || target.origin === location.origin) return url;
  try {
    const r = await fetch("/__stream", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }), signal, cache: "no-store" });
    if (!r.ok) throw new Error();
    const data = await r.json();
    if (!/^\/__stream\/[a-f0-9]{48}$/.test(data.url)) throw new Error();
    return new URL(data.url, location.href).href;
  } catch (e) {
    if (signal?.aborted) throw e;
    audioStatus({ error: "Falló el enlace con el relay local. Se intentará el flujo original." });
    return url;
  }
}
