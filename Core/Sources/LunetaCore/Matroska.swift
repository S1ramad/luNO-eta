import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Lee un MKV por internet sin bajarlo completo: solo el índice y los pedazos que hacen falta.

public enum BridgeError: LocalizedError, Equatable {
    case notMKV, noIndex, noVideo, noAudio, network
    public var errorDescription: String? {
        switch self {
        case .notMKV, .noVideo: "Esta versión no se puede mandar a la TV. Prueba con otra."
        case .noIndex: "Esta versión no trae índice y no se puede mandar a la TV. Prueba con otra."
        case .noAudio: "La TV no acepta el audio de esta versión. Prueba con otra."
        case .network: "Se cortó la conexión con el video"
        }
    }
}

/// Un archivo en internet del que se piden pedazos.
public final class RemoteFile: @unchecked Sendable {
    public let origin: URL
    private let lock = NSLock()
    private var direct: URL?
    private var total: Int64 = 0
    private let session: URLSession
    public var size: Int64 { lock.withLock { total } }

    public init(_ url: URL) {
        origin = url
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20; c.urlCache = nil; c.httpMaximumConnectionsPerHost = 6
        session = URLSession(configuration: c)
    }
    deinit { session.invalidateAndCancel() }

    public func read(_ from: Int64, _ count: Int) async throws -> [UInt8] {
        if from >= size, size > 0 { return [] }
        if origin.isFileURL { // para las pruebas
            let h = try FileHandle(forReadingFrom: origin); defer { try? h.close() }
            let n = Int64(try h.seekToEnd()); lock.withLock { total = n }
            try h.seek(toOffset: UInt64(min(from, n))); return [UInt8](try h.read(upToCount: count) ?? Data())
        }
        for n in 0..<3 {
            try Task.checkCancellation()
            var r = URLRequest(url: lock.withLock { direct } ?? origin)
            r.setValue("bytes=\(from)-\(from + Int64(max(1, count)) - 1)", forHTTPHeaderField: "Range")
            if let (d, a) = try? await session.data(for: r), let h = a as? HTTPURLResponse, h.statusCode == 206 {
                lock.withLock {
                    // Ya sin vueltas: así no se le pide al addon resolver el link cada vez
                    if direct == nil { direct = h.url }
                    if total == 0, let s = h.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last, let v = Int64(s) { total = v }
                }
                return [UInt8](d)
            }
            lock.withLock { direct = nil } // pudo vencer
            if n < 2 { try await Task.sleep(nanoseconds: UInt64(n + 1) * 500_000_000) }
        }
        throw BridgeError.network
    }
}

/// Las cajitas de las que está hecho un MKV.
enum EBML {
    struct Item { var id: UInt32; var start: Int; var end: Int }

    static func id(_ b: [UInt8], _ i: inout Int) -> UInt32? {
        guard i < b.count, b[i] != 0 else { return nil }
        let n = b[i].leadingZeroBitCount + 1
        guard n <= 4, i + n <= b.count else { return nil }
        var v: UInt32 = 0
        for k in 0..<n { v = v << 8 | UInt32(b[i + k]) }
        i += n; return v
    }
    /// -1: no dice cuánto mide.
    static func size(_ b: [UInt8], _ i: inout Int) -> Int64? {
        guard i < b.count, b[i] != 0 else { return nil }
        let n = b[i].leadingZeroBitCount + 1
        guard i + n <= b.count else { return nil }
        var v = Int64(b[i]) & Int64((1 << (8 - n)) - 1), full = v == Int64((1 << (8 - n)) - 1)
        for k in 1..<max(n, 1) { v = v << 8 | Int64(b[i + k]); if b[i + k] != 0xFF { full = false } }
        i += n; return full ? -1 : v
    }
    static func items(_ b: [UInt8], _ r: Range<Int>) -> [Item] {
        var out: [Item] = [], i = r.lowerBound
        while i < r.upperBound {
            guard let d = id(b, &i), let s = size(b, &i) else { break }
            let end = s < 0 ? r.upperBound : min(r.upperBound, i + Int(min(s, Int64(r.upperBound))))
            out.append(Item(id: d, start: i, end: end)); i = end
        }
        return out
    }
    static func uint(_ b: [UInt8], _ x: Item) -> Int64 { b[x.start..<x.end].prefix(8).reduce(0) { $0 << 8 | Int64($1) } }
    static func float(_ b: [UInt8], _ x: Item) -> Double {
        let v = UInt64(bitPattern: uint(b, x))
        return x.end - x.start == 4 ? Double(Float(bitPattern: UInt32(truncatingIfNeeded: v))) : x.end - x.start == 8 ? Double(bitPattern: v) : 0
    }
    static func text(_ b: [UInt8], _ x: Item) -> String { String(decoding: b[x.start..<x.end].prefix { $0 != 0 }, as: UTF8.self) }
}

