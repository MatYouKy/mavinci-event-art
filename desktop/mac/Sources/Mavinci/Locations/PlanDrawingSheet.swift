import SwiftUI
import AppKit

// Lokalizacja → „Rzuty i układ sal” → „Podziel na sale” (rzut obiektu) albo „Obrys sali” (rzut sali) — u412, jak
// `PlanDrawingEditor.tsx` w CRM. Sale rysuje się na liniach rzutu: prostokąt (przeciągnij) albo wielokąt (klikaj narożniki;
// zamknij klikając pierwszy punkt, dwuklikiem albo Return). Punkty przyciągają się do końców linii rzutu i narożników innych
// sal (Option — bez przyciągania), Shift — krawędź pozioma albo pionowa. „Zaznacz”: przesuwanie sali i narożników, dwuklik na
// krawędzi — nowy narożnik, Option + klik na narożniku — usunięcie. Styki sal (do 0,6 m) — ściany przesuwne (odznaczenie —
// ściana stała). Zapis: `op=drawing` (serwer i wizualizator składają rzut z częściami i ścianami przesuwnymi).

/// Sala lokalizacji w edytorze podziału: nazwa i wymiary (nazwa nowej sali o pasujących wymiarach).
struct PlanDrawingRoom {
    let name: String
    let lengthM: Double?
    let widthM: Double?
}

@MainActor final class PlanDrawingModel: ObservableObject {
    enum Tool: Hashable { case select, rect, poly }

    @Published var parts: [PlanSplitPart]
    /// Pary sal ze ścianą stałą (pozostałe styki — przesuwne).
    @Published var fixed: Set<String>
    @Published var tool: Tool
    @Published var selected: Int?
    @Published var poly: [CGPoint] = []
    @Published var hover: CGPoint? = nil
    @Published var rubber: (start: CGPoint, end: CGPoint)? = nil
    @Published private(set) var lines: PlanLinesFile? = nil
    private(set) var paths: PlanLinePaths?
    private(set) var endpoints: [CGPoint] = []
    let roomName: String?
    let rooms: [PlanDrawingRoom]
    let linesURL: String?

    var roomMode: Bool { roomName != nil }

    init(parts: [PlanSplitPart], sliding: [[String]], rooms: [PlanDrawingRoom], roomName: String?, linesURL: String?) {
        let start = roomName.map { name in Array(parts.prefix(1)).map { PlanSplitPart(name: name, outline: $0.outline) } } ?? parts
        self.parts = start
        let known = Set(sliding.filter { $0.count == 2 }.map { RoomLayoutGeometry.pairKey($0[0], $0[1]) })
        fixed = Set(RoomLayoutGeometry.contacts(start.map { (key: $0.name, ring: $0.outline) }).map { RoomLayoutGeometry.pairKey($0.a, $0.b) }.filter { !known.contains($0) })
        tool = start.isEmpty ? .rect : .select
        selected = start.isEmpty ? nil : 0
        self.rooms = rooms
        self.roomName = roomName
        self.linesURL = linesURL
    }

    func load() async {
        guard lines == nil, let loaded = await PlanLinesLoader.load(linesURL) else { return }
        paths = PlanLinePaths(loaded)
        endpoints = RoomLayoutGeometry.endpoints(loaded)
        lines = loaded
    }

    var contacts: [PlanContact] { RoomLayoutGeometry.contacts(parts.map { (key: $0.name, ring: $0.outline) }) }

    var pairs: [PlanPair] { RoomLayoutGeometry.pairs(contacts) }

    func setSliding(_ key: String, _ on: Bool) {
        if on { fixed.remove(key) } else { fixed.insert(key) }
    }

    /// Punkt z przyciąganiem do narożników sal i końców linii rzutu (`tolerance` w metrach); Shift — w poziomie albo pionie.
    func snap(_ world: CGPoint, from: CGPoint?, skip: Int? = nil, tolerance: Double, shift: Bool, alt: Bool) -> CGPoint {
        var p = world
        if shift, let from {
            p = abs(world.x - from.x) >= abs(world.y - from.y) ? CGPoint(x: world.x, y: from.y) : CGPoint(x: from.x, y: world.y)
        }
        if alt { return p }
        let own = parts.enumerated().filter { $0.offset != skip }.flatMap { $0.element.outline }
        guard let found = RoomLayoutGeometry.nearest(own, to: p, within: tolerance) ?? RoomLayoutGeometry.nearest(endpoints, to: p, within: tolerance)
        else { return p }
        if shift, let from { return p.x == from.x ? CGPoint(x: from.x, y: found.y) : CGPoint(x: found.x, y: from.y) }
        return found
    }

