import Foundation

/// Un MKV visto como lo pide Apple: una lista de pedacitos, con sus audios y subtítulos aparte. De aquí salen AirPlay y Chromecast.
public final class Bridge: @unchecked Sendable {
    public struct Sound: Sendable { public var number: Int; public var name: String; public var language: String }
    struct Piece { var from: MKVFile.Cue; var to: MKVFile.Cue?; var length: Double }

    public let mkv: MKVFile
    public private(set) var video: Stream
    public private(set) var sounds: [(info: Sound, stream: Stream)] = []
    public private(set) var texts: [Sound] = []
    private(set) var pieces: [Piece] = []
    /// Los subtítulos de internet que se están usando.
    public let cues: [Cue]
    private let folder: URL
    private let desk: Desk

    /// Así se llaman los subtítulos que pone la app, para no enseñarlos como si vinieran en el video.
    public static let mark = "luneta-subs"

    /// Va por el índice y por el pedazo donde empieza, para que la TV no espere. prefer: la pista de audio que va primero.
    public init(_ mkv: MKVFile, start: Double, original: String?, prefer: Pick.Audio, audio chosen: String? = nil, cues: [Cue] = [], alike: Bool = false, folder: URL? = nil) async throws {
        self.mkv = mkv; self.cues = cues
        guard let t = mkv.video, let v = Stream(video: t) else { throw BridgeError.noVideo }
        video = v
        guard mkv.cues.count > 1, mkv.duration > 1 else { throw BridgeError.noIndex }
        let f = folder ?? FileManager.default.temporaryDirectory.appendingPathComponent("puente-\(UUID().uuidString.prefix(8))")
        self.folder = f; try? FileManager.default.createDirectory(at: f, withIntermediateDirectories: true)
        // Pedazos de 4 segundos o un poco más, siempre donde hay un cuadro completo
        var out: [Piece] = [], a = mkv.cues[0]
        for c in mkv.cues.dropFirst() where c.time - a.time >= 4 && mkv.duration - c.time > 1 { out.append(Piece(from: a, to: c, length: c.time - a.time)); a = c }
        out.append(Piece(from: a, to: nil, length: max(0.5, mkv.duration - a.time)))
        pieces = out
        desk = Desk(folder: f)

        let raw = mkv.tracks.filter { $0.kind == .audio && Stream.canSend($0) }
        guard !raw.isEmpty else { throw BridgeError.noAudio }
        let list = raw.map { Pick.Raw(id: $0.number, name: $0.name, code: $0.language) }
        let named = Pick.tidy(list, keep: original)
        // El primer cuadro de cada audio dice cómo está hecho
        var firsts: [Int: [UInt8]] = [:]
        let here = index(at: start)
        for i in [here, here + 1, 0] where firsts.count < named.count && pieces.indices.contains(i) {
            let (b, _) = try await bytes(i)
            MKVFile.walk(b) { k in
                if firsts[k.track] == nil, let t = raw.first(where: { $0.number == k.track }), let f = k.frames.first { firsts[k.track] = t.strip + b[f] }
                return firsts.count < raw.count
            }
        }
        var all: [(info: Sound, stream: Stream)] = named.compactMap { id, name in
            guard let t = raw.first(where: { $0.number == id }), let s = Stream(audio: t, first: firsts[id] ?? []) else { return nil }
            let l = Pick.language(Pick.Raw(id: id, name: t.name, code: t.language))
            return (Sound(number: id, name: name, language: l == "es" ? (name.contains("España") ? "es-ES" : "es-419") : l ?? "und"), s)
        }
        guard !all.isEmpty else { throw BridgeError.noAudio }
        let best = Pick.audio(list.filter { r in all.contains { $0.info.number == r.id } }, prefer: prefer, original: original)
        if let i = chosen.flatMap({ n in all.firstIndex { $0.info.name == n } }) ?? all.firstIndex(where: { $0.info.number == best }) { all.insert(all.remove(at: i), at: 0) }
        // El reproductor de Chromecast se confunde si los audios vienen en formatos distintos
        sounds = alike ? all.filter { $0.stream.codec == all[0].stream.codec } : all
        let written = mkv.tracks.filter { $0.kind == .text && $0.codec.hasPrefix("S_TEXT") && !$0.squeezed }
        texts = Pick.tidy(written.map { Pick.Raw(id: $0.number, name: ($0.isForced ? "forced " : "") + $0.name, code: $0.language) }, strict: true).map { id, name in
            Sound(number: id, name: name, language: name.hasPrefix("Ingl") ? "en" : "es-419")
        }
    }
    deinit { try? FileManager.default.removeItem(at: folder) }

