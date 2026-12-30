import SwiftUI
import AVKit
import LunetaCore

struct PlayerView: View {
    @Environment(AppModel.self) private var app
    var request: PlayRequest
    @State private var player: PlayerModel?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let player {
                if player.isRemote || ExternalScreen.shared.connected { RemoteView(player: player) } else { PlayerScreen(player: player) }
            }
        }
        .playerChrome(remote: remote)
        .onAppear {
            if player == nil {
                if let f = app.takeFloating() { player = f; f.returned() } else { player = PlayerModel(request, app: app) }
                player?.begin()
            }
            Here.turn(player: !remote)
        }
        .onChange(of: remote) { _, r in Here.turn(player: !r) }
        .onDisappear {
            if let p = player {
                if p.isRemote { p.leaveScreen() }
                if p.isFloating { app.keepFloating(p); if !p.isRemote { Backstage.keep(p.engine.view) } } else { p.end() }
            }
            player = nil; Here.turn(player: false)
        }
    }

    /// El video está en la tele y aquí queda el control.
    private var remote: Bool { player?.isRemote == true || ExternalScreen.shared.connected }
}

// MARK: Pantalla completa

private struct PlayerScreen: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var calm
    @Bindable var player: PlayerModel
    @AppStorage("tamanoSubtitulos") private var captionSize = 22.0
    private let pad = Here.isBig

    var body: some View {
        GeometryReader { g in
            ZStack {
                Surface(video: player.engine.view).ignoresSafeArea()
                Color.black.opacity(0.001).ignoresSafeArea().contentShape(.rect)
                    .gesture(SpatialTapGesture(count: 2).onEnded { twice($0.location.x < g.size.width / 2) }.exclusively(before: TapGesture().onEnded { once() }))
                    .simultaneousGesture(MagnifyGesture().onEnded { if ($0.magnification > 1.12) != player.filled, abs($0.magnification - 1) > 0.12 { player.toggleFill() } })
                    .accessibilityLabel("Video").accessibilityAddTraits(.isButton).accessibilityIdentifier("video").accessibilityAction { player.tapScreen() }
                if player.problem == nil, let l = player.line { caption(l) }
                if let h = player.hop { hopMark(h) }
                if let p = player.problem { Failure(player: player, text: p) { app.playing = nil } }
                else if player.showControls { controls.transition(.opacity) }
                else if player.isWaiting { ProgressView().controlSize(.large) }
                if let o = player.offer, player.problem == nil, player.panel == nil, player.freshOffer || player.showControls { skipButton(o) }
            }
        }
        .animation(calm ? nil : .easeOut(duration: 0.25), value: player.offer)
        .animation(calm ? nil : .easeOut(duration: 0.25), value: player.freshOffer)
        .animation(calm ? nil : .easeInOut(duration: 0.2), value: player.showControls)
        .animation(calm ? nil : .snappy(duration: 0.25), value: player.panel)
        .animation(.easeOut(duration: 0.15), value: player.hop)
        #if os(macOS)
        .onContinuousHover { if case .active = $0 { player.stir() } else { player.cursorLeft() } }
        .background { PlayerKeys(player: player) { app.playing = nil } }
        #endif
    }

    /// "Saltar intro": abajo a la derecha, encima de la línea de tiempo cuando se ven los controles.
    private func skipButton(_ o: Skip.Offer) -> some View {
        Button { player.skip() } label: {
            Label(o.text, systemImage: "forward.end.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.fondo)
                .padding(.horizontal, 18).frame(height: 46).background(.white, in: .rect(cornerRadius: 13, style: .continuous)).contentShape(.rect)
        }
        .buttonStyle(.plain).shadow(color: .black.opacity(0.4), radius: 10, y: 3).accessibilityIdentifier("saltar")
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
        .padding(.trailing, pad ? 28 : 12).padding(.bottom, player.showControls ? (pad ? 190 : 158) : (pad ? 44 : 22))
        .transition(.opacity)
    }

    /// Un panel de lado; en el iPhone ocupa el lugar de los botones de abajo.
    private var side: Bool { player.panel != nil && !lower }
    /// En la Mac un clic pausa y dos cambian a pantalla completa; en el iPhone y el iPad enseñan los controles y saltan 10 segundos.
    private func once() {
        #if os(macOS)
        if player.panel != nil { player.tapScreen() } else { player.toggle() }
        #else
        player.tapScreen()
        #endif
    }
    private func twice(_ left: Bool) {
        #if os(macOS)
        NSApp.keyWindow?.toggleFullScreen(nil)
        #else
        player.hop(left ? -10 : 10)
        #endif
    }
    private var lower: Bool { [.info, .people, .episodes].contains(player.panel) }

    private var controls: some View {
        ZStack {
            LinearGradient(stops: [.init(color: .black.opacity(0.55), location: 0), .init(color: .black.opacity(0.12), location: 0.34), .init(color: .black.opacity(0.12), location: 0.5), .init(color: .black.opacity(0.85), location: 1)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea().allowsHitTesting(false)
            if player.panel != nil {
                Color.black.opacity(0.3).ignoresSafeArea().contentShape(.rect).onTapGesture { player.tapScreen() }
                    .accessibilityLabel("Cerrar panel").accessibilityAddTraits(.isButton).accessibilityIdentifier("cerrar-panel")
            }
            VStack(spacing: 0) {
                top
                Spacer(minLength: 8)
                bottom.opacity(side && !pad ? 0 : 1).allowsHitTesting(!side || pad)
            }
            .padding(.top, Here.isMac ? 44 : pad ? 20 : 12).padding(.bottom, pad ? 20 : 12).padding(.horizontal, pad ? 24 : 0)
            if player.panel == nil { Transport(player: player, gap: pad ? 64 : 44) }
            if let p = player.panel, !lower {
                PanelCard(player: player, panel: p)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: p == .cast ? .topLeading : .bottomTrailing)
                    .padding(.top, p == .cast ? (Here.isMac ? 100 : pad ? 76 : 64) : 0).padding(.bottom, p == .cast ? 12 : (pad ? 170 : 8)).padding(.horizontal, pad ? 24 : 0)
                    .transition(.scale(scale: 0.94, anchor: p == .cast ? .topLeading : .bottomTrailing).combined(with: .opacity))
            }
        }
        .buttonStyle(.plain)
    }

    private var top: some View {
        HStack(spacing: 10) {
            Button { app.playing = nil } label: { RoundGlassLabel(icon: Here.isMac ? "chevron.left" : "xmark") }.accessibilityLabel("Cerrar").accessibilityIdentifier("cerrar")
            if player.canFloat { Button { player.float() } label: { RoundGlassLabel(icon: "pip.enter") }.accessibilityLabel("Imagen flotante").accessibilityIdentifier("flotante") }
            if player.engine.airPlay || !Here.isMac { AirPlayButton(player: player.engine.applePlayer, model: player).frame(width: 44, height: 44).glass(.circle).accessibilityLabel("AirPlay").accessibilityIdentifier("airplay") }
            else { Button { player.openAir() } label: { RoundGlassLabel(icon: "airplayvideo") }.accessibilityLabel("AirPlay").accessibilityIdentifier("airplay") }
            Button { player.open(.cast) } label: { RoundGlassLabel(icon: "tv.badge.wifi") }.accessibilityLabel("Mandar a Chromecast").accessibilityIdentifier("cast")
            Spacer()
            Button { player.toggleFill() } label: { RoundGlassLabel(icon: player.filled ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") }.accessibilityLabel(player.filled ? "Ver completo" : "Llenar la pantalla").accessibilityIdentifier("llenar")
            VolumeBar(player: player)
        }
    }

    private var bottom: some View {
        VStack(alignment: .leading, spacing: pad ? 12 : 6) {
            if lower, let p = player.panel { LowerCard(player: player, panel: p).transition(.move(edge: .bottom).combined(with: .opacity)) }
            else {
                HStack(alignment: .bottom, spacing: 10) {
                    Heading(player: player)
                    Spacer()
                    Tools(player: player)
                }
                Timeline(player: player)
            }
            HStack(spacing: 8) {
                tab("Información", .info, "informacion")
                tab("Reparto", .people, "reparto")
                if !player.request.title.episodes.isEmpty { tab("Episodios", .episodes, "episodios") }
            }
        }
    }

    private func tab(_ name: String, _ p: PlayerModel.Panel, _ id: String) -> some View {
        let on = player.panel == p
        return Button { player.open(p) } label: {
            Text(name).font(.system(size: 14, weight: .semibold)).foregroundStyle(on ? Color.fondo : .white).padding(.horizontal, 16).frame(height: 34)
                .background(on ? Color.white : .white.opacity(0.14), in: .capsule).frame(height: 44).contentShape(.rect)
        }
        .accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier(id)
    }

    private func hopMark(_ d: Double) -> some View {
        VStack(spacing: 6) { Image(systemName: d < 0 ? "backward.fill" : "forward.fill").font(.system(size: 26)); Text("\(Int(abs(d))) s").font(.system(size: 16, weight: .bold).monospacedDigit()) }
            .frame(width: 110, height: 110).background(.black.opacity(0.4), in: .circle)
            .frame(maxWidth: .infinity, alignment: d < 0 ? .leading : .trailing).padding(.horizontal, pad ? 120 : 60).allowsHitTesting(false).transition(.opacity)
    }

    /// Subtítulo de OpenSubtitles; sube cuando los controles están a la vista.
    private func caption(_ text: String) -> some View {
        Text(text).font(.system(size: (player.showControls ? min(17, captionSize) : captionSize) * (pad ? 1.4 : 1), weight: .semibold)).multilineTextAlignment(.center)
            .shadow(color: .black, radius: 2, y: 1).padding(.horizontal, 12).padding(.vertical, 4)
            .background(.black.opacity(0.5), in: .rect(cornerRadius: 8))
            .padding(.horizontal, pad ? 48 : 90).padding(.bottom, player.showControls ? (pad ? 190 : 128) : (pad ? 44 : 20))
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom).allowsHitTesting(false)
            .accessibilityIdentifier("subtitulo")
    }
}

// MARK: Piezas compartidas con el control de la tele

private struct Transport: View {
    @Bindable var player: PlayerModel
    var gap: CGFloat
    var body: some View {
        HStack(spacing: gap) {
            Button { player.jump(-10) } label: { RoundGlassLabel(icon: "gobackward.10", size: 58) }.accessibilityLabel("Retroceder 10 segundos").accessibilityIdentifier("atras")
            Group {
                if player.isWaiting || player.loadingNext { ProgressView().controlSize(.large).frame(width: 78, height: 78).glass(.circle) }
                else {
                    Button { player.toggle() } label: { RoundGlassLabel(icon: player.isPlaying ? "pause.fill" : "play.fill", size: 78) }
                        .accessibilityLabel(player.isPlaying ? "Pausar" : "Reproducir").accessibilityIdentifier("pausa")
                }
            }
            Button { player.jump(10) } label: { RoundGlassLabel(icon: "goforward.10", size: 58) }.accessibilityLabel("Adelantar 10 segundos").accessibilityIdentifier("adelante")
        }
        .buttonStyle(.plain)
    }
}

private struct Heading: View {
    var player: PlayerModel
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let e = player.request.episode { Text("\(player.request.title.name), \(e.code)").font(.system(size: 13, weight: .medium)).foregroundStyle(.white.opacity(0.88)) }
            Text(player.request.episode?.name ?? player.request.title.name).font(.system(size: 21, weight: .bold)).lineLimit(1)
        }
    }
}

