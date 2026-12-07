import SceneKit
import SwiftUI

// Kompozycje dekoracji na Macu (jak `DecorComposer` i `DecorLibrary` w CRM): konfigurator (podstawa i pióra z magazynu,
// warstwy, średnica parasola, wysokość od blatu, podgląd 3D na stole z krzesłami, sprzęt z magazynu i na ile stołów starczy),
// zakładka „Kompozycje” (biblioteka kompozycji i „Sprzęt do kompozycji” — kształty sprzętu z magazynu).

/// Sprzęt z magazynu w kompozycji (wiersz listy).
struct DecorBomLine: Identifiable {
    let id: String
    let name: String
    let count: Int
}

extension SceneDecor {
    static func bomLines(_ config: DecorConfig) -> [DecorBomLine] {
        bom(config).map { DecorBomLine(id: $0.equipmentId, name: $0.name, count: $0.count) }
    }
}

// MARK: Konfigurator

struct VisualizationComposerSheet: View {
    enum Mode { case library, item }
    let title: String
    let shapes: [DecorShape]
    let initial: DecorConfig?
    let initialName: String
    /// `library` — kompozycja w bibliotece (zawsze z nazwą), `item` — kompozycja w wizualizacji (opcjonalnie też w bibliotece).
    let mode: Mode
    let canSaveLibrary: Bool
    let save: (VisualizationComposerResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var config: DecorConfig?
    @State private var name: String
    @State private var toLibrary: Bool

    init(title: String, shapes: [DecorShape], initial: DecorConfig?, initialName: String, mode: Mode, canSaveLibrary: Bool,
         save: @escaping (VisualizationComposerResult) -> Void) {
        self.title = title
        self.shapes = shapes
        self.initial = initial
        self.initialName = initialName
        self.mode = mode
        self.canSaveLibrary = canSaveLibrary
        self.save = save
        let first = Self.bases(shapes).first
        _config = State(initialValue: initial ?? first.flatMap { SceneDecor.newConfig(base: $0, feathers: Self.feathers(shapes)) })
        _name = State(initialValue: initialName)
        _toLibrary = State(initialValue: mode == .library)
    }

    private static func bases(_ shapes: [DecorShape]) -> [DecorShape] { shapes.filter { $0.template.isBase && $0.height != nil } }
    private static func feathers(_ shapes: [DecorShape]) -> [DecorShape] { shapes.filter { $0.template == .feather && $0.length != nil } }
    private var bases: [DecorShape] { Self.bases(shapes) }
    private var feathers: [DecorShape] { Self.feathers(shapes) }
    private var cleanName: String { String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(SceneDecor.nameMax)) }
    private var owned: [String: Int] {
        var out: [String: Int] = [:]
        for shape in shapes { if let n = shape.owned { out[shape.equipmentId] = n } }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.title3.weight(.light))
            if let config {
                DecorPreviewView(config: config)
                    .frame(height: 280)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                Text(SceneDecor.dimensionsText(config)).font(.callout)
                form(config)
            } else {
                Text("W magazynie nie ma jeszcze sprzętu z kształtem do kompozycji. Kształty ustawia się w Wizualizacje → Kompozycje → „Sprzęt do kompozycji”.")
                    .foregroundStyle(.secondary)
            }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button(mode == .library ? "Zapisz w bibliotece" : "Zastosuj") { finish() }
                    .buttonStyle(.borderedProminent)
                    .disabled(config == nil || (toLibrary && cleanName.isEmpty))
            }
        }
        .padding(20)
        .frame(width: 620)
    }

    @ViewBuilder private func form(_ config: DecorConfig) -> some View {
        let mouth = SceneDecor.mouth(config.base)
        let featherTotal = SceneDecor.featherCount(config)
        let plumeTitle = "Pióra — " + (featherTotal == 0 ? "bez piór" : SceneDecor.feathersLabel(featherTotal))
        Form {
            Picker("Podstawa", selection: Binding(get: { config.base.equipmentId }, set: { chooseBase($0) })) {
                ForEach(bases) { base in
                    Text("\(base.name) — \(SceneDecor.centimetres(base.height ?? 0))").tag(base.equipmentId)
                }
                if !bases.contains(where: { $0.equipmentId == config.base.equipmentId }) {
                    Text(config.base.name).tag(config.base.equipmentId)
                }
            }
            Text("\(config.base.template.label) · Ø \(SceneDecor.centimetres(config.base.diameter))").font(.caption).foregroundStyle(.secondary)
            TextField(mode == .item ? "Nazwa w wizualizacji" : "Nazwa", text: $name, prompt: Text("Gatsby — białe pióra"))
            if mouth != nil {
                Section(plumeTitle) {
                    if feathers.isEmpty {
                        Text("Brak piór z kształtem „Pióro strusie” w magazynie.").font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(feathers) { feather in
                        HStack {
                            FeatherMark(color: feather.color ?? "#f6f3ec")
                            Text(feather.name).lineLimit(1)
                            Spacer()
                            TextField("", value: Binding(get: { featherCount(feather.equipmentId) }, set: { setFeatherCount(feather, $0) }), format: .number)
                                .frame(width: 50)
                                .multilineTextAlignment(.trailing)
                            Stepper("", value: Binding(get: { featherCount(feather.equipmentId) }, set: { setFeatherCount(feather, $0) }), in: 0...SceneDecor.limits.feathers)
                                .labelsHidden()
                        }
                    }
                    if let plume = config.plume {
                        Stepper("Warstwy: \(plume.layers)", value: Binding(get: { plume.layers }, set: { v in updatePlume { $0.layers = v } }), in: 1...SceneDecor.limits.layers)
                            .infoPopover("Warstwy", "Zewnętrzna warstwa ma najwięcej piór i opada najniżej, wewnętrzna stoi najbardziej pionowo.")
                        LabeledContent("Średnica parasola") {
                            HStack {
                                Slider(value: Binding(get: { plume.diameter }, set: { v in updatePlume { $0.diameter = (v * 100).rounded() / 100 } }), in: 0.6...1.6, step: 0.05)
                                Text(SceneDecor.centimetres(plume.diameter)).monospacedDigit().frame(width: 56, alignment: .trailing)
                            }
                        }
                        .infoPopover("Średnica parasola", "Średnica pióropusza z góry. Wygięcie piór dobiera się samo; nad formularzem — co faktycznie wychodzi z piór tej długości.")
                        if let mouth {
                            let low = max(SceneDecor.limits.plumeHeight.min, ((mouth.z + 0.05) * 20).rounded(.up) / 20)
                            let high = max(low + 0.05, min(SceneDecor.limits.plumeHeight.max, ((mouth.z + 0.7) * 20).rounded(.down) / 20))
                            LabeledContent("Wysokość od blatu") {
                                HStack {
                                    Slider(value: Binding(get: { min(high, max(low, plume.height)) }, set: { v in updatePlume { $0.height = (v * 100).rounded() / 100 } }),
                                           in: low...high, step: 0.05)
                                    Text(SceneDecor.centimetres(plume.height)).monospacedDigit().frame(width: 56, alignment: .trailing)
                                }
                            }
                            .infoPopover("Wysokość od blatu", "Wierzch pióropusza nad blatem stołu (razem z wazonem).")
                        }
                    }
                }
            } else {
                Text("Ta podstawa nie ma wylotu na pióra.").font(.caption).foregroundStyle(.secondary)
            }
            Section("Sprzęt z magazynu na jedną kompozycję") {
                ForEach(SceneDecor.bomLines(config)) { line in
                    HStack {
                        Text("\(line.count) × \(line.name)")
                        Spacer()
                        if let have = owned[line.id] { Text("w magazynie \(have)").foregroundStyle(.secondary) }
                    }
                    .font(.callout)
                }
                if let tables = tablesLeft(config) {
                    Text("Starczy na " + SceneDecor.tablesLabel(tables) + ".").font(.caption).foregroundStyle(Color.accentColor)
                }
                if let plume = SceneDecor.info(config).plume {
                    Text("Pióra w warstwach (od zewnętrznej): \(plume.counts.map { String($0) }.joined(separator: " + ")).").font(.caption).foregroundStyle(.secondary)
                }
            }
            if mode == .item && canSaveLibrary {
                Toggle("Zapisz też w bibliotece kompozycji (pod tą nazwą)", isOn: $toLibrary)
            }
        }
        .formStyle(.grouped)
        .frame(maxHeight: 360)
    }

    private func tablesLeft(_ config: DecorConfig) -> Int? {
        let counts = SceneDecor.bomLines(config).compactMap { line in owned[line.id].map { $0 / line.count } }
        return counts.isEmpty ? nil : counts.min()
    }

    private func chooseBase(_ equipmentID: String) {
        guard let base = bases.first(where: { $0.equipmentId == equipmentID }), var next = SceneDecor.newConfig(base: base, feathers: feathers) else { return }
        // Pióra zostają, jeśli nowa podstawa ma wylot; wysokość parasola przesuwa się o różnicę wysokości wylotów.
        if let current = config, var plume = current.plume, next.plume != nil {
            let before = SceneDecor.mouth(current.base)?.z ?? 0
            let after = SceneDecor.mouth(next.base)?.z ?? 0
            plume.height = min(SceneDecor.limits.plumeHeight.max, max(SceneDecor.limits.plumeHeight.min, ((plume.height + after - before) * 100).rounded() / 100))
            next.plume = plume
        }
        if cleanName.isEmpty || name == config?.base.name { name = base.name }
        config = next
    }

    private func featherCount(_ id: String) -> Int { config?.plume?.items.first { $0.equipmentId == id }?.count ?? 0 }

    private func setFeatherCount(_ shape: DecorShape, _ value: Int) {
        guard var current = config, let mouth = SceneDecor.mouth(current.base), let length = shape.length else { return }
        let n = max(0, min(SceneDecor.limits.feathers, value))
        var plume = current.plume ?? DecorPlume(items: [], layers: 3, diameter: 1.1, height: ((mouth.z + 0.32) * 20).rounded() / 20)
        var items = plume.items.filter { $0.equipmentId != shape.equipmentId }
        if n > 0 {
            items.append(DecorFeather(equipmentId: shape.equipmentId, name: shape.name, length: length, color: shape.color ?? "#f6f3ec", count: n))
        }
        let order = feathers.map(\.equipmentId)
        items.sort { (order.firstIndex(of: $0.equipmentId) ?? 0) < (order.firstIndex(of: $1.equipmentId) ?? 0) }
        guard items.reduce(0, { $0 + $1.count }) <= SceneDecor.limits.feathers else { return }
        plume.items = items
        current.plume = items.isEmpty ? nil : plume
        config = current
    }

    private func updatePlume(_ change: (inout DecorPlume) -> Void) {
        guard var current = config, var plume = current.plume else { return }
        change(&plume)
        current.plume = plume
        config = current
    }

    private func finish() {
        guard let config, !(toLibrary && cleanName.isEmpty) else { return }
        let result = VisualizationComposerResult(config: config, name: cleanName.isEmpty ? config.base.name : cleanName, toLibrary: toLibrary)
        dismiss()
        save(result)
    }
}

