import SwiftUI
import AppKit

// Lokalizacja → „Rzuty i układ sal” → „Nowy układ sal” / „Edytuj układ” (u412), jak `RoomLayoutEditor.tsx` w CRM: sale
// lokalizacji (rzut sali albo prostokąt z wymiarów) ustawia się obok siebie jak w obiekcie. Przeciąganie sali przyciąga ją
// krawędzią do innej sali (w odstępie „Grubość ściany między salami”) albo do jednej linii z nią i wyrównuje narożniki
// (Option — bez przyciągania); strzałki — 1 cm (Shift — 10 cm), R — obrót o 90°. Styki sal — ściany przesuwne (kliknięcie
// styku albo pole na liście — ściana stała). Zapis: `op=layout` — wizualizator składa z układu rzut obiektu z częściami sal.
// Od u421 (jak w CRM): sale z jednego pliku (matryca kilku sal) stoją jak na matrycy i przesuwają się razem; sala z matrycy styka
// się z inną tylko na swoim przejściu; „Połącz z …” stawia salę z drugiej matrycy przejściem do przejścia (wyrównanie przy
// drzwiach o tym samym opisie, np. „taras”, albo do środka — do zmiany).

/// Sala lokalizacji w edytorze układu.
struct RoomLayoutRoom: Identifiable {
    let id: String
    let name: String
    /// Obrys w układzie rzutu sali; bez rzutu — prostokąt z wymiarów (długość wzdłuż X); `nil` — brak rzutu i wymiarów.
    let outline: PlanRing?
    let linesURL: String?
    let hasPlan: Bool
    /// Sale z jednego pliku (wspólny układ rzutu); bez rzutu — identyfikator sali.
    let group: String
    /// Przejścia z matrycy (w układzie rzutu sali); `nil` — rzut bez tych danych.
    let passages: [PlanPassage]?
    let doors: [PlanDoor]
    /// Rzut wgrany do tej sali (`false` — z rzutu sali `from`).
    let own: Bool
    let from: String?
}

/// Ostatnie łączenie przejściem — do zmiany wyrównania.
struct RoomJoinState: Equatable {
    let fixed: String
    let fixedPassage: Int
    let moving: String
    let movingPassage: Int
    var align: PassageAlign
    var word: String?
}

@MainActor final class RoomLayoutModel: ObservableObject {
    let rooms: [RoomLayoutRoom]
    let layoutID: String?
    @Published var placed: [PlanLayoutRoom]
    @Published var fixed: Set<String>
    @Published var gap: Double
    @Published var name: String
    @Published var selected: String? = nil
    @Published private(set) var paths: [String: PlanLinePaths] = [:]
    @Published var join: RoomJoinState?

    init(rooms: [RoomLayoutRoom], layoutID: String?, name: String, placed: [PlanLayoutRoom], sliding: [[String]], gap: Double) {
        self.rooms = rooms
        self.layoutID = layoutID
        self.name = name
        self.gap = gap
        let valid = placed.filter { entry in rooms.contains { $0.id == entry.roomId && $0.outline != nil } }
        self.placed = valid
        let known = Set(sliding.filter { $0.count == 2 }.map { RoomLayoutGeometry.pairKey($0[0], $0[1]) })
        var rings: [(key: String, ring: PlanRing)] = []
        var passages: [String: [[Double]]] = [:]
        for entry in valid {
            guard let room = rooms.first(where: { $0.id == entry.roomId }), let outline = room.outline else { continue }
            let centre = RoomLayoutGeometry.centre(outline), offset = CGPoint(x: entry.x, y: entry.y)
            rings.append((key: entry.roomId, ring: RoomLayoutGeometry.place(outline, rotation: entry.rotation, centre: centre, offset: offset)))
            if let list = room.passages {
                passages[entry.roomId] = list.map { RoomLayoutGeometry.place($0.segment, rotation: entry.rotation, centre: centre, offset: offset) }
            }
        }
        fixed = Set(RoomLayoutGeometry.contacts(rings, passages: passages).map { RoomLayoutGeometry.pairKey($0.a, $0.b) }.filter { !known.contains($0) })
    }