/// Velocidad, audio, subtítulos y siguiente.
private struct Tools: View {
    @Bindable var player: PlayerModel
    var body: some View {
        HStack(spacing: 10) {
            Button { player.open(.speed) } label: {
                Group { if player.rate == 1 { Image(systemName: "gauge.with.dots.needle.50percent").font(.system(size: 18, weight: .semibold)) } else { Text(speedName(player.rate)).font(.system(size: 13, weight: .bold)) } }
                    .frame(width: 44, height: 44).contentShape(.circle).glass(.circle)
            }
            .accessibilityLabel("Velocidad, \(speedName(player.rate))").accessibilityIdentifier("boton-velocidad")
            Button { player.open(.audio) } label: { RoundGlassLabel(icon: "waveform") }.accessibilityLabel("Audio").accessibilityIdentifier("boton-audio")
            Button { player.open(.subtitles) } label: { RoundGlassLabel(icon: player.onlineID != nil || player.subtitleID != nil ? "captions.bubble.fill" : "captions.bubble") }.accessibilityLabel("Subtítulos").accessibilityIdentifier("boton-subtitulos")
            if player.canGoNext { Button { player.next() } label: { RoundGlassLabel(icon: "forward.end.fill") }.accessibilityLabel("Siguiente episodio").accessibilityIdentifier("siguiente") }
        }
        .buttonStyle(.plain)
    }
}

