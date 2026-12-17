import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Karta sprzętu → „Biblioteka lampy” (u499) — jak `FixtureLibraryTab.tsx` w CRM (docs/biblioteka-lamp.md): instrukcja i karta
// producenta (link z karty i pliki PDF), kąt wiązki, ruch i zasilanie, gobosy / koło kolorów / pryzmat i tryby DMX z kanałami — z opisu
// lampy w formacie Mavinci LIVE (`equipment_fixture_profiles`, pole `fixture` karty z serwera). Makieta 3D — zakładka „Wizualizacja”.
// Wczytanie opisu z pliku (.json z Mavinci LIVE) i usunięcie przez serwer (`op=fixtureProfile`) z uprawnieniem do magazynu.

struct FixtureLibraryRange: Codable, Hashable {
    var from: Int
    var to: Int
    var label: String
    var kind: String?
    var color: String?
}

struct FixtureLibraryChannel: Codable, Hashable {
    var key: String
    var name: String
    var attribute: String
    var fineOf: String?
    var pixel: String?
    var ranges: [FixtureLibraryRange]
}

struct FixtureLibraryMode: Codable, Hashable {
    var name: String
    var channels: [String?]
}

/// Opis lampy (jak `FixtureLibraryDefinition` w CRM). Odczyt odporny na nieznane pola i typy — zły opis nie psuje karty.
struct FixtureLibraryDefinition: Codable, Hashable {
    var manufacturer: String
    var model: String
    var channels: [String: FixtureLibraryChannel]
    var modes: [FixtureLibraryMode]
    var beamDeg: [Double]
    var panMaxDeg: Double?
    var tiltMaxDeg: Double?
    var powerW: Double?
    var weightKg: Double?
    /// Pełny opis — do pobrania jako plik (.json) i ponownego zapisu.
    var raw: String

    init(from decoder: Decoder) throws {
        let value = try JSONValue(from: decoder)
        let o = value.object
        func int(_ v: JSONValue?) -> Int { Int((v?.number ?? 0).rounded()) }
        manufacturer = o["manufacturer"]?.text ?? ""
        model = o["model"]?.text ?? ""
        var list: [String: FixtureLibraryChannel] = [:]
        for (key, ch) in o["channels"]?.object ?? [:] {
            let c = ch.object
            let ranges = (c["ranges"]?.array ?? []).map { r -> FixtureLibraryRange in
                let x = r.object
                return FixtureLibraryRange(from: int(x["from"]), to: int(x["to"]), label: x["label"]?.text ?? "",
                                           kind: x["kind"]?.text.nonEmpty, color: x["color"]?.text.nonEmpty)
            }
            list[key] = FixtureLibraryChannel(key: key, name: c["name"]?.text.nonEmpty ?? key, attribute: c["attribute"]?.text ?? "generic",
                                              fineOf: c["fineOf"]?.text.nonEmpty, pixel: c["pixel"]?.text.nonEmpty, ranges: ranges)
        }
        channels = list
        modes = (o["modes"]?.array ?? []).map { m in
            FixtureLibraryMode(name: m.object["name"]?.text ?? "", channels: (m.object["channels"]?.array ?? []).map { $0.text.nonEmpty })
        }
        let p = o["physical"]?.object ?? [:]
        beamDeg = (p["beamDeg"]?.array ?? []).map { $0.number }
        panMaxDeg = p["panMaxDeg"].map { $0.number }
        tiltMaxDeg = p["tiltMaxDeg"].map { $0.number }
        powerW = p["powerW"].map { $0.number }
        weightKg = p["weightKg"].map { $0.number }
        raw = (try? String(data: JSONEncoder().encode(value), encoding: .utf8)) ?? "{}"
    }

    func encode(to encoder: Encoder) throws {
        let value = (try? JSONDecoder().decode(JSONValue.self, from: Data(raw.utf8))) ?? .null
        try value.encode(to: encoder)
    }

    static let attributeLabel: [String: String] = [
        "intensity": "Jasność (dimmer)", "red": "Czerwony", "green": "Zielony", "blue": "Niebieski", "white": "Biały",
        "warmWhite": "Ciepły biały", "coldWhite": "Zimny biały", "amber": "Bursztyn (amber)", "uv": "UV", "lime": "Limonka",
        "cyan": "Cyjan (CMY)", "magenta": "Magenta (CMY)", "yellow": "Żółty (CMY)", "cto": "Temperatura barwy (CTO)",
        "colorWheel": "Koło kolorów", "colorMacro": "Makra kolorów", "pan": "Pan", "tilt": "Tilt", "panTiltSpeed": "Prędkość pan/tilt",
        "strobe": "Strobo", "shutter": "Migawka (shutter)", "gobo": "Gobo (koło 1)", "gobo2": "Gobo (koło 2)", "goboRotation": "Obrót gobo",
        "prism": "Pryzmat", "prismRotation": "Obrót pryzmatu", "focus": "Ostrość", "zoom": "Zoom", "iris": "Przysłona (iris)",
        "frost": "Frost", "effect": "Efekt / makro", "effectSpeed": "Prędkość efektu", "fog": "Dym", "fan": "Wentylator",
        "control": "Sterowanie / reset", "generic": "Inny",
    ]