    public func index(at t: Double) -> Int { max(0, (pieces.firstIndex { $0.from.time > t } ?? pieces.count) - 1) }

    // MARK: Listas

    /// Lo que responde a cada dirección. nil: no existe.
    public func answer(_ path: String) async throws -> (type: String, data: Data)? {
        func list(_ s: String) -> (String, Data) { ("application/vnd.apple.mpegurl", Data(s.utf8)) }
        let name = (path as NSString).deletingPathExtension, kind = (path as NSString).pathExtension
        if path == "luneta.m3u8" { return list(master()) }
        let parts = name.split(separator: "-").map(String.init)
        guard let who = parts.first else { return nil }
        if kind == "m3u8" { return list(playlist(who)) }
        guard parts.count == 2 else { return nil }
        if parts[1] == "i" { guard let s = stream(who) else { return nil }; return ("video/mp4", Data(s.opening())) }
        guard let n = Int(parts[1]), pieces.indices.contains(n) else { return nil }
        if who == "sx" { return ("text/vtt", Data(vtt(n, cues.filter { $0.end > pieces[n].from.time && $0.start < pieces[n].from.time + pieces[n].length }).utf8)) }
        // El siguiente se va bajando mientras se ve este
        defer { if who == "v", pieces.indices.contains(n + 1) { Task { [weak self] in _ = try? await self?.made(n + 1) } } }
        try await made(n)
        guard let d = try? Data(contentsOf: folder.appendingPathComponent("\(who)-\(n)")) else { return nil }
        return (kind == "vtt" ? "text/vtt" : "video/mp4", d)
    }

    private func stream(_ who: String) -> Stream? { who == "v" ? video : sounds.first { "a\($0.info.number)" == who }?.stream }

    private func master() -> String {
        func q(_ s: String) -> String { s.replacingOccurrences(of: "\"", with: "'") }
        var s = "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n"
        for (i, x) in sounds.enumerated() { s += "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"\(q(x.info.name))\",LANGUAGE=\"\(x.info.language)\",DEFAULT=\(i == 0 ? "YES" : "NO"),AUTOSELECT=YES,CHANNELS=\"\(x.stream.track.channels)\",URI=\"a\(x.info.number).m3u8\"\n" }
        if !cues.isEmpty { s += "#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",NAME=\"\(Self.mark)\",LANGUAGE=\"es-MX\",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI=\"sx.m3u8\"\n" }
        for x in texts { s += "#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",NAME=\"\(q(x.name))\",LANGUAGE=\"\(x.language)\",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI=\"s\(x.number).m3u8\"\n" }
        let speed = max(500_000, Int(Double(mkv.file.size) * 8 / mkv.duration)), t = video.track
        var codecs = [video.codec]; for x in sounds where !codecs.contains(x.stream.codec) { codecs.append(x.stream.codec) }
        s += "#EXT-X-STREAM-INF:BANDWIDTH=\(speed * 2),AVERAGE-BANDWIDTH=\(speed),CODECS=\"\(codecs.joined(separator: ","))\",RESOLUTION=\(t.width)x\(t.height)"
        if t.frame > 0 { s += String(format: ",FRAME-RATE=%.3f", 1e9 / Double(t.frame)) }
        return s + ",VIDEO-RANGE=\(range),AUDIO=\"a\"" + (cues.isEmpty && texts.isEmpty ? "" : ",SUBTITLES=\"s\"") + ",CLOSED-CAPTIONS=NONE\nv.m3u8\n"
    }
    private var range: String { video.codec.hasPrefix("dvh1") || video.track.color?.transfer == 16 ? "PQ" : video.track.color?.transfer == 18 ? "HLG" : "SDR" }
    /// HDR: Apple solo lo abre si la pantalla también lo es.
    public var isHDR: Bool { range != "SDR" }