/// Podgląd 3D kompozycji na okrągłym stole Ø 1,8 m z krzesłami (SceneKit; przeciąganie obraca, kółko przybliża).
struct DecorPreviewView: NSViewRepresentable {
    let config: DecorConfig

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> SCNView {
        let view = SCNView()
        view.scene = context.coordinator.scene
        view.pointOfView = context.coordinator.camera
        view.allowsCameraControl = true
        view.autoenablesDefaultLighting = true
        view.antialiasingMode = .multisampling4X
        view.backgroundColor = NSColor(srgbRed: 0.957, green: 0.953, blue: 0.933, alpha: 1)
        context.coordinator.show(config)
        return view
    }

    func updateNSView(_ view: SCNView, context: Context) {
        context.coordinator.show(config)
    }

    final class Coordinator {
        let scene = SCNScene()
        let camera = SCNNode()
        private let decorRoot = SCNNode()
        private var shown: DecorConfig?

        init() {
            let cloth = SCNMaterial()
            cloth.diffuse.contents = NSColor(srgbRed: 0.957, green: 0.945, blue: 0.918, alpha: 1)
            let chair = SCNMaterial()
            chair.diffuse.contents = NSColor(srgbRed: 0.24, green: 0.25, blue: 0.29, alpha: 1)
            let floor = SCNMaterial()
            floor.diffuse.contents = NSColor(srgbRed: 0.88, green: 0.87, blue: 0.84, alpha: 1)
            let ground = SCNNode(geometry: SCNBox(width: 6, height: 0.02, length: 6, chamferRadius: 0))
            ground.geometry?.materials = [floor]
            ground.position = SCNVector3(x: 0, y: -0.01, z: 0)
            scene.rootNode.addChildNode(ground)
            let table = SCNNode(geometry: SCNCylinder(radius: 0.9, height: CGFloat(SceneGeometry.tableHeight)))
            table.geometry?.materials = [cloth]
            table.position = SCNVector3(x: 0, y: CGFloat(SceneGeometry.tableHeight / 2), z: 0)
            scene.rootNode.addChildNode(table)
            let r = 0.9 + SceneGeometry.chairZone / 2
            for k in 0..<10 {
                let a = Double(k) / 10 * 2 * .pi
                let seat = SCNNode(geometry: SCNBox(width: 0.42, height: 0.45, length: 0.42, chamferRadius: 0.01))
                seat.geometry?.materials = [chair]
                seat.position = SCNVector3(x: CGFloat(cos(a) * r), y: 0.225, z: CGFloat(-sin(a) * r))
                seat.eulerAngles = SCNVector3(x: 0, y: CGFloat(a), z: 0)
                scene.rootNode.addChildNode(seat)
                let back = SCNNode(geometry: SCNBox(width: 0.05, height: 0.44, length: 0.42, chamferRadius: 0.01))
                back.geometry?.materials = [chair]
                back.position = SCNVector3(x: CGFloat(cos(a) * (r + 0.19)), y: 0.67, z: CGFloat(-sin(a) * (r + 0.19)))
                back.eulerAngles = SCNVector3(x: 0, y: CGFloat(a), z: 0)
                scene.rootNode.addChildNode(back)
            }
            decorRoot.position = SCNVector3(x: 0, y: CGFloat(SceneGeometry.tableHeight), z: 0)
            scene.rootNode.addChildNode(decorRoot)
            let lens = SCNCamera()
            lens.fieldOfView = 38
            lens.zNear = 0.05
            lens.zFar = 60
            camera.camera = lens
            camera.position = SCNVector3(x: 2.4, y: 1.9, z: 2.4)
            camera.look(at: SCNVector3(x: 0, y: 1.15, z: 0))
            scene.rootNode.addChildNode(camera)
        }