public struct MKVTrack: Sendable {
    public enum Kind: Sendable { case video, audio, text }
    public var number = 0
    public var kind = Kind.text
    public var codec = "", name = "", language = "eng"
    public var setup: [UInt8] = []
    public var isDefault = true, isForced = false
    /// Cuánto dura un cuadro, en nanosegundos. 0: no dice.
    public var frame: Int64 = 0
    public var width = 0, height = 0, shownWidth = 0, shownHeight = 0
    public var rate = 48000.0, channels = 2
    /// Colores: primarios, curva, matriz y si usa el rango completo.
    public var color: (primaries: Int, transfer: Int, matrix: Int, full: Bool)?
    /// Dolby Vision, si trae.
    public var dolby: [UInt8] = []
    /// Lo que cada cuadro trae recortado al principio.
    var strip: [UInt8] = []
    var squeezed = false
}

public final class MKVFile: @unchecked Sendable {
    public struct Cue: Sendable { public var time: Double; var tick: Int64; var cluster: Int64; var inside: Int? }
    public struct Block { public var track: Int; public var tick: Int64; public var key: Bool; public var long: Int64?; public var frames: [Range<Int>] }

    public let file: RemoteFile
    public private(set) var tracks: [MKVTrack] = []
    public private(set) var duration = 0.0
    /// Nanosegundos por marca de tiempo.
    public private(set) var scale: Int64 = 1_000_000
    public private(set) var cues: [Cue] = []
    /// Dónde acaba lo último que es video.
    private(set) var end: Int64 = 0
    public var video: MKVTrack? { tracks.first { $0.kind == .video } }

    private init(_ f: RemoteFile) { file = f }

    public static func open(_ url: URL) async throws -> MKVFile {
        let m = MKVFile(RemoteFile(url)); try await m.load(); return m
    }

    private func load() async throws {
        let head = try await file.read(0, 393_216)
        var i = 0
        guard EBML.id(head, &i) == 0x1A45DFA3, let h = EBML.size(head, &i), h >= 0 else { throw BridgeError.notMKV }
        i += Int(h)
        guard EBML.id(head, &i) == 0x18538067, EBML.size(head, &i) != nil else { throw BridgeError.notMKV }
        let base = Int64(i)
        var places: [UInt32: Int64] = [:], done = Set<UInt32>()

        /// Un elemento completo, aunque haya que ir por él.
        func whole(_ at: Int64) async throws -> (id: UInt32, body: [UInt8], next: Int64)? {
            var b: [UInt8]
            if at + 16 <= Int64(head.count) { b = Array(head[Int(at)...]) } else { b = try await file.read(at, 65536) }
            var k = 0
            guard let id = EBML.id(b, &k), let s = EBML.size(b, &k) else { return nil }
            if id == 0x1F43B675 || s < 0 { return (id, [], at) }
            let next = at + Int64(k) + s
            guard [0x114D9B74, 0x1549A966, 0x1654AE6B, 0x1C53BB6B].contains(id), s < 64_000_000 else { return (id, [], next) }
            if Int64(b.count - k) < s { b += try await file.read(at + Int64(b.count), Int(s) - (b.count - k)) }
            guard Int64(b.count - k) >= s else { return nil }
            return (id, Array(b[k..<(k + Int(s))]), next)
        }
        func take(_ id: UInt32, _ b: [UInt8]) {
            guard !b.isEmpty, id == 0x114D9B74 || done.insert(id).inserted else { return }
            switch id {
            case 0x114D9B74:
                for s in EBML.items(b, 0..<b.count) where s.id == 0x4DBB {
                    var what: UInt32 = 0, at: Int64 = -1
                    for x in EBML.items(b, s.start..<s.end) { if x.id == 0x53AB { what = UInt32(truncatingIfNeeded: EBML.uint(b, x)) } else if x.id == 0x53AC { at = EBML.uint(b, x) } }
                    if at >= 0, places[what] == nil { places[what] = base + at }
                }
            case 0x1549A966: info(b)
            case 0x1654AE6B: tracks = EBML.items(b, 0..<b.count).filter { $0.id == 0xAE }.compactMap { Self.track(b, $0) }
            case 0x1C53BB6B: raw = b; rawBase = base
            default: break
            }
        }
        var at = base
        for _ in 0..<40 {
            guard let e = try await whole(at), e.next > at else { break }
            take(e.id, e.body); at = e.next
        }
        for id: UInt32 in [0x114D9B74, 0x1549A966, 0x1654AE6B, 0x1C53BB6B] where !done.contains(id) {
            if let p = places[id], let e = try await whole(p), e.id == id { take(id, e.body) }
        }
        guard let v = video else { throw BridgeError.noVideo }
        index(v.number)
        // El índice suele ir al final: ahí ya no hay video
        end = file.size
        if let p = places[0x1C53BB6B], let last = cues.last, p > last.cluster { end = min(end, p) }
    }
    private var raw: [UInt8] = [], rawBase: Int64 = 0

