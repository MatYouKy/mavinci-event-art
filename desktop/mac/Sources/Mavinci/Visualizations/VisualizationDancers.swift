import AppKit
import Foundation

// Bawiący się goście (u559, rodzaj `dancers`) — ten sam układ co `visualizationDancers.ts` w CRM (te same działania w tej samej
// kolejności, liczby losowe mulberry32 na 32 bitach): prostokąt parkietu (`length` wzdłuż kierunku elementu × `width` w poprzek,
// środek w x, y elementu), na nim `count` osób — w parach (kobieta z mężczyzną: trzymanie taneczne 38 cm albo wolny taniec 32 cm),
// w rozproszonych grupach po 3–6 osób (w kole przodem do środka) i solo w miejscu; udziały z ustawień (`pairs`, `groups`, `women`).
// Wzrost: kobiety średnio 168 cm, mężczyźni 182 cm, odchylenie 4 cm (suma 12 losowań), najwyżej ±10 cm, do centymetra; kobiety
// w sukienkach (70 %) albo w spodniach; kolory ubrań z palety. Rozstawienie: jednostka to koło (ciało 22 cm od osi osoby, przestrzeń
// osobista do 25 cm więcej; grupa w ścisku zacieśnia koło), przestrzeń z gęstości (koła do połowy parkietu), losowe miejsca bez
// nachodzenia, po 60 próbach bez miejsca — przestrzeń mniejsza o 2,5 cm; bez miejsca przy samych ciałach (180 prób) — poza parkietem.
// Postacie — `ScenePeople.dancerMeshes` w skali wzrostu (siatka 178 cm), ubranie w kolorze osoby.

enum SceneDancers {
    static let countRange = 1...600, countDefault = 40
    static let sizeRange = 1.0...40.0, sizeDefault = 6.0
    static let shareWomen = 0.5, sharePairs = 0.4, shareGroups = 0.35
    static let heightFemale = 1.68, heightMale = 1.82, heightSd = 0.04, heightSpread = 0.1
    static let dressShare = 0.7
    static let pairClosed = 0.38, pairSlow = 0.32
    static let body = 0.22, space = 0.25
    static let groupMin = 3, groupMax = 6, groupStep = 0.1, groupRadius = 0.4, groupTightStep = 0.075, groupTightRadius = 0.3
    static let tries = 60, packing = 0.5, jitter = 30.0
    static let seedRange = 1...999_999
    static let borderWidth = 0.03, borderHeight = 0.006, borderColor = "#d3bb73"
    /// Wierzch płyty parkietu (rodzaj `dance_floor`, 2 cm) — tam stają goście.
    static let floorTop = 0.02
    static let outfitsMale = ["#f2f2ee", "#9fb8d6", "#1d1d21", "#2f3a5a", "#6b1f2b", "#8a8f96"]
    static let outfitsFemale = ["#b3202a", "#141418", "#1f2f5c", "#1f5c4a", "#c9a24a", "#e8b4b8", "#f2f2ee", "#5b2a6e"]

    /// Parkiet (jak `DancersSpec` w CRM).
    struct Spec: Equatable, Hashable {
        var count: Int
        var length: Double
        var width: Double
        var women: Double
        var pairs: Double
        var groups: Double
        var seed: Int
    }

    /// Osoba na parkiecie w układzie elementu (jak `Dancer` w CRM).
    struct Dancer: Equatable {
        var x: Double, y: Double, yaw: Double, height: Double
        var body: ScenePeople.Body
        var pose: String
        var dress: Bool
        var color: String
    }

    struct Layout: Equatable {
        var people: [Dancer]
        var overflow: Int
        var comfort: Double
        var women: Int, men: Int, pairs: Int, groups: Int, groupPeople: Int, solo: Int
    }

    private static func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { Swift.min(hi, Swift.max(lo, v)) }
    /// Zaokrąglenie jak `Math.round` w CRM (połówki w górę).
    private static func jsRound(_ v: Double) -> Double { (v + 0.5).rounded(.down) }

