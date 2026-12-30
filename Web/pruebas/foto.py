"""Poner, acomodar y quitar la foto del perfil. Uso: python3 pruebas/foto.py [carpeta]"""
from pantallas import *; from PIL import Image, ImageDraw
def make(path, w, h):
    i = Image.new("RGB", (w, h), "#2a7"); d = ImageDraw.Draw(i); d.ellipse((w * .3, h * .15, w * .7, h * .15 + w * .4), fill="#fc9"); d.ellipse((w * .1, h * .15 + w * .42, w * .9, h * .15 + w * 1.3), fill="#234"); i.save(path, quality=92)
if __name__ == "__main__":
    make("/tmp/f1.jpg", 3024, 4032); account()
    with sync_playwright() as p:
        b, g = start(p, 393, 852); enter(g); g.locator(".me").tap(); g.wait_for_timeout(400); g.get_by_text("Ajustes").first.tap(); g.wait_for_timeout(600); g.get_by_text("Editar perfil").first.tap(); g.wait_for_timeout(700)
        with g.expect_file_chooser() as f: g.get_by_role("button", name="Foto", exact=True).tap()
        f.value.set_files("/tmp/f1.jpg"); g.locator(".profile .who img").wait_for(timeout=8000); src = lambda: g.locator(".profile .who img").get_attribute("src"); a = src(); ok(f"la foto se recorta y queda chica: {len(a)} letras", a.startswith("data:image/jpeg") and len(a) < 60000); shot(g, "foto1", 400)
        g.locator(".choice.photo input").evaluate("e => { e.value = 2; e.dispatchEvent(new Event('input', { bubbles: true })); }"); g.wait_for_timeout(200); z = src(); ok("se acerca", z != a); x = g.locator(".movable").bounding_box(); g.mouse.move(x["x"] + 60, x["y"] + 60); g.mouse.down(); g.mouse.move(x["x"] + 30, x["y"] + 30, steps=4); g.mouse.up(); g.wait_for_timeout(200); ok("se acomoda arrastrando", src() != z); shot(g, "foto2", 200)
        g.get_by_role("button", name="Guardar").tap(); g.wait_for_timeout(1500); ok("se guardó", g.evaluate("!!APP.profile.photo && APP.profiles.find(p => p.id === APP.profile.id).photo === APP.profile.photo")); keep = g.evaluate("APP.profile.photo")
        g.reload(); g.locator(".person").first.wait_for(timeout=30000); g.wait_for_timeout(3800); ok("al abrir otra vez sigue", g.locator(".person .avatar img").first.get_attribute("src") == keep); shot(g, "foto3", 100); g.locator(".person").first.tap(); g.wait_for_timeout(3000)
        g.evaluate("APP.saveTastes ? APP.saveTastes([]) : 0"); g.wait_for_timeout(800); g.evaluate("APP.loadProfiles()"); g.wait_for_timeout(600); ok("cambiar gustos no la toca", g.evaluate("APP.profile.photo") == keep)
        g.locator(".me").tap(); g.wait_for_timeout(400); g.get_by_text("Ajustes").first.tap(); g.wait_for_timeout(600); g.get_by_text("Editar perfil").first.tap(); g.wait_for_timeout(600); g.get_by_role("button", name="Avatar", exact=True).tap(); g.get_by_role("button", name="Guardar").tap(); g.wait_for_timeout(1500); ok("se puede quitar", g.evaluate("!APP.profile.photo && !!APP.profile.avatar")); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores")
