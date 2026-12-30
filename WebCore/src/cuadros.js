// Corre aparte para no trabar la pantalla: recibe un cuadro del video y regresa la imagen.
var listo = null, puesto = "";
onmessage = function (e) {
  var d = e.data;
  if (d.wasm) { listo = Cuadro({ wasmBinary: d.wasm }); listo.catch(function () { postMessage({ mal: true }); }); return; }
  listo.then(function (m) {
    var pasa = function (b) { var p = m._pide(b.length); m.HEAPU8.set(b, p); return p; }, img = null;
    try {
      if (puesto !== d.pista) { var x = pasa(d.setup); if (m._abre(d.hevc ? 1 : 0, x, d.setup.length) < 0) throw 0; m._suelta(x); puesto = d.pista; }
      var p = pasa(d.data), r = m._cuadro(p, d.data.length, 480); m._suelta(p);
      if (r) { var w = m._ancho(), h = m._alto(); img = new ImageData(new Uint8ClampedArray(m.HEAPU8.slice(r, r + w * h * 4).buffer), w, h); }
    } catch (x) { puesto = ""; }
    postMessage({ n: d.n, img: img });
  });
};
