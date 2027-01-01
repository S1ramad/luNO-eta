"""Servidor de mentira para las pruebas.

Addon: usa los catálogos públicos y agrega dos videos de prueba propios.
Cuentas: imita lo que la app usa de Supabase, en memoria. El código siempre es 12345678 y el botón del correo trae code=boton-prueba. kevin@prueba.mx es administrador e invitado.
Los permisos de verdad se prueban aparte, con Postgres.
"""
import argparse, base64, copy, hashlib, json, os, re, threading, time, urllib.request, uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit

REAL = "https://tu-addon.example.com"
HERE = os.path.dirname(os.path.abspath(__file__))

LOCK, OTPS, TOKENS, REFRESH, QR, PASSES = threading.Lock(), {}, {}, {}, {}, {}
ADDONS = {}
USERS = {}  # correo -> {password, confirmed}
BLOCKED = set()
SESSIONS, DEVICES, GUESTS = {}, [], {"kevin@prueba.mx": None}
DB = {"profiles": [], "likes": [], "progress": [], "history": []}
KEYS = {"likes": "title_id", "progress": "video_id", "history": "id"}

# Independent, local-only Stremio fixture. Never accepts real credentials.
STREMIO = {"items": {}, "sessions": {}, "links": {}, "failures": {}}
STREMIO_USERS = {"test@stremio.local": "test-password", "other@stremio.local": "test-password"}
PREVIEW = False

def preview_catalog(path, host):
    """Self-contained sample data for the local development preview."""
    art = f"http://{host}/__mock/preview-poster.svg"
    movie = {"id": "tt0000001", "type": "movie", "name": "Película de prueba", "description": "Video local de prueba.",
             "poster": art, "background": art}
    episode = {"id": "tt0000002:1:1", "season": 1, "episode": 1, "title": "Episodio de prueba"}
    series = {"id": "tt0000002", "type": "series", "name": "Serie de prueba", "videos": [episode], "poster": art, "background": art}
    if path == "/manifest.json":
        return {"id": "local.preview", "name": "Vista previa", "version": "1.0.0",
                "resources": ["catalog", "meta", "stream"],
                "catalogs": [{"type": "movie", "id": "local", "name": "Pruebas · Películas"},
                             {"type": "series", "id": "local", "name": "Pruebas · Series"}]}
    if path.startswith("/catalog/"): return {"metas": [series if "/series/" in path else movie]}
    if path.startswith("/meta/"): return {"meta": series if "/series/" in path else movie}
    if path.startswith("/stream/"):
        return {"streams": [{"name": "1080p Latino", "description": "1080p WEB-DL AAC 🇲🇽 🇺🇸 💾 4.1 GB",
                             "url": f"http://{host}/__mock/prueba.mp4",
                             "behaviorHints": {"filename": "prueba.mp4", "videoSize": 4100000000}},
                            {"name": "[TB+] Torrentio", "description": "2160p DV HDR10+ REMUX HEVC Atmos 🇲🇽 🇺🇸",
                             "url": f"http://{host}/__mock/prueba.mkv",
                             "behaviorHints": {"filename": "prueba.mkv", "videoSize": 78420000000}}]}
    if path.startswith("/luneta/saltos/"): return {"skips": []}
    if path.startswith(("/popular", "/search/", "/luneta/buscar/")): return {"results": [movie], "people": []}
    return {}

