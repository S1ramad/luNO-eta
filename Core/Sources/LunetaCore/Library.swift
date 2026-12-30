import Foundation

public struct Progress: Codable, Hashable, Sendable, Identifiable {
    public var videoID: String
    public var title: Title
    public var episode: Episode?
    public var position: Double
    public var duration: Double
    public var updated: Date
    /// Quitado de Seguir viendo.
    public var deleted: Bool?
    /// El archivo con el que se estaba viendo, para seguir con el mismo.
    public var file: String?
    public var id: String { videoID }
    public var fraction: Double { duration > 0 ? min(1, max(0, position / duration)) : 0 }

    public init(videoID: String, title: Title, episode: Episode?, position: Double, duration: Double, updated: Date = Date(), file: String? = nil) {
        self.file = file; self.videoID = videoID; self.title = title.summary; self.episode = episode
        self.position = position; self.duration = duration; self.updated = updated
    }

    public var isFinished: Bool { fraction >= 0.93 }

    /// "T2 E4, quedan 18 min"
    public var caption: String {
        let left = max(1, Int(((duration - position) / 60).rounded()))
        let time = left >= 60 ? "\(left / 60) h \(left % 60) min" : "\(left) min"
        return episode.map { "\($0.code), quedan \(time)" } ?? "Quedan \(time)"
    }
}

/// Un corazón. Los que quitas se quedan marcados como borrados para avisarle a tus otros aparatos.
public struct Like: Codable, Hashable, Sendable {
    public var title: Title
    public var added: Date
    public var updated: Date
    public var deleted: Bool

    public init(title: Title, added: Date, updated: Date, deleted: Bool = false) {
        self.title = title.summary; self.added = added; self.updated = updated; self.deleted = deleted
    }
}

/// Una vez que alguien vio algo: para su historial.
public struct Watch: Codable, Hashable, Sendable, Identifiable {
    public var id: UUID
    public var videoID: String
    public var title: Title
    public var episode: Episode?
    public var started: Date
    public var seconds: Int
    public var device: String

    public init(id: UUID = UUID(), videoID: String, title: Title, episode: Episode?, started: Date = Date(), seconds: Int = 0, device: String) {
        self.id = id; self.videoID = videoID; self.title = title.summary; self.episode = episode
        self.started = started; self.seconds = seconds; self.device = device
    }
}

/// Algo que dice qué le gusta a un perfil. Peso positivo: más de esto. Negativo: lo dejó a medias.
public struct Signal: Equatable, Sendable {
    public var id: String
    public var kind: MediaKind
    public var weight: Double
}

/// Lo que se manda a la cuenta o llega de ella.
public struct Changes: Sendable, Equatable {
    public var likes: [Like]
    public var progress: [Progress]
    /// La hora del servidor hasta donde ya se bajó.
    public var cursor: Date?
    public var isEmpty: Bool { likes.isEmpty && progress.isEmpty }
    public init(likes: [Like] = [], progress: [Progress] = [], cursor: Date? = nil) { self.likes = likes; self.progress = progress; self.cursor = cursor }
}

/// Mi lista (corazones) y lo que se quedó a medias. Se guarda en el teléfono y, con cuenta, también en el servidor.
public struct Library: Codable, Sendable, Equatable {
    private var likes: [String: Like] = [:]
    private var watched: [String: Progress] = [:]
    private var newLikes: Set<String> = []
    private var newProgress: Set<String> = []
    /// Lo visto que falta por subir al historial de la cuenta.
    public private(set) var watches: [UUID: Watch] = [:]
    public private(set) var cursor: Date?

    public init() {}