    private func playlist(_ who: String) -> String {
        let words = who.hasPrefix("s"), longest = Int((pieces.map(\.length).max() ?? 6).rounded(.up))
        var s = "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:\(longest)\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n"
        if !words { s += "#EXT-X-MAP:URI=\"\(who)-i.mp4\"\n" }
        for (i, p) in pieces.enumerated() { s += String(format: "#EXTINF:%.5f,\n", p.length) + "\(who)-\(i).\(words ? "vtt" : "m4s")\n" }
        return s + "#EXT-X-ENDLIST\n"
    }

    // MARK: Pedazos

    /// Los bytes de un pedazo y, si se sabe, dónde empieza el que sigue.
    private func bytes(_ n: Int) async throws -> ([UInt8], Int64) {
        let p = pieces[n]
        let end = p.to.map { min(mkv.end, $0.cluster + Int64(($0.inside ?? 65536) + 16)) } ?? mkv.end
        return (try await mkv.file.read(p.from.cluster, Int(max(1, end - p.from.cluster))), end)
    }

    @discardableResult
    private func made(_ n: Int) async throws -> Bool { try await desk.once(n) { [self] in try await make(n) } }

    /// Baja el pedazo una sola vez y de ahí saca el video, cada audio y cada subtítulo.
    private func make(_ n: Int) async throws {
        let p = pieces[n], v = video.track
        var (b, end) = try await bytes(n)
        var frames: [(tick: Int64, key: Bool, at: Range<Int>)] = [], heard: [Int: [(tick: Int64, at: Range<Int>)]] = [:], said: [Int: [Cue]] = [:]
        let unit = Double(mkv.scale) / 1e9
        for _ in 0..<12 {
            frames = []; heard = [:]; said = [:]
            var open = n == 0, closed = false
            MKVFile.walk(b) { k in
                if k.track == v.number, k.key {
                    if let to = p.to, k.tick >= to.tick { closed = true; return false }
                    if k.tick >= p.from.tick { open = true }
                }
                guard open else { return true }
                if k.track == v.number { for f in k.frames { frames.append((k.tick, k.key, f)) } }
                else if sounds.contains(where: { $0.info.number == k.track }) { for f in k.frames { heard[k.track, default: []].append((k.tick, f)) } }
                else if texts.contains(where: { $0.number == k.track }), let f = k.frames.first {
                    let a = Double(k.tick) * unit, t = mkv.tracks.first { $0.number == k.track }!
                    let s = Self.plain(String(decoding: t.strip + b[f], as: UTF8.self), drawn: t.codec.hasSuffix("ASS") || t.codec.hasSuffix("SSA"))
                    if !s.isEmpty { said[k.track, default: []].append(Cue(start: a, end: a + Double(k.long ?? 3000) * unit, text: s)) }
                }
                return true
            }
            // Algunos archivos no dicen en qué punto del bloque está el cuadro: se lee un poco más hasta dar con él
            guard !closed, let to = p.to, to.inside == nil, end < mkv.end else { break }
            let more = try await mkv.file.read(end, 1_000_000); if more.isEmpty { break }
            b += more; end += Int64(more.count)
        }
        guard !frames.isEmpty else { throw BridgeError.network }

        // El MKV dice cuándo se ve cada cuadro; falta cuándo se decodifica: los mismos tiempos, en orden
        let clock = Double(mkv.scale) * 90000 / 1e9, usual = v.frame > 0 ? Double(v.frame) * 90000 / 1e9 : 0
        func time(_ t: Int64) -> Int64 {
            let x = Double(t) * clock; guard usual > 0 else { return Int64(x.rounded()) }
            let y = ((x / usual).rounded() * usual); return Int64((abs(y - x) <= clock * 1.01 ? y : x).rounded())
        }
        let shown = frames.map { time($0.tick) }, order = shown.sorted()
        var l: [Stream.Sample] = []; l.reserveCapacity(frames.count)
        let last = usual > 0 ? Int(usual.rounded()) : order.count > 1 ? Int(order[order.count - 1] - order[order.count - 2]) : 3750
        for (i, f) in frames.enumerated() { l.append(.init(at: f.at, long: i + 1 < order.count ? Int(order[i + 1] - order[i]) : last, shift: Int(shown[i] - order[i]), key: f.key)) }
        try save("v", n, video.piece(n, from: order[0], l, b))

        for (info, s) in sounds {
            let h = heard[info.number] ?? [], size = Double(s.samples)
            // Todos los cuadros miden lo mismo: se cuentan en vez de creerle al milisegundo redondeado
            let x = Double(h.first?.tick ?? p.from.tick) * unit * Double(s.scale), y = (x / size).rounded() * size
            let from = abs(y - x) <= Double(s.scale) * 0.0015 ? y : x
            try save("a\(info.number)", n, s.piece(n, from: Int64(max(0, from).rounded()), h.map { .init(at: $0.at, long: s.samples) }, b))
        }
        for t in texts { try save("s\(t.number)", n, Array(vtt(n, said[t.number] ?? []).utf8)) }
    }