private func speedName(_ r: Float) -> String { r == 1 ? "1x" : "\(r.formatted(.number.precision(.fractionLength(0...2))))x" }

private struct Timeline: View {
    @Bindable var player: PlayerModel
    var body: some View {
        HStack(spacing: 12) {
            Text(Pick.clock(player.dragging ?? player.position)).frame(width: 62, alignment: .leading).accessibilityIdentifier("tiempo")
            Scrubber(player: player)
            Text("-" + Pick.clock(player.duration - (player.dragging ?? player.position))).frame(width: 66, alignment: .trailing)
        }
        .font(.system(size: 13, weight: .semibold).monospacedDigit())
    }
}

private struct Failure: View {
    var player: PlayerModel
    var text: String
    var close: () -> Void
    var body: some View {
        VStack(spacing: 16) {
            Text(text).font(.system(size: 18, weight: .semibold)).multilineTextAlignment(.center)
            HStack(spacing: 12) {
                Button { player.retry() } label: { pill("Intentar de nuevo") }
                if player.canReturn { Button { player.stopCasting() } label: { pill("Ver aquí") } }
                else { Button(action: close) { pill("Elegir otra versión") }.accessibilityIdentifier("cerrar") }
            }
            .buttonStyle(.plain)
        }
        .padding(30)
    }
    private func pill(_ t: String) -> some View { Text(t).font(.system(size: 14, weight: .semibold)).padding(.horizontal, 16).frame(height: 44).contentShape(.capsule).glass(.capsule) }
}

