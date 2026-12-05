import SwiftUI

// Rzut wizualizacji na Macu (jak `VisualizationCanvas` w CRM): linie rzutu, części sal (wybrane — jaśniej), elementy sceny.
// Przeciągnięcie tła przesuwa widok, gest szczypania i przyciski +/− przybliżają; kliknięcie zaznacza element, przeciągnięcie
// przesuwa (co 5 cm, z Option — dowolnie), uchwyt obraca (co 15°, z Shift — co 1°). Klawisze: Delete — usuń, strzałki —
// przesuń o 10 cm (z Shift o 1 m), R / Shift+R — obróć o 15°.

struct CanvasViewport: Equatable {
    var cx = 0.0
    var cy = 0.0
    var zoom = 20.0
    func screen(_ p: CGPoint, _ size: CGSize) -> CGPoint {
        CGPoint(x: size.width / 2 + (p.x - cx) * zoom, y: size.height / 2 - (p.y - cy) * zoom)
    }
    func plan(_ p: CGPoint, _ size: CGSize) -> CGPoint {
        CGPoint(x: cx + (p.x - size.width / 2) / zoom, y: cy - (p.y - size.height / 2) / zoom)
    }
    func transform(_ size: CGSize) -> CGAffineTransform {
        CGAffineTransform(a: zoom, b: 0, c: 0, d: -zoom, tx: size.width / 2 - cx * zoom, ty: size.height / 2 + cy * zoom)
    }
}

private enum CanvasDrag {
    case pan(start: CGPoint, origin: CanvasViewport, moved: Bool)
    case move(id: String, start: CGPoint, origin: CGPoint, moved: Bool)
    case rotate(id: String, moved: Bool)
}

struct VisualizationCanvasView: View {
    @ObservedObject var store: VisualizationsStore
    @Binding var viewport: CanvasViewport
    @State private var size = CGSize(width: 800, height: 600)
    @State private var drag: CanvasDrag?
    @State private var zoomBase: Double?
    @State private var paths: [String: Path] = [:]
    @State private var fitted = false
    @FocusState private var focused: Bool

    var body: some View {
        GeometryReader { geo in
            Canvas { context, canvasSize in draw(&context, canvasSize) }
                .background(Color(red: 0.957, green: 0.953, blue: 0.933))
                .contentShape(Rectangle())
                .gesture(dragGesture)
                .simultaneousGesture(MagnifyGesture().onChanged { value in
                    if zoomBase == nil { zoomBase = viewport.zoom }
                    viewport.zoom = min(400, max(1, (zoomBase ?? viewport.zoom) * value.magnification))
                }.onEnded { _ in zoomBase = nil })
                .focusable()
                .focusEffectDisabled()
                .focused($focused)
                .onKeyPress(keys: [.delete, .deleteForward, .leftArrow, .rightArrow, .upArrow, .downArrow, "r", "R"]) { press in
                    keyPress(press)
                }
                .onAppear { size = geo.size; fitIfNeeded() }
                .onChange(of: geo.size) { _, new in size = new; fitIfNeeded() }
        }
        .overlay(alignment: .bottomTrailing) {
            HStack(spacing: 6) {
                Button { viewport.zoom = max(1, viewport.zoom / 1.3) } label: { Image(systemName: "minus.magnifyingglass") }
                Button { viewport.zoom = min(400, viewport.zoom * 1.3) } label: { Image(systemName: "plus.magnifyingglass") }
                Button { fit() } label: { Image(systemName: "arrow.up.left.and.arrow.down.right") }.help("Cały rzut")
            }
            .buttonStyle(.bordered).controlSize(.small).padding(8)
        }
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .onReceive(store.$lines) { lines in paths = Self.planPaths(lines); fitted = false; fitIfNeeded() }
        .onReceive(store.$payload) { _ in fitIfNeeded() }
    }

    // MARK: Rysowanie

