import SwiftUI

// Edytor wizualizacji na Macu (jak `VisualizationEditor` w CRM): paleta elementów, scena w 3D (`VisualizationCanvasView` —
// widoki 3D, Z góry, Przód, Bok), właściwości zaznaczonego elementu albo sala (rzut z częściami albo wymiary sali), oferta /
// event i sprzęt w scenie; pliki z wizualizatora (widoki, pobieranie, model 3D w Quick Look), „Wyślij do magazynu” i link
// dla klienta. Zapis przyciskiem „Zapisz” (⌘S) — `VisualizationsStore`; przy wyjściu z niezapisanymi zmianami pytanie
// „Zapisać zmiany?”, w przycisku zamknięcia okna kropka (jak w dokumentach macOS). Cofanie przez menedżer cofania okna
// (Edycja → Cofnij / Ponów, ⌘Z / ⇧⌘Z). Przyciski z samą ikoną — dymek „co to” (`infoPopover`).

struct VisualizationEditorView: View {
    @ObservedObject var store: VisualizationsStore
    @EnvironmentObject private var workspace: Workspace
    @Environment(\.undoManager) private var undoManager
    @StateObject private var scene = VisualizationSceneController()
    @State private var name = ""
    @State private var picker: (kind: SceneKind, replace: String?, query: String)?
    @State private var tablesOpen = false
    @State private var venueOpen = false
    @State private var linkMode: VisualizationLinkMode?
    @State private var assigning: VisualizationAssignTarget?
    @State private var quickLook: URL?

    private var detail: VisualizationDetail? { store.payload?.visualization }
    private var plan: VisualizationPlan? { store.payload?.plan }

    /// Początkowe szukanie przy „Zmień” sprzęt (u452, u454, u460): rodzaj z kartą z wyszukiwania; meble (u471) — według rodzaju mebla.
    static func pickerQuery(_ item: SceneItem) -> String {
        item.kind == .furniture ? SceneFurniture.of(item, nil).kind.query
            : item.kind == .attraction ? SceneAttractions.of(item, nil).kind.query : item.kind.pickerQuery ?? ""
    }

    // Ciało podzielone na dwie części (edytor + okna i potwierdzenia) — jedna długa łańcuchowa składnia przekraczała czas
    // sprawdzania typów kompilatora Swift („unable to type-check this expression in reasonable time”).
    var body: some View {
        editorSheets(editorDialogs(editorBase))
    }

