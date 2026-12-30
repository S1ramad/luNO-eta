import SwiftUI
import LunetaCore

/// Color de la tarjeta de cada sección.
private func shade(_ name: String) -> Color {
    let known: [String: UInt32] = [newestName: 0x047F5E, "Netflix": 0xD0000B, "Disney+": 0x001CA8, "HBO Max": 0x5A00BA, "Prime Video": 0x009BCF,
                                   "Paramount+": 0x003FE8, "ViX": 0xFA4600, "Crunchyroll": 0xFF6F00, "Apple TV+": 0x383A48]
    let c = known[name] ?? 0x4A4D5C
    return Color(red: Double(c >> 16 & 255) / 255, green: Double(c >> 8 & 255) / 255, blue: Double(c & 255) / 255)
}

let newestName = "Lo Más Nuevo"
private let order = [newestName, "Netflix", "Disney+", "HBO Max", "Prime Video", "Paramount+", "ViX", "Crunchyroll", "Apple TV+"]

struct CatalogsView: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model

    private var shelves: [Shelf] {
        Self.sorted(model.manifest?.shelves ?? [])
    }

    static func color(_ name: String) -> Color { shade(name) }
    static func sorted(_ l: [Shelf]) -> [Shelf] {
        l.enumerated()
            .sorted { (order.firstIndex(of: $0.element.name) ?? 100 + $0.offset) < (order.firstIndex(of: $1.element.name) ?? 100 + $1.offset) }
            .map(\.element)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Catálogos").font(.system(size: look.wide ? 40 : 34, weight: .bold)).tracking(-0.6).padding(.leading, look.wide ? 0 : 4).accessibilityAddTraits(.isHeader)
                if let e = model.manifestError { Problem(text: e) { Task { await model.loadManifest(force: true) } } }
                if let first = shelves.first, first.name == newestName {
                    NavigationLink(value: first) { Tile(shelf: first, wide: true) }.buttonStyle(.plain).lift().accessibilityIdentifier("plataforma-\(first.name)")
                }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: look.wide ? 230 : 150, maximum: 420), spacing: look.wide ? 18 : 12)], spacing: look.wide ? 18 : 12) {
                    ForEach(shelves.filter { $0.name != newestName }) { s in
                        NavigationLink(value: s) { Tile(shelf: s) }.buttonStyle(.plain).lift().accessibilityIdentifier("plataforma-\(s.name)")
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, look.wide ? look.margin : 16).padding(.top, 4).padding(.bottom, 28)
        }
        .background(alignment: .top) { Aurora() }
        .bar(hidden: true)
        .task { await model.loadManifest() }
        .task(id: shelves.count) { await model.loadCovers(shelves) }
    }
}

/// Luz suave detrás de la pantalla, que se apaga hacia abajo.
private struct Aurora: View {
    var body: some View {
        ZStack {
            RadialGradient(colors: [Color(red: 0.25, green: 0.18, blue: 0.56).opacity(0.85), .clear], center: .topLeading, startRadius: 0, endRadius: 460)
            RadialGradient(colors: [Color(red: 0.05, green: 0.32, blue: 0.48).opacity(0.75), .clear], center: UnitPoint(x: 1, y: 0.1), startRadius: 0, endRadius: 440)
            RadialGradient(colors: [Color(red: 0.38, green: 0.12, blue: 0.45).opacity(0.45), .clear], center: UnitPoint(x: 0.55, y: 0.62), startRadius: 0, endRadius: 360)
        }
        .frame(height: 620)
        .mask(LinearGradient(colors: [.black, .black.opacity(0.7), .clear], startPoint: .top, endPoint: .bottom))
        .ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true)
    }
}

/// Una escena de algo que se está viendo ahí, con el color de la plataforma subiendo desde abajo. Cambia cada día.
private struct Tile: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    var shelf: Shelf
    var wide = false

    var body: some View {
        let tint = shade(shelf.name), cover = model.covers[shelf.name], shape = RoundedRectangle(cornerRadius: wide ? 28 : 24, style: .continuous)
        ZStack(alignment: .bottomLeading) {
            LinearGradient(colors: [tint.opacity(0.75), tint], startPoint: .topLeading, endPoint: .bottomTrailing)
            if let u = ImageSize.resize(cover?.image, to: wide ? "w1280" : "w780") { Color.clear.overlay { RemoteImage(url: u) }.clipped() }
            LinearGradient(stops: [.init(color: tint, location: 0), .init(color: tint.opacity(0.78), location: 0.26), .init(color: tint.opacity(0), location: 0.7)], startPoint: .bottom, endPoint: .top)
            LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .bottom, endPoint: .center)
            VStack(alignment: .leading, spacing: 2) {
                Text(wide ? "Lo más nuevo" : shelf.name).font(.system(size: wide ? (look.wide ? 46 : 32) : (look.wide ? 28 : 23), weight: .bold)).tracking(-0.5).lineLimit(1).minimumScaleFactor(0.7)
                if let t = wide ? "Estrenos de todas las plataformas" : cover?.title { Text(t).font(.system(size: wide ? 15 : 13, weight: .medium)).foregroundStyle(.white.opacity(0.82)).lineLimit(1) }
            }
            .foregroundStyle(.white).shadow(color: .black.opacity(0.35), radius: 6, y: 1)
            .padding(.horizontal, wide ? 20 : 15).padding(.bottom, wide ? 18 : 13)
        }
        .aspectRatio(wide ? (look.wide ? 3.4 : 1.78) : (look.wide ? 1.5 : 1.12), contentMode: .fit)
        .clipShape(shape).overlay { shape.strokeBorder(.white.opacity(0.16), lineWidth: 0.7) }
        .shadow(color: .black.opacity(0.35), radius: 12, y: 7)
        .contentShape(shape)
        .accessibilityElement(children: .ignore).accessibilityLabel(shelf.name)
    }
}

