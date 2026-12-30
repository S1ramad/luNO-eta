import SwiftUI
import AVKit
import VLCKit
import LunetaCore

struct Track: Identifiable, Hashable { var id: Int; var name: String; var detail: String? = nil }

/// Lo que ambos reproductores saben hacer. La pantalla no se entera de cuál está usando.
@MainActor
protocol Engine: AnyObject {
    var view: PlatformView { get }
    var position: Double { get }
    var duration: Double { get }
    var isPlaying: Bool { get }
    var isWaiting: Bool { get }
    var hasEnded: Bool { get }
    var failure: String? { get }
    /// ¿Se puede mandar por AirPlay con video?
    var airPlay: Bool { get }
    /// El reproductor de Apple, para que el botón de AirPlay de la Mac sepa qué mandar.
    var applePlayer: AVPlayer? { get }
    /// De 0 a 1. Solo lo usa la Mac; en iPhone y iPad manda el volumen del aparato.
    func setVolume(_ v: Double)
    /// Todas las pistas del archivo, como vienen; la app escoge cuáles enseña.
    var audio: [Pick.Raw] { get }
    var audioID: Int? { get }
    var subtitles: [Pick.Raw] { get }
    var subtitleID: Int? { get }
    /// ¿Puede adelantar o atrasar el audio?
    var canDelayAudio: Bool { get }
    var canFloat: Bool { get }
    /// true al empezar la imagen flotante; false al terminar, y si hay que volver a la pantalla completa.
    var onFloat: ((_ on: Bool, _ comeBack: Bool) -> Void)? { get set }
    func play()
    func pause()
    func seek(_ seconds: Double)
    func setAudio(_ id: Int)
    func setSubtitle(_ id: Int?)
    func setRate(_ r: Float)
    func setAudioDelay(_ seconds: Double)
    /// Llena la pantalla recortando las orillas.
    func fill(_ on: Bool)
    func float(_ on: Bool)
    /// Pone los subtítulos de internet que van dentro de lo que se manda a la TV.
    func showOnline()
    /// Le da un archivo de subtítulos al motor, para cuando la app no puede dibujarlos (imagen flotante).
    func attach(subtitles url: URL)
    func stop()
}

extension Engine { func showOnline() {} }

// MARK: Reproductor de Apple (MP4, MOV, HLS)

#if os(macOS)
final class LayerView: NSView {
    let playerLayer = AVPlayerLayer()
    override init(frame: NSRect) { super.init(frame: frame); layer = playerLayer; wantsLayer = true }
    required init?(coder: NSCoder) { fatalError() }
}
#else
final class LayerView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}
#endif

extension PlatformView {
    func paintBlack() {
        #if os(macOS)
        wantsLayer = true; layer?.backgroundColor = .black
        #else
        backgroundColor = .black
        #endif
    }
}

@MainActor
final class AppleEngine: NSObject, Engine, AVPictureInPictureControllerDelegate {
    private let player: AVPlayer
    private let surface = LayerView()
    private var audioGroup: AVMediaSelectionGroup?
    private var textGroup: AVMediaSelectionGroup?
    private(set) var audio: [Pick.Raw] = []
    private(set) var subtitles: [Pick.Raw] = []
    private var pip: AVPictureInPictureController?
    private var comeBack = false
    var onFloat: ((Bool, Bool) -> Void)?
    /// Para AirPlay: de dónde salen los pedazos, y qué opción le toca a cada nombre.
    private let bridge: Bridge?
    private var online: AVMediaSelectionOption?
    private var voices: [AVMediaSelectionOption] = [], lines: [AVMediaSelectionOption] = []