    private static func planPaths(_ lines: PlanLinesFile?) -> [String: Path] {
        guard let lines else { return [:] }
        func path(_ flat: [Double]) -> Path {
            var p = Path()
            var i = 0
            while i + 3 < flat.count {
                p.move(to: CGPoint(x: flat[i], y: flat[i + 1]))
                p.addLine(to: CGPoint(x: flat[i + 2], y: flat[i + 3]))
                i += 4
            }
            return p
        }
        return ["sciany": path(lines.linie.sciany), "podzialy": path(lines.linie.podzialy), "drzwi": path(lines.linie.drzwi), "inne": path(lines.linie.inne)]
    }

    private func entry(_ item: SceneItem) -> SceneCatalogEntry? { item.equipmentId.flatMap { store.catalog[$0]?.catalog } }

    private func screenPath(_ shape: SceneShape, _ size: CGSize) -> Path {
        switch shape {
        case .circle(let center, let radius, _):
            let c = viewport.screen(center, size)
            let r = radius * viewport.zoom
            return Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r))
        case .polygon(let pts):
            var p = Path()
            p.addLines(pts.map { viewport.screen($0, size) })
            p.closeSubpath()
            return p
        }
    }

    private func draw(_ context: inout GraphicsContext, _ size: CGSize) {
        let plan = store.payload?.plan
        let chosen = Set(store.payload?.visualization.parts ?? [])
        for part in plan?.parts ?? [] where part.outline.count >= 3 {
            var p = Path()
            p.addLines(part.outline.map { viewport.screen(CGPoint(x: $0[0], y: $0.count > 1 ? $0[1] : 0), size) })
            p.closeSubpath()
            context.fill(p, with: .color(chosen.isEmpty || chosen.contains(part.name) ? .white : Color(red: 0.87, green: 0.86, blue: 0.83)))
            if paths.isEmpty { context.stroke(p, with: .color(Color(red: 0.12, green: 0.14, blue: 0.19)), lineWidth: 2) }
        }
        let t = viewport.transform(size)
        let styles: [(String, Color, Double, [CGFloat])] = [
            ("inne", Color(red: 0.72, green: 0.71, blue: 0.67), 0.6, []),
            ("drzwi", Color(red: 0.16, green: 0.62, blue: 0.56), 1.2, []),
            ("podzialy", Color(red: 0.88, green: 0.48, blue: 0.12), 1.6, [6, 4]),
            ("sciany", Color(red: 0.12, green: 0.14, blue: 0.19), 2.2, []),
        ]
        for (key, color, width, dash) in styles {
            guard let path = paths[key] else { continue }
            context.stroke(path.applying(t), with: .color(color), style: StrokeStyle(lineWidth: width, dash: dash))
        }
        for part in plan?.parts ?? [] where !part.outline.isEmpty && viewport.zoom >= 3 {
            let cx = part.outline.map { $0[0] }.reduce(0, +) / Double(part.outline.count)
            let cy = part.outline.map { $0.count > 1 ? $0[1] : 0 }.reduce(0, +) / Double(part.outline.count)
            context.draw(Text(part.name.uppercased()).font(.system(size: 13, weight: .semibold)).foregroundColor(Color.black.opacity(0.3)),
                         at: viewport.screen(CGPoint(x: cx, y: cy), size))
        }
        var tableNumber = 0
        for item in store.items {
            let shape = SceneGeometry.shape(item, entry(item))
            let selected = item.id == store.selectedID
            let path = screenPath(shape, size)
            let stroke: Color = selected ? Color(red: 0.83, green: 0.73, blue: 0.45) : Color(red: 0.12, green: 0.14, blue: 0.19)
            switch shape {
            case .circle(let center, _, let inner):
                context.fill(path, with: .color(item.kind.color.opacity(0.25)))
                context.stroke(path, with: .color(stroke), lineWidth: selected ? 2.4 : 0.8)
                let c = viewport.screen(center, size)
                let r = inner * viewport.zoom
                let table = Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r))
                context.fill(table, with: .color(.white))
                context.stroke(table, with: .color(stroke), lineWidth: selected ? 2.4 : 1)
            case .polygon(let pts):
                context.fill(path, with: .color(item.kind.color.opacity(item.kind == .dance_floor ? 0.35 : 0.85)))
                context.stroke(path, with: .color(stroke), lineWidth: selected ? 2.4 : 0.8)
                if item.kind != .table_rect && item.kind != .dance_floor && pts.count == 4 {
                    var front = Path()
                    front.move(to: viewport.screen(CGPoint(x: (pts[0].x + pts[2].x) / 2, y: (pts[0].y + pts[2].y) / 2), size))
                    front.addLine(to: viewport.screen(CGPoint(x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2), size))
                    context.stroke(front, with: .color(selected ? stroke : .white), lineWidth: 1.2)
                }
            }
            let at = viewport.screen(CGPoint(x: item.x, y: item.y), size)
            if item.kind == .table_round || item.kind == .table_rect {
                tableNumber += 1
                if viewport.zoom >= 10 { context.draw(Text("\(tableNumber)").font(.system(size: 11, weight: .semibold)).foregroundColor(.black), at: at) }
            } else if viewport.zoom >= 14 || selected {
                context.draw(Text(item.name).font(.system(size: 11)).foregroundColor(.black), at: CGPoint(x: at.x + 8, y: at.y - 8), anchor: .bottomLeading)
            }
        }
        if let selected = store.items.first(where: { $0.id == store.selectedID }), store.canEdit {
            let (center, handle) = handlePoints(selected, size)
            var line = Path()
            line.move(to: center); line.addLine(to: handle)
            context.stroke(line, with: .color(Color(red: 0.83, green: 0.73, blue: 0.45)), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
            let knob = Path(ellipseIn: CGRect(x: handle.x - 8, y: handle.y - 8, width: 16, height: 16))
            context.fill(knob, with: .color(Color(red: 0.83, green: 0.73, blue: 0.45)))
            context.stroke(knob, with: .color(Color(red: 0.11, green: 0.12, blue: 0.2)), lineWidth: 1.5)
        }
    }

    private func handlePoints(_ item: SceneItem, _ size: CGSize) -> (CGPoint, CGPoint) {
        let shape = SceneGeometry.shape(item, entry(item))
        let center = viewport.screen(CGPoint(x: item.x, y: item.y), size)
        let reach = SceneGeometry.reach(shape, from: CGPoint(x: item.x, y: item.y)) * viewport.zoom + 22
        let t = item.rotation * .pi / 180
        return (center, CGPoint(x: center.x + cos(t) * reach, y: center.y - sin(t) * reach))
    }

    // MARK: Widok

    func fit() {
        var xs: [Double] = [], ys: [Double] = []
        if let lines = store.lines, lines.zakres.count == 4 {
            xs = [lines.zakres[0], lines.zakres[2]]; ys = [lines.zakres[1], lines.zakres[3]]
        } else {
            for part in store.payload?.plan?.parts ?? [] { for p in part.outline where p.count > 1 { xs.append(p[0]); ys.append(p[1]) } }
            for item in store.items { xs.append(item.x); ys.append(item.y) }
        }
        guard let x0 = xs.min(), let x1 = xs.max(), let y0 = ys.min(), let y1 = ys.max() else { return }
        let zoom = max(2, min(size.width / max(1, (x1 - x0) * 1.08), size.height / max(1, (y1 - y0) * 1.08)))
        viewport = CanvasViewport(cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, zoom: zoom)
    }

    private func fitIfNeeded() {
        guard !fitted, size.width > 200, store.payload != nil else { return }
        fitted = true
        fit()
    }

    // MARK: Gesty i klawisze

    private func hit(_ point: CGPoint) -> SceneItem? {
        let p = viewport.plan(point, size)
        return store.items.last { SceneGeometry.contains(SceneGeometry.shape($0, entry($0)), p) }
    }

    private var dragGesture: some Gesture {
        DragGesture(minimumDistance: 0, coordinateSpace: .local)
            .onChanged { value in
                if drag == nil {
                    focused = true
                    if let selected = store.items.first(where: { $0.id == store.selectedID }), store.canEdit {
                        let handle = handlePoints(selected, size).1
                        if hypot(value.startLocation.x - handle.x, value.startLocation.y - handle.y) < 12 {
                            drag = .rotate(id: selected.id, moved: false)
                        }
                    }
                    if drag == nil, let item = hit(value.startLocation) {
                        store.selectedID = item.id
                        drag = store.canEdit ? .move(id: item.id, start: viewport.plan(value.startLocation, size), origin: CGPoint(x: item.x, y: item.y), moved: false) : nil
                    }
                    if drag == nil && hit(value.startLocation) == nil {
                        drag = .pan(start: value.startLocation, origin: viewport, moved: false)
                    }
                }
                let flags = NSEvent.modifierFlags
                switch drag {
                case .pan(let start, let origin, _)?:
                    let dx = value.location.x - start.x, dy = value.location.y - start.y
                    viewport = CanvasViewport(cx: origin.cx - dx / origin.zoom, cy: origin.cy + dy / origin.zoom, zoom: viewport.zoom)
                    drag = .pan(start: start, origin: origin, moved: abs(dx) + abs(dy) > 3)
                case .move(let id, let start, let origin, _)?:
                    let at = viewport.plan(value.location, size)
                    let step = flags.contains(.option) ? 0.001 : 0.05
                    let x = ((origin.x + at.x - start.x) / step).rounded() * step
                    let y = ((origin.y + at.y - start.y) / step).rounded() * step
                    store.drag(store.items.map { $0.id == id ? moved($0, x: x, y: y) : $0 }, finished: false)
                    drag = .move(id: id, start: start, origin: origin, moved: true)
                case .rotate(let id, _)?:
                    let at = viewport.plan(value.location, size)
                    store.drag(store.items.map { item in
                        guard item.id == id else { return item }
                        var next = item
                        let angle = atan2(at.y - item.y, at.x - item.x) * 180 / .pi
                        let step = flags.contains(.shift) ? 1.0 : 15.0
                        next.rotation = SceneGeometry.normalize((angle / step).rounded() * step)
                        return next
                    }, finished: false)
                    drag = .rotate(id: id, moved: true)
                case nil:
                    break
                }
            }
            .onEnded { _ in
                switch drag {
                case .pan(_, _, let moved)?: if !moved { store.selectedID = nil }
                case .move(_, _, _, let moved)?, .rotate(_, let moved)?: if moved { store.drag(store.items, finished: true) }
                case nil: break
                }
                drag = nil
            }
    }

    private func moved(_ item: SceneItem, x: Double, y: Double) -> SceneItem {
        var next = item
        next.x = (x * 1000).rounded() / 1000
        next.y = (y * 1000).rounded() / 1000
        return next
    }

    private func keyPress(_ press: KeyPress) -> KeyPress.Result {
        guard let id = store.selectedID, store.canEdit else { return .ignored }
        let shift = press.modifiers.contains(.shift)
        switch press.key {
        case .delete, .deleteForward:
            store.remove(id)
        case "r", "R":
            store.update(id) { $0.rotation = SceneGeometry.normalize($0.rotation + (shift || press.characters == "R" ? -15 : 15)) }
        default:
            let step = shift ? 1.0 : 0.1
            let dx = press.key == .leftArrow ? -step : press.key == .rightArrow ? step : 0
            let dy = press.key == .upArrow ? step : press.key == .downArrow ? -step : 0
            guard dx != 0 || dy != 0 else { return .ignored }
            store.update(id) { $0.x = (($0.x + dx) * 1000).rounded() / 1000; $0.y = (($0.y + dy) * 1000).rounded() / 1000 }
        }
        return .handled
    }

    /// Środek widoku w układzie rzutu — tam pojawia się nowy element.
    var center: CGPoint { CGPoint(x: viewport.cx, y: viewport.cy) }
}
