import SwiftUI
import LunetaCore

/// El rectángulo con "+" para escoger gustos.
struct TasteTile: View {
    @Environment(AppModel.self) private var model
    /// Grande, cuando todavía no hay nada que recomendar.
    var first = false
    @State private var open = false
    var body: some View {
        Button { open = true } label: {
            RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.07))
                .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(.white.opacity(0.32), style: StrokeStyle(lineWidth: 1.5, dash: [7, 6])) }
                .overlay {
                    VStack(spacing: 12) {
                        Image(systemName: "plus").font(.system(size: 38, weight: .medium))
                        if !first { Text("Ajustar gustos").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.suave) }
                    }
                }
                .contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel(first ? "Escoger lo que te gusta" : "Ajustar tus gustos").accessibilityIdentifier("gustos")
        .sheet(isPresented: $open) { TastePicker(picked: model.tastes) }
    }
}

/// "Para ti" antes de que haya algo que recomendar.
struct TasteInvite: View {
    @Environment(\.look) private var look
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RowTitle(text: "Para ti")
            HStack(spacing: 18) {
                TasteTile(first: true).frame(width: look.poster, height: look.poster * 1.5)
                VStack(alignment: .leading, spacing: 6) {
                    Text("Dinos qué te gusta").font(.system(size: look.heading, weight: .bold))
                    Text("Escoge películas y series que te gusten y aquí te recomendamos qué ver.").font(.system(size: 15)).foregroundStyle(Color.suave).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 380, alignment: .leading)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, look.margin)
        }
    }
}

struct TastePicker: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var picked: [Title]
    @State private var text = ""
    @State private var known: [Title] = []
    @State private var found: [Title]?
    @State private var kind: MediaKind?
    @State private var busy = false
    @State private var error: String?

    private var shown: [Title] { (found ?? known).filter { kind == nil || $0.kind == kind } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(picked.isEmpty ? "Escoge al menos 3. Entre más escojas, mejor le atinamos." : "\(picked.count) de \(Profile.tasteLimit) escogidas").font(.system(size: 15)).foregroundStyle(Color.suave)
                    if !picked.isEmpty {
                        ScrollView(.horizontal) {
                            HStack(spacing: 8) {
                                ForEach(picked) { t in
                                    Button { toggle(t) } label: {
                                        PosterView(title: t, radius: 9).frame(width: 52, height: 78)
                                            .overlay(alignment: .topTrailing) { Image(systemName: "xmark.circle.fill").font(.system(size: 17)).symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.7)).padding(3) }
                                    }
                                    .buttonStyle(.plain).accessibilityLabel("Quitar \(t.name)")
                                }
                            }
                        }
                        .scrollIndicators(.never)
                    }
                    Picker("Tipo", selection: $kind) { Text("Todo").tag(MediaKind?.none); Text("Películas").tag(MediaKind?.some(.movie)); Text("Series").tag(MediaKind?.some(.series)) }.pickerStyle(.segmented)
                    if let error { Text(error).font(.system(size: 14)).foregroundStyle(Color.coral) }
                    if shown.isEmpty, found == nil, error == nil { ProgressView().controlSize(.large).frame(maxWidth: .infinity).padding(40) }
                    else if shown.isEmpty { Text("Sin resultados").foregroundStyle(Color.suave).frame(maxWidth: .infinity).padding(40) }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 100, maximum: 150), spacing: 10)], spacing: 10) {
                        ForEach(shown) { t in
                            let on = picked.contains { $0.id == t.id }
                            Button { toggle(t) } label: {
                                PosterView(title: t, radius: 12)
                                    .overlay { RoundedRectangle(cornerRadius: 12).fill(.black.opacity(on ? 0.45 : 0)).stroke(.white, lineWidth: on ? 3 : 0) }
                                    .overlay { if on { Image(systemName: "checkmark.circle.fill").font(.system(size: 34)).symbolRenderingMode(.palette).foregroundStyle(Color.fondo, .white) } }
                            }
                            .buttonStyle(.plain).accessibilityLabel(t.name).accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("gusto")
                        }
                    }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.immediately)
            .navigationTitle("Lo que te gusta").inlineTitle()
            .searchBar($text, prompt: "Busca una película o serie").autocorrectionDisabled()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button { save() } label: { if busy { ProgressView() } else { Text("Guardar") } }.disabled(busy || picked == model.tastes).accessibilityIdentifier("guardar-gustos") }
            }
            .sensoryFeedback(.selection, trigger: picked.count)
            .task { do { known = try await Addon.standard.wellKnown() } catch is CancellationError {} catch { self.error = error.localizedDescription } }
            .task(id: text) { await search() }
        }
        .sheetSize(760, 680)
    }

    private func toggle(_ t: Title) {
        withAnimation(.snappy) {
            if let i = picked.firstIndex(where: { $0.id == t.id }) { picked.remove(at: i) }
            else if picked.count < Profile.tasteLimit { picked.insert(t, at: 0) }
            else { error = "Ya escogiste \(Profile.tasteLimit). Quita una para agregar otra." }
        }
    }

    private func search() async {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count > 1 else { found = nil; return }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled, let r = try? await Addon.standard.search(q), !Task.isCancelled else { return }
        found = r
    }

    private func save() {
        busy = true; error = nil
        Task { do { try await model.save(tastes: picked); dismiss() } catch { self.error = error.localizedDescription }; busy = false }
    }
}