        func show(_ config: DecorConfig) {
            guard config != shown else { return }
            shown = config
            for node in decorRoot.childNodes { node.removeFromParentNode() }
            for part in SceneDecor.parts(config) {
                let geometry = SceneDecor.geometry(part)
                let m = SCNMaterial()
                m.diffuse.contents = NSColor(hex: part.color) ?? NSColor.white
                m.isDoubleSided = true
                m.lightingModel = .blinn
                switch part.material {
                case .gold, .chrome:
                    m.specular.contents = NSColor.white
                    m.shininess = 0.6
                case .flame:
                    m.emission.contents = NSColor(srgbRed: 1, green: 0.55, blue: 0.1, alpha: 1)
                default:
                    break
                }
                if part.material.opacity < 1 {
                    m.transparency = CGFloat(part.material.opacity)
                    m.writesToDepthBuffer = false
                }
                geometry.materials = [m]
                let node = SCNNode(geometry: geometry)
                if part.material.opacity < 1 { node.renderingOrder = 5 }
                decorRoot.addChildNode(node)
            }
        }
    }
}

// MARK: Zakładka „Kompozycje”

struct VisualizationDecorLibraryView: View {
    @ObservedObject var store: VisualizationsStore
    @State private var loaded = false
    @State private var editing: LibraryEdit?
    @State private var removing: DecorComposition?
    @State private var shapeEdit: ShapeEdit?
    @State private var searching = false
    /// Sprzęt wybrany w wyszukiwarce — arkusz kształtu otwiera się po zamknięciu wyszukiwarki (dwa arkusze naraz SwiftUI pomija).
    @State private var picked: ShapeEdit?
    @State private var removingShape: DecorShape?

