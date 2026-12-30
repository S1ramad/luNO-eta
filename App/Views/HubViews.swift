import SwiftUI
import Charts
import LunetaCore

private func ago(_ d: Date?) -> String { d.map { $0.formatted(.relative(presentation: .named)) } ?? "Todavía no entra" }
private func icon(_ kind: String) -> String { kind.contains("iPad") ? "ipad" : kind.contains("TV") ? "appletv" : kind.contains("Mac") ? "macbook" : "iphone" }

// MARK: Aparatos

struct DeviceRow: View {
    var device: Device
    var isThis = false
    /// De quién es, en la lista de todos los aparatos.
    var account: String?
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: icon(device.kind)).font(.system(size: 24)).frame(width: 30)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text(isThis ? "\(device.kind) (este)" : device.kind)
                    if let p = device.profile { Text(p).font(.footnote.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 2).background(.primary.opacity(0.12), in: .capsule).accessibilityLabel("Perfil \(p)") }
                    if device.blocked == true { Text("Bloqueado").font(.caption.weight(.semibold)).foregroundStyle(.red).padding(.horizontal, 7).padding(.vertical, 2).background(.red.opacity(0.18), in: .capsule) }
                }
                .lineLimit(1)
                if let account { Text(account).font(.footnote).foregroundStyle(.secondary).lineLimit(1) }
                Text("\(device.system), luNO-eta \(device.app)").font(.footnote).foregroundStyle(.secondary)
                Text(isThis ? "En uso" : ago(device.seen)).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

struct DevicesView: View {
    @Environment(AppModel.self) private var model
    @State private var list: [Device]?
    @State private var error: String?
    var body: some View {
        Rows {
            if let error { Text(error).foregroundStyle(Color.coral) }
            Section {
                ForEach(list ?? []) { d in
                    HStack { DeviceRow(device: d, isThis: d.id == model.thisDevice); Spacer(); CloseButton(device: d, error: $error) { await load() } }
                }
            }
        }
        .overlay { if list == nil, error == nil { ProgressView() } }
        .navigationTitle("Mis aparatos").task { await load() }.refreshable { await load() }
    }
    private func load() async { do { list = try await model.devices(); error = nil } catch is CancellationError {} catch { self.error = error.localizedDescription } }
}

// MARK: Historial propio

struct HistoryView: View {
    @Environment(AppModel.self) private var model
    @State private var list: [Watch]?
    @State private var more = true
    @State private var error: String?
    @State private var ask = false

    private var days: [(day: Date, items: [Watch])] {
        Dictionary(grouping: list ?? []) { Calendar.current.startOfDay(for: $0.started) }.map { ($0.key, $0.value) }.sorted { $0.0 > $1.0 }
    }

    var body: some View {
        List {
            if let error { Text(error).foregroundStyle(Color.coral) }
            ForEach(days, id: \.day) { d in
                Section(d.day.formatted(.dateTime.weekday(.wide).day().month(.wide).year())) {
                    ForEach(d.items) { w in
                        HStack(spacing: 14) {
                            PosterView(title: w.title, radius: 7).frame(width: 44, height: 66)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(w.title.name).lineLimit(1)
                                if let e = w.episode { Text("\(e.code), \(e.name)").font(.footnote).foregroundStyle(.secondary).lineLimit(1) }
                                Text("\(w.started.formatted(date: .omitted, time: .shortened)), \(max(1, w.seconds / 60)) min\(w.device.isEmpty ? "" : " en \(w.device)")").font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                        .accessibilityElement(children: .combine).accessibilityIdentifier("visto")
                        .swipeActions { Button("Borrar", role: .destructive) { remove(w) } }
                        .contextMenu { Button("Borrar", systemImage: "trash", role: .destructive) { remove(w) } }
                        .onAppear { if w.id == list?.last?.id { Task { await next() } } }
                    }
                }
            }
        }
        .overlay {
            if list == nil, error == nil { ProgressView() }
            else if list?.isEmpty == true { ContentUnavailableView("Nada por aquí", systemImage: "clock", description: Text("Lo que veas a partir de ahora aparece con su fecha y hora.")) }
        }
        .navigationTitle("Mi historial")
        .toolbar { if list?.isEmpty == false { Button("Borrar todo", role: .destructive) { ask = true } } }
        .confirmationDialog("¿Borrar todo el historial de este perfil?", isPresented: $ask, titleVisibility: .visible) { Button("Borrar todo", role: .destructive) { clear() } } message: { Text("Seguir viendo y Mi lista no cambian.") }
        .task { if list == nil { await load() } }.refreshable { await load() }
    }

    private func load() async { do { let l = try await model.history(); list = l; more = l.count == 100; error = nil } catch is CancellationError {} catch { self.error = error.localizedDescription } }
    private func next() async {
        guard more, let last = list?.last else { return }
        more = false
        if let l = try? await model.history(before: last.started) { list? += l; more = l.count == 100 }
    }
    private func remove(_ w: Watch) { Task { do { try await model.deleteHistory(w.id); withAnimation { list?.removeAll { $0.id == w.id } } } catch { self.error = error.localizedDescription } } }
    private func clear() { Task { do { try await model.deleteHistory(); withAnimation { list = [] } } catch { self.error = error.localizedDescription } } }
}

// MARK: Hub

/// Solo lo ve quien administra luNO-eta; el servidor lo vuelve a revisar en cada consulta.
struct HubView: View {
    @Environment(AppModel.self) private var model
    @State private var list: [Access]?
    @State private var usage: Usage?
    @State private var days = 30
    @State private var error: String?
    @State private var invite = false
    @State private var opened: Listing?
    private enum Listing: Hashable { case guests, accounts, devices }