    private func info(_ b: [UInt8]) {
        var d = 0.0
        for x in EBML.items(b, 0..<b.count) { if x.id == 0x2AD7B1 { scale = max(1, EBML.uint(b, x)) } else if x.id == 0x4489 { d = EBML.float(b, x) } }
        duration = d * Double(scale) / 1e9
    }

    private func index(_ video: Int) {
        let b = raw; raw = []
        var out: [Cue] = [], any: [Cue] = []
        for p in EBML.items(b, 0..<b.count) where p.id == 0xBB {
            var tick: Int64 = 0
            for x in EBML.items(b, p.start..<p.end) {
                if x.id == 0xB3 { tick = EBML.uint(b, x) }
                guard x.id == 0xB7 else { continue }
                var track = 0, at: Int64 = -1, inside: Int?
                for y in EBML.items(b, x.start..<x.end) { switch y.id { case 0xF7: track = Int(EBML.uint(b, y)); case 0xF1: at = EBML.uint(b, y); case 0xF0: inside = Int(EBML.uint(b, y)); default: break } }
                guard at >= 0 else { continue }
                let c = Cue(time: Double(tick) * Double(scale) / 1e9, tick: tick, cluster: rawBase + at, inside: inside)
                if track == video { out.append(c) }; any.append(c)
            }
        }
        if out.isEmpty { out = any }
        out.sort { $0.tick < $1.tick }
        cues = out.enumerated().filter { $0.offset == 0 || out[$0.offset - 1].tick != $0.element.tick }.map(\.element)
    }

    private static func track(_ b: [UInt8], _ e: EBML.Item) -> MKVTrack? {
        var t = MKVTrack(), type: Int64 = 0
        for x in EBML.items(b, e.start..<e.end) {
            switch x.id {
            case 0xD7: t.number = Int(EBML.uint(b, x))
            case 0x83: type = EBML.uint(b, x)
            case 0x86: t.codec = EBML.text(b, x)
            case 0x63A2: t.setup = Array(b[x.start..<x.end])
            case 0x22B59C: if t.language == "eng" { t.language = EBML.text(b, x) }
            case 0x22B59D: t.language = EBML.text(b, x)
            case 0x536E: t.name = EBML.text(b, x)
            case 0x23E383: t.frame = EBML.uint(b, x)
            case 0x88: t.isDefault = EBML.uint(b, x) != 0
            case 0x55AA: t.isForced = EBML.uint(b, x) != 0
            case 0xE0:
                for y in EBML.items(b, x.start..<x.end) {
                    switch y.id {
                    case 0xB0: t.width = Int(EBML.uint(b, y)); case 0xBA: t.height = Int(EBML.uint(b, y))
                    case 0x54B0: t.shownWidth = Int(EBML.uint(b, y)); case 0x54BA: t.shownHeight = Int(EBML.uint(b, y))
                    case 0x55B0:
                        var c = (primaries: 2, transfer: 2, matrix: 2, full: false)
                        for z in EBML.items(b, y.start..<y.end) { let v = Int(truncatingIfNeeded: EBML.uint(b, z)); switch z.id { case 0x55B1: c.matrix = v; case 0x55BA: c.transfer = v; case 0x55BB: c.primaries = v; case 0x55B9: c.full = v == 2; default: break } }
                        t.color = c
                    default: break
                    }
                }
            case 0xE1: for y in EBML.items(b, x.start..<x.end) { if y.id == 0xB5 { t.rate = EBML.float(b, y) } else if y.id == 0x9F { t.channels = Int(EBML.uint(b, y)) } }
            case 0x41E4:
                var kind: Int64 = 0, extra: [UInt8] = []
                for y in EBML.items(b, x.start..<x.end) { if y.id == 0x41E7 { kind = EBML.uint(b, y) } else if y.id == 0x41ED { extra = Array(b[y.start..<y.end]) } }
                if kind == 0x64766343 || kind == 0x64767643 { t.dolby = extra } // dvcC, dvvC
            case 0x6D80:
                for y in EBML.items(b, x.start..<x.end) where y.id == 0x6240 { for z in EBML.items(b, y.start..<y.end) where z.id == 0x5034 {
                    var algo: Int64 = 0, set: [UInt8] = []
                    for w in EBML.items(b, z.start..<z.end) { if w.id == 0x4254 { algo = EBML.uint(b, w) } else if w.id == 0x4255 { set = Array(b[w.start..<w.end]) } }
                    if algo == 3 { t.strip = set } else { t.squeezed = true }
                } }
            default: break
            }
        }
        guard t.number > 0, type == 1 || type == 2 || type == 17 else { return nil }
        t.kind = type == 1 ? .video : type == 2 ? .audio : .text
        return t
    }