    struct LibraryEdit: Identifiable {
        let id = UUID()
        let composition: DecorComposition?
    }

    struct ShapeEdit: Identifiable {
        let id = UUID()
        let equipmentID: String
        let name: String
        let shape: DecorShape?
    }

    var body: some View {
        Group {
            if let decor = store.decor {
                ScrollView { content(decor).padding(.bottom, 16) }
            } else if loaded {
                ContentUnavailableView("Kompozycje nie są jeszcze włączone", systemImage: "wand.and.stars",
                                       description: Text("Uruchom migrację 20261212230000."))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task {
            await store.loadDecor()
            loaded = true
        }
        .sheet(item: $editing) { edit in
            if let decor = store.decor {
                VisualizationComposerSheet(title: edit.composition.map { "Kompozycja „\($0.name)”" } ?? "Nowa kompozycja", shapes: decor.shapes,
                                           initial: edit.composition?.config, initialName: edit.composition?.name ?? "", mode: .library,
                                           canSaveLibrary: true) { result in
                    Task { await store.saveComposition(id: edit.composition?.id, name: result.name, config: result.config) }
                }
            }
        }
        .sheet(item: $shapeEdit) { edit in
            DecorShapeSheet(name: edit.name, shape: edit.shape) { template, size, diameter, color, note in
                Task { await store.saveDecorShape(equipmentID: edit.equipmentID, template: template, sizeCm: size, diameterCm: diameter, color: color, note: note) }
            }
        }
        .sheet(isPresented: $searching, onDismiss: {
            shapeEdit = picked
            picked = nil
        }) {
            VisualizationCatalogSheet(store: store, kind: .prop) { entry in
                picked = ShapeEdit(equipmentID: entry.equipmentId, name: entry.catalog.name,
                                   shape: store.decor?.shapes.first { $0.equipmentId == entry.equipmentId })
            }
        }
        .confirmationDialog("Usunąć kompozycję z biblioteki?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible, presenting: removing) { composition in
            Button("Usuń", role: .destructive) { Task { await store.deleteComposition(composition) } }
            Button("Anuluj", role: .cancel) {}
        } message: { composition in
            Text("„\(composition.name)” zniknie z biblioteki. Wizualizacje, w których ją postawiono, się nie zmienią.")
        }
        .confirmationDialog("Usunąć kształt sprzętu?", isPresented: Binding(get: { removingShape != nil }, set: { if !$0 { removingShape = nil } }),
                            titleVisibility: .visible, presenting: removingShape) { shape in
            Button("Usuń", role: .destructive) { Task { await store.deleteDecorShape(shape) } }
            Button("Anuluj", role: .cancel) {}
        } message: { shape in
            Text("„\(shape.name)” zniknie z konfiguratora. Zapisane kompozycje się nie zmienią.")
        }
    }

    private func owned(_ decor: VisualizationDecorData, _ id: String) -> Int? { decor.shapes.first { $0.equipmentId == id }?.owned }

    @ViewBuilder private func content(_ decor: VisualizationDecorData) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Wazony i świeczniki z piórami z magazynu — w edytorze wizualizacji stawia się je na stołach jednym kliknięciem.")
                    .font(.callout).foregroundStyle(.secondary)
                Spacer()
                if decor.canCreate {
                    Button { editing = LibraryEdit(composition: nil) } label: { Label("Nowa kompozycja", systemImage: "plus") }
                        .buttonStyle(.borderedProminent)
                }
            }
            if decor.compositions.isEmpty {
                ContentUnavailableView("Nie ma jeszcze kompozycji", systemImage: "wand.and.stars",
                                       description: Text(decor.canCreate ? "Ułóż pierwszą — „Nowa kompozycja”." : ""))
                    .frame(maxWidth: .infinity, minHeight: 180)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), spacing: 14)], alignment: .leading, spacing: 14) {
                    ForEach(decor.compositions) { composition in card(composition, decor) }
                }
            }
            shapesSection(decor)
        }
    }

    /// Kafelek kompozycji: szkic 3D (kliknięcie — konfigurator), nazwa, oko (opis i sprzęt w dymku), zmiana i usunięcie.
    private func card(_ composition: DecorComposition, _ decor: VisualizationDecorData) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            DecorSnapshotView(config: composition.config)
                .aspectRatio(4 / 3, contentMode: .fit)
                .contentShape(Rectangle())
                .onTapGesture { if composition.canEdit { editing = LibraryEdit(composition: composition) } }
            HStack(spacing: 6) {
                Text(composition.name).lineLimit(1).help(composition.name)
                Spacer(minLength: 4)
                Image(systemName: "eye")
                    .foregroundStyle(.secondary)
                    .hoverPopover(composition.name) { details(composition, decor) }
                if composition.canEdit {
                    Button { editing = LibraryEdit(composition: composition) } label: { Image(systemName: "pencil") }
                        .infoPopover("Zmień", "Konfigurator kompozycji. Wizualizacje, w których ją postawiono, mają własną kopię.")
                    Button(role: .destructive) { removing = composition } label: { Image(systemName: "trash") }
                        .infoPopover("Usuń", "Usuwa kompozycję z biblioteki (z pytaniem).")
                }
            }
            .buttonStyle(.borderless)
            .padding(8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.secondary.opacity(0.08)))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    /// Dymek pod okiem: opis, sprzęt z magazynu (ze stanem) i autor.
    private func details(_ composition: DecorComposition, _ decor: VisualizationDecorData) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(composition.name, systemImage: "wand.and.stars").font(.callout.weight(.semibold))
            Text(composition.summary).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            ForEach(SceneDecor.bomLines(composition.config)) { line in
                Text("\(line.count) × \(line.name)" + (owned(decor, line.id).map { " (w magazynie \($0))" } ?? "")).font(.caption)
            }
            if let author = composition.author, !author.isEmpty {
                Text(author).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func shapesSection(_ decor: VisualizationDecorData) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Sprzęt do kompozycji").font(.headline)
                    Text("Kształt bryły dla sprzętu z magazynu. Wysokość i długość pióra — z karty sprzętu, chyba że wpiszesz inną.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if decor.canManageShapes {
                    Button { searching = true } label: { Label("Dodaj sprzęt…", systemImage: "plus") }
                }
            }
            Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 6) {
                GridRow {
                    Text("Sprzęt"); Text("Kształt"); Text("Wysokość / długość"); Text("Największa średnica"); Text("W magazynie"); Text("")
                }
                .font(.caption).foregroundStyle(.secondary)
                ForEach(decor.shapes) { shape in
                    GridRow {
                        HStack(spacing: 6) {
                            if shape.template == .feather {
                                FeatherMark(color: shape.color ?? "#f6f3ec")
                            }
                            VStack(alignment: .leading, spacing: 1) {
                                Text(shape.name)
                                if let note = shape.note, !note.isEmpty { Text(note).font(.caption2).foregroundStyle(.secondary) }
                            }
                        }
                        Text(shape.template.label).foregroundStyle(.secondary)
                        Text((shape.template == .feather ? shape.length : shape.height).map { SceneDecor.centimetres($0) } ?? "—")
                        Text(shape.template == .feather ? "—" : shape.diameter.map { SceneDecor.centimetres($0) } ?? "—")
                        Text(shape.owned.map { "\($0)" } ?? "—")
                        HStack(spacing: 4) {
                            if decor.canManageShapes {
                                Button { shapeEdit = ShapeEdit(equipmentID: shape.equipmentId, name: shape.name, shape: shape) } label: { Image(systemName: "pencil") }
                                    .help("Zmień kształt sprzętu")
                                Button(role: .destructive) { removingShape = shape } label: { Image(systemName: "trash") }
                                    .help("Usuń kształt sprzętu (z pytaniem)")
                            }
                        }
                        .buttonStyle(.borderless)
                    }
                    .font(.callout)
                }
            }
            if decor.shapes.isEmpty {
                Text("Brak sprzętu z kształtem — „Dodaj sprzęt…”.").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.secondary.opacity(0.08)))
    }
}

