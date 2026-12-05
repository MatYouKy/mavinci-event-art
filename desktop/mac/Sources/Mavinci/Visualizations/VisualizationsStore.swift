import SwiftUI

// Strefa sprzedawcy → „Wizualizacje” na Macu — jak `VisualizationsWorkspace` / `VisualizationEditor` w CRM:
// lista, nowa wizualizacja (lokalizacja → rzut → części sal → oferta), edytor sceny z zapisem automatycznym (z wersją sceny),
// cofanie, przeliczenie w wizualizatorze (do kilku minut), „Wyślij do magazynu”, link dla klienta.
// Serwer: `/bridge/native/v1/visualizations` (`src/lib/native/visualizations.ts`), token pracownika — RLS jak w CRM.

enum VisualizationSaveState: Equatable { case saved, dirty, saving, failed, conflict }

@MainActor final class VisualizationsStore: ObservableObject {
    weak var workspace: Workspace?
    @Published private(set) var list: [VisualizationListItem] = []
    @Published private(set) var canCreate = false
    @Published private(set) var loading = false
    @Published private(set) var unavailable = false
    @Published var query = ""
    @Published var openedID: String?
    @Published private(set) var payload: VisualizationPayload?
    @Published private(set) var items: [SceneItem] = []
    @Published private(set) var catalog: [String: SceneCatalogItem] = [:]
    @Published private(set) var fullCatalog: [SceneCatalogItem] = []
    @Published private(set) var lines: PlanLinesFile?
    @Published var selectedID: String?
    @Published private(set) var saveState: VisualizationSaveState = .saved
    @Published var creating = false
    private var revision = 0
    private var undoStack: [[SceneItem]] = []
    private var redoStack: [[SceneItem]] = []
    private var dragBase: [SceneItem]?
    private var saveTask: Task<Void, Never>?
    private var savingNow = false