    func load() async {
        // Sale z jednego pliku mają wspólne linie — każdy plik raz.
        var loaded: [String: PlanLinePaths] = [:]
        for room in rooms {
            guard let address = room.linesURL, paths[room.id] == nil else { continue }
            if let found = loaded[address] {
                paths[room.id] = found
                continue
            }
            guard let lines = await PlanLinesLoader.load(address) else { continue }
            let made = PlanLinePaths(lines)
            loaded[address] = made
            paths[room.id] = made
        }
    }

    func group(_ id: String) -> String { room(id)?.group ?? id }

    /// Przejścia sali w układzie (`nil` — sala bez danych o przejściach).
    func passages(_ entry: PlanLayoutRoom) -> [[Double]]? {
        guard let info = room(entry.roomId), let list = info.passages, let outline = info.outline else { return nil }
        let centre = RoomLayoutGeometry.centre(outline), offset = CGPoint(x: entry.x, y: entry.y)
        return list.map { RoomLayoutGeometry.place($0.segment, rotation: entry.rotation, centre: centre, offset: offset) }
    }

    func room(_ id: String) -> RoomLayoutRoom? { rooms.first { $0.id == id } }

    func ring(_ entry: PlanLayoutRoom, x: Double? = nil, y: Double? = nil) -> PlanRing? {
        guard let outline = room(entry.roomId)?.outline else { return nil }
        return RoomLayoutGeometry.place(outline, rotation: entry.rotation, centre: RoomLayoutGeometry.centre(outline), offset: CGPoint(x: x ?? entry.x, y: y ?? entry.y))
    }

    var rings: [(key: String, ring: PlanRing)] {
        placed.compactMap { entry in ring(entry).map { (key: entry.roomId, ring: $0) } }
    }

    var contacts: [PlanContact] {
        var map: [String: [[Double]]] = [:]
        for entry in placed { if let list = passages(entry) { map[entry.roomId] = list } }
        return RoomLayoutGeometry.contacts(rings, passages: map)
    }
    var pairs: [PlanPair] { RoomLayoutGeometry.pairs(contacts) }
    var fallbackName: String {
        let names = placed.compactMap { room($0.roomId)?.name }
        if names.count == 1 { return names[0] }
        if names.count > 1 { return String((names.dropLast().joined(separator: ", ") + " i " + names[names.count - 1]).prefix(200)) }
        return "Układ sal"
    }

    func toggle(_ key: String) {
        if fixed.contains(key) { fixed.remove(key) } else { fixed.insert(key) }
    }

    /// Położenie albo obrót sali; sale z tego samego pliku — razem (przesunięcie, obrót wokół środka tej sali).
    func update(_ id: String, x: Double? = nil, y: Double? = nil, rotation: Double? = nil) {
        guard let entry = placed.first(where: { $0.roomId == id }) else { return }
        let key = group(id)
        let dx = (x ?? entry.x) - entry.x, dy = (y ?? entry.y) - entry.y
        let turn = rotation.map { $0 - entry.rotation } ?? 0
        let pivot = CGPoint(x: entry.x, y: entry.y)
        for i in placed.indices where group(placed[i].roomId) == key {
            let at = turn != 0 ? RoomLayoutGeometry.place(CGPoint(x: placed[i].x, y: placed[i].y), rotation: turn, centre: pivot, offset: pivot)
                : CGPoint(x: placed[i].x, y: placed[i].y)
            placed[i].x = RoomLayoutGeometry.round(Double(at.x) + dx)
            placed[i].y = RoomLayoutGeometry.round(Double(at.y) + dy)
            placed[i].rotation = RoomLayoutGeometry.normalizeRotation(placed[i].rotation + turn)
        }
    }

