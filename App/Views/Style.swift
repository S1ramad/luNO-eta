import SwiftUI
import ImageIO
import LunetaCore

extension Color {
    #if os(macOS)
    static let fondo = Color(red: 0.043, green: 0.051, blue: 0.078)
    #else
    static let fondo = Color("Fondo")
    #endif
    static let coral = Color(red: 1, green: 0.435, blue: 0.42)
    static let suave = Color(red: 0.725, green: 0.737, blue: 0.784)
}

/// Medidas según el espacio: en iPad todo respira más. Con la ventana angosta (Split View) se usa lo del iPhone.
struct Look: Equatable {
    var wide = false
    var margin: CGFloat { wide ? 40 : 20 }
    var gap: CGFloat { wide ? 16 : 12 }
    var poster: CGFloat { Here.isMac ? 166 : wide ? 138 : 112 }
    /// Tres pósters por renglón en el iPhone.
    var grid: [GridItem] { Here.isMac ? [GridItem(.adaptive(minimum: 150, maximum: 240), spacing: 12)] : [GridItem(.adaptive(minimum: wide ? 130 : 104, maximum: 200), spacing: wide ? 12 : 10)] }
    var heading: CGFloat { wide ? 22 : 20 }
    var still: CGFloat { wide ? 256 : 214 }
    var genre: CGFloat { wide ? 150 : 118 }
    var rows: CGFloat { wide ? 34 : 28 }
}

private struct LookKey: EnvironmentKey { static let defaultValue = Look() }
extension EnvironmentValues { var look: Look { get { self[LookKey.self] } set { self[LookKey.self] = newValue } } }

/// Se pone una sola vez, en la raíz.
struct Fit: ViewModifier {
    @Environment(\.horizontalSizeClass) private var width
    func body(content: Content) -> some View { content.environment(\.look, Look(wide: Here.isMac || (Here.isPad && width == .regular))) }
}

extension View {
    /// Vidrio de iOS 26; en versiones anteriores, el desenfoque clásico.
    @ViewBuilder func glass<S: Shape>(_ shape: S) -> some View {
        if #available(iOS 26, macOS 26, *) { glassEffect(.regular.interactive(), in: shape) }
        else { background(.ultraThinMaterial, in: shape).overlay(shape.stroke(.white.opacity(0.2), lineWidth: 1)) }
    }
}

extension View {
    /// iOS 26 opaca lo que queda bajo la barra de arriba; en las portadas eso apaga el título.
    @ViewBuilder func clearTop() -> some View {
        if #available(iOS 26, macOS 26, *) { scrollEdgeEffectHidden(true, for: .top) } else { self }
    }
}

extension View {
    /// En la Mac la portada sigue por debajo de la barra lateral.
    @ViewBuilder func underSidebar() -> some View {
        #if os(macOS)
        if #available(macOS 26, *) { backgroundExtensionEffect() } else { self }
        #else
        self
        #endif
    }
}

struct RoundGlassLabel: View {
    var icon: String
    var size: CGFloat = 44
    var color: Color = .white
    var body: some View {
        Image(systemName: icon).font(.system(size: size * 0.4, weight: .semibold)).foregroundStyle(color)
            .frame(width: size, height: size).contentShape(.circle).glass(.circle)
    }
}

struct HeartButton: View {
    @Environment(AppModel.self) private var model
    var title: Title
    var size: CGFloat = 44
    var body: some View {
        let on = model.isLiked(title)
        Button { model.toggleLike(title) } label: { RoundGlassLabel(icon: on ? "heart.fill" : "heart", size: size, color: on ? .coral : .white) }
            .buttonStyle(.plain)
            .sensoryFeedback(.impact(weight: .light), trigger: on)
            .accessibilityLabel(on ? "Quitar de Mi lista" : "Agregar a Mi lista")
            .accessibilityIdentifier("corazon")
    }
}

struct PlayLabel: View {
    var text: String
    var icon = "play.fill"
    var body: some View {
        Label(text, systemImage: icon).font(.system(size: 17, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(Color.fondo).frame(maxWidth: .infinity).frame(height: 52).background(.white, in: .capsule)
    }
}

// MARK: Imágenes

actor ImageStore {
    static let shared = ImageStore()
    private let memory: NSCache<NSURL, PlatformImage> = { let c = NSCache<NSURL, PlatformImage>(); c.totalCostLimit = 120_000_000; return c }()
    private var running: [URL: Task<PlatformImage?, Never>] = [:]
    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.urlCache = URLCache(memoryCapacity: 10_000_000, diskCapacity: 300_000_000, diskPath: "imagenes")
        c.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: c)
    }()

