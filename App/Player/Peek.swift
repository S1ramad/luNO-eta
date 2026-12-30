import SwiftUI
import VLCKit
import Network
import CryptoKit
import ImageIO
import UniformTypeIdentifiers
import AVFoundation
import VideoToolbox
import CoreImage
import LunetaCore

/// Los cuadros de la vista previa. Con el índice de la película se baja solo la imagen de ese minuto, así que sale casi al momento.
/// Mientras ves la película se van juntando otros salteados y se guardan. Los archivos sin índice se abren con VLC, que tarda más.
@MainActor @Observable
final class Peek {
    let link: URL
    @ObservationIgnored private let film: Task<MKVFile, Error>?
    /// Para los MP4.
    @ObservationIgnored private var apple: AVAssetImageGenerator?
    /// El archivo no trae índice: toca con VLC.
    @ObservationIgnored private var slow = false
    /// Cambia cuando llega un cuadro nuevo.
    private(set) var count = 0
    @ObservationIgnored private let step: Int
    @ObservationIgnored private let slots: Int
    @ObservationIgnored private var frames: [Int: Data] = [:]
    @ObservationIgnored private var failed: [Int: Int] = [:]
    @ObservationIgnored private var order: [Int] = []
    @ObservationIgnored private let folder: URL
    /// El link ya sin vueltas: así no se le pide al addon resolverlo cada vez.
    @ObservationIgnored private var direct: Task<URL, Never>?
    /// Donde está el cursor, y desde cuándo.
    @ObservationIgnored private var wanted: (slot: Int, since: Date)?
    @ObservationIgnored private var loops: [Task<Void, Never>] = []
    @ObservationIgnored private var taking: [Int: Shot] = [:]
    /// Abrir el archivo es lo que más tarda, así que se sacan varios a la vez, cada uno con su propio motor.
    private static let engines: [VLCLibrary] = (0..<(Here.isBig ? 4 : 3)).map { _ in VLCLibrary(options: ["--no-audio", "--no-spu"]) }
    @ObservationIgnored private var misses = 0
    @ObservationIgnored private let busy: () -> Bool
    @ObservationIgnored private var decoded: (slot: Int, image: CGImage)?
    @ObservationIgnored private let net = NWPathMonitor()