    // MARK: Los cuadros

    /// Recorre los bloques de un pedazo que empieza en un cluster. La función regresa false para parar. Da dónde se quedó.
    @discardableResult
    static func walk(_ b: [UInt8], _ see: (Block) -> Bool) -> Int {
        var i = 0, now: Int64 = 0
        while i < b.count {
            let from = i
            guard let id = EBML.id(b, &i), let s = EBML.size(b, &i) else { return from }
            switch id {
            case 0x1F43B675: continue // se entra al cluster
            case 0xE7: guard i + Int(s) <= b.count else { return from }; now = EBML.uint(b, .init(id: id, start: i, end: i + Int(s)))
            case 0xA3:
                guard s >= 4, i + Int(s) <= b.count else { return from }
                if let k = block(b, i..<(i + Int(s)), now, group: nil), !see(k) { return from }
            case 0xA0:
                guard s >= 0, i + Int(s) <= b.count else { return from }
                var body: EBML.Item?, long: Int64?, refers = false
                for x in EBML.items(b, i..<(i + Int(s))) { if x.id == 0xA1 { body = x } else if x.id == 0x9B { long = EBML.uint(b, x) } else if x.id == 0xFB { refers = true } }
                if let y = body, var k = block(b, y.start..<y.end, now, group: !refers) { k.long = long; if !see(k) { return from } }
            default: break
            }
            guard s >= 0 else { return from }
            i += Int(s)
        }
        return i
    }

    private static func block(_ b: [UInt8], _ r: Range<Int>, _ now: Int64, group key: Bool?) -> Block? {
        var i = r.lowerBound
        guard let t = EBML.size(b, &i), i + 3 <= r.upperBound else { return nil }
        let rel = Int16(bitPattern: UInt16(b[i]) << 8 | UInt16(b[i + 1])), flags = b[i + 2]; i += 3
        var k = Block(track: Int(t), tick: now + Int64(rel), key: key ?? (flags & 0x80 != 0), long: nil, frames: [])
        let lace = flags & 0x06
        if lace == 0 { k.frames = [i..<r.upperBound]; return k }
        guard i < r.upperBound else { return nil }
        let n = Int(b[i]) + 1; i += 1
        var sizes: [Int] = []
        switch lace {
        case 0x02: for _ in 0..<(n - 1) { var s = 0; while i < r.upperBound { let v = Int(b[i]); i += 1; s += v; if v != 255 { break } }; sizes.append(s) }
        case 0x04: sizes = Array(repeating: (r.upperBound - i) / n, count: n - 1)
        default:
            for j in 0..<(n - 1) {
                let from = i
                guard let v = EBML.size(b, &i) else { return nil }
                if j == 0 { sizes.append(Int(v)) } else { let bits = 7 * (i - from) - 1; sizes.append(sizes[j - 1] + Int(v) - ((1 << bits) - 1)) }
            }
        }
        for s in sizes { guard s >= 0, i + s <= r.upperBound else { return nil }; k.frames.append(i..<(i + s)); i += s }
        k.frames.append(i..<r.upperBound)
        return k
    }

    /// El cuadro completo más cercano a ese momento: para la vista previa. Baja solo ese cuadro.
    public func still(near t: Double) async throws -> (time: Double, data: [UInt8]) {
        guard let v = video, let c = cues.min(by: { abs($0.time - t) < abs($1.time - t) }) else { throw BridgeError.noIndex }
        var b = try await file.read(c.cluster, (c.inside ?? 0) + 327_680), tries = 0
        while true {
            var found: [UInt8]?
            let stop = Self.walk(b) { k in
                guard k.track == v.number, k.key, k.tick >= c.tick, let f = k.frames.first else { return true }
                found = v.strip + b[f]; return false
            }
            if let found { return (c.time, found) }
            // Se quedó a medias: lo que falta lo dice el propio bloque
            tries += 1; guard tries < 5 else { throw BridgeError.network }
            var i = stop, more = 1_000_000
            if EBML.id(b, &i) != nil, let s = EBML.size(b, &i), s > 0, s < 60_000_000 { more = max(65536, i + Int(s) - b.count) }
            let rest = try await file.read(c.cluster + Int64(b.count), more)
            guard !rest.isEmpty else { throw BridgeError.network }
            b += rest
        }
    }
}