/// Kształt sprzętu do kompozycji: szablon, własna wysokość albo długość pióra, największa średnica, kolor piór, notatka.
struct DecorShapeSheet: View {
    let name: String
    let shape: DecorShape?
    let save: (DecorTemplate, Double?, Double?, String?, String?) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var template = DecorTemplate.vase_spiral
    @State private var size = ""
    @State private var diameter = ""
    @State private var color = Color.white
    @State private var note = ""

    private var feather: Bool { template == .feather }

    /// Podpowiedź pola wysokości / długości: wymiar z karty sprzętu (gdy kształt nie ma własnego).
    private var sizePrompt: String {
        guard let shape, shape.ownSize == nil, let value = feather ? shape.length : shape.height else { return "z karty sprzętu" }
        return "z karty: " + Self.cmText(value) + " cm"
    }

    private static func number(_ text: String) -> Double? {
        let clean = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        return clean.isEmpty ? nil : Double(clean)
    }

    private static func cmText(_ metres: Double?) -> String {
        guard let metres else { return "" }
        let cm = (metres * 1000).rounded() / 10
        return String(format: "%g", cm).replacingOccurrences(of: ".", with: ",")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Kształt sprzętu").font(.title3.weight(.light))
            Text(name).font(.callout)
            Form {
                Picker("Kształt", selection: $template) {
                    ForEach(DecorTemplate.allCases) { Text($0.label).tag($0) }
                }
                Text(template.hint).font(.caption).foregroundStyle(.secondary)
                TextField(feather ? "Długość pióra [cm]" : "Wysokość [cm]", text: $size, prompt: Text(sizePrompt))
                if feather {
                    Picker("Kolor piór", selection: Binding(get: { color.hexString }, set: { hex in color = Color(nsColor: NSColor(hex: hex) ?? .white) })) {
                        ForEach(decorFeatherColors.indices, id: \.self) { i in Text(decorFeatherColors[i].label).tag(decorFeatherColors[i].value) }
                        if !decorFeatherColors.contains(where: { $0.value == color.hexString }) { Text("Własny").tag(color.hexString) }
                    }
                    ColorPicker("Własny kolor", selection: $color, supportsOpacity: false)
                } else {
                    TextField("Największa średnica [cm]", text: $diameter, prompt: Text("z proporcji kształtu"))
                    Text("Czasza albo wylot wazonu, podstawa świecznika — od niej zależy, ile miejsca zajmuje na stole.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                TextField("Notatka", text: $note)
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button("Zapisz") {
                    let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
                    save(template, Self.number(size), feather ? nil : Self.number(diameter), feather ? color.hexString : nil, trimmed.isEmpty ? nil : String(trimmed.prefix(300)))
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 520)
        .onAppear {
            template = shape?.template ?? .vase_spiral
            size = Self.cmText(shape?.ownSize)
            diameter = Self.cmText(shape?.diameter)
            color = Color(nsColor: NSColor(hex: shape?.color ?? "#f6f3ec") ?? .white)
            note = shape?.note ?? ""
        }
    }
}

private extension Color {
    /// Zapis `#rrggbb` (sRGB) — jak `NSColor.hexString`.
    var hexString: String { NSColor(self).hexString }
}

// MARK: Szkice, pióro, dymek po najechaniu (u395)

/// Szkic 3D kompozycji na stole (siatka „Kompozycje”) — `DecorSnapshot`, liczony raz na kompozycję.
struct DecorSnapshotView: View {
    let config: DecorConfig
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            Color(nsColor: NSColor(srgbRed: 0.957, green: 0.953, blue: 0.933, alpha: 1))
            if let image {
                Image(nsImage: image).resizable().scaledToFill()
            } else {
                ProgressView().controlSize(.small)
            }
        }
        .clipped()
        .task(id: SceneDecor.canonical(config)) {
            // Kolejne szkice po kolei w kolejnych krokach pętli — siatka nie zamraża okna.
            await Task.yield()
            image = DecorSnapshot.image(config)
        }
    }
}

/// Szkice kompozycji: jeden niewidoczny renderer SceneKit (ta sama scena co podgląd w konfiguratorze), pamięć wg ustawień.
@MainActor enum DecorSnapshot {
    private static let size = CGSize(width: 480, height: 360)
    private static var cache: [String: NSImage] = [:]
    private static var stage: (renderer: SCNRenderer, scene: DecorPreviewView.Coordinator)?

