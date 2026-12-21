import Foundation

// MARK: Narożniki i złącza kratownicy (u526, jak `trussJoints` / `trussSnap` / `trussLink` w CRM, `visualizationScene.ts`)

/// Narożniki Quadro 290 (Corner Box Stageworx ST34B-Box, L Alustage AL34C21 — bryły w `SceneStructures.trussCorner`) i złącza
/// kratownic: ściana złącza (4 gniazda stożkowe) z kierunkiem na zewnątrz. Przy przesuwaniu element kratownicy przyciąga się
/// złączem do wolnego złącza innej kratownicy (jak w Capture), szybkie łączenie dosuwa złącze do złącza.
extension SceneTower {
    /// Narożniki w palecie i panelu.
    static let cornerKinds: [(value: String, label: String, detail: String)] = [
        ("box", "Narożnik Corner Box", "sześcian 29 × 29 × 29 cm, złącza z 6 stron"),
        ("l", "Narożnik L 90°", "ramiona 50 × 50 cm, przekrój 29 cm"),
    ]
    /// Ułożenie narożnika L.
    static let cornerPlanes: [(value: String, label: String)] = [
        ("flat", "Poziomo — rama"), ("down", "Pionowo — ramię w dół (na wieżę)"), ("up", "Pionowo — ramię w górę"),
    ]
    /// Preset palety narożnika (`corner-box`, `corner-l`).
    static func cornerPreset(_ kind: String) -> String { "corner-\(kind)" }
    static func cornerFromPreset(_ preset: String?) -> String? { preset == "corner-box" ? "box" : preset == "corner-l" ? "l" : nil }
    /// Nazwa nowego narożnika bez karty w magazynie.
    static func cornerLabel(_ kind: String) -> String { cornerKinds.first { $0.value == kind }?.label ?? "Narożnik" }

    /// Narożnik kratownicy (`params.corner`: `box` albo `l`); `nil` — odcinki w linii albo wieża.
    static func corner(_ item: SceneItem) -> String? {
        guard item.kind == .truss, let kind = item.params["corner"]?.string, kind == "box" || kind == "l" else { return nil }
        return kind
    }

    /// Ułożenie narożnika L (`params.corner_plane`: `down`, `up`); Corner Box i bez parametru — `flat`.
    static func cornerPlane(_ item: SceneItem) -> String {
        guard corner(item) == "l", let plane = item.params["corner_plane"]?.string, plane == "down" || plane == "up" else { return "flat" }
        return plane
    }

    /// Odległość ściany złącza od środka węzła [m]: Corner Box — pół boku, L — ramię bez pół przekroju.
    static func cornerReach(_ kind: String) -> Double {
        kind == "box" ? SceneStructures.cornerBox / 2 : SceneStructures.cornerLeg - SceneStructures.cornerSection / 2
    }

    /// Obrys narożnika w układzie elementu [m]: w rzucie (x — w przód, y — w lewo) i w pionie względem `item.z` (środek węzła).
    struct CornerBounds: Equatable {
        let x0, x1, y0, y1, z0, z1: Double
    }

    static func cornerBounds(_ kind: String, _ plane: String) -> CornerBounds {
        let h = SceneStructures.cornerSection / 2
        if kind == "box" {
            let b = SceneStructures.cornerBox / 2
            return CornerBounds(x0: -b, x1: b, y0: -b, y1: b, z0: -b, z1: b)
        }
        let f = cornerReach("l")
        switch plane {
        case "down": return CornerBounds(x0: -h, x1: f, y0: -h, y1: h, z0: -f, z1: h)
        case "up": return CornerBounds(x0: -h, x1: f, y0: -h, y1: h, z0: -h, z1: f)
        default: return CornerBounds(x0: -h, x1: f, y0: -h, y1: f, z0: -h, z1: h)
        }
    }

