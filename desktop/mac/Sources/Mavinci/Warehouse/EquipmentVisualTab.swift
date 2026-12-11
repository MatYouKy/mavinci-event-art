import SwiftUI

// MARK: Karta sprzętu → „Wizualizacja” — 1:1 z zakładką w CRM (`VisualTab.tsx`): wpis katalogu wizualizatora
// (`equipment_visual_profiles`, docs/wizualizator.md) — czym sprzęt jest w wizualizatorze sceny, które wymiary z karty to
// szerokość, głębokość i wysokość, typ z biblioteki Capture (oświetlenie) i model w MAPP 3D (głośniki). Dodawanie, edycja
// i usuwanie wpisu z uprawnieniem do magazynu (`op=visual`); zasady i wpis w historii zmian karty sprawdza serwer — tym samym
// modułem co CRM (`src/lib/CRM/equipment/visualProfile.ts`). Pod wpisem — model 3D (`EquipmentVisualModelSection`).

/// Opcja listy wyboru z podpowiedzią (etykiety jak w `visualProfile.ts`).
struct VisualOption: Hashable, Identifiable {
    let value: String
    let label: String
    var hint: String = ""
    var id: String { value }
    /// „Podwieszone — na kratownicy, głową w dół” (lista wyboru), sama etykieta bez podpowiedzi.
    var menuLabel: String { hint.isEmpty ? label : "\(label) — \(hint)" }
}

enum VisualLabels {
    static let kinds: [VisualOption] = [
        .init(value: "speaker", label: "Głośnik", hint: "Skrzynia w wizualizatorze i model w MAPP 3D (predykcja nagłośnienia)."),
        .init(value: "fixture", label: "Urządzenie oświetleniowe", hint: "Bryła w wizualizatorze i typ z biblioteki Capture (plik MVR)."),
        .init(value: "stage", label: "Podest sceniczny", hint: "Moduł sceny składanej z podestów."),
        .init(value: "stairs", label: "Schody", hint: "Schody na scenę."),
        .init(value: "led_wall", label: "Kabinet ekranu LED", hint: "Moduł ekranu składanego z kabinetów."),
        .init(value: "truss", label: "Segment kratownicy", hint: "Odcinek kratownicy."),
        .init(value: "lift", label: "Wieża / winda", hint: "Wieża lub winda pod kratownicę."),
        .init(value: "dj_booth", label: "Stanowisko DJ", hint: "Stół lub podest DJ."),
        .init(value: "prop", label: "Inny element", hint: "Prostopadłościan z wymiarów sprzętu (np. wytwornica mgły)."),
    ]
    /// Wymiary z karty sprzętu (Parametry techniczne).
    static let cardDimensions: [VisualOption] = [
        .init(value: "length", label: "Długość"), .init(value: "width", label: "Szerokość"), .init(value: "height", label: "Wysokość"),
    ]
    static let fixtureTypes: [VisualOption] = [
        .init(value: "moving_head", label: "Głowa ruchoma"), .init(value: "par", label: "Reflektor PAR"),
        .init(value: "retro", label: "Lampa retro", hint: "okrągłe komórki z odbłyśnikami i żarówkami, np. Portman"),
        .init(value: "bar", label: "Belka LED", hint: "listwa z sekcjami diod w rzędzie, np. do podświetlenia ściany"),
        .init(value: "gobo", label: "Projektor gobo", hint: "stały projektor z tarczą (wzór, logo) na pałąku, np. ADJ Ikon"),
    ]
    /// Układ komórek lampy retro (u414); pusty — z wymiarów.
    static let fixtureLayouts: [VisualOption] = [
        .init(value: "", label: "Z wymiarów", hint: "prawie kwadrat — w plastrze, wydłużona — w rzędzie"),
        .init(value: "hex", label: "W plastrze", hint: "rzędy przesunięte, np. Portman P1 (2 + 3 + 2)"),
        .init(value: "line", label: "W jednym rzędzie", hint: "np. Portman P2 — wzdłuż dłuższego boku"),
    ]
    /// Bryły z liczbą komórek / sekcji / diod (u414).
    static let cellTypes: Set<String> = ["par", "retro", "bar"]
    static func cellsTitle(_ type: String) -> String { type == "retro" ? "Liczba komórek" : type == "bar" ? "Liczba sekcji" : "Liczba diod" }