    func image(_ url: URL) async -> PlatformImage? {
        if let i = memory.object(forKey: url as NSURL) { return i }
        if let t = running[url] { return await t.value }
        let session = session
        let t = Task<PlatformImage?, Never> {
            guard let (d, _) = try? await session.data(from: url), let i = PlatformImage(data: d) else { return nil }
            return await i.byPreparingForDisplay() ?? i
        }
        running[url] = t
        let i = await t.value
        running[url] = nil
        if let i { memory.setObject(i, forKey: url as NSURL, cost: Int(i.size.width * i.size.height * i.scale * i.scale * 4)) }
        return i
    }
}

/// Imagen que llena su espacio sin empujar el diseño.
struct RemoteImage: View {
    var url: URL?
    var fit = false
    @State private var image: PlatformImage?
    @State private var loaded: URL?

    var body: some View {
        Group {
            if fit {
                if let image { Image(photo: image).resizable().scaledToFit() } else { Color.clear }
            } else {
                Color.white.opacity(image == nil ? 0.07 : 0)
                    .overlay { if let image { Image(photo: image).resizable().scaledToFill().transition(.opacity) } }
                    .clipped()
            }
        }
        .task(id: url) {
            guard let url else { image = nil; loaded = nil; return }
            if loaded != url { image = nil }
            let i = await ImageStore.shared.image(url)
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.2)) { image = i }
            loaded = url
        }
        .accessibilityHidden(true)
    }
}

struct PosterView: View {
    var title: Title
    var radius: CGFloat = 14
    var body: some View {
        RemoteImage(url: ImageSize.resize(title.poster, to: "w500"))
            .overlay {
                if title.poster == nil {
                    Text(title.name).font(.system(size: 15, weight: .semibold)).multilineTextAlignment(.center).padding(10)
                }
            }
            .aspectRatio(2 / 3, contentMode: .fit)
            .clipShape(.rect(cornerRadius: radius))
    }
}

struct PosterLink: View {
    var title: Title
    var radius: CGFloat = 14
    var body: some View {
        NavigationLink(value: title) { PosterView(title: title, radius: radius) }
            .buttonStyle(.plain).lift()
            .accessibilityLabel(title.name)
            .accessibilityIdentifier("poster")
            .contextMenu { LikeMenu(title: title) }
    }
}

struct LikeMenu: View {
    @Environment(AppModel.self) private var model
    var title: Title
    var body: some View {
        let on = model.isLiked(title)
        Button(on ? "Quitar de Mi lista" : "Agregar a Mi lista", systemImage: on ? "heart.slash" : "heart") { model.toggleLike(title) }
    }
}

/// Un botón de puro texto: se puede picar en todo su alto y sus orillas, no solo sobre las letras.
struct TextTap: ButtonStyle {
    @Environment(\.isEnabled) private var on
    func makeBody(configuration c: Configuration) -> some View {
        Group { if c.role == .destructive { c.label.foregroundStyle(.red) } else { c.label } }
            .padding(.horizontal, 14).frame(minHeight: 44).contentShape(.rect).opacity(!on ? 0.4 : c.isPressed ? 0.6 : 1)
    }
}

struct Problem: View {
    var text: String
    var retry: () -> Void
    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "wifi.exclamationmark").font(.system(size: 34)).foregroundStyle(Color.suave)
            Text(text).font(.system(size: 16)).multilineTextAlignment(.center).foregroundStyle(Color.suave)
            Button("Intentar de nuevo", action: retry).font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap())
        }
        .padding(28).frame(maxWidth: .infinity)
    }
}

/// Sombra detrás de la hora y la batería para que siempre se lean.
struct StatusShade: View {
    var body: some View {
        LinearGradient(colors: [.fondo.opacity(0.85), .fondo.opacity(0)], startPoint: .top, endPoint: .bottom)
            .frame(height: 72).frame(maxWidth: .infinity).ignoresSafeArea(edges: .top).allowsHitTesting(false).accessibilityHidden(true)
    }
}

/// Un sello de orilla ondulada.
struct Seal: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        for i in 0...180 {
            let a = Double(i) / 180 * 2 * .pi, d = min(r.width, r.height) / 2 * (0.89 + 0.11 * cos(a * 10))
            let q = CGPoint(x: r.midX + d * cos(a), y: r.midY + d * sin(a))
            if i == 0 { p.move(to: q) } else { p.addLine(to: q) }
        }
        p.closeSubpath()
        return p
    }
}

