import AppKit
import Foundation

// Nakrycie stołów w wizualizacjach (u402) — te same liczby i reguły co `visualizationTableware.ts` w CRM
// i `mavinci_cad/tableware.py` w wizualizatorze: obrus (do ziemi, ze zwisem 30 cm, bez obrusa) i jego kolor, krzesła
// (bankietowe, chiavari, w pokrowcu — z szarfą albo bez) i ich kolor oraz przy każdym miejscu: podkładka pod talerz (z magazynu
// albo tylko w widoku), talerze, serwetka (złożenie, kolor), sztućce i kieliszki (wino, woda, szampan — kieliszki do szampana
// z magazynu albo tylko w widoku). Podkładki i kieliszki do szampana z magazynu liczą się w zapotrzebowaniu (sztuka na miejsce).
// Siatki: krzesło — przodem w +x, środek siedziska nad (0, 0), podłoga w z = 0; nakrycie — x od krawędzi stołu w głąb blatu,
// y w lewo patrząc z krzesła, z = 0 na blacie. Części według roli (kolor z ustawień stołu), klucze `prop:…:<rola>`.

enum TableCloth: String, CaseIterable, Identifiable {
    case floor, drop, bare = "none"
    var id: String { rawValue }
    var label: String {
        switch self {
        case .floor: return "Do ziemi"
        case .drop: return "Ze zwisem 30 cm"
        case .bare: return "Bez obrusa"
        }
    }
}

enum ChairStyle: String, CaseIterable, Identifiable {
    case banquet, chiavari, cover
    var id: String { rawValue }
    var label: String {
        switch self {
        case .banquet: return "Bankietowe"
        case .chiavari: return "Chiavari"
        case .cover: return "W pokrowcu"
        }
    }
}

enum PlateSet: String, CaseIterable, Identifiable {
    case bare = "none", flat, soup
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez talerzy"
        case .flat: return "Talerz płytki"
        case .soup: return "Płytki i głęboki"
        }
    }
}

enum ChargerLook: String, CaseIterable, Identifiable {
    case bare = "none", rim, beads
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez podkładki"
        case .rim: return "Gładka z rantem"
        case .beads: return "Z kulkami na rancie"
        }
    }
}

enum NapkinFold: String, CaseIterable, Identifiable {
    case bare = "none", plate, fan, side
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez serwetek"
        case .plate: return "Złożona na talerzu"
        case .fan: return "Stojąca na talerzu"
        case .side: return "Z lewej, pod widelcem"
        }
    }
}

enum CutlerySet: String, CaseIterable, Identifiable {
    case bare = "none", silver, gold, black
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez sztućców"
        case .silver: return "Srebrne"
        case .gold: return "Złote"
        case .black: return "Czarne"
        }
    }
    var color: String? {
        switch self {
        case .bare: return nil
        case .silver: return "#c9cdd2"
        case .gold: return "#c9a227"
        case .black: return "#2b2c30"
        }
    }
}

/// Sprzęt z magazynu do nakrycia: podkładki pod talerz i kieliszki do szampana.
struct TableWare: Equatable {
    let chargers: [SceneCatalogItem]
    let flutes: [SceneCatalogItem]
}

/// Miejsce przy stole w układzie stołu: środek siedziska krzesła, punkt na krawędzi stołu (początek nakrycia), kierunek przodu [°].
typealias TableSeat = (chairAt: SIMD2<Double>, edgeAt: SIMD2<Double>, face: Double)

/// Nakrycie stołu z parametrów (jak `TableDressing` w CRM).
struct TableDressing: Equatable {
    var cloth: TableCloth
    var clothColor: String
    var chair: ChairStyle
    var chairColor: String
    /// Szarfa na pokrowcu (kolor) — `nil`: bez szarfy.
    var sash: String?
    var plates: PlateSet
    var charger: ChargerLook
    var chargerColor: String
    /// Średnica podkładki [m].
    var chargerSize: Double
    /// Podkładka z magazynu — `nil`: tylko w widoku.
    var chargerId: String?
    var napkin: NapkinFold
    var napkinColor: String
    var cutlery: CutlerySet
    var wine: Bool
    var water: Bool
    var flute: Bool
    /// Kieliszek do szampana z magazynu — `nil`: tylko w widoku.
    var fluteId: String?