    /// Rodzaj narożnika z karty magazynu: Corner Box albo narożnik L 90° (2-way); `nil` — to nie narożnik Quadro 290.
    static func cornerKind(_ card: SceneCatalogEntry) -> String? {
        let text = "\(card.name) \(card.model ?? "")".lowercased()
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: .regularExpression) != nil }
        if has(#"deco|dt\s?24"#) { return nil }
        if has(#"corner\s*-?\s*box|box\s*-?\s*corner|st34b?-?box|narożnik\w*\s+box"#) { return "box" }
        if has(#"\bl[\s-]*corner\b|narożnik\w*\s+l\b|al34c21"#) { return "l" }
        return nil
    }

    // MARK: Złącza

    /// Złącze kratownicy: środek ściany złącza i kierunek na zewnątrz — w układzie rzutu. Kratownica w linii — dwa końce, wieża —
    /// wierzch bez płyty 31 × 31 i spód bez podstawy, Corner Box — 6 ścian, L — końce obu ramion.
    struct Joint: Equatable {
        let x, y, z, nx, ny, nz: Double
    }

    /// Złącza elementu kratownicy w układzie rzutu; inne elementy — bez złączy.
    static func joints(_ item: SceneItem, entry: SceneCatalogEntry?) -> [Joint] {
        guard item.kind == .truss else { return [] }
        let r = item.rotation * .pi / 180
        let c = cos(r), s = sin(r)
        func at(_ lx: Double, _ ly: Double, _ lz: Double, _ nx: Double, _ ny: Double, _ nz: Double) -> Joint {
            Joint(x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c, z: item.z + lz, nx: nx * c - ny * s, ny: nx * s + ny * c, nz: nz)
        }
        if let kind = corner(item) {
            let d = cornerReach(kind)
            if kind == "box" {
                return [at(d, 0, 0, 1, 0, 0), at(-d, 0, 0, -1, 0, 0), at(0, d, 0, 0, 1, 0), at(0, -d, 0, 0, -1, 0), at(0, 0, d, 0, 0, 1),
                        at(0, 0, -d, 0, 0, -1)]
            }
            let b = SceneStructures.cornerPoint(cornerPlane(item), 0, 1, 0)
            return [at(d, 0, 0, 1, 0, 0), at(b.x * d, b.y * d, b.z * d, b.x, b.y, b.z)]
        }
        let size = entry?.size ?? SceneGeometry.defaultSize
        if isTower(item) {
            let tower = SceneTower(item.params, cardLength: size.d)
            var out: [Joint] = []
            if tower.base == nil { out.append(at(0, 0, 0, 0, 0, -1)) }
            if !tower.top { out.append(at(0, 0, tower.height, 0, 0, 1)) }
            return out
        }
        let half = Double(Swift.max(1, Int(item.number("count", 4).rounded()))) * size.d / 2
        return [at(0, half, 0, 0, 1, 0), at(0, -half, 0, 0, -1, 0)]
    }

    /// Przyciąganie złączy przy przesuwaniu: najdalej tyle [m] między złączami (w rzucie albo w przestrzeni).
    static let snapDistance = 0.3

    /// Złącza stykają się: środki ścian bliżej niż 1 cm, kierunki przeciwne.
    private static func touching(_ a: Joint, _ b: Joint) -> Bool {
        distance(a, b) < 0.01 && a.nx * b.nx + a.ny * b.ny + a.nz * b.nz < -0.99
    }

    private static func distance(_ a: Joint, _ b: Joint) -> Double {
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
        return (dx * dx + dy * dy + dz * dz).squareRoot()
    }

    /// Wartość co 1 mm (jak `round` w CRM: połówki w górę).
    private static func r3(_ v: Double) -> Double { (v * 1000 + 0.5).rounded(.down) / 1000 }

    /// Wolne złącze: element, złącze i jego numer w `joints`.
    struct FreeJoint {
        let item: SceneItem
        let joint: Joint
        let index: Int
    }

    /// Wolne złącza kratownic sceny (bez elementów `skip`): żadne inne złącze nie przylega do nich ścianą.
    static func freeJoints(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, skip: Set<String> = []) -> [FreeJoint] {
        var all: [FreeJoint] = []
        for item in items where item.kind == .truss && !skip.contains(item.id) {
            for (index, joint) in joints(item, entry: entry(item)).enumerated() { all.append(FreeJoint(item: item, joint: joint, index: index)) }
        }
        return all.filter { a in !all.contains { b in b.item.id != a.item.id && touching(a.joint, b.joint) } }
    }

    /// Ułożenie elementu kratownicy po dopasowaniu złącza: położenie, kierunek i obrót względem poprzedniego [°].
    struct Fit: Equatable {
        let x, y, z, rotation, turn: Double
    }

    /// Dopasowanie złącza `index` elementu do złącza `target` innego elementu (ściana do ściany): obrót wokół pionu — złącza poziome
    /// kierunkami przeciw sobie, pionowe z przekrojem w linii z drugim elementem (co 90°) — i przesunięcie. `nil` — złącza nie pasują.
    static func fit(_ item: SceneItem, index: Int, target: Joint, targetRotation: Double, entry: SceneCatalogEntry?) -> Fit? {
        let list = joints(item, entry: entry)
        guard index < list.count else { return nil }
        let own = list[index]
        let turn: Double
        if abs(own.nz) < 1e-6 && abs(target.nz) < 1e-6 {
            turn = (atan2(-target.ny, -target.nx) - atan2(own.ny, own.nx)) * 180 / .pi
        } else if abs(own.nz) > 0.999, abs(target.nz) > 0.999, own.nz * target.nz < 0 {
            let d = targetRotation - item.rotation
            turn = d - 90 * (d / 90 + 0.5).rounded(.down)
        } else {
            return nil
        }
        let rotation = SceneGeometry.normalize(item.rotation + SceneGeometry.normalize(turn))
        var turned = item
        turned.rotation = rotation
        let moved = joints(turned, entry: entry)[index]
        return Fit(x: r3(item.x + target.x - moved.x), y: r3(item.y + target.y - moved.y), z: r3(item.z + target.z - moved.z),
                   rotation: rotation, turn: SceneGeometry.normalize(rotation - item.rotation))
    }

    /// Przyciąganie przy przesuwaniu (jak w Capture): element kratownicy w ułożeniu z przeciągnięcia dosuwa się złączem do najbliższego
    /// wolnego złącza innej kratownicy — do `snapDistance` (`plan` — w rzucie), z obrotem najwyżej o 45°. Wieża zostaje na swojej
    /// wysokości. `nil` — nic w pobliżu.
    static func snap(_ item: SceneItem, items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, plan: Bool) -> Fit? {
        guard item.kind == .truss else { return nil }
        let own = joints(item, entry: entry(item))
        guard !own.isEmpty else { return nil }
        let tower = isTower(item)
        var best: (gap: Double, fit: Fit)?
        for target in freeJoints(items, entry: entry, skip: [item.id]) {
            for (index, j) in own.enumerated() {
                let t = target.joint
                let gap = plan || tower ? hypot(t.x - j.x, t.y - j.y) : distance(t, j)
                guard gap <= snapDistance,
                      let fitted = Self.fit(item, index: index, target: t, targetRotation: target.item.rotation, entry: entry(item)),
                      abs(fitted.turn) <= 45 + 1e-9 else { continue }
                if let current = best, !(gap < current.gap - 1e-9 || (gap <= current.gap + 1e-9 && abs(fitted.turn) < abs(current.fit.turn))) {
                    continue
                }
                best = (gap, fitted)
            }
        }
        guard let found = best?.fit else { return nil }
        return tower ? Fit(x: found.x, y: found.y, z: item.z, rotation: found.rotation, turn: found.turn) : found
    }

    /// Łączenie kratownic przy szybkim łączeniu: przesuwana jednostka obraca się wokół elementu `id` (punkt `px`, `py`) o `turn` [°]
    /// i przesuwa o `dx`, `dy`, `dz`.
    struct Link: Equatable {
        let moveB: Bool
        let id: String
        let turn, px, py, dx, dy, dz: Double
        let text: String
    }

    /// Szybkie łączenie dwóch jednostek z kratownicami: najbliższa para wolnych, pasujących złączy. Zostaje jednostka z wieżą; gdy obie
    /// mają wieże albo żadna — przesuwa się mniejsza (przy równych — druga). Przesuwana jednostka z wieżą nie zmienia wysokości —
    /// różnica w opisie. `nil` — w którejś jednostce nie ma kratownicy albo żadne wolne złącza nie pasują.
    static func link(_ unitA: [SceneItem], _ unitB: [SceneItem], items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> Link? {
        guard unitA.contains(where: { $0.kind == .truss }), unitB.contains(where: { $0.kind == .truss }) else { return nil }
        let groundedA = unitA.contains { isTower($0) }, groundedB = unitB.contains { isTower($0) }
        let moveB = groundedA != groundedB ? groundedA : unitB.count <= unitA.count
        let moving = Set((moveB ? unitB : unitA).map(\.id)), fixed = Set((moveB ? unitA : unitB).map(\.id))
        let grounded = moveB ? groundedB : groundedA
        let free = freeJoints(items, entry: entry)
        var best: (gap: Double, fit: Fit, item: SceneItem, target: SceneItem)?
        for own in free where moving.contains(own.item.id) {
            for target in free where fixed.contains(target.item.id) {
                guard let fitted = Self.fit(own.item, index: own.index, target: target.joint, targetRotation: target.item.rotation,
                                            entry: entry(own.item)) else { continue }
                let gap = distance(target.joint, own.joint)
                if let current = best, !(gap < current.gap - 1e-9 || (gap <= current.gap + 1e-9 && abs(fitted.turn) < abs(current.fit.turn))) {
                    continue
                }
                best = (gap, fitted, own.item, target.item)
            }
        }
        guard let found = best else { return nil }
        let dz = grounded ? 0 : r3(found.fit.z - found.item.z)
        let off = grounded ? r3(found.fit.z - found.item.z) : 0
        var text = "złączem do „\(found.target.name)”"
        if abs(off) > 0.005 { text += " (złącza \(metres(abs(off))) od siebie w pionie — zmień odcinki wieży)" }
        return Link(moveB: moveB, id: found.item.id, turn: found.fit.turn, px: found.item.x, py: found.item.y,
                    dx: r3(found.fit.x - found.item.x), dy: r3(found.fit.y - found.item.y), dz: dz, text: text)
    }

    /// Przesunięcie elementów `ids` po łączeniu kratownic: obrót wokół punktu, potem przesunięcie — położenia co 1 mm.
    static func moveUnit(_ items: [SceneItem], _ ids: Set<String>, _ link: Link) -> [SceneItem] {
        let t = link.turn * .pi / 180
        let c = cos(t), s = sin(t)
        return items.map { item in
            guard ids.contains(item.id) else { return item }
            var copy = item
            let ox = item.x - link.px, oy = item.y - link.py
            copy.x = r3(link.px + ox * c - oy * s + link.dx)
            copy.y = r3(link.py + ox * s + oy * c + link.dy)
            copy.z = r3(item.z + link.dz)
            if link.turn != 0 { copy.rotation = SceneGeometry.normalize(item.rotation + link.turn) }
            return copy
        }
    }
}