    static func image(_ config: DecorConfig) -> NSImage? {
        let key = SceneDecor.canonical(config)
        if let cached = cache[key] { return cached }
        if stage == nil {
            let scene = DecorPreviewView.Coordinator()
            scene.scene.background.contents = NSColor(srgbRed: 0.957, green: 0.953, blue: 0.933, alpha: 1)
            let renderer = SCNRenderer(device: nil, options: nil)
            renderer.scene = scene.scene
            renderer.pointOfView = scene.camera
            renderer.autoenablesDefaultLighting = true
            stage = (renderer: renderer, scene: scene)
        }
        guard let stage else { return nil }
        stage.scene.show(config)
        // Kadr na kompozycję: odległość od wysokości i średnicy, środek w ok. połowie wysokości nad blatem.
        let info = SceneDecor.info(config)
        let size = max(info.height, info.radius * 2, 0.4)
        let distance = size * 1.9 + 0.5
        let target = SceneGeometry.tableHeight + info.height * 0.55
        let azimuth = 35.0 * .pi / 180, elevation = 14.0 * .pi / 180
        stage.scene.camera.position = SCNVector3(x: CGFloat(distance * cos(elevation) * cos(azimuth)),
                                                 y: CGFloat(target + distance * sin(elevation)),
                                                 z: CGFloat(-distance * cos(elevation) * sin(azimuth)))
        stage.scene.camera.look(at: SCNVector3(x: 0, y: CGFloat(target), z: 0))
        let image = stage.renderer.snapshot(atTime: 0, with: Self.size, antialiasingMode: .multisampling4X)
        cache[key] = image
        return image
    }
}

/// Pióro w kolorze piór (konfigurator, „Sprzęt do kompozycji”) — zamiast kropki: chorągiewka z jasnym obrysem i stosina.
struct FeatherMark: View {
    let color: String

