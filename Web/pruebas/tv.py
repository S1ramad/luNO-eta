import sys; from reproductor import *
MOCK=open(__file__.rsplit('/',1)[0]+'/castfalso.js' if '/' in __file__ else 'castfalso.js').read()
M4 = open('/tmp/luneta-larga.mp4','rb').read(); sent = []
import socketserver
class Mp4(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_GET(self):
        m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", "")); a = int(m[1]) if m else 0; b = min(int(m[2] or len(M4) - 1), len(M4) - 1) if m else len(M4) - 1; self.send_response(206 if m else 200); d = M4[a:b + 1]
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{len(M4)}")
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Content-Type", "video/mp4"); self.send_header("Content-Length", str(len(d))); self.end_headers()
        try: self.wfile.write(d)
        except Exception: pass
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 7031), Mp4).serve_forever, daemon=True).start()
import json
def rd(g, answer=None): g.route(re.compile(r"/luneta/tv$"), lambda r: (sent.append(json.loads(r.request.post_data)), r.fulfill(json=answer or {"url": "http://127.0.0.1:7031/film.mp4", "type": "application/x-mpegURL", "burned": False}, headers={"access-control-allow-origin": "*"})))
def film(g, start_=True):
    g.route(re.compile(r"localhost:7001/prueba\.mkv"), lambda r: r.continue_(url="http://127.0.0.1:7030/film.mkv")); enter(g); g.wait_for_timeout(800); tab(g,"Buscar"); g.get_by_label("Buscar películas y series").fill("breaking bad"); l = g.locator("main:not(.away) .grid .poster").first; l.wait_for(timeout=30000); g.wait_for_timeout(800); l.tap(); v = g.locator(".version").first; v.wait_for(timeout=40000); v.scroll_into_view_if_needed(); g.wait_for_timeout(400); v.tap(); g.wait_for_timeout(500); v.tap(); g.wait_for_function("document.querySelector('video.sample').currentTime>1.5", timeout=20000)
def wake(g,w,h):
    if g.locator(".player.quiet").count(): g.touchscreen.tap(w*.3,h*.25); g.wait_for_timeout(400)
if __name__ == "__main__":
  account()
  A = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"
  with sync_playwright() as p:
    w,h=1280,760; P=lambda: g.locator(".clock").inner_text(); V=lambda e: g.evaluate("(()=>{const v=document.querySelector('video.sample');return "+e+"})()")
    b, g = start(p, w, h, ua=A); g.add_init_script("window.chrome=window.chrome||{}"); g.reload(); g.route(re.compile("gstatic.com/cv/js"), lambda r: r.fulfill(body=MOCK, content_type="text/javascript")); rd(g); film(g); g.wait_for_timeout(1500); wake(g,w,h)
    g.get_by_label("Mandar a la TV").tap(); g.wait_for_timeout(2500); print("cast con el segundo audio", g.evaluate("LOG.slice(-1)")[0][:110], g.locator(".lejos").all_inner_texts(), sent)
    g.get_by_label("Audio").first.tap(); g.wait_for_timeout(400); shot(g,"tv-audio",100); print([x for x in g.locator(".panel .opt").all_inner_texts()]); g.locator(".panel .opt").filter(has_text="Ingl").first.tap(); g.wait_for_timeout(2500); print("otro audio", sent[-1], g.evaluate("LOG.slice(-1)")[0][:110], P(), g.locator(".lejos").all_inner_texts())
    g.evaluate("MEDIA.end('ERROR')"); g.wait_for_timeout(1500); print("error convertido", g.locator(".lejos").all_inner_texts()); b.close()
    # el primer audio va tal cual; si no abre, convertido
    b, g = start(p, w, h, ua=A); g.add_init_script("window.chrome=window.chrome||{}; window.BAD='raw'"); g.reload(); g.route(re.compile("gstatic.com/cv/js"), lambda r: r.fulfill(body=MOCK, content_type="text/javascript")); rd(g); film(g); g.wait_for_timeout(1000); wake(g,w,h); g.get_by_label("Audio").first.tap(); g.wait_for_timeout(300); g.locator(".panel .opt").filter(has_text="Ingl").first.tap(); g.wait_for_timeout(1200); g.get_by_label("Mandar a la TV").tap(); g.wait_for_timeout(3000); print("no pudo tal cual", g.evaluate("LOG.slice(-1)")[0][:110], g.locator(".lejos").all_inner_texts()); b.close()
    for n,w,h,u in (("tel",393,760,IPHONE),):
        for bad in (None, {"error":"fuera"}, {"url":"http://127.0.0.1:7031/no.txt","type":"x"}):
            b, g = start(p, w, h, ua=u); g.add_init_script("HTMLVideoElement.prototype.webkitShowPlaybackTargetPicker=function(){window.PICKED=(window.PICKED||0)+1};"); g.reload(); rd(g, bad)
            if bad and "url" in bad: g.route(re.compile("no.txt"), lambda r: r.fulfill(body="nada", content_type="text/plain"))
            film(g); g.wait_for_timeout(1500); wake(g,w,h); g.get_by_label("Mandar a la TV").tap(); g.wait_for_timeout(300); shot(g,"air-1",100); a=P(); g.locator(".panel .opt").first.tap(); g.wait_for_timeout(100); print(g.locator(".panel .opt").first.inner_text().replace("\n"," | ")); g.wait_for_timeout(5000); shot(g,"air-2" if not bad else "air-3",100); print("  después:", g.locator(".panel .opt").first.inner_text().replace("\n"," | "), a, P(), V("[v.src.slice(0,30), v.paused, v.disableRemotePlayback]"))
            if not bad: g.locator(".panel .opt").first.tap(); g.wait_for_timeout(300); print("  selector", g.evaluate("window.PICKED")); g.touchscreen.tap(w*.5,h*.12); g.wait_for_timeout(500); wake(g,w,h); g.get_by_label("Audio").first.tap(); g.wait_for_timeout(300); g.locator(".panel .opt").filter(has_text="Ingl").first.tap(); g.wait_for_timeout(3000); print("  cambia audio", sent[-1], P(), V("v.paused"), g.locator(".fail").count())
            b.close()
  print(notes)
