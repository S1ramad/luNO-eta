import SwiftUI
import LunetaCore

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.look) private var look
    @State private var settings = false
    @State private var heroes: [Title] = []
    /// Lo que ya salió en otra fila no se repite en las de abajo.
    @State private var used = UsedTitles()
    @State private var round = 0
    @State private var shownDay = 0
    @Environment(\.scenePhase) private var phase

    private var day: Int { Calendar.current.ordinality(of: .day, in: .era, for: .now) ?? 0 }

    var body: some View {
        let mine = model.forYou
        ScrollView {
            LazyVStack(alignment: .leading, spacing: look.rows) {
                HeroCarousel(titles: heroes).overlay(alignment: .top) { if !look.wide { topBar } }
                if let e = model.manifestError { Problem(text: e) { Task { await start(force: true) } } }
                // Siempre primero lo que dejaste a medias y luego lo tuyo
                ContinueRow().id("seguir")
                if model.forYouReady, mine.isEmpty { TasteInvite() }
                if !mine.isEmpty { strip("Para ti", mine.mixed) }
                if moreSeries { topSeries; topMovies } else { topMovies; topSeries }
                ForEach(rows(mine), id: \.key) { row($0) }
            }
            .id(round)
            .padding(.bottom, 24)
        }
        .scrollIndicators(.never)
        .ignoresSafeArea(edges: .top)
        .overlay(alignment: .top) { StatusShade() }
        // En iPad las pestañas van arriba al centro y el perfil a su derecha, en la barra del sistema
        .clearTop()
        .bar(hidden: !look.wide).clearBar().inlineTitle()
        .toolbar { if look.wide, !Here.isMac { if model.email != nil { ToolbarItem(placement: .trailing) { Button { model.scanning = true } label: { Image(systemName: "qrcode.viewfinder") }.accessibilityLabel("Escanear QR").accessibilityIdentifier("escanear") } }; ToolbarItem(placement: .trailing) { Button { settings = true } label: { if let p = model.profile { Avatar(profile: p, size: 32) } else { Image(systemName: "person.fill") } }.accessibilityLabel("Ajustes").accessibilityIdentifier("ajustes") } } }
        .sheet(isPresented: $settings) { SettingsView() }
        .refreshable { async let s: Void = model.sync(); await start(force: true); await s }
        .task(id: model.addon) { await start(force: false) }
        // Si la dejaste abierta desde ayer, Inicio se arma con lo de hoy
        .onChange(of: phase) { _, p in if p == .active, shownDay != 0, shownDay != day { Task { await start(force: true) } } }
        .onChange(of: model.playing) { old, new in if old != nil, new == nil { Task { await model.loadForYou() } } }
        .onChange(of: model.forYou) { _, f in used.keep("para ti", f.mixed.prefix(24)) }
    }

    /// Si ves más series que películas, las series van antes.
    private var moreSeries: Bool { model.moreSeries }

    private var topMovies: some View { list("Top 10 películas en México hoy", Genre.list(.movie, "top"), ranked: true) }
    private var topSeries: some View { list("Top 10 series en México hoy", Genre.list(.series, "top"), ranked: true) }

    private enum Line {
        case genres, because(ForYou.Because), list(String, CatalogInfo)
        var key: String { switch self { case .genres: "generos"; case .because(let b): "por-\(b.id)"; case .list(let n, _): n } }
    }

    /// El resto se mezcla: una fila que sale de lo que ves y una general, y así. Las generales cambian de lugar cada día.
    private func rows(_ mine: ForYou) -> [Line] {
        var yours: [Line] = mine.because.map(Line.because)
        let picks = Category.order(taste: mine.taste, day: day).prefix(10).map { Line.list($0.name, $0.catalog) }
        // Entre "Porque viste..." van las categorías que más van contigo
        for (i, c) in picks.enumerated() { yours.insert(c, at: min(i * 2 + (mine.because.isEmpty ? 0 : 1), yours.count)) }
        var general: [Line] = [
            .genres,
            .list("Novedades en películas", Genre.list(.movie, "nuevo")), .list("Novedades en series", Genre.list(.series, "nuevo")),
            .list("Películas aclamadas por la crítica", Genre.list(.movie, "crit")), .list("Series aclamadas por la crítica", Genre.list(.series, "crit")),
            .list("Películas poco conocidas que valen la pena", Genre.list(.movie, "joyas")),
        ]
        if moreSeries { general.swapAt(1, 2); general.swapAt(3, 4) }
        let turn = day % general.count
        general = Array(general[turn...] + general[..<turn])
        var out: [Line] = []
        for i in 0..<max(yours.count, general.count) { if i < yours.count { out.append(yours[i]) }; if i < general.count { out.append(general[i]) } }
        return out
    }

    @ViewBuilder private func row(_ l: Line) -> some View {
        switch l {
        case .genres: GenreRow()
        case .because(let b): because(b)
        case .list(let n, let c): list(n, c)
        }
    }

    private func strip(_ name: String, _ titles: [Title]) -> some View {
        VStack(alignment: .leading, spacing: 10) { RowTitle(text: name); PosterStrip(titles: titles, tastes: true) }
    }

    private func list(_ name: String, _ c: CatalogInfo, ranked: Bool = false) -> some View {
        CatalogRow(name: name, catalog: c, list: ListPage(name: name, catalog: c), ranked: ranked, used: ranked ? nil : used)
    }

    @ViewBuilder private func because(_ b: ForYou.Because) -> some View {
        if let t = name(b.id) { VStack(alignment: .leading, spacing: 10) { RowTitle(text: t); PosterStrip(titles: b.metas) } }
    }

    /// "Porque viste..." si lo reprodujo; si solo lo escogió o le dio corazón, "Porque te gusta...".
    private func name(_ id: String) -> String? {
        if let t = model.library.progress.first(where: { $0.title.id == id })?.title { return "Porque viste \(t.name)" }
        return (model.library.liked + model.tastes).first { $0.id == id }.map { "Porque te gusta \($0.name)" }
    }

    private var topBar: some View {
        HStack {
            Text("Inicio").font(.system(size: 32, weight: .bold)).shadow(color: .black.opacity(0.4), radius: 8).accessibilityAddTraits(.isHeader)
            Spacer()
            if model.email != nil {
                // Discreto: solo el ícono, sin fondo
                Button { model.scanning = true } label: { Image(systemName: "qrcode.viewfinder").font(.system(size: 19, weight: .medium)).foregroundStyle(.white.opacity(0.85)).shadow(color: .black.opacity(0.5), radius: 6).frame(width: 44, height: 44).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityLabel("Escanear QR para entrar en otro aparato").accessibilityIdentifier("escanear")
            }
            Button { settings = true } label: {
                if let p = model.profile { Avatar(profile: p, size: 36).padding(4).glass(.circle) } else { RoundGlassLabel(icon: "person.fill") }
            }
            .buttonStyle(.plain)
                .accessibilityLabel("Ajustes").accessibilityIdentifier("ajustes")
        }
        .padding(.horizontal, 20).padding(.top, 62)
    }

    private func start(force: Bool) async {
        shownDay = day
        if force { model.clearLists(); used.clear(); round += 1 }
        async let m: Void = model.loadManifest(force: force)
        await model.loadForYou(force: force)
        await m
        guard heroes.isEmpty || force else { return }
        // La portada pasa por lo mejor de "Para ti"; sin gustos todavía, por lo más visto. Cada día empieza en otro título.
        var options = Array(model.forYou.mixed.prefix(12))
        if options.filter({ $0.background != nil }).count < 4 {
            let m = (try? await model.titles(Genre.list(.movie, "top"))) ?? [], s = (try? await model.titles(Genre.list(.series, "top"))) ?? []
            options = (0..<max(m.count, s.count)).flatMap { i in [m, s].compactMap { i < $0.count ? $0[i] : nil } }
        }
        options = Array(options.filter { $0.background != nil }.prefix(10))
        guard !options.isEmpty else { return }
        let first = day % options.count
        heroes = Array(options[first...] + options[..<first])
    }
}

