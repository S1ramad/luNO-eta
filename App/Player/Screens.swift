import SwiftUI
import AVKit
import MediaPlayer
import LunetaCore

// MARK: Pantalla duplicada

/// Cuando duplicas la pantalla del iPhone en una tele, ahí se ve solo el video a pantalla completa y el teléfono queda de control.
@MainActor @Observable
final class ExternalScreen {
    static let shared = ExternalScreen()
    var connected = false
    weak var player: PlayerModel?
}

#if os(iOS)
final class ExternalSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: s)
        w.rootViewController = UIHostingController(rootView: ExternalView())
        w.isHidden = false; window = w
        ExternalScreen.shared.connected = true
    }
    func sceneDidDisconnect(_ scene: UIScene) { window = nil; ExternalScreen.shared.connected = false }
}

private struct ExternalView: View {
    private let screen = ExternalScreen.shared
    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let p = screen.player, !p.isRemote {
                Surface(video: p.engine.view).ignoresSafeArea()
                if let l = p.line {
                    Text(l).font(.system(size: 44, weight: .semibold)).multilineTextAlignment(.center).foregroundStyle(.white).shadow(color: .black, radius: 3, y: 1)
                        .padding(.horizontal, 18).padding(.vertical, 6).background(.black.opacity(0.45), in: .rect(cornerRadius: 12))
                        .frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, 50).padding(.horizontal, 120)
                }
            } else { brandImage.resizable().frame(width: 220, height: 220).clipShape(.rect(cornerRadius: 50, style: .continuous)) }
        }
    }
}

#endif

// MARK: Piezas

#if os(macOS)
/// Deja pasar los clics: los atiende la pantalla, no el video.
private final class Box: NSView { override func hitTest(_ p: NSPoint) -> NSView? { nil } }

struct Surface: NSViewRepresentable {
    var video: NSView
    func makeNSView(context: Context) -> NSView { let v = Box(); v.paintBlack(); return v }
    func updateNSView(_ box: NSView, context: Context) {
        guard video.superview !== box else { return }
        box.subviews.forEach { $0.removeFromSuperview() }
        video.frame = box.bounds; video.autoresizingMask = [.width, .height]
        box.addSubview(video)
    }
}

struct AirPlayButton: NSViewRepresentable {
    var player: AVPlayer?
    var model: PlayerModel
    func makeNSView(context: Context) -> AVRoutePickerView {
        let v = AVRoutePickerView(); v.isRoutePickerButtonBordered = false
        v.setRoutePickerButtonColor(.white, for: .normal); v.setRoutePickerButtonColor(NSColor(Color.coral), for: .active)
        v.player = player
        if model.pickAir { model.pickAir = false; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { v.subviews.compactMap { $0 as? NSButton }.first?.performClick(nil) } }
        return v
    }
    func updateNSView(_ v: AVRoutePickerView, context: Context) { if v.player !== player { v.player = player } }
}

/// El volumen de Luneta. El de la Mac se queda como lo tengas.
struct VolumeBar: View {
    var player: PlayerModel
    var body: some View { LevelBar(level: player.muted ? 0 : player.volume) { player.set(volume: $0) } }
}
#else
struct Surface: UIViewRepresentable {
    var video: UIView
    func makeUIView(context: Context) -> UIView { let v = UIView(); v.backgroundColor = .black; v.isUserInteractionEnabled = false; return v }
    func updateUIView(_ box: UIView, context: Context) {
        guard video.superview !== box else { return }
        box.subviews.forEach { $0.removeFromSuperview() }
        video.frame = box.bounds; video.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(video)
    }
}

/// Abre la lista de TVs de AirPlay. Al escoger una, la película se pasa sola.
struct AirPlayButton: UIViewRepresentable {
    var player: AVPlayer?
    var model: PlayerModel
    final class Guide: NSObject, AVRoutePickerViewDelegate {
        weak var model: PlayerModel?
        func routePickerViewWillBeginPresentingRoutes(_ v: AVRoutePickerView) { MainActor.assumeIsolated { model?.warmAir() } }
    }
    func makeCoordinator() -> Guide { let g = Guide(); g.model = model; return g }
    func makeUIView(context: Context) -> AVRoutePickerView {
        let v = AVRoutePickerView(); v.tintColor = .white; v.activeTintColor = UIColor(Color.coral); v.prioritizesVideoDevices = true; v.delegate = context.coordinator
        return v
    }
    func updateUIView(_ v: AVRoutePickerView, context: Context) {}
}

/// El volumen del aparato. iOS solo deja moverlo con su propio control, que va escondido detrás.
struct VolumeBar: View {
    var player: PlayerModel
    @State private var level: Double = Double(AVAudioSession.sharedInstance().outputVolume)
    @State private var watch: NSKeyValueObservation?
    @State private var slider = SystemVolume()
    @State private var touched = Date.distantPast

    var body: some View {
        LevelBar(level: level) { v in level = v; touched = Date(); slider.set(Float(v)); player.poke() }
            .background { slider.frame(width: 1, height: 1).opacity(0.02).allowsHitTesting(false) }
            .onAppear { watch = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.initial, .new]) { s, _ in let v = Double(s.outputVolume); Task { @MainActor in if Date().timeIntervalSince(touched) > 0.5 { level = v } } } }
            .onDisappear { watch = nil }
    }
}

