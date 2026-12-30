import SwiftUI
import Security
import LunetaCore

/// Lo que se manda al reproductor.
struct PlayRequest: Identifiable, Hashable {
    var title: Title
    var episode: Episode?
    var version: Version
    var id: String { videoID + version.id }
    var videoID: String { episode?.id ?? title.id }
}

@MainActor @Observable
final class AppModel {
    enum Section: Hashable { case home, catalogs, list, search, history, shelf(String) }
    /// Lo que toca enseñar según lo que falte.
    enum Stage { case signIn, profiles, app }

    var tab: Section = .home
    var playing: PlayRequest?
    /// Hoja de ajustes que se abre desde la barra lateral.
    var settings = false
    /// La cámara para leer el QR de otro aparato.
    var scanning = false
    /// El reproductor que sigue sin pantalla: en la imagen flotante o en la tele.
    private(set) var floating: PlayerModel?

    /// El reproductor en uso, con o sin pantalla.
    weak var current: PlayerModel?

    /// Todo lo que se reproduce entra por aquí: solo hay un video a la vez.
    func play(_ r: PlayRequest) { closeFloating(); playing = r }
    func keepFloating(_ p: PlayerModel) { floating = p }
    func takeFloating() -> PlayerModel? { defer { floating = nil }; return floating }
    func restore() { if let f = floating { playing = f.request } }
    func closeFloating() { floating?.end(); floating = nil }
    private(set) var addon: Addon? = .standard
    /// De dónde sale el addon: el link que pegaste, el que te compartieron con tu cuenta o el de fábrica.
    enum Source { case own, shared, standard }
    private(set) var source = Source.standard
    private(set) var manifest: Manifest?
    private(set) var manifestError: String?
    private(set) var library = Library()
    private var lists: [String: [Title]] = [:]

    // Cuenta
    private(set) var email: String?
    private(set) var guest: Bool
    private(set) var profiles: [Profile]
    private(set) var profile: Profile?
    /// Correo que se está esperando; se guarda por si iOS cierra la app mientras lo buscas.
    private(set) var waiting: Waiting?
    private(set) var lastSync: Date?
    private(set) var syncProblem: String?
    var linkProblem: String?
    private(set) var google = false
    struct Waiting: Codable, Equatable { var email: String; var verifier: String; var sent: Date; var purpose: Cloud.Purpose }
    /// Entró con el botón de un correo de recuperación: falta que escriba la contraseña nueva.
    var needsPassword = false
    /// Solo quien administra Luneta ve el Hub.
    private(set) var isAdmin = false
    private(set) var forYou = ForYou()
    private(set) var forYouReady = false

    @ObservationIgnored private var cloud: Cloud!
    @ObservationIgnored private var syncing = false
    @ObservationIgnored private var left: Date?
    @ObservationIgnored private var again = false
    @ObservationIgnored private var planned: Task<Void, Never>?

    var stage: Stage {
        if email == nil && !guest { return .signIn }
        if email != nil && profile == nil { return .profiles }
        return .app
    }

