import SwiftUI
import LunetaCore

/// Foto redonda de un actor; sin foto, sus iniciales.
struct Face: View {
    var name: String
    var photo: String?
    var size: CGFloat
    private static let tones = [Color(red: 0.55, green: 0.25, blue: 0.3), Color(red: 0.35, green: 0.21, blue: 0.44), Color(red: 0.17, green: 0.27, blue: 0.47), Color(red: 0.18, green: 0.42, blue: 0.4)]
    var body: some View {
        Circle().fill(Self.tones[name.unicodeScalars.reduce(0) { $0 + Int($1.value) } % 4])
            .overlay { Text(name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined()).font(.system(size: size * 0.3, weight: .semibold)) }
            .overlay { if let u = photo.flatMap({ URL(string: $0) }) { RemoteImage(url: u) } }
            .clipShape(.circle).frame(width: size, height: size)
    }
}

/// Una fila de personas; al tocar una se abre su página.
struct FaceRow: View {
    @Environment(\.look) private var look
    var name: String
    var people: [Person]
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            RowTitle(text: name)
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(Array(people.enumerated()), id: \.offset) { _, p in
                        NavigationLink(value: p) {
                            VStack(spacing: 6) {
                                Face(name: p.name, photo: p.photo, size: look.wide ? 104 : 84).lift()
                                Text(p.name).font(.system(size: 13, weight: .semibold)).multilineTextAlignment(.center).lineLimit(2)
                                if let r = p.role { Text(r).font(.system(size: 12)).foregroundStyle(Color.suave).multilineTextAlignment(.center).lineLimit(1) }
                            }
                            .frame(width: look.wide ? 118 : 94).contentShape(.rect)
                        }
                        .buttonStyle(.plain).disabled(p.key == nil).accessibilityIdentifier("reparto-ficha")
                    }
                }
                .padding(.horizontal, look.margin)
            }
            .scrollIndicators(.never).arrows()
        }
    }
}

/// Quién es y sus películas y series.
struct PersonView: View {
    @Environment(\.look) private var look
    var person: Person
    @State private var artist: Artist?
    @State private var error: String?
    @State private var more = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: look.rows) {
                header
                if let error { Problem(text: error) { Task { await load() } } }
                if let a = artist {
                    ForEach(a.works, id: \.name) { w in VStack(alignment: .leading, spacing: 10) { RowTitle(text: w.name); PosterStrip(titles: w.titles) } }
                } else if error == nil { ProgressView().controlSize(.large).frame(maxWidth: .infinity).padding(40) }
            }
            .padding(.vertical, 20)
        }
        .scrollIndicators(.never).background(Color.fondo)
        .inlineTitle().arrowOnly().clearBar()
        .task { if artist == nil { await load() } }
    }

    @ViewBuilder private var header: some View {
        let face = Face(name: person.name, photo: artist?.photo ?? person.photo, size: look.wide ? 190 : 132)
        if look.wide {
            HStack(alignment: .top, spacing: 30) { face; about(.leading) }.padding(.horizontal, look.margin)
        } else {
            VStack(spacing: 14) { face; about(.center) }.frame(maxWidth: .infinity).padding(.horizontal, look.margin)
        }
    }

    private func about(_ side: HorizontalAlignment) -> some View {
        VStack(alignment: side, spacing: 6) {
            Text(person.name).font(.system(size: look.wide ? 40 : 28, weight: .bold)).multilineTextAlignment(side == .center ? .center : .leading).accessibilityAddTraits(.isHeader).accessibilityIdentifier("nombre-actor")
            if let l = life { Text(l).font(.system(size: 14, weight: .medium)).foregroundStyle(Color.suave).multilineTextAlignment(side == .center ? .center : .leading) }
            if let b = artist?.bio {
                Text(b).font(.system(size: 15)).lineSpacing(3).foregroundStyle(.white.opacity(0.86)).lineLimit(more ? nil : 4).padding(.top, 6).onTapGesture { withAnimation { more.toggle() } }
                    .frame(maxWidth: 760, alignment: .leading)
            }
        }
    }

    private var life: String? {
        guard let a = artist else { return nil }
        let read = Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day()
        func day(_ s: String?) -> Date? { s.flatMap { try? read.parse($0) } }
        var parts: [String] = []
        if let b = day(a.born) {
            let end = day(a.died), age = Calendar.current.dateComponents([.year], from: b, to: end ?? .now).year ?? 0
            var style = Date.FormatStyle(date: .long, time: .omitted); style.timeZone = .gmt
            parts.append(end == nil ? "\(b.formatted(style)) (\(age) años)" : "\(b.formatted(style)) - \(end!.formatted(style)) (\(age) años)")
        }
        if let p = a.place { parts.append(p) }
        return parts.isEmpty ? nil : parts.joined(separator: "  ·  ")
    }

    private func load() async {
        guard let k = person.key else { error = "No hay más datos de \(person.name)."; return }
        error = nil
        do { artist = try await Addon.standard.artist(k) } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}