/// Recuerda qué enseñó cada fila para no repetirlo en las siguientes.
@MainActor final class UsedTitles {
    private var rows: [String: Set<String>] = [:]
    func clear() { rows = [:] }
    func keep(_ row: String, _ t: some Sequence<Title>) { rows[row] = Set(t.map(\.id)) }
    func fresh(_ l: [Title], for row: String) -> [Title] {
        let others = rows.filter { $0.key != row }.values.reduce(into: Set<String>()) { $0.formUnion($1) }
        let new = l.filter { !others.contains($0.id) }
        let out = new.count >= 8 ? new : l // mejor repetir que dejar la fila casi vacía
        keep(row, out.prefix(8))
        return out
    }
}

/// La portada: pasa sola de un título a otro cada 10 segundos, o deslizando. Una foto se funde en la otra siguiendo al dedo.
struct HeroCarousel: View {
    @Environment(AppModel.self) private var model
    @Environment(\.look) private var look
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var calm
    var titles: [Title]
    @State private var index = 0
    /// La que viene entrando, qué tanto se ve ya (de 0 a 1) y de qué lado llega: 1 derecha, -1 izquierda.
    @State private var next: Int?
    @State private var mix: CGFloat = 0
    @State private var side: CGFloat = 1
    @State private var dragging = false
    /// true cuando ya va a quedarse la nueva.
    @State private var landing = false
    /// Cada cambio lleva su número, para que el final de uno viejo no mueva al nuevo.
    @State private var turnID = 0
    @State private var beat = 0
    /// La ficha completa de cada uno, que trae el logotipo.
    @State private var full: [String: Title] = [:]
    @State private var visible = false
    @State private var swipe = Swipe()
    private static let seconds = 10.0

