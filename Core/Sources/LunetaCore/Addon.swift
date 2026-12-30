import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct CatalogInfo: Decodable, Hashable, Sendable, Identifiable {
    public var id: String
    public var type: String
    public var name: String
    public init(id: String, type: String, name: String) { self.id = id; self.type = type; self.name = name }
}

/// Una plataforma (Netflix, Disney+...) con sus listas ("Nuevo", "Popular").
public struct Shelf: Hashable, Sendable, Identifiable {
    public struct List: Hashable, Sendable, Identifiable {
        public var label: String
        public var catalog: CatalogInfo
        public var id: String { catalog.id }
    }
    public var name: String
    public var lists: [List]
    public var id: String { name }

    /// "mix.nfx.recent" → "nfx". Solo lo tienen los addons que nombran así sus listas.
    public var code: String? {
        let p = lists.first?.catalog.id.split(separator: ".") ?? []
        return p.count == 3 && p[0] == "mix" ? String(p[1]) : nil
    }
}

public struct Manifest: Decodable, Sendable {
    public var name: String
    public var catalogs: [CatalogInfo]
    public var hasStreams: Bool

    enum CodingKeys: String, CodingKey { case name, catalogs, resources }
    private struct Resource: Decodable {
        var name: String
        init(from decoder: Decoder) throws {
            if let s = try? decoder.singleValueContainer().decode(String.self) { name = s; return }
            struct Obj: Decodable { var name: String }
            name = try Obj(from: decoder).name
        }
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = c.text(.name) ?? "Addon"
        catalogs = (try? c.decode(Lossy<CatalogInfo>.self, forKey: .catalogs))?.items ?? []
        hasStreams = ((try? c.decode(Lossy<Resource>.self, forKey: .resources))?.items ?? []).contains { $0.name == "stream" }
    }

    /// Listas sueltas (Para ti, Nuevo, Tendencia): son las filas de Inicio.
    public var homeLists: [CatalogInfo] { catalogs.filter { !$0.name.contains(" · ") } }

    /// "Para ti" de una sola plataforma. El addon no la anuncia; si no la conoce, regresa vacía.
    public func forYou(_ s: Shelf) -> CatalogInfo? {
        guard let all = catalogs.first(where: { $0.id == "mix.parati" }), let code = s.code else { return nil }
        return CatalogInfo(id: "mix.\(code).parati", type: all.type, name: all.name)
    }

    /// "Netflix · Nuevo" y "Netflix · Popular" se juntan en una sola plataforma.
    public var shelves: [Shelf] {
        var order: [String] = [], groups: [String: [Shelf.List]] = [:]
        for c in catalogs {
            let parts = c.name.components(separatedBy: " · ")
            guard parts.count == 2 else { continue }
            if groups[parts[0]] == nil { order.append(parts[0]) }
            groups[parts[0], default: []].append(.init(label: parts[1], catalog: c))
        }
        return order.map { Shelf(name: $0, lists: groups[$0] ?? []) }
    }
}

public struct Person: Decodable, Hashable, Sendable, Identifiable {
    /// Su número en TMDB; con él se abre su página.
    public var key: Int?
    public var name: String
    public var role: String?
    public var photo: String?
    public var id: String { name + (role ?? "") }
    public init(key: Int? = nil, name: String, role: String? = nil, photo: String? = nil) { self.key = key; self.name = name; self.role = role; self.photo = photo }
    enum CodingKeys: String, CodingKey { case key = "id", name, role, photo }
}

/// Quién actúa y quién dirige. En una serie, directors trae a quien la creó y a quienes más episodios dirigieron.
public struct Crew: Sendable { public var cast: [Person] = [], directors: [Person] = []; public init() {}; init(cast: [Person], directors: [Person]) { self.cast = cast; self.directors = directors } }
/// Lo que sale al buscar por título, por quien actúa o por quien dirige.
public struct Found: Sendable { public var titles: [Title] = [], people: [Person] = []; public init() {}; init(titles: [Title], people: [Person]) { self.titles = titles; self.people = people }; public var isEmpty: Bool { titles.isEmpty && people.isEmpty } }

/// Un pedazo que se puede saltar, en segundos. to nil: hasta el final.
public struct Skip: Decodable, Equatable, Sendable {
    public var kind: String, from: Double, to: Double?
    /// Lo que se ofrece mientras dura. to nil: pasar al siguiente episodio.
    public struct Offer: Equatable, Sendable { public var text: String, to: Double?, part: Skip }

    public static func offer(_ l: [Skip], at t: Double, duration d: Double, next: Bool, used: Skip?) -> Offer? {
        guard d > 0, let s = l.first(where: { t >= $0.from && t < min($0.to ?? d, d) - 2 }), s != used else { return nil }
        if s.kind == "credits" {
            guard s.from > d / 2 else { return nil }
            if next { return Offer(text: "Siguiente episodio", to: nil, part: s) }
            return s.to.flatMap { d - $0 > 20 ? Offer(text: "Saltar créditos", to: $0, part: s) : nil }
        }
        guard let end = s.to, end < d * 0.6 else { return nil }
        return Offer(text: s.kind == "recap" ? "Saltar resumen" : "Saltar intro", to: end, part: s)
    }
}