def stremio(method, body):
    def error(message, code=1):
        return {"error": {"message": message, "code": code}}

    def result(value):
        return {"result": copy.deepcopy(value)}

    if method == "reset":
        STREMIO["items"].clear(); STREMIO["sessions"].clear()
        STREMIO["links"].clear(); STREMIO["failures"].clear()
        return 200, result(True)
    if method == "fail":
        target = body.get("method")
        if target not in ("login", "getUser", "logout", "datastoreMeta", "datastoreGet", "datastorePut"):
            return 400, error("Invalid failure target")
        STREMIO["failures"][target] = {"count": max(0, int(body.get("count", 1))),
                                        "status": int(body.get("status", 200)),
                                        "message": str(body.get("message", "Injected failure"))}
        return 200, result(True)
    if method == "seed":
        email, items = body.get("email"), body.get("items")
        if email not in STREMIO_USERS or not isinstance(items, list) or any(
            not isinstance(i, dict) or not isinstance(i.get("_id"), str) or not isinstance(i.get("_mtime"), str)
            for i in items
        ):
            return 400, error("Invalid seed")
        STREMIO["items"][email] = {i["_id"]: copy.deepcopy(i) for i in items}
        return 200, result(True)
    if method == "approve":
        code, email = body.get("code"), body.get("email")
        if code not in STREMIO["links"] or email not in STREMIO_USERS:
            return 400, error("Invalid link")
        STREMIO["links"][code] = stremio_session(email)
        return 200, result(True)
    failure = STREMIO["failures"].get(method)
    if failure and failure["count"] > 0:
        failure["count"] -= 1
        return failure["status"], error(failure["message"], 42)
    if method == "login":
        email = body.get("email")
        if email not in STREMIO_USERS or STREMIO_USERS[email] != body.get("password"):
            return 200, error("Invalid credentials")
        return 200, result(stremio_session(email))
    email = STREMIO["sessions"].get(body.get("authKey"))
    if not email:
        return 200, error("Session invalid", 2)
    if method == "getUser":
        return 200, result({"_id": uid(email), "email": email})
    if method == "addonCollectionGet":
        return 200, result({"addons": [
            {"transportUrl": "https://v3-cinemeta.strem.io/manifest.json", "manifest": {"name": "Cinemeta"}},
            {"transportUrl": "https://torrentio.example/config/manifest.json", "manifest": {"name": "Torrentio"}}
        ]})
    if method == "logout":
        del STREMIO["sessions"][body["authKey"]]
        return 200, result({"success": True})
    if method not in ("datastoreMeta", "datastoreGet", "datastorePut"):
        return 404, error("Unknown method")
    if body.get("collection") != "libraryItem":
        return 200, error("Invalid collection")
    items = STREMIO["items"].setdefault(email, {})
    if method == "datastoreMeta":
        return 200, result([[i["_id"], int(when(i["_mtime"]).timestamp() * 1000)] for i in items.values()])
    if method == "datastoreGet":
        ids = body.get("ids", [])
        if not isinstance(ids, list):
            return 200, error("Invalid ids")
        return 200, result(list(items.values()) if body.get("all") else [items[i] for i in ids if i in items])
    changes = body.get("changes")
    if not isinstance(changes, list) or any(
        not isinstance(i, dict) or not isinstance(i.get("_id"), str) or not isinstance(i.get("_mtime"), str)
        or not isinstance(i.get("state"), dict) for i in changes
    ):
        return 200, error("Invalid changes")
    try:
        for item in changes: when(item["_mtime"])
    except (ValueError, TypeError):
        return 200, error("Invalid modification time")
    for item in changes: items[item["_id"]] = copy.deepcopy(item)
    return 200, result({"success": True})

def stremio_session(email):
    key = str(uuid.uuid4())
    STREMIO["sessions"][key] = email
    return {"authKey": key, "user": {"_id": uid(email), "email": email}}
uid = lambda e: str(uuid.uuid5(uuid.NAMESPACE_DNS, e))
now = lambda: datetime.now(timezone.utc).isoformat()
when = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))

def login(email, life=3600):
    n = len(SESSIONS); body = base64.urlsafe_b64encode(json.dumps({"sub": uid(email), "n": n}).encode()).decode().rstrip("=")
    a, r = f"x.{body}.x", f"renovar-{n}"
    USERS.setdefault(email, {"password": None}); USERS[email]["confirmed"] = True
    SESSIONS[a] = r; TOKENS[a] = (email, time.time() + life); REFRESH[r] = email
    return {"access_token": a, "refresh_token": r, "expires_in": life, "token_type": "bearer", "user": {"email": email}}

