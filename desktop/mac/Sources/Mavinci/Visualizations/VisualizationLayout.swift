import Foundation

// Pomoce do ustawiania sceny w edytorze wizualizacji (Mac; te same reguły co `visualizationLayout.ts` w CRM):
// - oś symetrii: położenie względem osi, odbicie (powiel symetrycznie), przyciąganie do osi;
// - pierścienie przejść wokół stołów, bufetów i bloków krzeseł (krzesła + połowa przejścia) i kolizje: pierścienie nachodzą
//   na siebie, za mało miejsca do sceny, słupa, ściany;
// - linia głośników: przyciąganie frontu głośnika do linii;
// - pokrycie głośnika: oś każdej skrzyni i krawędzie pokrycia z karty producenta do wysokości uszu widowni
//   (1,2 m, na powierzchni stojącej 1,7 m — jak powierzchnie predykcji MAPP 3D);
// - od u451 szacunkowa predykcja ciśnienia na wysokości uszu (mapa barw jak w MAPP, ale z kątów pokrycia i odległości).

typealias LayoutPolygon = [CGPoint]
typealias LayoutPoint3 = SIMD3<Double>

enum SceneLayout {
    private static func rad(_ deg: Double) -> Double { deg * .pi / 180 }
    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    // MARK: Oś symetrii

    /// Oś: ustawiona ręcznie (`manual`) albo przez środek przedniej krawędzi sceny w kierunku widowni; bez sceny — środek sali.
    static func axis(items: [SceneItem], manual: SceneAxis?, fallback: CGPoint) -> (axis: SceneAxis, manual: Bool) {
        if let manual { return (manual, true) }
        if let stage = items.first(where: { $0.kind == .stage }) { return (SceneAxis(x: stage.x, y: stage.y, rotation: stage.rotation), false) }
        return (SceneAxis(x: r3(Double(fallback.x)), y: r3(Double(fallback.y)), rotation: 0), false)
    }

    /// `along` — wzdłuż osi (od punktu osi w stronę widowni), `across` — w lewo patrząc ze sceny.
    static func coords(_ axis: SceneAxis, _ x: Double, _ y: Double) -> (along: Double, across: Double) {
        let t = rad(axis.rotation), dx = x - axis.x, dy = y - axis.y
        return (dx * cos(t) + dy * sin(t), -dx * sin(t) + dy * cos(t))
    }

    static func point(_ axis: SceneAxis, along: Double, across: Double) -> CGPoint {
        let t = rad(axis.rotation)
        return CGPoint(x: r3(axis.x + along * cos(t) - across * sin(t)), y: r3(axis.y + along * sin(t) + across * cos(t)))
    }

    static func snapToAxis(_ x: Double, _ y: Double, _ axis: SceneAxis, max: Double = 0.1) -> CGPoint? {
        let c = coords(axis, x, y)
        guard abs(c.across) <= max else { return nil }
        return point(axis, along: c.along, across: 0)
    }