    init() {
        let d = UserDefaults.standard
        // En las pruebas automáticas la app empieza de cero y el link llega como argumento de arranque.
        if d.bool(forKey: "LunetaLimpio") {
            for s in [Secrets.session, .waiting, .addon, .shared, .stremio] { s.write(nil) }
            for k in ["perfil", "perfiles", "sinCuenta", "gustos"] { d.removeObject(forKey: k) }
            guestTastes = []
            for f in (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasPrefix("biblioteca") { try? FileManager.default.removeItem(at: f) }
        }
        let session: CloudSession? = Secrets.session.value()
        email = session?.email
        guest = d.bool(forKey: "sinCuenta") && session == nil
        profiles = Self.stored("perfiles") ?? []
        // Al abrir siempre se pregunta quién está viendo
        profile = nil
        waiting = Secrets.waiting.value()
        pickAddon()
        stremioLinks = Secrets.stremio.value() ?? [:]
        library = session == nil ? Self.readLibrary(nil) : Library()
        let base = d.string(forKey: "LunetaNube").flatMap(URL.init(string:)) ?? Cloud.home
        cloud = Cloud(base: base, session: session) { [weak self] s in
            Secrets.session.save(s)
            Task { @MainActor in self?.sessionChanged(s) }
        }
    }

    // MARK: Addon

    /// Revisa el link antes de guardarlo.
    func connect(_ link: String) async throws {
        let a = try Addon(link: link), m = try await a.manifest()
        Secrets.addon.write(a.base); await keepAddon(a.base)
        lists = [:]; manifest = m; manifestError = nil; addon = a; source = .own
    }

    /// Quita tu link y vuelve al compartido o al de fábrica.
    func disconnect() async throws {
        if email != nil { try await cloud.saveAddon(nil) }
        addonInAccount = false; Secrets.addon.write(nil); pickAddon(); tab = .home
        Task { await loadManifest() }
    }

    /// El link de aquí ya está en tu cuenta. Si lo quitas en otro aparato, aquí también se quita.
    private var addonInAccount: Bool {
        get { UserDefaults.standard.bool(forKey: "addonDeCuenta") }
        set { UserDefaults.standard.set(newValue, forKey: "addonDeCuenta") }
    }
    /// Si no se pudo, se queda aquí y se intenta la próxima vez.
    private func keepAddon(_ link: String) async {
        guard email != nil else { return }
        do { try await cloud.saveAddon(link); addonInAccount = true } catch { addonInAccount = false }
    }

    private func pickAddon() {
        let old = addon
        func read(_ s: String?) -> Addon? { s.flatMap { try? Addon(link: $0) } }
        if let a = read(UserDefaults.standard.string(forKey: "LunetaLink") ?? Secrets.addon.read()) { addon = a; source = .own }
        else if let a = read(Secrets.shared.read()) { addon = a; source = .shared }
        else { addon = .standard; source = .standard }
        if addon != old { manifest = nil; manifestError = nil; lists = [:] }
    }

    /// Tu link vive en tu cuenta: el de aquí se sube si la cuenta no tenía, y si no tienes uno se usa el compartido con los invitados.
    private func loadShared() async {
        guard email != nil else { return }
        let l: Cloud.Addons
        do { l = try await cloud.addons() } catch { return } // sin conexión se queda como estaba
        guard email != nil else { return }
        let mine = Secrets.addon.read(), before = addon
        if let own = l.own { if own != mine { Secrets.addon.write(own) }; addonInAccount = true }
        else if let mine { if addonInAccount { Secrets.addon.write(nil); addonInAccount = false } else { await keepAddon(mine) } }
        if l.shared != Secrets.shared.read() { Secrets.shared.write(l.shared) }
        pickAddon()
        if addon != before { await loadManifest() }
    }

    func loadManifest(force: Bool = false) async {
        guard let addon, manifest == nil || force else { return }
        manifestError = nil
        do { manifest = try await addon.manifest(); if force { lists = [:] } }
        catch is CancellationError {}
        catch { manifestError = error.localizedDescription }
    }

    func clearLists() { lists = [:] }

    func titles(_ c: CatalogInfo) async throws -> [Title] {
        if let l = lists[c.id] { return l }
        guard let addon = source(of: c) else { return [] }
        let l = try await addon.titles(c)
        if !l.isEmpty { lists[c.id] = l }
        return l
    }

    // MARK: Fotos de géneros y plataformas

    private var today: Int { Calendar.current.ordinality(of: .day, in: .era, for: .now) ?? 0 }
    @ObservationIgnored private var listsDay = 0
    /// Si la app se quedó abierta de un día para otro, las listas se piden otra vez.
    private func newDay() { let d = today; if listsDay != d { if listsDay != 0 { lists = [:] }; listsDay = d } }

    /// La foto de cada género sale de su Top 10 de hoy. Cambia cada día, no se repite entre géneros y se guarda para que salga de inmediato.
    struct Scene: Codable, Equatable { var image: String; var id: String; var day: Int }
    private(set) var art: [String: Scene] = AppModel.stored("fondosGeneros") ?? [:]
    func loadArt(_ g: Genre) async {
        newDay()
        let day = today
        guard art[g.id]?.day != day, let l = try? await titles(Genre.list(g.movies ? .movie : .series, "top", g.id)), art[g.id]?.day != day else { return }
        let used = Set(art.values.filter { $0.day == day }.map(\.id))
        let good = Array(l.filter { $0.background != nil && !used.contains($0.id) }.prefix(5))
        guard !good.isEmpty else { return }
        let t = good[day % good.count]
        withAnimation(.easeInOut(duration: 0.4)) { art[g.id] = Scene(image: t.background!, id: t.id, day: day) }
        Self.store("fondosGeneros", art)
    }

    /// La escena de cada plataforma en Catálogos: algo de su Top 10 de hoy. Cambia cada día y no se repite entre tarjetas.
    struct Cover: Codable, Equatable { var image: String; var title: String }
    private(set) var covers: [String: Cover] = AppModel.stored("portadas") ?? [:]
    @ObservationIgnored private var coverDay = 0

    private func trending(_ s: Shelf) async -> [Title] {
        if s.name != newestName, let c = s.code {
            async let m = try? titles(Genre.list(.movie, "en", c))
            async let t = try? titles(Genre.list(.series, "en", c))
            let a = await m ?? [], b = await t ?? []
            let l = (0..<max(a.count, b.count)).flatMap { i in [a, b].compactMap { i < $0.count ? $0[i] : nil } }
            if l.contains(where: { $0.background != nil }) { return l }
        }
        guard let c = s.lists.last?.catalog else { return [] }
        return (try? await titles(c)) ?? []
    }

    func loadCovers(_ shelves: [Shelf]) async {
        let day = today
        guard !shelves.isEmpty, coverDay != day else { return }
        newDay()
        var lists: [String: [Title]] = [:]
        await withTaskGroup(of: (String, [Title]).self) { g in
            for s in shelves { g.addTask { (s.name, await self.trending(s)) } }
            for await (n, l) in g { lists[n] = l }
        }
        var fresh: [String: Cover] = [:], used = Set<String>()
        for s in shelves {
            let good = Array((lists[s.name] ?? []).filter { $0.background != nil && !used.contains($0.id) }.prefix(6))
            guard !good.isEmpty else { continue }
            let t = good[day % good.count]
            used.insert(t.id); fresh[s.name] = Cover(image: t.background!, title: t.name)
        }
        guard !Task.isCancelled, !fresh.isEmpty else { return }
        withAnimation(.easeInOut(duration: 0.3)) { covers.merge(fresh) { _, n in n } }
        Self.store("portadas", covers)
        if fresh.count == shelves.count { coverDay = day }
    }

    /// Las listas de géneros y categorías siempre salen del addon de fábrica: no todos los addons las tienen.
    func source(of c: CatalogInfo) -> Addon? { c.id.hasPrefix("lun.") ? .standard : addon }

    // MARK: Para ti

    private var guestTastes: [Title] = AppModel.stored("gustos") ?? []
    var tastes: [Title] { profile?.tastes ?? guestTastes }
    @ObservationIgnored private var lastTaste: String?
    @ObservationIgnored private var platformRows: [String: ForYou] = [:]

    func save(tastes t: [Title]) async throws {
        let light = t.prefix(Profile.tasteLimit).map { x in Title(id: x.id, kind: x.kind, name: x.name, poster: x.poster) }
        if var p = profile { p.tastes = light; try await update(p) } else { guestTastes = light; Self.store("gustos", light) }
        await loadForYou()
    }

    /// Se calcula otra vez solo si cambió algo de lo que le gusta.
    func loadForYou(force: Bool = false) async {
        let signals = library.signals(tastes: tastes), known = library.known(tastes: tastes)
        let key = signals.map { "\($0.id)\(Int($0.weight * 4))" }.joined() + "|\(known.count)"
        guard force || key != lastTaste else { return }
        guard signals.contains(where: { $0.weight > 0 }) else { forYou = ForYou(); forYouReady = true; lastTaste = key; platformRows = [:]; return }
        do {
            let f = try await Addon.standard.forYou(signals, known: known)
            guard !Task.isCancelled else { return }
            forYou = f; lastTaste = key; platformRows = [:]
        } catch is CancellationError { return } catch {} // se queda lo que había
        forYouReady = true
    }

    /// Si ves más series que películas.
    var moreSeries: Bool {
        let seen = library.progress.prefix(20).map(\.title.kind)
        return seen.filter { $0 == .series }.count > seen.filter { $0 == .movie }.count
    }

    func forYou(on platform: String) async -> ForYou {
        if let f = platformRows[platform] { return f }
        let signals = library.signals(tastes: tastes)
        guard signals.contains(where: { $0.weight > 0 }), let f = try? await Addon.standard.forYou(signals, known: library.known(tastes: tastes), platform: platform) else { return ForYou() }
        platformRows[platform] = f
        return f
    }

    // MARK: Aparatos, historial y Hub

    private static let deviceID: UUID = {
        // También va en el llavero: así es el mismo aparato aunque borren y vuelvan a poner la app
        let u = (Secrets.device.read() ?? UserDefaults.standard.string(forKey: "aparato")).flatMap(UUID.init(uuidString:)) ?? UUID()
        UserDefaults.standard.set(u.uuidString, forKey: "aparato")
        if Secrets.device.read() != u.uuidString { Secrets.device.write(u.uuidString) }
        return u
    }()
    var thisDevice: UUID { Self.deviceID }
    var deviceName: String { Here.device }
    @ObservationIgnored private var checkedIn = Date.distantPast

    private func checkIn(force: Bool = false) async {
        guard email != nil, force || Date().timeIntervalSince(checkedIn) > 600 else { return }
        let app = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        do { isAdmin = try await cloud.touch(device: thisDevice, kind: deviceName, system: Here.system, app: app, profile: profile?.id); checkedIn = Date() }
        catch CloudError.blocked {
            // Bloqueado desde el Hub: tampoco se queda con el link para reproducir
            closeFloating(); playing = nil; closeStremio(); Secrets.addon.write(nil); Secrets.shared.write(nil); pickAddon()
            email = nil; isAdmin = false; linkProblem = CloudError.blocked.localizedDescription
        } catch {}
    }

    /// Solo con cuenta: sin ella no se guarda historial.
    func log(_ w: Watch) { guard profile != nil else { return }; library.log(w); changed(soon: 30) }

    func devices() async throws -> [Device] { try await cloud.devices() }
    func close(_ d: Device, of user: UUID? = nil) async throws { try await cloud.close(device: d.id, of: user) }
    func history(before: Date? = nil) async throws -> [Watch] {
        guard let p = profile else { return [] }
        let seen = Array(library.watches.values)
        if !seen.isEmpty, (try? await cloud.add(seen, to: p.id)) != nil { library.confirm(seen); saveLibrary() }
        return try await cloud.history(p.id, before: before)
    }
    func deleteHistory(_ id: UUID? = nil) async throws { if let p = profile { try await cloud.deleteHistory(p.id, id) } }
    var hub: Cloud { cloud }

    // MARK: Entrar con el teléfono (QR)

    /// El QR de otro aparato que está esperando respuesta.
    var invite: Invite?

    func peek(_ i: Invite) async throws -> String { try await cloud.qrPeek(code: i.code) }

    /// Deja entrar al otro aparato. Si aquí tienes tu propio link, se lo pasa cifrado: el servidor no lo puede leer.
    func approve(_ i: Invite) async throws -> (kind: String, withLink: Bool) {
        let box = source == .own ? Secrets.addon.read().flatMap { LinkBox.seal($0, for: i) } : nil
        return (try await cloud.qrApprove(code: i.code, box: box), box != nil)
    }

    func start(_ t: Ticket) async throws { try await cloud.qrStart(code: t.code, secret: t.secret, kind: Here.device) }

    /// true cuando el teléfono ya dijo que sí y este aparato quedó adentro.
    func claim(_ t: Ticket) async throws -> Bool {
        guard let pass = try await cloud.qrClaim(code: t.code, secret: t.secret) else { return false }
        if let b = pass.box, let link = LinkBox.open(b, with: t), let a = try? Addon(link: link) { Secrets.addon.write(a.base); pickAddon() }
        await entered(pass.email)
        await loadManifest()
        return true
    }

    // MARK: Plataformas

    /// Lo que empezaste antes de que la app guardara de qué plataforma es cada título.
    private var learned: [String: [String]] = [:]

    func platforms(of t: Title) -> [String] { t.platforms.isEmpty ? learned[t.id] ?? [] : t.platforms }

    func learnPlatforms() async {
        guard let addon else { return }
        for t in library.continueWatching.prefix(20).map(\.title) where t.platforms.isEmpty && learned[t.id] == nil {
            guard !Task.isCancelled else { return }
            if let full = try? await addon.details(kind: t.kind, id: t.id) { learned[t.id] = full.platforms }
        }
    }

    // MARK: Mi lista y progreso

    func isLiked(_ t: Title) -> Bool { library.isLiked(t.id) }
    func toggleLike(_ t: Title) { library.toggleLike(t); changed(soon: 2) }
    func restoreLike(_ t: Title) { library.restoreLike(t); changed(soon: 2) }
    func save(_ p: LunetaCore.Progress) { library.save(p); changed(soon: 30) }
    func forget(_ t: Title) { library.forget(titleID: t.id); changed(soon: 2) }

    private func changed(soon seconds: Double) { saveLibrary(); plan(after: seconds) }

    private static let folder: URL = {
        let dir = URL.applicationSupportDirectory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    /// Cada perfil tiene su archivo; sin cuenta se usa "biblioteca.json".
    private static func file(_ p: Profile?) -> URL { folder.appending(path: p.map { "biblioteca-\($0.id.uuidString).json" } ?? "biblioteca.json") }

    private static func readLibrary(_ p: Profile?) -> Library {
        guard let d = try? Data(contentsOf: file(p)) else { return Library() }
        return (try? JSONDecoder().decode(Library.self, from: d)) ?? Library()
    }

    private func saveLibrary() {
        guard let d = try? JSONEncoder().encode(library) else { return }
        try? d.write(to: Self.file(profile), options: .atomic)
    }

    // MARK: Entrar y salir

    func useWithoutAccount() {
        UserDefaults.standard.set(true, forKey: "sinCuenta"); Self.store("perfil", Profile?.none)
        guest = true; profile = nil; library = Self.readLibrary(nil); linkProblem = nil
    }
    func leaveGuest() { UserDefaults.standard.removeObject(forKey: "sinCuenta"); guest = false }

    private static func clean(_ mail: String) -> String { mail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    private func wait(_ mail: String, _ verifier: String, _ purpose: Cloud.Purpose) {
        waiting = Waiting(email: mail, verifier: verifier, sent: Date(), purpose: purpose); Secrets.waiting.save(waiting); linkProblem = nil
    }

    func signUp(_ address: String, password: String) async throws {
        let mail = Self.clean(address)
        if let v = try await cloud.signUp(email: mail, password: password) { wait(mail, v, .signup) } else { await entered(mail) }
    }

    func signIn(_ address: String, password: String) async throws {
        let mail = Self.clean(address)
        do { try await cloud.signIn(email: mail, password: password); await entered(mail) }
        catch CloudError.notConfirmed { wait(mail, try await cloud.resend(email: mail), .signup) } // le falta el código
    }

    func recover(_ address: String) async throws { let mail = Self.clean(address); wait(mail, try await cloud.recover(email: mail), .recovery) }

    func resend() async throws {
        guard let w = waiting else { return }
        wait(w.email, w.purpose == .signup ? try await cloud.resend(email: w.email) : try await cloud.recover(email: w.email), w.purpose)
    }

    func forgetEmail() { waiting = nil; Secrets.waiting.write(nil); linkProblem = nil }

    /// En una recuperación se guarda la contraseña nueva antes de pasar.
    func enter(code: String, password: String) async throws {
        guard let w = waiting else { return }
        if w.purpose == .recovery, password.count < Cloud.shortest { throw CloudError.weakPassword }
        try await cloud.enter(email: w.email, code: code, for: w.purpose)
        if w.purpose == .recovery { do { try await cloud.setPassword(password) } catch { needsPassword = true } }
        await entered(w.email)
    }

    func setPassword(_ p: String) async throws { try await cloud.setPassword(p); needsPassword = false }

    /// El botón de Google solo sale cuando ya está activado en el servidor.
    func checkGoogle() async { if !google, let on = try? await cloud.hasGoogle() { google = on } }

    /// open muestra la página de Google y regresa la dirección con la que vuelve a la app.
    func enterWithGoogle(_ open: (URL) async throws -> URL) async throws {
        let (page, verifier) = await cloud.googlePage()
        try await cloud.enter(link: try await open(page), verifier: verifier, otherwise: .googleFailed)
        await entered(nil)
    }

    /// El botón del correo.
    func open(_ link: URL) async {
        guard link.scheme == "luneta" else { return }
        if let i = Invite(link) { // el QR de una tele, leído con la cámara del teléfono
            invite = i
            if email == nil { linkProblem = "Primero entra a tu cuenta aquí. En cuanto entres te preguntamos por el otro aparato." }
            return
        }
        guard email == nil else { return }
        guard let w = waiting else { linkProblem = CloudError.badLink.localizedDescription; return }
        do { try await cloud.enter(link: link, verifier: w.verifier); needsPassword = w.purpose == .recovery; await entered(w.email) }
        catch { linkProblem = error.localizedDescription }
    }

    private func entered(_ mail: String?) async {
        forgetEmail(); leaveGuest()
        profiles = []; profile = nil; library = Library()
        let known = await cloud.email
        email = mail ?? known ?? ""
        await checkIn(force: true)
        guard email != nil else { return }
        await loadShared()
        try? await loadProfiles()
    }

    /// Avisa el servicio de cuentas: la sesión se renovó o se acabó.
    private func sessionChanged(_ s: CloudSession?) {
        guard s == nil, email != nil else { return }
        // La cerraron o venció: el link compartido no se queda en el aparato
        if addonInAccount { Secrets.addon.write(nil); addonInAccount = false }
        Secrets.shared.write(nil); pickAddon()
        isAdmin = false; email = nil; planned?.cancel(); planned = nil; syncProblem = nil; lastSync = nil
    }

    func signOut(force: Bool = false) async throws {
        if !force, library.hasPending { await sync(); if library.hasPending { throw CloudError.offline } }
        let gone = profiles
        await cloud.signOut()
        clearAccount(gone)
    }

    /// Lo de la cuenta no se queda en el teléfono. El link del addon solo se queda si no se había guardado en la cuenta.
    private func clearAccount(_ gone: [Profile]) {
        planned?.cancel(); planned = nil; closeStremio()
        for p in Set(gone + [profile].compactMap { $0 }) { try? FileManager.default.removeItem(at: Self.file(p)) }
        if addonInAccount { Secrets.addon.write(nil); addonInAccount = false }
        Secrets.shared.write(nil); pickAddon()
        isAdmin = false; needsPassword = false; forYou = ForYou(); forYouReady = false; lastTaste = nil
        email = nil; profile = nil; profiles = []; library = Self.readLibrary(nil); lastSync = nil; syncProblem = nil; tab = .home
        Self.store("perfil", Profile?.none); Self.store("perfiles", Profile?.none)
    }

    // MARK: Perfiles

    func loadProfiles() async throws {
        let p = try await cloud.profiles()
        guard email != nil else { return }
        profiles = p; Self.store("perfiles", p)
        if let mine = profile {
            if let now = p.first(where: { $0.id == mine.id }) { if now != mine { profile = now; Self.store("perfil", now) } }
            else { try? FileManager.default.removeItem(at: Self.file(mine)); switchProfile() } // lo borraron desde otro aparato
        }
    }

    func choose(_ p: Profile) {
        library = Self.readLibrary(p); profile = p; tab = .home; lastSync = nil
        forYou = ForYou(); forYouReady = false; lastTaste = nil
        // La primera vez, lo que ya estaba en el teléfono pasa a este perfil.
        let old = Self.readLibrary(nil)
        if !old.isEmpty { library.adopt(old); try? FileManager.default.removeItem(at: Self.file(nil)) }
        saveLibrary(); Self.store("perfil", p)
        checkedIn = .distantPast // para que el Hub sepa con qué perfil está este aparato
        plan(after: 0)
    }

    func switchProfile() {
        if library.hasPending, let p = profile { let c = library.pending; Task { if (try? await cloud.push(c, to: p.id)) != nil { confirm(c, for: p) } } }
        planned?.cancel(); planned = nil
        profile = nil; library = Library(); Self.store("perfil", Profile?.none)
    }

    /// Si la app se quedó abierta atrás un buen rato, al volver también pregunta. Con algo en la tele o en la imagen flotante, no.
    func away() { left = .now }
    func back() {
        defer { left = nil }
        if let left, Date.now.timeIntervalSince(left) > 600, email != nil, profile != nil, playing == nil, floating == nil { settings = false; scanning = false; switchProfile() }
    }

    private func confirm(_ c: Changes, for p: Profile) {
        if profile?.id == p.id { library.confirm(c); saveLibrary(); return }
        guard FileManager.default.fileExists(atPath: Self.file(p).path) else { return }
        var l = Self.readLibrary(p); l.confirm(c)
        if let d = try? JSONEncoder().encode(l) { try? d.write(to: Self.file(p), options: .atomic) }
    }

    func add(_ p: Profile) async throws { try await cloud.add(p); try? await loadProfiles(); if !profiles.contains(p) { profiles.append(p) } }
    func update(_ p: Profile) async throws { try await cloud.update(p, photo: p.photo != profiles.first { $0.id == p.id }?.photo); try await loadProfiles() }
    func delete(_ p: Profile) async throws {
        try await cloud.delete(p)
        try? FileManager.default.removeItem(at: Self.file(p))
        profiles.removeAll { $0.id == p.id }; Self.store("perfiles", profiles)
        unlinkStremio(p.id.uuidString)
    }

    private static func stored<T: Decodable>(_ key: String) -> T? { UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    private static func store<T: Encodable>(_ key: String, _ v: T?) { UserDefaults.standard.set(v.flatMap { try? JSONEncoder().encode($0) }, forKey: key) }

    // MARK: Stremio

    /// El permiso para leer tu cuenta de Stremio. Es de un perfil y se queda en el llavero de este aparato; lo que trae sí viaja con tu cuenta.
    struct StremioLink: Codable { var key: String; var email: String; var last: Date? }
    struct StremioResult: Equatable { var titles: Int, going: Int }
    private var stremioLinks: [String: StremioLink] = [:]
    private var stremioSpot: String { profile?.id.uuidString ?? "sin" }
    var stremio: StremioLink? { stremioLinks[stremioSpot] }
    private(set) var stremioBusy = false

    /// true cuando ya lo aceptaste en Stremio.
    func claimStremio(_ c: Stremio.Code) async throws -> Bool {
        let spot = stremioSpot
        guard let key = try await Stremio.claim(c) else { return false }
        let mail = (try? await Stremio.email(key)) ?? ""
        stremioLinks[spot] = StremioLink(key: key, email: mail); Secrets.stremio.save(stremioLinks)
        return true
    }

    /// Junta lo visto allá con lo de este perfil; en cada episodio gana lo más reciente. all: todo, no solo lo nuevo.
    @discardableResult
    func importStremio(all: Bool = true) async throws -> StremioResult {
        guard let l = stremio, !stremioBusy else { return StremioResult(titles: 0, going: 0) }
        stremioBusy = true; defer { stremioBusy = false }
        let spot = stremioSpot, start = Date()
        do {
            var items = try await Stremio.items(l.key)
            if !all, let last = l.last { items = items.filter { $0.seen > last.addingTimeInterval(-2 * 86400) } }
            let there = await Stremio.library(items)
            try Task.checkCancellation()
            guard spot == stremioSpot, stremio?.key == l.key else { throw CancellationError() }
            stremioLinks[spot]?.last = start; Secrets.stremio.save(stremioLinks)
            library.adopt(there); changed(soon: 1)
            await loadForYou()
            let mine = Set(library.continueWatching.map(\.title.id))
            return StremioResult(titles: Set(there.progress.map(\.title.id)).count, going: there.continueWatching.filter { mine.contains($0.title.id) }.count)
        } catch Stremio.Failure.closed { unlinkStremio(spot); throw Stremio.Failure.closed }
    }

    /// Al abrir la app trae lo nuevo, cuando mucho cada media hora.
    func refreshStremio() async {
        guard let l = stremio, let last = l.last, Date().timeIntervalSince(last) > 1800 else { return }
        _ = try? await importStremio(all: false)
    }

    func unlinkStremio(_ spot: String? = nil) {
        guard let l = stremioLinks.removeValue(forKey: spot ?? stremioSpot) else { return }
        Secrets.stremio.save(stremioLinks.isEmpty ? nil : stremioLinks)
        Task { await Stremio.close(l.key) }
    }
    /// Al salir de la cuenta no se queda ningún permiso de sus perfiles.
    private func closeStremio() { for k in Array(stremioLinks.keys) where k != "sin" { unlinkStremio(k) } }

    // MARK: Sincronizar

    func syncSoon() { plan(after: 1) }

    /// Junta varios cambios en un solo envío. Un cambio con prisa adelanta al que estaba esperando.
    private func plan(after seconds: Double) {
        guard email != nil, profile != nil else { return }
        if planned != nil, seconds > 5 { return }
        planned?.cancel()
        planned = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self else { return }
            planned = nil
            await sync()
        }
    }

    /// Baja lo nuevo, lo junta con lo del teléfono y sube lo que falte. Sin internet no pasa nada: se intenta después.
    func sync() async {
        guard email != nil, let p = profile else { return }
        if syncing { again = true; return }
        syncing = true
        defer { syncing = false; if again { again = false; plan(after: 0) } }
        do {
            try await loadProfiles()
            guard profile?.id == p.id else { return }
            await checkIn()
            await loadShared()
            let news = try await cloud.pull(p.id, since: library.cursor)
            guard profile?.id == p.id else { return }
            library.merge(news); saveLibrary()
            let out = library.pending
            if !out.isEmpty { try await cloud.push(out, to: p.id); confirm(out, for: p) }
            let seen = Array(library.watches.values)
            if !seen.isEmpty { try await cloud.add(seen, to: p.id); if profile?.id == p.id { library.confirm(seen); saveLibrary() } }
            lastSync = Date(); syncProblem = nil
        } catch is CancellationError {} catch { syncProblem = error.localizedDescription }
    }
}

/// El link privado y la sesión van en el llavero, no en los ajustes.
enum Secrets: String {
    case stremio, addon, shared = "compartido", session = "sesion", waiting = "espera", device = "aparato"

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "mx.kevenloya.luneta", kSecAttrAccount as String: rawValue]
    }

    #if os(macOS)
    // Todo en una sola entrada: macOS pide permiso por cada una cuando la app se actualiza.
    private static let entry: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "mx.kevenloya.luneta", kSecAttrAccount as String: "todo", kSecAttrLabel as String: "Luneta"]
    nonisolated(unsafe) private static var all: [String: Data] = [:]

