import SwiftUI
import LunetaCore

struct SearchView: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    /// En la Mac lo que escribes en la barra lateral; en el iPhone y el iPad la pantalla trae su propio buscador.
    var typed: String?
    @State private var own = ""
    private var text: String { typed ?? own }
    @State private var found = Found()
    @State private var state = Status.idle
    enum Status: Equatable { case idle, loading, done, failed(String) }

    var body: some View {
        ScrollView {
            switch state {
            case .failed(let e) where found.isEmpty: Problem(text: e) { Task { await run() } }
            case .loading where found.isEmpty: ProgressView().controlSize(.large).padding(60)
            case .done where found.isEmpty: hint("Sin resultados para “\(text)”", "Revisa cómo se escribe o prueba con el título en inglés.")
            case .idle where found.isEmpty:
                VStack(alignment: .leading, spacing: 14) {
                    Text("Géneros").font(.system(size: 22, weight: .bold)).accessibilityAddTraits(.isHeader)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: look.wide ? 200 : 150, maximum: 340), spacing: look.gap)], spacing: look.gap) {
                        ForEach(Genre.all) { GenreCard(genre: $0, radius: 18).frame(height: look.wide ? 136 : 104) }
                    }
                }
                .padding(.vertical, 20).padding(.horizontal, look.margin).frame(maxWidth: .infinity, alignment: .leading)
            default:
                VStack(alignment: .leading, spacing: 0) {
                    LazyVGrid(columns: look.grid, spacing: 16) {
                        ForEach(found.titles, id: \.self) { t in
                            VStack(alignment: .leading, spacing: 3) {
                                PosterLink(title: t, radius: 18)
                                Text(t.name).font(.system(size: 14, weight: .semibold)).lineLimit(1).padding(.top, 4)
                                Text([t.kind == .movie ? "Película" : "Serie", t.year].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")).font(.system(size: 13)).foregroundStyle(Color.suave)
                            }
                        }
                    }
                    .padding(.top, found.titles.isEmpty ? 0 : 20).padding(.bottom, found.titles.isEmpty ? 0 : 20).padding(.horizontal, look.margin)
                    if !found.people.isEmpty { FaceRow(name: "Personas", people: found.people).padding(.top, found.titles.isEmpty ? 20 : 10).padding(.bottom, 20) }
                }
            }
        }
        #if os(iOS)
        .navigationTitle("Buscar")
        .searchable(text: $own, prompt: "Título, actor o director")
        .autocorrectionDisabled()
        #endif
        .task(id: text) { await run() }
    }

    private func hint(_ a: String, _ b: String) -> some View {
        VStack(spacing: 8) {
            Text(a).font(.system(size: 21, weight: .bold)).multilineTextAlignment(.center)
            Text(b).font(.system(size: 16)).foregroundStyle(Color.suave).multilineTextAlignment(.center)
        }
        .padding(40).padding(.top, 60).frame(maxWidth: .infinity)
    }

    private func run() async {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count > 1 else { found = Found(); state = .idle; return }
        state = .loading
        try? await Task.sleep(for: .milliseconds(350)) // espera a que termines de escribir
        guard !Task.isCancelled, let addon = model.addon else { return }
        do { let r = try await addon.find(q); if !Task.isCancelled { found = r; state = .done } }
        catch is CancellationError {}
        catch { found = Found(); state = .failed(error.localizedDescription) }
    }
}
