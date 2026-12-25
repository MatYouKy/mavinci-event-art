import Foundation

// Grupy i zaznaczenie wielu elementów w edytorze wizualizacji (Mac; te same reguły co `visualizationGroups.ts` w CRM):
// - grupy elementu to ścieżka `SceneItem.groups` od najwyższej do najniższej (grupy w grupach); nazwy — `scene.groupNames`;
// - kliknięcie zaznacza całą najwyższą grupę albo sam element, jednostki zaznaczenia to największe w całości zaznaczone grupy
//   i pojedyncze elementy poza nimi;
// - grupowanie (⌘G) i rozgrupowanie (⇧⌘G);
// - wyrównanie i rozmieszczanie w równych odstępach w układzie osi symetrii (w poprzek — patrząc ze sceny, w głąb — od sceny),
//   wyśrodkowanie na osi, powielanie zaznaczenia (także grup, w kilku kopiach) i odbicie względem osi;
// - biblioteka grup (`visualization_blocks`): zaznaczenie w układzie grupy względem osi sceny i wstawienie w innej wizualizacji
//   względem jej osi.
// Jednostka (grupa) przesuwa się w całości — układ elementów w grupie się nie zmienia.

/// Zapisana grupa z biblioteki (`op=blocks`): elementy w układzie grupy (x — w głąb od sceny, y — w poprzek, w lewo; środek
/// obrysu w 0,0; kierunek względem osi sceny).
struct SceneBlock: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let summary: String?
    let count: Int
    let items: [SceneItem]
    let groupNames: [String: String]
    let author: String?
    let createdAt: String?
    let canEdit: Bool
}

enum SceneGroups {
    static let maxDepth = 8
    static let nameLimit = 80

    static func path(_ item: SceneItem) -> [String] { item.groups ?? [] }

