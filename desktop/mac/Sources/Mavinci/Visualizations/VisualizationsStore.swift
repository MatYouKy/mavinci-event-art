import AppKit
import SwiftUI
import UniformTypeIdentifiers

// „Wizualizacje” na Macu — jak `VisualizationsWorkspace` / `VisualizationEditor` w CRM:
// lista, nowa wizualizacja (nazwa, lokalizacja → rzut i części sal albo sale i wymiary sali; z oferty — oferta przypięta),
// edytor sceny w 3D z zapisem przyciskiem „Zapisz” (⌘S, z wersją sceny — konflikt z zapisem z drugiego miejsca to pytanie,
// nie blokada edycji), pytanie o niezapisane zmiany przy wyjściu z wizualizacji i przy zamykaniu aplikacji, cofanie,
// przeliczenie w wizualizatorze (do kilku minut), „Wyślij do magazynu”, link dla klienta.
// Serwer: `/bridge/native/v1/visualizations` (`src/lib/native/visualizations.ts`), token pracownika — RLS jak w CRM.

enum VisualizationSaveState: Equatable { case saved, dirty, saving }

/// Arkusz z nazwą grupy w bibliotece: zapis zaznaczenia albo zmiana nazwy zapisanej grupy.
enum VisualizationBlockSheet: Identifiable {
    case save(String)
    case rename(SceneBlock)
    var id: String {
        switch self {
        case .save: return "save"
        case .rename(let block): return "rename-" + block.id
        }
    }
}

/// Kompozycje dekoracji (`op=decor`): kształty sprzętu, biblioteka kompozycji i prawa.
struct VisualizationDecorData: Equatable {
    var shapes: [DecorShape]
    var compositions: [DecorComposition]
    var canCreate: Bool
    var canManageShapes: Bool
}

/// Konfigurator kompozycji w edytorze: nowa kompozycja w punkcie albo zmiana kompozycji w scenie (`itemID`).
struct VisualizationComposerTarget: Identifiable {
    let id = UUID()
    var itemID: String?
    var at: CGPoint?
}

/// Wynik konfiguratora: ustawienia, nazwa i czy zapisać też w bibliotece.
struct VisualizationComposerResult {
    var config: DecorConfig
    var name: String
    var toLibrary: Bool
}

/// Lokalizacja w filtrze listy wizualizacji (u393).
struct VisualizationLocationOption: Identifiable, Equatable {
    let id: String
    let name: String
}

/// Wyjście z wizualizacji z niezapisanymi zmianami: dokąd (inna wizualizacja albo lista — `nil`).
struct VisualizationLeave: Identifiable, Equatable {
    let target: String?
    var id: String { target ?? "" }
}

/// Sala wybrana w „Zmień salę…”: rzut z częściami albo lokalizacja (opcjonalnie) i sala z wymiarów.
struct VisualizationVenueChoice {
    var planID: String?
    var parts: [String]
    var locationID: String?
    var room: SceneRoom?
}

/// „Rozstaw stoły…”: okrągłe albo prostokątne w siatce.
struct VisualizationTableSpec {
    enum Shape: String, CaseIterable, Identifiable { case round, rect; var id: String { rawValue } }
    var shape: Shape = .round
    var count = 10
    var perRow = 4
    var diameter = 1.8
    var seats = 10
    var length = 1.8
    var width = 0.8
    var seatsPerSide = 3
    var sides = 2
    var gap = 0.8
}

/// Nowa wizualizacja: z rzutem (`planID`, części) albo bez — lokalizacja (opcjonalnie) i sala z wymiarów.
struct VisualizationCreateRequest {
    var name: String
    var locationID: String?
    var planID: String?
    var parts: [String]
    var room: SceneRoom?
    var offerID: String?
}

/// Tryb edytora: „Sala” (kształt sali, obszary, słupy, okna, drzwi, źródła prądu) albo „Aranżacja” (reszta sceny).
enum VisualizationEditorMode: String, CaseIterable, Identifiable {
    case room, arrange
    var id: String { rawValue }
    var label: String { self == .room ? "Sala" : "Aranżacja" }
    var hint: String {
        self == .room
            ? "Kształt sali, obszary (dodaj, odejmij, część wspólna), słupy, okna, drzwi i źródła prądu. Reszta sceny jest wtedy zablokowana."
            : "Scena, sprzęt, stoły, dekoracje i grupy. Sala (kształt, obszary, słupy, okna, drzwi, źródła prądu) jest wtedy zablokowana."
    }
}

@MainActor final class VisualizationsStore: ObservableObject {
    weak var workspace: Workspace?
    @Published private(set) var list: [VisualizationListItem] = []
    @Published private(set) var canCreate = false
    @Published private(set) var loading = false
    @Published private(set) var unavailable = false
    @Published var query = ""
    /// Zakres listy (u393: „Moje / Publiczne / Wszystkie”) i filtr lokalizacji (`""` — wszystkie, `noLocation` — bez lokalizacji).
    @Published var scope: VisualizationScope = .mine
    @Published var locationFilter = ""
    /// Przypisanie i wizualizacje publiczne są w bazie (migracja 20261212240000) i id zalogowanego pracownika.
    @Published private(set) var ownersEnabled = false
    @Published private(set) var me: String?
    static let noLocation = "-"
    @Published var openedID: String?
    @Published private(set) var payload: VisualizationPayload?
    @Published private(set) var items: [SceneItem] = []
    /// Sala z wymiarów (bez rzutu obiektu) — zapisywana razem ze sceną.
    @Published private(set) var room: SceneRoom?
    /// Obszary sali z trybu „Sala” (dodane, odjęte, części wspólne) — na sali bez rzutu i na rzucie obiektu.
    @Published private(set) var shapes: [SceneRoomShape] = []
    /// Tryb edytora; nowa, pusta wizualizacja zaczyna w trybie „Sala”.
    @Published private(set) var editorMode: VisualizationEditorMode = .arrange
    /// Rysowanie obszaru w trybie „Sala”: rodzaj (`nil` — bez rysowania) i działanie.
    @Published var drawKind: SceneRoomShape.Kind?
    @Published var drawOp: SceneRoomShape.Op = .add
    /// Oś symetrii ustawiona ręcznie (brak — oś sceny) i przejście między stołami — zapisywane razem ze sceną.
    @Published private(set) var axisSetting: SceneAxis?
    /// Źródła prądu z lokalizacji (zapis w lokalizacji, poza sceną i cofaniem).
    @Published private(set) var power: VisualizationPower?
    @Published private(set) var clearanceSetting: Double?
    /// Linia odniesienia (u398): ściana, od której liczą się odległości elementów.
    @Published private(set) var referenceSetting: SceneReference?
    /// Podłoga sali (u399): deski, płytki, wykładzina, beton; `nil` — jasna.
    @Published private(set) var floorSetting: SceneFloor?
    /// Światła (u413): zapisane w scenie (`nil` — wyłączone, domyślne); bez prawa zmian — przełączane tylko w tym widoku.
    @Published private(set) var lightingSetting: SceneLighting?
    @Published private var viewLighting: SceneLighting?
    /// Grafiki na ekranach (u398): ścieżka `params["image"]` → podpisany adres i wczytany obraz (podgląd w scenie i w panelu).
    @Published private(set) var graphicURLs: [String: URL] = [:]
    @Published private(set) var graphicImages: [String: CGImage] = [:]
    /// Wideo na ekranach (u422): ścieżka `params["video"]` → podpisany adres (odtwarzanie strumieniem w scenie).
    @Published private(set) var videoURLs: [String: URL] = [:]
    /// „Makieta ekranu” (u496): element, dla którego jest otwarta, i akceptacja materiału i skali przez klienta (zapisana scena).
    @Published var screenSheet: String?
    @Published private(set) var screenApproval: VisualizationScreenApproval?
    @Published private(set) var catalog: [String: SceneCatalogItem] = [:]
    @Published private(set) var fullCatalog: [SceneCatalogItem] = []
    /// Podkładki pod talerz i kieliszki do szampana z magazynu (panel stołu, u402) — wczytywane przy pierwszym stole.
    @Published private(set) var tableWare: TableWare?
    private var tableWareAsked = false
    /// Karty magazynu do wieży z kratownicy (u430): odcinki Quadro 290 i podstawy; `nil` — jeszcze nie wczytane.
    @Published private(set) var towerParts: SceneTower.Parts?
    private var towerPartsTask: Task<Void, Never>?
    /// Karty stojaków pod telewizor z magazynu (u460): stojak (`ava1500`, `m1950e`) → karta; `nil` — jeszcze nie wczytane.
    @Published private(set) var tvStands: [String: SceneCatalogItem]?
    private var tvStandsTask: Task<Void, Never>?
    /// Karty statywu pod urządzeniem z magazynu (u529): `plate` (płyta Gravity WB) i sztyce (`sat3`, `sp`, `tls`); `nil` — jeszcze
    /// nie wczytane.
    @Published private(set) var standCards: [String: SceneCatalogItem]?
    private var standCardsTask: Task<Void, Never>?
    /// Karty atrakcji z magazynu (u477): stół według rodzaju, koło, lampa i czasza; `nil` — jeszcze nie wczytane.
    @Published private(set) var attractionCards: SceneAttractions.Cards?
    private var attractionCardsTask: Task<Void, Never>?
    /// Karty spadającej gwiazdy z magazynu (u558): `star`, `tail`, `base` albo `set` (cały dekor); `nil` — jeszcze nie wczytane.
    @Published private(set) var starCards: [String: SceneCatalogItem]?
    private var starCardsTask: Task<Void, Never>?
    /// Karty urządzeń na stole Gravity z magazynu (u560): `controller`, `mixer`, `turntable`; `nil` — jeszcze nie wczytane.
    @Published private(set) var gearCards: [String: SceneCatalogItem]?
    private var gearCardsTask: Task<Void, Never>?
    @Published private(set) var lines: PlanLinesFile?
    /// Zaznaczone elementy (kliknięcie — cała najwyższa grupa, ⌘ / ⇧ + kliknięcie — dodaj albo odejmij, dwuklik — sam element).
    @Published var selection: Set<String> = [] { didSet { if !selection.isEmpty && referenceSelected { referenceSelected = false } } }
    /// Linia odniesienia zaznaczona na widoku (u541): przeciąganie przesuwa ją równolegle, końce — obrót i długość; panel linii.
    @Published var referenceSelected = false
    /// Skrzynia stosu głośników wskazana w widoku (u437) — wiersz w „Skrzynie w stosie” panelu elementu.
    @Published var cabinetFocus: SpeakerCabinetFocus?
    private var cabinetClicks = 0
    /// Nazwy grup (`scene.groupNames`) — zapisywane razem ze sceną (poza cofaniem).
    @Published private(set) var groupNames: [String: String] = [:]
    /// Pytanie „Usunąć …?” (Delete / Backspace, menu, panel).
    @Published var pendingRemoval: [String]?
    /// Zablokowane elementy (u461), które przy `pendingRemoval` zostają na scenie — do treści pytania.
    var pendingRemovalKept = 0
    /// Biblioteka grup (`nil` — bez migracji albo bez dostępu: sekcji nie ma) i prawo zapisu nowych grup.
    @Published private(set) var blocks: [SceneBlock]?
    @Published private(set) var canSaveBlocks = false
    @Published var blockSheet: VisualizationBlockSheet?
    @Published var pendingBlockRemoval: SceneBlock?
    /// Kompozycje dekoracji (`nil` — bez migracji albo bez dostępu: sekcji „Kompozycje” nie ma) i konfigurator w edytorze.
    @Published private(set) var decor: VisualizationDecorData?
    @Published var composer: VisualizationComposerTarget?
    /// Scena zapisana na serwerze (punkt odniesienia „niezapisanych zmian”); `nil` — nic nie jest otwarte.
    @Published private(set) var savedDoc: VisualizationSceneDoc?
    @Published private(set) var saving = false
    /// Widoki zawsze aktualne (u395): wizualizacja przeliczana w tle (`nil` — nic), kolejna w kolejce, zaplanowany start.
    @Published private(set) var refreshingID: String?
    /// Ostatnie przeliczenie wizualizacji się nie udało (id → powód z wizualizatora) — widoki, pliki i link są ze starszego
    /// przeliczenia (u405; wcześniej nagłówek pokazywał wtedy „odświeżam w tle” bez końca).
    @Published private(set) var buildFailures: [String: String] = [:]
    private var refreshQueued: String?
    private var refreshTask: Task<Void, Never>?
    /// Pytanie „Zapisać zmiany?” przed wyjściem z wizualizacji.
    @Published var leave: VisualizationLeave?
    /// Zapis odrzucony — ktoś w międzyczasie zapisał tę wizualizację (pytanie: moja wersja albo zapisana).
    @Published var conflictOpen = false
    @Published var creating = false
    /// Trwa tworzenie wizualizacji — kolejne „Utwórz” nic nie robi (arkusz pokazuje postęp).
    @Published private(set) var creatingNow = false
    private var revision = 0
    /// Stan do cofania: elementy, sala bez rzutu (narożniki, łuki), obszary sali i nazwy grup.
    private struct Snapshot {
        var items: [SceneItem]
        var room: SceneRoom?
        var shapes: [SceneRoomShape]
        var groupNames: [String: String]
    }
    private var undoStack: [Snapshot] = []
    private var redoStack: [Snapshot] = []
    /// Stan przed przeciąganiem elementów / narożnika albo kształtu sali (jeden krok cofania na całe przeciągnięcie).
    private var dragBase: Snapshot?
    private var roomBase: Snapshot?
    /// Cofanie okna edytora (Edycja → Cofnij / Ponów, ⌘Z / ⇧⌘Z): każdy krok sceny to krok w menedżerze okna, który
    /// wywołuje `stepBack` / `stepForward` (`VisualizationEditorView` przekazuje `@Environment(\.undoManager)`).
    weak var undoManager: UndoManager?
    /// Ściany sali z obszarami — liczone raz na zmianę sali, obszarów albo części rzutu (przyciąganie, przejścia).
    private var wallCache: (key: WallKey, walls: [Double])?
    private struct WallKey: Equatable {
        let room: SceneRoom?
        let shapes: [SceneRoomShape]
        let parts: [String]
        let lines: Int
    }

