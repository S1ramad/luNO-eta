import SwiftUI
import CryptoKit
import CoreImage.CIFilterBuiltins
import LunetaCore
#if os(iOS)
import AVFoundation
#endif

// Entrar en la tele (o en la Mac) con el teléfono. El otro aparato enseña un QR; el teléfono, que ya tiene sesión, lo aprueba.

private func text64(_ d: Data) -> String { d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
private func data64(_ s: String) -> Data? {
    var b = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/"); while b.count % 4 != 0 { b += "=" }
    return Data(base64Encoded: b)
}

/// Lo que trae el QR: luneta://tv?c=código&k=llave pública del aparato.
struct Invite: Equatable, Identifiable {
    var code: String
    var key: Data
    var id: String { code }

    init?(_ url: URL) {
        guard url.scheme == "luneta", url.host() == "tv", let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let c = q.first(where: { $0.name == "c" })?.value, (32...64).contains(c.count), c.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }),
              let k = q.first(where: { $0.name == "k" })?.value.flatMap(data64), k.count == 32 else { return nil }
        code = c; key = k
    }
}

/// Lo que guarda el aparato que enseña el QR. El secreto y la llave privada nunca salen de él.
struct Ticket {
    let code = Cloud.randomCode()
    let secret = Cloud.randomCode()
    let key = Curve25519.KeyAgreement.PrivateKey()
    let made = Date()
    var url: URL { URL(string: "luneta://tv?c=\(code)&k=\(text64(key.publicKey.rawRepresentation))")! }
}

/// El link del addon viaja cerrado con la llave que venía en el QR: solo lo abre el aparato que lo enseñó.
enum LinkBox {
    private static func lock(_ s: SharedSecret, _ code: String) -> SymmetricKey { s.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data(code.utf8), sharedInfo: Data("luneta-link".utf8), outputByteCount: 32) }

    static func seal(_ link: String, for i: Invite) -> String? {
        let mine = Curve25519.KeyAgreement.PrivateKey()
        guard let theirs = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: i.key), let s = try? mine.sharedSecretFromKeyAgreement(with: theirs),
              let b = try? ChaChaPoly.seal(Data(link.utf8), using: lock(s, i.code)) else { return nil }
        return (mine.publicKey.rawRepresentation + b.combined).base64EncodedString()
    }

    static func open(_ box: String, with t: Ticket) -> String? {
        guard let d = Data(base64Encoded: box), d.count > 60, let theirs = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: d.prefix(32)),
              let s = try? t.key.sharedSecretFromKeyAgreement(with: theirs), let b = try? ChaChaPoly.SealedBox(combined: d.dropFirst(32)),
              let p = try? ChaChaPoly.open(b, using: lock(s, t.code)) else { return nil }
        return String(data: p, encoding: .utf8)
    }
}

// MARK: El aparato que enseña el QR

struct QRCode: View {
    var text: String
    var body: some View {
        if let i = Self.draw(text) { Image(decorative: i, scale: 1).interpolation(.none).resizable().scaledToFit() }
    }
    private static func draw(_ t: String) -> CGImage? {
        let f = CIFilter.qrCodeGenerator(); f.message = Data(t.utf8); f.correctionLevel = "M"
        guard let o = f.outputImage else { return nil }
        return CIContext().createCGImage(o, from: o.extent)
    }
}

struct PhoneSignIn: View {
    @Environment(AppModel.self) private var model
    @State private var ticket: Ticket?
    @State private var error: String?
    @State private var round = 0

