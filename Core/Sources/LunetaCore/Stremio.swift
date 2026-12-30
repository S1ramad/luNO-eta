import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Trae de Stremio lo que ya viste. Se entra con su enlace por código: Luneta nunca ve la contraseña. Solo lee, no cambia nada allá.
public enum Stremio {
    public struct Code: Equatable, Sendable { public var code: String, link: URL }
    public enum Failure: LocalizedError, Equatable {
        case offline, closed, bad
        public var errorDescription: String? {
            switch self {
            case .offline: "No hay conexión con Stremio. Revisa tu internet e intenta de nuevo."
            case .closed: "Stremio cerró la conexión. Vuelve a vincular tu cuenta."
            case .bad: "Stremio no respondió bien. Intenta en un momento."
            }
        }
    }

    // MARK: Red

    private static let http: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 40
        return URLSession(configuration: c)
    }()

    private static func ask(_ url: String, _ body: [String: Any]? = nil) async throws -> [String: Any] {
        var r = URLRequest(url: URL(string: url)!)
        if let body { r.httpMethod = "POST"; r.httpBody = try JSONSerialization.data(withJSONObject: body); r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let d: Data
        do { d = try await http.data(for: r).0 } catch is CancellationError { throw CancellationError() } catch let e as URLError where e.code == .cancelled { throw CancellationError() } catch { throw Failure.offline }
        guard let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { throw Failure.bad }
        return o
    }

    public static func start() async throws -> Code {
        guard let r = try await ask("https://link.stremio.com/api/v2/create?type=Create")["result"] as? [String: Any], let c = r["code"] as? String, let u = (r["link"] as? String).flatMap(URL.init(string:)), u.host == "link.stremio.com" else { throw Failure.bad }
        return Code(code: c, link: u)
    }

    /// nil mientras no lo hayas aceptado en Stremio.
    public static func claim(_ c: Code) async throws -> String? {
        let r = try await ask("https://link.stremio.com/api/v2/read?type=Read&code=\(Addon.escape(c.code))")["result"] as? [String: Any]
        return (r?["authKey"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    private static func call(_ method: String, _ body: [String: Any]) async throws -> Any {
        let o = try await ask("https://api.strem.io/api/\(method)", body)
        if let e = o["error"] as? [String: Any] { throw "\(e["message"] ?? "")".lowercased().contains("session") ? Failure.closed : Failure.bad }
        guard let r = o["result"] else { throw Failure.bad }
        return r
    }

    public static func email(_ key: String) async throws -> String { (try await call("getUser", ["type": "GetUser", "authKey": key]) as? [String: Any])?["email"] as? String ?? "" }
    /// Cierra en Stremio la sesión que abrió Luneta.
    public static func close(_ key: String) async { _ = try? await call("logout", ["type": "Logout", "authKey": key]) }

    public static func items(_ key: String) async throws -> [Item] {
        guard let l = try await call("datastoreGet", ["authKey": key, "collection": "libraryItem", "ids": [String](), "all": true]) as? [[String: Any]] else { throw Failure.bad }
        return l.compactMap(Item.init)
    }

    // MARK: Lo que manda

    /// Un título de la biblioteca de Stremio. Los tiempos vienen en milisegundos.
    public struct Item: Sendable {
        public var id: String, kind: MediaKind, name: String, poster: String?
        public var video: String?, offset: Double, duration: Double, times: Int, seen: Date, watched: String?
        /// Lo quitaste de tu biblioteca: cuenta como visto, pero no sale en Seguir viendo.
        public var hidden: Bool

        init?(_ o: [String: Any]) {
            func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? 0 }
            guard let i = o["_id"] as? String, i.hasPrefix("tt"), i.dropFirst(2).allSatisfy(\.isNumber), let k = (o["type"] as? String).flatMap(MediaKind.init(rawValue:)), let s = o["state"] as? [String: Any] else { return nil }
            id = i; kind = k; name = o["name"] as? String ?? ""; poster = (o["poster"] as? String).flatMap { $0.hasPrefix("http") ? $0 : nil }
            video = (s["video_id"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            offset = num(s["timeOffset"]) / 1000; duration = num(s["duration"]) / 1000
            times = Int(max(num(s["timesWatched"]), num(s["flaggedWatched"])))
            guard let d = [s["lastWatched"], o["_mtime"]].compactMap({ ($0 as? String).flatMap(Cloud.date) }).first else { return nil }
            seen = min(d, Date())
            watched = (s["watched"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            let removed = o["removed"] as? Bool ?? false, temp = o["temp"] as? Bool ?? false
            hidden = removed && !temp
            guard offset > 0 || times > 0 || watched != nil else { return nil } // guardado, pero sin ver
        }

        /// Va a medias, o es el episodio que sigue.
        public var going: Bool { offset > 0 && !hidden && (duration <= 0 || offset / duration < 0.93) }

        /// "tt123:2:5" → temporada 2, episodio 5
        var place: (season: Int, number: Int)? {
            guard let p = video?.split(separator: ":"), p.count == 3, p[0] == id[...], let s = Int(p[1]), let n = Int(p[2]) else { return nil }
            return (s, n)
        }
    }

    /// Lo pasa al formato de Luneta. full: la ficha, si se pudo bajar.
    static func progress(_ i: Item, _ full: Title?) -> [Progress] {
        let t = full.map { var x = $0; x.id = i.id; return x } ?? Title(id: i.id, kind: i.kind, name: i.name, poster: i.poster)
        let long = i.duration > 60 ? i.duration : i.kind == .movie ? 6000 : 2700
        // Apenas empezado quiere decir "es el que sigue": se pone justo arriba del minuto para que salga en Seguir viendo
        let at = i.going ? min(max(i.offset, Progress.queued), long * 0.92) : long
        if i.kind == .movie {
            guard i.going || i.times > 0 || i.offset > 0 else { return [] }
            return [Progress(videoID: i.id, title: t, episode: nil, position: i.going ? at : i.times > 0 || i.offset / long >= 0.93 ? long : min(i.offset, long), duration: long, updated: i.seen)]
        }
        let list = t.seasons.filter { $0 > 0 }.flatMap { t.episodes(in: $0) }
        func episode(_ s: Int, _ n: Int) -> Episode { list.first { $0.season == s && $0.number == n } ?? Episode(id: "\(i.id):\(s):\(n)", name: "Episodio \(n)", season: s, number: n) }
        var out: [Progress] = []
        if let p = i.place, i.going || i.times > 0 { let e = episode(p.season, p.number); out.append(Progress(videoID: "\(i.id):\(p.season):\(p.number)", title: t, episode: e, position: at, duration: long, updated: i.seen)) }
        // Los últimos que terminó: así sabe que la serie le gusta y salen marcados
        let done = Seen(i.watched).map { s in list.enumerated().filter { s.has($0.offset, in: list.map(\.id)) }.map(\.element) } ?? []
        for (k, e) in done.suffix(10).reversed().enumerated() where !out.contains(where: { $0.videoID == e.id }) {
            out.append(Progress(videoID: e.id, title: t, episode: e, position: long, duration: long, updated: i.seen.addingTimeInterval(-Double(k + 1) * 60)))
        }
        if out.isEmpty, i.times > 0, let e = list.first { out.append(Progress(videoID: e.id, title: t, episode: e, position: long, duration: long, updated: i.seen)) }
        return out
    }

    /// Todo lo visto, listo para juntarse con lo de Luneta. Baja la ficha de lo más reciente para tener portadas y episodios.
    public static func library(_ all: [Item], addon: Addon = .standard) async -> Library {
        let recent = all.sorted { $0.seen > $1.seen }
        let going = recent.filter(\.going).prefix(60), rest = recent.filter { !$0.going }
        let list = Array(going) + rest.prefix(240), ask = Array(going) + rest.filter { $0.kind == .series }.prefix(60) + rest.filter { $0.kind == .movie }.prefix(30)
        var full: [String: Title] = [:], queue = ask.makeIterator()
        await withTaskGroup(of: (String, Title?).self) { g in
            func next() { if let i = queue.next() { g.addTask { (i.id, try? await addon.details(kind: i.kind, id: i.id)) } } }
            for _ in 0..<6 { next() }
            for await (id, t) in g { full[id] = t; next() }
        }
        // Primero lo principal de cada título; los episodios de más solo si caben
        let parts = list.map { progress($0, full[$0.id]) }
        var l = Library()
        for p in (parts.compactMap(\.first) + parts.flatMap { $0.dropFirst() }).prefix(380) { l.save(p) }
        return l
    }

    // MARK: Episodios vistos

    /// Stremio guarda los vistos como "tt123:2:5:12:eJw…": un episodio de referencia, su lugar en la lista y un bit por episodio, comprimido.
    struct Seen {
        private var anchor: String, length: Int, bits: [UInt8]
        init?(_ s: String?) {
            guard var p = s?.split(separator: ":", omittingEmptySubsequences: false).map(String.init), p.count >= 3, let zip = Data(base64Encoded: p.removeLast()), let n = Int(p.removeLast()), n > 0, let b = Inflate.zlib([UInt8](zip)) else { return nil }
            anchor = p.joined(separator: ":"); length = n; bits = b
        }
        func has(_ index: Int, in ids: [String]) -> Bool {
            guard let a = ids.firstIndex(of: anchor) else { return false }
            let k = index - a + length - 1
            return k >= 0 && k / 8 < bits.count && bits[k / 8] >> UInt8(k % 8) & 1 == 1
        }
    }
}

extension Progress {
    /// Marca de "es el que sigue": se ve en Seguir viendo, pero empieza desde el principio.
    public static let queued = 60.5
    /// Desde dónde se retoma, o cero.
    public var resume: Double { !isFinished && position > 61 ? position : 0 }
}

/// Descomprime zlib sin depender del sistema.
enum Inflate {
    static func zlib(_ d: [UInt8]) -> [UInt8]? { d.count > 6 && d[0] & 15 == 8 ? raw(Array(d[2...])) : nil }

    private struct Tree {
        var count = [Int](repeating: 0, count: 16), symbol: [Int]
        init(_ l: [Int]) {
            for x in l { count[x] += 1 }
            count[0] = 0
            var at = [Int](repeating: 0, count: 16); for i in 1..<15 { at[i + 1] = at[i] + count[i] }
            symbol = [Int](repeating: 0, count: l.count); for (s, x) in l.enumerated() where x > 0 { symbol[at[x]] = s; at[x] += 1 }
        }
    }

    static func raw(_ d: [UInt8], limit: Int = 200_000) -> [UInt8]? {
        var pos = 0, out: [UInt8] = [], bad = false
        func bit() -> Int { guard pos / 8 < d.count else { bad = true; return 0 }; defer { pos += 1 }; return Int(d[pos / 8] >> UInt8(pos % 8) & 1) }
        func bits(_ n: Int) -> Int { var v = 0; for i in 0..<n { v |= bit() << i }; return v }
        func read(_ t: Tree) -> Int {
            var code = 0, first = 0, index = 0
            for n in 1..<16 { code |= bit(); let c = t.count[n]; if code - c < first { return t.symbol[index + code - first] }; index += c; first = (first + c) << 1; code <<= 1 }
            bad = true; return 256
        }
        let lens = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], lext = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
        let dist = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], dext = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
        var last = false
        while !last, !bad {
            last = bit() == 1
            var a: Tree, b: Tree
            switch bits(2) {
            case 0:
                pos = (pos + 7) / 8 * 8; let n = bits(16); _ = bits(16)
                guard !bad, pos / 8 + n <= d.count, out.count + n <= limit else { return nil }
                out += d[(pos / 8)..<(pos / 8 + n)]; pos += n * 8; continue
            case 1: a = Tree((0..<288).map { $0 < 144 ? 8 : $0 < 256 ? 9 : $0 < 280 ? 7 : 8 }); b = Tree([Int](repeating: 5, count: 30))
            case 2:
                let nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4
                var l = [Int](repeating: 0, count: 19); for i in 0..<nc { l[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3) }
                let t = Tree(l); var all: [Int] = []
                while all.count < nl + nd, !bad {
                    let s = read(t)
                    if s < 16 { all.append(s); continue }
                    guard s < 19, s != 16 || !all.isEmpty else { return nil }
                    let v = s == 16 ? all.last! : 0, n = s == 16 ? 3 + bits(2) : s == 17 ? 3 + bits(3) : 11 + bits(7)
                    all += [Int](repeating: v, count: n)
                }
                guard !bad, all.count == nl + nd else { return nil }
                a = Tree(Array(all[..<nl])); b = Tree(Array(all[nl...]))
            default: return nil
            }
            while !bad {
                let s = read(a)
                if bad { return nil }
                if s < 256 { out.append(UInt8(s)) } else if s == 256 { break } else {
                    guard s - 257 < lens.count else { return nil }
                    let n = lens[s - 257] + bits(lext[s - 257]), k = read(b)
                    guard k < dist.count else { return nil }
                    let back = dist[k] + bits(dext[k]); guard back <= out.count else { return nil }
                    for _ in 0..<n { out.append(out[out.count - back]) }
                }
                if out.count > limit { return nil }
            }
        }
        return bad ? nil : out
    }
}