    /// Przesunięcie grupy od położeń z początku przeciągania.
    func move(origins: [String: CGPoint], dx: Double, dy: Double) {
        for i in placed.indices {
            guard let o = origins[placed[i].roomId] else { continue }
            placed[i].x = RoomLayoutGeometry.round(Double(o.x) + dx)
            placed[i].y = RoomLayoutGeometry.round(Double(o.y) + dy)
        }
    }

    /// Położenie nowej sali: jak na wspólnym pliku z salą już w układzie, inaczej po prawej stronie dotychczasowych.
    private func newEntry(_ id: String, _ list: [PlanLayoutRoom]) -> PlanLayoutRoom? {
        guard let outline = room(id)?.outline, let b = RoomLayoutGeometry.bounds([outline]) else { return nil }
        if let mate = list.first(where: { $0.roomId != id && group($0.roomId) == group(id) }), let mateOutline = room(mate.roomId)?.outline {
            let at = RoomLayoutGeometry.place(RoomLayoutGeometry.centre(outline), rotation: mate.rotation, centre: RoomLayoutGeometry.centre(mateOutline),
                                              offset: CGPoint(x: mate.x, y: mate.y))
            return PlanLayoutRoom(roomId: id, x: RoomLayoutGeometry.round(Double(at.x)), y: RoomLayoutGeometry.round(Double(at.y)), rotation: mate.rotation)
        }
        let all = RoomLayoutGeometry.bounds(list.compactMap { ring($0) })
        let x = all.map { Double($0.maxX) + 1 + Double(b.width) / 2 } ?? 0
        let y = all.map { Double($0.midY) } ?? 0
        return PlanLayoutRoom(roomId: id, x: (x * 100).rounded() / 100, y: (y * 100).rounded() / 100, rotation: 0)
    }

    /// Nowa sala w układzie.
    func add(_ id: String) {
        guard placed.count < RoomLayoutGeometry.maxRooms, !placed.contains(where: { $0.roomId == id }), let entry = newEntry(id, placed) else { return }
        placed.append(entry)
        selected = id
    }

    func remove(_ id: String) {
        placed.removeAll { $0.roomId == id }
        if selected == id { selected = nil }
        if let join, join.fixed == id || join.moving == id { self.join = nil }
    }

    // MARK: Łączenie przejściem (u421)

    /// Przejście sali `partner` z powrotem do sali `id` (indeks).
    func passageBack(_ partner: RoomLayoutRoom, to id: String) -> Int? {
        let name = room(id)?.name ?? ""
        return partner.passages?.firstIndex { RoomLayoutGeometry.nameMatches(name, $0.to) }
    }

    /// Przejście do sali z tego samego pliku (podział) — nie do łączenia.
    func internalPassage(_ id: String, _ passage: PlanPassage) -> Bool {
        rooms.contains { group($0.id) == group(id) && RoomLayoutGeometry.nameMatches($0.name, passage.to) }
    }

    /// Sale, do których prowadzi przejście (nazwa sali albo jej początek), najpierw te z przejściem z powrotem.
    func partners(_ id: String, _ passage: PlanPassage) -> [RoomLayoutRoom] {
        let named = rooms.filter { $0.id != id && group($0.id) != group(id) && $0.outline != nil && RoomLayoutGeometry.nameMatches($0.name, passage.to) }
        let back = named.filter { passageBack($0, to: id) != nil }
        return back.isEmpty ? named : back
    }

