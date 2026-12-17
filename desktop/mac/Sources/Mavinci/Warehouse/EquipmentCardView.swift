import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Karta sprzętu — 1:1 z `/crm/equipment/[id]`: nagłówek (nazwa, dostępne / wszystkie, marka i model), zakładki Podstawowe,
// Parametry techniczne (z prądem i wtykami), Informacje zakupowe (z amortyzacją), Skład zestawu, Jednostki (sztuki, statusy,
// zdarzenia), Galeria, Pliki i Historia zmian; edycja (`equipment_manage`) z zapisem historii i usuwaniem. Edycja jest przy sekcji,
// której dotyczy (przycisk „Edytuj” w nagłówku karty sekcji, jak „Dodaj partię”; w edycji „Anuluj” i „Zapisz”), usuwanie sprzętu —
// w menu „Więcej”. Karta z kopii na dysku (zbiór `warehouse-details`) — otwiera się od razu, synchronizacja w tle. Bez
// identyfikatora ta sama karta służy do dodawania sprzętu: wszystkie pola edycji, stan początkowy (jednostki, minimum), galeria
// i pliki przed zapisem — nie ma osobnego okna. Zakładka „Wizualizacja” (katalog wizualizatora) — `EquipmentVisualTab`.

/// Formularz edycji karty (liczby jako tekst — wpisywane z przecinkiem lub kropką).
struct EquipmentDraft: Equatable {
    var name = ""
    var brand = ""
    var model = ""
    var description = ""
    var notes = ""
    var thumbnailUrl = ""
    var manualUrl = ""
    var categoryId = ""
    var locationId = ""
    var weight = ""
    var length = ""
    var width = ""
    var height = ""
    var cableLength = ""
    var connectorIn = ""
    var connectorOut = ""
    var cableStock = ""
    var purchaseDate: Date? = nil
    var purchasePrice = ""
    var currentValue = ""
    var depreciationRate = "10"
    var rentalPrice = ""
    var warrantyUntil: Date? = nil
    var serialNumber = ""
    var barcode = ""
    var watts = ""
    var amps = ""
    var volts = "230"
    var phase = "single_phase"
    var inputConnectorId = ""
    var outputConnectorId = ""
    var powerNotes = ""
    var requiresPreCheck = false
    var preCheckInstructions = ""

    init() {}
    init(_ d: EquipmentDetail) {
        let n = WarehouseLabels.number
        name = d.name; brand = d.brand; model = d.model; description = d.description; notes = d.notes
        thumbnailUrl = d.thumbnailUrl ?? ""; manualUrl = d.manualUrl; categoryId = d.categoryId ?? ""; locationId = d.locationId ?? ""
        weight = n(d.weightKg); length = n(d.dimensions?.length); width = n(d.dimensions?.width); height = n(d.dimensions?.height)
        cableLength = n(d.cable?.lengthMeters); connectorIn = d.cable?.connectorIn ?? ""; connectorOut = d.cable?.connectorOut ?? ""
        cableStock = "\(d.cableStockQuantity)"
        purchaseDate = DayDates.parse(d.purchaseDate); purchasePrice = n(d.purchasePrice); currentValue = n(d.currentValue)
        depreciationRate = d.depreciationRate.map { n($0) } ?? "10"; rentalPrice = n(d.rentalPricePerDay); warrantyUntil = DayDates.parse(d.warrantyUntil)
        serialNumber = d.serialNumber; barcode = d.barcode
        watts = n(d.power.watts); amps = n(d.power.amps); volts = n(d.power.volts ?? 230); phase = d.power.phase
        inputConnectorId = d.power.inputConnectorId ?? ""; outputConnectorId = d.power.outputConnectorId ?? ""; powerNotes = d.power.notes
        requiresPreCheck = d.requiresPreCheck; preCheckInstructions = d.preCheckInstructions
    }
    static func number(_ text: String) -> JSONValue {
        let value = text.replacingOccurrences(of: ",", with: ".").replacingOccurrences(of: " ", with: "").trimmingCharacters(in: .whitespaces)
        guard !value.isEmpty, let parsed = Double(value) else { return .null }
        return .number(parsed)
    }
    var json: [String: JSONValue] {
        let num = EquipmentDraft.number
        let day: (Date?) -> JSONValue = { date in date.map { JSONValue.string(DayDates.string($0)) } ?? JSONValue.null }
        return [
            "name": .string(name), "brand": .string(brand), "model": .string(model), "description": .string(description), "notes": .string(notes),
            "thumbnailUrl": .string(thumbnailUrl), "manualUrl": .string(manualUrl), "categoryId": .string(categoryId), "locationId": .string(locationId),
            "weightKg": num(weight), "dimensions": .object(["length": num(length), "width": num(width), "height": num(height)]),
            "cable": .object(["lengthMeters": num(cableLength), "connectorIn": .string(connectorIn), "connectorOut": .string(connectorOut)]),
            "cableStockQuantity": num(cableStock), "purchaseDate": day(purchaseDate), "purchasePrice": num(purchasePrice),
            "currentValue": num(currentValue), "depreciationRate": num(depreciationRate), "rentalPricePerDay": num(rentalPrice),
            "warrantyUntil": day(warrantyUntil), "serialNumber": .string(serialNumber), "barcode": .string(barcode),
            "power": .object(["watts": num(watts), "amps": num(amps), "volts": num(volts), "phase": .string(phase),
                              "inputConnectorId": .string(inputConnectorId), "outputConnectorId": .string(outputConnectorId), "notes": .string(powerNotes)]),
            "requiresPreCheck": .bool(requiresPreCheck), "preCheckInstructions": .string(preCheckInstructions),
        ]
    }
}

/// Sekcja karty sprzętu w edycji (nowy sprzęt — wszystkie pola od razu, bez przycisków sekcji).
enum EquipmentEditSection: Equatable { case basic, preCheck, technical, power, purchase }