    /// Koła i efekty (jak `fixtureWheels` w CRM): sloty — zakresy „slot” (albo wszystkie, gdy opis nie podaje rodzajów).
    var wheels: [(title: String, slots: [FixtureLibraryRange], rotation: Bool)] {
        let order = ["colorWheel", "gobo", "gobo2", "prism"]
        return channels.values.filter { $0.fineOf == nil && order.contains($0.attribute) }
            .sorted { (order.firstIndex(of: $0.attribute) ?? 0, $0.key) < (order.firstIndex(of: $1.attribute) ?? 0, $1.key) }
            .compactMap { ch -> (title: String, slots: [FixtureLibraryRange], rotation: Bool)? in
                let slots = ch.ranges.contains { $0.kind != nil } ? ch.ranges.filter { $0.kind == "slot" } : ch.ranges
                guard !slots.isEmpty else { return nil }
                let title = "\(Self.attributeLabel[ch.attribute] ?? ch.attribute) — \(ch.name)"
                return (title: title, slots: slots, rotation: ch.ranges.contains { $0.kind == "rotate" })
            }
    }
}

struct EquipmentFixtureLibraryTab: View {
    @ObservedObject var store: WarehouseStore
    let detail: EquipmentDetail
    let canEdit: Bool
    var openFiles: () -> Void = {}
    @State private var modeIndex = 0

