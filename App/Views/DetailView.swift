import SwiftUI
import LunetaCore

/// Abrir la ficha para verla. resume: seguir con el mismo archivo de la otra vez.
struct PlayNow: Hashable { var title: Title; var resume = false }

struct DetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.look) private var look
    var preview: Title
    /// Vino del botón Reproducir de la portada: baja a las versiones.
    var autoplay = false
    /// Vino de Seguir viendo: arranca solo con el mismo archivo.
    var resume = false
    @State private var fired = false
    @State private var crew = Crew()
    @State private var full: Title?
    @State private var error: String?
    @State private var season = 1
    @State private var episode: Episode?
    @State private var versions: [Version] = []
    /// De qué video son las versiones que ya llegaron.
    @State private var found: String?
    @State private var digging = false
    @State private var dug: String?
    @State private var note: String?
    @State private var going = false
    @State private var choosing = 0
    @State private var chosen: Version?
    @State private var lost = false
    @State private var versionsError: String?
    @State private var more = false
    @State private var addLink = false

    private var title: Title { full ?? preview }
    private var videoID: String? { title.kind == .movie ? full?.id : episode?.id }

    var body: some View {
        ScrollViewReader { page in ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                VStack(alignment: .leading, spacing: 18) {
                    if !look.wide { playButton }
                    versionPicker.frame(maxWidth: look.wide ? 900 : .infinity).id("versiones")
                    if !look.wide, let o = title.overview {
                        Text(o).font(.system(size: 15)).lineSpacing(3).foregroundStyle(.white.opacity(0.86)).lineLimit(more ? nil : 4)
                            .onTapGesture { withAnimation { more.toggle() } }
                    }
                    if let error { Problem(text: error) { Task { await load() } } }
                }
                .padding(.horizontal, look.margin).padding(.top, 14)
                if !title.episodes.isEmpty { episodesRow.padding(.top, 26) }
                // Mientras llegan las fotos se ven los nombres que ya trae la ficha
                if !title.cast.isEmpty || !crew.cast.isEmpty { FaceRow(name: "Reparto", people: crew.cast.isEmpty ? title.cast.map { Person(name: $0) } : crew.cast).padding(.top, 26) }
                if !crew.directors.isEmpty { FaceRow(name: "Dirección", people: crew.directors).padding(.top, 26) }
            }
            .padding(.bottom, 40)
        }
        .onChange(of: choosing) { withAnimation { page.scrollTo("versiones", anchor: .center) } }
        }
        .scrollIndicators(.never)
        .ignoresSafeArea(edges: .top)
        .overlay(alignment: .top) { StatusShade() }
        .background(Color.fondo)
        .inlineTitle()
        .clearBar()
        .toolbar {
            if !Here.isMac { ToolbarItem(placement: .trailing) {
                let t = title, on = model.isLiked(t)
                Button { model.toggleLike(t) } label: { Image(systemName: on ? "heart.fill" : "heart").foregroundStyle(on ? Color.coral : .white) }
                    .disabled(full == nil && !t.id.hasPrefix("tt")).accessibilityLabel(on ? "Quitar de Mi lista" : "Agregar a Mi lista").accessibilityIdentifier("corazon-ficha")
            } }
        }
        .task { if full == nil { await load() } }
        .task(id: full?.id) { if let t = full, crew.cast.isEmpty { crew = (try? await Addon.standard.people(kind: t.kind, videoID: t.id)) ?? Crew() } }
        .sheet(isPresented: $addLink) { LinkSheet() }
        .task(id: [videoID, model.addon?.base]) { await findVersions() }
        .onChange(of: model.playing) { old, new in if old != nil, new == nil { pickEpisode() } }
    }

    // MARK: Partes

    private var header: some View {
        ZStack(alignment: look.wide ? .bottomLeading : .bottom) {
            RemoteImage(url: ImageSize.resize(title.background ?? title.poster, to: look.wide ? "original" : "w1280")).underSidebar()
            if look.wide {
                Shade(wide: true)
                VStack(alignment: .leading, spacing: 12) {
                    TitleArt(title: title, height: 120, leading: true)
                    Text(facts(title)).font(.system(size: 14, weight: .semibold)).foregroundStyle(.white.opacity(0.88))
                    if let o = title.overview { Text(o).font(.system(size: 16)).lineSpacing(3).foregroundStyle(.white.opacity(0.88)).lineLimit(more ? 12 : 4).onTapGesture { withAnimation { more.toggle() } } }
                    HStack(spacing: 10) {
                        playButton.frame(maxWidth: 360)
                        if Here.isMac { HeartButton(title: title, size: 52) }
                    }
                    .padding(.top, 6)
                }
                .frame(maxWidth: 520, alignment: .leading).padding(.horizontal, look.margin).padding(.bottom, 18)
            } else {
            LinearGradient(stops: [.init(color: .black.opacity(0.3), location: 0), .init(color: .clear, location: 0.35), .init(color: .fondo.opacity(0.8), location: 0.8), .init(color: .fondo, location: 1)], startPoint: .top, endPoint: .bottom)
            VStack(spacing: 8) {
                TitleArt(title: title, height: 84)
                Text(facts(title)).font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.88))
            }
            .padding(.horizontal, 20).padding(.bottom, 4)
            }
        }
        .frame(height: look.wide ? 600 : 400).clipped()
    }

    private var can: Bool { full != nil && videoID != nil && model.manifest?.hasStreams == true }
    /// El archivo con el que se quedó a medias, y su versión si sigue disponible.
    private var file: String? { videoID.flatMap { model.library.progress(for: $0) }.flatMap { !$0.isFinished && $0.position > 60 ? $0.file : nil } }
    private var mine: Version? { found == videoID ? file.flatMap { f in versions.first { $0.key == f } } : nil }

    private var busy: Bool { can && found != videoID }

    @ViewBuilder private var playButton: some View {
        if can, let v = chosen {
            Button { play(v) } label: { PlayLabel(text: playText(v)) }.buttonStyle(.plain).accessibilityIdentifier("reproducir")
        } else if model.manifest?.hasStreams == false {
            Button { addLink = true } label: { PlayLabel(text: "Agregar mi link para ver", icon: "link") }.buttonStyle(.plain).accessibilityIdentifier("agregar-link")
        } else {
            HStack(spacing: 10) {
                if error == nil, busy || !can { ProgressView() }
                Text(waitingText).font(.system(size: 16, weight: .semibold)).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 16).frame(maxWidth: .infinity).frame(minHeight: 52).background(.white.opacity(0.12), in: .capsule)
            .accessibilityIdentifier("sin-version")
        }
    }

    private var waitingText: String {
        if error != nil { return "No cargó la ficha" }
        if !can || busy { return "Buscando versiones…" }
        return versions.isEmpty ? versionsError ?? "No hay versiones por ahora" : "Elige una versión"
    }

    private func playText(_ v: Version) -> String {
        let half = videoID.flatMap { model.library.progress(for: $0) }.map { $0.resume > 0 } ?? false
        return "\(half ? "Seguir" : "Ver") \(episode.map { $0.code + " " } ?? "")en \(v.name)"
    }

    /// Lo que llevas a medias sigue con su archivo; lo demás espera a que escojas con cuál.
    private func watch() { if file != nil { going = true; go() } else { choosing += 1 } }
    /// Arranca con el mismo archivo en cuanto llegue. Si no sale en la búsqueda rápida se busca en la larga; si ya no está o no se sabe cuál era, se escoge.
    private func go() {
        guard going, can else { return }
        if let v = mine { going = false; play(v) } else if file != nil, found == videoID, dug != videoID { if !digging { Task { await dig(); go() } } } else if file == nil || found == videoID { lost = file != nil; going = false; choosing += 1 }
    }

    /// Las versiones y, al final de la misma sección, el botón para buscar más. Nada se reproduce hasta que se escoge.
    @ViewBuilder private var versionPicker: some View {
        if can, !busy {
            VStack(alignment: .leading, spacing: 10) {
                Text("Versión").font(.system(size: 17, weight: .bold)).accessibilityAddTraits(.isHeader)
                if lost, chosen == nil { Text("El archivo de la otra vez ya no está. Elige otro.").font(.system(size: 14)).foregroundStyle(Color.suave) }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
                    ForEach(versions) { v in
                        let on = v == chosen
                        Button { if on { play(v) } else { chosen = v } } label: { card(v.name, v.doubt ? "Puede ser otro título" : v.sizeText, on: on, warn: v.doubt) { if on { Image(systemName: "checkmark.circle.fill").font(.system(size: 20)) } } }
                            .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("version")
                    }
                    Button { Task { await dig() } } label: { card(digging ? "Buscando…" : "Buscar más", digging ? "Unos 10 s" : note ?? "Latino primero") { if digging { ProgressView() } else { Image(systemName: "magnifyingglass").font(.system(size: 17, weight: .semibold)) } } }
                        .buttonStyle(.plain).disabled(digging).accessibilityIdentifier("buscar-mas")
                }
            }
        }
    }

    private func card(_ name: String, _ small: String?, on: Bool = false, warn: Bool = false, @ViewBuilder end: () -> some View) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.system(size: 15, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                if let small { Text(small).font(.system(size: 13)).foregroundStyle(warn ? Color.coral : Color.suave).lineLimit(1).minimumScaleFactor(0.8) }
            }
            Spacer(minLength: 4)
            end()
        }
        .padding(.horizontal, 14).frame(height: 56).background(.white.opacity(on ? 0.18 : 0.07), in: .rect(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(.white.opacity(on ? 1 : 0.14), lineWidth: on ? 1.5 : 1))
        .contentShape(.rect)
    }

    private var episodesRow: some View {
        VStack(alignment: .leading, spacing: 10) {
            Menu {
                ForEach(title.seasons, id: \.self) { n in Button(seasonName(n)) { season = n } }
            } label: {
                HStack(spacing: 6) {
                    Text(seasonName(season)).font(.system(size: look.heading, weight: .bold))
                    if title.seasons.count > 1 { Image(systemName: "chevron.down").font(.system(size: 13, weight: .bold)) }
                }
                .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).padding(.horizontal, look.margin).disabled(title.seasons.count < 2)
            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    LazyHStack(alignment: .top, spacing: 12) {
                        ForEach(title.episodes(in: season)) { e in episodeCard(e).id(e.id) }
                    }
                    .padding(.vertical, 3)
                }
                .contentMargins(.horizontal, look.margin, for: .scrollContent)
                .scrollIndicators(.never).frame(height: still * 9 / 16 + 100).arrows()
                .onChange(of: episode?.id, initial: true) { _, id in if let id { proxy.scrollTo(id, anchor: .leading) } }
            }
        }
    }

    private var still: CGFloat { look.wide ? 280 : 224 }

    private func seasonName(_ n: Int) -> String { n > 0 ? "Temporada \(n)" : "Especiales" }

    private func episodeCard(_ e: Episode) -> some View {
        let p = model.library.progress(for: e.id), on = e.id == episode?.id
        return Button { if on, let v = chosen { play(v) } else { episode = e; watch() } } label: {
            VStack(alignment: .leading, spacing: 2) {
                RemoteImage(url: ImageSize.resize(e.thumbnail ?? title.background, to: "w500")).frame(width: still, height: still * 9 / 16)
                    .overlay(alignment: .bottom) { if let p, p.position > 61 { Bar(value: p.fraction).padding(10) } }
                    .overlay { if on, going { ZStack { Color.black.opacity(0.5); ProgressView() } } }
                    .clipShape(.rect(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white, lineWidth: on ? 2.5 : 0)).padding(.bottom, 6)
                Text(e.isOut() ? "Episodio \(e.number)" : "Episodio \(e.number), próximamente").font(.system(size: 13)).foregroundStyle(Color.suave)
                Text(e.name).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                if let o = e.overview { Text(o).font(.system(size: 13)).foregroundStyle(Color.suave).lineLimit(2).multilineTextAlignment(.leading) }
            }
            .frame(width: still, alignment: .leading).contentShape(.rect)
        }
        .buttonStyle(.plain).disabled(!e.isOut()).opacity(e.isOut() ? 1 : 0.55)
        .accessibilityIdentifier("episodio").accessibilityAddTraits(on ? .isSelected : [])
    }

    // MARK: Datos

    private func load() async {
        guard let addon = model.addon else { return }
        error = nil
        await model.loadManifest()
        do { full = try await addon.details(kind: preview.kind, id: preview.id); pickEpisode() }
        catch is CancellationError {}
        catch { self.error = error.localizedDescription }
    }

    /// Donde te quedaste; si terminaste ese episodio, el que sigue; si no has visto nada, el primero.
    private func pickEpisode() {
        guard let full, full.kind == .series else { return }
        var next = full.episodes(in: full.seasons.first { $0 > 0 } ?? 0).first
        if let last = model.library.progress.first(where: { $0.title.id == full.id }), let e = last.episode {
            next = last.isFinished ? (full.episode(after: e).flatMap { $0.isOut() ? $0 : nil } ?? e) : e
        }
        episode = next
        if let s = next?.season { season = s }
    }

    private func findVersions() async {
        guard let id = videoID else { return }
        guard let addon = model.addon, await ready() else { return }
        if !fired { fired = true; if resume { going = true; if file == nil { go() } } else if autoplay { choosing += 1 } }
        guard found != id else { return go() }
        versions = []; chosen = nil; found = nil; versionsError = nil; note = nil; digging = false
        do {
            let v = try await addon.versions(kind: title.kind, videoID: id, file: file)
            guard !Task.isCancelled else { return }
            versions = v; chosen = file.flatMap { f in v.first { $0.key == f } }
        } catch is CancellationError { return } catch { if Task.isCancelled { return }; versionsError = error.localizedDescription }
        found = id; go()
    }

    /// "Buscar más opciones": tarda unos 10 segundos y pone el latino primero.
    private func dig() async {
        guard let id = found, id == videoID, let addon = model.addon, !digging else { return }
        digging = true; note = nil
        do {
            let v = try await addon.versions(kind: title.kind, videoID: id, file: file, more: true)
            guard found == id else { return }
            let had = versions.count; versions = Version.merge(versions, v); versionsError = nil
            let n = versions.count - had; note = n > 1 ? "Salieron \(n) más" : n == 1 ? "Salió una más" : "No salió nada nuevo"
        } catch { if found == id { note = error.localizedDescription } }
        if found == id { digging = false; dug = id }
    }

    private func ready() async -> Bool { await model.loadManifest(); return model.manifest?.hasStreams != false }

    private func play(_ v: Version) {
        guard let full else { return }
        lost = false; model.play(PlayRequest(title: full, episode: episode, version: v))
    }
}
