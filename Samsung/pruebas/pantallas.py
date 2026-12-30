"""Recorre Luneta para Samsung con las teclas del control, en un Chromium, contra el servidor de mentira.
Antes: node armar.mjs. Uso: python3 pruebas/pantallas.py [carpeta para las capturas]"""
import atexit, functools, http.server, os, re, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/luneta-sam"; os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = http.server.ThreadingHTTPServer(("127.0.0.1", 7010), functools.partial(Quiet, directory=HERE + "/../salida/app")); threading.Thread(target=web.serve_forever, daemon=True).start()
back = subprocess.Popen([sys.executable, HERE + "/../../Pruebas/servidor.py"], stderr=subprocess.DEVNULL); atexit.register(back.kill); time.sleep(1)
FAKE = "http://127.0.0.1:7001"; notes, bad, asked = [], [], []
def ok(what, v):
    print(("bien  " if v else "MAL   ") + what)
    if not v: bad.append(what)

with sync_playwright() as p:
    b = p.chromium.launch(proxy={"server": os.environ["HTTPS_PROXY"], "bypass": "127.0.0.1,localhost"} if os.environ.get("HTTPS_PROXY") else None, args=["--disable-web-security", "--autoplay-policy=no-user-gesture-required", "--ignore-certificate-errors"])
    c = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-MX"); c.add_init_script("window.PRUEBA = true;")
    def go(route):
        r = route.request; u = re.sub(r"^https://[^/]+", FAKE, r.url)
        try: x = c.request.fetch(u, method=r.method, headers={k: v for k, v in r.headers.items() if k in ("authorization", "apikey", "content-type", "prefer")}, data=r.post_data_buffer, timeout=60000); route.fulfill(status=x.status, headers={"content-type": x.headers.get("content-type", "application/json"), "access-control-allow-origin": "*"}, body=x.body())
        except Exception: route.abort()
    c.route(re.compile(r"https://(tu-proyecto\.supabase\.co|tu-addon\.example\.com)/"), go)
    g = c.new_page(); g.on("request", lambda r: asked.append(r.url)); g.on("pageerror", lambda e: notes.append("ERROR " + str(e)))
    shot = lambda n, wait=600: (g.wait_for_timeout(wait), g.screenshot(path=f"{OUT}/{n}.jpg", type="jpeg", quality=80))
    def keys(*l):
        for k in l: g.keyboard.press({"ok": "Enter", "atras": "Escape", "ab": "ArrowDown", "ar": "ArrowUp", "der": "ArrowRight", "izq": "ArrowLeft"}[k]); g.wait_for_timeout(90)
    on = lambda: g.evaluate("(document.querySelector('.tap[data-on]') || {getAttribute(){}}).getAttribute('aria-label')")
    def until(label, key, n=14):
        for _ in range(n):
            if (on() or "").startswith(label): return True
            keys(key)
        return (on() or "").startswith(label)

    def image(kind):
        for k in ("ab", "ar"):
            for _ in range(12):
                if on() in ("Inicial", "Avatar", "Cuarto"): break
                keys(k)
        return until(kind, "der", 3) or until(kind, "izq", 3)

    # Entrar: una cuenta lista, sin perfiles
    import json, urllib.request
    login = json.load(urllib.request.urlopen(urllib.request.Request(FAKE + "/auth/v1/signup", json.dumps({"email": "kevin@prueba.mx", "password": "una-clave-larga", "code_challenge": "x", "code_challenge_method": "plain"}).encode(), {"apikey": "x", "content-type": "application/json"}))); assert login is not None
    s = json.load(urllib.request.urlopen(urllib.request.Request(FAKE + "/auth/v1/verify", json.dumps({"email": "kevin@prueba.mx", "token": "12345678", "type": "signup"}).encode(), {"apikey": "x", "content-type": "application/json"})))
    c.add_init_script("if (!localStorage.getItem('l.s.sesion')) localStorage.setItem('l.s.sesion', %s);" % json.dumps(json.dumps({"access": s["access_token"], "refresh": s["refresh_token"], "until": int(time.time() * 1000) + 3.6e6, "email": "kevin@prueba.mx"})))
    g.goto("http://127.0.0.1:7010/index.html"); g.get_by_text("Crear perfil").wait_for(); shot("01-sin-perfiles")
    keys("ok"); shot("02-perfil-nuevo"); g.keyboard.press("Enter"); g.keyboard.type("Kevin"); g.keyboard.press("Enter"); shot("03-nombre")
    ok("Avatar con el control", image("Avatar")); keys("ok"); shot("04-avatar"); keys("ab", "ab", "der", "der", "der", "der", "der", "ok"); shot("05-cabello"); keys(*["ab"] * 5); shot("06-accesorios"); keys("ok"); shot("07-lentes")
    until("Al azar", "ar") or until("Crear", "ar"); until("Crear", "izq", 2); keys("ok"); g.locator(".person").first.wait_for(); ok("se creó el perfil", g.locator(".person").count() == 1); shot("08-quien")
    ok("abajo está Editar", until("Editar", "ab", 2)); keys("ok"); shot("09-editar"); keys("ok"); shot("10-editor"); ok("empieza en Guardar", on() == "Guardar")
    image("Cuarto"); keys("ok"); keys("ab", "ab"); until("Comedor", "izq", 9) or until("Comedor", "der", 9); keys("ok"); shot("11-cuarto"); keys("atras"); shot("12-guardar-cambios"); keys("ok"); g.locator(".editor").wait_for(state="detached"); shot("13-guardado"); ok("se guardó el cambio", g.evaluate("APP.profiles[0].avatar.room") == "comedor")
    keys("atras"); ok("Atrás sale de editar", g.get_by_text("¿Quién está viendo?").count() == 1); until("Kevin", "ar", 2); keys("ok"); g.locator(".hero .acts").wait_for(timeout=60000); shot("14-inicio", 4000)

    # Menú de Seguir viendo con OK sostenido
    g.evaluate("""() => { const l = APP.manifest && Object.values(APP.lists)[0] || []; }""")
    def ficha(t): g.evaluate("t => { const p = NAV.stack[0]; NAV.push({ to: 'ficha', title: t }); }", t)
    bbad = {"id": "tt0903747", "kind": "series", "name": "Breaking Bad", "genres": [], "cast": [], "episodes": [], "platforms": []}
    ficha(bbad); g.locator(".version").first.wait_for(timeout=40000); shot("15-ficha", 3000)
    g.wait_for_timeout(1500); ok("nada viene escogido", g.locator(".version.chosen").count() == 0); keys("ok"); shot("16-versiones", 600); ok("no arranca sola", g.evaluate("!APP.playing")); ok("pide solo las del título", any("luneta=1" in x for x in asked))
    ok("está Buscar más opciones", until("Buscar más opciones", "der")); keys("ok"); shot("17-buscando", 300); g.wait_for_timeout(4500); shot("18-mas-opciones"); ok("se pidió la búsqueda larga", any("mas=1" in x for x in asked))
    ok("el control regresa a la primera", on() == "4K Latino"); keys("der", "ok"); shot("18b-escogida"); ok("queda marcada", g.locator(".version.chosen").count() == 1 and g.evaluate("!APP.playing")); g.wait_for_timeout(200); ok("el control sube al botón de ver", g.evaluate("!!document.querySelector('.acts .tap[data-on]')")); keys("ok"); g.wait_for_function("!!APP.playing", timeout=8000); picked = g.evaluate("APP.playing.version.filename || APP.playing.version.name"); ok("se reproduce lo que se escogió", True); shot("19-video", 4000)
    keys("atras"); g.wait_for_timeout(300); g.evaluate("if (APP.playing) APP.put({ playing: null })"); g.wait_for_timeout(400)
    vid = g.evaluate("() => { const e = NAV.top.kept.episodio; APP.save({ videoID: e.id, title: NAV.top.kept.ficha, episode: e, position: 900, duration: 3000, updated: Date.now(), deleted: false, file: %s }); return e.id; }" % json.dumps(picked))
    g.evaluate("NAV.go({ to: 'inicio' })"); g.locator("#seguir, .still").first.wait_for(timeout=20000); g.wait_for_timeout(2500); ok("llega a Seguir viendo", until("Seguir viendo", "ab", 6)); shot("20-seguir")
    g.keyboard.down("Enter"); g.wait_for_timeout(900); [g.keyboard.down("Enter") for _ in range(5)]; shot("21-menu", 100); g.keyboard.up("Enter"); g.wait_for_timeout(300); ok("el menú se queda al soltar OK", g.locator(".sheet").count() == 1); first = on(); keys("ab"); ok("y se puede bajar", g.locator(".sheet").count() == 1 and on() != first); shot("22-menu-abajo"); keys("atras"); ok("no quitó nada", g.evaluate("APP.library.continueWatching.length") == 1)
    keys("ok"); g.wait_for_function("!!APP.playing", timeout=40000); ok("Seguir viendo abre el mismo archivo", g.evaluate("APP.playing.version.filename || APP.playing.version.name") == picked and g.evaluate("APP.playing.videoID") == vid); ok("y lo pidió por su nombre", any("mismo=" in x for x in asked)); shot("23-siguiendo", 3000)
    g.evaluate("APP.put({ playing: null })"); g.wait_for_timeout(800); shot("24-ficha-siguiendo")
    # El archivo ya no está
    g.evaluate("() => { const e = NAV.top.kept.episodio; APP.save({ videoID: e.id, title: NAV.top.kept.ficha, episode: e, position: 900, duration: 3000, updated: Date.now(), deleted: false, file: 'ya-no-existe.mkv' }); NAV.go({ to: 'inicio' }); }"); g.wait_for_timeout(2500); until("Seguir viendo", "ab", 6); keys("ok"); g.get_by_text("ya no está").wait_for(timeout=60000); shot("25-ya-no-esta"); ok("si ya no está, deja escoger", g.evaluate("!APP.playing"))
    # Buscar en lo que me gusta
    g.evaluate("NAV.push({ to: 'gustos' })"); g.wait_for_timeout(7000); shot("25b-gustos"); keys("ok"); keys("ar"); ok("arriba está el buscador", on() == "Buscar películas y series"); keys("ok"); g.keyboard.type("breaking"); g.wait_for_timeout(3500); shot("25c-buscado"); g.keyboard.press("Enter"); g.wait_for_timeout(300)
    until("Breaking Bad", "ab", 2); keys("ok"); shot("25d-escogido"); ok("se escoge lo buscado", g.locator(".poster.chosen, .chosen").count() >= 1); until("Listo", "ar", 3); keys("ok"); g.wait_for_timeout(600); ok("se guardan los dos", g.evaluate("APP.tastes.length") == 2)
    # Al abrir otra vez: la luna y ¿Quién está viendo?
    g.reload(wait_until="commit")
    for i in range(6): shot(f"26-entrada-{i}", 350)
    g.locator(".person").first.wait_for(); g.wait_for_timeout(1500); ok("al abrir pregunta quién está viendo", g.evaluate("!APP.profile") and on() == "Kevin"); ok("la entrada ya se quitó", g.locator("#entrada").count() == 0); shot("27-pregunta"); keys("ok"); g.locator(".hero .acts").wait_for(timeout=60000); ok("y regresa lo suyo", g.evaluate("APP.library.continueWatching.length") == 1)
    g.evaluate("APP.away(); APP.back()"); ok("si vuelve luego luego no pregunta", g.evaluate("!!APP.profile")); g.evaluate("APP.left = Date.now() - 700000; APP.back()"); g.wait_for_timeout(500); ok("si vuelve después de un rato sí", g.evaluate("!APP.profile"))
    # Entrar con correo
    g.evaluate("APP.signOut()"); g.get_by_text("Entrar con correo").wait_for(timeout=20000); g.wait_for_timeout(800); shot("28-qr"); ok("el QR sigue y está Entrar con correo", on() == "Entrar con correo"); keys("ok"); shot("29-correo"); keys("ok"); g.keyboard.type("kevin@prueba.mx"); shot("30-escribiendo"); keys("ok"); ok("sigue la contraseña", on() == "Tu contraseña"); keys("ok"); g.keyboard.type("no-es"); keys("ok"); ok("y luego Entrar", on() == "Entrar"); keys("ok"); g.wait_for_timeout(1500); ok("clave mala se explica", g.locator(".bad").count() == 1); shot("31-mala")
    until("Tu contraseña", "ar", 3); keys("ok"); g.keyboard.press("Control+a"); g.keyboard.type("una-clave-larga"); keys("ok", "ok"); g.locator(".person").first.wait_for(timeout=20000); ok("entró con correo", g.evaluate("APP.email") == "kevin@prueba.mx"); shot("32-dentro")
    b.close()
print("\n".join(dict.fromkeys(notes)) or "sin errores en la página"); print(f"{len(bad)} mal" if bad else "todo bien")
