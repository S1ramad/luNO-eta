import SwiftUI
import AuthenticationServices
import LunetaCore

/// Botón blanco grande de las pantallas de entrada.
struct BigButton: View {
    var text: String
    var busy = false
    var off = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            Group { if busy { ProgressView().tint(Color.fondo) } else { Text(text).font(.system(size: 17, weight: .semibold)) } }
                .foregroundStyle(Color.fondo).frame(maxWidth: .infinity).frame(height: 52).background(.white, in: .capsule)
        }
        .buttonStyle(.plain).disabled(busy || off).opacity(off ? 0.5 : 1)
    }
}

struct Brand: View {
    var title: String
    var text: String
    var body: some View {
        let main = title == "luNO-eta", side: CGFloat = main ? 128 : 72
        brandImage.resizable().frame(width: side, height: side).clipShape(.rect(cornerRadius: side * 0.23, style: .continuous)).accessibilityHidden(true)
        Text(title).font(.system(size: 36, weight: .bold)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
        Text(text).font(.system(size: 17)).foregroundStyle(Color.suave).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Entrar

struct SignInView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.webAuthenticationSession) private var web
    private enum Step { case start, create, signIn, forgot, phone }
    private enum Field { case email, password, code }
    @State private var step = Step.start
    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var busy = false
    @State private var error: String?
    @State private var privacy = false
    @FocusState private var focus: Field?

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(spacing: 14) {
                    if let w = model.waiting { check(w) } else {
                        switch step {
                        case .start: start
                        case .create: form("Crear cuenta", "Escribe tu correo y escoge una contraseña de al menos \(Cloud.shortest) caracteres.", "Crear cuenta") { try await model.signUp(email, password: password) }
                        case .signIn: form("Iniciar sesión", "Escribe el correo y la contraseña de tu cuenta.", "Entrar") { try await model.signIn(email, password: password) }
                        case .phone: PhoneSignIn()
                        case .forgot: form("Recuperar contraseña", "Te mandamos un código a tu correo para que pongas una nueva.", "Mandar código") { password = ""; try await model.recover(email) }
                        }
                    }
                }
                .frame(maxWidth: 460).padding(24).padding(.top, inside ? 40 : 0).frame(maxWidth: .infinity, minHeight: g.size.height)
            }
        }
        .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        .background(Color.fondo)
        .overlay(alignment: .topLeading) {
            if inside {
                Button(action: back) { RoundGlassLabel(icon: "chevron.left") }.buttonStyle(.plain).padding(.leading, 16).padding(.top, 6)
                    .accessibilityLabel("Regresar").accessibilityIdentifier("regresar")
            }
        }
        .animation(.snappy, value: model.waiting).animation(.snappy, value: step)
        .task { await model.checkGoogle() }
        .sheet(isPresented: $privacy) { PrivacyView() }
    }

    private var inside: Bool { model.waiting != nil || step != .start }

    private func back() {
        focus = nil; error = nil; model.linkProblem = nil; code = ""
        if let w = model.waiting { email = w.email; step = w.purpose == .signup ? .create : .forgot; model.forgetEmail() }
        else if step == .forgot { step = .signIn }
        else { step = .start; password = "" }
    }

    private func go(_ s: Step) { step = s; error = nil; model.linkProblem = nil }

    @ViewBuilder private var start: some View {
        Brand(title: "luNO-eta", text: "Con tu cuenta tienes Mi lista y Seguir viendo en todos tus aparatos.")
        BigButton(text: "Crear cuenta", off: busy) { go(.create) }.accessibilityIdentifier("crear-cuenta").padding(.top, 26)
        second("Iniciar sesión") { go(.signIn) }.accessibilityIdentifier("iniciar-sesion")
        if Here.isBig { second("Entrar con tu teléfono") { go(.phone) }.accessibilityIdentifier("con-telefono") }
        if model.google { second("Continuar con Google", action: withGoogle).accessibilityIdentifier("google") }
        problem
        Button("Usar sin cuenta") { model.useWithoutAccount() }.font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap()).accessibilityIdentifier("sin-cuenta")
        Button("Qué guardamos de ti") { privacy = true }.font(.system(size: 14)).foregroundStyle(Color.suave).buttonStyle(TextTap())
    }

    @ViewBuilder private func form(_ title: String, _ text: String, _ button: String, _ work: @escaping () async throws -> Void) -> some View {
        let withPassword = step != .forgot
        let ready = email.contains("@") && (!withPassword || password.count >= (step == .create ? Cloud.shortest : 1))
        Brand(title: title, text: text)
        TextField("Tu correo", text: $email).emailKeys().textContentType(.username).field().focused($focus, equals: .email)
            .submitLabel(withPassword ? .next : .go).onSubmit { if withPassword { focus = .password } else if ready { run(work) } }.accessibilityIdentifier("correo").padding(.top, 18)
        if withPassword {
            PasswordField(text: $password, isNew: step == .create).focused($focus, equals: .password).submitLabel(.go).onSubmit { if ready { run(work) } }
        }
        problem
        BigButton(text: button, busy: busy, off: !ready) { run(work) }.accessibilityIdentifier("mandar")
        switch step {
        case .signIn: link("Olvidé mi contraseña") { go(.forgot) }; link("Crear una cuenta") { go(.create) }
        case .create: link("Ya tengo cuenta") { go(.signIn) }
        default: EmptyView()
        }
    }

    @ViewBuilder private func check(_ w: AppModel.Waiting) -> some View {
        let recovery = w.purpose == .recovery
        let ready = code.filter(\.isNumber).count >= 6 && (!recovery || password.count >= Cloud.shortest)
        let send = { run { try await model.enter(code: code, password: password) } }
        Image(systemName: "envelope.badge.fill").font(.system(size: 54)).symbolRenderingMode(.palette).foregroundStyle(Color.coral, .white).padding(.bottom, 6).accessibilityHidden(true)
        Text("Escribe el código").font(.system(size: 32, weight: .bold)).accessibilityAddTraits(.isHeader)
        Text("Te mandamos un código a **\(w.email)**. Si no lo ves, revisa el correo no deseado.").font(.system(size: 17)).foregroundStyle(Color.suave).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        TextField("Código", text: $code).codeKeys().textContentType(.oneTimeCode).font(.system(size: 22, weight: .semibold).monospacedDigit()).multilineTextAlignment(.center).field()
            .focused($focus, equals: .code).accessibilityIdentifier("codigo").padding(.top, 14)
        if recovery { PasswordField(text: $password, isNew: true, label: "Contraseña nueva").focused($focus, equals: .password) }
        problem
        BigButton(text: recovery ? "Guardar y entrar" : "Confirmar", busy: busy, off: !ready, action: send).accessibilityIdentifier("mandar-codigo")
        TimelineView(.periodic(from: .now, by: 1)) { t in
            let left = 60 - Int(t.date.timeIntervalSince(w.sent))
            Button(left > 0 ? "Mandar otro código (\(left))" : "Mandar otro código") { run { try await model.resend(); code = "" } }
                .disabled(left > 0 || busy).monospacedDigit().font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap())
        }
    }

    @ViewBuilder private var problem: some View {
        if let t = error ?? model.linkProblem { Text(t).font(.system(size: 14)).foregroundStyle(Color.coral).multilineTextAlignment(.center).accessibilityIdentifier("problema") }
    }

    private func link(_ text: String, _ action: @escaping () -> Void) -> some View { Button(text, action: action).font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap()) }

    private func second(_ text: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).font(.system(size: 17, weight: .semibold)).frame(maxWidth: .infinity).frame(height: 52).background(.white.opacity(0.13), in: .capsule)
        }
        .buttonStyle(.plain).disabled(busy)
    }

    private func withGoogle() {
        run {
            do { try await model.enterWithGoogle { try await web.authenticate(using: $0, callbackURLScheme: "luneta") } }
            catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} // cerró la página
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = nil; model.linkProblem = nil; focus = nil
        Task { do { try await work() } catch { self.error = error.localizedDescription }; busy = false }
    }
}