/// La página de un actor.
public struct Artist: Decodable, Sendable {
    public struct Photo: Decodable, Hashable, Sendable, Identifiable {
        public var small: String, large: String
        /// Acostada: es una escena. Parada: es un retrato.
        public var wide: Bool
        public var title: String?
        public var id: String { small }
    }
    public var name: String
    public var photo: String?, bio: String?, born: String?, died: String?, place: String?
    public var photos: [Photo], movies: [Title], series: [Title], directed: [Title]
    /// Se dedica sobre todo a dirigir.
    public var leads: Bool
    /// Las filas de su página. A quien dirige le va primero lo que dirigió.
    public var works: [(name: String, titles: [Title])] {
        let led = [(name: "Dirigió", titles: directed)], l = [(name: "Películas", titles: movies), (name: "Series", titles: series)]
        return (leads ? led + l : l + led).filter { !$0.titles.isEmpty }
    }

    enum CodingKeys: String, CodingKey { case name, photo, bio, born, died, place, photos, movies, series, directed, leads }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = c.text(.name) ?? ""; photo = c.text(.photo); bio = c.text(.bio); born = c.text(.born); died = c.text(.died); place = c.text(.place)
        photos = (try? c.decode(Lossy<Photo>.self, forKey: .photos))?.items ?? []
        movies = (try? c.decode(Lossy<Title>.self, forKey: .movies))?.items ?? []; series = (try? c.decode(Lossy<Title>.self, forKey: .series))?.items ?? []
        directed = (try? c.decode(Lossy<Title>.self, forKey: .directed))?.items ?? []; leads = (try? c.decode(Bool.self, forKey: .leads)) ?? false
    }
}

public enum AddonError: LocalizedError, Equatable {
    case badLink, server(Int), offline, badData
    public var errorDescription: String? {
        switch self {
        case .badLink: "Ese link no parece de un addon. Debe terminar en manifest.json."
        case .server(let c): c == 404 ? "El addon no encontró esto (404)." : "El addon respondió con un error (\(c)). Intenta de nuevo."
        case .offline: "No se pudo conectar. Revisa tu internet e intenta de nuevo."
        case .badData: "El addon mandó datos que la app no entiende."
        }
    }
}

public struct Addon: Sendable, Equatable {
    /// Dirección base, sin "/manifest.json". Puede traer la clave privada: nunca se imprime ni se registra.
    public let base: String

    /// El que trae la app de fábrica: catálogos y fichas. Es el link público, sin claves; para reproducir, cada quien pega el suyo.
    public static let standard = try! Addon(link: "https://tu-addon.example.com")

    public init(link: String) throws {
        var s = link.trimmingCharacters(in: .whitespacesAndNewlines)
        if let r = s.range(of: "stremio://", options: [.caseInsensitive, .anchored]) { s.replaceSubrange(r, with: "https://") }
        if !s.lowercased().hasPrefix("http") { s = "https://" + s }
        for tail in ["/manifest.json", "/configure", "/"] where s.hasSuffix(tail) { s.removeLast(tail.count) }
        guard let u = URL(string: s), let host = u.host, host.contains(".") || host == "localhost", u.query == nil else { throw AddonError.badLink }
        base = s
    }