    private func save(_ who: String, _ n: Int, _ b: [UInt8]) throws { try Data(b).write(to: folder.appendingPathComponent("\(who)-\(n)")) }

    private func vtt(_ n: Int, _ l: [Cue]) -> String {
        func clock(_ s: Double) -> String { let ms = Int((max(0, s) * 1000).rounded()); return String(format: "%02d:%02d:%02d.%03d", ms / 3_600_000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000) }
        return "WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n" + l.map { "\(clock($0.start)) --> \(clock($0.end))\n\($0.text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;"))\n\n" }.joined()
    }
    /// El texto limpio, sin instrucciones de letra ni de lugar.
    private static func plain(_ s: String, drawn: Bool) -> String {
        var t = s
        if drawn { t = s.split(separator: ",", maxSplits: 8, omittingEmptySubsequences: false).last.map(String.init) ?? s; t = t.replacingOccurrences(of: "\\N", with: "\n").replacingOccurrences(of: "\\n", with: "\n").replacingOccurrences(of: "\\h", with: " ") }
        t = t.replacingOccurrences(of: "\\{[^}]*\\}", with: "", options: .regularExpression).replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
        return t.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: "\n")
    }

    /// Que dos pedidos del mismo pedazo no lo bajen dos veces, y que no se llene el aparato.
    private actor Desk {
        private var going: [Int: Task<Void, Error>] = [:], used: [Int] = []
        private let folder: URL
        init(folder: URL) { self.folder = folder }
        func once(_ n: Int, _ f: @escaping @Sendable () async throws -> Void) async throws -> Bool {
            if let t = going[n] { used.removeAll { $0 == n }; used.append(n); try await t.value; return false }
            let t = Task { try await f() }
            going[n] = t; used.append(n)
            do { try await t.value } catch { going[n] = nil; used.removeAll { $0 == n }; throw error }
            while used.count > 14 { drop(used.removeFirst()) }
            return true
        }
        private func drop(_ n: Int) {
            going[n] = nil
            for f in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasSuffix("-\(n)") { try? FileManager.default.removeItem(at: f) }
        }
    }
}