    /// Parkiet z parametrów (jak `dancersOf` w CRM).
    static func of(_ item: SceneItem) -> Spec {
        let p = item.params
        func number(_ key: String, _ fallback: Double) -> Double { p[key]?.number.flatMap { $0.isFinite ? $0 : nil } ?? fallback }
        let pairs = clamp(number("pairs", sharePairs), 0, 1)
        return Spec(count: Int(jsRound(clamp(number("count", Double(countDefault)), Double(countRange.lowerBound), Double(countRange.upperBound)))),
                    length: clamp(number("length", sizeDefault), sizeRange.lowerBound, sizeRange.upperBound),
                    width: clamp(number("width", sizeDefault), sizeRange.lowerBound, sizeRange.upperBound),
                    women: clamp(number("women", shareWomen), 0, 1), pairs: pairs,
                    groups: Swift.min(1 - pairs, clamp(number("groups", shareGroups), 0, 1)),
                    seed: Int(jsRound(clamp(number("seed", Double(seedRange.lowerBound)), Double(seedRange.lowerBound), Double(seedRange.upperBound)))))
    }

    /// Liczby losowe 0–1 (mulberry32, jak `random` w CRM).
    private struct Random {
        var a: UInt32
        init(_ seed: Int) { a = UInt32(truncatingIfNeeded: seed) }
        mutating func next() -> Double {
            a = a &+ 0x6d2b_79f5
            var t = a
            t = (t ^ (t >> 15)) &* (t | 1)
            t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
            return Double(t ^ (t >> 14)) / 4_294_967_296
        }
    }

    private struct Member {
        var body: ScenePeople.Body, height: Double, color: String, dress: Bool, pose: String, dx: Double, dy: Double, yaw: Double, angle: Double
    }
    private struct Unit { var members: [Member]; var reach: Double; var circle: (full: Double, tight: Double)? }

    private static var layouts: [Spec: Layout] = [:]

