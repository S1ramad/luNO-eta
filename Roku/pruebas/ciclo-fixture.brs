' Test-only SceneGraph driver. Appended to a temporary ZIP extraction.
sub pruebaIniciaCiclo()
    if m.pruebaTimer <> invalid then return
    m.pruebaPaso = 0
    m.pruebaTimer = m.top.createChild("Timer")
    m.pruebaTimer.duration = 2
    m.pruebaTimer.repeat = true
    m.pruebaTimer.observeField("fire", "pruebaCiclo")
    m.pruebaTimer.control = "start"
end sub

sub pruebaCiclo()
    if m.pruebaPaso = 0 then
        print "TEST-CYCLE:settings"
        seccion("Ajustes", {}, "ajustes")
        m.cuenta.orden = { f: "language", lang: "en" }
        m.cuenta.orden = { f: "subtitle", pref: "ingles" }
    else if m.pruebaPaso = 1 then
        if m.global.appLanguage <> "en" or m.cuenta.vista.subtitlePref <> "ingles" then return
        print "TEST-CYCLE:preferences"
        print "TEST-CYCLE:detail"
        m.pruebaTitulo = titulo({ id: "tt123", "type": "movie", name: "Test Movie" })
        seccion("Filas", { clase: "inicio" }, "inicio")
        abre("Ficha", { titulo: m.pruebaTitulo, ver: false, sigue: false }, "")
    else if m.pruebaPaso = 2 then
        print "TEST-CYCLE:versions"
        atras()
        m.pruebaVersion = { url: "https://video.invalid/test.m3u8", nombre: "Test", archivo: "", peso: "",
            info: { tags: [], idiomas: [], provider: "Test", pesado: false } }
        abre("Versiones", { titulo: m.pruebaTitulo, episodio: invalid, versiones: [m.pruebaVersion], preferida: 0 }, "")
    else if m.pruebaPaso = 3 then
        print "TEST-CYCLE:play"
        atras()
        reproducir({ titulo: m.pruebaTitulo, episodio: invalid, version: m.pruebaVersion, versiones: [m.pruebaVersion] })
    else if m.pruebaPaso = 4 then
        print "TEST-CYCLE:exit"
        cierraVideo()
    else if m.pruebaPaso = 5 then
        print "TEST-CYCLE:signout"
        m.cuenta.orden = { f: "salir", fuerza: true }
    else if m.pruebaPaso = 6 then
        if m.cuenta.vista.stremio = true then return
        print "TEST-CYCLE:done"
        m.pruebaTimer.control = "stop"
    end if
    m.pruebaPaso = m.pruebaPaso + 1
end sub