    var body: some View {
        VStack(spacing: 14) {
            Text("Entra con tu teléfono").font(.system(size: 32, weight: .bold)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
            Text("En luNO-eta de tu iPhone toca el ícono del QR, arriba en Inicio, y apunta aquí. También sirve la cámara normal.").font(.system(size: 17)).foregroundStyle(Color.suave).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            ZStack {
                RoundedRectangle(cornerRadius: 28, style: .continuous).fill(.white)
                if let ticket { QRCode(text: ticket.url.absoluteString).padding(22).accessibilityLabel("Código QR para entrar").accessibilityIdentifier("qr") }
                else if error == nil { ProgressView().tint(Color.fondo) }
                else { Image(systemName: "wifi.exclamationmark").font(.system(size: 44)).foregroundStyle(Color.fondo) }
            }
            .frame(width: 280, height: 280).padding(.vertical, 14)
            if let error {
                Text(error).font(.system(size: 14)).foregroundStyle(Color.coral).multilineTextAlignment(.center)
                Button("Intentar de nuevo") { round += 1 }.font(.system(size: 16, weight: .semibold)).buttonStyle(TextTap())
            } else {
                HStack(spacing: 8) { ProgressView().controlSize(.small); Text("Esperando a tu teléfono…") }.font(.system(size: 15)).foregroundStyle(Color.suave)
            }
        }
        .task(id: round) { await run() }
    }

    /// Cambia el código antes de que venza y pregunta cada 2 segundos.
    private func run() async {
        error = nil
        while !Task.isCancelled {
            let t = Ticket()
            do {
                try await model.start(t); ticket = t
                while Date().timeIntervalSince(t.made) < 270 {
                    try await Task.sleep(for: .seconds(2))
                    do { if try await model.claim(t) { return } } catch CloudError.offline {} // un tropiezo de red no cancela
                }
            } catch is CancellationError { return } catch CloudError.qrExpired {} catch { self.error = error.localizedDescription; ticket = nil; return }
        }
    }
}

// MARK: El teléfono

private func article(_ kind: String) -> String { "tu \(kind == "Tele" ? "TV" : kind)" }

/// Cuando el QR se leyó con la cámara normal, la app pregunta antes.
struct AskInvite: ViewModifier {
    @Environment(AppModel.self) private var model
    @State private var kind = ""
    @State private var ask = false
    @State private var result: String?

    func body(content: Content) -> some View {
        content
            .task(id: "\(model.invite?.code ?? "")\(model.email ?? "")") {
                guard let i = model.invite, model.email != nil else { return }
                do { kind = try await model.peek(i); ask = true } catch is CancellationError {} catch { model.invite = nil; result = error.localizedDescription }
            }
            .alert("¿Quieres iniciar sesión?", isPresented: $ask, presenting: model.invite) { i in
                Button("Iniciar sesión") { approve(i) }
                Button("Cancelar", role: .cancel) { model.invite = nil }
            } message: { _ in Text("Vas a entrar con \(model.email ?? "tu cuenta") en \(article(kind)). Acéptalo solo si el código está en un aparato tuyo.") }
            .alert(result ?? "", isPresented: Binding { result != nil } set: { if !$0 { result = nil } }) { Button("Listo") {} }
    }

