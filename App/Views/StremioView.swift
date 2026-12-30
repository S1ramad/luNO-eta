import SwiftUI
import LunetaCore

/// Vincular Stremio: se acepta en su página con un código y luNO-eta trae lo que ya viste.
struct StremioView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var code: Stremio.Code?
    @State private var starting = false
    @State private var error: String?
    @State private var result: AppModel.StremioResult?
    @State private var ask = false

    var body: some View {
        Rows {
            if let l = model.stremio { linked(l) } else { connect }
            if let error { Section { Text(error).foregroundStyle(Color.coral) } }
        }
        .navigationTitle("Stremio").inlineTitle()
        .task(id: code?.code) { await wait() }
        .confirmationDialog("¿Desvincular Stremio?", isPresented: $ask, titleVisibility: .visible) {
            Button("Desvincular", role: .destructive) { model.unlinkStremio(); result = nil; code = nil; error = nil }
        } message: { Text("Lo que ya pasó a luNO-eta se queda. Solo deja de traer lo nuevo.") }
    }

    @ViewBuilder private var connect: some View {
        Section {
            VStack(spacing: 14) {
                Image(systemName: "link.circle.fill").font(.system(size: 54)).foregroundStyle(Color.coral).accessibilityHidden(true)
                Text("Trae lo que ya viste").font(.system(size: 22, weight: .bold)).accessibilityAddTraits(.isHeader)
                Text("Tus series y películas de Stremio pasan \(model.profile.map { "al perfil \($0.name)" } ?? "a este aparato"): las que llevas a medias salen en Seguir viendo y lo que ya viste mejora Para ti.").font(.system(size: 15)).foregroundStyle(Color.suave).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                if let c = code {
                    Text(c.code).font(.system(size: 36, weight: .bold, design: .monospaced)).tracking(6).padding(.top, 4).textSelection(.enabled).accessibilityLabel("Código \(c.code.map(String.init).joined(separator: " "))").accessibilityIdentifier("codigo-stremio")
                    BigButton(text: "Abrir Stremio") { openURL(c.link) }.accessibilityIdentifier("abrir-stremio")
                    HStack(spacing: 8) { ProgressView().controlSize(.small); Text("Entra a tu cuenta, acepta el código y regresa aquí.") }.font(.system(size: 14)).foregroundStyle(Color.suave)
                } else {
                    BigButton(text: "Vincular con Stremio", busy: starting) { start() }.accessibilityIdentifier("vincular-stremio").padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity).padding(.vertical, 12)
        } footer: { Text("Entras en la página de Stremio, así que luNO-eta no ve tu contraseña. Solo se lee lo que has visto; no cambia nada en Stremio.") }
    }

    @ViewBuilder private func linked(_ l: AppModel.StremioLink) -> some View {
        Section {
            if !l.email.isEmpty { LabeledContent("Cuenta", value: l.email) }
            if let p = model.profile { LabeledContent("Pasa a", value: p.name) }
            if let d = l.last { LabeledContent("Última vez") { Text(d, format: .relative(presentation: .named)) } }
            Button { Task { await bring() } } label: { HStack { Text(model.stremioBusy ? "Trayendo lo que has visto…" : "Traer ahora"); Spacer(); if model.stremioBusy { ProgressView().controlSize(.small) } } }.disabled(model.stremioBusy).accessibilityIdentifier("traer-stremio")
        } footer: {
            if let r = result { Text(r.titles == 0 ? "No hay nada visto en esa cuenta de Stremio." : "Listo: \(r.titles) \(r.titles == 1 ? "título" : "títulos"), \(r.going) en Seguir viendo.") }
            else { Text("Lo nuevo se trae solo cuando abres luNO-eta en este aparato.") }
        }
        Section { Button("Desvincular", role: .destructive) { ask = true }.accessibilityIdentifier("desvincular-stremio") }
    }

    private func start() {
        starting = true; error = nil
        Task { do { let c = try await Stremio.start(); code = c; openURL(c.link) } catch { self.error = error.localizedDescription }; starting = false }
    }

    /// Pregunta cada 2 segundos si ya lo aceptaste. Sigue al volver de la página.
    private func wait() async {
        guard let c = code, model.stremio == nil else { return }
        let end = Date().addingTimeInterval(900)
        while !Task.isCancelled, Date() < end {
            do { if try await model.claimStremio(c) { code = nil; Task { await bring() }; return } }
            catch is CancellationError { return } catch {} // un tropiezo de red no cancela
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
        }
        if !Task.isCancelled { code = nil; error = "Ese código ya venció. Pide otro." }
    }

    private func bring() async {
        error = nil
        do { result = try await model.importStremio() } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}
