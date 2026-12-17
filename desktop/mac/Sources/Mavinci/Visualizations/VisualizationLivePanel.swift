import AppKit
import SwiftUI

// Panel „Mavinci LIVE” w edytorze wizualizacji (przycisk „Na żywo” w pasku narzędzi widoku): połączenie z Mavinci LIVE w sieci
// lokalnej (albo na tym Macu), stan podglądu świateł i programowanie Light Desk z wizualizacji — lampy zaznaczone w scenie są
// zaznaczone w Mavinci LIVE (te, które mają element tej wizualizacji w patchu), jasność, kolor, pan/tilt, zapis CUE, GO / zwolnij.
// Sekwencje (kroki, chase) tworzy się w Mavinci LIVE → Light Desk — tu je widać i uruchamia. Nic nie zapisuje w scenie.

@MainActor struct VisualizationLivePanel: View {
    @ObservedObject var store: VisualizationsStore
    @ObservedObject private var link = MavinciLiveLink.shared
    @State private var code = ""
    @State private var host = ""
    @State private var cueName = ""
    @State private var saved: String?
    @State private var intensity = 100.0
    @State private var pan = 50.0
    @State private var tilt = 50.0
    @State private var dragging = false
    @State private var picked = Color.white

    /// Zaznaczone w scenie urządzenia oświetleniowe.
    private var selectedFixtures: [SceneItem] { store.items.filter { $0.kind == .fixture && store.selection.contains($0.id) } }

    var body: some View {
        LocationPanel(title: "Mavinci LIVE", symbol: "dot.radiowaves.left.and.right") {
            VStack(alignment: .leading, spacing: 10) {
                connection
                if link.isConnected {
                    liveInfo
                    Divider()
                    programmer
                    Divider()
                    cueList
                }
                if let message = link.message {
                    Text(message).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
                }
            }
        } trailing: {
            Circle().fill(statusColor).frame(width: 9, height: 9).help(statusHelp)
        }
        .onAppear { syncSliders(link.desk) }
        .onChange(of: link.state) { _, state in if state == .connected { Self.sendSelection(store) } }
        .onChange(of: link.desk) { _, desk in if !dragging { syncSliders(desk) } }
    }

    /// Zaznaczenie sceny → zaznaczenie w Mavinci LIVE (urządzenia tej wizualizacji z patcha Light Desk).
    static func sendSelection(_ store: VisualizationsStore) {
        let link = MavinciLiveLink.shared
        guard link.isConnected, let id = store.openedID else { return }
        let ids = store.items.filter { $0.kind == .fixture && store.selection.contains($0.id) }.map(\.id)
        link.run("light-desk", "select", ["visualizationId": .string(id), "items": .array(ids.map { .string($0) })])
    }

    // MARK: Połączenie

    private var statusColor: Color {
        switch link.state {
        case .connected: return link.stale ? .orange : .green
        case .connecting: return .yellow
        default: return .secondary
        }
    }

    private var statusHelp: String {
        switch link.state {
        case .connected: return link.stale ? "Połączono, ale Mavinci LIVE nie przysyła świateł" : "Połączono"
        case .connecting: return "Łączenie…"
        default: return "Bez połączenia"
        }
    }