extension View {
    func field() -> some View {
        textFieldStyle(.plain).noCaps().autocorrectionDisabled().padding(.horizontal, 18).frame(height: 56).background(.white.opacity(0.1), in: .capsule)
    }
}

/// Contraseña con ojito para verla.
struct PasswordField: View {
    @Binding var text: String
    var isNew: Bool
    var label = "Contraseña"
    @State private var show = false
    var body: some View {
        HStack {
            Group { if show { TextField(label, text: $text) } else { SecureField(label, text: $text) } }
                .textContentType(isNew ? .newPassword : .password).accessibilityIdentifier("contrasena")
            Button { show.toggle() } label: { Image(systemName: show ? "eye.slash" : "eye").foregroundStyle(Color.suave).frame(width: 44, height: 44) }.buttonStyle(.plain).accessibilityLabel(show ? "Ocultar contraseña" : "Ver contraseña")
        }
        .padding(.trailing, -12).field()
    }
}

/// Poner o cambiar la contraseña con la sesión abierta.
struct PasswordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Text("Usa al menos \(Cloud.shortest) caracteres. Con ella entras en tus otros aparatos.").font(.system(size: 16)).foregroundStyle(Color.suave).multilineTextAlignment(.center)
                PasswordField(text: $text, isNew: true, label: "Contraseña nueva")
                if let error { Text(error).font(.system(size: 14)).foregroundStyle(Color.coral).multilineTextAlignment(.center) }
                BigButton(text: "Guardar", busy: busy, off: text.count < Cloud.shortest) { save() }.accessibilityIdentifier("guardar-contrasena")
                Spacer(minLength: 0)
            }
            .frame(maxWidth: 460).padding(24)
            .navigationTitle("Contraseña").inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { model.needsPassword = false; dismiss() } } }
        }
        .presentationDetents([.medium, .large]).sheetSize(480, 320)
    }
    private func save() { busy = true; error = nil; Task { do { try await model.setPassword(text); dismiss() } catch { self.error = error.localizedDescription }; busy = false } }
}

