"""Recorre Luneta web en teléfono, iPad y pantalla del carro, contra el servidor de mentira. Antes: node armar.mjs. Uso: python3 pruebas/pantallas.py [carpeta]"""
import atexit, functools, http.server, os, re, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/luneta-web"; os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = http.server.ThreadingHTTPServer(("127.0.0.1", 7020), functools.partial(Quiet, directory=HERE + "/../salida")); threading.Thread(target=web.serve_forever, daemon=True).start()
back = subprocess.Popen([sys.executable, HERE + "/../../Pruebas/servidor.py"], stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL); atexit.register(back.kill); time.sleep(1)
FAKE = "http://127.0.0.1:7001"; notes = []; asked = []
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1"
def start(p, w, h, ua=IPHONE, **kw):
    b = p.chromium.launch(proxy={"server": os.environ["HTTPS_PROXY"], "bypass": "127.0.0.1,localhost"} if os.environ.get("HTTPS_PROXY") else None, args=["--disable-web-security"])
    c = b.new_context(viewport={"width": w, "height": h}, locale="es-MX", has_touch=True, is_mobile=True, bypass_csp=True, user_agent=ua, ignore_https_errors=True, device_scale_factor=kw.pop("scale", 1), **kw); c.add_init_script("window.PRUEBA = true;")
    def back(route):
        r = route.request; asked.append(r.url); u = re.sub(r"^https://[^/]+", FAKE, r.url)
        try: x = c.request.fetch(u, method=r.method, headers={k: v for k, v in r.headers.items() if k in ("authorization", "apikey", "content-type", "prefer")}, data=r.post_data_buffer, timeout=60000); route.fulfill(status=x.status, body=x.body(), content_type=x.headers.get("content-type", "application/json"))
        except Exception as e: route.abort()
    c.route(re.compile(r"https://(tu-proyecto\.supabase\.co|tu-addon\.example\.com)/"), back)
    g = c.new_page(); g.on("pageerror", lambda e: notes.append("ERROR " + str(e))); g.on("console", lambda m: notes.append("consola: " + m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    g.on("request", lambda r: asked.append(r.url)); g.goto("http://127.0.0.1:7020/index.html"); return b, g
def shot(g, name, wait=700): g.wait_for_timeout(wait); g.screenshot(path=f"{OUT}/{name}.jpg", type="jpeg", quality=80)
def ok(what, v): print(("bien  " if v else "MAL   ") + what, flush=True); return v
def tab(g, t): g.locator(".side .item").get_by_text(t, exact=True).tap()
def enter(g):
    g.wait_for_timeout(3600); g.get_by_label("Tu correo").fill("kevin@prueba.mx"); g.get_by_label("Contraseña", exact=True).fill("una-clave-larga"); g.get_by_role("button", name="Iniciar sesión").tap(); g.get_by_text("¿Quién está viendo?").wait_for(timeout=15000)
    g.wait_for_timeout(1500)
    if not g.locator(".person", has_text="Kevin").count(): g.get_by_text("Agregar").tap(); g.get_by_label("Nombre").fill("Kevin"); g.get_by_role("button", name="Crear perfil").tap(); g.wait_for_timeout(500)
    g.locator(".person", has_text="Kevin").first.tap(); g.locator(".hero .about").wait_for(timeout=40000)

def account():
    import json, urllib.request
    def call(path, body): urllib.request.urlopen(urllib.request.Request(FAKE + path, json.dumps(body).encode(), {"apikey": "x", "Content-Type": "application/json"}, method="POST")).read()
    call("/auth/v1/signup", {"email": "kevin@prueba.mx", "password": "una-clave-larga", "code_challenge": "x", "code_challenge_method": "s256"}); call("/auth/v1/verify", {"email": "kevin@prueba.mx", "token": "12345678", "type": "signup"})

if __name__ == "__main__":
    account()
    with sync_playwright() as p:
        b, g = start(p, 393, 760); shot(g, "t01-entrar", 3700); g.get_by_label("Tu correo").fill("kevin@prueba.mx"); g.get_by_label("Contraseña", exact=True).fill("mal-escrita"); g.get_by_role("button", name="Iniciar sesión").tap(); ok("contraseña mala se explica", g.get_by_text("no son correctos").wait_for(timeout=6000) is None); enter(g)
        shot(g, "t02-inicio", 5000); g.locator("main").first.evaluate("e => e.scrollTop = 700"); shot(g, "t03-filas", 4000); tab(g, "Catálogos"); shot(g, "t04-catalogos", 3500); g.locator(".tile", has_text="Netflix").tap(); shot(g, "t05-netflix", 5000)
        tab(g, "Buscar"); shot(g, "t06-buscar", 3000); g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator("main:not(.away) .grid .poster").first.wait_for(timeout=30000); shot(g, "t07-hallado", 2500)
        g.locator("main:not(.away) .grid .poster").first.tap(); g.locator(".version").first.wait_for(timeout=40000); shot(g, "t08-ficha", 3000); ok("pide lo que un navegador puede leer", any("/stream/" in u and "web=1" in u for u in asked)); g.locator("main:not(.away)").evaluate("e => e.scrollTop = 600"); shot(g, "t09-ficha-abajo", 2500)
        g.go_back(); g.wait_for_timeout(600); ok("atrás regresa a la búsqueda", g.locator("main:not(.away)").get_attribute("data-page") == "buscar"); g.locator(".me").tap(); shot(g, "t10-menu", 400); g.get_by_text("Ajustes").tap(); shot(g, "t11-ajustes", 600); g.get_by_role("button", name="Cerrar").first.tap(); g.wait_for_timeout(300)
        b.close()
        for name, w, h in (("i", 1024, 1366), ("h", 1366, 1024), ("c", 960, 540), ("a", 852, 393)):
            b, g = start(p, w, h); enter(g); shot(g, name + "02-inicio", 5000); g.locator("main").first.evaluate("e => e.scrollTop = 600"); shot(g, name + "03-filas", 3500); tab(g, "Catálogos"); shot(g, name + "04-catalogos", 3000)
            tab(g, "Buscar"); g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator("main:not(.away) .grid .poster").first.wait_for(timeout=30000); g.locator("main:not(.away) .grid .poster").first.tap(); g.locator(".version").first.wait_for(timeout=40000); shot(g, name + "08-ficha", 3000); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
