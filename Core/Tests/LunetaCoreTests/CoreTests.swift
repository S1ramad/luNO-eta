import XCTest
@testable import LunetaCore

final class CoreTests: XCTestCase {
    /// El archivo que se estaba viendo viaja dentro del título; los renglones viejos no lo traen.
    func testMismoArchivo() throws {
        let t = try JSONDecoder().decode(Title.self, from: Data(#"{"id":"tt1","type":"movie","name":"Prueba"}"#.utf8)), p = Progress(videoID: "tt1", title: t, episode: nil, position: 900, duration: 3000, file: "Prueba.2160p.Latino.mkv")
        let row = Cloud.ProgressRow(p, UUID()), o = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(row)) as? [String: Any]), title = try XCTUnwrap(o["title"] as? [String: Any])
        XCTAssertEqual(title["file"] as? String, "Prueba.2160p.Latino.mkv"); XCTAssertEqual(title["name"] as? String, "Prueba")
        XCTAssertEqual(try JSONDecoder().decode(Cloud.ProgressRow.self, from: JSONEncoder().encode(row)).progress?.file, p.file)
        XCTAssertNil(try JSONDecoder().decode(Cloud.ProgressRow.self, from: JSONEncoder().encode(Cloud.ProgressRow(Progress(videoID: "tt1", title: t, episode: nil, position: 1, duration: 2), UUID()))).progress?.file)
        XCTAssertEqual(try JSONDecoder().decode(Progress.self, from: JSONEncoder().encode(p)).file, p.file)
        func v(_ n: String, _ f: String, _ d: Bool = false) throws -> Version { try JSONDecoder().decode(Version.self, from: Data(#"{"name":"\#(n)","url":"https://a/\#(f)","dudoso":\#(d),"behaviorHints":{"filename":"\#(f)","videoSize":5}}"#.utf8)) }
        let old = try [v("4K Inglés", "a"), v("1080p Latino", "b", true)], new = try [v("720p Latino", "c"), v("4K Inglés", "a")]
        XCTAssertEqual(Version.merge(old, new).map(\.key), ["c", "b", "a"]); XCTAssertEqual(Pick.best(old)?.key, "a")
    }
    func testLinks() throws {
        for l in ["https://x.vercel.app/abc/manifest.json", " stremio://x.vercel.app/abc/manifest.json\n", "x.vercel.app/abc", "https://x.vercel.app/abc/configure", "https://x.vercel.app/abc/"] {
            XCTAssertEqual(try Addon(link: l).base, "https://x.vercel.app/abc", l)
        }
        XCTAssertThrowsError(try Addon(link: "hola"))
        XCTAssertThrowsError(try Addon(link: ""))
    }

    func testVersions() throws {
        let j = #"[{"name":"4K Latino","url":"https://a.b/x","behaviorHints":{"filename":"Peli.2160p.mkv","videoSize":14200000000}},{"name":"1080p Inglés","url":"https://a.b/v.mp4","behaviorHints":{}},{"name":"x","infoHash":"1"}]"#
        let v = try JSONDecoder().decode([Version].self, from: Data(j.utf8))
        XCTAssertEqual(v[0].sizeText, "14.2 GB"); XCTAssertFalse(v[0].isAppleFriendly); XCTAssertTrue(v[1].isAppleFriendly)
        XCTAssertNil(v[2].link); XCTAssertEqual(Pick.best(v)?.name, "4K Latino")
        func pick(_ n: [String], _ a: Pick.Audio = .latino) -> String? {
            let j = "[" + n.map { "{\"name\":\"\($0)\",\"url\":\"https://a.b/\($0.count)\"}" }.joined(separator: ",") + "]"
            return (try? JSONDecoder().decode([Version].self, from: Data(j.utf8))).flatMap { Pick.best($0, prefer: a)?.name }
        }
        XCTAssertEqual(pick(["4K Inglés", "1080p Latino", "4K Latino"]), "4K Latino"); XCTAssertEqual(pick(["4K Inglés", "1080p Latino"]), "1080p Latino")
        XCTAssertEqual(pick(["4K Varios", "1080p Inglés", "4K Inglés"]), "4K Inglés"); XCTAssertEqual(pick(["4K Varios", "1080p Inglés"]), "1080p Inglés")
        XCTAssertEqual(pick(["4K Latino", "1080p Inglés"], .english), "1080p Inglés")
    }

    func testAudio() {
        XCTAssertEqual(Pick.spanishAudio(["English", "Español (España) - [Spanish]", "Español (Latinoamérica) - [Spanish]"]), 2)
        XCTAssertEqual(Pick.spanishAudio(["English 5.1 - [English]", "Pista 2 - [Spanish]"]), 1)
        XCTAssertEqual(Pick.spanishAudio(["Castellano", "Track - [Spanish]"]), 1)
        XCTAssertNil(Pick.spanishAudio(["English", "Japanese"]))
        func raw(_ l: [(String, String?)]) -> [Pick.Raw] { l.enumerated().map { .init(id: $0.offset, name: $0.element.0, code: $0.element.1) } }
        func tidy(_ l: [(String, String?)], _ keep: String? = nil) -> [String] { Pick.tidy(raw(l), keep: keep).map { "\($0.id) \($0.name)" } }
        XCTAssertEqual(tidy([("www.ejemplo.com - [Spanish; Castilian]", "spa"), ("www.ejemplo.com - [English]", "eng"), ("X - [German]", "ger")]), ["0 Español", "1 Inglés"])
        let many: [(String, String?)] = [("Deutsch", "de"), ("Castellano", "es"), ("Latino", "es-419"), ("English 5.1", "en-US"), ("English 2.0", "eng"), ("Commentary", "eng"), ("Japanese", "jpn")]
        XCTAssertEqual(tidy(many), ["1 Español de España", "2 Español latino", "3 Inglés", "4 Inglés 2", "5 Inglés (comentarios)"])
        XCTAssertEqual(Pick.audio(raw(many), prefer: .latino, original: "ja"), 2); XCTAssertEqual(Pick.audio(raw(many), prefer: .english, original: "ja"), 3); XCTAssertEqual(Pick.audio(raw(many), prefer: .original, original: "ja"), 6)
        XCTAssertEqual(Pick.audio(raw([("Español (España)", "spa"), ("Pista - [Spanish]", nil), ("English", "eng")]), prefer: .latino, original: "en"), 1)
        XCTAssertEqual(Pick.audio(raw([("Русский", "rus"), ("Commentary", "eng"), ("Original", "eng")]), prefer: .latino, original: "en"), 2); XCTAssertNil(Pick.audio(raw([("", nil)]), prefer: .latino, original: nil))
        XCTAssertEqual(tidy([("日本語", "jpn"), ("Latino - [Spanish; Castilian]", nil), ("Français", "fra")], "ja"), ["0 Japonés", "1 Español"])
        XCTAssertEqual(tidy([("Français", "fra"), ("Doblaje - [Spanish]", nil), ("", "ita")], "fr"), ["0 Francés", "1 Español"])
        XCTAssertEqual(tidy([("Track 1", nil), ("Track 2", "und")]), ["0 Pista 1", "1 Pista 2"]); XCTAssertEqual(tidy([("", nil)]), ["0 Única pista"])
        XCTAssertEqual(Pick.tidy(raw([("Русский", "rus"), ("Subtitle", nil)]), strict: true).map(\.name), ["Única pista"]); XCTAssertEqual(Pick.tidy(raw([("Русский", "rus")]), strict: true).count, 0)
        XCTAssertEqual(tidy([("Forced", "spa"), ("Full", "spa"), ("SDH", "eng"), ("Русский", "rus")]), ["0 Español (forzados)", "1 Español", "2 Inglés (para sordos)"])
        XCTAssertEqual(Pick.spanishAudio(["Inglés", "Español"]), 1); XCTAssertEqual(Pick.spanishAudio(["Inglés", "Español de España", "Español latino"]), 2)
    }

    func testLibrary() {
        var l = Library(); let a = Title(id: "tt1", kind: .movie, name: "A"), b = Title(id: "tt2", kind: .series, name: "B")
        l.toggleLike(a); l.toggleLike(b); XCTAssertEqual(l.liked.map(\.id), ["tt2", "tt1"])
        l.toggleLike(a); XCTAssertFalse(l.isLiked("tt1")); l.restoreLike(a); XCTAssertEqual(l.liked.map(\.id), ["tt2", "tt1"])
        l.save(.init(videoID: "tt2:1:1", title: b, episode: nil, position: 2880, duration: 2900, updated: Date(timeIntervalSince1970: 1)))
        l.save(.init(videoID: "tt2:1:2", title: b, episode: nil, position: 600, duration: 3000, updated: Date(timeIntervalSince1970: 2)))
        l.save(.init(videoID: "tt1", title: a, episode: nil, position: 30, duration: 6000))
        XCTAssertEqual(l.continueWatching.map(\.videoID), ["tt2:1:2"]); XCTAssertEqual(l.continueWatching[0].caption, "Quedan 40 min")
        let round = try! JSONDecoder().decode(Library.self, from: JSONEncoder().encode(l)); XCTAssertEqual(round.liked, l.liked)
        XCTAssertEqual(Pick.clock(3725), "1:02:05"); XCTAssertEqual(Pick.clock(59), "0:59")
    }

    func testImages() {
        XCTAssertEqual(ImageSize.resize("https://image.tmdb.org/t/p/original/a.jpg", to: "w1280")?.absoluteString, "https://image.tmdb.org/t/p/w1280/a.jpg")
    }

    func testSubtitleParsing() {
        let srt = "\u{FEFF}1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hola</i>\r\n¿qué tal?\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\n{\\an8}Arriba\r\n\r\n3\r\n00:00:06,000 --> 00:00:09,000\r\nBajado de www.sitio.com\r\n\r\n4\r\n01:00:00,000 --> 01:00:02,000\r\nFin"
        let c = OpenSubtitles.parse(srt)
        XCTAssertEqual(c.map(\.text), ["Hola\n¿qué tal?", "Arriba", "Fin"]); XCTAssertEqual(c[2].start, 3600)
        XCTAssertEqual(OpenSubtitles.line(at: 2, in: c), "Hola\n¿qué tal?"); XCTAssertNil(OpenSubtitles.line(at: 3.7, in: c)); XCTAssertNil(OpenSubtitles.line(at: 0, in: c))
        XCTAssertEqual(OpenSubtitles.parse("WEBVTT\n\n00:01.000 --> 00:02.000 align:middle\nHey\n").first?.text, "Hey")
        XCTAssertEqual(OpenSubtitles.text(Data([0x65, 0x73, 0x70, 0x61, 0xF1, 0x6F, 0x6C])), "español")
    }

    func testSubtitleRanking() {
        let h = [SubtitleHit(id: "1", url: "a", lang: "spa", file: "Peli.2021.BluRay.x264-SPARKS.srt", group: "SPARKS", format: "BluRay"),
                 SubtitleHit(id: "2", url: "b", lang: "spa", file: "Peli.2021.WEB-DL.EVO.forced.srt", group: "EVO", format: "WEB-DL"),
                 SubtitleHit(id: "3", url: "c", lang: "spl", file: "Peli.2021.WEB-DL.srt", format: "WEB-DL"),
                 SubtitleHit(id: "4", url: "d", lang: "spa", file: "Peli.2021.1080p.WEB-DL.x264-EVO.srt", group: "EVO", format: "WEB-DL"),
                 SubtitleHit(id: "5", url: "e", lang: "fra", file: "x"), SubtitleHit(id: "6", url: "f", lang: "eng", file: "x")]
        XCTAssertEqual(OpenSubtitles.rank(h, for: "Peli.2021.1080p.WEB-DL.x264-EVO.mkv").map(\.id), ["4", "3", "1", "2", "6"])
        XCTAssertEqual(OpenSubtitles.rank(h, for: "Peli.2021.2160p.WEB-DL.mkv").first?.id, "3"); XCTAssertEqual(h[2].label, "Español latino")
    }

    /// Contra OpenSubtitles real.
    func testLiveSubtitles() async throws {
        guard ProcessInfo.processInfo.environment["LUNETA_LIVE"] == "1" else { throw XCTSkip("sin red") }
        for (k, id, f) in [(MediaKind.movie, "tt1160419", "Dune.2021.2160p.HMAX.WEB-DL.DDP5.1.Atmos.HDR.x265-CMRG.mkv"), (.series, "tt0903747:1:1", "Breaking.Bad.S01E01.1080p.BluRay.x265.mkv"), (.movie, "tt0170016", "prueba.mp4")] {
            let h = try await OpenSubtitles.find(kind: k, videoID: id, filename: f)
            print("SUBS", id, h.map { "\($0.label): \($0.detail)" }); XCTAssertTrue(h.first?.isSpanish == true)
            let g = await OpenSubtitles.firstComplete(h.filter(\.isSpanish), kind: k)
            print("  ELEGIDO", g?.hit.label ?? "", g?.hit.detail ?? "", g?.cues.count ?? 0, g?.cues.prefix(2).map { "\(Int($0.start))s \($0.text)" } ?? []); XCTAssertNotNil(g)
        }
    }

    /// Contra el addon público real.
    func testLive() async throws {
        guard ProcessInfo.processInfo.environment["LUNETA_LIVE"] == "1" else { throw XCTSkip("sin red") }
        let a = try Addon(link: "https://tu-addon.example.com/manifest.json"), m = try await a.manifest()
        print("INICIO", m.homeLists.map(\.name), "| PLATAFORMAS", m.shelves.map { "\($0.name) \($0.lists.map(\.label))" }, "| streams", m.hasStreams)
        let list = m.shelves[1].lists[1].catalog, p1 = try await a.titles(list), p2 = try await a.titles(list, skip: p1.count)
        print("PAGINAS", list.name, p1.count, p2.count, p1.prefix(4).map(\.name)); XCTAssertFalse(p1.isEmpty)
        let s = try await a.details(kind: .series, id: "tt0903747"); print("SERIE", s.name, s.seasons, s.episodes.count)
        XCTAssertEqual(s.seasons.last, 0); let fin = s.episodes(in: 1).last!; XCTAssertEqual(s.episode(after: fin)?.code, "T2 E1")
        let f = try await a.search("el señor de los anillos"); print("BUSCAR", f.map { "\($0.name) \($0.year ?? "")" }); XCTAssertFalse(f.isEmpty)
        let d = try await a.details(kind: f[0].kind, id: f[0].id); print("FICHA", d.id, d.runtime ?? "", d.cast.prefix(2)); XCTAssertTrue(d.id.hasPrefix("tt"))
    }
}