    /// Czy przy miejscu jest cokolwiek z nakrycia.
    var hasPlace: Bool { plates != .bare || charger != .bare || napkin != .bare || cutlery != .bare || wine || water || flute }
    /// Szerokość nakrycia [m]: podkładka albo talerz płytki.
    var placeSize: Double { charger != .bare ? chargerSize : SceneTableware.plateSize }
}

enum SceneTableware {
    static let clothColor = "#f4f1ea", chairColor = "#3d3f4a", chargerColor = "#c9a227", napkinColor = "#f4f1ea"
    static let chargerSize = 0.32, chargerMin = 0.24, chargerMax = 0.4, plateSize = 0.27
    static let plate = "#f7f6f2", glass = "#dde8ee", glassOpacity = 0.45, frame = "#b9bdc2", cushion = "#f4f1ea"
    /// Blat stołu bez obrusa i nogi stołu.
    static let top = "#a47d55", legs = "#3a3b3f"
    /// Zwis obrusa, nakrycie od krawędzi stołu.
    static let drop = 0.3, edge = 0.025
    /// Parametry nakrycia w `SceneItem.params` stołu (kopiowane przez „Na wszystkie stoły”).
    static let keys = ["cloth", "cloth_color", "chair", "chair_color", "sash_color", "plates", "charger", "charger_color", "charger_size",
                       "charger_id", "napkin", "napkin_color", "cutlery", "glass_wine", "glass_water", "glass_flute", "flute_id"]
    /// Wyszukiwanie sprzętu do nakrycia w magazynie (nazwy kart).
    static let chargerSearch = "pod talerz", fluteSearch = "szampan"

    private static func isHex(_ text: String?) -> Bool {
        guard let text, text.count == 7, text.hasPrefix("#") else { return false }
        return UInt32(text.dropFirst(), radix: 16) != nil
    }
    private static func color(_ value: SceneParam?, _ fallback: String) -> String {
        guard let text = value?.string, isHex(text) else { return fallback }
        return text.lowercased()
    }
    private static func uuid(_ value: SceneParam?) -> String? {
        guard let text = value?.string, UUID(uuidString: text) != nil else { return nil }
        return text
    }
    private static func clampSize(_ v: Double) -> Double { (min(chargerMax, max(chargerMin, v)) * 1000).rounded() / 1000 }

    /// Nakrycie stołu z parametrów (brak ustawień — obrus do ziemi, krzesła bankietowe, bez nakrycia).
    static func dressing(_ p: [String: SceneParam]) -> TableDressing {
        let size = p["charger_size"]?.number.flatMap { $0.isFinite ? clampSize($0) : nil } ?? chargerSize
        return TableDressing(
            cloth: p["cloth"]?.string.flatMap(TableCloth.init(rawValue:)) ?? .floor,
            clothColor: color(p["cloth_color"], clothColor),
            chair: p["chair"]?.string.flatMap(ChairStyle.init(rawValue:)) ?? .banquet,
            chairColor: color(p["chair_color"], chairColor),
            sash: isHex(p["sash_color"]?.string) ? p["sash_color"]?.string?.lowercased() : nil,
            plates: p["plates"]?.string.flatMap(PlateSet.init(rawValue:)) ?? .bare,
            charger: p["charger"]?.string.flatMap(ChargerLook.init(rawValue:)) ?? .bare,
            chargerColor: color(p["charger_color"], chargerColor),
            chargerSize: size,
            chargerId: uuid(p["charger_id"]),
            napkin: p["napkin"]?.string.flatMap(NapkinFold.init(rawValue:)) ?? .bare,
            napkinColor: color(p["napkin_color"], napkinColor),
            cutlery: p["cutlery"]?.string.flatMap(CutlerySet.init(rawValue:)) ?? .bare,
            wine: p["glass_wine"]?.bool == true, water: p["glass_water"]?.bool == true, flute: p["glass_flute"]?.bool == true,
            fluteId: uuid(p["flute_id"]))
    }

