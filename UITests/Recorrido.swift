import XCTest

/// Recorre la app como lo haría una persona y va guardando capturas.
class Recorrido: XCTestCase {
    var app: XCUIApplication!
    var step = 0

    override func setUp() { continueAfterFailure = true }

    func start(_ args: [String]) {
        app = XCUIApplication()
        app.launchArguments = args + ["-LunetaControles", "25"]
        app.launch()
    }

    func shot(_ name: String) {
        step += 1
        let dir = URL(fileURLWithPath: "/tmp/capturas")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(String(format: "%02d-%@.png", step, name)))
    }

    func tap(_ e: XCUIElement, _ what: String, wait: TimeInterval = 25) {
        XCTAssertTrue(e.waitForExistence(timeout: wait), "No apareció: \(what)")
        if e.exists { e.tap() }
    }

    func testRecorrido() {
        start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60), "No cargó la portada")
        sleep(5); shot("inicio")
        app.swipeUp(); sleep(4); shot("inicio-abajo")

        app.tabBars.buttons["Catálogos"].firstMatch.tap(); sleep(6); shot("catalogos")
        tap(app.buttons["plataforma-Netflix"], "Netflix"); XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 30), "Netflix no abrió como Inicio"); sleep(6); shot("netflix")
        XCTAssertEqual(app.staticTexts["nombre-plataforma"].label, "Netflix")
        app.swipeUp(); sleep(3); shot("netflix-abajo"); app.swipeDown(); sleep(1); app.swipeDown(); sleep(1)
        app.navigationBars.buttons.firstMatch.tap(); XCTAssertTrue(app.buttons["plataforma-Netflix"].waitForExistence(timeout: 5), "La flecha no regresó a Catálogos")
        app.buttons["plataforma-Netflix"].tap(); sleep(3); app.swipeUp(); sleep(1)
        tap(app.buttons["ver-todo-Popular"].firstMatch, "Popular"); sleep(4); shot("netflix-popular")
        tap(app.buttons["poster"].firstMatch, "un póster"); sleep(5)
        tap(app.buttons["corazon-ficha"], "corazón"); sleep(1); shot("ficha")
        app.swipeUp(); sleep(2); shot("ficha-abajo"); app.swipeDown()

        // MKV con VLC
        ver(); sleep(9)
        if !app.buttons["pausa"].exists { app.buttons["video"].firstMatch.tap() }
        shot("reproductor-mkv")
        let before = app.staticTexts["tiempo"].exists ? app.staticTexts["tiempo"].label : "?"
        for _ in 0..<2 { if app.buttons["adelante"].exists { app.buttons["adelante"].tap() }; usleep(400_000) }
        sleep(2)
        if !app.staticTexts["tiempo"].exists { app.buttons["video"].firstMatch.tap() }
        let after = app.staticTexts["tiempo"].exists ? app.staticTexts["tiempo"].label : "?"
        print("TIEMPO MKV \(before) -> \(after)"); XCTAssertNotEqual(before, after)
        panels("mkv")
        wake(); tap(app.buttons["boton-subtitulos"], "subtítulos", wait: 5); sleep(6)
        XCTAssertTrue(app.buttons["Desactivados"].exists, "El panel se cerró solo"); shot("subtitulos-panel")
        print("TIEMPO PISTAS", app.buttons.allElementsBoundByIndex.filter { $0.isSelected }.map(\.label))
        let sub = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Español'")).firstMatch
        if sub.exists { sub.tap(); sleep(1) }
        closePanel(); usleep(600_000); XCTAssertFalse(app.buttons["Desactivados"].exists, "Tocar afuera no cerró el panel")
        side(); sleep(2); XCTAssertFalse(app.buttons["pausa"].exists, "Tocar el video no escondió los controles"); shot("subtitulos"); wake()
        tap(app.buttons["cerrar"].firstMatch, "cerrar", wait: 5); sleep(3); shot("ficha-despues")

        // MP4 con el reproductor de Apple
        // En una versión en inglés, sin subtítulos propios, deben entrar solos los de OpenSubtitles en español.
        ver("1080p Inglés"); sleep(7); wake()
        if app.buttons["adelante"].exists { for _ in 0..<2 { app.buttons["atras"].tap() } }
        let line = app.staticTexts["subtitulo"]
        XCTAssertTrue(line.waitForExistence(timeout: 35), "No salió ningún subtítulo de OpenSubtitles")
        shot("opensubtitles"); side(); sleep(1); shot("opensubtitles-limpio"); wake(); print("TIEMPO SUBTITULO", line.exists ? line.label : "-", "a los", app.staticTexts["tiempo"].exists ? app.staticTexts["tiempo"].label : "?")
        tap(app.buttons["boton-subtitulos"], "subtítulos", wait: 5); sleep(2)
        print("TIEMPO LISTA", app.buttons.allElementsBoundByIndex.map(\.label).filter { $0.contains("spañol") || $0.contains("Inglés") })
        shot("opensubtitles-panel")
        closePanel(); sleep(1); wake()
        // Mover el audio de un MP4 cambia de motor sin perder el segundo ni los subtítulos.
        let was = app.staticTexts["tiempo"].label, from = clock()
        tap(app.buttons["boton-audio"], "audio", wait: 5); tap(app.buttons["mas-audio"], "atrasar audio", wait: 5); sleep(7); shot("audio-mp4")
        XCTAssertEqual(app.buttons["valor-audio"].firstMatch.exists, true); closePanel(); sleep(1); wake()
        XCTAssertGreaterThanOrEqual(clock(), from - 2, "Al cambiar de motor se perdió el segundo")
        print("TIEMPO CAMBIO DE MOTOR \(was) -> \(app.staticTexts["tiempo"].exists ? app.staticTexts["tiempo"].label : "?")"); shot("mp4-en-vlc")
        if !app.buttons["cerrar"].exists { app.buttons["video"].firstMatch.tap() }
        tap(app.buttons["cerrar"].firstMatch, "cerrar", wait: 5); sleep(2)

        app.tabBars.buttons["Mi lista"].firstMatch.tap(); sleep(3); shot("mi-lista")
        app.tabBars.buttons["Inicio"].firstMatch.tap(); sleep(2); app.swipeDown(); sleep(2); shot("seguir-viendo")
        app.tabBars.buttons["Catálogos"].firstMatch.tap(); sleep(1); app.tabBars.buttons["Catálogos"].firstMatch.tap(); sleep(1)
        tap(app.buttons["plataforma-Netflix"], "Netflix"); sleep(8); app.swipeUp(); sleep(2); shot("netflix-seguir-viendo")
        sleep(3); for t in ["Seguir viendo", "Para ti"] { XCTAssertTrue(app.staticTexts[t].exists, "Netflix no trae \(t)") }
        app.tabBars.buttons["Buscar"].firstMatch.tap(); sleep(2)
        let f = app.searchFields.firstMatch
        if f.waitForExistence(timeout: 8) { f.tap(); f.typeText("el señor de los anillos") }
        sleep(6); shot("buscar")
    }

    /// Abre cada panel del reproductor, comprueba que sirve y lo captura.
    func panels(_ n: String) {
        wake(); tap(app.buttons["boton-velocidad"], "velocidad", wait: 5); sleep(1); shot("\(n)-velocidad"); tap(app.buttons["1.5x"], "1.5x", wait: 5); closePanel()
        let a = clock(); sleep(8); wake(); let b = clock(); print("TIEMPO VELOCIDAD 1.5x: \(b - a) s en unos 8-10 s")
        XCTAssertGreaterThan(b - a, 9, "La velocidad no cambió")
        wake(); tap(app.buttons["boton-velocidad"], "velocidad", wait: 5); tap(app.buttons["Normal"], "Normal", wait: 5); closePanel()
        wake(); tap(app.buttons["boton-audio"], "audio", wait: 5); sleep(1)
        for _ in 0..<3 { tap(app.buttons["mas-audio"], "atrasar audio", wait: 5) }
        let v = app.buttons["valor-audio"].firstMatch; XCTAssertTrue(v.label.contains("0.15"), "Sincronía del audio: \(v.label)"); shot("\(n)-audio"); v.tap(); closePanel()
        for (id, name) in [("informacion", "Información"), ("reparto", "Reparto")] { wake(); tap(app.buttons[id], name, wait: 5); sleep(4); shot("\(n)-\(id)"); if id == "reparto" { XCTAssertGreaterThan(app.descendants(matching: .any).matching(identifier: "actor").count, 2, "No salió el reparto") }; app.buttons[id].tap(); usleep(500_000) }
        wake(); tap(app.buttons["cast"], "Chromecast", wait: 5); sleep(2); shot("\(n)-cast"); let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard"); for t in ["Permitir", "Allow"] where sb.buttons[t].exists { sb.buttons[t].tap() }; closePanel(0.75)
        // Desde el inicio: deja el video corto lejos del final para lo que sigue.
        wake(); tap(app.buttons["informacion"], "Información", wait: 5); tap(app.buttons["Desde el inicio"], "Desde el inicio", wait: 5); sleep(3); wake(); XCTAssertLessThan(clock(), 15, "No volvió al inicio")
        for _ in 0..<8 { wake(); app.buttons["adelante"].tap(); usleep(400_000) }; sleep(2)
        wake(); XCTAssertTrue(app.descendants(matching: .any)["volumen"].firstMatch.exists, "Falta la barra de volumen"); print("TIEMPO FLOTANTE \(n):", app.buttons["flotante"].exists)
    }

    func clock() -> Int { let t = app.staticTexts["tiempo"]; return t.exists ? t.label.split(separator: ":").reduce(0) { $0 * 60 + (Int($1) ?? 0) } : 0 }

    func closePanel(_ x: Double = 0.13) { let b = app.buttons["cerrar-panel"].firstMatch; if b.exists { b.coordinate(withNormalizedOffset: .init(dx: x, dy: 0.5)).tap(); usleep(700_000) }; XCTAssertFalse(b.exists, "El panel no se cerró") }

    /// Toca el video a un lado, donde no hay botones.
    func side() { app.windows.firstMatch.coordinate(withNormalizedOffset: .init(dx: 0.13, dy: 0.45)).tap() }

    /// Asegura que los controles estén a la vista.
    func wake() { if !app.buttons["cerrar"].firstMatch.exists { app.buttons["video"].firstMatch.tap(); usleep(600_000) } }

    func testSerie() {
        step = 40
        start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60))
        app.tabBars.buttons["Buscar"].firstMatch.tap()
        let f = app.searchFields.firstMatch
        if f.waitForExistence(timeout: 8) { f.tap(); f.typeText("breaking bad\n") }
        tap(app.buttons["poster"].firstMatch, "resultado"); sleep(7); shot("serie")
        app.swipeUp(); sleep(3); shot("serie-episodios"); app.swipeDown(); sleep(1)
        ver(); sleep(8); wake(); shot("capitulo-1")
        wake(); tap(app.buttons["siguiente"], "siguiente", wait: 5); sleep(9); wake(); shot("capitulo-2")
        tap(app.buttons["episodios"], "Episodios", wait: 5); sleep(3); shot("capitulos-en-reproductor"); app.buttons["episodios"].tap(); usleep(500_000)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'T1 E2'")).firstMatch.exists, "No pasó al episodio 2")
    }

    /// Ver con una versión: la que diga name, o la primera. Si ya hay una escogida, basta con el botón.
    func ver(_ name: String? = nil) {
        if name != nil || !app.buttons["reproducir"].exists {
            let v = name.map { app.buttons.matching(identifier: "version").containing(NSPredicate(format: "label CONTAINS %@", $0)).firstMatch } ?? app.buttons["version"].firstMatch
            tap(v, name ?? "una versión", wait: 40); usleep(400_000); if step < 40 { shot("versiones") }
        }
        tap(app.buttons["reproducir"], "botón de ver", wait: 40)
    }

    /// El control que queda en el teléfono mientras el video está en la tele, y la barrita al minimizarlo.
    func testControl() {
        step = 140
        start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES", "-LunetaTele", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60)); app.buttons["abrir-portada"].firstMatch.tap()
        ver(); sleep(9); shot("control")
        tap(app.buttons["pausa"], "pausa", wait: 5); sleep(1); tap(app.buttons["pausa"], "play", wait: 5); tap(app.buttons["adelante"], "adelante", wait: 5)
        tap(app.buttons["boton-subtitulos"], "subtítulos", wait: 5); sleep(3); shot("control-subtitulos"); app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.08)).tap(); sleep(1)
        tap(app.buttons["cerrar"].firstMatch, "minimizar", wait: 5); sleep(2); shot("mini-control")
        let mini = app.descendants(matching: .any)["mini-control"].firstMatch; XCTAssertTrue(mini.exists, "No quedó la barrita")
        mini.coordinate(withNormalizedOffset: .init(dx: 0.35, dy: 0.5)).tap(); sleep(3); XCTAssertTrue(app.buttons["adelante"].exists, "La barrita no regresó al control"); shot("control-otra-vez")
        app.buttons["cerrar"].firstMatch.tap(); sleep(2); tap(app.buttons["Dejar de transmitir"], "dejar de transmitir", wait: 5); sleep(1); XCTAssertFalse(mini.exists)
    }

    /// Sin pegar nada, la app ya trae los catálogos; el link propio se pide al querer ver algo.
    func testDeFabrica() {
        step = 60
        start(["-LunetaLimpio", "YES", "-sinCuenta", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60), "No cargó el addon de fábrica"); sleep(4); shot("de-fabrica")
        app.buttons["abrir-portada"].firstMatch.tap(); tap(app.buttons["agregar-link"], "agregar mi link"); sleep(1); shot("agregar-link")
        app.textFields["link"].tap(); app.textFields["link"].typeText("hola\n"); sleep(2); shot("link-malo")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'no parece de un addon'")).firstMatch.exists, "No avisó del link malo")
        app.textFields["link"].tap(); app.textFields["link"].clear(); app.textFields["link"].typeText("http://localhost:7001\n")
        XCTAssertTrue(app.buttons["version"].firstMatch.waitForExistence(timeout: 40), "Con el link nuevo no aparecieron versiones"); sleep(1); shot("ya-con-link")
    }

    /// Escribe la contraseña a la vista: iOS tapa el campo oculto con su sugerencia.
    func password(_ t: String) {
        if app.buttons["Ver contraseña"].waitForExistence(timeout: 8) { app.buttons["Ver contraseña"].tap() }
        let f = app.textFields["contrasena"]; tap(f, "contraseña"); f.clear(); f.typeText(t)
    }

    /// iOS a veces ofrece guardar la contraseña.
    func notNow() {
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for b in [app.buttons["Ahora no"], sb.buttons["Ahora no"]] where b.waitForExistence(timeout: 2) { b.tap(); return }
    }

    /// Crea una cuenta, la confirma con el código, guarda algo y entra de nuevo con la contraseña como si fuera otro aparato.
    func testCuenta() {
        step = 80
        let nube = ["-LunetaNube", "http://localhost:7001", "-LunetaLink", "http://localhost:7001"]
        start(["-LunetaLimpio", "YES"] + nube)
        XCTAssertTrue(app.buttons["google"].waitForExistence(timeout: 15), "No salió el botón de Google"); shot("cuenta-entrada")
        app.buttons["iniciar-sesion"].tap(); tap(app.textFields["correo"], "campo de correo"); app.textFields["correo"].typeText("nadie@prueba.mx"); password("secreta123"); shot("cuenta-iniciar"); app.buttons["mandar"].tap()
        XCTAssertTrue(app.staticTexts["problema"].waitForExistence(timeout: 10), "Dejó entrar a una cuenta que no existe"); shot("cuenta-no-existe")
        app.buttons["regresar"].tap(); tap(app.buttons["crear-cuenta"], "crear cuenta")
        tap(app.textFields["correo"], "campo de correo"); app.textFields["correo"].clear(); app.textFields["correo"].typeText("kevin@prueba.mx"); password("secreta123"); shot("cuenta-crear"); app.buttons["mandar"].tap(); notNow()
        XCTAssertTrue(app.textFields["codigo"].waitForExistence(timeout: 15), "No pasó a pedir el código"); sleep(1); shot("cuenta-codigo")
        XCTAssertTrue(app.buttons["regresar"].exists, "Falta la flecha para regresar")
        app.textFields["codigo"].tap(); app.textFields["codigo"].typeText("00000000"); app.buttons["mandar-codigo"].tap()
        XCTAssertTrue(app.staticTexts["problema"].waitForExistence(timeout: 10), "Aceptó un código malo")
        app.textFields["codigo"].tap(); app.textFields["codigo"].clear(); app.textFields["codigo"].typeText("12345678"); app.buttons["mandar-codigo"].tap(); notNow()
        tap(app.buttons["agregar-perfil"], "agregar perfil"); sleep(1)
        tap(app.textFields["nombre-perfil"], "nombre"); app.textFields["nombre-perfil"].typeText("Kevin"); app.buttons["guardar-perfil"].tap()
        XCTAssertTrue(app.buttons["perfil"].firstMatch.waitForExistence(timeout: 15), "No se creó el perfil"); sleep(1)
        app.buttons["agregar-perfil"].tap(); tap(app.textFields["nombre-perfil"], "nombre"); app.textFields["nombre-perfil"].typeText("Sala"); app.buttons["guardar-perfil"].tap()
        sleep(3); XCTAssertEqual(app.buttons.matching(identifier: "perfil").count, 2); shot("perfiles")
        app.buttons["perfil"].firstMatch.tap()
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60)); gustos(); shot("cuenta-para-ti")
        app.swipeDown(); sleep(1); app.swipeDown(); sleep(1)
        tap(app.buttons["ver-portada"], "portada", wait: 60); sleep(4)
        tap(app.buttons["corazon-ficha"], "corazón"); ver(); sleep(42); wake(); tap(app.buttons["cerrar"].firstMatch, "cerrar", wait: 5); sleep(4)
        app.tabBars.buttons["Mi lista"].firstMatch.tap(); sleep(2)
        XCTAssertEqual(app.buttons.matching(identifier: "poster").count, 1)

        // Otro aparato: sin nada guardado, entra con el código
        start(["-LunetaLimpio", "YES"] + nube.prefix(2)) // sin link: debe llegar el compartido
        tap(app.buttons["iniciar-sesion"], "iniciar sesión"); tap(app.textFields["correo"], "campo de correo"); app.textFields["correo"].typeText("kevin@prueba.mx"); password("secreta123"); app.buttons["mandar"].tap(); notNow()
        tap(app.buttons["perfil"].firstMatch, "perfil"); XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60)); sleep(4); shot("cuenta-inicio")
        app.tabBars.buttons["Mi lista"].firstMatch.tap(); sleep(3); shot("cuenta-lista")
        XCTAssertEqual(app.buttons.matching(identifier: "poster").count, 1, "Mi lista no llegó al otro aparato")
        app.buttons["poster"].firstMatch.tap(); XCTAssertTrue(app.buttons["version"].firstMatch.waitForExistence(timeout: 40), "El link compartido no se instaló"); shot("cuenta-compartido")
        app.tabBars.buttons["Inicio"].firstMatch.tap(); tap(app.buttons["ajustes"], "ajustes"); sleep(2); shot("cuenta-ajustes")
        XCTAssertFalse(app.buttons["Borrar cuenta"].exists)
        app.buttons["historial"].tap(); XCTAssertTrue(app.descendants(matching: .any)["visto"].firstMatch.waitForExistence(timeout: 15), "El historial no trae lo que vio"); sleep(2); shot("historial"); app.navigationBars.buttons.firstMatch.tap(); sleep(1)
        for _ in 0..<3 where !app.buttons["hub"].isHittable { app.swipeUp(); usleep(500_000) }
        tap(app.buttons["hub"], "Hub"); tap(app.buttons["invitar"], "invitar"); tap(app.textFields["correo-invitado"], "correo del invitado"); app.textFields["correo-invitado"].typeText("tia@prueba.mx"); app.buttons["mandar-invitacion"].tap(); sleep(3); shot("hub")
        XCTAssertTrue(app.staticTexts["tia@prueba.mx"].exists, "No quedó la invitación"); app.swipeUp(); sleep(2); shot("hub-uso"); app.swipeDown(); sleep(1)
        app.buttons.matching(identifier: "acceso").element(boundBy: 0).tap(); sleep(2); shot("hub-acceso"); app.navigationBars.buttons.firstMatch.tap(); sleep(1); app.navigationBars.buttons.firstMatch.tap(); sleep(1); app.swipeDown(); sleep(1)
        if !app.buttons["cambiar-perfil"].isHittable { app.swipeDown(); sleep(1) }
        tap(app.buttons["cambiar-perfil"], "cambiar perfil"); sleep(2)
        app.buttons.matching(identifier: "perfil").element(boundBy: 1).tap(); sleep(4)
        app.tabBars.buttons["Mi lista"].firstMatch.tap(); sleep(2)
        XCTAssertEqual(app.buttons.matching(identifier: "poster").count, 0, "Los perfiles comparten lista")
        app.tabBars.buttons["Inicio"].firstMatch.tap(); tap(app.buttons["ajustes"], "ajustes"); sleep(1); if !app.buttons["cerrar-sesion"].isHittable { app.swipeUp(); sleep(1) }; tap(app.buttons["cerrar-sesion"], "cerrar sesión")
        XCTAssertTrue(app.buttons["crear-cuenta"].waitForExistence(timeout: 15), "No salió de la cuenta")
        tap(app.buttons["sin-cuenta"], "usar sin cuenta"); XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60))
    }

    /// Con el "+" de Para ti: escoge tres y revisa que lleguen recomendaciones.
    func gustos() {
        for _ in 0..<3 where !app.buttons["gustos"].firstMatch.isHittable { app.swipeUp(velocity: .slow); usleep(600_000) }
        XCTAssertTrue(app.staticTexts["Dinos qué te gusta"].waitForExistence(timeout: 20), "No salió la invitación a escoger gustos"); shot("gustos-vacio")
        app.buttons["gustos"].firstMatch.tap(); XCTAssertTrue(app.buttons["gusto"].firstMatch.waitForExistence(timeout: 20)); sleep(3)
        for i in 0..<3 { app.buttons.matching(identifier: "gusto").element(boundBy: i).tap(); usleep(500_000) }
        shot("gustos"); app.buttons["guardar-gustos"].tap()
        XCTAssertTrue(app.staticTexts["Para ti en películas"].waitForExistence(timeout: 30), "No llegaron recomendaciones"); sleep(4)
    }

    func testGeneros() {
        step = 120
        start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60)); gustos(); shot("para-ti")
        for i in 0..<6 { app.swipeUp(); sleep(3); shot("inicio-\(i + 1)") }
        XCTAssertFalse(app.staticTexts["Popular en Netflix"].exists)
        app.tabBars.buttons["Buscar"].firstMatch.tap(); sleep(8); shot("buscar-generos")
        tap(app.buttons["genero-fantasia"], "Fantasía"); XCTAssertTrue(app.staticTexts["titulo-genero"].waitForExistence(timeout: 10)); sleep(8); shot("genero")
        XCTAssertTrue(app.buttons["ver-todo-Top 10 películas"].exists); app.swipeUp(); sleep(4); shot("genero-abajo"); app.swipeUp(); sleep(4); shot("genero-abajo-2")
        tap(app.buttons["ver-todo-Películas aclamadas por la crítica"].firstMatch, "ver toda la lista"); sleep(5); shot("genero-lista")
        XCTAssertGreaterThan(app.buttons.matching(identifier: "poster").count, 3)
    }

    func testGoogle() {
        step = 110
        start(["-LunetaLimpio", "YES", "-LunetaNube", "http://localhost:7001", "-LunetaLink", "http://localhost:7001"])
        tap(app.buttons["google"], "Continuar con Google"); sleep(3)
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons // "Luneta quiere usar localhost para iniciar sesión"
        shot("google-permiso"); if sb.count > 1 { sb.element(boundBy: 1).tap() }
        XCTAssertTrue(app.buttons["agregar-perfil"].waitForExistence(timeout: 25), "No entró con Google"); shot("google-dentro")
    }
}

