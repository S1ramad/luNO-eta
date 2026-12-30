import Foundation

/// Los géneros de la app. Las listas las arma el addon con el mismo código.
public struct Genre: Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    /// Qué hay de este género: algunas cosas solo existen en películas o en series.
    public var movies: Bool
    public var series: Bool

    init(_ id: String, _ name: String, movies: Bool = true, series: Bool = true) { self.id = id; self.name = name; self.movies = movies; self.series = series }

    public static let all: [Genre] = [
        .init("accion", "Acción"), .init("comedia", "Comedia"), .init("drama", "Drama"), .init("terror", "Terror"), .init("scifi", "Ciencia ficción"), .init("romance", "Romance"),
        .init("suspenso", "Suspenso"), .init("animacion", "Animación"), .init("anime", "Anime"), .init("fantasia", "Fantasía"), .init("crimen", "Crimen"), .init("aventura", "Aventura"),
        .init("familia", "Familia"), .init("documentales", "Documentales"), .init("coreanas", "Coreanas"), .init("mexicanas", "Mexicanas"),
        .init("independiente", "Independiente", series: false), .init("reality", "Reality", movies: false), .init("historia", "Historia"), .init("guerra", "Guerra"), .init("musica", "Música", series: false), .init("western", "Western"),
    ]

    public struct Row: Hashable, Sendable, Identifiable {
        public var name: String
        public var catalog: CatalogInfo
        /// Con números grandes, del 1 al 10.
        public var ranked = false
        public var id: String { catalog.id }
        public init(name: String, catalog: CatalogInfo, ranked: Bool = false) { self.name = name; self.catalog = catalog; self.ranked = ranked }
    }

    public static func list(_ kind: MediaKind, _ list: String, _ genre: String = "todo") -> CatalogInfo {
        CatalogInfo(id: "lun.\(kind == .movie ? "m" : "t").\(list).\(genre)", type: "Todo", name: genre)
    }

    /// La misma lista, solo con lo de una plataforma ("nfx").
    public static func list(_ kind: MediaKind, _ list: String, _ genre: String = "todo", on platform: String) -> CatalogInfo {
        let c = self.list(kind, list, genre)
        return CatalogInfo(id: "\(c.id).\(platform)", type: c.type, name: c.name)
    }

    /// Las subcategorías de la página de un género.
    public var rows: [Row] {
        let all: [(MediaKind, String, String, Bool)] = [
            (.movie, "top", "Top 10 películas", true), (.series, "top", "Top 10 series", true),
            (.movie, "nuevo", "Novedades en películas", false), (.series, "nuevo", "Novedades en series", false),
            (.movie, "crit", "Películas aclamadas por la crítica", false), (.series, "crit", "Series aclamadas por la crítica", false),
            (.movie, "joyas", "Películas poco conocidas", false), (.series, "joyas", "Series poco conocidas", false),
        ]
        return all.filter { $0.0 == .movie ? movies : series }.map { Row(name: $0.2, catalog: Self.list($0.0, $0.1, id), ranked: $0.3) }
    }
}

/// Categorías de Inicio, al estilo de "Suspenso que te atrapa".
public struct Category: Sendable {
    public var row: Genre.Row
    var genres: [String]
    init(_ kind: MediaKind, _ code: String, _ name: String, _ genres: [String]) { row = .init(name: name, catalog: Genre.list(kind, "cat", code)); self.genres = genres }

    static let movies: [Category] = [
        .init(.movie, "suspenso", "Suspenso que te atrapa", ["suspenso", "crimen"]), .init(.movie, "comedia", "Para reírte un rato", ["comedia"]),
        .init(.movie, "accion", "Acción sin descanso", ["accion", "aventura"]), .init(.movie, "hechos", "Basadas en hechos reales", ["historia", "drama", "guerra"]),
        .init(.movie, "terror", "Terror para no dormir", ["terror"]), .init(.movie, "mente", "Ciencia ficción alucinante", ["scifi"]),
        .init(.movie, "romcom", "Comedias románticas", ["romance", "comedia"]), .init(.movie, "familia", "Para ver en familia", ["familia", "animacion"]), .init(.movie, "clasicos", "Clásicos que hay que ver", ["drama", "crimen"]),
    ]
    static let series: [Category] = [
        .init(.series, "maraton", "Terminadas, para maratonear", ["drama", "suspenso"]), .init(.series, "crimen", "Crimen y misterio", ["crimen", "suspenso"]),
        .init(.series, "comedias", "Series de comedia", ["comedia"]), .init(.series, "miniseries", "Miniseries para un fin de semana", ["drama", "historia"]),
        .init(.series, "fantasia", "Otros mundos", ["fantasia", "scifi", "aventura"]), .init(.series, "kdrama", "Dramas coreanos", ["romance", "drama"]),
        .init(.series, "anime", "Anime imperdible", ["animacion", "anime"]), .init(.series, "drama", "Dramas que enganchan", ["drama"]),
    ]

    /// Primero lo que más va con el perfil; el resto rota cada día para que Inicio no sea siempre igual. Alterna películas y series.
    public static func order(taste: [String], day: Int) -> [Genre.Row] {
        func sorted(_ l: [Category]) -> [Genre.Row] {
            l.enumerated().map { i, c -> (Double, Genre.Row) in
                let best = c.genres.compactMap { g in taste.firstIndex(of: g).map { 1 / Double($0 + 1) } }.max() ?? 0
                return (best + Double((i * 7 + day) % l.count) / Double(l.count) * 0.3, c.row)
            }
            .sorted { $0.0 > $1.0 }.map(\.1)
        }
        let m = sorted(movies), s = sorted(series)
        return (0..<max(m.count, s.count)).flatMap { i in [i < m.count ? m[i] : nil, i < s.count ? s[i] : nil].compactMap { $0 } }
    }
}

/// "Para ti", calculado con las señales de un perfil.
public struct ForYou: Decodable, Sendable, Equatable {
    public struct Because: Decodable, Sendable, Equatable, Identifiable { public var id: String; public var metas: [Title] }
    public var movies: [Title]
    public var series: [Title]
    public var because: [Because]
    /// Géneros favoritos, del que más al que menos.
    public var taste: [String]
    public var isEmpty: Bool { movies.isEmpty && series.isEmpty }
    /// Una y una, para las filas que no separan.
    public var mixed: [Title] { (0..<max(movies.count, series.count)).flatMap { i in [i < movies.count ? movies[i] : nil, i < series.count ? series[i] : nil].compactMap { $0 } } }
    public init() { movies = []; series = []; because = []; taste = [] }
}
