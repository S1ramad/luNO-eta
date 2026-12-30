import SwiftUI
import AVKit
import Network
import LunetaCore

// Mandar el video a la TV: AirPlay y Chromecast.

// MARK: El video, servido en la red de la casa

/// Le entrega a la TV los pedazos que arma el puente. Solo responde a quien traiga la clave de esta vez.
final class BridgeServer: @unchecked Sendable {
    let bridge: Bridge
    private let queue = DispatchQueue(label: "luneta.puente")
    private let key = (0..<12).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    private var listener: NWListener?
    private var lines: [ObjectIdentifier: NWConnection] = [:]

    init(_ b: Bridge) { bridge = b }

    /// Da la dirección de la lista principal.
    func start() async throws -> URL {
        let l = try NWListener(using: .tcp)
        listener = l
        l.newConnectionHandler = { [weak self] c in self?.take(c) }
        let port: UInt16 = try await withCheckedThrowingContinuation { c in
            var told = false
            l.stateUpdateHandler = { s in
                guard !told else { return }
                switch s {
                case .ready: told = true; c.resume(returning: l.port?.rawValue ?? 0)
                case .failed(let e): told = true; c.resume(throwing: e)
                case .cancelled: told = true; c.resume(throwing: CancellationError())
                default: break
                }
            }
            l.start(queue: queue)
        }
        guard let u = URL(string: "http://\(Self.address ?? "127.0.0.1"):\(port)/\(key)/luneta.m3u8") else { throw BridgeError.network }
        return u
    }
    func stop() { queue.async { [self] in listener?.cancel(); listener = nil; lines.values.forEach { $0.cancel() }; lines = [:] } }

    private func take(_ c: NWConnection) {
        lines[ObjectIdentifier(c)] = c
        c.stateUpdateHandler = { [weak self, weak c] s in
            guard let c else { return }
            switch s { case .failed, .cancelled: self?.lines[ObjectIdentifier(c)] = nil; default: break }
        }
        c.start(queue: queue); listen(c, Data())
    }

    private func listen(_ c: NWConnection, _ had: Data) {
        if let r = had.range(of: Data("\r\n\r\n".utf8)) {
            let head = String(decoding: had[..<r.lowerBound], as: UTF8.self), rest = Data(had[r.upperBound...])
            Task { [weak self] in await self?.reply(c, head); self?.queue.async { self?.listen(c, rest) } }
            return
        }
        guard had.count < 32768 else { c.cancel(); return }
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] d, _, done, e in
            guard let d, !d.isEmpty, e == nil else { if done || e != nil { c.cancel() }; return }
            self?.listen(c, had + d)
        }
    }

    private func reply(_ c: NWConnection, _ head: String) async {
        let l = head.components(separatedBy: "\r\n"), first = (l.first ?? "").split(separator: " ").map(String.init)
        guard first.count >= 2 else { c.cancel(); return }
        let path = first[1].split(separator: "?").first.map(String.init) ?? "", prefix = "/\(key)/"
        var status = "404 Not Found", type = "text/plain", body = Data(), more = ""
        if first[0] == "OPTIONS" { status = "204 No Content" }
        else if path.hasPrefix(prefix) {
            do {
                if let a = try await bridge.answer(String(path.dropFirst(prefix.count))) {
                    status = "200 OK"; type = a.type; body = a.data
                    if let r = l.first(where: { $0.lowercased().hasPrefix("range:") }), let v = r.split(separator: "=").last?.split(separator: "-", omittingEmptySubsequences: false), let from = v.first.flatMap({ Int($0.trimmingCharacters(in: .whitespaces)) }), from < body.count {
                        let to = min(body.count - 1, v.count > 1 ? Int(v[1].trimmingCharacters(in: .whitespaces)) ?? body.count - 1 : body.count - 1)
                        if to >= from { more = "Content-Range: bytes \(from)-\(to)/\(body.count)\r\n"; status = "206 Partial Content"; body = body.subdata(in: from..<(to + 1)) }
                    }
                }
            } catch { status = "503 Service Unavailable" }
        }
        let h = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nAccept-Ranges: bytes\r\n\(more)Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Expose-Headers: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nCache-Control: max-age=600\r\nConnection: keep-alive\r\n\r\n"
        let out = Data(h.utf8) + (first[0] == "HEAD" ? Data() : body)
        await withCheckedContinuation { k in c.send(content: out, completion: .contentProcessed { _ in k.resume() }) }
    }

    /// La dirección de este aparato en el Wi-Fi.
    static var address: String? {
        var list: UnsafeMutablePointer<ifaddrs>?, found: [(String, String)] = []
        guard getifaddrs(&list) == 0 else { return nil }
        defer { freeifaddrs(list) }
        var p = list
        while let i = p {
            defer { p = i.pointee.ifa_next }
            guard let a = i.pointee.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), Int32(i.pointee.ifa_flags) & (IFF_UP | IFF_LOOPBACK) == IFF_UP else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(a, socklen_t(a.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 { found.append((String(cString: i.pointee.ifa_name), String(cString: host))) }
        }
        return (found.first { $0.0 == "en0" } ?? found.first { $0.0.hasPrefix("en") && !$0.1.hasPrefix("169.254") } ?? found.first { $0.0.hasPrefix("bridge") })?.1
    }
}

