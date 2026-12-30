"""Lo que debe seguir ahí al cerrar y volver a abrir. memoria.py cerrar | memoria.py abrir"""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    g = p.chromium.connect_over_cdp("http://127.0.0.1:9222").contexts[0].pages[0]
    if sys.argv[1] == "cerrar":
        g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator(".grid .poster").first.click(timeout=60000); g.locator(".version", has_text="1080p Latino").click(timeout=60000); g.get_by_role("button", name="en 1080p Latino").click(); g.wait_for_timeout(9000)
        for _ in range(8): g.keyboard.press("ArrowRight"); g.wait_for_timeout(300)
        g.wait_for_timeout(5000); print("va en", g.locator(".clock").inner_text()); g.evaluate("chrome.webview.postMessage({ que: 'cerrar' })")
    else:
        g.get_by_text("Seguir viendo").first.wait_for(timeout=60000); print("Seguir viendo:", g.locator(".still").first.inner_text().replace("\n", ", ")); print("llaves guardadas por el programa:", g.evaluate("Object.keys(INICIO.llaves)"), "sistema:", g.evaluate("INICIO.sistema"), "| en la página:", g.evaluate("Object.keys(localStorage).filter(k => k.startsWith('l.s.'))"))
        g.locator(".me").click(); print([x.replace("\n", " ") for x in g.locator(".group .line").all_inner_texts()][-4:])