    /// Druga sala (z grupą) obrócona i przesunięta: przejście naprzeciw przejścia sali `fixed` (`joinPassage`).
    func runJoin(fixed: String, fixedPassage: Int, moving: String, movingPassage: Int, align: PassageAlign) {
        var list = placed
        if !list.contains(where: { $0.roomId == moving }) {
            guard list.count < RoomLayoutGeometry.maxRooms, let entry = newEntry(moving, list) else { return }
            list.append(entry)
        }
        guard let fEntry = list.first(where: { $0.roomId == fixed }), let mEntry = list.first(where: { $0.roomId == moving }),
              let fRoom = room(fixed), let mRoom = room(moving), let fo = fRoom.outline, let mo = mRoom.outline,
              let fps = fRoom.passages, fps.indices.contains(fixedPassage), let mps = mRoom.passages, mps.indices.contains(movingPassage),
              let fRing = ring(fEntry), let mRing = ring(mEntry) else { return }
        let fp = fps[fixedPassage], mp = mps[movingPassage]
        func placer(_ e: PlanLayoutRoom, _ o: PlanRing) -> ([Double]) -> [Double] {
            let centre = RoomLayoutGeometry.centre(o), offset = CGPoint(x: e.x, y: e.y)
            return { RoomLayoutGeometry.place($0, rotation: e.rotation, centre: centre, offset: offset) }
        }
        let fPlace = placer(fEntry, fo), mPlace = placer(mEntry, mo)
        let fDoors = fRoom.doors.map { PlanDoor(label: $0.label, segment: fPlace($0.segment)) }
        let mDoors = mRoom.doors.map { PlanDoor(label: $0.label, segment: mPlace($0.segment)) }
        let result = RoomLayoutGeometry.joinPassage(fixed: (ring: fRing, segment: fPlace(fp.segment), doors: fDoors),
                                                    moving: (ring: mRing, segment: mPlace(mp.segment), doors: mDoors), gap: gap, align: align)
        let key = group(moving)
        placed = list.map { group($0.roomId) == key ? RoomLayoutGeometry.apply(result, to: $0) : $0 }
        selected = fixed
        join = RoomJoinState(fixed: fixed, fixedPassage: fixedPassage, moving: moving, movingPassage: movingPassage, align: result.align, word: result.word)
    }

    /// Treść `drawing` dla `op=layout`.
    var payload: JSONValue {
        .object([
            "rooms": .array(placed.map { .object(["roomId": .string($0.roomId), "x": .number($0.x), "y": .number($0.y), "rotation": .number($0.rotation)]) }),
            "sliding": .array(pairs.filter { !fixed.contains($0.id) }.map { .array([.string($0.a), .string($0.b)]) }),
            "gap": .number(gap),
        ])
    }
}

/// Płótno układu sal.
final class RoomLayoutCanvasNSView: PlanCanvasNSView {
    let model: RoomLayoutModel
    private var drag: (id: String, start: CGPoint, x: Double, y: Double, origins: [String: CGPoint])?
    private let snapPx: CGFloat = 14