    var body: some View {
        ZStack {
            FeatherVane().fill(Color(nsColor: NSColor(hex: color) ?? .white))
            FeatherVane().stroke(Color.secondary.opacity(0.8), lineWidth: 0.7)
            FeatherShaft().stroke(Color.secondary, lineWidth: 0.9)
        }
        .frame(width: 11, height: 17)
        .accessibilityHidden(true)
    }
}

private struct FeatherVane: Shape {
    func path(in rect: CGRect) -> Path {
        func point(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: rect.minX + rect.width * x, y: rect.minY + rect.height * y) }
        var path = Path()
        path.move(to: point(0.42, 0.8))
        path.addCurve(to: point(0.72, 0.02), control1: point(1.0, 0.62), control2: point(1.0, 0.16))
        path.addCurve(to: point(0.42, 0.8), control1: point(0.12, 0.14), control2: point(-0.02, 0.58))
        path.closeSubpath()
        return path
    }
}

private struct FeatherShaft: Shape {
    func path(in rect: CGRect) -> Path {
        func point(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: rect.minX + rect.width * x, y: rect.minY + rect.height * y) }
        var path = Path()
        path.move(to: point(0.3, 1.0))
        path.addQuadCurve(to: point(0.72, 0.04), control: point(0.48, 0.42))
        return path
    }
}