    /// Nowa sala (rzut sali — zastępuje obrys); nazwa: wolna sala o wymiarach jak obrys (do 3%), inaczej pierwsza wolna.
    func addPart(_ outline: PlanRing) {
        guard abs(RoomLayoutGeometry.area(outline)) >= RoomLayoutGeometry.minArea else { return }
        if let roomName {
            parts = [PlanSplitPart(name: roomName, outline: outline)]
            selected = 0
            tool = .select
            return
        }
        guard parts.count < RoomLayoutGeometry.maxParts, let b = RoomLayoutGeometry.bounds([outline]) else { return }
        let used = Set(parts.map { RoomLayoutGeometry.nameKey($0.name) })
        let drawn = [Double(b.width), Double(b.height)].sorted()
        func close(_ a: Double, _ c: Double) -> Bool { abs(a - c) <= 0.03 * max(a, c) }
        let sized = rooms.first { room in
            guard !used.contains(RoomLayoutGeometry.nameKey(room.name)), let l = room.lengthM, let w = room.widthM else { return false }
            let dims = [l, w].sorted()
            return close(dims[0], drawn[0]) && close(dims[1], drawn[1])
        }
        let name = sized?.name ?? rooms.first { !used.contains(RoomLayoutGeometry.nameKey($0.name)) }?.name ?? "Sala \(parts.count + 1)"
        parts.append(PlanSplitPart(name: name, outline: outline))
        selected = parts.count - 1
        tool = .select
    }

    func closePoly() {
        if poly.count >= 3 { addPart(Array(poly.prefix(RoomLayoutGeometry.maxOutlinePoints))) }
        poly = []
    }

    func removePart(_ index: Int) {
        guard parts.indices.contains(index) else { return }
        parts.remove(at: index)
        selected = nil
    }

    func outlineFromPlan() {
        guard let r = RoomLayoutGeometry.wallsInnerRect(lines) else { return }
        addPart(RoomLayoutGeometry.rect(Double(r.minX), Double(r.minY), Double(r.maxX), Double(r.maxY)))
    }

    var problems: [String] {
        var list: [String] = []
        let names = parts.map { RoomLayoutGeometry.nameKey(RoomLayoutGeometry.cleanName($0.name)) }
        if names.contains(where: \.isEmpty) { list.append("Każda sala musi mieć nazwę.") }
        if Set(names).count != names.count { list.append("Nazwy sal na rzucie nie mogą się powtarzać.") }
        if roomMode && parts.isEmpty { list.append("Narysuj obrys sali.") }
        return list
    }

    /// Treść `drawing` dla `op=drawing`.
    var payload: JSONValue {
        let cleaned = parts.map { part in
            JSONValue.object([
                "name": .string(RoomLayoutGeometry.cleanName(part.name)),
                "outline": .array(part.outline.map { .array([.number(RoomLayoutGeometry.round(Double($0.x))), .number(RoomLayoutGeometry.round(Double($0.y)))]) }),
            ])
        }
        let sliding = pairs.filter { !fixed.contains($0.id) }.map {
            JSONValue.array([.string(RoomLayoutGeometry.cleanName($0.a)), .string(RoomLayoutGeometry.cleanName($0.b))])
        }
        return .object(["parts": .array(cleaned), "sliding": .array(sliding)])
    }
}

/// Płótno edytora podziału / obrysu.
final class PlanDrawingCanvasNSView: PlanCanvasNSView {
    let model: PlanDrawingModel
    private enum Drag { case rect(CGPoint), part(index: Int, start: CGPoint, outline: PlanRing), vertex(index: Int, vertex: Int) }
    private var drag: Drag?
    private let snapPx: CGFloat = 10
    private let handlePx: CGFloat = 7