    private enum CodingKeys: String, CodingKey { case likes, watched, newLikes, newProgress, watches, cursor, liked, progress }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if c.contains(.likes) {
            likes = try c.decode([String: Like].self, forKey: .likes)
            watched = try c.decode([String: Progress].self, forKey: .watched)
            newLikes = try c.decode(Set<String>.self, forKey: .newLikes)
            newProgress = try c.decode(Set<String>.self, forKey: .newProgress)
            watches = try c.decodeIfPresent([UUID: Watch].self, forKey: .watches) ?? [:]
            cursor = try c.decodeIfPresent(Date.self, forKey: .cursor)
        } else { // así se guardaba antes de que hubiera cuentas
            let old = try c.decodeIfPresent([Title].self, forKey: .liked) ?? [], now = Self.now()
            for (i, t) in old.enumerated() { let d = now.addingTimeInterval(-Double(i)); likes[t.id] = Like(title: t, added: d, updated: d) }
            for p in try c.decodeIfPresent([Progress].self, forKey: .progress) ?? [] { watched[p.videoID] = p }
            newLikes = Set(likes.keys); newProgress = Set(watched.keys)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(likes, forKey: .likes); try c.encode(watched, forKey: .watched)
        try c.encode(newLikes, forKey: .newLikes); try c.encode(newProgress, forKey: .newProgress)
        try c.encode(watches, forKey: .watches)
        try c.encodeIfPresent(cursor, forKey: .cursor)
    }

    /// Milisegundos cerrados: es lo que viaja al servidor.
    private static func now() -> Date { Date(timeIntervalSince1970: (Date().timeIntervalSince1970 * 1000).rounded() / 1000) }

    // MARK: Mi lista

    /// Lo más reciente primero.
    public var liked: [Title] { likes.values.filter { !$0.deleted }.sorted { ($0.added, $0.title.id) > ($1.added, $1.title.id) }.map(\.title) }
    public func isLiked(_ id: String) -> Bool { likes[id].map { !$0.deleted } ?? false }

    /// Regresa si quedó en Mi lista.
    @discardableResult
    public mutating func toggleLike(_ t: Title) -> Bool {
        let on = !isLiked(t.id), now = Self.now()
        likes[t.id] = Like(title: t, added: on ? now : likes[t.id]?.added ?? now, updated: now, deleted: !on)
        newLikes.insert(t.id)
        return on
    }

    /// Deshacer: vuelve al lugar que tenía.
    public mutating func restoreLike(_ t: Title) {
        guard !isLiked(t.id) else { return }
        let now = Self.now()
        likes[t.id] = Like(title: t, added: likes[t.id]?.added ?? now, updated: now)
        newLikes.insert(t.id)
    }

    // MARK: Lo que llevas visto

    public var progress: [Progress] { watched.values.filter { $0.deleted != true }.sorted { ($0.updated, $0.videoID) > ($1.updated, $1.videoID) } }

    public mutating func save(_ p: Progress) {
        guard p.duration > 0, p.duration.isFinite, p.position.isFinite else { return }
        var p = p; p.position = max(0, p.position); p.deleted = nil
        p.updated = Date(timeIntervalSince1970: (p.updated.timeIntervalSince1970 * 1000).rounded() / 1000)
        watched[p.videoID] = p; newProgress.insert(p.videoID)
        trim()
    }

    public func progress(for videoID: String) -> Progress? { watched[videoID].flatMap { $0.deleted == true ? nil : $0 } }

    /// Lo último de cada título, sin terminar y con más de un minuto visto.
    public var continueWatching: [Progress] {
        var seen = Set<String>()
        return progress.filter { seen.insert($0.title.id).inserted }.filter { !$0.isFinished && $0.position > 60 }
    }

    public mutating func forget(titleID: String) {
        let now = Self.now()
        for (id, p) in watched where p.title.id == titleID && p.deleted != true {
            watched[id]?.deleted = true; watched[id]?.updated = now; newProgress.insert(id)
        }
    }

    /// Para que el archivo no crezca sin fin se queda lo más nuevo; lo que falta por subir no se tira.
    private mutating func trim() {
        guard watched.count > 450 else { return }
        for p in watched.values.sorted(by: { $0.updated > $1.updated }).dropFirst(400) where !newProgress.contains(p.videoID) { watched[p.videoID] = nil }
    }

    // MARK: Gustos