    /// Miejsca przy stole jak w bryłach: okrągły — `seats`, prostokątny — `seats_per_side` × strony (najwyżej 2).
    static func seatCount(_ item: SceneItem) -> Int {
        switch item.kind {
        case .table_round: return max(0, Int(item.number("seats", 10).rounded()))
        case .table_rect:
            return max(0, Int(item.number("seats_per_side", 3).rounded())) * min(2, max(0, Int(item.number("sides", 2).rounded())))
        default: return 0
        }
    }

    /// Sprzęt z magazynu w nakryciu stołu: podkładki i kieliszki do szampana — po sztuce na miejsce.
    static func warehouse(_ item: SceneItem) -> [(equipmentId: String, count: Int)] {
        guard item.kind == .table_round || item.kind == .table_rect else { return [] }
        let d = dressing(item.params)
        let seats = seatCount(item)
        var out: [(equipmentId: String, count: Int)] = []
        if seats > 0, d.charger != .bare, let id = d.chargerId { out.append((id, seats)) }
        if seats > 0, d.flute, let id = d.fluteId { out.append((id, seats)) }
        return out
    }

    /// Karta podkładki pod talerz / kieliszka do szampana (z wyników wyszukiwania).
    static func isCharger(_ name: String) -> Bool { name.range(of: "podstawk|podkładk|podkladk|charger", options: [.regularExpression, .caseInsensitive]) != nil }
    static func isFlute(_ name: String) -> Bool { name.range(of: "kielisz|flet|flute", options: [.regularExpression, .caseInsensitive]) != nil }

    /// Podkładka z karty sprzętu: wygląd i kolor z nazwy, średnica z wymiarów karty (jak `chargerFromCard` w CRM).
    static func chargerFromCard(_ entry: SceneCatalogEntry) -> [String: SceneParam] {
        let name = entry.name.lowercased()
        let tints: [(String, String)] = [("czarn|black", "#1f1f22"), ("złot|zlot|gold", "#c9a227"), ("srebr|silver", "#c0c4c8"),
                                         ("biał|bial|white", "#f4f4f2"), ("przezrocz|transparent|kryszt", "#e3ecf0")]
        let tint = tints.first { name.range(of: $0.0, options: .regularExpression) != nil }?.1 ?? chargerColor
        let size = entry.size.map { max($0.w, $0.d) } ?? 0
        let beads = name.range(of: "kulk|kulec|perł|perel|pearl|bead", options: .regularExpression) != nil
        return ["charger": .text(beads ? ChargerLook.beads.rawValue : ChargerLook.rim.rawValue), "charger_color": .text(tint),
                "charger_size": .number(size > 0 ? clampSize(size) : chargerSize)]
    }

    /// Rola części z klucza siatki (`prop:…:<rola>`).
    static func role(_ key: String) -> String { key.split(separator: ":").last.map(String.init) ?? "" }

    /// Kolor (`#rrggbb`) i krycie części; `nil` — część niewidoczna (pokrowiec bez szarfy).
    static func look(_ d: TableDressing, _ role: String) -> (color: String, opacity: Double)? {
        switch role {
        case "body": return (d.chairColor, 1)
        case "trim":
            if d.chair == .cover {
                guard let sash = d.sash else { return nil }
                return (sash, 1)
            }
            return (d.chair == .chiavari ? cushion : frame, 1)
        case "charger": return (d.chargerColor, 1)
        case "plate": return (plate, 1)
        case "napkin": return (d.napkinColor, 1)
        case "cutlery":
            guard let metal = d.cutlery.color else { return nil }
            return (metal, 1)
        case "glass": return (glass, glassOpacity)
        default: return nil
        }
    }

    // MARK: Siatki

    /// Części według roli, w kolejności pierwszego użycia; klucz siatki `prop:<id>:<rola>`.
    private final class Roles {
        private var order: [String] = []
        private var pieces: [String: SceneStructures.Piece] = [:]
        func of(_ role: String) -> SceneStructures.Piece {
            if let found = pieces[role] { return found }
            let piece = SceneStructures.Piece()
            pieces[role] = piece
            order.append(role)
            return piece
        }
        func done(_ id: String, _ colors: [String: String]) -> [StructureMesh] {
            order.compactMap { role -> StructureMesh? in
                guard let piece = pieces[role], !piece.positions.isEmpty else { return nil }
                var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
                for p in piece.positions {
                    lo = pointwiseMin(lo, p)
                    hi = pointwiseMax(hi, p)
                }
                let mesh = MeyerMesh(key: "prop:\(id):\(role)", color: NSColor(hex: colors[role] ?? "#808080") ?? .gray,
                                     positions: piece.positions, normals: piece.normals)
                return StructureMesh(mesh: mesh, min: lo, max: hi)
            }
        }
    }

