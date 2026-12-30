"""La cámara lee un QR de TV y ese aparato entra; y las recomendaciones grandes se jalan con el dedo, el mouse y el trackpad. Uso: python3 pruebas/qr.py [carpeta]"""
import base64, json, subprocess, urllib.request
from pantallas import *
import pantallas
def call(body):
    r = urllib.request.Request(FAKE + "/functions/v1/qr", json.dumps(body).encode(), {"apikey": "x", "Content-Type": "application/json"}, method="POST")
    try: return json.loads(urllib.request.urlopen(r).read())
    except Exception as e: return {"mal": str(e)}
# El código se genera con el núcleo compartido: así se prueba también que abra la caja con el link
TV = subprocess.run(["node", "--input-type=module", "-e", """
import { build } from "./node_modules/esbuild/lib/main.js"; await build({ stdin: { contents: 'export { Ticket, invite, seal } from "./src/nucleo.js"; export { default as QR } from "qrcode-generator";', resolveDir: "." }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: "node_modules/.cache/qr-nucleo.mjs", logLevel: "error" });
const { Ticket, invite, seal, QR } = await import("./node_modules/.cache/qr-nucleo.mjs"), t = new Ticket(), i = invite(t.url), box = seal("https://ejemplo.mx/ñ/manifest.json", i), q = QR(0, "M"); q.addData(t.url); q.make(); const n = q.getModuleCount(), m = []; for (let y = 0; y < n; y++) m.push(Array.from({ length: n }, (_, x) => q.isDark(y, x) ? 1 : 0));
console.log(JSON.stringify({ code: t.code, secret: t.secret, abre: t.open(box), malos: [invite("https://x.mx"), invite("luneta://tv?c=1&k=2"), invite("luneta://entrar?code=abc"), invite(null)], m }));
"""], cwd=HERE + "/../../WebCore", capture_output=True, text=True); tv = json.loads(TV.stdout or sys.exit(TV.stderr))
CAMERA = """m => { const c = document.createElement("canvas"); c.width = 1280; c.height = 720; const g = c.getContext("2d"); window.ENSEÑA = null; setInterval(() => { g.fillStyle = "#445"; g.fillRect(0, 0, 1280, 720); g.fillStyle = "#" + (Math.random() * 99 | 0 + 10); g.fillRect(0, 0, 9, 9); const m = window.ENSENA; if (m) { const s = window.TAMANO || 5, n = m.length, x0 = 640 - n * s / 2, y0 = 360 - n * s / 2; g.fillStyle = "#fff"; g.fillRect(x0 - 4 * s, y0 - 4 * s, (n + 8) * s, (n + 8) * s); g.fillStyle = "#0B0D14"; m.forEach((r, y) => r.forEach((v, x) => { if (v) g.fillRect(x0 + x * s, y0 + y * s, s, s); })); } }, 60);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async o => { window.PIDIO = o; if (window.NIEGA) throw new DOMException("no", "NotAllowedError"); return c.captureStream(20); } }, configurable: true }); delete window.BarcodeDetector; }"""
now = g_ = None
def title(g): return g.locator(".hero .about:not([inert])").evaluate("e => (e.querySelector('h1.name') || e.querySelector('img')).textContent || e.querySelector('img').dataset.src")
def shown(g): return g.locator(".dot").evaluate_all("l => l.findIndex(x => x.classList.contains('on'))")
def pan(g, x0, y0, x1, y1, steps=12, wait=16, end=True):
    s = g.context.new_cdp_session(g); s.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
    for k in range(1, steps + 1): s.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * k / steps, "y": y0 + (y1 - y0) * k / steps}]}); g.wait_for_timeout(wait)
    if end: s.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    return s