    /// Lo que más pesa va primero. Cuenta lo que marcó con corazón, lo que terminó y lo que abandonó; lo de hace meses pesa menos.
    public func signals(tastes: [Title], now: Date = Date()) -> [Signal] {
        func fresh(_ d: Date) -> Double { 0.4 + 0.6 * pow(2, -max(0, now.timeIntervalSince(d)) / (60 * 86400)) }
        var out: [String: Signal] = [:]
        func add(_ t: Title, _ w: Double) {
            guard t.id.hasPrefix("tt") || t.id.hasPrefix("tmdb:") else { return }
            out[t.id, default: Signal(id: t.id, kind: t.kind, weight: 0)].weight += w
        }
        for l in likes.values where !l.deleted { add(l.title, 3 * fresh(l.updated)) }
        for (_, seen) in Dictionary(grouping: progress, by: \.title.id) {
            guard let last = seen.max(by: { $0.updated < $1.updated }) else { continue }
            let done = Double(seen.filter(\.isFinished).count), age = now.timeIntervalSince(last.updated) / 86400
            var w = 0.0
            if last.title.kind == .series { w = done > 0 ? min(4, 1.2 + 0.4 * done) : last.fraction > 0.5 ? 0.8 : 0 }
            else { w = done > 0 ? 2.5 : last.fraction > 0.3 ? 1.2 : 0 }
            if done == 0, last.fraction < 0.12, last.position > 60, age > 10, !isLiked(last.title.id) { w = -1 }
            if w != 0 { add(last.title, w > 0 ? w * fresh(last.updated) : w) }
        }
        // Los gustos que escogió mandan al principio; conforme ve cosas, pesan menos
        let picked = out.count >= 8 ? 1.2 : 3
        for t in tastes { add(t, picked) }
        return out.values.filter { abs($0.weight) > 0.05 }.sorted { ($0.weight, $0.id) > ($1.weight, $1.id) }
    }

    /// Lo que no hace falta recomendar porque ya lo conoce.
    public func known(tastes: [Title]) -> [String] {
        Array(Set(likes.values.filter { !$0.deleted }.map(\.title.id) + progress.filter { $0.position > 60 }.map(\.title.id) + tastes.map(\.id))).sorted()
    }

    // MARK: Historial

    public mutating func log(_ w: Watch) {
        watches[w.id] = w
        if watches.count > 300, let old = watches.values.min(by: { $0.started < $1.started }) { watches[old.id] = nil }
    }
    public mutating func confirm(_ sent: [Watch]) { for w in sent where watches[w.id]?.seconds == w.seconds { watches[w.id] = nil } }

    // MARK: Cuenta

    public var isEmpty: Bool { liked.isEmpty && progress.isEmpty }
    public var hasPending: Bool { !newLikes.isEmpty || !newProgress.isEmpty || !watches.isEmpty }

    /// Lo que falta por subir.
    public var pending: Changes { Changes(likes: newLikes.sorted().compactMap { likes[$0] }, progress: newProgress.sorted().compactMap { watched[$0] }) }

    /// Junta lo que llegó del servidor: en cada título gana el cambio más reciente.
    public mutating func merge(_ c: Changes) {
        for l in c.likes where Self.wins(l.updated, over: likes[l.title.id]?.updated) { likes[l.title.id] = l; newLikes.remove(l.title.id) }
        for p in c.progress where Self.wins(p.updated, over: watched[p.videoID]?.updated) { watched[p.videoID] = p; newProgress.remove(p.videoID) }
        if let d = c.cursor { cursor = max(d, cursor ?? d) }
        trim()
    }

    private static func wins(_ a: Date, over b: Date?) -> Bool { b.map { a.timeIntervalSince($0) > 0.0005 } ?? true }

    /// Ya se subió. Si cambió mientras viajaba, se queda pendiente.
    public mutating func confirm(_ c: Changes) {
        for l in c.likes where likes[l.title.id]?.updated == l.updated { newLikes.remove(l.title.id) }
        for p in c.progress where watched[p.videoID]?.updated == p.updated { newProgress.remove(p.videoID) }
    }

    /// Pasa a esta cuenta lo que se guardó en el teléfono antes de entrar.
    public mutating func adopt(_ other: Library) {
        for l in other.likes.values where !l.deleted && Self.wins(l.updated, over: likes[l.title.id]?.updated) { likes[l.title.id] = l; newLikes.insert(l.title.id) }
        for p in other.watched.values where p.deleted != true && Self.wins(p.updated, over: watched[p.videoID]?.updated) { watched[p.videoID] = p; newProgress.insert(p.videoID) }
        trim()
    }
}

