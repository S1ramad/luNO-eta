import SwiftUI
import AVFoundation
import LunetaCore

@MainActor @Observable
final class PlayerModel {
    private(set) var request: PlayRequest
    private(set) var engine: any Engine
    private(set) var position = 0.0
    private(set) var duration = 0.0
    private(set) var isPlaying = true
    private(set) var isWaiting = true
    private(set) var problem: String?
    private(set) var loadingNext = false
    private(set) var audio: [Track] = []
    private(set) var subtitles: [Track] = []
    private(set) var audioID: Int?
    private(set) var subtitleID: Int?
    /// Subtítulos de OpenSubtitles para este título (solo español e inglés).
    private(set) var online: [SubtitleHit] = []
    private(set) var onlineID: String?
    private(set) var onlineState = Online.searching
    private(set) var line: String?
    enum Online: Equatable { case searching, ready, loading(String), failed }
    /// Adelanto o atraso de los subtítulos, en segundos.
    private(set) var shift = 0.0
    var showControls = true
    /// Mientras haya un panel abierto no se esconden los controles.
    enum Panel: Equatable { case audio, subtitles, speed, cast, info, people, episodes }
    var panel: Panel?
    private(set) var rate: Float = 1
    /// Adelanto o atraso del audio, en segundos.
    private(set) var audioShift = 0.0
    private(set) var filled = false
    private(set) var canFloat = false
    /// Sigue vivo sin su pantalla: en la imagen flotante o en la tele.
    private(set) var isFloating = false
    /// La TV a la que se está mandando por Chromecast.
    private(set) var tv: CastDevice?
    var isCasting: Bool { tv != nil || Self.pretend }
    /// La TV de AirPlay que tiene la película en este momento.
    private(set) var airPlaying: String?
    /// La película se ve en otro lado y aquí queda el control.
    var isRemote: Bool { isCasting || airPlaying != nil }
    var placeName: String? { tv?.name ?? airPlaying }
    /// ¿Se puede regresar la película a este aparato?
    var canReturn: Bool { isCasting || airName != nil || macAir }
    /// Preparando el video para la TV.
    private(set) var connecting = false
    /// En la Mac: abrir la lista de AirPlay en cuanto esté listo.
    @ObservationIgnored var pickAir = false
    @ObservationIgnored private var airName: String?
    @ObservationIgnored private var ignoreAir = false
    private var macAir = false
    @ObservationIgnored private let route = AirRoute()
    @ObservationIgnored private var going: Task<Void, Never>?
    @ObservationIgnored private var server: BridgeServer?
    /// El índice del archivo: sirve para la TV y para la vista previa.
    @ObservationIgnored private var film: Task<MKVFile, Error>?
    /// El último minuto bueno. Si algo falla, se regresa aquí y no al principio.
    @ObservationIgnored private var spot = 0.0
    private var place: Double { started && position > 1 ? position : spot }
    /// Solo para las pruebas: enseña el control de la tele sin tener una.
    private static let pretend = UserDefaults.standard.bool(forKey: "LunetaTele")
    private(set) var people: [Person]?
    /// Aviso corto al adelantar o atrasar con doble toque.
    private(set) var hop: Double?
    /// Posición mientras arrastras la barra.
    var dragging: Double? { didSet { if let d = dragging { look(at: d) } } }
    /// El minuto que se enseña en la vista previa de la barra, y quién la dibuja.
    private(set) var looking: Double?
    private(set) var peek: Peek?
    @ObservationIgnored private var lookTask: Task<Void, Never>?