    private var definition: FixtureLibraryDefinition? { detail.fixture }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            header
            HStack(alignment: .top, spacing: 14) {
                manuals
                facts
            }
            if let d = definition {
                wheels(d)
                modes(d)
            }
        }
    }

    private func card<Content: View>(_ title: String, _ symbol: String, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: symbol).font(.headline)
            content()
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.primary.opacity(0.04)))
    }

    private var header: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                Label("Biblioteka lampy", systemImage: "book").font(.title3.weight(.semibold))
                if let d = definition {
                    Text("\(d.manufacturer) \(d.model) · \(d.modes.count) \(d.modes.count == 1 ? "tryb" : "tryby") DMX"
                         + (detail.fixtureUpdatedAt.flatMap { $0.nonEmpty }.map { " · zmieniony \(String($0.prefix(10)))" } ?? ""))
                        .foregroundStyle(.secondary)
                } else {
                    Text("Ta lampa nie ma jeszcze opisu kanałów. Wczytaj plik urządzenia (.json) z biblioteki Mavinci LIVE.")
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            if let d = definition { Button("Pobierz opis") { save(d) } }
            if canEdit {
                Button(definition == nil ? "Wczytaj z pliku" : "Zastąp z pliku") { load() }
                if definition != nil { Button("Usuń", role: .destructive) { remove() } }
            }
        }
    }

    private var manuals: some View {
        card("Instrukcja i karta producenta", "doc.text") {
            if let url = URL(string: detail.manualUrl), !detail.manualUrl.isEmpty {
                Link(destination: url) { Label("Instrukcja (link z karty)", systemImage: "arrow.up.right.square") }
            }
            let pdfs = detail.files.filter { $0.name.lowercased().hasSuffix(".pdf") || $0.mime.contains("pdf") }
            ForEach(pdfs, id: \.id) { file in
                if let url = URL(string: file.url) { Link(destination: url) { Label(file.name, systemImage: "doc.richtext") } }
            }
            if detail.manualUrl.isEmpty && pdfs.isEmpty {
                Text("Brak instrukcji. Dodaj link w „Podstawowe” albo plik PDF w „Pliki”.").foregroundStyle(.secondary)
            }
            Button("Pliki lampy", action: openFiles)
        }
    }

    private var facts: some View {
        card("Wiązka, ruch i zasilanie", "light.max") {
            row("Kąt wiązki", beamText)
            row("Pan / tilt", panTiltText)
            row("Moc", powerText)
            row("Waga", weightText)
            Text("Makieta 3D i wymiary — zakładka „Wizualizacja”.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private var beamText: String {
        let beam = definition?.beamDeg ?? []
        if beam.count == 2 {
            let a = Int(beam[0]), b = Int(beam[1])
            return a == b ? "\(a)°" : "\(a)–\(b)° (zoom)"
        }
        if let deg = detail.visual?.beamDeg { return "\(Int(deg))°" }
        return "—"
    }
    private var panTiltText: String {
        guard let d = definition, d.panMaxDeg != nil || d.tiltMaxDeg != nil else { return "—" }
        let pan = d.panMaxDeg.map { String(Int($0)) } ?? "—"
        let tilt = d.tiltMaxDeg.map { String(Int($0)) } ?? "—"
        return "\(pan)° / \(tilt)°"
    }
    private var powerText: String {
        guard let w = definition?.powerW else { return "—" }
        return "\(Int(w)) W"
    }
    private var weightText: String {
        guard let kg = definition?.weightKg ?? detail.weightKg else { return "—" }
        return "\(kg.formatted()) kg"
    }
    private func slotText(_ slot: FixtureLibraryRange) -> String {
        let name = slot.label.isEmpty ? "\(slot.from)–\(slot.to)" : slot.label
        return "\(name)  \(slot.from)–\(slot.to)"
    }
    private func functionText(_ ch: FixtureLibraryChannel?) -> String {
        guard let ch else { return "" }
        let label = FixtureLibraryDefinition.attributeLabel[ch.attribute] ?? ch.attribute
        return ch.fineOf != nil ? "\(label) (dokładny)" : label
    }
    private func rangesText(_ ch: FixtureLibraryChannel?) -> String {
        guard let ch else { return "" }
        if ch.ranges.isEmpty { return "0–255" }
        return ch.ranges.map { "\($0.from)–\($0.to) \($0.label)" }.joined(separator: " · ")
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack { Text(label).foregroundStyle(.secondary); Spacer(); Text(value) }
    }

    @ViewBuilder private func wheels(_ d: FixtureLibraryDefinition) -> some View {
        card("Gobosy, koło kolorów i pryzmat", "circle.hexagongrid") {
            let list = d.wheels
            if list.isEmpty { Text("Lampa nie ma kół gobo ani koła kolorów (kolor z diod).").foregroundStyle(.secondary) }
            ForEach(Array(list.enumerated()), id: \.offset) { _, wheel in
                VStack(alignment: .leading, spacing: 4) {
                    Text(wheel.title + (wheel.rotation ? " · z obrotem koła" : "")).font(.subheadline)
                    LibraryChips(items: wheel.slots.map(slotText))
                }
            }
        }
    }

    @ViewBuilder private func modes(_ d: FixtureLibraryDefinition) -> some View {
        card("Tryby i kanały DMX", "slider.horizontal.3") {
            let index = Swift.min(modeIndex, Swift.max(0, d.modes.count - 1))
            Picker("Tryb", selection: $modeIndex) {
                ForEach(Array(d.modes.enumerated()), id: \.offset) { i, m in Text("\(m.name) · \(m.channels.count) kan.").tag(i) }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: 320)
            if d.modes.indices.contains(index) {
                Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 4) {
                    GridRow {
                        Text("Kanał").font(.caption).foregroundStyle(.secondary)
                        Text("Nazwa").font(.caption).foregroundStyle(.secondary)
                        Text("Funkcja").font(.caption).foregroundStyle(.secondary)
                        Text("Zakresy").font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(Array(d.modes[index].channels.enumerated()), id: \.offset) { i, key in
                        let ch: FixtureLibraryChannel? = key.flatMap { d.channels[$0] }
                        GridRow {
                            Text("\(i + 1)").monospacedDigit().foregroundStyle(.secondary)
                            Text(ch?.name ?? "rezerwa").foregroundStyle(ch == nil ? .secondary : .primary)
                            Text(functionText(ch))
                            Text(rangesText(ch))
                                .font(.caption).foregroundStyle(.secondary).lineLimit(3)
                        }
                    }
                }
                .textSelection(.enabled)
            }
        }
    }

    // MARK: Czynności
    private func save(_ d: FixtureLibraryDefinition) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(d.manufacturer) \(d.model).json"
        panel.allowedContentTypes = [.json]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        try? Data(d.raw.utf8).write(to: url)
    }

    private func load() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url, let data = try? Data(contentsOf: url),
              let value = try? JSONDecoder().decode(JSONValue.self, from: data) else { return }
        // Plik biblioteki Mavinci LIVE może mieć listę urządzeń — pierwsze z kanałami i trybami (sprawdza serwer).
        let definition = value.array.first ?? value.object["fixtures"]?.array.first ?? value
        Task {
            await store.run("Zapisywanie opisu lampy…", "fixtureProfile", ["id": .string(detail.id), "data": .object(["definition": definition])],
                            success: "Opis lampy zapisany w bibliotece.", reload: detail.id)
        }
    }

    private func remove() {
        Task {
            await store.run("Usuwanie opisu lampy…", "fixtureProfile", ["id": .string(detail.id), "data": .object(["definition": .null])],
                            success: "Opis lampy usunięty.", reload: detail.id)
        }
    }
}

/// Etykiety w wierszach z zawijaniem (sloty kół gobo i kolorów).
private struct LibraryChips: View {
    let items: [String]
    var body: some View {
        LibraryChipsLayout(spacing: 6) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, text in
                Text(text).font(.caption).padding(.horizontal, 8).padding(.vertical, 4)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.07)))
            }
        }
    }
}

private struct LibraryChipsLayout: Layout {
    var spacing: CGFloat
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 600
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0
        for view in subviews {
            let s = view.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { x = 0; y += line + spacing; line = 0 }
            x += s.width + spacing
            line = Swift.max(line, s.height)
        }
        return CGSize(width: width, height: y + line)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for view in subviews {
            let s = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + s.width > bounds.maxX { x = bounds.minX; y += line + spacing; line = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            line = Swift.max(line, s.height)
        }
    }
}
