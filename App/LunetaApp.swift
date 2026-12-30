import SwiftUI
import AVFoundation
import LunetaCore

/// Solo el reproductor puede girar la pantalla del iPhone; lo demás se queda en vertical.
final class AppDelegate: NSObject, UIApplicationDelegate {
    static var playerOpen = false

    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, policy: .longFormVideo)
        return true
    }

    /// La pantalla de una tele cuando se duplica el teléfono.
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: s.role)
        if s.role == .windowExternalDisplayNonInteractive { c.delegateClass = ExternalSceneDelegate.self }
        return c
    }

    func application(_ app: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        if UIDevice.current.userInterfaceIdiom == .pad { return .all }
        return Self.playerOpen ? .landscape : .portrait
    }

    @MainActor static func rotate(player: Bool) {
        playerOpen = player
        guard UIDevice.current.userInterfaceIdiom == .phone,
              let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
        for w in scene.windows { w.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations() }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: player ? .landscapeRight : .portrait))
    }
}

@main
struct LunetaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .modifier(Fit())
                .environment(model)
                .overlay { Intro() }
                .preferredColorScheme(.dark)
                .tint(.white)
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase

    var body: some View {
        @Bindable var model = model
        Group {
            switch model.stage {
            case .signIn: SignInView()
            case .profiles: ProfilesView()
            case .app where Here.isPad: PadTabs().id(model.profile?.id)
            case .app:
                TabView(selection: $model.tab) {
                    Tab("Inicio", systemImage: "house.fill", value: AppModel.Section.home) { Screen { HomeView() } }
                    Tab("Catálogos", systemImage: "square.grid.2x2.fill", value: AppModel.Section.catalogs) { Screen { CatalogsView() } }
                    Tab("Mi lista", systemImage: "heart.fill", value: AppModel.Section.list) { Screen { MyListView() } }
                    Tab("Buscar", systemImage: "magnifyingglass", value: AppModel.Section.search, role: .search) { Screen { SearchView() } }
                }
                .id(model.profile?.id)
            }
        }
        .overlay(alignment: .bottom) { if model.playing == nil, let f = model.floating, f.isRemote { MiniRemote(player: f) } }
        .fullScreenCover(item: $model.playing) { PlayerView(request: $0) }
        .fullScreenCover(isPresented: $model.scanning) { ScanView() }
        .modifier(AskInvite())
        .task { HomeNetwork.ask() }
        .sheet(isPresented: $model.needsPassword) { PasswordSheet() }
        .onOpenURL { link in Task { await model.open(link) } }
        .onChange(of: phase) { _, now in
            if now == .active { model.back(); Task { await model.sync(); await model.refreshStremio() } }
            else if now == .background { model.away(); if model.library.hasPending { finishInBackground() } }
        }
    }
}

/// Al salir de la app se piden unos segundos para terminar de subir los cambios.
extension RootView {
    private func finishInBackground() {
        let extra = ExtraTime()
        Task { await model.sync(); extra.end() }
    }
}

@MainActor private final class ExtraTime {
    private var id = UIBackgroundTaskIdentifier.invalid
    init() { id = UIApplication.shared.beginBackgroundTask { [weak self] in MainActor.assumeIsolated { self?.end() } } }
    func end() { if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
}

// MARK: iPad

/// El menú del iPad: en una pastilla arriba o, con su botón, como barra lateral con las plataformas, igual que en la Mac. El sistema recuerda cómo lo dejas.
private struct PadTabs: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var width
    @AppStorage("menuDelIPad") private var custom = TabViewCustomization()

    private var shelves: [Shelf] { CatalogsView.sorted(model.manifest?.shelves ?? []) }

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.tab) {
            Tab("Inicio", systemImage: "house.fill", value: AppModel.Section.home) { Screen { HomeView() } }.customizationID("inicio").customizationBehavior(.disabled, for: .sidebar, .tabBar)
            Tab("Catálogos", systemImage: "square.grid.2x2.fill", value: AppModel.Section.catalogs) { Screen { CatalogsView() } }.customizationID("catalogos")
            Tab("Mi lista", systemImage: "heart.fill", value: AppModel.Section.list) { Screen { MyListView() } }.customizationID("lista")
            Tab("Buscar", systemImage: "magnifyingglass", value: AppModel.Section.search, role: .search) { Screen { SearchView() } }.customizationID("buscar")
            TabSection("Plataformas") {
                ForEach(shelves) { s in
                    Tab(value: AppModel.Section.shelf(s.id)) { Screen { ShelfView(shelf: s) } } label: { Label { Text(s.name) } icon: { Badge.image(s.name) } }.customizationID("plataforma-\(s.id)")
                }
            }
            .customizationID("plataformas").defaultVisibility(.hidden, for: .tabBar).hidden(width == .compact || shelves.isEmpty)
            TabSection("Tu biblioteca") {
                Tab("Historial", systemImage: "clock", value: AppModel.Section.history) { Screen { HistoryView() } }.customizationID("historial")
            }
            .customizationID("biblioteca").defaultVisibility(.hidden, for: .tabBar).hidden(width == .compact || model.email == nil)
        }
        .tabViewStyle(.sidebarAdaptable)
        .tabViewCustomization($custom)
        .tabViewSidebarBottomBar {
            Button { model.settings = true } label: {
                HStack(spacing: 10) {
                    if let p = model.profile { Avatar(profile: p, size: 36); Text(p.name) } else { Image(systemName: "person.crop.circle").font(.system(size: 28, weight: .light)); Text("Ajustes") }
                    Spacer(minLength: 0)
                }
                .font(.system(size: 16, weight: .semibold)).lineLimit(1).frame(height: 48).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityHint("Abre los ajustes").accessibilityIdentifier("ajustes-barra")
        }
        .sheet(isPresented: $model.settings) { SettingsView() }
        .task { await model.loadManifest() }
    }
}

/// El circulito de cada plataforma. La barra lateral solo acepta imágenes, así que se dibuja una vez y se guarda.
@MainActor private enum Badge {
    private static var made: [String: Image] = [:]
    static func image(_ name: String) -> Image {
        if let i = made[name] { return i }
        let r = ImageRenderer(content: Drawing(name: name)); r.scale = 3
        guard let u = r.uiImage else { return Image(systemName: "play.tv") }
        let i = Image(uiImage: u.withRenderingMode(.alwaysOriginal)); made[name] = i
        return i
    }
    private struct Drawing: View {
        var name: String
        var body: some View {
            if name == newestName { Seal().fill(.white).frame(width: 25, height: 25).frame(width: 28, height: 28) }
            else {
                Circle().fill(CatalogsView.color(name)).frame(width: 28, height: 28).overlay {
                    if name.hasPrefix("Apple"), let a = UIImage(named: "Manzana.png") { Image(uiImage: a).resizable().interpolation(.high).scaledToFit().frame(width: 16, height: 16) }
                    else { Text(name.prefix(1).uppercased()).font(.system(size: 15, weight: .bold, design: .rounded)).foregroundStyle(.white) }
                }
            }
        }
    }
}
