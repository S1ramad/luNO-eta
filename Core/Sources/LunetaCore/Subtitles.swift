import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Un subtítulo encontrado en OpenSubtitles.
public struct SubtitleHit: Decodable, Identifiable, Hashable, Sendable {
    public var id: String
    public var url: String
    public var lang: String
    public var file: String
    public var release: String
    public var group: String
    public var format: String

    enum CodingKeys: String, CodingKey { case id, url, lang, file = "subtitleFileName", release = "movieReleaseName", group = "releaseGroup", format = "releaseFormat" }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString
        url = try c.decode(String.self, forKey: .url)
        lang = c.text(.lang) ?? ""
        file = c.text(.file) ?? ""; release = c.text(.release) ?? ""; group = c.text(.group) ?? ""; format = c.text(.format) ?? ""
    }

    public init(id: String, url: String, lang: String, file: String, release: String = "", group: String = "", format: String = "") {
        self.id = id; self.url = url; self.lang = lang; self.file = file; self.release = release; self.group = group; self.format = format
    }

    private var text: String { "\(file) \(release)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased() }
    public var isSpanish: Bool { ["spa", "spl", "es"].contains(lang) }
    public var isLatino: Bool {
        isSpanish && (lang == "spl" || text.range(of: #"latin|latam|es-419|es-mx|(^|[ ._\-\[(])lat([ ._\-\])]|$)"#, options: .regularExpression) != nil)
    }
    var isSpain: Bool { text.range(of: #"castellano|espana|spain|es-es|european"#, options: .regularExpression) != nil && !isLatino }
    /// Los "forzados" solo traducen letreros; casi nunca son lo que se busca.
    var isForced: Bool { text.range(of: #"forced|forzad"#, options: .regularExpression) != nil }

    public var label: String { isLatino ? "Español latino" : isSpanish ? "Español" : "Inglés" }
    /// Para qué archivo se hizo.
    public var detail: String { (release.isEmpty ? file : release).trimmingCharacters(in: .whitespaces) }

    /// Qué tanto coincide con el archivo que vas a ver: mismo grupo y mismo origen suelen estar en sincronía.
    func score(for filename: String) -> Int {
        let f = Self.words(filename), mine = Self.words("\(file) \(release)")
        var s = 0
        if !group.isEmpty, f.contains(group.lowercased()) { s += 60 }
        if let a = Self.source(filename), let b = Self.source("\(format) \(file) \(release)") { s += a == b ? 35 : -10 }
        s += min(30, f.intersection(mine).count * 3)
        if isLatino { s += 45 }
        if isSpain { s -= 15 }
        if isForced { s -= 200 }
        return s
    }

    static func words(_ s: String) -> Set<String> { Set(s.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init)) }

    static func source(_ s: String) -> String? {
        let w = words(s)
        if !w.isDisjoint(with: ["web", "webrip", "webdl", "hmax", "amzn", "nf", "dsnp"]) { return "web" }
        if !w.isDisjoint(with: ["bluray", "bdrip", "brrip", "remux", "bdremux", "uhd"]) || s.lowercased().contains("blu-ray") { return "bluray" }
        if !w.isDisjoint(with: ["dvd", "dvdrip"]) { return "dvd" }
        if !w.isDisjoint(with: ["hdtv", "dsr"]) { return "tv" }
        return nil
    }
}

public struct Cue: Hashable, Sendable {
    public var start: Double, end: Double, text: String
    public init(start: Double, end: Double, text: String) { self.start = start; self.end = end; self.text = text }
}

public enum OpenSubtitles {
    static let base = "https://opensubtitles-v3.strem.io"

    private static let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 20
        return URLSession(configuration: c)
    }()

    /// Los mejores en español y algunos en inglés, ya ordenados para este archivo.
    public static func find(kind: MediaKind, videoID: String, filename: String) async throws -> [SubtitleHit] {
        guard videoID.hasPrefix("tt"), let url = URL(string: "\(base)/subtitles/\(kind.rawValue)/\(Addon.escape(videoID)).json") else { return [] }
        struct R: Decodable { var subtitles: Lossy<SubtitleHit> }
        let (d, r) = try await session.data(from: url)
        if let h = r as? HTTPURLResponse, h.statusCode != 200 { throw AddonError.server(h.statusCode) }
        return rank(try JSONDecoder().decode(R.self, from: d).subtitles.items, for: filename)
    }

    static func rank(_ all: [SubtitleHit], for filename: String) -> [SubtitleHit] {
        func top(_ list: [SubtitleHit], _ n: Int) -> [SubtitleHit] {
            var scored: [(hit: SubtitleHit, order: Int, points: Int)] = []
            for (i, h) in list.enumerated() { scored.append((h, i, h.score(for: filename))) }
            scored.sort { $0.points != $1.points ? $0.points > $1.points : $0.order < $1.order }
            var seen = Set<String>(), out: [SubtitleHit] = []
            for x in scored where out.count < n && seen.insert(x.hit.url).inserted { out.append(x.hit) }
            return out
        }
        return top(all.filter(\.isSpanish), 8) + top(all.filter { $0.lang == "eng" || $0.lang == "en" }, 3)
    }

    public static func cues(_ hit: SubtitleHit) async throws -> [Cue] {
        guard let u = URL(string: hit.url) else { throw AddonError.badLink }
        let (d, r) = try await session.data(from: u)
        if let h = r as? HTTPURLResponse, h.statusCode != 200 { throw AddonError.server(h.statusCode) }
        let c = parse(text(d))
        if c.isEmpty { throw AddonError.badData }
        return c
    }

    static func text(_ d: Data) -> String {
        if let t = String(data: d, encoding: .utf8), !t.contains("\u{FFFD}") { return t }
        return String(data: d, encoding: .windowsCP1252).flatMap { $0.contains("\u{FFFD}") ? nil : $0 } ?? String(data: d, encoding: .isoLatin1) ?? ""
    }

    /// Prueba en orden y se queda con el primero completo. Los que traen muy pocas líneas solo traducen letreros.
    public static func firstComplete(_ hits: [SubtitleHit], kind: MediaKind) async -> (hit: SubtitleHit, cues: [Cue])? {
        for h in hits.prefix(5) {
            if Task.isCancelled { return nil }
            if let c = try? await cues(h), c.count >= (kind == .movie ? 200 : 90) { return (h, c) }
        }
        return nil
    }

    /// Entiende SRT y VTT, y limpia etiquetas de formato.
    public static func parse(_ s: String) -> [Cue] {
        let lines = s.replacingOccurrences(of: "\u{FEFF}", with: "").replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
        var out: [Cue] = [], i = 0
        while i < lines.count {
            let parts = lines[i].components(separatedBy: "-->")
            i += 1
            guard parts.count == 2, let a = time(parts[0]), let b = time(parts[1]), b > a else { continue }
            var body: [String] = []
            while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).isEmpty {
                if lines[i].contains("-->") { if let l = body.last, Int(l) != nil { body.removeLast() }; break }
                body.append(lines[i].trimmingCharacters(in: .whitespaces)); i += 1
            }
            let t = body.joined(separator: "\n")
                .replacingOccurrences(of: #"<[^>]+>|\{\\[^}]*\}"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: "&amp;", with: "&").replacingOccurrences(of: "&nbsp;", with: " ")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            // La publicidad de los propios archivos no aporta nada.
            if t.isEmpty || t.range(of: #"opensubtitles|osdb\.link|subdivx|www\.[a-z0-9\-]+\.(com|org|net)"#, options: [.regularExpression, .caseInsensitive]) != nil { continue }
            out.append(Cue(start: a, end: b, text: t))
        }
        return out.sorted { $0.start < $1.start }
    }

    private static func time(_ s: String) -> Double? {
        guard let first = s.trimmingCharacters(in: .whitespaces).split(separator: " ").first else { return nil }
        let p = first.replacingOccurrences(of: ",", with: ".").split(separator: ":").map { Double($0) }
        guard p.count >= 2, p.count <= 3, !p.contains(where: { $0 == nil }) else { return nil }
        return p.reduce(0) { $0 * 60 + $1! }
    }

    /// Lo que se lee en ese segundo (puede haber dos a la vez).
    public static func line(at t: Double, in cues: [Cue]) -> String? {
        var lo = 0, hi = cues.count
        while lo < hi { let m = (lo + hi) / 2; if cues[m].start <= t { lo = m + 1 } else { hi = m } }
        let now = cues[max(0, lo - 4)..<lo].filter { $0.end > t }.map(\.text)
        return now.isEmpty ? nil : now.joined(separator: "\n")
    }

    /// Arma un archivo .srt, para dárselo a VLC.
    public static func srt(_ cues: [Cue], shift: Double = 0) -> String {
        func clock(_ s: Double) -> String { let ms = Int((max(0, s) * 1000).rounded()); return String(format: "%02d:%02d:%02d,%03d", ms / 3_600_000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000) }
        return cues.enumerated().map { "\($0.offset + 1)\n\(clock($0.element.start + shift)) --> \(clock($0.element.end + shift))\n\($0.element.text)\n" }.joined(separator: "\n")
    }
}