    var api: NativeAPI? { workspace?.nativeAPI() }
    var canUndo: Bool { !undoStack.isEmpty }
    var canRedo: Bool { !redoStack.isEmpty }
    var canEdit: Bool { (payload?.visualization.canEdit ?? false) && (workspace?.canWrite ?? false) }
    /// Jeden zaznaczony element (panel elementu); przypisanie zaznacza tylko ten element.
    var selectedID: String? {
        get { selection.count == 1 ? selection.first : nil }
        set { selection = newValue.map { [$0] } ?? [] }
    }
    /// Scena w edytorze w postaci do zapisu (sala z wymiarów tylko bez rzutu obiektu, nazwy tylko istniejących grup).
    var currentDoc: VisualizationSceneDoc {
        let names = SceneGroups.usedNames(items, groupNames)
        return VisualizationSceneDoc(items: items, room: payload?.plan == nil ? room : nil, axis: axisSetting, clearance: clearanceSetting,
                                     reference: referenceSetting, floor: floorSetting, groupNames: names.isEmpty ? nil : names,
                                     shapes: shapes.isEmpty ? nil : shapes, lighting: lightingSetting)
    }
    /// Zmiany w scenie od ostatniego zapisu (cofnięcie do zapisanego stanu — bez zmian).
    var hasChanges: Bool {
        guard openedID != nil, let savedDoc else { return false }
        return currentDoc != savedDoc
    }
    var saveState: VisualizationSaveState {
        if saving { return .saving }
        return hasChanges ? .dirty : .saved
    }
    var stage: SceneItem? { items.first { $0.kind == .stage } }
    /// Wizualizacje w wybranej lokalizacji (filtr), przed zakresem i wyszukiwaniem.
    var inLocation: [VisualizationListItem] {
        guard !locationFilter.isEmpty else { return list }
        return list.filter { locationFilter == Self.noLocation ? $0.locationId == nil : $0.locationId == locationFilter }
    }
    /// Lokalizacje z listy (filtr, alfabetycznie).
    var locationOptions: [VisualizationLocationOption] {
        var seen: [String: String] = [:]
        for item in list { if let id = item.locationId { seen[id] = item.locationName ?? "Lokalizacja" } }
        return seen.map { VisualizationLocationOption(id: $0.key, name: $0.value) }
            .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
    }
    var hasListWithoutLocation: Bool { list.contains { $0.locationId == nil } }
    /// Liczba wizualizacji w zakresie (w wybranej lokalizacji).
    func scopeCount(_ scope: VisualizationScope) -> Int { inLocation.filter { !ownersEnabled || scope.contains($0) }.count }
    var filtered: [VisualizationListItem] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return inLocation.filter { item in
            guard !ownersEnabled || scope.contains(item) else { return false }
            guard !q.isEmpty else { return true }
            let words: [String?] = [item.name, item.locationName, item.offer?.label, item.event?.label, item.owner, item.author]
            return words.compactMap { $0 }.joined(separator: " ").lowercased().contains(q)
        }
    }

    func reset() {
        refreshTask?.cancel(); refreshTask = nil; refreshQueued = nil; refreshingID = nil; buildFailures = [:]
        scope = .mine; locationFilter = ""; ownersEnabled = false; me = nil
        list = []; payload = nil; items = []; room = nil; shapes = []; catalog = [:]; fullCatalog = []; lines = nil; openedID = nil; selection = []
        groupNames = [:]; pendingRemoval = nil; blocks = nil; canSaveBlocks = false; blockSheet = nil; pendingBlockRemoval = nil
        decor = nil; composer = nil; graphicURLs = [:]; graphicImages = [:]; videoURLs = [:]; screenSheet = nil; screenApproval = nil
        clearHistory(); savedDoc = nil; leave = nil; conflictOpen = false
    }

    func failureText(_ error: Error, _ fallback: String) -> String {
        if let failure = error as? NativeFailure { return failure.message }
        if error is URLError { return "Brak połączenia z serwerem CRM. Spróbuj ponownie." }
        return fallback
    }

    private func get(_ query: [String: String]) async throws -> Data {
        guard let api else { throw AppError.configuration }
        var components = URLComponents()
        components.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        return try await api.get("/visualizations?" + (components.percentEncodedQuery ?? ""))
    }

    private func post(_ op: String, _ body: [String: JSONValue], timeout: TimeInterval? = nil) async throws -> [String: JSONValue] {
        guard let api else { throw AppError.configuration }
        var payload = body
        payload["op"] = .string(op)
        let data = try await api.post("/visualizations", payload, timeout: timeout)
        return (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
    }

    // MARK: Lista

    func load() async {
        loading = true
        defer { loading = false }
        do {
            struct Reply: Decodable { let visualizations: [VisualizationListItem]; let canCreate: Bool; let owners: Bool?; let me: String? }
            let reply = try JSONDecoder().decode(Reply.self, from: try await get(["op": "list"]))
            list = reply.visualizations
            canCreate = reply.canCreate
            ownersEnabled = reply.owners ?? false
            me = reply.me
            // Filtr lokalizacji, której już nie ma na liście — wszystkie lokalizacje.
            if !locationFilter.isEmpty, locationFilter != Self.noLocation, !list.contains(where: { $0.locationId == locationFilter }) {
                locationFilter = ""
            }
            unavailable = false
        } catch let failure as NativeFailure where failure.status == 503 {
            unavailable = true
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać wizualizacji.")
        }
    }

    /// Otwiera wizualizację (`nil` — lista). Otwarta wizualizacja z niezapisanymi zmianami — najpierw pytanie (`leave`);
    /// ta sama wizualizacja zostaje bez zmian (odświeżenie — `loadDetail`).
    func open(_ id: String?) async {
        if let id, id == openedID, payload != nil { return }
        if hasChanges {
            leave = VisualizationLeave(target: id)
            return
        }
        await openNow(id)
    }

    /// Odpowiedź na pytanie o niezapisane zmiany: zapis (dalej tylko, gdy się udał) albo porzucenie zmian, potem otwarcie.
    func resolveLeave(_ request: VisualizationLeave, save shouldSave: Bool) async {
        leave = nil
        if shouldSave, !(await save()) { return }
        await openNow(request.target)
    }

    private func openNow(_ id: String?) async {
        refreshTask?.cancel()
        refreshTask = nil
        openedID = id
        selection = []
        groupNames = [:]
        pendingRemoval = nil
        payload = nil
        screenSheet = nil
        screenApproval = nil
        items = []
        room = nil
        shapes = []
        lines = nil
        axisSetting = nil
        clearanceSetting = nil
        referenceSetting = nil
        referenceSelected = false
        floorSetting = nil
        lightingSetting = nil
        viewLighting = nil
        graphicURLs = [:]
        graphicImages = [:]
        videoURLs = [:]
        savedDoc = nil
        clearHistory()
        guard let id else { await load(); return }
        await loadDetail(id, keepItems: false)
        editorMode = items.isEmpty ? .room : .arrange
        // Widoki starsze niż zapisana scena (zapis gdzie indziej, dawne przeliczenie) — przeliczenie w tle.
        if openedID == id, payload?.visualization.upToDate == false { scheduleRefresh() }
        drawKind = nil
        if fullCatalog.isEmpty { await loadCatalog() }
        await loadBlocks()
        await loadDecor()
    }

    /// Szczegóły z serwera; `keepItems` — scena w edytorze zostaje (odświeżenie, zmiana nazwy, powiązania). Bez niezapisanych
    /// zmian odświeżenie bierze scenę zapisaną w międzyczasie gdzie indziej; z nimi zostaje wersja, od której zaczęła się edycja
    /// (zapis na niej pokaże konflikt zamiast po cichu zastąpić cudze zmiany).
    func loadDetail(_ id: String, keepItems: Bool) async {
        do {
            let data = try await get(["op": "get", "id": id])
            let detail = try JSONDecoder().decode(VisualizationPayload.self, from: data)
            guard openedID == id else { return }
            let replace = !keepItems || (!hasChanges && detail.visualization.revision != revision)
            payload = detail
            screenApproval = detail.visualization.screenApproval
            power = detail.power
            catalog.merge(detail.catalog) { _, new in new }
            if replace {
                revision = detail.visualization.revision
                items = detail.visualization.scene.items
                // Telewizory powielające ekran główny (u467): bez prawa zmian — obraz jak na nim teraz, tylko w widoku.
                if !canEdit { items = SceneGraphics.syncMirrors(items) }
                // Bez rzutu i bez zapisanej sali (starsze wizualizacje) — sala domyślna do poprawienia.
                room = detail.visualization.scene.room ?? (detail.plan == nil ? SceneRoom.standard : nil)
                axisSetting = detail.visualization.scene.axis
                clearanceSetting = detail.visualization.scene.clearance
                referenceSetting = detail.visualization.scene.reference
                floorSetting = detail.visualization.scene.floor
                lightingSetting = detail.visualization.scene.lighting
                viewLighting = nil
                groupNames = detail.visualization.scene.groupNames ?? [:]
                shapes = detail.visualization.scene.shapes ?? []
                clearHistory()
                let present = Set(items.map(\.id))
                selection = selection.filter { present.contains($0) }
                savedDoc = currentDoc
                // Subwoofer na statywie (albo podwieszony bez olinowania) ze starszej sceny (u440): na podłogę — zmiana do zapisania.
                if canEdit {
                    let fixed = SceneSubwoofer.fix(items) { item in item.equipmentId.flatMap { self.catalog[$0]?.catalog } }
                    if !fixed.names.isEmpty {
                        items = fixed.items
                        let names = fixed.names.joined(separator: ", ")
                        workspace?.snack = Snack(kind: .info, text: "Subwoofer nie stoi na statywie: \(names) — przestawione na podłogę. Zapisz wizualizację.")
                    }
                    // Telewizory powielające ekran główny (u467) — obraz jak na nim teraz (np. po zmianie w starszej wersji): do zapisania.
                    let synced = SceneGraphics.syncMirrors(items)
                    if synced != items { items = synced }
                }
            }
            for (path, address) in detail.visualization.graphics ?? [:] {
                if let url = URL(string: address) { graphicURLs[path] = url }
            }
            for (path, address) in detail.visualization.videos ?? [:] {
                if let url = URL(string: address) { videoURLs[path] = url }
            }
            if let address = detail.plan?.lines, let url = URL(string: address) {
                let (bytes, _) = try await URLSession.shared.data(from: url)
                lines = try? JSONDecoder().decode(PlanLinesFile.self, from: bytes)
            } else {
                lines = nil
            }
        } catch {
            workspace?.error = failureText(error, "Nie udało się wczytać wizualizacji.")
        }
        await loadGraphicImages()
    }

    // MARK: Grafika na ekranach (u398)

    /// Obrazy grafik ze sceny, których jeszcze nie ma (podpisane adresy z `get`) — podgląd na frontach w scenie.
    private func loadGraphicImages() async {
        let id = openedID
        for (path, url) in graphicURLs where graphicImages[path] == nil {
            guard let loaded = try? await URLSession.shared.data(from: url), openedID == id else { continue }
            if let image = SceneGraphicFile.image(loaded.0) { graphicImages[path] = image }
        }
    }

    /// Grafika z pliku na front elementu (ekran LED, telewizor, ścianka): przygotowanie (PNG do 1920 px), zapis na serwerze,
    /// `params["image"]` — do zapisania razem ze sceną.
    func placeGraphic(_ itemID: String, url: URL) async {
        guard let workspace, canEdit, let id = openedID, let target = items.first(where: { $0.id == itemID }) else { return }
        // Plik wideo (przeciągnięty z Findera albo wybrany) — wideo na ekranie (u422).
        if SceneVideoFile.isVideo(url) {
            await placeVideo(itemID, url: url)
            return
        }
        guard SceneGraphics.canHave(target) else {
            workspace.snack = Snack(kind: .info, text: "Grafikę można dać na ekran LED, inny sprzęt (np. telewizor), ściankę albo plakat.")
            return
        }
        guard let path = await uploadGraphic(url, longEdge: uploadLongEdge([itemID])), openedID == id else { return }
        // Nowa grafika zastępuje wideo na ekranie (i wspólny obraz ekranów — u461).
        update(itemID) {
            SceneGraphics.clear(&$0)
            $0.params["image"] = .text(path)
        }
        workspace.succeed("Grafika na „\(target.name)” — zapisz wizualizację")
    }

    /// Grafika z pliku przygotowana (PNG do `longEdge` px — 1920, a od u496 na ekran LED do rozdzielczości ekranu, najwyżej 3840)
    /// i zapisana na serwerze — ścieżka w magazynie wizualizacji; `nil` — błąd (komunikat w pasku).
    private func uploadGraphic(_ url: URL, longEdge: Int = SceneGraphics.maxPixels) async -> String? {
        guard let workspace, let id = openedID else { return nil }
        let started = Date()
        var attempts = 0
        var size = 0
        do {
            let reply = try await workspace.withPending("Wgrywanie grafiki…") { () async throws -> [String: JSONValue] in
                workspace.pendingDetail = "Przygotowanie obrazu (najdłuższy bok do \(longEdge) px)…"
                // PNG większy niż 12 MB (np. zdjęcie 3840 px na ekran LED) — mniejszy o 20%, aż się zmieści.
                let prepared = await Task.detached(priority: .userInitiated, operation: { () -> Data? in
                    var side = longEdge
                    var png = SceneGraphicFile.preparedPNG(url, maxPixels: side)
                    var attempt = 0
                    while let data = png, data.count > SceneGraphics.maxBytes, attempt < 6 {
                        side = max(64, Int(Double(side) * 0.8))
                        png = SceneGraphicFile.preparedPNG(url, maxPixels: side)
                        attempt += 1
                    }
                    return png
                }).value
                guard let png = prepared else {
                    throw NativeFailure(status: 415, message: "„\(url.lastPathComponent)” nie jest obrazem.", fieldErrors: [:])
                }
                guard png.count <= SceneGraphics.maxBytes else {
                    throw NativeFailure(status: 413, message: "Grafika jest za duża (najwyżej 12 MB po przygotowaniu).", fieldErrors: [:])
                }
                size = png.count
                let reply = try await self.retrying("grafika", ["id": id, "bajty": png.count], attempts: &attempts) { attempt in
                    try await self.postGraphic(id, png: png, attempt: attempt, tracked: true)
                }
                if let path = reply["path"]?.text.nonEmpty, let image = SceneGraphicFile.image(png) { self.graphicImages[path] = image }
                return reply
            }
            VisualizationLog.write("grafika", ["id": id, "bajty": size, "proby": attempts, "sekundy": Self.seconds(since: started)])
            guard openedID == id, let path = reply["path"]?.text.nonEmpty else { return nil }
            if let address = reply["url"]?.text.nonEmpty, let link = URL(string: address) { graphicURLs[path] = link }
            return path
        } catch {
            VisualizationLog.write("grafika-blad", [
                "id": id, "bajty": size, "proby": attempts, "sekundy": Self.seconds(since: started), "blad": Self.reason(error),
                "status": (error as? NativeFailure)?.status ?? (error as? URLError)?.code.rawValue ?? 0,
            ])
            if attempts == 0 { workspace.error = failureText(error, "Nie udało się wgrać grafiki.") }
            else { showFailure(transferFailureText(error, "Nie udało się wgrać grafiki", attempts: attempts, bytes: size, since: started)) }
            return nil
        }
    }

    /// Próbka podłogi ze zdjęcia (u407): zapis PNG na serwerze (jak grafiki ekranów, `op=graphic`) — ścieżka do `floor.image`
    /// albo `params["floor_image"]`; `nil` — błąd (komunikat w pasku).
    func uploadFloorSample(_ png: Data) async -> String? {
        guard let workspace, canEdit, let id = openedID else { return nil }
        do {
            let reply = try await workspace.withPending("Wgrywanie próbki podłogi…") { () async throws -> [String: JSONValue] in
                try await self.postGraphic(id, png: png)
            }
            guard openedID == id, let path = reply["path"]?.text.nonEmpty else { return nil }
            if let image = SceneGraphicFile.image(png) { graphicImages[path] = image }
            if let address = reply["url"]?.text.nonEmpty, let link = URL(string: address) { graphicURLs[path] = link }
            workspace.succeed("Próbka podłogi gotowa — zapisz wizualizację")
            return path
        } catch {
            workspace.error = failureText(error, "Nie udało się wgrać próbki podłogi.")
            return nil
        }
    }

    func removeGraphic(_ itemID: String) {
        guard canEdit else { return }
        update(itemID) { SceneGraphics.clear(&$0) }
    }

    // MARK: Wideo i jasność ekranów (u422)

    /// Wideo na ekran LED albo telewizor (jak `placeVideo` w CRM): klatka jako grafika ekranu, plik prosto do magazynu
    /// podpisanym adresem (`op=video_upload`), sprawdzenie na serwerze (`op=video_done`), `params["video"]` i `params["image"]`.
    func placeVideo(_ itemID: String, url: URL) async {
        guard let workspace, canEdit, let id = openedID, let target = items.first(where: { $0.id == itemID }) else { return }
        guard SceneGraphics.videoKinds.contains(target.kind) else {
            workspace.snack = Snack(kind: .info, text: "Wideo można dać na ekran LED albo inny sprzęt z ekranem (telewizor, monitor).")
            return
        }
        guard let result = await uploadVideo(url, longEdge: uploadLongEdge([itemID])), openedID == id else { return }
        update(itemID) {
            SceneGraphics.clear(&$0)
            $0.params["image"] = .text(result.poster)
            $0.params["video"] = .text(result.video)
        }
        workspace.succeed("Wideo na „\(target.name)” — zapisz wizualizację")
    }

    /// Wideo do magazynu wizualizacji (plik podpisanym adresem, sprawdzenie na serwerze) i jego klatka jako grafika — ścieżki
    /// wideo i klatki; `nil` — błąd (komunikat w pasku). Od u494 film większy niż 60 MB, ponad `longEdge` px albo w innym formacie
    /// niż MP4 z H.264 (MOV, ProRes, HEVC, 4K — np. 500 MB z kamery) jest najpierw kompresowany na Macu do MP4 `longEdge` px
    /// (`SceneVideoFile.compress`, postęp w oknie); do magazynu idzie plik do 200 MB. `longEdge` — 1920, a od u496 na ekran LED
    /// z rozdzielczością kabinetu — rozdzielczość ekranu (do 3840 px; klatka tak samo).
    private func uploadVideo(_ url: URL, longEdge: Int = SceneGraphics.maxPixels) async -> (video: String, poster: String)? {
        guard let workspace, let id = openedID else { return nil }
        guard let size = SceneVideoFile.size(url), size > 0 else {
            workspace.error = "Nie udało się odczytać pliku „\(url.lastPathComponent)”."
            return nil
        }
        do {
            let result = try await workspace.withPending("Przygotowuję wideo…") { () async throws -> (video: String, poster: String, posterImage: CGImage, link: URL?, posterLink: URL?) in
                let frame = try await SceneVideoFile.poster(url, maxPixels: longEdge)
                guard let png = SceneGraphicFile.png(frame) else {
                    throw NativeFailure(status: 415, message: "Nie udało się przygotować klatki wideo.", fieldErrors: [:])
                }
                // Kompresja (u494): MP4 z H.264 do 1920 px i do 60 MB idzie bez zmian; inny — plik tymczasowy, usuwany po wysłaniu.
                var compressed: URL?
                defer { if let compressed { try? FileManager.default.removeItem(at: compressed) } }
                if !(await SceneVideoFile.ready(url, size: size, longEdge: longEdge)) {
                    workspace.pending = "Kompresuję wideo…"
                    compressed = try await SceneVideoFile.compress(url, longEdge: longEdge) { percent in
                        Task { @MainActor in
                            // Spóźnione zgłoszenie postępu nie nadpisuje „Wgrywanie wideo…” ani zamkniętego okna postępu.
                            guard workspace.pending?.hasPrefix("Kompresuję wideo") == true else { return }
                            workspace.pending = "Kompresuję wideo… \(percent)% — duży film może zająć kilka minut"
                        }
                    }
                }
                let file = compressed ?? url
                let bytes = SceneVideoFile.size(file) ?? 0
                guard bytes > 0, bytes <= SceneGraphics.videoMaxBytes else {
                    throw NativeFailure(status: 413, message: "Wideo ma \(bytes / 1024 / 1024) MB — najwyżej \(SceneGraphics.videoMaxBytes / 1024 / 1024) MB. Skróć film.", fieldErrors: [:])
                }
                workspace.pending = "Wgrywanie wideo… duży plik może się wysyłać kilka minut"
                let sent = try await self.sendVideoFile(file, id: id)
                let poster = try await self.postGraphic(id, png: png)
                guard let posterPath = poster["path"]?.text.nonEmpty else { throw AppError.invalidResponse }
                return (sent.path, posterPath, frame, sent.link, poster["url"]?.text.nonEmpty.flatMap { URL(string: $0) })
            }
            guard openedID == id else { return nil }
            graphicImages[result.poster] = result.posterImage
            if let link = result.posterLink { graphicURLs[result.poster] = link }
            if let link = result.link { videoURLs[result.video] = link }
            return (result.video, result.poster)
        } catch {
            workspace.error = failureText(error, "Nie udało się wgrać wideo.")
            return nil
        }
    }

    /// MP4 do magazynu wizualizacji: skrót treści, plik podpisanym adresem (`op=video_upload`), sprawdzenie na serwerze
    /// (`op=video_done`) — ścieżka i podpisany adres. Wywoływane w oknie postępu.
    private func sendVideoFile(_ file: URL, id: String) async throws -> (path: String, link: URL?) {
        let bytes = SceneVideoFile.size(file) ?? 0
        guard let hash = await Task.detached(priority: .userInitiated, operation: { SceneVideoFile.hash(file) }).value else {
            throw NativeFailure(status: 400, message: "Nie udało się odczytać pliku „\(file.lastPathComponent)”.", fieldErrors: [:])
        }
        let prepared = try await post("video_upload", ["id": .string(id), "hash": .string(hash), "bytes": .number(Double(bytes))])
        guard let path = prepared["path"]?.text.nonEmpty else { throw AppError.invalidResponse }
        if prepared["exists"] != .bool(true) {
            guard let address = prepared["uploadUrl"]?.text.nonEmpty, let upload = URL(string: address) else { throw AppError.invalidResponse }
            var request = URLRequest(url: upload)
            request.httpMethod = "PUT"
            request.timeoutInterval = 1800
            request.setValue("video/mp4", forHTTPHeaderField: "Content-Type")
            request.setValue("true", forHTTPHeaderField: "x-upsert")
            request.setValue("max-age=31536000", forHTTPHeaderField: "cache-control")
            let (_, response) = try await URLSession.shared.upload(for: request, fromFile: file)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw NativeFailure(status: 502, message: "Nie udało się wysłać wideo — sprawdź połączenie i spróbuj ponownie.", fieldErrors: [:])
            }
        }
        let done = try await post("video_done", ["id": .string(id), "path": .string(path)])
        return (path, done["url"]?.text.nonEmpty.flatMap { URL(string: $0) })
    }

    // MARK: Makieta ekranu LED (u496, jak `ScreenLayoutDialog` w CRM)

    /// Dłuższy bok materiału przy wgrywaniu: ekran LED z rozdzielczością kabinetu — rozdzielczość ekranu (albo wspólnego obrazu
    /// zaznaczonych ekranów), 1920–3840 px; inne ekrany — 1920 px.
    func uploadLongEdge(_ ids: [String]) -> Int {
        max(SceneGraphics.maxPixels, ScreenMockup.uploadLongEdge(items, ids: ids, entry: { self.entry($0) }))
    }

    /// Ekran do makiety z tym elementem (ekran LED z grafiką albo część wspólnego obrazu z ekranem LED); `nil` — bez makiety.
    /// `gaps` (u497) — ten sam ekran z przerwami między ekranami wspólnego obrazu włączonymi albo wyłączonymi (podgląd w makiecie).
    func screenGroup(of itemID: String, gaps: Bool? = nil) -> ScreenGroup? {
        guard let current = ScreenMockup.group(of: itemID, in: items, entry: { self.entry($0) }) else { return nil }
        guard let gaps, gaps != current.gaps else { return current }
        let changed = ScreenMockup.withGaps(items, ids: current.panels.map(\.id), gaps: gaps)
        return ScreenMockup.group(of: itemID, in: changed, entry: { self.entry($0) }) ?? current
    }

    /// Obraz grafiki z magazynu (podpisany adres z `get`); `nil` — brak adresu albo błąd pobrania.
    func loadGraphicImage(_ path: String) async -> CGImage? {
        if let image = graphicImages[path] { return image }
        guard let url = graphicURLs[path], let id = openedID, let loaded = try? await URLSession.shared.data(from: url), openedID == id,
              let image = SceneGraphicFile.image(loaded.0) else { return nil }
        graphicImages[path] = image
        return image
    }

    /// „Zapisz ułożenie”: materiał złożony w rozdzielczości ekranu (grafika do 4096 px i 12 MB, wideo do 3840 px — kompresja
    /// z ułożeniem na Macu), na wszystkich ekranach zestawu jeden krok cofania; `layout` `nil` — oryginał bez ułożenia. `gaps`
    /// (u497) — przerwy między ekranami wspólnego obrazu; `group` — ekran z tym ustawieniem przerw.
    func applyScreenLayout(group: ScreenGroup, source: ScreenSource, material: CGImage, layout: ScreenLayout?, gaps: Bool? = nil) async -> Bool {
        guard let workspace, canEdit, let id = openedID else { return false }
        var image = source.image
        var clip = source.video
        if let layout {
            do {
                let result = try await workspace.withPending("Układam materiał na ekranie…") { () async throws -> (image: String, video: String?) in
                    let base = ScreenMockup.base(group)
                    let png = await Task.detached(priority: .userInitiated, operation: { () -> Data? in
                        var out = ScreenMockup.bakeSize(base.w, base.h, max: ScreenMockup.imageMax)
                        var data = ScreenMockup.png(out.w, out.h, group: group, material: material, layout: layout)
                        var attempt = 0
                        while let current = data, current.count > SceneGraphics.maxBytes, attempt < 6 {
                            out = (max(1, Int((Double(out.w) * 0.8).rounded())), max(1, Int((Double(out.h) * 0.8).rounded())))
                            data = ScreenMockup.png(out.w, out.h, group: group, material: material, layout: layout)
                            attempt += 1
                        }
                        return data
                    }).value
                    guard let png, png.count <= SceneGraphics.maxBytes else {
                        throw NativeFailure(status: 413, message: "Nie udało się przygotować obrazu ekranu.", fieldErrors: [:])
                    }
                    let reply = try await self.postGraphic(id, png: png)
                    guard let path = reply["path"]?.text.nonEmpty else { throw AppError.invalidResponse }
                    if let baked = SceneGraphicFile.image(png) { self.graphicImages[path] = baked }
                    if let address = reply["url"]?.text.nonEmpty, let link = URL(string: address) { self.graphicURLs[path] = link }
                    guard let video = source.video else { return (path, nil) }
                    // Wideo: oryginał z magazynu, kompresja z ułożeniem na płótnie ekranu, wysłanie.
                    guard let address = self.videoURLs[video] else {
                        throw NativeFailure(status: 404, message: "Brak adresu wideo — odśwież wizualizację i spróbuj ponownie.", fieldErrors: [:])
                    }
                    workspace.pending = "Pobieram wideo…"
                    let (downloaded, response) = try await URLSession.shared.download(from: address)
                    // Plik tymczasowy z rozszerzeniem .mp4 — AVFoundation rozpoznaje po nim format.
                    let original = FileManager.default.temporaryDirectory.appendingPathComponent("mavinci-oryginal-\(UUID().uuidString).mp4")
                    try FileManager.default.moveItem(at: downloaded, to: original)
                    defer { try? FileManager.default.removeItem(at: original) }
                    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                        throw NativeFailure(status: 502, message: "Nie udało się pobrać wideo — sprawdź połączenie i spróbuj ponownie.", fieldErrors: [:])
                    }
                    let frame = ScreenMockup.bakeSize(base.w, base.h, max: ScreenMockup.videoMax, even: true)
                    let plan = SceneVideoLayout(width: frame.w, height: frame.h) { w, h in
                        ScreenMockup.rect(layout, material: (w, h), base: base, target: (Double(frame.w), Double(frame.h)))
                    }
                    workspace.pending = "Układam wideo na ekranie…"
                    let laid = try await SceneVideoFile.compress(original, layout: plan) { percent in
                        Task { @MainActor in
                            guard workspace.pending?.hasPrefix("Układam wideo") == true else { return }
                            workspace.pending = "Układam wideo na ekranie… \(percent)%"
                        }
                    }
                    defer { try? FileManager.default.removeItem(at: laid) }
                    let bytes = SceneVideoFile.size(laid) ?? 0
                    guard bytes > 0, bytes <= SceneGraphics.videoMaxBytes else {
                        throw NativeFailure(status: 413, message: "Wideo ma \(bytes / 1024 / 1024) MB — najwyżej \(SceneGraphics.videoMaxBytes / 1024 / 1024) MB. Skróć film.", fieldErrors: [:])
                    }
                    workspace.pending = "Wgrywanie wideo… duży plik może się wysyłać kilka minut"
                    let sent = try await self.sendVideoFile(laid, id: id)
                    if let link = sent.link { self.videoURLs[sent.path] = link }
                    return (path, sent.path)
                }
                image = result.image
                clip = result.video
            } catch {
                workspace.error = failureText(error, "Nie udało się ułożyć materiału na ekranie.")
                return false
            }
        }
        guard openedID == id else { return false }
        let ids = Set(group.panels.map(\.id))
        var next = items
        for index in next.indices where ids.contains(next[index].id) {
            ScreenMockup.apply(&next[index], image: image, video: clip, source: source, layout: layout, gaps: gaps)
        }
        apply(next)
        workspace.succeed(layout == nil ? "Materiał wypełnia ekran jak bez ułożenia — zapisz wizualizację" : "Materiał ułożony na ekranie — zapisz wizualizację")
        return true
    }

    /// „Pobierz w rozdzielczości ekranu” — plik dla realizatora: grafika w pełnej rozdzielczości ekranu (PNG), wideo — złożone wideo
    /// z ekranu (po zapisie ułożenia).
    func downloadScreen(group: ScreenGroup, material: CGImage, layout: ScreenLayout, video: Bool, saved: Bool = true) async {
        guard let workspace, let pw = group.pixelsW, let ph = group.pixelsH else { return }
        let name = "ekran-\(pw)x\(ph)"
        let panel = NSSavePanel()
        if video {
            // `saved` (u497) — przerwy między ekranami jak w zapisanym ułożeniu.
            guard saved, let clip = group.video, let address = videoURLs[clip], (group.layout ?? .standard) == layout else {
                workspace.snack = Snack(kind: .info, text: "Najpierw zapisz ułożenie — plik wideo powstaje przy zapisie.")
                return
            }
            panel.allowedContentTypes = [.mpeg4Movie]
            panel.nameFieldStringValue = "\(name).mp4"
            guard panel.runModal() == .OK, let target = panel.url else { return }
            do {
                try await workspace.withPending("Pobieram wideo…") {
                    let (downloaded, _) = try await URLSession.shared.download(from: address)
                    if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.removeItem(at: target) }
                    try FileManager.default.moveItem(at: downloaded, to: target)
                }
                workspace.succeed("Zapisano \(target.lastPathComponent)")
            } catch {
                workspace.error = failureText(error, "Nie udało się pobrać wideo.")
            }
            return
        }
        panel.allowedContentTypes = [.png]
        panel.nameFieldStringValue = "\(name).png"
        guard panel.runModal() == .OK, let target = panel.url else { return }
        do {
            try await workspace.withPending("Przygotowuję plik…") {
                guard let png = await Task.detached(priority: .userInitiated, operation: {
                    ScreenMockup.png(pw, ph, group: group, material: material, layout: layout)
                }).value else {
                    throw NativeFailure(status: 500, message: "Nie udało się przygotować obrazu ekranu.", fieldErrors: [:])
                }
                try png.write(to: target, options: .atomic)
            }
            workspace.succeed("Zapisano \(target.lastPathComponent)")
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać pliku.")
        }
    }

    // MARK: Wspólny obraz na kilka ekranów (u461, jak w CRM)

    /// Zaznaczone elementy z frontem na grafikę (ekrany LED, telewizory, ścianki).
    var spanTargets: [SceneItem] { items.filter { selection.contains($0.id) && SceneGraphics.canHave($0) } }

    /// Jeden obraz albo wideo na wszystkie zaznaczone ekrany (jak jedno źródło na procesorze LED): plik wgrany raz, na każdym
    /// ekranie jego część (`SceneGraphics.spans`). Klucz zestawu — zaznaczona grupa (albo nowy); wideo tylko na ekranach z wideo
    /// (LED, telewizor), na pozostałych — klatka.
    func placeSpan(url: URL) async {
        let targets = spanTargets
        guard let workspace, canEdit, let id = openedID, targets.count >= 2 else { return }
        let video = SceneVideoFile.isVideo(url)
        let image: String
        var clip: String? = nil
        let longEdge = uploadLongEdge(targets.map(\.id))
        if video {
            guard let result = await uploadVideo(url, longEdge: longEdge) else { return }
            image = result.poster
            clip = result.video
        } else {
            guard let path = await uploadGraphic(url, longEdge: longEdge) else { return }
            image = path
        }
        guard openedID == id else { return }
        let list = SceneGroups.units(items, selection)
        let key = list.count == 1 && list[0].group ? list[0].key : SceneGroups.newID()
        let chosen = Set(targets.map(\.id))
        var next = items
        for index in next.indices where chosen.contains(next[index].id) {
            SceneGraphics.clear(&next[index])
            next[index].params["image"] = .text(image)
            next[index].params["image_span"] = .text(key)
            if let clip, SceneGraphics.videoKinds.contains(next[index].kind) { next[index].params["video"] = .text(clip) }
        }
        apply(next)
        workspace.succeed("\(clip == nil ? "Grafika" : "Wideo") na \(targets.count) ekranach jako jeden obraz — zapisz wizualizację")
    }

    /// Wspólny obraz zaznaczonych ekranów usunięty (jeden krok cofania).
    func removeSpan() {
        guard canEdit else { return }
        let chosen = Set(spanTargets.map(\.id))
        var next = items
        for index in next.indices where chosen.contains(next[index].id) && SceneGraphics.path(next[index]) != nil {
            SceneGraphics.clear(&next[index])
        }
        apply(next)
    }

    /// Jasność ekranu na żywo (suwak) albo z krokiem cofania (`finished`).
    func setScreenLevel(_ itemID: String, _ level: Int, finished: Bool) {
        guard canEdit else { return }
        var next = items
        guard let index = next.firstIndex(where: { $0.id == itemID }) else { return }
        SceneGraphics.setLevel(level, in: &next[index])
        drag(next, finished: finished)
    }

    /// Gęstość fałd horyzontu kratownicy (u468, jak suwak w CRM): zmiana na żywo, krok cofania po puszczeniu (`finished`).
    func setHorizonFolds(_ itemID: String, _ folds: Double, finished: Bool) {
        guard canEdit else { return }
        var next = items
        guard let index = next.firstIndex(where: { $0.id == itemID }) else { return }
        next[index].params["horizon_folds"] = .number(folds)
        drag(next, finished: finished)
    }

    /// Telewizory i monitory w scenie (bez źródła) — „Powiel na telewizory”.
    func screenProps(except itemID: String) -> [SceneItem] {
        items.filter { $0.id != itemID && SceneGraphics.isScreenProp($0, $0.equipmentId.flatMap { catalog[$0]?.catalog }) }
    }

    /// „Powiel na telewizory” (od u467 — powielenie, jak w CRM): wszystkie telewizory i monitory pokazują to, co ten ekran LED, także
    /// po zmianie jego grafiki albo wideo; jasność telewizorów jak ekranu (jeden krok cofania).
    func copyToScreens(_ sourceID: String) {
        guard canEdit, let workspace, let source = items.first(where: { $0.id == sourceID }), SceneGraphics.path(source) != nil else { return }
        let targets = Set(screenProps(except: sourceID).map(\.id))
        guard !targets.isEmpty else {
            workspace.snack = Snack(kind: .info, text: "W scenie nie ma telewizora ani monitora (inny sprzęt z ekranem).")
            return
        }
        let level = SceneGraphics.level(source)
        var next = items
        for index in next.indices where targets.contains(next[index].id) {
            SceneGraphics.clear(&next[index])
            next[index].params["mirror"] = .text(source.id)
            SceneGraphics.setLevel(level, in: &next[index])
        }
        apply(next)
        let count = targets.count
        let shown = count == 1 ? "ekran pokazuje" : SceneGraphics.screensWord(count) == "ekrany" ? "ekrany pokazują" : "ekranów pokazuje"
        workspace.snack = Snack(kind: .success, text: "\(count) \(shown) to, co „\(source.name)” — zapisz wizualizację.")
    }

    /// Ekran główny (u467): największy ekran LED w scenie.
    var mainScreen: SceneItem? { SceneGraphics.mainScreen(items, entry: { self.entry($0) }) }

    /// „Powiel ekran główny” (u467, jak w CRM): telewizor albo monitor pokazuje to, co ekran główny — także po zmianie jego grafiki
    /// albo wideo.
    func mirrorMain(_ itemID: String) {
        guard canEdit, let source = mainScreen, source.id != itemID else { return }
        update(itemID) {
            SceneGraphics.clear(&$0)
            $0.params["mirror"] = .text(source.id)
        }
    }

    /// Koniec powielania: obraz albo wideo zostaje na telewizorze jako jego własny.
    func stopMirror(_ itemID: String) {
        guard canEdit else { return }
        update(itemID) { $0.params["mirror"] = nil }
    }

    /// Plik PNG w treści żądania (`?op=graphic&id=…`, bez JSON) — jak w CRM. Od u561 (`tracked`) z postępem wysyłania w oknie
    /// oczekiwania (grafika ekranu).
    private func postGraphic(_ id: String, png: Data, attempt: Int = 1, tracked: Bool = false) async throws -> [String: JSONValue] {
        guard let api, var components = URLComponents(string: api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/bridge/native/v1/visualizations") else {
            throw AppError.configuration
        }
        components.queryItems = [URLQueryItem(name: "op", value: "graphic"), URLQueryItem(name: "id", value: id)]
        guard let url = components.url else { throw AppError.configuration }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 300
        request.setValue("image/png", forHTTPHeaderField: "Content-Type")
        request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
        request.setValue("Bearer \(try await api.backend.token())", forHTTPHeaderField: "Authorization")
        let prefix = attempt > 1 ? "Próba \(attempt) z \(Self.maxAttempts): " : ""
        let total = Self.bytesText(png.count)
        if tracked {
            workspace?.pendingProgress = nil
            workspace?.pendingDetail = "\(prefix)wysyłanie — grafika, \(total)…"
        }
        let progress: UploadProgress? = tracked ? UploadProgress({ [weak self] sent in
            Task { @MainActor in self?.showSent(sent, prefix: prefix, what: "grafika", total: total) }
        }) : nil
        let (data, response) = try await URLSession.shared.upload(for: request, from: png, delegate: progress)
        guard let http = response as? HTTPURLResponse else { throw AppError.invalidResponse }
        if http.statusCode == 401 { throw AppError.unauthorized }
        let object = (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
        guard (200..<300).contains(http.statusCode) else {
            throw NativeFailure(status: http.statusCode, message: object["error"]?.text.nonEmpty ?? "Nie udało się wgrać grafiki (\(http.statusCode)).", fieldErrors: [:])
        }
        return object
    }

    func loadCatalog() async {
        struct Reply: Decodable { let items: [SceneCatalogItem] }
        if let data = try? await get(["op": "catalog"]), let reply = try? JSONDecoder().decode(Reply.self, from: data) {
            fullCatalog = reply.items
            for item in reply.items { catalog[item.equipmentId] = item }
        }
    }

    /// Karty wieży z magazynu (u430, jak `loadTowerParts` w CRM): jedno szukanie „Quadro”, także karty bez wymiarów (podstawa
    /// aluminiowa); wpisy trafiają do katalogu sceny — nazwy i sztuki na liście sprzętu.
    func loadTowerParts() async {
        if towerParts != nil { return }
        if let running = towerPartsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self, let data = try? await self.get(["op": "equipment", "q": "Quadro", "all": "1"]),
                  let reply = try? JSONDecoder().decode(Reply.self, from: data) else { return }
            // Narożniki (u526): Corner Box i L z szukania „corner” (bez odpowiedzi — wieża bez narożników).
            var found = reply.items
            if let more = try? await self.get(["op": "equipment", "q": "corner", "all": "1"]),
               let corners = try? JSONDecoder().decode(Reply.self, from: more) {
                found += corners.items
            }
            let parts = SceneTower.parts(found)
            let cards: [SceneCatalogItem] = Array(parts.segments.values) + Array(parts.bases.values) + Array(parts.corners.values)
            for entry in cards where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.towerParts = parts
        }
        towerPartsTask = task
        await task.value
        towerPartsTask = nil
    }

    /// Karty stojaków pod telewizor (u460): szukanie po modelach (AVA1500, M1950E), także karty bez wymiarów; wpisy trafiają do
    /// katalogu sceny — nazwa i sztuki stojaka na liście sprzętu.
    func loadTvStands() async {
        if tvStands != nil { return }
        if let running = tvStandsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self else { return }
            var found: [String: SceneCatalogItem] = [:]
            var answered = false
            for query in ["AVA1500", "M1950E"] {
                guard let data = try? await self.get(["op": "equipment", "q": query, "all": "1"]),
                      let reply = try? JSONDecoder().decode(Reply.self, from: data) else { continue }
                answered = true
                for entry in reply.items where SceneStructures.Tv.isStandCard(entry.catalog) {
                    if let key = SceneStructures.Tv.standModel(entry.catalog), found[key] == nil { found[key] = entry }
                }
            }
            guard answered else { return }
            for entry in found.values where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.tvStands = found
        }
        tvStandsTask = task
        await task.value
        tvStandsTask = nil
    }

    /// Karty statywu pod urządzeniem (u529, jak `loadStandCards` w CRM): szukanie „Gravity” (płyta WB, sztyce TLS P 431 i SP 2332 B)
    /// i „SAT-3” (Athletic), także karty bez wymiarów; statywy plakatów (u557) — też „Przedłużka”; wpisy trafiają do katalogu sceny
    /// — nazwy i sztuki na liście sprzętu.
    func loadStandCards() async {
        if standCards != nil { return }
        if let running = standCardsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self else { return }
            var entries: [SceneCatalogItem] = []
            var answered = false
            for query in ["Gravity", "SAT-3", "Przedłużka"] {
                guard let data = try? await self.get(["op": "equipment", "q": query, "all": "1"]),
                      let reply = try? JSONDecoder().decode(Reply.self, from: data) else { continue }
                answered = true
                entries += reply.items
            }
            guard answered else { return }
            let found = SceneStand.cards(entries)
            for entry in found.values where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.standCards = found
        }
        standCardsTask = task
        await task.value
        standCardsTask = nil
    }

    /// Karty spadającej gwiazdy (u558, jak `loadStarCards` w CRM): szukanie „gwiazd” — gwiazda, ogon i podstawa albo jedna pozycja
    /// na cały dekor; wpisy trafiają do katalogu sceny (nazwy i sztuki na liście sprzętu).
    func loadStarCards() async {
        if starCards != nil { return }
        if let running = starCardsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self, let data = try? await self.get(["op": "equipment", "q": SceneFallingStar.search, "all": "1"]),
                  let reply = try? JSONDecoder().decode(Reply.self, from: data) else { return }
            let found = SceneFallingStar.cards(reply.items)
            for entry in found.values where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.starCards = found
        }
        starCardsTask = task
        await task.value
        starCardsTask = nil
    }

    /// Karty urządzeń na stole Gravity FDJT 01 (u560, jak `loadGearCards` w CRM): DDJ-FLX10, DJM-900, RP-8000 MK2; wpisy trafiają
    /// do katalogu sceny (nazwy i sztuki na liście sprzętu).
    func loadGearCards() async {
        if gearCards != nil { return }
        if let running = gearCardsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self else { return }
            var entries: [SceneCatalogItem] = []
            var answered = false
            for query in SceneDjDesk.search {
                guard let data = try? await self.get(["op": "equipment", "q": query, "all": "1"]),
                      let reply = try? JSONDecoder().decode(Reply.self, from: data) else { continue }
                answered = true
                entries += reply.items
            }
            guard answered else { return }
            let found = SceneDjDesk.cards(entries)
            for entry in found.values where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.gearCards = found
        }
        gearCardsTask = task
        await task.value
        gearCardsTask = nil
    }

    /// Szukanie w całym magazynie; `all` (u460: telewizor) — także karty bez wymiarów.
    /// Karty atrakcji (u477, jak `loadAttractionCards` w CRM): stół według rodzaju, koło ruletki, fotolustro, ścianka, lampa i czasza
    /// (także bez wymiarów).
    func loadAttractionCards() async {
        if attractionCards != nil { return }
        if let running = attractionCardsTask {
            await running.value
            return
        }
        let task = Task { @MainActor [weak self] in
            struct Reply: Decodable { let items: [SceneCatalogItem] }
            guard let self else { return }
            var found = SceneAttractions.Cards()
            var answered = false
            for query in SceneAttractions.search {
                guard let data = try? await self.get(["op": "equipment", "q": query, "all": "1"]),
                      let reply = try? JSONDecoder().decode(Reply.self, from: data) else { continue }
                answered = true
                for entry in reply.items {
                    if let type = SceneAttractions.cardType(entry.catalog), found.types[type] == nil { found.types[type] = entry }
                    if found.lamp == nil, SceneAttractions.isLampCard(entry.catalog) { found.lamp = entry }
                    if found.dish == nil, SceneAttractions.isDishCard(entry.catalog) { found.dish = entry }
                }
            }
            guard answered else { return }
            let cards = Array(found.types.values) + [found.lamp, found.dish].compactMap { $0 }
            for entry in cards where self.catalog[entry.equipmentId] == nil { self.catalog[entry.equipmentId] = entry }
            self.attractionCards = found
        }
        attractionCardsTask = task
        await task.value
        attractionCardsTask = nil
    }

    func searchEquipment(_ text: String, all: Bool = false) async -> [SceneCatalogItem] {
        struct Reply: Decodable { let items: [SceneCatalogItem] }
        var query = ["op": "equipment", "q": text]
        if all { query["all"] = "1" }
        guard text.trimmingCharacters(in: .whitespaces).count >= 2, let data = try? await get(query) else { return [] }
        return (try? JSONDecoder().decode(Reply.self, from: data).items) ?? []
    }

    /// Lokalizacje z salami i rzutami; `offerID` — podpowiedź z oferty (nazwa, lokalizacja, sale eventu).
    func locations(offerID: String? = nil) async -> (locations: [VisualizationLocation], suggestion: VisualizationSuggestion?) {
        struct Reply: Decodable { let locations: [VisualizationLocation]; let suggested: VisualizationSuggestion? }
        var query = ["op": "locations"]
        if let offerID { query["offerId"] = offerID }
        do {
            let reply = try JSONDecoder().decode(Reply.self, from: try await get(query))
            return (reply.locations, reply.suggested)
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać lokalizacji.")
            return ([], nil)
        }
    }

    /// Gotowe wizualizacje lokalizacji (nowa wizualizacja → „Zacznij od tej”); błąd — pusta lista.
    func ready(locationID: String) async -> [VisualizationListItem] {
        struct Reply: Decodable { let visualizations: [VisualizationListItem] }
        guard let data = try? await get(["op": "list", "locationId": locationID]),
              let reply = try? JSONDecoder().decode(Reply.self, from: data) else { return [] }
        return reply.visualizations
    }

    /// Wizualizacje przypięte do oferty (karta „Wizualizacje” na stronie oferty); `nil` — brak dostępu albo migracji.
    func linked(offerID: String) async -> (items: [VisualizationListItem], canCreate: Bool)? {
        struct Reply: Decodable { let visualizations: [VisualizationListItem]; let canCreate: Bool }
        guard let data = try? await get(["op": "list", "offerId": offerID]), let reply = try? JSONDecoder().decode(Reply.self, from: data) else { return nil }
        return (reply.visualizations, reply.canCreate)
    }

    func links(_ text: String) async -> VisualizationLinks {
        guard let data = try? await get(["op": "links", "q": text]), let links = try? JSONDecoder().decode(VisualizationLinks.self, from: data) else {
            return VisualizationLinks(offers: [], events: [])
        }
        return links
    }

    // MARK: Edycja sceny

    private var snapshot: Snapshot { Snapshot(items: items, room: room, shapes: shapes, groupNames: groupNames) }

    /// Krok cofania (stan sprzed zmiany) — także w menedżerze cofania okna (Edycja → Cofnij, ⌘Z).
    private func record(_ before: Snapshot) {
        undoStack.append(before)
        if undoStack.count > 100 { undoStack.removeFirst() }
        redoStack = []
        undoManager?.registerUndo(withTarget: self) { store in MainActor.assumeIsolated { store.stepBack(registering: true) } }
    }

    private func restore(_ state: Snapshot) {
        items = state.items
        room = state.room
        shapes = state.shapes
        groupNames = state.groupNames
    }

    /// Nowa wizualizacja albo scena z serwera — bez historii (także w menedżerze cofania okna).
    private func clearHistory() {
        undoStack = []; redoStack = []; dragBase = nil; roomBase = nil
        undoManager?.removeAllActions(withTarget: self)
    }

    /// Cofnięcie kroku; `registering` — wywołanie z menedżera cofania (krok „Ponów” trafia do menedżera).
    private func stepBack(registering: Bool) {
        guard let prev = undoStack.popLast() else { return }
        redoStack.append(snapshot)
        restore(prev)
        if registering {
            undoManager?.registerUndo(withTarget: self) { store in MainActor.assumeIsolated { store.stepForward(registering: true) } }
        }
    }

    private func stepForward(registering: Bool) {
        guard let next = redoStack.popLast() else { return }
        undoStack.append(snapshot)
        restore(next)
        if registering {
            undoManager?.registerUndo(withTarget: self) { store in MainActor.assumeIsolated { store.stepBack(registering: true) } }
        }
    }

    /// Zmiana sceny (jeden krok cofania); telewizory powielające ekran główny (u467) idą za każdą zmianą jego grafiki albo wideo.
    func apply(_ next: [SceneItem], commit: Bool = true) {
        if commit { record(snapshot) }
        items = SceneGraphics.syncMirrors(next)
    }

    /// Przeciąganie na rzucie: na żywo, na końcu jeden krok cofania.
    func drag(_ next: [SceneItem], finished: Bool) {
        if !finished {
            if dragBase == nil { dragBase = snapshot }
            items = SceneGraphics.syncMirrors(next)
            return
        }
        record(dragBase ?? snapshot)
        dragBase = nil
        items = SceneGraphics.syncMirrors(next)
    }

    func update(_ id: String, _ change: (inout SceneItem) -> Void) {
        var next = items
        guard let index = next.firstIndex(where: { $0.id == id }) else { return }
        change(&next[index])
        // Sztyca w subwooferze (u438): głośnik na jej końcu idzie w górę i w dół razem z wierzchem sztycy.
        apply(ScenePole.moveRiders(items, next, id: id, entry: { self.entry($0) }))
    }

    /// Bawiący się goście (u559, jak `fitDancers` w CRM): środek, kierunek i wymiary parkietu pod środkiem elementu; `false` — brak
    /// parkietu pod nim albo już tak.
    @discardableResult
    func fitDancers(_ id: String) -> Bool {
        guard let item = items.first(where: { $0.id == id }), let fit = SceneDancers.danceFloorFit(items, item.x, item.y) else { return false }
        let spec = SceneDancers.of(item)
        if fit.x == item.x && fit.y == item.y && fit.z == item.z && fit.rotation == item.rotation && fit.length == spec.length && fit.width == spec.width {
            return false
        }
        update(id) {
            $0.x = fit.x
            $0.y = fit.y
            $0.z = fit.z
            $0.rotation = fit.rotation
            $0.params["length"] = .number(fit.length)
            $0.params["width"] = .number(fit.width)
        }
        return true
    }

    /// Czy „Na cały parkiet” coś zmieni (jak warunek `fitDancers`).
    func canFitDancers(_ item: SceneItem) -> Bool {
        guard let fit = SceneDancers.danceFloorFit(items, item.x, item.y) else { return false }
        let spec = SceneDancers.of(item)
        return !(fit.x == item.x && fit.y == item.y && fit.z == item.z && fit.rotation == item.rotation && fit.length == spec.length && fit.width == spec.width)
    }

    /// Skrzynia stosu wskazana w widoku (u437): kliknięcie albo prawy przycisk na skrzyni głośnika.
    func focusCabinet(_ id: String, _ index: Int) {
        cabinetClicks += 1
        cabinetFocus = SpeakerCabinetFocus(id: id, index: index, seq: cabinetClicks)
    }

    /// Ustawienia skrzyni stosu (od góry) elementu `id` (u437, jak `changeCabinet` w CRM).
    func changeCabinet(_ id: String, _ index: Int, _ change: (SpeakerCabinet, SceneCatalogEntry?) -> SpeakerCabinet) {
        guard canEdit, let item = items.first(where: { $0.id == id }) else { return }
        let found = entry(item)
        guard let stack = SceneSpeakerStack.stack(item, found), index < stack.poses.count else { return }
        var cabinets = SceneSpeakerStack.cabinets(item.params, count: stack.poses.count)
        cabinets[index] = change(cabinets[index], found)
        update(id) { $0.params = SceneSpeakerStack.with($0.params, cabinets) }
    }

    /// Zmiana wszystkich zaznaczonych elementów (strzałki).
    func updateSelection(_ change: (inout SceneItem) -> Void) {
        guard canEdit, !selection.isEmpty, !refuseLocked(selection, "przesunąć") else { return }
        var next = items
        for index in next.indices where selection.contains(next[index].id) { change(&next[index]) }
        apply(next)
    }

    /// „Cofnij” na pasku i ⌘Z na widoku: przez menedżer cofania okna (ten sam stan co Edycja → Cofnij), bez niego — wprost.
    func undo() {
        if let manager = undoManager, manager.canUndo { manager.undo() } else { stepBack(registering: false) }
    }

    func redo() {
        if let manager = undoManager, manager.canRedo { manager.redo() } else { stepForward(registering: false) }
    }

    /// Wysokość podstawy zaznaczonych o `delta` (PageUp / PageDown) — elementy z wysokością podstawy.
    func raiseSelection(by delta: Double) {
        updateSelection { item in
            guard !SceneKind.lockedHeight.contains(item.kind) else { return }
            item.z = min(50, max(-5, ((item.z + delta) * 1000).rounded() / 1000))
        }
    }

    /// Ściany sali (odcinki x1, y1, x2, y2) — przyciąganie okien i drzwi, przejścia: z rzutem — ściany rzutu i krawędzie
    /// obszarów, bez rzutu — sala z obszarami; liczone raz na zmianę.
    var wallSegments: [Double] {
        let plan = payload?.plan
        let own = plan != nil ? (lines?.linie.sciany ?? []) : []
        let key = WallKey(room: plan == nil ? room : nil, shapes: shapes, parts: payload?.visualization.parts ?? [], lines: own.count)
        if let cache = wallCache, cache.key == key { return cache.walls }
        var walls: [Double] = []
        if plan != nil {
            walls = shapes.isEmpty ? own : own + SceneRoomRegion.compose(bases: baseRings, shapes: shapes).shapeWalls
        } else if let room {
            walls = room.region(shapes).walls
        }
        wallCache = (key: key, walls: walls)
        return walls
    }

    /// Sale bazowe pod obszary: sala bez rzutu — jej obrys; z rzutem — wybrane części sal albo zakres rzutu.
    var baseRings: [[CGPoint]] {
        if let plan = payload?.plan {
            return SceneRoomShapes.venueBases(parts: plan.parts, chosen: payload?.visualization.parts ?? [], zakres: lines?.zakres)
        }
        return room.map { [$0.polygon] } ?? []
    }

    /// Zakres sali bazowej (nowy obszar z przycisku, wyrównanie do sali).
    var baseBounds: CGRect {
        if payload?.plan == nil, let room { return room.baseBounds }
        return SceneRoomShapes.bounds(baseRings) ?? CGRect(x: -10, y: -6, width: 20, height: 12)
    }

    /// Wysokość sali (słupy, sufit) — jak `sceneCeiling` w CRM.
    var ceiling: Double {
        SceneGeometry.ceiling(payload?.plan, chosen: payload?.visualization.parts ?? [], room: payload?.plan == nil ? room : nil)
    }

    /// Nowy element w punkcie: kierunek jak scena (krzesła w rzędach — przodem do sceny), scena przy ścianie — tyłem do niej (u465),
    /// dekoracje na powierzchni pod spodem, okna i drzwi przy najbliższej ścianie (`dropped` — upuszczone z palety: przyciąganie
    /// tylko z bliska).
    func add(_ chosen: SceneKind, entry: SceneCatalogItem?, at point: CGPoint, preset: String? = nil, dropped: Bool = false,
             standsReady: Bool = false) {
        // Kula lustrzana (u452), słupki z kordonem (u454) i telewizor (u460) wybrane jako „inny sprzęt” — od razu jako kula /
        // słupki / telewizor.
        var kind: SceneKind = chosen
        // Narożnik kratownicy (u526): karta Corner Box albo L wybrana jako „inny sprzęt”.
        if chosen == .prop, let card = entry?.catalog, let corner = SceneTower.cornerKind(card) {
            add(.truss, entry: entry, at: point, preset: SceneTower.cornerPreset(corner), dropped: dropped)
            return
        }
        if chosen == .prop, let card = entry?.catalog {
            if SceneStructures.MirrorBall.isCard(card) {
                kind = .mirror_ball
            } else if SceneStructures.Stanchion.isCard(card) {
                kind = .stanchion
            } else if SceneStructures.Tv.isCard(card) {
                kind = .tv
            } else if SceneFurniture.cardType(card) != nil {
                // Meble i parawany (u471): karta mebla albo parawanu wybrana jako „inny sprzęt”.
                kind = .furniture
            } else if SceneAttractions.cardType(card) != nil {
                // Atrakcje (u477): karta stołu do gry, koła, fotolustra albo ścianki wybrana jako „inny sprzęt”.
                kind = .attraction
            }
        }
        // Telewizor (u460): najpierw karty stojaków z magazynu (stojak liczy się do listy sprzętu).
        if kind == .tv, !standsReady, tvStands == nil {
            Task { @MainActor [weak self] in
                await self?.loadTvStands()
                self?.add(chosen, entry: entry, at: point, preset: preset, dropped: dropped, standsReady: true)
            }
            return
        }
        // Plakat (u557): najpierw karty statywu z magazynu — płyta, sztyca, przedłużka (do listy sprzętu).
        if kind == .banner, !standsReady, standCards == nil {
            Task { @MainActor [weak self] in
                await self?.loadStandCards()
                self?.add(chosen, entry: entry, at: point, preset: preset, dropped: dropped, standsReady: true)
            }
            return
        }
        // Spadająca gwiazda (u558): najpierw karty z magazynu — gwiazda, ogon i podstawy (do listy sprzętu).
        if kind == .scenery, SceneScenery.preset(preset)?.piece == .fallingStar, !standsReady, starCards == nil {
            Task { @MainActor [weak self] in
                await self?.loadStarCards()
                self?.add(chosen, entry: entry, at: point, preset: preset, dropped: dropped, standsReady: true)
            }
            return
        }
        // Stół Gravity FDJT 01 (u560): najpierw karty urządzeń z magazynu — kontroler, mikser, gramofony (do listy sprzętu).
        let gravityDesk = kind == .dj_booth && SceneStructures.djBoothLook(entry?.catalog) == "gravity"
        if gravityDesk, !standsReady, gearCards == nil {
            Task { @MainActor [weak self] in
                await self?.loadGearCards()
                self?.add(chosen, entry: entry, at: point, preset: preset, dropped: dropped, standsReady: true)
            }
            return
        }
        // Atrakcje (u477): najpierw karty z magazynu — stół według rodzaju z palety, koło, lampa i czasza (do listy sprzętu).
        if kind == .attraction, !standsReady, attractionCards == nil {
            Task { @MainActor [weak self] in
                await self?.loadAttractionCards()
                self?.add(chosen, entry: entry, at: point, preset: preset, dropped: dropped, standsReady: true)
            }
            return
        }
        let picked = kind == .attraction && entry == nil
            ? preset.flatMap(SceneAttractions.Kind.init(rawValue:)).flatMap { attractionCards?.types[$0] } : entry
        if let picked { catalog[picked.equipmentId] = picked }
        let stageHeight = stage?.number("height", 0) ?? 0
        let rotation = kind == .stage ? 0 : kind == .seating ? SceneGeometry.normalize((stage?.rotation ?? 0) + 180) : stage?.rotation ?? 0
        var item = SceneGeometry.newItem(kind, at: point, rotation: rotation, entry: picked, stageHeight: stageHeight, preset: preset)
        // Bawiący się goście (u559): na parkiecie pod punktem — cały parkiet, stopy na wierzchu płyty.
        let floorFit = kind == .dancers ? SceneDancers.danceFloorFit(items, item.x, item.y) : nil
        if let fit = floorFit {
            item.x = fit.x
            item.y = fit.y
            item.rotation = fit.rotation
            item.params["length"] = .number(fit.length)
            item.params["width"] = .number(fit.width)
        }
        // Scena przy ścianie (u465): tyłem do niej, przodem do sali.
        if kind == .stage {
            let placed = SceneLayout.stagePlacement(item.x, item.y, depth: item.number("depth", 4), walls: wallSegments)
            item.x = placed.x; item.y = placed.y; item.rotation = placed.rotation
        }
        if kind == .table_round || kind == .table_rect { item.name = "Stół \(items.filter { $0.kind == .table_round || $0.kind == .table_rect }.count + 1)" }
        if kind == .buffet { item.name = "Bufet \(items.filter { $0.kind == .buffet }.count + 1)" }
        if kind.stackable { item.z = SceneGeometry.surfaceTop(item.x, item.y, items: items) }
        if let fit = floorFit { item.z = Swift.max(item.z, fit.z) }
        // Scenografia (u523): góra nad ekranem — na wysokości boków nad podłogą albo sceną.
        if kind == .scenery, SceneScenery.of(item).top { item.z = ((item.z + SceneScenery.topZ) * 1000).rounded() / 1000 }
        // Wieża (u430): na podłodze albo na scenie pod punktem; podstawa aluminiowa z magazynu.
        if SceneTower.isTower(item) {
            item.z = SceneGeometry.surfaceTop(item.x, item.y, items: items)
            if let base = towerParts?.bases["alu60"] { item.params["base_id"] = .text(base.equipmentId) }
        }
        if kind == .tv, let card = tvStands?[item.params["stand"]?.string == "m1950e" ? "m1950e" : "ava1500"] {
            item.params["stand_id"] = .text(card.equipmentId)
        }
        if kind == .banner, !SceneBanner.stands(SceneBanner.of(item)).isEmpty {
            for (key, value) in bannerCardPatch(item.params) { item.params[key] = .text(value) }
        }
        if kind == .scenery, item.params["piece"]?.string == SceneFallingStar.piece {
            for (key, value) in SceneFallingStar.cardPatch(item.params, starCards) { item.params[key] = .text(value) }
        }
        if gravityDesk {
            for (key, value) in SceneDjDesk.cardPatch(item.params, gearCards, SceneDjDesk.of(item).gear) { item.params[key] = .text(value) }
        }
        // Atrakcje (u477): koło na stole do ruletki, lampa i czasza przy fotolustrze — karty z magazynu do listy sprzętu.
        if kind == .attraction {
            let type = item.params["type"]?.string
            if type == "roulette", let wheel = attractionCards?.types[.wheel] { item.params["wheel_id"] = .text(wheel.equipmentId) }
            if type == "mirror", let lamp = attractionCards?.lamp { item.params["lamp_id"] = .text(lamp.equipmentId) }
            if type == "mirror", let dish = attractionCards?.dish { item.params["dish_id"] = .text(dish.equipmentId) }
        }
        // Ekran zwijany z sufitu (u475): kaseta na suficie sali (jak słupy w widoku 3D).
        if kind == .projection_screen { item.z = ceiling }
        if kind.onWall, let stuck = SceneGeometry.snapToWall(item.x, item.y, walls: wallSegments, maxDistance: dropped ? 1.5 : 1000) {
            item.x = stuck.x; item.y = stuck.y; item.rotation = stuck.rotation
        }
        apply(items + [item])
        selectedID = item.id
    }

    /// Pozycja palety (kliknięcie albo upuszczenie na scenę): element bez sprzętu, gotowa dekoracja albo sprzęt z katalogu.
    func choosePalette(_ choice: VisualizationPaletteChoice, at point: CGPoint, dropped: Bool = true) {
        guard canEdit else { return }
        if let block = choice.block {
            insertBlock(block, at: point)
            return
        }
        if let composition = choice.composition {
            insertComposition(composition, at: point)
            return
        }
        if choice.kind == .scenery, choice.preset?.hasPrefix("set:") == true {
            insertScenerySet(at: point)
            return
        }
        if choice.kind == .banner, let count = SceneBanner.rowPreset(choice.preset) {
            insertBannerRow(count, at: point)
            return
        }
        if choice.kind.equipmentKind == nil {
            add(choice.kind, entry: nil, at: point, preset: choice.preset, dropped: dropped)
            return
        }
        // Narożnik kratownicy (u526): karta Corner Box / L z magazynu (bez karty — sam narożnik, poza listą sprzętu).
        if choice.kind == .truss, let corner = SceneTower.cornerFromPreset(choice.preset) {
            Task { @MainActor [weak self] in
                await self?.loadTowerParts()
                self?.add(.truss, entry: self?.towerParts?.corners[corner], at: point, preset: SceneTower.cornerPreset(corner), dropped: dropped)
            }
            return
        }
        guard let id = choice.equipmentID, let entry = catalog[id] ?? fullCatalog.first(where: { $0.equipmentId == id }) else { return }
        // Wieża (u430): najpierw karty odcinków i podstaw z magazynu.
        if choice.kind == .truss && choice.preset == "tower" {
            Task { @MainActor [weak self] in
                await self?.loadTowerParts()
                self?.add(.truss, entry: entry, at: point, preset: "tower", dropped: dropped)
            }
            return
        }
        add(choice.kind, entry: entry, at: point, dropped: dropped)
    }

    func replaceEquipment(_ id: String, with entry: SceneCatalogItem) {
        catalog[entry.equipmentId] = entry
        update(id) {
            $0.equipmentId = entry.equipmentId; $0.name = entry.catalog.name
            // Kula lustrzana (u452): średnica z nowej karty — parametr tylko bez karty; telewizor (u460) — przekątna tak samo.
            if $0.kind == .mirror_ball, entry.catalog.size != nil { $0.params["diameter"] = nil }
            if $0.kind == .tv, SceneStructures.Tv.cardInches(entry.catalog) != nil { $0.params["diagonal"] = nil }
            // Meble i parawany (u471): rodzaj i wygląd z nowej karty, wymiary z karty (bez własnych).
            if $0.kind == .furniture {
                for key in ["width", "height", "panels", "style", "color"] { $0.params[key] = nil }
                if let type = SceneFurniture.cardType(entry.catalog) { $0.params["type"] = .text(type.rawValue) }
                if let style = SceneFurniture.cardStyle(entry.catalog) { $0.params["style"] = .text(style.rawValue) }
            }
            // Atrakcje (u477): rodzaj z nowej karty (inny rodzaj — bez ustawień poprzedniego), wymiary z karty.
            if $0.kind == .attraction, let type = SceneAttractions.cardType(entry.catalog), $0.params["type"]?.string != type.rawValue {
                for key in ["color", "wheel", "wheel_id", "wheel_d", "chips", "lamp", "lamp_id", "dish_id", "side", "lamp_height", "curve"] { $0.params[key] = nil }
                $0.params["type"] = .text(type.rawValue)
            }
            // Stół Gravity FDJT 01 (u560): karty urządzeń z magazynu; inne stanowisko — bez ustawień stołu.
            if $0.kind == .dj_booth { $0.params = SceneDjDesk.fromCard($0.params, entry.catalog, gearCards) }
        }
        // Karty urządzeń jeszcze niewczytane — po wczytaniu dopisane do stołu (gdy wciąż ma tę kartę).
        if items.first(where: { $0.id == id })?.kind == .dj_booth, SceneStructures.djBoothLook(entry.catalog) == "gravity", gearCards == nil {
            Task { @MainActor [weak self] in
                guard let self else { return }
                await self.loadGearCards()
                guard self.items.first(where: { $0.id == id })?.equipmentId == entry.equipmentId else { return }
                self.update(id) { $0.params = SceneDjDesk.fromCard($0.params, entry.catalog, self.gearCards) }
            }
        }
    }

    /// Rozstawienie stołów w siatce (okrągłe albo prostokątne) w punkcie.
    func addTables(_ spec: VisualizationTableSpec, at center: CGPoint) {
        let round = spec.shape == .round
        let chairs = round ? (spec.seats > 0 ? 2 * SceneGeometry.chairZone : 0)
            : (spec.sides > 0 && spec.seatsPerSide > 0 ? Double(min(2, spec.sides)) * SceneGeometry.chairZone : 0)
        let pitchX = (round ? spec.diameter : spec.width) + chairs + spec.gap
        let pitchY = (round ? spec.diameter + chairs : spec.length) + spec.gap
        let perRow = max(1, spec.perRow)
        let rows = Int((Double(spec.count) / Double(perRow)).rounded(.up))
        let start = items.filter { $0.kind == .table_round || $0.kind == .table_rect }.count
        var created: [SceneItem] = []
        for k in 0..<spec.count {
            let row = k / perRow, col = k % perRow
            let point = CGPoint(x: center.x + (Double(col) - Double(perRow - 1) / 2) * pitchX, y: center.y - (Double(row) - Double(rows - 1) / 2) * pitchY)
            var item = SceneGeometry.newItem(round ? .table_round : .table_rect, at: point, rotation: stage?.rotation ?? 0, entry: nil, stageHeight: 0)
            item.params = round
                ? ["diameter": .number(spec.diameter), "seats": .number(Double(spec.seats))]
                : ["length": .number(spec.length), "width": .number(spec.width), "seats_per_side": .number(Double(spec.seatsPerSide)), "sides": .number(Double(spec.sides))]
            item.name = "Stół \(start + k + 1)"
            // Przejście inne niż w sali — własne przejście stołów (pierścienie pokażą to samo, co rozstaw).
            if abs(spec.gap - passage) > 0.005 {
                let own = min(SceneClearance.range.upperBound, max(SceneClearance.range.lowerBound, spec.gap))
                item.params["passage"] = .number((own * 100).rounded() / 100)
            }
            created.append(item)
        }
        apply(items + created)
    }

    /// Kształt sali bez rzutu (narożniki, łuki, kształty dodawane i odejmowane) z widoku albo panelu: na żywo, `commit` —
    /// koniec zmiany ze sprawdzeniem (nieprawidłowy kształt wraca do stanu sprzed zmiany) i jeden krok cofania.
    func setRoomShape(_ next: SceneRoom, commit: Bool) {
        guard payload?.plan == nil else { return }
        guard commit else {
            if roomBase == nil { roomBase = snapshot }
            room = next
            return
        }
        let before = roomBase ?? snapshot
        roomBase = nil
        let checked = next.checked()
        let withShapes = checked.room.map { SceneRoomShapes.checked(shapes, room: $0) }
        guard let valid = checked.room, withShapes?.error == nil else {
            room = before.room
            workspace?.error = checked.error ?? withShapes?.error
            return
        }
        guard valid != before.room else { room = valid; return }
        record(before)
        room = valid
    }

    /// Obszary sali z widoku (rysowanie, przesuwanie, rozmiar) albo panelu: na żywo, `commit` — koniec zmiany ze sprawdzeniem
    /// (nieprawidłowe — powrót do stanu sprzed zmiany) i jeden krok cofania.
    func setShapes(_ next: [SceneRoomShape], commit: Bool) {
        guard canEdit else { return }
        guard commit else {
            if roomBase == nil { roomBase = snapshot }
            shapes = next
            return
        }
        let before = roomBase ?? snapshot
        roomBase = nil
        let checked = SceneRoomShapes.checked(next, room: payload?.plan == nil ? room : nil)
        guard let valid = checked.shapes else {
            shapes = before.shapes
            workspace?.error = checked.error
            return
        }
        guard valid != before.shapes else { shapes = valid; return }
        record(before)
        shapes = valid
    }

    /// Sala bazowa znów prostokątem (bez narożników i łuków, wymiary obrysu); obszary zostają.
    func resetOutline() {
        guard let current = room, current.hasShape else { return }
        let b = current.baseBounds
        var next = current
        next.outline = nil; next.arcs = nil
        next.length = (Double(b.width) * 100).rounded() / 100
        next.width = (Double(b.height) * 100).rounded() / 100
        setRoomShape(next, commit: true)
    }

    /// „Dodaj” / „Odejmij” / „Część wspólna” z przycisku — obszar od razu widoczny, do przesunięcia na widoku.
    func addRoomShape(_ op: SceneRoomShape.Op, _ kind: SceneRoomShape.Kind) {
        guard canEdit else { return }
        guard shapes.count < SceneRoomShapes.maxCount else {
            workspace?.error = "Najwyżej \(SceneRoomShapes.maxCount) obszarów sali."
            return
        }
        setShapes(shapes + [SceneRoomShapes.new(op, kind, in: baseBounds, id: newShapeID())], commit: true)
    }

    func newShapeID() -> String { "k" + String(SceneGroups.newID().prefix(10)) }

    func updateRoomShape(_ id: String, _ change: (inout SceneRoomShape) -> Void) {
        guard let index = shapes.firstIndex(where: { $0.id == id }) else { return }
        var next = shapes
        change(&next[index])
        setShapes(next, commit: true)
    }

    /// Kolejność obszarów (działają po kolei, jak warstwy): o `delta` miejsc wcześniej (−) albo później (+).
    func moveRoomShape(_ id: String, by delta: Int) {
        guard canEdit, let from = shapes.firstIndex(where: { $0.id == id }) else { return }
        let to = from + delta
        guard shapes.indices.contains(to) else { return }
        var next = shapes
        next.swapAt(from, to)
        setShapes(next, commit: true)
    }

    func removeRoomShape(_ id: String) {
        setShapes(shapes.filter { $0.id != id }, commit: true)
    }

    func alignRoomShape(_ id: String, _ mode: SceneRoomShapes.Align) {
        let bounds = baseBounds
        updateRoomShape(id) { $0 = SceneRoomShapes.align($0, to: bounds, mode) }
    }

    /// Zmiana sali (rzut i części albo lokalizacja i sala z wymiarów): zapis razem z bieżącą sceną (niezapisane zmiany nie
    /// giną), ponowne wczytanie i przesunięcie elementów o różnicę środków starej i nowej sali (do zapisania).
    func changeVenue(_ venue: VisualizationVenueChoice) async {
        guard let workspace, let id = openedID else { return }
        let before = SceneGeometry.venueBounds(lines: lines, plan: payload?.plan, room: payload?.plan == nil ? room : nil)
        do {
            var body: [String: JSONValue] = [
                "planId": venue.planID.map(JSONValue.string) ?? JSONValue.null, "parts": .array(venue.parts.map(JSONValue.string)),
                "locationId": venue.locationID.map(JSONValue.string) ?? JSONValue.null,
            ]
            if let room = venue.room { body["room"] = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(room)) }
            let scene = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(currentDoc))
            let base = revision
            let reply = try await workspace.withPending("Zmieniam salę…") {
                try await self.post("update", ["id": .string(id), "revision": .number(Double(base)), "venue": .object(body), "scene": scene])
            }
            revision = Int(reply["revision"]?.number ?? Double(revision))
            await loadDetail(id, keepItems: false)
            var shifted = false
            if let before, !items.isEmpty || !shapes.isEmpty,
               let after = SceneGeometry.venueBounds(lines: lines, plan: payload?.plan, room: payload?.plan == nil ? room : nil) {
                let dx = Double(after.midX - before.midX), dy = Double(after.midY - before.midY)
                if abs(dx) > 0.01 || abs(dy) > 0.01 {
                    if let manual = axisSetting {
                        axisSetting = SceneAxis(x: ((manual.x + dx) * 1000).rounded() / 1000, y: ((manual.y + dy) * 1000).rounded() / 1000, rotation: manual.rotation)
                    }
                    apply(items.map { item in
                        var next = item
                        next.x = ((item.x + dx) * 1000).rounded() / 1000
                        next.y = ((item.y + dy) * 1000).rounded() / 1000
                        return next
                    })
                    // Obszary sali przesuwają się razem z elementami.
                    shapes = shapes.map { shape in
                        var next = shape
                        next.x = ((shape.x + dx) * 1000).rounded() / 1000
                        next.y = ((shape.y + dy) * 1000).rounded() / 1000
                        return next
                    }
                    shifted = true
                }
            }
            workspace.succeed(shifted ? "Sala zmieniona — elementy przesunięte do nowej sali (zapisz zmiany)" : "Sala zmieniona")
        } catch {
            workspace.error = failureText(error, "Nie udało się zmienić sali.")
        }
    }

    // MARK: Oś symetrii, przejścia

    /// Środek sali (oś bez sceny, „Środek sali”).
    var venueCenter: CGPoint {
        guard let b = SceneGeometry.venueBounds(lines: lines, plan: payload?.plan, room: payload?.plan == nil ? room : nil) else { return .zero }
        return CGPoint(x: b.midX, y: b.midY)
    }

    /// Oś symetrii: ręczna albo oś sceny (bez sceny — środek sali).
    var axis: (axis: SceneAxis, manual: Bool) { SceneLayout.axis(items: items, manual: axisSetting, fallback: venueCenter) }

    var passage: Double { clearanceSetting ?? SceneClearance.standard }

    /// Pierścienie przejść i kolizje (warstwa „Przejścia”, panel stołu).
    var clearance: (rings: [SceneLayout.Ring], conflicts: Int) {
        SceneLayout.clearance(items, entry: { item in item.equipmentId.flatMap { self.catalog[$0]?.catalog } }, passage: passage, walls: wallSegments)
    }

    /// Przejście wokół stołu, bufetu albo bloku krzeseł: własne (w zakresie przejść) albo `nil` — jak w sali.
    func setPassage(_ id: String, _ value: Double?) {
        guard canEdit else { return }
        update(id) { item in
            guard let value, value.isFinite else { item.params["passage"] = nil; return }
            let clamped = min(SceneClearance.range.upperBound, max(SceneClearance.range.lowerBound, value))
            item.params["passage"] = .number((clamped * 100).rounded() / 100)
        }
    }

    func setAxis(_ next: SceneAxis?) {
        guard canEdit else { return }
        axisSetting = next.map { SceneAxis(x: ($0.x * 1000).rounded() / 1000, y: ($0.y * 1000).rounded() / 1000, rotation: SceneGeometry.normalize($0.rotation)) }
    }

    /// Podłoga sali (`nil` — jasna, bez wzoru).
    func setFloor(_ next: SceneFloor?) {
        guard canEdit else { return }
        floorSetting = next
    }

    // MARK: Światła (u413)

    /// Światła w widoku: zapisane w scenie, bez prawa zmian — przełączone w tym widoku.
    var lighting: SceneLighting { (canEdit ? nil : viewLighting) ?? lightingSetting ?? .standard }

    /// Włączenie świateł, światło sali i dym: z prawem zmian — w scenie (zapis), bez — tylko w tym widoku.
    func setLighting(_ next: SceneLighting) {
        if canEdit { lightingSetting = next.saved } else { viewLighting = next }
    }

    /// Światło zaznaczonych urządzeń (panel): na żywo (suwak) i jeden krok cofania na końcu (`finished`).
    func setFixtureLight(_ ids: Set<String>, finished: Bool, _ change: (inout FixtureLight) -> Void) {
        guard canEdit else { return }
        var next = items
        for index in next.indices where ids.contains(next[index].id) && next[index].kind == .fixture {
            let entry = next[index].equipmentId.flatMap { catalog[$0]?.catalog }
            var light = SceneLights.light(next[index], entry)
            change(&light)
            SceneLights.apply(light, to: &next[index], entry: entry)
        }
        drag(next, finished: finished)
    }

    /// Gobo urządzeń (u423): zmiana na żywo (suwak obrotu) albo z krokiem cofania; tylko głowy spot / beam.
    func setFixtureGobo(_ ids: Set<String>, finished: Bool, _ change: (inout FixtureGobo?) -> Void) {
        guard canEdit else { return }
        var next = items
        for index in next.indices where ids.contains(next[index].id) && next[index].kind == .fixture {
            let entry = next[index].equipmentId.flatMap { catalog[$0]?.catalog }
            guard SceneGobos.capable(next[index].params["type"]?.string, look: SceneStructures.look(entry)) else { continue }
            var gobo = SceneGobos.gobo(next[index], entry)
            change(&gobo)
            SceneGobos.apply(gobo, to: &next[index])
        }
        drag(next, finished: finished)
    }

    /// Własne gobo (u423): obraz z dysku (do 512 px) do magazynu wizualizacji i gobo zaznaczonych głów.
    func placeGobo(_ ids: Set<String>, url: URL) async {
        guard canEdit, let workspace, let id = openedID else { return }
        do {
            let reply = try await workspace.withPending("Wgrywanie gobo…") { () async throws -> (path: String, png: Data, link: String?) in
                guard let png = await Task.detached(priority: .userInitiated, operation: { SceneGraphicFile.preparedPNG(url, maxPixels: SceneGobos.maxPixels) }).value else {
                    throw NativeFailure(status: 415, message: "„\(url.lastPathComponent)” nie jest obrazem.", fieldErrors: [:])
                }
                let reply = try await self.postGraphic(id, png: png)
                guard let path = reply["path"]?.text.nonEmpty else { throw AppError.invalidResponse }
                return (path, png, reply["url"]?.text.nonEmpty)
            }
            guard openedID == id else { return }
            if let image = SceneGraphicFile.image(reply.png) { graphicImages[reply.path] = image }
            if let address = reply.link, let link = URL(string: address) { graphicURLs[reply.path] = link }
            setFixtureGobo(ids, finished: true) { current in
                current = FixtureGobo(key: reply.path, angle: current?.angle ?? 0, invert: current?.invert ?? false)
            }
            workspace.succeed("Gobo gotowe — włącz światła, by je zobaczyć, i zapisz wizualizację")
        } catch {
            workspace.error = failureText(error, "Nie udało się wgrać gobo.")
        }
    }

    /// Koniec zmiany światła na żywo (puszczony suwak, wybrany kolor) — jeden krok cofania; bez zmiany na żywo — nic.
    func finishFixtureLight() {
        guard canEdit, dragBase != nil else { return }
        drag(items, finished: true)
    }

    /// Linia odniesienia (`nil` — bez linii, zdejmuje też jej zaznaczenie).
    func setReference(_ next: SceneReference?) {
        guard canEdit else { return }
        referenceSetting = next
        if next == nil { referenceSelected = false }
    }

    /// Zaznacza linię odniesienia (u541) — bez zaznaczonych elementów.
    func selectReference() {
        guard referenceSetting != nil else { return }
        selection = []
        referenceSelected = true
    }

    /// Element w poprzek linii odniesienia tak, by jego najbliższa krawędź była `value` m od niej.
    func setReferenceDistance(_ id: String, _ value: Double) {
        guard canEdit, value.isFinite, let ref = referenceSetting, let item = items.first(where: { $0.id == id }),
              !refuseLocked([id], "przesunąć") else { return }
        let now = SceneReferenceLine.distance(item, entry(item), ref).nearest
        let n = SceneReferenceLine.normal(ref)
        let shift = value - now
        guard abs(shift) > 0.0005 else { return }
        update(id) { item in
            item.x = ((item.x + n.x * shift) * 1000).rounded() / 1000
            item.y = ((item.y + n.y * shift) * 1000).rounded() / 1000
        }
    }

    func setClearance(_ value: Double) {
        guard canEdit, value.isFinite else { return }
        let clamped = min(SceneClearance.range.upperBound, max(SceneClearance.range.lowerBound, (value * 100).rounded() / 100))
        guard clamped != clearanceSetting else { return }
        clearanceSetting = clamped
    }

    // MARK: Zaznaczenie i grupy

    private func entry(_ item: SceneItem) -> SceneCatalogEntry? { item.equipmentId.flatMap { catalog[$0]?.catalog } }

    /// Element do zaznaczania w bieżącym trybie (sala: słupy, okna, drzwi; aranżacja: reszta).
    func allowed(_ item: SceneItem) -> Bool { item.kind.roomElement == (editorMode == .room) }

    /// Zmiana trybu: zaznaczenie i rysowanie od nowa (elementy drugiego trybu są zablokowane).
    func setEditorMode(_ mode: VisualizationEditorMode) {
        guard mode != editorMode else { return }
        editorMode = mode
        selection = []
        drawKind = nil
    }

    /// Element z listy w bieżącym trybie (grupa z elementami sali i aranżacji — bez tych drugich).
    private func inMode(_ ids: [String]) -> Set<String> {
        let allowedIDs = Set(items.filter { allowed($0) }.map(\.id))
        return Set(ids.filter { allowedIDs.contains($0) })
    }

    /// Kliknięcie elementu: zaznacza całą najwyższą grupę albo sam element (w trybie „Sala” — zawsze sam element).
    func selectUnit(of id: String) {
        selection = inMode(editorMode == .room ? [id] : SceneGroups.clickSelection(items, id))
    }

    /// ⌘ / ⇧ + kliknięcie: dodaje albo odejmuje element (całą najwyższą grupę).
    func toggleUnit(_ id: String) {
        let unit = inMode(editorMode == .room ? [id] : SceneGroups.clickSelection(items, id))
        if unit.allSatisfy({ selection.contains($0) }) {
            selection.subtract(unit)
        } else {
            selection.formUnion(unit)
        }
    }

    func selectAll() { selection = inMode(items.map(\.id)) }

    /// Sam element (np. wiersz w „Adresy DMX”).
    func selectOnly(_ id: String) { selection = inMode([id]) }

    // MARK: Adresy DMX (u408)

    /// Patch urządzeń oświetleniowych sceny (panel „Adresy DMX”, pola adresu w panelu urządzenia).
    var dmxRows: [SceneDmx.Row] { SceneDmx.rows(items, entry: entry) }

    /// Adres DMX urządzenia (`nil` — bez adresu); cofanie ⌘Z.
    func setDmx(_ id: String, _ patch: DmxPatch?) {
        guard canEdit else { return }
        update(id) { SceneDmx.apply(patch, to: &$0) }
    }

    /// Pierwszy wolny adres dla urządzenia (z pominięciem adresów pozostałych); brak miejsca — komunikat w pasku.
    func freeDmx(for id: String) -> DmxPatch? {
        let patch = SceneDmx.freePatch(items, entry: entry, id: id)
        if patch == nil { workspace?.snack = Snack(kind: .info, text: "Brak wolnego miejsca na to urządzenie do uniwersum \(SceneDmx.universes).") }
        return patch
    }

    /// Adresowanie po kolei: wszystkie od 1.001 albo tylko urządzenia bez adresu (i z adresem do poprawy).
    func autoPatchDmx(_ mode: SceneDmx.PatchMode) {
        guard canEdit else { return }
        let result = SceneDmx.autoPatch(items, entry: entry, mode: mode)
        guard result.patched + result.left > 0 else {
            workspace?.snack = Snack(kind: .info, text: "Wszystkie urządzenia mają już adresy.")
            return
        }
        apply(result.items)
        if result.left > 0 {
            workspace?.snack = Snack(kind: .info, text: "Zaadresowano \(result.patched), bez miejsca: \(result.left).")
        } else {
            workspace?.succeed("Zaadresowano urządzeń: \(result.patched)")
        }
    }

    /// Wszystkie urządzenia bez adresów (cofanie ⌘Z).
    func clearDmx() {
        guard canEdit else { return }
        apply(SceneDmx.cleared(items))
    }

    /// Lista adresów do schowka (kolumny rozdzielone tabulatorem — konsola, arkusz).
    func copyDmxList(_ rows: [SceneDmx.Row]) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(SceneDmx.listText(rows), forType: .string)
        workspace?.succeed("Lista adresów DMX w schowku")
    }

    func dmxFieldError() {
        workspace?.snack = Snack(kind: .error, text: "Adres DMX: uniwersum od 1 do \(SceneDmx.universes), adres od 1 do \(SceneDmx.channels).")
    }

    var units: [SceneGroups.Unit] { SceneGroups.units(items, selection) }

    /// Zaznaczenie słowami: „Grupa 1” (5 el.), „Stół 3”, „4 elementy”.
    var selectionTitle: String {
        let list = units
        if list.count == 1, list[0].group {
            let name = groupNames[list[0].key] ?? "Grupa"
            return "„\(name)” (\(list[0].items.count) el.)"
        }
        if selection.count == 1, let id = selection.first, let item = items.first(where: { $0.id == id }) { return "„\(item.name)”" }
        return SceneGroups.elementsLabel(selection.count)
    }

    private func notice(_ text: String) {
        workspace?.snack = Snack(kind: .info, text: text)
    }

    func group() {
        guard canEdit else { return }
        let id = SceneGroups.newID()
        switch SceneGroups.group(items, selection, id: id) {
        case .failure(let text):
            notice(text)
        case .items(let next):
            groupNames[id] = SceneGroups.nextName(SceneGroups.usedNames(items, groupNames))
            apply(next)
        }
    }

    // MARK: Szybkie łączenie (u425, od u429 jak `linkPair` i „quickLink” w CRM)

    /// Odstęp obrysów na rzucie [m], do którego dwa zaznaczone elementy (albo grupy) leżą przy sobie — wtedy ikona powiązania
    /// (u429; 20 cm — lampa przy rampie, wazon na stole).
    static let linkNear = 0.2

    private static func ring(_ shape: SceneShape) -> [CGPoint] {
        switch shape {
        case .polygon(let points): return points
        case .circle(let center, let radius, _):
            return (0..<24).map { k in
                let a = Double(k) * .pi / 12
                return CGPoint(x: Double(center.x) + cos(a) * radius, y: Double(center.y) + sin(a) * radius)
            }
        }
    }

    private static func inside(_ p: CGPoint, _ ring: [CGPoint]) -> Bool {
        var result = false
        var j = ring.count - 1
        for i in ring.indices {
            let a = ring[i], b = ring[j]
            if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { result.toggle() }
            j = i
        }
        return result
    }

    private static func segment(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> Double {
        let dx = Double(b.x - a.x), dy = Double(b.y - a.y)
        let l2 = dx * dx + dy * dy
        let t = l2 > 0 ? min(1, max(0, (Double(p.x - a.x) * dx + Double(p.y - a.y) * dy) / l2)) : 0
        return hypot(Double(p.x) - (Double(a.x) + t * dx), Double(p.y) - (Double(a.y) + t * dy))
    }

    /// Najmniejsza odległość obrysów na rzucie [m]; 0 — zachodzą na siebie.
    static func shapeGap(_ a: SceneShape, _ b: SceneShape) -> Double {
        let ra = ring(a), rb = ring(b)
        if ra.contains(where: { inside($0, rb) }) || rb.contains(where: { inside($0, ra) }) { return 0 }
        var best = Double.infinity
        for p in ra { for i in rb.indices { best = min(best, segment(p, rb[i], rb[(i + 1) % rb.count])) } }
        for p in rb { for i in ra.indices { best = min(best, segment(p, ra[i], ra[(i + 1) % ra.count])) } }
        return best
    }

    /// Szybkie łączenie (od u429 tylko z zaznaczenia, jak `linkPair` w CRM): zaznaczone dokładnie dwie jednostki (elementy albo
    /// najwyższe grupy), bez elementów sali, obrysy najwyżej `linkNear` od siebie — para (po jednym elemencie z jednostki).
    func linkPair() -> (String, String)? {
        var units: [String: [SceneItem]] = [:]
        var order: [String] = []
        for item in items where selection.contains(item.id) {
            if item.kind.roomElement { return nil }
            let key = SceneGroups.path(item).first ?? "item:\(item.id)"
            if units[key] == nil { order.append(key) }
            units[key, default: []].append(item)
        }
        guard order.count == 2, let first = units[order[0]], let second = units[order[1]], let a = first.first, let b = second.first else { return nil }
        let shapes = second.map { SceneGeometry.shape($0, entry($0)) }
        let near = first.contains { one in
            let shape = SceneGeometry.shape(one, entry(one))
            return shapes.contains { Self.shapeGap(shape, $0) <= Self.linkNear }
        }
        return near ? (a.id, b.id) : nil
    }

    /// Option + przeciągnięcie (u428, jak w Illustratorze i `dragCopy` w CRM): kopie w miejscu oryginałów (zmiana na żywo — po
    /// puszczeniu jeden krok cofania razem z przesunięciem), zaznaczone kopie; zwraca element → kopia.
    func dragCopy(_ ids: [String]) -> [String: String]? {
        guard canEdit else { return nil }
        let result = SceneGroups.duplicateInPlace(items, Set(ids), names: groupNames)
        guard !result.created.isEmpty else { return nil }
        groupNames = result.names
        drag(result.items, finished: false)
        selection = Set(result.created)
        return result.map
    }

    /// Szybkie łączenie: dwa stykające się elementy w jedną grupę (razem z grupami, do których należą); zaznaczona nowa grupa.
    func quickLink(_ a: String, _ b: String) {
        guard canEdit, let workspace else { return }
        let ids = Array(Set(SceneGroups.clickSelection(items, a) + SceneGroups.clickSelection(items, b)))
        let id = SceneGroups.newID()
        switch SceneGroups.group(items, Set(ids), id: id) {
        case .failure(let text):
            notice(text)
        case .items(let next):
            let name = SceneGroups.nextName(SceneGroups.usedNames(items, groupNames))
            groupNames[id] = name
            // Kotwiczenie (u430): lampa na wierzchu wieży, urządzenie pod kratownicą — przesuwa się element razem ze swoją grupą.
            var linked = next
            var text = "Połączone w „\(name)” — przesuwają się razem. „Rozgrupuj” w panelu zaznaczenia."
            // Scenografia (u523): para z najbliższych sobie elementów obu jednostek (bok do boku, góra na boku pod nią).
            let unitA = SceneGroups.clickSelection(items, a), unitB = SceneGroups.clickSelection(items, b)
            // Dwie lampy na statywach (u529): wyższa staje w wolnym gnieździe płyty za niższą — jedna płyta, dwie sztyce.
            if let lampA = next.first(where: { unitA.contains($0.id) && SceneStand.onStand($0) }),
               let lampB = next.first(where: { unitB.contains($0.id) && SceneStand.onStand($0) }),
               let plate = SceneStand.link(lampA, lampB, next) {
                let guestUnit = unitA.contains(plate.guestId) ? unitA : unitB
                let hostUnit = guestUnit == unitA ? unitB : unitA
                let moved = hostUnit.contains(plate.guestId) ? Set([plate.guestId]) : Set(guestUnit).subtracting(hostUnit)
                if lockedAmong(moved).isEmpty {
                    linked = next.map { item in
                        var copy = item
                        if moved.contains(item.id) {
                            copy.x = ((item.x + plate.dx) * 1000).rounded() / 1000
                            copy.y = ((item.y + plate.dy) * 1000).rounded() / 1000
                        }
                        if item.id == plate.guestId {
                            copy.params["stand_host"] = .text(plate.hostId)
                            copy.params["stand_socket"] = .number(Double(plate.socket))
                        }
                        return copy
                    }
                    let guestName = next.first(where: { $0.id == plate.guestId })?.name ?? ""
                    let hostName = next.first(where: { $0.id == plate.hostId })?.name ?? ""
                    let socket = SceneStand.sockets.first(where: { $0.value == plate.socket })?.label ?? ""
                    text = "Połączone w „\(name)”: „\(guestName)” na płycie „\(hostName)”, w gnieździe \(socket) — przesuwają się razem."
                }
                apply(linked)
                selection = Set(ids)
                workspace.succeed(text)
                return
            }
            // Kratownice (u526): złącze do złącza — przesuwana jednostka obraca się i dosuwa ścianą do złącza drugiej.
            let itemsA = next.filter { unitA.contains($0.id) }, itemsB = next.filter { unitB.contains($0.id) }
            // Plakaty (u557): krawędź do krawędzi, fronty w linii, górne krawędzie równo; na statywach — wspólny statyw na styku.
            if let join = SceneBanner.link(itemsA, itemsB) {
                let stays = Set(unitA.contains(join.fixedID) ? unitA : unitB)
                let moved = Set(stays == Set(unitA) ? unitB : unitA).subtracting(stays)
                if lockedAmong(moved).isEmpty {
                    linked = next.map { item in
                        var copy = item
                        if moved.contains(item.id) {
                            copy.x = ((item.x + join.dx) * 1000).rounded() / 1000
                            copy.y = ((item.y + join.dy) * 1000).rounded() / 1000
                            copy.z = ((item.z + join.dz) * 1000).rounded() / 1000
                        }
                        for (key, value) in join.params[item.id] ?? [:] { copy.params[key] = value }
                        return copy
                    }
                    let movedName = next.first(where: { $0.id == join.id })?.name ?? ""
                    text = "Połączone w „\(name)”: „\(movedName)” \(join.text) — przesuwają się razem."
                }
                apply(linked)
                selection = Set(ids)
                workspace.succeed(text)
                return
            }
            if let joint = SceneTower.link(itemsA, itemsB, items: next, entry: { self.entry($0) }) {
                let stays = Set(joint.moveB ? unitA : unitB)
                let moved = Set(joint.moveB ? unitB : unitA).subtracting(stays)
                if lockedAmong(moved).isEmpty {
                    linked = SceneTower.moveUnit(next, moved, joint)
                    let movedName = next.first(where: { $0.id == joint.id })?.name ?? ""
                    text = "Połączone w „\(name)”: \(movedName) \(joint.text) — przesuwają się razem."
                }
                apply(linked)
                selection = Set(ids)
                workspace.succeed(text)
                return
            }
            let trusses = itemsA.contains { $0.kind == .truss } && itemsB.contains { $0.kind == .truss }
            let pair = SceneScenery.closest(next.filter { unitA.contains($0.id) }, next.filter { unitB.contains($0.id) })
            if let first = pair?.0 ?? next.first(where: { $0.id == a }), let second = pair?.1 ?? next.first(where: { $0.id == b }),
               let anchor = SceneTower.anchor(first, second, entry: { self.entry($0) }) {
                let movedUnit = unitA.contains(anchor.id) ? unitA : unitB
                let fixed = Set(movedUnit == unitA ? unitB : unitA)
                let moved = Set(movedUnit).subtracting(fixed)
                // Zablokowane (u461) zostają na miejscu — bez dosunięcia, samo połączenie.
                if lockedAmong(moved).isEmpty {
                    linked = next.map { item in
                        guard moved.contains(item.id) else { return item }
                        var copy = item
                        copy.x = ((item.x + anchor.dx) * 1000).rounded() / 1000
                        copy.y = ((item.y + anchor.dy) * 1000).rounded() / 1000
                        copy.z = ((item.z + anchor.dz) * 1000).rounded() / 1000
                        // Telewizor na kratownicy (u578) obraca się ekranem od kratownicy (szerokość wzdłuż rury).
                        if item.id == anchor.id, let rotation = anchor.rotation { copy.rotation = rotation }
                        return copy
                    }
                    let movedName = linked.first(where: { $0.id == anchor.id })?.name ?? ""
                    text = "Połączone w „\(name)”: \(movedName) \(anchor.text) — przesuwają się razem."
                }
            } else if trusses {
                text = "Połączone w „\(name)” bez dosunięcia — kratownice nie mają wolnych, pasujących do siebie złączy."
            }
            apply(linked)
            selection = Set(ids)
            workspace.succeed(text)
        }
    }

    /// Na sztycy subwoofera (u446, jak `placeRider` w CRM): wybrany głośnik z katalogu (LINA — na uchwycie U albo jarzmie) zastępuje
    /// to, co stało na sztycy — w osi sztycy, w grupie z subwooferem (jak szybkie łączenie); `nil` — zdejmuje. Subwoofer zostaje zaznaczony.
    func placeOnPole(_ subId: String, value: String?) {
        guard canEdit, value != "other" else { return }
        let choice = value.flatMap { v in ScenePole.riderChoices(fullCatalog).first(where: { $0.value == v }) }
        let entry = choice.flatMap { c in fullCatalog.first(where: { $0.equipmentId == c.equipmentId }) }
        if let entry { catalog[entry.equipmentId] = entry }
        let groupId = SceneGroups.newID()
        let result = ScenePole.place(items, subId: subId, entry: { self.entry($0) }, choice: choice, catalog: entry, groupId: groupId)
        if result.created { groupNames[groupId] = SceneGroups.nextName(SceneGroups.usedNames(items, groupNames)) }
        apply(result.items)
        // Ze stosu paneli grupy (u461) — zaznaczenie grupy zostaje (z nowym elementem na sztycy), inaczej — subwoofer.
        if selection.count > 1 && selection.contains(subId) {
            selection = Set(SceneGroups.clickSelection(result.items, subId))
        } else {
            selectedID = subId
        }
    }

    /// Schody przy scenie (u449, jak w CRM): schody z magazynu pasujące do wysokości sceny, na środku wybranego boku, w grupie ze sceną.
    func addStageStairs(_ stageId: String, side: SceneStage.StairsSide) {
        guard canEdit, let stage = items.first(where: { $0.id == stageId }),
              let pick = SceneStage.stairsEntry(fullCatalog, height: SceneStage.height(stage)) else { return }
        catalog[pick.entry.equipmentId] = pick.entry
        let groupId = SceneGroups.newID()
        let result = SceneStage.addStairs(items, stageId: stageId, side: side, entry: pick.entry, groupId: groupId)
        if result.created { groupNames[groupId] = SceneGroups.nextName(SceneGroups.usedNames(items, groupNames)) }
        apply(result.items)
        // Ze stosu paneli grupy (u461) — zaznaczenie grupy zostaje (ze schodami).
        if selection.count > 1 && selection.contains(stageId) {
            selection = Set(SceneGroups.clickSelection(result.items, stageId))
        } else {
            selectedID = stageId
        }
    }

    /// Schody z magazynu do sceny (u449): pasujące do jej wysokości; `nil` — brak schodów w katalogu.
    func stageStairs(_ stage: SceneItem) -> (entry: SceneCatalogItem, fits: Bool)? {
        SceneStage.stairsEntry(fullCatalog, height: SceneStage.height(stage))
    }

    /// Miejsce przed sceną i za nią do ścian sali (u465, panel sceny).
    func stageRoom(_ stage: SceneItem) -> (front: Double?, back: Double?) { SceneLayout.stageRoom(stage, walls: wallSegments) }

    /// Odwrócenie przodu sceny (u465, jak w CRM): scena w miejscu (przód na drugiej krawędzi), jej grupa razem z nią, głośniki,
    /// ekrany, stanowiska DJ i krzesła — przodem do nowej widowni. Jeden krok cofania.
    func flipStageFront(_ stageId: String) {
        guard canEdit, !refuseLocked([stageId], "odwrócić"), let result = SceneGroups.flipStage(items, stageId: stageId) else { return }
        apply(result.items)
        workspace?.snack = Snack(kind: .success, text: SceneGroups.stageFlipText(result, manualAxis: axisSetting != nil))
    }

    /// Co stoi na sztycy subwoofera (u446): wartość wyboru (`other` — inny element z szybkiego łączenia, pusty — nic).
    func poleRiderValue(_ sub: SceneItem) -> String {
        guard ScenePole.pole(sub, entry(sub)) != nil else { return "" }
        let on = poleRider(sub)
        return ScenePole.riderValue(on) ?? (on != nil ? "other" : "")
    }

    /// Element stojący na sztycy subwoofera (u459: LINA na uchwycie — liczba i kąty w panelu subwoofera) i jego karta.
    func poleRider(_ sub: SceneItem) -> SceneItem? {
        guard let p = ScenePole.pole(sub, entry(sub)) else { return nil }
        let ids = ScenePole.riders(items, sub, top: p.top)
        return items.first(where: { ids.contains($0.id) })
    }

    func catalogEntry(_ item: SceneItem) -> SceneCatalogEntry? { entry(item) }

    /// „Statyw Gravity” z palety (u425, jak w CRM): zaznaczone urządzenia oświetleniowe i głośniki na statywie (jak „Mocowanie”);
    /// subwoofery (u440) — nie. Funkcja zniknęła przy u428 razem z dawnym `linkPartner` — przywrócona w u432.
    func standSelected() {
        guard canEdit, let workspace else { return }
        let chosen = items.filter { selection.contains($0.id) && ($0.kind == .fixture || $0.kind == .speaker) }
        let subs = Set(chosen.filter { item in
            let entry = item.equipmentId.flatMap { catalog[$0]?.catalog }
            return item.kind == .speaker && !SceneSubwoofer.allowed(entry).contains(where: { $0.value == "stand" })
        }.map(\.id))
        let targets = Set(chosen.map(\.id)).subtracting(subs)
        guard !targets.isEmpty else {
            workspace.snack = Snack(kind: .info, text: subs.isEmpty
                ? "Zaznacz urządzenie oświetleniowe albo głośnik — statyw Gravity stanie pod nim (Mocowanie: „Na statywie Gravity”)."
                : "Subwoofera nie stawia się na statywie Gravity — stoi na podłodze (podwiesić można tylko subwoofer z olinowaniem).")
            return
        }
        var next = items
        for index in next.indices where targets.contains(next[index].id) {
            // Urządzenie — jak wybór „Na statywie Gravity” w panelu (u529: sztyca dobrana do wysokości i karty płyty i sztycy z magazynu;
            // belka LED, u533: pionowo przed sztycą).
            if next[index].kind == .fixture {
                SceneStand.setMount(&next[index], "stand", size: entry(next[index])?.size, cards: standCards)
                continue
            }
            next[index].params["stack"] = .text("stand")
            if !SceneStructures.Gravity.range.contains(next[index].z) { next[index].z = 1.8 }
        }
        apply(next)
        let skipped = subs.isEmpty ? "" : " Subwoofery zostają na podłodze."
        let count = "\(targets.count) \(targets.count == 1 ? "element" : "elementy")"
        workspace.succeed("Na statywie Gravity: \(count) — wysokość statywu w polu „Wysokość”." + skipped)
    }

    func ungroup() {
        guard canEdit else { return }
        switch SceneGroups.ungroup(items, selection) {
        case .failure(let text): notice(text)
        case .items(let next): apply(next)
        }
    }

    /// Rozwiązanie jednej grupy z listy „Grupy” (elementy zostają).
    func dissolve(_ group: String) {
        guard canEdit else { return }
        apply(SceneGroups.dissolve(items, [group]))
    }

    func renameGroup(_ group: String, _ name: String) {
        guard canEdit else { return }
        let clean = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(SceneGroups.nameLimit))
        groupNames[group] = clean.isEmpty ? "Grupa" : clean
    }

    func selectGroup(_ group: String) { selection = inMode(SceneGroups.members(items, group)) }

    func align(_ mode: SceneGroups.AlignMode) {
        guard canEdit, !refuseLocked(selection, "wyrównać"),
              let next = SceneGroups.align(items, selection, mode, axis: axis.axis, entry: entry) else { return }
        apply(next)
    }

    func distribute(across: Bool) {
        guard canEdit, !refuseLocked(selection, "rozmieścić"),
              let next = SceneGroups.distribute(items, selection, across: across, axis: axis.axis, entry: entry) else { return }
        apply(next)
    }

    func centerSelection() {
        guard canEdit, !refuseLocked(selection, "przesunąć"),
              let next = SceneGroups.centerOnAxis(items, selection, axis: axis.axis, entry: entry) else { return }
        apply(next)
    }

    func rotateSelection(by delta: Double) {
        guard canEdit, !selection.isEmpty, !refuseLocked(selection, "obrócić") else { return }
        apply(SceneGroups.rotate(items, selection, by: delta, entry: entry))
    }

    /// Przesunięcie całego zaznaczenia o wartość (u554, panel „Zaznaczenie”): na rzucie i w górę — układ elementów zostaje.
    func moveSelection(dx: Double, dy: Double, dz: Double) {
        guard canEdit, !selection.isEmpty, !refuseLocked(selection, "przesunąć") else { return }
        apply(SceneGroups.move(items, selection, dx: dx, dy: dy, dz: dz))
    }

    /// Środek zaznaczenia na rzucie i najniższa wysokość (u554).
    var selectionPlacement: (x: Double, y: Double, z: Double?)? { SceneGroups.placement(items, selection, entry: entry) }

    /// Ile zaznaczonych elementów ma wysokość do zmiany (bez stołów, sceny, krzeseł…).
    var liftableCount: Int { items.filter { selection.contains($0.id) && !SceneKind.lockedHeight.contains($0.kind) }.count }

    // MARK: Blokada (u461, jak w CRM)

    /// Zablokowane elementy wśród `ids`.
    func lockedAmong(_ ids: Set<String>) -> [SceneItem] { items.filter { $0.isLocked && ids.contains($0.id) } }

    /// Zablokowane wśród `ids` — komunikat i `true` (przesunięcie, obrót, usunięcie się nie odbywa).
    @discardableResult
    func refuseLocked(_ ids: Set<String>, _ verb: String) -> Bool {
        let locked = lockedAmong(ids)
        guard !locked.isEmpty else { return false }
        notice(locked.count == 1 ? "„\(locked[0].name)” jest zablokowany — odblokuj kłódkę, aby \(verb)."
               : "W zaznaczeniu są zablokowane elementy (\(locked.count)) — odblokuj kłódkę, aby \(verb).")
        return true
    }

    /// Kłódka na elementach `ids` (włączona albo wyłączona) — jeden krok cofania.
    func setLocked(_ ids: Set<String>, _ locked: Bool) {
        guard canEdit else { return }
        var next = items
        for index in next.indices where ids.contains(next[index].id) { next[index].locked = locked ? true : nil }
        apply(next)
    }

    private func applyCopies(_ result: SceneGroups.CopyResult?) {
        guard let result else { return }
        groupNames = result.names
        apply(result.items)
        selection = Set(result.created)
    }

    /// Kopia zaznaczenia obok (⌘D, „Powiel obok”).
    func duplicateSelection() { duplicateItems(selection) }

    /// Kopia elementów `ids` obok (zaznaczenie albo — u461 — element w stosie paneli grupy).
    func duplicateItems(_ ids: Set<String>) {
        guard canEdit, !ids.isEmpty else { return }
        applyCopies(SceneGroups.duplicateNearby(items, ids, names: groupNames))
    }

    /// Kopia zaznaczenia po drugiej stronie osi (położenie i kierunek odbite).
    func mirrorSelection() { mirrorItems(selection) }

    /// Kopia elementów `ids` po drugiej stronie osi (zaznaczenie albo — u461 — element w stosie paneli grupy).
    func mirrorItems(_ ids: Set<String>) {
        guard canEdit, !ids.isEmpty else { return }
        applyCopies(SceneGroups.mirror(items, ids, names: groupNames, axis: axis.axis))
    }

    /// „Powiel…”: kilka kopii zaznaczenia obok siebie (kierunek względem sceny, odstęp między obrysami).
    func repeatSelection(copies: Int, direction: SceneGroups.Direction, gap: Double) {
        guard canEdit, !selection.isEmpty else { return }
        applyCopies(SceneGroups.duplicate(items, selection, names: groupNames, copies: copies, direction: direction, gap: gap,
                                          axis: axis.axis, entry: entry))
    }

    // MARK: Biblioteka grup

    /// Biblioteka grup i wpisy katalogu dla sprzętu w niej (bez migracji albo bez dostępu — bez sekcji „Zapisane grupy”).
    func loadBlocks() async {
        struct Reply: Decodable {
            let blocks: [SceneBlock]
            let catalog: [String: SceneCatalogItem]?
            let canCreate: Bool?
            let unavailable: Bool?
        }
        guard let data = try? await get(["op": "blocks"]), let reply = try? JSONDecoder().decode(Reply.self, from: data),
              reply.unavailable != true else {
            blocks = nil
            canSaveBlocks = false
            return
        }
        for (id, item) in reply.catalog ?? [:] where catalog[id] == nil { catalog[id] = item }
        blocks = reply.blocks
        canSaveBlocks = reply.canCreate ?? false
    }

    /// Komplet scenografii (u523, jak `insertScenerySet` w CRM): „Backdrop Gatsby” w grupach (bok lewy, bok prawy, góra nad
    /// ekranem) względem osi tej wizualizacji, środek w punkcie; spód na podłodze albo na scenie pod tym punktem.
    func insertScenerySet(at point: CGPoint) {
        guard canEdit else { return }
        let placed = SceneGroups.placeBlock(SceneScenery.gatsbySet(), at: point, axis: axis.axis, names: groupNames)
        let base = SceneGeometry.surfaceTop(Double(point.x), Double(point.y), items: items)
        groupNames = placed.names
        apply(items + placed.items.map { item in
            var copy = item
            copy.z = ((item.z + base) * 1000).rounded() / 1000
            return copy
        })
        selection = Set(placed.created)
    }

    /// Rząd plakatów (u557, jak `insertBannerRow` w CRM): N plakatów 2 × 3 m obok siebie ze wspólnymi statywami na stykach, w grupie,
    /// względem osi tej wizualizacji (fronty do sali), środek w punkcie; karty statywu z magazynu (wczytane przed wstawieniem).
    func insertBannerRow(_ count: Int, at point: CGPoint, cardsReady: Bool = false) {
        guard canEdit else { return }
        if !cardsReady, standCards == nil {
            Task { @MainActor [weak self] in
                await self?.loadStandCards()
                self?.insertBannerRow(count, at: point, cardsReady: true)
            }
            return
        }
        let placed = SceneGroups.placeBlock(SceneBanner.row(count), at: point, axis: axis.axis, names: groupNames)
        groupNames = placed.names
        apply(items + placed.items.map { item in
            var copy = item
            for (key, value) in bannerCardPatch(item.params) { copy.params[key] = .text(value) }
            return copy
        })
        selection = Set(placed.created)
    }

    /// Karty statywu plakatu (u557), których jeszcze nie ma w parametrach: płyta, sztyca TLS P 431, przedłużka — z magazynu.
    func bannerCardPatch(_ params: [String: SceneParam]) -> [String: String] {
        var out: [String: String] = [:]
        for (key, kind) in [("stand_base_id", "plate"), ("stand_pole_id", "tls"), ("stand_ext_id", "ext")] where params[key]?.string == nil {
            if let card = standCards?[kind] { out[key] = card.equipmentId }
        }
        return out
    }

    /// Grupa z biblioteki w punkcie (kliknięcie — środek widoku, upuszczenie — miejsce), ustawiona względem osi tej wizualizacji.
    func insertBlock(_ id: String, at point: CGPoint) {
        guard canEdit, let block = blocks?.first(where: { $0.id == id }) else { return }
        let placed = SceneGroups.placeBlock(block, at: point, axis: axis.axis, names: groupNames)
        groupNames = placed.names
        apply(items + placed.items)
        selection = Set(placed.created)
    }

    /// „Zapisz w bibliotece…”: nazwa z zaznaczonej grupy (albo pierwszego elementu).
    func askSaveBlock() {
        guard !selection.isEmpty, canSaveBlocks else { return }
        let list = units
        var name = "Grupa"
        if list.count == 1, list[0].group {
            name = groupNames[list[0].key] ?? "Grupa"
        } else if let first = items.first(where: { selection.contains($0.id) }) {
            name = first.name
        }
        blockSheet = .save(name)
    }

    func saveBlock(name: String) async {
        guard let workspace,
              let draft = SceneGroups.blockDraft(items, selection, names: groupNames, name: name, axis: axis.axis, entry: entry) else { return }
        do {
            let encodedItems = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(draft.items))
            let encodedNames = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(draft.groupNames))
            _ = try await workspace.withPending("Zapisuję grupę w bibliotece…") {
                try await self.post("block_save", ["name": .string(name), "items": encodedItems, "groupNames": encodedNames])
            }
            await loadBlocks()
            workspace.succeed("Grupa „\(name)” zapisana w bibliotece — paleta → „Zapisane grupy”")
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać grupy.")
        }
    }

    func renameBlock(_ block: SceneBlock, name: String) async {
        guard let workspace, name != block.name else { return }
        do {
            _ = try await workspace.withPending("Zmieniam nazwę grupy…") {
                try await self.post("block_rename", ["id": .string(block.id), "name": .string(name)])
            }
            await loadBlocks()
            workspace.succeed("Nazwa grupy zmieniona")
        } catch {
            workspace.error = failureText(error, "Nie udało się zmienić nazwy grupy.")
        }
    }

    func deleteBlock(_ block: SceneBlock) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending("Usuwam grupę z biblioteki…") {
                try await self.post("block_delete", ["id": .string(block.id)])
            }
            await loadBlocks()
            workspace.succeed("Grupa usunięta z biblioteki")
        } catch {
            workspace.error = failureText(error, "Nie udało się usunąć grupy.")
        }
    }

    // MARK: Kompozycje dekoracji

    /// Kształty sprzętu, biblioteka kompozycji i wpisy katalogu dla ich sprzętu (zapotrzebowanie: wazony, pióra).
    func loadDecor() async {
        struct Reply: Decodable {
            let shapes: [DecorShape]
            let compositions: [DecorComposition]
            let catalog: [String: SceneCatalogItem]?
            let canCreate: Bool?
            let canManageShapes: Bool?
            let unavailable: Bool?
        }
        guard let data = try? await get(["op": "decor"]), let reply = try? JSONDecoder().decode(Reply.self, from: data),
              reply.unavailable != true else {
            decor = nil
            return
        }
        for (id, item) in reply.catalog ?? [:] where catalog[id] == nil { catalog[id] = item }
        decor = VisualizationDecorData(shapes: reply.shapes, compositions: reply.compositions, canCreate: reply.canCreate ?? false,
                                       canManageShapes: reply.canManageShapes ?? false)
    }

    /// Kompozycja w punkcie — na stole, bufecie albo scenie pod spodem.
    func placeComposition(_ config: DecorConfig, name: String, library: String?, at point: CGPoint) {
        guard canEdit else { return }
        let item = SceneGeometry.newComposition(config, name: name, at: point, rotation: stage?.rotation ?? 0,
                                                z: SceneGeometry.surfaceTop(point.x, point.y, items: items), library: library)
        apply(items + [item])
        selectedID = item.id
    }

    func insertComposition(_ id: String, at point: CGPoint) {
        guard let found = decor?.compositions.first(where: { $0.id == id }) else { return }
        placeComposition(found.config, name: found.name, library: found.id, at: point)
    }

    /// Kompozycja na stołach: zaznaczonych (jeśli są w zaznaczeniu), inaczej na wszystkich — w środku blatu; kompozycja stojąca
    /// już na środku stołu jest zastępowana. Jedno cofnięcie (⌘Z) zdejmuje wszystkie.
    func placeOnTables(_ config: DecorConfig, name: String, library: String?) {
        guard canEdit else { return }
        let all = items.filter { $0.kind == .table_round || $0.kind == .table_rect }
        let chosen = all.filter { selection.contains($0.id) }
        let tables = chosen.isEmpty ? all : chosen
        guard !tables.isEmpty else {
            workspace?.error = "W scenie nie ma stołów."
            return
        }
        let kept = items.filter { item in
            !(item.kind == .composition && tables.contains { hypot($0.x - item.x, $0.y - item.y) < 0.05 })
        }
        let created = tables.map { table in
            SceneGeometry.newComposition(config, name: name, at: CGPoint(x: table.x, y: table.y), rotation: table.rotation,
                                         z: SceneGeometry.surfaceTop(table.x, table.y, items: kept), library: library)
        }
        apply(kept + created)
        selection = Set(created.map(\.id))
        workspace?.succeed("Kompozycja na \(created.count) \(created.count == 1 ? "stole" : "stołach")")
    }

    // MARK: Nakrycie stołów (u402)

    /// Sprzęt z magazynu do nakrycia (raz na edytor): podkładki pod talerz i kieliszki do szampana z wyszukiwania po nazwie.
    func loadTableWare() async {
        guard !tableWareAsked else { return }
        tableWareAsked = true
        let chargers = await searchEquipment(SceneTableware.chargerSearch)
        let flutes = await searchEquipment(SceneTableware.fluteSearch)
        tableWare = TableWare(chargers: chargers.filter { SceneTableware.isCharger($0.catalog.name) },
                              flutes: flutes.filter { SceneTableware.isFlute($0.catalog.name) })
    }

    /// Sprzęt z magazynu wybrany w nakryciu (podkładka, kieliszek) — do katalogu sceny (nazwa i sztuki w zapotrzebowaniu).
    func useWare(_ entry: SceneCatalogItem) {
        catalog[entry.equipmentId] = entry
    }

    /// Nakrycie stołu na wszystkich stołach w scenie (okrągłych i prostokątnych): obrus, krzesła, zastawa i kieliszki jak na `source`.
    func dressAllTables(from source: SceneItem) {
        guard canEdit else { return }
        let ids = Set(items.filter { ($0.kind == .table_round || $0.kind == .table_rect) && $0.id != source.id }.map(\.id))
        guard !ids.isEmpty else {
            workspace?.error = "W scenie nie ma innych stołów."
            return
        }
        let dressing = source.params.filter { SceneTableware.keys.contains($0.key) }
        apply(items.map { item -> SceneItem in
            guard ids.contains(item.id) else { return item }
            var next = item
            next.params = item.params.filter { !SceneTableware.keys.contains($0.key) }.merging(dressing) { _, new in new }
            return next
        })
        workspace?.succeed("Nakrycie na \(ids.count + 1) stołach")
    }

    /// Konfigurator w edytorze: nowa kompozycja w scenie albo zmiana zaznaczonej; „Zapisz też w bibliotece” — nowa pozycja biblioteki.
    func applyComposer(_ target: VisualizationComposerTarget, _ result: VisualizationComposerResult) async {
        var library: String?
        if result.toLibrary {
            library = await saveComposition(id: nil, name: result.name, config: result.config)
        }
        if let itemID = target.itemID {
            update(itemID) { item in
                item.decor = result.config
                item.name = String(result.name.prefix(120))
                if let library { item.params["library"] = .text(library) }
            }
        } else {
            placeComposition(result.config, name: result.name, library: library, at: target.at ?? .zero)
        }
    }

    /// Zapis kompozycji w bibliotece (nowa albo zmiana — `id`); zwraca id zapisanej kompozycji.
    @discardableResult
    func saveComposition(id: String?, name: String, config: DecorConfig) async -> String? {
        guard let workspace else { return nil }
        do {
            var body: [String: JSONValue] = ["name": .string(name), "config": try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(config))]
            if let id { body["id"] = .string(id) }
            let reply = try await workspace.withPending("Zapisuję kompozycję…") {
                try await self.post("composition_save", body)
            }
            await loadDecor()
            workspace.succeed(id == nil ? "Kompozycja „\(name)” zapisana w bibliotece" : "Kompozycja zmieniona")
            if case .object(let saved)? = reply["composition"], case .string(let savedID)? = saved["id"] { return savedID }
            return nil
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać kompozycji.")
            return nil
        }
    }

    func deleteComposition(_ composition: DecorComposition) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending("Usuwam kompozycję…") {
                try await self.post("composition_delete", ["id": .string(composition.id)])
            }
            await loadDecor()
            workspace.succeed("Kompozycja usunięta z biblioteki")
        } catch {
            workspace.error = failureText(error, "Nie udało się usunąć kompozycji.")
        }
    }

    /// Kształt sprzętu do kompozycji (administrator albo „Magazyn — zarządzanie”).
    func saveDecorShape(equipmentID: String, template: DecorTemplate, sizeCm: Double?, diameterCm: Double?, color: String?, note: String?) async {
        guard let workspace else { return }
        struct Body: Encodable {
            let equipmentId: String; let template: String; let sizeCm: Double?; let diameterCm: Double?; let color: String?; let note: String?
        }
        do {
            let body = try JSONDecoder().decode([String: JSONValue].self, from: JSONEncoder().encode(
                Body(equipmentId: equipmentID, template: template.rawValue, sizeCm: sizeCm, diameterCm: diameterCm, color: color, note: note)))
            _ = try await workspace.withPending("Zapisuję kształt sprzętu…") {
                try await self.post("decor_shape_save", body)
            }
            await loadDecor()
            workspace.succeed("Kształt sprzętu zapisany")
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać kształtu sprzętu.")
        }
    }

    func deleteDecorShape(_ shape: DecorShape) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending("Usuwam kształt sprzętu…") {
                try await self.post("decor_shape_delete", ["equipmentId": .string(shape.equipmentId)])
            }
            await loadDecor()
            workspace.succeed("Kształt sprzętu usunięty")
        } catch {
            workspace.error = failureText(error, "Nie udało się usunąć kształtu sprzętu.")
        }
    }

    /// Delete / Backspace, menu, panel: pytanie przed usunięciem zaznaczonych.
    func askRemoval() { askRemoval(selection) }

    /// Pytanie o usunięcie elementów `ids` (zaznaczenie albo — u461 — element w stosie paneli grupy): zablokowane zostają;
    /// same zablokowane — komunikat zamiast pytania.
    func askRemoval(_ chosen: Set<String>) {
        guard canEdit, !chosen.isEmpty else { return }
        let locked = Set(lockedAmong(chosen).map(\.id))
        let ids = items.map(\.id).filter { chosen.contains($0) && !locked.contains($0) }
        if ids.isEmpty {
            refuseLocked(chosen, "usunąć")
            return
        }
        pendingRemovalKept = locked.count
        pendingRemoval = ids
    }

    func remove(_ ids: [String]) {
        guard canEdit else { return }
        let locked = Set(lockedAmong(Set(ids)).map(\.id))
        let drop = Set(ids).subtracting(locked)
        apply(items.filter { !drop.contains($0.id) })
        selection.subtract(drop)
    }

    // MARK: Źródła prądu

    /// Pobór sprzętu przypisany do najbliższych ustawionych źródeł.
    var powerLoad: ScenePower.Load {
        ScenePower.load(items, entry: { item in item.equipmentId.flatMap { self.catalog[$0]?.catalog } }, points: power?.points ?? [])
    }

    /// Wskazanie na widoku: oś symetrii albo miejsce źródła prądu (zapis w lokalizacji).
    func handlePick(_ pick: ScenePick, at point: CGPoint) {
        let rotation = axis.axis.rotation
        switch pick {
        case .axis:
            setAxis(SceneAxis(x: Double(point.x), y: Double(point.y), rotation: rotation))
        case .reference:
            // Najbliższa ściana sali (do 1,5 m), sala po stronie dodatniej — środek sali.
            // Bez ściany w pobliżu (u541): linia przez kliknięty punkt, równoległa do frontu sceny — potem przesuwana na widoku.
            let found = SceneReferenceLine.fromWalls(wallSegments, x: Double(point.x), y: Double(point.y), inside: venueCenter, reach: 1.5)
                ?? SceneReferenceLine.through(Double(point.x), Double(point.y), axisRotation: rotation)
            setReference(found)
            selectReference()
        case .place(let key):
            Task { await powerOp(["action": .string("place"), "key": .string(key), "at": spot(point, rotation)]) }
        case .add(let voltage, let rating):
            Task { await powerOp(["action": .string("add"), "voltage": .number(Double(voltage)), "rating": .number(Double(rating)),
                                  "quantity": .number(1), "at": spot(point, rotation)]) }
        }
    }

    private func spot(_ point: CGPoint, _ rotation: Double) -> JSONValue {
        .object(["x": .number(Double(point.x)), "y": .number(Double(point.y)), "rotation": .number(rotation)])
    }

    /// Zmiana źródła prądu w lokalizacji (położenie, zdjęcie z planu, nowe źródło) — od razu.
    func powerOp(_ body: [String: JSONValue]) async {
        guard let workspace, let id = openedID else { return }
        var payload = body
        payload["id"] = .string(id)
        do {
            let reply = try await workspace.withPending("Zapisuję źródło prądu…") { try await self.post("power", payload) }
            if let value = reply["power"] {
                power = try JSONDecoder().decode(VisualizationPower.self, from: JSONEncoder().encode(value))
            }
            workspace.succeed("Źródło prądu zapisane w lokalizacji")
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać źródła prądu.")
        }
    }

    /// Wymiary sali bez rzutu (zapis razem ze sceną).
    func setRoom(_ next: SceneRoom) {
        guard payload?.plan == nil else { return }
        var clamped = next
        for limit in SceneRoom.limits {
            let v = next[keyPath: limit.key]
            clamped[keyPath: limit.key] = v.isFinite ? min(limit.max, max(limit.min, (v * 100).rounded() / 100)) : (room ?? SceneRoom.standard)[keyPath: limit.key]
        }
        guard clamped != room else { return }
        let checked = clamped.checked()
        guard let valid = checked.room else { workspace?.error = checked.error; return }
        record(snapshot)
        room = valid
    }

    // MARK: Zapis

    /// Zapis sceny („Zapisz”, ⌘S) — z salą bez rzutu, osią i przejściem; z wersją sceny, od której zaczęła się edycja.
    /// `true` — zapisane albo nie było czego zapisywać. Wersja zapisana w międzyczasie gdzie indziej — pytanie (`conflictOpen`).
    /// Od u561: postęp w oknie oczekiwania (wysyłanie sceny, potem czekanie na serwer z czasem), do 3 prób przy zerwanym
    /// połączeniu albo błędzie bramy (serwer od u561 rozpoznaje ponowiony zapis tej samej sceny) i wpis w dzienniku
    /// (`VisualizationLog`); błąd — z przyczyną, liczbą prób i rozmiarem sceny, przycisk „Pokaż dziennik”.
    @discardableResult func save() async -> Bool {
        guard let workspace, let id = openedID, !saving else { return false }
        let snapshot = currentDoc
        guard snapshot != savedDoc else { return true }
        saving = true
        defer { saving = false }
        let started = Date()
        let base = revision
        var attempts = 0
        var size = 0
        do {
            let scene = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(snapshot))
            let body: [String: JSONValue] = ["id": .string(id), "revision": .number(Double(base)), "scene": scene]
            size = (try? JSONEncoder().encode(body).count) ?? 0
            let reply = try await workspace.withPending("Zapisuję wizualizację…") { () async throws -> [String: JSONValue] in
                try await self.retrying("zapis", ["id": id, "wersja": base, "bajty": size], attempts: &attempts) { attempt in
                    try await self.postTracked("update", body, bytes: size, what: "scena", attempt: attempt)
                }
            }
            VisualizationLog.write("zapis", [
                "id": id, "wersja": base, "nowa_wersja": reply["revision"]?.number ?? -1, "bajty": size, "proby": attempts,
                "sekundy": Self.seconds(since: started), "powtorzony": reply["repeated"]?.flag == true,
            ])
            guard openedID == id else { return true }
            revision = Int(reply["revision"]?.number ?? Double(revision))
            // Akceptacja ekranu przez klienta wobec zapisanej sceny (u496): zmiana ekranu po akceptacji — klient akceptuje od nowa.
            if let approval = reply["screenApproval"] {
                screenApproval = approval == .null ? nil
                    : (try? JSONEncoder().encode(approval)).flatMap { try? JSONDecoder().decode(VisualizationScreenApproval.self, from: $0) }
            }
            savedDoc = snapshot
            workspace.succeed("Wizualizacja zapisana")
            if !snapshot.items.isEmpty { scheduleRefresh() }
            return true
        } catch let failure as NativeFailure where failure.status == 409 {
            VisualizationLog.write("zapis-konflikt", ["id": id, "wersja": base, "bajty": size, "proby": attempts, "sekundy": Self.seconds(since: started)])
            conflictOpen = true
            return false
        } catch {
            VisualizationLog.write("zapis-blad", [
                "id": id, "wersja": base, "bajty": size, "proby": attempts, "sekundy": Self.seconds(since: started),
                "blad": Self.reason(error), "status": (error as? NativeFailure)?.status ?? (error as? URLError)?.code.rawValue ?? 0,
            ])
            showFailure(transferFailureText(error, "Nie udało się zapisać wizualizacji", attempts: attempts, bytes: size, since: started))
            return false
        }
    }

    // MARK: Zapis z postępem, ponawianie i dziennik (u561)

    /// Do 3 prób; przerwy przed 2. i 3. próbą.
    private static let maxAttempts = 3
    private static let retryDelays: [Double] = [2, 5]
    /// Czekanie na odpowiedź przy zapisie sceny i grafiki (dłużej niż brama CRM — jej 504 mówi więcej niż limit czasu tutaj).
    private static let transferTimeout: TimeInterval = 90

    static func seconds(since date: Date) -> Double { (Date().timeIntervalSince(date) * 10).rounded() / 10 }

    static func bytesText(_ bytes: Int) -> String { ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file) }

    /// Zerwane połączenie, limit czasu albo błąd bramy przed serwerem CRM — warto ponowić (zapis tej samej sceny jest bezpieczny).
    static func retryable(_ error: Error) -> Bool {
        if let failure = error as? URLError {
            let codes: [URLError.Code] = [.timedOut, .networkConnectionLost, .notConnectedToInternet, .cannotConnectToHost, .cannotFindHost,
                                          .dnsLookupFailed, .badServerResponse, .resourceUnavailable, .internationalRoamingOff, .dataNotAllowed]
            return codes.contains(failure.code)
        }
        if let failure = error as? NativeFailure { return [502, 503, 504].contains(failure.status) || (520...524).contains(failure.status) }
        return false
    }

    /// Przyczyna błędu w jednym zdaniu (do komunikatu i dziennika).
    static func reason(_ error: Error) -> String {
        if let failure = error as? NativeFailure { return failure.message }
        if let failure = error as? URLError {
            if failure.code == .timedOut { return "Serwer CRM nie odpowiedział w wyznaczonym czasie (limit czasu połączenia)" }
            return "Brak połączenia z serwerem CRM (\(failure.localizedDescription))"
        }
        if let failure = error as? LocalizedError, let text = failure.errorDescription { return text }
        return String(describing: error)
    }

    /// Komunikat błędu wysyłki: błąd danych od serwera (4xx) — jego treść jak dotąd; inny — przyczyna, próby, rozmiar i czas.
    private func transferFailureText(_ error: Error, _ title: String, attempts: Int, bytes: Int, since: Date) -> String {
        if let failure = error as? NativeFailure, (400..<500).contains(failure.status) { return failure.message }
        if let failure = error as? AppError, failure != .invalidResponse { return failure.errorDescription ?? title + "." }
        let reason = Self.reason(error).trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        let tries = attempts == 1 ? "1 próba" : "\(attempts) próby"
        return "\(title): \(reason). \(tries), \(Self.bytesText(bytes)), \(Int(Self.seconds(since: since).rounded())) s."
    }

    /// Błąd w pasku z przyciskiem „Pokaż dziennik” (`VisualizationLog`).
    private func showFailure(_ text: String) {
        guard let workspace else { return }
        workspace.error = text
        workspace.snack = Snack(kind: .error, text: text, action: Snack.Action(title: "Pokaż dziennik") { VisualizationLog.reveal() })
    }

    /// Ponawianie czynności przy błędzie z `retryable`: etap w oknie oczekiwania („… — ponawiam za 2 s (próba 2 z 3)”) i wpis
    /// w dzienniku. `attempts` — liczba wykonanych prób (także po błędzie).
    private func retrying<T>(_ event: String, _ fields: [String: Any], attempts: inout Int, _ work: (Int) async throws -> T) async throws -> T {
        while true {
            attempts += 1
            do {
                return try await work(attempts)
            } catch let error where attempts < Self.maxAttempts && Self.retryable(error) {
                let wait = Self.retryDelays[Swift.min(attempts - 1, Self.retryDelays.count - 1)]
                var entry = fields
                entry["proba"] = attempts
                entry["blad"] = Self.reason(error)
                entry["czekam_s"] = wait
                VisualizationLog.write(event + "-ponowienie", entry)
                workspace?.pendingProgress = nil
                let reason = Self.reason(error).trimmingCharacters(in: CharacterSet(charactersIn: ". "))
                workspace?.pendingDetail = "\(reason) — ponawiam za \(Int(wait)) s (próba \(attempts + 1) z \(Self.maxAttempts))."
                try await Task.sleep(for: .seconds(wait))
            }
        }
    }

    /// Zapytanie z postępem w oknie oczekiwania: wysyłanie (pasek z procentem), potem czekanie na potwierdzenie serwera.
    private func postTracked(_ op: String, _ body: [String: JSONValue], bytes: Int, what: String, attempt: Int) async throws -> [String: JSONValue] {
        guard let api else { throw AppError.configuration }
        var payload = body
        payload["op"] = .string(op)
        let prefix = attempt > 1 ? "Próba \(attempt) z \(Self.maxAttempts): " : ""
        let total = Self.bytesText(bytes)
        workspace?.pendingProgress = nil
        workspace?.pendingDetail = "\(prefix)wysyłanie — \(what), \(total)…"
        let data = try await api.post("/visualizations", payload, timeout: Self.transferTimeout) { [weak self] sent in
            Task { @MainActor in self?.showSent(sent, prefix: prefix, what: what, total: total) }
        }
        return (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
    }

    /// Etap wysyłki w oknie oczekiwania: pasek do końca wysyłania, potem czekanie na serwer (czas liczy okno).
    private func showSent(_ sent: Double, prefix: String, what: String, total: String) {
        guard let workspace, workspace.pending != nil else { return }
        if sent >= 1 {
            workspace.pendingProgress = nil
            workspace.pendingDetail = "\(prefix)\(what) wysłana (\(total)) — czekam na potwierdzenie serwera…"
        } else {
            workspace.pendingProgress = sent
            workspace.pendingDetail = "\(prefix)wysyłanie — \(what), \(Int((sent * 100).rounded()))% z \(total)…"
        }
    }

    /// Konflikt przy zapisie: moja scena na aktualnej wersji z serwera (zmiany z drugiego miejsca zostaną zastąpione).
    @discardableResult func overwrite() async -> Bool {
        guard let id = openedID else { return false }
        do {
            let data = try await get(["op": "get", "id": id])
            let detail = try JSONDecoder().decode(VisualizationPayload.self, from: data)
            guard openedID == id else { return false }
            revision = detail.visualization.revision
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać aktualnej wersji.")
            return false
        }
        return await save()
    }

    /// Konflikt przy zapisie albo „Wczytaj zapisaną”: moje zmiany przepadają, scena z serwera.
    func discardChanges() async {
        guard let id = openedID else { return }
        await loadDetail(id, keepItems: false)
    }

    // MARK: Sale, nazwa, powiązania

    /// Części sal rzutu — od razu na serwerze (scena w edytorze zostaje, także z niezapisanymi zmianami).
    func setParts(_ parts: [String]) async {
        guard let id = openedID, let plan = payload?.plan else { return }
        do {
            let reply = try await post("update", ["id": .string(id), "revision": .number(Double(revision)), "planId": .string(plan.id),
                                                  "parts": .array(parts.map(JSONValue.string))])
            revision = Int(reply["revision"]?.number ?? Double(revision))
            await loadDetail(id, keepItems: true)
        } catch {
            workspace?.error = failureText(error, "Nie udało się zapisać sal.")
        }
    }

    func rename(_ name: String) async {
        guard let id = openedID else { return }
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, clean != payload?.visualization.name else { return }
        do {
            _ = try await post("update", ["id": .string(id), "name": .string(clean)])
            await loadDetail(id, keepItems: true)
        } catch {
            workspace?.error = failureText(error, "Nie udało się zmienić nazwy.")
        }
    }

    func link(offerID: String?? = nil, eventID: String?? = nil) async {
        guard let id = openedID else { return }
        var body: [String: JSONValue] = ["id": .string(id)]
        if let offerID { body["offerId"] = offerID.map(JSONValue.string) ?? JSONValue.null }
        if let eventID { body["eventId"] = eventID.map(JSONValue.string) ?? JSONValue.null }
        do {
            _ = try await post("update", body)
            await loadDetail(id, keepItems: true)
            workspace?.succeed("Powiązanie zapisane")
        } catch {
            workspace?.error = failureText(error, "Nie udało się zapisać powiązania.")
        }
    }

    // MARK: Lista: tworzenie, kopia, usuwanie

    /// Tworzy wizualizację i zwraca jej id; błąd pokazuje arkusz. Postęp też pokazuje arkusz (`creatingNow`), bo nakładka
    /// okna jest pod arkuszem; wywołanie w trakcie tworzenia zwraca `nil`, a serwer ponowne „Utwórz” tej samej nazwy w ciągu
    /// 20 s zamienia na już utworzoną.
    func create(_ request: VisualizationCreateRequest) async throws -> String? {
        guard !creatingNow else { return nil }
        creatingNow = true
        defer { creatingNow = false }
        var body: [String: JSONValue] = [
            "name": .string(request.name), "planId": request.planID.map(JSONValue.string) ?? JSONValue.null,
            "parts": .array(request.parts.map(JSONValue.string)), "locationId": request.locationID.map(JSONValue.string) ?? JSONValue.null,
            "offerId": request.offerID.map(JSONValue.string) ?? JSONValue.null,
        ]
        if let room = request.room { body["room"] = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(room)) }
        let reply = try await post("create", body)
        guard let id = reply["id"]?.text.nonEmpty else { throw AppError.invalidResponse }
        return id
    }

    /// Kopia z listy: własnej — z powiązaniami, cudzej („Zacznij od tej”) — przypisana do mnie, bez powiązań.
    func duplicate(listItem id: String, mine: Bool = true) async {
        guard let workspace else { return }
        do {
            let reply = try await workspace.withPending("Kopiowanie wizualizacji…") { try await self.post("duplicate", ["id": .string(id)]) }
            workspace.succeed(mine ? "Kopia utworzona" : "Kopia utworzona — przypisana do Ciebie")
            if let copy = reply["id"]?.text.nonEmpty { await open(copy) }
        } catch {
            workspace.error = failureText(error, "Nie udało się skopiować wizualizacji.")
        }
    }

    /// Nowa wizualizacja z gotowej (arkusz „Nowa wizualizacja”): kopia przypisana do mnie, z nazwą z pola (pusta — „… (kopia)”),
    /// przypięta do oferty (z oferty), bez powiązań gotowej. Błąd pokazuje arkusz.
    func startFrom(_ id: String, name: String, offerID: String?) async throws -> String? {
        guard !creatingNow else { return nil }
        creatingNow = true
        defer { creatingNow = false }
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let reply = try await post("duplicate", [
            "id": .string(id), "name": clean.isEmpty ? JSONValue.null : .string(clean),
            "offerId": offerID.map(JSONValue.string) ?? JSONValue.null, "keepLinks": .bool(false),
        ])
        guard let copy = reply["id"]?.text.nonEmpty else { throw AppError.invalidResponse }
        return copy
    }

    // MARK: Przypisanie i widoczność (u393)

    /// „Publiczna”: widoczna dla wszystkich z dostępem do wizualizacji (lista „Publiczne”, gotowe wizualizacje lokalizacji).
    func setPublic(_ id: String, _ isPublic: Bool) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending(isPublic ? "Udostępnianie publicznie…" : "Zmiana na prywatną…") {
                try await self.post("update", ["id": .string(id), "isPublic": .bool(isPublic)])
            }
            workspace.succeed(isPublic ? "Wizualizacja publiczna — widzą ją wszyscy z dostępem do wizualizacji" : "Wizualizacja prywatna")
            if openedID == id { await loadDetail(id, keepItems: true) } else { await load() }
        } catch {
            workspace.error = failureText(error, "Nie udało się zmienić widoczności.")
        }
    }

    /// Pracownicy, którym można przypisać wizualizację (aktywni, mogą tworzyć wizualizacje).
    func owners() async -> [VisualizationOwner] {
        struct Reply: Decodable { let owners: [VisualizationOwner] }
        do {
            return try JSONDecoder().decode(Reply.self, from: try await get(["op": "owners"])).owners
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać listy pracowników.")
            return []
        }
    }

    /// Przypisanie pracownikowi (przypisany pracownik — przekazanie, zarządzanie — każda). Otwarta wizualizacja, której po
    /// przekazaniu już nie widzę (prywatna), zamyka się i wraca lista.
    func assign(_ id: String, to ownerID: String, person: String) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending("Przypisywanie wizualizacji…") {
                try await self.post("assign", ["id": .string(id), "ownerId": .string(ownerID)])
            }
            workspace.succeed("Przypisano: \(person)")
        } catch {
            workspace.error = failureText(error, "Nie udało się przypisać wizualizacji.")
            return
        }
        guard openedID == id else {
            await load()
            return
        }
        if (try? await get(["op": "get", "id": id])) == nil {
            await openNow(nil)
        } else {
            await loadDetail(id, keepItems: true)
        }
    }

    func delete(_ id: String) async {
        guard let workspace else { return }
        do {
            _ = try await workspace.withPending("Usuwanie wizualizacji…") { try await self.post("delete", ["id": .string(id)]) }
            workspace.succeed("Wizualizacja usunięta")
            await load()
        } catch {
            workspace.error = failureText(error, "Nie udało się usunąć wizualizacji.")
        }
    }

    // MARK: Przeliczenie, magazyn, link

    /// „Przelicz”: od razu, z nakładką postępu. Gdy widoki przeliczają się już w tle — kolejne przeliczenie po nich.
    func build() async {
        guard let workspace, let id = openedID else { return }
        // Przeliczenie liczy scenę zapisaną na serwerze — niezapisane zmiany najpierw do zapisu.
        if hasChanges, !(await save()) { return }
        refreshTask?.cancel()
        refreshTask = nil
        if refreshingID != nil {
            refreshQueued = id
            workspace.snack = Snack(kind: .info, text: "Widoki przeliczają się już w tle — odświeżą się same.")
            return
        }
        refreshingID = id
        do {
            let reply = try await workspace.withPending("Przeliczanie wizualizacji — widoki, Capture, MAPP 3D…") {
                try await self.buildInBackground(id)
            }
            buildFailures[id] = nil
            await loadDetail(id, keepItems: true)
            let problems = reply["problems"]?.array.map(\.text) ?? []
            if let first = problems.first { workspace.snack = Snack(kind: .info, text: "Przeliczono z uwagami: \(first)") }
            else { workspace.succeed("Wizualizacja przeliczona") }
        } catch {
            let text = failureText(error, "Nie udało się przeliczyć wizualizacji.")
            VisualizationLog.write("przeliczenie-blad", ["id": id, "blad": Self.reason(error), "tryb": "przelicz"])
            buildFailures[id] = text
            showFailure(text)
        }
        await finishRefresh()
    }

    // MARK: Widoki zawsze aktualne (u395)

    /// Przeliczana w tle jest otwarta wizualizacja (nagłówek „Pliki i widoki”: „odświeżam w tle”).
    var refreshing: Bool { refreshingID != nil && refreshingID == openedID }

    /// Powód nieudanego ostatniego przeliczenia otwartej wizualizacji (`nil` — udało się albo jeszcze nie było).
    var openedBuildFailure: String? { openedID.flatMap { buildFailures[$0] } }

    /// Przeliczenie w tle 1,5 s po zapisie i przy otwarciu nieaktualnej wizualizacji (tylko z prawem zmiany) — widoki, rzut,
    /// pliki Capture i MAPP 3D i link dla klienta zawsze ze sceny zapisanej. Jedno naraz; zapis w trakcie — jeszcze raz po nim.
    func scheduleRefresh() {
        guard canEdit, !items.isEmpty, let id = openedID else { return }
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(1500))
            guard !Task.isCancelled else { return }
            await self?.refreshViews(id)
        }
    }

    private func refreshViews(_ id: String) async {
        guard refreshingID == nil else {
            refreshQueued = id
            return
        }
        refreshingID = id
        let started = Date()
        do {
            _ = try await buildInBackground(id)
            VisualizationLog.write("przeliczenie", ["id": id, "sekundy": Self.seconds(since: started), "tryb": "po zapisie"])
            buildFailures[id] = nil
            if openedID == id { await loadDetail(id, keepItems: true) }
        } catch {
            let text = failureText(error, "Nie udało się odświeżyć widoków — użyj „Przelicz”.")
            VisualizationLog.write("przeliczenie-blad", ["id": id, "sekundy": Self.seconds(since: started), "blad": Self.reason(error), "tryb": "po zapisie"])
            buildFailures[id] = text
            if openedID == id {
                workspace?.snack = Snack(kind: .info, text: text, action: Snack.Action(title: "Pokaż dziennik") { VisualizationLog.reveal() })
            }
        }
        await finishRefresh()
    }

    /// Koniec przeliczenia: następne z kolejki — tylko dla wizualizacji, która jest nadal otwarta.
    private func finishRefresh() async {
        refreshingID = nil
        guard let next = refreshQueued else { return }
        refreshQueued = nil
        if next == openedID { await refreshViews(next) }
    }

    /// Przeliczenie w tle (u409, jak `buildInBackground` w CRM): serwer zaczyna je i od razu odpowiada — nginx zrywa zapytania
    /// po 60 s, a przeliczenie trwa dłużej (wcześniej edytor pokazywał wtedy błąd, choć serwer kończył pracę). Tu — odpytywanie
    /// `op=build_state` co 3 s do końca (najwyżej 15 min); przerwy w połączeniu po drodze — odpytywanie dalej. Osobne zadanie:
    /// zapis sceny w trakcie (nowe odświeżenie) nie przerywa czekania. Zwraca stan z uwagami przeliczenia (`problems`).
    private func buildInBackground(_ id: String) async throws -> [String: JSONValue] {
        try await Task { @MainActor in try await self.pollBuild(id) }.value
    }

    private func pollBuild(_ id: String) async throws -> [String: JSONValue] {
        _ = try await post("build", ["id": .string(id), "background": .bool(true)], timeout: 60)
        let deadline = Date().addingTimeInterval(15 * 60)
        var restarted = false
        while true {
            try await Task.sleep(for: .seconds(3))
            if Date() > deadline {
                throw NativeFailure(status: 504, message: "Przeliczanie trwa zbyt długo — otwórz wizualizację za chwilę albo spróbuj ponownie.", fieldErrors: [:])
            }
            let data: Data
            do {
                data = try await get(["op": "build_state", "id": id])
            } catch let failure as NativeFailure where (400..<500).contains(failure.status) {
                throw failure
            } catch let failure as AppError where failure != .invalidResponse {
                throw failure
            } catch {
                continue  // przerwa w połączeniu albo błąd serwera po drodze (np. wdrożenie) — odpytywanie dalej
            }
            guard let state = try? JSONDecoder().decode([String: JSONValue].self, from: data) else { continue }
            if state["running"]?.flag != true {
                if let message = state["error"]?.text.nonEmpty { throw NativeFailure(status: 502, message: message, fieldErrors: [:]) }
                // Przeliczenie zniknęło bez wyniku i bez błędu (u577 — np. restart serwera CRM przy wdrożeniu w trakcie): jeszcze
                // raz, jeden raz (zapis w trakcie liczy to samo przeliczenie na serwerze, więc nieaktualne pliki po końcu = przepadło).
                if state["upToDate"]?.flag != true, !restarted {
                    restarted = true
                    VisualizationLog.write("przeliczenie-ponowienie", ["id": id, "powod": "przeliczenie przepadło bez wyniku"])
                    _ = try await post("build", ["id": .string(id), "background": .bool(true)], timeout: 60)
                    continue
                }
                return state
            }
        }
    }

    func send(eventID: String?) async {
        guard let workspace, let id = openedID else { return }
        do {
            var body: [String: JSONValue] = ["id": .string(id)]
            if let eventID { body["eventId"] = .string(eventID) }
            let reply = try await workspace.withPending("Wysyłanie plików do eventu…") { try await self.post("send", body, timeout: 300) }
            await loadDetail(id, keepItems: true)
            workspace.succeed("Pliki w evencie: folder „\(reply["folder"]?.text ?? "Wizualizacja")” (\(Int(reply["copied"]?.number ?? 0)))")
        } catch {
            workspace.error = failureText(error, "Nie udało się wysłać plików do eventu.")
        }
    }

    func share(_ enabled: Bool) async {
        guard let workspace, let id = openedID else { return }
        do {
            let reply = try await post("share", ["id": .string(id), "enabled": .bool(enabled)])
            await loadDetail(id, keepItems: true)
            if let url = reply["shareUrl"]?.text.nonEmpty {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(url, forType: .string)
                workspace.succeed("Link dla klienta skopiowany")
            } else {
                workspace.succeed("Link wyłączony")
            }
        } catch {
            workspace.error = failureText(error, "Nie udało się zmienić linku.")
        }
    }
}

