import AppKit
import SceneKit
import SwiftUI

// Scena wizualizacji w 3D na Macu (SceneKit; jak `VisualizationCanvas` w CRM, który rysuje to samo w WebGL): sala z rzutu
// obiektu (ściany, ściany przesuwne, podłoga części sal, linie rzutu) albo z wymiarów sali, siatka 1 m, elementy sceny jako
// bryły (`SceneGeometry.solids`). Cztery widoki tej samej sceny: 3D (perspektywa), Z góry (rzut), Przód (od widowni), Bok.
// Element: kliknięcie zaznacza, przeciągnięcie przesuwa (co 5 cm, z Option — dowolnie; z przodu i z boku także wysokość),
// Command + przeciągnięcie obraca (co 15°, z Shift — co 1°). Tło: w 3D przeciągnięcie obraca widok, prawy przycisk albo
// Shift — przesuwa; w rzutach przeciągnięcie przesuwa. Gładzik: dwa palce — przesuwanie, szczypanie (albo Option + dwa
// palce) — przybliżanie; kółko myszy — przybliżanie. Klawisze: Delete — usuń, strzałki — przesuń o 10 cm (z Shift o 1 m),
// R / Shift+R — obróć o 15°, PageUp / PageDown — wyżej / niżej o 10 cm. Ostatni widok zostaje w ustawieniach.
// Element z palety można upuścić na scenę; dekoracje i inny sprzęt stają na stołach, bufetach i scenie, okna i drzwi
// przyciągają się do ścian (z Option — bez przyciągania). Kształt sali bez rzutu: narożniki (złote) do przeciągania,
// kliknięcie środka ściany (biały punkt) dodaje narożnik, Option + kliknięcie narożnika go usuwa.

enum SceneViewMode: String, CaseIterable, Identifiable {
    case perspective, top, front, side
    var id: String { rawValue }
    var label: String {
        switch self {
        case .perspective: return "3D"
        case .top: return "Z góry"
        case .front: return "Przód"
        case .side: return "Bok"
        }
    }
    var hint: String {
        switch self {
        case .perspective: return "Element: przeciągnij — przesuń · ⌘ — obróć · ⌥ — bez przyciągania. Tło: obróć widok, ⇧ / prawy przycisk — przesuń."
        case .top: return "Element: przeciągnij — przesuń · ⌘ — obróć · ⌥ — bez przyciągania. Tło: przesuń widok."
        case .front, .side: return "Element: przeciągnij — przesuń i zmień wysokość · ⌘ — obróć. Tło: przesuń widok."
        }
    }
}

/// Kamera edytora 3D: widok, cel, odległość (3D) i połowa wysokości kadru (rzuty) — wspólne dla paska edytora
/// (dopasowanie, środek widoku dla nowych elementów) i widoku SceneKit.
@MainActor final class VisualizationSceneController: ObservableObject {
    static let modeKey = "visualizations.viewMode"
    @Published private(set) var mode: SceneViewMode
    @Published var walls = true
    /// Edycja kształtu sali bez rzutu (narożniki na widoku).
    @Published var shapeEdit = false
    weak var coordinator: VisualizationSceneCoordinator?
    /// Punkt, na który patrzy kamera (układ rzutu, metry).
    var target = SIMD3<Double>(0, 0, 0)
    var azimuth = -35.0
    var elevation = 38.0
    var distance = 30.0
    var span = 15.0

    init() {
        mode = SceneViewMode(rawValue: UserDefaults.standard.string(forKey: Self.modeKey) ?? "") ?? .perspective
    }

    /// Środek widoku w układzie rzutu — tam pojawia się nowy element.
    var center: CGPoint { CGPoint(x: target.x, y: target.y) }

    func setMode(_ next: SceneViewMode) {
        mode = next
        UserDefaults.standard.set(next.rawValue, forKey: Self.modeKey)
        coordinator?.fit(next)
    }

    func fit() { coordinator?.fit(mode) }

    var hint: String {
        shapeEdit ? "Kształt sali: przeciągnij narożnik (złoty) · kliknij biały punkt na ścianie — nowy narożnik · ⌥ + klik — usuń narożnik. Łuki — w panelu „Sala”."
            : mode.hint
    }
}

// MARK: Widok w edytorze

struct VisualizationCanvasView: View {
    @ObservedObject var store: VisualizationsStore
    @ObservedObject var controller: VisualizationSceneController

