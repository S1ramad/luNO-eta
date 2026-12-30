import SwiftUI
import LunetaCore

/// Campo para pegar el link del addon; se usa al empezar y en Ajustes.
struct LinkForm: View {
    @Environment(AppModel.self) private var model
    var button: String
    var done: () -> Void = {}
    @State private var link = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                TextField("Link de tu addon", text: $link).textFieldStyle(.plain).noCaps().autocorrectionDisabled().linkKeys()
                    .submitLabel(.go).onSubmit(connect).accessibilityIdentifier("link")
                PasteButton(payloadType: String.self) { if let s = $0.first { Task { @MainActor in link = s } } }.labelStyle(.iconOnly).buttonBorderShape(.capsule)
            }
            .padding(.leading, 18).padding(.trailing, 8).frame(height: 56).background(.white.opacity(0.1), in: .capsule)
            if let error { Text(error).font(.system(size: 14)).foregroundStyle(Color.coral).multilineTextAlignment(.center) }
            Button(action: connect) {
                Group { if busy { ProgressView().tint(Color.fondo) } else { Text(button).font(.system(size: 17, weight: .semibold)) } }
                    .foregroundStyle(Color.fondo).frame(maxWidth: .infinity).frame(height: 52).background(.white, in: .capsule)
            }
            .buttonStyle(.plain).disabled(busy || link.isEmpty).opacity(link.isEmpty ? 0.5 : 1)
        }
    }

    private func connect() {
        guard !busy, !link.isEmpty else { return }
        busy = true; error = nil
        Task {
            do { try await model.connect(link); done() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Se abre desde una ficha cuando el addon solo trae catálogos.
struct LinkSheet: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                Text("El addon que trae luNO-eta muestra catálogos y fichas. Para reproducir, pega tu link personal. Con tu cuenta, llega solo a tus otros aparatos.")
                    .font(.system(size: 16)).foregroundStyle(Color.suave).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                LinkForm(button: "Agregar") { dismiss() }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: 460).padding(24)
            .navigationTitle("Link para ver").inlineTitle()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
        }
        .presentationDetents([.medium, .large]).sheetSize(480, 340)
    }
}

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var ask = false
    @State private var askOut = false
    @State private var linkError: String?
    @State private var editing: Profile?
    @AppStorage("audioPreferido") private var audio = Pick.Audio.latino.rawValue

    private var note: String {
        switch model.source {
        case .own: (model.email != nil ? "Tu link se guarda en tu cuenta y llega solo a tus otros aparatos." : "Tu link se guarda en el llavero de este aparato.") + " No se lo compartas a nadie: trae tu acceso para reproducir."
        case .shared: "Tu cuenta ya trae un link compartido para reproducir. Si tienes el tuyo, pégalo aquí."
        case .standard: "luNO-eta ya trae los catálogos. Para reproducir, pega tu link personal. " + (model.email != nil ? "Queda en tu cuenta para todos tus aparatos." : "Se guarda en el llavero de este aparato.")
        }
    }

    var body: some View {
        NavigationStack {
            Rows {
                AccountSection(close: { dismiss() }, askOut: $askOut, editing: $editing)
                if model.profile != nil || model.email == nil {
                    Section { NavigationLink { StremioView() } label: { LabeledContent { Text(model.stremio == nil ? "Vincular" : "Vinculado") } label: { Label("Stremio", systemImage: "link") } }.accessibilityIdentifier("stremio") } footer: { Text("Trae a este perfil lo que ya viste en Stremio, para Seguir viendo y Para ti.") }
                }
                #if os(iOS)
                if model.email != nil { Section { Button { dismiss(); model.scanning = true } label: { Label("Escanear QR para entrar en otro aparato", systemImage: "qrcode.viewfinder") }.accessibilityIdentifier("escanear-ajustes") } footer: { Text("En la TV o la Mac escoge Entrar con tu teléfono y apunta la cámara al código.") } }
                #endif
                if model.isAdmin {
                    Section { NavigationLink { HubView() } label: { Label("Hub", systemImage: "person.2.badge.gearshape") }.accessibilityIdentifier("hub") } footer: { Text("Solo tú lo ves.") }
                }
                Section {
                    Picker("Audio", selection: $audio) { ForEach(Pick.Audio.allCases, id: \.rawValue) { Text($0.name).tag($0.rawValue) } }.accessibilityIdentifier("audio-preferido")
                } header: { Text("Reproductor") } footer: { Text("Se pone solo en todo lo que veas. Si no viene en ese idioma, se usa el original con subtítulos en español.") }
                Section("Addon") {
                    LabeledContent("Nombre", value: model.manifest?.name ?? "Sin conexión")
                    LabeledContent("Reproduce", value: model.manifest?.hasStreams == true ? "Sí" : "No, solo catálogos")
                }
                Section { LinkForm(button: "Usar este link") { dismiss() }.listRowInsets(.init(top: 14, leading: 14, bottom: 14, trailing: 14)) } footer: {
                    Text(note)
                }
                if model.source == .own { Section { Button("Quitar mi link", role: .destructive) { ask = true } } }
                Section { LabeledContent("Versión", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") }
            }
            .navigationTitle("Ajustes").inlineTitle()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } } }
            .sheet(item: $editing) { ProfileForm(profile: $0, isNew: false) }
            .confirmationDialog("Hay cambios sin subir", isPresented: $askOut, titleVisibility: .visible) {
                Button("Salir de todos modos", role: .destructive) { Task { try? await model.signOut(force: true); dismiss() } }
            } message: { Text("No hay conexión con tu cuenta. Si sales ahora, se pierde lo último que guardaste en este aparato.") }
            .alert("No se pudo quitar", isPresented: Binding { linkError != nil } set: { if !$0 { linkError = nil } }) { Button("Entendido") {} } message: { Text(linkError ?? "") }
            .confirmationDialog("¿Quitar tu link?", isPresented: $ask, titleVisibility: .visible) {
                Button("Quitar mi link", role: .destructive) { Task { do { try await model.disconnect(); dismiss() } catch { linkError = error.localizedDescription } } }
            } message: { Text(model.email != nil ? "Se quita de tu cuenta y de todos tus aparatos. Se quedan los catálogos, Mi lista y lo que llevas visto." : "Se quedan los catálogos que trae luNO-eta, Mi lista y lo que llevas visto. Para reproducir tendrás que pegarlo otra vez.") }
        }
        .sheetSize(600, 700)
    }
}