// MARK: Zakończenie aplikacji z niezapisanymi zmianami

extension VisualizationsStore {
    /// Zakończenie aplikacji, gdy w którymś oknie jest wizualizacja z niezapisanymi zmianami: „Zapisz”, „Anuluj” albo
    /// „Nie zapisuj”; potem dalsze sprawdzenie przed zakończeniem (`BackgroundMode` — wysyłka na Dysk). `nil` — nie ma
    /// czego zapisywać.
    static func confirmQuit() -> NSApplication.TerminateReply? {
        guard let primary = WorkspaceHub.current?.primary else { return nil }
        let workspaces = [primary] + primary.windowWorkspaces.allObjects
        let stores = workspaces.map { $0.visualizations }.filter { $0.hasChanges }
        guard let first = stores.first else { return nil }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        let name = first.payload?.visualization.name ?? "wizualizacja"
        alert.messageText = stores.count == 1 ? "Zapisać zmiany w wizualizacji „\(name)”?" : "Zapisać zmiany w wizualizacjach (\(stores.count))?"
        alert.informativeText = "Jeśli nie zapiszesz, zmiany zostaną utracone."
        alert.addButton(withTitle: "Zapisz")
        alert.addButton(withTitle: "Anuluj").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: "Nie zapisuj").hasDestructiveAction = true
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            Task { @MainActor in
                for store in stores {
                    let saved = await store.save()
                    if !saved {
                        store.workspace?.activeNavigation.window?.makeKeyAndOrderFront(nil)
                        NSApp.reply(toApplicationShouldTerminate: false)
                        return
                    }
                }
                switch BackgroundMode.shouldTerminate() {
                case .terminateNow: NSApp.reply(toApplicationShouldTerminate: true)
                case .terminateCancel: NSApp.reply(toApplicationShouldTerminate: false)
                default: break
                }
            }
            return .terminateLater
        case .alertThirdButtonReturn:
            return BackgroundMode.shouldTerminate()
        default:
            first.workspace?.activeNavigation.window?.makeKeyAndOrderFront(nil)
            return .terminateCancel
        }
    }
}
