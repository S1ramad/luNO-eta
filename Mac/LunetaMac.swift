import SwiftUI
import AppKit
import LunetaCore

/// Al salir, espera un momento a que suba lo último que viste.
final class MacDelegate: NSObject, NSApplicationDelegate {
    @MainActor static weak var model: AppModel?
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
        guard let m = Self.model else { return .terminateNow }
        m.current?.end(); m.current = nil
        guard m.library.hasPending else { return .terminateNow }
        var told = false
        func leave() { if !told { told = true; s.reply(toApplicationShouldTerminate: true) } }
        Task { @MainActor in await m.sync(); leave() }
        Task { @MainActor in try? await Task.sleep(for: .seconds(4)); leave() }
        return .terminateLater
    }
}

@main
struct LunetaMacApp: App {
    @NSApplicationDelegateAdaptor(MacDelegate.self) private var delegate
    @State private var model: AppModel? = Secrets.unlock(ask: false) ? AppModel() : nil
    @State private var stamp = 0

    var body: some Scene {
        Window("Luneta", id: "luneta") {
            Group {
                if let model { MacRoot(stamp: stamp).environment(model).onAppear { MacDelegate.model = model } }
                else { Locked { model = AppModel() } }
            }
            .modifier(Fit())
            .overlay { Intro() }
            .preferredColorScheme(.dark)
            .tint(.white)
            .frame(minWidth: 980, minHeight: 620)
            .background(Color.fondo)
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1360, height: 860)
        .commands {
            CommandGroup(replacing: .newItem) {}
            CommandGroup(replacing: .appSettings) { Button("Ajustes…") { model?.settings = true }.keyboardShortcut(",").disabled(!free) }
            CommandGroup(after: .toolbar) { Button("Actualizar") { reload() }.keyboardShortcut("r").disabled(!free) }
        }
    }

    private var free: Bool { model?.stage == .app && model?.playing == nil }

    private func reload() {
        guard let model else { return }
        Task { model.clearLists(); await model.sync(); await model.loadManifest(force: true); await model.loadForYou(force: true); stamp += 1 }
    }
}

/// Después de actualizar, macOS pide la contraseña de la Mac para abrir lo que Luneta guardó en el llavero. Se avisa antes de que salga.
private struct Locked: View {
    var open: () -> Void
    @State private var busy = false
    var body: some View {
        VStack(spacing: 14) {
            Brand(title: "Luneta se actualizó", text: "Tu sesión está guardada en el llavero de esta Mac. macOS te va a pedir la contraseña de tu Mac para abrirla: elige Permitir siempre.")
            BigButton(text: "Abrir mi sesión", busy: busy) {
                busy = true
                Task { let ok = await Task.detached { Secrets.unlock(ask: true) }.value; busy = false; if ok { open() } }
            }
            .padding(.top, 20)
            Button("Mejor inicio sesión otra vez") { Secrets.reset(); open() }.font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap()).disabled(busy)
        }
        .frame(maxWidth: 440).padding(24).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private enum Place: Hashable { case home, catalogs, genres, shelf(String), list, history }

struct MacRoot: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase
    var stamp: Int

    var body: some View {
        @Bindable var model = model
        ZStack {
            switch model.stage {
            case .signIn: SignInView()
            case .profiles: ProfilesView()
            case .app:
                // Con un video abierto, lo de atrás se esconde y suelta el teclado: el marco del buscador se dibuja encima de todo
                Browser(stamp: stamp).id(model.profile?.id).disabled(model.playing != nil).opacity(model.playing == nil ? 1 : 0)
            }
            if let r = model.playing { PlayerView(request: r).id(r.id).ignoresSafeArea().transition(.opacity) }
        }
        .animation(.easeInOut(duration: 0.25), value: model.playing)
        .overlay(alignment: .bottom) { if model.playing == nil, let f = model.floating, f.isCasting { MiniRemote(player: f) } }
        .toolbarVisibility(model.playing == nil ? .automatic : .hidden, for: .windowToolbar)
        .modifier(AskInvite())
        .task { HomeNetwork.ask() }
        .sheet(isPresented: $model.needsPassword) { PasswordSheet() }
        .sheet(isPresented: $model.settings) { SettingsView() }
        .onOpenURL { link in Task { await model.open(link) } }
        .onChange(of: phase, initial: true) { _, now in if now == .active { Task { await model.sync(); await model.refreshStremio() } } } // también al abrir: tras el llavero la ventana ya está activa
    }
}

/// Barra lateral a la izquierda y la sección escogida a la derecha.
private struct Browser: View {
    @Environment(AppModel.self) private var model
    var stamp: Int
    @State private var place: Place? = .home
    @State private var query = ""
    @State private var again = 0

    private var shelves: [Shelf] { CatalogsView.sorted(model.manifest?.shelves ?? []) }
    private var searching: Bool { query.trimmingCharacters(in: .whitespaces).count > 1 }

    var body: some View {
        NavigationSplitView {
            List {
                item(.home) { Label("Inicio", systemImage: "house") }
                item(.genres) { Label("Géneros", systemImage: "theatermasks") }
                Section("Catálogos") {
                    item(.catalogs) { Label("Todos", systemImage: "square.grid.2x2") }
                    ForEach(shelves) { s in
                        item(.shelf(s.id)) { Label { Text(s.name) } icon: { ShelfIcon(name: s.name) } }
                    }
                }
                Section("Tu biblioteca") {
                    item(.list) { Label("Mi lista", systemImage: "heart") }
                    if model.email != nil { item(.history) { Label("Historial", systemImage: "clock") } }
                }
            }
            .searchable(text: $query, placement: .sidebar, prompt: "Buscar")
            .safeAreaInset(edge: .bottom) { profile }
            .scrollIndicators(.never)
            .toolbar(removing: .sidebarToggle)
            .frame(minWidth: 210)
            .navigationSplitViewColumnWidth(min: 210, ideal: 236, max: 300)
        } detail: {
            detail.id("\(place.map { "\($0)" } ?? "")\(searching)\(stamp).\(again)").toolbar(removing: .title)
        }
        .onChange(of: place) { _, _ in query = "" }
        .task { await model.loadManifest() }
        .task { try? await Task.sleep(for: .milliseconds(300)); NSApp.keyWindow?.makeFirstResponder(nil) } // al abrir, macOS selecciona el buscador solo
    }