struct PrivacyView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Rows {
                Section("Qué se guarda en tu cuenta") {
                    Label("Tu correo, para que puedas entrar", systemImage: "envelope")
                    Label("Los nombres y colores de tus perfiles", systemImage: "person.2")
                    Label("Mi lista, tus gustos y tu historial, con fecha y hora", systemImage: "heart")
                    Label("Los aparatos donde usas la cuenta: tipo, sistema y última vez", systemImage: "iphone")
                    Label("El link de tu addon, si pegaste uno, para que llegue a tus otros aparatos", systemImage: "key")
                    Label("Si vinculas Stremio, lo que ya viste allá pasa a tu perfil", systemImage: "link")
                }
                Section("Qué no se guarda") {
                    Label("Tu contraseña de Stremio: nunca la vemos, y el permiso se queda en este aparato", systemImage: "link")
                    Label("Tu contraseña como la escribes: solo se guarda una versión que no se puede leer", systemImage: "lock")
                }
                Section { Text("Los datos están en Supabase, en Estados Unidos. Solo tu cuenta puede leerlos desde la app. Quien administra luNO-eta ve en su Hub tu correo, tus aparatos y cuándo entraste, pero no qué ves. También tiene acceso técnico a la base de datos. No hay anuncios ni se venden tus datos.") }
                Section { Text("Puedes borrar tu historial cuando quieras en Ajustes. Para borrar tu cuenta completa, pídeselo a quien te invitó.") }
            }
            .navigationTitle("Tus datos").inlineTitle()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } } }
        }
        .sheetSize(560, 620)
    }
}

// MARK: Perfiles

extension Profile {
    static let colors: [Color] = [
        Color(red: 1, green: 0.435, blue: 0.42), Color(red: 1, green: 0.66, blue: 0.3), Color(red: 0.98, green: 0.83, blue: 0.36), Color(red: 0.45, green: 0.83, blue: 0.55),
        Color(red: 0.36, green: 0.8, blue: 0.85), Color(red: 0.42, green: 0.62, blue: 1), Color(red: 0.68, green: 0.55, blue: 1), Color(red: 1, green: 0.55, blue: 0.78),
    ]
    var tint: Color { Self.colors[min(max(0, color), Self.colors.count - 1)] }
}

struct Avatar: View {
    var profile: Profile
    var size: CGFloat
    var body: some View {
        Circle().fill(profile.tint.gradient)
            .overlay { if let d = profile.shot, let i = PlatformPhoto(data: d) { photo(i).resizable().scaledToFill().frame(width: size, height: size).clipShape(.circle) } else if let f = profile.avatar { ProfileDrawing(face: f).clipShape(.circle) } else { Text(profile.name.trimmingCharacters(in: .whitespaces).prefix(1).uppercased()).font(.system(size: size * 0.44, weight: .bold, design: .rounded)).foregroundStyle(Color.fondo) } }
            .frame(width: size, height: size).accessibilityHidden(true)
    }
}