    @ObservationIgnored private let app: AppModel
    @ObservationIgnored private var timer: Task<Void, Never>?
    @ObservationIgnored private var hideTask: Task<Void, Never>?
    @ObservationIgnored private var lastSave = Date.distantPast
    @ObservationIgnored private var opened = Date()
    @ObservationIgnored private var pickedAudio = false
    @ObservationIgnored private var started = false
    @ObservationIgnored private var triedVLC = false
    @ObservationIgnored private let nowPlaying = NowPlaying()
    @ObservationIgnored private var hopTask: Task<Void, Never>?
    @ObservationIgnored private var begun = false
    @ObservationIgnored private var rawAudio: [Pick.Raw] = []
    @ObservationIgnored private var rawSubtitles: [Pick.Raw] = []
    /// Ya se anotó que terminó.
    @ObservationIgnored private var closed = false
    /// Lo que traías puesto al cambiar de motor.
    @ObservationIgnored private var keep: (audio: String?, subtitle: String?)?
    @ObservationIgnored private var giveTask: Task<Void, Never>?
    /// Para el historial: cuándo empezó y cuánto se ha visto de verdad, sin contar pausas.
    @ObservationIgnored private var watch: Watch?
    @ObservationIgnored private var watched = 0.0
    @ObservationIgnored private var lastTick = Date()
    @ObservationIgnored private var cues: [Cue] = []
    @ObservationIgnored private var subtitleTask: Task<Void, Never>?
    @ObservationIgnored private var decidedSubtitles = false
    @ObservationIgnored private var startedAt = Date()
    /// Último tiempo que dio el reproductor y cuándo cambió: sirve para que el texto entre a tiempo.
    @ObservationIgnored private var heard = (time: 0.0, at: Date())

    /// 4 segundos; las pruebas automáticas piden más porque tocan lento.
    private static let hideDelay = max(4, UserDefaults.standard.double(forKey: "LunetaControles"))

    init(_ r: PlayRequest, app: AppModel) {
        self.app = app
        request = r
        engine = Self.make(r, start: Self.start(r, app), forceVLC: false)
        triedVLC = !r.version.isAppleFriendly
        spot = Self.start(r, app)
        tune()
    }

    private static func start(_ r: PlayRequest, _ app: AppModel) -> Double {
        let at = app.library.progress(for: r.videoID)?.resume ?? 0
        return at > 0 ? at - 5 : 0
    }

    private static func make(_ r: PlayRequest, start: Double, forceVLC: Bool) -> any Engine {
        let url = r.version.link ?? URL(fileURLWithPath: "/dev/null")
        return r.version.isAppleFriendly && !forceVLC ? AppleEngine(url: url, start: start) : VLCEngine(url: url, start: start)
    }

    /// Le pasa al motor nuevo lo que ya habías ajustado.
    private func tune() {
        engine.onFloat = { [weak self] on, back in self?.floated(on, back) }
        if rate != 1 { engine.setRate(rate) }
        if filled { engine.fill(true) }
    }