    /// Picar una sección siempre lleva a su pantalla principal, aunque ya estés en ella con una ficha abierta.
    private func item(_ p: Place, @ViewBuilder _ label: () -> some View) -> some View {
        Button { query = ""; if place == p { again += 1 } else { place = p } } label: { label().frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect) }
            .buttonStyle(.plain).accessibilityAddTraits(place == p ? .isSelected : [])
            .listRowBackground(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.white.opacity(place == p ? 0.14 : 0)).padding(.horizontal, 8))
    }

    @ViewBuilder private var detail: some View {
        if searching { Screen { SearchView(typed: query) } } else {
            switch place ?? .home {
            case .home: Screen { HomeView() }
            case .genres: Screen { SearchView(typed: "") }
            case .catalogs: Screen { CatalogsView() }
            case .shelf(let id): Screen { if let s = shelves.first(where: { $0.id == id }) { ShelfView(shelf: s) } }
            case .list: Screen { MyListView() }
            case .history: Screen { HistoryView() }
            }
        }
    }

    private var profile: some View {
        Button { model.settings = true } label: {
            HStack(spacing: 10) {
                if let p = model.profile { Avatar(profile: p, size: 32); Text(p.name) } else { Image(systemName: "person.crop.circle").font(.system(size: 26, weight: .light)); Text("Ajustes") }
                Spacer(minLength: 0)
            }
            .font(.system(size: 14, weight: .semibold)).lineLimit(1).padding(.horizontal, 10).frame(height: 46).contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.horizontal, 8).padding(.bottom, 8).accessibilityHint("Abre los ajustes").accessibilityIdentifier("ajustes")
    }
}

/// El cuadrito de cada plataforma en la barra lateral.
private struct ShelfIcon: View {
    var name: String
    @ViewBuilder var body: some View {
        if name.hasSuffix("Nuevo") {
            Seal().fill(.white).frame(width: 18, height: 18).frame(width: 20, height: 20)
        } else {
            RoundedRectangle(cornerRadius: 5, style: .continuous).fill(CatalogsView.color(name)).frame(width: 20, height: 20)
                .overlay {
                    if name.hasPrefix("Apple") { apple.resizable().interpolation(.high).frame(width: 14, height: 14) }
                    else { Letter(name).fill(.white).frame(width: 12, height: 10) }
                }
        }
    }
}

/// Una letra centrada por su dibujo y no por su renglón: con Text, la H y la P se ven movidas en un cuadro tan chico.
private struct Letter: Shape {
    private let shape: Path
    init(_ s: String) {
        let base = NSFont.systemFont(ofSize: 40, weight: .bold)
        let font = (base.fontDescriptor.withDesign(.rounded).flatMap { NSFont(descriptor: $0, size: 40) } ?? base) as CTFont
        var letters = Array(s.prefix(1).uppercased().utf16), glyphs = [CGGlyph](repeating: 0, count: letters.count)
        CTFontGetGlyphsForCharacters(font, &letters, &glyphs, letters.count)
        shape = glyphs.first.flatMap { CTFontCreatePathForGlyph(font, $0, nil) }.map { Path($0) } ?? Path()
    }
    func path(in r: CGRect) -> Path {
        let b = shape.boundingRect
        guard b.height > 0 else { return Path() }
        let k = min(r.height / b.height, r.width / b.width)
        return shape.applying(CGAffineTransform(translationX: -b.midX, y: -b.midY).concatenating(CGAffineTransform(scaleX: k, y: -k)).concatenating(CGAffineTransform(translationX: r.midX, y: r.midY)))
    }
}

private let apple: Image = Bundle.main.url(forResource: "Manzana", withExtension: "png").flatMap { NSImage(contentsOf: $0) }.map { Image(nsImage: $0) } ?? Image(systemName: "tv")

/// Las teclas del reproductor. Son botones invisibles: así funcionan aunque los controles estén escondidos.
struct PlayerKeys: View {
    var player: PlayerModel
    var close: () -> Void
    var body: some View {
        ZStack {
            key(.space) { player.toggle() }
            key("k") { player.toggle() }
            key(.leftArrow) { player.hop(-10) }
            key(.rightArrow) { player.hop(10) }
            key(.upArrow) { player.set(volume: player.volume + 0.05) }
            key(.downArrow) { player.set(volume: player.volume - 0.05) }
            key("m") { player.toggleMute() }
            key("f") { NSApp.keyWindow?.toggleFullScreen(nil) }
            key("n") { player.next() }
            key(.escape) { escape() }
        }
        .opacity(0).accessibilityHidden(true)
        .onAppear { NSApp.keyWindow?.makeFirstResponder(nil) } // que el buscador suelte el teclado
    }
    private func key(_ k: KeyEquivalent, _ f: @escaping () -> Void) -> some View { Button("", action: f).keyboardShortcut(k, modifiers: []) }
    /// Primero cierra el panel, luego sale de pantalla completa y al final cierra el video.
    private func escape() {
        if player.panel != nil { player.tapScreen() }
        else if let w = NSApp.keyWindow, w.styleMask.contains(.fullScreen) { w.toggleFullScreen(nil) }
        else { close() }
    }
}