// MARK: Chromecast

struct CastDevice: Identifiable, Hashable {
    var id: String, name: String
    var endpoint: NWEndpoint { .service(name: id, type: "_googlecast._tcp", domain: "local.", interface: nil) }
}

/// Las TVs con Chromecast o Google TV de la casa. Las que ya conoce salen de inmediato; las nuevas, en cuanto contestan.
@MainActor @Observable
final class CastCenter {
    static let shared = CastCenter()
    private(set) var devices: [CastDevice] = []
    /// iOS no la deja usar la red local.
    private(set) var denied = false
    @ObservationIgnored private var browser: NWBrowser?
    @ObservationIgnored private var known: [String: String] { get { UserDefaults.standard.dictionary(forKey: "TVs") as? [String: String] ?? [:] } set { UserDefaults.standard.set(newValue, forKey: "TVs") } }

    func start() {
        guard browser == nil else { return }
        devices = known.map { CastDevice(id: $0.key, name: $0.value) }.sorted { $0.name < $1.name }
        let b = NWBrowser(for: .bonjourWithTXTRecord(type: "_googlecast._tcp", domain: nil), using: .tcp)
        b.browseResultsChangedHandler = { [weak self] all, _ in
            let l: [CastDevice] = all.compactMap { r in
                guard case .service(let id, _, _, _) = r.endpoint, case .bonjour(let t) = r.metadata else { return nil }
                if let c = t["ca"].flatMap({ Int($0) }), c & 1 == 0 { return nil } // bocinas
                return CastDevice(id: id, name: t["fn"] ?? id)
            }
            Task { @MainActor in self?.found(l) }
        }
        b.stateUpdateHandler = { [weak self] s in
            var no = false; if case .waiting = s { no = true }
            Task { @MainActor in self?.denied = no }
        }
        b.start(queue: .main); browser = b
    }
    func stop() { browser?.cancel(); browser = nil }
    /// Ya no contestó: que no salga en la lista hasta que vuelva a aparecer.
    func forget(_ d: CastDevice) { known[d.id] = nil; devices.removeAll { $0.id == d.id } }

    private func found(_ l: [CastDevice]) {
        guard !l.isEmpty else { return }
        var k = known; for d in l { k = k.filter { $0.value != d.name }; k[d.id] = d.name }
        if k != known { known = k }
        devices = k.map { CastDevice(id: $0.key, name: $0.value) }.sorted { $0.name < $1.name }
    }
}

/// Habla con la TV en el idioma de Chromecast. La TV pone el video; aquí queda el control.
@MainActor
final class CastEngine: Engine {
    struct Media { var url: URL; var type: String; var pieces: Bool }
    let view = PlatformView()
    private let device: CastDevice, options: [Media], title: PlayRequest, start: Double
    private var turn = 0
    private var line: NWConnection?
    private var number = 0
    private var app: String?, session: String?, media: Int?
    private var state = "", reason = "", sent = false
    private var at = 0.0, since = Date(), long = 0.0, speed = 1.0, wantsPlay = true, moved = Date()
    private var lines: [[String: Any]] = [], active: [Int] = []
    private var trouble: String?
    private var timer: Task<Void, Never>?
    private let began = Date()
    private var heard = Date()
    var onFloat: ((Bool, Bool) -> Void)?