    func begin() {
        guard !begun else { poke(); return }
        begun = true
        ExternalScreen.shared.player = self; app.current = self
        nowPlaying.begin(self)
        CastCenter.shared.start() // para que las teles ya estén en la lista cuando la abras
        route.watch { [weak self] in self?.airSoon() }
        airChanged()
        Here.keepAwake(true)
        timer = Task { [weak self] in
            var n = 0
            while !Task.isCancelled {
                if n % 4 == 0 { self?.tick() }
                self?.refreshLine(); n += 1
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
        findSubtitles()
        poke()
    }

    func end() {
        save(); app.syncSoon()
        timer?.cancel(); hideTask?.cancel(); subtitleTask?.cancel(); hopTask?.cancel(); giveTask?.cancel()
        nowPlaying.end(); CastCenter.shared.stop()
        if app.current === self { app.current = nil }
        if ExternalScreen.shared.player === self { ExternalScreen.shared.player = nil }
        going?.cancel(); route.stop(); film?.cancel()
        engine.stop(); server?.stop(); server = nil; closePeek()
        Here.keepAwake(false)
    }

    private func tick() {
        position = engine.position; duration = engine.duration
        isPlaying = connecting || engine.isPlaying; isWaiting = connecting || engine.isWaiting
        if started, position > 1 { spot = position }
        let there = engine.applePlayer?.isExternalPlaybackActive == true ? airName ?? "la TV" : nil
        if airPlaying != there { airPlaying = there; if there != nil { panel = nil; if onlineID != nil, server?.bridge.cues.isEmpty == true { giveSubtitles() } } }
        sortTracks()
        audioID = engine.audioID; subtitleID = engine.subtitleID
        let step = min(2, Date().timeIntervalSince(lastTick)); lastTick = Date()
        if started, isPlaying, !isWaiting { watched += step }
        canFloat = engine.canFloat && !isRemote
        guard !connecting else { return }
        if position > 0.5, !started { started = true; startedAt = Date(); if rate != 1 { engine.setRate(rate) }; if audioShift != 0 { engine.setAudioDelay(audioShift) }; if Here.isMac { engine.setVolume(muted ? 0 : volume) }; poke() }
        nowPlaying.update(self)
        if started { checkSkips() }
        if peek == nil, started, duration > 60 { openPeek() }

        if let k = keep, started, !audio.isEmpty || Date().timeIntervalSince(startedAt) > 4 {
            keep = nil; pickedAudio = true; decidedSubtitles = true
            if let a = audio.first(where: { $0.name == k.audio }), a.id != audioID { engine.setAudio(a.id) }
            if onlineID != nil, server != nil { engine.showOnline() } else { engine.setSubtitle(subtitles.first { $0.name == k.subtitle }?.id) }
        }
        // Se pone sola la pista del idioma que escogiste en Ajustes; de fábrica, español latino.
        if keep == nil, !pickedAudio, started, rawAudio.count > 1 || Date().timeIntervalSince(startedAt) > 4 {
            pickedAudio = true
            if let id = Pick.audio(rawAudio, prefer: Self.preferred, original: original), id != audioID { engine.setAudio(id); audioID = id }
        }
        if keep == nil, !decidedSubtitles, started, Date().timeIntervalSince(startedAt) > 2 { decideSubtitles() }
        if let f = engine.failure {
            if !triedVLC, !canReturn { triedVLC = true; restart(forceVLC: true) } // el de Apple no pudo: se prueba con VLC
            else { problem = f }
        } else if !started, Date().timeIntervalSince(opened) > 45 {
            problem = "Esta versión está tardando demasiado. Prueba con otra."
        } else if started { problem = nil }

        if started, Date().timeIntervalSince(lastSave) > 8 { save() }
        if engine.hasEnded, started, !loadingNext, !closed {
            closed = true
            save(finished: true)
            if canGoNext, !isFloating || isRemote { next() } else if isFloating { app.closeFloating() }
        }
    }

    static var preferred: Pick.Audio { Pick.Audio(rawValue: UserDefaults.standard.string(forKey: "audioPreferido") ?? "") ?? .latino }
    /// Sin dato del addon, en la animación se deja el japonés por si es anime.
    private var original: String? { request.title.original ?? (request.title.genres.contains { ["Animación", "Anime"].contains($0) } ? "ja" : nil) }
    /// ¿Lo que se oye está en español? Entonces no hacen falta subtítulos.
    private var inSpanish: Bool { rawAudio.first { $0.id == audioID }.flatMap(Pick.language).map { $0 == "es" } ?? request.version.wantsLatino }

    /// Solo español, inglés y el idioma original; en subtítulos, solo español e inglés.
    private func sortTracks() {
        let a = engine.audio, t = engine.subtitles
        if a != rawAudio { rawAudio = a; audio = Pick.tidy(a, keep: original).map { Track(id: $0.id, name: $0.name) } }
        if t != rawSubtitles { rawSubtitles = t; subtitles = Pick.tidy(t, strict: true).map { Track(id: $0.id, name: $0.name) } }
    }

    private func restart(forceVLC: Bool = false, at: Double? = nil) { note(); launch(at: at ?? place, forceVLC: forceVLC) }

    func retry() { if tv == nil, server == nil { film = nil }; restart(forceVLC: triedVLC) }

    private func save(finished: Bool = false) {
        guard started, duration > 0 else { return }
        lastSave = Date()
        if watched >= 30 {
            if watch?.videoID != request.videoID { watch = Watch(videoID: request.videoID, title: request.title, episode: request.episode, started: Date().addingTimeInterval(-watched), device: app.deviceName) }
            if var w = watch { w.seconds = Int(watched); watch = w; app.log(w) }
        }
        app.save(.init(videoID: request.videoID, title: request.title, episode: request.episode, position: finished ? duration : position, duration: duration, file: request.version.key))
    }

    // MARK: Vista previa de la barra

    func look(at t: Double) {
        guard started, duration > 60 else { return }
        lookTask?.cancel(); openPeek()
        peek?.want(t); looking = t; poke()
    }
    /// Empieza a juntar los cuadros en cuanto la película va corriendo bien.
    private func openPeek() {
        guard peek == nil, let url = request.version.link else { return }
        peek = Peek(link: url, film: request.version.isAppleFriendly ? nil : movie(), key: request.videoID + "|" + request.version.name, duration: duration, near: position) { [weak self] in self?.isWaiting ?? true }
    }
    /// Al soltar se queda un momento, mientras la película llega a ese minuto.
    func lookAway(after seconds: Double = 0) {
        lookTask?.cancel(); peek?.rest()
        guard seconds > 0 else { looking = nil; return }
        lookTask = Task { [weak self] in try? await Task.sleep(for: .seconds(seconds)); if !Task.isCancelled { self?.looking = nil } }
    }
    private func closePeek() { lookTask?.cancel(); looking = nil; peek?.close(); peek = nil }

    // MARK: Controles

    func toggle() {
        if engine.hasEnded { go(0); return }
        isPlaying ? engine.pause() : engine.play(); isPlaying.toggle(); if !isPlaying { save() }; poke()
    }
    func jump(_ d: Double) { go(position + d) }
    func go(_ s: Double) {
        let t = min(max(0, s), max(0, duration - 1))
        position = t; poke()
        // Un video que ya terminó no acepta saltos: se abre otra vez en ese punto.
        spot = t; if connecting { return }
        if engine.hasEnded { restart(forceVLC: triedVLC, at: t) } else { engine.seek(t) }
    }
    func choose(audio id: Int) { engine.setAudio(id); audioID = id; poke() }
    func choose(subtitle id: Int?) {
        clearOnline()
        engine.setSubtitle(id); subtitleID = id; decidedSubtitles = true
        remember(id != nil); poke()
    }

    /// Doble toque a un lado del video.
    func hop(_ d: Double) {
        go(position + d)
        hop = (hop ?? 0) * d > 0 ? (hop ?? 0) + d : d
        hopTask?.cancel()
        hopTask = Task { try? await Task.sleep(for: .milliseconds(700)); if !Task.isCancelled { hop = nil } }
    }

    func choose(rate r: Float) { rate = r; engine.setRate(r); poke() }
    /// Volumen de la app en la Mac; se recuerda para la próxima.
    private(set) var volume = UserDefaults.standard.object(forKey: "volumen") as? Double ?? 1
    private(set) var muted = false
    func set(volume v: Double) { volume = min(1, max(0, v)); muted = false; UserDefaults.standard.set(volume, forKey: "volumen"); engine.setVolume(volume); poke() }
    func toggleMute() { muted.toggle(); engine.setVolume(muted ? 0 : volume); poke() }
    func toggleFill() { filled.toggle(); engine.fill(filled); poke() }

    /// El reproductor de Apple no sabe mover el audio: la primera vez se cambia a VLC en el mismo segundo.
    func nudgeAudio(_ d: Double) {
        guard !isRemote else { return }
        audioShift = d == 0 ? 0 : max(-5, min(5, ((audioShift + d) * 20).rounded() / 20))
        if !engine.canDelayAudio { let t = position; triedVLC = true; restart(forceVLC: true, at: t) }
        engine.setAudioDelay(audioShift); poke()
    }

    func open(_ p: Panel) { panel = panel == p ? nil : p; poke(); if p == .cast, panel != nil { CastCenter.shared.start() }; if p == .people { loadPeople() } }

    private func loadPeople() {
        guard people == nil else { return }
        let r = request
        Task {
            let l = (try? await Addon.standard.people(kind: r.title.kind, videoID: r.videoID))?.cast
            guard request.videoID == r.videoID else { return }
            people = (l?.isEmpty ?? true) ? r.title.cast.map { Person(name: $0) } : l
        }
    }

    // MARK: Flotante y tele

    func float() { engine.float(true) }

    private func floated(_ on: Bool, _ comeBack: Bool) {
        if on {
            isFloating = true; giveSubtitles()
            let wait = UserDefaults.standard.double(forKey: "LunetaEspera") // solo para las pruebas
            if wait > 0 { Task { try? await Task.sleep(for: .seconds(wait)); app.playing = nil } } else { app.playing = nil }
        }
        else if isFloating, !isRemote { if comeBack { app.restore() } else { app.closeFloating() } }
    }

    /// Volvió a tener pantalla.
    func returned() {
        isFloating = false; giveTask?.cancel(); poke()
        if onlineID != nil, !isRemote { engine.setSubtitle(nil) } // otra vez los dibuja la app
    }
    /// Se cerró la pantalla pero sigue en la tele.
    func leaveScreen() { isFloating = true }

    func cast(to d: CastDevice) { let t = place; save(); note(); panel = nil; tv = d; launch(at: t) }
    /// La película regresa a este aparato, justo donde iba.
    func stopCasting() { let t = place; save(); note(); tv = nil; macAir = false; ignoreAir = airName != nil; launch(at: t) }
    /// En la Mac el video se prepara antes de enseñar la lista de AirPlay.
    func openAir() { let t = place; save(); note(); pickAir = true; macAir = true; launch(at: t) }
    /// Al abrir la lista de AirPlay se va leyendo el índice, para que al escoger la TV ya esté.
    func warmAir() { if !request.version.isAppleFriendly { _ = movie() } }

    private func note() { if !audio.isEmpty, keep == nil { keep = (audio.first { $0.id == audioID }?.name, subtitles.first { $0.id == subtitleID }?.name) } }

    /// Al cambiar de motor la ruta de audio puede parpadear: se espera a que se asiente.
    @ObservationIgnored private var airTask: Task<Void, Never>?
    private func airSoon() { airTask?.cancel(); airTask = Task { try? await Task.sleep(for: .milliseconds(AirRoute.name == nil ? 1200 : 200)); if !Task.isCancelled { airChanged() } } }
    private func airChanged() {
        let now = ExternalScreen.shared.connected ? nil : AirRoute.name
        guard now != airName else { return }
        airName = now; if now != nil { ignoreAir = false }
        guard tv == nil else { return }
        if now != nil ? !(engine is AppleEngine) : server != nil { let t = place; save(); note(); launch(at: t) }
    }

    private func movie() -> Task<MKVFile, Error> {
        if let film { return film }
        let url = request.version.link ?? URL(fileURLWithPath: "/dev/null"), t = Task { try await MKVFile.open(url) }
        film = t; return t
    }

    /// Abre la película donde toca: en la TV, en AirPlay o aquí.
    private func launch(at t: Double, forceVLC: Bool = false) {
        going?.cancel(); giveTask?.cancel(); spot = t; position = t
        let air = airName != nil && !ignoreAir || macAir, easy = request.version.isAppleFriendly
        guard tv != nil || (air && !easy) else {
            connecting = false; server?.stop(); server = nil
            swap(Self.make(request, start: t, forceVLC: forceVLC || triedVLC)); return
        }
        connecting = true; problem = nil; engine.pause()
        let aim = tv, r = request
        going = Task { [weak self] in
            guard let self else { return }
            do {
                var ways: [CastEngine.Media] = []
                if easy, let l = r.version.link { ways = [.init(url: l, type: l.pathExtension.lowercased() == "m3u8" ? "application/x-mpegURL" : "video/mp4", pieces: false)] }
                else {
                    do { ways.append(.init(url: try await bridged(at: t), type: "application/x-mpegURL", pieces: true)) } catch { if aim == nil || error is CancellationError || Task.isCancelled { throw error } }
                    if aim != nil, let l = r.version.link { ways.append(.init(url: l, type: "video/x-matroska", pieces: false)) }
                }
                try Task.checkCancellation()
                if let aim { swap(CastEngine(aim, ways, title: r, start: t)) } else if let b = server?.bridge, let u = ways.first?.url {
                    guard !b.isHDR || AVPlayer.eligibleForHDRPlayback else { engine.stop(); started = false; opened = .distantFuture; connecting = false; problem = "Esta versión es HDR y esta pantalla no lo es. Para AirPlay elige una versión 1080p."; return }
                    swap(AppleEngine(url: u, start: t, bridge: b)) }
            } catch {
                guard !Task.isCancelled else { return }
                engine.stop(); started = false; opened = .distantFuture; connecting = false; film = nil
                problem = (error as? BridgeError)?.localizedDescription ?? "No se pudo preparar el video para la TV"
            }
        }
    }

    /// El video cortado en pedazos y servido en la red de la casa.
    private func bridged(at t: Double) async throws -> URL {
        let m = try await movie().value
        let lines = onlineID == nil ? [] : cues.map { Cue(start: $0.start + shift, end: $0.end + shift, text: $0.text) }
        let b = try await Bridge(m, start: t, original: original, prefer: Self.preferred, audio: keep?.audio, cues: lines, alike: tv != nil)
        let s = BridgeServer(b), u = try await s.start()
        guard !Task.isCancelled else { s.stop(); throw CancellationError() }
        server?.stop(); server = s; return u
    }

    private func swap(_ e: any Engine) {
        engine.onFloat = nil; engine.stop(); connecting = false
        started = false; closed = false; pickedAudio = false; decidedSubtitles = false; opened = Date(); problem = nil
        engine = e
        tune()
    }

    /// Donde la app no puede dibujar el texto encima, el motor recibe el archivo de subtítulos.
    private func giveSubtitles(after seconds: Double = 0) {
        giveTask?.cancel()
        guard !cues.isEmpty else { return }
        if isRemote || server != nil {
            // La lista que tiene la TV ya no cambia: se le manda otra, en el mismo minuto
            guard !request.version.isAppleFriendly else { return }
            giveTask = Task { try? await Task.sleep(for: .seconds(seconds)); if !Task.isCancelled { let t = place; note(); launch(at: t) } }
            return
        }
        let text = OpenSubtitles.srt(cues, shift: shift), url = FileManager.default.temporaryDirectory.appending(path: "\(VLCEngine.mark)-\(UUID().uuidString.prefix(6)).srt")
        guard (try? text.write(to: url, atomically: true, encoding: .utf8)) != nil else { return }
        giveTask = Task { try? await Task.sleep(for: .seconds(seconds)); if !Task.isCancelled { engine.attach(subtitles: url) } }
    }

    // MARK: Subtítulos

    /// Si apagas los subtítulos cuando el audio no está en español, la app ya no los pone sola.
    private func remember(_ on: Bool) { if !inSpanish { UserDefaults.standard.set(!on, forKey: "subtitulosApagados") } }

    private func clearOnline() {
        subtitleTask?.cancel(); subtitleTask = nil
        cues = []; line = nil; onlineID = nil; shift = 0
        if case .loading = onlineState { onlineState = .ready }
    }

    private func findSubtitles() {
        findSkips()
        clearOnline(); online = []; onlineState = .searching
        let r = request, id = r.videoID, name = r.version.hints?.filename ?? ""
        Task {
            let found = try? await OpenSubtitles.find(kind: r.title.kind, videoID: id, filename: name)
            guard request.videoID == id else { return }
            online = found ?? []; onlineState = found == nil ? .failed : .ready
            if autoWaiting { autoWaiting = false; autoOnline() }
        }
    }

    @ObservationIgnored private var autoWaiting = false

    /// Si el audio no está en español se ponen solos en español: primero los del archivo, si no, los de OpenSubtitles.
    private func decideSubtitles() {
        decidedSubtitles = true
        if let id = subtitleID, !subtitles.contains(where: { $0.id == id }) { engine.setSubtitle(nil) } // el archivo traía puesto otro idioma
        guard !inSpanish, !UserDefaults.standard.bool(forKey: "subtitulosApagados") else { return }
        let own = subtitles.filter { $0.name.range(of: "forced|forzad", options: [.regularExpression, .caseInsensitive]) == nil }
        if let i = Pick.spanishAudio(own.map(\.name)) { engine.setSubtitle(own[i].id) }
        else if onlineState == .searching { autoWaiting = true }
        else { autoOnline() }
    }

    private func autoOnline() {
        let list = online.filter(\.isSpanish), kind = request.title.kind
        guard !list.isEmpty, onlineID == nil else { return }
        subtitleTask = Task {
            guard let best = await OpenSubtitles.firstComplete(list, kind: kind), !Task.isCancelled else { return }
            show(best.hit, best.cues)
        }
    }

    func choose(online hit: SubtitleHit) {
        clearOnline(); decidedSubtitles = true; autoWaiting = false; onlineState = .loading(hit.id); remember(true); poke()
        subtitleTask = Task {
            do {
                let c = try await OpenSubtitles.cues(hit)
                guard !Task.isCancelled else { return }
                show(hit, c)
            } catch { if !Task.isCancelled { onlineState = .failed } }
        }
    }

    private func show(_ hit: SubtitleHit, _ c: [Cue]) {
        engine.setSubtitle(nil); subtitleID = nil
        cues = c; onlineID = hit.id; onlineState = .ready
        if isRemote || isFloating { giveSubtitles() }
    }

    func nudge(_ d: Double) { shift = d == 0 ? 0 : max(-60, min(60, ((shift + d) * 4).rounded() / 4)); if isRemote { giveSubtitles(after: 1.5) }; poke() }

    private func refreshLine() {
        guard !cues.isEmpty, !isRemote, !isFloating else { if line != nil { line = nil }; return }
        let t = engine.position
        if t != heard.time { heard = (t, Date()) }
        // VLC solo avisa el tiempo unas veces por segundo; entre avisos se calcula.
        let now = t + (isPlaying && !isWaiting ? min(1, Date().timeIntervalSince(heard.at)) : 0)
        let l = OpenSubtitles.line(at: now - shift, in: cues)
        if l != line { line = l }
    }

    func tapScreen() { if panel != nil { panel = nil; poke() } else if showControls { hide() } else { poke() } }
    private func hide() { hideTask?.cancel(); showControls = false; looking = nil; hideCursor() }
    private func hideCursor() {
        #if os(macOS)
        NSCursor.setHiddenUntilMouseMoves(true)
        #endif
    }

    /// Muestra los controles y los esconde solos después de un rato.
    func poke() {
        showControls = true
        hideTask?.cancel()
        hideTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(Self.hideDelay))
            guard let self, !Task.isCancelled, isPlaying, started, dragging == nil, panel == nil, !Here.voiceOver else { return }
            showControls = false; hideCursor()
        }
    }

