import SwiftUI
import LunetaCore

/// Los dos tonos de cada género: claros arriba, oscuros abajo.
private func tones(_ id: String) -> (Color, Color) {
    func c(_ v: UInt32) -> Color { Color(red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255) }
    let l: [String: (UInt32, UInt32)] = [
        "accion": (0xFFB36B, 0xE2412E), "comedia": (0x7DE8FF, 0x7CD85A), "drama": (0xD9CDB8, 0x3E8FE0), "terror": (0xFF8A7A, 0x9E1230), "scifi": (0x7FE3FF, 0x4B5BEF), "romance": (0xFFC2D6, 0xE8507F),
        "suspenso": (0xB9D3E6, 0x2F7C8F), "animacion": (0xFFE07A, 0xF07F2D), "anime": (0xFF9DF0, 0x6A35E8), "fantasia": (0x8FF0E4, 0xF08A4B), "crimen": (0xF2C46D, 0x8C3B2A), "aventura": (0xB5EE8E, 0x1F9A7A),
        "familia": (0xFFD98A, 0x4FB6E8), "documentales": (0xCDE9C4, 0x3C8C6B), "coreanas": (0xFFB8C9, 0x5B6FE6), "mexicanas": (0xFFC46B, 0xD8366E), "independiente": (0xA9C0FF, 0xD9705C), "reality": (0xFFF08A, 0xE8478F),
        "historia": (0xE9D2A6, 0x9A6A35), "guerra": (0xC9CFAE, 0x5F6B3A), "musica": (0xF3A6FF, 0x3F63F0), "western": (0xFFD08A, 0xB5532A),
    ]
    let t = l[id] ?? (0xC9D2E8, 0x5A6A9A)
    return (c(t.0), c(t.1))
}

/// Foto en dos tonos con la escena de un título del género.
struct GenreArt: View {
    @Environment(AppModel.self) private var model
    var genre: Genre
    var wide = false

    var body: some View {
        let t = tones(genre.id)
        ZStack {
            RemoteImage(url: ImageSize.resize(model.art[genre.id]?.image, to: wide ? "w1280" : "w780"))
                .grayscale(1).contrast(1.05).brightness(0.24)
            LinearGradient(colors: [t.0, t.1], startPoint: wide ? .leading : .top, endPoint: wide ? .trailing : .bottom).blendMode(.multiply)
            LinearGradient(colors: [t.0, t.1], startPoint: wide ? .leading : .top, endPoint: wide ? .trailing : .bottom).opacity(0.16).blendMode(.screen)
        }
        .compositingGroup()
        .background { LinearGradient(colors: [t.0, t.1], startPoint: .top, endPoint: .bottom).opacity(0.5) }
        .task { await model.loadArt(genre) }
        .accessibilityHidden(true)
    }
}

struct GenreCard: View {
    var genre: Genre
    var radius: CGFloat = 20
    var body: some View {
        NavigationLink(value: genre) {
            GenreArt(genre: genre)
                .overlay(alignment: .bottom) { LinearGradient(colors: [.clear, .black.opacity(0.6)], startPoint: .top, endPoint: .bottom).frame(height: 72) }
                .overlay(alignment: .bottomLeading) {
                    Text(genre.name).font(.system(size: 19, weight: .semibold)).lineLimit(2).minimumScaleFactor(0.7).multilineTextAlignment(.leading).padding(12)
                }
                .clipShape(.rect(cornerRadius: radius, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: radius, style: .continuous).stroke(.white.opacity(0.18), lineWidth: 0.7) }
                .contentShape(.rect(cornerRadius: radius))
        }
        .buttonStyle(.plain).accessibilityLabel(genre.name).accessibilityIdentifier("genero-\(genre.id)")
    }
}

/// La fila de Inicio.
struct GenreRow: View {
    @Environment(\.look) private var look
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RowTitle(text: "Buscar por género")
            ScrollView(.horizontal) {
                LazyHStack(spacing: look.gap) { ForEach(Genre.all) { GenreCard(genre: $0).frame(width: look.genre, height: look.genre * 1.5) } }.padding(.horizontal, look.margin)
            }
            .frame(height: look.genre * 1.5).scrollIndicators(.never).arrows()
        }
    }
}

/// La página de un género, con sus subcategorías.
struct GenreView: View {
    @Environment(\.look) private var look
    var genre: Genre
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: look.rows) {
                GenreArt(genre: genre, wide: true).frame(height: look.wide ? 260 : 168).clipped()
                    .overlay { Text(genre.name).font(.system(size: look.wide ? 48 : 32, weight: .bold)).shadow(color: .black.opacity(0.5), radius: 10).padding(.horizontal, 20).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader).accessibilityIdentifier("titulo-genero") }
                ForEach(genre.rows) { r in
                    CatalogRow(name: r.name, catalog: r.catalog, list: ListPage(name: "\(genre.name): \(r.name.prefix(1).lowercased() + r.name.dropFirst())", catalog: r.catalog), ranked: r.ranked)
                }
            }
            .padding(.bottom, 24)
        }
        .scrollIndicators(.never).background(Color.fondo)
        .inlineTitle().arrowOnly().clearBar()
    }
}

/// Una lista completa, en cuadrícula.
struct ListPage: Hashable { var name: String; var catalog: CatalogInfo }

struct ListPageView: View {
    @Environment(\.look) private var look
    var page: ListPage
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(page.name).font(.system(size: 28, weight: .bold)).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                CatalogGrid(catalog: page.catalog)
            }
            .padding(.horizontal, look.margin).padding(.bottom, 24)
        }
        .background(Color.fondo).inlineTitle().arrowOnly().clearBar()
    }
}

/// Número grande sobre el póster, para los Top 10.
struct RankedPoster: View {
    var title: Title
    var place: Int
    var body: some View {
        PosterLink(title: title)
            .overlay(alignment: .topLeading) {
                ZStack(alignment: .topLeading) {
                    LinearGradient(colors: [.black.opacity(0.75), .clear], startPoint: .topLeading, endPoint: .center)
                    Text("\(place)").font(.system(size: 40, weight: .bold)).foregroundStyle(LinearGradient(colors: [.white, .white.opacity(0.65)], startPoint: .top, endPoint: .bottom))
                        .shadow(color: .black.opacity(0.4), radius: 4).padding(.leading, 11).padding(.top, 4)
                }
                .clipShape(.rect(cornerRadius: 14)).allowsHitTesting(false).accessibilityHidden(true)
            }
            .accessibilityElement(children: .combine).accessibilityLabel("Número \(place), \(title.name)")
    }
}