    private static let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 45
        c.urlCache = URLCache(memoryCapacity: 8_000_000, diskCapacity: 80_000_000, diskPath: "addon")
        return URLSession(configuration: c)
    }()

    static func escape(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~:")) ?? s
    }

    private func get<T: Decodable>(_ path: String, as: T.Type) async throws -> T {
        guard let url = URL(string: base + path) else { throw AddonError.badLink }
        let data: Data, response: URLResponse
        do { (data, response) = try await Self.session.data(from: url) }
        catch is CancellationError { throw CancellationError() }
        catch let e as URLError where e.code == .cancelled { throw CancellationError() }
        catch { throw AddonError.offline }
        if let h = response as? HTTPURLResponse, h.statusCode != 200 { throw AddonError.server(h.statusCode) }
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw AddonError.badData }
    }

    public func manifest() async throws -> Manifest { try await get("/manifest.json", as: Manifest.self) }

    public func titles(_ c: CatalogInfo, skip: Int = 0) async throws -> [Title] {
        struct R: Decodable { var metas: Lossy<Title> }
        let extra = skip > 0 ? "/skip=\(skip)" : ""
        let all = try await get("/catalog/\(Self.escape(c.type))/\(Self.escape(c.id))\(extra).json", as: R.self).metas.items
        var seen = Set<String>()
        return all.filter { seen.insert($0.id).inserted }
    }

    public func details(kind: MediaKind, id: String) async throws -> Title {
        struct R: Decodable { var meta: Title? }
        guard let t = try await get("/meta/\(kind.rawValue)/\(Self.escape(id)).json", as: R.self).meta else { throw AddonError.server(404) }
        return t
    }

    /// `videoID` es el id de la película o del episodio (tt123:1:2).
    /// luneta=1: solo archivos de ese título, no de otro que se llame igual. file: el que se estaba viendo. more: la búsqueda larga. Otros addons no hacen caso de esto.
    public func versions(kind: MediaKind, videoID: String, file: String? = nil, more: Bool = false) async throws -> [Version] {
        struct R: Decodable { var streams: Lossy<Version> }
        let extra = (more ? "&mas=1" : "") + (file.map { "&mismo=" + Self.escape($0) } ?? "")
        return try await get("/stream/\(kind.rawValue)/\(Self.escape(videoID)).json?luneta=1\(extra)", as: R.self).streams.items.filter { $0.link != nil }
    }

    public func search(_ text: String) async throws -> [Title] {
        let q = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return [] }
        return try await hits("/search/\(Self.escape(q))")
    }

    /// Lo más conocido de todos los tiempos, para escoger gustos.
    public func wellKnown() async throws -> [Title] { try await hits("/popular") }

    private func hits(_ path: String) async throws -> [Title] {
        struct R: Decodable { var results: Lossy<Hit> }
        return try await get(path, as: R.self).results.items.map(\.title)
    }
    private struct Hit: Decodable {
        var t: String, id: Int, name: String, year: String?, poster: String?
        var title: Title {
            var x = Title(id: "tmdb:\(id)", kind: t == "movie" ? .movie : .series, name: name,
                          poster: poster.flatMap { $0.isEmpty ? nil : $0.replacingOccurrences(of: #"/w(154|185)/"#, with: "/w500/", options: .regularExpression) })
            x.year = year; return x
        }
    }

    /// Reparto y dirección, con foto; en un episodio, los de ese episodio.
    public func people(kind: MediaKind, videoID: String) async throws -> Crew {
        struct R: Decodable { var cast: Lossy<Person>; var directors: Lossy<Person>? }
        let r = try await get("/luneta/reparto/\(kind.rawValue)/\(Self.escape(videoID)).json", as: R.self)
        return Crew(cast: r.cast.items, directors: r.directors?.items ?? [])
    }

    /// Por título, por quien actúa o por quien dirige.
    public func find(_ text: String) async throws -> Found {
        struct R: Decodable { var results: Lossy<Hit>; var people: Lossy<Person> }
        let q = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return Found() }
        let r = try await Self.standard.get("/luneta/buscar/\(Self.escape(q)).json", as: R.self)
        return Found(titles: r.results.items.map(\.title), people: r.people.items)
    }

    /// Dónde van el resumen, la entrada y los créditos. Los tiempos los pone la gente (IntroDB).
    public func skips(kind: MediaKind, videoID: String) async throws -> [Skip] {
        struct R: Decodable { var skips: Lossy<Skip> }
        return try await get("/luneta/saltos/\(kind.rawValue)/\(Self.escape(videoID)).json", as: R.self).skips.items
    }

    public func artist(_ key: Int) async throws -> Artist { try await get("/luneta/persona/\(key)/aparte.json", as: Artist.self) }

    /// "Para ti". Las señales van en cada consulta: el addon no guarda quién ve qué.
    public func forYou(_ signals: [Signal], known: [String], platform: String? = nil) async throws -> ForYou {
        struct R: Decodable { var movies: Lossy<Title>; var series: Lossy<Title>; var because: Lossy<ForYou.Because>; var taste: [String] }
        var body: [String: Any] = ["s": signals.prefix(30).map { [$0.id, $0.kind.rawValue, ($0.weight * 100).rounded() / 100] as [Any] }, "x": Array(known.suffix(1500))]
        if let platform { body["p"] = platform }
        guard let url = URL(string: base + "/luneta/parati") else { throw AddonError.badLink }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"; r.httpBody = try JSONSerialization.data(withJSONObject: body); r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let d: Data, a: URLResponse
        do { (d, a) = try await Self.session.data(for: r) }
        catch let e as URLError where e.code == .cancelled { throw CancellationError() }
        catch is CancellationError { throw CancellationError() }
        catch { throw AddonError.offline }
        let code = (a as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw AddonError.server(code) }
        guard let o = try? JSONDecoder().decode(R.self, from: d) else { throw AddonError.badData }
        var f = ForYou(); f.movies = o.movies.items; f.series = o.series.items; f.because = o.because.items; f.taste = o.taste
        return f
    }
}

public enum ImageSize {
    /// TMDB entrega fondos gigantes en "original"; se pide el tamaño justo.
    public static func resize(_ url: String?, to size: String) -> URL? {
        guard let url else { return nil }
        guard url.contains("image.tmdb.org/t/p/") else { return URL(string: url) }
        let out = url.replacingOccurrences(of: #"/t/p/[^/]+/"#, with: "/t/p/\(size)/", options: .regularExpression)
        return URL(string: out)
    }
}