#if os(macOS)
typealias PlatformPhoto = NSImage
private func photo(_ i: NSImage) -> Image { Image(nsImage: i) }
#else
typealias PlatformPhoto = UIImage
private func photo(_ i: UIImage) -> Image { Image(uiImage: i) }
#endif

struct ProfilesView: View {
    @Environment(AppModel.self) private var model
    @State private var editing = false
    @State private var form: Profile?
    @State private var loading = false
    @State private var error: String?

    var body: some View {
        GeometryReader { g in ScrollView {
            VStack(spacing: 34) {
                Text(editing ? "Editar perfiles" : "¿Quién está viendo?").font(.system(size: 30, weight: .bold)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                if loading, model.profiles.isEmpty { ProgressView().controlSize(.large).frame(height: 200) }
                else if let error, model.profiles.isEmpty { Problem(text: error) { Task { await load() } } }
                else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 124, maximum: 170), spacing: 20)], spacing: 28) {
                        ForEach(model.profiles) { p in
                            Button { if editing { form = p } else { model.choose(p) } } label: {
                                tile(p.name) { Avatar(profile: p, size: 108).overlay { if editing { Circle().fill(.black.opacity(0.45)); Image(systemName: "pencil").font(.system(size: 30, weight: .semibold)) } } }
                            }
                            .buttonStyle(.plain).accessibilityLabel(editing ? "Editar a \(p.name)" : p.name).accessibilityIdentifier("perfil")
                        }
                        if model.profiles.count < Profile.limit, !editing {
                            Button { form = Profile(name: "", color: model.profiles.count % Profile.colors.count) } label: {
                                tile("Agregar") { Circle().fill(.white.opacity(0.1)).frame(width: 108, height: 108).overlay { Image(systemName: "plus").font(.system(size: 34, weight: .medium)).foregroundStyle(Color.suave) } }
                            }
                            .buttonStyle(.plain).accessibilityLabel("Agregar perfil").accessibilityIdentifier("agregar-perfil")
                        }
                    }
                    .frame(maxWidth: 560)
                    if !model.profiles.isEmpty {
                        Button { withAnimation(.snappy) { editing.toggle() } } label: {
                            Text(editing ? "Listo" : "Editar").font(.system(size: 17, weight: .semibold)).padding(.horizontal, 24).frame(height: 46).contentShape(.capsule).glass(.capsule)
                        }
                        .buttonStyle(.plain).accessibilityIdentifier("editar-perfiles")
                    }
                }
            }
            .padding(24).frame(maxWidth: .infinity, minHeight: g.size.height)
        }}
        .scrollBounceBehavior(.basedOnSize).background(Color.fondo)
        .task { await load() }
        .sheet(item: $form) { p in ProfileForm(profile: p, isNew: !model.profiles.contains { $0.id == p.id }) }
    }

    private func tile(_ name: String, @ViewBuilder _ circle: () -> some View) -> some View {
        VStack(spacing: 10) { circle(); Text(name).font(.system(size: 16, weight: .medium)).lineLimit(1) }.contentShape(.rect)
    }

    private func load() async {
        loading = true; error = nil
        do { try await model.loadProfiles() } catch is CancellationError {} catch { self.error = error.localizedDescription }
        loading = false
    }
}

