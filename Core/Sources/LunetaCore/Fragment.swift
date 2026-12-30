import Foundation

// Escribe los pedazos en el formato de Apple (MP4 en fragmentos). El video y el audio pasan tal cual, sin perder calidad.

struct Bytes {
    var b: [UInt8] = []
    mutating func u8(_ v: Int) { b.append(UInt8(truncatingIfNeeded: v)) }
    mutating func u16(_ v: Int) { u8(v >> 8); u8(v) }
    mutating func u32(_ v: Int) { u16(v >> 16); u16(v) }
    mutating func u64(_ v: Int64) { u32(Int(truncatingIfNeeded: v >> 32) & 0xFFFFFFFF); u32(Int(truncatingIfNeeded: v & 0xFFFFFFFF)) }
    mutating func text(_ s: String) { b += Array(s.utf8) }
    mutating func zeros(_ n: Int) { b += [UInt8](repeating: 0, count: n) }
    mutating func box(_ name: String, _ f: (inout Bytes) -> Void) {
        let at = b.count; u32(0); text(name); f(&self)
        let n = b.count - at; for k in 0..<4 { b[at + k] = UInt8(truncatingIfNeeded: n >> (24 - 8 * k)) }
    }
    mutating func full(_ name: String, _ version: Int = 0, _ flags: Int = 0, _ f: (inout Bytes) -> Void) { box(name) { $0.u32(version << 24 | flags); f(&$0) } }
}

/// Lee de bit en bit.
struct Bits {
    var b: ArraySlice<UInt8>, at = 0
    init(_ b: ArraySlice<UInt8>) { self.b = b }
    mutating func take(_ n: Int) -> Int {
        var v = 0
        for _ in 0..<n { let k = b.startIndex + at / 8; v = v << 1 | (k < b.endIndex ? Int(b[k]) >> (7 - at % 8) & 1 : 0); at += 1 }
        return v
    }
}

/// Una pista lista para mandarse: cómo se anuncia y cómo se describe.
public struct Stream: Sendable {
    public var track: MKVTrack
    public var codec: String
    var scale: Int
    /// Muestras por cuadro de audio.
    var samples = 0
    var entry: [UInt8]
    public var isVideo: Bool { track.kind == .video }

    init?(video t: MKVTrack) {
        var o = Bytes(), name = "", code = ""
        let s = t.setup
        switch t.codec {
        case "V_MPEG4/ISO/AVC" where s.count > 6:
            name = "avc1"; code = String(format: "avc1.%02X%02X%02X", s[1], s[2], s[3])
        case "V_MPEGH/ISO/HEVC" where s.count > 22:
            let space = ["", "A", "B", "C"][Int(s[1] >> 6)], tier = s[1] & 0x20 != 0 ? "H" : "L"
            var compat: UInt32 = 0; for k in 2..<6 { compat = compat << 8 | UInt32(s[k]) }
            var turned: UInt32 = 0; for k in 0..<32 { turned |= (compat >> UInt32(k) & 1) << UInt32(31 - k) }
            code = "hvc1.\(space)\(s[1] & 0x1F).\(String(turned, radix: 16, uppercase: true)).\(tier)\(s[12])"
            var limits = Array(s[6..<12]); while let l = limits.last, l == 0 { limits.removeLast() }
            for l in limits { code += "." + String(l, radix: 16, uppercase: true) }
            name = "hvc1"
            // Dolby Vision de una sola capa: sin avisarlo, la TV lo pinta morado y verde
            if t.dolby.count >= 4, t.dolby[2] >> 1 == 5 { name = "dvh1"; code = String(format: "dvh1.05.%02d", Int(t.dolby[2] & 1) << 5 | Int(t.dolby[3] >> 3)) }
        case "V_AV1" where s.count >= 4:
            name = "av01"; code = String(format: "av01.%d.%02d%@.%02d", s[1] >> 5, s[1] & 0x1F, s[2] & 0x80 != 0 ? "H" : "M", s[2] & 0x40 != 0 ? 10 : 8)
        default: return nil
        }
        o.box(name) { o in
            o.zeros(6); o.u16(1); o.zeros(16); o.u16(t.width); o.u16(t.height); o.u32(0x480000); o.u32(0x480000); o.u32(0); o.u16(1); o.zeros(32); o.u16(24); o.u16(0xFFFF)
            o.box(name == "avc1" ? "avcC" : name == "av01" ? "av1C" : "hvcC") { $0.b += s }
            if name == "dvh1" { o.box("dvcC") { $0.b += t.dolby } }
            if let c = t.color, c.transfer != 2 || c.primaries != 2 { o.box("colr") { $0.text("nclx"); $0.u16(c.primaries); $0.u16(c.transfer); $0.u16(c.matrix); $0.u8(c.full ? 0x80 : 0) } }
            if t.shownWidth > 0, t.shownHeight > 0, abs(t.shownWidth * t.height - t.shownHeight * t.width) > t.height * 4 { o.box("pasp") { $0.u32(t.shownWidth * t.height); $0.u32(t.shownHeight * t.width) } }
        }
        track = t; codec = code; scale = 90000; entry = o.b
    }