extension XCUIElement {
    /// Borra lo que tenga escrito un campo.
    func clear() { if let v = value as? String, v != placeholderValue { typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: v.count)) } }
}

/// Lo mismo, en un iPad: pestañas arriba, portada ancha, ficha y reproductor, acostado y parado.
final class Tableta: XCTestCase {
    private let r = Recorrido()
    private var app: XCUIApplication { r.app }

    func testIPad() {
        continueAfterFailure = true
        r.step = 200
        XCUIDevice.shared.orientation = .landscapeLeft
        r.start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES"])
        XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 60), "No cargó la portada"); sleep(5); r.shot("ipad-inicio")
        app.buttons["ajustes"].firstMatch.tap(); sleep(2); r.shot("ipad-ajustes"); r.tap(app.buttons["Listo"], "Listo", wait: 5); sleep(1)
        r.gustos(); r.shot("ipad-para-ti"); app.swipeUp(); sleep(4); r.shot("ipad-inicio-abajo")
        tab("Catálogos"); sleep(3); r.shot("ipad-catalogos")
        r.tap(app.buttons["plataforma-Netflix"], "Netflix"); XCTAssertTrue(app.buttons["ver-portada"].waitForExistence(timeout: 30)); sleep(5); r.shot("ipad-netflix")
        app.buttons["abrir-portada"].firstMatch.tap(); XCTAssertTrue(app.buttons["version"].firstMatch.waitForExistence(timeout: 40)); sleep(3); r.tap(app.buttons["corazon-ficha"], "corazón"); r.shot("ipad-ficha")
        r.ver(); sleep(9); r.wake(); r.shot("ipad-reproductor")
        r.panels("ipad"); r.tap(app.buttons["boton-subtitulos"], "subtítulos", wait: 5); sleep(3); r.shot("ipad-subtitulos"); r.closePanel()
        r.wake(); if app.buttons["flotante"].exists {
            app.buttons["flotante"].tap(); sleep(1); r.shot("ipad-flotante-1"); sleep(6); r.shot("ipad-flotante"); print("TIEMPO FLOTANTE cerró la pantalla:", !app.buttons["flotante"].exists)
            r.ver("1080p Inglés"); sleep(9); r.wake(); r.shot("ipad-mp4")
            r.tap(app.buttons["flotante"], "flotante", wait: 5); sleep(6); r.shot("ipad-mp4-flotante")
            r.ver(); sleep(9); r.wake()
        }
        for _ in 0..<7 { if app.buttons["adelante"].exists { app.buttons["adelante"].tap() }; usleep(400_000) }
        XCUIDevice.shared.orientation = .portrait; sleep(3); r.wake(); r.shot("ipad-reproductor-parado"); r.tap(app.buttons["cerrar"].firstMatch, "cerrar", wait: 5); sleep(3); r.shot("ipad-ficha-parado")
        tab("Buscar"); sleep(8); r.shot("ipad-buscar"); r.tap(app.buttons["genero-terror"], "Terror"); sleep(6); r.shot("ipad-genero")
        tab("Mi lista"); sleep(2); XCTAssertEqual(app.buttons.matching(identifier: "poster").count, 1); r.shot("ipad-lista")
        tab("Inicio"); sleep(4); app.swipeDown(); sleep(1); r.shot("ipad-inicio-parado")
        app.terminate(); XCUIDevice.shared.orientation = .landscapeLeft
        r.start(["-LunetaLimpio", "YES", "-LunetaNube", "http://localhost:7001"]); sleep(4); r.shot("ipad-entrada"); XCTAssertTrue(app.buttons["crear-cuenta"].exists)
    }

    private func tab(_ name: String) {
        let b = app.tabBars.buttons[name].firstMatch
        r.tap(b.exists ? b : app.buttons[name].firstMatch, name, wait: 8)
    }
}

/// Pruebas sueltas, solo a mano: ¿la imagen flotante de VLC se ve antes de cerrar la pantalla?
final class Experimento: XCTestCase {
    func testFlotante() {
        let r = Recorrido(); r.step = 300
        XCUIDevice.shared.orientation = .landscapeLeft
        r.start(["-LunetaLink", "http://localhost:7001", "-LunetaLimpio", "YES", "-sinCuenta", "YES", "-LunetaEspera", "8"])
        XCTAssertTrue(r.app.buttons["ver-portada"].waitForExistence(timeout: 60)); r.app.buttons["abrir-portada"].firstMatch.tap()
        r.ver(); sleep(9); r.wake()
        r.tap(r.app.buttons["flotante"], "flotante", wait: 5); for i in 1...8 { sleep(2); r.shot("flotante-\(i)") }
    }
}