    private struct Turn: Equatable { var index: Int; var first: String?; var running: Bool; var beat: Int }
    private struct Layer: Identifiable { var id: String; var title: Title?; var incoming: Bool }
    /// Se detiene mientras ves un video, en otra pantalla o con "Reducir movimiento".
    private var running: Bool { titles.count > 1 && visible && !calm && !Here.voiceOver && model.playing == nil && phase != .background }
    /// La bolita cambia a la mitad del camino.
    private var shown: Int { if let next, mix > 0.5 { next } else { index } }

    private var layers: [Layer] {
        guard let now = titles.indices.contains(index) ? titles[index] : titles.first else { return [Layer(id: "vacia", title: nil, incoming: false)] }
        var l = [Layer(id: now.id, title: full[now.id] ?? now, incoming: false)]
        if let next, titles.indices.contains(next), titles[next].id != now.id { let t = titles[next]; l.append(Layer(id: t.id, title: full[t.id] ?? t, incoming: true)) }
        return l
    }

    var body: some View {
        ZStack {
            ForEach(layers) { l in HeroPhoto(title: l.title, swipe: swipe).opacity(l.incoming ? mix : 1).zIndex(l.incoming ? 1 : 0).allowsHitTesting(!l.incoming).accessibilityHidden(l.incoming) }
            ForEach(layers) { l in
                if let t = l.title { HeroInfo(title: t, dots: titles.count > 1, swipe: swipe).modifier(Blend(mix: mix, incoming: l.incoming, side: side)).zIndex(2).allowsHitTesting(!l.incoming).accessibilityHidden(l.incoming) }
            }
        }
        .containerRelativeFrame(.vertical) { h, _ in look.wide ? min(640, max(440, h * 0.6)) : min(620, max(440, h * 0.66)) }
        .clipped()
        .overlay(alignment: .bottom) { if titles.count > 1 { Dots(count: titles.count, index: shown, seconds: running ? Self.seconds : nil, beat: beat) { go($0) }.padding(.bottom, look.wide ? 10 : 0) } }
        #if os(macOS)
        .overlay { if titles.count > 1, over { sides } }
        .onHover { h in withAnimation(.easeOut(duration: 0.15)) { over = h }; if h { watchPad() } else { unwatchPad() } }
        .onDisappear { unwatchPad() }
        .simultaneousGesture(DragGesture(minimumDistance: 10)
            .onChanged { d in if abs(d.translation.width) > abs(d.translation.height) { swipe.at = Date() } }
            .onEnded { d in
                let x = d.translation.width, y = d.translation.height
                guard abs(x) > abs(y) else { return }
                swipe.end()
                guard titles.count > 1, abs(x) > 40 || abs(d.predictedEndTranslation.width) > 120, abs(x) > abs(y) * 1.3 else { return }
                turn(x < 0 ? 1 : -1)
            })
        #else
        // Solo se queda con lo que va de lado: hacia abajo o arriba, el dedo mueve la página aunque empiece aquí
        .gesture(SidePan { x, width in drag(x, width) } ended: { x, speed in drop(x, speed) })
        #endif
        .accessibilityAction(named: "Siguiente") { go(index + 1) }
        .onAppear { visible = true }.onDisappear { visible = false }
        .onChange(of: titles.first?.id) { _, _ in still { turnID += 1; index = 0; next = nil; mix = 0; landing = false } }
        .task(id: Turn(index: index, first: titles.first?.id, running: running && !dragging, beat: beat)) {
            guard !titles.isEmpty else { return }
            let start = ContinuousClock.now
            await prepare(index)
            // Las de los lados ya listas, para que no parpadeen al deslizar
            if titles.count > 1 { await prepare(index + 1); await prepare(index + titles.count - 1) }
            guard running, !dragging else { return }
            try? await Task.sleep(until: start + .seconds(Self.seconds), clock: .continuous)
            if !Task.isCancelled { go(index + 1) }
        }
    }