    init(url: URL, start: Double, bridge: Bridge? = nil) {
        self.bridge = bridge
        let item = AVPlayerItem(url: url)
        if bridge != nil { item.preferredForwardBufferDuration = 30 }
        item.audioTimePitchAlgorithm = .timeDomain
        // El mismo aspecto que los que dibuja la app: letra blanca sobre negro a medias
        if let rule = AVTextStyleRule(textMarkupAttributes: [kCMTextMarkupAttribute_ForegroundColorARGB as String: [1, 1, 1, 1], kCMTextMarkupAttribute_CharacterBackgroundColorARGB as String: [0.5, 0, 0, 0], kCMTextMarkupAttribute_CharacterEdgeStyle as String: kCMTextMarkupCharacterEdgeStyle_None]) { item.textStyleRules = [rule] }
        player = AVPlayer(playerItem: item)
        super.init()
        player.allowsExternalPlayback = true
        #if os(iOS)
        player.usesExternalPlaybackWhileExternalScreenIsActive = false // con la pantalla duplicada, la app pone el video ella misma
        #endif
        surface.playerLayer.player = player
        surface.playerLayer.videoGravity = .resizeAspect
        surface.paintBlack()
        if AVPictureInPictureController.isPictureInPictureSupported() {
            pip = AVPictureInPictureController(playerLayer: surface.playerLayer)
            pip?.delegate = self
            #if os(iOS)
            pip?.canStartPictureInPictureAutomaticallyFromInline = true
            #endif
        }
        if start > 5 { player.seek(to: CMTime(seconds: start, preferredTimescale: 600), toleranceBefore: CMTime(seconds: 1, preferredTimescale: 600), toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600)) }
        Task { [weak self] in
            let a = try? await item.asset.loadMediaSelectionGroup(for: .audible)
            let t = try? await item.asset.loadMediaSelectionGroup(for: .legible)
            guard let self else { return }
            audioGroup = a; textGroup = t
            if let bridge { sort(bridge, a?.options ?? [], t?.options ?? []); return }
            voices = a?.options ?? []; lines = t?.options ?? []
            audio = (a?.options ?? []).enumerated().map { Pick.Raw(id: $0.offset, name: $0.element.displayName, code: $0.element.extendedLanguageTag) }
            subtitles = (t?.options ?? []).enumerated().filter { !$0.element.hasMediaCharacteristic(.containsOnlyForcedSubtitles) }
                .map { Pick.Raw(id: $0.offset, name: $0.element.displayName, code: $0.element.extendedLanguageTag) }
        }
        player.play()
    }

    var view: PlatformView { surface }
    var position: Double { let s = player.currentTime().seconds; return s.isFinite ? s : 0 }
    var duration: Double { let s = player.currentItem?.duration.seconds ?? 0; return s.isFinite ? s : 0 }
    var isPlaying: Bool { player.timeControlStatus != .paused }
    var isWaiting: Bool { player.timeControlStatus == .waitingToPlayAtSpecifiedRate }
    var hasEnded: Bool { duration > 0 && !isPlaying && position >= duration - 1 }
    var failure: String? { player.currentItem?.status == .failed ? (bridge != nil ? "No se pudo preparar esta versión para AirPlay. Prueba con otra." : player.currentItem?.error?.localizedDescription ?? "No se pudo abrir") : nil }
    var airPlay: Bool { true }
    var applePlayer: AVPlayer? { player }
    func setVolume(_ v: Double) { player.volume = Float(v) }
    var canDelayAudio: Bool { false }
    var canFloat: Bool { pip != nil }

    /// Le pone a cada pista el nombre que ya conoce la app; por nombre y, si el sistema lo cambió, por idioma.
    private func sort(_ b: Bridge, _ a: [AVMediaSelectionOption], _ t: [AVMediaSelectionOption]) {
        func title(_ o: AVMediaSelectionOption) -> [String] { [o.displayName] + AVMetadataItem.metadataItems(from: o.commonMetadata, filteredByIdentifier: .commonIdentifierTitle).compactMap(\.stringValue) }
        func match(_ names: [Bridge.Sound], _ all: [AVMediaSelectionOption]) -> [(Bridge.Sound, AVMediaSelectionOption)] {
            var left = all
            return names.compactMap { n in
                guard let i = left.firstIndex(where: { title($0).contains(n.name) }) ?? left.firstIndex(where: { $0.extendedLanguageTag == n.language }) ?? left.firstIndex(where: { $0.extendedLanguageTag?.prefix(2) == n.language.prefix(2) }) else { return nil }
                return (n, left.remove(at: i))
            }
        }
        online = b.cues.isEmpty ? nil : t.first { title($0).contains(Bridge.mark) } ?? t.first { $0.extendedLanguageTag == "es-MX" }
        let v = match(b.sounds.map(\.info), a), l = match(b.texts, t.filter { $0 != online })
        voices = v.map(\.1); lines = l.map(\.1)
        audio = v.enumerated().map { Pick.Raw(id: $0.offset, name: $0.element.0.name, code: $0.element.0.language) }
        subtitles = l.enumerated().map { Pick.Raw(id: $0.offset, name: $0.element.0.name, code: $0.element.0.language) }
    }

    private func selected(_ g: AVMediaSelectionGroup?, _ l: [AVMediaSelectionOption]) -> Int? {
        guard let g, let o = player.currentItem?.currentMediaSelection.selectedMediaOption(in: g) else { return nil }
        return l.firstIndex(of: o)
    }
    var audioID: Int? { selected(audioGroup, voices) }
    var subtitleID: Int? { selected(textGroup, lines) }
    func showOnline() { if let g = textGroup, let online { player.currentItem?.select(online, in: g) } }

    func play() { player.play() }
    func pause() { player.pause() }
    func seek(_ s: Double) { player.seek(to: CMTime(seconds: s, preferredTimescale: 600), toleranceBefore: .init(seconds: 0.5, preferredTimescale: 600), toleranceAfter: .init(seconds: 0.5, preferredTimescale: 600)) }
    func setAudio(_ id: Int) { if let g = audioGroup, voices.indices.contains(id) { player.currentItem?.select(voices[id], in: g) } }
    func setSubtitle(_ id: Int?) {
        guard let g = textGroup else { return }
        player.currentItem?.select(id.flatMap { lines.indices.contains($0) ? lines[$0] : nil }, in: g)
    }
    func setRate(_ r: Float) { player.defaultRate = r; if isPlaying { player.rate = r } }
    func setAudioDelay(_ seconds: Double) {}
    func fill(_ on: Bool) { surface.playerLayer.videoGravity = on ? .resizeAspectFill : .resizeAspect }
    func float(_ on: Bool) { on ? pip?.startPictureInPicture() : pip?.stopPictureInPicture() }
    func attach(subtitles url: URL) {}
    func stop() { pip?.stopPictureInPicture(); pip?.delegate = nil; player.pause(); player.replaceCurrentItem(with: nil) }

    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in comeBack = false; onFloat?(true, false) } }
    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) { Task { @MainActor in onFloat?(false, comeBack) } }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        MainActor.assumeIsolated { comeBack = true }
        done(true)
    }
}