    /// „1 element”, „3 elementy”, „5 elementów”, „22 elementy” (odmiana po polsku).
    static func elementsLabel(_ n: Int) -> String {
        if n == 1 { return "1 element" }
        let tens = n % 100
        let ones = n % 10
        let few = ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)
        return "\(n) " + (few ? "elementy" : "elementów")
    }

    /// Element z nowymi grupami (pusta ścieżka — poza grupami).
    static func with(_ item: SceneItem, _ path: [String]) -> SceneItem {
        var copy = item
        copy.groups = path.isEmpty ? nil : path
        return copy
    }

    static func newID() -> String { String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16)) }

    /// Kliknięcie elementu: cała najwyższa grupa albo sam element.
    static func clickSelection(_ items: [SceneItem], _ id: String) -> [String] {
        guard let item = items.first(where: { $0.id == id }) else { return [] }
        guard let top = path(item).first else { return [id] }
        return items.filter { path($0).first == top }.map(\.id)
    }

    /// Elementy grupy (także z grup w niej).
    static func members(_ items: [SceneItem], _ group: String) -> [String] {
        items.filter { path($0).contains(group) }.map(\.id)
    }

    struct Unit {
        /// Id grupy albo id elementu.
        let key: String
        let group: Bool
        /// Grupy nad jednostką (od najwyższej).
        let context: [String]
        var items: [String]
    }

    /// Jednostki zaznaczenia: największe w całości zaznaczone grupy i pojedyncze elementy poza nimi (kolejność jak w scenie).
    static func units(_ items: [SceneItem], _ selection: Set<String>) -> [Unit] {
        var members: [String: [String]] = [:]
        for item in items {
            for g in path(item) { members[g, default: []].append(item.id) }
        }
        func full(_ g: String) -> Bool { (members[g] ?? []).allSatisfy { selection.contains($0) } }
        var order: [String] = []
        var found: [String: Unit] = [:]
        for item in items where selection.contains(item.id) {
            let p = path(item)
            var level = p.count
            for k in p.indices where full(p[k]) {
                level = k
                break
            }
            let key = level < p.count ? p[level] : item.id
            if found[key] == nil {
                order.append(key)
                found[key] = Unit(key: key, group: level < p.count, context: Array(p.prefix(level)), items: [])
            }
            found[key]?.items.append(item.id)
        }
        return order.compactMap { found[$0] }
    }

    /// Zaznaczenie to dokładnie jedna grupa — jej id.
    static func selectedGroup(_ items: [SceneItem], _ selection: Set<String>) -> String? {
        let list = units(items, selection)
        guard list.count == 1, list[0].group else { return nil }
        return list[0].key
    }

    enum Outcome {
        case items([SceneItem])
        case failure(String)
    }

    /// ⌘G: jednostki zaznaczenia (co najmniej dwie) w nowej grupie — wewnątrz najgłębszej grupy wspólnej dla wszystkich.
    static func group(_ items: [SceneItem], _ selection: Set<String>, id: String) -> Outcome {
        let list = units(items, selection)
        guard list.count >= 2 else { return .failure("Zaznacz co najmniej dwa elementy albo grupy (⌘ + kliknięcie).") }
        var common = list[0].context
        for unit in list {
            var n = 0
            while n < common.count && n < unit.context.count && common[n] == unit.context[n] { n += 1 }
            common = Array(common.prefix(n))
        }
        var unitOf: [String: Unit] = [:]
        for unit in list {
            for item in unit.items { unitOf[item] = unit }
        }
        var next: [SceneItem] = []
        for item in items {
            guard let unit = unitOf[item.id] else { next.append(item); continue }
            let rest = Array(path(item).dropFirst(unit.context.count))
            next.append(with(item, common + [id] + rest))
        }
        if next.contains(where: { path($0).count > maxDepth }) { return .failure("Najwyżej \(maxDepth) poziomów grup w grupach.") }
        return .items(next)
    }

    /// ⇧⌘G: rozgrupowanie zaznaczonych grup (największych w całości zaznaczonych) — ich elementy i grupy idą piętro wyżej.
    static func ungroup(_ items: [SceneItem], _ selection: Set<String>) -> Outcome {
        let groups = Set(units(items, selection).filter(\.group).map(\.key))
        guard !groups.isEmpty else { return .failure("Zaznacz całą grupę (kliknięcie elementu grupy zaznacza ją całą).") }
        return .items(dissolve(items, groups))
    }

    /// Rozwiązanie grup (elementy zostają na miejscu, grupy nad nimi też).
    static func dissolve(_ items: [SceneItem], _ groups: Set<String>) -> [SceneItem] {
        items.map { item in
            let p = path(item)
            guard p.contains(where: { groups.contains($0) }) else { return item }
            return with(item, p.filter { !groups.contains($0) })
        }
    }

    /// Nazwy tylko grup, które są w scenie.
    static func usedNames(_ items: [SceneItem], _ names: [String: String]) -> [String: String] {
        let used = Set(items.flatMap { path($0) })
        return names.filter { used.contains($0.key) && !$0.value.trimmingCharacters(in: .whitespaces).isEmpty }
    }

    /// Nazwa nowej grupy: „Grupa 1”, „Grupa 2”… (pierwsza wolna).
    static func nextName(_ names: [String: String], base: String = "Grupa") -> String {
        let used = Set(names.values)
        var n = 1
        while used.contains("\(base) \(n)") { n += 1 }
        return "\(base) \(n)"
    }

    /// Nazwa kopii: „Bufet 1” → „Bufet 2” (pierwsza wolna), „Bufet” → „Bufet 2”.
    static func copyName(_ name: String, used: Set<String>) -> String {
        var base = name
        if let range = name.range(of: "\\s+\\d+$", options: .regularExpression) { base = String(name[..<range.lowerBound]) }
        base = base.trimmingCharacters(in: .whitespaces)
        if base.isEmpty { base = name }
        var n = 2
        while used.contains("\(base) \(n)") { n += 1 }
        return "\(base) \(n)"
    }

    struct Row: Identifiable {
        let id: String
        let name: String
        let depth: Int
        let parent: String?
        let count: Int
    }

    /// Drzewo grup do listy „Grupy” (kolejność pierwszego elementu w scenie, grupy w grupach z wcięciem).
    static func tree(_ items: [SceneItem], _ names: [String: String]) -> [Row] {
        var order: [String] = []
        var known = Set<String>()
        var parentOf: [String: String] = [:]
        var count: [String: Int] = [:]
        for item in items {
            let p = path(item)
            for k in p.indices {
                let g = p[k]
                if !known.contains(g) {
                    known.insert(g)
                    order.append(g)
                    if k > 0 { parentOf[g] = p[k - 1] }
                }
                count[g, default: 0] += 1
            }
        }
        var rows: [Row] = []
        func visit(_ g: String, _ depth: Int) {
            rows.append(Row(id: g, name: names[g] ?? "Grupa", depth: depth, parent: parentOf[g], count: count[g] ?? 0))
            for child in order where parentOf[child] == g { visit(child, depth + 1) }
        }
        for g in order where parentOf[g] == nil { visit(g, 0) }
        return rows
    }

    // MARK: Układ (oś symetrii)

    enum AlignMode: String, CaseIterable, Identifiable {
        case left, across, right, front, along, back
        var id: String { rawValue }
        var label: String {
            switch self {
            case .left: return "Do lewej"
            case .across: return "Do środka (w poprzek)"
            case .right: return "Do prawej"
            case .front: return "Do przodu (bliżej sceny)"
            case .along: return "Do środka (w głąb)"
            case .back: return "Do tyłu (dalej od sceny)"
            }
        }
        var acrossAxis: Bool { self == .left || self == .across || self == .right }
    }

    enum Direction: String, CaseIterable, Identifiable {
        case right, left, back, front
        var id: String { rawValue }
        var label: String {
            switch self {
            case .right: return "W prawo (patrząc ze sceny)"
            case .left: return "W lewo (patrząc ze sceny)"
            case .back: return "Dalej od sceny"
            case .front: return "Bliżej sceny"
            }
        }
    }

    /// Zakres obrysów (z krzesłami) w układzie osi: w poprzek (w lewo — plus) i w głąb (od sceny).
    struct Box {
        var across: (lo: Double, hi: Double)
        var along: (lo: Double, hi: Double)
    }

    static func box(_ list: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, axis: SceneAxis) -> Box? {
        guard !list.isEmpty else { return nil }
        var result = Box(across: (.infinity, -.infinity), along: (.infinity, -.infinity))
        func add(_ x: Double, _ y: Double, _ r: Double) {
            let c = SceneLayout.coords(axis, x, y)
            result.across = (Swift.min(result.across.lo, c.across - r), Swift.max(result.across.hi, c.across + r))
            result.along = (Swift.min(result.along.lo, c.along - r), Swift.max(result.along.hi, c.along + r))
        }
        for item in list {
            switch SceneGeometry.shape(item, entry(item)) {
            case .circle(let center, let radius, _):
                add(Double(center.x), Double(center.y), radius)
            case .polygon(let points):
                for p in points { add(Double(p.x), Double(p.y), 0) }
            }
        }
        return result
    }

    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    /// Przesunięcie o (w głąb, w poprzek) w układzie osi — wektor na rzucie.
    private static func planDelta(_ axis: SceneAxis, along: Double, across: Double) -> (dx: Double, dy: Double) {
        let t = axis.rotation * .pi / 180
        let dx = along * cos(t) - across * sin(t)
        let dy = along * sin(t) + across * cos(t)
        return (dx, dy)
    }

    private static func shift(_ items: [SceneItem], _ ids: Set<String>, _ dx: Double, _ dy: Double) -> [SceneItem] {
        if abs(dx) < 1e-9 && abs(dy) < 1e-9 { return items }
        return items.map { item in
            guard ids.contains(item.id) else { return item }
            var next = item
            next.x = r3(item.x + dx)
            next.y = r3(item.y + dy)
            return next
        }
    }

    private static func unitBoxes(_ items: [SceneItem], _ list: [Unit], entry: (SceneItem) -> SceneCatalogEntry?, axis: SceneAxis) -> [Box] {
        var byID: [String: SceneItem] = [:]
        for item in items { byID[item.id] = item }
        return list.compactMap { unit in box(unit.items.compactMap { byID[$0] }, entry: entry, axis: axis) }
    }

    /// Wyrównanie jednostek zaznaczenia (co najmniej dwóch) do krawędzi albo środka całego zaznaczenia.
    static func align(_ items: [SceneItem], _ selection: Set<String>, _ mode: AlignMode, axis: SceneAxis,
                      entry: (SceneItem) -> SceneCatalogEntry?) -> [SceneItem]? {
        let list = units(items, selection)
        let boxes = unitBoxes(items, list, entry: entry, axis: axis)
        guard list.count >= 2, boxes.count == list.count else { return nil }
        let ranges: [(lo: Double, hi: Double)] = boxes.map { mode.acrossAxis ? $0.across : $0.along }
        let lo = ranges.map { $0.lo }.min() ?? 0
        let hi = ranges.map { $0.hi }.max() ?? 0
        var next = items
        for (k, unit) in list.enumerated() {
            let range = ranges[k]
            var d = 0.0
            switch mode {
            case .left, .back: d = hi - range.hi
            case .right, .front: d = lo - range.lo
            case .across, .along: d = (lo + hi) / 2 - (range.lo + range.hi) / 2
            }
            let v = mode.acrossAxis ? planDelta(axis, along: 0, across: d) : planDelta(axis, along: d, across: 0)
            next = shift(next, Set(unit.items), v.dx, v.dy)
        }
        return next
    }

    /// Równe odstępy między jednostkami (co najmniej trzema): skrajne zostają, środkowe tak, by przerwy były równe.
    static func distribute(_ items: [SceneItem], _ selection: Set<String>, across: Bool, axis: SceneAxis,
                           entry: (SceneItem) -> SceneCatalogEntry?) -> [SceneItem]? {
        let list = units(items, selection)
        let boxes = unitBoxes(items, list, entry: entry, axis: axis)
        guard list.count >= 3, boxes.count == list.count else { return nil }
        var spans: [(unit: Unit, lo: Double, hi: Double)] = []
        for (k, unit) in list.enumerated() {
            let range = across ? boxes[k].across : boxes[k].along
            spans.append((unit: unit, lo: range.lo, hi: range.hi))
        }
        spans.sort { ($0.lo + $0.hi) < ($1.lo + $1.hi) }
        guard let first = spans.first, let last = spans.last else { return nil }
        var sizes = 0.0
        for span in spans { sizes += span.hi - span.lo }
        let gap = (last.hi - first.lo - sizes) / Double(spans.count - 1)
        var cursor = first.hi + gap
        var next = items
        for span in spans.dropFirst().dropLast() {
            let d = cursor - span.lo
            let v = across ? planDelta(axis, along: 0, across: d) : planDelta(axis, along: d, across: 0)
            next = shift(next, Set(span.unit.items), v.dx, v.dy)
            cursor += span.hi - span.lo + gap
        }
        return next
    }

    /// Całe zaznaczenie na środku osi (w poprzek) — przesunięcie razem.
    static func centerOnAxis(_ items: [SceneItem], _ selection: Set<String>, axis: SceneAxis,
                             entry: (SceneItem) -> SceneCatalogEntry?) -> [SceneItem]? {
        guard let b = box(items.filter { selection.contains($0.id) }, entry: entry, axis: axis) else { return nil }
        let center = (b.across.lo + b.across.hi) / 2
        let v = planDelta(axis, along: 0, across: -center)
        return shift(items, selection, v.dx, v.dy)
    }

    struct CopyResult {
        var items: [SceneItem]
        var names: [String: String]
        var created: [String]
        /// Element → jego kopia (u428, kopia przeciąganiem z Option).
        var map: [String: String] = [:]
    }

    /// Kopia elementu (powielanie, biblioteka grup — jak `freshCopy` w CRM): bez blokady (u461) i z nowym kluczem wspólnego obrazu
    /// ekranów (`image_span`) — kopie ekranów mają swój wspólny obraz (`spans` — klucze w tej kopii: stary → nowy).
    private static func freshCopy(_ item: SceneItem, spans: inout [String: String]) -> SceneItem {
        var out = item
        out.locked = nil
        if let span = out.params["image_span"]?.string {
            let key = spans[span] ?? newID()
            spans[span] = key
            out.params["image_span"] = .text(key)
        }
        return out
    }

    /// Kopie jednostek zaznaczenia: elementy z nowymi id, grupy jednostek (i grupy w nich) z nowymi id i nazwami kopii; grupy
    /// nad jednostką zostają (kopia elementu z grupy zostaje w tej grupie). `place` — położenie kopii (przesunięcie albo odbicie).
    private static func copyUnits(_ items: [SceneItem], _ selection: Set<String>, _ names: [String: String],
                                  place: (SceneItem) -> SceneItem, rename: (String, Set<String>) -> String) -> CopyResult {
        let list = units(items, selection)
        var byID: [String: SceneItem] = [:]
        for item in items { byID[item.id] = item }
        var nextNames = names
        var used = Set(names.values)
        var created: [SceneItem] = []
        var map: [String: String] = [:]
        var spans: [String: String] = [:]
        for unit in list {
            var remap: [String: String] = [:]
            for id in unit.items {
                guard let item = byID[id] else { continue }
                var own: [String] = []
                for g in path(item).dropFirst(unit.context.count) {
                    if let known = remap[g] {
                        own.append(known)
                        continue
                    }
                    let copy = newID()
                    remap[g] = copy
                    let name = rename(names[g] ?? "Grupa", used)
                    used.insert(name)
                    nextNames[copy] = name
                    own.append(copy)
                }
                var placed = freshCopy(place(item), spans: &spans)
                placed.id = newID()
                map[item.id] = placed.id
                // Kopia urządzenia bez adresu DMX (u408) — adres ma jedno urządzenie; nowe dostaje go w „Adresy DMX”.
                if placed.kind == .fixture { SceneDmx.apply(nil, to: &placed) }
                created.append(with(placed, unit.context + own))
            }
        }
        // Telewizor skopiowany razem z ekranem, który powiela (u467) — powiela kopię ekranu.
        let copies = SceneGraphics.remapMirrors(created, map)
        return CopyResult(items: items + copies, names: nextNames, created: copies.map(\.id), map: map)
    }

    /// Kopia zaznaczenia w tym samym miejscu (u428, Option + przeciągnięcie — kopię przesuwa przeciąganie; jak `duplicateInPlace` w CRM).
    static func duplicateInPlace(_ items: [SceneItem], _ selection: Set<String>, names: [String: String]) -> CopyResult {
        copyUnits(items, selection, names, place: { $0 }, rename: { name, used in copyName(name, used: used) })
    }

    /// „Powiel…”: `copies` kopii zaznaczenia w kierunku `direction` (względem sceny), z odstępem `gap` między obrysami.
    static func duplicate(_ items: [SceneItem], _ selection: Set<String>, names: [String: String], copies: Int, direction: Direction, gap: Double,
                          axis: SceneAxis, entry: (SceneItem) -> SceneCatalogEntry?) -> CopyResult? {
        guard copies >= 1, let b = box(items.filter { selection.contains($0.id) }, entry: entry, axis: axis) else { return nil }
        let across = direction == .left || direction == .right
        let size = across ? b.across.hi - b.across.lo : b.along.hi - b.along.lo
        let sign: Double = direction == .left || direction == .back ? 1 : -1
        var result = CopyResult(items: items, names: names, created: [])
        for k in 1...copies {
            let d = sign * Double(k) * (size + gap)
            let v = across ? planDelta(axis, along: 0, across: d) : planDelta(axis, along: d, across: 0)
            let step = copyUnits(result.items, selection, result.names, place: { item in
                var next = item
                next.x = r3(item.x + v.dx)
                next.y = r3(item.y + v.dy)
                return next
            }, rename: { name, used in copyName(name, used: used) })
            result = CopyResult(items: step.items, names: step.names, created: result.created + step.created)
        }
        return result
    }

    /// Kopia zaznaczenia przesunięta o 0,5 m (⌘D).
    static func duplicateNearby(_ items: [SceneItem], _ selection: Set<String>, names: [String: String]) -> CopyResult {
        copyUnits(items, selection, names, place: { item in
            var next = item
            next.x = r3(item.x + 0.5)
            next.y = r3(item.y - 0.5)
            return next
        }, rename: { name, used in copyName(name, used: used) })
    }

    /// „Powiel symetrycznie”: kopia zaznaczenia po drugiej stronie osi (położenie i kierunek odbite, nazwy „L” ↔ „P”).
    static func mirror(_ items: [SceneItem], _ selection: Set<String>, names: [String: String], axis: SceneAxis) -> CopyResult {
        copyUnits(items, selection, names, place: { SceneLayout.mirror($0, axis: axis) }, rename: { name, used in
            let swapped = SceneLayout.mirroredName(name)
            if swapped != name && !used.contains(swapped) { return swapped }
            return copyName(name, used: used)
        })
    }

    /// Położenie całego zaznaczenia (u554, jak `selectionPlacement` w CRM): środek na rzucie — ten, wokół którego obraca `rotate`
    /// (`pivot`) — i najniższa wysokość elementów, które mają wysokość (`nil` — same stoły, scena, krzesła itp.).
    static func placement(_ items: [SceneItem], _ selection: Set<String>,
                          entry: (SceneItem) -> SceneCatalogEntry?) -> (x: Double, y: Double, z: Double?)? {
        let chosen = items.filter { selection.contains($0.id) }
        guard let center = pivot(chosen, entry: entry) else { return nil }
        let lowest = chosen.filter { !SceneKind.lockedHeight.contains($0.kind) }.map { $0.z }.min()
        return (r3(center.x), r3(center.y), lowest.map { r3($0) })
    }

    /// Środek obrotu zaznaczenia (u554, jak `selectionPivot` w CRM): środek najmniejszego okręgu, w którym mieści się obrys.
    /// Przy obrocie wokół niego się nie przesuwa — kilka obrotów po 15° daje to samo co jeden o 45°, a tam i z powrotem wraca.
    static func pivot(_ list: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> (x: Double, y: Double)? {
        var points: [(x: Double, y: Double)] = []
        for item in list {
            switch SceneGeometry.shape(item, entry(item)) {
            case .circle(let center, let radius, _):
                // Punkty na okręgu obracają się razem z elementem — środek obrotu się nie zmienia.
                for k in 0..<12 {
                    let t = (item.rotation + Double(k) * 30) * .pi / 180
                    points.append((x: Double(center.x) + radius * cos(t), y: Double(center.y) + radius * sin(t)))
                }
            case .polygon(let corners):
                points.append(contentsOf: corners.map { (x: Double($0.x), y: Double($0.y)) })
            }
        }
        return enclosingCenter(points)
    }

    /// Środek najmniejszego okręgu obejmującego punkty (Welzl, w stałej kolejności bez wzorca — okrąg i tak jest jeden).
    private static func enclosingCenter(_ input: [(x: Double, y: Double)]) -> (x: Double, y: Double)? {
        guard !input.isEmpty else { return nil }
        let p = input.enumerated()
            .map { (point: $0.element, key: (UInt64($0.offset) &* 2_654_435_761) & 0xFFFF_FFFF) }
            .sorted { $0.key < $1.key }
            .map { $0.point }
        var c = p[0]
        var r = 0.0
        func outside(_ q: (x: Double, y: Double)) -> Bool { hypot(q.x - c.x, q.y - c.y) > r + 1e-7 }
        for i in 1..<p.count where outside(p[i]) {
            c = p[i]
            r = 0
            for j in 0..<i where outside(p[j]) {
                c = (x: (p[i].x + p[j].x) / 2, y: (p[i].y + p[j].y) / 2)
                r = hypot(p[i].x - c.x, p[i].y - c.y)
                for k in 0..<j where outside(p[k]) {
                    (c, r) = circleThrough(p[i], p[j], p[k])
                }
            }
        }
        return c
    }

    /// Okrąg przez trzy punkty; na jednej prostej — okrąg na najdalszej parze.
    private static func circleThrough(_ a: (x: Double, y: Double), _ b: (x: Double, y: Double),
                                      _ d: (x: Double, y: Double)) -> ((x: Double, y: Double), Double) {
        let bx = b.x - a.x, by = b.y - a.y, dx = d.x - a.x, dy = d.y - a.y
        let det = 2 * (bx * dy - by * dx)
        if abs(det) < 1e-12 {
            let pairs = [(a, b), (a, d), (b, d)]
            let far = pairs.max { hypot($0.0.x - $0.1.x, $0.0.y - $0.1.y) < hypot($1.0.x - $1.1.x, $1.0.y - $1.1.y) } ?? (a, b)
            return ((x: (far.0.x + far.1.x) / 2, y: (far.0.y + far.1.y) / 2), hypot(far.0.x - far.1.x, far.0.y - far.1.y) / 2)
        }
        let b2 = bx * bx + by * by, d2 = dx * dx + dy * dy
        let ux = (dy * b2 - by * d2) / det
        let uy = (bx * d2 - dx * b2) / det
        return ((x: a.x + ux, y: a.y + uy), hypot(ux, uy))
    }

    /// Przesunięcie całego zaznaczenia (u554, jak `moveSelection` w CRM) o `dx`, `dy` na rzucie i `dz` w górę — układ elementów
    /// zostaje; elementy o stałej wysokości (stoły, scena, krzesła…) zostają na podłodze, wysokość w −5…50 m jak PageUp / PageDown.
    static func move(_ items: [SceneItem], _ selection: Set<String>, dx: Double, dy: Double, dz: Double) -> [SceneItem] {
        if abs(dx) < 1e-9 && abs(dy) < 1e-9 && abs(dz) < 1e-9 { return items }
        return items.map { item in
            guard selection.contains(item.id) else { return item }
            var next = item
            next.x = r3(item.x + dx)
            next.y = r3(item.y + dy)
            if !SceneKind.lockedHeight.contains(item.kind) { next.z = Swift.min(50, Swift.max(-5, r3(item.z + dz))) }
            return next
        }
    }

    /// Obrót zaznaczenia o `delta` stopni wokół jego środka (`pivot`, u554) — położenie i kierunek każdego elementu.
    static func rotate(_ items: [SceneItem], _ selection: Set<String>, by delta: Double, entry: (SceneItem) -> SceneCatalogEntry?) -> [SceneItem] {
        let chosen = items.filter { selection.contains($0.id) }
        guard !chosen.isEmpty else { return items }
        if chosen.count == 1 {
            return items.map { item in
                guard selection.contains(item.id) else { return item }
                var next = item
                next.rotation = SceneGeometry.normalize(item.rotation + delta)
                return next
            }
        }
        guard let center = pivot(chosen, entry: entry) else { return items }
        let cx = center.x, cy = center.y
        let t = delta * .pi / 180
        let c = cos(t), s = sin(t)
        return items.map { item in
            guard selection.contains(item.id) else { return item }
            let dx = item.x - cx
            let dy = item.y - cy
            var next = item
            next.x = r3(cx + dx * c - dy * s)
            next.y = r3(cy + dx * s + dy * c)
            next.rotation = SceneGeometry.normalize(item.rotation + delta)
            return next
        }
    }

    // MARK: Przód sceny (u465, jak w CRM)

    /// Zwrócone przodem do widowni (krzesła — do sceny): przy odwróceniu przodu sceny obracają się do nowej widowni.
    static let stageFacingKinds: [SceneKind] = [.speaker, .speaker_line, .led_wall, .tv, .projection_screen, .dj_booth, .seating]

    /// Odwrócenie przodu sceny: elementy po zmianie; `moved` — z najniższej grupy sceny (obrócone razem z nią), `turned` — poza
    /// grupą, przodem do nowej widowni, `locked` — zablokowane (u461), bez zmian.
    struct StageFlip {
        let items: [SceneItem]
        let moved: Int
        let turned: Int
        let locked: Int
    }

    /// Odwrócenie przodu sceny (u465): scena obraca się o 180° wokół środka swojego obrysu (obrys zostaje, przód przechodzi na
    /// przeciwną krawędź), elementy z jej najniższej grupy — razem z nią, wokół tego samego środka (schody z przodu sceny zostają
    /// z przodu). Głośniki, linie głośników, ekrany LED, telewizory, stanowiska DJ i krzesła poza tą grupą zostają na miejscu,
    /// a ich kierunek odbija się względem poprzecznej osi sceny — przodem do nowej widowni, z tym samym skosem. Zablokowane
    /// zostają; `nil` — brak sceny albo scena zablokowana.
    static func flipStage(_ items: [SceneItem], stageId: String) -> StageFlip? {
        guard let stage = items.first(where: { $0.id == stageId && $0.kind == .stage }), !stage.isLocked else { return nil }
        let d = stage.rotation
        let depth = stage.number("depth", 4)
        let t = d * .pi / 180
        let cx = stage.x - depth / 2 * cos(t), cy = stage.y - depth / 2 * sin(t)
        let group = path(stage).last
        func turn(_ item: SceneItem) -> SceneItem {
            var next = item
            next.x = r3(2 * cx - item.x)
            next.y = r3(2 * cy - item.y)
            next.rotation = SceneGeometry.normalize(item.rotation + 180)
            return next
        }
        var moved = 0, turned = 0, locked = 0
        let next = items.map { item -> SceneItem in
            if item.id == stage.id { return turn(item) }
            let inGroup = group.map { path(item).contains($0) } ?? false
            guard inGroup || stageFacingKinds.contains(item.kind) else { return item }
            let rotation = inGroup ? item.rotation : SceneGeometry.normalize(180 + 2 * d - item.rotation)
            if !inGroup && abs(SceneGeometry.normalize(rotation - item.rotation)) < 0.01 { return item }
            if item.isLocked {
                locked += 1
                return item
            }
            if inGroup {
                moved += 1
                return turn(item)
            }
            turned += 1
            var copy = item
            copy.rotation = rotation
            return copy
        }
        return StageFlip(items: next, moved: moved, turned: turned, locked: locked)
    }

    /// Komunikat po odwróceniu przodu sceny; `manualAxis` — oś symetrii ustawiona ręcznie (jej kierunek się nie zmienia).
    static func stageFlipText(_ flip: StageFlip, manualAxis: Bool) -> String {
        [
            "Przód sceny odwrócony — widownia po drugiej stronie.",
            flip.moved > 0 ? "Z grupą sceny: \(elementsLabel(flip.moved))." : "",
            flip.turned > 0 ? "Przodem do nowej widowni: \(elementsLabel(flip.turned))." : "",
            flip.locked > 0 ? "Zablokowane (\(flip.locked)) bez zmian." : "",
            manualAxis ? "Oś symetrii jest ustawiona ręcznie — jej kierunek się nie zmienił." : "",
        ].filter { !$0.isEmpty }.joined(separator: " ")
    }

    // MARK: Biblioteka grup

    static let blockNameLimit = 80

    struct BlockDraft {
        let items: [SceneItem]
        let groupNames: [String: String]
    }

    /// Zaznaczenie jako grupa do biblioteki: układ grupy względem osi (x — w głąb, y — w poprzek), środek obrysu w 0,0; całość
    /// w jednej grupie z nazwą `name` (zaznaczona jedna grupa — ta grupa, inaczej nowa grupa nad zaznaczeniem).
    static func blockDraft(_ items: [SceneItem], _ selection: Set<String>, names: [String: String], name: String, axis: SceneAxis,
                           entry: (SceneItem) -> SceneCatalogEntry?) -> BlockDraft? {
        let list = units(items, selection)
        guard !list.isEmpty else { return nil }
        var byID: [String: SceneItem] = [:]
        for item in items { byID[item.id] = item }
        var chosen: [SceneItem] = []
        for unit in list {
            for id in unit.items { if let item = byID[id] { chosen.append(item) } }
        }
        guard let b = box(chosen, entry: entry, axis: axis) else { return nil }
        let along = (b.along.lo + b.along.hi) / 2
        let across = (b.across.lo + b.across.hi) / 2
        let single: String? = list.count == 1 && list[0].group ? list[0].key : nil
        let wrap: String? = single == nil ? newID() : nil
        var groupNames: [String: String] = [:]
        var out: [SceneItem] = []
        for unit in list {
            for id in unit.items {
                guard let item = byID[id] else { continue }
                let own = Array(path(item).dropFirst(unit.context.count))
                for g in own where groupNames[g] == nil { groupNames[g] = names[g] ?? "Grupa" }
                let c = SceneLayout.coords(axis, item.x, item.y)
                var local = item
                local.locked = nil
                local.x = r3(c.along - along)
                local.y = r3(c.across - across)
                local.rotation = SceneGeometry.normalize(item.rotation - axis.rotation)
                if let wrap {
                    out.append(with(local, [wrap] + own))
                } else {
                    out.append(with(local, own))
                }
            }
        }
        let clean = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(blockNameLimit))
        if let top = wrap ?? single { groupNames[top] = clean.isEmpty ? "Grupa" : clean }
        return BlockDraft(items: out, groupNames: groupNames)
    }

    /// Grupa z biblioteki w scenie: środek obrysu w punkcie, układ względem osi sceny, nowe id elementów i grup; nazwa grupy
    /// już użytej w scenie — nazwa kopii. `items` w wyniku — tylko nowe elementy.
    static func placeBlock(_ block: SceneBlock, at point: CGPoint, axis: SceneAxis, names: [String: String]) -> CopyResult {
        let t = axis.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        let px = Double(point.x), py = Double(point.y)
        var remap: [String: String] = [:]
        var nextNames = names
        var used = Set(names.values)
        var created: [SceneItem] = []
        var spans: [String: String] = [:]
        var ids: [String: String] = [:]
        for item in block.items {
            var groups: [String] = []
            for g in path(item) {
                if let known = remap[g] {
                    groups.append(known)
                    continue
                }
                let id = newID()
                remap[g] = id
                let base = block.groupNames[g] ?? "Grupa"
                let name = used.contains(base) ? copyName(base, used: used) : base
                used.insert(name)
                nextNames[id] = name
                groups.append(id)
            }
            var placed = freshCopy(item, spans: &spans)
            placed.id = newID()
            ids[item.id] = placed.id
            placed.x = r3(px + item.x * c - item.y * s)
            placed.y = r3(py + item.x * s + item.y * c)
            placed.rotation = SceneGeometry.normalize(item.rotation + axis.rotation)
            created.append(with(placed, groups))
        }
        // Telewizor z grupy powiela ekran z tej samej grupy (u467) — wstawioną kopię ekranu.
        let inserted = SceneGraphics.remapMirrors(created, ids)
        return CopyResult(items: inserted, names: nextNames, created: inserted.map(\.id))
    }
}