/// Karta sekcji (wygląd jak `TeamCard`) z przyciskami w nagłówku — edycja przy sekcji, której dotyczy (jak „Dodaj partię”).
struct WarehouseSectionCard<Actions: View, Content: View>: View {
    let title: String
    var symbol: String?
    let actions: Actions
    let content: Content
    @Environment(\.crmTheme) private var theme
    init(title: String, symbol: String? = nil, @ViewBuilder actions: () -> Actions, @ViewBuilder content: () -> Content) {
        self.title = title; self.symbol = symbol; self.actions = actions(); self.content = content()
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 6) {
                if let symbol { Image(systemName: symbol).foregroundStyle(theme.accent) }
                Text(title).font(.title3.weight(.light))
                Spacer()
                actions
            }
            content
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(theme.card.opacity(theme == .light ? 1 : 0.9), in: RoundedRectangle(cornerRadius: 12))
    }
}

/// Przyciski edycji sekcji w nagłówku jej karty: „Edytuj”, a w edycji „Anuluj” i „Zapisz” (⌘S). Gdy edytowana jest inna sekcja,
/// „Edytuj” jest nieaktywne — najpierw trzeba zapisać albo anulować tamte zmiany.
struct SectionEditButtons: View {
    let editing: Bool
    let blocked: Bool
    let saving: Bool
    let edit: () -> Void
    let cancel: () -> Void
    let save: () -> Void
    var body: some View {
        if editing {
            HStack(spacing: 8) {
                Button("Anuluj", action: cancel).controlSize(.small).keyboardShortcut(.cancelAction).disabled(saving)
                Button(action: save) { Label(saving ? "Zapisywanie…" : "Zapisz", systemImage: "checkmark") }
                    .buttonStyle(.borderedProminent).controlSize(.small).keyboardShortcut("s").disabled(saving)
            }
        } else {
            Button(action: edit) { Label("Edytuj", systemImage: "pencil") }
                .buttonStyle(.borderedProminent).controlSize(.small).disabled(blocked)
                .help(blocked ? "Najpierw zapisz albo anuluj zmiany w edytowanej sekcji" : "Edytuj tę sekcję")
        }
    }
}

struct UnitEditorRequest: Identifiable {
    let id = UUID()
    let unit: EquipmentUnit?
}

@MainActor struct EquipmentCardView: View {
    @ObservedObject var store: WarehouseStore
    /// `nil` — nowy sprzęt (karta w trybie dodawania).
    let equipmentID: String?
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var tab: EquipmentCardTab = .details
    @State private var section: EquipmentEditSection?
    @State private var draft = EquipmentDraft()
    @State private var saving = false
    @State private var removing = false
    @State private var importingThumb = false
    @State private var unitEditor: UnitEditorRequest?
    @State private var eventsFor: EquipmentUnit?
    @State private var removingUnits: [String] = []
    @State private var selectedUnits: Set<String> = []
    @State private var quantity = 0
    // Nowy sprzęt: stan początkowy, zdjęcia i pliki do wysłania po utworzeniu, porzucenie formularza.
    @State private var initialDraft = EquipmentDraft()
    @State private var initialQuantity = "1"
    @State private var minStock = "0"
    @State private var pendingImages: [URL] = []
    @State private var pendingFiles: [URL] = []
    @State private var discarding = false

    private var isNew: Bool { equipmentID == nil }
    private var currentID: String { equipmentID ?? "" }
    private var detail: EquipmentDetail? {
        guard let equipmentID else { return blank }
        return store.details[equipmentID]
    }
    private var canEdit: Bool { isNew ? store.access?.canCreate == true : store.canManage }
    /// Pola sekcji w trybie edycji: nowy sprzęt — wszystkie, zapisany — tylko sekcja otwarta przyciskiem „Edytuj”.
    private func isEditing(_ part: EquipmentEditSection) -> Bool { isNew || section == part }
    private var dirty: Bool { draft != initialDraft || !pendingImages.isEmpty || !pendingFiles.isEmpty }

    /// Karta nowego sprzętu z wartości formularza — flagi kategorii (ilość bez numerów, numery seryjne) jak dla zapisanego sprzętu.
    private var blank: EquipmentDetail {
        let category = store.category(draft.categoryId.nonEmpty)
        let parent = store.category(category?.parentId)
        func flag(_ key: String) -> Bool { category?.flags[key] ?? parent?.flags[key] ?? false }
        return EquipmentDetail(
            id: "", name: draft.name, brand: draft.brand, model: draft.model, description: draft.description, notes: draft.notes,
            thumbnailUrl: draft.thumbnailUrl.nonEmpty, manualUrl: draft.manualUrl, categoryId: draft.categoryId.nonEmpty, locationId: draft.locationId.nonEmpty,
            weightKg: nil, dimensions: nil, cable: nil, cableStockQuantity: 0, purchaseDate: "", purchasePrice: nil, currentValue: nil,
            depreciationRate: nil, rentalPricePerDay: nil, warrantyUntil: "", serialNumber: "", barcode: "", active: true,
            power: EquipmentPower(watts: nil, amps: nil, volts: 230, phase: "single_phase", inputConnectorId: nil, outputConnectorId: nil, notes: ""),
            preCheckAvailable: true, requiresPreCheck: false, preCheckInstructions: "",
            flags: EquipmentFlags(simpleQuantity: flag("simple_quantity"), requiresSerial: flag("requires_serial"), hideEvents: flag("hide_events"),
                                  disableUnits: flag("disable_units"), readOnly: flag("read_only")),
            counts: EquipmentCounts(images: pendingImages.count, files: pendingFiles.count, components: 0),
            units: [], components: [], compatible: [], images: [], files: [], history: [])
    }

    var body: some View {
        dialogs(sheets(page))
    }