    private func approve(_ i: Invite) {
        model.invite = nil
        Task { do { result = "Listo, ya entraste en \(article(try await model.approve(i).kind))." } catch { result = error.localizedDescription } }
    }
}

#if os(iOS)
/// La cámara de la app: al leer el código, el otro aparato entra solo.
struct ScanView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    private enum Stage: Equatable { case looking, working, done(String, Bool), failed(String), denied }
    @State private var stage = Stage.looking
    @State private var hint: String?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if stage == .looking || stage == .working { Camera(live: stage == .looking, found: found).ignoresSafeArea() }
            switch stage {
            case .looking, .working:
                RoundedRectangle(cornerRadius: 34, style: .continuous).stroke(.white, lineWidth: 4).frame(width: 250, height: 250)
                    .overlay { if stage == .working { ProgressView().controlSize(.large).padding(26).glass(.circle) } }
                VStack {
                    Spacer()
                    Text(hint ?? "Apunta al código de tu TV. Escanea solo códigos de aparatos tuyos.").font(.system(size: 16, weight: .semibold)).multilineTextAlignment(.center).padding(.horizontal, 22).padding(.vertical, 14).glass(.rect(cornerRadius: 22)).padding(24)
                }
            case .done(let kind, let link):
                message("checkmark.circle.fill", "Ya entraste en \(article(kind))", link ? "También le pasamos tu link para reproducir. Si no fuiste tú, cierra esa sesión en Ajustes, Mis aparatos." : "Si no fuiste tú, cierra esa sesión en Ajustes, Mis aparatos.", "Listo") { dismiss() }
            case .failed(let t): message("exclamationmark.triangle.fill", "No se pudo", t, "Escanear otra vez") { hint = nil; stage = .looking }
            case .denied: message("camera.fill", "luNO-eta no puede usar la cámara", "Actívala en los ajustes del teléfono, en luNO-eta, Cámara.", "Abrir Ajustes") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }
            }
        }
        .overlay(alignment: .topLeading) { Button { dismiss() } label: { RoundGlassLabel(icon: "xmark") }.buttonStyle(.plain).padding(16).accessibilityLabel("Cerrar").accessibilityIdentifier("cerrar-camara") }
        .task { if await !AVCaptureDevice.requestAccess(for: .video) { stage = .denied } }
        .sensoryFeedback(.success, trigger: stage) { _, now in if case .done = now { true } else { false } }
    }

    private func message(_ icon: String, _ title: String, _ text: String, _ button: String, _ action: @escaping () -> Void) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon).font(.system(size: 60)).foregroundStyle(Color.coral)
            Text(title).font(.system(size: 26, weight: .bold)).multilineTextAlignment(.center)
            Text(text).font(.system(size: 16)).foregroundStyle(Color.suave).multilineTextAlignment(.center)
            BigButton(text: button, action: action).padding(.top, 14)
        }
        .frame(maxWidth: 420).padding(28)
    }

    private func found(_ s: String) {
        guard stage == .looking else { return }
        guard let u = URL(string: s), let i = Invite(u) else { hint = "Ese código no es de luNO-eta."; return }
        stage = .working
        Task { do { let r = try await model.approve(i); stage = .done(r.kind, r.withLink) } catch { stage = .failed(error.localizedDescription) } }
    }
}

private struct Camera: UIViewRepresentable {
    var live: Bool
    var found: (String) -> Void
    func makeCoordinator() -> Eye { Eye() }
    func makeUIView(context: Context) -> Eye.Screen { context.coordinator.screen }
    func updateUIView(_ v: Eye.Screen, context: Context) { context.coordinator.found = live ? found : nil }
    static func dismantleUIView(_ v: Eye.Screen, coordinator: Eye) { coordinator.stop() }

    final class Eye: NSObject, AVCaptureMetadataOutputObjectsDelegate {
        final class Screen: UIView {
            override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
            var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
        }
        let screen = Screen()
        var found: ((String) -> Void)?
        private let session = AVCaptureSession()
        private let queue = DispatchQueue(label: "camara")

        override init() {
            super.init()
            screen.preview.session = session; screen.preview.videoGravity = .resizeAspectFill
            Task { @MainActor [weak self] in if await AVCaptureDevice.requestAccess(for: .video) { self?.start() } }
        }

        private func start() {
            guard session.inputs.isEmpty, let cam = AVCaptureDevice.default(for: .video), let i = try? AVCaptureDeviceInput(device: cam), session.canAddInput(i) else { return }
            let o = AVCaptureMetadataOutput()
            session.addInput(i)
            guard session.canAddOutput(o) else { return }
            session.addOutput(o); o.setMetadataObjectsDelegate(self, queue: .main); o.metadataObjectTypes = [.qr]
            queue.async { [session] in session.startRunning() }
        }

        func stop() { found = nil; queue.async { [session] in session.stopRunning() } }

        func metadataOutput(_ o: AVCaptureMetadataOutput, didOutput l: [AVMetadataObject], from c: AVCaptureConnection) {
            if let s = l.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first { found?(s) }
        }
    }
}
#endif
