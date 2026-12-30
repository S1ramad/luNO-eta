"""El link del addon se pega una vez y llega solo a los otros aparatos de la cuenta."""
from pantallas import *
G = "https://addon-de-prueba.invalid"
if __name__ == "__main__":
    account()
    with sync_playwright() as p:
        def device(w, h):
            b, g = start(p, w, h); g.context.route(re.compile(r"https://addon-de-prueba\.invalid/"), lambda r: r.fulfill(status=200, body=g.context.request.fetch(FAKE + r.request.url[len(G):]).body(), content_type="application/json")); return b, g
        mine = lambda g: g.evaluate("[localStorage.getItem('l.s.addon'), localStorage.getItem('l.addonDeCuenta')]")
        def settings(g): g.locator(".me").tap(); g.get_by_text("Ajustes").tap(); g.wait_for_timeout(500)
        def again(g): g.reload(); g.wait_for_timeout(3600); g.locator(".person", has_text="Kevin").first.tap(); g.locator(".hero .about").wait_for(timeout=40000); g.wait_for_timeout(2500)
        a, ga = device(393, 760); enter(ga); ok("empieza sin link", mine(ga)[0] is None); settings(ga); ga.get_by_label("Link de tu addon").fill(G + "/manifest.json"); ga.keyboard.press("Enter"); ga.locator(".veil").wait_for(state="detached", timeout=20000); ok("se pega en uno", mine(ga) == [G, "1"])
        c, gc = device(1024, 768); enter(gc); gc.wait_for_timeout(1500); ok("el otro lo recibe al entrar", mine(gc) == [G, "1"]); settings(gc); ok("y lo dice", gc.get_by_text("llega solo a tus otros aparatos").count() == 1); shot(gc, "addon", 300)
        gc.get_by_text("Quitar mi link").first.tap(); gc.wait_for_timeout(500); gc.get_by_text("Quitar mi link").last.tap(); gc.wait_for_timeout(1500); ok("se quita", mine(gc)[0] is None); again(ga); ok("y se quita en el primero", mine(ga)[0] is None)
        ga.evaluate("localStorage.setItem('l.s.addon','%s')" % G); again(ga); ok("uno pegado antes de este cambio se sube solo", mine(ga) == [G, "1"]); gc.get_by_role("button", name="Cerrar").first.tap(); again(gc); ok("y llega al otro", mine(gc) == [G, "1"]); a.close(); c.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
