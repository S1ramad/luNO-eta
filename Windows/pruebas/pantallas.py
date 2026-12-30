"""Recorre Luneta para Windows en un Chromium normal, contra el servidor de mentira.
Antes: node armar.mjs. Uso: python3 pruebas/pantallas.py [carpeta para las capturas]"""
import atexit, functools, http.server, os, re, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/luneta-win"; os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = http.server.ThreadingHTTPServer(("127.0.0.1", 7010), functools.partial(Quiet, directory=HERE + "/../salida/app")); threading.Thread(target=web.serve_forever, daemon=True).start()
back = subprocess.Popen([sys.executable, HERE + "/../../Pruebas/servidor.py"], stderr=subprocess.DEVNULL); atexit.register(back.kill); time.sleep(1)
FAKE = "http://127.0.0.1:7001"; notes = []

def start(p, w=1440, h=900, before="", **kw):
    b = p.chromium.launch(proxy={"server": os.environ["HTTPS_PROXY"], "bypass": "127.0.0.1,localhost"} if os.environ.get("HTTPS_PROXY") else None, args=["--disable-web-security", "--autoplay-policy=no-user-gesture-required", "--ignore-certificate-errors"])
    c = b.new_context(viewport={"width": w, "height": h}, locale="es-MX", **kw); c.add_init_script("window.PRUEBA = true;" + before)
    def back(route):
        r = route.request; u = re.sub(r"^https://[^/]+", FAKE, r.url)
        try: x = c.request.fetch(u, method=r.method, headers={k: v for k, v in r.headers.items() if k in ("authorization", "apikey", "content-type", "prefer")}, data=r.post_data_buffer, timeout=60000); route.fulfill(status=x.status, headers={"content-type": x.headers.get("content-type", "application/json"), "access-control-allow-origin": "*"}, body=x.body())
        except Exception as e: route.abort()
    c.route(re.compile(r"https://(tu-proyecto\.supabase\.co|tu-addon\.example\.com)/"), back)
    g = c.new_page(); g.on("pageerror", lambda e: notes.append("ERROR " + str(e))); g.on("console", lambda m: notes.append("consola: " + m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    g.goto("http://127.0.0.1:7010/index.html"); return b, g
def shot(g, name, wait=700): g.wait_for_timeout(wait); g.screenshot(path=f"{OUT}/{name}.jpg", type="jpeg", quality=80)
def ok(what, v): print(("bien  " if v else "MAL   ") + what); return v
def text(g, t): return g.get_by_text(t, exact=False).first
def side(g, t): g.locator(".side .item").get_by_text(t, exact=True).click()

if __name__ == "__main__":
    with sync_playwright() as p:
        b, g = start(p); shot(g, "01-entrar")
        g.get_by_role("button", name="Crear cuenta").click(); g.get_by_label("Tu correo").fill("kevin@prueba.mx"); g.get_by_label("Contraseña", exact=True).fill("una-clave-larga"); shot(g, "02-crear", 300)
        g.keyboard.press("Enter"); g.get_by_label("Código").wait_for(); g.get_by_label("Código").fill("11111111"); g.keyboard.press("Enter"); ok("código malo se explica", text(g, "no es correcto").wait_for(timeout=5000) is None); shot(g, "03-codigo", 200)
        g.get_by_label("Código").fill("12345678"); g.keyboard.press("Enter"); text(g, "¿Quién está viendo?").wait_for(); g.get_by_text("Agregar").click(); g.get_by_label("Nombre").fill("Kevin"); g.get_by_role("button", name="Avatar", exact=True).click(); shot(g, "04-perfil", 300)
        g.get_by_role("button", name="Cuarto", exact=True).click(); shot(g, "05-cuarto", 300); g.get_by_role("button", name="Avatar", exact=True).click(); g.get_by_role("button", name="Crear perfil").click(); g.locator(".person", has_text="Kevin").wait_for(); shot(g, "06-perfiles", 300); g.locator(".person", has_text="Kevin").click()
        g.locator(".hero .about").wait_for(timeout=40000); shot(g, "07-inicio", 5000); g.locator("main").first.evaluate("e => e.scrollTop = 900"); shot(g, "08-inicio-filas", 5000)
        side(g, "Géneros"); shot(g, "09-generos", 6000); side(g, "Todos"); shot(g, "10-catalogos", 4000); side(g, "Netflix"); shot(g, "11-netflix", 7000)
        g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator("main:not(.away) .grid .poster").first.wait_for(timeout=30000); shot(g, "12-buscar", 2500)
        g.locator("main:not(.away) .grid .poster").first.click(); g.get_by_role("button", name=re.compile("^(Ver T|Pegar mi link|Elige una versión)")).first.wait_for(timeout=40000); shot(g, "13-ficha", 3500); g.locator("main:not(.away)").evaluate("e => e.scrollTop = 700"); shot(g, "14-ficha-abajo", 2500)
        g.locator("main:not(.away) .round", has=g.locator("svg")).first.click(); g.keyboard.press("Escape"); ok("Esc regresa a la búsqueda", g.locator("main:not(.away)").get_attribute("data-page") == "buscar")
        side(g, "Mi lista"); shot(g, "15-milista", 1500); ok("el corazón guardó", g.locator("main:not(.away) .poster").count() == 1)
        g.locator("main:not(.away) .poster").first.click(button="right"); shot(g, "16-menu", 300); g.keyboard.press("Escape")
        g.locator(".me").click(); shot(g, "17-ajustes", 500); g.get_by_text("Mis aparatos").click(); shot(g, "18-aparatos", 900); g.keyboard.press("Escape"); g.keyboard.press("Escape"); ok("Esc cierra las ventanas una por una", g.locator(".veil").count() == 0)
        g.reload(wait_until="commit"); [shot(g, f"19-entrada-{i}", 400) for i in range(5)]; g.locator(".person", has_text="Kevin").wait_for(); shot(g, "20-pregunta", 1800); ok("al abrir pregunta quién está viendo", g.evaluate("!APP.profile")); ok("la entrada ya se quitó", g.locator("#entrada").count() == 0); g.locator(".person", has_text="Kevin").click(); g.locator(".hero .about").wait_for(timeout=40000); ok("y entra", True)
        b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
