import SwiftUI

// Edytor wizualizacji na Macu (jak `VisualizationEditor` w CRM): paleta elementów, scena w 3D (`VisualizationCanvasView` —
// widoki 3D, Z góry, Przód, Bok), właściwości zaznaczonego elementu albo sala (rzut z częściami albo wymiary sali), oferta /
// event i sprzęt w scenie; pliki z wizualizatora (widoki, pobieranie, model 3D w Quick Look), „Wyślij do magazynu” i link
// dla klienta. Zapis automatyczny — `VisualizationsStore`.

struct VisualizationEditorView: View {
    @ObservedObject var store: VisualizationsStore
    @EnvironmentObject private var workspace: Workspace
    @StateObject private var scene = VisualizationSceneController()
    @State private var name = ""
    @State private var picker: (kind: SceneKind, replace: String?)?
    @State private var tablesOpen = false
    @State private var venueOpen = false
    @State private var linkMode: VisualizationLinkMode?
    @State private var quickLook: URL?

    private var detail: VisualizationDetail? { store.payload?.visualization }
    private var plan: VisualizationPlan? { store.payload?.plan }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            toolbar
            HStack(alignment: .top, spacing: 10) {
                VisualizationPaletteView(store: store, center: { scene.center }, pickOther: { picker = (.prop, nil) }, openTables: { tablesOpen = true })
                    .frame(width: 230)
                VisualizationCanvasView(store: store, controller: scene)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                ScrollView { inspector.padding(.bottom, 12) }.frame(width: 320)
            }
        }
        .padding(16)
        .onAppear { name = detail?.name ?? "" }
        .onChange(of: detail?.name) { _, new in name = new ?? "" }
        .sheet(isPresented: Binding(get: { picker != nil }, set: { if !$0 { picker = nil } })) {
            if let picker {
                VisualizationCatalogSheet(store: store, kind: picker.kind) { entry in
                    if let replace = picker.replace { store.replaceEquipment(replace, with: entry) }
                    else { store.add(picker.kind, entry: entry, at: scene.center) }
                    self.picker = nil
                }
            }
        }
        .sheet(isPresented: $tablesOpen) {
            VisualizationTablesSheet { spec in store.addTables(spec, at: scene.center) }
        }
        .sheet(isPresented: $venueOpen) {
            VisualizationCreateSheet(store: store, venue: VisualizationVenueChoice(planID: detail?.planId, parts: detail?.parts ?? [],
                                                                                   locationID: detail?.locationId, room: plan == nil ? store.room : nil),
                                     onVenue: { choice in
                                         venueOpen = false
                                         scene.shapeEdit = false
                                         Task { await store.changeVenue(choice) }
                                     }) { _ in venueOpen = false }
        }
        .sheet(item: $linkMode) { mode in
            VisualizationLinkSheet(store: store, mode: mode)
        }
        .quickLookPreview($quickLook)
    }

    // MARK: Pasek

    private var saveText: String {
        switch store.saveState {
        case .saved: return "Zapisano"
        case .dirty: return "Zmiany…"
        case .saving: return "Zapisywanie…"
        case .failed: return "Nie zapisano"
        case .conflict: return "Zmieniona gdzie indziej"
        }
    }

    private var toolbar: some View {
        HStack(spacing: 8) {
            Button { Task { await store.open(nil) } } label: { Label("Wizualizacje", systemImage: "chevron.left") }
            TextField("Nazwa", text: $name).textFieldStyle(.roundedBorder).frame(maxWidth: 320)
                .disabled(!store.canEdit)
                .onSubmit { Task { await store.rename(name) } }
            Text(saveText).font(.caption).foregroundStyle(store.saveState == .failed || store.saveState == .conflict ? Color.red : Color.secondary)
            if store.saveState == .conflict, let id = store.openedID {
                Button("Wczytaj ponownie") { Task { await store.loadDetail(id, keepItems: false) } }
            }
            Spacer()
            Button { store.undo() } label: { Image(systemName: "arrow.uturn.backward") }.disabled(!store.canEdit || !store.canUndo).help("Cofnij")
            Button { store.redo() } label: { Image(systemName: "arrow.uturn.forward") }.disabled(!store.canEdit || !store.canRedo).help("Ponów")
            Button { Task { await store.build() } } label: { Label("Przelicz", systemImage: "arrow.triangle.2.circlepath") }
                .buttonStyle(.borderedProminent).disabled(!store.canEdit || store.items.isEmpty)
            Button {
                if detail?.event != nil || detail?.offer != nil { Task { await store.send(eventID: nil) } } else { linkMode = .send }
            } label: { Label("Wyślij do magazynu", systemImage: "paperplane") }
                .disabled(!(detail?.upToDate ?? false))
                .help(detail?.upToDate == true ? "Pliki do folderu „Wizualizacja” w plikach eventu" : "Najpierw przelicz wizualizację")
        }
    }

    // MARK: Prawy panel

    @ViewBuilder private var inspector: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let id = store.selectedID, let item = store.items.first(where: { $0.id == id }) {
                VisualizationItemPanel(store: store, item: item, ceiling: ceiling) { picker = (item.kind, item.id) }
            } else {
                scenePanel
            }
            filesPanel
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
                Text("Sala bez rzutu obiektu" + (room.rooms.isEmpty ? (room.hasShape ? " — własny kształt" : " — wymiary szacunkowe") : " (\(room.rooms.joined(separator: ", ")))")
                     + (room.hasShape ? ": obrys \(format(room.length)) × \(format(room.width)) m, wysokość (Z)." : ": długość (X) × szerokość (Y) × wysokość (Z)."))
                    .font(.caption).foregroundStyle(.secondary)
                HStack(spacing: 6) {
                    ForEach(Array(SceneRoom.limits.indices).filter { !room.hasShape || $0 == 2 }, id: \.self) { index in
                        let limit = SceneRoom.limits[index]
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(limit.label) [m]").font(.caption2).foregroundStyle(.secondary)
                            TextField(limit.label, value: Binding(get: { room[keyPath: limit.key] }, set: { value in
                                var next = room
                                next[keyPath: limit.key] = value
                                store.setRoom(next)
                            }), format: .number.precision(.fractionLength(0...2)))
                            .textFieldStyle(.roundedBorder).labelsHidden().disabled(!store.canEdit)
                        }
                    }
                }
                if store.canEdit {
                    Text("Kształt sali — gotowy na start, potem narożniki i łuki:").font(.caption).foregroundStyle(.secondary)
                    HStack(spacing: 4) {
                        ForEach(["rect", "l", "niche", "arc"], id: \.self) { kind in
                            Button(kind == "rect" ? "Prostokąt" : kind == "l" ? "Litera L" : kind == "niche" ? "Z wnęką" : "Z łukiem") { store.applyRoomPreset(kind) }
                        }
                    }
                    .controlSize(.small)
                    Toggle(isOn: $scene.shapeEdit) { Label(scene.shapeEdit ? "Zakończ edycję kształtu" : "Edytuj narożniki na widoku", systemImage: "pencil.and.outline") }
                        .toggleStyle(.button)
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
            TextField("Łuk", value: Binding(get: { arcs[i] }, set: { value in
                var next = arcs
                next[i] = max(-length / 2, min(length / 2, value))
                store.setRoomShape(room.with(outline: pts, arcs: next), commit: true)
            }), format: .number.precision(.fractionLength(0...2)))
            .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 70).disabled(!store.canEdit)
        }
    }

    private func format(_ value: Double) -> String { String(format: "%g", (value * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") }

    private var scenePanel: some View {
        LocationPanel(title: "Sala", symbol: "map") {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text([detail?.locationName ?? "Bez lokalizacji", plan?.name].compactMap { $0 }.joined(separator: " · ")).font(.callout)
                    Spacer()
                    if store.canEdit {
                        Button { venueOpen = true } label: { Label("Zmień salę…", systemImage: "arrow.left.arrow.right") }.controlSize(.small)
                    }
                }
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
                Divider()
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
                    Label(detail?.upToDate == true ? "aktualne" : "przelicz ponownie — scena się zmieniła",
                          systemImage: detail?.upToDate == true ? "checkmark.circle" : "exclamationmark.triangle")
                        .font(.caption).foregroundStyle(detail?.upToDate == true ? Color.green : Color.orange)
                    let files = build.files ?? [:]
                    ForEach(VisualizationFiles.images, id: \.self) { key in
                        if let file = files[key], let address = file.url, let url = URL(string: address) {
                            AsyncImage(url: url) { phase in
                                if let image = phase.image { image.resizable().scaledToFit() } else { ProgressView().controlSize(.small).frame(height: 120) }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 6))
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
                    Text("„Przelicz” — wizualizator przygotuje widoki 3D, rzut, pliki dla Capture i MAPP 3D.").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var sharePanel: some View {
        LocationPanel(title: "Link dla klienta", symbol: "link") {
            VStack(alignment: .leading, spacing: 8) {
                Text("Widoki z ostatniego przeliczenia, rzut i model 3D (na iPhonie — w rozszerzonej rzeczywistości), bez logowania.")
                    .font(.caption).foregroundStyle(.secondary)
                if let link = detail?.shareUrl {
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
                        .disabled(detail?.build == nil)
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

// MARK: Właściwości elementu

struct VisualizationItemPanel: View {
    @ObservedObject var store: VisualizationsStore
    let item: SceneItem
    let ceiling: Double?
    let changeEquipment: () -> Void

    private var entry: SceneCatalogItem? { item.equipmentId.flatMap { store.catalog[$0] } }

    private func value(_ get: @escaping (SceneItem) -> Double, _ set: @escaping (inout SceneItem, Double) -> Void) -> Binding<Double> {
        Binding(get: { get(item) }, set: { v in store.update(item.id) { set(&$0, v) } })
    }

    var body: some View {
        LocationPanel(title: item.kind.label, symbol: item.kind.symbol) {
            VStack(alignment: .leading, spacing: 8) {
                TextField("Nazwa", text: Binding(get: { item.name }, set: { v in store.update(item.id) { $0.name = String(v.prefix(120)) } }))
                    .textFieldStyle(.roundedBorder).disabled(!store.canEdit)
                if item.kind.needsEquipment {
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
                        field("X [m]", value({ $0.x }, { $0.x = ($1 * 1000).rounded() / 1000 }))
                        field("Y [m]", value({ $0.y }, { $0.y = ($1 * 1000).rounded() / 1000 }))
                    }
                    GridRow {
                        field("Kierunek [°]", value({ $0.rotation }, { $0.rotation = SceneGeometry.normalize($1) }))
                        if !SceneKind.lockedHeight.contains(item.kind) {
                            field(item.kind == .truss ? "Wysokość (środek) [m]" : "Wysokość podstawy [m]", value({ $0.z }, { $0.z = min(50, max(-5, $1)) }))
                        }
                    }
                    if item.kind == .speaker {
                        GridRow { field("Pochylenie [°]", value({ $0.tilt }, { $0.tilt = min(90, max(-90, $1)) })) }
                    }
                    ForEach(item.kind.numberParams, id: \.key) { spec in
                        GridRow {
                            field(spec.label + (spec.unit.map { " [\($0)]" } ?? ""), value({ $0.number(spec.key, spec.min) }, { target, v in
                                target.params[spec.key] = .number(min(spec.max, max(spec.min, v)))
                            }))
                        }
                    }
                }
                if item.kind == .stage {
                    Toggle("Wysłona", isOn: Binding(get: { item.params["skirt"]?.bool ?? true }, set: { v in store.update(item.id) { $0.params["skirt"] = .flag(v) } }))
                        .disabled(!store.canEdit)
                }
                if item.kind == .fixture {
                    Picker("Mocowanie", selection: Binding(get: { item.params["mount"]?.string ?? "standing" }, set: { v in store.update(item.id) { $0.params["mount"] = .text(v) } })) {
                        Text("Wisząca").tag("hanging"); Text("Stojąca").tag("standing")
                    }
                    .disabled(!store.canEdit)
                }
                if item.kind == .speaker {
                    Picker("Ustawienie", selection: Binding(get: { item.params["stack"]?.string ?? "ground" }, set: { v in store.update(item.id) { $0.params["stack"] = .text(v) } })) {
                        Text("Na podłodze (stos)").tag("ground"); Text("Na statywie").tag("stand"); Text("Podwieszony").tag("flown")
                    }
                    .disabled(!store.canEdit)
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
                if item.kind == .buffet {
                    Picker("Bemary", selection: Binding(get: { item.params["dish_shape"]?.string ?? "rect" }, set: { v in store.update(item.id) { $0.params["dish_shape"] = .text(v) } })) {
                        Text("Prostokątne").tag("rect"); Text("Okrągłe").tag("round")
                    }
                    .disabled(!store.canEdit)
                }
                if item.kind == .seating {
                    Text("\(Int(item.number("rows", 8).rounded()) * Int(item.number("seats", 12).rounded())) miejsc. Blok stoi przodem do sceny; łuk — rzędy na okręgu wokół punktu przed blokiem.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                if item.kind.onWall {
                    Text("Przy przesuwaniu przyciąga się do najbliższej ściany (z Option — bez przyciągania).").font(.caption).foregroundStyle(.secondary)
                }
                let top = SceneGeometry.top(item, entry?.catalog)
                Text("Góra elementu: \(format(top)) m" + (ceiling.map { " · sufit \(format($0)) m" } ?? ""))
                    .font(.caption).foregroundStyle(ceiling.map { top > $0 - 0.1 } == true ? Color.red : Color.secondary)
                if store.canEdit {
                    HStack {
                        Button { store.duplicate(item.id) } label: { Label("Powiel", systemImage: "plus.square.on.square") }
                        Button(role: .destructive) { store.remove(item.id) } label: { Label("Usuń", systemImage: "trash") }
                    }
                }
            }
        }
    }

    private func field(_ title: String, _ binding: Binding<Double>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            TextField(title, value: binding, format: .number.precision(.fractionLength(0...3)))
                .textFieldStyle(.roundedBorder).labelsHidden().disabled(!store.canEdit)
        }
    }

    private func format(_ value: Double) -> String { String(format: "%g", (value * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") }
}

// MARK: Arkusze

enum VisualizationLinkMode: String, Identifiable { case offer, event, send; var id: String { rawValue } }

struct VisualizationCatalogSheet: View {
    @ObservedObject var store: VisualizationsStore
    let kind: SceneKind
    let pick: (SceneCatalogItem) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var found: [SceneCatalogItem] = []

    private var rows: [SceneCatalogItem] {
        let q = query.lowercased()
        let local = store.fullCatalog.filter { item in
            (kind == .prop || item.sceneKind == kind)
                && (q.isEmpty || "\(item.catalog.name) \(item.catalog.brand ?? "") \(item.catalog.model ?? "")".lowercased().contains(q))
        }
        return local + found.filter { f in !local.contains { $0.equipmentId == f.equipmentId } }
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
                Text(kind == .prop ? "Wpisz co najmniej 2 litery nazwy sprzętu." : "Brak sprzętu tego rodzaju w katalogu wizualizatora — dodaj wpis „Wizualizacja” na karcie sprzętu.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            HStack { Spacer(); Button("Anuluj", role: .cancel) { dismiss() } }
        }
        .padding(20)
        .frame(width: 520, height: 460)
        .task(id: query) {
            guard kind == .prop else { return }
            try? await Task.sleep(nanoseconds: 300_000_000)
            found = await store.searchEquipment(query)
        }
    }
}

struct VisualizationTablesSheet: View {
    let add: (VisualizationTableSpec) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var spec = VisualizationTableSpec()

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
                    TextField("Średnica [m]", value: $spec.diameter, format: .number.precision(.fractionLength(1)))
                    Stepper("Miejsca przy stole: \(spec.seats)", value: $spec.seats, in: 0...16)
                } else {
                    TextField("Długość [m]", value: $spec.length, format: .number.precision(.fractionLength(1)))
                    TextField("Szerokość [m]", value: $spec.width, format: .number.precision(.fractionLength(1)))
                    Stepper("Miejsca z boku: \(spec.seatsPerSide)", value: $spec.seatsPerSide, in: 0...12)
                    Stepper("Strony z krzesłami: \(spec.sides)", value: $spec.sides, in: 0...2)
                }
                TextField("Przejście między krzesłami [m]", value: $spec.gap, format: .number.precision(.fractionLength(1)))
            }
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
                    clean.gap = min(5, max(0.4, spec.gap))
                    add(clean)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 440)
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