/// Una plataforma abierta: igual que Inicio, pero solo con lo suyo.
struct ShelfView: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    var shelf: Shelf
    @State private var heroes: [Title] = []
    /// Lo que se ha bajado de cada lista, junto y sin repetir: de aquí salen las filas de películas, series y calificación.
    @State private var pool: [Title] = []
    @State private var failed: String?
    @State private var scrolled = false
    @State private var mine = ForYou()
    @State private var used = UsedTitles()

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: look.rows) {
                HeroCarousel(titles: heroes).overlay(alignment: .topLeading) {
                    // La flecha para regresar es la del sistema, así también sirve deslizar desde la orilla.
                    Text(shelf.name).font(.system(size: 32, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7).shadow(color: .black.opacity(0.4), radius: 8)
                        .frame(height: 44).padding(.leading, look.wide ? look.margin : 74).padding(.trailing, 20).padding(.top, Here.isMac ? 44 : look.wide ? 96 : 62)
                        .accessibilityAddTraits(.isHeader).accessibilityIdentifier("nombre-plataforma")
                }
                if let failed, heroes.isEmpty { Problem(text: failed) { Task { await load() } } }
                ContinueRow { isHere($0) }
                if let c = code {
                    // El mismo orden que Inicio, todo de aquí: lo tuyo, los dos Top 10 y luego categorías
                    if !mine.isEmpty { VStack(alignment: .leading, spacing: 10) { RowTitle(text: "Para ti"); PosterStrip(titles: mine.mixed) } }
                    CatalogRow(name: "Top 10 películas en \(shelf.name) hoy", catalog: Genre.list(.movie, "en", c), ranked: true)
                    CatalogRow(name: "Top 10 series en \(shelf.name) hoy", catalog: Genre.list(.series, "en", c), ranked: true)
                }
                ForEach(Array(shelf.lists.enumerated()), id: \.element.id) { i, l in
                    CatalogRow(name: l.label, catalog: l.catalog, all: ShelfPage(shelf: shelf, pick: i))
                }
                if let c = code {
                    ForEach(categories(c)) { r in CatalogRow(name: r.name, catalog: r.catalog, list: ListPage(name: "\(shelf.name): \(r.name.prefix(1).lowercased() + r.name.dropFirst())", catalog: r.catalog), used: used, least: 5) }
                } else {
                    ForEach(extra, id: \.name) { r in
                        VStack(alignment: .leading, spacing: 10) { RowTitle(text: r.name); PosterStrip(titles: r.titles) }
                    }
                }
            }
            .padding(.bottom, 24)
        }
        .scrollIndicators(.never)
        .ignoresSafeArea(edges: .top)
        .overlay(alignment: .top) { StatusShade() }
        .background(Color.fondo)
        .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y > 70 } action: { _, now in scrolled = now }
        .navigationTitle(scrolled ? shelf.name : "").inlineTitle()
        .clearTop()
        .arrowOnly() // solo la flecha, sin texto
        .clearBar()
        .task { if pool.isEmpty { await load() } }
        .task { await model.learnPlatforms() }
        .task(id: model.tastes) { if let c = code { mine = await model.forYou(on: c); used.keep("para ti", mine.mixed.prefix(16)) } }
    }

    /// "Lo Más Nuevo" junta todas las plataformas, así que no tiene listas propias.
    private var code: String? { shelf.name == newestName ? nil : shelf.code }

    /// Novedades, aclamadas y categorías de esta plataforma; primero las que más van contigo.
    private func categories(_ c: String) -> [Genre.Row] {
        var rows: [Genre.Row] = [
            .init(name: "Novedades en películas", catalog: Genre.list(.movie, "nuevo", on: c)), .init(name: "Novedades en series", catalog: Genre.list(.series, "nuevo", on: c)),
            .init(name: "Películas aclamadas por la crítica", catalog: Genre.list(.movie, "crit", on: c)), .init(name: "Series aclamadas por la crítica", catalog: Genre.list(.series, "crit", on: c)),
        ]
        let day = Calendar.current.ordinality(of: .day, in: .era, for: .now) ?? 0
        for (i, r) in Category.order(taste: model.forYou.taste, day: day).enumerated() { rows.insert(.init(name: r.name, catalog: CatalogInfo(id: "\(r.catalog.id).\(c)", type: r.catalog.type, name: r.catalog.name)), at: min(i * 2, rows.count)) }
        return rows
    }

    private var extra: [(name: String, titles: [Title])] {
        func score(_ t: Title) -> Double { Double(t.rating ?? "") ?? 0 }
        let movies: [Title] = pool.filter { $0.kind == .movie }
        let series: [Title] = pool.filter { $0.kind == .series }
        let best: [Title] = pool.filter { score($0) >= 7.5 && score($0) < 10 }.sorted { score($0) > score($1) }
        var rows: [(name: String, titles: [Title])] = []
        if movies.count >= 4 { rows.append(("Películas", Array(movies.prefix(30)))) }
        if series.count >= 4 { rows.append(("Series", Array(series.prefix(30)))) }
        if best.count >= 4 { rows.append(("Mejor calificadas", Array(best.prefix(30)))) }
        return rows
    }

    private func isHere(_ t: Title) -> Bool {
        if let c = shelf.code, model.platforms(of: t).contains(c) { return true }
        return pool.contains { $0.id == t.id }
    }

    private func load() async {
        failed = nil
        guard let main = shelf.lists.last?.catalog, let addon = model.addon else { return }
        do {
            let first = try await model.titles(main)
            if heroes.isEmpty { heroes = Array(first.filter { $0.background != nil }.prefix(10)) }
            if heroes.isEmpty { heroes = Array(first.prefix(1)) }
            // Las filas de abajo empiezan con lo que no se ve ya en las de arriba.
            async let a = try? addon.titles(main, skip: 40)
            async let b = try? addon.titles(main, skip: 80)
            async let c = try? model.titles(shelf.lists[0].catalog)
            let parts = await [a ?? [], b ?? [], c ?? [], first]
            var seen = Set<String>()
            pool = parts.flatMap { $0 }.filter { seen.insert($0.id).inserted }
        } catch is CancellationError {} catch { failed = error.localizedDescription }
    }
}