    static let sounds = ["A_AAC", "A_AC3", "A_EAC3"]
    static func canSend(_ t: MKVTrack) -> Bool { sounds.contains { t.codec == $0 || t.codec.hasPrefix($0 + "/") } && !t.squeezed && (!t.codec.hasPrefix("A_AAC") || t.setup.count >= 2) }

    /// first: el primer cuadro; ahí viene escrito cómo está hecho el audio Dolby.
    init?(audio t: MKVTrack, first: [UInt8]) {
        var o = Bytes(), rate = Int(t.rate), channels = t.channels
        func head(_ o: inout Bytes) { o.zeros(6); o.u16(1); o.zeros(8); o.u16(channels); o.u16(16); o.u32(0); o.u32(rate << 16 & 0xFFFFFFFF) }
        if t.codec.hasPrefix("A_AAC") {
            var x = Bits(t.setup[...])
            var kind = x.take(5); if kind == 31 { kind = 32 + x.take(6) }
            let k = x.take(4), table = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
            rate = k == 15 ? x.take(24) : k < table.count ? table[k] : rate
            let c = x.take(4); channels = c == 7 ? 8 : c > 0 ? c : channels
            samples = 1024; codec = "mp4a.40.\(kind)"
            o.box("mp4a") { o in
                head(&o)
                o.full("esds") { o in
                    o.u8(3); o.u8(23 + t.setup.count); o.u16(1); o.u8(0)
                    o.u8(4); o.u8(15 + t.setup.count); o.u8(0x40); o.u8(0x15); o.zeros(3); o.u32(0); o.u32(0)
                    o.u8(5); o.u8(t.setup.count); o.b += t.setup
                    o.u8(6); o.u8(1); o.u8(2)
                }
            }
        } else {
            guard first.count > 8, first[0] == 0x0B, first[1] == 0x77 else { return nil }
            let rates = [48000, 44100, 32000, 24000], wide = [2, 1, 2, 3, 3, 4, 4, 5]
            if first[5] >> 3 <= 10 {
                var x = Bits(first[4...])
                let f = x.take(2), size = x.take(6), id = x.take(5), mode = x.take(3), a = x.take(3)
                if a & 1 != 0, a != 1 { _ = x.take(2) }; if a & 4 != 0 { _ = x.take(2) }; if a == 2 { _ = x.take(2) }
                let low = x.take(1)
                rate = rates[min(f, 2)]; channels = wide[a] + low; samples = 1536; codec = "ac-3"
                o.box("ac-3") { o in head(&o); o.box("dac3") { let v = f << 22 | id << 17 | mode << 14 | a << 11 | low << 10 | (size >> 1) << 5; $0.u8(v >> 16); $0.u16(v) } }
            } else {
                // Un cuadro puede traer un segundo pedazo con los canales de más (7.1)
                var i = 0, bytes = 0, f = 0, id = 16, a = 0, low = 0, extra = 0, place = 0, blocks = 6
                while i + 8 < first.count, first[i] == 0x0B, first[i + 1] == 0x77 {
                    var x = Bits(first[(i + 2)...])
                    let type = x.take(2); _ = x.take(3); let n = (x.take(11) + 1) * 2, f1 = x.take(2), f2 = x.take(2), a1 = x.take(3), l1 = x.take(1), d1 = x.take(5)
                    if type == 1 {
                        extra += 1; _ = x.take(5); if x.take(1) == 1 { _ = x.take(8) }
                        if a1 == 0 { _ = x.take(5); if x.take(1) == 1 { _ = x.take(8) } }
                        if x.take(1) == 1 { let m = x.take(16); for (bit, to) in [(5, 0), (6, 1), (7, 2), (8, 3), (9, 4), (10, 5), (11, 6), (12, 7), (14, 8)] where m >> (15 - bit) & 1 == 1 { place |= 1 << to } }
                    } else if i == 0 { f = f1; a = a1; low = l1; id = d1; blocks = f1 == 3 ? 6 : [1, 2, 3, 6][f2]; rate = f1 == 3 ? [24000, 22050, 16000, 24000][f2] : rates[f1] } else { break }
                    bytes += n; i += n
                }
                samples = 256 * blocks; channels = max(t.channels, wide[a] + low); codec = "ec-3"
                let speed = min(8191, bytes * 8 * rate / samples / 1000)
                o.box("ec-3") { o in head(&o); o.box("dec3") { o in
                    o.u16(speed << 3); let v = f << 22 | id << 17 | a << 9 | low << 8; o.u8(v >> 16); o.u16(v & 0xFF00 | extra << 1 | place >> 8); if extra > 0 { o.u8(place) }
                } }
            }
        }
        track = t; track.channels = channels; scale = rate; entry = o.b
    }