public enum Pick {
    /// Código de dos letras, cómo se dice en español y cómo puede venir escrito.
    private static let languages: [(code: String, name: String, forms: [String])] = [
        ("es", "Español", ["spa", "esp", "spanish", "espanol", "castellano", "castilian", "latino", "latam"]), ("en", "Inglés", ["eng", "english", "ingles"]),
        ("ja", "Japonés", ["jpn", "jap", "japanese", "japones"]), ("ko", "Coreano", ["kor", "korean", "coreano"]), ("fr", "Francés", ["fre", "fra", "french", "frances"]),
        ("pt", "Portugués", ["por", "portuguese", "portugues"]), ("de", "Alemán", ["ger", "deu", "german", "aleman"]), ("it", "Italiano", ["ita", "italian", "italiano"]),
        ("zh", "Chino", ["chi", "zho", "chinese", "chino", "mandarin", "cantonese", "cn"]), ("ru", "Ruso", ["rus", "russian", "ruso"]), ("hi", "Hindi", ["hin", "hindi"]),
        ("tr", "Turco", ["tur", "turkish", "turco"]), ("sv", "Sueco", ["swe", "swedish", "sueco"]), ("da", "Danés", ["dan", "danish", "danes"]), ("no", "Noruego", ["nor", "nob", "norwegian", "noruego"]),
        ("pl", "Polaco", ["pol", "polish", "polaco"]), ("th", "Tailandés", ["tha", "thai", "tailandes"]), ("ar", "Árabe", ["ara", "arabic", "arabe"]), ("nl", "Neerlandés", ["dut", "nld", "dutch"]),
    ]

    /// Una pista tal como viene en el archivo.
    public struct Raw: Hashable, Sendable {
        public var id: Int, name: String, code: String?
        public init(id: Int, name: String, code: String? = nil) { self.id = id; self.name = name; self.code = code }
    }

    /// Lo que se escoge en Ajustes.
    public enum Audio: String, CaseIterable, Sendable {
        case latino, english = "ingles", original
        public var name: String { switch self { case .latino: "Español latino"; case .english: "Inglés"; case .original: "Idioma original" } }
    }

    public static func language(_ t: Raw) -> String? {
        if let c = t.code.map({ clean($0).split(whereSeparator: { "-_".contains($0) }).first.map(String.init) ?? "" }), let l = languages.first(where: { $0.code == c || $0.forms.contains(c) }) { return l.code }
        // Sin código: por el nombre. Lo que va entre corchetes lo pone VLC y es lo más confiable.
        let words = { (s: String) in clean(s).split(whereSeparator: { !$0.isLetter }).map(String.init) }
        let tail = t.name.range(of: "[", options: .backwards).map { words(String(t.name[$0.upperBound...])) } ?? []
        for w in tail + words(t.name) where w.count > 2 { if let l = languages.first(where: { $0.forms.contains(w) }) { return l.code } }
        return nil
    }

    /// Deja solo español, inglés y lo que se pida de más, con nombres limpios. Si no hay ninguna de esas quedan todas numeradas, o con "strict" solo las que no dicen su idioma.
    public static func tidy(_ all: [Raw], keep extra: String? = nil, strict: Bool = false) -> [(id: Int, name: String)] {
        var list = all
        let tagged: [(Raw, String)] = list.compactMap { t in language(t).map { (t, $0) } }
        let known = tagged.filter { ["es", "en", extra ?? "es"].contains($0.1) }
        if known.isEmpty, strict { list = all.filter { language($0) == nil } }
        guard !known.isEmpty else { return list.enumerated().map { ($0.element.id, list.count == 1 ? "Única pista" : "Pista \($0.offset + 1)") } }
        let mixed = Set(known.filter { $0.1 == "es" }.map { variant($0.0) }).count > 1
        var used: [String: Int] = [:]
        return known.map { t, code in
            var n = languages.first { $0.code == code }!.name
            if code == "es", mixed { n += [2: " latino", 0: " de España"][variant(t)] ?? "" }
            let text = clean(t.name)
            func has(_ p: String) -> Bool { text.range(of: p, options: .regularExpression) != nil }
            if has("coment|comment") { n += " (comentarios)" }
            else if has("audio ?desc|descrip") { n += " (audiodescripción)" }
            else if has("forced|forzad") { n += " (forzados)" }
            else if has("\\bsdh\\b|sordos|hearing") { n += " (para sordos)" }
            used[n, default: 0] += 1
            return (t.id, used[n]! > 1 ? "\(n) \(used[n]!)" : n)
        }
    }