    @ViewBuilder private var pageContent: some View {
        if let d = detail {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    header(d)
                    tabBar(d)
                    content(d)
                }
                .padding(16)
            }
        } else if let error = store.detailError {
            ContentUnavailableView {
                Label("Sprzęt", systemImage: "shippingbox")
            } description: { Text(error) } actions: {
                Button("Spróbuj ponownie") { Task { await store.loadDetail(currentID) } }
            }
        } else {
            ProgressView("Ładowanie...").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var page: some View {
        pageContent
            .navigationTitle(pageTitle)
            .navigationSubtitle(pageSubtitle)
            .toolbar { toolbar }
            .overlay { if saving { PendingOverlay(text: savingText) } }
            .task(id: equipmentID ?? "new") { await prepare() }
    }

    private func sheets<Content: View>(_ content: Content) -> some View {
        content
            .fileImporter(isPresented: $importingThumb, allowedContentTypes: [.image]) { result in
                if case .success(let url) = result { Task { await uploadThumb(url) } }
            }
            .sheet(item: $unitEditor) { request in
                UnitEditorSheet(store: store, equipmentID: currentID, unit: request.unit, requiresSerial: requiresSerial)
                    .environmentObject(state).environment(\.crmTheme, state.theme).tint(state.theme.accent)
            }
            .sheet(item: $eventsFor) { unit in
                UnitEventsSheet(store: store, equipmentID: currentID, unit: unit, canEdit: canEdit)
                    .environmentObject(state).environment(\.crmTheme, state.theme).tint(state.theme.accent)
            }
    }

    private func dialogs<Content: View>(_ content: Content) -> some View {
        content
            .confirmationDialog("Porzucić nowy sprzęt?", isPresented: $discarding, titleVisibility: .visible) {
                Button("Porzuć", role: .destructive) { store.creatingEquipment = false }
                Button("Wróć do formularza", role: .cancel) {}
            } message: { Text("Wpisane dane, wybrane zdjęcia i pliki nie zostaną zapisane.") }
            .confirmationDialog("Usuń sprzęt", isPresented: $removing, titleVisibility: .visible) {
                Button("Usuń sprzęt", role: .destructive) { deleteEquipment() }
                Button("Anuluj", role: .cancel) {}
            } message: { Text(removeEquipmentMessage) }
            .confirmationDialog(removeUnitsTitle, isPresented: removingUnitsShown, titleVisibility: .visible) {
                removeUnitsActions(removingUnits)
            }
    }

    /// Przyciski okna usuwania jednostek — lista zapamiętana przy otwarciu okna (stan czyści się przy jego zamknięciu).
    @ViewBuilder private func removeUnitsActions(_ ids: [String]) -> some View {
        Button("Usuń", role: .destructive) { deleteUnits(ids) }
        Button("Anuluj", role: .cancel) {}
    }

    // MARK: Teksty i akcje karty (wydzielone — krótsze wyrażenia dla kompilatora)

    private var pageTitle: String {
        if isNew { return draft.name.trimmingCharacters(in: .whitespaces).nonEmpty ?? "Nowy sprzęt" }
        return detail?.name ?? "Sprzęt"
    }

    private var pageSubtitle: String {
        if isNew { return "Dodawanie sprzętu" }
        let parts: [String] = [detail?.brand ?? "", detail?.model ?? ""].filter { !$0.isEmpty }
        return parts.joined(separator: " ")
    }

    private var savingText: String { isNew ? "Tworzenie sprzętu…" : "Zapisywanie…" }
    private var requiresSerial: Bool { detail?.flags.requiresSerial ?? false }

    private var removeEquipmentMessage: String {
        let name: String = detail?.name ?? ""
        return "Czy na pewno chcesz usunąć sprzęt „\(name)”? Ta operacja jest nieodwracalna."
    }

    private var removeUnitsTitle: String {
        let count: Int = removingUnits.count
        return count > 1 ? "Usuń \(count) jednostek" : "Usuń jednostkę"
    }

    private var removingUnitsShown: Binding<Bool> {
        Binding(get: { !removingUnits.isEmpty }, set: { shown in if !shown { removingUnits = [] } })
    }

    private func prepare() async {
        guard let equipmentID else {
            // Nowy sprzęt: od razu formularz edycji; kategoria z listy magazynu, jeśli była wybrana.
            var start = EquipmentDraft()
            if let preset = store.newEquipmentCategoryID, store.category(preset) != nil { start.categoryId = preset }
            draft = start
            initialDraft = start
            return
        }
        if let d = detail { quantity = d.cableStockQuantity }
        await store.openDetail(equipmentID)
        if let d = detail { quantity = d.cableStockQuantity }
        // Po utworzeniu sprzętu karta może otworzyć konkretną zakładkę (np. skład — przyciski dodawania są przy jego sekcjach).
        if let intent = store.cardIntent {
            store.cardIntent = nil
            tab = intent.tab
        }
    }

    private func deleteEquipment() {
        let id = currentID
        Task {
            if let entry = store.entry(id) {
                _ = await store.delete(entry)
            } else {
                let body: [String: JSONValue] = ["id": .string(id), "kind": .string("item")]
                await store.run("Usuwanie…", "delete", body, success: "Sprzęt został usunięty")
                store.openedID = nil
            }
        }
    }

    private func deleteUnits(_ ids: [String]) {
        guard !ids.isEmpty else { return }
        let values: [JSONValue] = ids.map { JSONValue.string($0) }
        let body: [String: JSONValue] = ["ids": .array(values)]
        let success: String = ids.count > 1 ? "Usunięto \(ids.count) jednostek" : "Jednostka usunięta"
        let equipmentID = currentID
        Task {
            await store.run("Usuwanie jednostek…", "unitDelete", body, success: success, reload: equipmentID)
            selectedUnits.subtract(ids)
        }
    }

    // MARK: Pasek narzędzi
    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if isNew {
            ToolbarItem(placement: .navigation) {
                Button { leaveNew() } label: { Label("Magazyn", systemImage: "chevron.left") }.help("Wróć do listy sprzętu").disabled(saving)
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button("Anuluj") { leaveNew() }.disabled(saving)
                Button { Task { await create() } } label: { Label(saving ? "Tworzenie…" : "Utwórz sprzęt", systemImage: "checkmark") }
                    .labelStyle(.titleAndIcon).buttonStyle(.borderedProminent).keyboardShortcut("s").disabled(saving || !canEdit)
            }
        } else {
            existingToolbar
        }
    }

    private func leaveNew() {
        if dirty { discarding = true } else { store.creatingEquipment = false }
    }

    @ToolbarContentBuilder private var existingToolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Button { store.openedID = nil } label: { Label("Magazyn", systemImage: "chevron.left") }.help("Wróć do listy sprzętu")
        }
        // Edycja jest przy sekcjach karty (przycisk „Edytuj” w nagłówku sekcji) — na pasku zostaje menu.
        ToolbarItemGroup(placement: .primaryAction) {
            Menu {
                Button("Otwórz w CRM", systemImage: "safari") { state.openCRM("/crm/equipment/\(currentID)") }
                Button("Odśwież", systemImage: "arrow.clockwise") { Task { await store.loadDetail(currentID) } }
                if detail != nil && canEdit {
                    Divider()
                    Button("Usuń sprzęt", systemImage: "trash", role: .destructive) { removing = true }.disabled(saving)
                }
            } label: { Label("Więcej", systemImage: "ellipsis.circle") }
        }
    }

    private func save() async {
        guard !draft.name.trimmingCharacters(in: .whitespaces).isEmpty else { state.error = "Nazwa jest wymagana."; return }
        saving = true
        defer { saving = false }
        do {
            try await store.post("update", ["id": .string(currentID), "data": .object(draft.json)])
            await store.loadDetail(currentID)
            Task { await store.sync(force: true) }
            section = nil
            state.succeed("Zmiany zostały zapisane")
        } catch {
            state.error = store.failureText(error, "Błąd podczas zapisywania")
        }
    }

    /// Nowy sprzęt: wszystkie pola karty i stan początkowy jednym zapisem (`op=create`), potem zdjęcia i pliki — karta otwiera się
    /// na utworzonym sprzęcie (opcjonalnie od razu na wskazanej zakładce w trybie edycji, np. skład).
    private func create(then next: EquipmentCardTab? = nil) async {
        guard !draft.name.trimmingCharacters(in: .whitespaces).isEmpty, !draft.categoryId.isEmpty else {
            state.error = "Wypełnij wymagane pola: Nazwa i Kategoria"
            tab = .details
            return
        }
        guard let count = Int(initialQuantity.trimmingCharacters(in: .whitespaces).nonEmpty ?? "0"), (0...500).contains(count),
              let minimum = Int(minStock.trimmingCharacters(in: .whitespaces).nonEmpty ?? "0"), minimum >= 0 else {
            state.error = "Podaj poprawną liczbę jednostek (0–500) i minimalny stan."
            tab = .units
            return
        }
        saving = true
        var data = draft.json
        data["initialQuantity"] = .number(Double(count))
        data["minStockLevel"] = .number(Double(minimum))
        let reply: [String: JSONValue]
        do {
            reply = try await store.post("create", ["data": .object(data)])
        } catch {
            saving = false
            state.error = store.failureText(error, "Nie udało się dodać sprzętu.")
            return
        }
        saving = false
        guard let id = reply["id"]?.text.nonEmpty else { state.error = "Nie udało się dodać sprzętu."; return }
        if !pendingImages.isEmpty { await store.uploadEquipmentFiles(pendingImages, equipmentID: id, gallery: true) }
        if !pendingFiles.isEmpty { await store.uploadEquipmentFiles(pendingFiles, equipmentID: id, gallery: false) }
        await store.sync(force: true)
        let warnings = (reply["warnings"]?.array ?? []).map(\.text).filter { !$0.isEmpty }
        if warnings.isEmpty { state.succeed("Sprzęt dodany") } else { state.error = "Sprzęt dodany, ale: " + warnings.joined(separator: "\n") }
        store.cardIntent = next.map { EquipmentCardIntent(tab: $0, edit: true) }
        store.creatingEquipment = false
        store.openedID = id
    }

    private func uploadThumb(_ url: URL) async {
        guard let jpeg = ImageJPEG.from(url, maxSide: 1200) else { state.error = "Plik musi być obrazem"; return }
        await state.withPending("Przesyłanie zdjęcia...") {
            do {
                draft.thumbnailUrl = try await store.uploadImage(jpeg, folder: "equipment-thumbnails")
                state.succeed("Zdjęcie zostało przesłane")
            } catch { state.error = store.failureText(error, "Błąd podczas przesyłania zdjęcia") }
        }
    }

    // MARK: Nagłówek i zakładki
    private func header(_ d: EquipmentDetail) -> some View {
        HStack(spacing: 14) {
            WarehouseThumb(url: isEditing(.basic) ? draft.thumbnailUrl.nonEmpty : d.thumbnailUrl, size: 64)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(isNew ? (d.name.trimmingCharacters(in: .whitespaces).nonEmpty ?? "Nowy sprzęt") : d.name).font(.title2.weight(.light))
                    if !isNew {
                        Text(d.simpleStock ? "\(d.unitsCount) szt." : "\(d.availableUnits)/\(d.units.count)")
                            .font(.callout.weight(.medium).monospacedDigit()).padding(.horizontal, 8).padding(.vertical, 2)
                            .background(theme.accent.opacity(0.15), in: Capsule()).foregroundStyle(theme.accent)
                    }
                    if !d.active { Text("NIEAKTYWNY").font(.caption2.weight(.bold)).foregroundStyle(.secondary) }
                }
                let subtitle = [d.brand, d.model].filter { !$0.isEmpty }.joined(separator: " ")
                if !subtitle.isEmpty { Text(subtitle).foregroundStyle(.secondary) }
                let path = store.categoryPath(d.categoryId)
                if !path.isEmpty { Label(path, systemImage: "folder").font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
        }
    }

    private func tabs(_ d: EquipmentDetail) -> [EquipmentCardTab] {
        EquipmentCardTab.allCases.filter {
            !(d.cable != nil && $0 == .components) && !(isNew && ($0 == .history || $0 == .visual || $0 == .library))
                // „Biblioteka lampy” (u499) — urządzenia oświetleniowe (wpis „Wizualizacja” jako lampa) i karty z opisem lampy.
                && ($0 != .library || d.visual?.kind == "fixture" || d.fixture != nil)
        }
    }
    private func tabLabel(_ t: EquipmentCardTab, _ d: EquipmentDetail) -> String {
        switch t {
        case .components: return isNew ? t.label : "\(t.label) (\(d.counts.components))"
        case .units: return isNew ? t.label : "\(t.label) (\(d.unitsCount))"
        case .gallery: return "\(t.label) (\(d.counts.images))"
        case .files: return "\(t.label) (\(d.counts.files))"
        default: return t.label
        }
    }
    private func tabBar(_ d: EquipmentDetail) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 2) {
                ForEach(tabs(d)) { item in
                    Button { tab = item } label: {
                        Label(tabLabel(item, d), systemImage: item.symbol)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .foregroundStyle(tab == item ? theme.accent : Color.secondary)
                            .overlay(alignment: .bottom) { if tab == item { Rectangle().fill(theme.accent).frame(height: 2) } }
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder private func content(_ d: EquipmentDetail) -> some View {
        switch tab {
        case .details: detailsTab(d)
        case .technical: technicalTab(d)
        case .purchase: purchaseTab(d)
        case .units: if isNew { newUnitsTab(d) } else { unitsTab(d) }
        case .history: historyTab(d)
        case .components: if isNew { newComponentsTab } else { EquipmentComponentsTab(store: store, detail: d, canEdit: canEdit) }
        case .gallery: if isNew { PendingGalleryCard(urls: $pendingImages) } else { EquipmentGalleryTab(store: store, detail: d) }
        case .files: if isNew { PendingFilesCard(urls: $pendingFiles) } else { EquipmentFilesTab(store: store, detail: d) }
        case .visual: EquipmentVisualTab(store: store, detail: d, canEdit: canEdit)
        case .library: EquipmentFixtureLibraryTab(store: store, detail: d, canEdit: canEdit, openFiles: { tab = .files })
        }
    }

    // MARK: Pola
    @ViewBuilder private func row(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value.isEmpty ? "-" : value).textSelection(.enabled)
        }
    }
    private func input(_ label: String, _ text: Binding<String>, prompt: String? = nil, vertical: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            if vertical {
                TextField("", text: text, prompt: prompt.map { Text($0) }, axis: .vertical).lineLimit(3...8).textFieldStyle(.roundedBorder)
            } else {
                TextField("", text: text, prompt: prompt.map { Text($0) }).textFieldStyle(.roundedBorder)
            }
        }
    }
    private var grid: [GridItem] { [GridItem(.flexible(), spacing: 14, alignment: .topLeading), GridItem(.flexible(), spacing: 14, alignment: .topLeading)] }

    /// „Edytuj” / „Anuluj” / „Zapisz” w nagłówku sekcji zapisanego sprzętu (z uprawnieniem do edycji).
    @ViewBuilder private func editButtons(_ part: EquipmentEditSection, _ d: EquipmentDetail) -> some View {
        if !isNew && canEdit {
            SectionEditButtons(editing: section == part, blocked: section != nil && section != part, saving: saving,
                               edit: { draft = EquipmentDraft(d); section = part },
                               cancel: { section = nil; draft = EquipmentDraft(d) },
                               save: { Task { await save() } })
        }
    }

    // MARK: Podstawowe
    private func detailsTab(_ d: EquipmentDetail) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            WarehouseSectionCard(title: "Podstawowe informacje", actions: { editButtons(.basic, d) }) {
                if isEditing(.basic) {
                    LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                        input(isNew ? "Nazwa *" : "Nazwa", $draft.name)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(isNew ? "Kategoria *" : "Kategoria").font(.caption).foregroundStyle(.secondary)
                            Picker("Kategoria", selection: $draft.categoryId) {
                                Text("Brak").tag("")
                                ForEach(store.categoryTree) { c in Text(String(repeating: "   ", count: max(0, c.level - 1)) + c.name).tag(c.id) }
                            }.labelsHidden()
                        }
                        input("Marka", $draft.brand)
                        input("Model", $draft.model)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Lokalizacja magazynowa").font(.caption).foregroundStyle(.secondary)
                            Picker("Lokalizacja", selection: $draft.locationId) {
                                Text("Nieokreślona").tag("")
                                ForEach(store.locations) { Text($0.name).tag($0.id) }
                            }.labelsHidden()
                        }
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Miniaturka").font(.caption).foregroundStyle(.secondary)
                            HStack {
                                Button("Wybierz zdjęcie…", systemImage: "photo") { importingThumb = true }
                                if !draft.thumbnailUrl.isEmpty { Button("Usuń", role: .destructive) { draft.thumbnailUrl = "" } }
                            }
                        }
                    }
                    input("Opis", $draft.description, vertical: true)
                    input("Notatki", $draft.notes, vertical: true)
                } else {
                    LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                        row("Nazwa", d.name)
                        row("Kategoria", store.categoryPath(d.categoryId))
                        row("Marka", d.brand)
                        row("Model", d.model)
                        row("Lokalizacja magazynowa", store.locations.first { $0.id == d.locationId }?.name ?? "Nieokreślona")
                    }
                    row("Opis", d.description)
                    row("Notatki", d.notes)
                }
            }
            if d.preCheckAvailable {
                WarehouseSectionCard(title: "Sprawdzenie przed wydaniem", actions: { editButtons(.preCheck, d) }) {
                    if isEditing(.preCheck) {
                        Toggle("Tak — sprawdzić stan przed każdym wydaniem.", isOn: $draft.requiresPreCheck)
                        Text("Każdy event z tym sprzętem dostanie krok dla magazynu.").font(.caption).foregroundStyle(.secondary)
                        if draft.requiresPreCheck { input("Instrukcja sprawdzenia", $draft.preCheckInstructions, vertical: true) }
                    } else {
                        Text(d.requiresPreCheck ? "Tak — sprawdzić stan przed każdym wydaniem." : "Nie wymaga sprawdzenia przed wydaniem.")
                        if d.requiresPreCheck { Text(d.preCheckInstructions.isEmpty ? "Brak instrukcji sprawdzenia." : d.preCheckInstructions).foregroundStyle(.secondary) }
                    }
                }
            }
        }
    }

    // MARK: Parametry techniczne
    private func connectorName(_ id: String?) -> String { store.connectors.first { $0.id == id }?.name ?? "-" }
    private func connectorPicker(_ label: String, _ selection: Binding<String>, placeholder: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Picker(label, selection: selection) {
                Text(placeholder).tag("")
                ForEach(store.connectors.filter { $0.active != false || $0.id == selection.wrappedValue }) { Text($0.name).tag($0.id) }
            }.labelsHidden()
        }
    }
    private func technicalTab(_ d: EquipmentDetail) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            technicalCard(d)
            powerCard(d)
        }
    }

    private func technicalCard(_ d: EquipmentDetail) -> some View {
        let cable = d.cable != nil
        return WarehouseSectionCard(title: "Parametry techniczne", actions: { editButtons(.technical, d) }) {
            if isEditing(.technical) {
                LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                    if cable {
                        input("Długość (m)", $draft.cableLength)
                        connectorPicker("Wtyk wejściowy", Binding(get: { store.connectors.first { $0.name == draft.connectorIn }?.id ?? "" },
                                                                   set: { id in draft.connectorIn = store.connectors.first { $0.id == id }?.name ?? "" }), placeholder: "Wybierz wtyk")
                        connectorPicker("Wtyk wyjściowy", Binding(get: { store.connectors.first { $0.name == draft.connectorOut }?.id ?? "" },
                                                                   set: { id in draft.connectorOut = store.connectors.first { $0.id == id }?.name ?? "" }), placeholder: "Wybierz wtyk")
                    } else {
                        input("Waga (kg)", $draft.weight)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Wymiary (cm)").font(.caption).foregroundStyle(.secondary)
                            HStack {
                                TextField("", text: $draft.length, prompt: Text("Długość")).textFieldStyle(.roundedBorder)
                                TextField("", text: $draft.width, prompt: Text("Szerokość")).textFieldStyle(.roundedBorder)
                                TextField("", text: $draft.height, prompt: Text("Wysokość")).textFieldStyle(.roundedBorder)
                            }
                        }
                        input("Numer seryjny", $draft.serialNumber)
                        input("Kod kreskowy", $draft.barcode)
                        input("Instrukcja obsługi (URL)", $draft.manualUrl, prompt: "https://")
                    }
                }
            } else {
                LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                    if cable {
                        row("Długość (m)", d.cable?.lengthMeters.map { "\(WarehouseLabels.number($0)) m" } ?? "")
                        row("Wtyk wejściowy", d.cable?.connectorIn ?? "")
                        row("Wtyk wyjściowy", d.cable?.connectorOut ?? "")
                    } else {
                        row("Waga (kg)", d.weightKg.map { "\(WarehouseLabels.number($0)) kg" } ?? "")
                        row("Wymiary (cm)", d.dimensions.map { "\(WarehouseLabels.number($0.length).nonEmpty ?? "-") × \(WarehouseLabels.number($0.width).nonEmpty ?? "-") × \(WarehouseLabels.number($0.height).nonEmpty ?? "-") cm" } ?? "")
                        row("Numer seryjny", d.serialNumber)
                        row("Kod kreskowy", d.barcode)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Instrukcja obsługi").font(.caption).foregroundStyle(.secondary)
                            if let url = URL(string: d.manualUrl), !d.manualUrl.isEmpty { Link(destination: url) { Label("Otwórz instrukcję", systemImage: "doc.text") } }
                            else { Text("-") }
                        }
                    }
                }
            }
        }
    }

    private func powerCard(_ d: EquipmentDetail) -> some View {
        WarehouseSectionCard(title: "Specyfikacja prądowa", actions: { editButtons(.power, d) }) {
            if isEditing(.power) {
                LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                    input("Pobór mocy (W)", $draft.watts, prompt: "np. 750")
                    input("Prąd (A)", $draft.amps, prompt: "np. 3.2")
                    input("Napięcie (V)", $draft.volts, prompt: "230")
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Typ zasilania").font(.caption).foregroundStyle(.secondary)
                        Picker("Typ zasilania", selection: $draft.phase) { Text("1-fazowe").tag("single_phase"); Text("3-fazowe").tag("three_phase") }
                            .pickerStyle(.segmented).labelsHidden()
                    }
                    connectorPicker("Wejście zasilania", $draft.inputConnectorId, placeholder: "Wybierz wtyk wejściowy")
                    connectorPicker("Wyjście zasilania", $draft.outputConnectorId, placeholder: "Wybierz wtyk wyjściowy")
                }
                input("Uwagi do zasilania", $draft.powerNotes, vertical: true)
            } else {
                LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                    row("Pobór mocy (W)", d.power.watts.map { "\(WarehouseLabels.number($0)) W" } ?? "")
                    row("Prąd (A)", d.power.amps.map { "\(WarehouseLabels.number($0)) A" } ?? "")
                    row("Napięcie (V)", d.power.volts.map { "\(WarehouseLabels.number($0)) V" } ?? "")
                    row("Typ zasilania", d.power.phase == "three_phase" ? "3-fazowe" : "1-fazowe")
                    row("Wejście zasilania", d.power.inputConnectorId == nil ? "" : connectorName(d.power.inputConnectorId))
                    row("Wyjście zasilania", d.power.outputConnectorId == nil ? "" : connectorName(d.power.outputConnectorId))
                }
                row("Uwagi do zasilania", d.power.notes)
            }
        }
    }

    // MARK: Informacje zakupowe
    private func purchaseTab(_ d: EquipmentDetail) -> some View {
        let editingPurchase = isEditing(.purchase)
        let price = editingPurchase ? (Double(draft.purchasePrice.replacingOccurrences(of: ",", with: ".")) ?? nil) : d.purchasePrice
        let date = editingPurchase ? draft.purchaseDate.map(DayDates.string) ?? "" : d.purchaseDate
        let rate = editingPurchase ? Double(draft.depreciationRate.replacingOccurrences(of: ",", with: ".")) : d.depreciationRate
        let current = EquipmentDetail.depreciated(price: price, date: date, rate: rate)
        return VStack(alignment: .leading, spacing: 16) {
            WarehouseSectionCard(title: "Informacje zakupowe", actions: { editButtons(.purchase, d) }) {
                if editingPurchase {
                    LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                        OptionalDateField(title: "Data zakupu", date: $draft.purchaseDate)
                        OptionalDateField(title: "Gwarancja do", date: $draft.warrantyUntil)
                        input("Cena zakupu (zł)", $draft.purchasePrice)
                        input("Cena wynajmu za dzień (zł)", $draft.rentalPrice)
                        input("Stawka amortyzacji (% rocznie)", $draft.depreciationRate)
                    }
                } else {
                    LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                        row("Data zakupu", DayDates.display(d.purchaseDate))
                        row("Gwarancja do", DayDates.display(d.warrantyUntil))
                        row("Cena zakupu (zł)", d.purchasePrice.map { WarehouseLabels.money($0) } ?? "")
                        row("Cena wynajmu za dzień (zł)", d.rentalPricePerDay.map { WarehouseLabels.money($0) } ?? "")
                        row("Stawka amortyzacji", d.depreciationRate.map { "\(WarehouseLabels.number($0))%" } ?? "10% (domyślnie)")
                    }
                }
            }
            TeamCard(title: "Amortyzacja") {
                if let price, let current {
                    HStack(spacing: 24) {
                        row("Cena zakupu", WarehouseLabels.money(price))
                        row("Łączna amortyzacja", WarehouseLabels.money(price - current))
                        row("Wartość bieżąca", WarehouseLabels.money(current))
                    }
                } else {
                    Text("Podaj cenę i datę zakupu, aby wyliczyć wartość bieżącą.").foregroundStyle(.secondary)
                }
            }
            // Własność i dokumenty zakupu — tylko z dostępem do finansów firmy (inni nie widzą karty).
            if !isNew { EquipmentAssetsCard(equipmentID: currentID) }
        }
    }

    // MARK: Jednostki
    @ViewBuilder private func unitsTab(_ d: EquipmentDetail) -> some View {
        if d.simpleStock {
            TeamCard(title: "Ilość na stanie (szt.)") {
                if canEdit && !d.flags.readOnly {
                    HStack {
                        Stepper(value: $quantity, in: 0...100_000) { Text("\(quantity) szt.").font(.title3.monospacedDigit()) }
                        Spacer()
                        Button("Zapisz") {
                            Task { await store.run("Zapisywanie ilości…", "cableQuantity", ["equipmentId": .string(currentID), "quantity": .number(Double(quantity))], success: "Ilość zapisana", reload: currentID) }
                        }.buttonStyle(.borderedProminent).disabled(quantity == d.cableStockQuantity)
                    }
                } else {
                    Text("\(d.cableStockQuantity) szt.").font(.title3.monospacedDigit())
                }
            }
        } else {
            let editable = canEdit && !d.flags.readOnly && !d.flags.disableUnits
            TeamCard(title: "Zarządzanie jednostkami", action: addUnitAction(editable)) {
                HStack(spacing: 14) {
                    stat("Dostępne", d.units.filter { $0.status == "available" }.count, CrmTheme.rgb(0x4ade80))
                    stat("Uszkodzone", d.units.filter { $0.status == "damaged" }.count, CrmTheme.rgb(0xf87171))
                    stat("Serwis", d.units.filter { $0.status == "in_service" }.count, CrmTheme.rgb(0xfb923c))
                    stat("Wycofane", d.units.filter { $0.status == "retired" }.count, .secondary)
                    Spacer()
                    if editable && !selectedUnits.isEmpty {
                        Button("Duplikuj zaznaczone (\(selectedUnits.count))") {
                            let ids = Array(selectedUnits)
                            Task { await store.run("Duplikowanie…", "unitDuplicate", ["ids": .array(ids.map { .string($0) })], success: "Zduplikowano \(ids.count) jednostek", reload: currentID); selectedUnits = [] }
                        }
                        Button("Usuń zaznaczone (\(selectedUnits.count))", role: .destructive) { removingUnits = Array(selectedUnits) }
                    }
                }
                if d.units.isEmpty {
                    VStack(spacing: 6) {
                        Image(systemName: "shippingbox").font(.system(size: 32)).foregroundStyle(.tertiary)
                        Text("Brak jednostek").foregroundStyle(.secondary)
                        if editable { Button("Dodaj pierwszą jednostkę sprzętu") { unitEditor = UnitEditorRequest(unit: nil) } }
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 20)
                }
                ForEach(d.units) { unit in unitRow(unit, editable: editable, hideEvents: d.flags.hideEvents) }
            }
        }
    }

    /// „Dodaj jednostkę” w nagłówku sekcji jednostek (jak „Dodaj partię”).
    private func addUnitAction(_ editable: Bool) -> (String, () -> Void)? {
        guard editable else { return nil }
        return ("Dodaj jednostkę", { unitEditor = UnitEditorRequest(unit: nil) })
    }

    /// Nowy sprzęt: stan początkowy jak `/crm/equipment/new` — jednostki z numerami albo ilość bez numerów (kategoria z „simple_quantity”).
    private func newUnitsTab(_ d: EquipmentDetail) -> some View {
        TeamCard(title: "Stan początkowy") {
            LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                input(d.simpleStock ? "Ilość na stanie (szt.)" : "Liczba jednostek do utworzenia", $initialQuantity, prompt: "0")
                input("Minimalny stan magazynowy", $minStock, prompt: "0")
            }
            if d.simpleStock {
                Text("Kategoria liczy sprzęt bez numerów sztuk — zapiszemy samą ilość.").font(.caption).foregroundStyle(.secondary)
            } else {
                Text("Każda jednostka dostanie numer seryjny (np. ABCD1234-001), status „Dostępny”, lokalizację magazynową i datę zakupu z karty. Numery, statusy i notatki poszczególnych sztuk zmienisz potem w tej zakładce.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    /// Nowy sprzęt: skład (elementy z magazynu, wymagane / rekomendowane / opcjonalne) zapisuje się przy istniejącym sprzęcie.
    private var newComponentsTab: some View {
        TeamCard(title: "Skład zestawu") {
            Text("Elementy składu i powiązany sprzęt (wymagany, rekomendowany, opcjonalny) zapisują się przy sprzęcie. Utwórz sprzęt — karta otworzy się od razu na tej zakładce w trybie edycji.")
                .foregroundStyle(.secondary)
            Button { Task { await create(then: .components) } } label: { Label("Utwórz sprzęt i dodaj skład", systemImage: "square.stack.3d.up") }
                .buttonStyle(.borderedProminent).disabled(saving || !canEdit)
        }
    }

    private func stat(_ label: String, _ value: Int, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text("\(value)").font(.title3.weight(.semibold).monospacedDigit()).foregroundStyle(color)
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
    }

    private func unitRow(_ u: EquipmentUnit, editable: Bool, hideEvents: Bool) -> some View {
        let color = WarehouseLabels.unitStatusColor(u.status)
        return HStack(alignment: .top, spacing: 12) {
            if editable {
                Toggle("", isOn: Binding(get: { selectedUnits.contains(u.id) }, set: { on in if on { selectedUnits.insert(u.id) } else { selectedUnits.remove(u.id) } }))
                    .toggleStyle(.checkbox).labelsHidden()
            }
            WarehouseThumb(url: u.thumbnailUrl, size: 40)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(u.serial.isEmpty ? "Brak numeru seryjnego" : u.serial).fontWeight(.medium).foregroundStyle(u.serial.isEmpty ? Color.secondary : Color.primary)
                    Text(WarehouseLabels.unitStatus(u.status)).font(.caption.weight(.medium)).padding(.horizontal, 7).padding(.vertical, 2)
                        .background(color.opacity(0.18), in: Capsule()).foregroundStyle(color)
                }
                HStack(spacing: 14) {
                    Text("Lokalizacja: \(u.locationName.isEmpty ? "Brak lokalizacji" : u.locationName)")
                    if !u.purchaseDate.isEmpty { Text("Zakup: \(DayDates.display(u.purchaseDate))") }
                    if !u.lastServiceDate.isEmpty { Text("Ostatni serwis: \(DayDates.display(u.lastServiceDate))") }
                    if u.status == "damaged" && !u.repairDate.isEmpty { Text("Naprawa do: \(DayDates.display(u.repairDate))") }
                }
                .font(.caption).foregroundStyle(.secondary)
                if !u.notes.isEmpty { Text("Notatki: \(u.notes)").font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
            MoreMenu {
                if !hideEvents { Button("Historia zdarzeń", systemImage: "clock") { eventsFor = u } }
                if editable {
                    Button("Edytuj", systemImage: "pencil") { unitEditor = UnitEditorRequest(unit: u) }
                    Button("Duplikuj jednostkę", systemImage: "doc.on.doc") {
                        Task { await store.run("Duplikowanie…", "unitDuplicate", ["id": .string(u.id)], success: "Jednostka zduplikowana", reload: currentID) }
                    }
                    Divider()
                    Button("Usuń", systemImage: "trash", role: .destructive) { removingUnits = [u.id] }
                }
            }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
        }
        .padding(10)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    // MARK: Historia
    private func historyTab(_ d: EquipmentDetail) -> some View {
        TeamCard(title: "Historia zmian") {
            if d.history.isEmpty { Text("Brak historii zmian").foregroundStyle(.secondary) }
            ForEach(d.history) { h in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(WarehouseLabels.field(h.field)).fontWeight(.medium)
                        Spacer()
                        Text([h.author, h.at.flatMap(MeetingDates.parse).map { MeetingDates.format($0, "dd.MM.yyyy HH:mm") } ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(alignment: .leading, spacing: 1) { Text("Było:").font(.caption).foregroundStyle(.secondary); Text(h.oldValue.isEmpty ? "—" : h.oldValue).font(.callout).lineLimit(4) }
                        VStack(alignment: .leading, spacing: 1) { Text("Jest:").font(.caption).foregroundStyle(.secondary); Text(h.newValue.isEmpty ? "—" : h.newValue).font(.callout).lineLimit(4) }
                    }
                }
                .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            }
        }
    }
}