    #if os(macOS)
    @State private var over = false
    @State private var pad = Pad()
    private final class Pad { var monitor: Any?; var x = 0.0, y = 0.0, fired = false }

    /// Deslizar con dos dedos en el trackpad, o con uno en el Magic Mouse. Solo escucha mientras el cursor está en la portada.
    private func watchPad() {
        guard pad.monitor == nil else { return }
        let pad = pad
        pad.x = 0; pad.y = 0; pad.fired = false
        pad.monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { e in
            guard e.hasPreciseScrollingDeltas, titles.count > 1, model.playing == nil else { return e }
            if e.phase == .began { pad.x = 0; pad.y = 0; pad.fired = false }
            // El impulso de después de soltar no cuenta como otro
            if !e.momentumPhase.isEmpty { return pad.fired ? nil : e }
            pad.x += e.scrollingDeltaX; pad.y += e.scrollingDeltaY
            guard abs(pad.x) > abs(pad.y) * 1.3 else { return e }
            if !pad.fired, abs(pad.x) > 40 { pad.fired = true; turn(pad.x < 0 ? 1 : -1) }
            return nil
        }
    }
    private func unwatchPad() { if let m = pad.monitor { NSEvent.removeMonitor(m); pad.monitor = nil } }

    /// Con mouse: flechas a los lados.
    private var sides: some View {
        HStack {
            Button { turn(-1) } label: { RoundGlassLabel(icon: "chevron.left", size: 32) }.accessibilityLabel("Recomendación anterior")
            Spacer()
            Button { turn(1) } label: { RoundGlassLabel(icon: "chevron.right", size: 32) }.accessibilityLabel("Recomendación siguiente")
        }
        .buttonStyle(.plain).padding(.horizontal, 4)
    }
    #endif

    private func still(_ change: () -> Void) { var t = Transaction(); t.disablesAnimations = true; withTransaction(t, change) }

    /// Deja lista la portada antes de otro movimiento: si una ya iba entrando, se queda; si no, se quita.
    private func settle() {
        guard next != nil else { return }
        still { turnID += 1; if landing, let next { index = next }; next = nil; mix = 0; landing = false }
    }

    private func finish(_ lands: Bool, _ a: Animation) {
        turnID += 1; landing = lands
        let id = turnID
        withAnimation(a) { mix = lands ? 1 : 0 } completion: {
            guard id == turnID else { return }
            settle()
            if !lands { beat += 1 } // la misma otra vez: el reloj empieza de nuevo
        }
    }

    private func drag(_ x: CGFloat, _ width: CGFloat) {
        guard titles.count > 1 else { return }
        swipe.at = Date()
        if !dragging { settle(); dragging = true }
        let step = x < 0 ? 1 : -1
        still { next = (index + step + titles.count) % titles.count; side = CGFloat(step); mix = min(1, abs(x) / max(1, width * 0.7)) }
    }

    private func drop(_ x: CGFloat, _ speed: CGFloat) {
        swipe.end()
        guard dragging else { return }
        dragging = false
        // Cuenta también un deslizón corto pero rápido
        let lands = next != nil && (mix > 0.3 || (abs(speed) > 320 && (speed < 0) == (x < 0)))
        finish(lands, .smooth(duration: lands ? 0.5 : 0.35))
    }

    /// La siguiente o la anterior.
    private func turn(_ step: Int) { go(index + step, from: CGFloat(step), .smooth(duration: 0.55)) }