    /// Graniastosłup z wielokąta wypukłego w płaszczyźnie y–z, od x0 do x1 (serwetka stojąca).
    private static func prismX(_ piece: SceneStructures.Piece, _ profile: [SIMD2<Double>], _ x0: Double, _ x1: Double) {
        let n = Double(profile.count)
        let cy = profile.map(\.x).reduce(0, +) / n, cz = profile.map(\.y).reduce(0, +) / n
        for i in profile.indices {
            let a = profile[i], b = profile[(i + 1) % profile.count]
            let ny = (a.x + b.x) / 2 - cy, nz = (a.y + b.y) / 2 - cz
            let l = (ny * ny + nz * nz).squareRoot()
            let len = l > 0 ? l : 1
            piece.flat([SIMD3(x0, a.x, a.y), SIMD3(x0, b.x, b.y), SIMD3(x1, b.x, b.y), SIMD3(x1, a.x, a.y)], SIMD3(0, ny / len, nz / len))
        }
        piece.flat(profile.map { SIMD3(x0, $0.x, $0.y) }, SIMD3(-1, 0, 0))
        piece.flat(profile.map { SIMD3(x1, $0.x, $0.y) }, SIMD3(1, 0, 0))
    }

    /// Prostokąt ±hx × ±hy ze ściętymi narożnikami — obrys pokrowca krzesła.
    private static func chamfered(_ hx: Double, _ hy: Double, _ cut: Double) -> [SIMD2<Double>] {
        [SIMD2(-hx + cut, -hy), SIMD2(hx - cut, -hy), SIMD2(hx, -hy + cut), SIMD2(hx, hy - cut), SIMD2(hx - cut, hy),
         SIMD2(-hx + cut, hy), SIMD2(-hx, hy - cut), SIMD2(-hx, -hy + cut)]
    }