    var body: some View {
        Rows {
            if let error { Text(error).foregroundStyle(Color.coral) }
            if let list {
                Section {
                    HStack {
                        stat("\(list.filter(\.invited).count)", "Invitados", .guests); Divider()
                        stat("\(list.filter { $0.user_id != nil }.count)", "Cuentas", .accounts); Divider()
                        stat("\(list.reduce(0) { $0 + $1.devices.count })", "Aparatos", .devices)
                    }
                    .padding(.vertical, 6)
                }
                Section {
                    ForEach(list) { a in NavigationLink { AccessView(access: a) { await load() } } label: { AccessRow(access: a) }.accessibilityIdentifier("acceso") }
                    Button("Invitar a alguien", systemImage: "plus") { invite = true }.accessibilityIdentifier("invitar")
                } header: { Text("Accesos") } footer: { Text("Los invitados reciben tu link para reproducir cuando entran con ese correo.") }
            }
            if let u = usage {
                Section {
                    Picker("Periodo", selection: $days) { Text("7 días").tag(7); Text("30 días").tag(30); Text("90 días").tag(90) }.pickerStyle(.segmented).listRowBackground(Color.clear).listRowInsets(.init())
                    LabeledContent("Cuentas que vieron algo", value: "\(u.accounts)")
                    if let h = u.hours_watched { LabeledContent("Horas vistas entre todos", value: h.formatted()) }
                    if let h = u.by_hour {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("A qué hora se usa más").font(.subheadline).foregroundStyle(.secondary)
                            Chart(Array(h.enumerated()), id: \.offset) { i, n in BarMark(x: .value("Hora", i), y: .value("Veces", n)).foregroundStyle(Color.coral) }
                                .chartXAxis { AxisMarks(values: [0, 6, 12, 18, 23]) { v in AxisValueLabel { Text("\(v.as(Int.self) ?? 0) h") } } }.chartYAxis { AxisMarks(position: .leading) }.frame(height: 130)
                        }
                        .padding(.vertical, 6)
                    }
                    ForEach(u.top) { t in
                        HStack(spacing: 14) {
                            PosterView(title: t.title, radius: 7).frame(width: 40, height: 60)
                            VStack(alignment: .leading, spacing: 2) { Text(t.title.name).lineLimit(1); Text("\(t.accounts) cuentas").font(.footnote).foregroundStyle(.secondary) }
                        }
                    }
                } header: { Text("Uso general") } footer: { Text("No te cuenta a ti ni dice quién vio qué. Un título aparece cuando lo vieron dos cuentas o más; las horas, cuando hay tres o más.") }
            }
        }
        .overlay { if list == nil, error == nil { ProgressView() } }
        .navigationTitle("Hub")
        .navigationDestination(item: $opened) { listing($0) }
        .sheet(isPresented: $invite) { InviteForm { await load() } }
        .task(id: days) { await load() }.refreshable { await load() }
    }