    /// El encabezado de la pista.
    func opening() -> [UInt8] {
        var o = Bytes()
        o.box("ftyp") { $0.text("iso6"); $0.u32(1); $0.text("iso6mp41cmfcdash") }
        o.box("moov") { o in
            o.full("mvhd") { $0.u32(0); $0.u32(0); $0.u32(1000); $0.u32(0); $0.u32(0x10000); $0.u16(0x100); $0.zeros(10); Self.matrix(&$0); $0.zeros(24); $0.u32(2) }
            o.box("trak") { o in
                o.full("tkhd", 0, 7) { $0.u32(0); $0.u32(0); $0.u32(1); $0.u32(0); $0.u32(0); $0.zeros(12); $0.u16(isVideo ? 0 : 0x100); $0.u16(0); Self.matrix(&$0)
                    let w = track.shownHeight > 0 && track.shownWidth > 0 ? track.height * track.shownWidth / max(1, track.shownHeight) : track.width
                    $0.u32(isVideo ? w << 16 : 0); $0.u32(isVideo ? track.height << 16 : 0) }
                o.box("mdia") { o in
                    o.full("mdhd") { $0.u32(0); $0.u32(0); $0.u32(scale); $0.u32(0); $0.u16(0x55C4); $0.u16(0) }
                    o.full("hdlr") { $0.u32(0); $0.text(isVideo ? "vide" : "soun"); $0.zeros(12); $0.text("Luneta"); $0.u8(0) }
                    o.box("minf") { o in
                        if isVideo { o.full("vmhd", 0, 1) { $0.zeros(8) } } else { o.full("smhd") { $0.zeros(4) } }
                        o.box("dinf") { $0.full("dref") { $0.u32(1); $0.full("url ", 0, 1) { _ in } } }
                        o.box("stbl") { o in
                            o.full("stsd") { $0.u32(1); $0.b += entry }
                            o.full("stts") { $0.u32(0) }; o.full("stsc") { $0.u32(0) }; o.full("stsz") { $0.u32(0); $0.u32(0) }; o.full("stco") { $0.u32(0) }
                        }
                    }
                }
            }
            o.box("mvex") { $0.full("trex") { $0.u32(1); $0.u32(1); $0.u32(0); $0.u32(0); $0.u32(0) } }
        }
        return o.b
    }
    private static func matrix(_ o: inout Bytes) { for v in [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000] { o.u32(v) } }

    struct Sample { var at: Range<Int>; var long: Int; var shift = 0; var key = true }

    /// Un pedazo: from es cuándo empieza, en la medida de la pista.
    func piece(_ n: Int, from: Int64, _ l: [Sample], _ b: [UInt8]) -> [UInt8] {
        let strip = track.strip
        var o = Bytes()
        o.b.reserveCapacity(l.reduce(2000 + l.count * 16) { $0 + $1.at.count + strip.count })
        o.box("styp") { $0.text("msdh"); $0.u32(0); $0.text("msdhmsixcmfs") }
        let moof = o.b.count; var fix = 0
        o.box("moof") { o in
            o.full("mfhd") { $0.u32(n + 1) }
            o.box("traf") { o in
                o.full("tfhd", 0, 0x020000) { $0.u32(1) }
                o.full("tfdt", 1) { $0.u64(from) }
                o.full("trun", 1, isVideo ? 0xF01 : 0x301) { o in
                    o.u32(l.count); fix = o.b.count; o.u32(0)
                    for s in l { o.u32(s.long); o.u32(s.at.count + strip.count); if isVideo { o.u32(s.key ? 0x02000000 : 0x01010000); o.u32(s.shift) } }
                }
            }
        }
        let off = o.b.count - moof + 8; for k in 0..<4 { o.b[fix + k] = UInt8(truncatingIfNeeded: off >> (24 - 8 * k)) }
        o.box("mdat") { o in for s in l { o.b += strip; o.b += b[s.at] } }
        return o.b
    }
}