    init(model: RoomLayoutModel) {
        self.model = model
        super.init(frame: .zero)
        observe(model)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func worldExtent() -> CGRect? { RoomLayoutGeometry.bounds(model.rings.map(\.ring)) }

    override func fit(margin: CGFloat = 60) { super.fit(margin: margin) }

    override func drawContent(_ ctx: CGContext) {
        // Siatka co 1 m (co 5 m przy małym powiększeniu).
        let step: CGFloat = scale < 8 ? 5 : 1
        let a = toWorld(.zero), b = toWorld(CGPoint(x: bounds.width, y: bounds.height))
        ctx.setStrokeColor(PlanColors.grid.cgColor)
        ctx.setLineWidth(1)
        var x = (a.x / step).rounded(.up) * step
        while x <= b.x { let s = toScreen(CGPoint(x: x, y: 0)); ctx.move(to: CGPoint(x: s.x, y: 0)); ctx.addLine(to: CGPoint(x: s.x, y: bounds.height)); x += step }
        var y = (b.y / step).rounded(.up) * step
        while y <= a.y { let s = toScreen(CGPoint(x: 0, y: y)); ctx.move(to: CGPoint(x: 0, y: s.y)); ctx.addLine(to: CGPoint(x: bounds.width, y: s.y)); y += step }
        ctx.strokePath()
        var drawn = Set<String>()
        for (i, entry) in model.placed.enumerated() {
            guard let ring = model.ring(entry), let room = model.room(entry.roomId), let outline = room.outline else { continue }
            let color = PlanColors.part(i)
            let path = screenPath(ring)
            ctx.addPath(path)
            ctx.setFillColor(color.withAlphaComponent(0.18).cgColor)
            ctx.fillPath()
            // Linie pliku raz na grupę (sale z jednej matrycy mają wspólny rysunek).
            if let paths = model.paths[entry.roomId], drawn.insert(model.group(entry.roomId)).inserted {
                strokePlan(ctx, paths, place: (entry.rotation, RoomLayoutGeometry.centre(outline), CGPoint(x: entry.x, y: entry.y)), alpha: 0.9)
            }
            ctx.addPath(path)
            ctx.setStrokeColor((entry.roomId == model.selected ? PlanColors.ink : color).cgColor)
            ctx.setLineWidth(entry.roomId == model.selected ? 3 : 1.8)
            ctx.strokePath()
            if let b = RoomLayoutGeometry.bounds([outline]) {
                let c = toScreen(CGPoint(x: entry.x, y: entry.y))
                label(room.name, at: CGPoint(x: c.x, y: c.y - 7), size: 13, weight: .semibold)
                let rotation = entry.rotation == 0 ? "" : " · \(RoomLayoutGeometry.metres(entry.rotation, 1))°"
                label("\(RoomLayoutGeometry.metres(Double(b.width))) × \(RoomLayoutGeometry.metres(Double(b.height))) m\(rotation)", at: CGPoint(x: c.x, y: c.y + 9), size: 12, color: .darkGray)
            }
        }
        for c in model.contacts {
            let slides = !model.fixed.contains(RoomLayoutGeometry.pairKey(c.a, c.b))
            ctx.move(to: toScreen(CGPoint(x: c.segment[0], y: c.segment[1])))
            ctx.addLine(to: toScreen(CGPoint(x: c.segment[2], y: c.segment[3])))
            ctx.setLineDash(phase: 0, lengths: slides ? [8, 5] : [])
            ctx.setLineWidth(4)
            ctx.setStrokeColor((slides ? PlanColors.sliding : PlanColors.fixed).cgColor)
            ctx.strokePath()
            ctx.setLineDash(phase: 0, lengths: [])
        }
    }

    override func pointerDown(_ world: CGPoint, screen: CGPoint, event: NSEvent) -> Bool {
        // Kliknięcie styku — ściana przesuwna / stała.
        if let contact = model.contacts.first(where: { c in
            let a = toScreen(CGPoint(x: c.segment[0], y: c.segment[1])), b = toScreen(CGPoint(x: c.segment[2], y: c.segment[3]))
            let len2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)
            let t = len2 > 0 ? max(0, min(1, ((screen.x - a.x) * (b.x - a.x) + (screen.y - a.y) * (b.y - a.y)) / len2)) : 0
            return hypot(screen.x - (a.x + t * (b.x - a.x)), screen.y - (a.y + t * (b.y - a.y))) <= 6
        }) {
            model.toggle(RoomLayoutGeometry.pairKey(contact.a, contact.b))
            return true
        }
        if let hit = model.rings.reversed().first(where: { RoomLayoutGeometry.inside($0.ring, world) }),
           let entry = model.placed.first(where: { $0.roomId == hit.key }) {
            model.selected = hit.key
            let key = model.group(hit.key)
            var origins: [String: CGPoint] = [:]
            for p in model.placed where model.group(p.roomId) == key { origins[p.roomId] = CGPoint(x: p.x, y: p.y) }
            drag = (hit.key, world, entry.x, entry.y, origins)
            return true
        }
        model.selected = nil
        return false
    }

