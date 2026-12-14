import SwiftUI

// MARK: Sprzedawcy → „Szybka wycena” — 1:1 z `QuickQuoteEditor` w CRM (`/crm/salespeople?view=quick`): reguły szybkiej wyceny
// w portalu sprzedawcy, osobno dla marki — widoczność dla hoteli, rodzaje wydarzeń, suwaki (goście, czas), poziomy, pakiety
// (rodzaj × poziom), dodatki — i podgląd „tak zobaczy hotel” (ceny katalogowe MAVINCI). Wycenę i listę problemów liczy serwer
// CRM tą samą funkcją co portal (`src/lib/seller/quickQuote.ts`). Serwer: `/bridge/native/v1/sellers`
// (`quickQuote`, `quickQuotePreview`, `quickQuoteSave` — `src/lib/native/sellerQuickQuote.ts`).

// MARK: Model reguł (kształt jak `QuickQuoteConfig`)

struct QQQty: Codable, Equatable {
    var mode: String
    var value: Int?
    var per: Int?
    var min: Int?
    var max: Int?
    static func fixed(_ value: Int = 1) -> QQQty { QQQty(mode: "fixed", value: value) }
}

struct QQLine: Codable, Equatable, Identifiable {
    var id: String
    var productID: String
    var variantID: String?
    var qty: QQQty
    var guestsMin: Int?
    var guestsMax: Int?
    enum CodingKeys: String, CodingKey { case id, qty, productID = "product_id", variantID = "variant_id", guestsMin = "guests_min", guestsMax = "guests_max" }
}

struct QQLevel: Codable, Equatable { var key: String; var label: String; var description: String }

struct QQPackage: Codable, Equatable {
    var id: String
    var eventType: String
    var level: String
    var lines: [QQLine]
    enum CodingKeys: String, CodingKey { case id, level, lines, eventType = "event_type" }
}

struct QQAddon: Codable, Equatable {
    var key: String
    var label: String
    var description: String
    var eventTypes: [String]
    var defaultOn: Bool
    var lines: [QQLine]
    enum CodingKeys: String, CodingKey { case key, label, description, lines, eventTypes = "event_types", defaultOn = "default_on" }
}

struct QQGuests: Codable, Equatable { var min: Int; var max: Int; var step: Int; var `default`: Int }
struct QQHours: Codable, Equatable { var enabled: Bool; var min: Int; var max: Int; var `default`: Int; var included: Int }

struct QQConfig: Codable, Equatable {
    var version: Int
    var eventTypes: [String]
    var levels: [QQLevel]
    var packages: [QQPackage]
    var addons: [QQAddon]
    var guests: QQGuests
    var hours: QQHours
    enum CodingKeys: String, CodingKey { case version, levels, packages, addons, guests, hours, eventTypes = "event_types" }
}

struct QQEditorData: Decodable {
    struct Brand: Decodable, Identifiable {
        let id: String
        let name: String
        let isActive: Bool
        let version: Int
        let updatedAt: String?
        let updatedByName: String?
        let sellers: Int
        let config: QQConfig
    }
    struct Variant: Decodable, Identifiable { let id: String; let name: String; let priceNet: Double? }
    struct Product: Decodable, Identifiable {
        let id: String
        let name: String
        let unit: String?
        let category: String?
        let basePrice: Double?
        let configurable: Bool
        let audiencePriced: Bool
        let variants: [Variant]
    }
    struct EventType: Decodable, Identifiable { let value: String; let label: String; var id: String { value } }
    struct Limits: Decodable { let levels: Int; let addons: Int; let packages: Int; let lines: Int }
    let canManage: Bool
    let brands: [Brand]
    let catalog: [Product]
    let eventTypes: [EventType]
    let any: String
    let limits: Limits
}

struct QQPreview: Decodable {
    struct Input: Codable, Equatable { var event_type: String; var level: String; var guests: Int; var hours: Int; var addons: [String] }
    struct Level: Decodable, Identifiable { let key: String; let label: String; let description: String; let totalNet: Double; var id: String { key } }
    struct Addon: Decodable, Identifiable { let key: String; let label: String; let description: String; let defaultOn: Bool; let delta: Double; var id: String { key } }
    struct Line: Decodable, Identifiable { let key: String; let name: String; let unit: String; let quantity: Double; let unitPrice: Double; let total: Double; var id: String { key } }
    struct Result: Decodable { let lines: [Line]; let totalNet: Double; let totalGross: Double; let missing: [String] }
    let problems: [String]
    let input: Input
    let eventTypes: [QQEditorData.EventType]
    let levels: [Level]
    let addons: [Addon]
    let result: Result
}

