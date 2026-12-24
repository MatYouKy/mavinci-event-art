import AppKit
import Foundation

// Nakrycie stołów w wizualizacjach (u402) — te same liczby i reguły co `visualizationTableware.ts` w CRM
// i `mavinci_cad/tableware.py` w wizualizatorze: obrus (do ziemi, ze zwisem 30 cm, bez obrusa) i jego kolor, krzesła
// (bankietowe, chiavari, w pokrowcu — z szarfą albo bez) i ich kolor oraz przy każdym miejscu: podkładka pod talerz (z magazynu
// albo tylko w widoku), talerze, serwetka (złożenie, kolor), sztućce i kieliszki (wino, woda, szampan — kieliszki do szampana
// z magazynu albo tylko w widoku). Podkładki i kieliszki do szampana z magazynu liczą się w zapotrzebowaniu (sztuka na miejsce).
// Siatki: krzesło — przodem w +x, środek siedziska nad (0, 0), podłoga w z = 0; nakrycie — x od krawędzi stołu w głąb blatu,
// y w lewo patrząc z krzesła, z = 0 na blacie. Części według roli (kolor z ustawień stołu), klucze `prop:…:<rola>`.
// Od u473 serweta przewieszona przez krawędź stołu pod nakryciem i wianek na środku stołu (gwiazdy betlejemskie albo iglasty
// z bombkami, świece w środku i lampiony dookoła).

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

/// Wianek na środku stołu (u473).
enum WreathStyle: String, CaseIterable, Identifiable {
    case bare = "none", poinsettia, pine
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez wianka"
        case .poinsettia: return "Z gwiazd betlejemskich"
        case .pine: return "Iglasty z bombkami"
        }
    }
}