    /// Komórki i kąt świecenia jednym wierszem — jak `visualLightText` w CRM („7 komórek w plastrze, kąt 94°”).
    static func light(_ p: EquipmentVisualProfile) -> String {
        var parts: [String] = []
        if let n = p.fixtureCells {
            let words = p.fixtureType == "retro" ? ["komórka", "komórki", "komórek"] : p.fixtureType == "bar" ? ["sekcja", "sekcje", "sekcji"]
                : ["dioda", "diody", "diod"]
            let few = (2...4).contains(n % 10) && !(12...14).contains(n % 100)
            var layout = ""
            if p.fixtureType == "retro", let l = p.fixtureLayout { layout = l == "hex" ? " w plastrze" : " w jednym rzędzie" }
            parts.append("\(n) \(n == 1 ? words[0] : few ? words[1] : words[2])\(layout)")
        } else if p.fixtureType == "retro", let l = p.fixtureLayout {
            parts.append(l == "hex" ? "komórki w plastrze" : "komórki w jednym rzędzie")
        }
        if let beam = p.beamDeg { parts.append("kąt \(degrees(beam))°") }
        return parts.joined(separator: ", ")
    }
    static let fixtureMounts: [VisualOption] = [
        .init(value: "hanging", label: "Podwieszone", hint: "na kratownicy, głową w dół"),
        .init(value: "standing", label: "Stojące", hint: "na podłodze lub scenie"),
    ]
    static let speakerStacks: [VisualOption] = [
        .init(value: "ground", label: "Na podłodze", hint: "skrzynie jedna na drugiej"),
        .init(value: "stand", label: "Na statywie"),
        .init(value: "flown", label: "Podwieszony", hint: "skrzynie jedna pod drugą — w MAPP 3D jeszcze nie sprawdzone"),
    ]
    /// Model zastępczy w MAPP 3D dla głośników innych marek i nazwy sprawdzone w MAPP 3D 1.26.1 (podpowiedzi).
    static let defaultProxy = "ULTRA-X40 (110 x 50)"
    static let mappModels = ["LINA", "900-LFC"]
    static let mappGroundstacks = ["900-LFC front facing"]
    static let mappArrayFrames = ["MG-MINA forward"]

    static func degrees(_ value: Double) -> String { String(format: "%g", value).replacingOccurrences(of: ".", with: ",") }

    /// Pokrycie jednym wierszem — jak `visualCoverageText` w CRM.
    static func coverage(_ p: EquipmentVisualProfile) -> String {
        switch (p.coverageH, p.coverageV) {
        case let (h?, v?): return "\(degrees(h))° × \(degrees(v))°"
        case let (h?, nil): return "\(degrees(h))° poziomo"
        case let (nil, v?): return "\(degrees(v))° pionowo"
        default: return ""
        }
    }

    /// Rozdzielczość kabinetu ekranu LED jednym wierszem — jak `visualLedText` w CRM („192 × 192 px”).
    static func led(_ p: EquipmentVisualProfile) -> String {
        guard let w = p.ledPixelsW, let h = p.ledPixelsH else { return "" }
        return "\(w) × \(h) px"
    }

    static func label(_ options: [VisualOption], _ value: String?) -> String { options.first { $0.value == value }?.label ?? "" }
    static func kind(_ value: String) -> String { label(kinds, value) }
    static func dimension(_ value: String) -> String { label(cardDimensions, value) }

    /// Typ z biblioteki Capture jednym wierszem (jak `visualCaptureText`).
    static func capture(_ p: EquipmentVisualProfile) -> String {
        guard !p.captureName.isEmpty else { return "" }
        let name = "\(p.captureManufacturer) \(p.captureName)".trimmingCharacters(in: .whitespaces)
        let mode = p.captureMode.isEmpty ? nil : "tryb \(p.captureMode)"
        let channels = p.captureChannels.map { "\($0) kan. DMX" }
        return [name, mode, channels].compactMap { $0 }.joined(separator: ", ")
    }
    /// Model w MAPP 3D jednym wierszem (jak `visualMappText`).
    static func mapp(_ p: EquipmentVisualProfile) -> String {
        if !p.mappModel.isEmpty { return p.mappGroundstack.isEmpty ? p.mappModel : "\(p.mappModel) (Groundstacked: \(p.mappGroundstack))" }
        return p.mappProxy.isEmpty ? "" : "model zastępczy \(p.mappProxy)"
    }
}