    var body: some View {
        GeometryReader { geo in
            VisualizationSceneView(store: store, controller: controller)
                .dropDestination(for: String.self) { payloads, location in
                    // Pozycja z palety upuszczona na podłogę (punkt SwiftUI → punkt widoku AppKit, y w górę).
                    guard store.canEdit, let payload = payloads.first, let choice = VisualizationPaletteChoice(payload),
                          let at = controller.coordinator?.floorPoint(CGPoint(x: location.x, y: geo.size.height - location.y)) else { return false }
                    store.choosePalette(choice, at: at)
                    return true
                }
        }
            .overlay(alignment: .topLeading) {
                Picker("Widok", selection: Binding(get: { controller.mode }, set: { controller.setMode($0) })) {
                    ForEach(SceneViewMode.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                .padding(8)
            }
            .overlay(alignment: .topTrailing) {
                HStack(spacing: 6) {
                    Toggle(isOn: $controller.walls) { Label("Ściany", systemImage: controller.walls ? "eye" : "eye.slash") }
                        .toggleStyle(.button)
                    Button { controller.fit() } label: { Image(systemName: "arrow.up.left.and.arrow.down.right") }
                        .help("Cała sala")
                }
                .controlSize(.small)
                .padding(8)
            }
            .overlay(alignment: .bottomLeading) {
                Text(controller.hint)
                    .font(.caption2)
                    .foregroundStyle(Color(red: 0.12, green: 0.14, blue: 0.19))
                    .padding(.horizontal, 8).padding(.vertical, 4)
                    .background(Color.white.opacity(0.85), in: RoundedRectangle(cornerRadius: 4))
                    .padding(8)
                    .allowsHitTesting(false)
            }
            .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

struct VisualizationSceneView: NSViewRepresentable {
    @ObservedObject var store: VisualizationsStore
    @ObservedObject var controller: VisualizationSceneController

    func makeCoordinator() -> VisualizationSceneCoordinator {
        VisualizationSceneCoordinator(store: store, controller: controller)
    }

    func makeNSView(context: Context) -> VisualizationSCNView {
        let view = VisualizationSCNView(frame: .zero, options: nil)
        context.coordinator.attach(view)
        return view
    }

    func updateNSView(_ view: VisualizationSCNView, context: Context) {
        context.coordinator.sync()
    }

    static func dismantleNSView(_ view: VisualizationSCNView, coordinator: VisualizationSceneCoordinator) {
        view.handler = nil
    }
}

/// SCNView z obsługą myszy, gładzika i klawiszy przez koordynatora (sterowanie kamerą SceneKit wyłączone).
final class VisualizationSCNView: SCNView {
    weak var handler: VisualizationSceneCoordinator?

    override var acceptsFirstResponder: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        // Pierwsze dopasowanie kadru czeka na rozmiar widoku.
        handler?.sync()
    }

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        handler?.pointerDown(event, secondary: false)
    }
    override func mouseDragged(with event: NSEvent) { handler?.pointerDragged(event) }
    override func mouseUp(with event: NSEvent) { handler?.pointerUp(event) }
    override func rightMouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        handler?.pointerDown(event, secondary: true)
    }
    override func rightMouseDragged(with event: NSEvent) { handler?.pointerDragged(event) }
    override func rightMouseUp(with event: NSEvent) { handler?.pointerUp(event) }
    override func scrollWheel(with event: NSEvent) { handler?.scroll(event) }
    override func magnify(with event: NSEvent) { handler?.magnify(event) }
    override func keyDown(with event: NSEvent) {
        if handler?.key(event) != true { super.keyDown(with: event) }
    }
}

// MARK: Koordynator: scena, kamera, gesty

@MainActor final class VisualizationSceneCoordinator: NSObject {
    /// Przesuwany element: płaszczyzna, punkt startu, położenie wyjściowe, blokada wysokości, stawianie na stołach,
    /// przyciąganie do ścian.
    private struct MoveDrag {
        let id: String
        let point: SIMD3<Double>
        let normal: SIMD3<Double>
        let start: SIMD3<Double>
        let origin: SIMD3<Double>
        let lockZ: Bool
        let stack: Bool
        let wall: Bool
    }

    private enum Drag {
        case camera(orbit: Bool, last: CGPoint, moved: Bool)
        case move(MoveDrag, moved: Bool)
        case rotate(id: String, moved: Bool)
        case vertex(index: Int, moved: Bool)
    }

    private struct ItemKey: Equatable {
        let item: SceneItem
        let size: SceneSize?
        let selected: Bool
        let number: Int?
        let ceiling: Double
    }

    private struct VenueKey: Equatable {
        let lines: PlanLinesFile?
        let parts: [VisualizationPlanPart]
        let chosen: [String]
        let room: SceneRoom?
        let ceiling: Double
    }

    private let store: VisualizationsStore
    private let controller: VisualizationSceneController
    private weak var view: VisualizationSCNView?
    private let scene = SCNScene()
    private let cameraNode = SCNNode()
    private let itemsRoot = SCNNode()
    private let venueRoot = SCNNode()
    private let wallsRoot = SCNNode()
    private let handlesRoot = SCNNode()
    private var handlesRoom: SceneRoom?
    private var itemNodes: [String: (key: ItemKey, node: SCNNode)] = [:]
    private var venueKey: VenueKey?
    private var bounds: CGRect?
    private var fittedKey: String?
    private var drag: Drag?
    private var materials: [String: SCNMaterial] = [:]
    private static let itemMask = 1
    private static let venueMask = 2
    private static let handleMask = 4
    private static let fov = 45.0
    private static let far = 1000.0
    private static let gold = NSColor(red: 0.83, green: 0.73, blue: 0.45, alpha: 1)
    private static let ink = NSColor(red: 0.12, green: 0.14, blue: 0.19, alpha: 1)

    init(store: VisualizationsStore, controller: VisualizationSceneController) {
        self.store = store
        self.controller = controller
        super.init()
        controller.coordinator = self
    }

