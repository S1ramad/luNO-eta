"""Prueba el programa de verdad (Wine o Windows): se conecta a la página que está dentro de Luneta.exe.
Antes: abrir Luneta con LUNETA_PANTALLAS="--remote-debugging-port=9222" y tener corriendo ../Pruebas/servidor.py."""
import os, subprocess, sys
from playwright.sync_api import sync_playwright
OUT = "/tmp/luneta-prog"; os.makedirs(OUT, exist_ok=True)
def ok(what, v): print(("bien  " if v else "MAL   ") + what)
with sync_playwright() as p:
    b = p.chromium.connect_over_cdp("http://127.0.0.1:9222"); g = b.contexts[0].pages[0]; notes = []; g.on("pageerror", lambda e: notes.append(str(e)))
    def shot(n, wait=0): g.wait_for_timeout(wait); subprocess.run(["import", "-window", "root", "-quality", "80", f"{OUT}/{n}.jpg"], env={**os.environ, "DISPLAY": ":77"})
    if g.get_by_role("button", name="Usar sin cuenta").count():
        g.get_by_role("button", name="Usar sin cuenta").click(); g.locator(".hero .about").wait_for(timeout=60000); shot("1-inicio", 5000)
        g.locator(".me").click(); g.get_by_label("Link de tu addon").fill("http://127.0.0.1:7001"); g.keyboard.press("Enter"); g.locator(".veil").wait_for(state="detached", timeout=30000)
    g.evaluate("window.OIDO = []; chrome.webview.addEventListener('message', e => { if (e.data.tipo || e.data.d || e.data.que !== 'video') OIDO.push(JSON.stringify(e.data)); else if (e.data.t !== undefined) window.T = e.data.t; })")
    g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator(".grid .poster").first.click(timeout=60000); kind = sys.argv[1] if len(sys.argv) > 1 else "4K Latino"
    g.locator(".version", has_text=kind).click(timeout=60000); shot("2-ficha", 2500); g.get_by_role("button", name="en " + kind).click(); shot("3-abre", 1500); shot("4-video", 9000)
    print("\n".join(g.evaluate("OIDO"))); print("va en", g.evaluate("window.T"), g.locator(".clock").inner_text()); a = g.evaluate("window.T") or 0
    g.keyboard.press("ArrowRight"); g.keyboard.press("ArrowRight"); g.wait_for_timeout(2500); t = g.evaluate("window.T") or 0; ok(f"adelanta 20 s ({a} → {t})", 18 < t - a < 27)
    g.keyboard.press("Space"); g.wait_for_timeout(700); t = g.evaluate("window.T"); g.wait_for_timeout(1500); ok("pausa", g.evaluate("window.T") == t); shot("5-pausa"); g.keyboard.press("Space"); g.wait_for_timeout(1500); ok("sigue", g.evaluate("window.T") > t)
    r = g.locator(".scrub").bounding_box(); g.mouse.move(r["x"] + r["width"] * .3, r["y"] + 12); g.wait_for_timeout(6000); ok("vista previa", g.locator(".peek canvas").count() == 1); shot("6-vista")
    g.get_by_role("button", name="Subtítulos", exact=True).click(); shot("7-subs", 600); print(g.locator(".panel .opt").all_inner_texts()[:8]); g.get_by_role("button", name="Audio", exact=True).click(); g.wait_for_timeout(300); print(g.locator(".panel .opt").all_inner_texts()); g.keyboard.press("Escape")
    g.keyboard.press("f"); shot("8-completa", 1500); g.keyboard.press("Escape"); shot("9-ventana", 1200); g.keyboard.press("Escape"); shot("10-regresa", 1500); print("errores:", notes); print("\n".join(g.evaluate("OIDO")[-6:])); b.close()
