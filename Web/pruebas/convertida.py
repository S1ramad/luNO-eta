"""Un formato que el navegador no trae (HEVC en Chromium): se ve la copia convertida. Antes: node armar.mjs, /tmp/hevc.mkv y /tmp/hls1/full.m3u8."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from tv import *
HEVC = open('/tmp/hevc.mkv','rb').read()
def serve(r):
    m = re.match(r"bytes=(\d+)-(\d*)", r.request.headers.get("range", "")); a = int(m[1]) if m else 0; b_ = min(int(m[2] or len(HEVC)-1), len(HEVC)-1) if m else len(HEVC)-1
    r.fulfill(status=206 if m else 200, body=HEVC[a:b_+1], headers={"access-control-allow-origin":"*","access-control-expose-headers":"*","content-type":"video/x-matroska","content-range":f"bytes {a}-{b_}/{len(HEVC)}"})
def go(g):
    g.route(re.compile(r"localhost:7001/prueba\.mkv"), serve); g.route(re.compile(r"https://rd\.prueba/"), lambda r: r.fulfill(path="/tmp/hls1/" + r.request.url.split("/")[-1], headers={"access-control-allow-origin":"*"})); enter(g); g.wait_for_timeout(800); tab(g,"Buscar"); g.get_by_label("Buscar películas y series").fill("breaking bad"); l = g.locator("main:not(.away) .grid .poster").first; l.wait_for(timeout=30000); g.wait_for_timeout(800); l.tap(); v = g.locator(".version").first; v.wait_for(timeout=40000); v.scroll_into_view_if_needed(); g.wait_for_timeout(400); v.tap(); g.wait_for_timeout(500); v.tap()
account()
with sync_playwright() as p:
    w,h=1280,760; P=lambda: g.locator(".clock").inner_text(); V=lambda e: g.evaluate("(()=>{const v=document.querySelector('video.sample');return "+e+"})()")
    for bad in (None, {"error":"fuera"}, {"error":"no abrió"}):
        b,g=start(p,w,h,ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"); sent.clear(); rd(g, bad or {"url":"https://rd.prueba/full.m3u8","type":"application/x-mpegURL","burned":False}); go(g)
        if bad: g.locator(".fail").wait_for(timeout=20000); print("aviso:", g.locator(".fail").inner_text().split("\n")[0]); b.close(); continue
        g.wait_for_function("document.querySelector('video.sample').currentTime>3", timeout=25000); print("se ve", P(), V("[v.videoWidth,v.paused]"), sent); shot(g,"conv-1",300); wake(g,w,h)
        g.keyboard.press("ArrowRight"); g.keyboard.press("ArrowRight"); g.wait_for_timeout(2500); print("adelanta", P(), V("v.readyState"))
        wake(g,w,h); g.get_by_label("Audio").first.tap(); g.wait_for_timeout(400); print(g.locator(".panel .opt").all_inner_texts()); g.locator(".panel .opt").filter(has_text="Ingl").first.tap(); g.wait_for_timeout(4500); print("otro audio", P(), sent[-1], V("[v.paused,v.readyState]"))
        g.touchscreen.tap(w*.5,h*.12); g.wait_for_timeout(500); wake(g,w,h); g.get_by_label("Subtítulos").first.tap(); g.wait_for_timeout(400); g.locator(".panel .opt").nth(1).tap(); g.wait_for_timeout(4500); print("subtítulo del archivo", P(), sent[-1], V("[v.paused,v.readyState]")); g.keyboard.press("Escape"); g.keyboard.press("Escape"); g.wait_for_timeout(1000); print("al salir", V("[v.hidden, v.getAttribute('src')]")); b.close()
print(notes)