/// Świece przy wianku (u473).
enum WreathCandles: String, CaseIterable, Identifiable {
    case bare = "none", pillars, lanterns, all
    var id: String { rawValue }
    var label: String {
        switch self {
        case .bare: return "Bez świec"
        case .pillars: return "Świece w środku"
        case .lanterns: return "Lampiony dookoła"
        case .all: return "Świece i lampiony"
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
    /// Podkładka transparentna (u539) — kolor podkładki wtedy nie gra roli.
    var chargerClear = false
    /// Kolor kulek na rancie (u539).
    var beadColor = SceneTableware.beadColor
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
    /// Serweta przewieszona przez krawędź stołu pod nakryciem (kolor) — `nil`: bez serwety (u473).
    var drape: String?
    /// Wianek na środku stołu (u473): rodzaj, kolor przykwiatków albo bombek, świece, średnica [m].
    var wreath: WreathStyle
    var wreathColor: String
    var wreathCandles: WreathCandles
    var wreathSize: Double

    /// Czy przy miejscu jest cokolwiek z nakrycia.
    var hasPlace: Bool { plates != .bare || charger != .bare || napkin != .bare || cutlery != .bare || wine || water || flute }
    /// Szerokość nakrycia [m]: podkładka albo talerz płytki.
    var placeSize: Double { charger != .bare ? chargerSize : SceneTableware.plateSize }
}

enum SceneTableware {
    static let clothColor = "#f4f1ea", chairColor = "#3d3f4a", chargerColor = "#c9a227", napkinColor = "#f4f1ea"
    static let chargerSize = 0.32, chargerMin = 0.24, chargerMax = 0.4, plateSize = 0.27
    /// Kulki na rancie (u539) — domyślnie czarne; podkładka transparentna — półprzezroczyste szkło akrylowe.
    static let beadColor = "#1f1f22", clearCharger = "#e3ecf0", clearOpacity = 0.35
    static let plate = "#f7f6f2", glass = "#dde8ee", glassOpacity = 0.45, frame = "#b9bdc2", cushion = "#f4f1ea"
    /// Blat stołu bez obrusa i nogi stołu.
    static let top = "#a47d55", legs = "#3a3b3f"
    /// Zwis obrusa, nakrycie od krawędzi stołu.
    static let drop = 0.3, edge = 0.025
    /// Serweta i wianek (u473): kolory domyślne, średnica wianka [m], kolory części wianka i świec.
    static let drapeColor = "#b3141d", wreathColor = "#c8102e", wreathSize = 0.6, wreathMin = 0.4, wreathMax = 0.9
    static let leafColor = "#2c5a34", pineColor = "#1d3a27", budColor = "#cdbb3c", giltColor = "#c9a227", waxColor = "#fbf7ee"
    static let wickColor = "#2b2b2b", flameColor = "#ffb347", metalColor = "#c9cdd2"
    /// Parametry nakrycia w `SceneItem.params` stołu (kopiowane przez „Na wszystkie stoły”).
    static let keys = ["cloth", "cloth_color", "chair", "chair_color", "sash_color", "plates", "charger", "charger_color", "charger_size",
                       "charger_id", "charger_clear", "charger_bead_color", "napkin", "napkin_color", "cutlery", "glass_wine", "glass_water", "glass_flute", "flute_id",
                       "drape_color", "wreath", "wreath_color", "wreath_candles", "wreath_size"]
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
    static func clampWreath(_ v: Double) -> Double { (min(wreathMax, max(wreathMin, v)) * 1000).rounded() / 1000 }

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
            chargerClear: p["charger_clear"]?.bool == true,
            beadColor: color(p["charger_bead_color"], beadColor),
            chargerSize: size,
            chargerId: uuid(p["charger_id"]),
            napkin: p["napkin"]?.string.flatMap(NapkinFold.init(rawValue:)) ?? .bare,
            napkinColor: color(p["napkin_color"], napkinColor),
            cutlery: p["cutlery"]?.string.flatMap(CutlerySet.init(rawValue:)) ?? .bare,
            wine: p["glass_wine"]?.bool == true, water: p["glass_water"]?.bool == true, flute: p["glass_flute"]?.bool == true,
            fluteId: uuid(p["flute_id"]),
            drape: isHex(p["drape_color"]?.string) ? p["drape_color"]?.string?.lowercased() : nil,
            wreath: p["wreath"]?.string.flatMap(WreathStyle.init(rawValue:)) ?? .bare,
            wreathColor: color(p["wreath_color"], wreathColor),
            wreathCandles: p["wreath_candles"]?.string.flatMap(WreathCandles.init(rawValue:)) ?? .bare,
            wreathSize: p["wreath_size"]?.number.flatMap { $0.isFinite ? clampWreath($0) : nil } ?? wreathSize)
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

    /// Podkładka z karty sprzętu (jak `chargerFromCard` w CRM): wygląd i kolory z nazwy, średnica z wymiarów karty. Kolor przy
    /// słowie „kulki” to kolor kulek („… — czarne kulki”, „… transparentna, złote kulki”), pozostały — kolor podkładki; „transparentna”,
    /// „przezroczysta”, „akryl” — podkładka transparentna (u539).
    static func chargerFromCard(_ entry: SceneCatalogEntry) -> [String: SceneParam] {
        let name = entry.name.lowercased()
        let tints: [(String, String)] = [("czarn|black", "#1f1f22"), ("złot|zlot|gold", "#c9a227"), ("srebr|silver", "#c0c4c8"),
                                         ("biał|bial|white", "#f4f4f2")]
        let beads = name.range(of: "kulk|kulec|perł|perel|pearl|bead", options: .regularExpression) != nil
        let clear = name.range(of: "przezrocz|transparent|akryl|acryl|kryszt|clear", options: .regularExpression) != nil
        // Kolor kulek: słowo koloru tuż przed albo po „kulki” / „perły”.
        let beadWord = "(?:kulk\\w*|kulecz\\w*|perł\\w*|perel\\w*|pearl\\w*|bead\\w*)"
        var bead: String?
        var rest = name
        if beads {
            for (pattern, hex) in tints {
                let near = "(?:\\b(?:\(pattern))\\S*\\s+\(beadWord))|(?:\(beadWord)\\s+(?:w\\s+kolorze\\s+)?(?:\(pattern))\\S*)"
                if let range = name.range(of: near, options: .regularExpression) {
                    bead = hex
                    rest = name.replacingCharacters(in: range, with: " ")
                    break
                }
            }
        }
        let tint = tints.first { rest.range(of: $0.0, options: .regularExpression) != nil }?.1 ?? chargerColor
        let size = entry.size.map { max($0.w, $0.d) } ?? 0
        return ["charger": .text(beads ? ChargerLook.beads.rawValue : ChargerLook.rim.rawValue), "charger_color": .text(tint),
                "charger_size": .number(size > 0 ? clampSize(size) : chargerSize), "charger_clear": .flag(clear),
                "charger_bead_color": .text(bead ?? beadColor)]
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
        case "charger": return d.chargerClear ? (clearCharger, clearOpacity) : (d.chargerColor, 1)
        case "bead": return (d.beadColor, 1)
        case "plate": return (plate, 1)
        case "napkin": return (d.napkinColor, 1)
        case "cutlery":
            guard let metal = d.cutlery.color else { return nil }
            return (metal, 1)
        case "glass": return (glass, glassOpacity)
        case "drape":
            guard let drape = d.drape else { return nil }
            return (drape, 1)
        case "greens": return (d.wreath == .pine ? pineColor : leafColor, 1)
        case "bloom": return (d.wreathColor, 1)
        case "bud": return (budColor, 1)
        case "gilt": return (giltColor, 1)
        case "wax": return (waxColor, 1)
        case "wick": return (wickColor, 1)
        case "flame": return (flameColor, 1)
        case "metal": return (metalColor, 1)
        case "steel", "handle", "machine", "screen", "cup", "stand", "cake", "icing": return buffetColors[role].map { ($0, 1) }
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
        /// Całość w skali `k` (bufet przepełniony — mniejsze naczynia, u540); normalne bez zmian (skala jednakowa).
        func scale(_ k: Double) {
            guard k != 1 else { return }
            for piece in pieces.values { piece.positions = piece.positions.map { $0 * k } }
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

    // MARK: Bryły nakrycia z wymiarów producentów (u403)

    // Wzorce nakrycia — wymiary z kart producentów (jak `WARE_MODELS` w CRM): sztućce HENDI Profi Line (HoReCa, stal 18/0;
    // widelec 205 mm, grubość 2,5 mm, nóż 225 mm, łyżka 205 mm, łyżka deserowa 186 mm), porcelana hotelowa Lubiana (talerz
    // płytki Ø 270 mm, głęboki Ø 225 mm), szkło Krosno (kieliszek do wina Krista 250 ml — wys. 181 mm, Ø 87 mm; szklanka Pure
    // 300 ml — wys. 95 mm, Ø 80 mm), z magazynu: kieliszek do szampana (wys. 215 mm, Ø 65 mm) i podstawki pod talerz (Ø 320 mm;
    // złoty rant — wys. 15 mm, czarne kulki — 30 mm).
    static let spoonLength = 0.205, dessertLength = 0.186, soupHeight = 0.0458

    private typealias Curve = [(Double, Double)]
    private typealias V3 = SIMD3<Double>

    private static let forkWidth: Curve = [(0, 0), (0.001, 0.0096), (0.003, 0.0159), (0.006, 0.0208), (0.009, 0.0232), (0.012, 0.024),
                                           (0.06, 0.0195), (0.118, 0.0085), (0.135, 0.0105), (0.15, 0.0175), (0.162, 0.0235), (0.168, 0.026)]
    private static let forkThick: Curve = [(0, 0.0022), (0.1, 0.0025), (0.125, 0.003), (0.148, 0.0022), (0.168, 0.0018)]
    private static let forkBottom: Curve = [(0, 0), (0.05, 0.002), (0.1, 0.0068), (0.125, 0.0102), (0.145, 0.0082), (0.16, 0.003),
                                            (0.172, 0.0012), (0.19, 0.0016), (0.205, 0.004)]
    private static let tineWidth: Curve = [(0.164, 0.0042), (0.195, 0.0031), (0.205, 0.0027)]
    private static let tinePitch = 0.00733
    private static let knifeWidth: Curve = [(0, 0), (0.001, 0.0085), (0.0025, 0.0128), (0.005, 0.0167), (0.0075, 0.0186), (0.0095, 0.019),
                                            (0.08, 0.017), (0.112, 0.0128), (0.122, 0.0108), (0.135, 0.0148), (0.165, 0.0185), (0.19, 0.0175),
                                            (0.205, 0.0145), (0.215, 0.0102), (0.221, 0.0058), (0.2245, 0.0016), (0.225, 0)]
    private static let knifeThick: Curve = [(0, 0.0042), (0.06, 0.005), (0.11, 0.0045), (0.12, 0.0028), (0.13, 0.0017), (0.225, 0.0011)]
    private static let knifeBottom: Curve = [(0, 0), (0.11, 0), (0.125, 0.0012), (0.17, 0.0008), (0.225, 0.0002)]
    /// Ostrze od tej odległości; ostrze proste po stronie +y (przy talerzu), grzbiet opada do czubka.
    private static let knifeBlade = 0.122, knifeEdge = 0.0054
    private static let spoonWidth: Curve = [(0, 0), (0.001, 0.0096), (0.003, 0.0159), (0.006, 0.0208), (0.009, 0.0232), (0.012, 0.024),
                                            (0.06, 0.0195), (0.118, 0.0085), (0.13, 0.0095), (0.141, 0.0112)]
    private static let spoonThick: Curve = [(0, 0.0022), (0.1, 0.0025), (0.125, 0.003), (0.141, 0.0016)]
    private static let spoonBottom: Curve = [(0, 0), (0.05, 0.002), (0.1, 0.0068), (0.125, 0.0102), (0.141, 0.0083)]
    /// Czerpak: środek, półosie (wzdłuż, w poprzek), poszerzenie ku czubkowi, głębokość, ścianka [m].
    private static let bowlCx = 0.1725, bowlA = 0.0325, bowlB = 0.021, bowlEgg = 0.1, bowlDepth = 0.0085, bowlWall = 0.0012

    /// Profile brył obrotowych (r, z) [m]: od środka spodu na zewnątrz, w górę i z powrotem do środka wierzchu.
    private static let plateProfile: Curve = [(0, 0.004), (0.072, 0.004), (0.074, 0.0006), (0.0765, 0), (0.0835, 0), (0.086, 0.0012),
                                              (0.088, 0.004), (0.105, 0.0085), (0.125, 0.0137), (0.1333, 0.0168), (0.135, 0.0192),
                                              (0.1343, 0.0214), (0.1324, 0.0228), (0.1295, 0.0233), (0.124, 0.0205), (0.103, 0.0148),
                                              (0.095, 0.0112), (0.088, 0.009), (0.08, 0.008), (0, 0.008)]
    private static let soupProfile: Curve = [(0, 0.004), (0.046, 0.004), (0.048, 0.0006), (0.0505, 0), (0.0555, 0), (0.058, 0.0012), (0.06, 0.004),
                                             (0.068, 0.013), (0.076, 0.024), (0.083, 0.031), (0.09, 0.0345), (0.104, 0.0385), (0.1105, 0.0405),
                                             (0.1125, 0.0428), (0.1119, 0.0448), (0.11, 0.0458), (0.105, 0.0452), (0.093, 0.0418), (0.086, 0.0392),
                                             (0.081, 0.0355), (0.074, 0.0275), (0.066, 0.018), (0.058, 0.011), (0.05, 0.0085), (0.04, 0.008),
                                             (0, 0.008)]
    private static let wineProfile: Curve = [(0, 0.0016), (0.02, 0.0009), (0.0335, 0.0002), (0.0352, 0.0008), (0.0353, 0.0018), (0.034, 0.0028),
                                             (0.022, 0.0042), (0.012, 0.0065), (0.006, 0.0105), (0.0042, 0.016), (0.0037, 0.035), (0.0036, 0.055),
                                             (0.0039, 0.068), (0.0055, 0.074), (0.0095, 0.079), (0.017, 0.0845), (0.027, 0.0925), (0.0365, 0.104),
                                             (0.0425, 0.118), (0.0435, 0.128), (0.0425, 0.141), (0.0393, 0.155), (0.0347, 0.169), (0.0313, 0.1797),
                                             (0.0306, 0.181), (0.0298, 0.1802), (0.03, 0.179), (0.0333, 0.169), (0.0379, 0.155), (0.0412, 0.141),
                                             (0.0422, 0.128), (0.0412, 0.118), (0.0352, 0.1045), (0.0258, 0.0935), (0.016, 0.086), (0.0085, 0.0812),
                                             (0.0035, 0.0795), (0, 0.079)]
    private static let waterProfile: Curve = [(0, 0.0012), (0.026, 0.0005), (0.0305, 0), (0.032, 0.001), (0.0325, 0.004), (0.0355, 0.04),
                                              (0.0385, 0.075), (0.0398, 0.0935), (0.0394, 0.095), (0.0386, 0.0946), (0.0386, 0.0935), (0.0373, 0.075),
                                              (0.0343, 0.04), (0.0313, 0.012), (0.028, 0.0085), (0, 0.008)]
    private static let fluteProfile: Curve = [(0, 0.0014), (0.02, 0.0008), (0.0315, 0.0002), (0.0325, 0.0008), (0.0324, 0.0018), (0.031, 0.0026),
                                              (0.02, 0.0038), (0.01, 0.006), (0.005, 0.0095), (0.0036, 0.015), (0.0032, 0.05), (0.0033, 0.085),
                                              (0.0045, 0.093), (0.008, 0.099), (0.0145, 0.108), (0.0215, 0.122), (0.0262, 0.14), (0.0275, 0.16),
                                              (0.0272, 0.18), (0.0262, 0.2), (0.0254, 0.2135), (0.0248, 0.215), (0.0241, 0.2143), (0.0243, 0.2132),
                                              (0.025, 0.2), (0.026, 0.18), (0.0263, 0.16), (0.025, 0.141), (0.0203, 0.1235), (0.0134, 0.1095),
                                              (0.0068, 0.1005), (0.003, 0.097), (0, 0.0965)]
    /// Podstawka pod talerz: profil względem promienia `R` (rant 15 mm albo ścianka pod kulki — z kulkami 30 mm).
    private static func chargerProfile(_ look: ChargerLook, _ R: Double) -> Curve {
        if look == .rim {
            return [(0, 0), (R - 0.03, 0), (R - 0.018, 0.0025), (R - 0.008, 0.0075), (R - 0.0025, 0.0115), (R, 0.0135), (R - 0.0005, 0.0146),
                    (R - 0.0025, 0.015), (R - 0.006, 0.0143), (R - 0.012, 0.0105), (R - 0.02, 0.006), (R - 0.028, 0.003), (R - 0.036, 0.0025),
                    (0, 0.0025)]
        }
        return [(0, 0), (R - 0.034, 0), (R - 0.02, 0.004), (R - 0.011, 0.012), (R - 0.006, 0.018), (R - 0.0035, 0.0195), (R - 0.0055, 0.0205),
                (R - 0.0095, 0.0205), (R - 0.013, 0.0175), (R - 0.02, 0.01), (R - 0.028, 0.0045), (R - 0.038, 0.0025), (0, 0.0025)]
    }
    /// Wierzch środka podstawki, kulki (promień, odległość środka od brzegu, wysokość środka, odstęp), wierzch dna talerza.
    private static let chargerFloor = 0.0025, beadR = 0.005, beadInset = 0.0055, beadZ = 0.025, beadPitch = 0.0105, plateFloor = 0.008
    private static let handleEnd: [Double] = [0, 0.0005, 0.001, 0.002, 0.003, 0.0045, 0.006, 0.0075, 0.009, 0.0105]

    /// Położenie części nakrycia w układzie nakrycia: przesunięcie i obrót wokół pionu `a` [rad].
    private struct Place {
        var x = 0.0, y = 0.0, z = 0.0, a = 0.0
        func point(_ p: V3) -> V3 {
            let c = cos(a), s = sin(a)
            return V3(x + p.x * c - p.y * s, y + p.x * s + p.y * c, z + p.z)
        }
        func normal(_ n: V3) -> V3 {
            let c = cos(a), s = sin(a)
            return V3(n.x * c - n.y * s, n.x * s + n.y * c, n.z)
        }
    }

    private static func unit3(_ a: V3) -> V3 {
        let l = SceneStructures.dot(a, a).squareRoot()
        return l < 1e-15 ? V3(0, 0, 0) : a / l
    }

    /// Trójkąt przodem w stronę normalnych wierzchołków (zdegenerowany — pomijany).
    private static func face(_ piece: SceneStructures.Piece, _ a: V3, _ b: V3, _ c: V3, _ na: V3, _ nb: V3, _ nc: V3) {
        let e = SceneStructures.cross(b - a, c - a)
        if SceneStructures.dot(e, e) < 1e-30 { return }
        if SceneStructures.dot(e, na + nb + nc) < 0 {
            piece.tri(a, c, b, na, nc, nb)
        } else {
            piece.tri(a, b, c, na, nb, nc)
        }
    }

    /// Czworokąty między kolejnymi pierścieniami punktów, położone w `f`.
    private static func quads(_ piece: SceneStructures.Piece, _ rows: [[V3]], _ normals: [[V3]], _ f: Place) {
        let P = rows.map { $0.map(f.point) }
        let N = normals.map { $0.map(f.normal) }
        let m = rows[0].count
        for i in 0..<(rows.count - 1) {
            for j in 0..<m {
                let j1 = (j + 1) % m
                face(piece, P[i][j], P[i + 1][j], P[i + 1][j1], N[i][j], N[i + 1][j], N[i + 1][j1])
                face(piece, P[i][j], P[i + 1][j1], P[i][j1], N[i][j], N[i + 1][j1], N[i][j1])
            }
        }
    }

    /// Powierzchnia z pierścieni punktów: normalne z różnic sąsiednich punktów (pierścień zwinięty — z sąsiedniego wiersza).
    private static func grid(_ piece: SceneStructures.Piece, _ rows: [[V3]], flip: Bool, _ f: Place) {
        let n = rows.count, m = rows[0].count
        func at(_ i: Int, _ j: Int) -> V3 { rows[i][(j + m) % m] }
        var normals: [[V3]] = []
        for i in 0..<n {
            var out: [V3] = []
            for j in 0..<m {
                var du = at(i, j + 1) - at(i, j - 1)
                if SceneStructures.dot(du, du) < 1e-20 {
                    let k = i == 0 ? 1 : (i == n - 1 ? n - 2 : i)
                    du = at(k, j + 1) - at(k, j - 1)
                }
                let dv = at(min(n - 1, i + 1), j) - at(max(0, i - 1), j)
                let c = unit3(SceneStructures.cross(du, dv))
                out.append(flip ? -c : c)
            }
            normals.append(out)
        }
        quads(piece, rows, normals, f)
    }

    /// Zamknięcie pierścienia płaskim wachlarzem z normalną `n`.
    private static func cap(_ piece: SceneStructures.Piece, _ ring: [V3], _ n: V3, _ f: Place) {
        let k = Double(ring.count)
        var c = V3(0, 0, 0)
        for p in ring { c += p / k }
        let C = f.point(c), N = f.normal(n)
        for j in ring.indices { face(piece, C, f.point(ring[j]), f.point(ring[(j + 1) % ring.count]), N, N, N) }
    }

    /// Wartość z punktów kontrolnych: przejście kosinusowe między punktami, poza zakresem — skrajna.
    private static func curve(_ points: Curve, _ x: Double) -> Double {
        if x <= points[0].0 { return points[0].1 }
        for i in 1..<points.count where x <= points[i].0 {
            let (x0, y0) = points[i - 1], (x1, y1) = points[i]
            let u = (x - x0) / (x1 - x0)
            return y0 + ((y1 - y0) * (1 - cos(Double.pi * u))) / 2
        }
        return points[points.count - 1].1
    }

    /// Punkty od x0 (z nim) do x1 (bez niego) co ok. `step`.
    private static func steps(_ x0: Double, _ x1: Double, _ step: Double) -> [Double] {
        let n = max(1, Int(((x1 - x0) / step).rounded(.toNearestOrAwayFromZero)))
        return (0..<n).map { x0 + ((x1 - x0) * Double($0)) / Double(n) }
    }

    private static func superellipse(_ v: Double, _ p: Double) -> Double { (v < 0 ? -1 : 1) * pow(abs(v), p) }

    /// Przekrój bryły wzdłuż x: środek `y`, spód `z`, szerokość `w`, grubość `t`.
    private struct Station { let x: Double, y: Double, z: Double, w: Double, t: Double }

    /// Bryła wzdłuż osi x (sztućce, serwetki): przekroje superelipsy (wykładnik `p`), `caps` — zamknięta na początku i końcu.
    private static func loft(_ piece: SceneStructures.Piece, _ stations: [Station], _ f: Place, ring: Int, p: Double, caps: (Bool, Bool)) {
        let rows = stations.map { s in
            (0..<ring).map { j -> V3 in
                let a = (Double(j) / Double(ring)) * Double.pi * 2
                return V3(s.x, s.y + (s.w / 2) * superellipse(cos(a), p), s.z + s.t / 2 + (s.t / 2) * superellipse(sin(a), p))
            }
        }
        grid(piece, rows, flip: false, f)
        if caps.0 { cap(piece, rows[0], V3(-1, 0, 0), f) }
        if caps.1 { cap(piece, rows[rows.count - 1], V3(1, 0, 0), f) }
    }

    /// Bryła obrotowa wokół pionu w (cx, cy, z0): profil od środka spodu na zewnątrz, w górę i z powrotem.
    private static func lathe(_ piece: SceneStructures.Piece, _ profile: Curve, _ cx: Double, _ cy: Double, _ z0: Double, segs: Int,
                              _ f: Place = Place()) {
        let n = profile.count
        var rows: [[V3]] = [], normals: [[V3]] = []
        for i in 0..<n {
            let (r, z) = profile[i]
            let a = profile[max(0, i - 1)], b = profile[min(n - 1, i + 1)]
            let dr = b.0 - a.0, dz = b.1 - a.1
            var row: [V3] = [], nrow: [V3] = []
            for j in 0..<segs {
                let t = (Double(j) / Double(segs)) * Double.pi * 2
                let c = cos(t), s = sin(t)
                row.append(V3(cx + r * c, cy + r * s, z0 + z))
                nrow.append(unit3(V3(dz * c, dz * s, -dr)))
            }
            rows.append(row)
            normals.append(nrow)
        }
        quads(piece, rows, normals, f)
    }

    /// Widelec (HENDI Profi Line 205 mm): trzonek z zaokrąglonym końcem wygięty w łuk, szyjka, czerpak i 4 zęby podgięte do góry.
    private static func fork(_ piece: SceneStructures.Piece, _ f: Place) {
        let xs = handleEnd + steps(0.012, 0.168, 0.006) + [0.168]
        loft(piece, xs.map { Station(x: $0, y: 0, z: curve(forkBottom, $0), w: curve(forkWidth, $0), t: curve(forkThick, $0)) }, f,
             ring: 12, p: 0.5, caps: (false, true))
        let tx = [0.164, 0.168, 0.173, 0.178, 0.183, 0.188, 0.193, 0.197, 0.2, 0.2025, 0.204, 0.205]
        for k in 0..<4 {
            let y = (Double(k) - 1.5) * tinePitch
            loft(piece, tx.map { x in
                let tip = x > 0.2015 ? max(0, 1 - pow((x - 0.2015) / 0.0035, 2)).squareRoot() : 1
                return Station(x: x, y: y, z: curve(forkBottom, x), w: curve(tineWidth, x) * tip, t: 0.0016)
            }, f, ring: 8, p: 0.6, caps: (false, false))
        }
    }

    /// Nóż (HENDI Profi Line 225 mm): trzonek, bolster, ostrze prosto przy talerzu, grzbiet opadający do zaokrąglonego czubka.
    private static func knife(_ piece: SceneStructures.Piece, _ f: Place) {
        let xs = handleEnd + steps(0.0095, 0.12, 0.006) + [0.12, 0.122, 0.126, 0.13] + steps(0.135, 0.215, 0.006)
            + [0.215, 0.218, 0.221, 0.223, 0.2245, 0.225]
        loft(piece, xs.map { x in
            let w = curve(knifeWidth, x)
            return Station(x: x, y: x <= knifeBlade ? 0 : knifeEdge - w / 2, z: curve(knifeBottom, x), w: w, t: curve(knifeThick, x))
        }, f, ring: 12, p: 0.5, caps: (false, false))
    }

    /// Łyżka (HENDI Profi Line 205 mm; `k` — skala długości i szerokości, łyżka deserowa 186 mm): trzonek i czerpak z wklęsłym wnętrzem.
    private static func spoon(_ piece: SceneStructures.Piece, _ f: Place, _ k: Double) {
        let xs = handleEnd + steps(0.012, 0.141, 0.006) + [0.141]
        loft(piece, xs.map { Station(x: $0 * k, y: 0, z: curve(spoonBottom, $0), w: curve(spoonWidth, $0) * k, t: curve(spoonThick, $0)) }, f,
             ring: 12, p: 0.5, caps: (false, true))
        let top = bowlDepth + bowlWall
        let rings = [0, 0.2, 0.4, 0.55, 0.68, 0.79, 0.88, 0.95, 1]
        func at(_ r: Double, _ j: Int, _ z: Double) -> V3 {
            let t = (Double(j) / 24) * Double.pi * 2
            return V3(k * (bowlCx + bowlA * r * cos(t)), k * bowlB * r * sin(t) * (1 + bowlEgg * cos(t)), z)
        }
        let inner = rings.map { r in (0..<24).map { at(r, $0, top - bowlDepth * (1 - r * r)) } }
        let outer = rings.map { r in (0..<24).map { at(r, $0, top - bowlDepth * (1 - r * r) - bowlWall) } }
        grid(piece, inner, flip: true, f)
        grid(piece, outer, flip: false, f)
        grid(piece, [outer[outer.count - 1], inner[inner.count - 1]], flip: false, f)
    }

    /// Serwetka złożona: płat o zaokrąglonych brzegach od x0 do x1, szerokość `w`, grubość `t`, środek `y`, spód `z`.
    private static func napkinSlab(_ piece: SceneStructures.Piece, _ x0: Double, _ x1: Double, _ y: Double, _ z: Double, _ w: Double, _ t: Double) {
        let xs = [x0, x0 + 0.002, x1 - 0.002, x1]
        loft(piece, xs.enumerated().map { i, x in
            let end = i == 0 || i == xs.count - 1
            return Station(x: x, y: y, z: z, w: end ? w - 0.004 : w, t: end ? t * 0.6 : t)
        }, Place(), ring: 16, p: 0.25, caps: (true, true))
    }

    /// Serwetka stojąca: wachlarz z 14 zakładek zebrany u dołu (y ±2,2 cm), promień 16,5 cm, zakładki ±12 mm (obie strony).
    private static func napkinFan(_ piece: SceneStructures.Piece, _ cx: Double, _ z: Double) {
        let K = 14, R = 0.165
        func ray(_ k: Int) -> [V3] {
            let e: Double = k % 2 == 0 ? -1 : 1
            let al = -1.2 + (2.4 * Double(k)) / Double(K)
            let base = V3(cx + e * 0.002, -0.022 + (0.044 * Double(k)) / Double(K), z)
            let out = V3(cx + e * 0.012, R * sin(al), z + R * cos(al))
            let mid = V3(cx + e * 0.008, base.y + 0.55 * (out.y - base.y), base.z + 0.55 * (out.z - base.z))
            return [base, mid, out]
        }
        for k in 0..<K {
            let r0 = ray(k), r1 = ray(k + 1)
            for s in 0..<2 {
                for (a, b, c) in [(r0[s], r0[s + 1], r1[s + 1]), (r0[s], r1[s + 1], r1[s])] {
                    let n = unit3(SceneStructures.cross(b - a, c - a))
                    piece.tri(a, b, c, n, n, n)
                    piece.tri(a, c, b, -n, -n, -n)
                }
            }
        }
    }

    /// Nakrycie jednego miejsca (x od krawędzi stołu w głąb, y w lewo patrząc z krzesła, z = 0 na blacie): podkładka (rant albo
    /// kulki), talerz płytki i głęboki, serwetka, widelec z lewej, nóż i łyżka z prawej, łyżka deserowa nad talerzem, szklanka
    /// do wody, kieliszki do wina i szampana nad nożem. Brak nakrycia — pusta lista.
    static func place(_ d: TableDressing) -> [StructureMesh] {
        guard d.hasPlace else { return [] }
        let s = d.placeSize
        let cut = d.cutlery != .bare
        let glasses = "\(d.wine ? 1 : 0)\(d.water ? 1 : 0)\(d.flute ? 1 : 0)"
        let id = "place:\(d.plates.rawValue):\(d.charger.rawValue):\(SceneStructures.mm(s)):\(d.napkin.rawValue):\(cut ? 1 : 0):\(glasses)"
        return SceneStructures.cached(id) {
            let parts = Roles()
            let cx = edge + s / 2
            var base = 0.0
            if d.charger != .bare {
                let charger = parts.of("charger")
                let R = s / 2
                lathe(charger, chargerProfile(d.charger, R), cx, 0, 0, segs: 48)
                if d.charger == .beads {
                    // Kulki osobno (u539) — własny kolor (czarne na złotej, złote na transparentnej).
                    let bead = parts.of("bead")
                    let r = R - beadInset
                    let n = max(12, Int(((Double.pi * 2 * r) / beadPitch).rounded(.toNearestOrAwayFromZero)))
                    let ball: Curve = (0..<5).map { i in (beadR * sin((Double(i) * Double.pi) / 4), -beadR * cos((Double(i) * Double.pi) / 4)) }
                    for k in 0..<n {
                        let t = (Double(k) / Double(n)) * Double.pi * 2
                        lathe(bead, ball, cx + r * cos(t), r * sin(t), beadZ, segs: 6)
                    }
                }
                base = chargerFloor
            }
            var top = base
            if d.plates != .bare {
                let dish = parts.of("plate")
                lathe(dish, plateProfile, cx, 0, base, segs: 40)
                top = base + plateFloor
                if d.plates == .soup {
                    lathe(dish, soupProfile, cx, 0, top, segs: 40)
                    top += plateFloor
                }
            }
            if d.napkin != .bare {
                let napkin = parts.of("napkin")
                switch d.napkin {
                case .plate:
                    // Na talerzu głębokim serwetka leży na jego rancie.
                    let z = d.plates == .soup ? base + plateFloor + soupHeight : top
                    napkinSlab(napkin, cx - 0.065, cx + 0.065, 0, z, 0.22, 0.004)
                    napkinSlab(napkin, cx - 0.06, cx + 0.05, 0.01, z + 0.004, 0.16, 0.003)
                case .fan:
                    napkinFan(napkin, cx, top)
                default:
                    napkinSlab(napkin, 0.04, 0.24, s / 2 + 0.075, 0, 0.1, 0.005)
                }
            }
            if cut {
                let metal = parts.of("cutlery")
                let side = d.napkin == .side
                fork(metal, Place(x: 0.04, y: side ? s / 2 + 0.075 : s / 2 + 0.028, z: side ? 0.005 : 0, a: 0))
                knife(metal, Place(x: 0.04, y: -(s / 2 + 0.022), z: 0, a: 0))
                spoon(metal, Place(x: 0.04, y: -(s / 2 + 0.06), z: 0, a: 0), 1)
                spoon(metal, Place(x: edge + s + 0.02, y: -dessertLength / 2, z: 0, a: Double.pi / 2), dessertLength / spoonLength)
            }
            if d.wine || d.water || d.flute {
                let cups = parts.of("glass")
                let xg = edge + s + 0.035
                if d.water { lathe(cups, waterProfile, xg, -s / 2 + 0.02, 0, segs: 32) }
                if d.wine { lathe(cups, wineProfile, xg - 0.045, -s / 2 - 0.06, 0, segs: 32) }
                if d.flute { lathe(cups, fluteProfile, xg + 0.03, -s / 2 + 0.1, 0, segs: 32) }
            }
            return parts.done(id, ["charger": chargerColor, "bead": beadColor, "plate": plate, "napkin": napkinColor, "cutlery": CutlerySet.silver.color ?? plate,
                                   "glass": glass])
        }
    }

    // MARK: Serweta przewieszona i wianek na stół (u473)

    // Serweta (jak `DRAPE` w CRM): pas 30 cm, 1,5 mm, od 5 cm za podkładką (talerzem) do krawędzi, przez krawędź i 35 cm w dół;
    // przy stole okrągłym zwis po walcu obrusa (12 przekrojów w poprzek, zagięcie w 3 krokach).
    static let drapeWidth = 0.3, drapeBeyond = 0.05, drapeHang = 0.35, drapeThickness = 0.0015, drapeLift = 0.0002
    private static let drapeAcross = 12, drapeBend = 3

    /// Serweta przy jednym miejscu (jak `drapeMeshes` w CRM): `radius` — odległość miejsca od środka stołu okrągłego (`nil` —
    /// prosta krawędź), `extra` — obrus wystaje poza blat (ze zwisem 1 cm). Bez serwety — pusta lista.
    static func drape(_ d: TableDressing, radius: Double?, extra: Double) -> [StructureMesh] {
        guard d.drape != nil else { return [] }
        let L = edge + d.placeSize + drapeBeyond
        let id = "drape:\(radius.map { String(SceneStructures.mm($0)) } ?? "flat"):\(SceneStructures.mm(extra)):\(SceneStructures.mm(L))"
        return SceneStructures.cached(id) {
            let parts = Roles()
            let piece = parts.of("drape")
            let t = drapeThickness
            let r0 = t / 2 + drapeLift
            let J = radius == nil ? 1 : drapeAcross
            let rc = (radius ?? 0) + (radius == nil ? 0 : extra)
            let stations = 3 + drapeBend
            var centers = [[V3]](repeating: [], count: stations), outward = [[V3]](repeating: [], count: stations)
            for j in 0...J {
                let v = -drapeWidth / 2 + (drapeWidth * Double(j)) / Double(J)
                let corner: V3, n: V3
                if let radius {
                    let th = asin(v / rc)
                    corner = V3(radius - rc * cos(th), rc * sin(th), 0)
                    n = V3(-cos(th), sin(th), 0)
                } else {
                    corner = V3(-extra, v, 0)
                    n = V3(-1, 0, 0)
                }
                centers[0].append(V3(L, v, r0))
                outward[0].append(V3(0, 0, 1))
                for k in 0...drapeBend {
                    let a = (Double(k) / Double(drapeBend)) * (Double.pi / 2)
                    let o = V3(n.x * sin(a), n.y * sin(a), cos(a))
                    centers[1 + k].append(V3(corner.x + r0 * o.x, corner.y + r0 * o.y, r0 * o.z))
                    outward[1 + k].append(o)
                }
                centers[stations - 1].append(V3(corner.x + r0 * n.x, corner.y + r0 * n.y, -drapeHang))
                outward[stations - 1].append(n)
            }
            func off(_ i: Int, _ j: Int, _ s: Double) -> V3 { centers[i][j] + outward[i][j] * (s * t / 2) }
            func quad(_ a: V3, _ b: V3, _ c: V3, _ e: V3, _ na: V3, _ nb: V3, _ nc: V3, _ ne: V3) {
                face(piece, a, b, c, na, nb, nc)
                face(piece, a, c, e, na, nc, ne)
            }
            for i in 0..<(stations - 1) {
                for j in 0..<J {
                    quad(off(i, j, 1), off(i + 1, j, 1), off(i + 1, j + 1, 1), off(i, j + 1, 1),
                         outward[i][j], outward[i + 1][j], outward[i + 1][j + 1], outward[i][j + 1])
                    quad(off(i, j, -1), off(i, j + 1, -1), off(i + 1, j + 1, -1), off(i + 1, j, -1),
                         -outward[i][j], -outward[i][j + 1], -outward[i + 1][j + 1], -outward[i + 1][j])
                }
                for (j, k) in [(0, 1), (J, J - 1)] {
                    let side = unit3(centers[i][j] - centers[i][k]), side1 = unit3(centers[i + 1][j] - centers[i + 1][k])
                    quad(off(i, j, 1), off(i, j, -1), off(i + 1, j, -1), off(i + 1, j, 1), side, side, side1, side1)
                }
            }
            let e = stations - 1
            let inward = V3(1, 0, 0), down = V3(0, 0, -1)
            for j in 0..<J {
                quad(off(0, j, 1), off(0, j + 1, 1), off(0, j + 1, -1), off(0, j, -1), inward, inward, inward, inward)
                quad(off(e, j, 1), off(e, j, -1), off(e, j + 1, -1), off(e, j + 1, 1), down, down, down, down)
            }
            return parts.done(id, ["drape": drapeColor])
        }
    }

    // Wianek (jak `WREATH` w CRM) — wymiary [m]: główki gwiazd betlejemskich co ok. 11 cm (na przemian bliżej środka i na
    // zewnątrz), pierścień zieleni, gałązki wianka iglastego w pięciu rzędach co ok. 2,4 cm, bombki Ø 5,6 cm i złote Ø 4 cm, świece
    // słupkowe Ø 8 cm (25, 20, 15 cm; przy małym wianku jedna 20 cm), lampiony 8 × 8 × 10 cm z tealightami 7 cm za wiankiem.
    private static let headPitch = 0.11, headZ = 0.065, headMaxR = 0.09, headOverlap = 1.5, headStagger = 0.03, skirtLeaf = 0.1
    private static let poinsettiaInset = 0.126, pineInset = 0.1, poinsettiaBase = (0.05, 0.04), pineBase = (0.06, 0.045)
    private static let sprigPitch = 0.024, sprigRows = 0.025, sprigLength = 0.085, sprigR = 0.014
    private static let baubleR = 0.028, goldBaubleR = 0.02
    private static let pillarR = 0.04, pillarHeights = [0.25, 0.2, 0.15], pillarRing = 0.05, pillarSingle = 0.2
    private static let lanternSize = 0.08, lanternHeight = 0.1, lanternWall = 0.003, lanternGap = 0.07
    private static let flameProfile: Curve = [(0, 0), (0.0035, 0.004), (0.0048, 0.01), (0.004, 0.017), (0.0022, 0.024), (0, 0.03)]
    private static let tealightProfile: Curve = [(0, 0), (0.019, 0), (0.019, 0.016), (0.0185, 0.016), (0.0185, 0.0015), (0, 0.0015)]

    /// Liść albo przykwiatek (jak `leaf` w CRM): lancetowaty płat od `o` wzdłuż `dir`, nerw środkowy wyżej, koniec opada; obie strony.
    private static func leafShape(_ piece: SceneStructures.Piece, _ o: V3, _ dir: V3, _ up: V3, _ L: Double, _ W: Double, _ fold: Double,
                                  _ droop: Double) {
        let side = unit3(SceneStructures.cross(up, dir))
        let n = 6
        let rows: [[V3]] = (0...n).map { i in
            let u = Double(i) / Double(n)
            let hw = (W / 2) * sin(Double.pi * pow(u, 0.75))
            let lift = droop * L * u * u
            let along: V3 = o + dir * (u * L)
            return [-1.0, 0.0, 1.0].map { s -> V3 in
                let h = lift + (1 - abs(s)) * fold * hw
                let across: V3 = side * (s * hw)
                return along + across + up * h
            }
        }
        for i in 0..<n {
            for s in 0..<2 {
                for (a, b, c) in [(rows[i][s], rows[i + 1][s], rows[i + 1][s + 1]), (rows[i][s], rows[i + 1][s + 1], rows[i][s + 1])] {
                    let e = SceneStructures.cross(b - a, c - a)
                    if SceneStructures.dot(e, e) < 1e-20 { continue }
                    let nn = unit3(e)
                    piece.tri(a, b, c, nn, nn, nn)
                    piece.tri(a, c, b, -nn, -nn, -nn)
                }
            }
        }
    }

    /// Liść w płaszczyźnie główki: kierunek `beta` w bazie (e1, e2), uniesiony o `elev` ku normalnej `c`.
    private static func leafAt(_ piece: SceneStructures.Piece, _ o: V3, _ e1: V3, _ e2: V3, _ c: V3, _ beta: Double, _ elev: Double,
                               _ L: Double, _ W: Double, _ fold: Double, _ droop: Double) {
        let d = e1 * cos(beta) + e2 * sin(beta)
        leafShape(piece, o, d * cos(elev) + c * sin(elev), c * cos(elev) - d * sin(elev), L, W, fold, droop)
    }

    /// Pierścień (przekrój — półelipsa o półszerokości `hw` i wysokości `hb`) na promieniu `R`.
    private static func ringBase(_ piece: SceneStructures.Piece, _ R: Double, _ hw: Double, _ hb: Double) {
        var profile: Curve = [(R - hw, 0), (R + hw, 0)]
        for k in 0...8 {
            let a = (Double(k) / 8) * Double.pi
            profile.append((R + hw * cos(a), hb * sin(a)))
        }
        lathe(piece, profile, 0, 0, 0, segs: 48)
    }

    /// Świeca słupkowa (promień `r`, wysokość `h`) z knotem i płomieniem.
    private static func pillar(_ parts: Roles, _ x: Double, _ y: Double, _ z: Double, _ r: Double, _ h: Double) {
        lathe(parts.of("wax"), [(0, 0), (r, 0), (r, h - 0.006), (r - 0.004, h), (0, h - 0.003)], x, y, z, segs: 24)
        parts.of("wick").frustum(V3(x, y, z + h - 0.004), V3(x, y, z + h + 0.008), 0.0012, 0.0008, 5)
        lathe(parts.of("flame"), flameProfile, x, y, z + h + 0.004, segs: 10)
    }

    /// Lampion: szklany kubik bez wieka, złota obręcz u góry i tealight w środku.
    private static func lantern(_ parts: Roles, _ x: Double, _ y: Double) {
        let h = lanternSize / 2, height = lanternHeight, wall = lanternWall
        let cup = parts.of("glass")
        cup.box(x - h, x + h, y - h, y + h, 0, 0.004)
        cup.box(x - h, x - h + wall, y - h, y + h, 0.004, height)
        cup.box(x + h - wall, x + h, y - h, y + h, 0.004, height)
        cup.box(x - h + wall, x + h - wall, y - h, y - h + wall, 0.004, height)
        cup.box(x - h + wall, x + h - wall, y + h - wall, y + h, 0.004, height)
        let rim = parts.of("gilt")
        rim.box(x - h - 0.001, x + h + 0.001, y - h - 0.001, y - h + 0.004, height - 0.006, height)
        rim.box(x - h - 0.001, x + h + 0.001, y + h - 0.004, y + h + 0.001, height - 0.006, height)
        rim.box(x - h - 0.001, x - h + 0.004, y - h + 0.004, y + h - 0.004, height - 0.006, height)
        rim.box(x + h - 0.004, x + h + 0.001, y - h + 0.004, y + h - 0.004, height - 0.006, height)
        lathe(parts.of("metal"), tealightProfile, x, y, 0.004, segs: 20)
        lathe(parts.of("wax"), [(0, 0), (0.0182, 0), (0.0182, 0.0105), (0, 0.0105)], x, y, 0.0055, segs: 20)
        parts.of("wick").frustum(V3(x, y, 0.015), V3(x, y, 0.022), 0.001, 0.0007, 5)
        lathe(parts.of("flame"), flameProfile.map { ($0.0 * 0.8, $0.1 * 0.75) }, x, y, 0.019, segs: 10)
    }

    /// Gwiazdy betlejemskie na pierścieniu zieleni (promień główek `R`).
    private static func poinsettias(_ parts: Roles, _ R: Double) {
        let greens = parts.of("greens")
        let (hw, hb) = poinsettiaBase
        ringBase(greens, R, hw, hb)
        let bloom = parts.of("bloom"), bud = parts.of("bud")
        let N = max(5, Int(((Double.pi * 2 * R) / headPitch).rounded(.toNearestOrAwayFromZero)))
        let rh = min(headMaxR, ((Double.pi * R) / Double(N)) * headOverlap)
        // Wieniec liści na brzegach pierścienia: na zewnątrz i do środka, opadające.
        let M = max(8, Int(((Double.pi * 2 * R) / 0.06).rounded(.toNearestOrAwayFromZero)))
        let up = V3(0, 0, 1)
        for k in 0..<M {
            let phi = ((Double(k) + 0.5) / Double(M)) * Double.pi * 2
            let radial = V3(cos(phi), sin(phi), 0), tangent = V3(-sin(phi), cos(phi), 0)
            for side in [1.0, -1.0] {
                let r = R + side * hw * 0.6
                leafAt(greens, V3(r * radial.x, r * radial.y, hb * 0.8), V3(side * radial.x, side * radial.y, 0), tangent, up,
                       Double(k % 2) * 0.3 - 0.15, -0.2, skirtLeaf * (side > 0 ? 1 : 0.8), skirtLeaf * 0.45, 0.12, -0.06)
            }
        }
        for k in 0..<N {
            let phi = (Double(k) / Double(N)) * Double.pi * 2
            let radial = V3(cos(phi), sin(phi), 0), e1 = V3(-sin(phi), cos(phi), 0)
            let out: Double = k % 2 == 0 ? 1 : -1
            let tilt = out * 0.35
            let r = R + out * headStagger
            let c = V3(radial.x * sin(tilt), radial.y * sin(tilt), cos(tilt))
            let e2 = SceneStructures.cross(c, e1)
            let o = V3(r * radial.x, r * radial.y, headZ + (out > 0 ? 0 : 0.012))
            let spin = Double(k) * 0.37
            for i in 0..<6 {
                leafAt(greens, o - c * 0.01, e1, e2, c, spin + 0.3 + (Double(i) / 6) * Double.pi * 2, -0.05, 1.25 * rh, 0.5 * rh, 0.12, -0.1)
            }
            for i in 0..<8 { leafAt(bloom, o, e1, e2, c, spin + (Double(i) / 8) * Double.pi * 2, 0.1, rh, 0.42 * rh, 0.18, -0.12) }
            let o2 = o + c * 0.006
            for i in 0..<6 {
                leafAt(bloom, o2, e1, e2, c, spin + Double.pi / 6 + (Double(i) / 6) * Double.pi * 2, 0.45, 0.62 * rh, 0.28 * rh, 0.15, -0.05)
            }
            let center = o + c * 0.012
            bud.sphere(center, c, 0.0045, 4, 6)
            for i in 0..<6 {
                let b = (Double(i) / 6) * Double.pi * 2
                let ring: V3 = e1 * cos(b) + e2 * sin(b)
                let p: V3 = center + ring * 0.008 - V3(0, 0, 0.002)
                bud.sphere(p, c, 0.0045, 4, 6)
            }
        }
    }

    /// Wianek iglasty: pierścień z gałązkami (pięć rzędów, wszystkie w tę samą stronę obwodu) i bombki.
    private static func pineWreath(_ parts: Roles, _ R: Double) {
        let (hw, hb) = pineBase
        let greens = parts.of("greens")
        ringBase(greens, R, hw, hb)
        for row in [-2.0, -1.0, 0.0, 1.0, 2.0] {
            let r = R + row * sprigRows
            let n = max(8, Int(((Double.pi * 2 * r) / sprigPitch).rounded(.toNearestOrAwayFromZero)))
            let z = hb * max(0, 1 - pow((row * sprigRows) / hw, 2)).squareRoot()
            for j in 0..<n {
                let phi = (Double(j) / Double(n)) * Double.pi * 2 + row * 0.4
                let radial = V3(cos(phi), sin(phi), 0), tangent = V3(-sin(phi), cos(phi), 0)
                let dir = unit3(V3(0.75 * tangent.x + 0.2 * row * radial.x, 0.75 * tangent.y + 0.2 * row * radial.y, 0.45 - 0.12 * abs(row)))
                let b = V3(r * radial.x, r * radial.y, z)
                greens.frustum(b - dir * 0.01, b + dir * sprigLength, sprigR, 0.003, 5)
            }
        }
        let bloom = parts.of("bloom"), gilt = parts.of("gilt")
        for k in 0..<8 {
            let phi = (Double(k) / 8) * Double.pi * 2
            let r = R + (k % 2 == 0 ? 0.03 : -0.02)
            let c = V3(r * cos(phi), r * sin(phi), 0.085)
            bloom.sphere(c, V3(0, 0, 1), baubleR, 8, 12)
            gilt.frustum(V3(c.x, c.y, c.z + baubleR - 0.003), V3(c.x, c.y, c.z + baubleR + 0.007), 0.007, 0.007, 8)
            let g = phi + Double.pi / 8
            gilt.sphere(V3(R * cos(g), R * sin(g), 0.085), V3(0, 0, 1), goldBaubleR, 6, 10)
        }
    }

    /// Wianek na środek stołu (jak `wreathMeshes` w CRM): środek w (0, 0), z = 0 na blacie. Bez wianka — pusta lista.
    static func wreath(_ d: TableDressing) -> [StructureMesh] {
        guard d.wreath != .bare else { return [] }
        let D = d.wreathSize
        let id = "wreath:\(d.wreath.rawValue):\(SceneStructures.mm(D)):\(d.wreathCandles.rawValue)"
        return SceneStructures.cached(id) {
            let parts = Roles()
            let R = max(0.06, D / 2 - (d.wreath == .poinsettia ? poinsettiaInset : pineInset))
            if d.wreath == .poinsettia { poinsettias(parts, R) } else { pineWreath(parts, R) }
            if d.wreathCandles == .pillars || d.wreathCandles == .all {
                if R - 0.07 >= 0.095 {
                    for (k, h) in pillarHeights.enumerated() {
                        let a = Double.pi / 2 + (Double(k) * Double.pi * 2) / 3
                        pillar(parts, pillarRing * cos(a), pillarRing * sin(a), 0, pillarR, h)
                    }
                } else {
                    pillar(parts, 0, 0, 0, pillarR, pillarSingle)
                }
            }
            if d.wreathCandles == .lanterns || d.wreathCandles == .all {
                let r = D / 2 + lanternGap
                for k in 0..<4 {
                    let a = Double.pi / 4 + (Double(k) * Double.pi) / 2
                    lantern(parts, r * cos(a), r * sin(a))
                }
            }
            return parts.done(id, ["greens": leafColor, "bloom": wreathColor, "bud": budColor, "gilt": giltColor, "wax": waxColor,
                                   "wick": wickColor, "flame": flameColor, "metal": metalColor, "glass": glass])
        }
    }

    /// Środki wianków na stole (układ stołu, długość wzdłuż y): okrągły — jeden, prostokątny — co ok. 2 m długości.
    static func wreathSpots(round: Bool, length: Double) -> [SIMD2<Double>] {
        if round { return [SIMD2(0, 0)] }
        let n = max(1, Int((length / 2).rounded(.toNearestOrAwayFromZero)))
        return (0..<n).map { SIMD2(0, -length / 2 + ((Double($0) + 0.5) * length) / Double(n)) }
    }

    // MARK: Bufet: bemary, ekspres do kawy, szklanki, patery z ciastem (u540)

    /// Wyposażenie stołu bufetowego (jak `buffetWareMeshes` w CRM i `tableware.py`): bemar prostokątny GN 1/1 630 × 360 × 310 mm,
    /// okrągły Ø 460 × 310 mm, ekspres automatyczny 320 × 420 × 600 mm (przodem w +x), szklanki co 85 mm, patera Ø 320 mm z ciastem.
    /// Układ bufetu: x w poprzek blatu, y wzdłuż, z = 0 na blacie.
    enum BuffetWare: String { case chaferRect = "chafer-rect", chaferRound = "chafer-round", coffee, glasses, cake }
    static let buffetColors: [String: String] = [
        "steel": "#c9cdd2", "handle": "#2b2c30", "machine": "#26272b", "screen": "#24384d", "cup": "#f7f6f2", "stand": "#f7f6f2",
        "cake": "#c98f5a", "icing": "#f4ead8",
    ]
    static let glassPitch = 0.085, maxGlasses = 60, maxCakes = 8
    struct BuffetSlot { let ware: BuffetWare; let ly: Double; let scale: Double; let count: Int; let cols: Int }

    /// Wyposażenie wzdłuż blatu (jak `buffetLayout`): ekspres, szklanki, bemary, patery — w równych odstępach; gdy się nie mieści
    /// (94% długości), bryły maleją jednakowo.
    static func buffetLayout(_ p: [String: SceneParam]) -> [BuffetSlot] {
        func number(_ key: String, _ fallback: Double) -> Double { p[key]?.number.flatMap { $0.isFinite ? $0 : nil } ?? fallback }
        func count(_ key: String, _ hi: Int) -> Int { min(hi, max(0, Int(number(key, 0).rounded(.toNearestOrAwayFromZero)))) }
        let length = number("length", 2.4), width = number("width", 0.8)
        let cols = max(1, min(6, Int(((width - 0.12) / glassPitch).rounded(.down))))
        let glasses = count("glasses", maxGlasses), dishes = count("dishes", 16), cakes = count("cakes", maxCakes)
        let round = p["dish_shape"]?.string == "round"
        var list: [(ware: BuffetWare, foot: Double, count: Int)] = []
        if p["coffee"]?.bool == true { list.append((.coffee, 0.32, 0)) }
        if glasses > 0 { list.append((.glasses, Double((glasses + cols - 1) / cols) * glassPitch, glasses)) }
        for _ in 0..<dishes {
            if round { list.append((BuffetWare.chaferRound, 0.46, 0)) } else { list.append((BuffetWare.chaferRect, 0.63, 0)) }
        }
        for _ in 0..<cakes { list.append((.cake, 0.32, 0)) }
        guard !list.isEmpty, length > 0 else { return [] }
        let total = list.reduce(0) { $0 + $1.foot }
        let scale = (min(1, length * 0.94 / total) * 1000).rounded(.toNearestOrAwayFromZero) / 1000
        let gap = (length - total * scale) / Double(list.count + 1)
        var y = -length / 2 + gap
        return list.map { slot in
            let ly = y + slot.foot * scale / 2
            y += slot.foot * scale + gap
            return BuffetSlot(ware: slot.ware, ly: ly, scale: scale, count: slot.count, cols: slot.ware == .glasses ? cols : 1)
        }
    }

    /// Najwyższe wyposażenie bufetu nad blatem [m].
    static func buffetTop(_ p: [String: SceneParam]) -> Double {
        buffetLayout(p).reduce(0) { top, slot in
            let h: Double
            switch slot.ware {
            case .chaferRect, .chaferRound: h = 0.31
            case .coffee: h = 0.6
            case .glasses: h = 0.095
            case .cake: h = 0.205
            }
            return max(top, h * slot.scale)
        }
    }

    /// Łuk pokrywy bemara prostokątnego: półelipsa w poprzek (x), wzdłuż y od y0 do y1, z dnami na końcach.
    private static func lidArch(_ piece: SceneStructures.Piece, _ hw: Double, _ h: Double, _ y0: Double, _ y1: Double, _ z0: Double, _ segs: Int) {
        var pts: [(x: Double, z: Double, n: V3)] = []
        for i in 0...segs {
            let t = Double.pi - Double(i) / Double(segs) * Double.pi
            pts.append((hw * cos(t), z0 + h * sin(t), unit3(V3(cos(t) / hw, 0, sin(t) / h))))
        }
        for i in 0..<segs {
            let a = pts[i], b = pts[i + 1]
            face(piece, V3(a.x, y0, a.z), V3(a.x, y1, a.z), V3(b.x, y1, b.z), a.n, a.n, b.n)
            face(piece, V3(a.x, y0, a.z), V3(b.x, y1, b.z), V3(b.x, y0, b.z), a.n, b.n, b.n)
        }
        piece.flat(pts.map { V3($0.x, y0, $0.z) }, V3(0, -1, 0))
        piece.flat(pts.map { V3($0.x, y1, $0.z) }, V3(0, 1, 0))
    }

    /// Bryły wyposażenia bufetu w skali `scale`; szklanki — `count` sztuk w `cols` kolumnach.
    static func buffetWareMeshes(_ ware: BuffetWare, scale: Double = 1, count: Int = 0, cols: Int = 1) -> [StructureMesh] {
        let id = "buffet:\(ware.rawValue):\(SceneStructures.mm(scale)):\(count):\(cols)"
        return SceneStructures.cached(id) {
            let parts = Roles()
            switch ware {
            case .chaferRect:
                let steel = parts.of("steel"), dark = parts.of("handle")
                for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                    steel.box(sx * 0.165 - 0.008, sx * 0.165 + 0.008, sy * 0.29 - 0.008, sy * 0.29 + 0.008, 0, 0.1)
                }
                for sx in [1.0, -1.0] { steel.box(sx * 0.172 - 0.006, sx * 0.172 + 0.006, -0.3, 0.3, 0.085, 0.1) }
                for sy in [1.0, -1.0] { steel.box(-0.178, 0.178, sy * 0.3 - 0.006, sy * 0.3 + 0.006, 0.085, 0.1) }
                steel.box(-0.16, 0.16, -0.285, 0.285, 0.1, 0.17)
                steel.box(-0.172, 0.172, -0.297, 0.297, 0.17, 0.178)
                lidArch(steel, 0.165, 0.11, -0.283, 0.283, 0.178, 12)
                dark.box(-0.0125, 0.0125, -0.07, 0.07, 0.288, 0.31)
                for y in [-0.14, 0.14] { dark.frustum(V3(0, y, 0.02), V3(0, y, 0.07), 0.033, 0.033, 16) }
            case .chaferRound:
                let steel = parts.of("steel"), dark = parts.of("handle")
                for k in 0..<3 {
                    let a = Double(k) / 3 * Double.pi * 2 + Double.pi / 6
                    let x = 0.2 * cos(a), y = 0.2 * sin(a)
                    steel.box(x - 0.008, x + 0.008, y - 0.008, y + 0.008, 0, 0.1)
                }
                steel.frustum(V3(0, 0, 0.085), V3(0, 0, 0.1), 0.23, 0.23, 40)
                steel.frustum(V3(0, 0, 0.1), V3(0, 0, 0.17), 0.2, 0.205, 40)
                lathe(steel, [(0, 0.17), (0.215, 0.17), (0.215, 0.178), (0.2, 0.18), (0.19, 0.215), (0.165, 0.245), (0.12, 0.272), (0.06, 0.286),
                              (0, 0.288)], 0, 0, 0, segs: 40)
                lathe(dark, [(0, 0.286), (0.012, 0.286), (0.022, 0.296), (0.02, 0.306), (0.01, 0.31), (0, 0.31)], 0, 0, 0, segs: 16)
                dark.frustum(V3(0, 0, 0.02), V3(0, 0, 0.07), 0.033, 0.033, 16)
            case .coffee:
                let body = parts.of("machine"), steel = parts.of("steel")
                body.box(-0.21, 0.17, -0.16, 0.16, 0.035, 0.56)
                body.box(-0.21, 0.21, -0.16, 0.16, 0.34, 0.56)
                body.box(-0.21, 0.1, -0.16, 0.16, 0, 0.035)
                parts.of("screen").box(0.21, 0.214, -0.07, 0.07, 0.43, 0.52)
                steel.box(0.12, 0.2, -0.045, 0.045, 0.3, 0.34)
                steel.box(0.1, 0.25, -0.14, 0.14, 0, 0.025)
                body.frustum(V3(-0.07, 0, 0.56), V3(-0.07, 0, 0.6), 0.075, 0.07, 24)
                let cup = parts.of("cup")
                let cupProfile: Curve = [(0, 0), (0.028, 0), (0.034, 0.01), (0.037, 0.055), (0.034, 0.057), (0.031, 0.012), (0, 0.008)]
                for y in [-0.04, 0.04] { lathe(cup, cupProfile, 0.17, y, 0.025, segs: 16) }
            case .glasses:
                let glass = parts.of("glass")
                let rows = max(1, (count + cols - 1) / cols)
                for k in 0..<count {
                    let r = k / cols, c = k % cols
                    lathe(glass, waterProfile, (Double(c) - Double(cols - 1) / 2) * glassPitch, (Double(r) - Double(rows - 1) / 2) * glassPitch,
                          0, segs: 12)
                }
            case .cake:
                lathe(parts.of("stand"), [(0, 0), (0.085, 0), (0.085, 0.006), (0.03, 0.02), (0.016, 0.05), (0.016, 0.1), (0.03, 0.11),
                                          (0.16, 0.112), (0.162, 0.12), (0.15, 0.12), (0, 0.118)], 0, 0, 0, segs: 40)
                lathe(parts.of("cake"), [(0, 0.118), (0.11, 0.118), (0.11, 0.188), (0, 0.188)], 0, 0, 0, segs: 40)
                lathe(parts.of("icing"), [(0, 0.186), (0.112, 0.186), (0.113, 0.194), (0.108, 0.2), (0.07, 0.204), (0, 0.205)], 0, 0, 0, segs: 40)
            }
            parts.scale(scale)
            var colors = buffetColors
            colors["glass"] = glass
            return parts.done(id, colors)
        }
    }
}