    /// El cursor se movió. Llega muchas veces por segundo, así que se atiende dos veces por segundo.
    func stir() {
        guard !showControls || Date().timeIntervalSince(stirred) > 0.5 else { return }
        stirred = Date(); poke()
    }
    @ObservationIgnored private var stirred = Date.distantPast
    /// El cursor salió de la ventana: los controles se van con él.
    func cursorLeft() { if dragging == nil, problem == nil, started { panel = nil; hideTask?.cancel(); showControls = false; looking = nil } }

    // MARK: Saltar la entrada

    /// "Saltar intro" y sus parecidos, mientras toca.
    private(set) var offer: Skip.Offer?
    /// Acaba de empezar: se enseña aunque no haya controles.
    private(set) var freshOffer = false
    @ObservationIgnored private var skips: [Skip] = []
    @ObservationIgnored private var skipped: Skip?
    @ObservationIgnored private var offered = Date.distantPast

    private func findSkips() {
        skips = []; skipped = nil; offer = nil; freshOffer = false
        let r = request; guard r.episode != nil else { return }
        Task { let l = (try? await Addon.standard.skips(kind: r.title.kind, videoID: r.videoID)) ?? []; if request.videoID == r.videoID { skips = l } }
    }

    private func checkSkips() {
        let o = problem == nil && !isRemote && dragging == nil ? Skip.offer(skips, at: position, duration: duration, next: canGoNext, used: skipped) : nil
        if o != offer { if o != nil { offered = Date() }; offer = o }
        let f = o != nil && Date().timeIntervalSince(offered) < 12; if f != freshOffer { freshOffer = f }
    }