private struct Scrubber: View {
    @Bindable var player: PlayerModel
    var body: some View {
        GeometryReader { g in
            let total = max(player.duration, 1), f = min(1, max(0, (player.dragging ?? player.position) / total)), on = player.dragging != nil
            ZStack(alignment: .leading) {
                Capsule().fill(.white.opacity(0.36)).frame(height: on ? 10 : 7)
                Capsule().fill(.white).frame(width: g.size.width * f, height: on ? 10 : 7)
                if player.dragging == nil, let l = player.looking { Capsule().fill(.white).frame(width: 3, height: 15).offset(x: g.size.width * min(1, l / total) - 1.5) }
                Circle().fill(.white).shadow(radius: 3).frame(width: on ? 24 : 18, height: on ? 24 : 18).offset(x: g.size.width * f - (on ? 12 : 9))
            }
            .frame(maxHeight: .infinity).contentShape(.rect)
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { player.dragging = min(1, max(0, $0.location.x / g.size.width)) * total }
                .onEnded { _ in if let d = player.dragging { player.dragging = nil; player.go(d); player.lookAway(after: 1.5) } })
            .onContinuousHover {
                if case .active(let p) = $0 { if player.dragging == nil { player.look(at: min(1, max(0, p.x / g.size.width)) * total) } } else if player.dragging == nil { player.lookAway() }
            }
            .overlay(alignment: .topLeading) {
                if let l = player.looking, let k = player.peek {
                    PeekCard(peek: k, back: ImageSize.resize(player.request.title.background, to: "w300"), time: l).offset(x: min(max(0, g.size.width * l / total - PeekCard.width / 2), max(0, g.size.width - PeekCard.width)), y: -PeekCard.height - 10)
                }
            }
        }
        .frame(height: 32)
        .accessibilityElement().accessibilityLabel("Posición").accessibilityValue(Pick.clock(player.position)).accessibilityIdentifier("barra")
        .accessibilityAdjustableAction { player.jump($0 == .increment ? 10 : -10) }
    }
}

