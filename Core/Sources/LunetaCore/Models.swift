import Foundation

/// Lista que ignora los elementos dañados en vez de fallar completa.
struct Lossy<T: Decodable>: Decodable {
    let items: [T]
    private struct Any_: Decodable {}
    init(from decoder: Decoder) throws {
        var c = try decoder.unkeyedContainer()
        var out: [T] = []
        while !c.isAtEnd {
            if let v = try? c.decode(T.self) { out.append(v) } else { _ = try? c.decode(Any_.self) }
        }
        items = out
    }
}

extension KeyedDecodingContainer {
    /// Texto que a veces llega como número (calificación, año).
    func text(_ key: Key) -> String? {
        if let s = try? decode(String.self, forKey: key) { return s.isEmpty ? nil : s }
        if let i = try? decode(Int.self, forKey: key) { return String(i) }
        if let d = try? decode(Double.self, forKey: key) { return String(format: "%.1f", d) }
        return nil
    }
}

public enum MediaKind: String, Codable, Sendable { case movie, series }

public struct Title: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var kind: MediaKind
    public var name: String
    public var poster: String?
    public var background: String?
    public var logo: String?
    public var overview: String?
    public var year: String?
    public var rating: String?
    public var runtime: String?
    public var genres: [String]
    public var cast: [String]
    public var episodes: [Episode]
    /// Códigos de las plataformas donde está (nfx, dnp...), si el addon los da.
    public var platforms: [String]
    /// Idioma original (en, ja, ko...), si el addon lo da.
    public var original: String?

    enum CodingKeys: String, CodingKey {
        case id, kind = "type", name, poster, background, logo, overview = "description"
        case year = "releaseInfo", rating = "imdbRating", runtime, genres, cast, episodes = "videos", platforms, original
    }

    public init(id: String, kind: MediaKind, name: String, poster: String? = nil, background: String? = nil) {
        self.id = id; self.kind = kind; self.name = name; self.poster = poster; self.background = background
        genres = []; cast = []; episodes = []; platforms = []
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        kind = try c.decode(MediaKind.self, forKey: .kind)
        name = c.text(.name) ?? "Sin título"
        poster = c.text(.poster); background = c.text(.background); logo = c.text(.logo)
        overview = c.text(.overview); year = c.text(.year); rating = c.text(.rating); runtime = c.text(.runtime)
        genres = (try? c.decode([String].self, forKey: .genres)) ?? []
        cast = (try? c.decode([String].self, forKey: .cast)) ?? []
        original = c.text(.original)
        platforms = (try? c.decode([String].self, forKey: .platforms)) ?? []
        episodes = (try? c.decode(Lossy<Episode>.self, forKey: .episodes))?.items ?? []
    }

    /// Versión ligera para guardar en Mi lista (sin episodios).
    public var summary: Title { var t = self; t.episodes = []; return t }

    /// Temporadas en orden; los especiales (temporada 0) van al final.
    public var seasons: [Int] {
        let all = Set(episodes.map(\.season)).sorted()
        return all.filter { $0 > 0 } + all.filter { $0 <= 0 }
    }

    public func episodes(in season: Int) -> [Episode] {
        episodes.filter { $0.season == season }.sorted { $0.number < $1.number }
    }

    public func episode(after e: Episode) -> Episode? {
        let ordered = seasons.filter { $0 > 0 }.flatMap { episodes(in: $0) }
        guard let i = ordered.firstIndex(where: { $0.id == e.id }), i + 1 < ordered.count else { return nil }
        return ordered[i + 1]
    }

    public func episode(before e: Episode) -> Episode? {
        let ordered = seasons.filter { $0 > 0 }.flatMap { episodes(in: $0) }
        guard let i = ordered.firstIndex(where: { $0.id == e.id }), i > 0 else { return nil }
        return ordered[i - 1]
    }
}