    private func go(_ i: Int, from: CGFloat = 1, _ a: Animation = .easeInOut(duration: 0.9)) {
        guard titles.count > 1, !dragging else { return }
        settle()
        let to = (i % titles.count + titles.count) % titles.count
        guard to != index else { return }
        if calm { still { index = to }; return }
        still { next = to; side = from; mix = 0 }
        turnID += 1
        let id = turnID
        // Primero aparece transparente y en la vuelta siguiente se funde
        DispatchQueue.main.async { if id == turnID, !dragging { finish(true, a) } }
    }

    private func prepare(_ i: Int) async {
        let t = titles[i % titles.count]
        if full[t.id] == nil, let f = try? await model.addon?.details(kind: t.kind, id: t.id) { full[t.id] = f }
        let f = full[t.id] ?? t
        if let u = ImageSize.resize(f.background ?? f.poster, to: look.wide ? "original" : "w1280") { _ = await ImageStore.shared.image(u) }
    }
}

/// El texto de una se va antes de que llegue el de la otra, con un paso corto de lado. Así nunca se enciman.
private struct Blend: ViewModifier, Animatable {
    var mix: CGFloat
    var incoming: Bool
    var side: CGFloat
    var animatableData: CGFloat { get { mix } set { mix = newValue } }
    func body(content: Content) -> some View {
        content.opacity(incoming ? max(0, mix * 2 - 1) : max(0, 1 - mix * 2)).offset(x: side * (incoming ? (1 - mix) * 44 : -mix * 44))
    }
}

/// Al bajar la página, se desvanece poco a poco. reach: en qué parte de su alto termina de irse.
private struct ScrollFade: ViewModifier {
    var reach: CGFloat
    var drift: CGFloat = 0
    func body(content: Content) -> some View {
        content.visualEffect { c, g in
            let up = max(0, -g.frame(in: .scrollView(axis: .vertical)).minY), h = max(1, g.size.height)
            return c.offset(y: up * drift).opacity(1 - min(1, up / (h * reach)))
        }
    }
}

#if !os(macOS)
/// Deslizar de lado sin estorbarle a la página: si el dedo va hacia arriba o hacia abajo, ni siquiera empieza.
private struct SidePan: UIGestureRecognizerRepresentable {
    var moved: (_ x: CGFloat, _ width: CGFloat) -> Void
    var ended: (_ x: CGFloat, _ speed: CGFloat) -> Void
    init(_ moved: @escaping (CGFloat, CGFloat) -> Void, ended: @escaping (CGFloat, CGFloat) -> Void) { self.moved = moved; self.ended = ended }

    final class Guide: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let p = g as? UIPanGestureRecognizer else { return true }
            let v = p.velocity(in: p.view)
            // La orilla izquierda es del sistema, para regresar
            return abs(v.x) > abs(v.y) * 1.15 && p.location(in: nil).x - p.translation(in: nil).x > 26
        }
        /// En iOS 26 se puede regresar deslizando desde cualquier parte; aquí primero pasa la portada.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            other is UIPanGestureRecognizer && !(other is UIScreenEdgePanGestureRecognizer) && !(other.view is UIScrollView)
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Guide { Guide() }
    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let p = UIPanGestureRecognizer()
        p.maximumNumberOfTouches = 1; p.delegate = context.coordinator
        return p
    }
    func handleUIGestureRecognizerAction(_ p: UIPanGestureRecognizer, context: Context) {
        let x = p.translation(in: p.view).x
        switch p.state {
        case .began, .changed: moved(x, p.view?.bounds.width ?? 390)
        case .ended: ended(x, p.velocity(in: p.view).x)
        case .cancelled, .failed: ended(0, 0)
        default: break
        }
    }
}
#endif

/// Un botón que solo cuenta con un toque rápido: si dejas el dedo, es que ibas a mover la página.
struct QuickButton<Label: View>: View {
    var swipe = Swipe()
    var action: () -> Void
    @ViewBuilder var label: Label
    @State private var press = Press()
    fileprivate final class Press { var at: Date? }

    var body: some View {
        Button {
            let held = press.at.map { Date().timeIntervalSince($0) } ?? 0
            press.at = nil
            if held < 0.35, !swipe.recent { action() }
        } label: { label }
        .buttonStyle(Timed(press: press))
    }