// MARK: Paneles

private struct PanelCard: View {
    @Bindable var player: PlayerModel
    var panel: PlayerModel.Panel
    @AppStorage("tamanoSubtitulos") private var captionSize = 22.0
    private let pad = Here.isBig
    private let cast = CastCenter.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.suave).padding(.leading, 12).padding(.top, 2)
            switch panel {
            case .audio: audio
            case .subtitles: subtitles
            case .speed: speed
            case .cast: chromecast
            default: EmptyView()
            }
        }
        .padding(12).frame(width: panel == .subtitles ? 390 : panel == .speed ? 220 : 330).frame(maxHeight: pad ? 460 : 300, alignment: .top).fixedSize(horizontal: false, vertical: true)
        .background(Color(red: 0.13, green: 0.125, blue: 0.2).opacity(0.96), in: .rect(cornerRadius: 26))
        .overlay(RoundedRectangle(cornerRadius: 26).stroke(.white.opacity(0.2), lineWidth: 1))
        .buttonStyle(.plain)
    }

    private var title: String {
        switch panel { case .audio: "Audio"; case .subtitles: "Subtítulos"; case .speed: "Velocidad"; default: "Mandar a la TV" }
    }

    @ViewBuilder private var audio: some View {
        rows {
            if player.audio.isEmpty { note("Una sola pista") }
            ForEach(player.audio) { t in line(t.name, on: t.id == player.audioID) { player.choose(audio: t.id) } }
        }
        stepper("Sincronía", value: player.audioShift, less: "Adelantar audio", more: "Atrasar audio", id: "audio", step: 0.05) { player.nudgeAudio($0) }
    }

    /// "Español latino", "Español latino 2"... sin nombres de archivo.
    private func numbered(_ i: Int) -> String {
        let l = player.online[i].label, n = player.online[...i].filter { $0.label == l }.count
        return n > 1 ? "\(l) \(n)" : l
    }

    @ViewBuilder private var subtitles: some View {
        rows {
            line("Desactivados", on: player.subtitleID == nil && player.onlineID == nil) { player.choose(subtitle: nil) }
            ForEach(player.subtitles) { t in line(t.name, on: t.id == player.subtitleID && player.onlineID == nil) { player.choose(subtitle: t.id) } }
            Text("OpenSubtitles").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.suave).padding(.leading, 12).padding(.top, 8)
            switch player.onlineState {
            case .searching: note("Buscando…")
            case .failed: note("No se pudieron cargar")
            case .ready where player.online.isEmpty: note("No hay en español ni inglés")
            default: EmptyView()
            }
            ForEach(Array(player.online.enumerated()), id: \.element.id) { i, h in line(numbered(i), on: h.id == player.onlineID, busy: player.onlineState == .loading(h.id)) { player.choose(online: h) } }
        }
        if player.onlineID != nil {
            stepper("Sincronía", value: player.shift, less: "Adelantar subtítulos", more: "Atrasar subtítulos", id: "subtitulos", step: 0.25) { player.nudge($0) }
            HStack {
                Text("Tamaño").font(.system(size: 14, weight: .medium)).padding(.leading, 12); Spacer()
                button("textformat.size.smaller", "Letra más chica") { captionSize = max(16, captionSize - 3); player.poke() }
                button("textformat.size.larger", "Letra más grande") { captionSize = min(37, captionSize + 3); player.poke() }
            }
        }
    }

    private var speed: some View {
        rows { ForEach([Float(0.5), 0.75, 1, 1.25, 1.5, 2], id: \.self) { r in line(r == 1 ? "Normal" : speedName(r), on: player.rate == r) { player.choose(rate: r) } } }
    }

    @ViewBuilder private var chromecast: some View {
        if cast.devices.isEmpty {
            HStack(spacing: 12) { ProgressView(); Text("Buscando TVs en tu Wi-Fi…").font(.system(size: 15, weight: .medium)) }.padding(12)
            note2("Tu Chromecast o Google TV debe estar en el mismo Wi-Fi. La primera vez, \(Here.isMac ? "macOS" : "iOS") te pide permiso para usar la red local.")
            if cast.denied { note2("Falta ese permiso: actívalo en Ajustes, Privacidad, Red local.") }
        } else {
            rows { ForEach(cast.devices) { d in Button { player.cast(to: d) } label: { row(d.name, icon: "tv") } } }
            note2("El video pasa por este aparato: déjalo prendido y con Luneta abierta.")
        }
    }

    private func rows(@ViewBuilder _ r: () -> some View) -> some View { ScrollView { VStack(alignment: .leading, spacing: 2) { r() } }.scrollBounceBehavior(.basedOnSize).frame(maxHeight: pad ? 310 : panel == .subtitles && player.onlineID != nil ? 148 : panel == .audio ? 190 : 236).fixedSize(horizontal: false, vertical: true) }
    private func note(_ t: String) -> some View { Text(t).font(.system(size: 14)).foregroundStyle(Color.suave).padding(.horizontal, 12).frame(height: 36) }
    private func note2(_ t: String) -> some View { Text(t).font(.system(size: 13)).foregroundStyle(Color.suave).padding(.horizontal, 12).padding(.bottom, 6).fixedSize(horizontal: false, vertical: true) }

    private func stepper(_ name: String, value: Double, less: String, more: String, id: String, step: Double, _ f: @escaping (Double) -> Void) -> some View {
        HStack(spacing: 6) {
            Text(name).font(.system(size: 14, weight: .medium)).padding(.leading, 12); Spacer(minLength: 4)
            button("minus", less) { f(-step) }.accessibilityIdentifier("menos-\(id)")
            Button { f(0) } label: { Text(value == 0 ? "0 s" : String(format: "%+.2f s", value)).font(.system(size: 13, weight: .semibold).monospacedDigit()).frame(width: 62, height: 40).contentShape(.rect) }.accessibilityLabel("\(name), \(value.formatted()) segundos. Toca para dejar en cero.").accessibilityIdentifier("valor-\(id)")
            button("plus", more) { f(step) }.accessibilityIdentifier("mas-\(id)")
        }
    }

    private func button(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).font(.system(size: 14, weight: .bold)).frame(width: 44, height: 40).background(.white.opacity(0.14), in: .rect(cornerRadius: 12)).contentShape(.rect) }.accessibilityLabel(label).buttonRepeatBehavior(.enabled)
    }

    private func line(_ text: String, detail: String? = nil, on: Bool, busy: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { row(text, detail: detail, on: on, busy: busy) }.accessibilityAddTraits(on ? .isSelected : [])
    }

    private func row(_ text: String, detail: String? = nil, on: Bool = false, busy: Bool = false, icon: String? = nil) -> some View {
        HStack(spacing: 10) {
            if let icon { Image(systemName: icon).font(.system(size: 16, weight: .medium)) }
            VStack(alignment: .leading, spacing: 0) {
                Text(text).font(.system(size: 15, weight: .medium)).lineLimit(1)
                if let d = detail, !d.isEmpty { Text(d).font(.system(size: 11)).foregroundStyle(Color.suave).lineLimit(1).truncationMode(.middle) }
            }
            Spacer(minLength: 4)
            if busy { ProgressView() } else if on { Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)) }
        }
        .padding(.horizontal, 12).frame(height: 44).background(.white.opacity(on ? 0.18 : 0), in: .rect(cornerRadius: 13)).contentShape(.rect)
    }
}