// MARK: VLC (MKV y todo lo demás)

/// Lo que la ventana flotante le pide al reproductor.
final class VLCControls: NSObject, VLCPictureInPictureMediaControlling {
    weak var player: VLCMediaPlayer?
    var toggled: ((Bool) -> Void)?
    func play() { player?.play(); toggled?(true) }
    func pause() { player?.pause(); toggled?(false) }
    func seek(by offset: Int64, completion: (() -> Void)!) {
        guard let player else { completion?(); return }
        player.time = VLCTime(int: Int32(clamping: max(0, Int64(player.time.intValue) + offset)))
        completion?()
    }
    func mediaLength() -> Int64 { Int64(player?.media?.length.intValue ?? 0) }
    func mediaTime() -> Int64 { Int64(player?.time.intValue ?? 0) }
    func isMediaSeekable() -> Bool { player?.isSeekable ?? false }
    func isMediaPlaying() -> Bool { player?.isPlaying ?? false }
}

/// Donde VLC dibuja; también le ofrece la imagen flotante.
final class VLCSurface: PlatformView, VLCPictureInPictureDrawable {
    let controls = VLCControls()
    var ready: ((any VLCPictureInPictureWindowControlling) -> Void)?
    func mediaController() -> (any VLCPictureInPictureMediaControlling)! { controls }
    func pictureInPictureReady() -> (((any VLCPictureInPictureWindowControlling)?) -> Void)! {
        { [weak self] w in if let w { DispatchQueue.main.async { self?.ready?(w) } } }
    }
}