if __name__ == "__main__":
    ok("la TV abre la caja con el link", tv["abre"] == "https://ejemplo.mx/ñ/manifest.json"); ok("rechaza códigos ajenos", tv["malos"] == [None] * 4); account(); call({"action": "start", "code": tv["code"], "secret": tv["secret"], "kind": "Tele"})
    with sync_playwright() as p:
        b, g = start(p, 393, 760); g.evaluate(CAMERA, 0)
        def qr(route):
            r = route.request; h = {k: v for k, v in r.headers.items() if k in ("authorization", "apikey", "content-type")}; x = g.context.request.fetch(FAKE + "/functions/v1/qr", method="POST", headers=h, data=r.post_data_buffer); route.fulfill(status=x.status, body=x.body(), content_type="application/json")
        g.route("http://127.0.0.1:7020/qr", qr); enter(g); g.wait_for_timeout(2500); shot(g, "q01-inicio")
        # Jalar la portada
        a = shown(g); s = pan(g, 330, 300, 190, 304, end=False); shot(g, "q02-jalando", 60); s.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); g.wait_for_timeout(700); ok(f"jalar pasa a la siguiente ({a} a {shown(g)})", shown(g) == a + 1); shot(g, "q03-siguiente", 300)
        ok("no abrió la ficha", g.locator("main:not(.away)").get_attribute("data-page") == "inicio"); pan(g, 60, 300, 260, 302); g.wait_for_timeout(700); ok("al otro lado regresa", shown(g) == a); pan(g, 300, 300, 262, 300, 10, 40); g.wait_for_timeout(700); ok("un jaloncito lento se arrepiente", shown(g) == a); pan(g, 300, 300, 230, 300, 2, 4); g.wait_for_timeout(700); ok(f"un deslizón corto y rápido sí pasa ({shown(g) - a})", shown(g) == a + 1)
        pan(g, 200, 420, 206, 120); g.wait_for_timeout(500); ok("hacia arriba mueve la página", g.locator("main").first.evaluate("e => e.scrollTop") > 100 and shown(g) == a + 1); g.locator("main").first.evaluate("e => e.scrollTop = 0"); g.wait_for_timeout(300); pan(g, 330, 560, 150, 560); g.wait_for_timeout(700); ok("jalar encima de los botones no los pica", g.locator("main:not(.away)").get_attribute("data-page") == "inicio" and shown(g) == a + 2)
        # La cámara
        g.locator(".scan").tap(); g.wait_for_timeout(900); shot(g, "q04-camara"); ok("pide la cámara de atrás", g.evaluate("PIDIO.video.facingMode.ideal") == "environment"); other = [r[:] for r in tv["m"]]; g.evaluate("m => ENSENA = m", other); g.get_by_text("Ya entraste en tu TV").wait_for(timeout=15000); shot(g, "q05-listo"); r = call({"action": "claim", "code": tv["code"], "secret": tv["secret"]}); ok("la TV recibe su pase", bool(r.get("token"))); print("   caja:", bool(r.get("box")))
        g.get_by_role("button", name="Listo").tap(); g.wait_for_timeout(300); ok("se cierra", not g.locator(".scanner").count()); g.locator(".scan").tap(); g.get_by_text("Ese código ya venció").wait_for(timeout=15000); shot(g, "q06-vencido"); g.go_back(); g.wait_for_timeout(400); ok("atrás cierra la cámara", not g.locator(".scanner").count())
        g.evaluate("window.NIEGA = true"); g.locator(".me").tap(); g.get_by_text("Ajustes").tap(); g.wait_for_timeout(500); g.get_by_text("Entrar en otro aparato con su QR").tap(); g.get_by_text("no puede usar la cámara").wait_for(timeout=5000); shot(g, "q07-negada"); b.close()
        # Mouse y trackpad
        b, g = start(p, 1366, 800, ua="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36"); enter(g); g.wait_for_timeout(2000); a = shown(g); g.mouse.move(900, 300); g.mouse.down(); g.mouse.move(600, 305, steps=8); g.mouse.up(); g.wait_for_timeout(700); ok("con el mouse también", shown(g) == a + 1); g.mouse.wheel(90, 0); g.mouse.wheel(60, 0); g.wait_for_timeout(600); ok("con el trackpad pasa solo una", shown(g) == a + 2); shot(g, "q08-compu"); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
