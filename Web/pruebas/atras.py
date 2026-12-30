"""El botón de atrás del navegador, en cada sección. Uso: python3 pruebas/atras.py"""
from pantallas import *
if __name__ == "__main__":
    account()
    with sync_playwright() as p:
        for w, h in ((393, 760), (1000, 400)):
            b, g = start(p, w, h); enter(g); g.wait_for_timeout(1200); here = lambda: g.locator("main:not(.away)").get_attribute("data-page")
            for t in ("Catálogos", "Mi lista", "Buscar"): tab(g, t); g.wait_for_timeout(700); was = here(); g.go_back(); g.wait_for_timeout(700); ok(f"{t}: {was} → {here()}", was != "inicio" and here() == "inicio")
            tab(g, "Catálogos"); g.locator(".tile", has_text="Netflix").tap(); g.wait_for_timeout(3000); g.go_back(); g.wait_for_timeout(600); ok("de Netflix a Inicio", here() == "inicio"); g.locator("main:not(.away) .hero .acts .pill").first.tap(); g.wait_for_timeout(1500); f = here(); g.go_back(); g.wait_for_timeout(600); ok(f"de {f} a Inicio", f == "ficha" and here() == "inicio")
            tab(g, "Buscar"); g.get_by_label("Buscar películas y series").fill("breaking"); g.locator("main:not(.away) .grid .poster").first.wait_for(timeout=30000); g.locator("main:not(.away) .grid .poster").first.tap(); g.wait_for_timeout(1500); f = here(); g.go_back(); g.wait_for_timeout(600); ok(f"de {f} a lo buscado", here() == "buscar"); g.go_back(); g.wait_for_timeout(700); ok("y de ahí a Inicio", here() == "inicio"); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores")