enum QQText {
    static func money(_ value: Double?) -> String {
        guard let value else { return "brak ceny" }
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency; formatter.currencyCode = "PLN"; formatter.locale = Locale(identifier: "pl_PL"); formatter.maximumFractionDigits = 0
        return formatter.string(from: NSNumber(value: value)) ?? "\(Int(value)) zł"
    }
    static func slug(_ text: String, taken: Set<String>) -> String {
        let folded = text.lowercased().replacingOccurrences(of: "ł", with: "l").folding(options: .diacriticInsensitive, locale: Locale(identifier: "pl_PL"))
        var base = String(folded.map { $0.isLetter || $0.isNumber ? $0 : "_" }).split(separator: "_").joined(separator: "_")
        base = String(base.prefix(30)); if base.isEmpty { base = "poziom" }
        var key = base; var index = 2
        while taken.contains(key) { key = "\(base)_\(index)"; index += 1 }
        return key
    }
    static func stamp(_ iso: String?) -> String? {
        guard let iso else { return nil }
        let parser = ISO8601DateFormatter(); parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        guard let date else { return nil }
        let out = DateFormatter(); out.locale = Locale(identifier: "pl_PL"); out.dateStyle = .medium; out.timeStyle = .short
        return out.string(from: date)
    }
}

// MARK: Stan edytora

@MainActor final class SellerQuickQuoteModel: ObservableObject {
    weak var store: SellersStore?
    @Published private(set) var data: QQEditorData?
    @Published var loadError: String?
    @Published private(set) var loading = false
    @Published var brandID = ""
    @Published var draft: QQConfig?
    @Published var active = false
    @Published private(set) var version = 0
    @Published private(set) var dirty = false
    @Published private(set) var saving = false
    @Published var message: (error: Bool, text: String)?
    /// Pole tabeli „Co zawiera poziom” w edycji: rodzaj wydarzenia × poziom.
    @Published var cellType = "*"
    @Published var cellLevel = ""
    @Published private(set) var preview: QQPreview?
    @Published private(set) var previewError: String?
    /// Ustawienia podglądu (jak suwaki hotelu). `addons == nil` — dodatki „włączone od razu” po zmianie rodzaju.
    @Published var previewInput = QQPreview.Input(event_type: "", level: "", guests: 0, hours: 0, addons: [])
    private var previewAddonsReset = true
    private var previewTask: Task<Void, Never>?

    private var api: NativeAPI? { store?.api }
    var canManage: Bool { data?.canManage == true }
    var brand: QQEditorData.Brand? { data?.brands.first { $0.id == brandID } }
    var anyKey: String { data?.any ?? "*" }
    private(set) var catalogByID: [String: QQEditorData.Product] = [:]

    func product(_ id: String) -> QQEditorData.Product? { catalogByID[id] }

    func load(keep: String? = nil) async {
        guard let api else { loadError = "Brak połączenia z serwerem CRM."; return }
        loading = true
        defer { loading = false }
        do {
            let value = try JSONDecoder().decode(QQEditorData.self, from: try await api.get("/sellers", query: ["op": "quickQuote"]))
            data = value
            catalogByID = Dictionary(value.catalog.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            loadError = nil
            let chosen = value.brands.first { $0.id == keep } ?? value.brands.first { $0.sellers > 0 } ?? value.brands.first
            if let chosen { apply(chosen) }
        } catch {
            loadError = store?.failureText(error, "Nie udało się wczytać reguł szybkiej wyceny.") ?? "Nie udało się wczytać reguł szybkiej wyceny."
        }
    }

    func apply(_ brand: QQEditorData.Brand) {
        brandID = brand.id
        draft = brand.config
        active = brand.isActive
        version = brand.version
        dirty = false
        cellType = anyKey
        cellLevel = brand.config.levels.first?.key ?? ""
        previewInput = QQPreview.Input(event_type: "", level: "", guests: brand.config.guests.default, hours: brand.config.hours.default, addons: [])
        previewAddonsReset = true
        schedulePreview(immediately: true)
    }

    func change(_ update: (inout QQConfig) -> Void) {
        guard var next = draft else { return }
        update(&next)
        draft = next
        dirty = true
        schedulePreview()
    }

    func setActive(_ value: Bool) { active = value; dirty = true }

    // MARK: Pakiety

    var levelKey: String {
        guard let draft else { return "" }
        return draft.levels.contains { $0.key == cellLevel } ? cellLevel : draft.levels.first?.key ?? ""
    }
    var rowTypes: [String] { [anyKey] + (draft?.eventTypes ?? []) }
    var eventTypeRow: String { rowTypes.contains(cellType) ? cellType : anyKey }
    var selectedPackage: QQPackage? { draft?.packages.first { $0.eventType == eventTypeRow && $0.level == levelKey } }

    func setPackageLines(_ lines: [QQLine]) {
        let type = eventTypeRow, level = levelKey
        change { config in
            if let index = config.packages.firstIndex(where: { $0.eventType == type && $0.level == level }) {
                config.packages[index].lines = lines
            } else {
                config.packages.append(QQPackage(id: UUID().uuidString.lowercased(), eventType: type, level: level, lines: lines))
            }
        }
    }
    func removePackage() {
        let type = eventTypeRow, level = levelKey
        change { $0.packages.removeAll { $0.eventType == type && $0.level == level } }
    }

    func typeLabel(_ value: String) -> String {
        if value == anyKey { return "Każdy rodzaj" }
        return data?.eventTypes.first { $0.value == value }?.label ?? "Inne wydarzenie"
    }

    // MARK: Podgląd

    func setPreview(eventType: String? = nil, level: String? = nil, guests: Int? = nil, hours: Int? = nil, addons: [String]? = nil) {
        if let eventType, eventType != previewInput.event_type { previewInput.event_type = eventType; previewAddonsReset = true }
        if let level { previewInput.level = level }
        if let guests { previewInput.guests = guests }
        if let hours { previewInput.hours = hours }
        if let addons { previewInput.addons = addons }
        schedulePreview()
    }

    func schedulePreview(immediately: Bool = false) {
        previewTask?.cancel()
        previewTask = Task { [weak self] in
            if !immediately { try? await Task.sleep(nanoseconds: 250_000_000) }
            guard !Task.isCancelled else { return }
            await self?.runPreview()
        }
    }

    private func runPreview() async {
        guard let api, let draft else { return }
        do {
            let config = try JSONDecoder().decode(JSONValue.self, from: try JSONEncoder().encode(draft))
            var input: [String: JSONValue] = [
                "event_type": .string(previewInput.event_type), "level": .string(previewInput.level),
                "guests": .number(Double(previewInput.guests)), "hours": .number(Double(previewInput.hours)),
            ]
            if !previewAddonsReset { input["addons"] = .array(previewInput.addons.map { .string($0) }) }
            let raw = try await api.post("/sellers", ["op": .string("quickQuotePreview"), "config": config, "input": .object(input)])
            guard !Task.isCancelled else { return }
            let value = try JSONDecoder().decode(QQPreview.self, from: raw)
            preview = value
            previewInput = value.input
            previewAddonsReset = false
            previewError = nil
        } catch {
            if !Task.isCancelled { previewError = store?.failureText(error, "Nie udało się policzyć podglądu.") ?? "Nie udało się policzyć podglądu." }
        }
    }

    // MARK: Zapis

    func save() async {
        guard let api, let draft, !brandID.isEmpty, canManage else { return }
        if active && !draft.packages.contains(where: { !$0.lines.isEmpty }) {
            message = (true, "Włącz szybką wycenę dopiero, gdy co najmniej jeden poziom ma pozycje.")
            return
        }
        saving = true
        defer { saving = false }
        do {
            let config = try JSONDecoder().decode(JSONValue.self, from: try JSONEncoder().encode(draft))
            let raw = try await api.post("/sellers", ["op": .string("quickQuoteSave"), "company": .string(brandID), "config": config,
                                                      "active": .bool(active), "version": .number(Double(version))])
            let reply = (try? JSONDecoder().decode([String: JSONValue].self, from: raw)) ?? [:]
            message = (false, reply["message"]?.text ?? "Zapisano reguły szybkiej wyceny.")
            await load(keep: brandID)
        } catch {
            message = (true, store?.failureText(error, "Nie udało się zapisać reguł.") ?? "Nie udało się zapisać reguł.")
        }
    }
}

// MARK: Widok

@MainActor struct SellerQuickQuoteView: View {
    @ObservedObject var store: SellersStore
    @StateObject private var model = SellerQuickQuoteModel()
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var pendingBrand: String?
    @State private var removingLevel: QQLevel?