struct SystemVolume: UIViewRepresentable {
    private let view = MPVolumeView(frame: .init(x: 0, y: 0, width: 100, height: 30))
    func makeUIView(context: Context) -> MPVolumeView { view }
    func updateUIView(_ v: MPVolumeView, context: Context) {}
    @MainActor func set(_ v: Float) { view.subviews.compactMap { $0 as? UISlider }.first?.value = v }
}
#endif

struct LevelBar: View {
    var level: Double
    var set: (Double) -> Void
    @State private var dragging = false

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: level == 0 ? "speaker.slash.fill" : level < 0.5 ? "speaker.wave.1.fill" : "speaker.wave.3.fill").font(.system(size: 14, weight: .semibold)).frame(width: 24)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(.white.opacity(0.32))
                    Capsule().fill(.white).frame(width: max(0, g.size.width * level))
                }
                .frame(height: dragging ? 9 : 6).frame(maxHeight: .infinity).contentShape(.rect)
                .gesture(DragGesture(minimumDistance: 0).onChanged { set(min(1, max(0, $0.location.x / g.size.width))); dragging = true }.onEnded { _ in dragging = false })
            }
        }
        .padding(.leading, 12).padding(.trailing, 16).frame(width: 170, height: 44).glass(.capsule)
        .animation(.snappy(duration: 0.15), value: dragging)
        .accessibilityElement().accessibilityLabel("Volumen").accessibilityValue("\(Int(level * 100)) por ciento").accessibilityIdentifier("volumen")
        .accessibilityAdjustableAction { set(min(1, max(0, level + ($0 == .increment ? 0.1 : -0.1)))) }
    }
}

/// Título, avance y botones en la pantalla bloqueada, el Centro de control y los audífonos.
@MainActor
final class NowPlaying {
    private var tokens: [(MPRemoteCommand, Any)] = []
    private var art: (String, MPMediaItemArtwork)?

    func begin(_ p: PlayerModel) {
        let c = MPRemoteCommandCenter.shared()
        func on(_ cmd: MPRemoteCommand, _ f: @escaping (PlayerModel, MPRemoteCommandEvent) -> Void) {
            tokens.append((cmd, cmd.addTarget { [weak p] e in guard let p else { return .noActionableNowPlayingItem }; MainActor.assumeIsolated { f(p, e) }; return .success }))
        }
        c.skipForwardCommand.preferredIntervals = [10]; c.skipBackwardCommand.preferredIntervals = [10]
        on(c.playCommand) { p, _ in if !p.isPlaying { p.toggle() } }
        on(c.pauseCommand) { p, _ in if p.isPlaying { p.toggle() } }
        on(c.togglePlayPauseCommand) { p, _ in p.toggle() }
        on(c.skipForwardCommand) { p, _ in p.jump(10) }
        on(c.skipBackwardCommand) { p, _ in p.jump(-10) }
        on(c.changePlaybackPositionCommand) { p, e in if let e = e as? MPChangePlaybackPositionCommandEvent { p.go(e.positionTime) } }
    }

    func update(_ p: PlayerModel) {
        var i: [String: Any] = [MPMediaItemPropertyTitle: p.request.episode?.name ?? p.request.title.name, MPMediaItemPropertyPlaybackDuration: p.duration,
                                MPNowPlayingInfoPropertyElapsedPlaybackTime: p.position, MPNowPlayingInfoPropertyPlaybackRate: p.isPlaying && !p.isWaiting ? Double(p.rate) : 0,
                                MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue]
        if let e = p.request.episode { i[MPMediaItemPropertyArtist] = "\(p.request.title.name), \(e.code)" }
        if let a = art, a.0 == p.request.title.id { i[MPMediaItemPropertyArtwork] = a.1 }
        else if let u = ImageSize.resize(p.request.title.poster, to: "w500") {
            let id = p.request.title.id
            Task { if let img = await ImageStore.shared.image(u) { art = (id, MPMediaItemArtwork(boundsSize: img.size) { _ in img }) } }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = i
        #if os(macOS)
        MPNowPlayingInfoCenter.default().playbackState = p.isPlaying ? .playing : .paused // sin esto la Mac ignora sus teclas
        #endif
    }

    func end() { for (c, t) in tokens { c.removeTarget(t) }; tokens = []; MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        #if os(macOS)
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        #endif
    }
}

/// Guarda el video en la ventana mientras no hay pantalla de reproductor: la imagen flotante necesita que siga ahí.
@MainActor
enum Backstage {
    static func keep(_ v: PlatformView) {
        #if os(macOS)
        guard let c = (NSApp.mainWindow ?? NSApp.windows.first { $0.isVisible })?.contentView else { return }
        v.autoresizingMask = []; v.frame = CGRect(x: 0, y: 0, width: 640, height: 360)
        c.addSubview(v, positioned: .below, relativeTo: nil)
        #else
        guard let w = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return }
        v.autoresizingMask = []; v.frame = CGRect(x: 0, y: 0, width: w.bounds.width, height: w.bounds.width * 9 / 16)
        w.insertSubview(v, at: 0)
        #endif
    }
}