    var api: NativeAPI? { workspace?.nativeAPI() }
    var canUndo: Bool { !undoStack.isEmpty }
    var canRedo: Bool { !redoStack.isEmpty }
    var canEdit: Bool { (payload?.visualization.canEdit ?? false) && saveState != .conflict && (workspace?.canWrite ?? false) }
    var stage: SceneItem? { items.first { $0.kind == .stage } }
    var filtered: [VisualizationListItem] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return list }
        return list.filter { item in
            [item.name, item.locationName, item.offer?.label, item.event?.label, item.author].compactMap { $0 }.joined(separator: " ").lowercased().contains(q)
        }
    }

    func reset() {
        list = []; payload = nil; items = []; catalog = [:]; fullCatalog = []; lines = nil; openedID = nil; selectedID = nil
        undoStack = []; redoStack = []; saveTask?.cancel(); saveState = .saved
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
            struct Reply: Decodable { let visualizations: [VisualizationListItem]; let canCreate: Bool }
            let reply = try JSONDecoder().decode(Reply.self, from: try await get(["op": "list"]))
            list = reply.visualizations
            canCreate = reply.canCreate
            unavailable = false
        } catch let failure as NativeFailure where failure.status == 503 {
            unavailable = true
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać wizualizacji.")
        }
    }

    func open(_ id: String?) async {
        if let saveTask { saveTask.cancel(); await flush() }
        openedID = id
        selectedID = nil
        payload = nil
        items = []
        lines = nil
        guard let id else { await load(); return }
        await loadDetail(id, keepItems: false)
        if fullCatalog.isEmpty { await loadCatalog() }
    }

    func loadDetail(_ id: String, keepItems: Bool) async {
        do {
            let data = try await get(["op": "get", "id": id])
            let detail = try JSONDecoder().decode(VisualizationPayload.self, from: data)
            guard openedID == id else { return }
            payload = detail
            revision = detail.visualization.revision
            catalog.merge(detail.catalog) { _, new in new }
            if !keepItems {
                items = detail.visualization.scene.items
                undoStack = []; redoStack = []
                saveState = .saved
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
    }

    func loadCatalog() async {
        struct Reply: Decodable { let items: [SceneCatalogItem] }
        if let data = try? await get(["op": "catalog"]), let reply = try? JSONDecoder().decode(Reply.self, from: data) {
            fullCatalog = reply.items
            for item in reply.items { catalog[item.equipmentId] = item }
        }
    }

    func searchEquipment(_ text: String) async -> [SceneCatalogItem] {
        struct Reply: Decodable { let items: [SceneCatalogItem] }
        guard text.trimmingCharacters(in: .whitespaces).count >= 2, let data = try? await get(["op": "equipment", "q": text]) else { return [] }
        return (try? JSONDecoder().decode(Reply.self, from: data).items) ?? []
    }

    func locations() async -> [VisualizationLocation] {
        struct Reply: Decodable { let locations: [VisualizationLocation] }
        guard let data = try? await get(["op": "locations"]) else { return [] }
        return (try? JSONDecoder().decode(Reply.self, from: data).locations) ?? []
    }

    func links(_ text: String) async -> VisualizationLinks {
        guard let data = try? await get(["op": "links", "q": text]), let links = try? JSONDecoder().decode(VisualizationLinks.self, from: data) else {
            return VisualizationLinks(offers: [], events: [])
        }
        return links
    }

    // MARK: Edycja sceny

    func apply(_ next: [SceneItem], commit: Bool = true) {
        if commit {
            undoStack.append(items)
            if undoStack.count > 100 { undoStack.removeFirst() }
            redoStack = []
        }
        items = next
        markDirty()
    }

    /// Przeciąganie na rzucie: na żywo bez zapisu, na końcu jeden krok cofania i zapis.
    func drag(_ next: [SceneItem], finished: Bool) {
        if !finished {
            if dragBase == nil { dragBase = items }
            items = next
            return
        }
        undoStack.append(dragBase ?? items)
        dragBase = nil
        redoStack = []
        items = next
        markDirty()
    }

    func update(_ id: String, _ change: (inout SceneItem) -> Void) {
        var next = items
        guard let index = next.firstIndex(where: { $0.id == id }) else { return }
        change(&next[index])
        apply(next)
    }

    func remove(_ id: String) {
        apply(items.filter { $0.id != id })
        if selectedID == id { selectedID = nil }
    }

    func duplicate(_ id: String) {
        guard var copy = items.first(where: { $0.id == id }) else { return }
        copy.id = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16))
        copy.x += 0.5; copy.y -= 0.5
        apply(items + [copy])
        selectedID = copy.id
    }

    func undo() {
        guard let prev = undoStack.popLast() else { return }
        redoStack.append(items)
        items = prev
        markDirty()
    }

    func redo() {
        guard let next = redoStack.popLast() else { return }
        undoStack.append(items)
        items = next
        markDirty()
    }

    func add(_ kind: SceneKind, entry: SceneCatalogItem?, at point: CGPoint) {
        if let entry { catalog[entry.equipmentId] = entry }
        let stageHeight = stage?.number("height", 0) ?? 0
        var item = SceneGeometry.newItem(kind, at: point, rotation: kind == .stage ? 0 : stage?.rotation ?? 0, entry: entry, stageHeight: stageHeight)
        if kind == .table_round || kind == .table_rect { item.name = "Stół \(items.filter { $0.kind == kind }.count + 1)" }
        apply(items + [item])
        selectedID = item.id
    }

    func replaceEquipment(_ id: String, with entry: SceneCatalogItem) {
        catalog[entry.equipmentId] = entry
        update(id) { $0.equipmentId = entry.equipmentId; $0.name = entry.catalog.name }
    }

    func addTables(count: Int, perRow: Int, diameter: Double, seats: Int, gap: Double, at center: CGPoint) {
        let pitch = diameter + 2 * SceneGeometry.chairZone + gap
        let rows = Int((Double(count) / Double(max(1, perRow))).rounded(.up))
        let start = items.filter { $0.kind == .table_round || $0.kind == .table_rect }.count
        var created: [SceneItem] = []
        for k in 0..<count {
            let row = k / max(1, perRow), col = k % max(1, perRow)
            let point = CGPoint(x: center.x + (Double(col) - Double(perRow - 1) / 2) * pitch, y: center.y - (Double(row) - Double(rows - 1) / 2) * pitch)
            var item = SceneGeometry.newItem(.table_round, at: point, rotation: stage?.rotation ?? 0, entry: nil, stageHeight: 0)
            item.params["diameter"] = .number(diameter)
            item.params["seats"] = .number(Double(seats))
            item.name = "Stół \(start + k + 1)"
            created.append(item)
        }
        apply(items + created)
    }

    // MARK: Zapis

    private func markDirty() {
        if saveState != .conflict { saveState = .dirty }
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            guard !Task.isCancelled else { return }
            await self?.save()
        }
    }

    /// Zapisuje od razu, jeśli są niezapisane zmiany (przed przeliczeniem, zmianą sal, wyjściem z edytora).
    func flush() async {
        saveTask?.cancel()
        if saveState == .dirty || saveState == .failed { await save() }
        while savingNow { try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    private func save() async {
        guard let id = openedID, saveState != .conflict, !savingNow else { return }
        savingNow = true
        defer { savingNow = false }
        let snapshot = items
        saveState = .saving
        do {
            let doc = VisualizationSceneDoc(items: snapshot)
            let scene = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(doc))
            let reply = try await post("update", ["id": .string(id), "revision": .number(Double(revision)), "scene": scene])
            revision = Int(reply["revision"]?.number ?? Double(revision))
            if items == snapshot { saveState = .saved } else { markDirty() }
        } catch let failure as NativeFailure where failure.status == 409 {
            saveState = .conflict
            workspace?.error = failure.message
        } catch {
            saveState = .failed
            workspace?.error = failureText(error, "Nie udało się zapisać wizualizacji.")
        }
    }

    // MARK: Sale, nazwa, powiązania

    func setParts(_ parts: [String]) async {
        guard let id = openedID, let plan = payload?.plan else { return }
        await flush()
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

    func create(name: String, planID: String?, parts: [String], offerID: String?) async {
        guard let workspace else { return }
        do {
            let reply = try await workspace.withPending("Tworzenie wizualizacji…") {
                try await self.post("create", ["name": .string(name), "planId": planID.map(JSONValue.string) ?? JSONValue.null,
                                               "parts": .array(parts.map(JSONValue.string)), "offerId": offerID.map(JSONValue.string) ?? JSONValue.null])
            }
            creating = false
            if let id = reply["id"]?.text.nonEmpty { await open(id) }
        } catch {
            workspace.error = failureText(error, "Nie udało się utworzyć wizualizacji.")
        }
    }

    func duplicate(listItem id: String) async {
        guard let workspace else { return }
        do {
            let reply = try await workspace.withPending("Kopiowanie wizualizacji…") { try await self.post("duplicate", ["id": .string(id)]) }
            workspace.succeed("Kopia utworzona")
            if let copy = reply["id"]?.text.nonEmpty { await open(copy) }
        } catch {
            workspace.error = failureText(error, "Nie udało się skopiować wizualizacji.")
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

    /// Przeliczenie trwa do kilku minut — własne żądanie z długim czasem oczekiwania (sesja NativeAPI kończy po 3 minutach).
    func build() async {
        guard let workspace, let id = openedID, let api else { return }
        await flush()
        do {
            let reply: [String: JSONValue] = try await workspace.withPending("Przeliczanie wizualizacji — widoki, Capture, MAPP 3D…") {
                guard let url = URL(string: api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/bridge/native/v1/visualizations") else {
                    throw AppError.configuration
                }
                var request = URLRequest(url: url)
                request.httpMethod = "POST"
                request.timeoutInterval = 900
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
                request.setValue("Bearer \(try await api.backend.token())", forHTTPHeaderField: "Authorization")
                request.httpBody = try JSONEncoder().encode(["op": "build", "id": id])
                let (data, response) = try await URLSession.shared.data(for: request)
                guard let http = response as? HTTPURLResponse else { throw AppError.invalidResponse }
                if http.statusCode == 401 { throw AppError.unauthorized }
                let object = (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
                guard (200..<300).contains(http.statusCode) else {
                    throw NativeFailure(status: http.statusCode, message: object["error"]?.text.nonEmpty ?? "Nie udało się przeliczyć wizualizacji.", fieldErrors: [:])
                }
                return object
            }
            await loadDetail(id, keepItems: true)
            let problems = reply["problems"]?.array.map(\.text) ?? []
            if let first = problems.first { workspace.snack = Snack(kind: .info, text: "Przeliczono z uwagami: \(first)") }
            else { workspace.succeed("Wizualizacja przeliczona") }
        } catch {
            workspace.error = failureText(error, "Nie udało się przeliczyć wizualizacji.")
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