/// Formularz wpisu (liczba kanałów jako tekst; głośnik: model Meyer Sound albo model zastępczy).
struct EquipmentVisualDraft: Equatable {
    var kind = "prop"
    var axisWidth = "width"
    var axisDepth = "length"
    var axisHeight = "height"
    var fixtureType = "moving_head"
    var fixtureMount = "hanging"
    var fixtureCells = ""
    var fixtureLayout = ""
    var beamDeg = ""
    var captureManufacturer = ""
    var captureName = ""
    var captureMode = ""
    var captureChannels = ""
    var meyerModel = false
    var mappModel = ""
    var mappProxy = VisualLabels.defaultProxy
    var mappGroundstack = ""
    var mappArrayFrame = ""
    var speakerStack = "ground"
    var coverageH = ""
    var coverageV = ""
    var ledPixelsW = ""
    var ledPixelsH = ""
    var notes = ""

    init() {}
    init(_ p: EquipmentVisualProfile) {
        kind = p.kind
        axisWidth = p.axes.width; axisDepth = p.axes.depth; axisHeight = p.axes.height
        fixtureType = p.fixtureType ?? "moving_head"; fixtureMount = p.fixtureMount ?? "hanging"
        fixtureCells = p.fixtureCells.map(String.init) ?? ""
        fixtureLayout = p.fixtureLayout ?? ""
        beamDeg = p.beamDeg.map { VisualLabels.degrees($0) } ?? ""
        captureManufacturer = p.captureManufacturer; captureName = p.captureName; captureMode = p.captureMode
        captureChannels = p.captureChannels.map(String.init) ?? ""
        meyerModel = !p.mappModel.isEmpty
        mappModel = p.mappModel; mappProxy = p.mappProxy.isEmpty && p.mappModel.isEmpty ? VisualLabels.defaultProxy : p.mappProxy
        mappGroundstack = p.mappGroundstack
        mappArrayFrame = p.mappArrayFrame ?? ""
        speakerStack = p.speakerStack ?? "ground"
        coverageH = p.coverageH.map { VisualLabels.degrees($0) } ?? ""
        coverageV = p.coverageV.map { VisualLabels.degrees($0) } ?? ""
        ledPixelsW = p.ledPixelsW.map(String.init) ?? ""
        ledPixelsH = p.ledPixelsH.map(String.init) ?? ""
        notes = p.notes
    }

    /// Profil dla `op=visual` — pola jak `EquipmentVisualProfile` w `visualProfile.ts`; pola innych rodzajów serwer czyści.
    var json: JSONValue {
        let channels = captureChannels.trimmingCharacters(in: .whitespaces)
        func angle(_ text: String) -> JSONValue {
            let clean = text.trimmingCharacters(in: .whitespaces)
            return clean.isEmpty ? .null : .string(clean)
        }
        return .object([
            "kind": .string(kind),
            "axes": .object(["width": .string(axisWidth), "depth": .string(axisDepth), "height": .string(axisHeight)]),
            "fixtureType": .string(fixtureType), "fixtureMount": .string(fixtureMount),
            "fixtureCells": angle(fixtureCells), "fixtureLayout": fixtureLayout.isEmpty ? .null : .string(fixtureLayout),
            "beamDeg": angle(beamDeg),
            "captureManufacturer": .string(captureManufacturer), "captureName": .string(captureName), "captureMode": .string(captureMode),
            "captureChannels": channels.isEmpty ? .null : .string(channels),
            "mappModel": .string(meyerModel ? mappModel : ""), "mappProxy": .string(meyerModel ? "" : mappProxy),
            "mappGroundstack": .string(meyerModel ? mappGroundstack : ""),
            "mappArrayFrame": .string(meyerModel ? mappArrayFrame : ""),
            "speakerStack": .string(speakerStack),
            "coverageH": angle(coverageH), "coverageV": angle(coverageV),
            "ledPixelsW": angle(ledPixelsW), "ledPixelsH": angle(ledPixelsH),
            "notes": .string(notes),
        ])
    }
}

@MainActor struct EquipmentVisualTab: View {
    @ObservedObject var store: WarehouseStore
    let detail: EquipmentDetail
    let canEdit: Bool
    @State private var draft: EquipmentVisualDraft?
    @State private var removing = false