struct ProfileForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var profile: Profile
    var isNew: Bool
    @State private var busy = false
    @State private var error: String?
    @State private var ask = false
    /// La cara y el cuarto que ibas armando, por si cambias de uno a otro.
    @State private var face: AvatarFace?
    @State private var room: String?
    private enum Kind: String, CaseIterable { case letter = "Inicial", face = "Avatar", room = "Cuarto", photo = "Foto" }
    /// La foto se escoge en la página web; aquí se puede quitar o volver a poner.
    @State private var shot: String?
    private var kinds: [Kind] { shot == nil && profile.photo == nil ? [.letter, .face, .room] : Kind.allCases }
    private var kind: Kind { profile.photo != nil ? .photo : profile.avatar == nil ? .letter : profile.avatar?.room == nil ? .face : .room }

    private func change(to k: Kind) {
        if let a = profile.avatar { if let r = a.room { room = r } else { face = a } }
        if let p = profile.photo { shot = p }
        withAnimation(.snappy) {
            profile.photo = k == .photo ? shot : nil
            switch k {
            case .photo: break
            case .letter: profile.avatar = nil
            case .face: var f = face ?? AvatarFace(); f.room = nil; profile.avatar = f
            case .room: var f = face ?? AvatarFace(); f.room = room ?? FaceParts.rooms[0].id; profile.avatar = f
            }
        }
    }

    private func random() -> AvatarFace {
        var f = AvatarFace(skin: .random(in: 0..<FaceParts.skins.count), hair: .random(in: 0..<FaceParts.hairNames.count), tone: .random(in: 0..<FaceParts.tones.count), eyes: .random(in: 0..<FaceParts.eyes.count), mouth: .random(in: 0..<FaceParts.mouths.count))
        for group in [["lentes", "sol"], ["sombrero", "gorra"], ["aretes"]] where Int.random(in: 0..<4) == 0 { f.wear.append(group.randomElement()!) }
        return f
    }

    private var name: String { String(profile.name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24)) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    Avatar(profile: profile, size: 120).padding(.top, 8)
                    HStack(spacing: 4) {
                        ForEach(kinds, id: \.self) { k in
                            let on = kind == k
                            Button { change(to: k) } label: {
                                Text(k.rawValue).font(.system(size: 15, weight: .semibold)).foregroundStyle(on ? Color.fondo : .white).frame(maxWidth: .infinity).frame(height: 40).background(on ? Color.white : .clear, in: .capsule).contentShape(.capsule)
                            }
                            .buttonStyle(.plain).accessibilityLabel("Imagen: \(k.rawValue)").accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("imagen-\(k.rawValue)")
                        }
                    }
                    .padding(4).background(.white.opacity(0.1), in: .capsule)
                    TextField("Nombre", text: $profile.name).textFieldStyle(.plain).font(.system(size: 20, weight: .semibold)).multilineTextAlignment(.center).textContentType(.givenName).submitLabel(.done).onSubmit(save)
                        .padding(.horizontal, 18).frame(height: 56).background(.white.opacity(0.1), in: .capsule).accessibilityIdentifier("nombre-perfil")
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                        ForEach(Profile.colors.indices, id: \.self) { i in
                            Button { profile.color = i } label: {
                                Circle().fill(Profile.colors[i].gradient).frame(width: 46, height: 46).padding(5)
                                    .overlay { Circle().stroke(.white, lineWidth: profile.color == i ? 3 : 0) }
                            }
                            .buttonStyle(.plain).accessibilityLabel("Color \(i + 1)").accessibilityAddTraits(profile.color == i ? .isSelected : [])
                        }
                    }
                    if kind == .face {
                        FaceEditor(face: Binding { profile.avatar ?? AvatarFace() } set: { profile.avatar = $0 }, tint: profile.tint)
                        Button { profile.avatar = random() } label: { Label("Al azar", systemImage: "dice") }.font(.system(size: 15, weight: .semibold)).buttonStyle(TextTap())
                    } else if kind == .room {
                        RoomPicker(face: Binding { profile.avatar ?? AvatarFace() } set: { profile.avatar = $0 }, tint: profile.tint) { n in
                            // En un perfil nuevo el nombre se pone solo, mientras no hayas escrito otro
                            if isNew, name.isEmpty || FaceParts.rooms.contains(where: { $0.name == name }) { profile.name = n }
                        }
                    }
                    if let error { Text(error).font(.system(size: 14)).foregroundStyle(Color.coral).multilineTextAlignment(.center) }
                    BigButton(text: isNew ? "Crear perfil" : "Guardar", busy: busy, off: name.isEmpty, action: save).accessibilityIdentifier("guardar-perfil")
                    if !isNew { Button("Borrar perfil", role: .destructive) { ask = true }.font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap()).disabled(busy) }
                }
                .frame(maxWidth: 460).padding(24).frame(maxWidth: .infinity)
            }
            .navigationTitle(isNew ? "Perfil nuevo" : "Editar perfil").inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
            .confirmationDialog("¿Borrar a \(profile.name)?", isPresented: $ask, titleVisibility: .visible) {
                Button("Borrar perfil", role: .destructive) { run { try await model.delete(profile) } }
            } message: { Text("Se borran su lista y lo que lleva visto en todos los aparatos.") }
        }
        .sheetSize(520, 700)
    }

    private func save() {
        guard !name.isEmpty else { return }
        let p = Profile(id: profile.id, name: name, color: profile.color, tastes: profile.tastes, avatar: profile.avatar, photo: profile.photo)
        run { if isNew { try await model.add(p) } else { try await model.update(p) } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = nil
        Task { do { try await work(); dismiss() } catch { self.error = error.localizedDescription }; busy = false }
    }
}