/// Una lista completa de la plataforma, en cuadrícula.
struct ShelfPage: Hashable { var shelf: Shelf; var pick: Int }

struct ShelfGridView: View {
    @Environment(\.look) private var look
    var shelf: Shelf
    @State var pick: Int

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(shelf.name).font(.system(size: 34, weight: .bold)).accessibilityAddTraits(.isHeader)
                if shelf.lists.count > 1 {
                    Picker("Orden", selection: $pick) { ForEach(shelf.lists.indices, id: \.self) { Text(shelf.lists[$0].label).tag($0) } }
                        .pickerStyle(.segmented).controlSize(.large)
                }
                CatalogGrid(catalog: shelf.lists[pick].catalog).id(shelf.lists[pick].id)
            }
            .padding(.horizontal, look.margin).padding(.bottom, 24)
        }
        .background(alignment: .top) {
            LinearGradient(colors: [shade(shelf.name).opacity(0.7), .fondo], startPoint: .top, endPoint: .bottom).frame(height: 420).ignoresSafeArea()
        }
        .background(Color.fondo)
        .inlineTitle()
        .clearBar()
    }
}

/// Cuadrícula que va pidiendo más conforme bajas.
struct CatalogGrid: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    var catalog: CatalogInfo
    @State private var titles: [Title] = []
    @State private var skip = 0
    @State private var done = false
    @State private var loading = false
    @State private var error: String?

    var body: some View {
        LazyVGrid(columns: look.grid, spacing: 12) {
            ForEach(titles) { t in
                PosterLink(title: t, radius: 18).onAppear { if t.id == titles.last?.id { Task { await more() } } }
            }
        }
        if let error { Problem(text: error) { Task { await more() } } }
        else if loading { ProgressView().controlSize(.large).frame(maxWidth: .infinity).padding(30) }
        else if done && titles.isEmpty { Text("No hay nada en esta lista por ahora.").foregroundStyle(Color.suave).padding(.vertical, 40).frame(maxWidth: .infinity) }
        Color.clear.frame(height: 1).task { if titles.isEmpty { await more() } }
    }

    private func more() async {
        guard !loading, !done, let addon = model.source(of: catalog) else { return }
        loading = true; error = nil
        defer { loading = false }
        do {
            let page = skip == 0 ? try await model.titles(catalog) : try await addon.titles(catalog, skip: skip)
            let known = Set(titles.map(\.id)), fresh = page.filter { !known.contains($0.id) }
            titles += fresh
            skip += 40 // el addon entrega de 40 en 40, aunque descarte algunos
            done = fresh.isEmpty
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}