    /// Lee el llavero antes de abrir la app. Tras una actualización macOS pide permiso; sin "ask" no se le pregunta nada y regresa false.
    static func unlock(ask: Bool) -> Bool {
        SecKeychainSetUserInteractionAllowed(ask)
        defer { SecKeychainSetUserInteractionAllowed(true) }
        var q = entry; q[kSecReturnData as String] = true
        var out: CFTypeRef?
        switch SecItemCopyMatching(q as CFDictionary, &out) {
        case errSecSuccess: all = (out as? Data).flatMap { try? JSONDecoder().decode([String: Data].self, from: $0) } ?? [:]; return true
        case errSecItemNotFound: return true
        default: return false
        }
    }
    /// Olvida lo guardado para entrar de nuevo.
    static func reset() { SecItemDelete(entry as CFDictionary); all = [:] }
    private static let turn = NSLock()

    private func data() -> Data? { Self.turn.withLock { Self.all[rawValue] } }

    private func put(_ d: Data?) {
        Self.turn.withLock {
            guard Self.all[rawValue] != d else { return }
            Self.all[rawValue] = d
            guard let v = try? JSONEncoder().encode(Self.all) else { return }
            if SecItemUpdate(Self.entry as CFDictionary, [kSecValueData as String: v] as CFDictionary) != errSecSuccess {
                SecItemDelete(Self.entry as CFDictionary)
                var q = Self.entry; q[kSecValueData as String] = v
                SecItemAdd(q as CFDictionary, nil)
            }
        }
    }
    #else
    private func data() -> Data? {
        var q = query; q[kSecReturnData as String] = true
        var out: CFTypeRef?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    private func put(_ d: Data?) {
        SecItemDelete(query as CFDictionary)
        guard let d else { return }
        var q = query
        q[kSecValueData as String] = d
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }
    #endif

    func read() -> String? { data().flatMap { String(data: $0, encoding: .utf8) } }
    func write(_ value: String?) { put(value.map { Data($0.utf8) }) }
    func value<T: Decodable>() -> T? { data().flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    func save<T: Encodable>(_ v: T?) { put(v.flatMap { try? JSONEncoder().encode($0) }) }
}
