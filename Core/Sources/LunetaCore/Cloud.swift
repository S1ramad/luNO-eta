import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(CryptoKit)
import CryptoKit
#endif

/// La imagen de un perfil. En la cara, cada número es la opción escogida de su lista; con "room" se usa el dibujo de un cuarto.
public struct AvatarFace: Codable, Hashable, Sendable {
    public var skin = 1, hair = 2, tone = 1, eyes = 0, mouth = 1
    /// Accesorios puestos: "lentes", "sol", "aretes", "sombrero", "gorra".
    public var wear: [String] = []
    /// "sala", "recamara"... nil es una cara.
    public var room: String?
    public init() {}
    enum CodingKeys: String, CodingKey { case skin, hair, tone, eyes, mouth, wear, room }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func n(_ k: CodingKeys, _ or: Int) -> Int { (try? c.decode(Int.self, forKey: k)) ?? or }
        skin = n(.skin, 1); hair = n(.hair, 2); tone = n(.tone, 1); eyes = n(.eyes, 0); mouth = n(.mouth, 1)
        wear = (try? c.decode([String].self, forKey: .wear)) ?? []; room = try? c.decode(String.self, forKey: .room)
    }
    public init(skin: Int, hair: Int, tone: Int, eyes: Int, mouth: Int) { self.skin = skin; self.hair = hair; self.tone = tone; self.eyes = eyes; self.mouth = mouth }
}

/// Un perfil de la cuenta: "¿Quién está viendo?".
public struct Profile: Codable, Hashable, Identifiable, Sendable {
    public var id: UUID
    public var name: String
    public var color: Int
    /// Lo que escogió con el "+" de Para ti.
    public var tastes: [Title]
    /// Sin avatar se usa la inicial del nombre.
    public var avatar: AvatarFace?
    /// La foto, si le pusieron una: un JPEG chico escrito en la misma dirección ("data:…").
    public var photo: String?
    public init(id: UUID = UUID(), name: String, color: Int, tastes: [Title] = [], avatar: AvatarFace? = nil, photo: String? = nil) { self.photo = photo; self.id = id; self.name = name; self.color = color; self.tastes = tastes; self.avatar = avatar }
    public static let limit = 6
    public static let tasteLimit = 20

    enum CodingKeys: String, CodingKey { case id, name, color, tastes, avatar, photo }
    /// Los bytes de la foto.
    public var shot: Data? { photo.flatMap { $0.hasPrefix("data:image/jpeg;base64,") ? Data(base64Encoded: String($0.dropFirst(23))) : nil } }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(UUID.self, forKey: .id); name = try c.decode(String.self, forKey: .name); color = try c.decode(Int.self, forKey: .color)
        tastes = (try? c.decode(Lossy<Title>.self, forKey: .tastes))?.items ?? []
        avatar = try? c.decode(AvatarFace.self, forKey: .avatar)
        photo = try? c.decode(String.self, forKey: .photo)
    }
}

/// Un aparato donde se ha usado la cuenta.
public struct Device: Codable, Hashable, Identifiable, Sendable {
    public var id: UUID
    public var kind: String
    public var system: String
    public var app: String
    public var last_seen: String
    /// Solo llegan en el Hub.
    public var profile: String?
    public var blocked: Bool?
    public var seen: Date? { Cloud.date(last_seen) }
}

/// Un renglón del Hub.
public struct Access: Decodable, Hashable, Identifiable, Sendable {
    public var email: String
    public var note: String?
    public var invited: Bool
    public var user_id: UUID?
    public var admin: Bool
    public var last_seen: String?
    public var devices: [Device]
    public var id: String { email }
    public var seen: Date? { last_seen.flatMap(Cloud.date) }
}

/// Uso general: sin nombres ni correos.
public struct Usage: Decodable, Sendable {
    public struct Top: Decodable, Sendable, Identifiable { public var title: Title; public var accounts: Int; public var id: String { title.id } }
    public var accounts: Int
    public var hours_watched: Double?
    public var top: [Top]
    public var by_hour: [Int]?
}