    var body: some View {
        Group {
            if let data = model.data, let draft = model.draft {
                HStack(alignment: .top, spacing: 0) {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            brandBar(data)
                            visibility(data)
                            eventTypes(data, draft)
                            sliders(draft)
                            levels(data, draft)
                            packages(data, draft)
                            addons(data, draft)
                        }
                        .padding(18).frame(maxWidth: 900, alignment: .leading)
                    }
                    Divider()
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            problems
                            previewPanel
                        }
                        .padding(18)
                    }
                    .frame(width: 400)
                }
            } else if let error = model.loadError {
                ContentUnavailableView {
                    Label("Nie udało się wczytać szybkiej wyceny", systemImage: "bolt.horizontal.circle")
                } description: { Text(error) } actions: { Button("Spróbuj ponownie") { Task { await model.load() } } }
            } else if model.data != nil {
                ContentUnavailableView("Brak marek", systemImage: "bolt.horizontal.circle", description: Text("Szybką wycenę ustawia się dla marek z warunkami sprzedawców."))
            } else {
                ProgressView("Wczytywanie reguł szybkiej wyceny…").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task {
            model.store = store
            if model.data == nil { await model.load() }
        }
        .confirmationDialog("Niezapisane zmiany", isPresented: Binding(get: { pendingBrand != nil }, set: { if !$0 { pendingBrand = nil } })) {
            Button("Przełącz bez zapisu", role: .destructive) {
                if let id = pendingBrand, let brand = model.data?.brands.first(where: { $0.id == id }) { model.apply(brand) }
                pendingBrand = nil
            }
            Button("Anuluj", role: .cancel) { pendingBrand = nil }
        } message: { Text("Masz niezapisane zmiany reguł. Przełączyć markę bez zapisu?") }
        .confirmationDialog("Usuń poziom", isPresented: Binding(get: { removingLevel != nil }, set: { if !$0 { removingLevel = nil } }), presenting: removingLevel) { level in
            Button("Usuń", role: .destructive) {
                model.change { config in
                    config.levels.removeAll { $0.key == level.key }
                    config.packages.removeAll { $0.level == level.key }
                }
            }
            Button("Anuluj", role: .cancel) {}
        } message: { level in Text("Usunąć poziom „\(level.label)” razem z jego pakietami?") }
    }

    private var disabled: Bool { !model.canManage || model.saving }

    private func section<Content: View>(_ title: String, _ subtitle: String? = nil, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                if let subtitle { Text(subtitle).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            }
            content()
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }

    private func chip(_ title: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.callout).padding(.horizontal, 10).padding(.vertical, 5)
                .background(on ? theme.accent.opacity(0.18) : Color.primary.opacity(0.05), in: Capsule())
                .foregroundStyle(on ? theme.accent : Color.secondary)
        }
        .buttonStyle(.plain).disabled(disabled)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func intField(_ title: String, _ value: Int, range: ClosedRange<Double>, set: @escaping (Int) -> Void) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            NumberField(title: title, value: Binding(get: { Double(value) }, set: { set(Int($0.rounded())) }), range: range, disabled: disabled)
                .frame(width: 100)
        }
    }

    // MARK: Marka i widoczność

    private func brandBar(_ data: QQEditorData) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "bolt.fill").foregroundStyle(theme.accent)
            VStack(alignment: .leading, spacing: 1) {
                Text("Szybka wycena w portalu").font(.headline)
                Text("Jeden ekran dla hotelu: rodzaj wydarzenia, liczba gości, czas, poziom i dodatki — cena od razu. Ustawienia osobno dla marki.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
            Picker("Marka", selection: Binding(get: { model.brandID }, set: { id in
                guard id != model.brandID else { return }
                if model.dirty { pendingBrand = id }
                else if let brand = data.brands.first(where: { $0.id == id }) { model.apply(brand) }
            })) {
                ForEach(data.brands) { brand in Text(brand.isActive ? "\(brand.name) ●" : brand.name).tag(brand.id) }
            }
            .frame(maxWidth: 240)
            Button { Task { await model.load(keep: model.brandID) } } label: { Image(systemName: "arrow.clockwise") }
                .disabled(model.loading).help("Odśwież reguły i katalog")
        }
    }

    private func visibility(_ data: QQEditorData) -> some View {
        HStack(spacing: 12) {
            Toggle(isOn: Binding(get: { model.active }, set: { model.setActive($0) })) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Widoczna dla hoteli")
                    Text("\(model.brand?.sellers ?? 0) sprzedawców z tą marką").font(.caption).foregroundStyle(.secondary)
                }
            }
            .toggleStyle(.checkbox).disabled(disabled)
            Spacer()
            if let brand = model.brand {
                Text(QQText.stamp(brand.updatedAt).map { "Zapisano \($0)" + (brand.updatedByName.map { " · \($0)" } ?? "") } ?? "Jeszcze nie zapisano")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if model.canManage {
                Button { Task { await model.save() } } label: { Label(model.saving ? "Zapisywanie…" : "Zapisz", systemImage: "square.and.arrow.down") }
                    .buttonStyle(.borderedProminent).keyboardShortcut("s", modifiers: .command)
                    .disabled(!model.dirty || model.saving)
            } else {
                Text("Podgląd — zmienia osoba z zarządzaniem ofertami.").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(14).background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
        .overlay(alignment: .bottomLeading) {
            if let message = model.message {
                Text(message.text).font(.caption).foregroundStyle(message.error ? Color.red : Color.green)
                    .padding(.horizontal, 14).offset(y: 18)
            }
        }
        .padding(.bottom, model.message == nil ? 0 : 14)
    }

    // MARK: Rodzaje i suwaki

    private func eventTypes(_ data: QQEditorData, _ draft: QQConfig) -> some View {
        section("Rodzaje wydarzeń") {
            FlowChips(items: data.eventTypes.map { ($0.value, $0.label) }) { value, label in
                let on = draft.eventTypes.contains(value)
                return chip(label, on: on) {
                    model.change { config in
                        if on { config.eventTypes.removeAll { $0 == value } } else { config.eventTypes.append(value) }
                    }
                }
            }
        }
    }

    private func sliders(_ draft: QQConfig) -> some View {
        section("Suwaki", "Godziny ponad „W cenie” liczy pozycja „Za każdą godzinę ponad czas w cenie” w pakiecie.") {
            HStack(alignment: .top, spacing: 24) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Liczba gości").font(.callout.weight(.medium))
                    HStack(spacing: 10) {
                        intField("Od", draft.guests.min, range: 1...5000) { value in model.change { $0.guests.min = max(1, value) } }
                        intField("Do", draft.guests.max, range: 1...5000) { value in model.change { $0.guests.max = max(1, value) } }
                        intField("Krok", draft.guests.step, range: 1...500) { value in model.change { $0.guests.step = max(1, value) } }
                        intField("Na start", draft.guests.default, range: 1...5000) { value in model.change { $0.guests.default = max(1, value) } }
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Toggle("Czas obsługi", isOn: Binding(get: { draft.hours.enabled }, set: { value in model.change { $0.hours.enabled = value } }))
                        .toggleStyle(.checkbox).disabled(disabled).font(.callout.weight(.medium))
                    if draft.hours.enabled {
                        HStack(spacing: 10) {
                            intField("Od (h)", draft.hours.min, range: 0...24) { value in model.change { $0.hours.min = value } }
                            intField("Do (h)", draft.hours.max, range: 0...24) { value in model.change { $0.hours.max = value } }
                            intField("Na start", draft.hours.default, range: 0...24) { value in model.change { $0.hours.default = value } }
                            intField("W cenie (h)", draft.hours.included, range: 0...24) { value in model.change { $0.hours.included = value } }
                        }
                    }
                }
            }
        }
    }

    // MARK: Poziomy

    private func levels(_ data: QQEditorData, _ draft: QQConfig) -> some View {
        section("Poziomy") {
            ForEach(Array(draft.levels.enumerated()), id: \.element.key) { index, level in
                HStack(spacing: 8) {
                    TextField("Nazwa poziomu", text: Binding(get: { level.label }, set: { value in
                        model.change { config in if let i = config.levels.firstIndex(where: { $0.key == level.key }) { config.levels[i].label = String(value.prefix(60)) } }
                    }))
                    .textFieldStyle(.roundedBorder).frame(width: 180).disabled(disabled)
                    TextField("Jedno zdanie dla hotelu", text: Binding(get: { level.description }, set: { value in
                        model.change { config in if let i = config.levels.firstIndex(where: { $0.key == level.key }) { config.levels[i].description = String(value.prefix(300)) } }
                    }))
                    .textFieldStyle(.roundedBorder).disabled(disabled)
                    if model.canManage {
                        Button { move(index, -1) } label: { Image(systemName: "arrow.up") }.disabled(index == 0 || disabled).help("W górę")
                        Button { move(index, 1) } label: { Image(systemName: "arrow.down") }.disabled(index == draft.levels.count - 1 || disabled).help("W dół")
                        Button(role: .destructive) { removingLevel = level } label: { Image(systemName: "trash") }.disabled(disabled).help("Usuń poziom")
                    }
                }
                .buttonStyle(.borderless)
            }
            if model.canManage && draft.levels.count < data.limits.levels {
                Button {
                    model.change { config in
                        let key = QQText.slug("poziom \(config.levels.count + 1)", taken: Set(config.levels.map(\.key)))
                        config.levels.append(QQLevel(key: key, label: "Poziom \(config.levels.count + 1)", description: ""))
                    }
                } label: { Label("Dodaj poziom", systemImage: "plus") }
                .buttonStyle(.link).disabled(disabled)
            }
        }
    }

    private func move(_ index: Int, _ delta: Int) {
        model.change { config in
            let item = config.levels.remove(at: index)
            config.levels.insert(item, at: min(max(index + delta, 0), config.levels.count))
        }
    }

    // MARK: Co zawiera poziom

    private func packages(_ data: QQEditorData, _ draft: QQConfig) -> some View {
        section("Co zawiera poziom", "Wiersz „Każdy rodzaj” działa dla wszystkich rodzajów, które nie mają własnego pakietu. Kliknij pole, żeby edytować.") {
            Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 6) {
                GridRow {
                    Text("Rodzaj").font(.caption).foregroundStyle(.secondary)
                    ForEach(draft.levels, id: \.key) { level in Text(level.label).font(.caption).foregroundStyle(.secondary) }
                }
                ForEach(model.rowTypes, id: \.self) { type in
                    GridRow {
                        Text(model.typeLabel(type)).font(.callout)
                        ForEach(draft.levels, id: \.key) { level in
                            let found = draft.packages.first { $0.eventType == type && $0.level == level.key }
                            let selected = type == model.eventTypeRow && level.key == model.levelKey
                            Button { model.cellType = type; model.cellLevel = level.key } label: {
                                Text(found.map { "\($0.lines.count) poz." } ?? (type == model.anyKey ? "— brak" : "jak „Każdy rodzaj”"))
                                    .font(.caption).frame(minWidth: 110, alignment: .leading).padding(.horizontal, 8).padding(.vertical, 6)
                                    .background(selected ? theme.accent.opacity(0.18) : Color.primary.opacity(found?.lines.isEmpty == false ? 0.08 : 0.03), in: RoundedRectangle(cornerRadius: 6))
                                    .foregroundStyle(selected ? theme.accent : (found?.lines.isEmpty == false ? Color.primary : Color.secondary))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            if !model.levelKey.isEmpty {
                Divider()
                HStack {
                    Text("Edytujesz: ").foregroundStyle(.secondary) + Text("\(model.typeLabel(model.eventTypeRow)) · \(draft.levels.first { $0.key == model.levelKey }?.label ?? "")")
                    Spacer()
                    if model.selectedPackage != nil && model.eventTypeRow != model.anyKey && model.canManage {
                        Button("Usuń — użyj „Każdy rodzaj”") { model.removePackage() }.buttonStyle(.link).disabled(disabled)
                    }
                }
                .font(.callout)
                QQLinesEditor(model: model, lines: model.selectedPackage?.lines ?? [], limit: data.limits.lines, disabled: disabled) { model.setPackageLines($0) }
                    .id("\(model.brandID):\(model.eventTypeRow):\(model.levelKey)")
            }
        }
    }

    // MARK: Dodatki

    private func addons(_ data: QQEditorData, _ draft: QQConfig) -> some View {
        section("Dodatki", "Przełączniki pod poziomem. Hotel widzi przy każdym, o ile zmieni się cena.") {
            if draft.addons.isEmpty { Text("Bez dodatków hotel wybiera tylko poziom.").font(.caption).foregroundStyle(.secondary) }
            ForEach(draft.addons, id: \.key) { addon in
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        TextField("Nazwa dodatku", text: Binding(get: { addon.label }, set: { value in updateAddon(addon.key) { $0.label = String(value.prefix(60)) } }))
                            .textFieldStyle(.roundedBorder).frame(width: 200).disabled(disabled)
                        TextField("Opis (podpowiedź po najechaniu)", text: Binding(get: { addon.description }, set: { value in updateAddon(addon.key) { $0.description = String(value.prefix(300)) } }))
                            .textFieldStyle(.roundedBorder).disabled(disabled)
                        if model.canManage {
                            Button(role: .destructive) { model.change { $0.addons.removeAll { $0.key == addon.key } } } label: { Image(systemName: "trash") }
                                .buttonStyle(.borderless).disabled(disabled).help("Usuń dodatek")
                        }
                    }
                    HStack(spacing: 6) {
                        Toggle("Włączony od razu", isOn: Binding(get: { addon.defaultOn }, set: { value in updateAddon(addon.key) { $0.defaultOn = value } }))
                            .toggleStyle(.checkbox).disabled(disabled).font(.caption)
                        Text("Rodzaje:").font(.caption).foregroundStyle(.secondary).padding(.leading, 8)
                        ForEach(draft.eventTypes, id: \.self) { type in
                            let on = addon.eventTypes.contains(type)
                            chip(model.typeLabel(type), on: on) {
                                updateAddon(addon.key) { item in if on { item.eventTypes.removeAll { $0 == type } } else { item.eventTypes.append(type) } }
                            }
                        }
                        if addon.eventTypes.isEmpty { Text("(żaden zaznaczony — przy każdym)").font(.caption).foregroundStyle(.tertiary) }
                    }
                    QQLinesEditor(model: model, lines: addon.lines, limit: data.limits.lines, disabled: disabled) { lines in updateAddon(addon.key) { $0.lines = lines } }
                }
                .padding(10).background(Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 8))
            }
            if model.canManage && draft.addons.count < data.limits.addons {
                Button {
                    model.change { config in
                        let key = QQText.slug("dodatek \(config.addons.count + 1)", taken: Set(config.addons.map(\.key)))
                        config.addons.append(QQAddon(key: key, label: "Dodatek \(config.addons.count + 1)", description: "", eventTypes: [], defaultOn: false, lines: []))
                    }
                } label: { Label("Dodaj dodatek", systemImage: "plus") }
                .buttonStyle(.link).disabled(disabled)
            }
        }
    }

    private func updateAddon(_ key: String, _ update: @escaping (inout QQAddon) -> Void) {
        model.change { config in if let index = config.addons.firstIndex(where: { $0.key == key }) { update(&config.addons[index]) } }
    }

    // MARK: Problemy i podgląd

    @ViewBuilder private var problems: some View {
        if let preview = model.preview {
            if preview.problems.isEmpty {
                Label("Reguły kompletne", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Label("Do sprawdzenia (\(preview.problems.count))", systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                    ForEach(preview.problems, id: \.self) { problem in Text("• " + problem).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
                }
            }
        }
    }

    @ViewBuilder private var previewPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Podgląd — tak zobaczy hotel").font(.headline)
            Text("Ceny katalogowe MAVINCI. Hotel widzi ceny ze swojego cennika; pozycji spoza jego cennika nie zobaczy.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let error = model.previewError { Text(error).font(.caption).foregroundStyle(.red) }
            if let preview = model.preview, let draft = model.draft {
                if preview.eventTypes.isEmpty {
                    Text("Hotel nie zobaczy jeszcze szybkiej wyceny — żaden rodzaj wydarzenia nie ma poziomu z pozycjami z cennika.")
                        .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                } else {
                    Picker("Rodzaj wydarzenia", selection: Binding(get: { preview.input.event_type }, set: { model.setPreview(eventType: $0) })) {
                        ForEach(preview.eventTypes) { type in Text(type.label).tag(type.value) }
                    }
                    SliderNumberField(title: "Liczba gości", value: Binding(get: { Double(model.previewInput.guests) }, set: { model.setPreview(guests: Int($0.rounded())) }),
                                      slider: Double(draft.guests.min)...Double(max(draft.guests.max, draft.guests.min + 1)), step: Double(max(draft.guests.step, 1)),
                                      range: Double(draft.guests.min)...Double(max(draft.guests.max, draft.guests.min)))
                    if draft.hours.enabled {
                        SliderNumberField(title: "Czas obsługi (h)", value: Binding(get: { Double(model.previewInput.hours) }, set: { model.setPreview(hours: Int($0.rounded())) }),
                                          slider: Double(draft.hours.min)...Double(max(draft.hours.max, draft.hours.min + 1)),
                                          range: Double(draft.hours.min)...Double(max(draft.hours.max, draft.hours.min)))
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Poziom").font(.caption).foregroundStyle(.secondary)
                        ForEach(preview.levels) { level in
                            let selected = level.key == preview.input.level
                            Button { model.setPreview(level: level.key) } label: {
                                HStack(alignment: .top) {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(level.label).font(.callout.weight(.medium))
                                        if !level.description.isEmpty { Text(level.description).font(.caption).foregroundStyle(.secondary) }
                                    }
                                    Spacer()
                                    Text(QQText.money(level.totalNet) + " netto").font(.caption.monospacedDigit())
                                }
                                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                                .background(selected ? theme.accent.opacity(0.15) : Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
                                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(selected ? theme.accent.opacity(0.6) : Color.clear))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    if !preview.addons.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Dodatki").font(.caption).foregroundStyle(.secondary)
                            ForEach(preview.addons) { addon in
                                Toggle(isOn: Binding(get: { preview.input.addons.contains(addon.key) }, set: { on in
                                    var next = model.previewInput.addons.filter { $0 != addon.key }
                                    if on { next.append(addon.key) }
                                    model.setPreview(addons: next)
                                })) {
                                    HStack {
                                        Text(addon.label)
                                        Spacer()
                                        if addon.delta != 0 { Text("+" + QQText.money(addon.delta)).font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
                                    }
                                }
                                .toggleStyle(.checkbox).help(addon.description)
                            }
                        }
                    }
                    Divider()
                    VStack(alignment: .leading, spacing: 3) {
                        ForEach(preview.result.lines) { line in
                            HStack(alignment: .top) {
                                Text(line.name).font(.caption).lineLimit(2)
                                Spacer()
                                Text("\(line.quantity.formatted()) \(line.unit) · \(QQText.money(line.total))").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            }
                        }
                        ForEach(preview.result.missing, id: \.self) { missing in
                            Text("Pominięto: \(missing)").font(.caption2).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    HStack {
                        Text("Razem").font(.headline)
                        Spacer()
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(QQText.money(preview.result.totalNet) + " netto").font(.title3.weight(.semibold).monospacedDigit())
                            Text(QQText.money(preview.result.totalGross) + " brutto").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                    }
                }
            } else if model.previewError == nil {
                ProgressView().controlSize(.small)
            }
        }
        .padding(14).background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }
}

// MARK: Pozycje pakietu / dodatku (`LinesEditor` z CRM)

@MainActor struct QQLinesEditor: View {
    @ObservedObject var model: SellerQuickQuoteModel
    let lines: [QQLine]
    let limit: Int
    let disabled: Bool
    let onChange: ([QQLine]) -> Void
    @State private var picking = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if lines.isEmpty { Text("Brak pozycji. Dodaj produkty z katalogu.").font(.caption).foregroundStyle(.secondary) }
            ForEach(lines) { line in row(line) }
            if !disabled && lines.count < limit {
                Button { picking = true } label: { Label("Dodaj produkt z katalogu…", systemImage: "plus") }
                    .buttonStyle(.link)
                    .popover(isPresented: $picking, arrowEdge: .bottom) {
                        QQProductPicker(products: model.data?.catalog.filter { !$0.configurable && !$0.audiencePriced } ?? []) { product in
                            picking = false
                            let variant = product.basePrice == nil ? product.variants.first?.id : nil
                            onChange(lines + [QQLine(id: UUID().uuidString.lowercased(), productID: product.id, variantID: variant, qty: .fixed(1), guestsMin: nil, guestsMax: nil)])
                        }
                    }
            }
        }
    }

    private func update(_ id: String, _ change: (inout QQLine) -> Void) {
        var next = lines
        if let index = next.firstIndex(where: { $0.id == id }) { change(&next[index]) }
        onChange(next)
    }

    private func problem(_ line: QQLine, _ product: QQEditorData.Product?, _ price: Double?) -> String? {
        guard let product else { return "Produktu nie ma w katalogu portalu" }
        if product.configurable { return "Wymaga konfiguratora — hotel tego nie zobaczy" }
        if product.audiencePriced { return "Pakiet z kalkulatorem osób / stołów — hotel tego nie zobaczy (użyj ceny za stół lub osobę i ilości „według liczby gości”)" }
        if line.variantID != nil && product.variants.first(where: { $0.id == line.variantID }) == nil { return "Wariant niedostępny" }
        if price == nil { return "Brak ceny" }
        return nil
    }

    private func intBinding(_ get: @escaping () -> Int?, _ set: @escaping (Int?) -> Void, minimum: Int) -> Binding<String> {
        Binding(get: { get().map(String.init) ?? "" }, set: { text in
            let trimmed = text.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { set(nil) } else if let value = Int(trimmed) { set(max(minimum, value)) }
        })
    }

    private func row(_ line: QQLine) -> some View {
        let product = model.product(line.productID)
        let variant = product?.variants.first { $0.id == line.variantID }
        let price = line.variantID != nil ? variant?.priceNet : product?.basePrice
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(product?.name ?? "Nieznany produkt").lineLimit(1)
                Spacer()
                Text(QQText.money(price) + (product?.unit.map { " / \($0)" } ?? "")).font(.caption).foregroundStyle(.secondary)
                if !disabled {
                    Button(role: .destructive) { onChange(lines.filter { $0.id != line.id }) } label: { Image(systemName: "trash") }
                        .buttonStyle(.borderless).help("Usuń pozycję")
                }
            }
            if let problem = problem(line, product, price) { Text(problem).font(.caption).foregroundStyle(.orange) }
            HStack(spacing: 8) {
                if let product, !product.variants.isEmpty {
                    Picker("Wariant", selection: Binding(get: { line.variantID ?? "" }, set: { value in update(line.id) { $0.variantID = value.isEmpty ? nil : value } })) {
                        if product.basePrice != nil { Text("Bez wariantu · \(QQText.money(product.basePrice))").tag("") }
                        ForEach(product.variants) { item in Text("\(item.name) · \(QQText.money(item.priceNet))").tag(item.id) }
                    }
                    .labelsHidden().frame(maxWidth: 240)
                }
                Picker("Ilość", selection: Binding(get: { line.qty.mode }, set: { mode in
                    update(line.id) { item in
                        item.qty = mode == "per_guests" ? QQQty(mode: mode, per: 50, min: 1, max: nil) : mode == "per_extra_hour" ? QQQty(mode: mode) : .fixed(1)
                    }
                })) {
                    Text("Stała ilość").tag("fixed")
                    Text("Według liczby gości").tag("per_guests")
                    Text("Za każdą godzinę ponad czas w cenie").tag("per_extra_hour")
                }
                .labelsHidden().frame(maxWidth: 250)
                if line.qty.mode == "fixed" {
                    Text("ilość").font(.caption).foregroundStyle(.secondary)
                    TextField("1", text: intBinding({ line.qty.value ?? 1 }, { value in update(line.id) { $0.qty.value = value ?? 1 } }, minimum: 1))
                        .textFieldStyle(.roundedBorder).frame(width: 56)
                } else if line.qty.mode == "per_guests" {
                    Text("1 szt. na").font(.caption).foregroundStyle(.secondary)
                    TextField("50", text: intBinding({ line.qty.per ?? 50 }, { value in update(line.id) { $0.qty.per = value ?? 1 } }, minimum: 1))
                        .textFieldStyle(.roundedBorder).frame(width: 56)
                    Text("os. · min").font(.caption).foregroundStyle(.secondary)
                    TextField("—", text: intBinding({ line.qty.min }, { value in update(line.id) { $0.qty.min = value } }, minimum: 0))
                        .textFieldStyle(.roundedBorder).frame(width: 50)
                    Text("max").font(.caption).foregroundStyle(.secondary)
                    TextField("—", text: intBinding({ line.qty.max }, { value in update(line.id) { $0.qty.max = value } }, minimum: 0))
                        .textFieldStyle(.roundedBorder).frame(width: 50)
                }
            }
            .disabled(disabled)
            HStack(spacing: 6) {
                Text("Tylko gdy gości od").font(.caption).foregroundStyle(.secondary)
                TextField("—", text: intBinding({ line.guestsMin }, { value in update(line.id) { $0.guestsMin = value } }, minimum: 0))
                    .textFieldStyle(.roundedBorder).frame(width: 56)
                Text("do").font(.caption).foregroundStyle(.secondary)
                TextField("—", text: intBinding({ line.guestsMax }, { value in update(line.id) { $0.guestsMax = value } }, minimum: 0))
                    .textFieldStyle(.roundedBorder).frame(width: 56)
                Text("(puste — zawsze)").font(.caption).foregroundStyle(.tertiary)
            }
            .disabled(disabled)
        }
        .padding(8).background(Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 6))
    }
}