    var body: some View {
        WarehouseSectionCard(title: "Wizualizacja", symbol: "cube.transparent", actions: { actions }) {
            if let binding = Binding($draft) {
                form(binding)
            } else if let visual = detail.visual {
                summary(visual)
                EquipmentVisualModelSection(store: store, detail: detail, canEdit: canEdit)
            } else {
                empty
            }
        }
        .onChange(of: detail.id) { _, _ in draft = nil }
        .confirmationDialog("Usuń z katalogu wizualizatora", isPresented: $removing, titleVisibility: .visible) {
            Button("Usuń z katalogu", role: .destructive) { Task { await remove() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text(detail.visualModel == nil ? "Sprzętu nie będzie można postawić w wizualizatorze, dopóki nie dodasz go ponownie."
                 : "Razem z wpisem zostanie usunięty model 3D. Sprzętu nie będzie można postawić w wizualizatorze, dopóki nie dodasz go ponownie.")
        }
    }

    // MARK: Przyciski w nagłówku

    @ViewBuilder private var actions: some View {
        if canEdit {
            if draft != nil {
                HStack(spacing: 8) {
                    Button("Anuluj") { draft = nil }.controlSize(.small).keyboardShortcut(.cancelAction)
                    Button { Task { await save() } } label: { Label("Zapisz", systemImage: "checkmark") }
                        .buttonStyle(.borderedProminent).controlSize(.small).keyboardShortcut("s")
                }
            } else if let visual = detail.visual {
                HStack(spacing: 8) {
                    Button(role: .destructive) { removing = true } label: { Label("Usuń z katalogu", systemImage: "trash") }.controlSize(.small)
                    Button { draft = EquipmentVisualDraft(visual) } label: { Label("Edytuj", systemImage: "pencil") }
                        .buttonStyle(.borderedProminent).controlSize(.small)
                }
            } else {
                Button { draft = EquipmentVisualDraft() } label: { Label("Dodaj do katalogu", systemImage: "plus") }
                    .buttonStyle(.borderedProminent).controlSize(.small)
            }
        }
    }

    private func save() async {
        guard let draft else { return }
        let body: [String: JSONValue] = ["id": .string(detail.id), "data": .object(["profile": draft.json])]
        let reply = await store.run("Zapisywanie…", "visual", body, success: "Zapisano w katalogu wizualizatora", reload: detail.id)
        if reply != nil { self.draft = nil }
    }

    private func remove() async {
        let body: [String: JSONValue] = ["id": .string(detail.id), "data": .object(["profile": .null])]
        await store.run("Usuwanie…", "visual", body, success: "Usunięto z katalogu wizualizatora", reload: detail.id)
    }

    // MARK: Podgląd

    private var empty: some View {
        VStack(spacing: 8) {
            Image(systemName: "cube.transparent").font(.largeTitle).foregroundStyle(.tertiary)
            Text("Ten sprzęt nie jest jeszcze w katalogu wizualizatora").foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 28)
    }

    private var grid: [GridItem] { [GridItem(.flexible(), spacing: 14, alignment: .topLeading), GridItem(.flexible(), spacing: 14, alignment: .topLeading)] }

    private func dimensionValue(_ axis: String) -> String {
        let dims = detail.dimensions
        let value: Double? = axis == "width" ? dims?.width : axis == "length" ? dims?.length : dims?.height
        guard let value, value > 0 else { return "brak na karcie" }
        return "\(WarehouseLabels.number(value)) cm"
    }

    private struct SummaryRow: Identifiable {
        let label: String
        let value: String
        var id: String { label }
    }

    private func summaryRows(_ v: EquipmentVisualProfile) -> [SummaryRow] {
        var rows = [SummaryRow(label: "Czym jest w wizualizatorze", value: VisualLabels.kind(v.kind))]
        for (label, axis) in [("Szerokość (w poprzek frontu)", v.axes.width), ("Głębokość (od frontu do tyłu)", v.axes.depth),
                              ("Wysokość (w pionie)", v.axes.height)] {
            rows.append(SummaryRow(label: label, value: "\(dimensionValue(axis)) — „\(VisualLabels.dimension(axis))” z karty"))
        }
        if v.kind == "fixture" {
            rows.append(SummaryRow(label: "Bryła", value: VisualLabels.label(VisualLabels.fixtureTypes, v.fixtureType)))
            rows.append(SummaryRow(label: "Domyślne mocowanie", value: VisualLabels.label(VisualLabels.fixtureMounts, v.fixtureMount)))
            rows.append(SummaryRow(label: "Komórki i kąt świecenia", value: VisualLabels.light(v).nonEmpty ?? "z bryły, kąt nieznany"))
            rows.append(SummaryRow(label: "Typ w bibliotece Capture",
                                   value: VisualLabels.capture(v).nonEmpty ?? "niewskazany — typ wskazuje się w Capture ręcznie"))
        }
        if v.kind == "speaker" {
            rows.append(SummaryRow(label: "Model w MAPP 3D", value: VisualLabels.mapp(v)))
            if !v.mappModel.isEmpty {
                let frame = v.mappArrayFrame ?? ""
                rows.append(SummaryRow(label: "Grona w MAPP 3D", value: frame.isEmpty ? "bez gron (skrzynie osobno albo Groundstacked)"
                                       : "rama \(frame) — skrzynie ustawione razem są jednym gronem"))
            }
            rows.append(SummaryRow(label: "Domyślne ustawienie", value: VisualLabels.label(VisualLabels.speakerStacks, v.speakerStack)))
            rows.append(SummaryRow(label: "Kąt pokrycia", value: VisualLabels.coverage(v).nonEmpty ?? "nieznany"))
        }
        if v.kind == "led_wall" {
            rows.append(SummaryRow(label: "Rozdzielczość kabinetu",
                                   value: VisualLabels.led(v).nonEmpty ?? "nieznana — potrzebna do skali materiału w „Makiecie ekranu”"))
        }
        if !v.notes.isEmpty { rows.append(SummaryRow(label: "Notatka", value: v.notes)) }
        return rows
    }

    private func summary(_ v: EquipmentVisualProfile) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                ForEach(summaryRows(v)) { row in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.label).font(.caption).foregroundStyle(.secondary)
                        Text(row.value.isEmpty ? "-" : row.value).textSelection(.enabled)
                    }
                }
            }
            let at = v.updatedAt.flatMap(MeetingDates.parse).map { MeetingDates.format($0, "dd.MM.yyyy HH:mm") } ?? ""
            let changed = [at, v.updatedBy].filter { !$0.isEmpty }.joined(separator: " · ")
            if !changed.isEmpty { Text("Ostatnia zmiana: \(changed)").font(.caption).foregroundStyle(.secondary) }
        }
    }

    // MARK: Formularz

    private func picker(_ title: String, _ selection: Binding<String>, _ options: [VisualOption]) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Picker(title, selection: selection) {
                ForEach(options) { Text($0.menuLabel).tag($0.value) }
            }
            .labelsHidden()
        }
    }

    private func field(_ title: String, _ text: Binding<String>, prompt: String? = nil, suggestions: [String] = []) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            HStack(spacing: 6) {
                TextField("", text: text, prompt: prompt.map { Text($0) }).textFieldStyle(.roundedBorder)
                if !suggestions.isEmpty {
                    Menu {
                        ForEach(suggestions, id: \.self) { value in Button(value) { text.wrappedValue = value } }
                    } label: { Image(systemName: "text.badge.plus") }
                        .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Nazwy sprawdzone w MAPP 3D 1.26.1")
                }
            }
        }
    }

    private var dimensionOptions: [VisualOption] {
        VisualLabels.cardDimensions.map { VisualOption(value: $0.value, label: $0.label, hint: dimensionValue($0.value)) }
    }

    private func form(_ d: Binding<EquipmentVisualDraft>) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                picker("Czym sprzęt jest w wizualizatorze", d.kind, VisualLabels.kinds.map { VisualOption(value: $0.value, label: $0.label) })
                Text(VisualLabels.kinds.first { $0.value == d.wrappedValue.kind }?.hint ?? "").font(.caption).foregroundStyle(.secondary)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("Wymiary w wizualizatorze — który wymiar z karty sprzętu").font(.callout)
                HStack(alignment: .top, spacing: 14) {
                    picker("Szerokość (w poprzek frontu)", d.axisWidth, dimensionOptions)
                    picker("Głębokość (od frontu do tyłu)", d.axisDepth, dimensionOptions)
                    picker("Wysokość (w pionie)", d.axisHeight, dimensionOptions)
                }
                Text("Każdy wymiar z karty może być użyty tylko raz (np. kabinet LED: głębokość = „Wysokość” z karty).")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if d.wrappedValue.kind == "fixture" { fixtureFields(d) }
            if d.wrappedValue.kind == "speaker" { speakerFields(d) }
            if d.wrappedValue.kind == "led_wall" {
                VStack(alignment: .leading, spacing: 3) {
                    LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
                        field("Rozdzielczość kabinetu w poziomie [px]", d.ledPixelsW, prompt: "np. 192")
                        field("Rozdzielczość kabinetu w pionie [px]", d.ledPixelsH, prompt: "np. 192")
                    }
                    Text("Z karty producenta — skala materiału w „Makiecie ekranu” wizualizacji.").font(.caption).foregroundStyle(.secondary)
                }
            }
            VStack(alignment: .leading, spacing: 3) {
                Text("Notatka").font(.caption).foregroundStyle(.secondary)
                TextField("", text: d.notes, axis: .vertical).lineLimit(2...6).textFieldStyle(.roundedBorder)
            }
        }
    }

    @ViewBuilder private func fixtureFields(_ d: Binding<EquipmentVisualDraft>) -> some View {
        LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
            picker("Bryła", d.fixtureType, VisualLabels.fixtureTypes)
            picker("Domyślne mocowanie", d.fixtureMount, VisualLabels.fixtureMounts)
            if VisualLabels.cellTypes.contains(d.wrappedValue.fixtureType) {
                field(VisualLabels.cellsTitle(d.wrappedValue.fixtureType), d.fixtureCells, prompt: "puste — z bryły (1–64)")
            }
            if d.wrappedValue.fixtureType == "retro" { picker("Układ komórek", d.fixtureLayout, VisualLabels.fixtureLayouts) }
            field("Kąt świecenia z karty producenta [°]", d.beamDeg, prompt: "puste — nieznany (2–120)")
            field("Producent w bibliotece Capture", d.captureManufacturer, prompt: "np. Light4Me")
            field("Nazwa w bibliotece Capture", d.captureName, prompt: "np. Focus 60 LED Spot")
            field("Tryb DMX", d.captureMode, prompt: "np. Standard")
            field("Liczba kanałów DMX", d.captureChannels, prompt: "1–512")
        }
        Text("Nazwy dokładnie jak w bibliotece Capture — po nich Capture rozpoznaje urządzenie w pliku MVR. Bez typu urządzenie trafia do pliku jako bryła, a typ wskazuje się w Capture ręcznie.")
            .font(.caption).foregroundStyle(.secondary)
        Text("Komórki / sekcje / diody — ile widać z przodu (z karty producenta), tyle rysuje wizualizacja. Kąt świecenia — domyślny kąt urządzenia w „Światłach” wizualizacji (w scenie można go zmienić).")
            .font(.caption).foregroundStyle(.secondary)
    }

    @ViewBuilder private func speakerFields(_ d: Binding<EquipmentVisualDraft>) -> some View {
        Picker("Model w MAPP 3D", selection: d.meyerModel) {
            Text("Model Meyer Sound").tag(true)
            Text("Inna marka — model zastępczy").tag(false)
        }
        .pickerStyle(.segmented).fixedSize()
        LazyVGrid(columns: grid, alignment: .leading, spacing: 12) {
            if d.wrappedValue.meyerModel {
                field("Model Meyer Sound", d.mappModel, prompt: "np. LINA", suggestions: VisualLabels.mappModels)
                field("Element nad podstawą (Groundstacked)", d.mappGroundstack, prompt: "puste — skrzynia po skrzyni",
                      suggestions: VisualLabels.mappGroundstacks)
                field("Rama do gron", d.mappArrayFrame, prompt: "puste — bez gron", suggestions: VisualLabels.mappArrayFrames)
            } else {
                field("Model zastępczy", d.mappProxy, suggestions: [VisualLabels.defaultProxy])
            }
            picker("Domyślne ustawienie", d.speakerStack, VisualLabels.speakerStacks)
            field("Kąt pokrycia poziomo [°]", d.coverageH, prompt: "z karty producenta, np. 90")
            field("Kąt pokrycia pionowo [°]", d.coverageV, prompt: "puste dla grona i subwoofera")
        }
        Text("Kąty z danych producenta — w edytorze wizualizacji pokazują krawędzie pokrycia głośnika.")
            .font(.caption).foregroundStyle(.secondary)
        if d.wrappedValue.meyerModel {
            Text("Wpisana rama — skrzynie ustawione razem są w MAPP 3D jednym gronem z ramą i kątami (w scenie można wybrać skrzynie osobno).")
                .font(.caption).foregroundStyle(.secondary)
        } else {
            Text("MAPP 3D ma tylko głośniki Meyer Sound — inne marki stoją w projekcie jako model zastępczy.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}