    init(_ d: CastDevice, _ o: [Media], title: PlayRequest, start: Double) {
        device = d; options = o; self.title = title; self.start = start; at = start
        Silence.shared.on(true)
        let tls = NWProtocolTLS.Options()
        // Los Chromecast se identifican con un certificado hecho por ellos mismos, dentro de la casa
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, _, ok in ok(true) }, .main)
        let c = NWConnection(to: d.endpoint, using: NWParameters(tls: tls))
        line = c
        c.stateUpdateHandler = { [weak self] s in
            MainActor.assumeIsolated {
                guard let self else { return }
                switch s {
                case .ready: self.heard = Date(); self.hello()
                case .failed: self.lost()
                default: break
                }
            }
        }
        c.start(queue: .main); read()
        timer = Task { [weak self] in
            var n = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1)); n += 1
                guard let self, !Task.isCancelled else { return }
                self.pulse(n)
            }
        }
    }

    private func lost() { if trouble == nil { trouble = app == nil ? "No encontré la TV. Revisa que esté prendida y en el mismo Wi-Fi." : "Se perdió la conexión con la TV"; if app == nil { CastCenter.shared.forget(device) } } }

    private func pulse(_ n: Int) {
        guard trouble == nil else { return }
        if app == nil, Date().timeIntervalSince(began) > 12 { lost(); return }
        guard line?.state == .ready else { return }
        if n % 5 == 0 { say("tp.heartbeat", ["type": "PING"], to: "receiver-0", counted: false) }
        if media != nil, n % 2 == 0 { tell("GET_STATUS") }
        if Date().timeIntervalSince(heard) > 25 { lost() }
    }

    // El paquete: quién habla, a quién, de qué y el mensaje
    private func say(_ space: String, _ body: [String: Any], to: String, counted: Bool = true) {
        var o = body; if counted { number += 1; o["requestId"] = number }
        guard let c = line, let j = try? JSONSerialization.data(withJSONObject: o) else { return }
        var b = Data([0x08, 0x00])
        func put(_ field: UInt8, _ d: Data) { b.append(field << 3 | 2); var n = d.count; while n > 127 { b.append(UInt8(n & 127 | 128)); n >>= 7 }; b.append(UInt8(n)); b.append(d) }
        put(2, Data("sender-luneta".utf8)); put(3, Data(to.utf8)); put(4, Data("urn:x-cast:com.google.cast.\(space)".utf8)); b.append(contentsOf: [0x28, 0x00]); put(6, j)
        var size = UInt32(b.count).bigEndian
        c.send(content: Data(bytes: &size, count: 4) + b, completion: .contentProcessed { _ in })
    }
    private func tell(_ type: String, _ more: [String: Any] = [:]) {
        guard let app, let media else { return }
        say("media", more.merging(["type": type, "mediaSessionId": media]) { a, _ in a }, to: app)
    }
    private func hello() {
        say("tp.connection", ["type": "CONNECT"], to: "receiver-0", counted: false)
        say("receiver", ["type": "LAUNCH", "appId": "CC1AD845"], to: "receiver-0")
    }

    private func read() {
        line?.receive(minimumIncompleteLength: 4, maximumLength: 4) { [weak self] d, _, _, e in
            MainActor.assumeIsolated {
                guard let self else { return }
                guard let d, d.count == 4, e == nil else { self.lost(); return }
                let n = d.reduce(0) { $0 << 8 | Int($1) }
                guard n > 0, n < 1_000_000 else { self.lost(); return }
                self.line?.receive(minimumIncompleteLength: n, maximumLength: n) { [weak self] d, _, _, e in
                    MainActor.assumeIsolated {
                        guard let self else { return }
                        guard let d, d.count == n, e == nil else { self.lost(); return }
                        self.heard = Date(); self.open([UInt8](d)); self.read()
                    }
                }
            }
        }
    }
    private func open(_ b: [UInt8]) {
        var i = 0, from = "", body: [UInt8] = []
        func number() -> Int { var v = 0, s = 0; while i < b.count { let x = Int(b[i]); i += 1; v |= (x & 127) << s; s += 7; if x < 128 || s > 56 { break } }; return v }
        while i < b.count {
            let k = number()
            if k & 7 == 0 { _ = number(); continue }
            guard k & 7 == 2 else { return }
            let n = number(); guard n >= 0, i + n <= b.count else { return }
            if k >> 3 == 2 { from = String(decoding: b[i..<(i + n)], as: UTF8.self) } else if k >> 3 == 6 { body = Array(b[i..<(i + n)]) }
            i += n
        }
        guard let o = (try? JSONSerialization.jsonObject(with: Data(body))) as? [String: Any], let type = o["type"] as? String else { return }
        switch type {
        case "PING": say("tp.heartbeat", ["type": "PONG"], to: from, counted: false)
        case "RECEIVER_STATUS":
            let l = (o["status"] as? [String: Any])?["applications"] as? [[String: Any]] ?? []
            if let a = l.first(where: { $0["appId"] as? String == "CC1AD845" }), let t = a["transportId"] as? String {
                if app == nil { app = t; session = a["sessionId"] as? String; say("tp.connection", ["type": "CONNECT"], to: t, counted: false); load() }
            } else if app != nil, trouble == nil { trouble = "La TV cerró el video" }
        case "LAUNCH_ERROR": trouble = "La TV no quiso abrir el video. Intenta de nuevo."
        case "MEDIA_STATUS": for s in o["status"] as? [[String: Any]] ?? [] { status(s) }
        case "LOAD_FAILED", "LOAD_CANCELLED": if type == "LOAD_FAILED" { failed() }
        case "CLOSE": if from == app { lost() }
        default: break
        }
    }

    private func load() {
        guard let app, options.indices.contains(turn) else { return }
        let m = options[turn], t = title.title
        var data: [String: Any] = ["metadataType": 0, "title": title.episode?.name ?? t.name]
        if let e = title.episode { data["subtitle"] = "\(t.name), \(e.code)" }
        if let p = ImageSize.resize(t.background ?? t.poster, to: "w1280") { data["images"] = [["url": p.absoluteString]] }
        var info: [String: Any] = ["contentId": m.url.absoluteString, "contentUrl": m.url.absoluteString, "contentType": m.type, "streamType": "BUFFERED", "metadata": data]
        if m.pieces { info["hlsSegmentFormat"] = "fmp4"; info["hlsVideoSegmentFormat"] = "fmp4" }
        state = ""; reason = ""; media = nil; moved = Date()
        say("media", ["type": "LOAD", "autoplay": true, "currentTime": max(at, start), "media": info], to: app)
    }
    /// Si no quiso de una forma, se intenta de la otra.
    private func failed() { if position > start + 5 { trouble = "Se cortó el video en la TV" } else if turn + 1 < options.count { turn += 1; load() } else { trouble = "La TV no pudo abrir esta versión. Prueba con otra." } }

    private func status(_ s: [String: Any]) {
        if let id = s["mediaSessionId"] as? Int { media = id }
        if let t = s["currentTime"] as? Double { if abs(t - position) > 0.05 { moved = Date() }; if t > 0 || state == "PLAYING" { at = t; since = Date() } }
        if let r = s["playbackRate"] as? Double, r > 0 { speed = r }
        if let i = s["media"] as? [String: Any] { if let d = i["duration"] as? Double, d > 0 { long = d }; if let t = i["tracks"] as? [[String: Any]] { lines = t } }
        if let a = s["activeTrackIds"] as? [Int] { active = a }
        guard let p = s["playerState"] as? String else { return }
        let was = state; state = p; reason = s["idleReason"] as? String ?? ""
        if p == "PLAYING" { sent = true }
        if p == "PLAYING" || p == "PAUSED", was != p { wantsPlay = p == "PLAYING" }
        if p == "IDLE", reason == "ERROR" { failed() }
    }

    var position: Double { sent || at > start ? at + (state == "PLAYING" ? min(10, Date().timeIntervalSince(since)) * speed : 0) : 0 }
    var duration: Double { long }
    var isPlaying: Bool { wantsPlay }
    var isWaiting: Bool { wantsPlay && state != "PLAYING" }
    var hasEnded: Bool { state == "IDLE" && reason == "FINISHED" }
    var failure: String? { trouble }
    var airPlay: Bool { false }
    var applePlayer: AVPlayer? { nil }
    func setVolume(_ v: Double) {}
    private func kind(_ k: String) -> [[String: Any]] { lines.filter { $0["type"] as? String == k } }
    private func raw(_ k: String) -> [Pick.Raw] { kind(k).compactMap { t in (t["trackId"] as? Int).map { Pick.Raw(id: $0, name: t["name"] as? String ?? "", code: t["language"] as? String) } } }
    var audio: [Pick.Raw] { raw("AUDIO") }
    var audioID: Int? { let l = audio.map(\.id); return l.first(where: active.contains) ?? l.first }
    var subtitles: [Pick.Raw] { raw("TEXT").filter { $0.name != Bridge.mark } }
    var subtitleID: Int? { subtitles.map(\.id).first(where: active.contains) }
    var canDelayAudio: Bool { true }
    var canFloat: Bool { false }

    func play() { wantsPlay = true; tell("PLAY") }
    func pause() { at = position; since = Date(); wantsPlay = false; tell("PAUSE") }
    func seek(_ s: Double) { at = s; since = Date(); state = "BUFFERING"; tell("SEEK", ["currentTime": s, "resumeState": wantsPlay ? "PLAYBACK_START" : "PLAYBACK_PAUSE"]) }
    private func use(_ audio: Int?, _ text: Int?) { active = [audio, text].compactMap { $0 }; tell("EDIT_TRACKS_INFO", ["activeTrackIds": active]) }
    func setAudio(_ id: Int) { use(id, kind("TEXT").compactMap { $0["trackId"] as? Int }.first(where: active.contains)) }
    func setSubtitle(_ id: Int?) { use(audioID, id) }
    func showOnline() { if let t = raw("TEXT").first(where: { $0.name == Bridge.mark }) { use(audioID, t.id) } }
    func setRate(_ r: Float) { speed = Double(r); tell("SET_PLAYBACK_RATE", ["playbackRate": Double(r)]) }
    func setAudioDelay(_ seconds: Double) {}
    func fill(_ on: Bool) {}
    func float(_ on: Bool) {}
    func attach(subtitles url: URL) {}
    func stop() {
        timer?.cancel(); onFloat = nil; Silence.shared.on(false)
        if let session { say("receiver", ["type": "STOP", "sessionId": session], to: "receiver-0") }
        let c = line; line = nil; c?.stateUpdateHandler = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { c?.cancel() }
    }
}

