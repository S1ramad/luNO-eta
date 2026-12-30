"""El audio Dolby, DTS y TrueHD convertido a estéreo en un navegador que no los trae. Uso: python3 pruebas/sonido.py [carpeta]"""
import reproductor; from reproductor import *
import sys
def tone(g): return g.evaluate("""async () => { const v = document.querySelector('video.sample'), a = window.AC = window.AC || new AudioContext(); await a.resume(); if (!window.SPLIT) { const s = a.createMediaElementSource(v); window.SPLIT = a.createChannelSplitter(2); s.connect(window.SPLIT); window.EARS = [0, 1].map(k => { const n = a.createAnalyser(); n.fftSize = 8192; window.SPLIT.connect(n, k); return n; }); }
  await new Promise(r => setTimeout(r, 900)); return window.EARS.map(n => { const d = new Float32Array(n.frequencyBinCount); n.getFloatFrequencyData(d); let m = 0; d.forEach((x, i) => { if (x > d[m]) m = i; }); return [Math.round(m * a.sampleRate / n.fftSize), Math.round(d[m])]; }); }""")
if __name__ == "__main__":
    account()
    with sync_playwright() as p:
        for name, want in (("e51", (440, 880)), ("ac3", None), ("dts", (440, None)), ("thd", (440, None)), ("larga", None)):
            reproductor.DATA = open(f"/tmp/mkv/{name}.mkv", "rb").read()
            b, g = start(p, 1000, 500); g.route(re.compile(r"localhost:7001/prueba\.mkv"), lambda r: r.continue_(url="http://127.0.0.1:7030/film.mkv")); enter(g); tab(g, "Buscar"); g.get_by_label("Buscar películas y series").fill("breaking bad"); l = g.locator("main:not(.away) .grid .poster").first; l.wait_for(timeout=30000); l.tap(); v = g.locator(".version").first; v.wait_for(timeout=40000); v.tap(); g.wait_for_timeout(300); v.tap()
            try: g.wait_for_function("document.querySelector('video.sample').currentTime > 2.5", timeout=20000)
            except Exception: ok(f"{name}: no abrió: " + (g.locator(".fail h3").inner_text() if g.locator(".fail h3").count() else "?"), False); b.close(); continue
            t = tone(g); ok(f"{name}: suena {t}", t[0][1] > -60 and (not want or (abs(t[0][0] - want[0]) < 12 and (want[1] is None or abs(t[1][0] - want[1]) < 12))))
            buf = g.evaluate("(() => { const b = document.querySelector('video.sample').buffered; return [b.length, b.end(b.length - 1)]; })()"); ok(f"{name}: sin huecos {buf}", buf[0] == 1 and buf[1] > 15); g.evaluate("document.querySelector('video.sample').currentTime = 70"); g.wait_for_timeout(2500); n = g.evaluate("document.querySelector('video.sample').currentTime"); t = tone(g); ok(f"{name}: después de saltar {n:.1f} {t}", n > 70.8 and t[0][1] > -60); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores")