    /// Nazwa odbitego elementu: „L” ↔ „P”, „lewy” ↔ „prawy”.
    static func mirroredName(_ name: String) -> String {
        let swaps: [(String, String)] = [("\\bL$", "P"), ("\\bP$", "L"), ("\\blewy\\b", "prawy"), ("\\bprawy\\b", "lewy"),
                                          ("\\blewa\\b", "prawa"), ("\\bprawa\\b", "lewa")]
        for (pattern, swap) in swaps {
            guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]),
                  let match = regex.firstMatch(in: name, range: NSRange(name.startIndex..., in: name)),
                  let range = Range(match.range, in: name) else { continue }
            // Wzorce „L”/„P” tylko wielką literą (jak w CRM).
            if swap.count == 1 && name[range] != name[range].uppercased() { continue }
            let found = String(name[range])
            var replacement = swap
            if found.first?.isUppercase == true { replacement = swap.prefix(1).uppercased() + String(swap.dropFirst()) }
            return name.replacingCharacters(in: range, with: replacement)
        }
        return name
    }

    static func mirror(_ item: SceneItem, axis: SceneAxis) -> SceneItem {
        let c = coords(axis, item.x, item.y)
        let at = point(axis, along: c.along, across: -c.across)
        var copy = item
        copy.id = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16))
        copy.name = mirroredName(item.name)
        copy.x = Double(at.x); copy.y = Double(at.y)
        // Narożnik L poziomo (u526): odbite ramiona to ten sam narożnik obrócony o 90° dalej.
        let turn: Double = SceneTower.corner(item) == "l" && SceneTower.cornerPlane(item) == "flat" ? -90 : 0
        copy.rotation = SceneGeometry.normalize(2 * axis.rotation - item.rotation + turn)
        return copy
    }

    /// Odcinek osi w obrębie prostokąta (z zapasem 1 m); `nil`, gdy oś go omija.
    static func axisSegment(_ axis: SceneAxis, bounds: CGRect) -> (CGPoint, CGPoint)? {
        let x0 = Double(bounds.minX) - 1, y0 = Double(bounds.minY) - 1, x1 = Double(bounds.maxX) + 1, y1 = Double(bounds.maxY) + 1
        let dx = cos(rad(axis.rotation)), dy = sin(rad(axis.rotation))
        var lo = -1e6, hi = 1e6
        for (p, d, mn, mx) in [(axis.x, dx, x0, x1), (axis.y, dy, y0, y1)] {
            if abs(d) < 1e-12 {
                if p < mn || p > mx { return nil }
                continue
            }
            let a = (mn - p) / d, b = (mx - p) / d
            lo = Swift.max(lo, Swift.min(a, b)); hi = Swift.min(hi, Swift.max(a, b))
        }
        guard lo < hi else { return nil }
        return (CGPoint(x: axis.x + dx * lo, y: axis.y + dy * lo), CGPoint(x: axis.x + dx * hi, y: axis.y + dy * hi))
    }

    // MARK: Przód sceny (u465, jak w CRM)

    /// Przed sceną mniej niż tyle metrów do ściany, a za nią więcej — przód sceny chyba w złą stronę.
    static let stageFrontMin = 2.0

    /// Odległość od punktu w kierunku `deg` do najbliższej ściany (płaska lista odcinków x1, y1, x2, y2); `nil` — bez ściany.
    static func wallDistance(_ x: Double, _ y: Double, _ deg: Double, walls: [Double]) -> Double? {
        let dx = cos(rad(deg)), dy = sin(rad(deg))
        var best: Double?
        var i = 0
        while i + 3 < walls.count {
            let ex = walls[i + 2] - walls[i], ey = walls[i + 3] - walls[i + 1]
            let den = dx * ey - dy * ex
            if abs(den) >= 1e-12 {
                let wx = walls[i] - x, wy = walls[i + 1] - y
                let t = (wx * ey - wy * ex) / den
                let u = (wx * dy - wy * dx) / den
                if t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && (best == nil || t < best!) { best = t }
            }
            i += 4
        }
        return best.map { r3($0) }
    }

    /// Miejsce przed sceną i za nią do ścian [m] — od przedniej i od tylnej krawędzi, w osi sceny; `nil` — bez ściany w tę stronę.
    /// Promień zaczyna się 0,5 m w głębi sceny (ściana równo z krawędzią albo przecięta przez scenę — 0 m).
    static func stageRoom(_ stage: SceneItem, walls: [Double]) -> (front: Double?, back: Double?) {
        let depth = stage.number("depth", 4)
        let inset = Swift.min(depth / 2, 0.5)
        let c = cos(rad(stage.rotation)), s = sin(rad(stage.rotation))
        func reach(_ along: Double, _ deg: Double) -> Double? {
            wallDistance(stage.x + along * c, stage.y + along * s, deg, walls: walls).map { r3(Swift.max(0, $0 - inset)) }
        }
        return (reach(-inset, stage.rotation), reach(-depth + inset, stage.rotation + 180))
    }

    /// Przód sceny chyba w złą stronę: przed sceną mniej niż `stageFrontMin` do ściany, a za sceną więcej miejsca.
    static func stageFacesWall(_ room: (front: Double?, back: Double?)) -> Bool {
        guard let front = room.front, front < stageFrontMin else { return false }
        return room.back.map { $0 > front } ?? true
    }

    /// Nowa scena bliżej ściany niż tyle metrów staje tyłem przy niej (jak okna i drzwi upuszczone przy ścianie).
    static let stageWallSnap = 1.5

    /// Nowa scena (u465): punkt bliżej ściany niż `stageWallSnap` — scena staje tyłem przy tej ścianie (tylna krawędź na ścianie),
    /// przodem do sali, prostopadle do ściany; dalej od ścian — 0° (widownia wzdłuż +X rzutu), w punkcie. Ściany — płaska lista
    /// odcinków (x1, y1, x2, y2).
    static func stagePlacement(_ x: Double, _ y: Double, depth: Double, walls: [Double]) -> (x: Double, y: Double, rotation: Double) {
        var best: (d: Double, nx: Double, ny: Double, side: Double)?
        var i = 0
        while i + 3 < walls.count {
            defer { i += 4 }
            let ax = walls[i], ay = walls[i + 1], vx = walls[i + 2] - ax, vy = walls[i + 3] - ay
            let len = hypot(vx, vy)
            if len < 1e-6 { continue }
            let t = Swift.max(0, Swift.min(1, ((x - ax) * vx + (y - ay) * vy) / (len * len)))
            let d = hypot(x - ax - vx * t, y - ay - vy * t)
            // Strona ściany, po której jest punkt (normalna w stronę sali); punkt na linii ściany — strona nieznana.
            let side = ((x - ax) * -vy + (y - ay) * vx) / len
            if d > stageWallSnap || abs(side) < 1e-6 { continue }
            if let best, d >= best.d { continue }
            let sign: Double = side > 0 ? 1 : -1
            best = (d, -vy / len * sign, vx / len * sign, abs(side))
        }
        guard let best else { return (x, y, 0) }
        let shift = depth - best.side
        return (r3(x + shift * best.nx), r3(y + shift * best.ny), SceneGeometry.normalize(atan2(best.ny, best.nx) * 180 / .pi))
    }

    // MARK: Pierścienie przejść

    static let ringKinds: Set<SceneKind> = SceneClearance.kinds
    private static let obstacleKinds: Set<SceneKind> = [.stage, .stairs, .dj_booth, .lift, .column, .speaker, .decor]

    private static func transform(_ item: SceneItem, _ points: [(Double, Double)]) -> LayoutPolygon {
        let t = rad(item.rotation), c = cos(t), s = sin(t)
        return points.map { lx, ly in CGPoint(x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c) }
    }

    private static func circle(_ cx: Double, _ cy: Double, _ r: Double, _ n: Int = 32) -> LayoutPolygon {
        (0..<n).map { k in
            let a = 2 * Double.pi * Double(k) / Double(n)
            return CGPoint(x: cx + r * cos(a), y: cy + r * sin(a))
        }
    }

    private static func roundedRect(_ x0: Double, _ y0: Double, _ x1: Double, _ y1: Double, _ r: Double, steps: Int = 4) -> [(Double, Double)] {
        if r <= 1e-9 { return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)] }
        var out: [(Double, Double)] = []
        for (cx, cy, start) in [(x1, y0, -90.0), (x1, y1, 0.0), (x0, y1, 90.0), (x0, y0, 180.0)] {
            for k in 0...steps {
                let a = rad(start + 90 * Double(k) / Double(steps))
                out.append((cx + r * cos(a), cy + r * sin(a)))
            }
        }
        return out
    }

    /// Obrys z krzesłami powiększony o `extra` (połowa przejścia — pierścień; całe przejście — do ścian i przeszkód).
    static func ring(_ item: SceneItem, extra: Double) -> LayoutPolygon? {
        switch item.kind {
        case .table_round:
            let r = item.number("diameter", 1.8) / 2 + (item.number("seats", 0) > 0 ? SceneGeometry.chairZone : 0) + extra
            return circle(item.x, item.y, r)
        case .table_rect:
            let chairs = item.number("seats_per_side", 0) > 0 ? Int(item.number("sides", 2).rounded()) : 0
            let half = item.number("width", 0.8) / 2, length = item.number("length", 1.8) / 2
            return transform(item, roundedRect(-half - (chairs >= 2 ? SceneGeometry.chairZone : 0), -length,
                                               half + (chairs >= 1 ? SceneGeometry.chairZone : 0), length, extra))
        case .buffet:
            let w = item.number("width", 0.8) / 2, l = item.number("length", 2.4) / 2
            return transform(item, roundedRect(-w, -l, w, l, extra))
        case .seating:
            let chairs = SceneGeometry.seatingChairs(item)
            guard !chairs.isEmpty else { return nil }
            let xs = chairs.map { $0.lx }, ys = chairs.map { $0.ly }
            return transform(item, roundedRect((xs.min() ?? 0) - 0.3, (ys.min() ?? 0) - 0.3, (xs.max() ?? 0) + 0.3, (ys.max() ?? 0) + 0.3, extra))
        default:
            return nil
        }
    }

    private static func box(_ points: LayoutPolygon) -> CGRect {
        let xs = points.map(\.x), ys = points.map(\.y)
        guard let x0 = xs.min(), let x1 = xs.max(), let y0 = ys.min(), let y1 = ys.max() else { return .null }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    private static func boxesTouch(_ a: CGRect, _ b: CGRect) -> Bool {
        a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
    }

    /// Czy dwa wielokąty wypukłe (także odcinek — dwa punkty) zachodzą na siebie (twierdzenie o osi rozdzielającej).
    static func overlap(_ a: LayoutPolygon, _ b: LayoutPolygon, eps: Double = 1e-3) -> Bool {
        for poly in [a, b] {
            for i in poly.indices {
                let p1 = poly[i], p2 = poly[(i + 1) % poly.count]
                let nx = -Double(p2.y - p1.y), ny = Double(p2.x - p1.x)
                let len = hypot(nx, ny)
                if len < 1e-12 { continue }
                func project(_ list: LayoutPolygon) -> (Double, Double) {
                    var lo = Double.infinity, hi = -Double.infinity
                    for p in list {
                        let d = (Double(p.x) * nx + Double(p.y) * ny) / len
                        lo = Swift.min(lo, d); hi = Swift.max(hi, d)
                    }
                    return (lo, hi)
                }
                let (minA, maxA) = project(a), (minB, maxB) = project(b)
                if maxA <= minB + eps || maxB <= minA + eps { return false }
            }
        }
        return true
    }

    private static func obstacle(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> LayoutPolygon? {
        guard obstacleKinds.contains(item.kind) else { return nil }
        if item.kind == .speaker && item.params["stack"]?.string == "flown" { return nil }
        if item.kind == .decor && item.z > 0.05 { return nil }
        switch SceneGeometry.shape(item, entry) {
        case .circle(let center, let radius, _): return circle(Double(center.x), Double(center.y), radius, 24)
        case .polygon(let points): return points
        }
    }

    /// Pierścień przejścia elementu: obrys z krzesłami i połową przejścia, kolizja i to, co zabiera przejście (`blockers` — id
    /// innych elementów i `SceneClearance.wall`), przejście wokół elementu (własne albo sali).
    struct Ring {
        let id: String
        let points: LayoutPolygon
        let blockers: [String]
        let passage: Double
        var conflict: Bool { !blockers.isEmpty }
    }

    /// Pierścienie przejść (krzesła + połowa przejścia elementu — własnego albo sali) i kolizje: nachodzące pierścienie, za mało
    /// miejsca (całe przejście) do przeszkód na podłodze i do ścian sali.
    static func clearance(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, passage: Double, walls: [Double]) -> (rings: [Ring], conflicts: Int) {
        struct Entry {
            let item: SceneItem
            let own: Double
            let half: LayoutPolygon
            let full: LayoutPolygon
            let halfBox: CGRect
            let fullBox: CGRect
            var blockers: [String] = []
        }
        var list: [Entry] = []
        for item in items where ringKinds.contains(item.kind) {
            let own = SceneClearance.passage(item, fallback: passage)
            guard let half = ring(item, extra: own / 2), let full = ring(item, extra: own) else { continue }
            list.append(Entry(item: item, own: own, half: half, full: full, halfBox: box(half), fullBox: box(full)))
        }
        for i in list.indices {
            for j in list.indices where j > i {
                if boxesTouch(list[i].halfBox, list[j].halfBox) && overlap(list[i].half, list[j].half) {
                    list[i].blockers.append(list[j].item.id)
                    list[j].blockers.append(list[i].item.id)
                }
            }
        }
        var obstacles: [(id: String, poly: LayoutPolygon, box: CGRect)] = []
        for item in items {
            if let poly = obstacle(item, entry(item)) { obstacles.append((id: item.id, poly: poly, box: box(poly))) }
        }
        var segments: [(LayoutPolygon, CGRect)] = []
        var k = 0
        while k + 3 < walls.count {
            let poly = [CGPoint(x: walls[k], y: walls[k + 1]), CGPoint(x: walls[k + 2], y: walls[k + 3])]
            segments.append((poly, box(poly).insetBy(dx: -1e-6, dy: -1e-6)))
            k += 4
        }
        for i in list.indices {
            let full = list[i].full
            let fullBox = list[i].fullBox
            for o in obstacles where boxesTouch(fullBox, o.box) && overlap(full, o.poly) {
                list[i].blockers.append(o.id)
            }
            if segments.contains(where: { boxesTouch(fullBox, $0.1) && overlap(full, $0.0) }) {
                list[i].blockers.append(SceneClearance.wall)
            }
        }
        let rings = list.map { Ring(id: $0.item.id, points: $0.half, blockers: $0.blockers, passage: $0.own) }
        return (rings, rings.filter(\.conflict).count)
    }

    // MARK: Linia głośników

    static func speakerLineSegment(_ item: SceneItem) -> (CGPoint, CGPoint) {
        let half = item.number("length", 8) / 2, t = rad(item.rotation)
        let dx = -sin(t) * half, dy = cos(t) * half
        return (CGPoint(x: item.x - dx, y: item.y - dy), CGPoint(x: item.x + dx, y: item.y + dy))
    }

    /// Przyciąganie głośnika do najbliższej linii głośników: front skrzyni (środek + `front`) ląduje na linii.
    static func snapToSpeakerLine(_ x: Double, _ y: Double, items: [SceneItem], front: (dx: Double, dy: Double), max: Double = 0.4) -> CGPoint? {
        var best: (x: Double, y: Double, d: Double)?
        let fx = x + front.dx, fy = y + front.dy
        for line in items where line.kind == .speaker_line {
            let half = line.number("length", 8) / 2, t = rad(line.rotation)
            let dx = fx - line.x, dy = fy - line.y
            let lx = dx * cos(t) + dy * sin(t), ly = -dx * sin(t) + dy * cos(t)
            if abs(lx) > max || abs(ly) > half + 0.2 { continue }
            if let best, abs(lx) >= best.d { continue }
            let along = Swift.max(-half, Swift.min(half, ly))
            best = (line.x - along * sin(t) - front.dx, line.y + along * cos(t) - front.dy, abs(lx))
        }
        return best.map { CGPoint(x: r3($0.x), y: r3($0.y)) }
    }

    // MARK: Pokrycie głośników

    struct Ray { let from: LayoutPoint3; let to: LayoutPoint3; let aim: Bool; let hit: Bool }
    struct Coverage { let rays: [Ray]; let footprint: [LayoutPoint3]?; let distances: [Double] }

    static func standingAreas(_ items: [SceneItem]) -> [LayoutPolygon] {
        items.filter { $0.kind == .audience && AudienceKind.of($0) == .standing }.compactMap { item in
            if case .polygon(let points) = SceneGeometry.shape(item, nil) { return points }
            return nil
        }
    }

    static func inside(_ poly: LayoutPolygon, _ x: Double, _ y: Double) -> Bool {
        var result = false
        var j = poly.count - 1
        for i in poly.indices {
            let xi = Double(poly[i].x), yi = Double(poly[i].y), xj = Double(poly[j].x), yj = Double(poly[j].y)
            if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi { result.toggle() }
            j = i
        }
        return result
    }

    /// Oś i krawędzie pokrycia głośnika do wysokości uszu (jak `speakerCoverage` w CRM).
    static func coverage(_ item: SceneItem, _ entry: SceneCatalogEntry?, standing: [LayoutPolygon], maxLength: Double = 60) -> Coverage? {
        guard item.kind == .speaker else { return nil }
        // Skrzynie: bryły głośnika bez części dodatkowych (dalsze siatki skrzyni Meyer Sound, rama, łączniki).
        let cabinets = SceneGeometry.solids(item, entry).filter { $0.shape == .box && !$0.detail }
        guard !cabinets.isEmpty else { return nil }
        let h = entry?.coverage?.h, v = entry?.coverage?.v
        var rays: [Ray] = []
        var distances: [Double] = []

        func cast(_ from: LayoutPoint3, _ dir: LayoutPoint3, aim: Bool) -> Ray {
            func plane(_ ear: Double) -> Double { abs(dir.z) > 1e-6 ? (ear - from.z) / dir.z : -1 }
            var t = plane(AudienceKind.seated.ear)
            if t > 0 {
                let p: LayoutPoint3 = from + dir * t
                if standing.contains(where: { inside($0, p.x, p.y) }) {
                    let t2 = plane(AudienceKind.standing.ear)
                    if t2 > 0 { t = t2 }
                }
            }
            let hit = t > 0 && t <= maxLength
            let reach: Double = hit ? t : maxLength
            let end: LayoutPoint3 = from + dir * reach
            return Ray(from: from, to: end, aim: aim, hit: hit)
        }

        func frame(_ index: Int) -> (front: LayoutPoint3, dir: (Double, Double) -> LayoutPoint3) {
            let s = cabinets[index]
            let yaw = rad(s.yaw), pitch = rad(s.pitch)
            let f = LayoutPoint3(cos(pitch) * cos(yaw), cos(pitch) * sin(yaw), -sin(pitch))
            let l = LayoutPoint3(-sin(yaw), cos(yaw), 0)
            let u = LayoutPoint3(sin(pitch) * cos(yaw), sin(pitch) * sin(yaw), cos(pitch))
            let offset: LayoutPoint3 = f * (s.forward / 2)
            let front: LayoutPoint3 = LayoutPoint3(s.x, s.y, s.z) + offset
            return (front, { a, b in
                let ca: Double = cos(rad(a)), sa: Double = sin(rad(a)), cb: Double = cos(rad(b)), sb: Double = sin(rad(b))
                let along: LayoutPoint3 = f * (ca * cb)
                let side: LayoutPoint3 = l * (sa * cb)
                let down: LayoutPoint3 = u * sb
                let d: LayoutPoint3 = along + side - down
                let length: Double = (d * d).sum().squareRoot()
                return d / length
            })
        }

        for k in cabinets.indices {
            let (front, dir) = frame(k)
            let ray = cast(front, dir(0, 0), aim: true)
            rays.append(ray)
            if ray.hit { distances.append((hypot(ray.to.x - front.x, ray.to.y - front.y) * 10).rounded() / 10) }
        }
        if let h {
            for k in Array(Set([0, cabinets.count - 1])).sorted() {
                let (front, dir) = frame(k)
                rays.append(cast(front, dir(h / 2, 0), aim: false))
                rays.append(cast(front, dir(-h / 2, 0), aim: false))
            }
        }
        var footprint: [LayoutPoint3]?
        if let v, cabinets.count == 1 {
            let (front, dir) = frame(0)
            rays.append(cast(front, dir(0, v / 2), aim: false))
            rays.append(cast(front, dir(0, -v / 2), aim: false))
            if let h {
                footprint = [(h / 2, -v / 2), (-h / 2, -v / 2), (-h / 2, v / 2), (h / 2, v / 2)].map { cast(front, dir($0.0, $0.1), aim: false).to }
            }
        }
        return Coverage(rays: rays, footprint: footprint, distances: distances)
    }
}

// MARK: Predykcja ciśnienia (u451)

extension SceneLayout {
    /// Mapa predykcji (jak `SPL_MAP` w CRM): zakres barw [dB], krycie warstwy, siatka, odległość odniesienia, najmniejszy poziom
    /// poza osią, odniesienie — poziom przekraczany w 5% punktów.
    enum Spl {
        static let floor = -24.0, opacity = 0.6, cells = 160.0, minStep = 0.2, maxStep = 1.0, nearM = 1.0, maxCut = -40.0, top = 0.95
        /// Barwy jak w MAPP 3D co 3 dB: czerwień (najgłośniej) → pomarańcz → żółć → zieleń → błękit → granat.
        static let stops: [(db: Double, rgb: SIMD3<Double>)] = [
            (0, SIMD3(224, 49, 49)), (-3, SIMD3(247, 103, 7)), (-6, SIMD3(252, 196, 25)), (-9, SIMD3(148, 216, 45)),
            (-12, SIMD3(64, 192, 87)), (-15, SIMD3(32, 201, 151)), (-18, SIMD3(34, 184, 207)), (-21, SIMD3(51, 154, 240)),
            (-24, SIMD3(54, 79, 199)),
        ]
    }

    /// Mapa predykcji: punkty siatki x0 + i · step, y0 + j · step; `values` — poziom [dB] względem odniesienia, wiersz po wierszu
    /// (j · cols + i), NaN — poza powierzchnią predykcji; `sources` — skrzynie w predykcji.
    struct SplMap {
        let x0: Double, y0: Double, step: Double, cols: Int, rows: Int
        let values: [Double]
        let sources: Int
    }

    private struct SplSource {
        let front: LayoutPoint3, f: LayoutPoint3, l: LayoutPoint3, u: LayoutPoint3
        let h: Double?, v: Double?
    }

    /// Skrzynie do predykcji (jak `splSources` w CRM): głośniki bez subwooferów, każda skrzynia ze swoim frontem i kierunkiem; skrzynia
    /// systemu liniowego bez kąta pionowego z karty — rozwarcie do sąsiadów w gronie (najmniej 4°).
    private static func splSources(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> [SplSource] {
        var out: [SplSource] = []
        for item in items where item.kind == .speaker {
            let card = entry(item)
            if SceneSubwoofer.isSub(card) { continue }
            let cabinets = SceneGeometry.solids(item, card).filter { $0.shape == .box && !$0.detail }
            let h = card?.coverage?.h, v = card?.coverage?.v
            let line = v == nil && cabinets.count > 1 && card != nil && SceneSpeakerFamily.of(card) == .line
            for (k, s) in cabinets.enumerated() {
                let yaw = rad(s.yaw), pitch = rad(s.pitch)
                let f = LayoutPoint3(cos(pitch) * cos(yaw), cos(pitch) * sin(yaw), -sin(pitch))
                let l = LayoutPoint3(-sin(yaw), cos(yaw), 0)
                let u = LayoutPoint3(sin(pitch) * cos(yaw), sin(pitch) * sin(yaw), cos(pitch))
                let front = LayoutPoint3(s.x, s.y, s.z) + f * (s.forward / 2)
                var vk = v
                if line {
                    let near = [k - 1, k + 1].filter { cabinets.indices.contains($0) }.map { abs(cabinets[$0].pitch - s.pitch) }
                    vk = Swift.max(4, near.reduce(0, +) / Double(near.count))
                }
                out.append(SplSource(front: front, f: f, l: l, u: u, h: h, v: vk))
            }
        }
        return out
    }

    /// Tłumienie poza osią [dB]: −6 dB na krawędzi kąta pokrycia, dalej szybciej; kąt nieznany — bez tłumienia.
    private static func lobe(_ angle: Double, _ cover: Double?) -> Double {
        guard let cover, cover > 0, cover < 360 else { return 0 }
        let t = angle / (cover / 2)
        return -6 * t * t
    }

    /// Szacunkowa predykcja ciśnienia (u451, jak `splPrediction` w CRM): na wysokości uszu w siatce nad `bounds` (minX, minY, maxX,
    /// maxY), a gdy są powierzchnie predykcji — tylko na nich; skrzynie tak samo głośne, −6 dB na podwojenie odległości (od 1 m)
    /// i z kątem od osi, sumowane energetycznie; wynik względem poziomu przekraczanego w 5% punktów. `nil` — brak głośników.
    static func splPrediction(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?,
                              bounds: (Double, Double, Double, Double)) -> SplMap? {
        let sources = splSources(items, entry: entry)
        guard !sources.isEmpty else { return nil }
        let areas: [(poly: LayoutPolygon, ear: Double)] = items.filter { $0.kind == .audience }.compactMap {
            (item: SceneItem) -> (poly: LayoutPolygon, ear: Double)? in
            if case .polygon(let points) = SceneGeometry.shape(item, nil), points.count >= 3 { return (points, AudienceKind.of(item).ear) }
            return nil
        }
        var (x0, y0, x1, y1) = bounds
        if !areas.isEmpty {
            let xs = areas.flatMap { $0.poly.map { Double($0.x) } }, ys = areas.flatMap { $0.poly.map { Double($0.y) } }
            x0 = xs.min() ?? x0; x1 = xs.max() ?? x1; y0 = ys.min() ?? y0; y1 = ys.max() ?? y1
        }
        let step = Swift.min(Spl.maxStep, Swift.max(Spl.minStep, Swift.max(x1 - x0, y1 - y0) / Spl.cells))
        let cols = Swift.max(2, Int(((x1 - x0) / step).rounded(.up)) + 1)
        let rows = Swift.max(2, Int(((y1 - y0) / step).rounded(.up)) + 1)
        var values = [Double](repeating: .nan, count: cols * rows)
        var levels: [Double] = []
        for j in 0..<rows {
            let y = y0 + Double(j) * step
            for i in 0..<cols {
                let x = x0 + Double(i) * step
                var ear = AudienceKind.seated.ear
                if !areas.isEmpty {
                    guard let area = areas.first(where: { inside($0.poly, x, y) }) else { continue }
                    ear = area.ear
                }
                var energy = 0.0
                for s in sources {
                    let d = LayoutPoint3(x, y, ear) - s.front
                    let df = (d * s.f).sum(), dl = (d * s.l).sum(), du = (d * s.u).sum()
                    let r = Swift.max(Spl.nearM, (df * df + dl * dl + du * du).squareRoot())
                    let ah = atan2(dl, df) * 180 / .pi
                    let av = atan2(du, (df * df + dl * dl).squareRoot()) * 180 / .pi
                    let level = Swift.max(Spl.maxCut, lobe(ah, s.h) + lobe(av, s.v)) - 20 * log10(r)
                    energy += pow(10, level / 10)
                }
                let db = 10 * log10(energy)
                values[j * cols + i] = db
                levels.append(db)
            }
        }
        guard !levels.isEmpty else { return nil }
        levels.sort()
        let ref = levels[Swift.min(levels.count - 1, Int(Double(levels.count) * Spl.top))]
        for k in values.indices { values[k] -= ref }
        return SplMap(x0: x0, y0: y0, step: step, cols: cols, rows: rows, values: values, sources: sources.count)
    }

    /// Barwa poziomu [dB] (jak `splColor` w CRM): gradient między stopniami co 3 dB, głośniej niż 0 dB — czerwień; poniżej zakresu
    /// i NaN — `nil`. Składowe 0…255.
    static func splColor(_ db: Double) -> SIMD3<Double>? {
        guard db.isFinite, db >= Spl.floor else { return nil }
        if db >= 0 { return Spl.stops[0].rgb }
        for k in 1..<Spl.stops.count {
            let a = Spl.stops[k - 1], b = Spl.stops[k]
            if db >= b.db {
                let t = Swift.max(0, Swift.min(1, (a.db - db) / (a.db - b.db)))
                return (a.rgb + (b.rgb - a.rgb) * t).rounded(.toNearestOrAwayFromZero)
            }
        }
        return Spl.stops[Spl.stops.count - 1].rgb
    }

    /// Obraz mapy RGBA (wiersz 0 — y0): barwy poziomów, poza powierzchnią i poniżej zakresu — przezroczyste.
    static func splPixels(_ map: SplMap) -> [UInt8] {
        var out = [UInt8](repeating: 0, count: map.cols * map.rows * 4)
        for (k, value) in map.values.enumerated() {
            guard let c = splColor(value) else { continue }
            out[k * 4] = UInt8(c.x); out[k * 4 + 1] = UInt8(c.y); out[k * 4 + 2] = UInt8(c.z); out[k * 4 + 3] = 255
        }
        return out
    }
}
