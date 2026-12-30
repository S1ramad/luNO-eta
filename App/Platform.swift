import SwiftUI
import Network
import LunetaCore
#if os(macOS)
import AppKit
#endif

// Todo lo que cambia entre iPhone, iPad y Mac vive aquí; las pantallas son las mismas.

#if os(macOS)
typealias PlatformView = NSView
typealias PlatformImage = NSImage

enum Here {
    static let isPhone = false, isPad = false, isMac = true
    /// Hay espacio de sobra: iPad o Mac.
    static let isBig = true
    static var device: String { "Mac" }
    static var system: String { let v = ProcessInfo.processInfo.operatingSystemVersion; return "macOS \(v.majorVersion).\(v.minorVersion)" }
    @MainActor static var voiceOver: Bool { NSWorkspace.shared.isVoiceOverEnabled }

    @MainActor private static var awake: NSObjectProtocol?
    /// Que no se apague la pantalla mientras se ve algo.
    @MainActor static func keepAwake(_ on: Bool) {
        if on, awake == nil { awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "Reproduciendo un video") }
        else if !on, let a = awake { ProcessInfo.processInfo.endActivity(a); awake = nil }
    }
    @MainActor static func turn(player: Bool) {}
}

extension NSImage {
    var scale: CGFloat { 1 }
    func byPreparingForDisplay() async -> NSImage? { self }
}
extension Image { init(photo: PlatformImage) { self.init(nsImage: photo) } }

/// Un dibujo que va suelto en la app.
func looseImage(_ name: String) -> Image { Bundle.main.url(forResource: name, withExtension: "png").flatMap { NSImage(contentsOf: $0) }.map { Image(nsImage: $0) } ?? Image(systemName: "moon.fill") }
/// El logo va suelto en la app: sin Xcode no hay catálogo de imágenes.
let brandImage: Image = Bundle.main.url(forResource: "Marca", withExtension: "png").flatMap { NSImage(contentsOf: $0) }.map { Image(nsImage: $0) } ?? Image(systemName: "moon.stars.fill")

extension View {
    func inlineTitle() -> some View { self }
    func clearBar() -> some View { toolbarBackgroundVisibility(.hidden, for: .windowToolbar) }
    func arrowOnly() -> some View { self }
    func bar(hidden: Bool) -> some View { self }
    func emailKeys() -> some View { autocorrectionDisabled() }
    func codeKeys() -> some View { autocorrectionDisabled() }
    func linkKeys() -> some View { autocorrectionDisabled() }
    func noCaps() -> some View { self }
    func playerChrome(remote: Bool) -> some View { self }
    /// En la Mac una hoja necesita que le digan su tamaño.
    func sheetSize(_ w: CGFloat = 520, _ h: CGFloat = 560) -> some View { frame(minWidth: w, idealWidth: w, minHeight: h, idealHeight: h) }
    /// El buscador de una hoja va arriba de la lista.
    func searchBar(_ text: Binding<String>, prompt: String) -> some View {
        safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 8) { Image(systemName: "magnifyingglass").foregroundStyle(Color.suave); TextField(prompt, text: text).textFieldStyle(.plain).font(.system(size: 15)) }
                .padding(.horizontal, 14).frame(height: 38).background(.white.opacity(0.1), in: .capsule).padding(.horizontal, 20).padding(.vertical, 10).background(.bar)
        }
    }
    /// Crece un poco al pasar el cursor.
    func lift() -> some View { modifier(Lift()) }
    /// Flechas a los lados de una fila, para quien usa mouse.
    func arrows() -> some View { modifier(Arrows()) }
}

extension ToolbarItemPlacement { static var trailing: ToolbarItemPlacement { .primaryAction } }

/// Ajustes con el aspecto de los de macOS.
struct Rows<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View { Form { content }.formStyle(.grouped) }
}

private struct Lift: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var over = false
    func body(content: Content) -> some View {
        content.scaleEffect(over && !calm ? 1.035 : 1).brightness(over ? 0.05 : 0).animation(.snappy(duration: 0.18), value: over).onHover { over = $0 }
    }
}

private struct Arrows: ViewModifier {
    private struct Spot: Equatable { var x: CGFloat = 0; var width: CGFloat = 0; var total: CGFloat = 0 }
    @State private var place = ScrollPosition(edge: .leading)
    @State private var spot = Spot()
    @State private var over = false

    func body(content: Content) -> some View {
        content.scrollPosition($place)
            .onScrollGeometryChange(for: Spot.self) { g in
                Spot(x: g.contentOffset.x + g.contentInsets.leading, width: g.containerSize.width - g.contentInsets.leading - g.contentInsets.trailing, total: g.contentSize.width)
            } action: { _, s in spot = s }
            .overlay(alignment: .leading) { if over, spot.x > 8 { arrow("chevron.left", "Anterior", -1).padding(.leading, 12) } }
            .overlay(alignment: .trailing) { if over, spot.x + spot.width < spot.total - 8 { arrow("chevron.right", "Siguiente", 1).padding(.trailing, 12) } }
            .onHover { h in withAnimation(.easeOut(duration: 0.15)) { over = h } }
    }