    func skip() {
        guard let o = offer else { return }
        skipped = o.part; offer = nil; freshOffer = false
        if let t = o.to { go(t) } else { next() }
        if panel == nil { hideTask?.cancel(); showControls = false }
    }

    // MARK: Episodios

    private var following: Episode? { request.episode.flatMap { request.title.episode(after: $0) }.flatMap { $0.isOut() ? $0 : nil } }
    var canGoNext: Bool { following != nil }

    func next() {
        guard let e = following, let addon = app.addon, !loadingNext else { return }
        play(e, addon)
    }

    func play(episode e: Episode) { if let addon = app.addon, !loadingNext { play(e, addon) } }

    private func play(_ e: Episode, _ addon: Addon) {
        save(); panel = nil; loadingNext = true; engine.pause()
        Task {
            defer { loadingNext = false }
            do {
                let v = try await addon.versions(kind: .series, videoID: e.id)
                // Misma versión que traías (4K Latino...) o la mejor que haya.
                guard let pick = v.first(where: { $0.name == request.version.name && !$0.doubt }) ?? Pick.best(v, prefer: Self.preferred) else { problem = "Todavía no hay versiones de \(e.code)."; return }
                guard timer?.isCancelled == false else { return }
                film?.cancel(); film = nil; closePeek()
                request = PlayRequest(title: request.title, episode: e, version: pick)
                watch = nil; watched = 0; people = nil; audioShift = 0
                triedVLC = !pick.isAppleFriendly
                clearOnline(); launch(at: Self.start(request, app)); findSubtitles(); poke()
            } catch { problem = error.localizedDescription }
        }
    }
}
