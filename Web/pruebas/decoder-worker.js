import Sonido from "/sonido-module.js";

try {
  const w = await Sonido({ locateFile: f => new URL("/" + f, self.location.href).href });
  const decoders = [0, 1, 2, 3, 4].map(kind => {
    const decoder = w._abre(kind);
    if (decoder) w._cierra(decoder);
    return !!decoder;
  });
  self.postMessage({ decoders });
} catch {
  self.postMessage({ decoders: [] });
}