/// Wyszukiwarka produktów katalogu portalu (bez konfiguratora i kalkulatora osób — jak w CRM).
struct QQProductPicker: View {
    let products: [QQEditorData.Product]
    let onPick: (QQEditorData.Product) -> Void
    @State private var query = ""

    private var matches: [QQEditorData.Product] {
        let needle = query.trimmingCharacters(in: .whitespaces).folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "pl_PL"))
        let list = needle.isEmpty ? products : products.filter {
            ($0.name + " " + ($0.category ?? "")).folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "pl_PL")).contains(needle)
        }
        return Array(list.prefix(80))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("Szukaj produktu…", text: $query).textFieldStyle(.roundedBorder)
            if matches.isEmpty { Text("Brak produktów").font(.caption).foregroundStyle(.secondary).padding(.vertical, 8) }
            List(matches) { product in
                Button { onPick(product) } label: {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(product.name)
                        Text([product.category, product.variants.isEmpty ? QQText.money(product.basePrice) : "\(product.variants.count) wariantów"].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .listStyle(.plain).frame(height: 300)
        }
        .padding(12).frame(width: 380)
    }
}

/// Rząd przycisków-chipów z zawijaniem.
struct FlowChips<Content: View>: View {
    let items: [(String, String)]
    let content: (String, String) -> Content
    init(items: [(String, String)], content: @escaping (String, String) -> Content) { self.items = items; self.content = content }
    var body: some View {
        QQFlowLayout(spacing: 6) { ForEach(items, id: \.0) { item in content(item.0, item.1) } }
    }
}

struct QQFlowLayout: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 600
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width { x = 0; y += row + spacing; row = 0 }
            x += size.width + spacing; row = max(row, size.height)
        }
        return CGSize(width: width, height: y + row)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX { x = bounds.minX; y += row + spacing; row = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing; row = max(row, size.height)
        }
    }
}