    /// Układ osób na parkiecie (jak `dancersLayout` w CRM); ostatnie układy w pamięci.
    static func layout(_ spec: Spec) -> Layout {
        if let known = layouts[spec] { return known }
        var r = Random(spec.seed)
        let n = spec.count
        let women = Swift.min(n, Int((Double(n) * spec.women + 0.5).rounded(.down)))
        let men = n - women
        let pairs = Swift.min(women, men, Int((Double(n) * spec.pairs / 2 + 0.5).rounded(.down)))
        var groupLeft = Swift.min(n - 2 * pairs, Int((Double(n) * spec.groups + 0.5).rounded(.down)))
        // Osoby spoza par w losowej kolejności (Fisher–Yates).
        var pool: [ScenePeople.Body] = Array(repeating: .female, count: women - pairs) + Array(repeating: .male, count: men - pairs)
        if pool.count > 1 {
            for i in stride(from: pool.count - 1, to: 0, by: -1) {
                let j = Int(r.next() * Double(i + 1))
                pool.swapAt(i, j)
            }
        }
        // Grupy po 3–6 osób (bez reszty 1–2 osób), pary, solo.
        var kinds: [String] = []
        var bodies: [[ScenePeople.Body]] = []
        var k = 0
        var groupPeople = 0
        while groupLeft >= groupMin {
            var size = Swift.min(groupMin + Int(r.next() * Double(groupMax - groupMin + 1)), groupLeft)
            let rest = groupLeft - size
            if rest > 0 && rest < groupMin { size = size + rest <= groupMax ? size + rest : size - (groupMin - rest) }
            kinds.append("group")
            bodies.append(Array(pool[k..<k + size]))
            k += size
            groupLeft -= size
            groupPeople += size
        }
        let groups = kinds.count
        for _ in 0..<pairs {
            kinds.append("pair")
            bodies.append([.male, .female])
        }
        while k < pool.count {
            kinds.append("solo")
            bodies.append([pool[k]])
            k += 1
        }
        // Wygląd osób: wzrost, kolor ubrania, sukienka (kobiety), postawa — w kolejności jednostek.
        func height(_ body: ScenePeople.Body) -> Double {
            var z = -6.0
            for _ in 0..<12 { z += r.next() }
            let h = (body == .female ? heightFemale : heightMale) + clamp(z * heightSd, -heightSpread, heightSpread)
            return (h * 100 + 0.5).rounded(.down) / 100
        }
        func outfit(_ body: ScenePeople.Body) -> String {
            let list = body == .female ? outfitsFemale : outfitsMale
            return list[Int(r.next() * Double(list.count))]
        }
        func dressed(_ body: ScenePeople.Body) -> Bool { body == .female && r.next() < dressShare }
        func solo() -> String { ScenePeople.soloPoses[Int(r.next() * Double(ScenePeople.soloPoses.count))] }
        var units: [Unit] = []
        for u in kinds.indices {
            let list = bodies[u]
            if kinds[u] == "group" {
                let count = list.count
                let start = r.next() * 360
                var members: [Member] = []
                for i in 0..<count {
                    let body = list[i]
                    let h = height(body)
                    let color = outfit(body)
                    let dress = dressed(body)
                    let pose = solo()
                    let turn = (r.next() - 0.5) * jitter
                    let a = start + 360 * Double(i) / Double(count)
                    members.append(Member(body: body, height: h, color: color, dress: dress, pose: pose, dx: 0, dy: 0, yaw: a + 180 + turn, angle: a))
                }
                units.append(Unit(members: members, reach: 0,
                                  circle: (full: Swift.max(groupRadius, groupStep * Double(count)),
                                           tight: Swift.max(groupTightRadius, groupTightStep * Double(count)))))
            } else if kinds[u] == "pair" {
                let angle = r.next() * 360
                let slow = r.next() < 0.5
                let half = (slow ? pairSlow : pairClosed) / 2
                let hm = height(.male)
                let cm = outfit(.male)
                let hw = height(.female)
                let cw = outfit(.female)
                let dw = dressed(.female)
                let rad = angle * Double.pi / 180
                let ux = cos(rad), uy = sin(rad)
                units.append(Unit(members: [
                    Member(body: .male, height: hm, color: cm, dress: false, pose: slow ? "slow_man" : "closed_man", dx: -half * ux, dy: -half * uy, yaw: angle, angle: 0),
                    Member(body: .female, height: hw, color: cw, dress: dw, pose: slow ? "slow_woman" : "closed_woman", dx: half * ux, dy: half * uy,
                           yaw: angle + 180, angle: 0),
                ], reach: half + body, circle: nil))
            } else {
                let yaw = r.next() * 360
                let one = list[0]
                let h = height(one)
                let color = outfit(one)
                let dress = dressed(one)
                let pose = solo()
                units.append(Unit(members: [Member(body: one, height: h, color: color, dress: dress, pose: pose, dx: 0, dy: 0, yaw: yaw, angle: 0)],
                                  reach: body, circle: nil))
            }
        }
        // Promień ciała jednostki przy poziomie przestrzeni (0–10): grupa — koło od ścisku do pełnej przestrzeni.
        func reach(_ unit: Unit, _ lvl: Int) -> Double {
            guard let circle = unit.circle else { return unit.reach }
            return circle.tight + (circle.full - circle.tight) * Double(lvl) / 10 + body
        }
        // Przestrzeń osobista z gęstości: największa (krok 2,5 cm), przy której koła zajmują najwyżej `packing` parkietu.
        let step = space / 10
        let area = spec.length * spec.width
        var level = 10
        while level > 0 {
            var need = 0.0
            for unit in units {
                let q = reach(unit, level) + step * Double(level)
                need += Double.pi * q * q
            }
            if need <= packing * area { break }
            level -= 1
        }
        // Rozstawienie: losowe miejsca bez nachodzenia kół; brak miejsca przez `tries` prób — mniejsza przestrzeń.
        var placed: [(x: Double, y: Double, reach: Double)] = []
        var people: [Dancer] = []
        var overflow = 0
        for unit in units {
            var found = false
            var fx = 0.0, fy = 0.0, own = 0.0
            while true {
                own = reach(unit, level)
                let hx = Swift.max(0, spec.length / 2 - own)
                let hy = Swift.max(0, spec.width / 2 - own)
                let extra = 2 * step * Double(level)
                let count = level == 0 ? 3 * tries : tries
                var t = 0
                while t < count && !found {
                    let x = (r.next() * 2 - 1) * hx
                    let y = (r.next() * 2 - 1) * hy
                    var free = true
                    for p in placed {
                        let dx = x - p.x, dy = y - p.y
                        let m = own + p.reach + extra
                        if dx * dx + dy * dy < m * m {
                            free = false
                            break
                        }
                    }
                    if free {
                        found = true
                        fx = x
                        fy = y
                    }
                    t += 1
                }
                if found || level == 0 { break }
                level -= 1
            }
            if !found {
                overflow += unit.members.count
                continue
            }
            placed.append((x: fx, y: fy, reach: own))
            let radius = own - body
            for m in unit.members {
                let rad = m.angle * Double.pi / 180
                let dx = unit.circle != nil ? radius * cos(rad) : m.dx
                let dy = unit.circle != nil ? radius * sin(rad) : m.dy
                let yaw = (m.yaw.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
                people.append(Dancer(x: fx + dx, y: fy + dy, yaw: yaw, height: m.height, body: m.body, pose: m.pose, dress: m.dress, color: m.color))
            }
        }
        let out = Layout(people: people, overflow: overflow, comfort: Double(level) / 10, women: women, men: men, pairs: pairs, groups: groups,
                         groupPeople: groupPeople, solo: n - 2 * pairs - groupPeople)
        if layouts.count > 32 { layouts.removeAll() }
        layouts[spec] = out
        return out
    }

    /// Obrys na rzucie w układzie elementu: parkiet.
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        (-spec.length / 2, spec.length / 2, -spec.width / 2, spec.width / 2)
    }