    override func pointerDragged(_ world: CGPoint, screen: CGPoint, event: NSEvent) {
        guard let drag, let entry = model.placed.first(where: { $0.roomId == drag.id }) else { return }
        var x = drag.x + Double(world.x - drag.start.x)
        var y = drag.y + Double(world.y - drag.start.y)
        if !event.modifierFlags.contains(.option), let ring = model.ring(entry, x: x, y: y) {
            let key = model.group(drag.id)
            let others = model.rings.filter { model.group($0.key) != key }.map(\.ring)
            let shift = RoomLayoutGeometry.snapMove(ring, others: others, gap: model.gap, tolerance: Double(snapPx / scale))
            x += Double(shift.dx)
            y += Double(shift.dy)
        }
        // Sale z tego samego pliku przesuwają się razem.
        model.move(origins: drag.origins, dx: x - drag.x, dy: y - drag.y)
    }

    override func pointerUp(_ world: CGPoint, screen: CGPoint, event: NSEvent) { drag = nil }

    override func key(_ event: NSEvent) -> Bool {
        guard let id = model.selected, let entry = model.placed.first(where: { $0.roomId == id }) else { return false }
        let step = event.modifierFlags.contains(.shift) ? 0.1 : 0.01
        switch event.keyCode {
        case 123: model.update(id, x: entry.x - step)
        case 124: model.update(id, x: entry.x + step)
        case 125: model.update(id, y: entry.y - step)
        case 126: model.update(id, y: entry.y + step)
        case 51, 117: model.remove(id)
        default:
            guard event.charactersIgnoringModifiers?.lowercased() == "r" else { return false }
            model.update(id, rotation: entry.rotation + (event.modifierFlags.contains(.shift) ? -90 : 90))
        }
        return true
    }
}

