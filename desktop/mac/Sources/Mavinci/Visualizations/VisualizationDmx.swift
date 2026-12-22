import AppKit
import SwiftUI

// Adresy DMX urządzeń oświetleniowych (u408; jak `visualizationDmx.ts` i `VisualizationDmx.tsx` w CRM) — patch do testu
// oświetlenia w Capture: każde urządzenie ma uniwersum i adres startowy (`params["dmx_universe"]`, `["dmx_address"]`), zajmuje tyle
// kanałów, ile ma tryb z karty sprzętu (Wizualizacja → Capture: tryb DMX i liczba kanałów). Lista patchu z nakładaniem się adresów
// i wyjściem poza 512, adresowanie po kolei (wszystkie albo tylko bez adresu, typ po typie), lista do skopiowania. Adresy idą do
// MVR dla Capture (`Addresses`).

/// Adres DMX urządzenia: uniwersum (od 1) i adres startowy w uniwersum (1–512).
struct DmxPatch: Equatable {
    let universe: Int
    let address: Int

    /// „uniwersum.adres” jak w Capture i na konsolach („1.001”).
    var text: String { "\(universe)." + String(format: "%03d", address) }
    /// Adres bezwzględny (MVR, konsole w trybie ciągłym): (uniwersum − 1) × 512 + adres.
    var absolute: Int { (universe - 1) * SceneDmx.channels + address }
}

enum SceneDmx {
    /// Najwyższe uniwersum w edytorze i kanały w uniwersum (jak `DMX_LIMITS` w CRM).
    static let universes = 256
    static let channels = 512

    /// Tryb i liczba kanałów z karty sprzętu; bez liczby kanałów — liczone jako 1 kanał (`known == false`).
    struct Footprint: Equatable {
        let channels: Int
        let mode: String
        let known: Bool
        /// Urządzenia pod jednym adresem startowym (u534 — ściana z paneli Matrix: panele kolejno, każdy z kanałami z karty).
        var units = 1

        var text: String {
            (known ? "\(mode), \(channels) kan." : "\(mode), liczba kanałów nieznana")
                + (units > 1 ? " (\(units) \(SceneDmx.panels(units)) po \(channels / units))" : "")
        }
    }

    /// „panel / panele / paneli” po liczbie.
    static func panels(_ n: Int) -> String {
        n == 1 ? "panel" : (2...4).contains(n % 10) && !(12...14).contains(n % 100) ? "panele" : "paneli"
    }

    /// Wiersz patchu: urządzenie, typ, tryb i kanały, adres i ostatni kanał, nakładanie się z innymi, wyjście poza 512.
    struct Row: Identifiable {
        let item: SceneItem
        let type: String
        let footprint: Footprint
        let patch: DmxPatch?
        let last: Int?
        let overflow: Bool
        var conflicts: [String]
        var id: String { item.id }

        var rangeText: String {
            guard let patch, let last else { return "bez adresu" }
            return patch.text + "–\(patch.universe)." + String(format: "%03d", last)
        }
    }

    // MARK: Parametry urządzenia

    /// Adres DMX urządzenia; `nil` — bez adresu.
    static func of(_ item: SceneItem) -> DmxPatch? {
        guard item.kind == .fixture, let universe = whole(item.params["dmx_universe"]), let address = whole(item.params["dmx_address"]),
              (1...universes).contains(universe), (1...channels).contains(address) else { return nil }
        return DmxPatch(universe: universe, address: address)
    }

    /// Adres DMX w parametrach urządzenia (`nil` — bez adresu); pozostałe parametry bez zmian.
    static func apply(_ patch: DmxPatch?, to item: inout SceneItem) {
        item.params["dmx_universe"] = nil
        item.params["dmx_address"] = nil
        guard let patch else { return }
        item.params["dmx_universe"] = .number(Double(patch.universe))
        item.params["dmx_address"] = .number(Double(patch.address))
    }

    private static func whole(_ param: SceneParam?) -> Int? {
        let value = param?.number ?? param?.string.flatMap { Double($0.trimmingCharacters(in: .whitespaces)) }
        guard let value, value.isFinite, value == value.rounded(), abs(value) < 1_000_000 else { return nil }
        return Int(value)
    }