    /// Krzesło przodem w +x: `body` w kolorze krzesła, `trim` — rama krzesła bankietowego, poduszka chiavari albo szarfa pokrowca.
    static func chairs(_ style: ChairStyle) -> [StructureMesh] {
        SceneStructures.cached("chair:\(style.rawValue)") {
            let parts = Roles()
            let body = parts.of("body"), trim = parts.of("trim")
            switch style {
            case .banquet:
                // Krzesło bankietowe: tapicerowane siedzisko i oparcie, rama z rurek (nogi, słupki oparcia, rama siedziska).
                body.box(-0.2, 0.2, -0.2, 0.2, 0.4, 0.47)
                body.box(-0.215, -0.17, -0.195, 0.195, 0.53, 0.9)
                for y in [-0.18, 0.18] {
                    trim.frustum(SIMD3(0.18, y, 0), SIMD3(0.18, y, 0.4), 0.011, 0.011, 8, caps: true)
                    trim.frustum(SIMD3(-0.19, y, 0), SIMD3(-0.19, y, 0.92), 0.011, 0.011, 8, caps: true)
                }
                trim.box(-0.2, 0.2, -0.2, 0.2, 0.385, 0.4)
                trim.frustum(SIMD3(-0.19, -0.18, 0.915), SIMD3(-0.19, 0.18, 0.915), 0.011, 0.011, 8, caps: false)
            case .chiavari:
                // Chiavari: smukłe nogi z poprzeczkami, oparcie z poprzeczkami i szczebelkami, poduszka na siedzisku.
                for y in [-0.17, 0.17] { body.frustum(SIMD3(0.17, y, 0), SIMD3(0.17, y, 0.45), 0.012, 0.01, 8, caps: true) }
                for y in [-0.165, 0.165] { body.frustum(SIMD3(-0.18, y, 0), SIMD3(-0.18, y, 0.9), 0.012, 0.009, 8, caps: true) }
                body.box(-0.19, 0.19, -0.19, 0.19, 0.43, 0.45)
                for y in [-0.168, 0.168] { body.frustum(SIMD3(0.17, y, 0.18), SIMD3(-0.18, y, 0.18), 0.006, 0.006, 6, caps: false) }
                body.frustum(SIMD3(0.17, -0.17, 0.18), SIMD3(0.17, 0.17, 0.18), 0.006, 0.006, 6, caps: false)
                body.frustum(SIMD3(-0.18, -0.165, 0.6), SIMD3(-0.18, 0.165, 0.6), 0.01, 0.01, 8, caps: false)
                body.frustum(SIMD3(-0.18, -0.165, 0.74), SIMD3(-0.18, 0.165, 0.74), 0.007, 0.007, 8, caps: false)
                body.frustum(SIMD3(-0.18, -0.165, 0.88), SIMD3(-0.18, 0.165, 0.88), 0.012, 0.012, 8, caps: false)
                for y in [-0.09, -0.03, 0.03, 0.09] { body.frustum(SIMD3(-0.18, y, 0.6), SIMD3(-0.18, y, 0.88), 0.006, 0.006, 6, caps: false) }
                trim.box(-0.18, 0.18, -0.18, 0.18, 0.45, 0.49)
            case .cover:
                // Pokrowiec do ziemi: siedzisko z fartuchem, oparcie zaokrąglone u góry; szarfa — pas na oparciu, kokarda, końce.
                body.prismZ(chamfered(0.235, 0.235, 0.03), 0, 0.47)
                body.box(-0.235, -0.165, -0.225, 0.225, 0.47, 0.93)
                body.frustum(SIMD3(-0.2, -0.225, 0.93), SIMD3(-0.2, 0.225, 0.93), 0.035, 0.035, 12, caps: true)
                trim.box(-0.245, -0.155, -0.235, 0.235, 0.63, 0.71)
                trim.box(-0.29, -0.245, -0.09, 0.09, 0.625, 0.715)
                trim.box(-0.3, -0.245, -0.025, 0.025, 0.6, 0.74)
                trim.box(-0.268, -0.252, -0.065, -0.025, 0.38, 0.63)
                trim.box(-0.268, -0.252, 0.025, 0.065, 0.38, 0.63)
            }
            return parts.done("chair:\(style.rawValue)", ["body": chairColor, "trim": style == .chiavari ? cushion : frame])
        }
    }

