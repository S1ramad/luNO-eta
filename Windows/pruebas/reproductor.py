"""Prueba el reproductor de Luneta para Windows en Chromium, con un <video> en lugar de VLC. Los MKV de prueba solo se ven dentro del programa."""
import json, sys
from pantallas import FAKE, notes, ok, shot, side, start, text
from playwright.sync_api import sync_playwright
import time
TRACKS = "window.PISTAS=[{id:1,type:'AUDIO',name:'Latino',code:'spa'},{id:2,type:'AUDIO',name:'English 5.1',code:'eng'},{id:3,type:'TEXT',name:'Español',code:'spa'},{id:4,type:'TEXT',name:'English',code:'eng'},{id:5,type:'TEXT',name:'Français',code:'fre'}];"
def until(g, js, secs=20):
    for _ in range(secs * 5):
        if g.evaluate(js): return
        g.wait_for_timeout(200)
    raise SystemExit("no pasó: " + js)
with sync_playwright() as p:
    b, g = start(p, before=TRACKS); g.get_by_role("button", name="Usar sin cuenta").click(); g.locator(".hero .about").wait_for(timeout=40000)
    g.locator(".me").click(); g.get_by_label("Link de tu addon").fill(FAKE); g.keyboard.press("Enter"); g.locator(".veil").wait_for(state="detached", timeout=20000)
    g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator(".grid .poster").first.click(timeout=30000); g.locator(".version", has_text="1080p Latino").wait_for(timeout=40000); ok("nada viene escogido", g.locator(".version.chosen").count() == 0 and g.locator(".player").count() == 0); shot(g, "p0-versiones", 500); g.get_by_text("Buscar más").click(); shot(g, "p0-buscando", 300); g.get_by_text("Salieron 3 más").wait_for(timeout=15000); shot(g, "p0-mas", 300)
    g.locator(".version", has_text="1080p Latino").first.click(); shot(g, "p0-escogida", 300); g.get_by_role("button", name="en 1080p Latino").click(); g.locator(".controls").wait_for(); until(g, "(document.querySelector('.sample')||{}).currentTime > 1"); g.mouse.move(600, 400); g.mouse.move(620, 420); shot(g, "p1-controles", 300)
    pos = lambda: g.evaluate("document.querySelector('.sample').currentTime"); paused = lambda: g.evaluate("document.querySelector('.sample').paused"); dur = g.evaluate("document.querySelector('.sample').duration"); print("dura", dur)
    g.keyboard.press("Space"); ok("espacio pausa", paused()); g.keyboard.press("k"); ok("k sigue", not paused()); a = pos(); g.keyboard.press("ArrowRight"); g.wait_for_timeout(300); ok("flecha adelanta 10 s", 9 < pos() - a < 12)
    g.mouse.click(700, 400); g.wait_for_timeout(100); ok("clic pausa", paused()); g.mouse.click(700, 400); g.wait_for_timeout(100); ok("clic sigue", not paused())
    g.keyboard.press("ArrowDown"); ok("flecha baja el volumen", abs(g.evaluate("document.querySelector('.sample').volume") - .95) < .02); g.keyboard.press("m"); ok("m silencia", g.evaluate("document.querySelector('.sample').volume") == 0); g.keyboard.press("m")
    r = g.locator(".scrub").bounding_box(); g.mouse.move(r["x"] + r["width"] * .55, r["y"] + 12); g.locator(".peek canvas").wait_for(timeout=20000); shot(g, "p2-vista", 600); g.mouse.click(r["x"] + r["width"] * .5, r["y"] + 12); g.wait_for_timeout(500); ok("clic en la línea salta", abs(pos() - dur / 2) < 3)
    for i, n in enumerate(["Audio", "Subtítulos", "Velocidad", "Información", "Versión", "Episodios"]): g.get_by_role("button", name=n, exact=True).click(); shot(g, f"p3-{i}-{n.split('í')[0]}", 900)
    g.get_by_role("button", name="Subtítulos", exact=True).click(); o = g.locator(".panel .opt", has_text="Español").last; o.click(); g.wait_for_timeout(4000); print("subtítulo de internet:", g.evaluate("(document.querySelector('.sub small')||{}).textContent"), g.locator(".panel .opt.on").all_inner_texts()); shot(g, "p4-subtitulos", 300); g.evaluate("for (let i = 0; i < 240; i++) document.querySelector('.step button').click()"); print("sincronía:", g.locator(".step .val").inner_text()); until(g, "!!document.querySelector('.caption')", 40); ok("se ve el subtítulo de internet", True); g.keyboard.press("Escape"); shot(g, "p4b-subtitulo", 100)
    ok("Esc cierra el panel, no el video", g.locator(".panel").count() == 0 and g.locator(".player").count() == 1); g.keyboard.press("n"); g.wait_for_timeout(3500); [(g.keyboard.press("ArrowRight"), g.wait_for_timeout(150)) for _ in range(7)]; print("sigue:", g.locator(".names h5").inner_text()); shot(g, "p5-siguiente", 300)
    g.mouse.move(600, 300); g.wait_for_timeout(4200); ok("los controles se esconden solos", "quiet" in g.locator(".player").get_attribute("class")); shot(g, "p6-limpio", 100)
    g.keyboard.press("Escape"); g.locator(".player").wait_for(state="detached"); shot(g, "p7-ficha", 1500); side(g, "Inicio"); ok("aparece en Seguir viendo", g.get_by_text("Seguir viendo").first.wait_for(timeout=20000) is None); shot(g, "p8-inicio", 2500)
    g.locator(".still").first.click(); g.locator(".player").wait_for(timeout=40000); shot(g, "p9-seguir", 3000); ok("sigue con el mismo archivo", g.evaluate("APP.playing.version.filename === APP.library.progressFor(APP.playing.videoID).file")); b.close()
print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