    /// busy: la película está cargando; entonces no se le quita internet.
    init(link: URL, film: Task<MKVFile, Error>?, key: String, duration: Double, near: Double, busy: @escaping () -> Bool) {
        self.link = link; self.busy = busy; self.film = film
        if film == nil {
            let g = AVAssetImageGenerator(asset: AVURLAsset(url: link)); g.maximumSize = CGSize(width: 512, height: 512); g.appliesPreferredTrackTransform = true
            let loose = CMTime(seconds: 6, preferredTimescale: 600); g.requestedTimeToleranceBefore = loose; g.requestedTimeToleranceAfter = loose; apple = g
        }
        step = 10
        slots = max(1, Int(duration) / step)
        let name = SHA256.hash(data: Data("3|\(key)|\(Int(duration))|\(step)".utf8)).prefix(12).map { String(format: "%02x", $0) }.joined()
        let all = URL.cachesDirectory.appending(path: "vistas")
        folder = all.appending(path: name)
        Self.tidy(all, keep: name)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for f in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            if let i = Int(f.deletingPathExtension().lastPathComponent), let d = try? Data(contentsOf: f) { frames[i] = d }
        }
        count = frames.count
        // De lo grueso a lo fino; en cada vuelta, primero lo que está cerca de donde vas
        let here = Int(near) / step
        var seen = Set<Int>()
        for gap in [32, 16, 8, 4] {
            order += stride(from: 0, to: slots, by: gap).filter { seen.insert($0).inserted }.sorted { abs($0 - here) < abs($1 - here) }
        }
        net.start(queue: .global(qos: .utility))
        loops = Self.engines.map { e in
            Task { [weak self] in
                while !Task.isCancelled {
                    guard let more = await self?.next(with: e) else { return }
                    if !more { try? await Task.sleep(for: .milliseconds(40)) }
                }
            }
        }
    }

    /// Conserva los cuadros de las últimas 15 películas.
    private static func tidy(_ all: URL, keep: String) {
        let l = (try? FileManager.default.contentsOfDirectory(at: all, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        let old = l.filter { $0.lastPathComponent != keep }.sorted { date($0) > date($1) }.dropFirst(14)
        for f in old { try? FileManager.default.removeItem(at: f) }
    }
    private static func date(_ u: URL) -> Date { (try? u.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast }

    private func slot(_ t: Double) -> Int { min(slots - 1, max(0, Int((t / Double(step)).rounded()))) }

    func want(_ t: Double) { let s = slot(t); if s != wanted?.slot { wanted = (s, Date()) } }
    func rest() { wanted = nil }

    /// El cuadro más cercano que ya se tenga, y si de verdad es de ese momento. Uno de muy lejos no se enseña: confunde más de lo que ayuda.
    func image(at t: Double) -> (image: CGImage, exact: Bool)? {
        let s = slot(t)
        guard let best = frames.keys.min(by: { abs($0 - s) < abs($1 - s) }), abs(best - s) <= 6, let d = frames[best] else { return nil }
        if decoded?.slot != best {
            guard let src = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
            decoded = (best, i)
        }
        return decoded.map { ($0.image, abs(best - s) <= 1) }
    }

    private func good(_ s: Int) -> Bool { (0..<slots).contains(s) && frames[s] == nil && taking[s] == nil && failed[s, default: 0] < 2 }

    /// Saca un cuadro: el que pide el cursor o, si no hay prisa, el siguiente de la lista. false si no había nada que hacer.
    private func next(with engine: VLCLibrary) async -> Bool {
        var pick: Int?
        // Primero el que se está viendo, aunque el dedo no se detenga; ya quieto, también sus vecinos
        if let w = wanted, !slow || Date().timeIntervalSince(w.since) > 0.12 { pick = (Date().timeIntervalSince(w.since) > 0.25 ? [0, 1, -1, 2, -2] : [0]).map { w.slot + $0 }.first(where: good) }
        if pick == nil {
            // Con datos del celular o ahorro de datos solo se saca lo que pides
            guard wanted == nil, !net.currentPath.isExpensive, !net.currentPath.isConstrained, !busy() else { return false }
            order.removeAll { frames[$0] != nil || failed[$0, default: 0] >= 2 }
            pick = order.first(where: good)
        }
        guard let s = pick else { return false }
        if misses >= 8 { misses = 0; direct = nil; try? await Task.sleep(for: .seconds(20)); return true }
        let it = Shot(); taking[s] = it
        defer { taking[s] = nil }
        if !slow {
            let r = await quick(Double(s * step))
            if Task.isCancelled { return true }
            if case .image(let d) = r { misses = 0; frames[s] = d; count = frames.count; try? d.write(to: folder.appending(path: "\(s).jpg")); return true }
            if case .nothing = r { failed[s, default: 0] += 1; misses += 1; return true }
            slow = true
        }
        let link = link
        if direct == nil { direct = Task { await Self.resolve(link) } }
        let url = await direct?.value ?? link
        var d = await it.take(url, at: Double(s * step), engine: engine)
        // Salió gris: se pide otra vez, un poco después y con calma
        if d == nil, it.broken, !Task.isCancelled { let again = Shot(); taking[s] = again; d = await again.take(url, at: Double(s * step) + 4, engine: engine, calm: true) }
        if Task.isCancelled { return true }
        if let d {
            misses = 0; frames[s] = d; count = frames.count
            try? d.write(to: folder.appending(path: "\(s).jpg"))
        } else { failed[s, default: 0] += 1; misses += 1 }
        return true
    }

    private enum Quick { case image(Data), nothing, noIndex }
    /// Baja nada más el cuadro de ese minuto.
    private func quick(_ t: Double) async -> Quick {
        if let apple {
            guard let i = try? await apple.image(at: CMTime(seconds: t, preferredTimescale: 600)).image else { return .nothing }
            return Still.jpeg(i).map(Quick.image) ?? .nothing
        }
        guard let film else { return .noIndex }
        let m: MKVFile
        do { m = try await film.value } catch { return .noIndex }
        guard let v = m.video, !m.cues.isEmpty, Still.canRead(v) else { return .noIndex }
        guard let f = try? await m.still(near: t) else { return .nothing }
        return await Task.detached(priority: .userInitiated) { Still.draw(v, f.data).flatMap(Still.jpeg) }.value.map(Quick.image) ?? .nothing
    }

    func close() { loops.forEach { $0.cancel() }; taking.values.forEach { $0.cancel() }; direct?.cancel(); net.cancel() }

    private static func resolve(_ u: URL) async -> URL {
        var r = URLRequest(url: u, timeoutInterval: 15); r.setValue("bytes=0-0", forHTTPHeaderField: "Range")
        guard let (bytes, a) = try? await URLSession.shared.bytes(for: r) else { return u }
        bytes.task.cancel()
        return a.url ?? u
    }
}

/// Un cuadro del video, pedido a VLC sin abrir una ventana.
private final class Shot: NSObject, VLCMediaThumbnailerDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var done: CheckedContinuation<Data?, Never>?
    private var maker: VLCMediaThumbnailer?
    private var stopped = false
    private var gray = false
    var broken: Bool { lock.withLock { gray } }
    var cancelled: Bool { lock.withLock { stopped } }

    @MainActor func take(_ url: URL, at t: Double, engine: VLCLibrary, calm: Bool = false) async -> Data? {
        guard !cancelled, let m = VLCMedia(url: url) else { return nil }
        for o in [":no-audio", ":no-spu", ":network-caching=300", ":prefetch-buffer-size=1024", ":avcodec-skiploopfilter=4"] { m.addOption(o) }
        let k = VLCMediaThumbnailer(media: m, delegate: self, andVLCLibrary: engine)
        k.thumbnailWidth = 384; k.thumbnailHeight = 0
        k.snapshotTime = VLCTime(int: Int32(t * 1000))
        k.preciseSeek = calm
        maker = k
        let limit = Task { [weak self] in try? await Task.sleep(for: .seconds(15)); if !Task.isCancelled { self?.finish(nil) } }
        defer { limit.cancel(); k.cancel(); maker = nil }
        return await withCheckedContinuation { c in
            let late = lock.withLock { () -> Bool in if stopped { return true }; done = c; return false }
            if late { c.resume(returning: nil) } else { k.fetchThumbnail() }
        }
    }

    func cancel() { lock.withLock { stopped = true }; finish(nil) }

    private func finish(_ d: Data?) {
        let c = lock.withLock { () -> CheckedContinuation<Data?, Never>? in defer { done = nil }; return done }
        c?.resume(returning: d)
    }

    /// Un cuadro sin terminar de decodificar sale de un gris parejo. Se mira el centro, sin las franjas negras.
    private static func isGray(_ i: CGImage) -> Bool {
        let n = 24, w = CGFloat(i.width), h = CGFloat(i.height)
        guard let mid = i.cropping(to: CGRect(x: w * 0.2, y: h * 0.3, width: w * 0.6, height: h * 0.4)) else { return false }
        var px = [UInt8](repeating: 0, count: n * n * 4)
        let drawn = px.withUnsafeMutableBytes { b -> Bool in
            guard let c = CGContext(data: b.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            c.draw(mid, in: CGRect(x: 0, y: 0, width: n, height: n)); return true
        }
        guard drawn else { return false }
        var sum = 0.0, squares = 0.0, color = 0.0
        for k in 0..<(n * n) {
            let r = Double(px[k * 4]), g = Double(px[k * 4 + 1]), b = Double(px[k * 4 + 2]), l = (r + g + b) / 3
            sum += l; squares += l * l; color += max(r, g, b) - min(r, g, b)
        }
        let count = Double(n * n), mean = sum / count, spread = (squares / count - mean * mean).squareRoot()
        return mean > 85 && mean < 185 && spread < 14 && color / count < 7
    }

    func mediaThumbnailerDidTimeOut(_ mediaThumbnailer: VLCMediaThumbnailer) { finish(nil) }
    func mediaThumbnailer(_ mediaThumbnailer: VLCMediaThumbnailer, didFinishThumbnail thumbnail: CGImage) {
        if Self.isGray(thumbnail) { lock.withLock { gray = true }; finish(nil); return }
        finish(Still.jpeg(thumbnail))
    }
}

/// Convierte un cuadro completo del archivo en imagen, con el chip de video del aparato.
enum Still {
    private static let paint = CIContext(options: [.cacheIntermediates: false])

    private static func kind(_ t: MKVTrack) -> (CMVideoCodecType, String)? {
        switch t.codec {
        case "V_MPEG4/ISO/AVC": (kCMVideoCodecType_H264, "avcC")
        case "V_MPEGH/ISO/HEVC": (kCMVideoCodecType_HEVC, "hvcC")
        case "V_AV1" where VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1): (kCMVideoCodecType_AV1, "av1C")
        default: nil
        }
    }
    static func canRead(_ t: MKVTrack) -> Bool { kind(t) != nil && !t.setup.isEmpty }

    static func draw(_ t: MKVTrack, _ data: [UInt8]) -> CGImage? {
        guard let (codec, atom) = kind(t), !data.isEmpty else { return nil }
        var format: CMVideoFormatDescription?
        let more = [kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms: [atom: Data(t.setup)]] as CFDictionary
        guard CMVideoFormatDescriptionCreate(allocator: nil, codecType: codec, width: Int32(t.width), height: Int32(t.height), extensions: more, formatDescriptionOut: &format) == noErr, let format else { return nil }
        var block: CMBlockBuffer?, sample: CMSampleBuffer?, size = data.count
        guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: size, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: size, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block) == noErr, let block,
              data.withUnsafeBytes({ CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: size) }) == noErr,
              CMSampleBufferCreateReady(allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 0, sampleTimingArray: nil, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sample) == noErr, let sample else { return nil }
        var session: VTDecompressionSession?
        guard VTDecompressionSessionCreate(allocator: nil, formatDescription: format, decoderSpecification: nil, imageBufferAttributes: nil, outputCallback: nil, decompressionSessionOut: &session) == noErr, let session else { return nil }
        defer { VTDecompressionSessionInvalidate(session) }
        var out: CVImageBuffer?
        guard VTDecompressionSessionDecodeFrame(session, sampleBuffer: sample, flags: [], infoFlagsOut: nil, outputHandler: { _, _, b, _, _ in out = b }) == noErr else { return nil }
        VTDecompressionSessionWaitForAsynchronousFrames(session)
        guard let out else { return nil }
        // Los colores de HDR se pasan a los de una pantalla normal
        let i = CIImage(cvImageBuffer: out, options: [.toneMapHDRtoSDR: true]), k = min(1, 512 / max(1, i.extent.width))
        let small = i.transformed(by: CGAffineTransform(scaleX: k, y: k))
        return paint.createCGImage(small, from: small.extent.integral, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    }
    static func jpeg(_ i: CGImage) -> Data? {
        let out = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, i, [kCGImageDestinationLossyCompressionQuality: 0.72] as CFDictionary)
        return CGImageDestinationFinalize(to) ? out as Data : nil
    }
}

/// El cuadrito con la imagen y el minuto.
struct PeekCard: View {
    var peek: Peek
    /// Mientras llega el cuadro.
    var back: URL?
    var time: Double
    static let width: CGFloat = Here.isBig ? 256 : 176
    static let height = width * 9 / 16
    var body: some View {
        let _ = peek.count // se vuelve a dibujar cuando llega un cuadro
        let now = peek.image(at: time)
        ZStack {
            Color.black
            if let now { Image(decorative: now.image, scale: 1).resizable().scaledToFit() }
            else { RemoteImage(url: back).frame(width: Self.width, height: Self.height).clipped().blur(radius: 14).opacity(0.5); ProgressView().controlSize(.small) }
        }
        .frame(width: Self.width, height: Self.height)
        .overlay(alignment: .bottom) {
            Text(Pick.clock(time)).font(.system(size: 13, weight: .bold).monospacedDigit()).padding(.horizontal, 8).padding(.vertical, 3).background(.black.opacity(0.65), in: .capsule).padding(.bottom, 6)
        }
        .clipShape(.rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).stroke(.white.opacity(0.35), lineWidth: 1) }
        .shadow(color: .black.opacity(0.6), radius: 12, y: 4)
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}