    private func stat(_ n: String, _ what: String, _ to: Listing) -> some View {
        Button { opened = to } label: {
            VStack(spacing: 2) {
                Text(n).font(.system(size: 26, weight: .bold)).monospacedDigit()
                HStack(spacing: 4) { Text(what); Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold)) }.font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity).contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityLabel("\(n) \(what)").accessibilityHint("Ver la lista").accessibilityIdentifier("ver-\(what)")
    }

    @ViewBuilder private func listing(_ l: Listing) -> some View {
        switch l {
        case .guests: AccountsList(name: "Invitados", list: (list ?? []).filter(\.invited), empty: "Todavía no invitas a nadie") { await load() }
        case .accounts: AccountsList(name: "Cuentas", list: (list ?? []).filter { $0.user_id != nil }, empty: "Todavía no hay cuentas") { await load() }
        case .devices: AllDevices(list: list ?? []) { await load() }
        }
    }

    private func load() async {
        do {
            async let a = model.hub.hubAccounts()
            async let u = model.hub.hubUsage(days: days, zone: TimeZone.current.identifier)
            (list, usage) = try await (a, u); error = nil
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}

private struct AccountsList: View {
    var name: String
    var list: [Access]
    var empty: String
    var changed: () async -> Void
    var body: some View {
        Rows { ForEach(list) { a in NavigationLink { AccessView(access: a, changed: changed) } label: { AccessRow(access: a) } } }
            .overlay { if list.isEmpty { ContentUnavailableView(empty, systemImage: "person.2") } }
            .navigationTitle(name).refreshable { await changed() }
    }
}

/// Todos los aparatos de todas las cuentas, con el perfil que usó cada uno la última vez.
private struct AllDevices: View {
    @Environment(AppModel.self) private var model
    var list: [Access]
    var changed: () async -> Void
    @State private var error: String?
    private struct Item: Identifiable { var device: Device; var account: String; var user: UUID?; var id: String { account + device.id.uuidString } }
    private var items: [Item] { list.flatMap { a in a.devices.map { Item(device: $0, account: a.note ?? a.email, user: a.user_id) } }.sorted { ($0.device.seen ?? .distantPast) > ($1.device.seen ?? .distantPast) } }

    var body: some View {
        Rows {
            if let error { Text(error).foregroundStyle(Color.coral) }
            Section { ForEach(items) { i in HStack { DeviceRow(device: i.device, isThis: i.device.id == model.thisDevice, account: i.account); Spacer(); DeviceActions(device: i.device, user: i.user, error: $error, done: changed) } } }
                footer: { Text("Cerrar sesión lo saca de su cuenta, pero puede volver a entrar. Un aparato bloqueado sale de su cuenta la próxima vez que se conecta y no puede volver a entrar, con ninguna cuenta, hasta que lo desbloquees.") }
        }
        .overlay { if items.isEmpty { ContentUnavailableView("Todavía no hay aparatos", systemImage: "iphone") } }
        .navigationTitle("Aparatos").refreshable { await changed() }
    }
}

/// Los dos botones de un aparato. En el iPhone van uno sobre otro para que quepan.
private struct DeviceActions: View {
    var device: Device
    var user: UUID?
    @Binding var error: String?
    var done: () async -> Void
    var body: some View {
        let l = Here.isBig ? AnyLayout(HStackLayout(spacing: 8)) : AnyLayout(VStackLayout(alignment: .trailing, spacing: 6))
        l {
            if device.blocked != true { CloseButton(device: device, user: user, error: $error, done: done) }
            BlockButton(device: device, error: $error, done: done)
        }
        .fixedSize()
    }
}

private struct CloseButton: View {
    @Environment(AppModel.self) private var model
    var device: Device
    var user: UUID?
    @Binding var error: String?
    var done: () async -> Void
    @State private var busy = false
    var body: some View {
        if device.id != model.thisDevice {
            Button("Cerrar sesión") {
                busy = true; error = nil
                Task { do { try await model.close(device, of: user); await done() } catch { self.error = error.localizedDescription }; busy = false }
            }
            .buttonStyle(.bordered).disabled(busy).accessibilityLabel("Cerrar sesión en \(device.kind)").accessibilityIdentifier("cerrar-aparato")
        }
    }
}

private struct BlockButton: View {
    @Environment(AppModel.self) private var model
    var device: Device
    @Binding var error: String?
    var done: () async -> Void
    @State private var ask = false
    @State private var busy = false

    var body: some View {
        if device.id != model.thisDevice {
            let on = device.blocked == true
            Button(on ? "Desbloquear" : "Bloquear") { if on { run(false) } else { ask = true } }
                .buttonStyle(.bordered).tint(on ? .gray : .red).disabled(busy).accessibilityLabel("\(on ? "Desbloquear" : "Bloquear") \(device.kind)").accessibilityIdentifier("bloquear")
                .confirmationDialog("¿Bloquear este \(device.kind)?", isPresented: $ask, titleVisibility: .visible) { Button("Bloquear", role: .destructive) { run(true) } } message: { Text("Se cierra su sesión y no puede volver a entrar a luNO-eta hasta que lo desbloquees.") }
        }
    }
    private func run(_ on: Bool) {
        busy = true; error = nil
        Task { do { try await model.hub.hubBlock(device.id, on); await done() } catch { self.error = error.localizedDescription }; busy = false }
    }
}

private struct AccessRow: View {
    var access: Access
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 8) {
                Text(access.note ?? access.email).lineLimit(1)
                if access.admin { tag("Tú", .coral) } else if !access.invited { tag("Sin link", .orange) }
            }
            if access.note != nil { Text(access.email).font(.footnote).foregroundStyle(.secondary).lineLimit(1) }
            Text(access.user_id == nil ? "Todavía no entra" : "\(ago(access.seen)), \(access.devices.count == 1 ? "1 aparato" : "\(access.devices.count) aparatos")").font(.footnote).foregroundStyle(.secondary)
        }
    }
    private func tag(_ t: String, _ c: Color) -> some View { Text(t).font(.caption.weight(.semibold)).foregroundStyle(c).padding(.horizontal, 7).padding(.vertical, 2).background(c.opacity(0.18), in: .capsule) }
}

