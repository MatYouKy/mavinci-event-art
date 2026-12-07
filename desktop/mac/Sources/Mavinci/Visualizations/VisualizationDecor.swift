import AppKit
import SceneKit

// Kompozycje dekoracji stołów na Macu (u392) — ten sam algorytm co w CRM (`src/lib/CRM/visualizations/visualizationDecor.ts`):
// wazon albo świecznik z magazynu i pióropusz ze strusich piór (liczba, kolory, warstwy, średnica parasola, wysokość od blatu).
// Kształty szablonów (profile w centymetrach dla wymiarów wzorcowych ze zdjęć sprzętu) skalowane do wysokości z karty
// i największej średnicy; wygięcie piór dobierane tak, żeby parasol miał zadaną średnicę i wysokość. Układ kompozycji:
// x — w przód, y — w lewo, z — w górę, metry, środek podstawy w 0,0,0.

enum DecorTemplate: String, Codable, CaseIterable, Identifiable {
    case vase_spiral, vase_fluted, vase_ornate, vase_crystal, candelabra_rods, feather
    var id: String { rawValue }
    var isBase: Bool { self != .feather }
    var label: String {
        switch self {
        case .vase_spiral: return "Wazon z ażurową spiralą i czaszą"
        case .vase_fluted: return "Wazon kielich ryflowany na nóżce"
        case .vase_ornate: return "Wazon z toczoną kolumną i czaszą"
        case .vase_crystal: return "Wazon kryształowy na kulach"
        case .candelabra_rods: return "Świecznik z prętami i kloszami"
        case .feather: return "Pióro strusie"
        }
    }
    var hint: String {
        switch self {
        case .vase_spiral: return "Toczona nóżka, ażurowa spirala z 8 wstęg, czasza na górze (np. Wazon złoty - spiralny)."
        case .vase_fluted: return "Stopniowana stopa, cienka nóżka, kule i ryflowany kielich (np. Wazon złoty ryflowany)."
        case .vase_ornate: return "Stopa w kształcie trąbki, toczona kolumna z kulami, płaska czasza (np. Wazon złoty ozdobny)."
        case .vase_crystal: return "Ryflowana stopa, trzy szlifowane kule ze złotymi pierścieniami, lejek (np. Wazon kryształowy)."
        case .candelabra_rods: return "Akrylowa podstawa, 8 prętów na czterech wysokościach, szklane klosze ze świecami (np. Świecznik 8-ramienny)."
        case .feather: return "Pióro do pióropusza: długość z karty sprzętu, kolor."
        }
    }
    /// Wymiary wzorcowe profilu [cm]: wysokość i największa średnica.
    var refHeight: Double {
        switch self {
        case .vase_spiral: return 58
        case .vase_fluted: return 72.5
        case .vase_ornate: return 59
        case .vase_crystal: return 63
        case .candelabra_rods: return 102.8
        case .feather: return 60
        }
    }
    var refDiameter: Double {
        switch self {
        case .vase_spiral: return 20.1
        case .vase_fluted: return 20.8
        case .vase_ornate: return 20.2
        case .vase_crystal: return 24.1
        case .candelabra_rods: return 28
        case .feather: return 20
        }
    }
    /// Wylot na pióra [cm] (wysokość, promień); `nil` — bez piór.
    var mouth: (h: Double, r: Double)? {
        switch self {
        case .vase_spiral: return (57.6, 9.5)
        case .vase_fluted: return (72, 9.5)
        case .vase_ornate: return (58.6, 9.5)
        case .vase_crystal: return (62.5, 11.5)
        case .candelabra_rods, .feather: return nil
        }
    }
}

enum DecorMaterial: String {
    case gold, crystal, acrylic, chrome, wax, flame, feather
    var color: String {
        switch self {
        case .gold: return "#c9a227"
        case .crystal: return "#eef6fa"
        case .acrylic: return "#e6f2f7"
        case .chrome: return "#d0d4d8"
        case .wax: return "#fbf7ee"
        case .flame: return "#ffb347"
        case .feather: return "#f6f3ec"
        }
    }
    var opacity: Double {
        switch self {
        case .crystal: return 0.35
        case .acrylic: return 0.32
        default: return 1
        }
    }
    /// Obie strony ścian (pióra, klosze, kryształ).
    var doubleSided: Bool { self == .feather || self == .acrylic || self == .crystal }
}

/// Kolory piór do wyboru przy kształcie sprzętu (jak `DECOR_FEATHER_COLORS` w CRM).
let decorFeatherColors: [(value: String, label: String)] = [
    (value: "#f6f3ec", label: "Białe"), (value: "#1c1c1c", label: "Czarne"), (value: "#e8d9b5", label: "Kremowe"),
    (value: "#d4af37", label: "Złote"), (value: "#c9184a", label: "Czerwone"), (value: "#f4acb7", label: "Różowe"),
]

struct DecorBase: Codable, Equatable {
    var equipmentId: String
    var name: String
    var template: DecorTemplate
    /// Wysokość [m] (z karty sprzętu).
    var height: Double
    /// Największa średnica [m] (czasza, wylot; świecznik — podstawa).
    var diameter: Double
}