    static func footprint(_ entry: SceneCatalogEntry?, units: Int = 1) -> Footprint {
        let raw = whole(entry?.capture?["dmx_channels"])
        let known = raw.map { (1...channels).contains($0) } ?? false
        let mode = entry?.capture?["dmx_mode"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty ?? "Standard"
        return Footprint(channels: (known ? raw ?? 1 : 1) * units, mode: mode, known: known, units: units)
    }

    // MARK: Patch

    /// Patch wszystkich urządzeń oświetleniowych sceny w kolejności sceny.
    static func rows(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> [Row] {
        var rows: [Row] = items.filter { $0.kind == .fixture }.map { item in
            let catalog = entry(item)
            let size = SceneDmx.footprint(catalog, units: SceneStructures.Matrix3ww.units(item, catalog))
            let patch = SceneDmx.of(item)
            let last = patch.map { $0.address + size.channels - 1 }
            let name = catalog?.name.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty ?? "Urządzenie"
            return Row(item: item, type: name, footprint: size, patch: patch, last: last, overflow: (last ?? 0) > channels, conflicts: [])
        }
        let patched = rows.indices.filter { rows[$0].patch != nil }
        for (n, i) in patched.enumerated() {
            for k in patched.dropFirst(n + 1) {
                guard let a = rows[i].patch, let b = rows[k].patch, a.universe == b.universe,
                      let aLast = rows[i].last, let bLast = rows[k].last, a.address <= bLast, b.address <= aLast else { continue }
                rows[i].conflicts.append(rows[k].item.id)
                rows[k].conflicts.append(rows[i].item.id)
            }
        }
        return rows
    }

    /// Uniwersa użyte w patchu (rosnąco).
    static func universes(_ rows: [Row]) -> [Int] { Array(Set(rows.compactMap { $0.patch?.universe })).sorted() }

    /// Zajęte zakresy kanałów: uniwersum → [pierwszy, ostatni].
    private typealias Taken = [Int: [(first: Int, last: Int)]]

    private static func clashes(_ taken: Taken, _ patch: DmxPatch, _ count: Int) -> Bool {
        (taken[patch.universe] ?? []).contains { patch.address <= $0.last && $0.first <= patch.address + count - 1 }
    }

    private static func take(_ taken: inout Taken, _ patch: DmxPatch, _ count: Int) {
        taken[patch.universe, default: []].append((patch.address, patch.address + count - 1))
    }

    /// Pierwsze wolne miejsce na `count` kanałów od uniwersum `from` (adres 1) — bez dzielenia urządzenia między uniwersa.
    private static func firstFree(_ taken: Taken, _ count: Int, from: Int) -> DmxPatch? {
        guard from <= universes else { return nil }
        for universe in from...universes {
            var address = 1
            for range in (taken[universe] ?? []).sorted(by: { $0.first < $1.first }) {
                if address + count - 1 < range.first { break }
                address = max(address, range.last + 1)
            }
            if address + count - 1 <= channels { return DmxPatch(universe: universe, address: address) }
        }
        return nil
    }

    enum PatchMode { case all, missing }

    /// Adresowanie po kolei (jak `autoPatch` w CRM): `all` — wszystkie urządzenia od 1.001, `missing` — tylko urządzenia bez adresu
    /// (i z adresem nakładającym się na wcześniejsze w scenie albo wychodzącym poza 512) w wolne miejsca. Typ po typie (w kolejności
    /// pierwszego urządzenia typu w scenie), w typie — w kolejności sceny; urządzenie, które nie mieści się do końca uniwersum,
    /// zaczyna następne.
    static func autoPatch(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, mode: PatchMode) -> (items: [SceneItem], patched: Int, left: Int) {
        let all = rows(items, entry: entry)
        var taken: Taken = [:]
        var todo: [Row] = []
        for row in all {
            if mode == .missing, let patch = row.patch, !row.overflow, !clashes(taken, patch, row.footprint.channels) {
                take(&taken, patch, row.footprint.channels)
            } else {
                todo.append(row)
            }
        }
        var order: [String: Int] = [:]
        for row in all {
            let key = row.item.equipmentId ?? "#" + row.type
            if order[key] == nil { order[key] = order.count }
        }
        let queue = todo.enumerated().sorted { a, b in
            let ta = order[a.element.item.equipmentId ?? "#" + a.element.type] ?? 0
            let tb = order[b.element.item.equipmentId ?? "#" + b.element.type] ?? 0
            return ta != tb ? ta < tb : a.offset < b.offset
        }.map(\.element)
        var next: [String: DmxPatch?] = [:]
        var from = 1
        var left = 0
        for row in queue {
            guard let patch = firstFree(taken, row.footprint.channels, from: mode == .all ? from : 1) else {
                next[row.item.id] = .some(nil)
                left += 1
                continue
            }
            take(&taken, patch, row.footprint.channels)
            from = patch.universe
            next[row.item.id] = .some(patch)
        }
        let out = items.map { item -> SceneItem in
            guard let patch = next[item.id] else { return item }
            var copy = item
            apply(patch, to: &copy)
            return copy
        }
        return (out, queue.count - left, left)
    }

    /// Pierwszy wolny adres dla urządzenia `id` (od 1.001, z pominięciem adresów pozostałych urządzeń); `nil` — brak miejsca.
    static func freePatch(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, id: String) -> DmxPatch? {
        let all = rows(items, entry: entry)
        guard let row = all.first(where: { $0.item.id == id }) else { return nil }
        var taken: Taken = [:]
        for other in all where other.item.id != id {
            if let patch = other.patch { take(&taken, patch, other.footprint.channels) }
        }
        return firstFree(taken, row.footprint.channels, from: 1)
    }

    /// Wszystkie urządzenia bez adresów DMX.
    static func cleared(_ items: [SceneItem]) -> [SceneItem] {
        items.map { item in
            guard of(item) != nil else { return item }
            var copy = item
            apply(nil, to: &copy)
            return copy
        }
    }

    /// Lista patchu do skopiowania (konsola, arkusz): kolumny rozdzielone tabulatorem.
    static func listText(_ rows: [Row]) -> String {
        var lines = ["Urządzenie\tTyp\tTryb\tKanały\tAdres\tDo kanału\tAdres bezwzględny"]
        for row in rows {
            let last = row.patch.flatMap { patch in row.last.map { "\(patch.universe)." + String(format: "%03d", $0) } } ?? "—"
            lines.append([row.item.name, row.type, row.footprint.mode, row.footprint.known ? "\(row.footprint.channels)" : "?",
                          row.patch?.text ?? "—", last, row.patch.map { "\($0.absolute)" } ?? "—"].joined(separator: "\t"))
        }
        return lines.joined(separator: "\n")
    }

    /// Opis problemu z adresem urządzenia (`nil` — adres w porządku).
    static func problem(_ row: Row, names: [String: String]) -> String? {
        if row.overflow, let patch = row.patch { return "Wychodzi poza kanał \(channels) uniwersum \(patch.universe)." }
        if !row.conflicts.isEmpty { return "Zachodzi na: " + row.conflicts.map { names[$0] ?? "urządzenie" }.joined(separator: ", ") + "." }
        return nil
    }
}

/// Panel „Adresy DMX” w edytorze (tryb „Aranżacja”): patch urządzeń oświetleniowych sceny.
struct VisualizationDmxPanel: View {
    @ObservedObject var store: VisualizationsStore
    @Environment(\.crmTheme) private var theme

    init(store: VisualizationsStore) {
        self.store = store
    }

    var body: some View {
        let rows = store.dmxRows
        if !rows.isEmpty {
            panel(rows)
        }
    }

    private func panel(_ rows: [SceneDmx.Row]) -> some View {
        let names = Dictionary(rows.map { ($0.item.id, $0.item.name) }, uniquingKeysWith: { a, _ in a })
        let universes = SceneDmx.universes(rows)
        let patched = rows.filter { $0.patch != nil }.count
        let problems = rows.filter { $0.overflow || !$0.conflicts.isEmpty }.count
        let unknown = rows.filter { !$0.footprint.known }.count
        let used = rows.reduce(0) { $0 + ($1.patch == nil ? 0 : $1.footprint.channels) }
        return LocationPanel(title: "Adresy DMX", symbol: "lightbulb") {
            VStack(alignment: .leading, spacing: 8) {
                Text(summary(rows.count, patched: patched, universes: universes, used: used))
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if universes.count > 1 {
                    Text("Patch zajmuje " + Self.plural(universes.count, "uniwersum", "uniwersa", "uniwersów") + " — Capture Solo pokazuje 1 uniwersum (Duet 2, Quartet 4, Symphony bez limitu).")
                        .font(.caption).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
                }
                if problems > 0 {
                    Text("Adresy do poprawy: \(problems) (nakładają się albo wychodzą poza \(SceneDmx.channels)).").font(.caption).foregroundStyle(.red)
                }
                if unknown > 0 {
                    Text("Bez liczby kanałów w karcie sprzętu: \(unknown) (karta sprzętu → Wizualizacja → tryb i kanały DMX) — liczone jako 1 kanał.")
                        .font(.caption).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
                }
                if store.canEdit {
                    HStack(spacing: 4) {
                        Button("Adresuj bez adresu") { store.autoPatchDmx(.missing) }
                        Button("Adresuj wszystkie od 1.001") { store.autoPatchDmx(.all) }
                        if patched > 0 { Button("Wyczyść adresy") { store.clearDmx() } }
                    }
                    .controlSize(.small)
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(rows) { row in rowView(row, problem: SceneDmx.problem(row, names: names)) }
                    }
                }
                .frame(maxHeight: 260)
                Button { store.copyDmxList(rows) } label: { Label("Kopiuj listę adresów", systemImage: "doc.on.doc") }
                    .controlSize(.small)
                Text("Test oświetlenia: zapisz scenę — w „Pliki i widoki” plik „Capture (MVR)” ma te adresy; po imporcie w Capture typy urządzeń "
                     + "wybiera się z biblioteki Capture. Konsola wysyła Art-Net albo sACN w sieć komputera z Capture — Capture łączy uniwersa "
                     + "wykryte w sieci z uniwersami projektu. Tryb DMX w konsoli i w Capture — taki jak w karcie sprzętu.")
                    .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func summary(_ count: Int, patched: Int, universes: [Int], used: Int) -> String {
        var text = Self.plural(count, "urządzenie", "urządzenia", "urządzeń") + " · z adresem \(patched)"
        if !universes.isEmpty { text += " · uniwersa: " + universes.map(String.init).joined(separator: ", ") + " · kanały: \(used)" }
        return text + ". Adresy idą do pliku „Capture (MVR)” — urządzenia przychodzą do Capture zaadresowane."
    }

    /// Liczba z rzeczownikiem: 1 urządzenie, 2 urządzenia, 5 urządzeń.
    static func plural(_ n: Int, _ one: String, _ few: String, _ many: String) -> String {
        let few2to4 = (2...4).contains(n % 10) && !(12...14).contains(n % 100)
        return "\(n) " + (n == 1 ? one : few2to4 ? few : many)
    }

    private func rowView(_ row: SceneDmx.Row, problem: String?) -> some View {
        Button { store.selectOnly(row.item.id) } label: {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(row.item.name).lineLimit(1)
                    Spacer(minLength: 6)
                    Text(row.rangeText).font(.caption.monospacedDigit())
                        .foregroundStyle(row.patch == nil ? Color.secondary : problem == nil ? theme.accent : Color.red)
                }
                Text("\(row.type) · \(row.footprint.text)").font(.caption).foregroundStyle(row.footprint.known ? Color.secondary : Color.orange)
                if let problem { Text(problem).font(.caption).foregroundStyle(.red) }
            }
            .padding(6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 6))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Adres DMX zaznaczonego urządzenia w panelu elementu.
struct FixtureDmxFields: View {
    @ObservedObject var store: VisualizationsStore
    let item: SceneItem
    @State private var universe = ""
    @State private var address = ""
    @State private var shown = ""
    /// Pole z kursorem (0 — uniwersum, 1 — adres): adres zapisuje się po wyjściu z obu pól albo Return.
    @FocusState private var focused: Int?

    init(store: VisualizationsStore, item: SceneItem) {
        self.store = store
        self.item = item
    }

    var body: some View {
        let rows = store.dmxRows
        if let row = rows.first(where: { $0.item.id == item.id }) {
            fields(row, names: Dictionary(rows.map { ($0.item.id, $0.item.name) }, uniquingKeysWith: { a, _ in a }))
        }
    }

    private func fields(_ row: SceneDmx.Row, names: [String: String]) -> some View {
        let key = item.id + ":" + (row.patch?.text ?? "")
        return VStack(alignment: .leading, spacing: 6) {
            Text("Adres DMX (test oświetlenia w Capture)").font(.caption).foregroundStyle(.secondary)
            HStack {
                field("Uniwersum", text: $universe, tag: 0, upper: SceneDmx.universes)
                field("Adres (1–\(SceneDmx.channels))", text: $address, tag: 1, upper: SceneDmx.channels)
            }
            Text(Self.info(row))
                .font(.caption).foregroundStyle(row.footprint.known ? Color.secondary : Color.orange).fixedSize(horizontal: false, vertical: true)
            if let problem = SceneDmx.problem(row, names: names) {
                Label(problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.red)
            }
            if store.canEdit {
                HStack(spacing: 4) {
                    Button("Pierwszy wolny adres") { if let next = store.freeDmx(for: item.id) { store.setDmx(item.id, next) } }
                    if row.patch != nil { Button("Bez adresu") { store.setDmx(item.id, nil) } }
                }
                .controlSize(.small)
            }
        }
        .padding(8)
        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
        .onAppear { sync(row, key: key) }
        .onChange(of: key) { _, _ in sync(row, key: key) }
        .onChange(of: focused) { old, new in if old != nil && new == nil { commit(report: false) } }
    }

    /// Pole numeru; strzałki góra / dół (u464, jak `type="number"` w CRM) — od razu zapis, gdy oba pola są poprawne.
    private func field(_ label: String, text: Binding<String>, tag: Int, upper: Int) -> some View {
        let number = Binding(get: { Int(text.wrappedValue.trimmingCharacters(in: .whitespaces)) ?? 0 }, set: { (v: Int) in
            text.wrappedValue = "\(v)"
            commit(report: false)
        })
        return VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            TextField(label, text: text).textFieldStyle(.roundedBorder).labelsHidden().disabled(!store.canEdit)
                .focused($focused, equals: tag)
                .onSubmit { commit(report: true) }
                .numberStepper(number, step: 1, in: 1...upper, disabled: !store.canEdit)
        }
    }

    /// Kanały i tryb urządzenia jednym wierszem.
    private static func info(_ row: SceneDmx.Row) -> String {
        var text = row.patch == nil ? "Bez adresu" : "Kanały " + row.rangeText
        text += " · tryb " + row.footprint.text
        if !row.footprint.known { text += " — uzupełnij w karcie sprzętu (Wizualizacja), liczony 1 kanał" }
        return text
    }

    /// Pola z adresu urządzenia (po zmianie adresu albo zaznaczenia).
    private func sync(_ row: SceneDmx.Row, key: String) {
        guard shown != key else { return }
        shown = key
        universe = row.patch.map { "\($0.universe)" } ?? ""
        address = row.patch.map { "\($0.address)" } ?? ""
    }

    /// Zapis adresu z pól: oba puste — bez adresu, oba poprawne — nowy adres; inaczej (Return) — komunikat w pasku.
    private func commit(report: Bool) {
        let u = universe.trimmingCharacters(in: .whitespaces), a = address.trimmingCharacters(in: .whitespaces)
        if u.isEmpty && a.isEmpty {
            if SceneDmx.of(item) != nil { store.setDmx(item.id, nil) }
            return
        }
        guard let universe = Int(u), let address = Int(a), (1...SceneDmx.universes).contains(universe), (1...SceneDmx.channels).contains(address) else {
            if report { store.dmxFieldError() }
            return
        }
        let patch = DmxPatch(universe: universe, address: address)
        if SceneDmx.of(item) != patch { store.setDmx(item.id, patch) }
    }
}
