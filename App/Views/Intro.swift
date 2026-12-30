import SwiftUI

/// Al abrir: las nubes se van deshaciendo y dejan ver la luna del logo. Dura tres segundos y medio, no estorba y lo de atrás ya se está cargando.
struct Intro: View {
    @MainActor private static var seen = false
    @State private var on = !Intro.seen
    @State private var clear = false
    @State private var faded = false
    @State private var gone = false
    @State private var moon = false
    @State private var glow = false
    @State private var out = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        if on {
            GeometryReader { g in
                let m = min(g.size.width, g.size.height) * 0.3, x = g.size.width / 2, y = g.size.height / 2
                ZStack {
                    Color.fondo
                    RadialGradient(stops: [.init(color: Color(red: 0.44, green: 0.243, blue: 0.91).opacity(0.5), location: 0), .init(color: Color(red: 0.275, green: 0.157, blue: 0.627).opacity(0.18), location: 0.45), .init(color: .clear, location: 1)], center: .center, startRadius: 0, endRadius: m * 2.5)
                        .frame(width: m * 5, height: m * 5).scaleEffect(glow ? 1 : 0.7).opacity(glow ? 1 : 0).position(x: x, y: y)
                    looseImage("luna-sola").resizable().scaledToFit().frame(width: m, height: m).scaleEffect(moon ? 1 : 0.93).opacity(moon ? 1 : 0.15).position(x: x, y: y)
                    if !still {
                        cloud(1, 0.5, m, top: -0.66, from: (-0.18, 0, 1.12), to: (-0.84, -0.05, 1.36)).position(x: x, y: y)
                        cloud(2, 0.458, m, top: -0.42, from: (0.18, 0, 1.12), to: (0.84, 0.04, 1.36)).position(x: x, y: y)
                        cloud(3, 0.368, m, top: -0.08, from: (0, 0, 1.1), to: (-0.1, 0.52, 1.36)).position(x: x, y: y)
                    }
                }
            }
            .ignoresSafeArea().opacity(out ? 0 : 1).allowsHitTesting(false).accessibilityHidden(true)
            .onAppear {
                Self.seen = true
                withAnimation(.timingCurve(0.33, 0.06, 0.55, 1, duration: 3.4)) { clear = true }
                withAnimation(.timingCurve(0.4, 0, 0.6, 1, duration: 1.9).delay(0.15)) { faded = true }
                withAnimation(.timingCurve(0.4, 0, 0.6, 1, duration: 2.1).delay(0.5)) { gone = true }
                withAnimation(.timingCurve(0.35, 0, 0.3, 1, duration: 2.3).delay(0.1)) { moon = true }
                withAnimation(.timingCurve(0.4, 0, 0.4, 1, duration: 2.6).delay(0.2)) { glow = true }
                withAnimation(.timingCurve(0.4, 0, 0.6, 1, duration: 0.6).delay(2.75)) { out = true }
            }
            .task { try? await Task.sleep(for: .seconds(3.4)); on = false }
        }
    }

    /// Las medidas van en lunas: la nube mide 2.3 de ancho; from y to son cuánto se corre (de su tamaño) y su escala. Debajo va la misma nube ya hecha niebla, que es lo último que se deshace.
    private func cloud(_ n: Int, _ shape: CGFloat, _ m: CGFloat, top: CGFloat, from: (CGFloat, CGFloat, CGFloat), to: (CGFloat, CGFloat, CGFloat)) -> some View {
        let w = m * 2.3, h = w * shape, p = clear ? to : from
        return ZStack {
            looseImage("niebla\(n)").resizable().frame(width: w * 1.3, height: h * 1.3).opacity(gone ? 0 : 1)
            looseImage("nube\(n)").resizable().frame(width: w, height: h).opacity(faded ? 0 : 1)
        }
        .scaleEffect(p.2).offset(x: w * p.0, y: m * top + h / 2 + h * p.1)
    }
}