    private func arrow(_ icon: String, _ name: String, _ way: CGFloat) -> some View {
        Button {
            let to = min(max(0, spot.x + way * spot.width * 0.8), max(0, spot.total - spot.width))
            withAnimation(.smooth(duration: 0.45)) { place.scrollTo(x: to) }
        } label: { RoundGlassLabel(icon: icon, size: 40) }
        .buttonStyle(.plain).accessibilityLabel(name)
    }
}
#else
typealias PlatformView = UIView
typealias PlatformImage = UIImage

enum Here {
    @MainActor static var isPhone: Bool { UIDevice.current.userInterfaceIdiom == .phone }
    @MainActor static var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
    static let isMac = false
    @MainActor static var isBig: Bool { isPad }
    @MainActor static var device: String { UIDevice.current.model }
    @MainActor static var system: String { "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)" }
    @MainActor static var voiceOver: Bool { UIAccessibility.isVoiceOverRunning }
    @MainActor static func keepAwake(_ on: Bool) { UIApplication.shared.isIdleTimerDisabled = on }
    @MainActor static func turn(player: Bool) { AppDelegate.rotate(player: player) }
}

extension Image { init(photo: PlatformImage) { self.init(uiImage: photo) } }
func looseImage(_ name: String) -> Image { UIImage(named: name + ".png").map { Image(uiImage: $0) } ?? Image(systemName: "moon.fill") }
/// En las versiones armadas en la Mac el logo va suelto; con Xcode sale del catálogo de imágenes.
let brandImage = UIImage(named: "Luna.png").map { Image(uiImage: $0) } ?? Image("Marca")

extension View {
    func inlineTitle() -> some View { navigationBarTitleDisplayMode(.inline) }
    func clearBar() -> some View { toolbarBackground(.hidden, for: .navigationBar) }
    /// Solo la flecha para regresar, sin texto.
    func arrowOnly() -> some View { toolbarRole(.editor) }
    func bar(hidden: Bool) -> some View { toolbar(hidden ? .hidden : .visible, for: .navigationBar) }
    func emailKeys() -> some View { keyboardType(.emailAddress) }
    func codeKeys() -> some View { keyboardType(.numberPad) }
    func linkKeys() -> some View { keyboardType(.URL) }
    func noCaps() -> some View { textInputAutocapitalization(.never) }
    func playerChrome(remote: Bool) -> some View { statusBarHidden(!remote).persistentSystemOverlays(remote ? .automatic : .hidden) }
    func sheetSize(_ w: CGFloat = 0, _ h: CGFloat = 0) -> some View { self }
    func searchBar(_ text: Binding<String>, prompt: String) -> some View { searchable(text: text, placement: .navigationBarDrawer(displayMode: .always), prompt: prompt) }
    func lift() -> some View { self }
    func arrows() -> some View { self }
}

extension ToolbarItemPlacement { static var trailing: ToolbarItemPlacement { .topBarTrailing } }

struct Rows<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View { List { content } }
}
#endif

/// Pide el permiso de red local al abrir la app, y no hasta que picas Chromecast. El sistema solo pregunta la primera vez.
@MainActor enum HomeNetwork {
    private static var browser: NWBrowser?
    static func ask() {
        guard browser == nil else { return }
        let b = NWBrowser(for: .bonjour(type: "_googlecast._tcp", domain: nil), using: .tcp)
        b.start(queue: .main); browser = b
        Task { try? await Task.sleep(for: .seconds(20)); b.cancel() }
    }
}

/// Abre una ficha desde código, para lo que se puede tocar y también deslizar.
struct Visit { var title: (Title) -> Void = { _ in }; var play: (PlayNow) -> Void = { _ in } }
private struct VisitKey: EnvironmentKey { static var defaultValue: Visit { Visit() } }
extension EnvironmentValues { var visit: Visit { get { self[VisitKey.self] } set { self[VisitKey.self] = newValue } } }

/// Cada sección con su propia navegación a fichas y plataformas.
struct Screen<Content: View>: View {
    @ViewBuilder var content: Content
    @State private var path = NavigationPath()
    @State private var last = Date.distantPast
    /// Dos toques seguidos no abren dos veces lo mismo.
    private func open(_ go: () -> Void) { guard Date().timeIntervalSince(last) > 0.7 else { return }; last = Date(); go() }
    var body: some View {
        NavigationStack(path: $path) {
            content
                .environment(\.visit, Visit { t in open { path.append(t) } } play: { p in open { path.append(p) } })
                .background(Color.fondo)
                .navigationDestination(for: Title.self) { DetailView(preview: $0) }
                .navigationDestination(for: PlayNow.self) { DetailView(preview: $0.title, autoplay: !$0.resume, resume: $0.resume) }
                .navigationDestination(for: Person.self) { PersonView(person: $0) }
                .navigationDestination(for: Genre.self) { GenreView(genre: $0) }
                .navigationDestination(for: ListPage.self) { ListPageView(page: $0) }
                .navigationDestination(for: Shelf.self) { ShelfView(shelf: $0).environment(\.visit, Visit { t in open { path.append(t) } } play: { p in open { path.append(p) } }) }
                .navigationDestination(for: ShelfPage.self) { ShelfGridView(shelf: $0.shelf, pick: $0.pick) }
        }
    }
}