struct DecorFeather: Codable, Equatable {
    var equipmentId: String
    var name: String
    /// Długość pióra [m].
    var length: Double
    var color: String
    var count: Int
}

/// Pióropusz: pióra (kolory przeplatane), warstwy, średnica parasola i wysokość od blatu [m].
struct DecorPlume: Codable, Equatable {
    var items: [DecorFeather]
    var layers: Int
    var diameter: Double
    var height: Double
}

struct DecorConfig: Codable, Equatable {
    var v: Int
    var base: DecorBase
    var plume: DecorPlume?
}

/// Kształt sprzętu do kompozycji z wymiarami z karty (`op=decor` → `shapes`).
struct DecorShape: Codable, Equatable, Identifiable {
    let equipmentId: String
    let name: String
    let template: DecorTemplate
    let height: Double?
    let diameter: Double?
    let length: Double?
    let color: String?
    let owned: Int?
    let ownSize: Double?
    let note: String?
    var id: String { equipmentId }
}

/// Kompozycja w bibliotece (`decor_compositions`).
struct DecorComposition: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let config: DecorConfig
    let summary: String
    let author: String?
    let createdAt: String?
    let canEdit: Bool
}

/// Część bryły jednego materiału: trójkąty w układzie kompozycji (bez indeksów), normalne wierzchołków.
struct DecorPart {
    let material: DecorMaterial
    let color: String
    let positions: [SIMD3<Double>]
    let normals: [SIMD3<Double>]
    let min: SIMD3<Double>
    let max: SIMD3<Double>
}

enum SceneDecor {
    static let limits = (feathers: 60, layers: 4, plumeHeight: (min: 0.3, max: 3.0), plumeDiameter: (min: 0.3, max: 1.8))
    static let nameMax = 80

    private static func round3(_ v: Double, _ digits: Double = 1000) -> Double { (v * digits).rounded() / digits }

    // MARK: Ustawienia

    /// Domyślna kompozycja z podstawy i piór z katalogu: 18 piór pierwszego rodzaju, 3 warstwy, parasol 1,1 m, 32 cm nad wylotem.
    static func newConfig(base shape: DecorShape, feathers: [DecorShape]) -> DecorConfig? {
        guard shape.template.isBase, let height = shape.height else { return nil }
        let diameter = shape.diameter ?? round3(shape.template.refDiameter / shape.template.refHeight * height)
        var config = DecorConfig(v: 1, base: DecorBase(equipmentId: shape.equipmentId, name: shape.name, template: shape.template,
                                                       height: height, diameter: diameter), plume: nil)
        if let mouth = mouth(config.base), let feather = feathers.first(where: { $0.template == .feather && $0.length != nil }), let length = feather.length {
            let top = min(limits.plumeHeight.max, max(limits.plumeHeight.min, ((mouth.z + 0.32) * 20).rounded() / 20))
            config.plume = DecorPlume(items: [DecorFeather(equipmentId: feather.equipmentId, name: feather.name, length: length,
                                                           color: feather.color ?? "#f6f3ec", count: 18)],
                                      layers: 3, diameter: 1.1, height: round3(top, 100))
        }
        return config
    }

    /// Ustawienia jako tekst w stałej kolejności pól (klucz pamięci podręcznej) — jak `decorCanonical` w CRM.
    static func canonical(_ config: DecorConfig) -> String {
        let b = config.base
        var text = "\(b.equipmentId)|\(b.template.rawValue)|\(round3(b.height))|\(round3(b.diameter))"
        if let p = config.plume {
            text += "|\(p.layers)|\(round3(p.diameter))|\(round3(p.height))"
            for f in p.items { text += "|\(f.equipmentId):\(round3(f.length)):\(f.color):\(f.count)" }
        }
        return text
    }

    /// Sprzęt z magazynu w kompozycji: podstawa i pióra (sztuki).
    static func bom(_ config: DecorConfig) -> [(equipmentId: String, name: String, count: Int)] {
        var out: [(equipmentId: String, name: String, count: Int)] = [(equipmentId: config.base.equipmentId, name: config.base.name, count: 1)]
        for f in config.plume?.items ?? [] {
            if let i = out.firstIndex(where: { $0.equipmentId == f.equipmentId }) { out[i].count += f.count }
            else { out.append((equipmentId: f.equipmentId, name: f.name, count: f.count)) }
        }
        return out
    }

    static func featherCount(_ config: DecorConfig) -> Int { (config.plume?.items ?? []).reduce(0) { $0 + $1.count } }

    /// Polska liczba mnoga piór: 1 pióro, 2 pióra, 5 piór.
    static func feathersLabel(_ n: Int) -> String {
        let ten = n % 10, hundred = n % 100
        if n == 1 { return "1 pióro" }
        if (2...4).contains(ten) && !(12...14).contains(hundred) { return "\(n) pióra" }
        return "\(n) piór"
    }

    /// „Starczy na …”: 1 stół, 2–4 stoły (bez 12–14), 5 stołów — jak `tablesLabel` w CRM.
    static func tablesLabel(_ n: Int) -> String {
        let ten = n % 10, hundred = n % 100
        if n == 1 { return "1 stół" }
        if (2...4).contains(ten) && !(12...14).contains(hundred) { return "\(n) stoły" }
        return "\(n) stołów"
    }

