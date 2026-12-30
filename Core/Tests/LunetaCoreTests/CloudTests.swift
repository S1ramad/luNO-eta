import XCTest
@testable import LunetaCore
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

final class SyncTests: XCTestCase {
    let a = Title(id: "tt1", kind: .movie, name: "A"), b = Title(id: "tt2", kind: .series, name: "B")
    func seen(_ t: Title, _ at: Double, ago: Double = 0) -> LunetaCore.Progress { .init(videoID: t.id, title: t, episode: nil, position: at, duration: 1000, updated: Date().addingTimeInterval(-ago)) }

    func testOldFile() throws {
        struct Old: Encodable { var liked: [Title]; var progress: [LunetaCore.Progress] }
        let l = try JSONDecoder().decode(Library.self, from: JSONEncoder().encode(Old(liked: [b, a], progress: [seen(a, 200)])))
        XCTAssertEqual(l.liked.map(\.id), ["tt2", "tt1"]); XCTAssertEqual(l.progress(for: "tt1")?.position, 200)
        XCTAssertEqual(l.pending.likes.count, 2); XCTAssertEqual(l.pending.progress.count, 1)
        XCTAssertEqual(try JSONDecoder().decode(Library.self, from: JSONEncoder().encode(l)), l)
    }

    func testMerge() {
        var phone = Library(), pad = Library()
        phone.toggleLike(a); phone.save(seen(a, 100, ago: 60)); let sent = phone.pending
        pad.merge(sent); XCTAssertTrue(pad.isLiked("tt1")); XCTAssertFalse(pad.hasPending)
        phone.confirm(sent); XCTAssertFalse(phone.hasPending)
        usleep(5000); pad.toggleLike(a); pad.save(seen(a, 500))
        phone.merge(pad.pending); XCTAssertFalse(phone.isLiked("tt1")); XCTAssertEqual(phone.progress(for: "tt1")?.position, 500)
        phone.merge(sent); XCTAssertFalse(phone.isLiked("tt1"), "Lo viejo no debe revivir"); XCTAssertEqual(phone.progress(for: "tt1")?.position, 500)
        phone.forget(titleID: "tt1"); XCTAssertNil(phone.progress(for: "tt1")); XCTAssertTrue(phone.continueWatching.isEmpty)
        // Si cambia mientras se está subiendo, sigue pendiente
        phone.toggleLike(b); let flying = phone.pending; usleep(5000); phone.toggleLike(b); phone.confirm(flying)
        XCTAssertEqual(phone.pending.likes.map(\.deleted), [true])
    }

    func testAdopt() {
        var guest = Library(), mine = Library()
        guest.toggleLike(a); guest.save(seen(b, 300)); mine.adopt(guest)
        XCTAssertTrue(mine.isLiked("tt1")); XCTAssertEqual(mine.pending.progress.count, 1); XCTAssertEqual(mine.continueWatching.count, 1)
    }