/// Información, reparto y episodios: sube desde abajo sin parar el video.
private struct LowerCard: View {
    @Environment(AppModel.self) private var app
    @Bindable var player: PlayerModel
    var panel: PlayerModel.Panel
    private let pad = Here.isBig

    var body: some View {
        let t = player.request.title, e = player.request.episode
        Group {
            switch panel {
            case .info:
                HStack(alignment: .top, spacing: 18) {
                    RemoteImage(url: ImageSize.resize(e?.thumbnail ?? t.background ?? t.poster, to: "w780")).aspectRatio(16 / 9, contentMode: .fit).frame(height: pad ? 200 : 128).clipShape(.rect(cornerRadius: 14))
                    VStack(alignment: .leading, spacing: 6) {
                        Text(e?.name ?? t.name).font(.system(size: pad ? 24 : 19, weight: .bold)).lineLimit(1)
                        Text([e.map { "\(t.name), \($0.code)" }, facts(t), player.request.version.name].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "  ·  ")).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.suave).lineLimit(1)
                        ScrollView { Text(e?.overview ?? t.overview ?? "Sin descripción").font(.system(size: pad ? 16 : 14)).frame(maxWidth: .infinity, alignment: .leading) }.scrollBounceBehavior(.basedOnSize)
                    }
                    VStack(spacing: 8) {
                        action("Desde el inicio", "arrow.counterclockwise") { player.panel = nil; player.go(0) }
                        action(app.isLiked(t) ? "En Mi lista" : "Mi lista", app.isLiked(t) ? "heart.fill" : "heart") { app.toggleLike(t); player.poke() }
                    }
                    .frame(width: 168)
                }
                .padding(16)
            case .people:
                if let l = player.people {
                    if l.isEmpty { Text("No hay datos del reparto.").foregroundStyle(Color.suave).frame(maxWidth: .infinity, maxHeight: .infinity) }
                    ScrollView(.horizontal) {
                        LazyHStack(alignment: .top, spacing: 14) {
                            ForEach(l) { p in
                                VStack(spacing: 5) {
                                    Circle().fill(.white.opacity(0.1)).overlay { Text(initials(p.name)).font(.system(size: 22, weight: .semibold)).foregroundStyle(Color.suave) }
                                        .overlay { if let u = p.photo { RemoteImage(url: URL(string: u)) } }.clipShape(.circle).frame(width: pad ? 110 : 80, height: pad ? 110 : 80)
                                    Text(p.name).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                                    Text(p.role ?? "").font(.system(size: 11)).foregroundStyle(Color.suave).lineLimit(1)
                                }
                                .frame(width: pad ? 130 : 98).accessibilityElement(children: .combine).accessibilityIdentifier("actor")
                            }
                        }
                        .padding(16)
                    }
                    .scrollIndicators(.never).arrows()
                } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
            default:
                ScrollViewReader { proxy in
                    ScrollView(.horizontal) {
                        LazyHStack(alignment: .top, spacing: 12) {
                            ForEach(t.episodes(in: e?.season ?? 1)) { x in
                                Button { if x.id != e?.id { player.play(episode: x) } } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        RemoteImage(url: ImageSize.resize(x.thumbnail ?? t.background, to: "w500")).frame(width: pad ? 230 : 160, height: pad ? 129 : 90).clipShape(.rect(cornerRadius: 11))
                                            .overlay { RoundedRectangle(cornerRadius: 11).stroke(.white, lineWidth: x.id == e?.id ? 2.5 : 0) }
                                        Text("\(x.number). \(x.name)").font(.system(size: 13, weight: .semibold)).lineLimit(1)
                                    }
                                    .frame(width: pad ? 230 : 160, alignment: .leading).contentShape(.rect)
                                }
                                .disabled(!x.isOut()).opacity(x.isOut() ? 1 : 0.5).id(x.id)
                            }
                        }
                        .padding(16)
                    }
                    .scrollIndicators(.never).onAppear { if let id = e?.id { proxy.scrollTo(id, anchor: .leading) } }
                }
            }
        }
        .frame(maxWidth: .infinity).frame(height: pad ? 240 : 160)
        .background(Color(red: 0.13, green: 0.125, blue: 0.2).opacity(0.94), in: .rect(cornerRadius: 24)).clipShape(.rect(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(.white.opacity(0.18), lineWidth: 1))
        .buttonStyle(.plain)
    }

    private func initials(_ n: String) -> String { n.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined() }
    private func action(_ t: String, _ icon: String, _ f: @escaping () -> Void) -> some View {
        Button(action: f) { Label(t, systemImage: icon).font(.system(size: 14, weight: .semibold)).lineLimit(1).frame(maxWidth: .infinity).frame(height: 44).background(.white.opacity(0.15), in: .capsule).contentShape(.capsule) }
    }
}

