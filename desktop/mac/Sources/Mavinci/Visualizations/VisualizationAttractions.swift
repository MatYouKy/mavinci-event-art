import AppKit
import Foundation

// Atrakcje (u477, rodzaj `attraction`) — te same liczby i bryły co `visualizationAttractions.ts` w CRM i
// `mavinci_cad/attractions.py` w wizualizatorze: stół do ruletki z planszą europejską i kołem (karta 245 × 145 × 90 cm), koło
// ruletki (37 numerów, 80 cm ze zdjęć), stoły Hot Casino do blackjacka i pokera (200 × 100 × 78 cm ze zdjęć), stół okrągły
// Texas Hold'em (karta 120 × 120 × 78 cm), fotolustro (80 × 50 × 165 cm ze zdjęć) z lampą błyskową Quadralite Move X 200 i czaszą
// 41,5 cm na statywie, ścianka dmuchana (karta Budka4u 300 × 230 × 23 cm, łuk z ustawień). Bryła przodem w +x (gracze, osoby
// przed lustrem), środek obrysu w (0, 0), podłoga w z = 0; wymiary z karty magazynu albo typowe.

enum SceneAttractions {
    enum Kind: String, CaseIterable, Identifiable {
        case roulette, blackjack, poker, texas, wheel, mirror, wall
        var id: String { rawValue }
        var label: String {
            switch self {
            case .roulette: return "Stół do ruletki"
            case .blackjack: return "Stół do blackjacka"
            case .poker: return "Stół do pokera"
            case .texas: return "Stół okrągły Texas Hold’em"
            case .wheel: return "Koło ruletki"
            case .mirror: return "Fotolustro"
            case .wall: return "Ścianka dmuchana"
            }
        }
        var casino: Bool { self != .mirror && self != .wall }
        /// Stoły do gry (sukno, żetony).
        var gameTable: Bool { self == .roulette || self == .blackjack || self == .poker || self == .texas }
        /// Szukanie kart w magazynie (jak `attractionQuery` w CRM).
        var query: String {
            switch self {
            case .roulette, .wheel: return "ruletk"
            case .blackjack: return "blackjack"
            case .poker: return "poker"
            case .texas: return "texas"
            case .mirror: return "fotolustr"
            case .wall: return "dmuchan"
            }
        }
        /// Domyślny kolor sukna albo ścianki (jak `attractionColor` w CRM).
        var color: String {
            switch self {
            case .roulette: return "#1f4e8c"
            case .blackjack, .poker: return "#2f3134"
            case .texas: return "#1f5a30"
            case .wall: return SceneAttractions.wallColor
            case .wheel, .mirror: return ""
            }
        }
    }

    enum LampSide: String, CaseIterable, Identifiable {
        case left, right
        var id: String { rawValue }
        var label: String { self == .left ? "Z lewej" : "Z prawej" }
    }

    static let wood = "#4a2617", printColor = "#c9a54a", rail = "#151515", metal = "#c3c6ca", red = "#b3141d", black = "#141414", green = "#1d7a43"
    static let chips = ["#b3141d", "#151515", "#1d7a43", "#1f4e8c", "#e8e4dc"]
    /// Wymiary z karty — w tych granicach (stoły: dłuższy bok, krótszy, wysokość; okrągły i koło — średnica).
    static let tableW = 0.8...3.5, tableD = 0.6...2.0, tableH = 0.6...1.2, roundD = 0.8...2.0, wheelD = 0.4...1.0
    static let mirrorW = 0.5...1.5, mirrorD = 0.3...1.0, mirrorH = 1.2...2.2, wallW = 1.0...6.0, wallH = 1.0...3.5, wallT = 0.1...0.6
    static let roulette = (length: 2.45, width: 1.45, height: 0.9, top: 0.04, rail: 0.1, border: 0.06, leg: 0.08, legInset: 0.12, apron: 0.1,
                           cellW: 0.075, cellH: 0.1, zone: 0.12)
    static let wheel = (diameter: 0.8, range: 0.5...0.9, height: 0.465, wood: "#6b3a1f", pocket: "#2d6a3e", turret: "#8b7a63", knob: "#e8e0d0")
    static let hotCasino = (width: 2.0, depth: 1.0, height: 0.78, top: 0.045, border: 0.09, leg: 0.08)
    static let texas = (diameter: 1.2, height: 0.78, rail: 0.14, tube: 0.0125, dots: "#e3c84a")
    static let mirror = (width: 0.8, depth: 0.5, height: 1.65, tilt: 10.0, frame: 0.07, slab: 0.03, edge: 0.012, body: "#1a1a1c", trim: "#b9bcc0",
                         frameColor: "#9ea2a6", glass: "#20262e")
    /// Lampa na wierzchu skrzyni (od u561, jak na zdjęciu karty): oś sztycy 12 cm od boku w połowie wierzchu, środek głowicy 24 cm nad
    /// wierzchem, płytka 8 × 8 × 0,8 cm, sztyca Ø 32 mm.
    static let lampMount = (inset: 0.12, raise: 0.24, plate: 0.08, plateH: 0.008, post: 0.016)
    static let lamp = (length: 0.34, width: 0.114, height: 0.219, dish: 0.415, dishDepth: 0.17, black: "#1a1a1a", diffuser: "#f4f4f2")
    static let wallColor = "#c9cdd2"
    static let wall = (width: 3.0, height: 2.3, thickness: 0.23, curve: 0.0...1.2, curveDefault: 0.6, cols: 17, rows: 11)