public struct CloudSession: Codable, Sendable, Equatable {
    public var access: String
    public var refresh: String
    public var expires: Date
    public var email: String
}

public enum CloudError: LocalizedError, Equatable {
    case offline, signedOut, badCode, badLink, tooMany, notInvited, badEmail, noAccount, googleFailed, badLogin, notConfirmed, weakPassword, exists, profileLimit, qrExpired, blocked, server(Int, String)

    public var errorDescription: String? {
        switch self {
        case .offline: "No hay conexión con tu cuenta. Revisa tu internet e intenta de nuevo."
        case .signedOut: "Tu sesión se cerró. Vuelve a entrar."
        case .badCode: "Ese código no es correcto o ya venció. Pide otro."
        case .badLink: "Ese link ya se usó, venció o lo pediste desde otro teléfono. Pide otro correo."
        case .tooMany: "Ya se mandaron varios correos. Espera un rato antes de pedir otro."
        case .notInvited: "Todavía no podemos mandarle correos a esta dirección."
        case .badEmail: "Revisa el correo, parece que está mal escrito."
        case .noAccount: "No hay una cuenta con ese correo. Revisa que esté bien escrito o crea una."
        case .badLogin: "El correo o la contraseña no son correctos."
        case .notConfirmed: "Falta confirmar tu correo con el código que te mandamos."
        case .weakPassword: "Usa una contraseña de al menos \(Cloud.shortest) caracteres que no sea fácil de adivinar."
        case .exists: "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña."
        case .googleFailed: "No se pudo entrar con Google. Intenta de nuevo."
        case .qrExpired: "Ese código ya venció. Pide uno nuevo en la pantalla y escanéalo otra vez."
        case .blocked: "Este aparato está bloqueado en luNO-eta. Pídele a quien te invitó que lo desbloquee."
        case .profileLimit: "Puedes tener hasta \(Profile.limit) perfiles."
        case .server(let code, _): "Tu cuenta no respondió bien (\(code)). Intenta en un momento."
        }
    }
}