struct RoomLayoutSheet: View {
    @StateObject var model: RoomLayoutModel
    /// Zapis na serwerze (nazwa, `drawing`); `true` — zamknij okno.
    let onSave: (String, JSONValue) async -> Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var saving = false
    @State private var canvas: RoomLayoutCanvasNSView?
    @State private var gapText = ""

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text(model.layoutID == nil ? "Nowy układ sal" : "Układ sal — \(model.name)").font(.title2.weight(.light))
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction).disabled(saving)
                Button("Zapisz układ") { save() }.buttonStyle(.borderedProminent).disabled(saving || model.placed.isEmpty)
            }
            .padding(14)
            Divider()
            HStack(spacing: 0) {
                roomsList.frame(width: 270)
                Divider()
                ZStack(alignment: .bottomLeading) {
                    PlanCanvasRepresentable { () -> RoomLayoutCanvasNSView in
                        let view = RoomLayoutCanvasNSView(model: model)
                        DispatchQueue.main.async { canvas = view }
                        return view
                    }
                    if model.placed.isEmpty {
                        Text("Zaznacz sale po lewej — pojawią się tutaj.").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                    Button("Dopasuj widok", systemImage: "arrow.up.left.and.arrow.down.right") { canvas?.fit() }.padding(14).disabled(model.placed.isEmpty)
                }
                Divider()
                settings.frame(width: 310)
            }
        }
        .frame(minWidth: 1180, minHeight: 720)
        .task {
            gapText = RoomLayoutGeometry.metres(model.gap)
            await model.load()
        }
    }

    private var roomsList: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text("Sale lokalizacji").font(.headline).foregroundStyle(theme.accent)
                Text("Zaznacz sale do układu. Sala z rzutem sali ma jego linie i obrys; bez rzutu — prostokąt z długości i szerokości z danych sali. Sale z jednej matrycy stają jak na matrycy.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                ForEach(model.rooms) { room in
                    let on = model.placed.contains { $0.roomId == room.id }
                    let b = room.outline.flatMap { RoomLayoutGeometry.bounds([$0]) }
                    Toggle(isOn: Binding(get: { on }, set: { checked in
                        if checked { model.add(room.id); canvas?.fit() } else { model.remove(room.id) }
                    })) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(room.name)
                            Text(sourceText(room, b)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .toggleStyle(.checkbox)
                    .disabled(room.outline == nil || (!on && model.placed.count >= RoomLayoutGeometry.maxRooms))
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var settings: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Nazwa układu").font(.caption).foregroundStyle(.secondary)
                    TextField(model.fallbackName, text: $model.name)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Grubość ściany między salami [m] (przyciąganie)").font(.caption).foregroundStyle(.secondary)
                    TextField("0,00", text: $gapText).onSubmit(applyGap)
                }
                Text("Przeciągnij salę — przyciąga się krawędzią do innej sali (z odstępem jak grubość ściany) i wyrównuje narożniki; Option — bez przyciągania. Strzałki — 1 cm (Shift — 10 cm), R — obrót o 90°. Kółko albo szczypanie — powiększenie, puste miejsce — przesuwanie widoku.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if let id = model.selected, let entry = model.placed.first(where: { $0.roomId == id }) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(model.room(id)?.name ?? "Sala").font(.headline).foregroundStyle(theme.accent)
                        HStack {
                            number("Środek X [m]", entry.x) { model.update(id, x: $0) }
                            number("Środek Y [m]", entry.y) { model.update(id, y: $0) }
                            number("Obrót [°]", entry.rotation, digits: 1) { model.update(id, rotation: $0) }
                        }
                        HStack {
                            Button("90°", systemImage: "rotate.left") { model.update(id, rotation: entry.rotation + 90) }
                            Button("90°", systemImage: "rotate.right") { model.update(id, rotation: entry.rotation - 90) }
                            Button("Usuń z układu", role: .destructive) { model.remove(id) }
                        }
                        .controlSize(.small)
                        if model.placed.contains(where: { $0.roomId != id && model.group($0.roomId) == model.group(id) }) {
                            Text("Sale z tej samej matrycy przesuwają się i obracają razem.").font(.caption).foregroundStyle(.secondary)
                        }
                        passagesPanel(id)
                    }
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 8).strokeBorder(theme.accent.opacity(0.4)))
                    .id("\(id)|\(entry.x)|\(entry.y)|\(entry.rotation)")
                }
                Text("Styki sal").font(.headline).foregroundStyle(theme.accent)
                if model.pairs.isEmpty {
                    Text("Ustaw sale ścianą do ściany — styk (do 0,6 m) pojawi się tu i na rzucie.").font(.callout).foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(model.pairs) { pair in
                    Toggle(isOn: Binding(get: { !model.fixed.contains(pair.id) }, set: { _ in model.toggle(pair.id) })) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(model.room(pair.a)?.name ?? "Sala") | \(model.room(pair.b)?.name ?? "Sala")")
                            Text("\(RoomLayoutGeometry.metres(pair.length)) m, odstęp \(RoomLayoutGeometry.metres(pair.gap)) m — \(model.fixed.contains(pair.id) ? "ściana stała" : "ściana przesuwna")")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .toggleStyle(.checkbox)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// Przejścia wybranej sali do sal z innych plików: „Połącz z …” i wyrównanie ostatniego łączenia (jak w CRM).
    @ViewBuilder private func passagesPanel(_ id: String) -> some View {
        let list = model.room(id)?.passages ?? []
        ForEach(Array(list.enumerated()), id: \.offset) { index, passage in
            if !RoomLayoutGeometry.nameKey(passage.to).isEmpty && !model.internalPassage(id, passage) {
                let partners = model.partners(id, passage)
                let length = hypot(passage.segment[2] - passage.segment[0], passage.segment[3] - passage.segment[1])
                Divider()
                Text("Przejście do „\(passage.to)” · \(RoomLayoutGeometry.metres(length)) m").font(.callout)
                if partners.isEmpty {
                    Text("W lokalizacji nie ma sali „\(passage.to)” z rzutem albo wymiarami.").font(.caption).foregroundStyle(.secondary)
                }
                ForEach(partners) { partner in
                    let back = model.passageBack(partner, to: id)
                    let placedAlready = model.placed.contains { $0.roomId == partner.id }
                    let title: String = placedAlready ? "Połącz z \(partner.name)" : "Dodaj i połącz z \(partner.name)"
                    let hint: String = back == nil ? "Rzut sali \(partner.name) nie ma przejścia do tej sali." : ""
                    Button(title, systemImage: "link") {
                        if let back {
                            model.runJoin(fixed: id, fixedPassage: index, moving: partner.id, movingPassage: back, align: .auto)
                            canvas?.fit()
                        }
                    }
                    .controlSize(.small)
                    .disabled(back == nil || (!placedAlready && model.placed.count >= RoomLayoutGeometry.maxRooms))
                    .help(hint)
                }
            }
        }
        if let join = model.join, join.fixed == id || join.moving == id {
            Divider()
            Text(joinText(join)).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                ForEach([PassageAlign.start, .centre, .end], id: \.self) { align in
                    Button(alignLabel(align)) {
                        model.runJoin(fixed: join.fixed, fixedPassage: join.fixedPassage, moving: join.moving, movingPassage: join.movingPassage, align: align)
                    }
                    .buttonStyle(.bordered)
                    .tint(join.align == align ? theme.accent : nil)
                }
            }
            .controlSize(.small)
        }
    }

    /// Skąd obrys sali (rzut sali, rzut innej sali z tej samej matrycy, wymiary) i jej wymiary.
    private func sourceText(_ room: RoomLayoutRoom, _ b: CGRect?) -> String {
        var text: String
        if room.hasPlan {
            if room.own {
                text = "rzut sali"
            } else if let from = room.from, !from.isEmpty {
                text = "z rzutu sali \(from)"
            } else {
                text = "z rzutu innej sali"
            }
        } else {
            text = room.outline != nil ? "z wymiarów" : "brak rzutu i wymiarów"
        }
        if let b {
            let w: String = RoomLayoutGeometry.metres(Double(b.width))
            let h: String = RoomLayoutGeometry.metres(Double(b.height))
            text += " · \(w) × \(h) m"
        }
        return text
    }

    private func alignLabel(_ align: PassageAlign) -> String {
        switch align {
        case .start: return "Jeden koniec"
        case .end: return "Drugi koniec"
        default: return "Środek"
        }
    }

    private func joinText(_ join: RoomJoinState) -> String {
        let names = "\(model.room(join.moving)?.name ?? "Sala") ↔ \(model.room(join.fixed)?.name ?? "Sala")"
        if let word = join.word { return "\(names): przejścia wyrównane do końca przy drzwiach „\(word)”." }
        return "\(names): przejścia wyrównane \(join.align == .centre ? "do środka" : "do końca")."
    }

    /// Pole liczby (przecinek albo kropka); zatwierdzenie Return.
    private func number(_ title: String, _ value: Double, digits: Int = 2, set: @escaping (Double) -> Void) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption2).foregroundStyle(.secondary)
            LayoutNumberField(initial: RoomLayoutGeometry.metres(value, digits), commit: set)
        }
    }

    private func applyGap() {
        let value = Double(gapText.replacingOccurrences(of: ",", with: ".").filter { !$0.isWhitespace }) ?? model.gap
        model.gap = min(RoomLayoutGeometry.contactMaxGap, max(0, value))
        gapText = RoomLayoutGeometry.metres(model.gap)
    }

    private func save() {
        applyGap()
        saving = true
        let name = model.name.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            let done = await onSave(name.isEmpty ? model.fallbackName : name, model.payload)
            saving = false
            if done { dismiss() }
        }
    }
}

/// Pole liczby w metrach / stopniach: wartość po Return (przecinek albo kropka).
private struct LayoutNumberField: View {
    let initial: String
    let commit: (Double) -> Void
    @State private var text = ""

    var body: some View {
        TextField("", text: $text)
            .onAppear { text = initial }
            .onSubmit {
                if let value = Double(text.replacingOccurrences(of: ",", with: ".").filter { !$0.isWhitespace }), value.isFinite { commit(value) }
            }
    }
}