    /// La pista que se pone sola. En español gana siempre el latino, luego el que no dice de dónde es y al final el de España.
    public static func audio(_ list: [Raw], prefer: Audio, original: String?) -> Int? {
        let main = list.filter { clean($0.name).range(of: "coment|comment|audio ?desc|descrip", options: .regularExpression) == nil }
        func first(_ code: String?) -> Int? { code.flatMap { c in main.first { language($0) == c }?.id } }
        let spanish = main.filter { language($0) == "es" }.max { variant($0) == variant($1) ? $0.id > $1.id : variant($0) < variant($1) }?.id
        switch prefer {
        case .latino: return spanish ?? first(original) ?? first("en")
        case .english: return first("en") ?? first(original) ?? spanish
        case .original: return first(original) ?? first("en") ?? spanish
        }
    }

    /// 2: latino; 1: no dice; 0: de España.
    private static func variant(_ r: Raw) -> Int {
        let t = clean(r.name).replacingOccurrences(of: "castilian", with: ""), code = clean(r.code ?? "")
        if code.hasSuffix("419") || code.hasSuffix("-mx") || t.range(of: "latin|latam|\\blat\\b|mexic", options: .regularExpression) != nil { return 2 }
        return code.hasSuffix("-es") || t.range(of: "castellano|espana|spain|europe", options: .regularExpression) != nil ? 0 : 1
    }

    private static func clean(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es"))
    }

    /// Pista de audio latina; si no hay, cualquier español que no diga España/castellano; luego cualquier español.
    public static func spanishAudio(_ names: [String]) -> Int? {
        let n = names.map(clean)
        func first(_ words: [String], not bad: [String] = []) -> Int? {
            n.firstIndex { t in words.contains { t.contains($0) } && !bad.contains { t.contains($0) } }
        }
        let es = ["spanish", "espanol", "[spa", "es-", "castellano"]
        return first(["latin", "latam", "es-419", "es-mx", "mexic"]) ?? first(es, not: ["castellano", "spain", "espana", "es-es", "european"]) ?? first(es)
    }

    /// La versión que se abre sola: primero el idioma y, en ese idioma, la mejor calidad. De fábrica: 4K Latino, 1080p Latino,
    /// y si no hay nada en latino, 4K Inglés y 1080p Inglés. Si en Ajustes escogiste otro audio, el inglés va antes.
    public static func best(_ v: [Version], prefer: Audio = .latino) -> Version? {
        func voice(_ n: String) -> Int {
            let latin = prefer == .latino
            if n.contains("latino") { return latin ? 4 : 2 }
            if n.contains("ingl") || n.contains("english") { return latin ? 3 : 4 }
            return n.contains("varios") ? (latin ? 2 : 3) : 1
        }
        func size(_ n: String) -> Int { n.contains("4k") || n.contains("2160") ? 4 : n.contains("2k") || n.contains("1440") ? 3 : n.contains("1080") ? 2 : n.contains("720") ? 1 : 0 }
        let ready = v.filter { $0.link != nil }, l = ready.isEmpty ? v : ready
        func points(_ x: Version) -> Int { let n = x.name.lowercased(); return voice(n) * 10 + size(n) - (x.doubt ? 100 : 0) }
        guard let top = l.map(points).max() else { return nil }
        return l.first { points($0) == top }
    }

    public static func clock(_ seconds: Double) -> String {
        guard seconds.isFinite else { return "0:00" }
        let s = max(0, Int(seconds)), h = s / 3600, m = s / 60 % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s % 60) : String(format: "%d:%02d", m, s % 60)
    }
}