// MARK: Ajustes

struct AccountSection: View {
    @Environment(AppModel.self) private var model
    var close: () -> Void
    // Las ventanas las abre la pantalla completa: puestas en un Section, el iPhone las abre una vez por renglón y se cierran solas
    @Binding var askOut: Bool
    @Binding var editing: Profile?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Section {
            if let mail = model.email {
                if let p = model.profile {
                    Button { editing = p } label: {
                        HStack(spacing: 12) {
                            Avatar(profile: p, size: 44)
                            VStack(alignment: .leading, spacing: 1) { Text(p.name).foregroundStyle(.white); Text("Editar perfil").font(.footnote).foregroundStyle(.secondary) }
                            Spacer(); Chevron()
                        }
                        .contentShape(.rect.inset(by: -10))
                    }
                    .buttonStyle(.plain).accessibilityLabel("Editar perfil de \(p.name)").accessibilityIdentifier("editar-mi-perfil")
                    SettingsRow(name: "Cambiar de perfil") { close(); model.switchProfile() }.accessibilityIdentifier("cambiar-perfil")
                }
                NavigationLink("Preferencias de cuenta") { AccountPreferences(mail: mail) }.accessibilityIdentifier("preferencias-cuenta")
                Button("Cerrar sesión") { work { try await model.signOut(); close() } otherwise: { askOut = true } }.disabled(busy).accessibilityIdentifier("cerrar-sesion")
            } else {
                Button("Entrar o crear cuenta") { close(); model.leaveGuest() }.accessibilityIdentifier("entrar-cuenta")
            }
        } header: { Text("Cuenta") } footer: {
            if let t = error ?? (model.email == nil ? "Con una cuenta, Mi lista y Seguir viendo te siguen a todos tus aparatos. Lo que ya tienes aquí se pasa a tu perfil." : model.syncProblem) { Text(t) }
        }
    }

    private func work(_ f: @escaping () async throws -> Void, otherwise: (() -> Void)? = nil) {
        busy = true; error = nil
        Task { do { try await f() } catch { if let otherwise { otherwise() } else { self.error = error.localizedDescription } }; busy = false }
    }
}

private struct Chevron: View { var body: some View { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary) } }

/// Un renglón completo que se puede picar, igual que los que abren otra pantalla.
private struct SettingsRow: View {
    var name: String
    var action: () -> Void
    var body: some View { Button(action: action) { HStack { Text(name); Spacer(); Chevron() }.contentShape(.rect.inset(by: -10)) }.buttonStyle(.plain) }
}

private struct AccountPreferences: View {
    @Environment(AppModel.self) private var model
    var mail: String
    @State private var password = false
    @State private var privacy = false
    @State private var busy = false

    var body: some View {
        Rows {
            Section {
                NavigationLink("Mi historial") { HistoryView() }.accessibilityIdentifier("historial")
                NavigationLink("Mis aparatos") { DevicesView() }
                Button { Task { busy = true; await model.sync(); busy = false } } label: {
                    LabeledContent("Sincronizar ahora") { if busy { ProgressView().controlSize(.small) } else if let d = model.lastSync { Text(d, format: .relative(presentation: .named)) } }.contentShape(.rect.inset(by: -10))
                }
                .buttonStyle(.plain).disabled(busy)
            } footer: { if let t = model.syncProblem { Text(t) } }
            Section("Cuenta") {
                LabeledContent("Correo", value: mail)
                SettingsRow(name: "Contraseña") { password = true }.accessibilityIdentifier("contrasena-ajustes")
                SettingsRow(name: "Qué guardamos de ti") { privacy = true }
            }
        }
        .navigationTitle("Preferencias de cuenta").inlineTitle()
        .sheet(isPresented: $privacy) { PrivacyView() }
        .sheet(isPresented: $password) { PasswordSheet() }
    }
}
