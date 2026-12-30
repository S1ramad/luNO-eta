"""El reproductor de la página con un MKV de verdad (H.264, dos audios y subtítulos), con el dedo. Uso: python3 pruebas/reproductor.py [carpeta]"""
from pantallas import *
FILM = "/tmp/luneta-larga.mkv"
if not os.path.exists(FILM):
    open("/tmp/s.srt", "w").write("1\n00:00:02,000 --> 00:00:09,000\nHola mundo\n\n2\n00:01:00,000 --> 00:01:24,000\nSegundo aviso\n")
    subprocess.run("ffmpeg -v error -y -f lavfi -i testsrc2=s=1280x720:r=24000/1001:d=120 -f lavfi -i sine=440:d=120:r=48000 -f lavfi -i sine=880:d=120:r=48000 -i /tmp/s.srt -map 0:v -map 1:a -map 2:a -map 3 -c:v libx264 -preset veryfast -bf 3 -g 60 -b:v 2M -c:a aac -ac 2 -c:s srt -metadata:s:a:0 language=eng -metadata:s:a:1 language=spa -metadata:s:s:0 language=spa".split() + ["-metadata:s:a:1", "title=Español Latino", FILM], check=True)
class Film(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_GET(self):
        d = DATA; m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", "")); a = int(m[1]) if m else 0; b = min(int(m[2] or len(d) - 1), len(d) - 1) if m else len(d) - 1; self.send_response(206 if m else 200); d = d[a:b + 1]
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{len(DATA)}")
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Content-Length", str(len(d))); self.end_headers()
        try: self.wfile.write(d)
        except Exception: pass
DATA = open(FILM, "rb").read(); threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 7030), Film).serve_forever, daemon=True).start()
if __name__ == "__main__":
    account()
    with sync_playwright() as p:
        for k, w, h in (("p", 393, 760), ("q", 852, 393), ("r", 1024, 768)):
            b, g = start(p, w, h); got = []; g.on("request", lambda r: got.append(r.url)); g.route(re.compile(r"localhost:7001/prueba\.mkv"), lambda r: r.continue_(url="http://127.0.0.1:7030/film.mkv")); enter(g); tab(g, "Buscar"); g.get_by_label("Buscar películas y series").fill("breaking bad"); g.locator("main:not(.away) .grid .poster").first.wait_for(timeout=30000); g.locator("main:not(.away) .grid .poster").first.tap(); v = g.locator(".version", has_text="4K Latino").first; v.wait_for(timeout=40000); v.tap(); g.locator(".acts .pill").first.tap()
            t = lambda: g.evaluate("document.querySelector('video.sample').currentTime"); g.wait_for_function("document.querySelector('video.sample').currentTime > 1.5", timeout=15000); ok("reproduce el MKV", True); shot(g, k + "1", 300); ok("pide lo que un navegador puede leer", any("/stream/" in u and "web=1" in u for u in got))
            on = lambda: g.locator(".player:not(.quiet)").count() == 1; g.wait_for_timeout(3600); ok("los controles se esconden solos", not on()); shot(g, k + "2", 200); g.touchscreen.tap(w * .3, h * .3); g.wait_for_timeout(450); ok("un toque los enseña", on()); a = t(); g.touchscreen.tap(w * .85, h * .3); g.wait_for_timeout(80); g.touchscreen.tap(w * .85, h * .3); g.wait_for_timeout(500); ok("dos toques adelantan 10 s", 8 < t() - a < 13)
            g.touchscreen.tap(w * .3, h * .25); g.wait_for_timeout(450)
            if not on(): g.touchscreen.tap(w * .3, h * .25); g.wait_for_timeout(450)
            g.get_by_label("Pausar").tap(); g.wait_for_timeout(300); a = t(); g.wait_for_timeout(500); ok("pausa", t() == a); g.get_by_label("Subtítulos").tap(); shot(g, k + "3", 500); g.get_by_text("Español", exact=False).nth(0).tap(); g.wait_for_timeout(300); g.touchscreen.tap(w * .3, 60 if w < 700 else h * .3); g.wait_for_timeout(300)
            x = g.locator(".scrub").bounding_box(); g.mouse.move(x["x"] + 5, x["y"] + 18); g.mouse.down(); g.mouse.move(x["x"] + x["width"] * .5, x["y"] + 18, steps=6); g.wait_for_timeout(2500); shot(g, k + "4", 100); g.mouse.up(); g.get_by_label("Reproducir").tap(); g.wait_for_timeout(1500); ok("la línea de tiempo salta", 58 < t() < 66); shot(g, k + "5", 100); g.go_back(); g.wait_for_timeout(500); ok("atrás cierra el video", g.locator(".player").count() == 0); shot(g, k + "6", 500); b.close()
    print("\n".join(dict.fromkeys(notes)) or "sin errores en la página")