    private struct Timed: ButtonStyle {
        var press: Press
        func makeBody(configuration: Configuration) -> some View {
            configuration.label.onChange(of: configuration.isPressed) { _, on in
                if on { press.at = Date(); return }
                // Si se convirtió en movimiento, ese toque ya no cuenta para el siguiente
                let was = press.at
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { if press.at == was { press.at = nil } }
            }
        }
    }
}

/// Hasta ocho bolitas; las de la orilla se achican cuando hay más. La de ahora es una barrita que se llena como reloj.
private struct Dots: View {
    var count: Int
    var index: Int
    var seconds: Double?
    var beat = 0
    var go: (Int) -> Void
    private let most = 8

    var body: some View {
        let start = max(0, min(index - most / 2, count - most)), end = min(count, start + most)
        HStack(spacing: 0) {
            ForEach(start..<end, id: \.self) { i in
                Button { go(i) } label: {
                    Group {
                        if i == index { Pill(seconds: seconds).id("\(i)\(seconds == nil)\(beat)") }
                        else { Circle().fill(.white.opacity(0.5)).frame(width: size(i, start, end), height: size(i, start, end)).frame(width: 8, height: 8) }
                    }
                    .padding(.horizontal, 5).frame(height: 34).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel("Recomendación \(i + 1) de \(count)").accessibilityAddTraits(i == index ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain).accessibilityIdentifier("bolitas")
    }

    private func size(_ i: Int, _ start: Int, _ end: Int) -> CGFloat {
        let near = min(start > 0 ? i - start : 9, end < count ? end - 1 - i : 9)
        return near == 0 ? 3.5 : near == 1 ? 6 : 8
    }

    private struct Pill: View {
        var seconds: Double?
        @State private var full = false
        var body: some View {
            Capsule().fill(.white.opacity(0.45)).frame(width: 26, height: 8)
                .overlay(alignment: .leading) { Capsule().fill(.white).frame(width: full || seconds == nil ? 26 : 8) }
                .clipShape(.capsule)
                .onAppear { if let seconds { withAnimation(.linear(duration: seconds)) { full = true } } }
        }
    }
}

/// Recuerda si el dedo venía deslizando, para que al soltarlo no cuente como toque.
final class Swipe {
    var at = Date.distantPast
    var recent: Bool { Date().timeIntervalSince(at) < 1 }
    func end() { at = Date().addingTimeInterval(-0.7) }
}

/// La foto. Tocarla abre la ficha.
private struct HeroPhoto: View {
    @Environment(\.visit) private var visit
    @Environment(\.look) private var look
    var title: Title?
    var swipe: Swipe
    var body: some View {
        if let title { QuickButton(swipe: swipe) { visit.title(title) } label: { photo }.accessibilityLabel("Ver la ficha de \(title.name)").accessibilityIdentifier("abrir-portada") } else { photo }
    }

    private var photo: some View {
        ZStack {
            RemoteImage(url: ImageSize.resize(title?.background ?? title?.poster, to: look.wide ? "original" : "w1280")).underSidebar().modifier(ScrollFade(reach: 0.95, drift: 0.28))
            Shade(wide: look.wide)
        }
        .background(Color.fondo).compositingGroup()
        .contentShape(.rect)
    }
}

/// El logotipo, los datos y los botones.
private struct HeroInfo: View {
    @Environment(\.visit) private var visit
    @Environment(\.look) private var look
    var title: Title
    /// Deja lugar abajo para las bolitas.
    var dots: Bool
    var swipe: Swipe
    var body: some View {
        Group {
            if look.wide {
                VStack(alignment: .leading, spacing: 12) {
                    open {
                        VStack(alignment: .leading, spacing: 12) {
                            TitleArt(title: title, height: 120, leading: true)
                            Text(facts(title)).font(.system(size: 14, weight: .semibold)).foregroundStyle(.white.opacity(0.88))
                            if let o = title.overview { Text(o).font(.system(size: 16)).lineSpacing(3).foregroundStyle(.white.opacity(0.88)).lineLimit(3).multilineTextAlignment(.leading) }
                        }
                    }
                    buttons.padding(.top, 6)
                }
                .frame(maxWidth: 460, alignment: .leading).padding(.horizontal, look.margin).padding(.bottom, dots ? 46 : 26)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            } else {
                VStack(spacing: 12) {
                    open {
                        VStack(spacing: 12) {
                            TitleArt(title: title, height: 92)
                            Text(facts(title)).font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.88))
                        }
                    }
                    buttons
                }
                .padding(.horizontal, 20).padding(.bottom, dots ? 38 : 8)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            }
        }
        .modifier(ScrollFade(reach: 0.62))
    }

    /// El título y sus datos también abren la ficha.
    private func open(@ViewBuilder _ label: () -> some View) -> some View {
        let l = label()
        return QuickButton(swipe: swipe) { visit.title(title) } label: { l.contentShape(.rect) }.accessibilityIdentifier("abrir-titulo")
    }

    private var buttons: some View {
        HStack(spacing: 10) {
            QuickButton(swipe: swipe) { visit.play(PlayNow(title: title)) } label: { PlayLabel(text: "Reproducir") }.frame(maxWidth: look.wide ? 200 : 230).accessibilityIdentifier("ver-portada")
            HeartButton(title: title, size: 52)
        }
    }
}

/// Oscurece la foto lo justo para que se lea el texto: abajo siempre, y a la izquierda cuando va ahí.
struct Shade: View {
    var wide: Bool
    var body: some View {
        if wide {
            LinearGradient(colors: [.fondo.opacity(0.78), .fondo.opacity(0)], startPoint: .leading, endPoint: UnitPoint(x: 0.66, y: 0.5))
            LinearGradient(stops: [.init(color: .black.opacity(0.3), location: 0), .init(color: .clear, location: 0.2), .init(color: .clear, location: 0.52), .init(color: .fondo, location: 1)], startPoint: .top, endPoint: .bottom)
        } else {
            LinearGradient(stops: [.init(color: .black.opacity(0.35), location: 0), .init(color: .clear, location: 0.25),
                                   .init(color: .fondo.opacity(0.15), location: 0.5), .init(color: .fondo.opacity(0.86), location: 0.8), .init(color: .fondo, location: 1)],
                           startPoint: .top, endPoint: .bottom)
        }
    }
}

/// El logotipo oficial del título si existe; si no, su nombre en grande.
struct TitleArt: View {
    var title: Title
    var height: CGFloat
    /// Pegado a la izquierda, en iPad.
    var leading = false
    var body: some View {
        Group {
            if let logo = title.logo { RemoteImage(url: URL(string: logo), fit: true).frame(maxWidth: leading ? 400 : 290, alignment: leading ? .leading : .center) }
            else { Text(title.name).font(.system(size: leading ? 54 : 40, weight: .heavy)).multilineTextAlignment(leading ? .leading : .center).minimumScaleFactor(0.5).lineLimit(2) }
        }
        .frame(height: height, alignment: leading ? .bottomLeading : .center)
        .shadow(color: .black.opacity(0.5), radius: 10)
        .accessibilityElement(children: .ignore).accessibilityLabel(title.name).accessibilityAddTraits(.isHeader)
    }
}

/// TMDB deja en inglés los géneros que solo existen en series.
private let translated = ["Sci-Fi & Fantasy": "Ciencia ficción y fantasía", "Action & Adventure": "Acción y aventura", "War & Politics": "Guerra y política", "Kids": "Infantil", "News": "Noticias", "Soap": "Telenovela", "Talk": "Programa de entrevistas"]

func facts(_ t: Title) -> String {
    [t.genres.first.map { translated[$0] ?? $0 }, t.year.map { y in let p = y.split(separator: "-"); return p.count == 2 && p[0] == p[1] ? String(p[0]) : y.hasSuffix("-") ? String(y.dropLast()) : y }, t.runtime, t.rating.map { "★ \($0)" }]
        .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "  ·  ")
}