// MARK: Control mientras el video está en la tele

struct RemoteView: View {
    @Environment(AppModel.self) private var app
    @Bindable var player: PlayerModel
    private let screen = ExternalScreen.shared

    var body: some View {
        let t = player.request.title
        ZStack {
            RemoteImage(url: ImageSize.resize(t.background ?? t.poster, to: "w780")).blur(radius: 50).opacity(0.55).ignoresSafeArea()
            Color.fondo.opacity(0.45).ignoresSafeArea()
            VStack(spacing: 20) {
                HStack {
                    Button { app.playing = nil } label: { RoundGlassLabel(icon: player.isRemote ? "chevron.down" : "xmark") }.accessibilityLabel(player.isRemote ? "Minimizar" : "Cerrar").accessibilityIdentifier("cerrar")
                    Spacer()
                    Label(player.placeName ?? "Pantalla duplicada", systemImage: "tv").font(.system(size: 15, weight: .semibold)).lineLimit(1).padding(.horizontal, 16).frame(height: 44).glass(.capsule)
                    Spacer()
                    if player.isCasting { Button { player.stopCasting() } label: { RoundGlassLabel(icon: "iphone.and.arrow.forward") }.accessibilityLabel("Dejar de transmitir y ver aquí") }
                    else if player.airPlaying != nil { AirPlayButton(player: player.engine.applePlayer, model: player).frame(width: 44, height: 44).glass(.circle).accessibilityLabel("AirPlay") } else { Color.clear.frame(width: 44, height: 44) }
                }
                Spacer(minLength: 0)
                if let p = player.problem { Failure(player: player, text: p) { app.playing = nil } }
                else {
                    PosterView(title: t, radius: 22).frame(maxHeight: 340).shadow(color: .black.opacity(0.5), radius: 24, y: 12)
                    VStack(spacing: 3) {
                        Text(player.request.episode?.name ?? t.name).font(.system(size: 24, weight: .bold)).lineLimit(1)
                        Text(player.request.episode.map { "\(t.name), \($0.code)" } ?? facts(t)).font(.system(size: 15)).foregroundStyle(Color.suave).lineLimit(1)
                    }
                    Timeline(player: player)
                    Transport(player: player, gap: 34)
                    if player.connecting { Text("Preparando el video para la TV…").font(.system(size: 14)).foregroundStyle(Color.suave) }
                    VolumeBar(player: player).opacity(player.isRemote ? 0 : 1).frame(height: player.isRemote ? 0 : 44)
                    Tools(player: player)
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: 480).padding(20)
            if let p = player.panel {
                Color.black.opacity(0.4).ignoresSafeArea().contentShape(.rect).onTapGesture { player.panel = nil }
                PanelCard(player: player, panel: p)
            }
        }
        .buttonStyle(.plain)
    }
}

/// Barrita sobre las pestañas mientras algo sigue en la tele.
struct MiniRemote: View {
    @Environment(AppModel.self) private var app
    @Environment(\.look) private var look
    var player: PlayerModel
    var body: some View {
        HStack(spacing: 12) {
            PosterView(title: player.request.title, radius: 7).frame(width: 34, height: 51)
            VStack(alignment: .leading, spacing: 1) {
                Text(player.request.episode?.name ?? player.request.title.name).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                Text("En \(player.placeName ?? "la TV")").font(.system(size: 12)).foregroundStyle(Color.suave).lineLimit(1)
            }
            Spacer(minLength: 4)
            Button { player.toggle() } label: { Image(systemName: player.isPlaying ? "pause.fill" : "play.fill").font(.system(size: 20)).frame(width: 44, height: 44) }.accessibilityLabel(player.isPlaying ? "Pausar" : "Reproducir")
            Button { app.closeFloating() } label: { Image(systemName: "xmark").font(.system(size: 16, weight: .semibold)).frame(width: 40, height: 44) }.accessibilityLabel("Dejar de transmitir")
        }
        .buttonStyle(.plain).padding(.leading, 12).padding(.trailing, 6).frame(height: 66).glass(.rect(cornerRadius: 22))
        .contentShape(.rect).onTapGesture { app.restore() }
        .frame(maxWidth: 520).padding(.horizontal, 20).padding(.bottom, look.wide ? 20 : 62)
        .accessibilityElement(children: .contain).accessibilityIdentifier("mini-control")
    }
}