    init(model: PlanDrawingModel) {
        self.model = model
        super.init(frame: .zero)
        observe(model)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func readyToFit() -> Bool { model.linesURL == nil || model.lines != nil }

    override func worldExtent() -> CGRect? {
        var rings = model.parts.map(\.outline)
        if let z = model.lines?.zakres, z.count == 4 { rings.append(RoomLayoutGeometry.rect(z[0], z[1], z[2], z[3])) }
        return RoomLayoutGeometry.bounds(rings)
    }

    private var tolerance: Double { Double(snapPx / scale) }
    private var shift: Bool { NSEvent.modifierFlags.contains(.shift) }
    private var alt: Bool { NSEvent.modifierFlags.contains(.option) }

    override func drawContent(_ ctx: CGContext) {
        if let paths = model.paths { strokePlan(ctx, paths) }
        for (i, part) in model.parts.enumerated() {
            let color = PlanColors.part(i)
            let path = screenPath(part.outline)
            ctx.addPath(path)
            ctx.setFillColor(color.withAlphaComponent(0.2).cgColor)
            ctx.fillPath()
            ctx.addPath(path)
            ctx.setStrokeColor(color.cgColor)
            ctx.setLineWidth(i == model.selected ? 2.5 : 1.5)
            ctx.strokePath()
            if let b = RoomLayoutGeometry.bounds([part.outline]) {
                let c = toScreen(CGPoint(x: b.midX, y: b.midY))
                label(part.name, at: CGPoint(x: c.x, y: c.y - 7), size: 13, weight: .semibold)
                label("\(RoomLayoutGeometry.metres(abs(RoomLayoutGeometry.area(part.outline)), 1)) m²", at: CGPoint(x: c.x, y: c.y + 9), size: 12, color: .darkGray)
            }
            if i == model.selected && model.tool == .select {
                for p in part.outline {
                    let s = toScreen(p)
                    let r = CGRect(x: s.x - 4, y: s.y - 4, width: 8, height: 8)
                    ctx.setFillColor(NSColor.white.cgColor)
                    ctx.fill(r)
                    ctx.setStrokeColor(PlanColors.ink.cgColor)
                    ctx.setLineWidth(1.5)
                    ctx.stroke(r)
                }
            }
        }
        for c in model.contacts {
            let slides = !model.fixed.contains(RoomLayoutGeometry.pairKey(c.a, c.b))
            ctx.move(to: toScreen(CGPoint(x: c.segment[0], y: c.segment[1])))
            ctx.addLine(to: toScreen(CGPoint(x: c.segment[2], y: c.segment[3])))
            ctx.setLineDash(phase: 0, lengths: slides ? [8, 5] : [])
            ctx.setLineWidth(3)
            ctx.setStrokeColor((slides ? PlanColors.sliding : PlanColors.fixed).cgColor)
            ctx.strokePath()
            ctx.setLineDash(phase: 0, lengths: [])
        }
        if let rubber = model.rubber {
            let r = RoomLayoutGeometry.rect(Double(min(rubber.start.x, rubber.end.x)), Double(min(rubber.start.y, rubber.end.y)),
                                            Double(max(rubber.start.x, rubber.end.x)), Double(max(rubber.start.y, rubber.end.y)))
            ctx.addPath(screenPath(r))
            ctx.setLineDash(phase: 0, lengths: [6, 4])
            ctx.setStrokeColor(PlanColors.ink.cgColor)
            ctx.setLineWidth(1.5)
            ctx.strokePath()
            ctx.setLineDash(phase: 0, lengths: [])
            let corner = toScreen(CGPoint(x: max(rubber.start.x, rubber.end.x), y: max(rubber.start.y, rubber.end.y)))
            let size = "\(RoomLayoutGeometry.metres(abs(Double(rubber.end.x - rubber.start.x)))) × \(RoomLayoutGeometry.metres(abs(Double(rubber.end.y - rubber.start.y)))) m"
            label(size, at: CGPoint(x: corner.x + 50, y: corner.y - 10), size: 12)
        }
        if !model.poly.isEmpty {
            ctx.addPath(screenPath(model.poly + (model.hover.map { [$0] } ?? []), close: false))
            ctx.setStrokeColor(PlanColors.ink.cgColor)
            ctx.setLineWidth(1.5)
            ctx.strokePath()
            for p in model.poly {
                let s = toScreen(p)
                ctx.setFillColor(PlanColors.part(0).cgColor)
                ctx.fill(CGRect(x: s.x - 3, y: s.y - 3, width: 6, height: 6))
            }
        }
        if let hover = model.hover, model.tool != .select {
            let s = toScreen(hover)
            ctx.setStrokeColor(NSColor.systemRed.cgColor)
            ctx.setLineWidth(1)
            ctx.strokeEllipse(in: CGRect(x: s.x - 5, y: s.y - 5, width: 10, height: 10))
        }
    }

    private func hitVertex(_ screen: CGPoint) -> Int? {
        guard let selected = model.selected, model.parts.indices.contains(selected) else { return nil }
        return model.parts[selected].outline.firstIndex { p in
            let s = toScreen(p)
            return abs(s.x - screen.x) <= handlePx && abs(s.y - screen.y) <= handlePx
        }
    }

    override func pointerDown(_ world: CGPoint, screen: CGPoint, event: NSEvent) -> Bool {
        switch model.tool {
        case .rect:
            let p = model.snap(world, from: nil, tolerance: tolerance, shift: false, alt: alt)
            drag = .rect(p)
            model.rubber = (p, p)
            return true
        case .poly:
            let p = model.snap(world, from: model.poly.last, tolerance: tolerance, shift: shift, alt: alt)
            if model.poly.count >= 3 {
                let first = toScreen(model.poly[0])
                if hypot(first.x - screen.x, first.y - screen.y) <= snapPx {
                    model.closePoly()
                    return true
                }
            }
            if model.poly.count < RoomLayoutGeometry.maxOutlinePoints { model.poly.append(p) }
            return true
        case .select:
            if let vertex = hitVertex(screen), let selected = model.selected {
                if alt {
                    if model.parts[selected].outline.count > 3 { model.parts[selected].outline.remove(at: vertex) }
                    return true
                }
                drag = .vertex(index: selected, vertex: vertex)
                return true
            }
            if let hit = model.parts.indices.reversed().first(where: { RoomLayoutGeometry.inside(model.parts[$0].outline, world) }) {
                model.selected = hit
                drag = .part(index: hit, start: world, outline: model.parts[hit].outline)
                return true
            }
            model.selected = nil
            return false
        }
    }

    override func pointerDragged(_ world: CGPoint, screen: CGPoint, event: NSEvent) {
        switch drag {
        case .rect(let start):
            let end = model.snap(world, from: nil, tolerance: tolerance, shift: false, alt: alt)
            model.rubber = (start, end)
            model.hover = end
        case .part(let index, let start, let outline):
            guard model.parts.indices.contains(index) else { return }
            let dx = world.x - start.x, dy = world.y - start.y
            model.parts[index].outline = outline.map { CGPoint(x: $0.x + dx, y: $0.y + dy) }
        case .vertex(let index, let vertex):
            guard model.parts.indices.contains(index), model.parts[index].outline.indices.contains(vertex) else { return }
            let outline = model.parts[index].outline
            let previous = outline[(vertex - 1 + outline.count) % outline.count]
            model.parts[index].outline[vertex] = model.snap(world, from: previous, skip: index, tolerance: tolerance, shift: shift, alt: alt)
        case nil:
            break
        }
    }

    override func pointerUp(_ world: CGPoint, screen: CGPoint, event: NSEvent) {
        if case .rect = drag, let rubber = model.rubber {
            let x0 = Double(min(rubber.start.x, rubber.end.x)), y0 = Double(min(rubber.start.y, rubber.end.y))
            let x1 = Double(max(rubber.start.x, rubber.end.x)), y1 = Double(max(rubber.start.y, rubber.end.y))
            if x1 - x0 >= 0.3 && y1 - y0 >= 0.3 { model.addPart(RoomLayoutGeometry.rect(x0, y0, x1, y1)) }
            model.rubber = nil
            model.hover = nil
        }
        drag = nil
    }

    override func pointerMoved(_ world: CGPoint, screen: CGPoint, event: NSEvent) {
        guard model.tool != .select else { return }
        model.hover = model.snap(world, from: model.tool == .poly ? model.poly.last : nil, tolerance: tolerance, shift: shift, alt: alt)
    }

    override func pointerExited() { model.hover = nil }

    override func doubleClick(_ world: CGPoint, screen: CGPoint, event: NSEvent) {
        if model.tool == .poly {
            model.closePoly()
            return
        }
        guard model.tool == .select, let selected = model.selected, model.parts.indices.contains(selected) else { return }
        let outline = model.parts[selected].outline
        guard outline.count < RoomLayoutGeometry.maxOutlinePoints else { return }
        // Nowy narożnik na najbliższej krawędzi zaznaczonej sali.
        var best = -1
        var bestD = tolerance
        for k in outline.indices {
            let a = outline[k], b = outline[(k + 1) % outline.count]
            let len2 = Double((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y))
            let t = len2 > 0 ? max(0, min(1, Double((world.x - a.x) * (b.x - a.x) + (world.y - a.y) * (b.y - a.y)) / len2)) : 0
            let d = hypot(Double(world.x - a.x) - t * Double(b.x - a.x), Double(world.y - a.y) - t * Double(b.y - a.y))
            if d < bestD { bestD = d; best = k }
        }
        if best >= 0 { model.parts[selected].outline.insert(world, at: best + 1) }
    }

    override func key(_ event: NSEvent) -> Bool {
        switch event.keyCode {
        case 53: // Esc
            if !model.poly.isEmpty { model.poly = [] } else { model.tool = .select }
        case 36, 76: // Return
            guard model.tool == .poly else { return false }
            model.closePoly()
        case 51, 117: // Backspace, Delete
            if model.tool == .poly && !model.poly.isEmpty {
                model.poly.removeLast()
            } else if model.tool == .select, let selected = model.selected, !model.roomMode {
                model.removePart(selected)
            } else {
                return false
            }
        default:
            return false
        }
        return true
    }
}

struct PlanDrawingSheet: View {
    @StateObject var model: PlanDrawingModel
    let title: String
    /// Zapis na serwerze; `true` — zamknij okno.
    let onSave: (JSONValue) async -> Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var saving = false
    @State private var canvas: PlanDrawingCanvasNSView?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text(title).font(.title2.weight(.light))
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction).disabled(saving)
                Button(model.roomMode ? "Zapisz obrys" : "Zapisz podział") { save() }
                    .buttonStyle(.borderedProminent).disabled(saving || !model.problems.isEmpty)
            }
            .padding(14)
            Divider()
            HStack(spacing: 0) {
                ZStack(alignment: .bottomLeading) {
                    PlanCanvasRepresentable { () -> PlanDrawingCanvasNSView in
                        let view = PlanDrawingCanvasNSView(model: model)
                        DispatchQueue.main.async { canvas = view }
                        return view
                    }
                    if model.linesURL != nil && model.lines == nil {
                        Text("Wczytuję linie rzutu…").padding(8).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8)).padding(14)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    }
                    Button("Dopasuj widok", systemImage: "arrow.up.left.and.arrow.down.right") { canvas?.fit() }.padding(14)
                }
                Divider()
                sidebar.frame(width: 330)
            }
        }
        .frame(minWidth: 1100, minHeight: 720)
        .task { await model.load(); canvas?.fitIfNeeded() }
    }

    private var sidebar: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Picker("Narzędzie", selection: Binding(get: { model.tool }, set: { model.tool = $0; model.poly = [] })) {
                    Label("Zaznacz", systemImage: "cursorarrow").tag(PlanDrawingModel.Tool.select)
                    Label("Prostokąt", systemImage: "rectangle").tag(PlanDrawingModel.Tool.rect)
                    Label("Wielokąt", systemImage: "pentagon").tag(PlanDrawingModel.Tool.poly)
                }
                .pickerStyle(.segmented).labelsHidden()
                Text(hint + " Punkty przyciągają się do końców linii rzutu (Option — bez przyciągania), Shift — krawędź pozioma albo pionowa. Kółko albo szczypanie — powiększenie, prawy przycisk albo puste miejsce — przesuwanie.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if model.roomMode {
                    Button("Obrys z rzutu (wnętrze ścian)", systemImage: "rectangle.dashed") { model.outlineFromPlan() }.disabled(model.lines == nil)
                }
                Text(model.roomMode ? "Obrys sali" : "Sale na rzucie (\(model.parts.count))").font(.headline).foregroundStyle(theme.accent)
                if model.parts.isEmpty {
                    Text(model.roomMode ? "Narysuj obrys sali na rzucie." : "Narysuj sale na rzucie — prostokątem albo wielokątem.").foregroundStyle(.secondary)
                }
                ForEach(model.parts.indices, id: \.self) { i in partRow(i) }
                if !model.roomMode {
                    Text("Styki sal").font(.headline).foregroundStyle(theme.accent)
                    if model.pairs.isEmpty {
                        Text("Sale, które stykają się krawędziami (do 0,6 m), pojawią się tu — zaznacz ścianę przesuwną, jeśli da się je połączyć.")
                            .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(model.pairs) { pair in
                        Toggle(isOn: Binding(get: { !model.fixed.contains(pair.id) }, set: { model.setSliding(pair.id, $0) })) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text("\(pair.a) | \(pair.b)")
                                Text("\(RoomLayoutGeometry.metres(pair.length)) m, odstęp \(RoomLayoutGeometry.metres(pair.gap)) m — \(model.fixed.contains(pair.id) ? "ściana stała" : "ściana przesuwna")")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .toggleStyle(.checkbox)
                    }
                }
                ForEach(model.problems, id: \.self) { Label($0, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange) }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var hint: String {
        switch model.tool {
        case .rect: return "Przeciągnij po rzucie od narożnika do narożnika sali (wnętrze, od ściany do ściany)."
        case .poly: return "Klikaj kolejne narożniki sali. Zamknij obrys klikając pierwszy punkt, dwuklikiem albo Return; Delete — cofnij punkt, Esc — przerwij."
        case .select: return "Przeciągnij salę albo jej narożnik. Dwuklik na krawędzi — nowy narożnik, Option + klik na narożniku — usuń go."
        }
    }

    @ViewBuilder private func partRow(_ i: Int) -> some View {
        if model.parts.indices.contains(i) {
            let part = model.parts[i]
            let known = Set(model.rooms.map { RoomLayoutGeometry.nameKey($0.name) })
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    RoundedRectangle(cornerRadius: 2).fill(Color(nsColor: PlanColors.part(i))).frame(width: 12, height: 12)
                    if model.roomMode {
                        Text(part.name)
                    } else {
                        TextField("Nazwa sali", text: Binding(get: { model.parts.indices.contains(i) ? model.parts[i].name : "" },
                                                            set: { if model.parts.indices.contains(i) { model.parts[i].name = String($0.prefix(150)) } }))
                        Menu {
                            ForEach(model.rooms.map(\.name), id: \.self) { name in Button(name) { model.parts[i].name = name } }
                        } label: { Image(systemName: "list.bullet") }
                            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Nazwa z sal lokalizacji")
                        Button { model.removePart(i) } label: { Image(systemName: "trash") }.buttonStyle(.borderless).help("Usuń salę z rzutu")
                    }
                }
                Text("\(RoomLayoutGeometry.metres(abs(RoomLayoutGeometry.area(part.outline)), 1)) m² · \(part.outline.count) narożniki")
                    .font(.caption).foregroundStyle(.secondary)
                if !model.roomMode && !known.contains(RoomLayoutGeometry.nameKey(RoomLayoutGeometry.cleanName(part.name))) {
                    Text("Brak sali o tej nazwie w lokalizacji — dopasowanie po nazwie.").font(.caption).foregroundStyle(.orange)
                }
                if !RoomLayoutGeometry.isConvex(part.outline) {
                    Text("Obrys niewypukły — w MAPP 3D strefa predykcji ma być wypukła.").font(.caption).foregroundStyle(.orange)
                }
            }
            .padding(10)
            .background(RoundedRectangle(cornerRadius: 8).strokeBorder(i == model.selected ? theme.accent : Color.secondary.opacity(0.25)))
            .contentShape(Rectangle())
            .onTapGesture { model.selected = i; model.tool = .select }
        }
    }

    private func save() {
        guard model.problems.isEmpty else { return }
        saving = true
        Task {
            let done = await onSave(model.payload)
            saving = false
            if done { dismiss() }
        }
    }
}