    static func metres(_ v: Double) -> String {
        let r = (v * 100).rounded() / 100
        return r.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "pl_PL"))) + " m"
    }

    static func centimetres(_ v: Double) -> String { "\(Int((v * 100).rounded())) cm" }

    /// Wymiary tekstem: „Ø 1,1 m, wierzch 0,9 m nad blatem, końce piór 0,65 m”.
    static func dimensionsText(_ config: DecorConfig) -> String {
        let info = info(config)
        guard let plume = info.plume else {
            return "\(config.base.name): wysokość \(centimetres(config.base.height)), Ø \(centimetres(config.base.diameter))"
        }
        return "Ø \(metres(plume.diameter)), wierzch \(metres(plume.top)) nad blatem, końce piór \(metres(plume.low))"
    }

    // MARK: Pióropusz

    /// Wylot podstawy na pióra w układzie kompozycji [m].
    static func mouth(_ base: DecorBase) -> (z: Double, r: Double)? {
        guard let m = base.template.mouth else { return nil }
        return (z: m.h * base.height / base.template.refHeight, r: m.r / 100 * (base.diameter * 100 / base.template.refDiameter))
    }

    static func featherWidth(_ length: Double) -> Double { 0.37 * length }

    /// Szerokość chorągiewki w punkcie t (0 — nasada, 1 — koniec): goła stosina do 14% długości.
    private static func vane(_ t: Double) -> Double {
        t <= 0.14 ? 0 : pow(sin(Double.pi * min(0.97, 0.06 + (t - 0.14) / 0.86 * 0.94)), 0.55) * 0.85
    }

    /// Oś pióra w płaszczyźnie (x — od osi wazonu, y — w górę) i kąt od pionu w każdym punkcie.
    private static func featherLine(_ t0: Double, _ t1: Double, _ length: Double, _ rows: Int) -> (p: [SIMD2<Double>], a: [Double]) {
        var p: [SIMD2<Double>] = [SIMD2(0, 0)]
        var a: [Double] = [t0]
        var x = 0.0, y = 0.0
        for r in 1...rows {
            let s = (Double(r) - 0.5) / Double(rows)
            let th = t0 + (t1 - t0) * pow(s, 1.4)
            x += sin(th) * length / Double(rows)
            y += cos(th) * length / Double(rows)
            p.append(SIMD2(x, y))
            a.append(th)
        }
        return (p, a)
    }

    private struct Reach { var top: Double; var reach: Double; var low: Double }

    private static func featherReach(_ t0: Double, _ t1: Double, _ r0: Double, _ length: Double, _ width: Double) -> Reach {
        let rows = 40
        let line = featherLine(t0, t1, length, rows)
        let k = 0.9 * width
        var out = Reach(top: -9, reach: 0, low: 9)
        for r in 0...rows {
            let e = vane(Double(r) / Double(rows))
            if e == 0 { continue }
            let c = line.p[r], th = line.a[r]
            for j in 0...8 {
                let u = (Double(j) / 8 - 0.5) * e
                let px = c.x + cos(th) * k * u * u
                let py = c.y - sin(th) * k * u * u
                out.top = max(out.top, py)
                out.low = min(out.low, py)
                out.reach = max(out.reach, hypot(px + r0, u * width))
            }
        }
        return out
    }

    struct Layer: Equatable { let t0: Double; let bend: Double; let r0: Double; let count: Int; let reach: Double; let top: Double; let low: Double }
    struct Layout {
        let mouth: (z: Double, r: Double)?
        let layers: [Layer]
        /// Pióra po kolei: warstwa, numer w warstwie, rodzaj (indeks w `plume.items`).
        let feathers: [(layer: Int, index: Int, item: Int)]
        let length: Double
        let width: Double
    }

    private static func bestFit(_ a0: Double, _ da: Double, _ na: Int, _ b0: Double, _ db: Double, _ nb: Int, r0: Double, length: Double, width: Double,
                                error: (Reach, Double) -> Double) -> (t0: Double, bend: Double, r0: Double, reach: Reach) {
        var best: (t0: Double, bend: Double, r0: Double, reach: Reach)?
        var eb = Double.infinity
        for a in 0...na {
            for c in 0...nb {
                let t0 = a0 + da * Double(a)
                let bend = b0 + db * Double(c)
                let f = featherReach(t0, t0 + bend, r0, length, width)
                let e = error(f, t0)
                if e < eb - 1e-12 { eb = e; best = (t0: t0, bend: bend, r0: r0, reach: f) }
            }
        }
        return best ?? (t0: a0, bend: b0, r0: r0, reach: featherReach(a0, a0 + b0, r0, length, width))
    }

    /// Podział piór na warstwy: zewnętrzne warstwy mają więcej piór (jak `plumeLayerCounts` w CRM).
    static func layerCounts(_ total: Int, _ layers: Int) -> [Int] {
        let half = total / 2
        let k = max(1, min(layers, half > 0 ? half : 1))
        let w = (0..<k).map { 1 + 0.5 * Double(k - 1 - $0) }
        let s = w.reduce(0, +)
        var c = w.map { Int((Double(total) * $0 / s).rounded(.down)) }
        let left = total - c.reduce(0, +)
        let order = w.enumerated().map { (f: Double(total) * $0.element / s - Double(c[$0.offset]), j: $0.offset) }
            .sorted { $0.f != $1.f ? $0.f > $1.f : $0.j < $1.j }
        if left > 0 { for q in 0..<left { c[order[q % k].j] += 1 } }
        return c
    }

    /// Kolejność rodzajów piór: przeplatane proporcjonalnie do liczby sztuk.
    private static func interleave(_ counts: [Int]) -> [Int] {
        let total = counts.reduce(0, +)
        var used = counts.map { _ in 0 }
        var out: [Int] = []
        for i in 0..<total {
            var best = -1
            var score = -Double.infinity
            for k in counts.indices where used[k] < counts[k] {
                let s = Double((i + 1) * counts[k]) / Double(total) - Double(used[k])
                if s > score + 1e-12 { score = s; best = k }
            }
            used[best] += 1
            out.append(best)
        }
        return out
    }

    private static var layoutCache: [String: Layout] = [:]

    /// Układ pióropusza (jak `decorLayout` w CRM): zewnętrzna warstwa wyznacza średnicę, wewnętrzna — wysokość.
    static func layout(_ config: DecorConfig) -> Layout {
        let key = canonical(config)
        if let cached = layoutCache[key] { return cached }
        let m = mouth(config.base)
        let plume = config.plume
        let length = plume?.items.map(\.length).max() ?? 0
        let width = featherWidth(length)
        var layers: [Layer] = []
        var feathers: [(layer: Int, index: Int, item: Int)] = []
        if let m, let plume {
            let total = plume.items.reduce(0) { $0 + $1.count }
            let counts = layerCounts(total, plume.layers)
            let n = counts.count
            let dt = plume.diameter
            let rise = plume.height - m.z
            var fits: [(t0: Double, bend: Double, r0: Double, reach: Reach)] = []
            if n == 1 {
                fits.append(bestFit(0.1, 0.05, 14, 1.1, 0.1, 15, r0: m.r * 0.5, length: length, width: width) { f, t0 in
                    abs(2 * f.reach - dt) + abs(f.top - rise) + 0.01 * t0
                })
            } else {
                let outer = bestFit(0.3, 0.05, 14, 1.1, 0.11, 14, r0: m.r * 0.85, length: length, width: width) { f, t0 in
                    abs(2 * f.reach - dt) + 0.5 * max(0, f.top - rise) + 0.01 * t0
                }
                let inner = bestFit(0, 0.04, 14, 1, 0.12, 10, r0: 0.012, length: length, width: width) { f, t0 in
                    abs(f.top - rise) + 0.5 * max(0, 2 * f.reach - dt) + 0.01 * t0
                }
                for j in 0..<n {
                    if j == 0 { fits.append(outer); continue }
                    if j == n - 1 { fits.append(inner); continue }
                    let q = Double(j) / Double(n - 1)
                    let t0 = outer.t0 + (inner.t0 - outer.t0) * q
                    let bend = outer.bend + (inner.bend - outer.bend) * q
                    let r0 = outer.r0 + (inner.r0 - outer.r0) * q
                    fits.append((t0: t0, bend: bend, r0: r0, reach: featherReach(t0, t0 + bend, r0, length, width)))
                }
            }
            layers = fits.enumerated().map { j, f in
                Layer(t0: f.t0, bend: f.bend, r0: f.r0, count: counts[j], reach: f.reach.reach, top: f.reach.top, low: f.reach.low)
            }
            let order = interleave(plume.items.map(\.count))
            var i = 0
            for (layer, count) in counts.enumerated() {
                for q in 0..<count {
                    feathers.append((layer: layer, index: q, item: order[i]))
                    i += 1
                }
            }
        }
        let out = Layout(mouth: m, layers: layers, feathers: feathers, length: length, width: width)
        if layoutCache.count > 64 { layoutCache.removeAll() }
        layoutCache[key] = out
        return out
    }

    struct Info { let radius: Double; let height: Double; let plume: (diameter: Double, top: Double, low: Double, counts: [Int])? }

    /// Wymiary kompozycji: obrys, wysokość od blatu i pióropusz (jak `decorInfo` w CRM).
    static func info(_ config: DecorConfig) -> Info {
        let l = layout(config)
        var radius = config.base.diameter / 2
        var height = config.base.height
        var plume: (diameter: Double, top: Double, low: Double, counts: [Int])?
        if let m = l.mouth, !l.layers.isEmpty {
            let reach = l.layers.map(\.reach).max() ?? 0
            let top = m.z + (l.layers.map(\.top).max() ?? 0)
            let low = m.z + (l.layers.map(\.low).min() ?? 0)
            plume = (diameter: round3(2 * reach), top: round3(top), low: round3(low), counts: l.layers.map(\.count))
            radius = max(radius, reach)
            height = max(height, top)
        }
        return Info(radius: round3(radius), height: round3(height), plume: plume)
    }

    // MARK: Siatki

    private final class Mesh {
        var positions: [SIMD3<Double>] = []
        var normals: [SIMD3<Double>] = []
        func tri(_ a: SIMD3<Double>, _ b: SIMD3<Double>, _ c: SIMD3<Double>, _ na: SIMD3<Double>, _ nb: SIMD3<Double>, _ nc: SIMD3<Double>) {
            positions.append(a); positions.append(b); positions.append(c)
            normals.append(na); normals.append(nb); normals.append(nc)
        }
    }

    private static func cross(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> SIMD3<Double> {
        SIMD3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
    }
    private static func length3(_ a: SIMD3<Double>) -> Double { (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot() }
    private static func unit(_ a: SIMD3<Double>) -> SIMD3<Double> {
        let l = length3(a)
        return l > 1e-12 ? a / l : SIMD3(0, 0, 1)
    }

    /// Powierzchnia z siatki punktów (i — wzdłuż, j — w poprzek; `wrap` — pierścień): normalne z sąsiednich trójkątów.
    private static func surface(_ out: Mesh, _ grid: [[SIMD3<Double>]], wrap: Bool) {
        let rows = grid.count
        guard rows > 1, let cols = grid.first?.count, cols > 0 else { return }
        var normals = grid.map { $0.map { _ in SIMD3<Double>(0, 0, 0) } }
        var tris: [(Int, Int, Int, Int, Int, Int)] = []
        let spans = wrap ? cols : cols - 1
        for i in 0..<(rows - 1) {
            for j in 0..<max(0, spans) {
                let j1 = (j + 1) % cols
                for (ai, aj, bi, bj, ci, cj) in [(i, j, i + 1, j, i + 1, j1), (i, j, i + 1, j1, i, j1)] {
                    let a = grid[ai][aj]
                    let n = cross(grid[bi][bj] - a, grid[ci][cj] - a)
                    if length3(n) < 1e-12 { continue }
                    normals[ai][aj] += n; normals[bi][bj] += n; normals[ci][cj] += n
                    tris.append((ai, aj, bi, bj, ci, cj))
                }
            }
        }
        for (ai, aj, bi, bj, ci, cj) in tris {
            out.tri(grid[ai][aj], grid[bi][bj], grid[ci][cj], unit(normals[ai][aj]), unit(normals[bi][bj]), unit(normals[ci][cj]))
        }
    }

    /// Profil z ostrymi krawędziami (kąt ponad 40°) rozdzielonymi.
    private static func creased(_ profile: [SIMD2<Double>]) -> [SIMD2<Double>] {
        guard profile.count > 2 else { return profile }
        var out: [SIMD2<Double>] = [profile[0]]
        for i in 1..<(profile.count - 1) {
            let p0 = profile[i - 1], p1 = profile[i], p2 = profile[i + 1]
            let a = atan2(p1.y - p0.y, p1.x - p0.x)
            let b = atan2(p2.y - p1.y, p2.x - p1.x)
            var d = abs(b - a)
            if d > .pi { d = 2 * .pi - d }
            out.append(p1)
            if d > 40 * .pi / 180 { out.append(p1) }
        }
        out.append(profile[profile.count - 1])
        return out
    }

    private struct Flutes { let count: Double; let depth: Double; let from: Double; let to: Double }

    /// Bryła toczona z profilu [cm] (r, h) w skali (sx — w poziomie, sz — w pionie).
    private static func latheMesh(_ out: Mesh, _ profile: [SIMD2<Double>], _ sx: Double, _ sz: Double, _ segments: Int,
                              at: SIMD2<Double> = SIMD2(0, 0), flutes: Flutes? = nil) {
        let grid = creased(profile).map { p -> [SIMD3<Double>] in
            (0..<segments).map { j -> SIMD3<Double> in
                let phi = Double(j) / Double(segments) * 2 * .pi
                var k = 1.0
                if let f = flutes, p.y >= f.from, p.y <= f.to { k = 1 + f.depth * cos(f.count * phi) }
                let rr = p.x / 100 * sx * k
                return SIMD3(at.x + rr * cos(phi), at.y + rr * sin(phi), p.y / 100 * sz)
            }
        }
        surface(out, grid, wrap: true)
    }

    /// Rurka wzdłuż krzywej (wstęgi spirali wazonu).
    private static func tube(_ out: Mesh, _ points: [SIMD3<Double>], radius: Double, sides: Int) {
        let n = points.count
        guard n > 1 else { return }
        let tangents = (0..<n).map { i in unit(points[Swift.min(n - 1, i + 1)] - points[Swift.max(0, i - 1)]) }
        let t0 = tangents[0]
        var normal = unit(cross(t0, abs(t0.z) < 0.9 ? SIMD3(0, 0, 1) : SIMD3(1, 0, 0)))
        var grid: [[SIMD3<Double>]] = []
        for i in 0..<n {
            let t = tangents[i]
            let d = normal.x * t.x + normal.y * t.y + normal.z * t.z
            normal = unit(normal - d * t)
            let bin = cross(t, normal)
            grid.append((0..<sides).map { j -> SIMD3<Double> in
                let a = Double(j) / Double(sides) * 2 * .pi
                return points[i] + normal * (cos(a) * radius) + bin * (sin(a) * radius)
            })
        }
        surface(out, grid, wrap: true)
    }

    /// Kula szlifowana (płaskie ścianki).
    private static func facetedBall(_ out: Mesh, _ c: SIMD3<Double>, _ r: Double, squash: Double, lat: Int, lon: Int) {
        func point(_ i: Int, _ j: Int) -> SIMD3<Double> {
            let th = Double(i) / Double(lat) * .pi
            let ph = Double(j) / Double(lon) * 2 * .pi + Double(i % 2) * (.pi / Double(lon))
            return SIMD3(c.x + r * sin(th) * cos(ph), c.y + r * sin(th) * sin(ph), c.z - r * squash * cos(th))
        }
        for i in 0..<lat {
            for j in 0..<lon {
                let a = point(i, j), b = point(i + 1, j), cc = point(i + 1, j + 1), d = point(i, j + 1)
                for (p, q, s) in [(a, b, cc), (a, cc, d)] {
                    let n = cross(q - p, s - p)
                    if length3(n) < 1e-12 { continue }
                    let u = unit(n)
                    out.tri(p, q, s, u, u, u)
                }
            }
        }
    }

    private static func profile(_ pairs: [(Double, Double)]) -> [SIMD2<Double>] { pairs.map { SIMD2($0.0, $0.1) } }

    private static let spiralLower = profile([(0, 0), (6.5, 0), (6.5, 1.9), (6.2, 2.1), (6.1, 3.3), (5.8, 3.6), (5.6, 5), (4.4, 5.8), (3.3, 7.2), (2.6, 9), (2.4, 10.3), (2.1, 10.5), (2.1, 12.3), (1.7, 12.6), (2.05, 13.2), (2.15, 14.1), (2.05, 15), (1.7, 15.6), (1.7, 16.8), (1.9, 17.4), (2, 18.4), (1.9, 19.2), (1.7, 19.6), (2.6, 19.8), (2.6, 21), (0, 21)])
    private static let spiralUpper = profile([(0, 42.7), (2.6, 42.7), (2.6, 43.9), (2.4, 44.1), (2.4, 45.6), (2.6, 46), (2.75, 47.2), (2.6, 48.3), (2, 48.7), (2, 50.4), (1.6, 50.6), (1.6, 52.2), (3.5, 52.6), (6, 53.5), (8, 54.6), (9.3, 56), (9.9, 57.3), (10.05, 57.8), (10.05, 58), (9.6, 58), (9, 56.8), (7.5, 55.4), (5, 54.2), (0, 53.6)])
    private static let fluted = profile([(0, 0), (8, 0), (8, 0.6), (7.9, 4.4), (7.4, 4.8), (7, 5), (7, 6.6), (6, 7), (4.9, 7.4), (4, 8.4), (2.6, 9), (1.4, 9.3), (1.8, 9.8), (1.8, 10.6), (1.2, 11.1), (0.85, 11.3), (0.85, 43.6), (1.5, 43.8), (1.5, 45.1), (1.9, 45.7), (1.95, 46.5), (1.9, 47.3), (1.5, 47.9), (1.6, 48.4), (3, 48.8), (3.6, 49.5), (3.75, 50.4), (3.6, 51.3), (3.1, 52), (3.6, 52.3), (3.6, 53.7), (4.85, 54), (6.4, 58), (8, 63.2), (9.2, 69), (10.2, 71), (10.4, 72), (10.3, 72.5), (9.9, 72.5), (9.6, 71), (8.6, 68), (7.3, 63), (5.8, 58), (4.3, 55.2), (0, 55.2)])
    private static let ornate = profile([(0, 0), (6.95, 0), (6.95, 0.4), (6.2, 0.8), (5.5, 1.2), (4.4, 2.2), (3.5, 3.5), (2.7, 5.2), (2.2, 7), (1.8, 9.5), (1.6, 12.2), (1.7, 14), (2, 15.7), (2.6, 17), (2.85, 18), (2.75, 19), (2.3, 19.6), (1.9, 19.8), (1.9, 20.5), (2.4, 20.9), (2.8, 21.6), (2.85, 22), (2.8, 22.5), (2.4, 23.1), (1.6, 23.4), (1.6, 24.3), (2.3, 24.6), (2.7, 25.4), (2.7, 26.3), (2.3, 27), (1.5, 27.3), (1.5, 28.2), (1.9, 29.3), (2.5, 31), (2.8, 33), (2.6, 35), (2, 36.6), (1.5, 37.6), (1.75, 37.9), (1.75, 38.6), (1.5, 38.9), (1.75, 39.2), (1.75, 39.7), (1.4, 40.2), (1.55, 40.6), (1.6, 41.2), (1.4, 41.6), (1.6, 42.1), (1.55, 42.7), (1.4, 43), (2.4, 43.6), (3.2, 44.3), (3.45, 45.3), (3.55, 45.5), (3.2, 46.3), (2.2, 46.9), (1.75, 47.3), (1.75, 48), (1.5, 48.4), (1.75, 48.9), (1.75, 49.6), (1.5, 50), (1.9, 50.5), (2.6, 51.5), (3.8, 53), (5.2, 54.6), (5.6, 54.9), (7.5, 55.8), (9, 57), (9.8, 58.2), (10.1, 58.8), (10.1, 59), (9.7, 59), (9, 58.3), (7, 57), (4, 56.3), (0, 56.1)])
    private static let crystalFoot = profile([(0, 0), (8, 0), (8, 0.9), (7.5, 1.3), (6.4, 2.4), (5.4, 3.6), (4.3, 5.4), (3.4, 8), (2.7, 11), (2.3, 13.5), (2.15, 15.7), (0, 15.7)])
    private static let crystalTrumpet = profile([(0, 36.9), (1.7, 36.9), (2, 39), (2.5, 42), (3.2, 46), (4, 50), (5.2, 53.5), (6.5, 56), (8.2, 58.8), (9.5, 60.5), (11, 61.8), (12.05, 62.6), (12.05, 63), (11.6, 63), (10.6, 61.8), (9.1, 60.3), (6.1, 56.5), (3.6, 51), (2.2, 45), (1.3, 40), (0, 39)])
    private static let crystalCollars: [(Double, Double)] = [(15.7, 17), (21.8, 23.3), (28.2, 29.7), (35.6, 36.9)]
    private static let crystalBalls: [Double] = [19.4, 25.75, 32.65]
    /// Świecznik: wierzch klosza w każdej z czterech wysokości [cm] i pręty (x — w przód, y — w lewo; na okręgu 11 cm).
    private static let candleTops: [Double] = [99, 82, 63, 48.5]
    private static let candleRods: [(x: Double, y: Double, level: Int)] = {
        let c = cos(Double.pi / 8) * 11, s = sin(Double.pi / 8) * 11
        return [(x: -c, y: -s, level: 0), (x: -c, y: s, level: 0), (x: -s, y: -c, level: 1), (x: -s, y: c, level: 1),
                (x: s, y: -c, level: 2), (x: s, y: c, level: 2), (x: c, y: -s, level: 3), (x: c, y: s, level: 3)]
    }()

    /// Gęstość siatek edytora (jak `DETAIL.editor` w CRM).
    private static let latheSegments = 16, smallSegments = 8, tubeSides = 3, tubeSteps = 20, featherRows = 10, ballLat = 3, ballLon = 6

    private static func baseMeshes(_ base: DecorBase, _ add: (DecorMaterial, Mesh, String?) -> Void) {
        let sx = base.diameter * 100 / base.template.refDiameter
        let sz = base.height * 100 / base.template.refHeight
        let gold = Mesh()
        switch base.template {
        case .vase_spiral:
            latheMesh(gold, spiralLower, sx, sz, latheSegments)
            latheMesh(gold, spiralUpper, sx, sz, latheSegments)
            for i in 0..<8 {
                let pts = (0...tubeSteps).map { k -> SIMD3<Double> in
                    let t = Double(k) / Double(tubeSteps)
                    let r = (2.6 + 1.95 * sin(Double.pi * t)) / 100 * sx
                    let a = Double(i) / 8 * 2 * .pi + 2 * .pi * t
                    return SIMD3(r * cos(a), r * sin(a), (21 + 21.7 * t) / 100 * sz)
                }
                tube(gold, pts, radius: 0.0028 * sx, sides: tubeSides)
            }
            add(.gold, gold, nil)
        case .vase_fluted:
            latheMesh(gold, fluted, sx, sz, latheSegments, flutes: Flutes(count: 28, depth: 0.045, from: 54, to: 71))
            add(.gold, gold, nil)
        case .vase_ornate:
            latheMesh(gold, ornate, sx, sz, latheSegments)
            add(.gold, gold, nil)
        case .vase_crystal:
            let crystal = Mesh()
            latheMesh(crystal, crystalFoot, sx, sz, latheSegments, flutes: Flutes(count: 20, depth: 0.06, from: 1, to: 15))
            latheMesh(crystal, crystalTrumpet, sx, sz, latheSegments, flutes: Flutes(count: 20, depth: 0.06, from: 38, to: 62.5))
            for z in crystalBalls { facetedBall(crystal, SIMD3(0, 0, z / 100 * sz), 0.0325 * sx, squash: 0.85 * (sz / sx), lat: ballLat, lon: ballLon) }
            for (a, b) in crystalCollars { latheMesh(gold, profile([(0, a), (1.9, a), (1.9, b), (0, b)]), sx, sz, smallSegments) }
            add(.crystal, crystal, nil)
            add(.gold, gold, nil)
        case .candelabra_rods:
            let acrylic = Mesh(), chrome = Mesh(), wax = Mesh(), flame = Mesh()
            latheMesh(acrylic, profile([(0, 0), (14, 0), (14, 1.2), (0, 1.2)]), sx, sz, latheSegments)
            for rod in candleRods {
                let at = SIMD2(rod.x / 100 * sx, rod.y / 100 * sx)
                let top = candleTops[rod.level]
                let gh = 24.5
                let rt = top - gh - 3.5
                latheMesh(acrylic, profile([(1.1, 1.2), (1.1, rt)]), sx, sz, smallSegments, at: at)
                latheMesh(chrome, profile([(0, 1.2), (1.4, 1.2), (1.4, 2.6), (0, 2.6)]), sx, sz, smallSegments, at: at)
                latheMesh(acrylic, profile([(0, rt + 0.3), (1.2, rt + 0.5), (1.7, rt + 1.2), (1.2, rt + 1.9), (0, rt + 2.1)]), sx, sz, smallSegments, at: at)
                latheMesh(acrylic, profile([(0, rt + 2.65), (3.4, rt + 2.65), (3.4, rt + 3.35), (0, rt + 3.35)]), sx, sz, smallSegments, at: at)
                latheMesh(acrylic, profile([(3.4, rt + 3.5), (3.4, top)]), sx, sz, smallSegments, at: at)
                latheMesh(wax, profile([(0, rt + 4), (1.1, rt + 4), (1.1, top + 0.5), (0, top + 0.5)]), sx, sz, smallSegments, at: at)
                latheMesh(flame, profile([(0, top + 1), (0.7, top + 1.6), (0, top + 3.8)]), sx, sz, smallSegments, at: at)
            }
            add(.acrylic, acrylic, nil)
            add(.chrome, chrome, nil)
            add(.wax, wax, nil)
            add(.flame, flame, nil)
        case .feather:
            break
        }
    }

    /// Pióro: oś wygięta od pionu (t0) do końca (t0 + bend), chorągiewka z frędzlami opadająca na boki.
    private static func featherMesh(_ out: Mesh, origin: SIMD3<Double>, angle: Double, t0: Double, bend: Double, r0: Double,
                                    length: Double, width: Double, rows: Int) {
        let line = featherLine(t0, t0 + bend, length, rows)
        let ux = cos(angle), uy = sin(angle)
        let k = 0.9 * width
        var grid: [[SIMD3<Double>]] = []
        for r in 0...rows {
            let e = vane(Double(r) / Double(rows))
            let half = e != 0 ? 0.5 * e * (r % 2 == 1 ? 0.74 : 1) : 0.004 / width
            let c = line.p[r], th = line.a[r]
            grid.append([-half, 0, half].map { u -> SIMD3<Double> in
                let px = r0 + c.x + cos(th) * k * u * u
                let py = c.y - sin(th) * k * u * u
                let lateral = u * width
                return SIMD3(origin.x + ux * px - uy * lateral, origin.y + uy * px + ux * lateral, origin.z + py)
            })
        }
        surface(out, grid, wrap: false)
    }

    private static var partsCache: [String: [DecorPart]] = [:]

    /// Bryły kompozycji według materiałów i kolorów (gęstość edytora); wynik zapamiętany dla tych samych ustawień.
    static func parts(_ config: DecorConfig) -> [DecorPart] {
        let key = canonical(config)
        if let cached = partsCache[key] { return cached }
        var groups: [(material: DecorMaterial, color: String, meshes: [Mesh])] = []
        func add(_ material: DecorMaterial, _ mesh: Mesh, _ color: String?) {
            guard !mesh.positions.isEmpty else { return }
            let c = color ?? material.color
            if let i = groups.firstIndex(where: { $0.material == material && $0.color == c }) { groups[i].meshes.append(mesh) }
            else { groups.append((material: material, color: c, meshes: [mesh])) }
        }
        baseMeshes(config.base, add)
        let l = layout(config)
        if let m = l.mouth, let plume = config.plume {
            let origin = SIMD3<Double>(0, 0, m.z)
            let meshes = plume.items.map { _ in Mesh() }
            for (idx, f) in l.feathers.enumerated() {
                let layer = l.layers[f.layer]
                let jt = Double((idx * 53 + f.layer * 17) % 11) / 11 - 0.5
                let t0 = max(0, layer.t0 + 0.08 * jt)
                let bend = layer.bend + 0.25 * jt
                let off = (Double(f.layer) * 0.618).truncatingRemainder(dividingBy: 1)
                let angle = (Double(f.index) + off) / Double(layer.count) * 2 * .pi + 0.12 * jt
                let length = plume.items[f.item].length
                featherMesh(meshes[f.item], origin: origin, angle: angle, t0: t0, bend: bend, r0: layer.r0, length: length,
                            width: featherWidth(length), rows: featherRows)
            }
            for (i, item) in plume.items.enumerated() { add(.feather, meshes[i], item.color) }
        }
        let out = groups.map { group -> DecorPart in
            let positions = group.meshes.flatMap(\.positions)
            let normals = group.meshes.flatMap(\.normals)
            var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
            for p in positions { lo = pointwiseMin(lo, p); hi = pointwiseMax(hi, p) }
            return DecorPart(material: group.material, color: group.color, positions: positions, normals: normals, min: lo, max: hi)
        }
        if partsCache.count > 48 { partsCache.removeAll() }
        partsCache[key] = out
        return out
    }

    /// Geometria SceneKit części (układ SceneKit: x — przód, y — góra, z — w prawo, jak `scn` w edytorze); bez materiału.
    static func geometry(_ part: DecorPart) -> SCNGeometry {
        let vertices = part.positions.map { SCNVector3(x: CGFloat($0.x), y: CGFloat($0.z), z: CGFloat(-$0.y)) }
        let normals = part.normals.map { SCNVector3(x: CGFloat($0.x), y: CGFloat($0.z), z: CGFloat(-$0.y)) }
        let indices = (0..<Int32(vertices.count)).map { $0 }
        let element = SCNGeometryElement(indices: indices, primitiveType: .triangles)
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals)], elements: [element])
    }
}