struct RowTitle: View {
    @Environment(\.look) private var look
    var text: String
    /// Si la fila tiene una lista completa, el título la abre.
    var all: ShelfPage?
    var list: ListPage?
    var body: some View {
        if all != nil || list != nil {
            link {
                HStack(spacing: 5) { Text(text).font(.system(size: look.heading, weight: .bold)).lineLimit(2).multilineTextAlignment(.leading); Image(systemName: "chevron.right").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.suave) }
                    .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).padding(.horizontal, look.margin).padding(.vertical, -10).accessibilityLabel(text).accessibilityHint("Ver toda la lista").accessibilityIdentifier("ver-todo-\(text)")
        } else {
            Text(text).font(.system(size: look.heading, weight: .bold)).padding(.horizontal, look.margin).accessibilityAddTraits(.isHeader)
        }
    }

    @ViewBuilder private func link(@ViewBuilder _ label: () -> some View) -> some View {
        if let all { NavigationLink(value: all, label: label) } else if let list { NavigationLink(value: list, label: label) }
    }
}

struct PosterStrip: View {
    @Environment(\.look) private var look
    var titles: [Title]
    var ranked = false
    /// Al final, el "+" para ajustar gustos.
    var tastes = false
    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: look.gap) {
                if titles.isEmpty { ForEach(0..<(look.wide ? 8 : 4), id: \.self) { _ in RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.07)).frame(width: look.poster, height: look.poster * 1.5) } }
                if ranked { ForEach(Array(titles.prefix(10).enumerated()), id: \.element.id) { i, t in RankedPoster(title: t, place: i + 1).frame(width: look.poster, height: look.poster * 1.5) } }
                else { ForEach(titles) { PosterLink(title: $0).frame(width: look.poster, height: look.poster * 1.5) } }
                if tastes { TasteTile().frame(width: look.poster, height: look.poster * 1.5) }
            }
            .padding(.horizontal, look.margin)
        }
        .frame(height: look.poster * 1.5).scrollIndicators(.never).arrows()
    }
}