    /// Numery na kole europejskim (od zera) i czerwone pola.
    static let wheelNumbers = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28,
                               12, 35, 3, 26]
    static let redNumbers: Set<Int> = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]

    /// Karty atrakcji z magazynu (u477): stoły, koło, fotolustro i ścianka według rodzaju, lampa i czasza przy fotolustrze.
    struct Cards {
        var types: [Kind: SceneCatalogItem] = [:]
        var lamp: SceneCatalogItem?
        var dish: SceneCatalogItem?
    }
    /// Szukanie kart atrakcji w magazynie (jak `ATTRACTION_SEARCH` w CRM).
    static let search = ["ruletk", "blackjack", "poker", "fotolustr", "dmuchan", "quadralite", "czasza"]

    /// Atrakcja do bryły (jak `AttractionSpec` w CRM).
    struct Spec: Equatable {
        var kind: Kind
        var w: Double, d: Double, h: Double
        var fromCard: Bool
        var color: String
        var wheel: Bool
        var wheelD: Double
        var chips: Bool
        var lamp: Bool
        var side: LampSide
        var curve: Double
    }

    private static func clamp(_ v: Double, _ r: ClosedRange<Double>) -> Double { Swift.min(r.upperBound, Swift.max(r.lowerBound, v)) }
    private static func has(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }
    private static func text(_ card: SceneCatalogEntry) -> String { "\(card.name) \(card.brand ?? "") \(card.model ?? "")" }

    /// Rodzaj atrakcji z karty magazynu (jak `attractionCardType` w CRM); `nil` — karta nie jest stołem do gry, kołem, fotolustrem
    /// ani ścianką.
    static func cardType(_ card: SceneCatalogEntry?) -> Kind? {
        guard let card else { return nil }
        let t = text(card)
        if has(t, #"ko[łl]o\b.*ruletk|ruletk\w*.*\bko[łl]o|roulette\s*wheel"#) { return .wheel }
        if has(t, "ruletk|roulette") { return .roulette }
        if has(t, #"black\s*-?jack"#) { return .blackjack }
        if has(t, "texas|hold.?em") { return .texas }
        if has(t, "poker") { return .poker }
        if has(t, #"fotolustr|magic\s*mirror|photo\s*mirror"#) { return .mirror }
        if has(t, "dmuchan|inflatab") { return .wall }
        return nil
    }
    /// Karta lampy błyskowej przy fotolustrze (Quadralite) i czaszy fotograficznej.
    static func isLampCard(_ card: SceneCatalogEntry?) -> Bool { card.map { has(text($0), #"quadralite|lampa\s+b[łl]yskow"#) } ?? false }
    static func isDishCard(_ card: SceneCatalogEntry?) -> Bool { card.map { has(text($0), "czasza") } ?? false }

    /// Wysokość koła ruletki (wierzch gałki wieżyczki) ze średnicy.
    static func wheelHeight(_ diameter: Double) -> Double { wheel.height * diameter }

    /// Atrakcja z parametrów elementu i karty (jak `attractionOf` w CRM).
    static func of(_ item: SceneItem, _ card: SceneCatalogEntry?) -> Spec {
        let p = item.params
        let kind = p["type"]?.string.flatMap(Kind.init(rawValue:)) ?? cardType(card) ?? .roulette
        let size = card?.size
        let long = size.map { Swift.max($0.w, $0.d) }
        let short = size.map { Swift.min($0.w, $0.d) }
        var w: Double, d: Double, h: Double
        switch kind {
        case .roulette, .blackjack, .poker:
            let typical = kind == .roulette ? (roulette.length, roulette.width, roulette.height) : (hotCasino.width, hotCasino.depth, hotCasino.height)
            w = clamp(long ?? typical.0, tableW)
            d = clamp(short ?? typical.1, tableD)
            h = clamp(size?.h ?? typical.2, tableH)
        case .texas:
            w = clamp(long ?? texas.diameter, roundD)
            d = w
            h = clamp(size?.h ?? texas.height, tableH)
        case .wheel:
            w = clamp(long ?? wheel.diameter, wheelD)
            d = w
            h = wheelHeight(w)
        case .mirror:
            w = clamp(size?.w ?? mirror.width, mirrorW)
            d = clamp(size?.d ?? mirror.depth, mirrorD)
            h = clamp(size?.h ?? mirror.height, mirrorH)
        case .wall:
            w = clamp(long ?? wall.width, wallW)
            d = clamp(short ?? wall.thickness, wallT)
            h = clamp(size?.h ?? wall.height, wallH)
        }
        let own = p["color"]?.string
        let valid = own.flatMap { $0.count == 7 && $0.hasPrefix("#") && NSColor(hex: $0) != nil ? $0.lowercased() : nil }
        let color = (kind == .wall || kind.gameTable) ? valid ?? kind.color : kind.color
        let wheelDiameter = kind == .wheel ? w : clamp(p["wheel_d"]?.number ?? wheel.diameter, wheel.range)
        let curve = kind == .wall ? clamp(p["curve"]?.number ?? wall.curveDefault, 0...Swift.max(0, Swift.min(wall.curve.upperBound, (w - d) / 2))) : 0
        return Spec(kind: kind, w: w, d: d, h: h, fromCard: size != nil, color: color,
                    wheel: kind == .roulette && p["wheel"]?.bool != false, wheelD: wheelDiameter,
                    chips: kind.gameTable && p["chips"]?.bool != false,
                    lamp: kind == .mirror && p["lamp"]?.bool != false,
                    side: p["side"]?.string == "right" ? .right : .left, curve: curve)
    }

    /// Karty z magazynu doliczane do listy sprzętu (jak `attractionCards` w CRM): koło na ruletce, lampa i czasza przy fotolustrze.
    static func cards(_ item: SceneItem) -> [String] {
        guard item.kind == .attraction else { return [] }
        let p = item.params
        var ids: [String] = []
        func take(_ key: String) { if let id = p[key]?.string, UUID(uuidString: id) != nil { ids.append(id) } }
        if p["type"]?.string == "roulette", p["wheel"]?.bool != false { take("wheel_id") }
        if p["type"]?.string == "mirror", p["lamp"]?.bool != false { take("lamp_id"); take("dish_id") }
        return ids
    }

    /// Pochylenie przodu skrzyni fotolustra (tangens) i przednia krawędź wierzchu (x).
    private static func mirrorTop(_ spec: Spec) -> (tan: Double, xt: Double) {
        let t = Swift.min(tan(mirror.tilt * Double.pi / 180), (spec.d - 0.1) / spec.h)
        return (t, spec.d / 2 - spec.h * t)
    }

    /// Oś sztycy lampy na wierzchu fotolustra: w połowie wierzchu, 12 cm od boku po stronie z ustawień (z lewej patrząc na lustro: −y).
    static func lampSpot(_ spec: Spec) -> SIMD2<Double> {
        SIMD2((-spec.d / 2 + mirrorTop(spec).xt) / 2, (spec.side == .left ? -1 : 1) * (spec.w / 2 - lampMount.inset))
    }

    /// Lampa: środek głowicy, kierunek świecenia (1,2 m przed skrzynią, 1,4 m nad podłogą), bok i góra głowicy.
    private static func lampAim(_ spec: Spec) -> (head: V3, a: V3, sd: V3, up: V3) {
        let spot = lampSpot(spec)
        let head = V3(spot.x, spot.y, spec.h + lampMount.raise)
        let a = unit(V3(spec.d / 2 + 1.2, 0, 1.4) - head)
        let sd = unit(cross(a, V3(0, 0, 1)))
        return (head, a, sd, cross(sd, a))
    }

    /// Środek obręczy czaszy lampy fotolustra i jej promień.
    private static func lampDish(_ spec: Spec) -> (rim: V3, r: Double) {
        let aim = lampAim(spec)
        let rim: V3 = aim.a * (lamp.length / 2 + 0.03 + lamp.dishDepth)
        return (aim.head + rim, lamp.dish / 2)
    }

    /// Wierzch lampy fotolustra: obręcz czaszy, uchwyt albo głowica.
    private static func lampTop(_ spec: Spec) -> Double {
        let aim = lampAim(spec)
        let az = aim.a.z, upz = aim.up.z
        let dish = aim.head.z + az * (lamp.length / 2 + 0.03 + lamp.dishDepth) + lamp.dish / 2 * Swift.max(0, 1 - az * az).squareRoot()
        let handle = aim.head.z + upz * 0.13 + abs(az) * 0.08 + abs(upz) * 0.012
        let body = aim.head.z + abs(az) * (lamp.length / 2) + upz * (lamp.height / 2)
        return Swift.max(dish, handle, body)
    }

    /// Obrys atrakcji w układzie elementu (jak `attractionFootprint` w CRM).
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        var x0 = -spec.d / 2, x1 = spec.d / 2, y0 = -spec.w / 2, y1 = spec.w / 2
        if spec.kind == .mirror {
            x1 += mirror.slab
            if spec.lamp {
                let dish = lampDish(spec)
                x1 = Swift.max(x1, dish.rim.x + dish.r)
                y0 = Swift.min(y0, dish.rim.y - dish.r); y1 = Swift.max(y1, dish.rim.y + dish.r)
            }
        }
        if spec.kind == .wall {
            x0 = -spec.curve / 2 - spec.d / 2
            x1 = spec.curve / 2 + spec.d / 2
        }
        return (x0, x1, y0, y1)
    }

    /// Wierzch atrakcji nad jej spodem (jak `attractionTop` w CRM).
    static func top(_ spec: Spec) -> Double {
        switch spec.kind {
        case .roulette: return Swift.max(spec.h, spec.wheel ? spec.h - 0.05 + wheelHeight(spec.wheelD) : 0)
        case .blackjack: return spec.h + (spec.chips ? 0.11 : 0)
        case .poker: return spec.h + (spec.chips ? 0.044 : 0)
        case .mirror: return Swift.max(spec.h + mirror.edge, spec.lamp ? lampTop(spec) : 0)
        default: return spec.h
        }
    }

    // MARK: Pomocnicze

    private typealias V3 = SIMD3<Double>
    private typealias P2 = SIMD2<Double>
    private typealias Piece = SceneStructures.Piece

    private static func dot(_ a: V3, _ b: V3) -> Double { a.x * b.x + a.y * b.y + a.z * b.z }
    private static func cross(_ a: V3, _ b: V3) -> V3 { V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x) }
    private static func unit(_ a: V3) -> V3 {
        let l = (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot()
        return l > 1e-12 ? a / l : V3(0, 0, 1)
    }

    /// Części według koloru, w kolejności pierwszego użycia (jak `Pieces` w CRM).
    private final class Parts {
        private var order: [String] = []
        private var pieces: [String: Piece] = [:]
        func of(_ color: String) -> Piece {
            if let found = pieces[color] { return found }
            let piece = Piece()
            pieces[color] = piece
            order.append(color)
            return piece
        }
        func done(_ prefix: String) -> [StructureMesh] {
            var out: [StructureMesh] = []
            for color in order {
                guard let piece = pieces[color], !piece.positions.isEmpty else { continue }
                var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
                for p in piece.positions {
                    lo = pointwiseMin(lo, p)
                    hi = pointwiseMax(hi, p)
                }
                let mesh = MeyerMesh(key: "\(prefix):\(out.count)", color: NSColor(hex: color) ?? .gray, positions: piece.positions, normals: piece.normals)
                out.append(StructureMesh(mesh: mesh, min: lo, max: hi))
            }
            return out
        }
    }

    /// Trójkąt zwrócony w stronę normalnych.
    private static func tri(_ piece: Piece, _ a: V3, _ b: V3, _ c: V3, _ na: V3, _ nb: V3, _ nc: V3) {
        let e = cross(b - a, c - a)
        let n: V3 = na + nb + nc
        if dot(e, n) < 0 { piece.tri(a, c, b, na, nc, nb) } else { piece.tri(a, b, c, na, nb, nc) }
    }

    /// Bryła obrotowa wokół osi z przez `c`: profil (r, z) — powierzchnia po prawej stronie kierunku profilu.
    private static func revolve(_ piece: Piece, _ c: V3, _ profile: [P2], _ sides: Int) {
        guard profile.count > 1 else { return }
        for i in 0..<(profile.count - 1) {
            let r0 = profile[i].x, z0 = profile[i].y, r1 = profile[i + 1].x, z1 = profile[i + 1].y
            let len = ((r1 - r0) * (r1 - r0) + (z1 - z0) * (z1 - z0)).squareRoot()
            guard len >= 1e-9 else { continue }
            let nr = (z1 - z0) / len, nz = -(r1 - r0) / len
            for k in 0..<sides {
                let t0 = 2 * Double.pi * Double(k) / Double(sides), t1 = 2 * Double.pi * Double(k + 1) / Double(sides)
                let c0 = cos(t0), s0 = sin(t0), c1 = cos(t1), s1 = sin(t1)
                let a = V3(c.x + r0 * c0, c.y + r0 * s0, c.z + z0)
                let b = V3(c.x + r0 * c1, c.y + r0 * s1, c.z + z0)
                let e = V3(c.x + r1 * c1, c.y + r1 * s1, c.z + z1)
                let f = V3(c.x + r1 * c0, c.y + r1 * s0, c.z + z1)
                let n0 = V3(nr * c0, nr * s0, nz), n1 = V3(nr * c1, nr * s1, nz)
                if r0 > 1e-9 { tri(piece, a, b, e, n0, n1, n1) }
                if r1 > 1e-9 { tri(piece, a, e, f, n0, n1, n0) }
            }
        }
    }

    /// Pasek nadruku (linia o szerokości `w`) na płaszczyźnie z.
    private static func strip(_ piece: Piece, _ a: P2, _ b: P2, _ z: Double, _ w: Double) {
        let dx = b.x - a.x, dy = b.y - a.y
        let l = (dx * dx + dy * dy).squareRoot()
        guard l >= 1e-9 else { return }
        let px = -dy / l * (w / 2), py = dx / l * (w / 2)
        piece.flat([V3(a.x - px, a.y - py, z), V3(b.x - px, b.y - py, z), V3(b.x + px, b.y + py, z), V3(a.x + px, a.y + py, z)], V3(0, 0, 1))
    }

    /// Owal z `n` boków (półosie rx wzdłuż x, ry wzdłuż y) na płaszczyźnie z.
    private static func oval(_ piece: Piece, _ c: P2, _ rx: Double, _ ry: Double, _ z: Double, _ n: Int) {
        var pts: [V3] = []
        for k in 0..<n {
            let t = 2 * Double.pi * Double(k) / Double(n)
            pts.append(V3(c.x + rx * cos(t), c.y + ry * sin(t), z))
        }
        piece.flat(pts, V3(0, 0, 1))
    }

    /// Wielokąt wypukły odsunięty do środka o `d` (wierzchołki przeciwnie do ruchu wskazówek zegara).
    private static func inset(_ poly: [P2], _ d: Double) -> [P2] {
        let n = poly.count
        var lines: [(p: P2, dir: P2)] = []
        for i in 0..<n {
            let p = poly[i], q = poly[(i + 1) % n]
            let l = ((q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y)).squareRoot()
            let dir = P2((q.x - p.x) / l, (q.y - p.y) / l)
            lines.append((P2(p.x - dir.y * d, p.y + dir.x * d), dir))
        }
        var out: [P2] = []
        for i in 0..<n {
            let a = lines[(i + n - 1) % n], b = lines[i]
            let den = a.dir.x * b.dir.y - a.dir.y * b.dir.x
            let t = ((b.p.x - a.p.x) * b.dir.y - (b.p.y - a.p.y) * b.dir.x) / den
            out.append(P2(a.p.x + a.dir.x * t, a.p.y + a.dir.y * t))
        }
        return out
    }

    /// Ramka między wielokątem `outer` a `inner`: wierzch na z1, boki od z0.
    private static func ring(_ piece: Piece, _ outer: [P2], _ inner: [P2], _ z0: Double, _ z1: Double) {
        let n = outer.count
        for i in 0..<n {
            let j = (i + 1) % n
            let a = outer[i], b = outer[j], c = inner[j], d = inner[i]
            piece.flat([V3(a.x, a.y, z1), V3(b.x, b.y, z1), V3(c.x, c.y, z1), V3(d.x, d.y, z1)], V3(0, 0, 1))
            let lo = ((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)).squareRoot()
            let out = V3((b.y - a.y) / lo, -(b.x - a.x) / lo, 0)
            piece.flat([V3(a.x, a.y, z0), V3(b.x, b.y, z0), V3(b.x, b.y, z1), V3(a.x, a.y, z1)], out)
            piece.flat([V3(d.x, d.y, z0), V3(c.x, c.y, z0), V3(c.x, c.y, z1), V3(d.x, d.y, z1)], -out)
        }
    }

    /// Prostopadłościan w układzie lokalnym (początek `o`, osie `u`, `v`, `n`).
    private static func slab(_ piece: Piece, _ o: V3, _ u: V3, _ v: V3, _ n: V3, _ ur: P2, _ vr: P2, _ nr: P2) {
        func p(_ a: Double, _ b: Double, _ c: Double) -> V3 {
            let du: V3 = u * a
            let dv: V3 = v * b
            let dn: V3 = n * c
            return o + du + dv + dn
        }
        piece.flat([p(ur.x, vr.x, nr.y), p(ur.y, vr.x, nr.y), p(ur.y, vr.y, nr.y), p(ur.x, vr.y, nr.y)], n)
        piece.flat([p(ur.x, vr.x, nr.x), p(ur.y, vr.x, nr.x), p(ur.y, vr.y, nr.x), p(ur.x, vr.y, nr.x)], -n)
        piece.flat([p(ur.y, vr.x, nr.x), p(ur.y, vr.y, nr.x), p(ur.y, vr.y, nr.y), p(ur.y, vr.x, nr.y)], u)
        piece.flat([p(ur.x, vr.x, nr.x), p(ur.x, vr.y, nr.x), p(ur.x, vr.y, nr.y), p(ur.x, vr.x, nr.y)], -u)
        piece.flat([p(ur.x, vr.y, nr.x), p(ur.y, vr.y, nr.x), p(ur.y, vr.y, nr.y), p(ur.x, vr.y, nr.y)], v)
        piece.flat([p(ur.x, vr.x, nr.x), p(ur.y, vr.x, nr.x), p(ur.y, vr.x, nr.y), p(ur.x, vr.x, nr.y)], -v)
    }

    // MARK: Koło ruletki

    private static func buildWheel(_ parts: Parts, _ c: V3, _ diameter: Double) {
        let R = diameter / 2
        let S = 48
        let wood = parts.of(wheel.wood)
        func at(_ r: Double, _ z: Double) -> P2 { P2(r * R, z * R) }
        revolve(wood, c, [at(0.86, 0), at(0.95, 0.05), at(1, 0.3), at(1, 0.42), at(0.97, 0.46), at(0.92, 0.46), at(0.9, 0.42), at(0.72, 0.34), at(0.7, 0.33)], S)
        wood.disk(c, V3(0, 0, -1), 0.86 * R, S)
        let redP = parts.of(red), blackP = parts.of(black), greenP = parts.of(green)
        let n = wheelNumbers.count
        for k in 0..<n {
            let a0 = 2 * Double.pi * Double(k) / Double(n), a1 = 2 * Double.pi * Double(k + 1) / Double(n)
            let z = c.z + 0.33 * R
            func pt(_ r: Double, _ a: Double) -> V3 { V3(c.x + r * R * cos(a), c.y + r * R * sin(a), z) }
            let v = wheelNumbers[k]
            let piece = v == 0 ? greenP : redNumbers.contains(v) ? redP : blackP
            piece.flat([pt(0.62, a0), pt(0.7, a0), pt(0.7, a1), pt(0.62, a1)], V3(0, 0, 1))
        }
        revolve(wood, c, [at(0.62, 0.33), at(0.62, 0.3)], S)
        parts.of(wheel.pocket).annulus(c + V3(0, 0, 0.3 * R), V3(0, 0, 1), 0.52 * R, 0.62 * R, S)
        let metalP = parts.of(metal)
        for k in 0..<n {
            let a = 2 * Double.pi * Double(k) / Double(n)
            let z = c.z + 0.3125 * R
            metalP.beam(V3(c.x + 0.52 * R * cos(a), c.y + 0.52 * R * sin(a), z), V3(c.x + 0.62 * R * cos(a), c.y + 0.62 * R * sin(a), z),
                        0.004 * R, 0.0125 * R, V3(-sin(a), cos(a), 0))
        }
        for k in 0..<8 {
            let a = 2 * Double.pi * Double(k) / 8 + Double.pi / 8
            let z = c.z + (0.34 + (0.8 - 0.72) / 0.18 * 0.08 + 0.006) * R
            metalP.beam(V3(c.x + 0.785 * R * cos(a), c.y + 0.785 * R * sin(a), z), V3(c.x + 0.815 * R * cos(a), c.y + 0.815 * R * sin(a), z),
                        0.012 * R, 0.006 * R, V3(-sin(a), cos(a), 0))
        }
        revolve(wood, c, [at(0.52, 0.3), at(0.3, 0.37), at(0.14, 0.42), at(0.1, 0.44)], S)
        revolve(parts.of(wheel.turret), c, [at(0.1, 0.44), at(0.1, 0.47), at(0.06, 0.5), at(0.085, 0.56), at(0.05, 0.62), at(0.075, 0.67), at(0.04, 0.73),
                                            at(0.065, 0.78), at(0.03, 0.84), at(0.03, 0.88), at(0, 0.88)], 24)
        parts.of(wheel.knob).sphere(c + V3(0, 0, 0.9 * R), V3(0, 0, 1), 0.03 * R, 6, 12)
    }

    // MARK: Stół do ruletki

    private static func buildRoulette(_ parts: Parts, _ s: Spec) {
        let R = roulette
        let W = s.w, D = s.d
        let top = s.h - 0.05
        let woodP = parts.of(wood)
        let lx = D / 2 - R.legInset, ly = W / 2 - R.legInset, lh = R.leg / 2
        for sx in [-1.0, 1.0] {
            for sy in [-1.0, 1.0] { woodP.box(sx * lx - lh, sx * lx + lh, sy * ly - lh, sy * ly + lh, 0, top - R.top) }
        }
        let ax = lx + lh, ay = ly + lh, t = 0.025
        let az0 = top - R.top - R.apron, az1 = top - R.top
        woodP.box(-ax, ax, ay - t, ay, az0, az1)
        woodP.box(-ax, ax, -ay, -ay + t, az0, az1)
        woodP.box(ax - t, ax, -ay + t, ay - t, az0, az1)
        woodP.box(-ax, -ax + t, -ay + t, ay - t, az0, az1)
        woodP.box(-D / 2, D / 2, -W / 2, W / 2, top - R.top, top)
        let zone = s.wheelD + R.zone
        let fx0 = -D / 2 + R.border, fx1 = D / 2 - R.rail, fy0 = -W / 2 + R.rail, fy1 = W / 2 - R.rail - zone
        let fz = top + 0.001
        parts.of(s.color).flat([V3(fx0, fy0, fz), V3(fx1, fy0, fz), V3(fx1, fy1, fz), V3(fx0, fy1, fz)], V3(0, 0, 1))
        let railP = parts.of(rail)
        let rr = R.rail / 2
        let fxr = D / 2 - rr
        railP.frustum(V3(fxr, -W / 2 + rr, top), V3(fxr, W / 2 - rr, top), rr, rr, 16, caps: false)
        for sy in [-1.0, 1.0] {
            railP.frustum(V3(-D / 2, sy * (W / 2 - rr), top), V3(fxr, sy * (W / 2 - rr), top), rr, rr, 16, caps: true)
            railP.sphere(V3(fxr, sy * (W / 2 - rr), top), V3(0, 0, 1), rr, 8, 16)
        }
        let k = Swift.min(1, (fy1 - fy0 - 0.08) / (14 * R.cellW), (fx1 - fx0 - 0.08) / (5 * R.cellH))
        if k > 0.2 {
            let cw = R.cellW * k, ch = R.cellH * k
            let yc = (fy0 + fy1) / 2, xc = (fx0 + fx1) / 2
            let yHi = yc + 7 * cw, yLo = yc - 7 * cw, xLo = xc - 2.5 * ch
            let z = fz + 0.0005
            let lw = 0.005
            let gold = parts.of(printColor)
            for r in [0.0, 3.0] { strip(gold, P2(xLo + r * ch, yLo), P2(xLo + r * ch, yHi), z, lw) }
            for r in [1.0, 2.0] { strip(gold, P2(xLo + r * ch, yLo), P2(xLo + r * ch, yHi - cw), z, lw) }
            for r in [4.0, 5.0] { strip(gold, P2(xLo + r * ch, yHi - 13 * cw), P2(xLo + r * ch, yHi - cw), z, lw) }
            strip(gold, P2(xLo, yHi), P2(xLo + 3 * ch, yHi), z, lw)
            strip(gold, P2(xLo, yHi - cw), P2(xLo + 5 * ch, yHi - cw), z, lw)
            for b in 1...11 {
                let y = yHi - Double(b + 1) * cw
                strip(gold, P2(xLo, y), P2(xLo + 3 * ch, y), z, lw)
                if b % 4 == 0 { strip(gold, P2(xLo + 3 * ch, y), P2(xLo + 4 * ch, y), z, lw) }
                if b % 2 == 0 { strip(gold, P2(xLo + 4 * ch, y), P2(xLo + 5 * ch, y), z, lw) }
            }
            strip(gold, P2(xLo, yHi - 13 * cw), P2(xLo + 5 * ch, yHi - 13 * cw), z, lw)
            strip(gold, P2(xLo, yLo), P2(xLo + 3 * ch, yLo), z, lw)
            let redP = parts.of(red), blackP = parts.of(black)
            oval(parts.of(green), P2(xLo + 1.5 * ch, yHi - 0.5 * cw), 0.6 * ch, 0.32 * cw, z, 8)
            for col in 0..<12 {
                for row in 0..<3 {
                    let n = 3 * col + 3 - row
                    oval(redNumbers.contains(n) ? redP : blackP, P2(xLo + (Double(row) + 0.5) * ch, yHi - (Double(col) + 1.5) * cw), 0.3 * ch, 0.32 * cw, z, 8)
                }
            }
            oval(redP, P2(xLo + 4.5 * ch, yHi - 6 * cw), 0.35 * ch, 0.7 * cw, z, 4)
            oval(blackP, P2(xLo + 4.5 * ch, yHi - 8 * cw), 0.35 * ch, 0.7 * cw, z, 4)
        }
        if s.wheel { buildWheel(parts, V3((fx0 + fx1) / 2, W / 2 - R.rail - zone / 2, top), s.wheelD) }
        if s.chips {
            for i in 0..<5 {
                let y = fy1 - 0.05 - 0.05 * Double(i)
                parts.of(chips[i]).frustum(V3(-D / 2 + 0.14, y, fz), V3(-D / 2 + 0.14, y, fz + 0.033), 0.02, 0.02, 16)
            }
        }
    }

    // MARK: Stoły Hot Casino (blackjack, poker)

    /// Obrys blatu Hot Casino (jak `hotCasinoOutline` w CRM).
    static func hotCasinoOutline(_ W: Double, _ D: Double) -> [SIMD2<Double>] {
        let c = 0.05 * W, x0 = -D / 2, h = W / 2
        return [P2(x0, -(h - c)), P2(x0 + c, -h), P2(x0 + 0.62 * D, -0.78 * h), P2(D / 2, -0.42 * h), P2(D / 2, 0.42 * h), P2(x0 + 0.62 * D, 0.78 * h),
                P2(x0 + c, h), P2(x0, h - c)]
    }

    private static func buildHotCasino(_ parts: Parts, _ s: Spec) {
        let C = hotCasino
        let W = s.w, D = s.d, H = s.h
        let outline = hotCasinoOutline(W, D)
        let inner = inset(outline, C.border)
        let woodP = parts.of(wood)
        for (u, v) in [(0.2, -0.7), (0.2, 0.7), (0.72, -0.5), (0.72, 0.5)] {
            let x = -D / 2 + u * D, y = v * W / 2
            woodP.box(x - C.leg / 2, x + C.leg / 2, y - C.leg / 2, y + C.leg / 2, 0, H - C.top)
        }
        woodP.prismZ(outline, H - C.top, H - 0.004)
        ring(woodP, outline, inner, H - 0.004, H)
        parts.of(s.color).flat(inner.map { V3($0.x, $0.y, H - 0.0035) }, V3(0, 0, 1))
        let gold = parts.of(printColor)
        let ex = -D / 2 + 0.05 * W, a = D - 0.05 * W, b = W / 2, z = H - 0.003
        func pointAt(_ q: Double, _ deg: Double) -> P2 {
            let f = deg * Double.pi / 180
            return P2(ex + q * a * cos(f), q * b * sin(f))
        }
        func box(_ q: Double, _ deg: Double, _ ht: Double, _ hn: Double) {
            let center = pointAt(q, deg)
            let f = deg * Double.pi / 180
            let tl = ((-a * sin(f)) * (-a * sin(f)) + (b * cos(f)) * (b * cos(f))).squareRoot()
            let t = P2(-a * sin(f) / tl, b * cos(f) / tl)
            let nn = P2(t.y, -t.x)
            func corner(_ st: Double, _ sn: Double) -> P2 {
                P2(center.x + t.x * ht * st + nn.x * hn * sn, center.y + t.y * ht * st + nn.y * hn * sn)
            }
            let pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
            for i in 0..<4 { strip(gold, pts[i], pts[(i + 1) % 4], z, 0.005) }
        }
        func arc(_ q: Double, _ from: Double, _ to: Double) {
            let steps = 20
            for i in 0..<steps {
                strip(gold, pointAt(q, from + (to - from) * Double(i) / Double(steps)), pointAt(q, from + (to - from) * Double(i + 1) / Double(steps)), z, 0.004)
            }
        }
        if s.kind == .blackjack {
            for k in 0..<7 { box(0.66, -72 + 24 * Double(k), 0.06, 0.042) }
            arc(0.4, -60, 60)
            arc(0.47, -60, 60)
        } else {
            for k in 0..<5 {
                box(0.72, -60 + 30 * Double(k), 0.05, 0.035)
                box(0.56, -60 + 30 * Double(k), 0.05, 0.035)
            }
            arc(0.4, -65, 65)
        }
        if s.chips {
            let x0 = -D / 2 + 0.03
            woodP.box(x0, x0 + 0.14, -0.21, 0.21, H, H + 0.025)
            for k in 0..<10 {
                let y = -0.18 + 0.04 * Double(k)
                parts.of(chips[k % 5]).frustum(V3(x0 + 0.01, y, H + 0.025), V3(x0 + 0.13, y, H + 0.025), 0.019, 0.019, 16)
            }
            if s.kind == .blackjack { woodP.box(-D / 2 + 0.05, -D / 2 + 0.37, -0.31 * W - 0.08, -0.31 * W + 0.08, H, H + 0.11) }
        }
    }

    // MARK: Stół okrągły Texas Hold'em

    private static func buildTexas(_ parts: Parts, _ s: Spec) {
        let T = texas
        let R = s.w / 2, H = s.h
        let railP = parts.of(rail)
        revolve(railP, V3(0, 0, 0), [P2(R - 0.03, H - 0.075), P2(R - 0.005, H - 0.06), P2(R, H - 0.035), P2(R - 0.02, H - 0.008), P2(R - 0.06, H),
                                     P2(R - 0.11, H - 0.006), P2(R - 0.135, H - 0.025), P2(R - T.rail, H - 0.045)], 64)
        railP.disk(V3(0, 0, H - 0.075), V3(0, 0, -1), R - 0.03, 64)
        let fr = R - T.rail, fz = H - 0.045
        parts.of(s.color).disk(V3(0, 0, fz), V3(0, 0, 1), fr, 64)
        let dots = parts.of(T.dots)
        for k in 0..<64 {
            let a = 2 * Double.pi * Double(k) / 64
            oval(dots, P2(0.62 * fr * cos(a), 0.62 * fr * sin(a)), 0.004, 0.004, fz + 0.0005, 6)
        }
        parts.of(red).flat([V3(-0.0225, -0.08, fz + 0.0005), V3(0.0225, -0.08, fz + 0.0005), V3(0.0225, 0.08, fz + 0.0005), V3(-0.0225, 0.08, fz + 0.0005)],
                           V3(0, 0, 1))
        let gold = parts.of(printColor)
        let lz = fz + 0.0008
        let logo: [(P2, P2)] = [(P2(-0.0225, -0.08), P2(0.0225, -0.08)), (P2(0.0225, -0.08), P2(0.0225, 0.08)), (P2(0.0225, 0.08), P2(-0.0225, 0.08)),
                                (P2(-0.0225, 0.08), P2(-0.0225, -0.08))]
        for (a, b) in logo { strip(gold, a, b, lz, 0.004) }
        let tube = parts.of(rail)
        let fx = 0.5 * R, fy = 0.5 * R, zt = H - 0.075
        for sx in [-1.0, 1.0] {
            for sy in [-1.0, 1.0] {
                tube.frustum(V3(sx * fx, sy * fy, 0.03), V3(sx * fx, sy * fy, zt), T.tube, T.tube, 12, caps: false)
                tube.frustum(V3(sx * fx, sy * fy, 0), V3(sx * fx, sy * fy, 0.03), 0.016, 0.016, 12)
                tube.frustum(V3(sx * fx, sy * fy, 0.42), V3(sx * 0.08, sy * fy, zt - 0.01), 0.009, 0.009, 10, caps: false)
            }
            tube.frustum(V3(sx * fx, -fy, zt - 0.025), V3(sx * fx, fy, zt - 0.025), T.tube, T.tube, 12, caps: false)
        }
        if s.chips {
            for i in 0..<5 {
                let a = 2 * Double.pi * Double(i) / 5 + Double.pi / 5
                let c = V3(0.4 * fr * cos(a), 0.4 * fr * sin(a), fz)
                parts.of(chips[i]).frustum(c, c + V3(0, 0, 0.033), 0.02, 0.02, 16)
            }
        }
    }

    // MARK: Fotolustro z lampą

    private static func buildMirror(_ parts: Parts, _ s: Spec) {
        let M = mirror
        let W = s.w, D = s.d, H = s.h
        let (tanT, xt) = mirrorTop(s)
        let tilt = atan(tanT)
        let body = parts.of(M.body)
        let side = [P2(-D / 2, 0), P2(D / 2, 0), P2(xt, H), P2(-D / 2, H)]
        for sy in [-1.0, 1.0] { body.flat(side.map { V3($0.x, sy * W / 2, $0.y) }, V3(0, sy, 0)) }
        body.flat([V3(-D / 2, -W / 2, 0), V3(D / 2, -W / 2, 0), V3(D / 2, W / 2, 0), V3(-D / 2, W / 2, 0)], V3(0, 0, -1))
        body.flat([V3(-D / 2, -W / 2, H), V3(xt, -W / 2, H), V3(xt, W / 2, H), V3(-D / 2, W / 2, H)], V3(0, 0, 1))
        body.flat([V3(-D / 2, -W / 2, 0), V3(-D / 2, W / 2, 0), V3(-D / 2, W / 2, H), V3(-D / 2, -W / 2, H)], V3(-1, 0, 0))
        let trim = parts.of(M.trim)
        let e = M.edge
        let edges = [P2(-D / 2, e), P2(D / 2 - e * tanT, e), P2(xt, H), P2(-D / 2, H)]
        for q in edges { trim.beam(V3(q.x, -W / 2, q.y), V3(q.x, W / 2, q.y), e, e, V3(1, 0, 0)) }
        for sy in [-1.0, 1.0] {
            for i in 1..<4 {
                let q0 = edges[i], q1 = edges[(i + 1) % 4]
                trim.beam(V3(q0.x, sy * W / 2, q0.y), V3(q1.x, sy * W / 2, q1.y), e, e, V3(0, 1, 0))
            }
            for z in [0.35, 1.1] where z <= H - 0.1 {
                let y = sy * (W / 2 + 0.001)
                trim.flat([V3(-0.11, y, z - 0.035), V3(0.01, y, z - 0.035), V3(0.01, y, z + 0.035), V3(-0.11, y, z + 0.035)], V3(0, sy, 0))
                let yy = sy * (W / 2 + 0.0015)
                body.flat([V3(-0.09, yy, z - 0.0175), V3(-0.01, yy, z - 0.0175), V3(-0.01, yy, z + 0.0175), V3(-0.09, yy, z + 0.0175)], V3(0, sy, 0))
            }
        }
        let u = V3(-sin(tilt), 0, cos(tilt)), v = V3(0, 1, 0), n = V3(cos(tilt), 0, sin(tilt))
        let o = V3(D / 2, 0, 0)
        let lf = H / cos(tilt)
        slab(parts.of(M.frameColor), o, u, v, n, P2(0, lf), P2(-W / 2, W / 2), P2(0, M.slab))
        func g(_ a: Double, _ b: Double) -> V3 {
            let du: V3 = u * a
            let dv: V3 = v * b
            let dn: V3 = n * (M.slab + 0.001)
            return o + du + dv + dn
        }
        let f = M.frame
        parts.of(M.glass).flat([g(f, -W / 2 + f), g(lf - f, -W / 2 + f), g(lf - f, W / 2 - f), g(f, W / 2 - f)], n)
        if s.lamp { buildLamp(parts, s) }
    }

    private static func buildLamp(_ parts: Parts, _ s: Spec) {
        let P = lamp, K = lampMount
        let spot = lampSpot(s)
        let lx = spot.x, ly = spot.y
        let H = s.h + K.raise
        let blackP = parts.of(P.black)
        let plate = K.plate / 2
        blackP.box(lx - plate, lx + plate, ly - plate, ly + plate, s.h, s.h + K.plateH)
        blackP.frustum(V3(lx, ly, s.h + K.plateH), V3(lx, ly, H - 0.13), K.post, K.post, 12, caps: false)
        blackP.frustum(V3(lx, ly, H - 0.13), V3(lx, ly, H - 0.105), 0.02, 0.02, 12)
        let aim = lampAim(s)
        let head = aim.head, a = aim.a, sd = aim.sd, up = aim.up
        let half: V3 = a * (P.length / 2)
        blackP.beam(head - half, head + half, P.width / 2, P.height / 2, sd)
        for t in [-0.08, 0.08] {
            let along: V3 = a * t
            let low: V3 = up * (P.height / 2)
            let high: V3 = up * 0.13
            blackP.beam(head + low + along, head + high + along, 0.008, 0.008, sd)
        }
        let handle: V3 = up * 0.13
        let back: V3 = a * -0.08
        let front: V3 = a * 0.08
        blackP.beam(head + handle + back, head + handle + front, 0.012, 0.012, sd)
        let mount0: V3 = a * (P.length / 2)
        let mount1: V3 = a * (P.length / 2 + 0.03)
        let rim: V3 = a * (P.length / 2 + 0.03 + P.dishDepth)
        blackP.frustum(head + mount0, head + mount1, 0.055, 0.055, 16, caps: false)
        blackP.frustum(head + mount1, head + rim, 0.06, P.dish / 2, 32, caps: false)
        parts.of(P.diffuser).disk(head + rim, a, P.dish / 2, 32)
    }

    // MARK: Ścianka dmuchana

    /// Oś ścianki: długość łuku i punkt z normalną do przodu w odległości `u` wzdłuż łuku od środka (jak `wallAxis` w CRM).
    private static func wallAxis(_ s: Spec) -> (len: Double, at: (Double) -> (p: P2, n: P2)) {
        let c = s.w - s.d, sag = s.curve
        let straight = sag < 0.005
        let rho = straight ? 0 : c * c / 4 / (2 * sag) + sag / 2
        let len = straight ? c : 2 * rho * asin(c / 2 / rho)
        let cx = rho - sag / 2
        let at: (Double) -> (p: P2, n: P2) = { u in
            if straight { return (p: P2(0, u), n: P2(1, 0)) }
            let a = u / rho
            return (p: P2(cx - rho * cos(a), rho * sin(a)), n: P2(cos(a), -sin(a)))
        }
        return (len, at)
    }

    private static func buildWall(_ parts: Parts, _ s: Spec) {
        let piece = parts.of(s.color)
        let axisFn = wallAxis(s)
        let len = axisFn.len
        let r = s.d / 2
        for sg in [-1.0, 1.0] {
            let p = axisFn.at(sg * len / 2).p
            piece.frustum(V3(p.x, p.y, r), V3(p.x, p.y, s.h - r), r, r, 16, caps: false)
            piece.sphere(V3(p.x, p.y, r), V3(0, 0, 1), r, 8, 16)
            piece.sphere(V3(p.x, p.y, s.h - r), V3(0, 0, 1), r, 8, 16)
        }
        let sub = 4
        let nu = wall.cols * sub, nz = wall.rows * sub
        let ua = -len / 2 + r, ub = len / 2 - r
        let z0 = 0.03, z1 = s.h - 0.03
        let core = 0.4 * r
        func off(_ i: Int, _ j: Int) -> Double {
            let fs = sin(Double.pi * Double(i % sub) / Double(sub)), fz = sin(Double.pi * Double(j % sub) / Double(sub))
            return core + (r - core) * (fs * fz).squareRoot()
        }
        let axis = (0...nu).map { axisFn.at(ua + (ub - ua) * Double($0) / Double(nu)) }
        for sg in [1.0, -1.0] {
            var grid: [[V3]] = []
            for i in 0...nu {
                let p = axis[i].p, n = axis[i].n
                var col: [V3] = []
                for j in 0...nz {
                    let f = sg * off(i, j)
                    col.append(V3(p.x + n.x * f, p.y + n.y * f, z0 + (z1 - z0) * Double(j) / Double(nz)))
                }
                grid.append(col)
            }
            var normals: [[V3]] = []
            for i in 0...nu {
                var col: [V3] = []
                for j in 0...nz {
                    let du: V3 = grid[Swift.min(nu, i + 1)][j] - grid[Swift.max(0, i - 1)][j]
                    let dz: V3 = grid[i][Swift.min(nz, j + 1)] - grid[i][Swift.max(0, j - 1)]
                    let nv = unit(cross(du, dz))
                    let out = V3(axis[i].n.x * sg, axis[i].n.y * sg, 0)
                    col.append(dot(nv, out) < 0 ? -nv : nv)
                }
                normals.append(col)
            }
            for i in 0..<nu {
                for j in 0..<nz {
                    tri(piece, grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], normals[i][j], normals[i + 1][j], normals[i + 1][j + 1])
                    tri(piece, grid[i][j], grid[i + 1][j + 1], grid[i][j + 1], normals[i][j], normals[i + 1][j + 1], normals[i][j + 1])
                }
            }
        }
        for i in 0..<nu {
            let a = axis[i], b = axis[i + 1]
            for (z, nzv) in [(z1, 1.0), (z0, -1.0)] {
                piece.flat([
                    V3(a.p.x + a.n.x * core, a.p.y + a.n.y * core, z), V3(b.p.x + b.n.x * core, b.p.y + b.n.y * core, z),
                    V3(b.p.x - b.n.x * core, b.p.y - b.n.y * core, z), V3(a.p.x - a.n.x * core, a.p.y - a.n.y * core, z),
                ], V3(0, 0, nzv))
            }
        }
    }

    // MARK: Bryła

    /// Bryła atrakcji (jak `attractionMeshes` w CRM): części według koloru, klucz z rodzaju, wymiarów i ustawień.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let mm = SceneStructures.mm
        let id = "attraction:\(spec.kind.rawValue):\(mm(spec.w)):\(mm(spec.d)):\(mm(spec.h)):\(spec.color):\(spec.wheel ? 1 : 0):\(mm(spec.wheelD))"
            + ":\(spec.chips ? 1 : 0):\(spec.lamp ? 1 : 0):\(spec.side.rawValue):\(mm(spec.curve))"
        return SceneStructures.cached(id) {
            let parts = Parts()
            switch spec.kind {
            case .roulette: buildRoulette(parts, spec)
            case .blackjack, .poker: buildHotCasino(parts, spec)
            case .texas: buildTexas(parts, spec)
            case .wheel: buildWheel(parts, V3(0, 0, 0), spec.wheelD)
            case .mirror: buildMirror(parts, spec)
            case .wall: buildWall(parts, spec)
            }
            return parts.done("prop:\(id)")
        }
    }
}