/// Un audio en silencio mientras la TV tiene el video: sin algo sonando, iOS duerme la app al bloquear el teléfono y la TV se queda sin película.
@MainActor
final class Silence {
    static let shared = Silence()
    private var player: AVAudioPlayer?
    private var count = 0
    func on(_ yes: Bool) {
        #if os(iOS)
        count = max(0, count + (yes ? 1 : -1))
        guard count > 0 else { player?.stop(); player = nil; return }
        guard player == nil else { return }
        let n = 16000; var w = Data("RIFF".utf8)
        func u32(_ v: Int) { var x = UInt32(v).littleEndian; w.append(Data(bytes: &x, count: 4)) }
        func u16(_ v: Int) { var x = UInt16(v).littleEndian; w.append(Data(bytes: &x, count: 2)) }
        u32(36 + n); w.append(Data("WAVEfmt ".utf8)); u32(16); u16(1); u16(1); u32(8000); u32(16000); u16(2); u16(16); w.append(Data("data".utf8)); u32(n); w.append(Data(count: n))
        try? AVAudioSession.sharedInstance().setActive(true)
        player = try? AVAudioPlayer(data: w); player?.numberOfLoops = -1; player?.volume = 0.01; player?.play()
        #endif
    }
}

// MARK: AirPlay

/// Avisa cuando escoges una TV en la lista de AirPlay, o cuando regresas el video al aparato.
@MainActor
final class AirRoute {
    private var token: NSObjectProtocol?
    /// El nombre de la TV o bocina de AirPlay que está puesta.
    static var name: String? {
        #if os(iOS)
        AVAudioSession.sharedInstance().currentRoute.outputs.first { $0.portType == .airPlay }?.portName
        #else
        nil
        #endif
    }
    func watch(_ f: @escaping @MainActor () -> Void) {
        #if os(iOS)
        token = NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { _ in MainActor.assumeIsolated { f() } }
        #endif
    }
    func stop() { if let token { NotificationCenter.default.removeObserver(token) }; token = nil }
}