    func attach(_ view: VisualizationSCNView) {
        self.view = view
        view.handler = self
        view.scene = scene
        view.allowsCameraControl = false
        view.autoenablesDefaultLighting = false
        view.antialiasingMode = .multisampling4X
        view.backgroundColor = NSColor(red: 0.957, green: 0.953, blue: 0.933, alpha: 1)
        scene.background.contents = view.backgroundColor
        let camera = SCNCamera()
        camera.fieldOfView = CGFloat(Self.fov)
        cameraNode.camera = camera
        scene.rootNode.addChildNode(cameraNode)
        view.pointOfView = cameraNode
        let ambient = SCNNode()
        ambient.light = SCNLight()
        ambient.light?.type = .ambient
        ambient.light?.intensity = 550
        scene.rootNode.addChildNode(ambient)
        let sun = SCNNode()
        sun.light = SCNLight()
        sun.light?.type = .directional
        sun.light?.intensity = 650
        sun.eulerAngles = SCNVector3(x: -1.05, y: 0.6, z: 0)
        scene.rootNode.addChildNode(sun)
        venueRoot.addChildNode(wallsRoot)
        scene.rootNode.addChildNode(venueRoot)
        scene.rootNode.addChildNode(itemsRoot)
        scene.rootNode.addChildNode(handlesRoot)
        sync()
    }

    // MARK: Układ współrzędnych (SceneKit: x = X rzutu, y = wysokość, z = −Y rzutu)

    private static func scn(_ x: Double, _ y: Double, _ z: Double) -> SCNVector3 {
        SCNVector3(x: CGFloat(x), y: CGFloat(z), z: CGFloat(-y))
    }
    private static func plan(_ v: SCNVector3) -> SIMD3<Double> { SIMD3(Double(v.x), Double(-v.z), Double(v.y)) }
    private static func plan(_ v: SIMD3<Float>) -> SIMD3<Double> { SIMD3(Double(v.x), Double(-v.z), Double(v.y)) }

    private var audience: Double { store.items.first { $0.kind == .stage }?.rotation ?? 0 }
    private func sideAngle(_ mode: SceneViewMode) -> Double { mode == .side ? audience + 90 : audience }

    // MARK: Synchronizacja ze sceną z magazynu

    func sync() {
        guard view != nil else { return }
        let plan = store.payload?.plan
        let chosen = store.payload?.visualization.parts ?? []
        let room = plan == nil ? store.room : nil
        let key = VenueKey(lines: store.lines, parts: plan?.parts ?? [], chosen: chosen, room: room,
                           ceiling: SceneGeometry.ceiling(plan, chosen: chosen, room: room))
        if key != venueKey {
            venueKey = key
            buildVenue(key)
        }
        wallsRoot.isHidden = !controller.walls
        syncItems()
        syncHandles()
        let boundsKey = bounds.map { "\($0.minX),\($0.minY),\($0.maxX),\($0.maxY)" } ?? ""
        if fittedKey != boundsKey, store.payload != nil, let size = view?.bounds.size, size.width > 200 {
            let first = fittedKey == nil
            fittedKey = boundsKey
            // Przy edycji kształtu sali kadr zostaje — przeciągany narożnik nie „ucieka” spod kursora.
            if shapeRoom != nil && !first { applyCamera() } else { fit(controller.mode) }
        } else {
            applyCamera()
        }
    }

    private func entry(_ item: SceneItem) -> SceneCatalogEntry? { item.equipmentId.flatMap { store.catalog[$0]?.catalog } }

    private func syncItems() {
        var seen = Set<String>()
        var number = 0
        for item in store.items {
            seen.insert(item.id)
            var tableNumber: Int?
            if item.kind == .table_round || item.kind == .table_rect { number += 1; tableNumber = number }
            let key = ItemKey(item: item, size: entry(item)?.size, selected: item.id == store.selectedID && !controller.shapeEdit, number: tableNumber,
                              ceiling: item.kind == .column ? store.ceiling : 0)
            if let existing = itemNodes[item.id], existing.key == key { continue }
            itemNodes[item.id]?.node.removeFromParentNode()
            let node = itemNode(item, key: key)
            itemsRoot.addChildNode(node)
            itemNodes[item.id] = (key, node)
        }
        for id in Array(itemNodes.keys) where !seen.contains(id) {
            itemNodes[id]?.node.removeFromParentNode()
            itemNodes[id] = nil
        }
    }

    private func material(_ color: NSColor, opacity: Double = 1, constant: Bool = false, doubleSided: Bool = false) -> SCNMaterial {
        let rgb = color.usingColorSpace(.sRGB) ?? NSColor(srgbRed: 0.5, green: 0.5, blue: 0.5, alpha: 1)
        let id = String(format: "%.3f-%.3f-%.3f-%.3f-%.2f-%d-%d", rgb.redComponent, rgb.greenComponent, rgb.blueComponent, rgb.alphaComponent,
                        opacity, constant ? 1 : 0, doubleSided ? 1 : 0)
        if let cached = materials[id] { return cached }
        let m = SCNMaterial()
        m.diffuse.contents = rgb
        m.lightingModel = constant ? .constant : .lambert
        m.transparency = CGFloat(opacity)
        m.isDoubleSided = doubleSided
        if opacity < 1 { m.writesToDepthBuffer = false }
        materials[id] = m
        return m
    }