    func testPlatforms() throws {
        let m = try JSONDecoder().decode(Manifest.self, from: Data(#"{"name":"x","catalogs":[{"id":"mix.parati","type":"Todo","name":"Para ti"},{"id":"mix.nfx.recent","type":"Todo","name":"Netflix · Nuevo"},{"id":"otro","type":"movie","name":"Cine · Nuevo"}]}"#.utf8))
        XCTAssertEqual(m.shelves.map(\.code), ["nfx", nil]); XCTAssertEqual(m.shelves.map { m.forYou($0)?.id }, ["mix.nfx.parati", nil])
        let t = try JSONDecoder().decode(Title.self, from: Data(#"{"id":"tt1","type":"movie","name":"A","platforms":["nfx"]}"#.utf8)); XCTAssertEqual(t.summary.platforms, ["nfx"])
        XCTAssertEqual(try JSONDecoder().decode(Title.self, from: JSONEncoder().encode(t)), t)
    }

    func testSignals() {
        var l = Library(); let now = Date()
        func ep(_ n: Int) -> Episode { try! JSONDecoder().decode(Episode.self, from: Data(#"{"id":"tt2:1:\#(n)","title":"E","season":1,"episode":\#(n)}"#.utf8)) }
        XCTAssertTrue(l.signals(tastes: []).isEmpty)
        XCTAssertEqual(l.signals(tastes: [a]).map(\.weight), [3])
        l.toggleLike(a)
        for n in 1...5 { l.save(.init(videoID: "tt2:1:\(n)", title: b, episode: ep(n), position: 980, duration: 1000, updated: now)) }
        let dropped = Title(id: "tt3", kind: .movie, name: "C"), old = Title(id: "tt4", kind: .movie, name: "D")
        l.save(.init(videoID: "tt3", title: dropped, episode: nil, position: 70, duration: 1000, updated: now.addingTimeInterval(-20 * 86400)))
        l.save(.init(videoID: "tt4", title: old, episode: nil, position: 990, duration: 1000, updated: now.addingTimeInterval(-400 * 86400)))
        let s = l.signals(tastes: [])
        XCTAssertEqual(s.map(\.id), ["tt2", "tt1", "tt4", "tt3"]); XCTAssertEqual(s.last?.weight, -1); XCTAssertEqual(s[0].kind, .series); XCTAssertLessThan(s[2].weight, 1.1)
        XCTAssertEqual(Set(l.known(tastes: [])), ["tt1", "tt2", "tt3", "tt4"])
        let w = Watch(videoID: "tt1", title: a, episode: nil, seconds: 40, device: "iPhone"); l.log(w); XCTAssertTrue(l.hasPending)
        var more = w; more.seconds = 80; l.log(more); l.confirm([w]); XCTAssertEqual(l.watches.count, 1); l.confirm([more]); XCTAssertTrue(l.watches.isEmpty)
    }

    func testSRT() {
        let text = OpenSubtitles.srt([Cue(start: 1.5, end: 3, text: "Hola\nahí"), Cue(start: 3661.25, end: 3662, text: "Fin")], shift: 0.5)
        XCTAssertTrue(text.contains("01:01:01,750 --> 01:01:02,500")); let back = OpenSubtitles.parse(text); XCTAssertEqual(back.map(\.text), ["Hola\nahí", "Fin"]); XCTAssertEqual(back[0].start, 2, accuracy: 0.01)
    }

    func testRows() {
        XCTAssertEqual(Set(Genre.all.map(\.id)).count, Genre.all.count)
        XCTAssertEqual(Genre.all.first { $0.id == "reality" }!.rows.map(\.catalog.id), ["lun.t.top.reality", "lun.t.nuevo.reality", "lun.t.crit.reality", "lun.t.joyas.reality"])
        for d in 0..<30 { let o = Category.order(taste: ["terror", "comedia"], day: d); XCTAssertEqual(o[0].catalog.id, "lun.m.cat.terror"); XCTAssertEqual(o[1].catalog.id, "lun.t.cat.comedias"); XCTAssertEqual(Set(o.map(\.id)).count, 17) }
        XCTAssertNotEqual(Category.order(taste: [], day: 1).map(\.id), Category.order(taste: [], day: 2).map(\.id))
    }

    func testForYouLive() async throws {
        guard ProcessInfo.processInfo.environment["LUNETA_LIVE"] != nil else { throw XCTSkip("sin red") }
        let f = try await Addon.standard.forYou([Signal(id: "tt1156398", kind: .movie, weight: 3), Signal(id: "tt0386676", kind: .series, weight: 3)], known: ["tt0386676"])
        XCTAssertGreaterThan(f.movies.count, 15); XCTAssertGreaterThan(f.series.count, 15); XCTAssertEqual(f.taste.first, "comedia"); XCTAssertFalse(f.mixed.contains { $0.id == "tt0386676" })
        let k = try await Addon.standard.wellKnown(); XCTAssertGreaterThan(k.count, 60); XCTAssertTrue(k[0].poster!.contains("w500"))
        for g in Genre.all { for r in g.rows.prefix(2) { let t = try await Addon.standard.titles(r.catalog); XCTAssertGreaterThan(t.count, 4, r.id) } }
    }

    func testDates() {
        for s in ["2026-12-27T08:00:00+00:00", "2026-12-27T08:00:00.1+00:00", "2026-12-27T08:00:00.123456+00:00", "2026-12-27T08:00:00.123Z"] { XCTAssertNotNil(Cloud.date(s), s) }
        let d = Date(timeIntervalSince1970: 1798358400.007); XCTAssertEqual(Cloud.date(Cloud.text(d))!.timeIntervalSince(d), 0, accuracy: 0.0002)
        XCTAssertEqual(Cloud.code(in: URL(string: "luneta://entrar?code=abc")!), "abc")
        XCTAssertNil(Cloud.code(in: URL(string: "luneta://entrar?error=access_denied&error_code=otp_expired")!))
    }

    /// Con Pruebas/servidor.py corriendo: LUNETA_NUBE=http://localhost:7001 swift test
    func testAccount() async throws {
        guard let s = ProcessInfo.processInfo.environment["LUNETA_NUBE"], let url = URL(string: s) else { throw XCTSkip("sin servidor") }
        func cloud(_ s: CloudSession? = nil) -> Cloud { Cloud(base: url, key: "x", session: s) { _ in } }
        let phone = cloud(), pad = cloud(), other = cloud(), mail = "a\(Int.random(in: 0...999999))@x.mx"
        let b0 = self.b
        func fails(_ e: CloudError, _ f: () async throws -> Void) async { do { try await f(); XCTFail("debía fallar con \(e)") } catch { XCTAssertEqual(error as? CloudError, e) } }
        await fails(.signedOut) { _ = try await phone.profiles() }
        let google = try await phone.hasGoogle(); XCTAssertTrue(google)
        await fails(.badEmail) { _ = try await phone.signUp(email: "hola", password: "secreta123") }
        await fails(.weakPassword) { _ = try await phone.signUp(email: mail, password: "corta") }
        await fails(.tooMany) { _ = try await phone.signUp(email: "lleno@x.mx", password: "secreta123") }
        await fails(.badLogin) { try await phone.signIn(email: mail, password: "secreta123") }
        let sent = try await phone.signUp(email: mail, password: "secreta123"); XCTAssertNotNil(sent)
        await fails(.notConfirmed) { try await phone.signIn(email: mail, password: "secreta123") }
        _ = try await phone.resend(email: mail)
        await fails(.badCode) { try await phone.enter(email: mail, code: "00000000", for: .signup) }
        try await phone.enter(email: mail, code: "1234 5678", for: .signup)
        await fails(.exists) { _ = try await pad.signUp(email: mail, password: "secreta123") }
        // Contraseña olvidada, con el botón del correo
        let v = try await pad.recover(email: mail)
        await fails(.badLink) { try await pad.enter(link: URL(string: "luneta://entrar?code=boton-prueba")!, verifier: "otro") }
        try await pad.enter(link: URL(string: "luneta://entrar?code=boton-prueba")!, verifier: v)
        await fails(.weakPassword) { try await pad.setPassword("123") }
        try await pad.setPassword("nueva-clave"); try await pad.setPassword("nueva-clave")
        await fails(.badLogin) { try await other.signIn(email: mail, password: "secreta123") }
        try await pad.signIn(email: mail, password: "nueva-clave")
        _ = try await other.signUp(email: "b" + mail, password: "secreta123"); try await other.enter(email: "b" + mail, code: "12345678", for: .signup)

        // Entrar en la tele con el QR
        let tv = cloud(), code = Cloud.randomCode(), secret = Cloud.randomCode(); XCTAssertEqual(code.count, 43); XCTAssertNotEqual(code, secret)
        try await tv.qrStart(code: code, secret: secret, kind: "Apple TV")
        let early = try await tv.qrClaim(code: code, secret: secret); XCTAssertNil(early)
        await fails(.qrExpired) { _ = try await tv.qrClaim(code: code, secret: Cloud.randomCode()) }
        await fails(.signedOut) { _ = try await tv.qrApprove(code: code, box: nil) } // sin cuenta nadie aprueba
        let kind = try await phone.qrPeek(code: code); XCTAssertEqual(kind, "Apple TV")
        let ok = try await phone.qrApprove(code: code, box: "caja"); XCTAssertEqual(ok, "Apple TV")
        await fails(.qrExpired) { _ = try await phone.qrApprove(code: code, box: nil) }
        let pass = try await tv.qrClaim(code: code, secret: secret); XCTAssertEqual(pass?.box, "caja"); XCTAssertEqual(pass?.email, mail)
        let inside = try await tv.profiles(); XCTAssertEqual(inside, [])
        await fails(.qrExpired) { _ = try await tv.qrClaim(code: code, secret: secret) }

        // Hub
        let nothing = try await phone.sharedAddon(); XCTAssertNil(nothing)
        let boss = cloud(); if (try? await boss.signIn(email: "kevin@prueba.mx", password: "secreta123")) == nil { _ = try await boss.signUp(email: "kevin@prueba.mx", password: "secreta123"); try await boss.enter(email: "kevin@prueba.mx", code: "12345678", for: .signup) }
        let link = try await boss.sharedAddon(); XCTAssertEqual(link, "http://localhost:7001")
        let mine = UUID(), theirs = UUID()
        let isBoss = try await boss.touch(device: mine, kind: "iPhone", system: "iOS 26.2", app: "0.4.0"), isOther = try await other.touch(device: theirs, kind: "iPad", system: "iPadOS 26.2", app: "0.4.0")
        XCTAssertTrue(isBoss); XCTAssertFalse(isOther)
        do { _ = try await other.hubAccounts(); XCTFail("cualquiera abre el Hub") } catch {}
        try await boss.hubInvite("Tia@x.mx", note: "Tía")
        let acc = try await boss.hubAccounts(), dev = acc.first { $0.email == "b" + mail }
        XCTAssertEqual(acc.first { $0.email == "tia@x.mx" }?.note, "Tía"); XCTAssertEqual(dev?.devices.first?.kind, "iPad"); XCTAssertNotNil(dev?.devices.first?.seen); XCTAssertEqual(dev?.invited, false)
        let usage = try await boss.hubUsage(days: 30, zone: "America/Mexico_City"); XCTAssertEqual(usage.by_hour?.count, 24)
        try await boss.close(device: theirs, of: dev!.user_id); await fails(.signedOut) { _ = try await other.devices() }
        try await other.signIn(email: "b" + mail, password: "secreta123")
        // Bloqueo
        _ = try await other.touch(device: theirs, kind: "iPad", system: "iPadOS 26.2", app: "0.7.0")
        try await boss.hubBlock(theirs, true); await fails(.blocked) { _ = try await other.touch(device: theirs, kind: "iPad", system: "iPadOS 26.2", app: "0.7.0") }
        let blocked = try await boss.hubAccounts().first { $0.email == "b" + mail }?.devices.first; XCTAssertEqual(blocked?.blocked, true)
        await fails(.signedOut) { _ = try await other.devices() }
        try await boss.hubBlock(theirs, false); try await other.signIn(email: "b" + mail, password: "secreta123"); _ = try await other.touch(device: theirs, kind: "iPad", system: "iPadOS 26.2", app: "0.7.0")
        let own = try await boss.devices(); XCTAssertTrue(own.contains { $0.id == mine })

        let me = Profile(name: "Kevin", color: 2, tastes: [])
        try await phone.add(me); let seenByPad = try await pad.profiles(); XCTAssertEqual(seenByPad, [me])
        let none = try await other.profiles(); XCTAssertEqual(none, [])
        try await phone.update(Profile(id: me.id, name: "Kevin L", color: 3, tastes: [a]))

        // El teléfono sube 230 títulos, uno de ellos inválido; el iPad los baja y contesta
        var l = Library(), p = Library()
        for i in 0..<230 { l.toggleLike(Title(id: i == 7 ? String(repeating: "x", count: 200) : "tt\(i)", kind: .movie, name: "T\(i)")) }
        l.save(seen(a, 300)); l.save(.init(videoID: "tt9:1:2", title: b, episode: try JSONDecoder().decode(Episode.self, from: Data(#"{"id":"tt9:1:2","title":"Dos","season":1,"episode":2}"#.utf8)), position: 90, duration: 1000))
        let out = l.pending; try await phone.push(out, to: me.id); l.confirm(out); XCTAssertFalse(l.hasPending)
        p.merge(try await pad.pull(me.id, since: nil)); XCTAssertEqual(p.liked.count, 229); XCTAssertEqual(p.progress(for: "tt9:1:2")?.episode?.number, 2); XCTAssertNotNil(p.cursor)
        usleep(5000); p.toggleLike(a); try await pad.push(p.pending, to: me.id)
        l.merge(try await phone.pull(me.id, since: l.cursor)); XCTAssertFalse(l.isLiked("tt1"))
        let spy = try await other.pull(me.id, since: nil); XCTAssertTrue(spy.isEmpty)

        // Historial
        var w = Watch(videoID: "tt1", title: a, episode: nil, seconds: 60, device: "iPhone"); try await phone.add([w], to: me.id); w.seconds = 900; try await phone.add([w], to: me.id)
        try await phone.add([Watch(videoID: "tt2", title: b0, episode: nil, seconds: 40, device: "iPad")], to: me.id)
        let h = try await pad.history(me.id); XCTAssertEqual(h.map(\.seconds).sorted(), [40, 900])
        try await pad.deleteHistory(me.id, w.id); let h2 = try await pad.history(me.id); XCTAssertEqual(h2.count, 1)
        try await pad.deleteHistory(me.id); let h3 = try await pad.history(me.id); XCTAssertTrue(h3.isEmpty)

        // El permiso vence: se renueva solo, aunque lo pidan varios a la vez
        var r = URLRequest(url: url.appendingPathComponent("prueba/vencer")); r.setValue("x", forHTTPHeaderField: "apikey"); r.setValue("Bearer \(await phone.token ?? "")", forHTTPHeaderField: "Authorization")
        _ = try await URLSession.shared.data(for: r)
        async let x = phone.profiles(), y = phone.profiles(), z = phone.profiles()
        let all = try await [x, y, z]; XCTAssertEqual(all.map(\.first?.name), ["Kevin L", "Kevin L", "Kevin L"]); XCTAssertEqual(all[0].first?.tastes, [a])

        for i in 1..<Profile.limit { try await phone.add(Profile(name: "P\(i)", color: 0)) }
        await fails(.profileLimit) { try await phone.add(Profile(name: "uno más", color: 0)) }
        try await phone.deleteAccount(); let left = try await pad.profiles(); XCTAssertEqual(left, [])
        await fails(.signedOut) { _ = try await phone.profiles() }
        // Si la sesión ya no se puede renovar, se avisa que hay que volver a entrar
        r.url = url.appendingPathComponent("prueba/cerrar"); 
        _ = try await other.profiles(); r.setValue("Bearer \(await other.token ?? "")", forHTTPHeaderField: "Authorization"); _ = try await URLSession.shared.data(for: r)
        await fails(.signedOut) { _ = try await other.profiles() }; let ended = await other.token; XCTAssertNil(ended)
        let gone = Cloud(base: URL(string: "http://localhost:9")!, key: "x", session: nil) { _ in }
        await fails(.offline) { _ = try await gone.recover(email: mail) }
    }
}