public struct Episode: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var season: Int
    public var number: Int
    public var overview: String?
    public var thumbnail: String?
    public var released: String?

    enum CodingKeys: String, CodingKey {
        case id, name = "title", altName = "name", season, number = "episode", overview, thumbnail, released
    }

    init(id: String, name: String, season: Int, number: Int) { self.id = id; self.name = name; self.season = season; self.number = number }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        season = (try? c.decode(Int.self, forKey: .season)) ?? 0
        number = (try? c.decode(Int.self, forKey: .number)) ?? 0
        name = c.text(.name) ?? c.text(.altName) ?? "Episodio \(number)"
        overview = c.text(.overview); thumbnail = c.text(.thumbnail); released = c.text(.released)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id); try c.encode(name, forKey: .name)
        try c.encode(season, forKey: .season); try c.encode(number, forKey: .number)
        try c.encodeIfPresent(overview, forKey: .overview); try c.encodeIfPresent(thumbnail, forKey: .thumbnail)
        try c.encodeIfPresent(released, forKey: .released)
    }

    public var code: String { "T\(season) E\(number)" }

    /// ¿Ya se estrenó? Sin fecha se asume que sí.
    public func isOut(now: Date = Date()) -> Bool {
        guard let released, let d = ISO8601DateFormatter.flexible(released) else { return true }
        return d <= now
    }
}

extension ISO8601DateFormatter {
    static func flexible(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }
}

/// Una opción para ver ("4K Latino", "1080p Inglés"...).
public struct Version: Codable, Identifiable, Hashable, Sendable {
    public struct Hints: Codable, Hashable, Sendable {
        public var filename: String?
        public var videoSize: Int64?
        public var bingeGroup: String?
        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            filename = try? c.decode(String.self, forKey: .filename)
            videoSize = (try? c.decode(Int64.self, forKey: .videoSize)) ?? (try? c.decode(Double.self, forKey: .videoSize)).map { Int64($0) }
            bingeGroup = try? c.decode(String.self, forKey: .bingeGroup)
        }
    }
    public var name: String
    public var url: String?
    public var hints: Hints?
    /// Se llama igual que otro título y el archivo no dice de cuál es.
    public var doubt = false

    enum CodingKeys: String, CodingKey { case name, title, url, hints = "behaviorHints", doubt = "dudoso" }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = (c.text(.name) ?? c.text(.title) ?? "Ver").replacingOccurrences(of: "\n", with: " ")
        url = c.text(.url)
        hints = try? c.decode(Hints.self, forKey: .hints)
        doubt = (try? c.decode(Bool.self, forKey: .doubt)) ?? false
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name); try c.encodeIfPresent(url, forKey: .url)
        try c.encodeIfPresent(hints, forKey: .hints)
        if doubt { try c.encode(doubt, forKey: .doubt) }
    }

    /// Con qué se reconoce el archivo la próxima vez. Nunca el link, que trae tu acceso.
    public var key: String { String((hints?.filename ?? name).prefix(300)) }

    /// Lo que ya había más lo que salió al buscar otra vez, latino primero.
    public static func merge(_ old: [Version], _ fresh: [Version]) -> [Version] {
        func same(_ v: Version) -> String { "\(v.name)|\(v.hints?.filename ?? v.url ?? "")|\(v.hints?.videoSize ?? 0)" }
        func tongue(_ v: Version) -> Int { let n = v.name.lowercased(); return ["latino", "varios", "castellano", "ingl"].firstIndex { n.contains($0) } ?? 4 }
        let have = Set(fresh.map(same)), all = fresh + old.filter { !have.contains(same($0)) }
        return all.enumerated().sorted { (tongue($0.element), $0.offset) < (tongue($1.element), $1.offset) }.map(\.element)
    }

    public var id: String { name + "|" + (url ?? "") }

    public var link: URL? {
        guard let url, let u = URL(string: url), let s = u.scheme?.lowercased(), s == "http" || s == "https" else { return nil }
        return u
    }

    public var sizeText: String? {
        guard let b = hints?.videoSize, b > 0 else { return nil }
        let gb = Double(b) / 1_000_000_000
        return gb >= 1 ? String(format: "%.1f GB", gb) : String(format: "%.0f MB", Double(b) / 1_000_000)
    }

    /// MP4/MOV/HLS los abre el reproductor de Apple (y sirven para AirPlay). Lo demás (MKV...) va con VLC.
    public var isAppleFriendly: Bool {
        let source = (hints?.filename ?? link?.lastPathComponent ?? "").lowercased()
        return ["mp4", "m4v", "mov", "m3u8"].contains((source as NSString).pathExtension)
    }

    public var wantsLatino: Bool { name.range(of: "latino", options: .caseInsensitive) != nil }
}