/// Dymek po najechaniu (z krótką zwłoką, jak `infoPopover`) z dowolną treścią — oko w siatce „Kompozycje”.
@MainActor private struct HoverPopoverModifier<Panel: View>: ViewModifier {
    let label: String
    let panel: () -> Panel
    @State private var shown = false
    @State private var over = false

    func body(content: Content) -> some View {
        content
            .contentShape(Rectangle())
            .onHover { inside in
                over = inside
                refresh(delay: inside ? 300 : 0)
            }
            .onTapGesture {
                over.toggle()
                shown = over
            }
            .accessibilityLabel("Szczegóły: \(label)")
            .popover(isPresented: $shown, arrowEdge: .bottom) {
                panel()
                    .padding(10)
                    .frame(width: 280, alignment: .leading)
            }
    }

    private func refresh(delay milliseconds: Int) {
        Task { @MainActor in
            if milliseconds > 0 { try? await Task.sleep(for: .milliseconds(milliseconds)) }
            if over != shown { shown = over }
        }
    }
}

extension View {
    /// Dymek z treścią `panel` po najechaniu (albo kliknięciu); `label` — opis dla VoiceOver.
    func hoverPopover<Panel: View>(_ label: String, @ViewBuilder _ panel: @escaping () -> Panel) -> some View {
        modifier(HoverPopoverModifier(label: label, panel: panel))
    }
}