private struct AccessView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var access: Access
    var changed: () async -> Void
    @State private var error: String?
    @State private var ask = false

    var body: some View {
        Rows {
            if let error { Text(error).foregroundStyle(Color.coral) }
            Section {
                LabeledContent("Correo", value: access.email)
                if let n = access.note { LabeledContent("Nota", value: n) }
                LabeledContent("Última vez", value: access.user_id == nil ? "Todavía no entra" : ago(access.seen))
            }
            Section { Toggle("Recibe tu link", isOn: Binding { access.invited } set: { on in run { if on { try await model.hub.hubInvite(access.email, note: "") } else { try await model.hub.hubUninvite(access.email) }; access.invited = on } }).tint(Color.coral) }
                footer: { Text("Si lo apagas, su app deja de reproducir la próxima vez que se conecte. Para estar seguro, cierra también sus aparatos.") }
            if !access.devices.isEmpty {
                Section("Aparatos") {
                    ForEach(access.devices) { d in
                        HStack {
                            DeviceRow(device: d, isThis: d.id == model.thisDevice); Spacer()
                            DeviceActions(device: d, user: access.user_id, error: $error) { await refresh() }
                        }
                    }
                }
            }
            if let u = access.user_id, !access.admin {
                Section {
                    Button("Borrar esta cuenta", role: .destructive) { ask = true }
                    .confirmationDialog("¿Borrar la cuenta de \(access.email)?", isPresented: $ask, titleVisibility: .visible) {
                        Button("Borrar cuenta", role: .destructive) { run { try await model.hub.hubDelete(u); try await model.hub.hubUninvite(access.email); dismiss() } }
                    } message: { Text("Se borran sus perfiles, listas e historial. No se puede deshacer.") }
                } footer: { Text("Úsalo si la persona te lo pide.") }
            }
        }
        .navigationTitle(access.note ?? "Acceso").inlineTitle()
    }

    private func refresh() async {
        if let now = try? await model.hub.hubAccounts().first(where: { $0.id == access.id }) { access = now }
        await changed()
    }

    private func run(_ f: @escaping () async throws -> Void) { error = nil; Task { do { try await f(); await changed() } catch { self.error = error.localizedDescription } } }
}

private struct InviteForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var done: () async -> Void
    @State private var email = ""
    @State private var note = ""
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Correo", text: $email).emailKeys().noCaps().autocorrectionDisabled().accessibilityIdentifier("correo-invitado")
                    TextField("Nombre o nota (opcional)", text: $note)
                } footer: { if let error { Text(error).foregroundStyle(Color.coral) } else { Text("Pídele que cree su cuenta en luNO-eta con este mismo correo.") } }
            }
            .navigationTitle("Invitar").inlineTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Invitar") { send() }.disabled(busy || !email.contains("@")).accessibilityIdentifier("mandar-invitacion") }
            }
        }
        .presentationDetents([.medium]).sheetSize(480, 300)
    }
    private func send() { busy = true; Task { do { try await model.hub.hubInvite(email, note: note); dismiss(); await done() } catch { self.error = error.localizedDescription }; busy = false } }
}