    @ViewBuilder private var connection: some View {
        switch link.state {
        case .connected:
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(link.computer?.name ?? "Mavinci LIVE").font(.callout.weight(.semibold))
                    Text(link.computer?.host ?? "").font(.caption2).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Rozłącz") { link.disconnect() }.controlSize(.small)
            }
        case .connecting:
            HStack(spacing: 6) {
                ProgressView().controlSize(.small)
                Text("Łączę z \(link.computer?.host ?? "Mavinci LIVE")…").font(.caption)
            }
        case .needsCode, .denied:
            VStack(alignment: .leading, spacing: 6) {
                Text(link.state == .denied ? "Nieprawidłowy kod parowania." : "Pierwsze połączenie z \(link.computer?.name ?? "tym komputerem"): wpisz kod z Mavinci LIVE (Ustawienia aplikacji → Mavinci Link).")
                    .font(.caption).foregroundStyle(link.state == .denied ? Color.red : Color.secondary).fixedSize(horizontal: false, vertical: true)
                HStack {
                    TextField("Kod (6 cyfr)", text: $code).textFieldStyle(.roundedBorder).frame(width: 120)
                        .onSubmit(pair)
                    Button("Połącz", action: pair).disabled(code.filter(\.isNumber).count < 6)
                }
                Button("Inny komputer") { link.disconnect() }.buttonStyle(.link).controlSize(.small)
            }
        default:
            disconnected
        }
    }

    private func pair() {
        guard let computer = link.computer else { return }
        link.connect(host: computer.host, port: computer.port, code: code, computerID: computer.id.isEmpty ? nil : computer.id)
        code = ""
    }

    private var disconnected: some View {
        VStack(alignment: .leading, spacing: 8) {
            if case .error(let text) = link.state {
                Text(text).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
            } else if link.state == .closed {
                Text("Połączenie przerwane — ponawiam…").font(.caption).foregroundStyle(.orange)
            } else {
                Text("Światła i programowanie z Mavinci LIVE w tej sieci albo na tym Macu — bez internetu. W Mavinci LIVE włącz „Pozwól sterować tym komputerem” (Ustawienia aplikacji → Mavinci Link).")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            // zapamiętane (z tokenem) i znalezione w sieci — ten sam komputer raz
            let computers = link.saved + link.found.filter { found in !link.saved.contains { $0.id == found.id } }
            ForEach(computers) { computer in
                HStack {
                    Image(systemName: computer.token == nil ? "desktopcomputer" : "checkmark.shield")
                        .foregroundStyle(.secondary)
                        .help(computer.token == nil ? "Wymaga kodu parowania" : "Zaufany — bez kodu")
                    VStack(alignment: .leading, spacing: 0) {
                        Text(computer.name).font(.callout)
                        Text(computer.host).font(.caption2).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Połącz") { link.connect(host: computer.host, port: computer.port, computerID: computer.id) }.controlSize(.small)
                    if computer.token != nil {
                        Button { link.forget(computer.id) } label: { Image(systemName: "trash") }
                            .buttonStyle(.borderless).controlSize(.small).help("Zapomnij ten komputer (następnym razem — kod)")
                    }
                }
            }
            HStack {
                Button { link.scan() } label: {
                    if link.scanning { ProgressView().controlSize(.small) } else { Label("Szukaj w sieci", systemImage: "magnifyingglass") }
                }
                .disabled(link.scanning)
                Button("Ten Mac") { link.connect(host: "127.0.0.1") }.help("Mavinci LIVE uruchomiony na tym Macu")
            }
            .controlSize(.small)
            HStack {
                TextField("Adres IP komputera", text: $host).textFieldStyle(.roundedBorder)
                    .onSubmit { if !host.isEmpty { link.connect(host: host.trimmingCharacters(in: .whitespaces)) } }
                Button("Połącz") { link.connect(host: host.trimmingCharacters(in: .whitespaces)) }
                    .disabled(host.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .controlSize(.small)
        }
    }

    // MARK: Podgląd

    @ViewBuilder private var liveInfo: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let mapped = link.mappedFixtures {
                if mapped == 0 {
                    Text("Tej wizualizacji nie ma w patchu Mavinci LIVE — zaimportuj ją tam: Live DMX → Wizualizacja i sieć. Do tego czasu lampy są zgaszone.")
                        .font(.caption).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("Lamp z patcha Mavinci LIVE: \(mapped)" + (link.sourceLabel.map { " · gra: \($0)" } ?? ""))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if link.stale {
                Text("Brak świateł z Mavinci LIVE od kilku sekund.").font(.caption).foregroundStyle(.orange)
            }
        }
    }

    // MARK: Programator

    @ViewBuilder private var programmer: some View {
        let desk = link.desk ?? MavinciLightDeskState()
        let fixtures = selectedFixtures
        VStack(alignment: .leading, spacing: 8) {
            Text("Programator Light Desk").font(.caption.weight(.semibold))
            if fixtures.isEmpty {
                Text("Zaznacz lampy w scenie (⌘ / ⇧ — kilka), żeby ustawić im jasność, kolor i pozycję.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            } else {
                let matched = desk.selected.filter { $0.visualization == store.openedID }.count
                Text("Zaznaczone: \(fixtures.count)" + (matched < fixtures.count ? " · w patchu Mavinci LIVE: \(matched)" : ""))
                    .font(.caption).foregroundStyle(matched < fixtures.count ? Color.orange : Color.secondary)
                if desk.canIntensity {
                    slider("Jasność", value: $intensity, unit: "%") { link.runThrottled("intensity", ["value": .number(intensity.rounded())]) }
                }
                if desk.canColor { colors }
                if desk.canPosition {
                    slider("Pan", value: $pan, unit: "%") { sendAim() }
                    slider("Tilt", value: $tilt, unit: "%") { sendAim() }
                }
                HStack {
                    Button("Wyczyść zaznaczone") { link.run("light-desk", "clear", ["scope": .string("selected")]) }
                    Button("Wyczyść wszystko") { link.run("light-desk", "clear", ["scope": .string("all")]) }
                        .help("Cały programator Mavinci LIVE (także lampy zaznaczone gdzie indziej)")
                }
                .controlSize(.small)
            }
            HStack {
                TextField("Nazwa CUE", text: $cueName).textFieldStyle(.roundedBorder).onSubmit(record)
                Button("Zapisz CUE", action: record).disabled(desk.programmed == 0)
                    .help("Nowe CUE z zaznaczonych lamp (bez zaznaczenia — cały programator) w Light Desk; pad na Control One w trybie Light Desk.")
            }
            .controlSize(.small)
            if let saved { Text(saved).font(.caption).foregroundStyle(.green) }
        }
    }

    private var colors: some View {
        HStack(spacing: 4) {
            ForEach(SceneLights.colors) { c in
                Button { sendColor(c.hex) } label: {
                    Circle()
                        .fill(Color(nsColor: NSColor(hex: c.hex) ?? .white))
                        .frame(width: 16, height: 16)
                        .overlay(Circle().stroke(link.desk?.hex == c.hex ? Color.accentColor : Color.primary.opacity(0.25),
                                                 lineWidth: link.desk?.hex == c.hex ? 2 : 1))
                }
                .buttonStyle(.plain)
                .help(c.label)
            }
            ColorPicker("Dowolny kolor", selection: Binding(get: { picked }, set: { value in
                picked = value
                link.runThrottled("color", ["hex": .string(NSColor(value).hexString)])
            }), supportsOpacity: false)
            .labelsHidden()
            .help("Dowolny kolor")
        }
    }

    private func slider(_ title: String, value: Binding<Double>, unit: String, send: @escaping () -> Void) -> some View {
        HStack(spacing: 6) {
            Text(title).font(.caption).frame(width: 52, alignment: .leading)
            Slider(value: Binding(get: { value.wrappedValue }, set: { next in
                value.wrappedValue = next
                send()
            }), in: 0...100, onEditingChanged: { editing in dragging = editing })
            .controlSize(.small)
            Text("\(Int(value.wrappedValue.rounded()))\(unit)").font(.caption.monospacedDigit()).frame(width: 38, alignment: .trailing)
        }
    }

    private func sendColor(_ hex: String) {
        picked = Color(nsColor: NSColor(hex: hex) ?? .white)
        link.run("light-desk", "color", ["hex": .string(hex)])
    }

    private func sendAim() {
        link.runThrottled("aim", ["pan": .number(pan / 100), "tilt": .number(tilt / 100)])
    }

    private func syncSliders(_ desk: MavinciLightDeskState?) {
        guard let desk else { return }
        intensity = desk.intensity ?? 100
        pan = (desk.pan ?? 0.5) * 100
        tilt = (desk.tilt ?? 0.5) * 100
        if let hex = desk.hex, let color = NSColor(hex: hex) { picked = Color(nsColor: color) }
    }

    private func record() {
        let name = cueName.trimmingCharacters(in: .whitespaces)
        Task { @MainActor in
            do {
                let result = try await link.command("light-desk", "record", ["name": .string(name)])
                let object = result?.object ?? [:]
                saved = "Zapisano „\(object["name"]?.text ?? name)” — pad \(Int(object["pad"]?.number ?? 0)) w Light Desk."
                cueName = ""
                link.message = nil
            } catch {
                saved = nil
                link.message = error.localizedDescription
            }
        }
    }

    // MARK: CUE

    @ViewBuilder private var cueList: some View {
        let cues = link.desk?.cues ?? []
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("CUE i sekwencje Light Desk").font(.caption.weight(.semibold))
                Spacer()
                if cues.contains(where: \.active) {
                    Button("Zwolnij wszystko") { link.run("light-desk", "release-all") }.controlSize(.small)
                }
            }
            if cues.isEmpty {
                Text("Brak CUE — zapisz pierwsze z programatora. Sekwencje (kroki, chase) tworzy się w Mavinci LIVE → Light Desk.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            ForEach(Array(cues.enumerated()), id: \.element.id) { index, cue in
                HStack(spacing: 6) {
                    Text("\(index + 1)").font(.caption2.monospacedDigit()).foregroundStyle(.secondary).frame(width: 18, alignment: .trailing)
                    Circle().fill(Color(nsColor: NSColor(hex: cue.color) ?? .white)).frame(width: 10, height: 10)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(cue.name).font(.callout).lineLimit(1)
                        if let steps = cue.steps {
                            Text(cue.step.map { "Sekwencja · krok \($0 + 1) z \(steps)" } ?? "Sekwencja · \(steps) kroków")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    Button(cue.active ? "Stop" : "GO") {
                        link.run("light-desk", "cue", ["id": .string(cue.id), "action": .string(cue.active ? "release" : "go")])
                    }
                    .controlSize(.small)
                    .tint(cue.active ? .orange : nil)
                }
            }
        }
    }
}