    /// Najwyższy punkt osób nad spodem (ręce w górze) [m]; pusty parkiet — obrys.
    static func top(_ spec: Spec) -> Double {
        var top = borderHeight
        for p in layout(spec).people {
            let meshTop = ScenePeople.dancerMeshes(p.pose, p.body, p.dress).reduce(0.0) { Swift.max($0, $1.max.z) }
            top = Swift.max(top, meshTop * p.height / ScenePeople.base)
        }
        return top
    }

    /// Kolor części siatki osoby: ubranie — kolor osoby, reszta (skóra, włosy, spodnie, buty) — z siatki.
    static func partColor(_ mesh: NSColor, _ dancer: Dancer) -> NSColor {
        mesh.hexString.lowercased() == ScenePeople.dancerOutfit ? (NSColor(hex: dancer.color) ?? mesh) : mesh
    }

    /// Parkiet pod punktem (jak `danceFloorFit` w CRM): środek, kierunek, wymiary i wysokość stóp (wierzch płyty) dla bawiących się
    /// gości; `nil` — poza parkietami.
    static func danceFloorFit(_ items: [SceneItem], _ x: Double, _ y: Double)
        -> (x: Double, y: Double, z: Double, rotation: Double, length: Double, width: Double)? {
        for floor in items where floor.kind == .dance_floor {
            let length = floor.number("length", 6), width = floor.number("width", 6)
            let t = floor.rotation * .pi / 180
            let c = cos(t), s = sin(t)
            let lx = (x - floor.x) * c + (y - floor.y) * s
            let ly = -(x - floor.x) * s + (y - floor.y) * c
            guard lx >= -1e-9, lx <= length + 1e-9, abs(ly) <= width / 2 + 1e-9 else { continue }
            func r3(_ v: Double) -> Double { jsRound(v * 1000) / 1000 }
            return (r3(floor.x + length / 2 * c), r3(floor.y + length / 2 * s), r3(floor.z + floorTop), floor.rotation,
                    r3(clamp(length, sizeRange.lowerBound, sizeRange.upperBound)), r3(clamp(width, sizeRange.lowerBound, sizeRange.upperBound)))
        }
        return nil
    }
}
