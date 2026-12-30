import SwiftUI
import LunetaCore

struct MyListView: View {
    @Environment(\.look) private var look
    @Environment(AppModel.self) private var model
    @State private var kind: MediaKind?
    @State private var removed: Title?
    @State private var toast = UUID()

    var body: some View {
        let shown = model.library.liked.filter { kind == nil || $0.kind == kind }
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Mi lista").font(.system(size: 32, weight: .bold)).accessibilityAddTraits(.isHeader)
                HStack(spacing: 8) { chip("Todo", nil); chip("Películas", .movie); chip("Series", .series) }
                if shown.isEmpty {
                    VStack(spacing: 10) {
                        Image(systemName: "heart.fill").font(.system(size: 42)).foregroundStyle(Color.coral).padding(.bottom, 6)
                        Text("Aquí va lo que te gusta").font(.system(size: 21, weight: .bold))
                        Text("Toca el corazón en cualquier película o serie y la encuentras aquí.").font(.system(size: 16)).foregroundStyle(Color.suave).multilineTextAlignment(.center)
                    }
                    .padding(.top, 110).padding(.horizontal, 24).frame(maxWidth: .infinity)
                }
                LazyVGrid(columns: look.grid, spacing: 12) {
                    ForEach(shown) { t in
                        PosterLink(title: t, radius: 18).overlay(alignment: .topTrailing) {
                            Button { remove(t) } label: { RoundGlassLabel(icon: "heart.fill", color: .coral) }
                                .buttonStyle(.plain).padding(8).accessibilityLabel("Quitar \(t.name) de Mi lista")
                        }
                    }
                }
            }
            .padding(.horizontal, look.margin).padding(.top, 4).padding(.bottom, 90)
        }
        .animation(.snappy, value: model.library.liked)
        .bar(hidden: true)
        .overlay(alignment: .bottom) {
            if let r = removed {
                HStack {
                    Text("Quitada de Mi lista").font(.system(size: 15))
                    Spacer()
                    Button("Deshacer") { model.restoreLike(r); removed = nil }
                        .font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.coral).buttonStyle(TextTap())
                }
                .padding(.horizontal, 18).frame(height: 54).frame(maxWidth: 480).glass(.capsule).padding(20)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: toast) { try? await Task.sleep(for: .seconds(5)); if !Task.isCancelled { withAnimation { removed = nil } } }
            }
        }
    }

    private func remove(_ t: Title) {
        model.toggleLike(t)
        withAnimation { removed = t }
        toast = UUID()
    }

    private func chip(_ text: String, _ k: MediaKind?) -> some View {
        Button { kind = k } label: {
            Text(text).font(.system(size: 15, weight: .semibold)).foregroundStyle(kind == k ? Color.fondo : .white)
                .padding(.horizontal, 18).frame(height: 44).background(kind == k ? Color.white : .white.opacity(0.13), in: .capsule)
        }
        .buttonStyle(.plain).accessibilityAddTraits(kind == k ? .isSelected : [])
    }
}