    private var editorBase: some View {
        VStack(alignment: .leading, spacing: 10) {
            toolbar
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 8) {
                    // Lista „W scenie” (u431) nad paletą „Dodaj”.
                    VisualizationSceneListView(store: store, focus: { scene.focus($0) })
                    if store.editorMode == .room { VisualizationRoomDrawTools(store: store) }
                    VisualizationPaletteView(store: store, center: { scene.center }, pickOther: { kind, query in picker = (kind ?? .prop, nil, query ?? "") },
                                             openTables: { tablesOpen = true })
                }
                .frame(width: 230)
                VisualizationCanvasView(store: store, controller: scene)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                ScrollView { inspector.padding(.bottom, 12) }.frame(width: 320)
            }
        }
        .padding(16)
        .onAppear {
            name = detail?.name ?? ""
            store.undoManager = undoManager
        }
        .onChange(of: detail?.name) { _, new in name = new ?? "" }
        .onChange(of: undoManager) { _, new in store.undoManager = new }
        .onChange(of: store.editorMode) { _, _ in scene.pick = nil }
        // Na żywo z Mavinci LIVE: światła tej wizualizacji i zaznaczone lampy w programatorze Light Desk.
        .onChange(of: scene.live) { _, live in
            MavinciLiveLink.shared.watch(live ? store.openedID : nil)
            if live { VisualizationLivePanel.sendSelection(store) }
        }
        .onChange(of: store.openedID) { _, id in if scene.live { MavinciLiveLink.shared.watch(id) } }
        .onChange(of: store.selection) { _, _ in if scene.live { VisualizationLivePanel.sendSelection(store) } }
        .onDisappear { if scene.live { MavinciLiveLink.shared.watch(nil) } }
        .sheet(isPresented: Binding(get: { picker != nil }, set: { if !$0 { picker = nil } })) {
            if let picker {
                VisualizationCatalogSheet(store: store, kind: picker.kind, initialQuery: picker.query,
                                          plain: picker.kind.pickerQuery != nil && picker.kind != .furniture && picker.kind != .attraction
                                            && picker.replace == nil
                                            ? { store.add(picker.kind, entry: nil, at: scene.center) } : nil) { entry in
                    if let replace = picker.replace { store.replaceEquipment(replace, with: entry) }
                    else { store.add(picker.kind, entry: entry, at: scene.center) }
                    self.picker = nil
                }
            }
        }
        .sheet(isPresented: $tablesOpen) {
            VisualizationTablesSheet(passage: store.passage) { spec in store.addTables(spec, at: scene.center) }
        }
        .sheet(isPresented: $venueOpen) {
            VisualizationCreateSheet(store: store, venue: VisualizationVenueChoice(planID: detail?.planId, parts: detail?.parts ?? [],
                                                                                   locationID: detail?.locationId, room: plan == nil ? store.room : nil),
                                     onVenue: { choice in
                                         venueOpen = false
                                         store.drawKind = nil
                                         Task { await store.changeVenue(choice) }
                                     }) { _ in venueOpen = false }
        }
        .sheet(item: $linkMode) { mode in
            VisualizationLinkSheet(store: store, mode: mode)
        }
        .sheet(item: $assigning) { target in
            VisualizationAssignSheet(store: store, target: target)
        }
        .quickLookPreview($quickLook)
        .background(WindowEditedMarker(edited: store.hasChanges).frame(width: 0, height: 0))
    }

    @ViewBuilder private func editorDialogs<Content: View>(_ content: Content) -> some View {
        content
        .confirmationDialog("Zapisać zmiany w wizualizacji „\(detail?.name ?? "")”?",
                            isPresented: Binding(get: { store.leave != nil }, set: { if !$0 { store.leave = nil } }),
                            titleVisibility: .visible, presenting: store.leave) { request in
            Button("Zapisz") { Task { await store.resolveLeave(request, save: true) } }
            Button("Nie zapisuj", role: .destructive) { Task { await store.resolveLeave(request, save: false) } }
            Button("Anuluj", role: .cancel) {}
        } message: { _ in
            Text("Wizualizacja ma niezapisane zmiany. Jeśli nie zapiszesz, zmiany zostaną utracone.")
        }
        .confirmationDialog("Usunąć z wizualizacji?", isPresented: Binding(get: { store.pendingRemoval != nil }, set: { if !$0 { store.pendingRemoval = nil } }),
                            titleVisibility: .visible, presenting: store.pendingRemoval) { ids in
            Button("Usuń", role: .destructive) { store.remove(ids) }
            Button("Anuluj", role: .cancel) {}
        } message: { ids in
            Text(removalText(ids))
        }
        .sheet(item: $store.blockSheet) { sheet in
            switch sheet {
            case .save(let name):
                VisualizationBlockNameSheet(title: "Zapisz w bibliotece", initial: name, confirm: "Zapisz",
                                            note: "Zaznaczenie: \(store.selectionTitle). Grupa zapisuje się względem osi sceny — w innej wizualizacji stanie tak samo względem jej sceny (paleta → „Zapisane grupy”).") { value in
                    Task { await store.saveBlock(name: value) }
                }
            case .rename(let block):
                VisualizationBlockNameSheet(title: "Zmień nazwę grupy w bibliotece", initial: block.name, confirm: "Zmień nazwę",
                                            note: "Nazwa w palecie „Zapisane grupy”.") { value in
                    Task { await store.renameBlock(block, name: value) }
                }
            }
        }
        .confirmationDialog("Usunąć grupę z biblioteki?", isPresented: Binding(get: { store.pendingBlockRemoval != nil }, set: { if !$0 { store.pendingBlockRemoval = nil } }),
                            titleVisibility: .visible, presenting: store.pendingBlockRemoval) { block in
            Button("Usuń", role: .destructive) { Task { await store.deleteBlock(block) } }
            Button("Anuluj", role: .cancel) {}
        } message: { block in
            Text("„\(block.name)” zniknie z palety „Zapisane grupy”. Wizualizacje, w których ją wstawiono, się nie zmienią.")
        }
    }

    /// Makieta ekranu LED otwarta (`store.screenSheet`) — osobno, żeby kompilator nie sprawdzał tego w łańcuchu modyfikatorów.
    private var screenSheetShown: Binding<Bool> {
        Binding(get: { store.screenSheet != nil }, set: { if !$0 { store.screenSheet = nil } })
    }

    @ViewBuilder private func editorSheets<Content: View>(_ content: Content) -> some View {
        content
        .sheet(item: $store.composer) { target in
            if let decor = store.decor {
                let item = target.itemID.flatMap { id in store.items.first { $0.id == id } }
                VisualizationComposerSheet(title: item.map { "Kompozycja „\($0.name)”" } ?? "Nowa kompozycja", shapes: decor.shapes,
                                           initial: item?.decor, initialName: item?.name ?? "", mode: .item, canSaveLibrary: decor.canCreate) { result in
                    Task { await store.applyComposer(target, result) }
                }
            }
        }
        .sheet(isPresented: screenSheetShown) {
            // Makieta ekranu LED (u496).
            if let id = store.screenSheet, let group = store.screenGroup(of: id) {
                ScreenLayoutSheet(store: store, itemID: id, group: group)
            }
        }
        .sheet(isPresented: $scene.repeatOpen) {
            VisualizationRepeatSheet(passage: store.passage, title: store.selectionTitle) { copies, direction, gap in
                store.repeatSelection(copies: copies, direction: direction, gap: gap)
            }
        }
        .confirmationDialog("Ktoś zapisał tę wizualizację w międzyczasie", isPresented: $store.conflictOpen, titleVisibility: .visible) {
            Button("Zapisz moją wersję") { Task { await store.overwrite() } }
            Button("Wczytaj zapisaną wersję", role: .destructive) { Task { await store.discardChanges() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Zapis z drugiego okna albo z CRM. „Zapisz moją wersję” zastąpi tamte zmiany, „Wczytaj zapisaną wersję” porzuci Twoje. Anuluj — edytujesz dalej, zapiszesz później.")
        }
    }

    private func removalText(_ ids: [String]) -> String {
        // Zablokowane (u461) zostają — dopisek jak w CRM.
        let kept = store.pendingRemovalKept > 0 ? " Zablokowane (\(store.pendingRemovalKept)) zostaną." : ""
        let list = SceneGroups.units(store.items, Set(ids))
        if list.count == 1, list[0].group {
            let name = store.groupNames[list[0].key] ?? "Grupa"
            return "Grupa „\(name)” (\(list[0].items.count) el.) zniknie ze sceny. Cofniesz to ⌘Z.\(kept)"
        }
        if ids.count == 1, let item = store.items.first(where: { $0.id == ids[0] }) {
            return "„\(item.name)” zniknie ze sceny. Cofniesz to ⌘Z.\(kept)"
        }
        return "Zaznaczone elementy (\(ids.count)) znikną ze sceny. Cofniesz to ⌘Z.\(kept)"
    }

    /// „Zapisz” / ⌘S: najpierw kończy edycję pola tekstowego (wpisana wartość trafia do sceny), potem zapis.
    private func saveNow() {
        NSApp.keyWindow?.makeFirstResponder(nil)
        Task {
            await Task.yield()
            await store.save()
        }
    }

    // MARK: Pasek

    private var saveText: String {
        switch store.saveState {
        case .saved: return "Zapisano"
        case .dirty: return "Niezapisane zmiany"
        case .saving: return "Zapisywanie…"
        }
    }

    private var toolbar: some View {
        HStack(spacing: 8) {
            Button { Task { await store.open(nil) } } label: { Label("Wizualizacje", systemImage: "chevron.left") }
            TextField("Nazwa", text: $name).textFieldStyle(.roundedBorder).frame(maxWidth: 320)
                .disabled(!store.canEdit)
                .onSubmit { Task { await store.rename(name) } }
            Text(saveText).font(.caption).foregroundStyle(store.hasChanges ? Color.orange : Color.secondary)
            Picker("Tryb", selection: Binding(get: { store.editorMode }, set: { store.setEditorMode($0) })) {
                ForEach(VisualizationEditorMode.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented).labelsHidden().fixedSize()
            .infoPopover("Sala | Aranżacja", VisualizationEditorMode.room.label + " — " + VisualizationEditorMode.room.hint + " "
                         + VisualizationEditorMode.arrange.label + " — " + VisualizationEditorMode.arrange.hint)
            Spacer()
            Button { store.undo() } label: { Image(systemName: "arrow.uturn.backward") }.disabled(!store.canEdit || !store.canUndo)
                .infoPopover("Cofnij (⌘Z)", "Ostatnia zmiana sceny: elementy, kształt sali i jej kształty, grupy. Także Edycja → Cofnij.")
            Button { store.redo() } label: { Image(systemName: "arrow.uturn.forward") }.disabled(!store.canEdit || !store.canRedo)
                .infoPopover("Ponów (⇧⌘Z)", "Przywraca cofniętą zmianę.")
            Button { saveNow() } label: { Label("Zapisz", systemImage: "square.and.arrow.down") }
                .keyboardShortcut("s", modifiers: .command)
                .disabled(!store.canEdit || !store.hasChanges || store.saving)
                .help("Zapisz wizualizację (⌘S)")
            Button { Task { await store.build() } } label: { Label("Przelicz", systemImage: "arrow.triangle.2.circlepath") }
                .buttonStyle(.borderedProminent).disabled(!store.canEdit || store.items.isEmpty)
                .help(store.hasChanges ? "Zapisuje zmiany i przelicza wizualizację" : "Widoki, pliki Capture i MAPP 3D")
            Button {
                if detail?.event != nil || detail?.offer != nil { Task { await store.send(eventID: nil) } } else { linkMode = .send }
            } label: { Label("Wyślij do magazynu", systemImage: "paperplane") }
                .disabled(!(detail?.upToDate ?? false) || store.hasChanges)
                .help(sendHelp)
        }
    }

    private var sendHelp: String {
        if store.hasChanges { return "Najpierw zapisz i przelicz wizualizację" }
        return detail?.upToDate == true ? "Pliki do folderu „Wizualizacja” w plikach eventu" : "Najpierw przelicz wizualizację"
    }

    // MARK: Prawy panel

    @ViewBuilder private var inspector: some View {
        VStack(alignment: .leading, spacing: 12) {
            if scene.live { VisualizationLivePanel(store: store) }
            if store.selection.count > 1 {
                VisualizationSelectionPanel(store: store) { scene.repeatOpen = true }
                // Ustawienia każdego elementu zaznaczonej grupy jeden pod drugim (u461).
                VisualizationGroupItemsPanel(store: store, ceiling: ceiling) { item in picker = (item.kind, item.id, Self.pickerQuery(item)) }
                    .id(store.selection.sorted().joined(separator: "|"))
            } else if let id = store.selectedID, let item = store.items.first(where: { $0.id == id }) {
                VisualizationItemPanel(store: store, item: item, ceiling: ceiling) { picker = (item.kind, item.id, Self.pickerQuery(item)) }
            } else if store.referenceSelected, let ref = store.referenceSetting {
                referencePanel(ref)
            } else {
                scenePanel
            }
            if store.editorMode == .arrange { VisualizationGroupsPanel(store: store) { scene.repeatOpen = true } }
            powerPanel
            if store.editorMode == .arrange { VisualizationDmxPanel(store: store) }
            filesPanel
            equipmentPanel
            sharePanel
        }
    }

    private var ceiling: Double? {
        let chosen = detail?.parts ?? []
        let heights = (plan?.parts ?? []).filter { chosen.isEmpty || chosen.contains($0.name) }.compactMap(\.heightM)
        if plan == nil, let room = store.room { return room.height }
        return heights.min()
    }

    /// Wymiary sali bez rzutu (długość × szerokość × wysokość) — zapis razem ze sceną.
    @ViewBuilder private var roomEditor: some View {
        if let room = store.room {
            VStack(alignment: .leading, spacing: 6) {
                Text(roomText(room))
                    .font(.caption).foregroundStyle(.secondary)
                HStack(spacing: 6) {
                    ForEach(Array(SceneRoom.limits.indices).filter { !room.hasShape || $0 == 2 }, id: \.self) { index in
                        let limit = SceneRoom.limits[index]
                        let binding = Binding(get: { room[keyPath: limit.key] }, set: { (value: Double) in
                            var next = room
                            next[keyPath: limit.key] = value
                            store.setRoom(next)
                        })
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(limit.label) [m]").font(.caption2).foregroundStyle(.secondary)
                            TextField(limit.label, value: binding, format: .number.precision(.fractionLength(0...2)))
                            .textFieldStyle(.roundedBorder).labelsHidden().disabled(!store.canEdit)
                            .numberStepper(binding, step: 0.05, disabled: !store.canEdit)
                        }
                    }
                }
                Text("Na widoku: złote narożniki sali — przeciągnij (⌥ + kliknięcie — usuń), białe punkty na ścianach — nowy narożnik.")
                    .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if store.canEdit && room.hasShape {
                    Button { store.resetOutline() } label: { Label("Przywróć prostokąt", systemImage: "rectangle") }
                        .controlSize(.small)
                        .infoPopover("Przywróć prostokąt", "Sala bazowa znów prostokątem z wymiarów obrysu (bez narożników i łuków). Obszary zostają.")
                }
                if room.hasShape {
                    DisclosureGroup("Ściany i łuki (\(room.editable.outline.count))") {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Łuk — strzałka w metrach: dodatnia wygina ścianę na zewnątrz, ujemna do środka sali.").font(.caption2).foregroundStyle(.secondary)
                            ForEach(Array(room.editable.outline.indices), id: \.self) { i in
                                arcRow(room, i)
                            }
                        }
                    }
                    .font(.caption)
                }
                if let locationID = detail?.locationId {
                    Button { workspace.showLocation(locationID) } label: { Label("Dodaj rzut obiektu w lokalizacji", systemImage: "mappin.and.ellipse") }
                        .buttonStyle(.link).font(.caption)
                }
            }
        }
    }

    /// Ściana i z długością i łukiem (strzałka w metrach, najwyżej pół ściany).
    private func arcRow(_ room: SceneRoom, _ i: Int) -> some View {
        let (pts, arcs) = room.editable
        let a = pts[i], b = pts[(i + 1) % pts.count]
        let length = Double(hypot(b.x - a.x, b.y - a.y))
        return HStack {
            Text("Ściana \(i + 1) · \(format(length)) m").frame(maxWidth: .infinity, alignment: .leading)
            let arc = Binding(get: { arcs[i] }, set: { (value: Double) in
                var next = arcs
                next[i] = max(-length / 2, min(length / 2, value))
                store.setRoomShape(room.with(outline: pts, arcs: next), commit: true)
            })
            TextField("Łuk", value: arc, format: .number.precision(.fractionLength(0...2)))
            .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 70).disabled(!store.canEdit)
            .numberStepper(arc, step: 0.05, disabled: !store.canEdit)
        }
    }

    private func format(_ value: Double) -> String { String(format: "%g", (value * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") }

    private var scenePanel: some View {
        LocationPanel(title: store.editorMode == .room ? "Sala" : "Scena", symbol: "map") {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text([detail?.locationName ?? "Bez lokalizacji", plan?.name].compactMap { $0 }.joined(separator: " · ")).font(.callout)
                    Spacer()
                    if store.canEdit && store.editorMode == .room {
                        Button { venueOpen = true } label: { Label("Zmień salę…", systemImage: "arrow.left.arrow.right") }.controlSize(.small)
                    }
                }
                if store.editorMode == .room {
                    roomPanelContent
                } else {
                    Text("Kształt sali, obszary, słupy, okna, drzwi i źródła prądu — w trybie „Sala” (przełącznik u góry); tutaj są zablokowane.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    arrangeContent
                }
            }
        }
    }

    /// Tryb „Sala”: części sal z rzutu, sala bez rzutu (wymiary, narożniki, łuki) i obszary.
    @ViewBuilder private var roomPanelContent: some View {
        Text("Wybierz w palecie „Prostokąt” albo „Owal” i przeciągnij po podłodze: Dodaj, Odejmij albo Część wspólna. Obszary przyciągają się do ścian, narożników i innych obszarów (przy przesuwaniu ⌥ — bez przyciągania). Słupy, okna i drzwi — z palety. Reszta sceny jest zablokowana.")
            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        if let plan, !plan.parts.isEmpty {
            Text("Części sal w wizualizacji (sale łączone — ściany przesuwne między nimi otwarte):").font(.caption).foregroundStyle(.secondary)
            ForEach(plan.parts, id: \.name) { part in
                Toggle(isOn: Binding(get: { detail?.parts.contains(part.name) ?? false }, set: { on in
                    var parts = detail?.parts ?? []
                    if on { parts.append(part.name) } else { parts.removeAll { $0 == part.name } }
                    Task { await store.setParts(parts) }
                })) {
                    Text(part.name + (part.heightM.map { " · wys. \(String(format: "%g", $0).replacingOccurrences(of: ".", with: ",")) m" } ?? ""))
                }
                .disabled(!store.canEdit)
            }
        } else if plan == nil, store.room != nil {
            roomEditor
        } else if plan == nil {
            Text("Bez rzutu obiektu — dodaj rzut w lokalizacji („Rzuty obiektu”), żeby ustawić scenę w sali.").font(.caption).foregroundStyle(.secondary)
        }
        if plan != nil || store.room != nil {
            VisualizationRoomShapesPanel(store: store, onPlan: plan != nil)
        }
    }

    /// Tryb „Aranżacja”: oś, przejście, przypisanie i „Publiczna”, oferta i event, sprzęt w scenie.
    @ViewBuilder private var arrangeContent: some View {
        Divider()
        axisEditor
        Divider()
        ownerSection
        linkRow("Oferta", detail?.offer?.label) { linkMode = .offer } clear: { Task { await store.link(offerID: .some(nil)) } }
        linkRow("Event", detail?.event?.label) { linkMode = .event } clear: { Task { await store.link(eventID: .some(nil)) } }
        Divider()
        let seats = SceneGeometry.seats(store.items)
        if seats.tables > 0 { Text("\(seats.tables) stołów · \(seats.seats) miejsc").font(.callout) }
        ForEach(SceneGeometry.counts(store.items, store.catalog)) { line in
            Text("\(line.count) × \(line.name)" + (line.owned.map { " (w magazynie \($0))" } ?? ""))
                .font(.callout)
                .foregroundStyle(line.owned.map { line.count > $0 } == true ? Color.red : Color.primary)
        }
        if store.items.isEmpty {
            Text("Dodaj scenę z palety po lewej — wyznacza punkt 0 i kierunek widowni.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private func roomText(_ room: SceneRoom) -> String {
        var text = "Sala bez rzutu obiektu"
        if !room.rooms.isEmpty {
            text += " (" + room.rooms.joined(separator: ", ") + ")"
        } else {
            text += room.hasShape ? " — własny kształt" : " — wymiary szacunkowe"
        }
        if room.hasShape {
            text += ": obrys \(format(room.length)) × \(format(room.width)) m, wysokość (Z)."
        } else {
            text += ": długość (X) × szerokość (Y) × wysokość (Z)."
        }
        return text
    }

    private func axisText(_ info: (axis: SceneAxis, manual: Bool)) -> String {
        let kind: String
        if info.manual {
            kind = "własna (punkt \(format(info.axis.x)), \(format(info.axis.y)) m)"
        } else if store.items.contains(where: { $0.kind == .stage }) {
            kind = "oś sceny (środek przedniej krawędzi)"
        } else {
            kind = "środek sali"
        }
        return "Oś symetrii — " + kind + ". Elementy przyciągają się do osi; „Powiel symetrycznie” w panelu elementu."
    }

    /// Oś symetrii (oś sceny, środek sali, wskazana na widoku; kierunek) i przejście między stołami.
    private var axisEditor: some View {
        let info = store.axis
        return VStack(alignment: .leading, spacing: 6) {
            Text(axisText(info))
                .font(.caption).foregroundStyle(.secondary)
            if store.canEdit {
                HStack(spacing: 4) {
                    Button("Oś sceny") { store.setAxis(nil) }.disabled(!info.manual)
                    Button("Środek sali") {
                        let c = store.venueCenter
                        store.setAxis(SceneAxis(x: Double(c.x), y: Double(c.y), rotation: info.axis.rotation))
                    }
                    Toggle(isOn: Binding(get: { scene.pick == .axis }, set: { scene.pick = $0 ? .axis : nil })) {
                        Label("Wskaż na widoku", systemImage: "scope")
                    }
                    .toggleStyle(.button)
                }
                .controlSize(.small)
            }
            if info.manual {
                HStack {
                    Text("Kierunek osi [°]").font(.caption)
                    Spacer()
                    let rotation = Binding(get: { info.axis.rotation }, set: { (value: Double) in
                        var next = info.axis
                        next.rotation = value
                        store.setAxis(next)
                    })
                    TextField("Kierunek", value: rotation, format: .number.precision(.fractionLength(0...2)))
                    .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 80).disabled(!store.canEdit)
                    .numberStepper(rotation, step: 1, disabled: !store.canEdit)
                }
            }
            Divider()
            floorEditor
            Divider()
            referenceEditor
            Divider()
            HStack {
                Text("Przejście między stołami [m]").font(.caption)
                Spacer()
                let passage = Binding(get: { store.passage }, set: { (value: Double) in store.setClearance(value) })
                TextField("Przejście", value: passage, format: .number.precision(.fractionLength(0...2)))
                .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 80).disabled(!store.canEdit)
                .numberStepper(passage, step: 0.05, disabled: !store.canEdit)
            }
            Text("Pierścienie przejść (przycisk „Przejścia” na widoku): krzesła i połowa przejścia — nachodzące pierścienie, za mało miejsca do sceny, słupa albo ściany są czerwone.")
                .font(.caption2).foregroundStyle(.secondary)
        }
    }

    /// Podłoga sali (u399): rodzaj (deski, płytki, wykładzina, beton) i kolor — wzór na podłodze w widoku i w plikach; od u407
    /// także próbka ze zdjęcia (`FloorSurfacePicker`).
    private var floorEditor: some View {
        let floor = store.floorSetting
        return FloorSurfacePicker(
            title: "Podłoga sali", none: "Nieopisana (jasna)", value: floor, canEdit: store.canEdit,
            sampleImage: floor?.sample.flatMap { store.graphicImages[$0.image] },
            hint: "Wzór na podłodze w widoku, w linku i w plikach dla klienta: deski 15 × 120 cm, płytki 60 × 60 cm z fugą, wykładzina, "
                + "beton albo próbka ze zdjęcia powtarzana na całej podłodze sali.",
            set: { store.setFloor($0) }, upload: { await store.uploadFloorSample($0) })
    }


    /// Zaznaczona linia odniesienia (u541): kierunek, długość, przesunięcie równoległe, strona sali, ściana, usunięcie.
    private func referencePanel(_ ref: SceneReference) -> some View {
        let angle = SceneGeometry.normalize(SceneReferenceLine.angle(ref))
        return LocationPanel(title: "Linia odniesienia", symbol: "ruler") {
            VStack(alignment: .leading, spacing: 8) {
                Text("Od tej linii liczą się odległości elementów („Od linii odniesienia” w panelu elementu i pozycja kursora pod widokiem). "
                     + "Na widoku: przeciągnij linię — przesuwa się równolegle, przeciągnij koniec — obrót i długość (⇧ — co 15°); "
                     + "strzałka pokazuje stronę sali.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Kierunek [°]").font(.caption).foregroundStyle(.secondary)
                        NumberField(title: "Kierunek", value: Binding(get: { angle }, set: { store.setReference(SceneReferenceLine.rotated(ref, to: $0)) }),
                                    step: 1, digits: 0...1, disabled: !store.canEdit)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Długość [m]").font(.caption).foregroundStyle(.secondary)
                        NumberField(title: "Długość", value: Binding(get: { SceneReferenceLine.length(ref) }, set: { v in
                            guard v >= 0.2 else { return }
                            store.setReference(ref.scaled(to: v))
                        }), step: 0.5, digits: 0...2, disabled: !store.canEdit)
                    }
                }
                if store.canEdit {
                    HStack(spacing: 4) {
                        Text("Przesuń").font(.caption).foregroundStyle(.secondary)
                        Button("−5 cm") { store.setReference(SceneReferenceLine.shifted(ref, by: -0.05)) }
                        Button("+5 cm") { store.setReference(SceneReferenceLine.shifted(ref, by: 0.05)) }
                        Button("+50 cm") { store.setReference(SceneReferenceLine.shifted(ref, by: 0.5)) }
                    }
                    .controlSize(.small)
                    .help("W stronę sali (+) albo od niej (−); na widoku też strzałki ↑ ↓.")
                    HStack(spacing: 4) {
                        Button { store.setReference(SceneReferenceLine.flipped(ref)) } label: { Label("Odwróć stronę sali", systemImage: "arrow.left.arrow.right") }
                        Toggle(isOn: Binding(get: { scene.pick == .reference }, set: { scene.pick = $0 ? .reference : nil })) {
                            Label("Do ściany", systemImage: "ruler")
                        }
                        .toggleStyle(.button)
                        .help("Kliknij przy ścianie — linia przejdzie na tę ścianę.")
                    }
                    .controlSize(.small)
                    HStack(spacing: 4) {
                        Button("Usuń linię", role: .destructive) { store.setReference(nil) }
                        Spacer()
                        Button("Gotowe") { store.referenceSelected = false }
                    }
                    .controlSize(.small)
                }
            }
        }
    }

    /// Linia odniesienia (u398): ściana, od której liczą się odległości (panel elementu, pozycja kursora pod widokiem).
    private var referenceEditor: some View {
        let ref = store.referenceSetting
        return VStack(alignment: .leading, spacing: 6) {
            Text("Linia odniesienia — " + (ref.map { "\(format(SceneReferenceLine.length($0))) m (na widoku turkusowa, przycisk „Linia” z prawej)" } ?? "brak")
                 + ". Od niej liczą się odległości elementów. Kliknij ją na widoku, żeby ją przesunąć albo obrócić.")
                .font(.caption).foregroundStyle(.secondary)
            if store.canEdit {
                HStack(spacing: 4) {
                    Toggle(isOn: Binding(get: { scene.pick == .reference }, set: { scene.pick = $0 ? .reference : nil })) {
                        Label("Wskaż ścianę", systemImage: "ruler")
                    }
                    .toggleStyle(.button)
                    Button("Usuń linię") { store.setReference(nil) }.disabled(ref == nil)
                }
                .controlSize(.small)
            }
        }
    }

    // MARK: Źródła prądu

    @State private var addRating = 32

    private var powerPanel: some View {
        let load = store.powerLoad
        let power = store.power
        return LocationPanel(title: "Źródła prądu", symbol: "powerplug") {
            VStack(alignment: .leading, spacing: 8) {
                Text(powerSummary(load))
                    .font(.caption).foregroundStyle(.secondary)
                if let note = power?.note { Text(note).font(.caption).foregroundStyle(.orange) }
                if power?.editable == true && store.editorMode == .arrange {
                    Text("Ustawianie i dodawanie źródeł — w trybie „Sala”.").font(.caption).foregroundStyle(.secondary)
                }
                ForEach(power?.points ?? []) { point in
                    powerRow(point, slot: load.perPoint[point.key], editable: power?.editable == true && store.editorMode == .room)
                }
                if let power, power.frame != nil, power.points.isEmpty {
                    Text("W karcie sal lokalizacji nie ma jeszcze opisanych gniazd ani przyłączy.").font(.caption).foregroundStyle(.secondary)
                }
                if let power, power.editable, power.frame != nil, store.editorMode == .room {
                    HStack(spacing: 4) {
                        Toggle(isOn: Binding(get: { scene.pick == .add(voltage: 230, rating: 16) }, set: { scene.pick = $0 ? .add(voltage: 230, rating: 16) : nil })) {
                            Label("Gniazdo 230 V", systemImage: "plus")
                        }
                        Toggle(isOn: Binding(get: { scene.pick == .add(voltage: 400, rating: addRating) },
                                             set: { scene.pick = $0 ? .add(voltage: 400, rating: addRating) : nil })) {
                            Label("Przyłącze 400 V", systemImage: "plus")
                        }
                        Picker("", selection: $addRating) { ForEach(ScenePower.ratings400, id: \.self) { Text("\($0) A").tag($0) } }
                            .labelsHidden().frame(width: 70)
                    }
                    .toggleStyle(.button)
                    .controlSize(.small)
                }
                if let locationID = detail?.locationId {
                    Button { workspace.showLocation(locationID) } label: { Label("Opis źródeł w karcie lokalizacji", systemImage: "mappin.and.ellipse") }
                        .buttonStyle(.link).font(.caption)
                }
            }
        }
    }

    /// Obciążenie punktu jednym wierszem: „Obciążenie 4,2 kW z 22,2 kW · 3 el., najdalej 12,5 m”.
    private func loadText(_ point: VisualizationPowerPoint, _ slot: ScenePower.Slot?) -> String {
        guard let slot else { return "Bez sprzętu w pobliżu" }
        var text = "Obciążenie " + ScenePower.kilowatts(slot.watts)
        if let capacity = point.capacity {
            text += " z " + ScenePower.kilowatts(capacity)
            if point.voltage == 230 { text += " (obwód 16 A)" }
        }
        text += " · \(slot.items) el., najdalej \(format(slot.farthest)) m"
        return text
    }

    /// Pobór sprzętu w scenie jednym wierszem (panel „Źródła prądu”).
    private func powerSummary(_ load: ScenePower.Load) -> String {
        var text = "Pobór sprzętu w scenie: " + ScenePower.kilowatts(load.total)
        if load.unknown > 0 { text += " · bez danych o poborze: \(load.unknown) el. (karta sprzętu → parametry techniczne)" }
        return text + ". Każdy element liczy się do najbliższego ustawionego źródła (linie — „Prąd” na widoku)."
    }

    private func powerRow(_ point: VisualizationPowerPoint, slot: ScenePower.Slot?, editable: Bool) -> some View {
        let over = slot.map { s in point.capacity.map { s.watts > $0 } ?? false } ?? false
        return VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 6) {
                Image(systemName: "powerplug").foregroundStyle(point.voltage == 230 ? Color.blue : Color.red)
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(point.roomName) · \(point.label)").font(.callout)
                    Text(point.position).font(.caption).foregroundStyle(.secondary).lineLimit(1).help(point.position)
                    if point.at != nil {
                        Text(loadText(point, slot))
                            .font(.caption).foregroundStyle(over ? Color.red : Color.secondary)
                    } else {
                        Text("Nie ustawione na planie").font(.caption).foregroundStyle(.orange)
                    }
                }
            }
            if editable {
                HStack(spacing: 4) {
                    Toggle(isOn: Binding(get: { scene.pick == .place(point.key) }, set: { scene.pick = $0 ? .place(point.key) : nil })) {
                        Label(point.at == nil ? "Ustaw na widoku" : "Przenieś", systemImage: "scope")
                    }
                    .toggleStyle(.button)
                    if point.at != nil {
                        Button("Zdejmij z planu") { Task { await store.powerOp(["action": .string("unplace"), "key": .string(point.key)]) } }
                    }
                }
                .controlSize(.small)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Przypisany pracownik i „Publiczna” (u393; bez migracji 20261212240000 — nic).
    @ViewBuilder private var ownerSection: some View {
        if let detail, detail.owners == true {
            VStack(alignment: .leading, spacing: 4) {
                Text("Przypisana").font(.caption).foregroundStyle(.secondary)
                HStack {
                    Text((detail.owner ?? "—") + (detail.mine == true ? " (ja)" : "")).lineLimit(1)
                    Spacer()
                    if detail.canAssign == true && store.canEdit {
                        Button {
                            assigning = VisualizationAssignTarget(id: detail.id, name: detail.name, ownerId: detail.ownerId,
                                                                  mine: detail.mine == true, isPublic: detail.isPublic == true)
                        } label: { Image(systemName: "person.crop.circle") }
                            .buttonStyle(.borderless)
                            .disabled(store.hasChanges)
                            .infoPopover("Przypisz…", store.hasChanges ? "Najpierw zapisz zmiany w scenie."
                                         : "Pracownik, do którego wizualizacja jest przypisana — on ją zmienia i usuwa.")
                    }
                }
                Toggle("Publiczna", isOn: Binding(get: { detail.isPublic == true }, set: { on in
                    Task { await store.setPublic(detail.id, on) }
                }))
                .disabled(!store.canEdit)
                .infoPopover("Publiczna", "Publiczną widzą wszyscy z dostępem do wizualizacji i mogą zacząć od niej własną. Prywatną — przypisany pracownik, zarządzanie i osoby z dostępem do przypiętej oferty lub eventu.")
            }
            Divider()
        }
    }

    private func linkRow(_ title: String, _ value: String?, pick: @escaping () -> Void, clear: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            HStack {
                Text(value ?? "—").lineLimit(1)
                Spacer()
                if store.canEdit {
                    Button { pick() } label: { Image(systemName: "link") }.buttonStyle(.borderless)
                    if value != nil { Button { clear() } label: { Image(systemName: "xmark") }.buttonStyle(.borderless) }
                }
            }
        }
    }

    private var filesPanel: some View {
        LocationPanel(title: "Pliki i widoki", symbol: "cube.transparent") {
            VStack(alignment: .leading, spacing: 8) {
                if let build = detail?.build {
                    viewsState
                    buildNote(build)
                    let files = build.files ?? [:]
                    ForEach(VisualizationFiles.images, id: \.self) { key in
                        if let file = files[key], let address = file.url, let url = URL(string: address) {
                            AsyncImage(url: url) { phase in
                                if let image = phase.image { image.resizable().scaledToFit() } else { ProgressView().controlSize(.small).frame(height: 120) }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                            .opacity(store.refreshing || detail?.upToDate != true ? 0.6 : 1)
                            .onTapGesture { NSWorkspace.shared.open(url) }
                            .help(file.label)
                        }
                    }
                    if let mapp = build.summary?.mapp3d {
                        Text("MAPP 3D: \(mapp.glosniki ?? 0) zestawów, \(mapp.skrzynie ?? 0) skrzyń, \(mapp.mikrofony?.count ?? 0) mikrofony"
                             + (mapp.pobor_pradu_230V_A.map { " · ok. \(Int($0.rounded())) A (230 V)" } ?? ""))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach((build.summary?.magazyn ?? []).filter { $0.wystarczy == false }, id: \.sprzet) { line in
                        Label("\(line.sprzet): potrzeba \(line.uzyte), w magazynie \(line.w_magazynie ?? 0)", systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(.red)
                    }
                    ForEach(build.problems, id: \.self) { Label($0, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange) }
                    if let usdz = files["scena_usdz"]?.url.flatMap(URL.init(string:)) {
                        Button { Task { quickLook = await download(usdz, name: "wizualizacja.usdz", into: FileManager.default.temporaryDirectory) } } label: {
                            Label("Podgląd 3D", systemImage: "cube")
                        }
                    }
                    ForEach(files.keys.filter { !$0.hasPrefix("obrot_") }.sorted(), id: \.self) { key in
                        if let file = files[key], let url = file.url.flatMap(URL.init(string:)) {
                            Button {
                                Task {
                                    let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
                                    if let saved = await download(url, name: file.name, into: folder) {
                                        NSWorkspace.shared.activateFileViewerSelecting([saved])
                                    }
                                }
                            } label: { Label(file.label, systemImage: "arrow.down.circle") }
                            .buttonStyle(.link)
                        }
                    }
                    if let sent = detail?.sentToEventAt.flatMap(ISO8601DateFormatter.visualizationDate) {
                        Text("Wysłane do magazynu \(sent.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(.secondary)
                    }
                } else {
                    if store.refreshing { viewsState }
                    Text(store.canEdit ? "Widoki 3D, rzut i pliki dla Capture i MAPP 3D przygotują się same po zapisie sceny."
                         : "Widoki przygotuje przypisany pracownik.").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    /// Stan widoków (u395): odświeżane w tle po zapisie, aktualne, po zapisie, przeliczenie się nie udało (u405) albo nieaktualne
    /// (bez prawa zmiany).
    @ViewBuilder private var viewsState: some View {
        let upToDate = detail?.upToDate == true
        let failed = store.openedBuildFailure != nil
        if store.refreshing || (!failed && store.canEdit && !upToDate && !store.hasChanges && !store.items.isEmpty) {
            HStack(spacing: 6) {
                ProgressView().controlSize(.small)
                Text("odświeżam w tle").font(.caption).foregroundStyle(Color.accentColor)
            }
        } else if failed && !upToDate && !store.hasChanges {
            Label("nie udało się przeliczyć", systemImage: "exclamationmark.octagon").font(.caption).foregroundStyle(.red)
        } else if upToDate {
            Label("aktualne", systemImage: "checkmark.circle").font(.caption).foregroundStyle(.green)
        } else if store.hasChanges {
            Label("odświeżę po zapisie", systemImage: "clock").font(.caption).foregroundStyle(.secondary)
        } else {
            Label("nieaktualne", systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange)
        }
    }

    /// Nieaktualne widoki: z kiedy są i — gdy ostatnie przeliczenie się nie udało — powód z wizualizatora (u405).
    @ViewBuilder private func buildNote(_ build: VisualizationBuild) -> some View {
        let built = build.builtAt.flatMap(ISO8601DateFormatter.visualizationDate)?.formatted(date: .abbreviated, time: .shortened)
        if detail?.upToDate != true && !store.refreshing {
            if let failure = store.openedBuildFailure {
                Label(failure + (built.map { " Widoki i pliki są z \($0) — nie pokazują obecnego ustawienia." } ?? "")
                      + " Spróbuj ponownie przyciskiem „Przelicz”.", systemImage: "exclamationmark.triangle")
                    .font(.caption).foregroundStyle(.red)
            } else if let built {
                Text("Widoki i pliki z \(built) — po przeliczeniu pokażą obecne ustawienie.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    /// Lista sprzętu zapisana przy „Przelicz” (u538, jak w panelu wizualizacji w CRM): z niej event (Sprzęt → „Pobierz z wizualizacji”)
    /// i kalkulacja („Z wizualizacji”) pobierają sprzęt.
    private var equipmentPanel: some View {
        LocationPanel(title: "Lista sprzętu (z „Przelicz”)", symbol: "shippingbox") {
            VStack(alignment: .leading, spacing: 6) {
                if let build = detail?.build, let lines = build.equipment, !lines.isEmpty {
                    Text(equipmentSummary(build, lines)).font(.caption).foregroundStyle(.secondary)
                    if detail?.upToDate != true || store.hasChanges {
                        Label("Scena zmieniła się od zapisu — użyj „Przelicz”, żeby lista była aktualna.", systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(.orange)
                    }
                    ForEach(lines, id: \.equipmentId) { line in
                        HStack(alignment: .firstTextBaseline) {
                            Text("\(line.count) ×").monospacedDigit().frame(minWidth: 34, alignment: .trailing)
                            Text(line.name).lineLimit(2)
                            Spacer(minLength: 4)
                            if let owned = line.owned {
                                Text("w magazynie \(owned)").foregroundStyle(line.count > owned ? Color.orange : Color.secondary)
                            }
                        }
                        .font(.caption)
                    }
                    Text(detail?.event != nil || detail?.offer != nil
                         ? "W evencie: Sprzęt → „Pobierz z wizualizacji” (checklista), w kalkulacji — „Z wizualizacji”."
                         : "Przypnij wizualizację do eventu albo oferty — wtedy event pobierze tę listę do checklisty i kalkulacji.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("Użyj „Przelicz” — zapisze listę użytego sprzętu dla eventu i kalkulacji.").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    /// „Zapisana 23 gru 2026, 22:10 · 13 poz., 58 szt. · Hotel Omega · Nautica I”.
    private func equipmentSummary(_ build: VisualizationBuild, _ lines: [VisualizationEquipmentSource.Line]) -> String {
        var parts: [String] = []
        if let date = build.builtAt.flatMap(ISO8601DateFormatter.visualizationDate) {
            parts.append("Zapisana " + date.formatted(date: .abbreviated, time: .shortened))
        } else {
            parts.append("Zapisana")
        }
        let units = lines.reduce(0) { $0 + $1.count }
        parts.append("\(lines.count) poz., \(units) szt.")
        if let scope = build.equipmentScope?.label, !scope.isEmpty { parts.append(scope) }
        return parts.joined(separator: " · ")
    }

    private var sharePanel: some View {
        LocationPanel(title: "Link dla klienta", symbol: "link") {
            VStack(alignment: .leading, spacing: 8) {
                Text("Zapisana scena w 3D — obracanie, przybliżanie, widoki z góry, z przodu i z boku, warstwy; gdy przeliczenie jest aktualne, "
                     + "także widoki z wizualizatora i model do rozszerzonej rzeczywistości na iPhonie. Bez logowania.")
                    .font(.caption).foregroundStyle(.secondary)
                if let link = detail?.shareUrl {
                    // Co widzi klient (u577): otwarty link sam wczytuje nową wersję po zapisie i po przeliczeniu.
                    let current = detail?.upToDate == true && !store.hasChanges
                    Text(store.hasChanges ? "Niezapisane zmiany — klient zobaczy je po zapisie."
                         : current ? "Klient widzi aktualną wersję — otwarty link odświeży się sam."
                         : "Klient widzi zapisaną scenę 3D; widoki z wizualizatora pojawią się po udanym przeliczeniu.")
                        .font(.caption).foregroundStyle(current ? Color.secondary : Color.orange)
                        .fixedSize(horizontal: false, vertical: true)
                    HStack {
                        Text(link).font(.caption).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
                        Button {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(link, forType: .string)
                            workspace.succeed("Skopiowano")
                        } label: { Image(systemName: "doc.on.doc") }.buttonStyle(.borderless)
                    }
                    if store.canEdit { Button("Wyłącz link", role: .destructive) { Task { await store.share(false) } } }
                } else if store.canEdit {
                    Button { Task { await store.share(true) } } label: { Label("Utwórz link", systemImage: "link.badge.plus") }
                        .disabled(store.items.isEmpty)
                }
            }
        }
    }

    /// Pobiera plik do folderu (bez nadpisywania: „nazwa 2.ext”); `nil` — błąd (komunikat w pasku).
    private func download(_ url: URL, name: String, into folder: URL) async -> URL? {
        do {
            let (temp, response) = try await URLSession.shared.download(from: url)
            guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else { throw URLError(.badServerResponse) }
            let base = (name as NSString).deletingPathExtension
            let ext = (name as NSString).pathExtension
            var target = folder.appendingPathComponent(name)
            var n = 2
            while FileManager.default.fileExists(atPath: target.path) {
                target = folder.appendingPathComponent("\(base) \(n)" + (ext.isEmpty ? "" : ".\(ext)"))
                n += 1
            }
            try FileManager.default.moveItem(at: temp, to: target)
            return target
        } catch {
            workspace.error = "Nie udało się pobrać pliku \(name)."
            return nil
        }
    }
}

/// Kropka w przycisku zamknięcia okna przy niezapisanych zmianach (jak w dokumentach macOS); znika z edytorem.
private struct WindowEditedMarker: NSViewRepresentable {
    let edited: Bool

    func makeNSView(context: Context) -> NSView { NSView() }

    func updateNSView(_ view: NSView, context: Context) {
        let edited = edited
        // Okno jest znane dopiero po podpięciu widoku; zmiana poza aktualizacją widoku SwiftUI.
        DispatchQueue.main.async { [weak view] in
            if let window = view?.window, window.isDocumentEdited != edited { window.isDocumentEdited = edited }
        }
    }

    static func dismantleNSView(_ view: NSView, coordinator: ()) {
        view.window?.isDocumentEdited = false
    }
}

// MARK: Właściwości elementu

/// Krok strzałek pola liczby w wizualizacji (u464, jak `numberField` w CRM): metry — 0,05, stopnie i reszta — 1.
private func visualizationStep(_ title: String) -> Double { title.hasSuffix("[m]") ? 0.05 : 1 }

struct VisualizationItemPanel: View {
    @ObservedObject var store: VisualizationsStore
    let item: SceneItem
    let ceiling: Double?
    /// Element zaznaczonej grupy w stosie paneli (u461): „Powiel”, „Powiel symetrycznie” i „Usuń” — tylko ten element.
    var inGroup = false
    let changeEquipment: () -> Void

    private var entry: SceneCatalogItem? { item.equipmentId.flatMap { store.catalog[$0] } }

    /// Zmiana mocowania / ustawienia (u416): na statyw Gravity — wysokość spoza zakresu statywu zmieniona na 1,8 m (TLS P 431).
    /// Urządzenie oświetleniowe (u529): sztyca dobrana do wysokości zapisana w scenie i karty płyty i sztycy z magazynu (`cards`).
    static func setStand(_ item: inout SceneItem, key: String, value: String, stand: Bool, cards: [String: SceneCatalogItem]? = nil) {
        item.params[key] = .text(value)
        if stand && !SceneStructures.Gravity.range.contains(item.z) { item.z = 1.8 }
        if stand { SceneStand.choose(&item, z: item.z, cards: cards) }
    }

    /// Lampy na jednej płycie (u529): nazwa drugiej lampy, `front` — ta stoi z przodu, o ile przednia zasłania tylną [m].
    private struct StandCover: Identifiable {
        let id: String
        let name: String
        let front: Bool
        let cover: Double
    }

    private func standCovers(_ items: [SceneItem]) -> [StandCover] {
        if let shared = SceneStand.host(item, items) {
            return [StandCover(id: shared.host.id, name: shared.host.name, front: false,
                               cover: SceneStand.cover(shared.host, store.catalogEntry(shared.host), item))]
        }
        return SceneStand.guests(item, items).map {
            StandCover(id: $0.id, name: $0.name, front: true, cover: SceneStand.cover(item, entry?.catalog, $0))
        }
    }

    private func standCoverText(_ c: StandCover) -> String {
        let cm = Int((abs(c.cover) * 100).rounded())
        if c.front {
            return c.cover > 0.005 ? "Ta lampa zasłania tylną „\(c.name)” na \(cm) cm — podnieś tylną albo obniż tę." : "Tylna lampa „\(c.name)” — \(cm) cm nad tą."
        }
        return c.cover > 0.005 ? "Przednia lampa „\(c.name)” zasłania tę na \(cm) cm — podnieś tę albo obniż przednią." : "Nad przednią lampą „\(c.name)” — prześwit \(cm) cm."
    }

    /// Lampa, na której płycie stoi (albo stała — po przesunięciu poza gniazdo) ta lampa; `nil` — własna płyta bez wskazania.
    private func standHostItem(_ items: [SceneItem]) -> SceneItem? {
        if let shared = SceneStand.host(item, items) { return shared.host }
        guard let id = item.params["stand_host"]?.string,
              SceneStand.shares(item),
              let host = items.first(where: { $0.id == id && $0.id != item.id && SceneStand.shares($0) }),
              SceneStand.host(host, items) == nil else { return nil }
        return host
    }

    private func standPoleLabel(_ kind: String, _ cards: [String: SceneCatalogItem]?) -> String {
        let pole = SceneStructures.Gravity.standPole(kind)
        let label = "\(SceneStructures.Gravity.poleLabel(kind)) \(SceneTower.metres(pole.min).dropLast(2))–\(SceneTower.metres(pole.max))"
        guard let card = cards?[kind] else { return label }
        return label + " — magazyn (\(card.catalog.quantityOwned.map(String.init) ?? "?") szt.)"
    }

    private func standCount(_ what: String, _ card: SceneCatalogItem?, key: String, loaded: Bool) -> some View {
        let reason = card != nil ? "karta jest w magazynie." : loaded ? "nie ma jej karty w magazynie." : "wczytuję magazyn…"
        return HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text("\(what) nie liczy się do listy sprzętu — " + reason).font(.caption).foregroundStyle(.orange)
            if let card, store.canEdit {
                Button("Policz z magazynu") { store.update(item.id) { $0.params[key] = .text(card.equipmentId) } }.buttonStyle(.link).font(.caption)
            }
        }
    }

    /// Cameo Matrix (u534, jak w CRM): na pałąku albo panele bez pałąka łączone w ścianę bez szczelin (jak moduły LED) — panele
    /// w poziomie i w pionie.
    @ViewBuilder private var matrixWallTools: some View {
        let M = SceneStructures.Matrix3ww.self
        let wall = M.wall(item, entry?.catalog)
        Picker("Panel", selection: Binding(get: { wall != nil }, set: { on in
            store.update(item.id) { target in
                if on { target.params["matrix_wall"] = .flag(true) } else { target.params["matrix_wall"] = nil }
            }
        })) {
            Text("Na pałąku").tag(false)
            Text("Bez pałąka — panele łączone").tag(true)
        }
        .disabled(!store.canEdit)
        if let wall {
            Stepper("Panele w poziomie: \(wall.cols)", value: Binding(get: { wall.cols }, set: { v in
                store.update(item.id) { $0.params["matrix_cols"] = .number(Double(v)) }
            }), in: 1...M.wallMax.cols)
            .disabled(!store.canEdit)
            Stepper("Panele w pionie: \(wall.rows)", value: Binding(get: { wall.rows }, set: { v in
                store.update(item.id) { $0.params["matrix_rows"] = .number(Double(v)) }
            }), in: 1...M.wallMax.rows)
            .disabled(!store.canEdit)
        }
    }

    /// Statyw pod urządzeniem (u529, jak `FixtureStandPanel` w CRM): sztyca do wyboru (Athletic SAT-3, Gravity SP 2332 B, TLS P 431)
    /// ze sztukami w magazynie, płyta i sztyca na liście sprzętu, gniazdo na płycie innej lampy i zasłanianie lamp na jednej płycie.
    @ViewBuilder private var fixtureStandTools: some View {
        let items = store.items
        let cards = store.standCards
        let support = SceneGeometry.standSupport(item, items)
        let length = SceneStand.poleLength(item, items)
        let pole = SceneStand.pole(item)
        let shared = SceneStand.host(item, items)
        let host = standHostItem(items)
        let note = SceneStand.poleNote(pole ?? SceneStructures.Gravity.autoPole(item.z - support), length)
        let placeText = shared.map { "Sztyca \(SceneTower.metres(length)) nad gniazdem płyty lampy „\($0.host.name)”" }
            ?? "Płyta Gravity WB 431 B, sztyca \(SceneTower.metres(length)) nad gniazdem"
        Picker("Sztyca", selection: Binding(get: { pole ?? "" }, set: { setStandPole($0) })) {
            if pole == nil { Text("Gravity — dobór po wysokości").tag("") }
            ForEach(SceneStructures.Gravity.poleKinds, id: \.self) { kind in
                Text(standPoleLabel(kind, cards)).tag(kind)
            }
        }
        .disabled(!store.canEdit)
        Text(placeText + (support > 0 ? " · na podwyższeniu \(SceneTower.metres(support))" : "")).font(.caption).foregroundStyle(.secondary)
        if let note { Text(note).font(.caption).foregroundStyle(.orange) }
        if shared == nil, item.params["stand_base_id"]?.string == nil {
            standCount("Płyta", cards?["plate"], key: "stand_base_id", loaded: cards != nil)
        }
        if let pole, item.params["stand_pole_id"]?.string == nil {
            standCount("Sztyca", cards?[pole], key: "stand_pole_id", loaded: cards != nil)
        }
        if let host {
            let taken = Set(SceneStand.guests(host, items).filter { $0.id != item.id }.map { $0.params["stand_socket"]?.number == 2 ? 2 : 1 })
            Picker("Na płycie lampy „\(host.name)”", selection: Binding(get: { shared?.socket ?? 0 }, set: { setStandSocket($0, host: host) })) {
                if shared == nil { Text("Poza gniazdem — własna płyta").tag(0) }
                ForEach(SceneStand.sockets.filter { !taken.contains($0.value) }, id: \.value) { socket in
                    Text("Gniazdo \(socket.label)").tag(socket.value)
                }
            }
            .disabled(!store.canEdit)
            if store.canEdit {
                Button("Osobny statyw z własną płytą") { detachStand() }.buttonStyle(.link).font(.caption)
            }
        }
        let covers = standCovers(items)
        ForEach(covers) { c in
            Text(standCoverText(c)).font(.caption).foregroundStyle(c.cover > 0.005 ? Color.orange : Color.secondary)
        }
        if SceneStand.shares(item) && host == nil && covers.isEmpty {
            Text("Druga lampa na tej płycie: przysuń ją, zaznacz obie i kliknij ikonę powiązania.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private func setStandPole(_ kind: String) {
        guard SceneStructures.Gravity.poleKinds.contains(kind) else { return }
        let card: String? = store.standCards?[kind]?.equipmentId
        store.update(item.id) { target in
            target.params["stand_pole"] = .text(kind)
            target.params["stand_pole_id"] = card.map { SceneParam.text($0) }
        }
    }

    /// Lampa do gniazda płyty innej lampy (u529): położenie gniazda w rzucie.
    private func setStandSocket(_ socket: Int, host: SceneItem) {
        guard socket == 1 || socket == 2 else { return }
        let at = SceneStand.socketPoint(host, socket)
        store.update(item.id) { target in
            target.x = (at.x * 1000).rounded() / 1000
            target.y = (at.y * 1000).rounded() / 1000
            target.params["stand_socket"] = .number(Double(socket))
        }
    }

    /// Osobny statyw (u529): lampa bez wskazania płyty innej — z własną płytą.
    private func detachStand() {
        store.update(item.id) { target in
            target.params["stand_host"] = nil
            target.params["stand_socket"] = nil
        }
    }

    /// Opis statywu pod elementem: sztyca według wysokości i zakres (jak `standText` w CRM).
    /// Statyw Gravity pod elementem: sztyca i wysokość statywu (od podłogi albo od wierzchu podwyższenia — u445, jak `standText` w CRM).
    static func standText(_ z: Double, support: Double = 0) -> String {
        let h = z - support
        let pole = SceneStructures.Gravity.isTLS(h) ? "TLS P 431" : "SP 2332 B"
        typealias G = SceneStructures.Gravity
        // Luka między SP 2332 B (do 1,415 m) a TLS P 431 (od 1,445 m) — tej wysokości nie ustawi żadna sztyca.
        let spTop: Double = G.plateTop + G.sp.max
        let tlsLow: Double = G.plateTop + G.tls.min
        let outside: Bool = h < G.range.lowerBound - 1e-6 || h > G.range.upperBound + 1e-6
        let gap: Bool = h > spTop + 1e-6 && h < tlsLow - 1e-6
        func m(_ v: Double) -> String { String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") + " m" }
        let text = "Statyw Gravity WB 431 B + \(pole) · \(m(h))" + (support > 0 ? " na podwyższeniu \(m(support))" : "")
        guard outside || gap else { return text }
        return text + " — tej wysokości nie ustawi statyw Gravity (0,84–1,42 m albo 1,45–2,42 m)."
    }

    /// Krok strzałek parametru (u464, jak w CRM): szerokość i głębokość sceny z karty — wymiar podestu, reszta — z listy parametrów.
    private func paramStep(_ spec: SceneNumberParam) -> Double {
        if item.kind == .stage, let size = entry?.catalog.size {
            if spec.key == "width", size.w > 0 { return size.w }
            if spec.key == "depth", size.d > 0 { return size.d }
        }
        return spec.step
    }

    private func value(_ get: @escaping (SceneItem) -> Double, _ set: @escaping (inout SceneItem, Double) -> Void) -> Binding<Double> {
        Binding(get: { get(item) }, set: { v in store.update(item.id) { set(&$0, v) } })
    }

    /// Zablokowany element (u461): położenie, kierunek i wysokość podstawy — tylko do odczytu.
    private var fixed: Bool { item.isLocked }

    var body: some View {
        LocationPanel(title: item.kind.label, symbol: item.kind.symbol) {
            VStack(alignment: .leading, spacing: 8) {
                // Kłódka (u461): bez przesuwania, obracania i usuwania; parametry zostają do zmiany.
                Toggle(isOn: Binding(get: { item.isLocked }, set: { store.setLocked([item.id], $0) })) {
                    Label(item.isLocked ? "Zablokowany" : "Zablokuj", systemImage: item.isLocked ? "lock.fill" : "lock.open")
                }
                .toggleStyle(.button)
                .controlSize(.small)
                .disabled(!store.canEdit)
                .help(item.isLocked ? "Kliknij, aby odblokować" : "Zablokuj — bez przesuwania, obracania i usuwania (parametry zostają do zmiany)")
                if !inGroup, let top = SceneGroups.path(item).first {
                    HStack {
                        Text("W grupie „\(store.groupNames[top] ?? "Grupa")”").font(.caption).lineLimit(1)
                        Spacer()
                        Button("Zaznacz grupę") { store.selectUnit(of: item.id) }.buttonStyle(.link).font(.caption)
                    }
                    .padding(6)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.secondary.opacity(0.08)))
                }
                TextField("Nazwa", text: Binding(get: { item.name }, set: { v in store.update(item.id) { $0.name = String(v.prefix(120)) } }))
                    .textFieldStyle(.roundedBorder).disabled(!store.canEdit)
                // Narożnik kratownicy (u526): karta z magazynu w narzędziach narożnika.
                if item.kind.needsEquipment, SceneTower.corner(item) == nil {
                    HStack {
                        Text(entry?.catalog.name ?? "Sprzęt usunięty z magazynu").font(.callout)
                        Spacer()
                        if store.canEdit { Button("Zmień", action: changeEquipment) }
                    }
                    if entry?.fallback == true {
                        Text("Bez wpisu „Wizualizacja” na karcie — prostopadłościan z wymiarów karty.").font(.caption).foregroundStyle(.orange)
                    }
                    if let size = entry?.catalog.size {
                        Text("\(format(size.w)) × \(format(size.d)) × \(format(size.h)) m" + (entry?.hasModel == true ? " · model 3D" : ""))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 6) {
                    GridRow {
                        field("X [m]", value({ $0.x }, { $0.x = ($1 * 1000).rounded() / 1000 }), fixed: fixed)
                        field("Y [m]", value({ $0.y }, { $0.y = ($1 * 1000).rounded() / 1000 }), fixed: fixed)
                    }
                    GridRow {
                        field("Kierunek [°]", value({ $0.rotation }, { $0.rotation = SceneGeometry.normalize($1) }), fixed: fixed)
                        if !SceneKind.lockedHeight.contains(item.kind) {
                            field(SceneTower.corner(item) != nil ? "Wysokość (środek węzła) [m]"
                                    : item.kind == .truss && !SceneTower.isTower(item) ? "Wysokość (środek) [m]"
                                    : item.kind == .mirror_ball ? "Wysokość zawieszenia [m]"
                                    : item.kind == .banner ? "Górna krawędź [m]"
                                    : item.kind == .projection_screen ? "Montaż (sufit) [m]"
                                    : item.kind == .tv && item.params["mount"]?.string == "truss" ? "Spód rury kratownicy [m]"
                                    : item.kind == .fixture && SceneStand.onStand(item) && FixtureAim.kind(item.params["type"]?.string) == "bar"
                                    ? "Wysokość wierzchu belki [m]" : "Wysokość podstawy [m]",
                                  value({ $0.z }, { $0.z = min(50, max(-5, $1)) }), fixed: fixed)
                        }
                    }
                    if item.kind == .speaker {
                        GridRow { field("Pochylenie [°]", value({ $0.tilt }, { $0.tilt = min(90, max(-90, $1)) })) }
                    }
                    // Kratownica (u535): odcinki w panelu kratownicy (`straightTrussTools`), nie jako liczba.
                    ForEach(item.kind == .truss ? [] : item.kind.numberParams, id: \.key) { spec in
                        GridRow {
                            field(spec.label + (spec.unit.map { " [\($0)]" } ?? ""), value({ $0.number(spec.key, spec.min) }, { target, v in
                                target.params[spec.key] = .number(min(spec.max, max(spec.min, v)))
                            }), step: paramStep(spec))
                        }
                    }
                }
                if item.kind == .truss {
                    trussTools
                        .task(id: item.id) { await store.loadTowerParts() }
                }
                if item.kind == .mirror_ball {
                    mirrorBallTools
                }
                if item.kind == .stanchion {
                    stanchionTools
                }
                if item.kind == .furniture {
                    furnitureTools
                }
                if item.kind == .attraction {
                    attractionTools
                        .task(id: item.id) { await store.loadAttractionCards() }
                }
                if item.kind == .scenery {
                    sceneryTools
                        .task(id: item.id) { if SceneScenery.of(item).piece == .fallingStar { await store.loadStarCards() } }
                }
                if item.kind == .banner {
                    bannerTools
                        .task(id: item.id) { await store.loadStandCards() }
                }
                if item.kind == .person {
                    personTools
                }
                if item.kind == .dancers {
                    dancersTools
                }
                if item.kind == .dj_booth, SceneStructures.djBoothLook(entry?.catalog) == "gravity" {
                    djDeskTools
                        .task(id: item.id) { await store.loadGearCards() }
                }
                if item.kind == .projection_screen {
                    rollScreenTools
                }
                if item.kind == .tv {
                    tvTools
                        .task(id: item.id) { await store.loadTvStands() }
                }
                if SceneClearance.kinds.contains(item.kind) {
                    passageTools
                }
                if item.kind == .table_round || item.kind == .table_rect || item.kind == .seating {
                    tableTools
                        .task(id: item.kind) { if item.kind != .seating { await store.loadTableWare() } }
                }
                if item.kind == .stage {
                    stageTools
                }
                if item.kind == .dance_floor {
                    danceFloorTools
                }
                if item.kind == .fixture {
                    Picker("Mocowanie", selection: Binding(get: {
                        FixtureAim.mount(item.params) == "upright" ? "upright" : item.params["mount"]?.string ?? "standing"
                    }, set: { v in
                        store.update(item.id) { SceneStand.setMount(&$0, v, size: entry?.catalog.size, cards: store.standCards) }
                    })) {
                        ForEach(SceneStand.mounts(item.params["type"]?.string), id: \.value) { m in Text(m.label).tag(m.value) }
                    }
                    .disabled(!store.canEdit)
                    .task(id: item.id) { await store.loadStandCards() }
                    if SceneGeometry.isMatrix(item, entry?.catalog) {
                        matrixWallTools
                    }
                    if item.params["mount"]?.string == "stand" {
                        fixtureStandTools
                    }
                    FixtureLightFields(store: store, ids: [item.id])
                    FixtureDmxFields(store: store, item: item)
                }
                if item.kind == .speaker {
                    // Subwoofer (u440): bez statywu; podwieszony — tylko z olinowaniem (900-LFC: MRK-900 pod ramą MG-LEOPARD/900).
                    let stacks = SceneSubwoofer.allowed(entry?.catalog)
                    let stack = SceneSubwoofer.stack(item, entry?.catalog)
                    if stacks.count > 1 {
                        Picker("Ustawienie", selection: Binding(get: { stack }, set: { v in
                            store.update(item.id) { Self.setStand(&$0, key: "stack", value: v, stand: v == "stand") }
                        })) {
                            ForEach(stacks, id: \.value) { Text($0.label).tag($0.value) }
                        }
                        .disabled(!store.canEdit)
                    } else {
                        LabeledContent("Ustawienie", value: stacks.first?.label ?? "Na podłodze (stos)")
                    }
                    if stack == "stand" {
                        Text(Self.standText(item.z, support: SceneGeometry.standSupport(item, store.items))).font(.caption).foregroundStyle(.secondary)
                    }
                    if SceneSpeakerLay.canLie(entry?.catalog) {
                        // KS212C (u443): pionowo albo na boku; stos tylko na boku (QSC, najwyżej 2).
                        let count = Int(item.number("count", 1).rounded())
                        Picker("Ułożenie", selection: Binding(get: { SceneSpeakerLay.laid(item, entry?.catalog) ? "side" : "upright" }, set: { v in
                            store.update(item.id) { $0.params["lay"] = v == "side" ? SceneParam.text("side") : nil }
                        })) {
                            ForEach(SceneSpeakerLay.options, id: \.value) { Text($0.label).tag($0.value) }
                        }
                        .disabled(!store.canEdit || count > 1)
                        .help(count > 1 ? "Stos KS212C tylko na boku (QSC)" : "Pionowo — gniazdo M20 na wierzchu; na boku — na nóżkach lewego boku, M20 u góry")
                        if count > SceneStructures.qscKsSide.max {
                            Text("QSC: najwyżej \(SceneStructures.qscKsSide.max) KS212C w stosie.").font(.caption).foregroundStyle(.orange)
                        }
                    }
                }
                if item.kind == .speaker, let rig = SceneMeyer.rig(item, entry?.catalog) {
                    meyerRigTools(rig)
                }
                if item.kind == .speaker, let stack = SceneSpeakerStack.stack(item, entry?.catalog) {
                    SpeakerStackView(store: store, item: item, entry: entry?.catalog, stack: stack)
                }
                if item.kind == .speaker, ScenePole.stackTop(item, entry?.catalog) != nil {
                    speakerPoleTools
                }
                if item.kind == .decor || item.kind == .column {
                    Picker("Kształt", selection: Binding(get: { item.params["shape"]?.string ?? "box" }, set: { v in store.update(item.id) { $0.params["shape"] = .text(v) } })) {
                        Text("Prostopadłościan").tag("box"); Text("Walec").tag("cylinder")
                    }
                    .disabled(!store.canEdit)
                }
                if item.kind == .decor {
                    ColorPicker("Kolor", selection: Binding(get: {
                        Color(nsColor: item.params["color"]?.string.flatMap { NSColor(hex: $0) } ?? NSColor(item.kind.color))
                    }, set: { color in
                        let hex = NSColor(color).hexString
                        if hex != item.params["color"]?.string { store.update(item.id) { $0.params["color"] = .text(hex) } }
                    }), supportsOpacity: false)
                    .disabled(!store.canEdit)
                }
                if item.kind == .composition, let decor = item.decor {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(decor.base.template.label).font(.callout)
                        Text(SceneDecor.dimensionsText(decor)).font(.caption).foregroundStyle(.secondary)
                        ForEach(SceneDecor.bomLines(decor)) { line in
                            Text("\(line.count) × \(line.name)" + (store.catalog[line.id]?.catalog.quantityOwned.map { " (w magazynie \($0))" } ?? ""))
                                .font(.caption)
                        }
                        if store.canEdit {
                            HStack {
                                if store.decor != nil {
                                    Button { store.composer = VisualizationComposerTarget(itemID: item.id, at: nil) } label: {
                                        Label("Zmień kompozycję…", systemImage: "wand.and.stars")
                                    }
                                }
                                Button { store.placeOnTables(decor, name: item.name, library: item.params["library"]?.string) } label: {
                                    Label("Na stoły", systemImage: "square.grid.3x3")
                                }
                                .infoPopover("Na stoły", "Ta sama kompozycja na środku zaznaczonych stołów, a bez zaznaczonych — na wszystkich. Kompozycja stojąca już na stole jest zastępowana.")
                            }
                        }
                    }
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
                }
                if item.kind == .buffet {
                    Picker("Bemary", selection: Binding(get: { item.params["dish_shape"]?.string ?? "rect" }, set: { v in store.update(item.id) { $0.params["dish_shape"] = .text(v) } })) {
                        Text("Prostokątne").tag("rect"); Text("Okrągłe").tag("round")
                    }
                    .disabled(!store.canEdit)
                    // Ekspres do kawy na początku bufetu (u540); szklanki i patery z ciastem — liczby wyżej.
                    Toggle("Ekspres do kawy", isOn: Binding(get: { item.params["coffee"]?.bool == true }, set: { on in
                        store.update(item.id) { $0.params["coffee"] = on ? .flag(true) : nil }
                    }))
                    .disabled(!store.canEdit)
                }
                if item.kind == .seating {
                    Text("\(Int(item.number("rows", 8).rounded()) * Int(item.number("seats", 12).rounded())) miejsc. Blok stoi przodem do sceny; łuk — rzędy na okręgu wokół punktu przed blokiem.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                if item.kind.onWall {
                    Text("Przy przesuwaniu przyciąga się do najbliższej ściany (z Option — bez przyciągania).").font(.caption).foregroundStyle(.secondary)
                }
                if item.kind == .audience {
                    Picker("Widownia", selection: Binding(get: { AudienceKind.of(item) }, set: { v in store.update(item.id) { $0.params["ear"] = .text(v.rawValue) } })) {
                        ForEach(AudienceKind.allCases) { Text($0.label).tag($0) }
                    }
                    .disabled(!store.canEdit)
                    Text("Powierzchnia predykcji w MAPP 3D. Gdy są w scenie, zastępują obrys sali.").font(.caption).foregroundStyle(.secondary)
                }
                if item.kind == .speaker_line {
                    Text("Głośnik przesuwany w pobliżu linii przyciąga się do niej frontem (z Option — bez przyciągania). Linia nie trafia do plików.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                if item.kind == .speaker {
                    Text(coverageText).font(.caption).foregroundStyle(.secondary)
                }
                if let ref = store.referenceSetting {
                    referenceTools(ref)
                }
                if SceneGraphics.canHave(item) {
                    graphicTools
                }
                axisTools
                let top = SceneGeometry.top(item, entry?.catalog)
                Text("Góra elementu: \(format(top)) m" + (ceiling.map { " · sufit \(format($0)) m" } ?? ""))
                    .font(.caption).foregroundStyle(ceiling.map { top > $0 - 0.1 } == true ? Color.red : Color.secondary)
                if store.canEdit {
                    HStack {
                        Button { store.duplicateItems(inGroup ? [item.id] : store.selection) } label: { Label("Powiel", systemImage: "plus.square.on.square") }
                        Button(role: .destructive) { store.askRemoval(inGroup ? [item.id] : store.selection) } label: { Label("Usuń", systemImage: "trash") }
                            .disabled(fixed)
                            .help(fixed ? "Zablokowany — odblokuj kłódkę, aby usunąć" : "")
                    }
                }
            }
        }
    }

    /// Przejście wokół stołu, bufetu albo bloku krzeseł: jak w sali albo własne (np. szersze przy scenie) i stan pierścienia.
    private var passageTools: some View {
        let own = item.params["passage"]?.number
        let ring = store.clearance.rings.first { $0.id == item.id }
        let conflict = ring?.conflict ?? false
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("Przejście wokół [m]").font(.caption)
                Spacer()
                let passage = Binding(get: { own ?? store.passage }, set: { (value: Double) in store.setPassage(item.id, value) })
                TextField("Przejście", value: passage, format: .number.precision(.fractionLength(0...2)))
                .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 80).disabled(!store.canEdit)
                .numberStepper(passage, step: 0.05, disabled: !store.canEdit)
            }
            Toggle(passageDefaultText, isOn: Binding(get: { own == nil }, set: { same in
                store.setPassage(item.id, same ? nil : store.passage)
            }))
            .font(.caption)
            .disabled(!store.canEdit)
            Text(passageStatus(ring))
                .font(.caption)
                .foregroundStyle(conflict ? Color.red : Color.secondary)
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(conflict ? Color.red.opacity(0.08) : Color.secondary.opacity(0.08)))
    }

    private var passageDefaultText: String { "Jak w sali (\(format(store.passage)) m)" }

    /// Stan pierścienia: zachowane przejście albo co je zabiera (inne stoły, przeszkody, ściana).
    private func passageStatus(_ ring: SceneLayout.Ring?) -> String {
        guard let ring else { return "Bez krzeseł — bez pierścienia przejścia." }
        guard ring.conflict else { return "Przejście zachowane — pierścień zielony (warstwa „Przejścia”)." }
        var names: [String] = []
        for id in ring.blockers {
            if id == SceneClearance.wall {
                names.append("ściana sali")
            } else if let other = store.items.first(where: { $0.id == id }) {
                names.append(other.name)
            }
        }
        return "Za mało przejścia: " + names.joined(separator: ", ") + "."
    }

    /// Położenie względem osi symetrii: od osi (w lewo patrząc ze sceny — plus) i od sceny; „Na oś”, „Powiel symetrycznie”.
    private var axisTools: some View {
        let axis = store.axis.axis
        let c = SceneLayout.coords(axis, item.x, item.y)
        func move(along: Double, across: Double) {
            let p = SceneLayout.point(axis, along: along, across: across)
            store.update(item.id) { $0.x = Double(p.x); $0.y = Double(p.y) }
        }
        return VStack(alignment: .leading, spacing: 6) {
            Text("Względem osi symetrii (w lewo patrząc ze sceny — plus)").font(.caption).foregroundStyle(.secondary)
            Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 6) {
                GridRow {
                    field("Od osi [m]", Binding(get: { (c.across * 1000).rounded() / 1000 }, set: { move(along: c.along, across: $0) }), fixed: fixed)
                    field("Od sceny [m]", Binding(get: { (c.along * 1000).rounded() / 1000 }, set: { move(along: $0, across: c.across) }), fixed: fixed)
                }
            }
            if store.canEdit {
                HStack {
                    Button { move(along: c.along, across: 0) } label: { Label("Na oś", systemImage: "scope") }
                        .disabled(fixed)
                    Button { store.mirrorItems(inGroup ? [item.id] : store.selection) } label: { Label("Powiel symetrycznie", systemImage: "arrow.left.and.right.righttriangle.left.righttriangle.right") }
                        .help("Kopia po drugiej stronie osi (położenie i kierunek odbite)")
                }
                .controlSize(.small)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Olinowanie Meyer Sound (jak `MeyerRigPanel` w CRM): grono LINA na ramie MG-MINA/LINA — rysunek grona z boku i kąty skrzynia
    /// po skrzyni od góry (`MeyerArrayView`): w gronie podwieszonym rama (orientacja) nad listą, górna LINA — kąt pod ramą, kolejne
    /// — kąt tylnego GuideALinka do skrzyni wyżej; w stosie kolejne — kąt do skrzyni niżej, dolna — etykieta łącznika na ramie, rama
    /// (albo podłoże) pod listą. LINA na jarzmie MYA albo uchwycie U MUB (u444) — ten sam rysunek z uchwytem: przy skrzyni na uchwycie
    /// pochylenie uchwytu, przy pozostałych kąt tylnego GuideALinka do skrzyni bliżej uchwytu. 900-LFC: stos na wózku MCF-900,
    /// olinowanie MRK-900 (w stosie do wyboru, domyślnie bez — jak w magazynie), grono pod ramą MG-LEOPARD/900 (z katalogu).
    @ViewBuilder
    private func meyerRigTools(_ rig: MeyerRig) -> some View {
        if let hw = rig.hardware {
            VStack(alignment: .leading, spacing: 6) {
                Text("Olinowanie Meyer Sound — " + hw.label).font(.caption).foregroundStyle(.secondary)
                meyerHardwareFields(rig)
                MeyerArrayView(rig: rig, rows: meyerHardwareRows(rig, hw, target: item), frame: hardwareFrame(hw), canEdit: store.canEdit)
                Text(meyerSummary(rig)).font(.caption).foregroundStyle(.secondary)
                ForEach(rig.warnings, id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
            }
            .padding(8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
        } else if rig.model == .lfc {
            VStack(alignment: .leading, spacing: 6) {
                if (item.params["stack"]?.string ?? "ground") == "ground" {
                    Toggle("Na wózku MCF-900", isOn: Binding(get: { rig.params.caster }, set: { v in
                        store.update(item.id) { $0.params["caster"] = .flag(v) }
                    }))
                    .disabled(!store.canEdit)
                }
                Toggle("Olinowanie MRK-900 (łączniki i sworznie na skrzyniach)", isOn: Binding(get: { rig.rigging }, set: { v in
                    store.update(item.id) { $0.params["rigging"] = .flag(v) }
                }))
                .disabled(!store.canEdit || rig.flown)
                .help(rig.flown ? "Podwieszone 900-LFC zawsze z olinowaniem MRK-900" : "")
                if rig.flown && rig.grid == nil {
                    Text("Brak ramy MG-LEOPARD/900 — wpisz ją na karcie sprzętu (Wizualizacja → rama do gron).").font(.caption).foregroundStyle(.secondary)
                }
                ForEach(rig.warnings, id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
            }
        } else if !rig.array {
            VStack(alignment: .leading, spacing: 6) {
                if rig.model == .lina { meyerHardwareFields(rig) }
                if rig.model == .lina && !SceneMeyer.hasGrid(entry?.catalog) {
                    Text("Grono z kątami — wpisz ramę MG-MINA na karcie sprzętu (Wizualizacja → rama do gron).").font(.caption).foregroundStyle(.secondary)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Text("Olinowanie Meyer Sound — " + (rig.flown ? "grono pod ramą MG-MINA/LINA" : rig.grid != nil ? "stos na ramie MG-MINA/LINA" : "stos bez ramy"))
                    .font(.caption).foregroundStyle(.secondary)
                meyerHardwareFields(rig)
                MeyerArrayView(rig: rig, rows: meyerRows(rig), frame: meyerFrame(rig), canEdit: store.canEdit)
                Text(meyerSummary(rig)).font(.caption).foregroundStyle(.secondary)
                ForEach(rig.warnings, id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
            }
            .padding(8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
        }
    }

    /// Uchwyt LINA bez ramy (u438, jak `MeyerHardwareFields` w CRM): jarzmo MYA-MINA/LINA albo uchwyt U MUB-MINA/LINA i adapter na
    /// sztycę (pochylenie i kąty skrzyń od u444 — przy rysunku z boku).
    @ViewBuilder
    private func meyerHardwareFields(_ rig: MeyerRig) -> some View {
        let id = item.id
        let stack = item.params["stack"]?.string ?? "ground"
        let hw = rig.hardware
        Picker("Uchwyt LINA", selection: Binding(get: { hw?.kind ?? "" }, set: { v in
            store.update(id) { $0.params["hardware"] = v.isEmpty ? nil : SceneParam.text(v) }
        })) {
            Text("Bez uchwytu (rama MG-MINA albo skrzynie osobno)").tag("")
            Text("Jarzmo MYA-MINA/LINA — podwieszone do 3, na sztycy do 2").tag("mya")
            Text(stack == "flown" ? "Uchwyt U MUB-MINA/LINA — podwieszony do 5 (z kratownicy do 2)" : "Uchwyt U MUB-MINA/LINA — na podłożu albo sztycy do 2").tag("mub")
        }
        .disabled(!store.canEdit)
        if let hw, hw.kind == "mub", stack == "ground" {
            Toggle("Na sztycy (adapter 35 mm pod uchwytem)", isOn: Binding(get: { hw.adapter }, set: { v in
                store.update(id) { $0.params["pole_mount"] = .flag(v) }
            }))
            .disabled(!store.canEdit)
        }
    }

    /// Uchwyt pod rysunkiem z boku: nazwa i podpis (obrócony, adapter na sztycę).
    private func hardwareFrame(_ hw: MeyerHardwareRig) -> MeyerArrayView.Frame {
        .label((hw.kind == "mub" ? (hw.hung ? "Uchwyt U (podwieszony)" : "Uchwyt U") : "Jarzmo") + (hw.reversed ? " (obrócony)" : "") + (hw.adapter ? " + adapter" : ""),
               hw.label + (hw.adapter ? " na adapterze 35 mm" : ""))
    }

    /// Wiersze LINA na uchwycie (u444, jak w `MeyerRigPanel` w CRM): przy skrzyni na uchwycie pochylenie uchwytu (MUB — dwie LINA
    /// tylko otwory 0°, +5°, +10°), przy pozostałych kąt tylnego GuideALinka do skrzyni bliżej uchwytu; `target` — element z LINA
    /// (zaznaczony albo, u459, stojący na sztycy subwoofera).
    private func meyerHardwareRows(_ rig: MeyerRig, _ hw: MeyerHardwareRig, target: SceneItem) -> [MeyerArrayView.Row] {
        typealias Row = MeyerArrayView.Row
        let count = rig.cabinets.count, id = target.id, p = rig.params
        let ref = SceneMeyer.hardwareRef(hw.kind, count, flown: rig.flown)
        let tilts = SceneMeyer.hardwareTilts(rig)
        let tilt = target.tilt
        let current = tilts.first(where: { abs($0 - tilt) < 1e-6 })
        let off = hw.kind == "mub" && count > 1 ? " — poza otworami uchwytu" : ""
        var options: [(value: Double, label: String)] = current == nil ? [(value: tilt, label: SceneMeyer.angleText(tilt) + off)] : []
        options += tilts.map { (value: $0, label: SceneMeyer.angleText($0)) }
        let splays = SceneMeyer.splays.map { (value: $0, label: SceneMeyer.splayText($0)) }
        func setSplay(_ k: Int, _ v: Double) {
            var next = p.splays
            guard k < next.count else { return }
            next[k] = v
            store.update(id) { $0.params["splays"] = .text(SceneMeyer.formatSplays(next)) }
        }
        let turned = hw.reversed ? " (obrócony o 180° — " + (hw.hung ? "w górę)" : "w dół)") : ""
        let tiltTitle = hw.kind == "mub" ? "Pochylenie uchwytu U" + (hw.hung ? " podwieszonego" : "") + turned : "Pochylenie jarzma (wokół sworznia)"
        return (0..<count).map { k -> Row in
            if k == ref {
                return Row(value: current ?? tilt, options: options, title: tiltTitle, set: { v in store.update(id) { $0.tilt = v } })
            }
            let j = k < ref ? k : k - 1
            let title = k < ref ? "Kąt między skrzynią \(k + 1) a \(k + 2) — tylny GuideALink" : "Kąt między skrzynią \(k) a \(k + 1) — tylny GuideALink"
            return Row(value: j < p.splays.count ? p.splays[j] : 0, options: splays, title: title, set: { setSplay(j, $0) })
        }
    }

    /// Sztyca w gnieździe na wierzchu stosu (u438, jak `SpeakerPolePanel` w CRM): włącznik, długość nad wierzchem skrzyni, rodzaj
    /// sztycy Gravity i wierzch nad podłogą; głośnik staje na jej końcu szybkim łączeniem.
    private var speakerPoleTools: some View {
        let id = item.id
        let pole = ScenePole.pole(item, entry?.catalog)
        return VStack(alignment: .leading, spacing: 6) {
            Toggle("Sztyca w gnieździe na wierzchu (M20 / 35 mm)", isOn: Binding(get: { pole != nil }, set: { v in
                store.update(id) { $0.params["pole"] = v ? SceneParam.number(ScenePole.limits.initial) : nil }
            }))
            .disabled(!store.canEdit)
            if let pole {
                HStack {
                    Text("Długość sztycy nad skrzynią [m]").font(.caption)
                    Spacer()
                    let poleLength = Binding(get: { (pole.length * 100).rounded() / 100 }, set: { (v: Double) in
                        let length = Swift.min(ScenePole.limits.max, Swift.max(ScenePole.limits.min, (v * 1000).rounded() / 1000))
                        store.update(id) { $0.params["pole"] = .number(length) }
                    })
                    TextField("Długość", value: poleLength, format: .number.precision(.fractionLength(0...2)))
                    .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 80).disabled(!store.canEdit)
                    .numberStepper(poleLength, step: 0.05, disabled: !store.canEdit)
                }
                Text("Gravity " + (pole.tls ? "TLS P 431" : "SP 2332 B") + " · wierzch \(format(item.z + pole.top)) m")
                    .font(.caption).foregroundStyle(.secondary)
                if let note = pole.note { Text(note).font(.caption).foregroundStyle(.orange) }
                // Co stoi na sztycy (u446, jak „Na sztycy” w CRM): głośnik z katalogu, LINA na uchwycie U albo jarzmie.
                let rider = store.poleRiderValue(item)
                Picker("Na sztycy", selection: Binding(get: { rider }, set: { v in store.placeOnPole(id, value: v.isEmpty ? nil : v) })) {
                    Text("Nic").tag("")
                    if rider == "other" { Text("Inny element (szybkie łączenie)").tag("other") }
                    ForEach(ScenePole.riderChoices(store.fullCatalog), id: \.value) { Text($0.label).tag($0.value) }
                }
                .disabled(!store.canEdit)
                // LINA na uchwycie U albo jarzmie na sztycy (u459, jak w CRM): ile LINA (do dwóch — Meyer Sound) i kąty jak na statywie.
                if let on = store.poleRider(item), let riderRig = SceneMeyer.rig(on, store.catalogEntry(on)), let hw = riderRig.hardware {
                    let most = Swift.max(hw.kind == "mub" ? SceneMeyer.mubMax : SceneMeyer.myaPoleMax, riderRig.cabinets.count)
                    Picker("LINA na " + (hw.kind == "mub" ? "uchwycie" : "jarzmie"), selection: Binding(get: { riderRig.cabinets.count }, set: { v in
                        store.update(on.id) { $0.params["count"] = .number(Double(v)) }
                    })) {
                        ForEach(1...most, id: \.self) { Text("\($0)").tag($0) }
                    }
                    .disabled(!store.canEdit)
                    MeyerArrayView(rig: riderRig, rows: meyerHardwareRows(riderRig, hw, target: on), frame: hardwareFrame(hw), canEdit: store.canEdit)
                    Text(meyerSummary(riderRig)).font(.caption).foregroundStyle(.secondary)
                    ForEach(riderRig.warnings, id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
                }
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Wiersze skrzyń od góry (jak `rows` w `MeyerRigPanel` w CRM): kąt łącznika od strony ramy — w gronie do skrzyni wyżej
    /// (górna — kąt pod ramą), w stosie do skrzyni niżej (dolna — etykieta tylnego łącznika na ramie albo podłoże).
    private func meyerRows(_ rig: MeyerRig) -> [MeyerArrayView.Row] {
        typealias Row = MeyerArrayView.Row
        let p = rig.params, count = rig.cabinets.count, id = item.id
        let splays = SceneMeyer.splays.map { (value: $0, label: SceneMeyer.splayText($0)) }
        func setSplay(_ k: Int, _ v: Double) {
            var next = p.splays
            guard k < next.count else { return }
            next[k] = v
            store.update(id) { $0.params["splays"] = .text(SceneMeyer.formatSplays(next)) }
        }
        return (0..<count).map { k -> Row in
            if rig.flown {
                if k == 0 {
                    return Row(value: p.top, options: SceneMeyer.gridTop(p.grid).map { (value: $0, label: SceneMeyer.angleText($0)) },
                               title: "Kąt górnej LINA pod ramą", set: { v in store.update(id) { $0.params["top"] = .number(v) } })
                }
                return Row(value: p.splays[k - 1], options: splays, title: "Kąt między skrzynią \(k) a \(k + 1) — tylny GuideALink",
                           set: { setSplay(k - 1, $0) })
            }
            if k < count - 1 {
                return Row(value: p.splays[k], options: splays, title: "Kąt między skrzynią \(k + 1) a \(k + 2) — tylny GuideALink",
                           set: { setSplay(k, $0) })
            }
            if p.groundFrame {
                return Row(value: p.base, options: SceneMeyer.splays.map { (value: $0, label: SceneMeyer.baseText($0)) },
                           title: "Tylny łącznik dolnej LINA na ramie (etykieta — kąt)",
                           set: { v in store.update(id) { $0.params["base"] = .number(v) } })
            }
            return Row(value: nil, options: [], title: "Dolna LINA na podłożu", note: "na podłożu", set: { _ in })
        }
    }

    /// Wiersz ramy: orientacja ramy grona podwieszonego (z nią kąt górnej LINA wraca do pierwszego dozwolonego) albo stos na ramie.
    private func meyerFrame(_ rig: MeyerRig) -> MeyerArrayView.Frame {
        let id = item.id
        if rig.flown {
            return .orientation(rig.params.grid, { v in
                store.update(id) {
                    $0.params["grid"] = .text(v)
                    $0.params["top"] = .number(SceneMeyer.gridTop(v)[0])
                }
            })
        }
        return .stand(rig.params.groundFrame, { v in store.update(id) { $0.params["ground_frame"] = .flag(v) } })
    }

    /// Wysokość i masa grona (z ramą albo uchwytem; kąty skrzyń — przy wierszach w `MeyerArrayView`).
    private func meyerSummary(_ rig: MeyerRig) -> String {
        let count = Double(rig.cabinets.count)
        if let hw = rig.hardware {
            return "\(format(rig.z1 - rig.z0)) m · \(format(count * rig.cabinet.weight + SceneMeyer.hardwareWeight(hw.kind))) kg z uchwytem"
        }
        let weight = count * rig.cabinet.weight + (rig.grid != nil ? SceneMeyer.gridWeight : 0)
        return "\(format(rig.z1 - rig.z0)) m · \(format(weight)) kg" + (rig.grid != nil ? " z ramą" : "")
    }

    /// Pokrycie z karty producenta i odległość, w której oś głośnika trafia w wysokość uszu.
    private var coverageText: String {
        let angles = entry?.catalog.coverage
        var text: String
        if let angles, angles.h != nil || angles.v != nil {
            let h = angles.h.map { "\(format($0))° poziomo" }, v = angles.v.map { "\(format($0))° pionowo" }
            text = "Pokrycie z karty: " + [h, v].compactMap { $0 }.joined(separator: " × ") + "."
        } else {
            text = "Brak kąta pokrycia na karcie (Magazyn → sprzęt → Wizualizacja) — widać tylko oś skrzyni."
        }
        let cover = SceneLayout.coverage(item, entry?.catalog, standing: SceneLayout.standingAreas(store.items))
        if let distances = cover?.distances, !distances.isEmpty {
            var seen = Set<Double>()
            let unique = distances.filter { seen.insert($0).inserted }
            text += " Oś trafia w widownię (uszy) w odległości " + unique.map { "\(format($0)) m" }.joined(separator: ", ") + "."
        } else {
            text += " Oś nie trafia w wysokość uszu — pochyl głośnik."
        }
        return text
    }

    /// Nawierzchnia parkietu (u407): wzór albo próbka ze zdjęcia na całym parkiecie (`params["floor_*"]`).
    private var danceFloorTools: some View {
        let floor = SceneFloor.of(item)
        let id = item.id
        return FloorSurfacePicker(
            title: "Nawierzchnia parkietu", none: "Bez nawierzchni (strefa na rzucie)", value: floor, canEdit: store.canEdit,
            sampleImage: floor?.sample.flatMap { store.graphicImages[$0.image] },
            hint: "Nawierzchnia na całym parkiecie w widoku, w linku i w plikach: wzór albo próbka ze zdjęcia powtarzana wzdłuż parkietu.",
            set: { next in store.update(id) { SceneFloor.apply(next, to: &$0) } }, upload: { await store.uploadFloorSample($0) })
    }

    /// Podesty jak w magazynie (np. 1 × 2 m), obicie boków (u399) i pokrycie wierzchu (u401, jak w CRM): ułożenie podestów,
    /// rodzaj obicia, strony, kolor; wierzch — podesty, koc albo HIPS z kolorem.
    // MARK: Kratownica i wieża (u430, jak `TrussPanel` w CRM)

    /// Kratownica: pozioma (odcinki z karty w jednej linii) albo wieża — odcinki z magazynu od dołu, podstawa przy podłodze, płyta
    /// 31 × 31 cm na górze pod lampę.
    /// Kula lustrzana (u452, jak `MirrorBallPanel` w CRM): karta z magazynu (średnica z karty) albo bez karty (średnica do wpisania)
    /// i silnik obrotowy — Varytec do kul mniejszych niż 40 cm, Stairville MBM40D od 40 cm; łańcuch pod silnikiem (u555) — kula niżej,
    /// silnik zostaje na wysokości zawieszenia; pod spodem wysokość spodu kuli.
    @ViewBuilder private var mirrorBallTools: some View {
        let d = SceneGeometry.mirrorBallDiameter(item, entry?.catalog)
        let motor = SceneGeometry.mirrorBallMotor(item, diameter: d)
        let chain = SceneGeometry.mirrorBallChain(item)
        let bottom = ((item.z - SceneStructures.MirrorBall.height(d, motor: motor, chain: chain)) * 1000).rounded() / 1000
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(entry?.catalog.name ?? "Bez karty").font(.callout)
                Spacer()
                if store.canEdit { Button(entry == nil ? "Wybierz" : "Zmień", action: changeEquipment) }
            }
            if entry?.catalog.size == nil {
                field("Średnica [cm]", Binding(get: { (d * 100).rounded() }, set: { v in
                    let limits = SceneGeometry.mirrorBallLimits
                    store.update(item.id) { $0.params["diameter"] = .number(Swift.min(limits.max, Swift.max(limits.min, v / 100))) }
                }), step: 5)
            }
            Toggle("Silnik obrotowy", isOn: Binding(get: { item.params["motor"]?.bool != false }, set: { v in
                store.update(item.id) { $0.params["motor"] = .flag(v) }
            }))
            .disabled(!store.canEdit)
            .help(motor?.label ?? "")
            field(motor == nil ? "Łańcuch [m]" : "Łańcuch pod silnikiem [m]", Binding(get: { chain }, set: { v in
                let value = Swift.min(SceneStructures.MirrorBall.chainMax, Swift.max(0, v))
                store.update(item.id) { $0.params["chain"] = .number((value * 1000).rounded() / 1000) }
            }), step: 0.05)
            Text("Spód kuli na \(format(bottom)) m" + (bottom < 0 ? " — pod podłogą" : ""))
                .font(.caption)
                .foregroundStyle(bottom < 0 ? Color.orange : Color.secondary)
        }
    }

    /// Słupki z kordonem (u454, jak `StanchionPanel` w CRM): karta z magazynu albo bez karty, kolor kordonu i słupków (liczba słupków
    /// i rozstaw — pola wyżej).
    @ViewBuilder private var stanchionTools: some View {
        let spec = SceneStructures.Stanchion.of(item)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(entry?.catalog.name ?? "Bez karty").font(.callout)
                Spacer()
                if store.canEdit { Button(entry == nil ? "Wybierz" : "Zmień", action: changeEquipment) }
            }
            Picker("Kordon", selection: Binding(get: { spec.rope }, set: { v in store.update(item.id) { $0.params["rope"] = .text(v) } })) {
                ForEach(SceneStructures.Stanchion.ropes, id: \.value) { Text($0.label).tag($0.value) }
            }
            .disabled(!store.canEdit)
            Picker("Słupki", selection: Binding(get: { spec.post }, set: { v in store.update(item.id) { $0.params["post"] = .text(v) } })) {
                ForEach(SceneStructures.Stanchion.posts, id: \.value) { Text($0.label).tag($0.value) }
            }
            .disabled(!store.canEdit)
        }
    }

    /// Meble i parawany (u471, jak `FurniturePanel` w CRM): karta z magazynu (krzesło reżyserskie, hoker, parawan) albo gotowy mebel
    /// spoza magazynu, rodzaj, miejsca sofy, kolor; parawan — wygląd, panele, odchylenie paneli w zygzak, szerokość i wysokość.
    @ViewBuilder private var furnitureTools: some View {
        let F = SceneFurniture.self
        let spec = F.of(item, entry?.catalog)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(entry?.catalog.name ?? "Spoza magazynu").font(.callout)
                Spacer()
                if store.canEdit { Button(entry == nil ? "Wybierz" : "Zmień", action: changeEquipment) }
            }
            if entry == nil {
                Picker("Rodzaj", selection: Binding(get: { spec.kind }, set: { setFurnitureKind($0, from: spec.kind) })) {
                    ForEach(F.Kind.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
            }
            if spec.kind == .sofa {
                Picker("Miejsca", selection: Binding(get: { spec.seats }, set: { seats in
                    store.update(item.id) {
                        $0.params["seats"] = .number(Double(seats))
                        if $0.name.range(of: #"^Sofa \d-osobowa$"#, options: .regularExpression) != nil { $0.name = "Sofa \(seats)-osobowa" }
                    }
                })) {
                    Text("2").tag(2); Text("3").tag(3)
                }
                .disabled(!store.canEdit)
            }
            if spec.kind == .screen {
                Picker("Wygląd", selection: Binding(get: { spec.style }, set: { style in
                    store.update(item.id) {
                        $0.params["style"] = .text(style.rawValue)
                        for key in ["panels", "fold", "color"] { $0.params[key] = nil }
                    }
                })) {
                    ForEach(F.Style.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
            }
            dressingColor(spec.kind == .screen ? "Tkanina" : spec.kind == .sofa || spec.kind == .armchair ? "Obicie" : "Siedzisko", spec.color, "color")
            if spec.kind == .screen {
                if spec.style != .reed {
                    field("Panele [szt.]", Binding(get: { Double(spec.panels) }, set: { v in
                        guard v.isFinite else { return }
                        let n = Swift.min(Double(F.screenPanels.upperBound), Swift.max(Double(F.screenPanels.lowerBound), v.rounded()))
                        store.update(item.id) { $0.params["panels"] = .number(n) }
                    }), step: 1)
                }
                field("Odchylenie paneli [°]", Binding(get: { spec.fold }, set: { v in setFurnitureNumber("fold", v.rounded(), F.screenFold) }), step: 1)
                field("Szerokość (rozłożony) [m]", Binding(get: { (spec.w * 100).rounded() / 100 }, set: { v in
                    setFurnitureNumber("width", (v * 100).rounded() / 100, F.screenWidth)
                }), step: 0.05)
                field("Wysokość [m]", Binding(get: { (spec.h * 100).rounded() / 100 }, set: { v in
                    setFurnitureNumber("height", (v * 100).rounded() / 100, F.screenHeight)
                }), step: 0.05)
            }
            Text("\(Int((spec.w * 100).rounded())) × \(Int((spec.d * 100).rounded())) × \(Int((spec.h * 100).rounded())) cm"
                 + (entry?.catalog.size != nil ? " · z karty" : ""))
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    /// Atrakcje (u477, jak `AttractionPanel` w CRM): karta z magazynu albo bez karty (wymiary typowe) i rodzaj; stoły — sukno,
    /// żetony, ruletka — koło na stole i jego średnica; fotolustro — lampa z czaszą (strona, wysokość); ścianka — kolor, łuk.
    @ViewBuilder private var attractionTools: some View {
        let A = SceneAttractions.self
        let spec = A.of(item, entry?.catalog)
        let cards = store.attractionCards
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(entry?.catalog.name ?? "Spoza magazynu").font(.callout)
                Spacer()
                if store.canEdit { Button(entry == nil ? "Wybierz" : "Zmień", action: changeEquipment) }
            }
            if entry == nil {
                Picker("Rodzaj", selection: Binding(get: { spec.kind }, set: { setAttractionKind($0, from: spec.kind) })) {
                    ForEach(A.Kind.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
            }
            if spec.kind.gameTable || spec.kind == .wall {
                ColorPicker(spec.kind == .wall ? "Kolor" : "Sukno", selection: Binding(get: { Color(nsColor: NSColor(hex: spec.color) ?? .gray) }, set: { color in
                    let hex = NSColor(color).hexString.lowercased()
                    store.update(item.id) { $0.params["color"] = hex == spec.kind.color ? nil : .text(hex) }
                }), supportsOpacity: false)
                .disabled(!store.canEdit)
            }
            if spec.kind == .roulette {
                Toggle("Koło ruletki na stole", isOn: Binding(get: { spec.wheel }, set: { on in
                    store.update(item.id) {
                        $0.params["wheel"] = on ? nil : .flag(false)
                        $0.params["wheel_d"] = nil
                        $0.params["wheel_id"] = on ? cards?.types[.wheel].map { SceneParam.text($0.equipmentId) } : nil
                    }
                }))
                .disabled(!store.canEdit)
                if spec.wheel {
                    field("Średnica koła [m]", Binding(get: { spec.wheelD }, set: { v in
                        guard v.isFinite else { return }
                        let d = (Swift.min(A.wheel.range.upperBound, Swift.max(A.wheel.range.lowerBound, v)) * 100).rounded() / 100
                        store.update(item.id) { $0.params["wheel_d"] = d == A.wheel.diameter ? nil : .number(d) }
                    }), step: 0.05)
                }
            }
            if spec.kind.gameTable {
                Toggle("Żetony", isOn: Binding(get: { spec.chips }, set: { on in store.update(item.id) { $0.params["chips"] = on ? nil : .flag(false) } }))
                    .disabled(!store.canEdit)
            }
            if spec.kind == .mirror {
                Toggle("Lampa z czaszą", isOn: Binding(get: { spec.lamp }, set: { on in
                    store.update(item.id) {
                        $0.params["lamp"] = on ? nil : .flag(false)
                        $0.params["lamp_id"] = on ? cards?.lamp.map { SceneParam.text($0.equipmentId) } : nil
                        $0.params["dish_id"] = on ? cards?.dish.map { SceneParam.text($0.equipmentId) } : nil
                        if !on { $0.params["side"] = nil; $0.params["lamp_height"] = nil }
                    }
                }))
                .disabled(!store.canEdit)
                if spec.lamp {
                    Picker("Lampa na skrzyni", selection: Binding(get: { spec.side }, set: { side in
                        store.update(item.id) {
                            $0.params["side"] = side == .left ? nil : .text(side.rawValue)
                            $0.params["lamp_height"] = nil
                        }
                    })) {
                        ForEach(A.LampSide.allCases) { Text($0.label).tag($0) }
                    }
                    .disabled(!store.canEdit)
                }
            }
            if spec.kind == .wall {
                field("Głębokość łuku [m]", Binding(get: { spec.curve }, set: { v in
                    guard v.isFinite else { return }
                    let c = (Swift.min(A.wall.curve.upperBound, Swift.max(A.wall.curve.lowerBound, v)) * 100).rounded() / 100
                    store.update(item.id) { $0.params["curve"] = c == A.wall.curveDefault ? nil : .number(c) }
                }), step: 0.05)
            }
            Text(Self.attractionSummary(spec)).font(.caption).foregroundStyle(.secondary)
        }
    }

    /// Wymiary atrakcji pod polami (jak w `AttractionPanel` w CRM).
    static func attractionSummary(_ spec: SceneAttractions.Spec) -> String {
        func cm(_ v: Double) -> Int { Int((v * 100).rounded()) }
        let size = spec.kind == .texas || spec.kind == .wheel ? "Ø \(cm(spec.w)) cm" : "\(cm(spec.w)) × \(cm(spec.d)) cm"
        let height = spec.kind == .wheel ? "" : " · wys. \(cm(spec.h)) cm"
        return size + height + " · " + (spec.fromCard ? "z karty" : "typowe (karta bez wymiarów)")
    }

    /// Rodzaj atrakcji bez karty: ustawienia poprzedniego rodzaju znikają, nazwa nadana z rodzaju idzie za nim.
    private func setAttractionKind(_ kind: SceneAttractions.Kind, from old: SceneAttractions.Kind) {
        let cards = store.attractionCards
        store.update(item.id) {
            for key in ["color", "wheel", "wheel_id", "wheel_d", "chips", "lamp", "lamp_id", "dish_id", "side", "lamp_height", "curve"] { $0.params[key] = nil }
            $0.params["type"] = .text(kind.rawValue)
            if kind == .roulette, let wheel = cards?.types[.wheel] { $0.params["wheel_id"] = .text(wheel.equipmentId) }
            if kind == .mirror, let lamp = cards?.lamp { $0.params["lamp_id"] = .text(lamp.equipmentId) }
            if kind == .mirror, let dish = cards?.dish { $0.params["dish_id"] = .text(dish.equipmentId) }
            if $0.name == old.label { $0.name = kind.label }
        }
    }

    /// Ekran zwijany z sufitu (u475, jak `RollScreenPanel` w CRM): szerokość obrazu, format, jak nisko schodzi, kaseta, zwinięty.
    @ViewBuilder private var rollScreenTools: some View {
        let R = SceneRollScreen.self
        let spec = R.of(item)
        let layout = R.layout(spec, mount: item.z)
        VStack(alignment: .leading, spacing: 6) {
            field("Szerokość obrazu [m]", Binding(get: { spec.width }, set: { v in
                guard v.isFinite else { return }
                store.update(item.id) { $0.params["width"] = .number((min(R.widths.upperBound, max(R.widths.lowerBound, v)) * 1000).rounded() / 1000) }
            }), step: 0.1)
            Picker("Format", selection: Binding(get: { spec.format }, set: { v in store.update(item.id) { $0.params["format"] = .text(v.rawValue) } })) {
                ForEach(R.Format.allCases) { Text($0.rawValue).tag($0) }
            }
            .disabled(!store.canEdit)
            field("Dolna krawędź (wysunięty) [m]", Binding(get: { spec.bottom }, set: { v in
                guard v.isFinite else { return }
                store.update(item.id) { $0.params["bottom"] = .number((min(R.bottoms.upperBound, max(R.bottoms.lowerBound, v)) * 1000).rounded() / 1000) }
            }), step: 0.05)
            Picker("Kaseta", selection: Binding(get: { spec.casing }, set: { v in store.update(item.id) { $0.params["casing"] = .text(v.rawValue) } })) {
                ForEach(R.Casing.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            Toggle("Zwinięty", isOn: Binding(get: { spec.rolled }, set: { on in
                store.update(item.id) { if on { $0.params["rolled"] = .flag(true) } else { $0.params["rolled"] = nil } }
            }))
            .disabled(!store.canEdit)
            Text(Self.rollScreenSummary(spec, layout))
                .font(.caption2)
                .foregroundStyle(layout.fits && layout.lowest >= 0 ? Color.secondary : Color.orange)
        }
    }

    /// Wymiary obrazu i czarny pas u góry ekranu zwijanego (albo dolna krawędź, gdy obraz nie mieści się nad ustawioną).
    static func rollScreenSummary(_ spec: SceneRollScreen.Spec, _ layout: SceneRollScreen.Layout) -> String {
        func m(_ v: Double) -> String { String(format: "%g", (v * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") + " m" }
        var text = "Obraz \(m(layout.imageW)) × \(m(layout.imageH))"
        text += layout.fits ? " · czarny pas u góry \(m(layout.drop))" : " · nie mieści się nad \(m(spec.bottom)) — dolna krawędź \(m(layout.lowest))"
        if layout.lowest < 0 { text += " · poniżej podłogi" }
        return text
    }

    /// Postać (u472, jak `PersonPanel` w CRM): rola (z instrumentem), postać (mężczyzna albo kobieta, u476), wzrost, kolor ubrania
    /// i instrumentu (gitara, bas, kotły perkusji). Nazwa nadana z roli idzie za rolą i postacią, własna zostaje.
    @ViewBuilder private var personTools: some View {
        let P = ScenePeople.self
        let spec = P.of(item)
        let named = item.name == spec.role.title(spec.body)
        VStack(alignment: .leading, spacing: 6) {
            Picker("Rola", selection: Binding(get: { spec.role }, set: { role in
                store.update(item.id) {
                    $0.params["role"] = .text(role.rawValue)
                    $0.params["color"] = nil
                    $0.params["accent"] = nil
                    if named { $0.name = role.title(spec.body) }
                }
            })) {
                ForEach(P.Role.allCases) { Text($0.title(spec.body)).tag($0) }
            }
            .disabled(!store.canEdit)
            Picker("Postać", selection: Binding(get: { spec.body }, set: { body in
                store.update(item.id) {
                    $0.params["body"] = body == .female ? .text(body.rawValue) : nil
                    $0.params["height"] = nil
                    if named { $0.name = spec.role.title(body) }
                }
            })) {
                ForEach(P.Body.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            field("Wzrost [m]", Binding(get: { spec.height }, set: { v in
                guard v.isFinite else { return }
                let h = Swift.min(P.heights.upperBound, Swift.max(P.heights.lowerBound, (v * 100).rounded() / 100))
                store.update(item.id) {
                    if h == P.defaultHeight(spec.body) { $0.params["height"] = nil } else { $0.params["height"] = .number(h) }
                }
            }), step: 0.01)
            dressingColor("Ubranie", spec.color, "color")
            if spec.role.hasAccent {
                dressingColor(spec.role == .drummer ? "Kotły" : "Korpus", spec.accent, "accent")
            }
        }
    }

    /// Bawiący się goście (u559, jak `DancersPanel` w CRM): udziały kobiet, osób w parach i w grupach (reszta solo), „Ułóż inaczej”,
    /// „Na cały parkiet”; pod spodem — gęstość, skład, wzrost i osoby, dla których zabrakło miejsca. Liczba osób i wymiary — pola wyżej.
    @ViewBuilder private var dancersTools: some View {
        let D = SceneDancers.self
        let spec = D.of(item)
        let layout = D.layout(spec)
        let area = spec.length * spec.width
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                dancersShare("Kobiety [%]", spec.women, "women", D.shareWomen, max: 1)
                dancersShare("W parach [%]", spec.pairs, "pairs", D.sharePairs, max: 1)
                dancersShare("W grupach [%]", spec.groups, "groups", D.shareGroups, max: 1 - spec.pairs)
            }
            HStack(spacing: 8) {
                Button("Ułóż inaczej") {
                    store.update(item.id) { $0.params["seed"] = .number(Double(spec.seed >= D.seedRange.upperBound ? D.seedRange.lowerBound : spec.seed + 1)) }
                }
                .disabled(!store.canEdit)
                if store.canFitDancers(item) {
                    Button("Na cały parkiet") { _ = store.fitDancers(item.id) }
                        .disabled(!store.canEdit)
                }
            }
            Text("Parkiet \(dancersNumber(area, 1)) m² · \(dancersNumber(area / Double(spec.count), 2)) m² na osobę · \(layout.pairs) par, "
                 + "\(layout.groups) grup (\(layout.groupPeople) os.), \(layout.solo) solo · \(layout.women) kobiet, \(layout.men) mężczyzn")
                .font(.caption).foregroundStyle(.secondary)
            if !layout.people.isEmpty {
                Text("Wzrost: " + [dancersHeights(layout, .female), dancersHeights(layout, .male)].compactMap { $0 }.joined(separator: ", "))
                    .font(.caption).foregroundStyle(.secondary)
            }
            if layout.overflow > 0 {
                Text("Nie mieści się \(layout.overflow) z \(spec.count) osób — parkiet za mały.")
                    .font(.caption).foregroundStyle(.orange)
            } else if layout.comfort == 0 {
                Text("Bardzo ciasno — bez przestrzeni osobistej.")
                    .font(.caption).foregroundStyle(.orange)
            }
        }
    }

    /// Stół Gravity FDJT 01 (u560, jak `DjDeskPanel` w CRM): urządzenia na blacie, wysokość blatu i półek, laptop, karty urządzeń
    /// z magazynu na liście sprzętu; brakujące — z magazynu jednym kliknięciem.
    @ViewBuilder private var djDeskTools: some View {
        let D = SceneDjDesk.self
        let spec = D.of(item)
        let ids = D.warehouse(item)
        let counted: String = ids.reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
            .map { id in "\(store.catalog[id]?.catalog.name.trimmingCharacters(in: .whitespaces) ?? "sprzęt z magazynu") × \(ids.filter { $0 == id }.count)" }
            .joined(separator: ", ")
        let missing: [String] = D.missing(item)
        let patch: [String: String] = D.cardPatch(item.params, store.gearCards, spec.gear)
        let overhang = (D.turntablesWidth - D.w) / 2
        VStack(alignment: .leading, spacing: 6) {
            Picker("Na blacie", selection: Binding(get: { spec.gear }, set: { gear in
                store.update(item.id) { $0.params = D.change($0.params, store.gearCards, gear) }
            })) {
                ForEach(D.Gear.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            HStack(spacing: 8) {
                djDeskNumber("Wysokość blatu [cm]", spec.height, "height", D.height.def, D.height.min, D.height.max)
                djDeskNumber("Półki nad blatem [cm]", spec.trays, "trays", D.trays.def, D.trays.min, D.trays.max)
            }
            Toggle("Laptop na półce", isOn: Binding(get: { spec.laptop }, set: { on in
                store.update(item.id) { $0.params["laptop"] = on ? nil : .flag(false) }
            }))
            .disabled(!store.canEdit)
            if spec.gear == .turntables && overhang > 0 {
                Text("Gramofony wystają po \(dancersNumber(overhang * 100, 1)) cm za boki blatu.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if !counted.isEmpty {
                Text("Na liście sprzętu: \(counted)")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if !missing.isEmpty {
                let what: String = missing.joined(separator: ", ")
                let state: String = store.gearCards == nil ? " (wczytuję magazyn…)" : patch.isEmpty ? " (brak karty w magazynie)." : "."
                HStack(spacing: 6) {
                    Text(what.prefix(1).uppercased() + String(what.dropFirst()) + " — poza listą sprzętu" + state)
                        .font(.caption).foregroundStyle(.orange)
                    if !patch.isEmpty && store.canEdit {
                        Button("Policz z magazynu") {
                            store.update(item.id) { for (key, value) in patch { $0.params[key] = .text(value) } }
                        }
                        .buttonStyle(.link).font(.caption)
                    }
                }
            }
        }
    }

    /// Wysokość stołu Gravity w centymetrach (u560): w zakresie producenta, wartość domyślna — bez parametru.
    private func djDeskNumber(_ title: String, _ value: Double, _ key: String, _ fallback: Double, _ lo: Double, _ hi: Double) -> some View {
        field(title, Binding(get: { (value * 1000).rounded() / 10 }, set: { v in
            guard v.isFinite else { return }
            let m = Swift.min(hi, Swift.max(lo, (v * 10).rounded() / 1000))
            store.update(item.id) { $0.params[key] = abs(m - fallback) < 1e-9 ? nil : .number(m) }
        }), step: 0.5)
    }

    /// Udział w procentach (u559): wartość domyślna — bez parametru.
    private func dancersShare(_ title: String, _ value: Double, _ key: String, _ fallback: Double, max: Double) -> some View {
        field(title, Binding(get: { (value * 100).rounded() }, set: { v in
            guard v.isFinite else { return }
            let share = Swift.min(max, Swift.max(0, (v * 10).rounded() / 1000))
            store.update(item.id) { $0.params[key] = abs(share - fallback) < 1e-9 ? nil : .number(share) }
        }), step: 1)
    }

    /// Liczba z przecinkiem do opisów bawiących się gości (u559).
    private func dancersNumber(_ value: Double, _ digits: Int) -> String {
        let k = pow(10.0, Double(digits))
        return String(format: "%g", (value * k).rounded() / k).replacingOccurrences(of: ".", with: ",")
    }

    /// Zakres i średnia wzrostu kobiet albo mężczyzn na parkiecie (u559); `nil` — brak takich osób.
    private func dancersHeights(_ layout: SceneDancers.Layout, _ body: ScenePeople.Body) -> String? {
        let list = layout.people.filter { $0.body == body }.map(\.height)
        guard let lo = list.min(), let hi = list.max() else { return nil }
        let avg = list.reduce(0, +) / Double(list.count)
        return "\(body == .female ? "kobiety" : "mężczyźni") \(dancersNumber(lo, 2))–\(dancersNumber(hi, 2)) m (śr. \(dancersNumber(avg, 2)))"
    }

    /// Plakat (u557, jak `BannerPanel` w CRM): mocowanie (na statywach Gravity albo podwieszony), statyw z lewej i z prawej (patrząc
    /// na front; bez statywu — wspólny z sąsiednim plakatem), sztyca TLS P 431 i zakres górnej krawędzi na statywach, dół plakatu (leży
    /// na podłodze), karty statywu na liście sprzętu. Format — pola wyżej, grafika — jak na ekranie (przeciągnięcie pliku na plakat).
    @ViewBuilder private var bannerTools: some View {
        let spec = SceneBanner.of(item)
        let support = SceneGeometry.standSupport(item, store.items)
        let range = SceneBanner.standRange(base: support)
        let pole = SceneBanner.poleLength(item.z, base: support)
        let tls = SceneStructures.Gravity.tls
        let stands = SceneBanner.stands(spec).count
        let bottom = ((item.z - spec.height) * 1000).rounded() / 1000
        let patch = store.bannerCardPatch(item.params)
        let names: [(key: String, label: String)] = [("stand_base_id", "płyta"), ("stand_pole_id", "sztyca"), ("stand_ext_id", "przedłużka")]
        let missing = stands > 0 ? names.filter { item.params[$0.key]?.string == nil } : []
        let poleText = "Gravity WB, TLS P 431 \(SceneTower.metres(pole)), przedłużka 50 cm, obejma 35 mm"
        let rangeText = " · górna krawędź \(format(range.lowerBound))–\(SceneTower.metres(range.upperBound))"
        let supportText = support > 0 ? " · na podwyższeniu \(SceneTower.metres(support))" : ""
        let bottomText = bottom < 0 ? "Dół plakatu leży na podłodze (\(Int((-bottom * 100).rounded())) cm)" : "Dół plakatu na \(SceneTower.metres(bottom))"
        VStack(alignment: .leading, spacing: 6) {
            Picker("Mocowanie", selection: Binding(get: { spec.mount }, set: { mount in
                store.update(item.id) { target in
                    target.params["mount"] = .text(mount.rawValue)
                    guard mount == .stands else { return }
                    target.z = (Swift.min(range.upperBound, Swift.max(range.lowerBound, target.z)) * 1000).rounded() / 1000
                    for (key, value) in patch { target.params[key] = .text(value) }
                }
            })) {
                ForEach(SceneBanner.Mount.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            if spec.mount == .stands {
                HStack {
                    Toggle("Statyw z lewej", isOn: Binding(get: { spec.left }, set: { on in
                        store.update(item.id) { $0.params["stand_left"] = on ? nil : .flag(false) }
                    }))
                    Toggle("Statyw z prawej", isOn: Binding(get: { spec.right }, set: { on in
                        store.update(item.id) { $0.params["stand_right"] = on ? nil : .flag(false) }
                    }))
                }
                .disabled(!store.canEdit)
                if stands > 0 {
                    Text(poleText + rangeText + supportText).font(.caption).foregroundStyle(.secondary)
                    if pole < tls.min - 1e-6 || pole > tls.max + 1e-6 {
                        Text("Sztyca TLS P 431 nie ustawi tej wysokości (\(format(tls.min))–\(SceneTower.metres(tls.max)) nad płytą).")
                            .font(.caption).foregroundStyle(.orange)
                    }
                }
                if !missing.isEmpty {
                    let what = missing.map { $0.label }.joined(separator: ", ")
                    let state = store.standCards == nil ? " (wczytuję magazyn…)" : patch.isEmpty ? " (brak karty w magazynie)." : "."
                    HStack(spacing: 4) {
                        Text(what.prefix(1).uppercased() + String(what.dropFirst()) + " — poza listą sprzętu" + state)
                            .font(.caption).foregroundStyle(.orange)
                        if !patch.isEmpty && store.canEdit {
                            Button("Policz z magazynu") {
                                store.update(item.id) { target in
                                    for (key, value) in patch { target.params[key] = .text(value) }
                                }
                            }
                            .buttonStyle(.link)
                            .font(.caption)
                        }
                    }
                }
            }
            Text(bottomText).font(.caption).foregroundStyle(bottom < 0 ? Color.orange : Color.secondary)
        }
    }

    /// Scenografia (u523, jak `SceneryPanel` w CRM): element (B1, B2, B3, góra nad ekranem, dekor stojący, spadająca gwiazda — u558)
    /// i strona — łuk i nadruk z projektu dla tej strony (gwiazda — ogon w lewo albo w prawo); kolor płyty (dekor stojący, u524 — kolor
    /// płyt i pasów), grubość płyty, nadruk Art Deco; spadająca gwiazda — karty z magazynu na liście sprzętu. Nazwa nadana z elementu
    /// idzie za zmianą, własna zostaje.
    @ViewBuilder private var sceneryTools: some View {
        let S = SceneScenery.self
        let spec = S.of(item)
        let named = item.name == S.label(spec.piece, spec.side)
        let cm = { (v: Double) in String(format: "%g", (v * 10000).rounded() / 100).replacingOccurrences(of: ".", with: ",") }
        VStack(alignment: .leading, spacing: 6) {
            Picker("Element", selection: Binding(get: { spec.piece }, set: { piece in setScenery(piece, spec.side, from: spec.piece, named: named) })) {
                ForEach(S.Piece.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            if spec.piece.sided {
                Picker("Strona", selection: Binding(get: { spec.side }, set: { side in setScenery(spec.piece, side, from: spec.piece, named: named) })) {
                    ForEach(S.Side.allCases) { Text(S.sideLabel(spec.piece, $0)).tag($0) }
                }
                .pickerStyle(.segmented)
                .disabled(!store.canEdit)
            }
            ColorPicker(spec.piece == .stand || spec.piece == .fallingStar ? "Kolor płyt" : "Kolor płyty",
                        selection: Binding(get: { Color(nsColor: NSColor(hex: spec.color) ?? .gray) }, set: { color in
                let hex = NSColor(color).hexString.lowercased()
                guard hex != spec.color else { return }
                store.update(item.id) { $0.params["color"] = hex == spec.piece.color ? nil : .text(hex) }
            }), supportsOpacity: false)
            .disabled(!store.canEdit)
            if spec.piece == .stand {
                ColorPicker("Kolor pasów", selection: Binding(get: { Color(nsColor: NSColor(hex: spec.accent) ?? .gray) }, set: { color in
                    let hex = NSColor(color).hexString.lowercased()
                    guard hex != spec.accent else { return }
                    store.update(item.id) { $0.params["accent"] = hex == S.standAccent ? nil : .text(hex) }
                }), supportsOpacity: false)
                .disabled(!store.canEdit)
            }
            field(spec.piece == .fallingStar ? "Grubość płyt [cm]" : "Grubość płyty [cm]", Binding(get: { (spec.thickness * 10000).rounded() / 100 }, set: { v in
                guard v.isFinite else { return }
                let t = Swift.min(S.thicknessRange.upperBound, Swift.max(S.thicknessRange.lowerBound, (v * 100).rounded() / 10000))
                store.update(item.id) { $0.params["thickness"] = abs(t - spec.piece.thickness) < 1e-9 ? nil : .number(t) }
            }), step: 0.1)
            if spec.piece.printed {
                Toggle("Nadruk Art Deco z projektu", isOn: Binding(get: { spec.print }, set: { on in
                    store.update(item.id) { $0.params["print"] = on ? nil : .flag(false) }
                }))
                .disabled(!store.canEdit)
            }
            Text(dimensions(spec, cm))
                .font(.caption).foregroundStyle(.secondary)
            if spec.piece == .fallingStar { fallingStarCards }
        }
    }

    /// Karty spadającej gwiazdy (u558, jak w CRM): na liście sprzętu cały dekor albo gwiazda, ogon i dwie podstawy; brakujące —
    /// z magazynu jednym kliknięciem.
    @ViewBuilder private var fallingStarCards: some View {
        let setCard: String? = item.params["set_id"]?.string
        let parts: [(String, String)] = [("star_id", "gwiazda"), ("tail_id", "ogon"), ("base_id", "podstawa × 2")]
        let missing: [(String, String)] = setCard == nil ? parts.filter { item.params[$0.0]?.string == nil } : []
        let patch: [String: String] = SceneFallingStar.cardPatch(item.params, store.starCards)
        let counted: String = setCard.map { "\(store.catalog[$0]?.catalog.name ?? "cały dekor") × 1" }
            ?? parts.filter { item.params[$0.0]?.string != nil }.map { $0.1 }.joined(separator: ", ")
        if !counted.isEmpty {
            Text("Na liście sprzętu: \(counted)")
                .font(.caption).foregroundStyle(.secondary)
        }
        if !missing.isEmpty {
            let what: String = missing.map { $0.1 }.joined(separator: ", ")
            let state: String = store.starCards == nil ? " (wczytuję magazyn…)" : patch.isEmpty ? " (brak karty w magazynie)." : "."
            let note: String = what.prefix(1).uppercased() + String(what.dropFirst()) + " — poza listą sprzętu" + state
            HStack(spacing: 6) {
                Text(note)
                    .font(.caption).foregroundStyle(.orange)
                if !patch.isEmpty && store.canEdit {
                    Button("Policz z magazynu") {
                        store.update(item.id) { for (key, value) in patch { $0.params[key] = .text(value) } }
                    }
                    .buttonStyle(.link).font(.caption)
                }
            }
        }
    }

    /// Wymiary elementu scenografii pod panelem (dekor stojący — z głębokością trzech warstw płyt).
    private func dimensions(_ spec: SceneScenery.Spec, _ cm: (Double) -> String) -> String {
        if spec.top { return "\(cm(spec.w)) × \(cm(spec.h)) cm (przy końcu \(cm(SceneScenery.topPart.low)) cm)" }
        guard spec.piece == .stand || spec.piece == .fallingStar else { return "\(cm(spec.w)) × \(cm(spec.h)) cm" }
        let f = SceneScenery.footprint(spec)
        return "\(cm(f.y1 - f.y0)) × \(cm(spec.h)) cm, głębokość \(cm(f.x1 - f.x0)) cm"
    }

    /// Inny element albo strona scenografii (u523): inny element — kolory z projektu (własny kolor zostaje przy zmianie strony);
    /// element bez stron (dekor stojący, u524) — bez strony.
    private func setScenery(_ piece: SceneScenery.Piece, _ side: SceneScenery.Side, from old: SceneScenery.Piece, named: Bool) {
        store.update(item.id) {
            $0.params["piece"] = .text(piece.rawValue)
            $0.params["side"] = piece.sided ? .text(side.rawValue) : nil
            if piece != old {
                $0.params["color"] = nil
                $0.params["accent"] = nil
                // Spadająca gwiazda (u558): karty z magazynu; inny element — bez kart gwiazdy.
                for key in SceneFallingStar.cardKeys { $0.params[key] = nil }
                if piece == .fallingStar {
                    for (key, value) in SceneFallingStar.cardPatch([:], store.starCards) { $0.params[key] = .text(value) }
                }
            }
            if named { $0.name = SceneScenery.label(piece, piece.sided ? side : .left) }
        }
    }

    /// Rodzaj mebla spoza magazynu (u471): ustawienia innego rodzaju usunięte; nazwa nadana z rodzaju idzie za nim, własna zostaje.
    private func setFurnitureKind(_ kind: SceneFurniture.Kind, from old: SceneFurniture.Kind) {
        store.update(item.id) {
            let own = $0.name == old.label || $0.name.range(of: #"^Sofa \d-osobowa$"#, options: .regularExpression) != nil
            $0.params["type"] = .text(kind.rawValue)
            for key in ["seats", "style", "panels", "fold", "width", "height", "color"] { $0.params[key] = nil }
            if kind == .sofa { $0.params["seats"] = .number(3) }
            if own { $0.name = kind == .sofa ? "Sofa 3-osobowa" : kind.label }
        }
    }

    private func setFurnitureNumber(_ key: String, _ value: Double, _ range: ClosedRange<Double>) {
        guard value.isFinite else { return }
        let v = Swift.min(range.upperBound, Swift.max(range.lowerBound, value))
        store.update(item.id) { $0.params[key] = .number(v) }
    }

    /// Telewizor (u460, jak `TvPanel` w CRM): karta z magazynu albo spoza magazynu (przekątna), ustawienie (stojak, nóżki, ściana, od
    /// u578 kratownica), stojak z magazynu (North Bayou AVA1500-60-1P albo Neomounts PLASMA-M1950E — liczony do listy sprzętu),
    /// wysokość środka ekranu (na kratownicy — pod rurą) i pochył (u578).
    @ViewBuilder private var tvTools: some View {
        let T = SceneStructures.Tv.self
        let spec = T.of(item, entry?.catalog)
        let own = T.cardInches(entry?.catalog)
        let S = T.stand(spec.stand)
        let card = store.tvStands?[spec.stand]
        // Na stojaku (u467) — dowolna wysokość: od najniżej opuszczonej belki uchwytu do 5 m.
        let range: ClosedRange<Double> = spec.mount == .stand ? T.standRange(S) : T.heightRange
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(entry?.catalog.name ?? "Spoza magazynu").font(.callout)
                Spacer()
                if store.canEdit { Button(entry == nil ? "Wybierz" : "Zmień", action: changeEquipment) }
            }
            if own == nil {
                field("Przekątna [cale]", Binding(get: { spec.inches }, set: { v in setTvDiagonal(v, from: spec.inches) }))
            }
            Text("\(oneDecimal(spec.inches))″ · ekran \(oneDecimal(spec.sw * 100)) × \(oneDecimal(spec.sh * 100)) cm")
                .font(.caption).foregroundStyle(.secondary)
            Picker("Ustawienie", selection: Binding(get: { spec.mount }, set: { setTvMount($0, from: spec, card: card) })) {
                ForEach(T.Mount.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            if spec.mount == .stand {
                Picker("Stojak", selection: Binding(get: { spec.stand }, set: { setTvStand($0) })) {
                    ForEach(T.standKeys, id: \.self) { key in
                        Text(standLabel(key)).tag(key)
                    }
                }
                .disabled(!store.canEdit)
                if !S.inches.contains(spec.inches) {
                    Text("Ten stojak jest na ekrany \(Int(S.inches.lowerBound))–\(Int(S.inches.upperBound))″.").font(.caption).foregroundStyle(.orange)
                }
                if store.canEdit, let card, T.standCard(item) == nil {
                    Button("Policz stojak z magazynu") { store.update(item.id) { $0.params["stand_id"] = .text(card.equipmentId) } }
                        .buttonStyle(.link).font(.caption)
                }
            }
            if spec.mount == .stand || spec.mount == .wall {
                field("Środek ekranu nad podłożem [m]", Binding(get: { (spec.center * 1000).rounded() / 1000 }, set: { v in
                    guard v.isFinite else { return }
                    let height: Double = Swift.min(range.upperBound, Swift.max(range.lowerBound, (v * 100).rounded() / 100))
                    store.update(item.id) { $0.params["height"] = .number(height) }
                }))
            }
            if spec.mount == .truss {
                // Na kratownicy (u578): środek ekranu pod osią rury; wysokość nad podłogą — pod polem.
                field("Środek ekranu pod rurą [m]", Binding(get: { (spec.drop * 1000).rounded() / 1000 }, set: { v in
                    guard v.isFinite else { return }
                    let drop: Double = Swift.min(T.dropRange.upperBound, Swift.max(T.dropRange.lowerBound, (v * 100).rounded() / 100))
                    store.update(item.id) { $0.params["drop"] = .number(drop) }
                }))
                Text("Środek ekranu na \(format(item.z + spec.center)) m").font(.caption).foregroundStyle(.secondary)
            }
            if spec.mount != .feet {
                // Pochył (u578): przód w dół +, w górę −; 0 — bez parametru.
                field("Pochył w dół (minus — w górę) [°]", Binding(get: { spec.tilt }, set: { v in
                    guard v.isFinite else { return }
                    let tilt: Double = Swift.min(T.tiltRange.upperBound, Swift.max(T.tiltRange.lowerBound, (v * 100).rounded() / 100))
                    store.update(item.id) { $0.params["tilt"] = tilt == 0 ? nil : SceneParam.number(tilt) }
                }), step: 1)
            }
        }
    }

    /// Stojak w wyborze: nazwa i przekątne z karty producenta.
    private func standLabel(_ key: String) -> String {
        let stand = SceneStructures.Tv.stand(key)
        return "\(stand.label) (\(Int(stand.inches.lowerBound))–\(Int(stand.inches.upperBound))″)"
    }

    /// Liczba z jednym miejscem po przecinku (bez zera po przecinku): 65, 143,9.
    private func oneDecimal(_ value: Double) -> String {
        let v = (value * 10).rounded() / 10
        return v == v.rounded() ? String(Int(v)) : String(v).replacingOccurrences(of: ".", with: ",")
    }

    /// Przekątna telewizora spoza magazynu (co 0,1 cala); nazwa nadana z przekątnej („Telewizor 65"”) idzie za nią, własna zostaje.
    private func setTvDiagonal(_ value: Double, from old: Double) {
        guard value.isFinite else { return }
        let T = SceneStructures.Tv.self
        let inches: Double = Swift.min(T.inchesRange.upperBound, Swift.max(T.inchesRange.lowerBound, (value * 10).rounded() / 10))
        store.update(item.id) { (target: inout SceneItem) in
            target.params["diagonal"] = .number(inches)
            if target.name == T.name(old) { target.name = T.name(inches) }
        }
    }

    /// Ustawienie telewizora; na stojaku bez karty stojaka — karta z magazynu (do listy sprzętu). Na kratownicę i z niej (u578):
    /// środek ekranu zostaje na tej samej wysokości — uchwyt wyżej o środek ekranu pod rurą, telewizor zdjęty z kratownicy staje
    /// na podłożu pod nim (jak `TvPanel` w CRM).
    private func setTvMount(_ mount: SceneStructures.Tv.Mount, from spec: SceneStructures.Tv.Spec, card: SceneCatalogItem?) {
        let T = SceneStructures.Tv.self
        let screenAt = item.z + spec.center
        let floor = SceneGeometry.surfaceTop(item.x, item.y, items: store.items, except: item.id)
        let catalog = entry?.catalog
        store.update(item.id) { (target: inout SceneItem) in
            target.params["mount"] = .text(mount.rawValue)
            if mount == .stand, SceneStructures.Tv.standCard(target) == nil, let card { target.params["stand_id"] = .text(card.equipmentId) }
            var z: Double?
            if mount == .truss, spec.mount != .truss {
                z = screenAt + T.of(target, catalog).drop - SceneStructures.chord
            } else if mount != .truss, spec.mount == .truss {
                z = floor
                if mount != .feet {
                    target.params["height"] = .number((Swift.min(T.heightRange.upperBound, Swift.max(T.heightRange.lowerBound, screenAt - floor)) * 1000).rounded() / 1000)
                }
            }
            if let z { target.z = (Swift.min(50, Swift.max(-5, z)) * 1000).rounded() / 1000 }
        }
    }

    /// Stojak telewizora i jego karta z magazynu (brak karty — stojak nie liczy się do listy sprzętu).
    private func setTvStand(_ key: String) {
        let card = store.tvStands?[key]
        store.update(item.id) { (target: inout SceneItem) in
            target.params["stand"] = .text(key)
            target.params["stand_id"] = card.map { SceneParam.text($0.equipmentId) }
        }
    }

    @ViewBuilder
    private var trussTools: some View {
        if let corner = SceneTower.corner(item) {
            cornerTools(corner)
        } else {
            straightTrussTools
        }
    }

    /// Narożnik kratownicy (u526, jak `TrussCornerPanel` w CRM): rodzaj z wymiarami, ułożenie L, spód i wierzch, karta z magazynu.
    private func cornerTools(_ corner: String) -> some View {
        let info = SceneTower.cornerKinds.first { $0.value == corner } ?? SceneTower.cornerKinds[0]
        let plane = SceneTower.cornerPlane(item)
        let bounds = SceneTower.cornerBounds(corner, plane)
        let parts = store.towerParts
        let card = parts?.corners[corner]
        let owned: String = entry?.catalog.quantityOwned.map(String.init) ?? "?"
        let itemID = item.id, label = SceneTower.cornerLabel(corner)
        return VStack(alignment: .leading, spacing: 6) {
            Text("\(info.label): \(info.detail)" + (item.equipmentId != nil ? " · w magazynie \(owned) szt." : "")).font(.caption)
            if corner == "l" {
                Picker("Ułożenie narożnika", selection: Binding(get: { plane }, set: { v in
                    setDressing(["corner_plane": v == "flat" ? nil : SceneParam.text(v)])
                })) {
                    ForEach(SceneTower.cornerPlanes, id: \.value) { Text($0.label).tag($0.value) }
                }
                .disabled(!store.canEdit)
            }
            Text("Spód \(SceneTower.metres(item.z + bounds.z0)), wierzch \(SceneTower.metres(item.z + bounds.z1)) nad podłogą.").font(.caption)
            if item.equipmentId == nil {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text("Nie liczy się do listy sprzętu — " + (card != nil ? "karta jest w magazynie." : parts != nil ? "nie ma jego karty w magazynie." : "wczytuję magazyn…"))
                        .font(.caption).foregroundStyle(.orange)
                    if let card, store.canEdit {
                        Button("Policz z magazynu") {
                            store.update(itemID) { target in
                                target.equipmentId = card.equipmentId
                                if target.name == label { target.name = card.catalog.name }
                            }
                        }
                        .buttonStyle(.link).font(.caption)
                    }
                }
            }
            Text("Złącza przyciągają się przy przesuwaniu (⌥ — bez); dwa zaznaczone łączy ikona powiązania.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private var straightTrussTools: some View {
        let upright = SceneTower.isTower(item)
        let size = entry?.catalog.size
        let tower = SceneTower(item.params, cardLength: size?.d ?? 2)
        let parts = store.towerParts
        let bounds = tower.bounds(size?.w ?? 0.29)
        let side = Int(((bounds.y1 - bounds.y0) * 100).rounded())
        let span = Int(((bounds.x1 - bounds.x0) * 100).rounded())
        return VStack(alignment: .leading, spacing: 6) {
            Picker("Ustawienie", selection: Binding(get: { upright }, set: { setTower($0) })) {
                Text("Pozioma — odcinki w linii (rampa)").tag(false)
                Text("Stojąca — wieża na podstawie").tag(true)
            }
            .disabled(!store.canEdit)
            if upright {
                Text("Odcinki Quadro 290 od dołu (dłuższe niżej)").font(.caption).foregroundStyle(.secondary)
                ForEach(SceneStructures.towerSegments, id: \.self) { length in
                    towerSegmentRow(length, tower: tower, parts: parts)
                }
                Text("Razem najwyżej \(Int(SceneTower.maxHeight)) m odcinków, każdej długości do \(SceneTower.each) szt.")
                    .font(.caption).foregroundStyle(.secondary)
                Picker("Podstawa", selection: Binding(get: { tower.base ?? "none" }, set: { setTowerBase($0) })) {
                    ForEach(SceneStructures.trussBases, id: \.self) { base in
                        Text(baseLabel(base, parts)).tag(base)
                    }
                    Text(baseLabel(SceneStructures.towerCornerBase, parts)).tag(SceneStructures.towerCornerBase)
                    Text("Bez podstawy").tag("none")
                }
                .disabled(!store.canEdit)
                if let base = tower.base, item.params["base_id"]?.string == nil {
                    baseWarning(tower.cornerBase ? parts?.corners["box"] : parts?.bases[base], loaded: parts != nil)
                }
                if tower.cornerBase {
                    // Corner Box na podłodze i trawersy w przód i w tył (u528) — odcinki z magazynu, po 1 szt. na stronę.
                    Picker("Trawersy w przód i w tył (po 1 szt.)", selection: Binding(get: { tower.foot }, set: { setTowerFoot($0) })) {
                        ForEach(SceneStructures.towerSegments, id: \.self) { length in
                            Text(footLabel(length, parts)).tag(length)
                        }
                    }
                    .disabled(!store.canEdit)
                    let feetCounted = item.params["foot_id"]?.string != nil
                        || item.params["\(SceneStructures.towerSegmentKey(tower.foot))_id"]?.string != nil
                    if !feetCounted {
                        footWarning(parts?.segments[SceneStructures.towerSegmentKey(tower.foot)], loaded: parts != nil)
                    }
                }
                Toggle("\(SceneStructures.trussTopPlate.label) na górze — pod lampę", isOn: Binding(get: { tower.top }, set: { on in
                    setDressing(["top_plate": on ? .flag(true) : nil])
                }))
                .disabled(!store.canEdit)
                if tower.top {
                    Text("Takiej płyty nie ma w magazynie — nie liczy się do listy sprzętu.").font(.caption).foregroundStyle(.secondary)
                }
                Text("Wysokość wieży \(SceneTower.metres(tower.height)) — wierzch \(SceneTower.metres(item.z + tower.height)) nad podłogą; obrys \(span) × \(side) cm.")
                    .font(.caption)
                Text("Lampę na wieży: przysuń ją, zaznacz oba elementy i kliknij ikonę powiązania — stanie na środku wierzchu i będzie się przesuwać razem z wieżą.")
                    .font(.caption).foregroundStyle(.secondary)
            } else {
                // Odcinki różnej długości (u535, jak w CRM): bez nich — `count` odcinków z karty; zmiana zapisuje wszystkie długości.
                let line = SceneTower.line(item.params, cardLength: size?.d ?? 2)
                Text("Odcinki Quadro 290 (dłuższe od jednego końca) · \(SceneTower.metres(line.reduce(0, +)))").font(.caption).foregroundStyle(.secondary)
                ForEach(SceneStructures.towerSegments, id: \.self) { length in
                    lineSegmentRow(length, line: line, parts: parts)
                }
                // Horyzont (u448, jak w CRM): tkanina od wierzchu kratownicy do podłogi — za kratownicą (od przodu elementu) albo przed nią.
                Picker("Horyzont", selection: Binding(get: { item.params["horizon"]?.string ?? "" }, set: { v in
                    setDressing(["horizon": v.isEmpty ? nil : SceneParam.text(v)])
                })) {
                    ForEach(SceneTower.horizonSides, id: \.value) { Text($0.label).tag($0.value) }
                }
                .disabled(!store.canEdit)
                .help("Tkanina od wierzchu kratownicy do podłogi, na całej długości")
                if let side = item.params["horizon"]?.string, side == "back" || side == "front" {
                    // Kolor i fałdy horyzontu (u468, jak w CRM).
                    dressingColor("Kolor horyzontu", SceneTower.horizonColor(item.params), "horizon_color")
                    horizonFoldsSlider
                }
            }
        }
    }

    private func towerSegmentRow(_ length: Double, tower: SceneTower, parts: SceneTower.Parts?) -> some View {
        let card = parts?.segments[SceneStructures.towerSegmentKey(length)]
        let owned: Int? = card?.catalog.quantityOwned
        let n = tower.segments.filter { $0 == length }.count
        let note: String
        if let card {
            note = "w magazynie \(card.catalog.quantityOwned.map(String.init) ?? "?") szt."
        } else {
            note = parts == nil ? "" : "brak karty w magazynie"
        }
        // Trawersy przy Corner Boksie (u528) to te same odcinki z magazynu.
        let used = n + (tower.cornerBase && tower.foot == length ? 2 : 0)
        let over: Bool = owned.map { used > $0 } ?? false
        return HStack {
            Stepper("\(SceneTower.metres(length)) × \(n)", value: Binding(get: { n }, set: { setTowerCount(length, $0, tower: tower) }), in: 0...SceneTower.each)
                .disabled(!store.canEdit)
            Spacer()
            Text(note).font(.caption).foregroundStyle(over ? Color.orange : Color.secondary)
        }
    }

    /// Wiersz odcinka kratownicy poziomej (u535): sztuki tej długości i stan magazynu.
    private func lineSegmentRow(_ length: Double, line: [Double], parts: SceneTower.Parts?) -> some View {
        let card = parts?.segments[SceneStructures.towerSegmentKey(length)]
        let owned: Int? = card?.catalog.quantityOwned
        let n = line.filter { abs($0 - length) < 0.005 }.count
        let note: String
        if let card {
            note = "w magazynie \(card.catalog.quantityOwned.map(String.init) ?? "?") szt."
        } else {
            note = parts == nil ? "" : "brak karty w magazynie"
        }
        let over: Bool = owned.map { n > $0 } ?? false
        return HStack {
            Stepper("\(SceneTower.metres(length)) × \(n)", value: Binding(get: { n }, set: { setLineCount(length, $0, line: line) }),
                    in: 0...SceneTower.lineEach)
                .disabled(!store.canEdit)
            Spacer()
            Text(note).font(.caption).foregroundStyle(over ? Color.orange : Color.secondary)
        }
    }

    /// Sztuki odcinka danej długości w kratownicy poziomej (u535, razem 0 < długość ≤ 60 m) i karty odcinków z magazynu; `count`
    /// znika (odcinki zamiast liczby odcinków z karty).
    private func setLineCount(_ length: Double, _ value: Int, line: [Double]) {
        let n = max(0, min(SceneTower.lineEach, value))
        var patch: [String: SceneParam?] = [:]
        patch.updateValue(nil, forKey: "count")
        var total = 0.0
        for l in SceneStructures.towerSegments {
            let count = l == length ? n : line.filter { abs($0 - l) < 0.005 }.count
            let key = SceneStructures.towerSegmentKey(l)
            patch.updateValue(count > 0 ? SceneParam.number(Double(count)) : nil, forKey: key)
            let card: String? = store.towerParts?.segments[key]?.equipmentId ?? item.params["\(key)_id"]?.string
            patch.updateValue(count > 0 ? card.map { SceneParam.text($0) } : nil, forKey: "\(key)_id")
            total += Double(count) * l
        }
        guard total > 0, total <= SceneTower.lineMaxLength + 1e-9 else { return }
        setDressing(patch)
    }

    private func baseWarning(_ card: SceneCatalogItem?, loaded: Bool) -> some View {
        let reason = card != nil ? "karta jest w magazynie." : loaded ? "nie ma jej karty w magazynie." : "wczytuję magazyn…"
        return HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text("Podstawa nie liczy się do listy sprzętu — " + reason).font(.caption).foregroundStyle(.orange)
            if let card, store.canEdit {
                Button("Policz z magazynu") { setDressing(["base_id": .text(card.equipmentId)]) }.buttonStyle(.link).font(.caption)
            }
        }
    }

    private func footWarning(_ card: SceneCatalogItem?, loaded: Bool) -> some View {
        let reason = card != nil ? "karta jest w magazynie." : loaded ? "nie ma ich karty w magazynie." : "wczytuję magazyn…"
        return HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text("Trawersy nie liczą się do listy sprzętu — " + reason).font(.caption).foregroundStyle(.orange)
            if let card, store.canEdit {
                Button("Policz z magazynu") { setDressing(["foot_id": .text(card.equipmentId)]) }.buttonStyle(.link).font(.caption)
            }
        }
    }

    private func baseLabel(_ base: String, _ parts: SceneTower.Parts?) -> String {
        let corner = base == SceneStructures.towerCornerBase
        let label = corner ? SceneTower.cornerBaseLabel : SceneStructures.trussPlates[base]?.label ?? base
        guard let card = corner ? parts?.corners["box"] : parts?.bases[base] else { return label }
        return label + " — magazyn (\(card.catalog.quantityOwned.map(String.init) ?? "?") szt.)"
    }

    private func footLabel(_ length: Double, _ parts: SceneTower.Parts?) -> String {
        guard let card = parts?.segments[SceneStructures.towerSegmentKey(length)] else { return SceneTower.metres(length) }
        return SceneTower.metres(length) + " — magazyn (\(card.catalog.quantityOwned.map(String.init) ?? "?") szt.)"
    }

    /// Pozioma ↔ wieża: wieża stoi na podłodze (jeden odcinek z karty, podstawa aluminiowa), pozioma — 4 odcinki na 3,5 m.
    private func setTower(_ on: Bool) {
        guard on != SceneTower.isTower(item) else { return }
        let segment: Double? = entry.flatMap { SceneTower.segmentLength($0.catalog) }
        let base: String? = store.towerParts?.bases["alu60"]?.equipmentId
        store.update(item.id) { target in
            for length in SceneStructures.towerSegments {
                target.params[SceneStructures.towerSegmentKey(length)] = nil
                target.params["\(SceneStructures.towerSegmentKey(length))_id"] = nil
            }
            if on {
                target.params["upright"] = .flag(true)
                target.params["count"] = nil
                if let segment { target.params[SceneStructures.towerSegmentKey(segment)] = .number(1) }
                target.params["base"] = .text("alu60")
                target.params["base_id"] = base.map { SceneParam.text($0) }
                target.z = 0
                if target.name == "Kratownica" { target.name = "Wieża z kratownicy" }
            } else {
                for key in ["upright", "base", "base_id", "top_plate", "foot_length", "foot_id"] { target.params[key] = nil }
                target.params["count"] = .number(4)
                target.z = 3.5
                if target.name == "Wieża z kratownicy" { target.name = "Kratownica" }
            }
        }
    }

    /// Sztuki odcinka danej długości (razem 0 < długość ≤ 10 m) i jego karta z magazynu.
    private func setTowerCount(_ length: Double, _ value: Int, tower: SceneTower) {
        let n = max(0, min(SceneTower.each, value))
        var patch: [String: SceneParam?] = [:]
        var total = 0.0
        for l in SceneStructures.towerSegments {
            let count = l == length ? n : tower.segments.filter { $0 == l }.count
            patch.updateValue(.number(Double(count)), forKey: SceneStructures.towerSegmentKey(l))
            total += Double(count) * l
        }
        guard total > 0, total <= SceneTower.maxHeight + 1e-9 else { return }
        let key = SceneStructures.towerSegmentKey(length)
        let card: String? = store.towerParts?.segments[key]?.equipmentId ?? item.params["\(key)_id"]?.string
        let value: SceneParam? = n > 0 ? card.map { SceneParam.text($0) } : nil
        patch.updateValue(value, forKey: "\(key)_id")
        setDressing(patch)
    }

    private func setTowerBase(_ value: String) {
        let parts = store.towerParts
        let corner = value == SceneStructures.towerCornerBase
        let card: String? = value == "none" ? nil : corner ? parts?.corners["box"]?.equipmentId : parts?.bases[value]?.equipmentId
        // Corner Box na podłodze (u528): trawersy z magazynu o długości z parametru (domyślnie 1 m); płyta i bez podstawy — bez trawersów.
        let foot = SceneTower(item.params, cardLength: entry?.catalog.size?.d ?? 2).foot
        let feet: String? = corner ? parts?.segments[SceneStructures.towerSegmentKey(foot)]?.equipmentId : nil
        store.update(item.id) { target in
            target.params["base"] = .text(value)
            target.params["base_id"] = card.map { SceneParam.text($0) }
            if !corner { target.params["foot_length"] = nil }
            target.params["foot_id"] = feet.map { SceneParam.text($0) }
        }
    }

    /// Długość trawersów przy Corner Boksie (u528) i ich karta z magazynu; 1 m — bez parametru.
    private func setTowerFoot(_ length: Double) {
        let card: String? = store.towerParts?.segments[SceneStructures.towerSegmentKey(length)]?.equipmentId
        setDressing([
            "foot_length": length == SceneTower.standardFoot ? nil : .number(length),
            "foot_id": card.map { SceneParam.text($0) },
        ])
    }

    private var stageTools: some View {
        let layout = SceneStage.layout(item, entry?.catalog)
        let cover = SceneStage.cover(item.params)
        let top = SceneStage.top(item.params)
        let room = store.stageRoom(item)
        let itemID = item.id
        func setCover(_ change: @escaping (inout SceneItem) -> Void) {
            store.update(item.id) { target in
                change(&target)
                target.params["skirt"] = nil
            }
        }
        return VStack(alignment: .leading, spacing: 6) {
            // Przód sceny (u465): odwrócenie w miejscu; ostrzeżenie, gdy przed sceną prawie nie ma miejsca do ściany.
            HStack(spacing: 8) {
                Button { store.flipStageFront(itemID) } label: { Label("Odwróć przód sceny", systemImage: "arrow.left.arrow.right") }
                    .controlSize(.small)
                    .disabled(!store.canEdit || fixed)
                    .help("Przód na przeciwnej krawędzi — scena zostaje w miejscu")
                if SceneLayout.stageFacesWall(room), let front = room.front {
                    Text("Przed sceną tylko \(format(front)) m do ściany.").font(.caption).foregroundStyle(.orange)
                }
            }
            Text("Podesty \(format(layout.across)) × \(format(layout.along)) m: \(layout.cols) × \(layout.rows) = \(layout.cols * layout.rows) szt.")
                .font(.caption).foregroundStyle(.secondary)
            if !layout.fits {
                Text("Szerokość albo głębokość nie składa się z całych podestów — ostatni rząd jest węższy, a „Przelicz” pominie scenę. Dopasuj wymiary albo obróć podesty.")
                    .font(.caption).foregroundStyle(.orange)
            }
            // Ułożenie podestów (u525): prostopadle albo równolegle do tyłu sceny — kwadratowe bez wyboru.
            if let deckLayout = SceneStage.deckLayout(item, entry?.catalog) {
                Picker("Ułożenie podestów", selection: Binding(get: { deckLayout }, set: { v in
                    let turn = SceneStage.deckTurn(entry?.catalog, v)
                    store.update(itemID) { $0.params["deck_turn"] = .flag(turn) }
                })) {
                    ForEach(SceneStage.DeckLayout.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
            }
            Picker("Obicie boków", selection: Binding(get: { cover }, set: { v in setCover { $0.params["cover"] = .text(v.rawValue) } })) {
                ForEach(SceneStage.Cover.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            if cover != .bare {
                Picker("Strony", selection: Binding(get: { SceneStage.sides(item.params) }, set: { v in
                    setCover { $0.params["cover_sides"] = .text(v.rawValue) }
                })) {
                    ForEach(SceneStage.Sides.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                ColorPicker("Kolor obicia", selection: Binding(get: {
                    Color(nsColor: NSColor(hex: SceneStage.color(item.params)) ?? .black)
                }, set: { color in
                    let hex = NSColor(color).hexString
                    if hex != SceneStage.color(item.params) { setCover { $0.params["cover_color"] = .text(hex) } }
                }), supportsOpacity: false)
                .disabled(!store.canEdit)
            }
            Picker("Wierzch sceny", selection: Binding(get: { top }, set: { v in
                store.update(item.id) { $0.params["top_cover"] = .text(v.rawValue) }
            })) {
                ForEach(SceneStage.Top.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            if top != .bare {
                ColorPicker("Kolor wierzchu", selection: Binding(get: {
                    Color(nsColor: NSColor(hex: SceneStage.topCoverColor(item.params)) ?? .black)
                }, set: { color in
                    let hex = NSColor(color).hexString
                    if hex != SceneStage.topCoverColor(item.params) { store.update(item.id) { $0.params["top_color"] = .text(hex) } }
                }), supportsOpacity: false)
                .disabled(!store.canEdit)
            }
            stageStairsMenu
            Text("Boki: wysłona — tkanina w fałdach na rzepach, koc i HIPS — jednolity panel na całą długość boku, bez łączeń podestów; bez obicia widać nogi podestów. Wierzch: koc albo HIPS przykrywa wszystkie blaty jednolicie, w swoim kolorze.")
                .font(.caption2).foregroundStyle(.secondary)
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Schody przy scenie (u449, jak w CRM): schody z magazynu pasujące do wysokości sceny, przy wybranym boku (patrząc od widowni).
    @ViewBuilder private var stageStairsMenu: some View {
        let pick = store.stageStairs(item)
        Menu(pick == nil ? "Brak schodów w katalogu" : "Dodaj schody") {
            ForEach(SceneStage.StairsSide.allCases) { side in
                Button(side.label) { store.addStageStairs(item.id, side: side) }
            }
        }
        .disabled(!store.canEdit || pick == nil)
        .help(pick.map { "\($0.entry.catalog.name) — strony patrząc od widowni" } ?? "")
        if let pick, !pick.fits {
            Text("\(pick.entry.catalog.name) (\(Int(((pick.entry.catalog.size?.h ?? 0) * 100).rounded())) cm) nie pasują do sceny \(Int((SceneStage.height(item) * 100).rounded())) cm.")
                .font(.caption).foregroundStyle(.orange)
        }
    }

    /// Odległość od linii odniesienia (u398): najbliższa krawędź do wpisania (element przesuwa się w poprzek linii), środek, wzdłuż.
    private func referenceTools(_ ref: SceneReference) -> some View {
        let d = SceneReferenceLine.distance(item, entry?.catalog, ref)
        return VStack(alignment: .leading, spacing: 4) {
            Text("Od linii odniesienia").font(.caption).foregroundStyle(.secondary)
            HStack(alignment: .bottom, spacing: 8) {
                field("Najbliższa krawędź [m]", Binding(get: { (d.nearest * 100).rounded() / 100 }, set: { store.setReferenceDistance(item.id, $0) }), fixed: fixed)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Środek: \(format(d.center)) m").font(.caption)
                    Text("Wzdłuż linii: \(format(d.along)) m").font(.caption)
                }
            }
            Text("Wpisz odległość — element przesunie się w poprzek linii (np. 3 m od ściany przy ekranie).")
                .font(.caption2).foregroundStyle(.secondary)
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Grafika na froncie ekranu LED, telewizora albo ścianki (u398): podgląd, wgranie z pliku, usunięcie.
    private var graphicTools: some View {
        let path = SceneGraphics.path(item)
        let image = path.flatMap { store.graphicImages[$0] }
        let screen = SceneGraphics.videoKinds.contains(item.kind)
        let video = SceneGraphics.video(item) != nil
        let copies = item.kind == .led_wall && path != nil ? store.screenProps(except: item.id).count : 0
        let level = SceneGraphics.level(item)
        let itemID = item.id
        // Powielenie ekranu głównego (u467): telewizor i monitor — powielany ekran albo ekran główny do powielenia.
        let mirrorable = SceneGraphics.isScreenProp(item, entry?.catalog)
        let mirrorSource = SceneGraphics.mirror(item).flatMap { id in store.items.first(where: { $0.id == id }) }
        let main = mirrorable ? store.mainScreen.flatMap { $0.id == itemID ? nil : $0 } : nil
        return VStack(alignment: .leading, spacing: 6) {
            Text("\(video ? "Wideo" : "Grafika") na froncie\(item.kind == .led_wall || item.kind == .tv || item.kind == .projection_screen ? " ekranu" : "")")
                .font(.caption).foregroundStyle(.secondary)
            if let image {
                Image(decorative: image, scale: 1)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(maxWidth: .infinity, maxHeight: 120)
                    .background(Color.black)
                    .clipShape(RoundedRectangle(cornerRadius: 4))
            } else if path != nil {
                Text("Grafika wgrana (podgląd po wczytaniu).").font(.caption)
            }
            if video {
                Text("Wideo gra w widoku w pętli, bez dźwięku. Na podglądzie — klatka z wideo (z niej pliki wizualizatora).")
                    .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if let mirrorSource {
                Text("Powiela „\(mirrorSource.name)” — pokazuje to samo co on.").font(.caption2).foregroundStyle(Color.accentColor)
            }
            if store.canEdit {
                HStack {
                    Button { store.chooseGraphic(itemID) } label: {
                        Label(path == nil || video || mirrorSource != nil ? "Wgraj grafikę…" : "Zmień grafikę…", systemImage: "photo")
                    }
                    // Wideo MP4 (u422) — ekran LED i telewizor.
                    if screen {
                        Button { store.chooseVideo(itemID) } label: {
                            Label(video && mirrorSource == nil ? "Zmień wideo…" : "Wgraj wideo…", systemImage: "film")
                        }
                    }
                    if path != nil {
                        Button { store.removeGraphic(itemID) } label: { Label("Usuń", systemImage: "trash") }
                    }
                }
                .controlSize(.small)
                if mirrorSource != nil {
                    Button { store.stopMirror(itemID) } label: { Label("Przestań powielać", systemImage: "xmark.circle") }
                        .controlSize(.small)
                } else if let main {
                    Button { store.mirrorMain(itemID) } label: { Label("Powiel ekran główny", systemImage: "rectangle.on.rectangle") }
                        .controlSize(.small)
                        .help("Pokazuje to, co „\(main.name)” (największy ekran LED) — także po zmianie jego grafiki albo wideo.")
                }
            }
            if store.screenGroup(of: itemID) != nil {
                Button { store.screenSheet = itemID } label: { Label("Makieta ekranu…", systemImage: "square.grid.3x3") }
                    .controlSize(.small)
                    .help("Ekran z kabinetami, materiał w skali ekranu, zbliżenie piksel po pikselu i ułożenie materiału; klient akceptuje skalę w linku.")
            }
            if screen {
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text("Jasność ekranu").font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Text("\(level)%").font(.caption).monospacedDigit()
                    }
                    Slider(value: Binding(get: { Double(level) }, set: { v in store.setScreenLevel(itemID, Int(v.rounded()), finished: false) }),
                           in: 0...100, step: 1) { editing in
                        if !editing { store.finishFixtureLight() }
                    }
                    .controlSize(.small)
                    .disabled(!store.canEdit)
                }
                .help("Jasność ekranu jak w ustawieniach ekranu LED albo telewizora — widać ją w widoku, w linku dla klienta i w plikach.")
            }
            if store.canEdit && copies > 0 {
                Button { store.copyToScreens(itemID) } label: { Label("Powiel na telewizory (\(copies))", systemImage: "rectangle.on.rectangle") }
                    .controlSize(.small)
                    .help("Wszystkie telewizory i monitory pokazują to, co ten ekran — także po zmianie grafiki albo wideo.")
            }
            Text("Obraz\(screen ? " albo wideo" : "") wypełnia front (przycięty do proporcji). Plik można też przeciągnąć z Findera na element w widoku albo wybrać z menu pod prawym przyciskiem.\(screen ? " Wideo: MP4, MOV… — duży plik aplikacja kompresuje przy wgrywaniu do 1920 px, na ekran LED — do rozdzielczości ekranu (najwyżej 3840 px)." : "")")
                .font(.caption2).foregroundStyle(.secondary)
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Pole liczby; `fixed` — położenie zablokowanego elementu (u461), tylko do odczytu. Strzałki góra / dół (u464) — krok jak
    /// w CRM: `step`, a bez niego z jednostki w tytule (`visualizationStep`); od u497 także strzałki z klawiatury w polu (`NumberField`).
    private func field(_ title: String, _ binding: Binding<Double>, fixed: Bool = false, step: Double? = nil) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            NumberField(title: title, value: binding, step: step ?? visualizationStep(title), digits: 0...3, disabled: !store.canEdit || fixed)
        }
    }

    private func format(_ value: Double) -> String { String(format: "%g", (value * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") }

    // MARK: Nakrycie stołu (u402)

    /// Zmiana parametrów nakrycia; `nil` — parametr usunięty (wartość domyślna).
    /// Gęstość fałd horyzontu (u468, jak w CRM): suwak co 0,5 fałdy na metr (0 — gładki); zmiana na żywo, krok cofania po puszczeniu
    /// (jak jasność ekranu).
    private var horizonFoldsSlider: some View {
        let F = SceneTower.horizonFoldRange
        let folds = SceneTower.horizonFolds(item.params)
        let count = String(format: "%g", folds).replacingOccurrences(of: ".", with: ",")
        let itemID = item.id
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text("Gęstość fałd").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Text(folds > 0 ? "\(count) na metr" : "bez fałd").font(.caption).monospacedDigit()
            }
            Slider(value: Binding(get: { folds }, set: { v in store.setHorizonFolds(itemID, v, finished: false) }),
                   in: F.min...F.max, step: F.step) { editing in
                if !editing { store.finishFixtureLight() }
            }
            .controlSize(.small)
            .disabled(!store.canEdit)
        }
    }

    private func setDressing(_ patch: [String: SceneParam?]) {
        store.update(item.id) { target in
            for (key, value) in patch { target.params[key] = value }
        }
    }

    private func dressingColor(_ title: String, _ value: String, _ key: String) -> some View {
        ColorPicker(title, selection: Binding(get: { Color(nsColor: NSColor(hex: value) ?? .gray) }, set: { color in
            let hex = NSColor(color).hexString
            if hex != value { setDressing([key: .text(hex)]) }
        }), supportsOpacity: false)
        .disabled(!store.canEdit)
    }

    private func wareName(_ entry: SceneCatalogItem) -> String {
        "\(entry.catalog.name.trimmingCharacters(in: .whitespaces)) — magazyn (\(entry.catalog.quantityOwned.map(String.init) ?? "?") szt.)"
    }

    private func wareTitle(_ id: String) -> String {
        store.catalog[id]?.catalog.name.trimmingCharacters(in: .whitespaces) ?? "Sprzęt z magazynu"
    }

    /// Podkładka: bez, z magazynu (wygląd, kolor i średnica z karty) albo tylko w widoku.
    private func chooseCharger(_ value: String, _ d: TableDressing, _ chargers: [SceneCatalogItem]) {
        switch value {
        case "none": setDressing(["charger": .text(ChargerLook.bare.rawValue), "charger_id": nil])
        case "view": setDressing(["charger": .text(d.charger == .bare ? ChargerLook.rim.rawValue : d.charger.rawValue), "charger_id": nil])
        default:
            guard let entry = chargers.first(where: { $0.equipmentId == value }) else { return }
            store.useWare(entry)
            var patch: [String: SceneParam?] = SceneTableware.chargerFromCard(entry.catalog).mapValues { Optional($0) }
            patch["charger_id"] = SceneParam.text(entry.equipmentId)
            setDressing(patch)
        }
    }

    /// Kieliszek do szampana: włączenie (pierwszy z magazynu, jeśli jest), wyłączenie, źródło (magazyn albo tylko w widoku).
    private func toggleFlute(_ on: Bool, _ flutes: [SceneCatalogItem]) {
        guard on else {
            setDressing(["glass_flute": nil, "flute_id": nil])
            return
        }
        if let first = flutes.first { store.useWare(first) }
        setDressing(["glass_flute": .flag(true), "flute_id": flutes.first.map { SceneParam.text($0.equipmentId) }])
    }

    private func chooseFlute(_ value: String, _ flutes: [SceneCatalogItem]) {
        let entry = flutes.first { $0.equipmentId == value }
        if let entry { store.useWare(entry) }
        setDressing(["flute_id": entry.map { SceneParam.text($0.equipmentId) }])
    }

    /// Nakrycie stołu (jak w CRM): obrus, krzesła (rodzaj, kolor, szarfa na pokrowcu), talerze, sztućce, podkładka pod talerz
    /// (z magazynu albo tylko w widoku), serwetki i kieliszki; rzędy krzeseł — tylko krzesła. Podkładki i kieliszki do szampana
    /// z magazynu idą do zapotrzebowania (sztuka na miejsce).
    private var tableTools: some View {
        let d = SceneTableware.dressing(item.params)
        let table = item.kind == .table_round || item.kind == .table_rect
        let seats = SceneTableware.seatCount(item)
        let chargers = store.tableWare?.chargers ?? []
        let flutes = store.tableWare?.flutes ?? []
        let lines = SceneTableware.warehouse(item)
        return VStack(alignment: .leading, spacing: 6) {
            Text(table ? "Nakrycie stołu" : "Krzesła").font(.caption).foregroundStyle(.secondary)
            if table {
                Picker("Obrus", selection: Binding(get: { d.cloth }, set: { v in setDressing(["cloth": .text(v.rawValue)]) })) {
                    ForEach(TableCloth.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                if d.cloth != .bare { dressingColor("Kolor obrusa", d.clothColor, "cloth_color") }
            }
            Picker("Krzesła", selection: Binding(get: { d.chair }, set: { v in setDressing(["chair": .text(v.rawValue)]) })) {
                ForEach(ChairStyle.allCases) { Text($0.label).tag($0) }
            }
            .disabled(!store.canEdit)
            dressingColor(d.chair == .cover ? "Kolor pokrowców" : "Kolor krzeseł", d.chairColor, "chair_color")
            if d.chair == .cover {
                Toggle("Szarfa na pokrowcu", isOn: Binding(get: { d.sash != nil }, set: { on in
                    setDressing(["sash_color": on ? .text(d.sash ?? "#d3bb73") : nil])
                }))
                .disabled(!store.canEdit)
                if let sash = d.sash { dressingColor("Kolor szarfy", sash, "sash_color") }
            }
            if table {
                Picker("Talerze", selection: Binding(get: { d.plates }, set: { v in setDressing(["plates": .text(v.rawValue)]) })) {
                    ForEach(PlateSet.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                Picker("Sztućce", selection: Binding(get: { d.cutlery }, set: { v in setDressing(["cutlery": .text(v.rawValue)]) })) {
                    ForEach(CutlerySet.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                Picker("Podkładka pod talerz", selection: Binding(get: { d.charger == .bare ? "none" : (d.chargerId ?? "view") }, set: { v in
                    chooseCharger(v, d, chargers)
                })) {
                    Text("Bez podkładki").tag("none")
                    ForEach(chargers) { Text(wareName($0)).tag($0.equipmentId) }
                    if let id = d.chargerId, !chargers.contains(where: { $0.equipmentId == id }) { Text(wareTitle(id)).tag(id) }
                    Text("Inna — tylko w widoku").tag("view")
                }
                .disabled(!store.canEdit)
                if d.charger != .bare {
                    Picker("Wygląd podkładki", selection: Binding(get: { d.charger }, set: { v in setDressing(["charger": .text(v.rawValue)]) })) {
                        ForEach(ChargerLook.allCases.filter { $0 != .bare }) { Text($0.label).tag($0) }
                    }
                    .disabled(!store.canEdit)
                    // Podkładka transparentna i kolor kulek (u539) — np. czarne kulki na złotej, złote na transparentnej.
                    Toggle("Transparentna", isOn: Binding(get: { d.chargerClear }, set: { on in setDressing(["charger_clear": on ? .flag(true) : nil]) }))
                        .disabled(!store.canEdit)
                    if !d.chargerClear { dressingColor("Kolor podkładki", d.chargerColor, "charger_color") }
                    if d.charger == .beads { dressingColor("Kolor kulek", d.beadColor, "charger_bead_color") }
                    field("Średnica podkładki [m]", Binding(get: { d.chargerSize }, set: { v in
                        setDressing(["charger_size": .number((min(SceneTableware.chargerMax, max(SceneTableware.chargerMin, v)) * 1000).rounded() / 1000)])
                    }), step: 0.01)
                }
                Picker("Serwetki", selection: Binding(get: { d.napkin }, set: { v in setDressing(["napkin": .text(v.rawValue)]) })) {
                    ForEach(NapkinFold.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                if d.napkin != .bare { dressingColor("Kolor serwetek", d.napkinColor, "napkin_color") }
                Toggle("Serweta przez krawędź", isOn: Binding(get: { d.drape != nil }, set: { on in
                    setDressing(["drape_color": on ? .text(d.drape ?? SceneTableware.drapeColor) : nil])
                }))
                .disabled(!store.canEdit)
                if let drape = d.drape { dressingColor("Kolor serwety", drape, "drape_color") }
                Text("Kieliszki").font(.caption).foregroundStyle(.secondary)
                HStack {
                    Toggle("Do wody", isOn: Binding(get: { d.water }, set: { on in setDressing(["glass_water": on ? .flag(true) : nil]) }))
                    Toggle("Do wina", isOn: Binding(get: { d.wine }, set: { on in setDressing(["glass_wine": on ? .flag(true) : nil]) }))
                    Toggle("Do szampana", isOn: Binding(get: { d.flute }, set: { on in toggleFlute(on, flutes) }))
                }
                .disabled(!store.canEdit)
                if d.flute, !flutes.isEmpty || d.fluteId != nil {
                    Picker("Kieliszki do szampana", selection: Binding(get: { d.fluteId ?? "view" }, set: { v in chooseFlute(v, flutes) })) {
                        ForEach(flutes) { Text(wareName($0)).tag($0.equipmentId) }
                        if let id = d.fluteId, !flutes.contains(where: { $0.equipmentId == id }) { Text(wareTitle(id)).tag(id) }
                        Text("Tylko w widoku").tag("view")
                    }
                    .disabled(!store.canEdit)
                }
                Picker("Wianek na środku", selection: Binding(get: { d.wreath }, set: { v in
                    setDressing(["wreath": v == .bare ? nil : .text(v.rawValue)])
                })) {
                    ForEach(WreathStyle.allCases) { Text($0.label).tag($0) }
                }
                .disabled(!store.canEdit)
                if d.wreath != .bare {
                    dressingColor(d.wreath == .pine ? "Kolor bombek" : "Kolor kwiatów", d.wreathColor, "wreath_color")
                    Picker("Świece", selection: Binding(get: { d.wreathCandles }, set: { v in
                        setDressing(["wreath_candles": v == .bare ? nil : .text(v.rawValue)])
                    })) {
                        ForEach(WreathCandles.allCases) { Text($0.label).tag($0) }
                    }
                    .disabled(!store.canEdit)
                    field("Średnica wianka [m]", Binding(get: { d.wreathSize }, set: { v in
                        setDressing(["wreath_size": .number(SceneTableware.clampWreath(v))])
                    }), step: 0.05)
                }
                if !lines.isEmpty {
                    Text(lines.map { line in
                        "\(line.count) × \(wareTitle(line.equipmentId))" + (store.catalog[line.equipmentId]?.catalog.quantityOwned.map { " (w magazynie \($0))" } ?? "")
                    }.joined(separator: "\n"))
                    .font(.caption)
                }
                if store.canEdit {
                    HStack {
                        Button {
                            setDressing(["plates": .text(d.plates == .bare ? PlateSet.flat.rawValue : d.plates.rawValue),
                                         "napkin": .text(d.napkin == .bare ? NapkinFold.fan.rawValue : d.napkin.rawValue),
                                         "cutlery": .text(d.cutlery == .bare ? CutlerySet.silver.rawValue : d.cutlery.rawValue),
                                         "glass_water": .flag(true), "glass_wine": .flag(true)])
                        } label: { Label("Pełne nakrycie", systemImage: "wand.and.stars") }
                        Button {
                            setDressing(["plates": nil, "charger": nil, "charger_id": nil, "napkin": nil, "cutlery": nil, "glass_water": nil,
                                         "glass_wine": nil, "glass_flute": nil, "flute_id": nil, "drape_color": nil])
                        } label: { Label("Bez nakrycia", systemImage: "xmark") }
                    }
                    Button { store.dressAllTables(from: item) } label: { Label("Na wszystkie stoły", systemImage: "square.grid.3x3") }
                        .infoPopover("Na wszystkie stoły", "Ten sam obrus, krzesła i nakrycie na wszystkich stołach w scenie (okrągłych i prostokątnych).")
                }
                Text("\(seats) \(Self.places(seats)) — przy każdym to samo nakrycie. Podkładki i kieliszki do szampana z magazynu liczą się w zapotrzebowaniu; talerze, sztućce, serwetki, serwety, wianki i pozostałe kieliszki — tylko w widoku.")
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// „miejsce / miejsca / miejsc” po liczbie.
    private static func places(_ n: Int) -> String {
        if n == 1 { return "miejsce" }
        let d = n % 10, h = n % 100
        return d >= 2 && d <= 4 && (h < 10 || h >= 20) ? "miejsca" : "miejsc"
    }
}

// MARK: Zaznaczenie i grupy

/// Kilka zaznaczonych elementów albo grupa: grupowanie, wyrównanie (patrząc ze sceny), rozmieszczanie, oś, powielanie, usuwanie.
struct VisualizationSelectionPanel: View {
    @ObservedObject var store: VisualizationsStore
    let repeatSelection: () -> Void

    private var title: String {
        let list = store.units
        if list.count == 1, list[0].group { return store.groupNames[list[0].key] ?? "Grupa" }
        return "Zaznaczenie"
    }

    private var summary: String {
        let count = store.selection.count
        let units = store.units.count
        var text = SceneGroups.elementsLabel(count)
        if units > 1 { text += " · \(units) części (grupy przesuwają się w całości)" }
        return text + ". ⌘ / ⇧ + kliknięcie — dodaj albo odejmij, dwuklik — element w grupie, prawy przycisk — menu."
    }

    /// Zaznaczone elementy (kolejność jak w scenie).
    private var chosen: [SceneItem] { store.items.filter { store.selection.contains($0.id) } }

    var body: some View {
        let units = store.units
        let many = units.count >= 2
        let hasGroup = units.contains { $0.group }
        let lockedCount = chosen.filter(\.isLocked).count
        let allLocked = lockedCount == store.selection.count
        return LocationPanel(title: title, symbol: "square.on.square.dashed") {
            VStack(alignment: .leading, spacing: 8) {
                // Kłódka (u461): wszystkie zaznaczone — bez przesuwania, obracania i usuwania.
                Toggle(isOn: Binding(get: { allLocked }, set: { store.setLocked(store.selection, $0) })) {
                    Label(allLocked ? "Zablokowane" : "Zablokuj wszystkie", systemImage: allLocked ? "lock.fill" : "lock.open")
                }
                .toggleStyle(.button)
                .controlSize(.small)
                .disabled(!store.canEdit)
                Text(summary + (lockedCount > 0 && !allLocked ? " Zablokowane: \(lockedCount)." : "")).font(.caption).foregroundStyle(.secondary)
                if store.canEdit {
                    HStack {
                        Button { store.group() } label: { Label("Grupuj", systemImage: "rectangle.3.group") }
                            .keyboardShortcut("g", modifiers: .command).disabled(!many)
                        Button { store.ungroup() } label: { Label("Rozgrupuj", systemImage: "rectangle.split.3x1") }
                            .keyboardShortcut("g", modifiers: [.command, .shift]).disabled(!hasGroup)
                    }
                    Text("Wyrównaj (patrząc ze sceny)").font(.caption).foregroundStyle(.secondary)
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 4) {
                        ForEach(SceneGroups.AlignMode.allCases) { mode in
                            Button(mode.label) { store.align(mode) }.disabled(!many)
                        }
                    }
                    .controlSize(.small)
                    Text("Rozmieść w równych odstępach (co najmniej 3 części)").font(.caption).foregroundStyle(.secondary)
                    HStack {
                        Button("W poprzek") { store.distribute(across: true) }
                        Button("W głąb (od sceny)") { store.distribute(across: false) }
                    }
                    .controlSize(.small)
                    .disabled(units.count < 3)
                    SelectionMoveTools(store: store)
                    HStack {
                        Button { store.centerSelection() } label: { Label("Wyśrodkuj na osi", systemImage: "scope") }
                        Button { store.mirrorSelection() } label: { Label("Powiel symetrycznie", systemImage: "arrow.left.and.right.righttriangle.left.righttriangle.right") }
                    }
                    .controlSize(.small)
                    HStack {
                        Button { repeatSelection() } label: { Label("Powiel…", systemImage: "square.stack.3d.down.right") }
                        Button { store.duplicateSelection() } label: { Label("Powiel obok", systemImage: "plus.square.on.square") }
                    }
                    .controlSize(.small)
                    HStack {
                        if store.blocks != nil && store.canSaveBlocks {
                            Button { store.askSaveBlock() } label: { Label("Zapisz w bibliotece…", systemImage: "books.vertical") }
                        }
                        Button(role: .destructive) { store.askRemoval() } label: { Label("Usuń", systemImage: "trash") }
                    }
                }
                spanTools
                // Światło zaznaczonych urządzeń (u413) — wszystkim naraz.
                FixtureLightFields(store: store, ids: store.selection)
            }
        }
    }

    /// Wspólny obraz na zaznaczone ekrany (u461, jak w CRM): co najmniej dwa ekrany (LED, telewizory, ścianki) — grafika albo
    /// wideo jako jeden obraz na wszystkie, wymiary całości.
    @ViewBuilder private var spanTools: some View {
        let screens = store.spanTargets
        if screens.count >= 2 {
            let key = SceneGraphics.span(screens[0])
            let image = SceneGraphics.path(screens[0])
            let shared = key != nil && screens.allSatisfy { SceneGraphics.span($0) == key && SceneGraphics.path($0) == image }
            let span: SceneGraphics.Span? = shared
                ? SceneGraphics.spans(store.items, entry: { item in item.equipmentId.flatMap { store.catalog[$0]?.catalog } })[screens[0].id] : nil
            VStack(alignment: .leading, spacing: 6) {
                Text("Jeden obraz na \(screens.count) \(SceneGraphics.screensWord(screens.count))").font(.caption).foregroundStyle(.secondary)
                if let span {
                    Text("Cały obraz \(Self.metres(span.width)) × \(Self.metres(span.height)) m — na każdym ekranie jego część, od lewej do prawej patrząc na ekrany.")
                        .font(.caption2).foregroundStyle(.secondary)
                }
                if store.canEdit {
                    HStack {
                        Button { store.chooseSpan(video: false) } label: { Label("Grafika…", systemImage: "photo") }
                        if screens.allSatisfy({ SceneGraphics.videoKinds.contains($0.kind) }) {
                            Button { store.chooseSpan(video: true) } label: { Label("Wideo…", systemImage: "film") }
                        }
                        if screens.contains(where: { SceneGraphics.path($0) != nil }) {
                            Button { store.removeSpan() } label: { Label("Usuń", systemImage: "trash") }
                        }
                    }
                    .controlSize(.small)
                }
            }
            .padding(8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
        }
    }

    private static func metres(_ v: Double) -> String {
        String(format: "%g", (v * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",")
    }
}

/// Przesuń i obróć całość (u554, jak `SelectionMove` w CRM): zaznaczenie (np. grupa kratownic) o podaną wartość — w lewo, w prawo,
/// w górę i w dół rzutu (jak strzałki), wyżej / niżej (bez stołów, sceny, krzeseł — mają stałą wysokość) i obrót o podany kąt
/// wokół środka zaznaczenia; układ elementów zostaje.
private struct SelectionMoveTools: View {
    @ObservedObject var store: VisualizationsStore
    @State private var step = 0.5
    @State private var angle = 15.0

    var body: some View {
        let liftable = store.liftableCount > 0
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text("Przesuń całość o").font(.caption).foregroundStyle(.secondary)
                NumberField(title: "Krok [m]", value: $step, step: 0.05, range: 0...100, digits: 0...3).frame(width: 80)
                Text("m").font(.caption).foregroundStyle(.secondary)
            }
            HStack(alignment: .top, spacing: 12) {
                Grid(horizontalSpacing: 4, verticalSpacing: 4) {
                    GridRow {
                        Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                        arrow("Do góry rzutu (↑)", "arrow.up") { move(0, 1, 0) }
                        Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                    }
                    GridRow {
                        arrow("W lewo (←)", "arrow.left") { move(-1, 0, 0) }
                        arrow("Do dołu rzutu (↓)", "arrow.down") { move(0, -1, 0) }
                        arrow("W prawo (→)", "arrow.right") { move(1, 0, 0) }
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    Button { move(0, 0, 1) } label: { Label("Wyżej", systemImage: "arrow.up.to.line") }
                        .help("PageUp")
                    Button { move(0, 0, -1) } label: { Label("Niżej", systemImage: "arrow.down.to.line") }
                        .help("PageDown")
                }
                .disabled(step <= 0 || !liftable)
            }
            .controlSize(.small)
            HStack(spacing: 6) {
                Text("Obróć wokół środka o").font(.caption).foregroundStyle(.secondary)
                NumberField(title: "Obrót [°]", value: $angle, step: 1, range: 0...360, digits: 0...1).frame(width: 72)
                Text("°").font(.caption).foregroundStyle(.secondary)
            }
            HStack(spacing: 4) {
                Button { store.rotateSelection(by: angle) } label: { Image(systemName: "arrow.counterclockwise") }
                    .help("Przeciwnie do wskazówek zegara (R)")
                    .accessibilityLabel("Obróć przeciwnie do wskazówek zegara")
                Button { store.rotateSelection(by: -angle) } label: { Image(systemName: "arrow.clockwise") }
                    .help("Zgodnie ze wskazówkami zegara (Shift+R)")
                    .accessibilityLabel("Obróć zgodnie ze wskazówkami zegara")
            }
            .controlSize(.small)
            .disabled(angle <= 0)
            if let placement = store.selectionPlacement {
                Text("Środek X \(Self.metres(placement.x)) · Y \(Self.metres(placement.y)) m" + (placement.z.map { " · najniżej \(Self.metres($0)) m" } ?? ""))
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    private func arrow(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: symbol).frame(width: 18) }
            .help(title)
            .accessibilityLabel(title)
            .disabled(step <= 0)
    }

    private func move(_ dx: Double, _ dy: Double, _ dz: Double) {
        store.moveSelection(dx: dx * step, dy: dy * step, dz: dz * step)
    }

    private static func metres(_ v: Double) -> String {
        String(format: "%g", (v * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",")
    }
}

/// Elementy zaznaczonej grupy jeden pod drugim (u461, jak `GroupItemPanels` w CRM): nagłówek (rozwiń / zwiń), pod nim panel
/// elementu — ustawienia bez rozgrupowania (np. subwoofer, sztyca i LINA na uchwycie). Do czterech elementów — rozwinięte.
struct VisualizationGroupItemsPanel: View {
    @ObservedObject var store: VisualizationsStore
    let ceiling: Double?
    let changeEquipment: (SceneItem) -> Void
    @State private var open: [String: Bool] = [:]

    var body: some View {
        let chosen = store.items.filter { store.selection.contains($0.id) }
        let auto = chosen.count <= 4
        VStack(alignment: .leading, spacing: 8) {
            ForEach(chosen) { item in
                DisclosureGroup(isExpanded: Binding(get: { open[item.id] ?? auto }, set: { open[item.id] = $0 })) {
                    VisualizationItemPanel(store: store, item: item, ceiling: ceiling, inGroup: true) { changeEquipment(item) }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: item.kind.symbol).foregroundStyle(item.kind.color)
                        Text(item.name).lineLimit(1)
                        Spacer()
                        Text(item.kind.label).font(.caption).foregroundStyle(.secondary)
                        if item.isLocked { Image(systemName: "lock.fill").font(.caption).foregroundStyle(.secondary) }
                    }
                }
            }
        }
    }
}

/// Opisy przycisków w wierszu grupy (dymek „co to”; te same teksty w CRM — `GROUP_HINTS`).
private enum GroupHint {
    static let select = "Zaznacza wszystkie elementy tej grupy na widoku — potem przesuniesz, wyrównasz albo obrócisz je razem."
    static let repeatCopies = "Kilka kopii grupy obok siebie (np. kolejne stoły bufetowe) — liczba, kierunek patrząc ze sceny i odstęp."
    static let library = "Zapisuje grupę w bazie — w innych wizualizacjach wstawisz ją z palety („Zapisane grupy”)."
    static let dissolve = "Usuwa grupę, elementy zostają na miejscu (grupy w niej idą piętro wyżej)."
}

/// Rysowanie obszarów sali (tryb „Sala”, jak `RoomDrawTools` w CRM): działanie (Dodaj / Odejmij / Część wspólna / Podłoga) i rodzaj;
/// przeciąganie po podłodze rysuje obszar.
struct VisualizationRoomDrawTools: View {
    @ObservedObject var store: VisualizationsStore

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Rysuj obszar").font(.callout.weight(.medium))
            Picker("Działanie", selection: $store.drawOp) {
                ForEach(SceneRoomShape.Op.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented).labelsHidden()
            .infoPopover("Dodaj / Odejmij / Część wspólna / Podłoga", SceneRoomShape.Op.allCases.map { $0.label + " — " + $0.hint }.joined(separator: " "))
            HStack(spacing: 6) {
                tool(.rect, "Prostokąt", "rectangle")
                tool(.ellipse, "Owal", "oval")
            }
            Text(store.drawKind == nil
                 ? "Wybierz prostokąt albo owal i przeciągnij po podłodze. Bez narzędzia przeciąganie obraca widok."
                 : "Przeciągnij po podłodze — ⇧ kwadrat / koło, ⌥ od środka. Esc — koniec rysowania.")
                .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Divider()
        }
        .controlSize(.small)
        .disabled(!store.canEdit)
    }

    private func tool(_ kind: SceneRoomShape.Kind, _ title: String, _ symbol: String) -> some View {
        Toggle(isOn: Binding(get: { store.drawKind == kind }, set: { store.drawKind = $0 ? kind : nil })) {
            Label(title, systemImage: symbol).frame(maxWidth: .infinity)
        }
        .toggleStyle(.button)
        .infoPopover(title, "Przeciągnij po podłodze. ⇧ — kwadrat / koło, ⌥ — od środka. Esc albo ponowne kliknięcie — koniec rysowania.")
    }
}

/// Obszary sali (tryb „Sala”, jak `RoomShapesCard` w CRM): lista z działaniem, rodzajem, wymiarami, obrotem, położeniem,
/// wyrównaniem do sali i usunięciem; przyciski dodają obszar bez rysowania.
struct VisualizationRoomShapesPanel: View {
    @ObservedObject var store: VisualizationsStore
    /// Obszary na rzucie obiektu (ściany z rzutu zostają).
    let onPlan: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Obszary sali (\(store.shapes.count))").font(.callout.weight(.medium))
            Text(summary).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if store.canEdit {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 4) {
                    ForEach(SceneRoomShape.Op.allCases) { op in
                        addButton(op, .rect)
                        addButton(op, .ellipse)
                    }
                }
                .controlSize(.small)
            }
            ForEach(Array(store.shapes.enumerated()), id: \.element.id) { index, shape in
                shapeRow(index, shape)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    private var summary: String {
        var text = "Obszary działają po kolei, jak warstwy: sala" + (onPlan ? " z rzutu" : "") + ", potem 1., 2., … — dodany dochodzi, odjęty wycina, "
            + "część wspólna przycina wszystko przed nią (owal dodany po części wspólnej wychodzi poza nią, ze ścianami po łuku). "
            + "Strzałki zmieniają kolejność. Na widoku: środek obszaru — przesuń (⌥ + kliknięcie — usuń), biały narożnik — rozmiar "
            + "(⇧ — kwadrat albo koło). Złote narożniki sali: ściany przyciągają się do kątów co 15° (0°, 30°, 45°, 90°…), ⇧ — tylko co 45°, "
            + "⌥ — bez przyciągania. Podłoga — strefa z własną nawierzchnią (np. dywan w części sali, parkiet przy scenie); sala i ściany bez zmian."
        if onPlan { text += " Na rzucie obiektu ściany z rzutu zostają, dochodzą ściany z krawędzi obszarów." }
        return text
    }

    private func addButton(_ op: SceneRoomShape.Op, _ kind: SceneRoomShape.Kind) -> some View {
        let symbol: String
        switch op {
        case .add: symbol = "plus.square"
        case .cut: symbol = "minus.square"
        case .intersect: symbol = "square.dashed"
        case .floor: symbol = "square.stack.3d.down.forward"
        }
        let title = kind == .rect ? "Prostokąt" : "Owal"
        return Button { store.addRoomShape(op, kind) } label: {
            Label(title, systemImage: symbol).frame(maxWidth: .infinity, alignment: .leading)
        }
        .infoPopover(op.label + ": " + SceneRoomShape.kindLabel(kind), op.hint + " Bez rysowania — obszar od razu na widoku.")
    }

    private func shapeRow(_ index: Int, _ shape: SceneRoomShape) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text("\(index + 1). \(shape.title)").font(.caption.weight(.medium))
                    .foregroundStyle(Color(nsColor: shape.op.color))
                Spacer()
                if store.canEdit {
                    Button { store.moveRoomShape(shape.id, by: -1) } label: { Image(systemName: "chevron.up") }
                        .buttonStyle(.borderless)
                        .disabled(index == 0)
                        .infoPopover("Wcześniej", "Obszar o jedno miejsce wcześniej — działa przed następnymi (np. owal po części wspólnej wychodzi poza nią).")
                    Button { store.moveRoomShape(shape.id, by: 1) } label: { Image(systemName: "chevron.down") }
                        .buttonStyle(.borderless)
                        .disabled(index == store.shapes.count - 1)
                        .infoPopover("Później", "Obszar o jedno miejsce później — działa po poprzednich.")
                    Button(role: .destructive) { store.removeRoomShape(shape.id) } label: { Image(systemName: "trash") }
                        .buttonStyle(.borderless)
                        .infoPopover("Usuń obszar", "Sala bez tego obszaru (⌘Z cofa).")
                }
            }
            if store.canEdit {
                Picker("Działanie", selection: Binding(get: { shape.op }, set: { op in
                    store.updateRoomShape(shape.id) { s in
                        s.op = op
                        if op == .floor, s.floor == nil { s.floor = SceneRoomShape.floorDefault }
                    }
                })) {
                    ForEach(SceneRoomShape.Op.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented).labelsHidden()
                HStack(spacing: 6) {
                    Picker("Rodzaj", selection: Binding(get: { shape.kind }, set: { kind in store.updateRoomShape(shape.id) { $0.kind = kind } })) {
                        Text("prostokąt").tag(SceneRoomShape.Kind.rect)
                        Text("owal").tag(SceneRoomShape.Kind.ellipse)
                    }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                    Spacer()
                    ForEach(SceneRoomShapes.Align.allCases) { mode in
                        Button { store.alignRoomShape(shape.id, mode) } label: { Image(systemName: mode.symbol) }
                            .buttonStyle(.borderless)
                            .infoPopover(mode.label, "Krawędź albo środek obszaru do krawędzi albo środka sali (jak na widoku „Z góry”).")
                    }
                }
            }
            HStack(spacing: 4) {
                field("Długość [m]", shape.length) { v in store.updateRoomShape(shape.id) { $0.length = v } }
                field("Szerokość [m]", shape.width) { v in store.updateRoomShape(shape.id) { $0.width = v } }
                field("Obrót [°]", shape.rotation) { v in store.updateRoomShape(shape.id) { $0.rotation = v } }
                field("X [m]", shape.x) { v in store.updateRoomShape(shape.id) { $0.x = v } }
                field("Y [m]", shape.y) { v in store.updateRoomShape(shape.id) { $0.y = v } }
            }
            if shape.op == .floor {
                // Nawierzchnia strefy podłogi (u411) — jak podłoga sali.
                let zone = shape.floor ?? SceneRoomShape.floorDefault
                FloorSurfacePicker(
                    title: "Nawierzchnia strefy", none: "Wykładzina / dywan (domyślnie)", value: shape.floor, canEdit: store.canEdit,
                    sampleImage: zone.sample.flatMap { store.graphicImages[$0.image] },
                    hint: "Nawierzchnia strefy w widoku, w linku i w plikach: wzór albo próbka ze zdjęcia, w kierunku osi rzutu jak podłoga sali.",
                    set: { next in store.updateRoomShape(shape.id) { $0.floor = next ?? SceneRoomShape.floorDefault } },
                    upload: { await store.uploadFloorSample($0) })
            }
        }
        .controlSize(.small)
        .padding(6)
        .background(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.secondary.opacity(0.2)))
    }

    private func field(_ title: String, _ value: Double, _ commit: @escaping (Double) -> Void) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            let binding = Binding(get: { value }, set: { (v: Double) in if v.isFinite, v != value { commit(v) } })
            NumberField(title: title, value: binding, step: visualizationStep(title), digits: 0...2, disabled: !store.canEdit)
        }
    }
}

/// Sekcja „Grupy”: drzewo grup sceny (grupy w grupach z wcięciem), nazwa, zaznaczenie, powielanie, rozgrupowanie.
struct VisualizationGroupsPanel: View {
    @ObservedObject var store: VisualizationsStore
    let repeatSelection: () -> Void

    var body: some View {
        let rows = SceneGroups.tree(store.items, store.groupNames)
        let active = SceneGroups.selectedGroup(store.items, store.selection)
        return LocationPanel(title: "Grupy", symbol: "rectangle.3.group") {
            VStack(alignment: .leading, spacing: 4) {
                if rows.isEmpty {
                    Text("Zaznacz kilka elementów (⌘ + kliknięcie) i ⌘G — np. stół bufetowy z dekoracjami. Grupa przesuwa się, wyrównuje i powiela w całości; grupy można łączyć w większe grupy.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                ForEach(rows) { row in
                    HStack(spacing: 4) {
                        VisualizationGroupName(name: row.name, editable: store.canEdit) { store.renameGroup(row.id, $0) }
                        Text("\(row.count) el.").font(.caption).foregroundStyle(.secondary)
                        Button { store.selectGroup(row.id) } label: { Image(systemName: "cursorarrow.click") }
                            .infoPopover("Zaznacz grupę", GroupHint.select)
                        if store.canEdit {
                            Button {
                                store.selectGroup(row.id)
                                repeatSelection()
                            } label: { Image(systemName: "square.stack.3d.down.right") }
                            .infoPopover("Powiel…", GroupHint.repeatCopies)
                            if store.blocks != nil && store.canSaveBlocks {
                                Button {
                                    store.selectGroup(row.id)
                                    store.blockSheet = .save(row.name)
                                } label: { Image(systemName: "books.vertical") }
                                .infoPopover("Zapisz w bibliotece…", GroupHint.library)
                            }
                            Button { store.dissolve(row.id) } label: { Image(systemName: "rectangle.split.3x1") }
                                .infoPopover("Rozgrupuj", GroupHint.dissolve)
                        }
                    }
                    .buttonStyle(.borderless)
                    .padding(.leading, CGFloat(row.depth) * 14)
                    .padding(.vertical, 2)
                    .background(RoundedRectangle(cornerRadius: 6).fill(row.id == active ? Color.accentColor.opacity(0.15) : Color.clear))
                }
            }
        }
    }
}

/// Nazwa grupy: zapis po Enter albo wyjściu z pola.
private struct VisualizationGroupName: View {
    let name: String
    let editable: Bool
    let commit: (String) -> Void
    @State private var draft = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField("Nazwa grupy", text: $draft)
            .textFieldStyle(.plain)
            .focused($focused)
            .disabled(!editable)
            .onAppear { draft = name }
            .onChange(of: name) { _, new in if !focused { draft = new } }
            .onChange(of: focused) { _, now in if !now { finish() } }
            .onSubmit { finish() }
    }

    private func finish() {
        let clean = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty || clean == name { draft = name } else { commit(clean) }
    }
}

/// Nazwa grupy w bibliotece (zapis zaznaczenia albo zmiana nazwy).
struct VisualizationBlockNameSheet: View {
    let title: String
    let initial: String
    let confirm: String
    let note: String
    let done: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    private var clean: String { String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(SceneGroups.blockNameLimit)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.title3.weight(.light))
            TextField("Nazwa", text: $name).textFieldStyle(.roundedBorder)
                .onSubmit { finish() }
            Text(note).font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button(confirm) { finish() }
                    .buttonStyle(.borderedProminent)
                    .disabled(clean.isEmpty)
            }
        }
        .padding(20)
        .frame(width: 440)
        .onAppear { name = initial }
    }

    private func finish() {
        guard !clean.isEmpty else { return }
        let value = clean
        dismiss()
        done(value)
    }
}

/// „Powiel…”: kilka kopii zaznaczenia obok siebie — kierunek względem sceny i odstęp między obrysami (z krzesłami).
struct VisualizationRepeatSheet: View {
    let passage: Double
    let title: String
    let apply: (Int, SceneGroups.Direction, Double) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var copies = 1
    @State private var direction = SceneGroups.Direction.right
    @State private var gap: Double

    init(passage: Double, title: String, apply: @escaping (Int, SceneGroups.Direction, Double) -> Void) {
        self.passage = passage
        self.title = title
        self.apply = apply
        _gap = State(initialValue: passage)
    }

    private var note: String {
        let value = String(format: "%g", passage).replacingOccurrences(of: ".", with: ",")
        return "Kopie stają jedna za drugą: obrys zaznaczenia (z krzesłami) i odstęp — np. przejście \(value) m. Grupa kopiuje się jako nowa grupa („Bufet 2”, „Bufet 3”…), element z grupy zostaje w tej samej grupie."
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Powiel").font(.title3.weight(.light))
            Text("Zaznaczenie: " + title).font(.callout)
            Form {
                Stepper("Liczba kopii: \(copies)", value: $copies, in: 1...50)
                Picker("Kierunek", selection: $direction) {
                    ForEach(SceneGroups.Direction.allCases) { Text($0.label).tag($0) }
                }
                NumberStepperRow(title: "Odstęp między obrysami [m]", value: $gap, step: 0.05, range: 0...20)
            }
            Text(note).font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button("Powiel") {
                    apply(copies, direction, min(20, max(0, (gap * 100).rounded() / 100)))
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}

// MARK: Arkusze

enum VisualizationLinkMode: String, Identifiable { case offer, event, send; var id: String { rawValue } }

struct VisualizationCatalogSheet: View {
    @ObservedObject var store: VisualizationsStore
    let kind: SceneKind
    /// Początkowe szukanie (u452: kula lustrzana — „kula disco”, u454: słupki z kordonem — „kordon”, u460: telewizor — „telewizor”).
    var initialQuery = ""
    /// Rodzaj z kartą z wyszukiwania (u452) — także bez karty z magazynu.
    var plain: (() -> Void)? = nil
    let pick: (SceneCatalogItem) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var found: [SceneCatalogItem] = []

    /// Kula lustrzana (u452), słupki z kordonem (u454), telewizor (u460): karty z wyszukiwania w całym magazynie, tylko tego rodzaju.
    private func allowed(_ item: SceneCatalogItem) -> Bool {
        switch kind {
        case .mirror_ball: return SceneStructures.MirrorBall.isCard(item.catalog)
        case .stanchion: return SceneStructures.Stanchion.isCard(item.catalog)
        case .tv: return SceneStructures.Tv.isCard(item.catalog)
        // Meble i parawany (u471): karty mebli i parawanów z całego magazynu.
        case .furniture: return SceneFurniture.cardType(item.catalog) != nil
        // Atrakcje (u477): stoły do gry, koło ruletki, fotolustro, ścianka dmuchana.
        case .attraction: return SceneAttractions.cardType(item.catalog) != nil
        default: return kind == .prop || item.sceneKind == kind
        }
    }
    private var searching: Bool { kind == .prop || kind.pickerQuery != nil }

    private var rows: [SceneCatalogItem] {
        let q = query.lowercased()
        let local = store.fullCatalog.filter { item in
            allowed(item) && (q.isEmpty || "\(item.catalog.name) \(item.catalog.brand ?? "") \(item.catalog.model ?? "")".lowercased().contains(q))
        }
        return local + found.filter { f in (kind.pickerQuery == nil || allowed(f)) && !local.contains { $0.equipmentId == f.equipmentId } }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(kind.label) — sprzęt").font(.title3.weight(.light))
            TextField("Szukaj w magazynie…", text: $query).textFieldStyle(.roundedBorder)
            List(rows) { item in
                Button { pick(item); dismiss() } label: {
                    HStack {
                        Text(item.catalog.name)
                        if item.fallback == true { Text("bez wpisu „Wizualizacja”").font(.caption).foregroundStyle(.orange) }
                        Spacer()
                        Text("\(item.catalog.quantityOwned.map { "\($0)" } ?? "?") szt.").font(.caption).foregroundStyle(.secondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .frame(minHeight: 260)
            if rows.isEmpty {
                Text(searching ? "Wpisz co najmniej 2 litery nazwy sprzętu." : "Brak sprzętu tego rodzaju w katalogu wizualizatora — dodaj wpis „Wizualizacja” na karcie sprzętu.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            HStack {
                if let plain { Button("Bez karty z magazynu") { plain(); dismiss() } }
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
            }
        }
        .padding(20)
        .frame(width: 520, height: 460)
        .onAppear { if query.isEmpty { query = initialQuery } }
        .task(id: query) {
            guard searching else { return }
            try? await Task.sleep(nanoseconds: 300_000_000)
            // Telewizor (u460) i meble (u471): także karty bez wymiarów — przekątna z nazwy karty, wymiary typowe albo z karty producenta.
            found = await store.searchEquipment(query, all: kind == .tv || kind == .furniture || kind == .attraction)
        }
    }
}

struct VisualizationTablesSheet: View {
    /// Przejście sali — domyślne przejście między stołami (jak pierścienie „Przejścia”).
    let passage: Double
    let add: (VisualizationTableSpec) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var spec: VisualizationTableSpec

    init(passage: Double, add: @escaping (VisualizationTableSpec) -> Void) {
        self.passage = passage
        self.add = add
        var start = VisualizationTableSpec()
        start.gap = passage
        _spec = State(initialValue: start)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Rozstaw stoły").font(.title3.weight(.light))
            Picker("Kształt", selection: $spec.shape) {
                Text("Okrągłe").tag(VisualizationTableSpec.Shape.round)
                Text("Prostokątne").tag(VisualizationTableSpec.Shape.rect)
            }
            .pickerStyle(.segmented)
            Form {
                Stepper("Liczba stołów: \(spec.count)", value: $spec.count, in: 1...100)
                Stepper("W rzędzie: \(spec.perRow)", value: $spec.perRow, in: 1...20)
                if spec.shape == .round {
                    NumberStepperRow(title: "Średnica [m]", value: $spec.diameter, step: 0.1, range: 0.6...3, digits: 1...1)
                    Stepper("Miejsca przy stole: \(spec.seats)", value: $spec.seats, in: 0...16)
                } else {
                    NumberStepperRow(title: "Długość [m]", value: $spec.length, step: 0.1, range: 0.6...6, digits: 1...1)
                    NumberStepperRow(title: "Szerokość [m]", value: $spec.width, step: 0.1, range: 0.5...2, digits: 1...1)
                    Stepper("Miejsca z boku: \(spec.seatsPerSide)", value: $spec.seatsPerSide, in: 0...12)
                    Stepper("Strony z krzesłami: \(spec.sides)", value: $spec.sides, in: 0...2)
                }
                NumberStepperRow(title: "Przejście między stołami [m]", value: $spec.gap, step: 0.05, range: SceneClearance.range.lowerBound...5)
            }
            Text(passageNote)
                .font(.caption).foregroundStyle(.secondary)
            Text("Stoły pojawią się w środku widoku — potem przesuniesz je pojedynczo. Krzesła w rzędach (konferencja, teatr) — „Krzesła w rzędach” w palecie.")
                .font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button("Dodaj stoły") {
                    var clean = spec
                    clean.diameter = min(3, max(0.6, spec.diameter))
                    clean.length = min(6, max(0.6, spec.length))
                    clean.width = min(2, max(0.5, spec.width))
                    clean.gap = min(5, max(SceneClearance.range.lowerBound, spec.gap))
                    add(clean)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 440)
    }

    /// Przejście za oparciami krzeseł — to samo, co pierścienie „Przejścia”; inne niż w sali zostaje przejściem tych stołów.
    private var passageNote: String {
        let room = String(format: "%g", passage).replacingOccurrences(of: ".", with: ",")
        return "Przejście za oparciami krzeseł — jak pierścienie „Przejścia” (w sali \(room) m). Inne niż w sali zostaje własnym przejściem tych stołów."
    }
}

struct VisualizationLinkSheet: View {
    @ObservedObject var store: VisualizationsStore
    let mode: VisualizationLinkMode
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var links = VisualizationLinks(offers: [], events: [])

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(mode == .offer ? "Przypnij do oferty" : mode == .event ? "Przypnij do eventu" : "Wyślij do magazynu — wybierz event").font(.title3.weight(.light))
            TextField(mode == .offer ? "Numer albo tytuł oferty…" : "Nazwa eventu…", text: $query).textFieldStyle(.roundedBorder)
            List {
                if mode == .offer {
                    ForEach(links.offers) { offer in
                        Button(offer.label) { Task { await store.link(offerID: .some(offer.id)) }; dismiss() }.buttonStyle(.plain)
                    }
                } else {
                    ForEach(links.events, id: \.id) { event in
                        Button(event.label) {
                            Task { if mode == .send { await store.send(eventID: event.id) } else { await store.link(eventID: .some(event.id)) } }
                            dismiss()
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(minHeight: 260)
            HStack { Spacer(); Button("Anuluj", role: .cancel) { dismiss() } }
        }
        .padding(20)
        .frame(width: 480, height: 420)
        .task(id: query) {
            try? await Task.sleep(nanoseconds: 250_000_000)
            links = await store.links(query)
        }
    }
}