@MainActor
final class VLCEngine: Engine {
    /// El mismo aspecto que los subtítulos que dibuja la app: letra blanca sobre negro a medias.
    private let player = VLCMediaPlayer(options: ["--freetype-background-opacity=128", "--freetype-background-color=0", "--freetype-outline-thickness=0", "--freetype-shadow-opacity=0", "--freetype-bold"])
    private let surface = VLCSurface()
    private var window: (any VLCPictureInPictureWindowControlling)?
    private var wantsPlay = true
    private var lastMoved = Date()
    private var lastTime: Int32 = -1
    private let opened = Date()
    private let start: Double
    /// VLC pone el reloj en cero al terminar; se recuerda lo último bueno.
    private var last = (position: 0.0, duration: 0.0)
    /// A dónde tiene que llegar. A veces VLC pierde el salto, sobre todo recién abierto: se comprueba y se le pide otra vez.
    private var landing: Landing?
    private struct Landing { var goal: Double; var tries: Int; var asked: Date; var good: Date?; var from = 0.0 }
    var onFloat: ((Bool, Bool) -> Void)?

    init(url: URL, start: Double) {
        self.start = start
        if start > 5 { landing = Landing(goal: start, tries: 0, asked: Date()) }
        surface.paintBlack()
        surface.controls.player = player
        surface.controls.toggled = { [weak self] on in DispatchQueue.main.async { self?.wantsPlay = on; self?.lastMoved = Date() } }
        surface.ready = { [weak self] w in
            guard let self else { return }
            window = w
            w.stateChangeEventHandler = { [weak self] on in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if on { self.onFloat?(true, false); return }
                    // VLC no dice si la cerraron o la regresaron: al cerrarla, el video queda en pausa
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.onFloat?(false, self.player.isPlaying) }
                }
            }
        }
        player.drawable = surface
        if let media = VLCMedia(url: url) {
            // Todo lo que ya está en la fila tarda este tiempo en oírse: con 3 segundos, cambiar la velocidad se sentía lento.
            // El colchón contra internet lento lo pone la lectura adelantada, que no retrasa nada.
            media.addOption(":network-caching=700")
            media.addOption(":prefetch-buffer-size=65536")
            if start > 5 { media.addOption(":start-time=\(Int(start))") }
            player.media = media
        }
        player.play()
    }

    private var millis: Int32 { player.time.intValue }
    private var stopped: Bool { player.state == .stopped || player.state == .stopping }
    var view: PlatformView { surface }
    var position: Double {
        let p = Double(millis) / 1000
        if var l = landing {
            guard p > 0, player.isSeekable else { return l.tries == 0 ? 0 : l.goal }
            let waited = Date().timeIntervalSince(l.asked), now = Date()
            if abs(p - l.goal) < (waited > 3 ? 15 : 5) {
                // Se da por bueno cuando se sostiene: al abrir, el reloj puede marcar el minuto correcto y luego regresar a cero
                if let g = l.good, now.timeIntervalSince(g) > 1.5 { landing = nil; last.position = p; return p }
                if l.good == nil { l.good = now; landing = l }
                last.position = p
                return p
            }
            // El primer intento es del propio ":start-time", que VLC 4 no siempre respeta
            // Si el reloj sigue corriendo en el lugar viejo, el salto se perdió. Si está quieto, viene cargando y se le espera
            if l.tries == 0 || (waited > 2.5 && p > l.from + 1) || waited > 12 {
                if l.tries < 5 { l.tries += 1; l.asked = now; l.good = nil; l.from = p; landing = l; jump(l.goal) } else { landing = nil }
            }
            last.position = l.goal
            return l.goal
        }
        if p > 0, !stopped { last.position = p }
        return last.position
    }
    var duration: Double {
        let d = Double(player.media?.length.intValue ?? 0) / 1000
        if d > 0 { last.duration = d }
        return last.duration
    }
    var isPlaying: Bool { wantsPlay && !hasEnded }
    var isWaiting: Bool {
        guard wantsPlay, !hasEnded else { return false }
        // VLC dice "buffering" aunque ya esté corriendo; lo confiable es que el tiempo avance.
        if millis != lastTime { lastTime = millis; lastMoved = Date(); return millis <= 0 }
        return Date().timeIntervalSince(lastMoved) > 1.2
    }
    private var nearEnd: Bool { last.duration > 0 && last.position >= last.duration - max(8, last.duration * 0.01) }
    var hasEnded: Bool { stopped && nearEnd }
    var failure: String? {
        if player.state == .error { return "No se pudo abrir este archivo" }
        if stopped, wantsPlay, !nearEnd, Date().timeIntervalSince(opened) > 5 { return last.position > 0 ? "Se cortó la conexión con el video" : "No se pudo abrir este archivo" }
        return nil
    }
    var airPlay: Bool { false }
    var applePlayer: AVPlayer? { nil }
    func setVolume(_ v: Double) { player.audio?.volume = Int32((v * 100).rounded()) }
    var canDelayAudio: Bool { true }
    var canFloat: Bool { window != nil && AVPictureInPictureController.isPictureInPictureSupported() }

    private func list(_ t: [VLCMediaPlayer.Track]) -> [Pick.Raw] { t.enumerated().map { Pick.Raw(id: $0.offset, name: $0.element.trackName, code: $0.element.language) } }
    var audio: [Pick.Raw] { list(player.audioTracks) }
    var subtitles: [Pick.Raw] { list(player.textTracks).filter { !$0.name.contains(Self.mark) } }
    var audioID: Int? { player.audioTracks.firstIndex { $0.isSelected } }
    var subtitleID: Int? { player.textTracks.firstIndex { $0.isSelected && !$0.trackName.contains(Self.mark) } }

    func play() { wantsPlay = true; lastMoved = Date(); player.play(); window?.invalidatePlaybackState() }
    func pause() { wantsPlay = false; player.pause(); window?.invalidatePlaybackState() }
    func seek(_ s: Double) { landing = Landing(goal: max(0, s), tries: 1, asked: Date(), from: Double(millis) / 1000); last.position = s; jump(s) }
    private func jump(_ s: Double) { lastMoved = Date(); player.time = VLCTime(int: Int32(max(0, s) * 1000)); window?.invalidatePlaybackState() }
    func setAudio(_ id: Int) { if player.audioTracks.indices.contains(id) { player.audioTracks[id].isSelectedExclusively = true } }
    func setSubtitle(_ id: Int?) {
        if let id, player.textTracks.indices.contains(id) { player.textTracks[id].isSelectedExclusively = true } else { player.deselectAllTextTracks() }
    }
    func setRate(_ r: Float) { player.rate = r; window?.invalidatePlaybackState() }
    func setAudioDelay(_ seconds: Double) { player.currentAudioPlaybackDelay = Int(seconds * 1_000_000) }
    func fill(_ on: Bool) { player.videoFitMode = on ? .larger : .smaller }
    func float(_ on: Bool) { on ? window?.startPictureInPicture() : window?.stopPictureInPicture() }
    /// Así se llaman los archivos que pone la app, para no enseñarlos como si vinieran en el video.
    static let mark = "luneta-subs"
    func attach(subtitles url: URL) { _ = player.addPlaybackSlave(url, type: .subtitle, enforce: true) }
    func stop() { window?.stopPictureInPicture(); window = nil; onFloat = nil; player.stop(); player.drawable = nil }
}