    private func itemNode(_ item: SceneItem, key: ItemKey) -> SCNNode {
        let root = SCNNode()
        root.name = "item:\(item.id)"
        for solid in SceneGeometry.solids(item, entry(item), ceiling: key.ceiling > 0 ? key.ceiling : SceneRoom.defaultCeiling) {
            let geometry: SCNGeometry
            switch solid.shape {
            case .box:
                geometry = SCNBox(width: CGFloat(solid.forward), height: CGFloat(solid.height), length: CGFloat(solid.lateral), chamferRadius: 0)
            case .cylinder:
                geometry = SCNCylinder(radius: CGFloat(solid.forward / 2), height: CGFloat(solid.height))
            }
            let color = key.selected ? (solid.color.blended(withFraction: 0.55, of: Self.gold) ?? Self.gold) : solid.color
            geometry.materials = [material(color, opacity: solid.opacity)]
            let node = SCNNode(geometry: geometry)
            node.position = Self.scn(solid.x, solid.y, solid.z)
            node.eulerAngles = SCNVector3(x: 0, y: CGFloat(solid.yaw * .pi / 180), z: CGFloat(-solid.pitch * .pi / 180))
            node.categoryBitMask = Self.itemMask
            if solid.opacity < 1 { node.renderingOrder = 5 }
            root.addChildNode(node)
        }
        if let number = key.number {
            let label = textNode("\(number)", color: Self.ink, height: 0.32)
            label.position = Self.scn(item.x, item.y, SceneGeometry.tableHeight + 0.006)
            label.categoryBitMask = Self.itemMask
            root.addChildNode(label)
        }
        return root
    }

    /// Napis leżący na płasko (czytelny z góry), wyśrodkowany w punkcie węzła.
    private func textNode(_ string: String, color: NSColor, height: Double) -> SCNNode {
        let text = SCNText(string: string, extrusionDepth: 0.1)
        text.font = NSFont.systemFont(ofSize: 10, weight: .semibold)
        text.flatness = 0.1
        text.materials = [material(color, constant: true)]
        let node = SCNNode(geometry: text)
        let (lo, hi) = node.boundingBox
        node.pivot = SCNMatrix4MakeTranslation((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0)
        let scale = CGFloat(height / 10)
        node.scale = SCNVector3(x: scale, y: scale, z: scale)
        node.eulerAngles = SCNVector3(x: -.pi / 2, y: 0, z: 0)
        return node
    }

    // MARK: Uchwyty kształtu sali

    private var shapeRoom: SceneRoom? { controller.shapeEdit && store.payload?.plan == nil && store.canEdit ? store.room : nil }

    private func syncHandles() {
        let room = shapeRoom
        guard room != handlesRoom else { return }
        handlesRoom = room
        handlesRoot.childNodes.forEach { $0.removeFromParentNode() }
        guard let room else { return }
        // Uchwyty widać także przez ściany (bez testu głębi, rysowane na końcu).
        func onTop(_ color: NSColor) -> SCNMaterial {
            let m = SCNMaterial()
            m.diffuse.contents = color
            m.lightingModel = .constant
            m.readsFromDepthBuffer = false
            return m
        }
        let (pts, _) = room.editable
        for (i, p) in pts.enumerated() {
            let box = SCNBox(width: 0.4, height: 0.4, length: 0.4, chamferRadius: 0.04)
            box.materials = [onTop(Self.gold)]
            let node = SCNNode(geometry: box)
            node.name = "vertex:\(i)"
            node.position = Self.scn(Double(p.x), Double(p.y), 0.2)
            node.categoryBitMask = Self.handleMask
            node.renderingOrder = 20
            handlesRoot.addChildNode(node)
            let mid = room.edgeMidpoint(i)
            let dot = SCNCylinder(radius: 0.15, height: 0.3)
            dot.materials = [onTop(.white)]
            let edge = SCNNode(geometry: dot)
            edge.name = "edge:\(i)"
            edge.position = Self.scn(Double(mid.x), Double(mid.y), 0.15)
            edge.categoryBitMask = Self.handleMask
            edge.renderingOrder = 19
            handlesRoot.addChildNode(edge)
        }
    }

    private func hitHandle(_ p: CGPoint) -> (vertex: Bool, index: Int)? {
        guard let view else { return nil }
        let results = view.hitTest(p, options: [.categoryBitMask: Self.handleMask, .searchMode: SCNHitTestSearchMode.closest.rawValue])
        for result in results {
            guard let name = result.node.name else { continue }
            let parts = name.split(separator: ":")
            guard parts.count == 2, let index = Int(parts[1]) else { continue }
            return (parts[0] == "vertex", index)
        }
        return nil
    }

    // MARK: Sala

    private static func quads(_ flat: [Double], height: Double) -> SCNGeometry? {
        let count = flat.count / 4
        guard count > 0, height > 0 else { return nil }
        var vertices: [SCNVector3] = []
        var normals: [SCNVector3] = []
        var indices: [Int32] = []
        vertices.reserveCapacity(count * 4)
        normals.reserveCapacity(count * 4)
        indices.reserveCapacity(count * 6)
        for i in 0..<count {
            let x1 = flat[i * 4], y1 = flat[i * 4 + 1], x2 = flat[i * 4 + 2], y2 = flat[i * 4 + 3]
            let length = hypot(x2 - x1, y2 - y1)
            guard length > 1e-6 else { continue }
            let normal = scn(-(y2 - y1) / length, (x2 - x1) / length, 0)
            let base = Int32(vertices.count)
            vertices += [scn(x1, y1, 0), scn(x2, y2, 0), scn(x2, y2, height), scn(x1, y1, height)]
            normals += [normal, normal, normal, normal]
            indices += [base, base + 1, base + 2, base, base + 2, base + 3]
        }
        guard !indices.isEmpty else { return nil }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals)],
                           elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
    }