/// Las cuentas de Luneta, en Supabase. La clave es la pública: los permisos los cuida la base de datos (Servidor/cuentas.sql).
public actor Cloud {
    public static let home = URL(string: "https://tu-proyecto.supabase.co")!
    public static let publicKey = "sb_publishable_TU_CLAVE"
    /// A donde regresa el botón del correo.
    public static let back = "luneta://entrar"

    private let base: URL
    private let key: String
    private let http: URLSession
    private let onSession: @Sendable (CloudSession?) -> Void
    private var session: CloudSession?
    private var refreshing: Task<CloudSession, Error>?

    public init(base: URL = Cloud.home, key: String = Cloud.publicKey, session: CloudSession?, onSession: @escaping @Sendable (CloudSession?) -> Void) {
        self.base = base; self.key = key; self.session = session; self.onSession = onSession
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20
        http = URLSession(configuration: c)
    }

    // MARK: Entrar

    public static let shortest = 8

    /// Para qué es el código que llega por correo.
    public enum Purpose: String, Codable, Sendable { case signup, recovery }

    /// Crea la cuenta y manda el código para confirmar el correo.
    /// Lo que regresa hay que guardarlo: solo este teléfono puede usar el botón, si el correo trae uno. Es nil si ya quedó adentro.
    public func signUp(email: String, password: String) async throws -> String? {
        guard password.count >= Self.shortest else { throw CloudError.weakPassword }
        let verifier = Self.randomVerifier(), (challenge, method) = Self.challenge(verifier)
        let d = try await call("POST", "auth/v1/signup", query: [.init(name: "redirect_to", value: Self.back)],
                               body: ["email": email, "password": password, "code_challenge": challenge, "code_challenge_method": method], auth: false)
        if let s = try? Self.readSession(d) { set(s); return nil }
        // Cuando el correo ya tiene cuenta, el servidor contesta como si nada pero sin identidades
        let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], user = o?["user"] as? [String: Any] ?? o
        if let l = user?["identities"] as? [Any], l.isEmpty { throw CloudError.exists }
        return verifier
    }

    public func signIn(email: String, password: String) async throws {
        set(try Self.readSession(try await call("POST", "auth/v1/token", query: [.init(name: "grant_type", value: "password")], body: ["email": email, "password": password], auth: false)))
    }

    /// Manda un código para poner una contraseña nueva.
    public func recover(email: String) async throws -> String {
        let verifier = Self.randomVerifier(), (challenge, method) = Self.challenge(verifier)
        _ = try await call("POST", "auth/v1/recover", query: [.init(name: "redirect_to", value: Self.back)], body: ["email": email, "code_challenge": challenge, "code_challenge_method": method], auth: false)
        return verifier
    }

    /// Otro código para confirmar el correo.
    public func resend(email: String) async throws -> String {
        let verifier = Self.randomVerifier(), (challenge, method) = Self.challenge(verifier)
        _ = try await call("POST", "auth/v1/resend", query: [.init(name: "redirect_to", value: Self.back)], body: ["type": "signup", "email": email, "code_challenge": challenge, "code_challenge_method": method], auth: false)
        return verifier
    }

    public func enter(email: String, code: String, for purpose: Purpose) async throws {
        try await start("auth/v1/verify", [], ["type": purpose.rawValue, "email": email, "token": code.filter(\.isNumber)], otherwise: .badCode)
    }

    public func setPassword(_ p: String) async throws {
        guard p.count >= Self.shortest else { throw CloudError.weakPassword }
        do { _ = try await call("PUT", "auth/v1/user", body: ["password": p]) }
        catch CloudError.server(422, let m) where m.contains("same_password") {} // ya era esa
    }

    /// El botón del correo abre luneta://entrar?code=...
    public func enter(link: URL, verifier: String, otherwise: CloudError = .badLink) async throws {
        guard let code = Self.code(in: link) else { throw otherwise }
        try await start("auth/v1/token", [.init(name: "grant_type", value: "pkce")], ["auth_code": code, "code_verifier": verifier], otherwise: otherwise)
    }

    public func hasGoogle() async throws -> Bool {
        struct Settings: Decodable { var external: [String: Bool] }
        return try JSONDecoder().decode(Settings.self, from: await call("GET", "auth/v1/settings", auth: false)).external["google"] ?? false
    }

    /// La página para entrar con Google y lo que hace falta para terminar cuando regrese.
    public func googlePage() -> (URL, String) {
        let v = Self.randomVerifier(), (c, m) = Self.challenge(v)
        var parts = URLComponents(url: base.appendingPathComponent("auth/v1/authorize"), resolvingAgainstBaseURL: false)!
        parts.queryItems = [.init(name: "provider", value: "google"), .init(name: "redirect_to", value: Self.back), .init(name: "code_challenge", value: c), .init(name: "code_challenge_method", value: m)]
        return (parts.url!, v)
    }

    public var email: String? { session?.email }

    public static func code(in link: URL) -> String? {
        URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "code" }?.value.flatMap { $0.isEmpty ? nil : $0 }
    }

    private func start(_ path: String, _ query: [URLQueryItem], _ body: [String: Any], otherwise: CloudError) async throws {
        do { set(try Self.readSession(try await call("POST", path, query: query, body: body, auth: false))) }
        catch CloudError.server(let c, _) where (400..<500).contains(c) { throw otherwise }
        catch CloudError.signedOut { throw otherwise }
    }

    public func signOut() async {
        if session != nil { _ = try? await call("POST", "auth/v1/logout", query: [.init(name: "scope", value: "local")]) }
        set(nil)
    }

    public func deleteAccount() async throws {
        _ = try await call("POST", "rest/v1/rpc/delete_account", body: [String: Any]())
        set(nil)
    }

    var token: String? { session?.access } // para las pruebas

    private func set(_ s: CloudSession?) { session = s; onSession(s) }

    /// El link compartido, si este correo está en la lista de invitados.
    public func sharedAddon() async throws -> String? {
        try JSONDecoder().decode(String?.self, from: await call("POST", "rest/v1/rpc/my_addon", body: [String: Any]()))
    }

    /// El link que guarda tu cuenta y el compartido.
    public struct Addons: Decodable, Sendable { public var own: String?; public var shared: String? }
    public func addons() async throws -> Addons { try JSONDecoder().decode(Addons.self, from: await call("POST", "rest/v1/rpc/my_addons", body: [String: Any]())) }
    /// Con nil se quita de la cuenta y de todos los aparatos.
    public func saveAddon(_ link: String?) async throws { _ = try await call("POST", "rest/v1/rpc/save_addon", body: ["p_link": link ?? ""]) }

    // MARK: Entrar con el teléfono (QR)

    private func qr(_ action: String, _ body: [String: Any], auth: Bool) async throws -> Data { try await call("POST", "functions/v1/qr", body: body.merging(["action": action]) { a, _ in a }, auth: auth) }

    /// La tele registra el código que va a enseñar.
    public func qrStart(code: String, secret: String, kind: String) async throws { _ = try await qr("start", ["code": code, "secret": secret, "kind": kind], auth: false) }

    /// La tele pregunta si ya le dijeron que sí. En cuanto la aprueban abre su propia sesión y regresa la caja con el link, si venía. nil: todavía no.
    public func qrClaim(code: String, secret: String) async throws -> (box: String?, email: String)? {
        struct Pass: Decodable { var token: String?; var box: String? }
        let p = try JSONDecoder().decode(Pass.self, from: await qr("claim", ["code": code, "secret": secret], auth: false))
        guard let t = p.token else { return nil }
        try await start("auth/v1/verify", [], ["type": "magiclink", "token_hash": t], otherwise: .qrExpired)
        return (p.box, session?.email ?? "")
    }

    private struct Kind: Decodable { var kind: String }
    /// El teléfono pregunta qué aparato es el del código.
    public func qrPeek(code: String) async throws -> String { try JSONDecoder().decode(Kind.self, from: await qr("peek", ["code": code], auth: true)).kind }
    /// El teléfono deja entrar al otro aparato a esta misma cuenta.
    public func qrApprove(code: String, box: String?) async throws -> String {
        var b: [String: Any] = ["code": code]; b["box"] = box
        return try JSONDecoder().decode(Kind.self, from: await qr("approve", b, auth: true)).kind
    }

    /// Para códigos y secretos: 43 letras, 256 bits.
    public static func randomCode() -> String {
        var g = SystemRandomNumberGenerator()
        let letters = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
        return String((0..<43).map { _ in letters.randomElement(using: &g)! })
    }

    // MARK: Aparatos, historial y Hub

    /// Avisa que este aparato sigue en uso. Regresa si la cuenta administra Luneta.
    public func touch(device: UUID, kind: String, system: String, app: String, profile: UUID? = nil) async throws -> Bool {
        var body: [String: Any] = ["p_id": device.uuidString.lowercased(), "p_kind": kind, "p_system": system, "p_app": app]
        if let profile { body["p_profile"] = profile.uuidString.lowercased() }
        do { return try JSONDecoder().decode(Bool.self, from: await call("POST", "rest/v1/rpc/touch_device", body: body)) }
        catch CloudError.server(_, let m) where m.contains("device_blocked") { set(nil); throw CloudError.blocked }
        catch CloudError.server(_, let m) where m.contains("session_closed") { set(nil); throw CloudError.signedOut } // la cerraron desde otro lado
    }

    public func devices() async throws -> [Device] {
        try JSONDecoder().decode([Device].self, from: await call("GET", "rest/v1/devices", query: [.init(name: "select", value: "id,kind,system,app,last_seen"), .init(name: "blocked_at", value: "is.null"), .init(name: "order", value: "last_seen.desc")]))
    }

    /// Sin user, uno propio; con user, solo quien administra.
    public func close(device: UUID, of user: UUID? = nil) async throws {
        guard let who = user?.uuidString.lowercased() ?? session.flatMap({ Self.userID($0.access) }) else { throw CloudError.signedOut }
        _ = try await call("POST", "rest/v1/rpc/close_device", body: ["p_user": who, "p_id": device.uuidString.lowercased()])
    }

    public func history(_ profile: UUID, before: Date? = nil) async throws -> [Watch] {
        var q: [URLQueryItem] = [.init(name: "select", value: "*"), .init(name: "profile_id", value: "eq.\(profile.uuidString.lowercased())"), .init(name: "order", value: "started_at.desc"), .init(name: "limit", value: "100")]
        if let before { q.append(.init(name: "started_at", value: "lt.\(Self.text(before))")) }
        return try JSONDecoder().decode([WatchRow].self, from: await call("GET", "rest/v1/history", query: q)).compactMap(\.watch)
    }

    public func add(_ w: [Watch], to profile: UUID) async throws { try await upsert("history", "id", w.map { WatchRow($0, profile) }) }

    /// Sin id, borra todo el historial del perfil.
    public func deleteHistory(_ profile: UUID, _ id: UUID? = nil) async throws {
        var q: [URLQueryItem] = [.init(name: "profile_id", value: "eq.\(profile.uuidString.lowercased())")]
        if let id { q.append(.init(name: "id", value: "eq.\(id.uuidString.lowercased())")) }
        _ = try await call("DELETE", "rest/v1/history", query: q, prefer: "return=minimal")
    }

    public func hubAccounts() async throws -> [Access] { try JSONDecoder().decode([Access].self, from: await call("POST", "rest/v1/rpc/hub_accounts", body: [String: Any]())) }
    public func hubUsage(days: Int, zone: String) async throws -> Usage { try JSONDecoder().decode(Usage.self, from: await call("POST", "rest/v1/rpc/hub_usage", body: ["p_days": days, "p_zone": zone])) }
    public func hubInvite(_ email: String, note: String) async throws {
        do { _ = try await call("POST", "rest/v1/rpc/hub_invite", body: ["p_email": email, "p_note": note]) } catch CloudError.server(400, _) { throw CloudError.badEmail }
    }
    public func hubUninvite(_ email: String) async throws { _ = try await call("POST", "rest/v1/rpc/hub_uninvite", body: ["p_email": email]) }
    public func hubBlock(_ device: UUID, _ on: Bool) async throws { _ = try await call("POST", "rest/v1/rpc/hub_block_device", body: ["p_id": device.uuidString.lowercased(), "p_on": on]) }
    public func hubDelete(_ user: UUID) async throws { _ = try await call("POST", "rest/v1/rpc/hub_delete_account", body: ["p_user": user.uuidString.lowercased()]) }

    /// El id de la cuenta viene dentro del permiso.
    static func userID(_ token: String) -> String? {
        let parts = token.split(separator: "."); guard parts.count == 3 else { return nil }
        var b = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/"); while b.count % 4 != 0 { b += "=" }
        return Data(base64Encoded: b).flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }?["sub"] as? String
    }

    // MARK: Perfiles

    public func profiles() async throws -> [Profile] {
        try JSONDecoder().decode([Profile].self, from: await call("GET", "rest/v1/profiles", query: [.init(name: "select", value: "id,name,color,tastes,avatar,photo"), .init(name: "order", value: "created_at,id")]))
    }

    public func add(_ p: Profile) async throws {
        do { _ = try await call("POST", "rest/v1/profiles", body: ["id": p.id.uuidString.lowercased(), "name": p.name, "color": p.color], prefer: "return=minimal") }
        catch CloudError.server(_, let m) where m.contains("profile_limit") { throw CloudError.profileLimit }
        if p.avatar != nil || p.photo != nil { try await update(p, photo: true) }
    }

    /// La foto sólo se manda al editar el perfil: así un aparato que no ha visto la nueva no regresa la anterior.
    public func update(_ p: Profile, photo: Bool = false) async throws {
        if photo { _ = try await call("PATCH", "rest/v1/profiles", query: [.init(name: "id", value: "eq.\(p.id.uuidString.lowercased())")], data: try JSONEncoder().encode(["photo": p.photo]), prefer: "return=minimal") }
        _ = try await call("PATCH", "rest/v1/profiles", query: [.init(name: "id", value: "eq.\(p.id.uuidString.lowercased())")], data: try JSONEncoder().encode(ProfilePatch(name: p.name, color: p.color, tastes: p.tastes, avatar: p.avatar)), prefer: "return=minimal")
    }

    public func delete(_ p: Profile) async throws {
        _ = try await call("DELETE", "rest/v1/profiles", query: [.init(name: "id", value: "eq.\(p.id.uuidString.lowercased())")], prefer: "return=minimal")
    }

    // MARK: Mi lista y lo visto

    /// Lo que cambió desde la última vez. Se pide medio minuto de más por si dos aparatos guardaron al mismo tiempo.
    public func pull(_ profile: UUID, since: Date?) async throws -> Changes {
        let likes: [LikeRow] = try await rows("likes", profile, since), seen: [ProgressRow] = try await rows("progress", profile, since)
        let last = (likes.compactMap(\.synced_at) + seen.compactMap(\.synced_at)).compactMap(Self.date).max()
        return Changes(likes: likes.compactMap(\.like), progress: seen.compactMap(\.progress), cursor: last)
    }

    private func rows<R: Decodable>(_ table: String, _ profile: UUID, _ since: Date?) async throws -> [R] {
        var all: [R] = [], page = 0
        while true {
            var q: [URLQueryItem] = [.init(name: "select", value: "*"), .init(name: "profile_id", value: "eq.\(profile.uuidString.lowercased())"),
                                     .init(name: "order", value: "synced_at,\(table == "likes" ? "title_id" : "video_id")"), .init(name: "limit", value: "500"), .init(name: "offset", value: "\(page * 500)")]
            if let since { q.append(.init(name: "synced_at", value: "gte.\(Self.text(since.addingTimeInterval(-30)))")) }
            let part = try JSONDecoder().decode([R].self, from: await call("GET", "rest/v1/\(table)", query: q))
            all += part; page += 1
            if part.count < 500 { return all }
        }
    }

    public func push(_ c: Changes, to profile: UUID) async throws {
        try await upsert("likes", "profile_id,title_id", c.likes.map { LikeRow($0, profile) })
        try await upsert("progress", "profile_id,video_id", c.progress.map { ProgressRow($0, profile) })
    }

    private func upsert<R: Encodable>(_ table: String, _ keys: String, _ rows: [R]) async throws {
        for start in stride(from: 0, to: rows.count, by: 100) {
            let part = Array(rows[start..<min(start + 100, rows.count)])
            do { try await send(table, keys, part) }
            catch CloudError.server(400, _) { // un renglón que la base no acepta no debe detener a los demás
                for r in part { do { try await send(table, keys, [r]) } catch CloudError.server(400, _) {} }
            }
        }
    }

    private func send<R: Encodable>(_ table: String, _ keys: String, _ rows: [R]) async throws {
        _ = try await call("POST", "rest/v1/\(table)", query: [.init(name: "on_conflict", value: keys)], data: try JSONEncoder().encode(rows), prefer: "resolution=merge-duplicates,return=minimal")
    }

    // MARK: Red

    private func call(_ method: String, _ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil, data: Data? = nil, prefer: String? = nil, auth: Bool = true) async throws -> Data {
        let payload = try data ?? body.map { try JSONSerialization.data(withJSONObject: $0) }
        var token = auth ? try await access() : nil
        for attempt in 0..<2 {
            var parts = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
            if !query.isEmpty { parts.queryItems = query; parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B") }
            var r = URLRequest(url: parts.url!)
            r.httpMethod = method; r.httpBody = payload
            r.setValue(key, forHTTPHeaderField: "apikey")
            if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
            if payload != nil { r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
            if let prefer { r.setValue(prefer, forHTTPHeaderField: "Prefer") }
            let (d, status) = try await raw(r)
            if (200..<300).contains(status) { return d }
            if status == 401, auth, attempt == 0 { token = try await renew().access; continue } // el permiso venció antes de tiempo
            throw Self.problem(status, d, path)
        }
        throw CloudError.signedOut
    }

    private func raw(_ r: URLRequest) async throws -> (Data, Int) {
        do { let (d, a) = try await http.data(for: r); return (d, (a as? HTTPURLResponse)?.statusCode ?? 0) }
        catch let e as URLError where e.code == .cancelled { throw CancellationError() }
        catch is CancellationError { throw CancellationError() }
        catch { throw CloudError.offline }
    }

    private func access() async throws -> String {
        guard let s = session else { throw CloudError.signedOut }
        return s.expires.timeIntervalSinceNow > 60 ? s.access : try await renew().access
    }

    /// Renueva la sesión una sola vez aunque la pidan varios al mismo tiempo.
    private func renew() async throws -> CloudSession {
        if let t = refreshing { return try await t.value }
        guard let s = session else { throw CloudError.signedOut }
        let t = Task { () throws -> CloudSession in
            do {
                let d = try await call("POST", "auth/v1/token", query: [.init(name: "grant_type", value: "refresh_token")], body: ["refresh_token": s.refresh], auth: false)
                let n = try Self.readSession(d)
                guard session?.refresh == s.refresh else { throw CloudError.signedOut } // cerraste sesión mientras tanto
                set(n); return n
            } catch CloudError.server(let c, _) where [400, 401, 403].contains(c) {
                if session?.refresh == s.refresh { set(nil) }
                throw CloudError.signedOut
            }
        }
        refreshing = t
        defer { refreshing = nil }
        return try await t.value
    }

    private struct Reply: Decodable {
        struct User: Decodable { var email: String? }
        var access_token: String, refresh_token: String, expires_in: Double, user: User?
    }

    private static func readSession(_ d: Data) throws -> CloudSession {
        guard let r = try? JSONDecoder().decode(Reply.self, from: d) else { throw CloudError.server(0, "") }
        return CloudSession(access: r.access_token, refresh: r.refresh_token, expires: Date().addingTimeInterval(r.expires_in), email: r.user?.email ?? "")
    }

    private static func problem(_ status: Int, _ d: Data, _ path: String) -> CloudError {
        let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
        let code = o?["error_code"] as? String ?? "", text = [code, o?["msg"] as? String, o?["message"] as? String].compactMap { $0 }.joined(separator: " ")
        switch code {
        case "over_email_send_rate_limit", "over_request_rate_limit": return .tooMany
        case "email_address_not_authorized": return .notInvited
        case "email_address_invalid": return .badEmail
        case "otp_disabled", "signup_disabled", "user_not_found": return .noAccount
        case "invalid_credentials": return .badLogin
        case "email_not_confirmed": return .notConfirmed
        case "qr_expired", "qr_bad": return .qrExpired
        case "signed_out": return .signedOut
        case "weak_password": return .weakPassword
        case "user_already_exists", "email_exists": return .exists
        case "validation_failed" where ["signup", "recover", "resend"].contains { path.hasSuffix($0) }: return .badEmail
        default: return status == 429 ? .tooMany : .server(status, text)
        }
    }

    // MARK: Piezas

    private static func randomVerifier() -> String {
        let letters = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        var g = SystemRandomNumberGenerator()
        return String((0..<64).map { _ in letters.randomElement(using: &g)! })
    }

    private static func challenge(_ v: String) -> (String, String) {
        #if canImport(CryptoKit)
        let b = Data(SHA256.hash(data: Data(v.utf8))).base64EncodedString()
        return (b.replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: ""), "s256")
        #else
        return (v, "plain")
        #endif
    }

    static func text(_ d: Date) -> String {
        let ms = Int64((d.timeIntervalSince1970 * 1000).rounded())
        let whole = ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: Double(ms / 1000)))
        return String(whole.dropLast()) + "." + String(format: "%03d", Int(ms % 1000)) + "Z"
    }

    /// El servidor manda de cero a seis decimales.
    static func date(_ s: String) -> Date? {
        guard let dot = s.firstIndex(of: ".") else { return ISO8601DateFormatter().date(from: s) }
        let end = s[s.index(after: dot)...].firstIndex { !$0.isNumber } ?? s.endIndex
        guard let whole = ISO8601DateFormatter().date(from: String(s[..<dot]) + s[end...]), let f = Double("0" + s[dot..<end]) else { return nil }
        return whole.addingTimeInterval(f)
    }

    private struct ProfilePatch: Encodable {
        var name: String, color: Int, tastes: [Title], avatar: AvatarFace?
        enum CodingKeys: String, CodingKey { case name, color, tastes, avatar }
        func encode(to encoder: Encoder) throws { // el avatar va aunque esté vacío, para poder quitarlo
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(name, forKey: .name); try c.encode(color, forKey: .color); try c.encode(tastes, forKey: .tastes); try c.encode(avatar, forKey: .avatar)
        }
    }

    struct WatchRow: Codable {
        var id: String, profile_id: String, video_id: String, title: Title, episode: Episode?, started_at: String, seconds: Int, device: String
        init(_ w: Watch, _ p: UUID) {
            id = w.id.uuidString.lowercased(); profile_id = p.uuidString.lowercased(); video_id = w.videoID; title = w.title; episode = w.episode
            started_at = Cloud.text(w.started); seconds = min(172_800, max(0, w.seconds)); device = String(w.device.prefix(60))
        }
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(id, forKey: .id); try c.encode(profile_id, forKey: .profile_id); try c.encode(video_id, forKey: .video_id); try c.encode(title, forKey: .title)
            try c.encode(episode, forKey: .episode); try c.encode(started_at, forKey: .started_at); try c.encode(seconds, forKey: .seconds); try c.encode(device, forKey: .device)
        }
        var watch: Watch? { UUID(uuidString: id).flatMap { u in Cloud.date(started_at).map { Watch(id: u, videoID: video_id, title: title, episode: episode, started: $0, seconds: seconds, device: device) } } }
    }

    struct LikeRow: Codable {
        var profile_id: String, title_id: String, title: Title, added_at: String, updated_at: String, deleted: Bool, synced_at: String?
        init(_ l: Like, _ p: UUID) {
            profile_id = p.uuidString.lowercased(); title_id = l.title.id; title = l.title; added_at = Cloud.text(l.added); updated_at = Cloud.text(l.updated); deleted = l.deleted
        }
        var like: Like? { Cloud.date(added_at).flatMap { a in Cloud.date(updated_at).map { Like(title: title, added: a, updated: $0, deleted: deleted) } } }
    }

    struct ProgressRow: Codable {
        var profile_id: String, video_id: String, title: Filed, episode: Episode?, position: Double, duration: Double, updated_at: String, deleted: Bool, synced_at: String?
        /// El título con el archivo que se estaba viendo, en el mismo objeto: así la base de datos no cambia.
        struct Filed: Codable {
            var title: Title, file: String?
            enum Keys: String, CodingKey { case file }
            init(_ t: Title, _ f: String?) { title = t; file = f }
            init(from d: Decoder) throws { title = try Title(from: d); file = try? d.container(keyedBy: Keys.self).decode(String.self, forKey: .file) }
            func encode(to e: Encoder) throws { try title.encode(to: e); var c = e.container(keyedBy: Keys.self); try c.encodeIfPresent(file, forKey: .file) }
        }
        init(_ x: Progress, _ p: UUID) {
            profile_id = p.uuidString.lowercased(); video_id = x.videoID; title = Filed(x.title, x.file); episode = x.episode
            position = x.position; duration = x.duration; updated_at = Cloud.text(x.updated); deleted = x.deleted == true
        }
        /// En un envío de varios renglones todos deben traer las mismas columnas, por eso el episodio va aunque esté vacío.
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(profile_id, forKey: .profile_id); try c.encode(video_id, forKey: .video_id); try c.encode(title, forKey: .title); try c.encode(episode, forKey: .episode)
            try c.encode(position, forKey: .position); try c.encode(duration, forKey: .duration); try c.encode(updated_at, forKey: .updated_at); try c.encode(deleted, forKey: .deleted)
        }
        var progress: Progress? {
            Cloud.date(updated_at).map { d in
                var x = Progress(videoID: video_id, title: title.title, episode: episode, position: position, duration: duration, updated: d, file: title.file)
                x.deleted = deleted ? true : nil
                return x
            }
        }
    }
}