    /// Nakrycie jednego miejsca: podkładka (rant albo kulki), talerze, serwetka, widelec z lewej, nóż i łyżka z prawej,
    /// łyżeczka nad talerzem, kieliszki nad nożem (woda, wino, szampan). Brak nakrycia — pusta lista.
    static func place(_ d: TableDressing) -> [StructureMesh] {
        guard d.hasPlace else { return [] }
        let s = d.placeSize
        let cut = d.cutlery != .bare
        let glasses = "\(d.wine ? 1 : 0)\(d.water ? 1 : 0)\(d.flute ? 1 : 0)"
        let id = "place:\(d.plates.rawValue):\(d.charger.rawValue):\(SceneStructures.mm(s)):\(d.napkin.rawValue):\(cut ? 1 : 0):\(glasses)"
        return SceneStructures.cached(id) {
            let parts = Roles()
            let cx = edge + s / 2
            var z = 0.0
            if d.charger != .bare {
                let charger = parts.of("charger")
                charger.frustum(SIMD3(cx, 0, 0), SIMD3(cx, 0, 0.01), s / 2 - 0.012, s / 2, 40, caps: true)
                if d.charger == .rim {
                    charger.frustum(SIMD3(cx, 0, 0.01), SIMD3(cx, 0, 0.013), s / 2 - 0.003, s / 2 - 0.011, 40, caps: false)
                } else {
                    let r = s / 2 - 0.009
                    let n = max(12, Int((Double.pi * 2 * r / 0.016).rounded(.toNearestOrAwayFromZero)))
                    for k in 0..<n {
                        let a = Double(k) / Double(n) * .pi * 2
                        let x = cx + cos(a) * r, y = sin(a) * r
                        charger.frustum(SIMD3(x, y, 0.01), SIMD3(x, y, 0.016), 0.0035, 0.006, 6, caps: false)
                        charger.frustum(SIMD3(x, y, 0.016), SIMD3(x, y, 0.022), 0.006, 0.0035, 6, caps: true)
                    }
                }
                z = 0.01
            }
            if d.plates != .bare {
                let dish = parts.of("plate")
                dish.frustum(SIMD3(cx, 0, z), SIMD3(cx, 0, z + 0.018), 0.085, 0.135, 40, caps: true)
                z += 0.018
                if d.plates == .soup {
                    dish.frustum(SIMD3(cx, 0, z), SIMD3(cx, 0, z + 0.04), 0.06, 0.115, 36, caps: true)
                    z += 0.04
                }
            }
            if d.napkin != .bare {
                let napkin = parts.of("napkin")
                switch d.napkin {
                case .plate: napkin.box(cx - 0.065, cx + 0.065, -0.11, 0.11, z, z + 0.012)
                case .fan:
                    prismX(napkin, [SIMD2(-0.07, z), SIMD2(0.07, z), SIMD2(0.07, z + 0.12), SIMD2(0, z + 0.19), SIMD2(-0.07, z + 0.12)],
                           cx - 0.02, cx + 0.02)
                default: napkin.box(0.04, 0.24, s / 2 + 0.03, s / 2 + 0.13, 0, 0.012)
                }
            }
            if cut {
                let metal = parts.of("cutlery")
                let side = d.napkin == .side
                let fy = side ? s / 2 + 0.08 : s / 2 + 0.035
                let fz = side ? 0.012 : 0
                metal.box(0.04, 0.2, fy - 0.006, fy + 0.006, fz, fz + 0.004)
                metal.box(0.2, 0.255, fy - 0.013, fy + 0.013, fz, fz + 0.004)
                let ky = -(s / 2 + 0.03)
                metal.box(0.04, 0.15, ky - 0.009, ky + 0.009, 0, 0.009)
                metal.box(0.15, 0.27, ky - 0.008, ky + 0.008, 0, 0.003)
                let sy = -(s / 2 + 0.065)
                metal.box(0.04, 0.19, sy - 0.006, sy + 0.006, 0, 0.004)
                metal.frustum(SIMD3(0.215, sy, 0), SIMD3(0.215, sy, 0.008), 0.017, 0.021, 12, caps: true)
                let xd = edge + s + 0.02
                metal.box(xd - 0.005, xd + 0.005, -0.055, 0.05, 0, 0.004)
                metal.frustum(SIMD3(xd, 0.067, 0), SIMD3(xd, 0.067, 0.006), 0.012, 0.016, 10, caps: true)
            }
            if d.wine || d.water || d.flute {
                let cups = parts.of("glass")
                let xg = edge + s + 0.035
                if d.water {
                    let x = xg, y = -s / 2 + 0.035
                    cups.frustum(SIMD3(x, y, 0), SIMD3(x, y, 0.11), 0.031, 0.037, 16, caps: true)
                }
                if d.wine {
                    let x = xg - 0.045, y = -s / 2 - 0.035
                    cups.frustum(SIMD3(x, y, 0), SIMD3(x, y, 0.004), 0.035, 0.033, 16, caps: true)
                    cups.frustum(SIMD3(x, y, 0.004), SIMD3(x, y, 0.085), 0.004, 0.004, 8, caps: false)
                    cups.frustum(SIMD3(x, y, 0.085), SIMD3(x, y, 0.14), 0.012, 0.042, 16, caps: false)
                    cups.frustum(SIMD3(x, y, 0.14), SIMD3(x, y, 0.2), 0.042, 0.034, 16, caps: true)
                }
                if d.flute {
                    let x = xg + 0.02, y = -s / 2 + 0.115
                    cups.frustum(SIMD3(x, y, 0), SIMD3(x, y, 0.004), 0.032, 0.03, 16, caps: true)
                    cups.frustum(SIMD3(x, y, 0.004), SIMD3(x, y, 0.095), 0.0035, 0.0035, 8, caps: false)
                    cups.frustum(SIMD3(x, y, 0.095), SIMD3(x, y, 0.125), 0.008, 0.026, 16, caps: false)
                    cups.frustum(SIMD3(x, y, 0.125), SIMD3(x, y, 0.215), 0.026, 0.023, 16, caps: true)
                }
            }
            return parts.done(id, ["charger": chargerColor, "plate": plate, "napkin": napkinColor, "cutlery": CutlerySet.silver.color ?? plate,
                                   "glass": glass])
        }
    }
}