    private static func lineGeometry(_ flat: [Double], z: Double) -> SCNGeometry? {
        let count = flat.count / 4
        guard count > 0 else { return nil }
        var vertices: [SCNVector3] = []
        vertices.reserveCapacity(count * 2)
        for i in 0..<count {
            vertices.append(scn(flat[i * 4], flat[i * 4 + 1], z))
            vertices.append(scn(flat[i * 4 + 2], flat[i * 4 + 3], z))
        }
        let indices = (0..<Int32(vertices.count)).map { $0 }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices)], elements: [SCNGeometryElement(indices: indices, primitiveType: .line)])
    }

    private func floorNode(_ outline: [[Double]], color: NSColor) -> SCNNode? {
        let points = outline.filter { $0.count > 1 }.map { CGPoint(x: $0[0], y: $0[1]) }
        guard points.count >= 3 else { return nil }
        let path = NSBezierPath()
        path.move(to: points[0])
        for p in points.dropFirst() { path.line(to: p) }
        path.close()
        let shape = SCNShape(path: path, extrusionDepth: 0.01)
        shape.materials = [material(color)]
        let node = SCNNode(geometry: shape)
        node.eulerAngles = SCNVector3(x: -.pi / 2, y: 0, z: 0)
        node.position = SCNVector3(x: 0, y: -0.005, z: 0)
        node.categoryBitMask = Self.venueMask
        return node
    }

    private func buildVenue(_ key: VenueKey) {
        venueRoot.childNodes.filter { $0 !== wallsRoot }.forEach { $0.removeFromParentNode() }
        wallsRoot.childNodes.forEach { $0.removeFromParentNode() }
        var walls: [Double] = []
        var partitions: [Double] = []
        var floors: [(outline: [[Double]], chosen: Bool)] = []
        bounds = nil
        if key.lines != nil || !key.parts.isEmpty {
            walls = key.lines?.linie.sciany ?? []
            partitions = key.lines?.linie.podzialy ?? []
            for part in key.parts where part.outline.count >= 3 {
                floors.append((part.outline, key.chosen.isEmpty || key.chosen.contains(part.name)))
            }
            if let z = key.lines?.zakres, z.count == 4 {
                bounds = CGRect(x: z[0], y: z[1], width: z[2] - z[0], height: z[3] - z[1])
            } else {
                let pts = key.parts.flatMap(\.outline).filter { $0.count > 1 }
                if let x0 = pts.map({ $0[0] }).min(), let x1 = pts.map({ $0[0] }).max(), let y0 = pts.map({ $0[1] }).min(), let y1 = pts.map({ $0[1] }).max() {
                    bounds = CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
                }
            }
            if floors.isEmpty, let b = bounds {
                let x0 = Double(b.minX), x1 = Double(b.maxX), y0 = Double(b.minY), y1 = Double(b.maxY)
                floors.append(([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true))
            }
        } else if let room = key.room {
            // Sala z wymiarów albo z własnym kształtem (narożniki, łuki).
            bounds = room.bounds
            walls = room.wallSegments
            floors.append((room.polygon.map { [Double($0.x), Double($0.y)] }, true))
        }
        for floor in floors {
            if let node = floorNode(floor.outline, color: floor.chosen ? .white : NSColor(red: 0.87, green: 0.86, blue: 0.83, alpha: 1)) {
                venueRoot.addChildNode(node)
            }
        }
        if let b = bounds {
            let x0 = Double(b.minX), x1 = Double(b.maxX), y0 = Double(b.minY), y1 = Double(b.maxY)
            let extent = max(x1 - x0, y1 - y0)
            let step: Double = extent > 200 ? (extent / 200).rounded(.up) : 1
            var grid: [Double] = []
            var x = (x0 / step).rounded(.up) * step
            while x <= x1 + 1e-9 { grid += [x, y0, x, y1]; x += step }
            var y = (y0 / step).rounded(.up) * step
            while y <= y1 + 1e-9 { grid += [x0, y, x1, y]; y += step }
            addLines(grid, z: 0.003, color: NSColor(red: 0.81, green: 0.80, blue: 0.75, alpha: 1))
        }
        addLines(key.lines?.linie.inne ?? [], z: 0.006, color: NSColor(red: 0.72, green: 0.71, blue: 0.67, alpha: 1))
        addLines(key.lines?.linie.drzwi ?? [], z: 0.008, color: NSColor(red: 0.16, green: 0.62, blue: 0.56, alpha: 1))
        addLines(partitions, z: 0.01, color: NSColor(red: 0.88, green: 0.48, blue: 0.12, alpha: 1))
        addLines(walls, z: 0.012, color: Self.ink)
        if let geometry = Self.quads(walls, height: key.ceiling) {
            geometry.materials = [material(NSColor(red: 0.62, green: 0.64, blue: 0.70, alpha: 1), opacity: 0.28, doubleSided: true)]
            let node = SCNNode(geometry: geometry)
            node.renderingOrder = 10
            node.categoryBitMask = Self.venueMask
            wallsRoot.addChildNode(node)
        }
        if let geometry = Self.quads(partitions, height: key.ceiling) {
            geometry.materials = [material(NSColor(red: 0.88, green: 0.48, blue: 0.12, alpha: 1), opacity: 0.18, doubleSided: true)]
            let node = SCNNode(geometry: geometry)
            node.renderingOrder = 11
            node.categoryBitMask = Self.venueMask
            wallsRoot.addChildNode(node)
        }
        for part in key.parts where part.outline.count >= 3 {
            let cx = part.outline.map { $0[0] }.reduce(0, +) / Double(part.outline.count)
            let cy = part.outline.map { $0.count > 1 ? $0[1] : 0 }.reduce(0, +) / Double(part.outline.count)
            let label = textNode(part.name.uppercased(), color: NSColor(red: 0.12, green: 0.14, blue: 0.19, alpha: 0.35), height: 0.6)
            label.position = Self.scn(cx, cy, 0.02)
            label.categoryBitMask = Self.venueMask
            venueRoot.addChildNode(label)
        }
    }

    private func addLines(_ flat: [Double], z: Double, color: NSColor) {
        guard let geometry = Self.lineGeometry(flat, z: z) else { return }
        geometry.materials = [material(color, constant: true)]
        let node = SCNNode(geometry: geometry)
        node.categoryBitMask = Self.venueMask
        venueRoot.addChildNode(node)
    }

    // MARK: Kamera

    private func applyCamera() {
        guard let camera = cameraNode.camera else { return }
        let c = controller
        let t = c.target
        if c.mode == .perspective {
            camera.usesOrthographicProjection = false
            camera.fieldOfView = CGFloat(Self.fov)
            camera.zNear = 0.1
            camera.zFar = max(500, c.distance * 20)
            let e = c.elevation * .pi / 180, a = c.azimuth * .pi / 180
            cameraNode.position = Self.scn(t.x + c.distance * cos(e) * cos(a), t.y + c.distance * cos(e) * sin(a), t.z + c.distance * sin(e))
            cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: SCNVector3(x: 0, y: 1, z: 0), localFront: SCNNode.localFront)
        } else {
            camera.usesOrthographicProjection = true
            camera.orthographicScale = c.span
            camera.zNear = 1
            camera.zFar = Self.far * 3
            if c.mode == .top {
                cameraNode.position = Self.scn(t.x, t.y, t.z + Self.far)
                cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: Self.scn(0, 1, 0), localFront: SCNNode.localFront)
            } else {
                let a = sideAngle(c.mode) * .pi / 180
                cameraNode.position = Self.scn(t.x + cos(a) * Self.far, t.y + sin(a) * Self.far, t.z)
                cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: SCNVector3(x: 0, y: 1, z: 0), localFront: SCNNode.localFront)
            }
        }
    }

    /// Cała sala w kadrze (bez sali — elementy sceny).
    func fit(_ mode: SceneViewMode) {
        let c = controller
        var x0 = -10.0, y0 = -10.0, x1 = 10.0, y1 = 10.0
        if let b = bounds {
            x0 = Double(b.minX); y0 = Double(b.minY); x1 = Double(b.maxX); y1 = Double(b.maxY)
        } else if !store.items.isEmpty {
            let xs = store.items.map(\.x), ys = store.items.map(\.y)
            x0 = (xs.min() ?? 0) - 3; x1 = (xs.max() ?? 0) + 3; y0 = (ys.min() ?? 0) - 3; y1 = (ys.max() ?? 0) + 3
        }
        let size = view?.bounds.size ?? CGSize(width: 800, height: 600)
        let aspect = Double(size.width) / Double(max(1, size.height))
        let ceiling = venueKey?.ceiling ?? SceneRoom.defaultCeiling
        let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
        switch mode {
        case .perspective:
            c.target = SIMD3<Double>(cx, cy, 0)
            c.distance = max(x1 - x0, y1 - y0) * 1.05 + 4
            c.azimuth = audience - 35
            c.elevation = 38
        case .top:
            c.target = SIMD3<Double>(cx, cy, 0)
            c.span = max(y1 - y0, (x1 - x0) / aspect) / 2 * 1.08 + 0.5
        case .front, .side:
            let a = sideAngle(mode) * .pi / 180
            let along: [Double] = [x0, x1].flatMap { x in [y0, y1].map { y in -x * sin(a) + y * cos(a) } }
            let width = (along.max() ?? 0) - (along.min() ?? 0)
            c.target = SIMD3<Double>(cx, cy, ceiling / 2)
            c.span = max(ceiling / 2 + 0.6, width / 2 / aspect * 1.08)
        }
        applyCamera()
    }

    // MARK: Promień z kamery

    private func ray(_ p: CGPoint) -> (origin: SIMD3<Double>, dir: SIMD3<Double>)? {
        guard let view else { return nil }
        let near = Self.plan(view.unprojectPoint(SCNVector3(x: p.x, y: p.y, z: 0)))
        let far = Self.plan(view.unprojectPoint(SCNVector3(x: p.x, y: p.y, z: 1)))
        let d = far - near
        let length = (d * d).sum().squareRoot()
        guard length > 1e-9 else { return nil }
        return (near, d / length)
    }

    private func onPlane(_ p: CGPoint, point: SIMD3<Double>, normal: SIMD3<Double>) -> SIMD3<Double>? {
        guard let r = ray(p) else { return nil }
        let denom = (r.dir * normal).sum()
        guard abs(denom) > 1e-9 else { return nil }
        let t = ((point - r.origin) * normal).sum() / denom
        return r.origin + r.dir * t
    }

    /// Punkt podłogi pod punktem widoku (y w górę, jak w AppKit) — upuszczanie elementów z palety.
    func floorPoint(_ p: CGPoint) -> CGPoint? {
        guard let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return nil }
        func snap(_ v: Double) -> Double { ((v / 0.05).rounded() * 0.05 * 1000).rounded() / 1000 }
        return CGPoint(x: snap(at.x), y: snap(at.y))
    }

    private func hitItem(_ p: CGPoint) -> (id: String, point: SIMD3<Double>)? {
        guard let view else { return nil }
        let results = view.hitTest(p, options: [
            .categoryBitMask: Self.itemMask, .searchMode: SCNHitTestSearchMode.closest.rawValue, .ignoreHiddenNodes: true,
        ])
        for result in results {
            var node: SCNNode? = result.node
            while let current = node {
                if let name = current.name, name.hasPrefix("item:") {
                    return (String(name.dropFirst(5)), Self.plan(result.worldCoordinates))
                }
                node = current.parent
            }
        }
        return nil
    }

    // MARK: Mysz i gładzik

    func pointerDown(_ event: NSEvent, secondary: Bool) {
        guard let view else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        if let room = shapeRoom {
            // Edycja kształtu: narożnik (przeciąganie, Option — usuń) albo środek ściany (nowy narożnik); reszta — widok.
            if !secondary, let handle = hitHandle(p) {
                var (pts, arcs) = room.editable
                if handle.vertex {
                    if event.modifierFlags.contains(.option) {
                        if pts.count > 3 {
                            pts.remove(at: handle.index); arcs.remove(at: handle.index)
                            store.setRoomShape(room.with(outline: pts, arcs: arcs), commit: true)
                        }
                        drag = nil
                    } else {
                        drag = .vertex(index: handle.index, moved: false)
                    }
                    return
                }
                guard pts.count < SceneRoom.maxVertices else { return }
                let a = pts[handle.index], b = pts[(handle.index + 1) % pts.count]
                let mid = CGPoint(x: (((a.x + b.x) / 2 / 0.05).rounded() * 50).rounded() / 1000, y: (((a.y + b.y) / 2 / 0.05).rounded() * 50).rounded() / 1000)
                pts.insert(mid, at: handle.index + 1)
                arcs[handle.index] = 0
                arcs.insert(0, at: handle.index + 1)
                store.setRoomShape(room.with(outline: pts, arcs: arcs), commit: false)
                drag = .vertex(index: handle.index + 1, moved: true)
                return
            }
            drag = .camera(orbit: controller.mode == .perspective && !secondary && !event.modifierFlags.contains(.shift), last: p, moved: true)
            return
        }
        if !secondary, let hit = hitItem(p), let item = store.items.first(where: { $0.id == hit.id }) {
            store.selectedID = item.id
            guard store.canEdit else { drag = nil; return }
            if event.modifierFlags.contains(.command) {
                drag = .rotate(id: item.id, moved: false)
                return
            }
            let mode = controller.mode
            let horizontal = mode == .perspective || mode == .top
            let a = sideAngle(mode) * .pi / 180
            let resting = abs(item.z - SceneGeometry.surfaceTop(item.x, item.y, items: store.items, except: item.id)) < 0.01
            drag = .move(MoveDrag(id: item.id, point: hit.point, normal: horizontal ? SIMD3(0, 0, 1) : SIMD3(cos(a), sin(a), 0), start: hit.point,
                                  origin: SIMD3(item.x, item.y, item.z), lockZ: horizontal || SceneKind.lockedHeight.contains(item.kind),
                                  stack: horizontal && item.kind.stackable && resting, wall: horizontal && item.kind.onWall), moved: false)
            return
        }
        let orbit = controller.mode == .perspective && !secondary && !event.modifierFlags.contains(.shift)
        drag = .camera(orbit: orbit, last: p, moved: false)
    }

    func pointerDragged(_ event: NSEvent) {
        guard let view, let current = drag else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        switch current {
        case .camera(let orbit, let last, let moved):
            let dx = Double(p.x - last.x), dy = Double(p.y - last.y)
            if orbit {
                controller.azimuth -= dx * 0.4
                controller.elevation = min(89, max(3, controller.elevation - dy * 0.3))
            } else {
                pan(dx: dx, dy: dy)
            }
            drag = .camera(orbit: orbit, last: p, moved: moved || abs(dx) + abs(dy) > 0)
            applyCamera()
        case .move(let m, _):
            guard let at = onPlane(p, point: m.point, normal: m.normal) else { return }
            let free = event.modifierFlags.contains(.option)
            let step = free ? 0.001 : 0.05
            func snap(_ v: Double) -> Double { ((v / step).rounded() * step * 1000).rounded() / 1000 }
            var x = snap(m.origin.x + at.x - m.start.x)
            var y = snap(m.origin.y + at.y - m.start.y)
            var z = m.lockZ ? m.origin.z : min(50, max(-5, snap(m.origin.z + at.z - m.start.z)))
            var rotation: Double?
            if m.stack { z = SceneGeometry.surfaceTop(x, y, items: store.items, except: m.id) }
            if m.wall, !free, let stuck = SceneGeometry.snapToWall(x, y, walls: store.wallSegments) {
                x = stuck.x; y = stuck.y; rotation = stuck.rotation
            }
            store.drag(store.items.map { item in
                guard item.id == m.id else { return item }
                var next = item
                next.x = x; next.y = y; next.z = z
                if let rotation { next.rotation = rotation }
                return next
            }, finished: false)
            drag = .move(m, moved: true)
        case .vertex(let index, _):
            guard let room = store.room, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let step = event.modifierFlags.contains(.option) ? 0.001 : 0.05
            let editable = room.editable
            var pts = editable.outline
            guard index < pts.count else { return }
            pts[index] = CGPoint(x: ((at.x / step).rounded() * step * 1000).rounded() / 1000, y: ((at.y / step).rounded() * step * 1000).rounded() / 1000)
            store.setRoomShape(room.with(outline: pts, arcs: editable.arcs), commit: false)
            drag = .vertex(index: index, moved: true)
        case .rotate(let id, _):
            guard let item = store.items.first(where: { $0.id == id }), let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let step = event.modifierFlags.contains(.shift) ? 1.0 : 15.0
            let angle = atan2(at.y - item.y, at.x - item.x) * 180 / .pi
            store.drag(store.items.map { candidate in
                guard candidate.id == id else { return candidate }
                var next = candidate
                next.rotation = SceneGeometry.normalize((angle / step).rounded() * step)
                return next
            }, finished: false)
            drag = .rotate(id: id, moved: true)
        }
    }

    func pointerUp(_ event: NSEvent) {
        guard let current = drag else { return }
        drag = nil
        switch current {
        case .camera(_, _, let moved):
            if !moved { store.selectedID = nil }
        case .move(_, let moved), .rotate(_, let moved):
            if moved { store.drag(store.items, finished: true) }
        case .vertex(_, let moved):
            if moved, let room = store.room { store.setRoomShape(room, commit: true) }
        }
    }

    /// Przesunięcie widoku o (dx, dy) punktów ekranu (y w górę, jak w AppKit).
    private func pan(dx: Double, dy: Double) {
        let c = controller
        let height = Double(max(1, view?.bounds.height ?? 600))
        let k = c.mode == .perspective ? 2 * c.distance * tan(Self.fov / 2 * .pi / 180) / height : 2 * c.span / height
        let right = Self.plan(cameraNode.simdWorldRight)
        if c.mode == .perspective {
            // Po podłodze: w bok i w głąb.
            let a = (c.azimuth + 180) * .pi / 180
            let forward = SIMD3(cos(a), sin(a), 0.0)
            c.target = SIMD3(c.target.x - right.x * dx * k - forward.x * dy * k, c.target.y - right.y * dx * k - forward.y * dy * k, c.target.z)
        } else {
            let up = Self.plan(cameraNode.simdWorldUp)
            c.target = c.target - right * (dx * k) - up * (dy * k)
        }
    }

    private func zoom(_ factor: Double, at p: CGPoint?) {
        let c = controller
        if c.mode == .perspective {
            c.distance = min(2000, max(1, c.distance * factor))
        } else {
            let size = view?.bounds.size ?? CGSize(width: 800, height: 600)
            let before = 2 * c.span / Double(max(1, size.height))
            c.span = min(1000, max(0.5, c.span * factor))
            let after = 2 * c.span / Double(max(1, size.height))
            if let p {
                // Punkt pod kursorem zostaje na miejscu.
                let sx = Double(p.x - size.width / 2), sy = Double(p.y - size.height / 2)
                let right = Self.plan(cameraNode.simdWorldRight), up = Self.plan(cameraNode.simdWorldUp)
                c.target = c.target + right * (sx * (before - after)) + up * (sy * (before - after))
            }
        }
        applyCamera()
    }

    func scroll(_ event: NSEvent) {
        guard let view else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        if event.hasPreciseScrollingDeltas && !event.modifierFlags.contains(.option) {
            pan(dx: Double(event.scrollingDeltaX), dy: -Double(event.scrollingDeltaY))
            applyCamera()
        } else {
            let scale = event.hasPreciseScrollingDeltas ? 0.01 : 0.1
            zoom(exp(-Double(event.scrollingDeltaY) * scale), at: p)
        }
    }

    func magnify(_ event: NSEvent) {
        guard let view else { return }
        zoom(1 / max(0.2, 1 + Double(event.magnification)), at: view.convert(event.locationInWindow, from: nil))
    }

    // MARK: Klawisze

    func key(_ event: NSEvent) -> Bool {
        // Przy edycji kształtu sali klawisze nie ruszają (niewidocznie) zaznaczonego elementu.
        guard let id = store.selectedID, store.canEdit, shapeRoom == nil else { return false }
        let shift = event.modifierFlags.contains(.shift)
        switch event.keyCode {
        case 51, 117:
            store.remove(id)
        case 116, 121:
            store.raise(id, by: event.keyCode == 116 ? 0.1 : -0.1)
        case 123, 124, 125, 126:
            let step = shift ? 1.0 : 0.1
            let dx = event.keyCode == 123 ? -step : event.keyCode == 124 ? step : 0
            let dy = event.keyCode == 126 ? step : event.keyCode == 125 ? -step : 0
            store.update(id) { $0.x = (($0.x + dx) * 1000).rounded() / 1000; $0.y = (($0.y + dy) * 1000).rounded() / 1000 }
        default:
            guard let chars = event.charactersIgnoringModifiers?.lowercased(), chars == "r" else { return false }
            store.update(id) { $0.rotation = SceneGeometry.normalize($0.rotation + (shift ? -15 : 15)) }
        }
        return true
    }
}