struct CatalogRow: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    var name: String
    var catalog: CatalogInfo
    var all: ShelfPage?
    var list: ListPage?
    var ranked = false
    var used: UsedTitles?
    /// Con menos títulos que estos, la fila no sale.
    var least = 1
    @State private var titles: [Title] = []
    @State private var failed = false
    @State private var empty = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !empty {
                RowTitle(text: name, all: all, list: list)
                if failed {
                    Button { Task { await load() } } label: { Label("No cargó. Toca para reintentar", systemImage: "arrow.clockwise") }
                        .font(.system(size: 15)).foregroundStyle(Color.suave).frame(minHeight: 44).padding(.horizontal, look.margin)
                } else {
                    PosterStrip(titles: titles, ranked: ranked)
                }
            }
        }
        .task(id: catalog.id) { await load() }
    }

    private func load() async {
        failed = false
        guard titles.isEmpty else { return }
        do { let l = try await model.titles(catalog); titles = used?.fresh(l, for: catalog.id) ?? l; empty = titles.count < least }
        catch is CancellationError {}
        catch { failed = titles.isEmpty }
    }
}

struct ContinueRow: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    /// En una plataforma, solo lo que es de ahí.
    var only: (Title) -> Bool = { _ in true }
    var body: some View {
        let items = model.library.continueWatching.filter { only($0.title) }
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowTitle(text: "Seguir viendo")
                ScrollView(.horizontal) {
                    LazyHStack(spacing: look.gap) {
                        ForEach(items) { p in
                            NavigationLink(value: PlayNow(title: p.title, resume: true)) {
                                VStack(alignment: .leading, spacing: 2) {
                                    RemoteImage(url: ImageSize.resize(p.episode?.thumbnail ?? p.title.background, to: "w780"))
                                        .frame(width: look.still, height: look.still * 9 / 16)
                                        .overlay(alignment: .bottom) { Bar(value: p.fraction).padding(10) }
                                        .clipShape(.rect(cornerRadius: 14)).lift().padding(.bottom, 5)
                                    Text(p.title.name).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                                    Text(p.caption).font(.system(size: 13)).foregroundStyle(Color.suave).lineLimit(1)
                                }
                                .frame(width: look.still, alignment: .leading)
                            }
                            .buttonStyle(.plain)
                            .contextMenu { NavigationLink(value: p.title) { Label("Ver ficha", systemImage: "info.circle") }; Button("Quitar de Seguir viendo", systemImage: "xmark") { model.forget(p.title) }; LikeMenu(title: p.title) }
                        }
                    }
                    .padding(.horizontal, look.margin)
                }
                .frame(height: look.still * 9 / 16 + 46).scrollIndicators(.never).arrows()
            }
        }
    }
}

struct Bar: View {
    var value: Double
    var body: some View {
        GeometryReader { g in
            Capsule().fill(.white.opacity(0.4)).overlay(alignment: .leading) { Capsule().fill(.white).frame(width: g.size.width * value) }
        }
        .frame(height: 4)
    }
}