def cloud(method, path, q, h, body):
    """Regresa (estado, respuesta)."""
    if not h.get("apikey"): return 401, {"message": "sin clave"}
    bad = lambda c, code: (c, {"code": c, "error_code": code, "msg": code})
    if path == "/functions/v1/qr":
        act, c = body["action"], body["code"]; row = QR.get(c)
        if row and time.time() - row["at"] > 300: QR.pop(c); row = None
        if act == "start": QR[c] = {"secret": body["secret"], "kind": body["kind"], "token": None, "box": None, "at": time.time()}; return 200, {"seconds": 300}
        if not row or (act == "claim" and row["secret"] != body["secret"]): return bad(410, "qr_expired")
        if act == "claim":
            if not row["token"]: return 200, {}
            QR.pop(c); return 200, {"token": row["token"], "box": row["box"]}
        me = TOKENS.get(h.get("Authorization", "").removeprefix("Bearer "), (None, 0))[0]
        if not me: return bad(401, "signed_out")
        if row["token"]: return bad(410, "qr_expired")
        if act == "approve": row["token"] = "pase-" + str(uuid.uuid4()); row["box"] = body.get("box"); PASSES[row["token"]] = me
        return 200, {"kind": row["kind"]}
    if path == "/auth/v1/verify" and "token_hash" in body:
        me = PASSES.pop(body["token_hash"], None); return (200, login(me)) if me else bad(403, "otp_expired")
    if path in ("/auth/v1/signup", "/auth/v1/recover", "/auth/v1/resend"):
        e = body["email"]
        if "@" not in e: return bad(400, "validation_failed")
        if e.startswith("lleno"): return bad(429, "over_email_send_rate_limit")
        u = USERS.get(e)
        if path.endswith("signup"):
            if len(body["password"]) < 6: return bad(422, "weak_password")
            if u and u.get("confirmed"): return 200, {"id": uid(e), "email": e, "identities": []}
            USERS[e] = {"password": body["password"], "confirmed": False}
        OTPS[e] = (body["code_challenge"], body["code_challenge_method"], "recovery" if path.endswith("recover") else "signup")
        return 200, {"id": uid(e), "email": e, "identities": [{"provider": "email"}]} if path.endswith("signup") else {}
    if path == "/auth/v1/token" and q["grant_type"] == "password":
        u = USERS.get(body["email"])
        if not u or not u["password"] or u["password"] != body["password"]: return bad(400, "invalid_credentials")
        return (200, login(body["email"])) if u["confirmed"] else bad(400, "email_not_confirmed")
    if path == "/auth/v1/settings": return 200, {"external": {"google": True, "email": True}}
    if path == "/auth/v1/verify":
        if body["token"] != "12345678" or OTPS.get(body["email"], (0, 0, ""))[2] != body["type"]: return bad(403, "otp_expired")
        OTPS.pop(body["email"]); return 200, login(body["email"])
    if path == "/auth/v1/token" and q["grant_type"] == "pkce":
        v = body["code_verifier"]; s256 = base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).decode().rstrip("=")
        email = next((e for e, (c, m, _) in OTPS.items() if c == (s256 if m == "s256" else v)), None)
        return (200, login(email)) if email and body["auth_code"] == "boton-prueba" else bad(400, "bad_code_verifier")
    if path == "/auth/v1/token":
        email = REFRESH.pop(body["refresh_token"], None); return (200, login(email)) if email else bad(400, "validation_failed")
    email, until = TOKENS.get(h.get("Authorization", "").removeprefix("Bearer "), (None, 0))
    if until < time.time(): return 401, {"message": "JWT expired"}
    if path == "/prueba/vencer": TOKENS.clear(); return 200, {}
    if path == "/prueba/cerrar": TOKENS.clear(); REFRESH.clear(); return 200, {}
    if path == "/auth/v1/logout": return 204, None
    if path == "/auth/v1/user":
        if USERS[email]["password"] == body["password"]: return bad(422, "same_password")
        USERS[email]["password"] = body["password"]; return 200, {"email": email}
    token = h.get("Authorization").removeprefix("Bearer "); boss = email == "kevin@prueba.mx"; rpc = path.removeprefix("/rest/v1/rpc/")
    if rpc == "touch_device":
        if body["p_id"] in BLOCKED: return bad(400, "session_closed device_blocked")
        DEVICES[:] = [d for d in DEVICES if (d["user"], d["id"]) != (email, body["p_id"])]
        DEVICES.append({"user": email, "token": token, "id": body["p_id"], "kind": body["p_kind"], "system": body["p_system"], "app": body["p_app"], "last_seen": now(), "profile": next((p["name"] for p in DB["profiles"] if p["id"] == body.get("p_profile")), None)}); return 200, boss
    if rpc == "close_device":
        if body["p_user"] != uid(email) and not boss: return 403, {"code": "42501", "message": "not_allowed"}
        for d in [d for d in DEVICES if uid(d["user"]) == body["p_user"] and d["id"] == body["p_id"]]: DEVICES.remove(d); TOKENS.pop(d["token"], None); REFRESH.pop(SESSIONS[d["token"]], None)
        return 204, None
    if rpc.startswith("hub_"):
        if not boss: return 403, {"code": "42501", "message": "not_allowed"}
        if rpc == "hub_accounts": return 200, [{"email": e, "note": GUESTS.get(e), "invited": e in GUESTS, "user_id": uid(e) if e in USERS else None, "admin": e == "kevin@prueba.mx", "last_seen": max([d["last_seen"] for d in DEVICES if d["user"] == e], default=None), "devices": [{k: d[k] for k in ("id", "kind", "system", "app", "last_seen", "profile")} | {"blocked": d["id"] in BLOCKED} for d in DEVICES if d["user"] == e]} for e in sorted({*USERS, *GUESTS})]
        if rpc == "hub_usage": return 200, {"accounts": 3, "hours_watched": 41.5, "top": [{"accounts": 2, "title": {"id": "tt1160419", "type": "movie", "name": "Duna", "poster": "https://image.tmdb.org/t/p/w500/d5NXSklXo0qyIYkgV94XAgMIckC.jpg"}}], "by_hour": [2, 1, 0, 0, 0, 0, 0, 1, 1, 2, 1, 2, 3, 4, 3, 2, 3, 4, 6, 9, 14, 18, 15, 7]}
        if rpc == "hub_invite": GUESTS[body["p_email"].strip().lower()] = body["p_note"] or None
        if rpc == "hub_block_device": (BLOCKED.add if body["p_on"] else BLOCKED.discard)(body["p_id"])
        if rpc == "hub_uninvite": GUESTS.pop(body["p_email"], None)
        return 204, None
    if path == "/rest/v1/devices": return 200, [d for d in reversed(DEVICES) if d["user"] == email]
    mine = {p["id"] for p in DB["profiles"] if p["user"] == email}
    if path == "/rest/v1/rpc/delete_account":
        for t in KEYS: DB[t] = [r for r in DB[t] if r["profile_id"] not in mine]
        DB["profiles"] = [p for p in DB["profiles"] if p["user"] != email]; return 204, None
    if path == "/rest/v1/rpc/my_addon": return 200, ADDONS.get(email) or ("http://localhost:7001" if email in GUESTS else None)
    if path == "/rest/v1/rpc/my_addons": return 200, {"own": ADDONS.get(email), "shared": "http://localhost:7001" if email in GUESTS else None}
    if path == "/rest/v1/rpc/save_addon":
        ADDONS.pop(email, None)
        if body.get("p_link"): ADDONS[email] = body["p_link"]
        return 204, None
    table = path.rsplit("/", 1)[1]; owner = "id" if table == "profiles" else "profile_id"
    rows = [r for r in DB[table] if r[owner] in mine and all(r[k] == q[k][3:] for k in ("id", "profile_id") if k in q)]
    if table == "history" and method != "POST":
        if method == "DELETE": DB[table] = [r for r in DB[table] if r not in rows]; return 204, None
        return 200, sorted(rows, key=lambda r: r["started_at"], reverse=True)[:100]
    if method == "GET":
        if "synced_at" in q: rows = [r for r in rows if when(r["synced_at"]) >= when(q["synced_at"][4:])]
        a = int(q.get("offset", 0)); return 200, rows[a:a + int(q.get("limit", 1000))]
    if method == "PATCH": [r.update(body) for r in rows]; return 204, None
    if method == "DELETE":
        gone = {r["id"] for r in rows}; DB["profiles"] = [p for p in DB["profiles"] if p["id"] not in gone]
        for t in KEYS: DB[t] = [r for r in DB[t] if r["profile_id"] not in gone]
        return 204, None
    if table == "profiles":
        if len(mine) >= 6: return 400, {"code": "P0001", "message": "profile_limit"}
        DB[table].append({**body, "user": email}); return 201, None
    if len({tuple(sorted(r)) for r in body}) != 1: return 400, {"code": "PGRST102", "message": "All object keys must match"}
    if any(r["profile_id"] not in mine for r in body): return 403, {"code": "42501", "message": "row-level security"}
    if any(r.get("duration", 1) <= 0 or len(r[KEYS[table]]) > 120 for r in body): return 400, {"code": "23514", "message": "check"}
    for r in body:
        old = next((o for o in DB[table] if o["profile_id"] == r["profile_id"] and o[KEYS[table]] == r[KEYS[table]]), None)
        r["synced_at"] = now()
        if not old: DB[table].append(r)
        elif table == "history" or when(r["updated_at"]) >= when(old["updated_at"]): old.update(r)
    return 201, None

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass

    def out(self, code, body, kind="application/json", extra={}):
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        for k, v in extra.items(): self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD": self.wfile.write(body)

    def do_HEAD(self): self.do_GET()

    def do_OPTIONS(self):
        self.out(204, b"", extra={"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                                  "Access-Control-Allow-Headers": "Content-Type"})

    def stremio_request(self):
        u = urlsplit(self.path)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n)) if n else {}
            if not isinstance(body, dict): raise ValueError("Expected object")
            with LOCK:
                if u.path == "/link/api/v2/create" and self.command == "GET":
                    code = uuid.uuid4().hex[:8]
                    STREMIO["links"][code] = None
                    port = self.server.server_address[1]
                    status, response = 200, {"result": {"code": code, "link": f"http://127.0.0.1:{port}/link/approve?code={code}"}}
                elif u.path == "/link/api/v2/read" and self.command == "GET":
                    code = dict(parse_qsl(u.query)).get("code")
                    session = STREMIO["links"].get(code)
                    status, response = 200, {"result": session or {}}
                elif self.command == "POST" and (u.path.startswith("/api/") or u.path.startswith("/prueba/stremio/")):
                    status, response = stremio(u.path.rsplit("/", 1)[1], body)
                else:
                    status, response = 404, {"error": {"message": "Unknown route", "code": 1}}
        except (ValueError, TypeError, KeyError, OverflowError):
            status, response = 400, {"error": {"message": "Invalid request", "code": 1}}
        self.out(status, json.dumps(response).encode())

    def account(self):
        u = urlsplit(self.path); n = int(self.headers.get("Content-Length") or 0); raw = self.rfile.read(n) if n else b"{}"
        with LOCK: code, r = cloud(self.command, u.path, dict(parse_qsl(u.query)), self.headers, json.loads(raw))
        if PREVIEW and code == 200 and u.path == "/rest/v1/rpc/my_addons" and isinstance(r, dict) and r.get("shared"):
            r["shared"] = "http://" + self.headers.get("Host", "localhost") + "/__mock"
        self.out(code, b"" if r is None and code != 200 else json.dumps(r).encode())
    def do_POST(self):
        if self.path.startswith(("/api/", "/prueba/stremio/")): return self.stremio_request()
        if PREVIEW and self.path.startswith("/luneta/"):
            n = int(self.headers.get("Content-Length") or 0); self.rfile.read(n)
            return self.out(200, json.dumps({"movies": [], "series": [], "because": [], "taste": []}).encode())
        return self.account()
    do_PATCH = do_PUT = do_DELETE = account

    def do_GET(self):
        p = self.path
        if p.startswith("/aspect/"):
            name = urlsplit(p).path.removeprefix("/aspect/")
            if name == "timeout":
                time.sleep(1)
                return self.out(500, b"")
            if name in ("404", "500"):
                return self.out(int(name), b"")
            if name == "corrupt":
                return self.out(206, b"not a media file", "application/octet-stream",
                                {"Content-Range": "bytes 0-15/16"})
            if name == "no-range":
                return self.out(200, b"ignored range", "application/octet-stream")
            if not re.fullmatch(r"[a-z0-9]+\.(mkv|mp4)", name):
                return self.out(404, b"")
            path = os.path.join(HERE, "fixtures", "aspect", name)
            if not os.path.isfile(path): return self.out(404, b"")
            data = open(path, "rb").read()
            kind = "video/mp4" if name.endswith(".mp4") else "video/x-matroska"
            match = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            if not match: return self.out(200, data, kind, {"Accept-Ranges": "bytes"})
            start = int(match[1]); end = min(int(match[2] or len(data) - 1), len(data) - 1)
            if start > end or start >= len(data):
                return self.out(416, b"", kind, {"Content-Range": f"bytes */{len(data)}"})
            return self.out(206, data[start:end + 1], kind,
                            {"Accept-Ranges": "bytes", "Content-Range": f"bytes {start}-{end}/{len(data)}"})
        if PREVIEW and p == "/preview-poster.svg":
            return self.out(200, b'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#302560"/><circle cx="400" cy="225" r="110" fill="#a79dff"/></svg>', "image/svg+xml")
        if p.startswith("/link/api/v2/"): return self.stremio_request()
        if p.startswith(("/rest/", "/auth/", "/prueba/")) and "/authorize" not in p: return self.account()
        if p.startswith("/prueba."):
            p = p.split("?")[0]; data = open(os.path.join(HERE, os.path.basename(p)), "rb").read()
            kind = "video/mp4" if p.endswith("mp4") else "video/x-matroska"
            m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            if not m: return self.out(200, data, kind, {"Accept-Ranges": "bytes"})
            a = int(m[1]); b = min(int(m[2] or len(data) - 1), len(data) - 1)
            return self.out(206, data[a:b + 1], kind, {"Accept-Ranges": "bytes", "Content-Range": f"bytes {a}-{b}/{len(data)}"})
        if PREVIEW:
            return self.out(200, json.dumps(preview_catalog(urlsplit(p).path, self.headers.get("Host", "localhost"))).encode())
        if p.startswith("/stream/"):
            q = dict(parse_qsl(urlsplit(self.path).query)); part = (re.search(r":(\d+):(\d+)\.json", self.path.replace("%3A", ":")) or [0, "1", "1"]); part = f"S{int(part[1]):02}E{int(part[2]):02}"
            v = lambda n, f, s, name, **k: {"name": n, "url": f"http://localhost:7001/{f}?{name[-9:-4]}", "behaviorHints": {"filename": f"Prueba.{part}.{name}", "videoSize": s}, **k}
            l = [v("4K Latino", "prueba.mkv", 14200000000, "2160p.WEB-DL.Latino.mkv"), v("4K Inglés", "prueba.mkv", 18600000000, "2160p.WEB-DL.DV.mkv"), v("1080p Latino", "prueba.mp4", 4100000000, "1080p.WEB-DL.Dual-Lat.mp4", dudoso=True, description="1080p WEB-DL AAC 🇲🇽 🇺🇸 💾 4.1 GB"), v("1080p Inglés", "prueba.mp4", 5300000000, "1080p.BluRay.mp4")]
            if "mas" in q: time.sleep(4); l = [l[0], v("4K Latino", "prueba.mkv", 9800000000, "2160p.HMAX.Latino.mkv"), l[2], v("720p Latino", "prueba.mp4", 1700000000, "720p.HDTV.Latino.mp4"), v("1080p Castellano", "prueba.mp4", 3900000000, "1080p.Castellano.mp4"), l[1], l[3]]
            return self.out(200, json.dumps({"streams": l}).encode())
        if p.startswith("/auth/v1/authorize"):  # la página de Google: aquí regresa de inmediato
            q = dict(parse_qsl(urlsplit(p).query)); OTPS["google@prueba.mx"] = (q["code_challenge"], q["code_challenge_method"], "google")
            return self.out(302, b"", extra={"Location": q["redirect_to"] + "?code=boton-prueba"})
        try:
            # "Para ti" es de los links privados: aquí se imita con lo popular al revés
            m = re.match(r"/catalog/Todo/mix\.(?:(\w+)\.)?parati\.json", p)
            if m:
                d = json.loads(urllib.request.urlopen(f"{REAL}/catalog/Todo/" + (f"mix.{m[1]}.popular" if m[1] else "mix.trend") + ".json", timeout=40).read())
                return self.out(200, json.dumps({"metas": d["metas"][::-1]}).encode())
            body = urllib.request.urlopen(REAL + p, timeout=40).read()
            if p.startswith("/meta/"):
                m = json.loads(body); (m.get("meta") or {}).setdefault("platforms", ["nfx"]); body = json.dumps(m).encode()
            if p == "/manifest.json":
                m = json.loads(body); m["resources"].append("stream"); m["catalogs"].insert(0, {"id": "mix.parati", "type": "Todo", "name": "Para ti"})
                if not any("Lo Más Nuevo" in c["name"] for c in m["catalogs"]):  # mientras el addon público no la tenga
                    m["catalogs"][3:3] = [{"id": "mix.nuevo", "type": "Todo", "name": "Lo Más Nuevo · Estrenos"}, {"id": "mix.trend", "type": "Todo", "name": "Lo Más Nuevo · Popular"}]
                body = json.dumps(m).encode()
            self.out(200, body)
        except Exception as e: self.out(502, json.dumps({"error": str(e)}).encode())

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Luneta local test server")
    parser.add_argument("--port", type=int, default=7001)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    PREVIEW = args.preview
    server = ThreadingHTTPServer(("127.0.0.1", args.port), H)
    if args.port == 0: print(f"READY {server.server_address[1]}", flush=True)
    server.serve_forever()
