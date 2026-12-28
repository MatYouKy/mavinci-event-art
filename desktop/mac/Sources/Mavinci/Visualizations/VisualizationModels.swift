import SwiftUI

// Wizualizacje (osobna sekcja menu, `/bridge/native/v1/visualizations`) — te same dane i reguły co w CRM
// (`src/lib/CRM/visualizations/visualizationScene.ts`, bryły 3D — `visualizationSolids.ts`): elementy w układzie rzutu
// (metry, Y w górę jak w DXF), kierunek w stopniach (0° = +X rzutu, przeciwnie do wskazówek zegara). Scena (`stage`)
// wyznacza punkt 0 i kierunek widowni. Bez rzutu obiektu scena ma salę z wymiarów (`room`, środek w 0,0).

enum SceneParam: Codable, Equatable, Hashable {
    case number(Double), text(String), flag(Bool)
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let v = try? c.decode(Bool.self) { self = .flag(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else { self = .text(try c.decode(String.self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .number(let v): try c.encode(v)
        case .text(let v): try c.encode(v)
        case .flag(let v): try c.encode(v)
        }
    }
    var number: Double? { if case .number(let v) = self { return v }; return nil }
    var string: String? { if case .text(let v) = self { return v }; return nil }
    var bool: Bool? { if case .flag(let v) = self { return v }; return nil }
}

enum SceneKind: String, Codable, CaseIterable, Identifiable {
    case stage, stairs, led_wall, tv, truss, lift, fixture, speaker, dj_booth, table_round, table_rect, buffet, seating, furniture, dance_floor,
         person, dancers, decor, composition, stanchion, prop, attraction, scenery, banner, column, window, door, speaker_line, audience, mirror_ball,
         projection_screen
    var id: String { rawValue }
    var label: String {
        switch self {
        case .stage: return "Scena"
        case .stairs: return "Schody"
        case .led_wall: return "Ekran LED"
        case .tv: return "Telewizor"
        // Ekran projekcyjny zwijany z sufitu (u475, `VisualizationRollScreen.swift`).
        case .projection_screen: return "Ekran zwijany z sufitu"
        case .truss: return "Kratownica"
        case .lift: return "Winda / wieża"
        case .fixture: return "Oświetlenie"
        case .speaker: return "Nagłośnienie"
        case .dj_booth: return "Stanowisko DJ"
        case .table_round: return "Stół okrągły"
        case .table_rect: return "Stół prostokątny"
        case .dance_floor: return "Parkiet"
        case .prop: return "Inny sprzęt"
        case .buffet: return "Bufet"
        case .seating: return "Krzesła w rzędach"
        case .decor: return "Dekoracja"
        case .composition: return "Kompozycja"
        case .column: return "Słup"
        case .window: return "Okno"
        case .door: return "Drzwi"
        case .speaker_line: return "Linia głośników"
        // Strefa widowni (u456: dawniej „Powierzchnia predykcji”) — powierzchnia predykcji w MAPP 3D i warstwa „Predykcja”.
        case .audience: return "Strefa widowni"
        case .mirror_ball: return "Kula lustrzana"
        case .stanchion: return "Słupki z kordonem"
        // Meble sceniczne i parawany (u471, `VisualizationFurniture.swift`).
        case .furniture: return "Meble i parawany"
        // Postać na scenie z instrumentem (u472, `VisualizationPeople.swift`).
        case .person: return "Postać"
        // Bawiący się goście (u559, `VisualizationDancers.swift`): symulacja parkietu — solo, w parach i w grupach.
        case .dancers: return "Bawiący się goście"
        // Atrakcje (u477, `VisualizationAttractions.swift`): stoły do kasyna, koło ruletki, fotolustro, ścianka dmuchana.
        case .attraction: return "Atrakcja"
        // Scenografia (u523, `VisualizationScenery.swift`): płyty z projektu 2D — Gatsby: boki B1, B2, B3 i góra nad ekranem.
        case .scenery: return "Scenografia"
        // Plakat (u557, `VisualizationBanner.swift`): wydruk 2 × 3 m z tunelami na rurki 35 mm, grafika jak na ekranie.
        case .banner: return "Plakat"
        }
    }
    /// Rodzaj sprzętu z katalogu; `nil` — element bez sprzętu (stoły, parkiet, dekoracje, sala); `.prop` — dowolny sprzęt.
    var equipmentKind: SceneKind? {
        switch self {
        // Kula lustrzana (u452), słupki z kordonem (u454), telewizor (u460): karta z wyszukiwania w magazynie albo bez karty — jak
        // elementy bez sprzętu.
        case .table_round, .table_rect, .buffet, .seating, .dance_floor, .decor, .composition, .column, .window, .door, .speaker_line, .audience,
             .mirror_ball, .stanchion, .tv, .furniture, .person, .dancers, .projection_screen, .attraction, .scenery, .banner: return nil
        default: return self
        }
    }
    /// Grupa palety (drzewo „Dodaj”, jak `SCENE_KINDS[].group` w CRM).
    var group: SceneGroup {
        switch self {
        case .stage, .stairs, .dj_booth, .dance_floor, .person, .dancers: return .scena
        case .led_wall, .tv, .projection_screen: return .multimedia
        case .truss, .lift: return .konstrukcje
        case .fixture, .mirror_ball: return .oswietlenie
        case .speaker, .speaker_line, .audience: return .naglosnienie
        case .table_round, .table_rect, .buffet, .seating, .furniture: return .meble
        case .decor, .composition, .stanchion, .prop: return .dekoracje
        case .attraction: return .atrakcje
        case .scenery, .banner: return .scenografia
        case .column, .window, .door: return .sala
        }
    }
    /// Stawiane na stołach, bufetach i scenie (wysokość podstawy z powierzchni pod spodem).
    var stackable: Bool {
        self == .decor || self == .composition || self == .prop || self == .tv || self == .furniture || self == .person || self == .attraction
            || self == .scenery || self == .dancers
    }
    /// Przyciągane do ścian sali.
    var onWall: Bool { self == .window || self == .door }
    /// Element sali (grupa „Sala”: słup, okno, drzwi) — edytowany w trybie „Sala”, w aranżacji zablokowany (jak `ROOM_KINDS` w CRM).
    var roomElement: Bool { self == .column || self == .window || self == .door }
    var needsEquipment: Bool { equipmentKind != nil }
    /// Rodzaje z kartą z wyszukiwania w magazynie (u452, u454, u460): początkowe szukanie; można też bez karty.
    var pickerQuery: String? {
        switch self {
        case .mirror_ball: return "kula disco"
        case .stanchion: return "kordon"
        case .tv: return "telewizor"
        case .furniture: return "parawan"
        case .attraction: return "ruletk"
        default: return nil
        }
    }
    /// Rodzaje bez wysokości podstawy (jak pola w panelu elementu): przesuwane tylko po podłodze.
    static let lockedHeight: Set<SceneKind> = [.stage, .table_round, .table_rect, .buffet, .seating, .dance_floor, .lift, .column, .window, .door,
                                               .speaker_line, .audience]
    /// Kolory warstw jak na rzucie z wizualizatora (`preview.py`) i w CRM.
    var color: Color {
        switch self {
        case .stage: return Color(red: 0.23, green: 0.23, blue: 0.24)
        case .stairs: return Color(red: 0.33, green: 0.33, blue: 0.35)
        case .led_wall: return Color(red: 0.11, green: 0.21, blue: 0.34)
        case .tv: return Color(red: 0.20, green: 0.23, blue: 0.25)
        case .projection_screen: return Color(red: 0.72, green: 0.74, blue: 0.76)
        case .truss: return Color(red: 0.55, green: 0.60, blue: 0.68)
        case .lift: return Color(red: 0.42, green: 0.46, blue: 0.49)
        case .fixture: return Color(red: 0.91, green: 0.77, blue: 0.42)
        case .speaker: return Color(red: 0.84, green: 0.16, blue: 0.16)
        case .dj_booth: return Color(red: 0.29, green: 0.31, blue: 0.34)
        case .table_round, .table_rect: return Color(red: 0.79, green: 0.64, blue: 0.42)
        case .dance_floor: return Color(red: 0.74, green: 0.88, blue: 1.0)
        case .prop: return Color(red: 0.42, green: 0.46, blue: 0.49)
        case .buffet: return Color(red: 0.79, green: 0.64, blue: 0.42)
        case .seating: return Color(red: 0.24, green: 0.25, blue: 0.29)
        case .decor: return Color(red: 0.68, green: 0.71, blue: 0.74)
        case .composition: return Color(red: 0.83, green: 0.73, blue: 0.45)
        case .column: return Color(red: 0.65, green: 0.65, blue: 0.63)
        case .window: return Color(red: 0.62, green: 0.79, blue: 0.88)
        case .door: return Color(red: 0.55, green: 0.43, blue: 0.39)
        case .speaker_line: return Color(red: 0.91, green: 0.35, blue: 0.05)
        case .audience: return Color(red: 0.30, green: 0.67, blue: 0.97)
        case .mirror_ball: return Color(red: 0.75, green: 0.78, blue: 0.81)
        case .stanchion: return Color(red: 0.72, green: 0.57, blue: 0.23)
        case .furniture: return Color(red: 0.44, green: 0.42, blue: 0.39)
        case .person: return Color(red: 0.69, green: 0.54, blue: 0.43)
        case .dancers: return Color(red: 0.9, green: 0.29, blue: 0.5)
        case .attraction: return Color(red: 0.56, green: 0.23, blue: 0.27)
        case .scenery: return Color(red: 0.79, green: 0.7, blue: 0.46)
        case .banner: return Color(red: 0.69, green: 0.34, blue: 0.61)
        }
    }
    var symbol: String {
        switch self {
        case .stage: return "square.split.bottomrightquarter"
        case .stairs: return "stairs"
        case .led_wall: return "tv"
        case .tv: return "tv.fill"
        case .projection_screen: return "rectangle.inset.filled"
        case .truss: return "line.3.horizontal"
        case .lift: return "arrow.up.to.line"
        case .fixture: return "lightbulb"
        case .speaker: return "hifispeaker"
        case .dj_booth: return "music.note"
        case .table_round: return "circle"
        case .table_rect: return "rectangle"
        case .dance_floor: return "square.dashed"
        case .prop: return "shippingbox"
        case .buffet: return "fork.knife"
        case .seating: return "chair"
        case .decor: return "sparkles"
        case .composition: return "wand.and.stars"
        case .column: return "cylinder"
        case .window: return "window.casement"
        case .door: return "door.left.hand.open"
        case .speaker_line: return "line.diagonal"
        case .audience: return "person.3"
        case .mirror_ball: return "circle.hexagongrid"
        case .stanchion: return "circle.and.line.horizontal"
        case .furniture: return "sofa"
        case .person: return "figure.stand"
        case .dancers: return "figure.socialdance"
        case .attraction: return "die.face.5"
        case .scenery: return "theatermasks"
        case .banner: return "photo.artframe"
        }
    }
}

/// Grupy palety edytora (jak `SCENE_GROUPS` w CRM).
enum SceneGroup: String, CaseIterable, Identifiable {
    case scena, multimedia, konstrukcje, oswietlenie, naglosnienie, meble, dekoracje, scenografia, atrakcje, sala
    var id: String { rawValue }
    var label: String {
        switch self {
        case .scena: return "Scena i parkiet"
        case .multimedia: return "Multimedia"
        case .konstrukcje: return "Konstrukcje"
        case .oswietlenie: return "Oświetlenie"
        case .naglosnienie: return "Nagłośnienie"
        case .meble: return "Stoły i meble"
        case .dekoracje: return "Dekoracje i dodatki"
        case .scenografia: return "Scenografia"
        case .atrakcje: return "Atrakcje"
        case .sala: return "Sala"
        }
    }
    var kinds: [SceneKind] { SceneKind.allCases.filter { $0.group == self } }
}

/// Gotowe dekoracje i dodatki (rodzaj `decor`, jak `DECOR_PRESETS` w CRM): kształt, szerokość (w poprzek), głębokość
/// (w przód), wysokość, kolor.
struct DecorPreset: Identifiable {
    let id: String
    let label: String
    let shape: String
    let width: Double
    let depth: Double
    let height: Double
    let color: String
    static let all: [DecorPreset] = [
        DecorPreset(id: "bemar", label: "Bemar", shape: "box", width: 0.55, depth: 0.35, height: 0.3, color: "#b8bec6"),
        DecorPreset(id: "kwiaty", label: "Kompozycja kwiatowa", shape: "cylinder", width: 0.45, depth: 0.45, height: 0.6, color: "#6a994e"),
        DecorPreset(id: "koktajlowy", label: "Stolik koktajlowy", shape: "cylinder", width: 0.6, depth: 0.6, height: 1.1, color: "#f4f1ea"),
        DecorPreset(id: "scianka", label: "Ścianka", shape: "box", width: 3, depth: 0.1, height: 2.4, color: "#e9ecef"),
        DecorPreset(id: "rollup", label: "Roll-up", shape: "box", width: 0.85, depth: 0.3, height: 2, color: "#d3bb73"),
        DecorPreset(id: "element", label: "Element (bryła)", shape: "box", width: 1, depth: 1, height: 1, color: "#adb5bd"),
    ]
}

extension NSColor {
    /// Kolor `#rrggbb` (dekoracje); `nil` — inny zapis.
    convenience init?(hex: String) {
        let text = hex.trimmingCharacters(in: .whitespaces).lowercased()
        guard text.count == 7, text.hasPrefix("#"), let value = UInt32(text.dropFirst(), radix: 16) else { return nil }
        self.init(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255, blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }
    /// Zapis `#rrggbb` (sRGB).
    var hexString: String {
        let c = usingColorSpace(.sRGB) ?? NSColor(srgbRed: 0.5, green: 0.5, blue: 0.5, alpha: 1)
        func part(_ v: CGFloat) -> Int { Int((min(1, max(0, v)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", part(c.redComponent), part(c.greenComponent), part(c.blueComponent))
    }
}

struct SceneNumberParam: Hashable {
    let key: String
    let label: String
    let min: Double
    let max: Double
    let step: Double
    let unit: String?
}

extension SceneKind {
    var numberParams: [SceneNumberParam] {
        switch self {
        case .stage: return [
            .init(key: "width", label: "Szerokość", min: 1, max: 40, step: 1, unit: "m"),
            .init(key: "depth", label: "Głębokość", min: 1, max: 30, step: 1, unit: "m"),
            .init(key: "height", label: "Wysokość", min: 0.1, max: 2, step: 0.1, unit: "m"),
        ]
        case .stairs: return [.init(key: "steps", label: "Stopnie", min: 1, max: 6, step: 1, unit: nil)]
        case .led_wall: return [
            .init(key: "cols", label: "Kabinety w poziomie", min: 1, max: 60, step: 1, unit: nil),
            .init(key: "rows", label: "Kabinety w pionie", min: 1, max: 30, step: 1, unit: nil),
        ]
        case .truss: return [.init(key: "count", label: "Odcinki", min: 1, max: 30, step: 1, unit: nil)]
        case .lift: return [.init(key: "height", label: "Wysokość", min: 1, max: 12, step: 0.05, unit: "m")]
        case .speaker: return [.init(key: "count", label: "Skrzynie", min: 1, max: 24, step: 1, unit: nil)]
        case .table_round: return [
            .init(key: "diameter", label: "Średnica", min: 0.6, max: 3, step: 0.1, unit: "m"),
            .init(key: "seats", label: "Miejsca", min: 0, max: 16, step: 1, unit: nil),
        ]
        case .table_rect: return [
            .init(key: "length", label: "Długość", min: 0.6, max: 6, step: 0.1, unit: "m"),
            .init(key: "width", label: "Szerokość", min: 0.5, max: 2, step: 0.1, unit: "m"),
            .init(key: "seats_per_side", label: "Miejsca z boku", min: 0, max: 12, step: 1, unit: nil),
            .init(key: "sides", label: "Strony z krzesłami", min: 0, max: 2, step: 1, unit: nil),
        ]
        case .dance_floor: return [
            .init(key: "length", label: "Długość", min: 1, max: 40, step: 0.5, unit: "m"),
            .init(key: "width", label: "Szerokość", min: 1, max: 40, step: 0.5, unit: "m"),
        ]
        case .buffet: return [
            .init(key: "length", label: "Długość", min: 0.8, max: 12, step: 0.1, unit: "m"),
            .init(key: "width", label: "Szerokość", min: 0.4, max: 2, step: 0.1, unit: "m"),
            .init(key: "height", label: "Wysokość", min: 0.6, max: 1.2, step: 0.05, unit: "m"),
            .init(key: "dishes", label: "Bemary", min: 0, max: 16, step: 1, unit: nil),
            // Szklanki i patery z ciastem (u540); ekspres do kawy — przełącznik przy kształcie bemarów.
            .init(key: "glasses", label: "Szklanki", min: 0, max: Double(SceneTableware.maxGlasses), step: 1, unit: nil),
            .init(key: "cakes", label: "Patery z ciastem", min: 0, max: Double(SceneTableware.maxCakes), step: 1, unit: nil),
        ]
        case .seating: return [
            .init(key: "rows", label: "Rzędy", min: 1, max: 60, step: 1, unit: nil),
            .init(key: "seats", label: "Miejsca w rzędzie", min: 1, max: 80, step: 1, unit: nil),
            .init(key: "chair_width", label: "Szerokość miejsca", min: 0.4, max: 1, step: 0.05, unit: "m"),
            .init(key: "row_pitch", label: "Odstęp rzędów", min: 0.7, max: 1.6, step: 0.05, unit: "m"),
            .init(key: "aisle", label: "Przejście w środku", min: 0, max: 5, step: 0.1, unit: "m"),
            .init(key: "curve", label: "Łuk rzędów (promień, 0 — proste)", min: 0, max: 80, step: 0.5, unit: "m"),
        ]
        case .decor: return [
            .init(key: "width", label: "Szerokość", min: 0.05, max: 30, step: 0.05, unit: "m"),
            .init(key: "depth", label: "Głębokość", min: 0.05, max: 30, step: 0.05, unit: "m"),
            .init(key: "height", label: "Wysokość", min: 0.01, max: 10, step: 0.05, unit: "m"),
        ]
        case .column: return [
            .init(key: "width", label: "Szerokość", min: 0.1, max: 3, step: 0.05, unit: "m"),
            .init(key: "depth", label: "Głębokość", min: 0.1, max: 3, step: 0.05, unit: "m"),
        ]
        case .window: return [
            .init(key: "width", label: "Szerokość", min: 0.3, max: 20, step: 0.1, unit: "m"),
            .init(key: "height", label: "Wysokość", min: 0.3, max: 6, step: 0.1, unit: "m"),
            .init(key: "sill", label: "Parapet", min: 0, max: 4, step: 0.05, unit: "m"),
        ]
        case .door: return [
            .init(key: "width", label: "Szerokość", min: 0.6, max: 8, step: 0.1, unit: "m"),
            .init(key: "height", label: "Wysokość", min: 1.8, max: 6, step: 0.1, unit: "m"),
        ]
        case .audience: return [
            .init(key: "length", label: "Głębokość (od sceny)", min: 1, max: 300, step: 0.5, unit: "m"),
            .init(key: "width", label: "Szerokość", min: 1, max: 300, step: 0.5, unit: "m"),
        ]
        case .speaker_line: return [.init(key: "length", label: "Długość", min: 0.5, max: 100, step: 0.1, unit: "m")]
        // Słupki z kordonem (u454): liczba słupków (karta — 12 szt.) i rozstaw osi (kordon 150 cm).
        case .stanchion: return [
            .init(key: "count", label: "Słupki", min: Double(SceneStructures.Stanchion.countRange.lowerBound),
                  max: Double(SceneStructures.Stanchion.countRange.upperBound), step: 1, unit: nil),
            .init(key: "spacing", label: "Rozstaw słupków", min: SceneStructures.Stanchion.spacingRange.lowerBound,
                  max: SceneStructures.Stanchion.spacingRange.upperBound, step: 0.05, unit: "m"),
        ]
        // Bawiący się goście (u559): liczba osób i parkiet (udziały par, grup i kobiet oraz ziarno układu — w panelu).
        case .dancers: return [
            .init(key: "count", label: "Osoby na parkiecie", min: Double(SceneDancers.countRange.lowerBound), max: Double(SceneDancers.countRange.upperBound),
                  step: 1, unit: nil),
            .init(key: "length", label: "Długość parkietu", min: SceneDancers.sizeRange.lowerBound, max: SceneDancers.sizeRange.upperBound, step: 0.5, unit: "m"),
            .init(key: "width", label: "Szerokość parkietu", min: SceneDancers.sizeRange.lowerBound, max: SceneDancers.sizeRange.upperBound, step: 0.5, unit: "m"),
        ]
        // Plakat (u557): format wydruku (domyślnie 2 × 3 m).
        case .banner: return [
            .init(key: "width", label: "Szerokość plakatu", min: SceneBanner.sizeRange.lowerBound, max: SceneBanner.sizeRange.upperBound, step: 0.05, unit: "m"),
            .init(key: "height", label: "Wysokość plakatu", min: SceneBanner.sizeRange.lowerBound, max: SceneBanner.sizeRange.upperBound, step: 0.05, unit: "m"),
        ]
        default: return []
        }
    }
}

struct SceneItem: Codable, Identifiable, Equatable {
    var id: String
    var kind: SceneKind
    var name: String
    var equipmentId: String?
    var x: Double
    var y: Double
    var z: Double
    var rotation: Double
    var tilt: Double
    var params: [String: SceneParam]
    /// Grupy elementu od najwyższej do najniższej (grupy w grupach, ⌘G); `nil` — element poza grupami.
    var groups: [String]? = nil
    /// Kompozycja dekoracji (rodzaj `composition`, `VisualizationDecor.swift`): kopia ustawień — wazon albo świecznik i pióra
    /// z magazynu; `params["library"]` — kompozycja z biblioteki, z której ją wstawiono.
    var decor: DecorConfig? = nil
    /// Blokada (u461, kłódka, jak `locked` w CRM): bez przesuwania, obracania i usuwania; parametry zostają do zmiany. `nil` — bez.
    var locked: Bool? = nil

    func number(_ key: String, _ fallback: Double) -> Double { params[key]?.number ?? fallback }
    var isLocked: Bool { locked == true }
}

/// Obszar sali z trybu „Sala” (jak `SceneRoomShape` w CRM, `visualizationRoomShapes.ts`): prostokąt albo owal — dodany,
/// odjęty albo część wspólna. Sala bazowa zostaje, obszar przesuwa się, zmienia i usuwa osobno.
struct SceneRoomShape: Codable, Equatable, Identifiable {
    /// Działanie obszaru; od u411 `floor` — strefa podłogi z własną nawierzchnią (sala i ściany bez zmian).
    enum Op: String, Codable, CaseIterable, Identifiable {
        case add, cut, intersect, floor
        var id: String { rawValue }
        var label: String {
            switch self {
            case .add: return "Dodaj"
            case .cut: return "Odejmij"
            case .intersect: return "Część wspólna"
            case .floor: return "Podłoga"
            }
        }
        var hint: String {
            switch self {
            case .add: return "Obszar dochodzi do sali (dobudówka, wnęka, taras)."
            case .cut: return "Obszar wycina salę (ścięty narożnik, filar, klatka schodowa, atrium) — także z dodanych."
            case .intersect: return "Zostaje tylko część sali wspólna z obszarem (np. sala przycięta do półkola)."
            case .floor: return "Strefa podłogi z własną nawierzchnią (np. dywan w części sali, parkiet przy scenie) — sala i ściany bez zmian."
            }
        }
        /// Kolor na widoku: dodane — zielone, odjęte — czerwone, części wspólne — niebieskie, strefy podłogi — złote
        /// (jak `ROOM_SHAPE_COLORS` w CRM).
        var color: NSColor {
            switch self {
            case .add: return NSColor(red: 0.18, green: 0.62, blue: 0.27, alpha: 1)
            case .cut: return NSColor(red: 0.88, green: 0.19, blue: 0.19, alpha: 1)
            case .intersect: return NSColor(red: 0.11, green: 0.49, blue: 0.84, alpha: 1)
            case .floor: return NSColor(red: 0.83, green: 0.73, blue: 0.45, alpha: 1)
            }
        }
    }
    enum Kind: String, Codable, CaseIterable { case rect, ellipse }
    var id: String
    var op: Op
    var kind: Kind
    /// Środek w układzie rzutu [m].
    var x: Double
    var y: Double
    /// Wymiary wzdłuż osi X i Y kształtu (przed obrotem) [m].
    var length: Double
    var width: Double
    /// Obrót [°], przeciwnie do wskazówek zegara.
    var rotation: Double
    /// Strefa podłogi (`op == .floor`, u411): nawierzchnia; brak — wykładzina / dywan w kolorze domyślnym.
    var floor: SceneFloor? = nil

    static let sizeRange = 0.1...300.0
    /// Strefa podłogi bez opisanej nawierzchni — wykładzina / dywan (jak `FLOOR_ZONE_DEFAULT` w CRM).
    static let floorDefault = SceneFloor(kind: .carpet)

    static func kindLabel(_ kind: Kind) -> String { kind == .rect ? "prostokąt" : "owal" }
    var title: String {
        let prefix: String
        switch op {
        case .add: prefix = "Dodany "
        case .cut: prefix = "Odjęty "
        case .intersect: prefix = "Część wspólna: "
        case .floor: prefix = "Podłoga: "
        }
        return prefix + Self.kindLabel(kind)
    }

    /// Obrys na rzucie (przeciwnie do wskazówek zegara; owal — 48 boków).
    var ring: [CGPoint] {
        let t = rotation * .pi / 180
        let c = cos(t), s = sin(t)
        let hx = length / 2, hy = width / 2
        var local: [(Double, Double)] = []
        if kind == .ellipse {
            for k in 0..<48 {
                let a = 2 * Double.pi * Double(k) / 48
                local.append((hx * cos(a), hy * sin(a)))
            }
        } else {
            local = [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)]
        }
        return local.map { p in
            let px: Double = x + p.0 * c - p.1 * s
            let py: Double = y + p.0 * s + p.1 * c
            return CGPoint(x: px, y: py)
        }
    }

    /// Uchwyt rozmiaru: narożnik (+długość/2, +szerokość/2) po obrocie.
    var corner: CGPoint {
        let t = rotation * .pi / 180
        let hx = length / 2, hy = width / 2
        let px: Double = x + hx * cos(t) - hy * sin(t)
        let py: Double = y + hx * sin(t) + hy * cos(t)
        return CGPoint(x: px, y: py)
    }

    /// Kształt w zakresach (jak `checkRoomShape` w CRM): położenie do 1000 m, wymiary 0,1–300 m, obrót (−180°, 180°] co 0,1°.
    func checked(_ index: Int) -> (shape: SceneRoomShape?, error: String?) {
        let label = "Kształt sali \(index + 1)"
        guard x.isFinite, y.isFinite, rotation.isFinite, abs(x) <= 1000, abs(y) <= 1000 else { return (nil, "\(label): położenie poza zakresem.") }
        guard length.isFinite, width.isFinite, Self.sizeRange.contains(length), Self.sizeRange.contains(width) else {
            return (nil, "\(label): wymiary od 0,1 do 300 m.")
        }
        var out = self
        let validID = (1...40).contains(id.count) && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
        if !validID { out.id = "k\(index + 1)" }
        out.x = (x * 1000).rounded() / 1000
        out.y = (y * 1000).rounded() / 1000
        out.length = (length * 1000).rounded() / 1000
        out.width = (width * 1000).rounded() / 1000
        out.rotation = (SceneGeometry.normalize(rotation) * 10).rounded() / 10
        return (out, nil)
    }
}

/// Obszary sali: nowe z przycisku, rysowane przeciąganiem, przyciąganie, wyrównanie, sprawdzenie (jak funkcje
/// w `visualizationRoomShapes.ts` i `checkSceneShapes` w CRM).
enum SceneRoomShapes {
    static let maxCount = 30
    /// Zasięg przyciągania do ścian, narożników i innych obszarów [m].
    static let snapDistance = 0.25
    /// Przyciąganie kątów ścian przy przesuwaniu narożnika sali (jak `snapCornerAngles` w CRM): co 15°, z ⇧ — co 45°,
    /// gdy kąt różni się od „równego” o mniej niż 4°.
    static let cornerAngleStep = 15.0
    static let cornerAngleStepShift = 45.0
    static let cornerAngleTolerance = 4.0

    /// Narożnik obrysu sali przyciągnięty jak w programach graficznych: ściany do sąsiednich narożników dostają kąt co `step`
    /// stopni (względem osi X rzutu), gdy różnią się o mniej niż `tolerance` (z `force` — zawsze). Obie ściany naraz — przecięcie
    /// obu prostych (gdy blisko kursora), jedna — rzut kursora na prostą. Zwraca też przyciągnięte kąty.
    static func snapCornerAngles(_ p: CGPoint, prev: CGPoint?, next: CGPoint?, step: Double, tolerance: Double = cornerAngleTolerance,
                                 force: Bool) -> (point: CGPoint, angles: [Double]) {
        struct Line { let from: CGPoint; let dir: CGPoint; let angle: Double; let miss: Double }
        var lines: [Line] = []
        for n in [prev, next].compactMap({ $0 }) {
            let vx = Double(p.x - n.x), vy = Double(p.y - n.y)
            guard (vx * vx + vy * vy).squareRoot() >= 0.05 else { continue }
            let angle = atan2(vy, vx) * 180 / .pi
            let snapped = (angle / step).rounded() * step
            let miss = abs(angle - snapped)
            guard force || miss <= tolerance else { continue }
            let t = snapped * .pi / 180
            let normalized = (snapped.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
            lines.append(Line(from: n, dir: CGPoint(x: cos(t), y: sin(t)), angle: normalized, miss: miss))
        }
        func onLine(_ l: Line) -> CGPoint {
            let k = (p.x - l.from.x) * l.dir.x + (p.y - l.from.y) * l.dir.y
            return CGPoint(x: l.from.x + l.dir.x * k, y: l.from.y + l.dir.y * k)
        }
        func rounded(_ q: CGPoint) -> CGPoint { CGPoint(x: r3(Double(q.x)), y: r3(Double(q.y))) }
        if lines.count == 2 {
            let a = lines[0], b = lines[1]
            let denom = a.dir.x * b.dir.y - a.dir.y * b.dir.x
            if abs(denom) > 1e-6 {
                let qx = b.from.x - a.from.x, qy = b.from.y - a.from.y
                let k = (qx * b.dir.y - qy * b.dir.x) / denom
                let q = CGPoint(x: a.from.x + a.dir.x * k, y: a.from.y + a.dir.y * k)
                let reach = max(0.5, 0.25 * Double(hypot(p.x - a.from.x, p.y - a.from.y)))
                // Przecięcie daleko od kursora (prawie równoległe ściany) — tylko lepiej pasująca ściana.
                if Double(hypot(q.x - p.x, q.y - p.y)) <= reach { return (rounded(q), [a.angle, b.angle]) }
            }
            let best = a.miss <= b.miss ? a : b
            return (rounded(onLine(best)), [best.angle])
        }
        if let line = lines.first { return (rounded(onLine(line)), [line.angle]) }
        return (p, [])
    }

    private static func r2(_ v: Double) -> Double { (v * 100).rounded() / 100 }
    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    /// Sale bazowe z rzutem obiektu: wybrane części sal (bez wyboru — wszystkie), bez części — prostokąt zakresu rzutu.
    static func venueBases(parts: [VisualizationPlanPart], chosen: [String], zakres: [Double]?) -> [[CGPoint]] {
        var picked: [[CGPoint]] = []
        for part in parts where part.outline.count >= 3 && (chosen.isEmpty || chosen.contains(part.name)) {
            picked.append(part.outline.filter { $0.count > 1 }.map { CGPoint(x: $0[0], y: $0[1]) })
        }
        if !picked.isEmpty { return picked }
        guard let z = zakres, z.count == 4 else { return [] }
        return [[CGPoint(x: z[0], y: z[1]), CGPoint(x: z[2], y: z[1]), CGPoint(x: z[2], y: z[3]), CGPoint(x: z[0], y: z[3])]]
    }

    /// Zakres pierścieni.
    static func bounds(_ rings: [[CGPoint]]) -> CGRect? {
        let pts = rings.flatMap { $0 }
        guard let x0 = pts.map(\.x).min(), let x1 = pts.map(\.x).max(), let y0 = pts.map(\.y).min(), let y1 = pts.map(\.y).max() else { return nil }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    /// Zakres obszaru (obrys po obrocie).
    static func bounds(of shape: SceneRoomShape) -> CGRect { bounds([shape.ring]) ?? .zero }

    /// Nowy obszar z przycisku w zakresie sali bazowej (jak `newRoomShape` w CRM).
    static func new(_ op: SceneRoomShape.Op, _ kind: SceneRoomShape.Kind, in b: CGRect, id: String) -> SceneRoomShape {
        let x0 = Double(b.minX), x1 = Double(b.maxX), y0 = Double(b.minY), y1 = Double(b.maxY)
        let length = x1 - x0, width = y1 - y0
        func size(_ v: Double) -> Double { max(1, (v * 10).rounded() / 10) }
        let cx = r2((x0 + x1) / 2), cy = r2((y0 + y1) / 2)
        switch (op, kind) {
        case (.intersect, _):
            return SceneRoomShape(id: id, op: op, kind: kind, x: cx, y: cy, length: size(length), width: size(width), rotation: 0)
        case (.add, .rect):
            let w = size(width / 4)
            return SceneRoomShape(id: id, op: op, kind: kind, x: cx, y: r2(y1 + w / 4), length: size(length / 3), width: w, rotation: 0)
        case (.add, .ellipse):
            let d = size(width / 2)
            return SceneRoomShape(id: id, op: op, kind: kind, x: r2(x1), y: cy, length: d, width: d, rotation: 0)
        case (.cut, .rect):
            return SceneRoomShape(id: id, op: op, kind: kind, x: r2(x1), y: r2(y1), length: size(length / 3), width: size(width / 3), rotation: 0)
        case (.cut, .ellipse):
            let d = size(min(length, width) / 4)
            return SceneRoomShape(id: id, op: op, kind: kind, x: cx, y: cy, length: d, width: d, rotation: 0)
        case (.floor, .rect):
            // Strefa podłogi — połowa sali od strony −X (np. dywan pod stołami), owal na środku.
            return SceneRoomShape(id: id, op: op, kind: kind, x: r2(x0 + length / 4), y: cy, length: size(length / 2), width: size(width),
                                  rotation: 0, floor: SceneRoomShape.floorDefault)
        case (.floor, .ellipse):
            let d = size(min(length, width) / 2)
            return SceneRoomShape(id: id, op: op, kind: kind, x: cx, y: cy, length: d, width: d, rotation: 0, floor: SceneRoomShape.floorDefault)
        }
    }

    /// Obszar rysowany przeciąganiem od `start` do `end` (jak `roomShapeFromDrag` w CRM): `square` — kwadrat / koło (⇧),
    /// `fromCenter` — od środka (⌥); `nil` — krótszy niż 0,1 m.
    static func fromDrag(_ start: CGPoint, _ end: CGPoint, kind: SceneRoomShape.Kind, op: SceneRoomShape.Op, id: String,
                         square: Bool, fromCenter: Bool) -> SceneRoomShape? {
        var dx = Double(end.x - start.x), dy = Double(end.y - start.y)
        if square {
            let side = max(abs(dx), abs(dy))
            dx = (dx < 0 ? -1 : 1) * side
            dy = (dy < 0 ? -1 : 1) * side
        }
        let length = fromCenter ? 2 * abs(dx) : abs(dx)
        let width = fromCenter ? 2 * abs(dy) : abs(dy)
        guard length >= SceneRoomShape.sizeRange.lowerBound, width >= SceneRoomShape.sizeRange.lowerBound else { return nil }
        let x = fromCenter ? Double(start.x) : Double(start.x) + dx / 2
        let y = fromCenter ? Double(start.y) : Double(start.y) + dy / 2
        return SceneRoomShape(id: id, op: op, kind: kind, x: r3(x), y: r3(y), length: r3(min(300, length)), width: r3(min(300, width)), rotation: 0,
                              floor: op == .floor ? SceneRoomShape.floorDefault : nil)
    }

    /// Cele przyciągania: narożniki sal bazowych i ścian, krawędzie i środki innych obszarów.
    struct SnapTargets {
        var points: [CGPoint] = []
        var xs: [Double] = []
        var ys: [Double] = []
    }

    static func snapTargets(bases: [[CGPoint]], walls: [Double], shapes: [SceneRoomShape], except: String?) -> SnapTargets {
        var t = SnapTargets()
        for base in bases { t.points += base }
        var i = 0
        while i + 3 < walls.count {
            t.points.append(CGPoint(x: walls[i], y: walls[i + 1]))
            t.points.append(CGPoint(x: walls[i + 2], y: walls[i + 3]))
            i += 4
        }
        t.xs = t.points.map { Double($0.x) }
        t.ys = t.points.map { Double($0.y) }
        for shape in shapes where shape.id != except {
            let b = bounds(of: shape)
            t.xs += [Double(b.minX), Double(b.maxX), shape.x]
            t.ys += [Double(b.minY), Double(b.maxY), shape.y]
            t.points.append(CGPoint(x: shape.x, y: shape.y))
            if shape.kind == .rect { t.points += shape.ring }
        }
        return t
    }

    private static func nearest(_ value: Double, _ list: [Double], tolerance: Double) -> Double? {
        var found: Double?
        var distance = tolerance
        for v in list {
            let d = abs(v - value)
            if d <= distance { distance = d; found = v }
        }
        return found
    }

    /// Punkt z przyciąganiem: narożnik w zasięgu, inaczej osobno X i Y do krawędzi; bez przyciągania — siatka `step`.
    static func snap(_ p: CGPoint, _ targets: SnapTargets, step: Double) -> CGPoint {
        func grid(_ v: Double) -> Double { r3((v / step).rounded() * step) }
        var best: CGPoint?
        var bestD = snapDistance
        for t in targets.points {
            let d = Double(hypot(t.x - p.x, t.y - p.y))
            if d <= bestD { bestD = d; best = t }
        }
        if let best { return CGPoint(x: r3(Double(best.x)), y: r3(Double(best.y))) }
        let sx = nearest(Double(p.x), targets.xs, tolerance: snapDistance)
        let sy = nearest(Double(p.y), targets.ys, tolerance: snapDistance)
        let x = sx.map { r3($0) } ?? grid(Double(p.x))
        let y = sy.map { r3($0) } ?? grid(Double(p.y))
        return CGPoint(x: x, y: y)
    }

    /// Przesuwany obszar: krawędzie i środek przyciągają się (osobno w X i Y) do krawędzi sali i innych obszarów.
    static func snapMove(_ shape: SceneRoomShape, x: Double, y: Double, _ targets: SnapTargets, step: Double) -> CGPoint {
        var moved = shape
        moved.x = x
        moved.y = y
        let b = bounds(of: moved)
        func pick(_ values: [Double], _ list: [Double]) -> Double? {
            var shift: Double?
            var distance = snapDistance
            for value in values {
                for v in list {
                    let d = abs(v - value)
                    if d <= distance { distance = d; shift = v - value }
                }
            }
            return shift
        }
        func grid(_ v: Double) -> Double { r3((v / step).rounded() * step) }
        let dx = pick([Double(b.minX), Double(b.maxX), x], targets.xs)
        let dy = pick([Double(b.minY), Double(b.maxY), y], targets.ys)
        return CGPoint(x: dx.map { r3(x + $0) } ?? grid(x), y: dy.map { r3(y + $0) } ?? grid(y))
    }

    enum Align: String, CaseIterable, Identifiable {
        case left, centerX, right, top, centerY, bottom
        var id: String { rawValue }
        var label: String {
            switch self {
            case .left: return "Do lewej krawędzi sali"
            case .centerX: return "Na środek sali (w poziomie)"
            case .right: return "Do prawej krawędzi sali"
            case .top: return "Do górnej krawędzi sali"
            case .centerY: return "Na środek sali (w pionie)"
            case .bottom: return "Do dolnej krawędzi sali"
            }
        }
        var symbol: String {
            switch self {
            case .left: return "align.horizontal.left"
            case .centerX: return "align.horizontal.center"
            case .right: return "align.horizontal.right"
            case .top: return "align.vertical.top"
            case .centerY: return "align.vertical.center"
            case .bottom: return "align.vertical.bottom"
            }
        }
    }

    /// Wyrównanie obszaru do krawędzi albo środka sali bazowej (jak na widoku „Z góry”: X w prawo, Y w górę).
    static func align(_ shape: SceneRoomShape, to b: CGRect, _ mode: Align) -> SceneRoomShape {
        let s = bounds(of: shape)
        var dx = 0.0, dy = 0.0
        switch mode {
        case .left: dx = Double(b.minX - s.minX)
        case .right: dx = Double(b.maxX - s.maxX)
        case .centerX: dx = Double(b.midX - s.midX)
        case .bottom: dy = Double(b.minY - s.minY)
        case .top: dy = Double(b.maxY - s.maxY)
        case .centerY: dy = Double(b.midY - s.midY)
        }
        var out = shape
        out.x = r3(shape.x + dx)
        out.y = r3(shape.y + dy)
        return out
    }

    /// Obszary do zapisu (jak `checkSceneShapes` w CRM): najwyżej 30, każdy w zakresach; z salą bez rzutu — nie da się
    /// wyciąć całej sali, sala z obszarami do 300 × 300 m.
    static func checked(_ list: [SceneRoomShape], room: SceneRoom?) -> (shapes: [SceneRoomShape]?, error: String?) {
        guard list.count <= maxCount else { return (nil, "Obszary sali: najwyżej \(maxCount).") }
        var out: [SceneRoomShape] = []
        var ids = Set<String>()
        for (index, shape) in list.enumerated() {
            let result = shape.checked(index)
            guard var valid = result.shape else { return (nil, result.error) }
            if ids.contains(valid.id) { valid.id = "k\(index + 1)" }
            while ids.contains(valid.id) { valid.id += "x" }
            ids.insert(valid.id)
            out.append(valid)
        }
        if let room, !out.isEmpty {
            guard let b = SceneRoomRegion.bounds(room.region(out).walls) else { return (nil, "Obszary sali: odejmowane obszary wycinają całą salę.") }
            guard b.width <= 300, b.height <= 300 else { return (nil, "Sala z obszarami: najwyżej 300 × 300 m.") }
        }
        return (out, nil)
    }
}

/// Sala z obszarami (jak `composeVenueRegion` w CRM): ((sale bazowe ∪ dodane) ∩ części wspólne) − odejmowane. Krawędzie
/// wszystkich obrysów dzielą się w punktach przecięć; kawałek jest ścianą, gdy po jednej stronie jest sala, a po drugiej nie.
/// Ściany — odcinki z salą po lewej stronie (`shapeWalls` — tylko z krawędzi obszarów, do ścian z rzutu obiektu),
/// pierścienie — zewnętrzne przeciwnie do wskazówek zegara, otwory zgodnie z nimi.
enum SceneRoomRegion {
    struct Result {
        var walls: [Double]
        var shapeWalls: [Double]
        var rings: [[CGPoint]]
    }

    /// Siatka 0,1 mm i odległość punktów próbnych od krawędzi (1 µm) — jak w CRM.
    private static let grid = 1e4
    private static let sideEps = 1e-6

    /// Jak `Math.round` w CRM (połówki w górę), żeby punkty wypadały w tych samych oczkach siatki.
    private static func snap(_ v: Double) -> Double { (v * grid + 0.5).rounded(.down) / grid }

    static func area(_ ring: [CGPoint]) -> Double {
        var sum = 0.0
        for i in ring.indices {
            let a = ring[i], b = ring[(i + 1) % ring.count]
            sum += Double(a.x * b.y - b.x * a.y)
        }
        return sum / 2
    }

    static func inside(_ ring: [CGPoint], _ x: Double, _ y: Double) -> Bool {
        var result = false
        var j = ring.count - 1
        for i in ring.indices {
            let xi = Double(ring[i].x), yi = Double(ring[i].y)
            let xj = Double(ring[j].x), yj = Double(ring[j].y)
            if (yi > y) != (yj > y) {
                let cross = (xj - xi) * (y - yi) / (yj - yi) + xi
                if x < cross { result.toggle() }
            }
            j = i
        }
        return result
    }

    /// Zakres odcinków (płaska lista x1, y1, x2, y2).
    static func bounds(_ flat: [Double]) -> CGRect? {
        guard flat.count >= 4 else { return nil }
        var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
        var i = 0
        while i + 1 < flat.count {
            x0 = min(x0, flat[i]); x1 = max(x1, flat[i])
            y0 = min(y0, flat[i + 1]); y1 = max(y1, flat[i + 1])
            i += 2
        }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    private struct Edge {
        let ax: Double, ay: Double, bx: Double, by: Double
        let poly: Int
    }

    static func compose(base: [CGPoint], shapes: [SceneRoomShape]) -> Result { compose(bases: [base], shapes: shapes) }

    static func compose(bases: [[CGPoint]], shapes all: [SceneRoomShape]) -> Result {
        let usable = bases.filter { $0.count >= 3 }
        // Strefy podłogi (u411) nie zmieniają sali ani ścian.
        let shapes = all.filter { $0.op != .floor }
        if shapes.isEmpty {
            var walls: [Double] = []
            for base in usable {
                for i in base.indices {
                    let a = base[i], b = base[(i + 1) % base.count]
                    walls += [Double(a.x), Double(a.y), Double(b.x), Double(b.y)]
                }
            }
            return Result(walls: walls, shapeWalls: [], rings: usable.map { area($0) >= 0 ? $0 : $0.reversed() })
        }
        var polys: [(ring: [CGPoint], op: SceneRoomShape.Op)] = usable.map { (ring: $0, op: SceneRoomShape.Op.add) }
        for shape in shapes { polys.append((ring: shape.ring, op: shape.op)) }
        // Obszary po kolei, jak warstwy (od u398, jak `composeVenueRegion` w CRM): sale bazowe, potem dodany ∪, odjęty −,
        // część wspólna ∩ — każdy na salę z poprzednich.
        let layers = Array(polys.dropFirst(usable.count))
        func inRegion(_ x: Double, _ y: Double) -> Bool {
            var hit = usable.contains { inside($0, x, y) }
            for layer in layers {
                let within = inside(layer.ring, x, y)
                switch layer.op {
                case .add: hit = hit || within
                case .cut: hit = hit && !within
                case .intersect: hit = hit && within
                case .floor: break
                }
            }
            return hit
        }
        let baseCount = usable.count
        var edges: [Edge] = []
        for (index, p) in polys.enumerated() {
            for i in p.ring.indices {
                let a = p.ring[i], b = p.ring[(i + 1) % p.ring.count]
                edges.append(Edge(ax: Double(a.x), ay: Double(a.y), bx: Double(b.x), by: Double(b.y), poly: index))
            }
        }
        var segments: [Segment] = []
        for e in edges {
            let rx = e.bx - e.ax, ry = e.by - e.ay
            let len2 = rx * rx + ry * ry
            guard len2 >= 1e-12 else { continue }
            let len = len2.squareRoot()
            let minX = min(e.ax, e.bx) - 1e-6, maxX = max(e.ax, e.bx) + 1e-6
            let minY = min(e.ay, e.by) - 1e-6, maxY = max(e.ay, e.by) + 1e-6
            var ts: [Double] = [0, 1]
            for f in edges where f.poly != e.poly {
                let outsideX = max(f.ax, f.bx) < minX || min(f.ax, f.bx) > maxX
                let outsideY = max(f.ay, f.by) < minY || min(f.ay, f.by) > maxY
                if outsideX || outsideY { continue }
                let sx = f.bx - f.ax, sy = f.by - f.ay
                let slen = (sx * sx + sy * sy).squareRoot()
                if slen < 1e-9 { continue }
                let qx = f.ax - e.ax, qy = f.ay - e.ay
                let denom = rx * sy - ry * sx
                if abs(denom) > 1e-10 * len * slen {
                    let t = (qx * sy - qy * sx) / denom
                    let u = (qx * ry - qy * rx) / denom
                    if t > -1e-9, t < 1 + 1e-9, u > -1e-9, u < 1 + 1e-9 { ts.append(min(1, max(0, t))) }
                } else if abs(qx * ry - qy * rx) / len < 1e-7 {
                    // Współliniowe: końce drugiego odcinka dzielą ten odcinek.
                    for (px, py) in [(f.ax, f.ay), (f.bx, f.by)] {
                        let t = ((px - e.ax) * rx + (py - e.ay) * ry) / len2
                        if t > 0, t < 1 { ts.append(t) }
                    }
                }
            }
            ts.sort()
            let nx = -ry / len * sideEps, ny = rx / len * sideEps
            var t0 = 0.0
            var px0 = snap(e.ax), py0 = snap(e.ay)
            for k in 1..<ts.count {
                let t1 = ts[k]
                let px1 = snap(e.ax + rx * t1), py1 = snap(e.ay + ry * t1)
                if px1 == px0 && py1 == py0 { continue }
                let mx = e.ax + rx * (t0 + t1) / 2, my = e.ay + ry * (t0 + t1) / 2
                let left = inRegion(mx + nx, my + ny)
                let right = inRegion(mx - nx, my - ny)
                if left != right {
                    segments.append(Segment(points: left ? [px0, py0, px1, py1] : [px1, py1, px0, py0], shape: e.poly >= baseCount))
                }
                t0 = t1; px0 = px1; py0 = py1
            }
        }
        let merged = mergeNear(segments)
        let walls = merged.map { $0.points }
        let shapeWalls = merged.filter { $0.shape }.flatMap { $0.points }
        return Result(walls: walls.flatMap { $0 }, shapeWalls: shapeWalls, rings: chain(walls))
    }

    /// Odcinek granicy; `shape` — z krawędzi obszaru (nie sali bazowej).
    private struct Segment {
        let points: [Double]
        let shape: Bool
    }

    private struct Cell: Hashable { let x: Int, y: Int }
    private struct Key: Hashable { let x: Double, y: Double }
    private struct SegmentKey: Hashable { let ax: Double, ay: Double, bx: Double, by: Double }

    /// Końce odcinków bliższe niż 0,2 mm — jeden punkt; odcinki zerowe i powtórzone — bez powtórzeń.
    private static func mergeNear(_ segments: [Segment]) -> [Segment] {
        var cells: [Cell: Key] = [:]
        func point(_ x: Double, _ y: Double) -> Key {
            let ix = Int((x * grid).rounded()), iy = Int((y * grid).rounded())
            for dx in -2...2 {
                for dy in -2...2 {
                    if let found = cells[Cell(x: ix + dx, y: iy + dy)] { return found }
                }
            }
            let key = Key(x: x, y: y)
            cells[Cell(x: ix, y: iy)] = key
            return key
        }
        var seen = Set<SegmentKey>()
        var out: [Segment] = []
        for s in segments {
            let a = point(s.points[0], s.points[1]), b = point(s.points[2], s.points[3])
            if a == b { continue }
            let key = SegmentKey(ax: a.x, ay: a.y, bx: b.x, by: b.y)
            if seen.contains(key) { continue }
            seen.insert(key)
            out.append(Segment(points: [a.x, a.y, b.x, b.y], shape: s.shape))
        }
        return out
    }

    /// Odcinki w pierścienie: w punkcie z kilkoma wyjściami — najostrzejszy skręt w lewo.
    private static func chain(_ segments: [[Double]]) -> [[CGPoint]] {
        var outgoing: [Key: [Int]] = [:]
        for (i, s) in segments.enumerated() { outgoing[Key(x: s[0], y: s[1]), default: []].append(i) }
        var used = [Bool](repeating: false, count: segments.count)
        var rings: [[CGPoint]] = []
        for first in segments.indices {
            guard !used[first] else { continue }
            used[first] = true
            let start = Key(x: segments[first][0], y: segments[first][1])
            var ring = [CGPoint(x: segments[first][0], y: segments[first][1])]
            var current = segments[first]
            var closed = false
            var steps = 0
            while steps <= segments.count {
                steps += 1
                let end = Key(x: current[2], y: current[3])
                if end == start { closed = true; break }
                let options = (outgoing[end] ?? []).filter { !used[$0] }
                guard var best = options.first else { break }
                let inX = current[2] - current[0], inY = current[3] - current[1]
                var bestTurn = -Double.infinity
                for j in options {
                    let s = segments[j]
                    let outX = s[2] - s[0], outY = s[3] - s[1]
                    var turn = atan2(inX * outY - inY * outX, inX * outX + inY * outY)
                    if abs(turn) >= Double.pi - 1e-12 { turn = -Double.pi }
                    if turn > bestTurn { bestTurn = turn; best = j }
                }
                used[best] = true
                ring.append(CGPoint(x: segments[best][0], y: segments[best][1]))
                current = segments[best]
            }
            if closed && ring.count >= 3 { rings.append(ring) }
        }
        return rings
    }
}

/// Sala bez rzutu obiektu (jak `SceneRoom` w CRM): prostokąt długość (X) × szerokość (Y) ze środkiem w 0,0 albo własny
/// kształt — `outline` (narożniki w układzie rzutu) i `arcs` (strzałka łuku każdej ściany od narożnika i do i+1, dodatnia
/// na zewnątrz sali). Przy kształcie długość i szerokość to wymiary obrysu. Obszary (dodane, odjęte, części wspólne) —
/// `VisualizationSceneDoc.shapes` (`SceneRoomRegion`): sala bazowa zostaje.
struct SceneRoom: Codable, Equatable {
    var length: Double
    var width: Double
    var height: Double
    /// Sale z karty lokalizacji, z których wzięto wymiary (puste — wymiary szacunkowe).
    var rooms: [String]
    var outline: [[Double]]?
    var arcs: [Double]?

    init(length: Double, width: Double, height: Double, rooms: [String] = [], outline: [[Double]]? = nil, arcs: [Double]? = nil) {
        self.length = length; self.width = width; self.height = height; self.rooms = rooms; self.outline = outline; self.arcs = arcs
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        length = try c.decode(Double.self, forKey: .length)
        width = try c.decode(Double.self, forKey: .width)
        height = try c.decode(Double.self, forKey: .height)
        rooms = (try? c.decodeIfPresent([String].self, forKey: .rooms)) ?? []
        outline = try? c.decodeIfPresent([[Double]].self, forKey: .outline)
        arcs = try? c.decodeIfPresent([Double].self, forKey: .arcs)
    }

    /// Sala, gdy nic nie wiadomo (do poprawienia w edytorze).
    static let standard = SceneRoom(length: 20, width: 12, height: 4)
    /// Wysokość sali, gdy rzut ani sala jej nie podają (jak `build.py` w cad-service).
    static let defaultCeiling = 4.0
    static let maxVertices = 200
    /// Zakresy wymiarów jak `ROOM_LIMITS` w CRM.
    static let limits: [(key: WritableKeyPath<SceneRoom, Double>, label: String, min: Double, max: Double)] = [
        (\.length, "Długość", 2, 300), (\.width, "Szerokość", 2, 300), (\.height, "Wysokość", 2, 40),
    ]
    var hasShape: Bool { (outline?.count ?? 0) >= 3 }

    /// Narożniki i łuki do edycji kształtu (prostokąt z wymiarów, gdy kształtu jeszcze nie ma).
    var editable: (outline: [CGPoint], arcs: [Double]) {
        if let outline, outline.count >= 3 {
            let pts = outline.map { CGPoint(x: $0.first ?? 0, y: $0.count > 1 ? $0[1] : 0) }
            return (pts, pts.indices.map { i in (arcs?.count ?? 0) > i ? arcs![i] : 0 })
        }
        let x = length / 2, y = width / 2
        return ([CGPoint(x: -x, y: -y), CGPoint(x: x, y: -y), CGPoint(x: x, y: y), CGPoint(x: -x, y: y)], [0, 0, 0, 0])
    }

    /// Ten sam kształt z nowymi narożnikami i łukami.
    func with(outline points: [CGPoint], arcs values: [Double]) -> SceneRoom {
        var next = self
        next.outline = points.map { [Double($0.x), Double($0.y)] }
        next.arcs = values.contains { $0 != 0 } ? values : nil
        return next
    }

    private static func ccw(_ pts: [CGPoint]) -> Bool {
        var area = 0.0
        for i in pts.indices { let a = pts[i], b = pts[(i + 1) % pts.count]; area += Double(a.x * b.y - b.x * a.y) }
        return area > 0
    }

    /// Normalna ściany a→b na zewnątrz sali.
    private static func outward(_ a: CGPoint, _ b: CGPoint, ccw: Bool) -> CGPoint {
        let chord = max(1e-9, hypot(b.x - a.x, b.y - a.y))
        return ccw ? CGPoint(x: (b.y - a.y) / chord, y: (a.x - b.x) / chord) : CGPoint(x: (a.y - b.y) / chord, y: (b.x - a.x) / chord)
    }

    /// Środek ściany i (na łuku — jego szczyt), jak `roomEdgeMidpoint` w CRM.
    func edgeMidpoint(_ i: Int) -> CGPoint {
        let (pts, values) = editable
        let a = pts[i], b = pts[(i + 1) % pts.count]
        let mid = CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
        guard values[i] != 0 else { return mid }
        let n = Self.outward(a, b, ccw: Self.ccw(pts))
        let sagitta = CGFloat(values[i])
        return CGPoint(x: mid.x + n.x * sagitta, y: mid.y + n.y * sagitta)
    }

    /// Obrys sali jako wielokąt (łuki rozpisane na odcinki co ok. 0,4 m), jak `roomPolygon` w CRM.
    var polygon: [CGPoint] {
        let (pts, values) = editable
        guard hasShape else { return pts }
        let ccw = Self.ccw(pts)
        var out: [CGPoint] = []
        for i in pts.indices {
            let a = pts[i], b = pts[(i + 1) % pts.count]
            out.append(a)
            let sagitta = values[i]
            let chord = Double(hypot(b.x - a.x, b.y - a.y))
            guard sagitta != 0, chord > 1e-6 else { continue }
            let n = Self.outward(a, b, ccw: ccw)
            let h = abs(sagitta), sign: Double = sagitta > 0 ? 1 : -1, d = chord / 2
            let r = (d * d + h * h) / (2 * h)
            let mx = Double(a.x + b.x) / 2, my = Double(a.y + b.y) / 2
            let cx = mx + Double(n.x) * sign * (h - r), cy = my + Double(n.y) * sign * (h - r)
            let start = atan2(Double(a.y) - cy, Double(a.x) - cx)
            let span = 2 * asin(min(1, d / r))
            let apexX = mx + Double(n.x) * sign * h, apexY = my + Double(n.y) * sign * h
            let turn = (Double(a.x) - cx) * (apexY - cy) - (Double(a.y) - cy) * (apexX - cx)
            let dir: Double = turn < 0 ? -1 : 1
            let steps = max(4, min(48, Int((span * r / 0.4).rounded(.up))))
            for k in 1..<steps {
                let angle = start + dir * span * Double(k) / Double(steps)
                out.append(CGPoint(x: cx + r * cos(angle), y: cy + r * sin(angle)))
            }
        }
        return out
    }

    /// Zakres sali bazowej (bez kształtów).
    var baseBounds: CGRect {
        let pts = polygon
        let xs = pts.map(\.x), ys = pts.map(\.y)
        guard let x0 = xs.min(), let x1 = xs.max(), let y0 = ys.min(), let y1 = ys.max() else { return .zero }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    /// Sala z obszarami: ściany i pierścienie granicy (jak `roomRegion` w CRM).
    func region(_ shapes: [SceneRoomShape]) -> SceneRoomRegion.Result { SceneRoomRegion.compose(base: polygon, shapes: shapes) }

    /// Zakres sali bez obszarów (jak `baseBounds`).
    var bounds: CGRect { baseBounds }

    /// Zakres sali z obszarami.
    func bounds(_ shapes: [SceneRoomShape]) -> CGRect {
        guard !shapes.isEmpty else { return baseBounds }
        return SceneRoomRegion.bounds(region(shapes).walls) ?? baseBounds
    }

    /// Ściany sali bazowej jako odcinki (płaska lista x1, y1, x2, y2).
    var wallSegments: [Double] { region([]).walls }

    /// Wymiary w zakresach (zaokrąglone do cm), kształt: 3–200 narożników, łuki najwyżej pół ściany, długość i szerokość
    /// z obrysu — jak `checkSceneRoom` w CRM; `nil` — poza zakresem, z komunikatem.
    func checked() -> (room: SceneRoom?, error: String?) {
        var out = self
        for limit in Self.limits {
            let v = self[keyPath: limit.key]
            guard v.isFinite, v >= limit.min, v <= limit.max else { return (nil, "\(limit.label) sali od \(Int(limit.min)) do \(Int(limit.max)) m.") }
            out[keyPath: limit.key] = (v * 100).rounded() / 100
        }
        if let outline {
            guard outline.count >= 3, outline.count <= Self.maxVertices else { return (nil, "Kształt sali: od 3 do \(Self.maxVertices) narożników.") }
            guard outline.allSatisfy({ $0.count > 1 && $0[0].isFinite && $0[1].isFinite && abs($0[0]) <= 1000 && abs($0[1]) <= 1000 }) else {
                return (nil, "Kształt sali: narożnik poza zakresem.")
            }
            let pts = outline.map { CGPoint(x: (($0.first ?? 0) * 1000).rounded() / 1000, y: (($0.count > 1 ? $0[1] : 0) * 1000).rounded() / 1000) }
            let values = pts.indices.map { i -> Double in
                let a = pts[i], b = pts[(i + 1) % pts.count]
                let limit = Double(hypot(b.x - a.x, b.y - a.y)) / 2
                let v = (arcs?.count ?? 0) > i ? arcs![i] : 0
                return ((max(-limit, min(limit, v.isFinite ? v : 0))) * 1000).rounded() / 1000
            }
            out = out.with(outline: pts, arcs: values)
            let b = out.baseBounds
            guard b.width >= 2, b.height >= 2, b.width <= 300, b.height <= 300 else { return (nil, "Kształt sali: wymiary obrysu od 2 do 300 m.") }
            out.length = (Double(b.width) * 100).rounded() / 100
            out.width = (Double(b.height) * 100).rounded() / 100
        }
        return (out, nil)
    }
}

/// Oś symetrii sceny: punkt i kierunek (jak kierunek sceny — od sceny do widowni).
struct SceneAxis: Codable, Equatable {
    var x: Double
    var y: Double
    var rotation: Double
}

/// Linia odniesienia (u398, jak `SceneReference` w CRM): ściana, od której liczą się odległości elementów (np. ściana przy ekranie).
/// Kierunek 1 → 2 taki, że sala jest po lewej stronie (odległości dodatnie).
struct SceneReference: Codable, Equatable {
    var x1: Double
    var y1: Double
    var x2: Double
    var y2: Double
}

extension SceneReference {
    /// Ta sama linia (środek i kierunek) o długości `length`.
    func scaled(to length: Double) -> SceneReference {
        let mx = (x1 + x2) / 2, my = (y1 + y2) / 2
        let len = max(1e-9, hypot(x2 - x1, y2 - y1)), k = length / 2 / len
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        return SceneReference(x1: r3(mx - (x2 - x1) * k), y1: r3(my - (y2 - y1) * k), x2: r3(mx + (x2 - x1) * k), y2: r3(my + (y2 - y1) * k))
    }
}

/// Odległości od linii odniesienia (jak `referenceCoords`, `itemReferenceDistance`, `referenceFromWalls` w `visualizationScene.ts`).
enum SceneReferenceLine {
    /// Punkt w układzie linii: w poprzek (dodatnie — po stronie sali) i wzdłuż od punktu 1.
    static func coords(_ ref: SceneReference, _ x: Double, _ y: Double) -> (across: Double, along: Double) {
        let dx = ref.x2 - ref.x1, dy = ref.y2 - ref.y1
        let len = hypot(dx, dy) > 0 ? hypot(dx, dy) : 1
        let ux = dx / len, uy = dy / len
        return ((x - ref.x1) * -uy + (y - ref.y1) * ux, (x - ref.x1) * ux + (y - ref.y1) * uy)
    }

    /// Normalna linii (jednostkowa, w stronę sali).
    static func normal(_ ref: SceneReference) -> (x: Double, y: Double) {
        let len = hypot(ref.x2 - ref.x1, ref.y2 - ref.y1) > 0 ? hypot(ref.x2 - ref.x1, ref.y2 - ref.y1) : 1
        return (-(ref.y2 - ref.y1) / len, (ref.x2 - ref.x1) / len)
    }

    /// Długość linii [m].
    static func length(_ ref: SceneReference) -> Double { hypot(ref.x2 - ref.x1, ref.y2 - ref.y1) }

    /// Odległość elementu: `nearest` — najbliższy punkt obrysu na rzucie (np. przód rzędu krzeseł), `center` — środek, `along` —
    /// środek wzdłuż linii, `point` — najbliższy punkt obrysu (wymiar na widoku). Ze znakiem (ujemne — po drugiej stronie linii).
    static func distance(_ item: SceneItem, _ entry: SceneCatalogEntry?, _ ref: SceneReference)
        -> (nearest: Double, center: Double, along: Double, point: CGPoint) {
        let center = coords(ref, item.x, item.y)
        var nearest = center.across
        var point = CGPoint(x: item.x, y: item.y)
        switch SceneGeometry.shape(item, entry) {
        case .circle(let c, let radius, _):
            let at = coords(ref, Double(c.x), Double(c.y))
            let n = normal(ref)
            let toward: Double = at.across >= 0 ? -1 : 1
            nearest = at.across + toward * radius
            point = CGPoint(x: Double(c.x) + n.x * toward * radius, y: Double(c.y) + n.y * toward * radius)
        case .polygon(let points):
            // Najbliższy wierzchołek obrysu (obrys po drugiej stronie linii: najdalej wysunięty).
            var best = Double.infinity
            for p in points {
                let a = coords(ref, Double(p.x), Double(p.y)).across
                let key = center.across >= 0 ? a : -a
                if key < best { best = key; nearest = a; point = p }
            }
        }
        return (nearest, center.across, center.along, point)
    }

    /// Linia ze ściany najbliższej punktowi (płaska lista odcinków x1, y1, x2, y2) — do `reach` m; `inside` po stronie dodatniej.
    static func fromWalls(_ walls: [Double], x: Double, y: Double, inside: CGPoint, reach: Double = 1) -> SceneReference? {
        var best: SceneReference?
        var bestDistance = reach
        var k = 0
        while k + 3 < walls.count {
            let ax = walls[k], ay = walls[k + 1], bx = walls[k + 2], by = walls[k + 3]
            k += 4
            let dx = bx - ax, dy = by - ay
            let len2 = dx * dx + dy * dy
            guard len2 >= 0.0025 else { continue }
            let t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
            let d = hypot(ax + dx * t - x, ay + dy * t - y)
            if d < bestDistance { bestDistance = d; best = SceneReference(x1: ax, y1: ay, x2: bx, y2: by) }
        }
        guard let line = best else { return nil }
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        let flip = coords(line, Double(inside.x), Double(inside.y)).across < 0
        return flip ? SceneReference(x1: r3(line.x2), y1: r3(line.y2), x2: r3(line.x1), y2: r3(line.y1))
            : SceneReference(x1: r3(line.x1), y1: r3(line.y1), x2: r3(line.x2), y2: r3(line.y2))
    }

    // Zmiany linii na widoku i w panelu (u541, jak `referenceShifted` / `referenceWithEnd` / `referenceRotated` w CRM).

    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    /// Kierunek linii od punktu 1 do 2 [°] (0 — wzdłuż +x rzutu).
    static func angle(_ ref: SceneReference) -> Double { atan2(ref.y2 - ref.y1, ref.x2 - ref.x1) * 180 / .pi }

    /// Przesunięta równolegle o `d` m (dodatnie — w stronę sali).
    static func shifted(_ ref: SceneReference, by d: Double) -> SceneReference {
        let n = normal(ref)
        return SceneReference(x1: r3(ref.x1 + n.x * d), y1: r3(ref.y1 + n.y * d), x2: r3(ref.x2 + n.x * d), y2: r3(ref.y2 + n.y * d))
    }

    /// Z końcem `end` (1 albo 2) w (x, y); `snap` — kierunek co tyle stopni (np. 15 przy ⇧). Najkrótsza 0,2 m — krótszej nie zmienia.
    static func withEnd(_ ref: SceneReference, _ end: Int, x: Double, y: Double, snap: Double? = nil) -> SceneReference {
        let (fx, fy) = end == 1 ? (ref.x2, ref.y2) : (ref.x1, ref.y1)
        var px = x, py = y
        if let snap, snap > 0 {
            let len = hypot(px - fx, py - fy)
            let a = (atan2(py - fy, px - fx) * 180 / .pi / snap).rounded() * snap * .pi / 180
            px = fx + cos(a) * len
            py = fy + sin(a) * len
        }
        guard hypot(px - fx, py - fy) >= 0.2 else { return ref }
        return end == 1 ? SceneReference(x1: r3(px), y1: r3(py), x2: ref.x2, y2: ref.y2)
            : SceneReference(x1: ref.x1, y1: ref.y1, x2: r3(px), y2: r3(py))
    }

    /// Obrócona wokół środka do kierunku `degrees` (długość bez zmian).
    static func rotated(_ ref: SceneReference, to degrees: Double) -> SceneReference {
        let mx = (ref.x1 + ref.x2) / 2, my = (ref.y1 + ref.y2) / 2, half = length(ref) / 2
        let a = degrees * .pi / 180
        return SceneReference(x1: r3(mx - cos(a) * half), y1: r3(my - sin(a) * half), x2: r3(mx + cos(a) * half), y2: r3(my + sin(a) * half))
    }

    /// Strona sali na drugą stronę (końce zamienione).
    static func flipped(_ ref: SceneReference) -> SceneReference { SceneReference(x1: ref.x2, y1: ref.y2, x2: ref.x1, y2: ref.y1) }

    /// Nowa linia przez punkt, gdy w pobliżu nie ma ściany: równoległa do frontu sceny (prostopadła do osi symetrii), 4 m, sala
    /// (dodatnia strona) — w kierunku widowni.
    static func through(_ x: Double, _ y: Double, axisRotation: Double, length: Double = 4) -> SceneReference {
        rotated(SceneReference(x1: x - 0.5, y1: y, x2: x + 0.5, y2: y), to: axisRotation - 90).scaled(to: length)
    }

    /// Punkt rzutu w odległości [m] od odcinka linii (od punktu 1 do 2) i parametr wzdłuż (0 — punkt 1, 1 — punkt 2).
    static func segmentDistance(_ ref: SceneReference, _ x: Double, _ y: Double) -> (distance: Double, t: Double) {
        let dx = ref.x2 - ref.x1, dy = ref.y2 - ref.y1
        let len2 = max(1e-9, dx * dx + dy * dy)
        let t = ((x - ref.x1) * dx + (y - ref.y1) * dy) / len2
        let c = max(0, min(1, t))
        return (hypot(ref.x1 + dx * c - x, ref.y1 + dy * c - y), t)
    }

    /// Linia przedłużona do zakresu sali (z zapasem): odcinek symetryczny wokół rzutu środka zakresu na linię.
    static func segment(_ ref: SceneReference, bounds: CGRect) -> (CGPoint, CGPoint)? {
        let dx = ref.x2 - ref.x1, dy = ref.y2 - ref.y1
        let len = hypot(dx, dy)
        guard len > 1e-6 else { return nil }
        let reach = hypot(Double(bounds.width), Double(bounds.height)) + 2
        let t = ((Double(bounds.midX) - ref.x1) * dx + (Double(bounds.midY) - ref.y1) * dy) / (len * len)
        let mx = ref.x1 + dx * t, my = ref.y1 + dy * t
        let ux = dx / len * reach, uy = dy / len * reach
        return (CGPoint(x: mx - ux, y: my - uy), CGPoint(x: mx + ux, y: my + uy))
    }
}

/// Scena (u399, jak `stageDecks` / `stageCover` w `visualizationScene.ts` i `stage_cover_mesh` w wizualizatorze): podesty jak
/// w magazynie (np. 1 × 2 m; `deck_turn` — dłuższym bokiem w poprzek), obicie (`cover`; dawniej `skirt` — wysłona tak / nie):
/// wysłona w fałdach na bokach, koc i HIPS — jednolity panel boku bez łączeń podestów (u401); strony (`cover_sides`) i kolor
/// (`cover_color`); wierzch sceny osobno (`top_cover`: podesty, koc albo HIPS; `top_color`, u401).
enum SceneStage {
    /// Schody przy scenie (u449, jak `STAGE_STAIRS_SIDES` w CRM): strona sceny patrząc od widowni (przód — w stronę widowni).
    enum StairsSide: String, CaseIterable, Identifiable {
        case front, left, right, back
        var id: String { rawValue }
        var label: String {
            switch self {
            case .front: return "Z przodu"
            case .left: return "Z lewej"
            case .right: return "Z prawej"
            case .back: return "Z tyłu"
            }
        }
    }
    /// Stopnie nowych schodów (jak `SceneGeometry.newItem`).
    static let stairsSteps = 2.0
    /// Tolerancja dopasowania schodów do wysokości sceny [m].
    private static let stairsFit = 0.02

    /// Wysokość sceny [m] (parametr `height`, domyślnie 40 cm).
    static func height(_ stage: SceneItem) -> Double { stage.number("height", 0.4) }

    /// Schody z magazynu do sceny o wysokości `height` (u449, jak `stageStairsEntry` w CRM): wierzch równo ze sceną albo jeden stopień
    /// niżej (scena jest ostatnim stopniem) — np. 20 / 40 cm (Alustage SM-04) do sceny 40 albo 60 cm. Najpierw równe ze sceną; bez
    /// pasujących — najwyższe, z `fits: false`; `nil` — w katalogu nie ma schodów.
    static func stairsEntry(_ catalog: [SceneCatalogItem], height: Double) -> (entry: SceneCatalogItem, fits: Bool)? {
        let stairs = catalog.filter { $0.sceneKind == .stairs && $0.catalog.size != nil }
        guard !stairs.isEmpty else { return nil }
        func gap(_ c: SceneCatalogItem) -> Double { height - (c.catalog.size?.h ?? 0) }
        func fits(_ c: SceneCatalogItem) -> Bool {
            abs(gap(c)) <= stairsFit || abs(gap(c) - (c.catalog.size?.h ?? 0) / stairsSteps) <= stairsFit
        }
        let pick = stairs.first(where: { abs(gap($0)) <= stairsFit }) ?? stairs.first(where: fits)
            ?? stairs.max(by: { ($0.catalog.size?.h ?? 0) < ($1.catalog.size?.h ?? 0) })!
        return (pick, fits(pick))
    }

    /// Miejsce schodów przy boku sceny (u449, jak `stageStairsAt` w CRM): na środku boku, najwyższym stopniem do sceny. Scena: przód
    /// w kierunku elementu (x = 0), głębokość w tył; lewo od widowni — prawa strona sceny w jej układzie (−y).
    static func stairsAt(_ stage: SceneItem, side: StairsSide, depth stairs: Double) -> (point: CGPoint, rotation: Double) {
        let depth = stage.number("depth", 4)
        let width = stage.number("width", 6)
        let local: (x: Double, y: Double, turn: Double)
        switch side {
        case .front: local = (stairs / 2, 0, 0)
        case .back: local = (-depth - stairs / 2, 0, 180)
        case .left: local = (-depth / 2, -width / 2 - stairs / 2, -90)
        case .right: local = (-depth / 2, width / 2 + stairs / 2, 90)
        }
        let t = stage.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        let point = CGPoint(x: r3(stage.x + local.x * c - local.y * s), y: r3(stage.y + local.x * s + local.y * c))
        return (point, SceneGeometry.normalize(stage.rotation + local.turn))
    }

    /// Dodaje schody z karty przy boku sceny (u449, jak `addStageStairs` w CRM), w grupach sceny — przesuwają się razem z nią; scena bez
    /// grupy dostaje nową (`created` — nazwij ją jak przy łączeniu).
    static func addStairs(_ items: [SceneItem], stageId: String, side: StairsSide, entry: SceneCatalogItem,
                          groupId: String) -> (items: [SceneItem], created: Bool) {
        guard let stage = items.first(where: { $0.id == stageId && $0.kind == .stage }), let size = entry.catalog.size else {
            return (items, false)
        }
        let created = (stage.groups ?? []).isEmpty
        let groups = created ? [groupId] : stage.groups ?? []
        var next = items
        if created, let index = next.firstIndex(where: { $0.id == stage.id }) { next[index].groups = groups }
        let at = stairsAt(stage, side: side, depth: size.d)
        var stairs = SceneGeometry.newItem(.stairs, at: at.point, rotation: at.rotation, entry: entry, stageHeight: 0)
        stairs.z = stage.z
        stairs.groups = groups
        next.append(stairs)
        return (next, created)
    }

    /// Scena, przy której stoją schody (u458, jak `stairsStage` w CRM): ze wspólnej grupy albo ta, której bok dotyka tylna krawędź
    /// schodów (do 15 cm); kilka — najbliższa. `nil` — schody wolnostojące.
    static func stairsStage(_ item: SceneItem, _ items: [SceneItem], _ entry: SceneCatalogEntry?) -> SceneItem? {
        guard item.kind == .stairs else { return nil }
        let size = entry?.size ?? SceneGeometry.defaultSize
        let t = item.rotation * .pi / 180
        let bx = item.x - size.d / 2 * cos(t), by = item.y - size.d / 2 * sin(t)
        let groups = Set(item.groups ?? [])
        var best: SceneItem?
        var bestScore = Double.infinity
        for stage in items where stage.kind == .stage {
            let r = stage.rotation * .pi / 180
            let dx = bx - stage.x, dy = by - stage.y
            let lx = dx * cos(r) + dy * sin(r), ly = -dx * sin(r) + dy * cos(r)
            let depth = stage.number("depth", 4), half = stage.number("width", 6) / 2
            let outside = (Swift.max(-depth - lx, 0, lx) * Swift.max(-depth - lx, 0, lx)
                           + Swift.max(abs(ly) - half, 0) * Swift.max(abs(ly) - half, 0)).squareRoot()
            let gap = outside > 0 ? outside : Swift.min(-lx, lx + depth, half - abs(ly))
            let shared = (stage.groups ?? []).contains { groups.contains($0) }
            if !shared && gap > 0.15 { continue }
            let score = (shared ? 0 : 1000) + gap
            if score < bestScore {
                bestScore = score
                best = stage
            }
        }
        return best
    }

    /// Obicie schodów (u458, jak `stairsCoverOf` w CRM): boki i wierzch jak scena, przy której stoją; `nil` — bez sceny albo scena bez
    /// obicia.
    static func stairsCover(_ item: SceneItem, _ items: [SceneItem], _ entry: SceneCatalogEntry?) -> SceneStructures.StairsCover? {
        guard let stage = stairsStage(item, items, entry) else { return nil }
        let kind = cover(stage.params), topKind = top(stage.params)
        if kind == .bare && topKind == .bare { return nil }
        return SceneStructures.StairsCover(cover: kind.rawValue, color: color(stage.params), top: topKind.rawValue,
                                           topColor: topCoverColor(stage.params))
    }

    enum Cover: String, CaseIterable, Identifiable {
        /// `bare` — bez obicia (w scenie „none”; nazwa bez kolizji z `Optional.none`).
        case skirt, molton, hips, bare = "none"
        var id: String { rawValue }
        var label: String {
            switch self {
            case .skirt: return "Wysłona (tkanina w fałdach)"
            case .molton: return "Koc (gładki materiał)"
            case .hips: return "HIPS (płyty)"
            case .bare: return "Bez obicia (widać nogi)"
            }
        }
        var color: String {
            switch self {
            case .skirt: return "#141416"
            case .molton, .bare: return "#1d1d20"
            case .hips: return "#f2f2f0"
            }
        }
    }
    /// Pokrycie wierzchu sceny (`top_cover`, u401): podesty bez pokrycia albo koc / HIPS na całym wierzchu.
    enum Top: String, CaseIterable, Identifiable {
        /// `bare` — podesty (w scenie „none”).
        case bare = "none", molton, hips
        var id: String { rawValue }
        var label: String {
            switch self {
            case .bare: return "Podesty (sklejka)"
            case .molton: return "Koc"
            case .hips: return "HIPS"
            }
        }
        var color: String {
            switch self {
            case .bare: return "#3b2f27"
            case .molton: return "#1d1d20"
            case .hips: return "#f2f2f0"
            }
        }
    }
    enum Sides: String, CaseIterable, Identifiable {
        case three, front, all
        var id: String { rawValue }
        var label: String {
            switch self {
            case .three: return "Przód i boki"
            case .front: return "Tylko przód"
            case .all: return "Dookoła"
            }
        }
    }
    struct Deck { let lx: Double, ly: Double, along: Double, across: Double }
    struct Layout {
        let across: Double, along: Double, thickness: Double, width: Double, depth: Double
        let cols: Int, rows: Int, fits: Bool
        let decks: [Deck]
    }
    struct Panel { let lx: Double, ly: Double, lz: Double, sx: Double, sy: Double, sz: Double, color: NSColor }

    static let defaultDeck = SceneSize(w: 1, d: 2, h: 0.09)

    /// Ułożenie podestów (u525, jak `STAGE_DECK_LAYOUTS` w CRM): dłuższym bokiem prostopadle do tyłu sceny (w głąb) albo równolegle.
    enum DeckLayout: String, CaseIterable, Identifiable {
        case perpendicular, parallel
        var id: String { rawValue }
        var label: String { self == .perpendicular ? "Dłuższym bokiem prostopadle do tyłu" : "Dłuższym bokiem równolegle do tyłu" }
    }

    /// Ułożenie podestów sceny (u525); `nil` — podesty kwadratowe (ułożenie bez znaczenia).
    static func deckLayout(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> DeckLayout? {
        let l = layout(item, entry)
        if abs(l.across - l.along) < 1e-9 { return nil }
        return l.across > l.along ? .parallel : .perpendicular
    }

    /// `deck_turn` dla ułożenia podestów z karty (u525): obrót tylko wtedy, gdy karta kładzie podest inaczej.
    static func deckTurn(_ entry: SceneCatalogEntry?, _ layout: DeckLayout) -> Bool {
        let deck = entry?.size ?? defaultDeck
        return layout == .parallel ? deck.d > deck.w : deck.w > deck.d
    }
    static let frameColor = NSColor(hex: "#a7abb1") ?? .gray
    static let topColor = NSColor(hex: "#3b2f27") ?? .brown
    static let gap = 0.004
    static let rim = 0.03
    static let leg = 0.05
    static let pleat = 0.12
    /// Płyta obicia (koc, HIPS) na wierzchu sceny: od, do [m] nad wysokością sceny (sklejka podestów kończy się 2 mm wyżej).
    static let topCover = (bottom: 0.0025, top: 0.006)

    static func cover(_ p: [String: SceneParam]) -> Cover {
        if let raw = p["cover"]?.string, let found = Cover(rawValue: raw) { return found }
        return p["skirt"]?.bool == false ? .bare : .skirt
    }

    static func sides(_ p: [String: SceneParam]) -> Sides { p["cover_sides"]?.string.flatMap(Sides.init(rawValue:)) ?? .three }

    /// Kolor obicia `#rrggbb`: własny albo domyślny rodzaju.
    static func color(_ p: [String: SceneParam]) -> String {
        if let own = p["cover_color"]?.string, NSColor(hex: own) != nil { return own.lowercased() }
        return cover(p).color
    }

    static func top(_ p: [String: SceneParam]) -> Top { p["top_cover"]?.string.flatMap(Top.init(rawValue:)) ?? .bare }

    /// Kolor pokrycia wierzchu `#rrggbb`: własny (`top_color`) albo domyślny rodzaju.
    static func topCoverColor(_ p: [String: SceneParam]) -> String {
        if let own = p["top_color"]?.string, NSColor(hex: own) != nil { return own.lowercased() }
        return top(p).color
    }

    /// Podesty sceny: wymiar podestu wzdłuż szerokości (`across`) i głębokości (`along`), liczba w poprzek i w głąb, czy scena
    /// składa się z całych podestów (inaczej ostatni rząd / kolumna węższa — „Przelicz” pominie scenę), środki podestów.
    static func layout(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Layout {
        let deck = entry?.size ?? defaultDeck
        let turned = item.params["deck_turn"]?.bool ?? false
        let across = turned ? deck.d : deck.w, along = turned ? deck.w : deck.d
        let width = item.number("width", 6), depth = item.number("depth", 4)
        let cols = max(1, Int((width / across - 1e-6).rounded(.up)))
        let rows = max(1, Int((depth / along - 1e-6).rounded(.up)))
        let fits = abs(Double(cols) * across - width) < 1e-6 && abs(Double(rows) * along - depth) < 1e-6
        var decks: [Deck] = []
        for r in 0..<rows {
            let a = min(along, depth - Double(r) * along)
            for c in 0..<cols {
                let b = min(across, width - Double(c) * across)
                decks.append(Deck(lx: -(Double(r) * along + a / 2), ly: -width / 2 + Double(c) * across + b / 2, along: a, across: b))
            }
        }
        let thickness = min(deck.h > 0 ? deck.h : defaultDeck.h, item.number("height", 0.4))
        return Layout(across: across, along: along, thickness: thickness, width: width, depth: depth, cols: cols, rows: rows,
                      fits: fits, decks: decks)
    }

    /// Obicie sceny (front x = 0, scena w stronę −x, boki y = ±szerokość/2; jak `stageCoverSolids` w CRM). Boki: wysłona — panel
    /// od podłogi do ramy podestów i fałdy co 12 cm; koc i HIPS (u401) — jednolity gładki panel na całą długość boku (koc 10 mm,
    /// HIPS 6 mm) do wierzchu sceny. Wierzch (`top_cover`, u401): koc albo HIPS — płyta na całym wierzchu, przy bokach z kocem /
    /// HIPS-em do ich zewnętrznej strony, przy wysłonie i bez obicia — do krawędzi podestów.
    static func coverPanels(_ item: SceneItem, layout: Layout) -> [Panel] {
        let kind = cover(item.params)
        let topKind = top(item.params)
        let fill = NSColor(hex: color(item.params)) ?? .black
        let width = layout.width, depth = layout.depth, height = item.number("height", 0.4)
        let wrap = kind == .molton || kind == .hips
        let thick = kind == .hips ? 0.006 : 0.01
        let t = 0.01, z0 = 0.005
        let z1 = wrap ? height + (topKind != .bare ? topCover.top : 0.002) : max(height - 0.002, 0.012)
        let zc = (z0 + z1) / 2, zh = z1 - z0
        var edges: [(alongY: Bool, at: Double, from: Double, to: Double, out: Double)] = [
            (true, t / 2 + 0.001, -width / 2 - t, width / 2 + t, 1),
        ]
        let side = sides(item.params)
        if side != .front {
            edges.append((false, width / 2 + t / 2 + 0.001, -depth, 0, 1))
            edges.append((false, -width / 2 - t / 2 - 0.001, -depth, 0, -1))
        }
        if side == .all { edges.append((true, -depth - t / 2 - 0.001, -width / 2 - t, width / 2 + t, -1)) }
        var out: [Panel] = []
        if kind == .bare { edges.removeAll() }
        func panel(_ alongY: Bool, _ at: Double, _ a: Double, _ b: Double, _ thick: Double) {
            guard b - a > 1e-4 else { return }
            if alongY {
                out.append(Panel(lx: at, ly: (a + b) / 2, lz: zc, sx: thick, sy: b - a, sz: zh, color: fill))
            } else {
                out.append(Panel(lx: (a + b) / 2, ly: at, lz: zc, sx: b - a, sy: thick, sz: zh, color: fill))
            }
        }
        for edge in edges {
            panel(edge.alongY, edge.at, edge.from, edge.to, thick)
            if kind == .skirt {
                var k = edge.from + pleat / 2
                while k < edge.to - 0.02 {
                    panel(edge.alongY, edge.at + edge.out * (t / 2 + 0.008), k - 0.025, k + 0.025, 0.016)
                    k += pleat
                }
            }
        }
        if topKind != .bare {
            // Płyta na wierzchu: do zewnętrznej strony boków z kocem / HIPS-em, inaczej do krawędzi podestów.
            let o = wrap ? 0.001 + t / 2 + thick / 2 : 0
            let x0 = -depth - (side == .all ? o : 0)
            let y = width / 2 + (side != .front ? o : 0)
            out.append(Panel(lx: (x0 + o) / 2, ly: 0, lz: height + (topCover.bottom + topCover.top) / 2, sx: o - x0, sy: 2 * y,
                             sz: topCover.top - topCover.bottom, color: NSColor(hex: topCoverColor(item.params)) ?? fill))
        }
        return out
    }
}

/// Podłoga sali (u399, jak `SceneFloor` w CRM): rodzaj i kolor — wzór w edytorze (`SceneFloorPattern`), w plikach wizualizatora
/// wzór kolorów (`geometry.floor_pattern_mesh`). Brak — podłoga jasna. Od u407 także „Ze zdjęcia”: próbka wycięta ze zdjęcia
/// (PNG w magazynie wizualizacji, jak grafiki ekranów) powtarzana co jej wymiar na podłodze; ta sama podłoga może być nawierzchnią
/// parkietu (`params["floor_*"]`).
enum FloorKind: String, Codable, CaseIterable, Identifiable {
    case wood, tile, carpet, concrete, photo
    var id: String { rawValue }
    var label: String {
        switch self {
        case .wood: return "Drewno (deski)"
        case .tile: return "Płytki 60 × 60 cm"
        case .carpet: return "Wykładzina / dywan"
        case .concrete: return "Beton / żywica"
        case .photo: return "Ze zdjęcia (próbka)"
        }
    }
    var color: String {
        switch self {
        case .wood: return "#a47148"
        case .tile: return "#d8d4cc"
        case .carpet: return "#4b5160"
        case .concrete: return "#a9a7a2"
        case .photo: return "#b9b4ab"
        }
    }
}

/// Wymiar próbki podłogi na podłodze [m]: `x` — wzdłuż osi X rzutu (parkiet: wzdłuż jego długości), `y` — w poprzek.
struct SceneFloorTile: Codable, Equatable {
    var x: Double
    var y: Double
}

struct SceneFloor: Codable, Equatable {
    var kind: FloorKind
    /// `#rrggbb`; brak — kolor domyślny rodzaju. Ze zdjęcia — średni kolor próbki (tło do wczytania obrazu).
    var color: String? = nil
    /// Ze zdjęcia (u407): próbka — ścieżka PNG w magazynie wizualizacji (`grafika/…png`).
    var image: String? = nil
    /// Ze zdjęcia: wymiar próbki na podłodze.
    var tile: SceneFloorTile? = nil

    /// Wymiar próbki [m] i najdłuższy bok próbki po przygotowaniu [px] (jak `FLOOR_TILE_LIMITS`, `FLOOR_SAMPLE_MAX_PX` w CRM).
    static let tileLimits = (min: 0.05, max: 20.0)
    static let sampleMaxPixels = 1024

    /// Kolor podłogi: własny albo domyślny rodzaju.
    var resolvedColor: String {
        if let color, NSColor(hex: color) != nil { return color.lowercased() }
        return kind.color
    }

    /// Podłoga ze zdjęcia gotowa do rysowania: plik próbki i jej wymiar; inaczej `nil`.
    var sample: (image: String, tile: SceneFloorTile)? {
        guard kind == .photo, let image, let tile, tile.x > 0, tile.y > 0 else { return nil }
        return (image, tile)
    }

    /// Nawierzchnia parkietu (`params["floor_*"]`, jak `itemFloor` w CRM); `nil` — parkiet bez nawierzchni (strefa na rzucie).
    static func of(_ item: SceneItem) -> SceneFloor? {
        guard item.kind == .dance_floor, let raw = item.params["floor_kind"]?.string, let kind = FloorKind(rawValue: raw) else { return nil }
        var floor = SceneFloor(kind: kind, color: item.params["floor_color"]?.string)
        if kind == .photo {
            let limits = tileLimits
            guard let image = item.params["floor_image"]?.string, SceneGraphics.isPath(image),
                  let x = item.params["floor_tile_x"]?.number, let y = item.params["floor_tile_y"]?.number,
                  (limits.min...limits.max).contains(x), (limits.min...limits.max).contains(y) else { return nil }
            floor.image = image
            floor.tile = SceneFloorTile(x: x, y: y)
        }
        return floor
    }

    /// Nawierzchnia parkietu w parametrach (jak `withItemFloor` w CRM): klucze `floor_*` od nowa; `nil` — bez nawierzchni.
    static func apply(_ floor: SceneFloor?, to item: inout SceneItem) {
        for key in ["floor_kind", "floor_color", "floor_image", "floor_tile_x", "floor_tile_y"] { item.params[key] = nil }
        guard let floor else { return }
        item.params["floor_kind"] = .text(floor.kind.rawValue)
        if let color = floor.color { item.params["floor_color"] = .text(color) }
        if let sample = floor.sample {
            item.params["floor_image"] = .text(sample.image)
            item.params["floor_tile_x"] = .number(sample.tile.x)
            item.params["floor_tile_y"] = .number(sample.tile.y)
        }
    }
}

/// Grafika na froncie elementu (u398, jak `GRAPHIC_*` i `itemGraphic` w CRM): ekran LED, telewizor (u460 — na szybie), inny sprzęt
/// (monitor), ścianka. Plik PNG w magazynie wizualizacji (`<id>/grafika/<skrót>.png`), w scenie `params["image"]` — ścieżka bez id.
enum SceneGraphics {
    static let kinds: Set<SceneKind> = [.led_wall, .tv, .prop, .decor, .projection_screen, .banner]
    /// Największy bok grafiki po przygotowaniu [px] i największy plik przyjmowany przez serwer.
    static let maxPixels = 1920
    static let maxBytes = 12 * 1024 * 1024

    static func canHave(_ item: SceneItem) -> Bool {
        kinds.contains(item.kind) && !(item.kind == .decor && item.params["shape"]?.string == "cylinder")
    }

    /// Grafika elementu (ścieżka `grafika/<16 znaków 0-9a-f>.png`) albo `nil`.
    static func path(_ item: SceneItem) -> String? {
        guard canHave(item), let value = item.params["image"]?.string, isPath(value) else { return nil }
        return value
    }

    /// Ścieżka pliku w magazynie wizualizacji (`grafika/<16 znaków 0-9a-f>.png`, jak `GRAPHIC_PATH` w CRM) — grafika albo próbka podłogi.
    static func isPath(_ value: String) -> Bool {
        guard value.hasPrefix("grafika/"), value.hasSuffix(".png") else { return false }
        let hash = value.dropFirst("grafika/".count).dropLast(".png".count)
        return isHash(hash)
    }

    private static func isHash(_ value: Substring) -> Bool {
        value.count == 16 && value.allSatisfy { ("0"..."9").contains($0) || ("a"..."f").contains($0) }
    }

    // MARK: Wideo i jasność ekranów (u422, jak `VIDEO_*`, `itemVideo`, `screenLevel`, `screenGain` w CRM)

    /// Ekran LED, telewizor i inny sprzęt (monitor): wideo MP4 w pętli bez dźwięku, jasność ekranu.
    static let videoKinds: Set<SceneKind> = [.led_wall, .tv, .prop, .projection_screen]
    /// Największy plik wideo (limit koszyka `visualizations` — 200 MB) i sekunda filmu na klatkę (krótszy — jego trzecia część).
    static let videoMaxBytes = 200 * 1024 * 1024
    static let posterSeconds = 1.0

    // Kompresja wideo przy wgrywaniu (u494, jak `VIDEO_COMPRESS` w `videoCompress.ts` w CRM): MP4 (H.264), dłuższy bok do 1920 px,
    // do 30 klatek/s, bez dźwięku, 0,07 bita na piksel klatki (0,8–12 Mb/s — około 30 MB na minutę Full HD), plik do 180 MB.
    // MP4 z H.264 do 1920 px i do 60 MB idzie bez zmian. Od u496 na ekran LED z rozdzielczością kabinetu — dłuższy bok jak
    // rozdzielczość ekranu (do 3840 px, `ScreenMockup.uploadLongEdge`).
    static let videoFrameRate = 30.0
    static let videoPassBytes = 60 * 1024 * 1024
    static let videoOutputBytes = 180 * 1024 * 1024

    /// Przepływność [b/s] dla wymiarów i długości filmu; dłuższy film — mniejsza (plik do 180 MB); `nil` — film za długi.
    static func videoBitrate(width: Int, height: Int, fps: Double, seconds: Double) -> Int? {
        let wanted = min(12_000_000, max(800_000, Double(width * height) * fps * 0.07))
        let fit = Double(videoOutputBytes) * 8 / max(seconds, 1) * 0.92
        let rate = min(wanted, fit)
        return rate >= 400_000 ? Int(rate) : nil
    }

    /// Ścieżka wideo `wideo/<16 znaków 0-9a-f>.mp4` (jak `VIDEO_PATH` w CRM).
    static func isVideoPath(_ value: String) -> Bool {
        guard value.hasPrefix("wideo/"), value.hasSuffix(".mp4") else { return false }
        return isHash(value.dropFirst("wideo/".count).dropLast(".mp4".count))
    }

    /// Wideo elementu (zawsze z klatką w `params["image"]`) albo `nil`.
    static func video(_ item: SceneItem) -> String? {
        guard videoKinds.contains(item.kind), let value = item.params["video"]?.string, isVideoPath(value), path(item) != nil else { return nil }
        return value
    }

    /// Jasność ekranu [%]: 100 — pełna (bez zapisu).
    static func level(_ item: SceneItem) -> Int {
        guard videoKinds.contains(item.kind), let n = item.params["screen_level"]?.number, n.isFinite else { return 100 }
        return Int(min(100, max(0, n.rounded())))
    }

    /// Mnożnik koloru obrazu dla jasności (obraz w sRGB, gamma ok. 2,2): 50% — 0,73, 20% — 0,48, 0% — czarny.
    static func gain(_ level: Int) -> Double { pow(Double(min(100, max(0, level))) / 100, 1 / 2.2) }

    /// Nowa jasność ekranu w parametrach (100% — bez zapisu).
    static func setLevel(_ level: Int, in item: inout SceneItem) {
        let n = min(100, max(0, level))
        item.params["screen_level"] = n == 100 ? nil : .number(Double(n))
    }

    // MARK: Wspólny obraz na kilka ekranów (u461, jak `itemSpan`, `withoutGraphic`, `screenSpans` w CRM)

    /// Część obrazu na froncie ekranu (od lewej widza `a0`, od dołu `b0`, do prawej `a1`, do góry `b1` — 0–1) i wymiary całego
    /// obrazu [m] (ekrany obok siebie bez przerw).
    struct Span: Equatable {
        let a0: Double, b0: Double, a1: Double, b1: Double
        let width: Double, height: Double
        /// Największa przerwa między ekranami obok siebie [m] (0 — stykają się) — do „Makiety ekranu” (u497).
        var gap: Double = 0
    }

    /// „2 ekrany”, „5 ekranów”, „22 ekrany”.
    static func screensWord(_ n: Int) -> String {
        n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "ekrany" : "ekranów"
    }

    /// Klucz wspólnego obrazu (`params["image_span"]`) — tylko z grafiką.
    static func span(_ item: SceneItem) -> String? {
        guard let value = item.params["image_span"]?.string, !value.isEmpty, path(item) != nil else { return nil }
        return value
    }

    /// Przerwy między ekranami wspólnego obrazu (u497, `params["image_gaps"]`, jak `itemSpanGaps` w CRM): części obrazu jak
    /// w przestrzeni — obraz ciągły dla widowni, w przerwie niewidoczny. Bez tego — ekrany obok siebie bez przerw.
    static func spanGaps(_ item: SceneItem) -> Bool { item.params["image_gaps"]?.bool == true && span(item) != nil }

    /// Ułożenie materiału na ekranie (u496, „Makieta ekranu”, jak `SCREEN_LAYOUT_PARAMS` w CRM): oryginał i sposób ułożenia.
    static let layoutParams = ["source_image", "source_video", "source_w", "source_h", "layout_fit", "layout_scale", "layout_x", "layout_y"]

    /// Parametry bez grafiki, wideo, wspólnego obrazu ekranów, powielenia ekranu głównego i ułożenia materiału (u496) — jasność
    /// ekranu zostaje.
    static func clear(_ item: inout SceneItem) {
        item.params["image"] = nil
        item.params["video"] = nil
        item.params["image_span"] = nil
        item.params["image_gaps"] = nil
        item.params["mirror"] = nil
        for key in layoutParams { item.params[key] = nil }
    }

    /// Części wspólnego obrazu (jak `screenSpans` w CRM): ekrany z tym samym kluczem i grafiką; kolejność od lewej do prawej widza
    /// wzdłuż średniego kierunku „w prawo” frontów, ekrany nachodzące na siebie w tym rzucie — w jednej kolumnie; szerokość obrazu
    /// — suma szerokości kolumn, wysokość — od najniższego spodu do najwyższego wierzchu. Z przerwami (u497, `image_gaps`) — każdy
    /// ekran w miejscu ze środka swojego rzutu, swoją szerokością (obraz od skrajnej lewej do skrajnej prawej krawędzi).
    static func spans(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> [String: Span] {
        struct Front { let id: String; let center: SIMD3<Double>; let yaw: Double; let width: Double; let height: Double }
        struct Row { let id: String; let lo: Double; let hi: Double; let w: Double; let z0: Double; let z1: Double }
        var sets: [String: [Front]] = [:]
        var order: [String] = []
        var withGaps: Set<String> = []
        for item in items {
            guard let key = span(item), let image = path(item), let screen = SceneGeometry.screen(item, entry(item)),
                  screen.width > 0, screen.height > 0 else { continue }
            let id = "\(key)|\(image)"
            if sets[id] == nil { order.append(id) }
            sets[id, default: []].append(Front(id: item.id, center: screen.center, yaw: screen.yaw, width: screen.width, height: screen.height))
            if spanGaps(item) { withGaps.insert(id) }
        }
        var out: [String: Span] = [:]
        for id in order {
            guard let list = sets[id] else { continue }
            var rx = 0.0, ry = 0.0
            for f in list {
                let t = f.yaw * .pi / 180
                rx += -sin(t)
                ry += cos(t)
            }
            let rl = (rx * rx + ry * ry).squareRoot()
            if rl > 1e-9 { rx /= rl; ry /= rl } else { rx = 1; ry = 0 }
            var rows: [Row] = list.map { (f: Front) -> Row in
                let t = f.yaw * .pi / 180
                let c: Double = f.center.x * rx + f.center.y * ry
                let half: Double = f.width / 2 * (-sin(t) * rx + cos(t) * ry)
                return Row(id: f.id, lo: Swift.min(c - half, c + half), hi: Swift.max(c - half, c + half), w: f.width,
                           z0: f.center.z - f.height / 2, z1: f.center.z + f.height / 2)
            }
            rows.sort { (p: Row, q: Row) -> Bool in
                let a = p.lo + p.hi, b = q.lo + q.hi
                return a != b ? a < b : p.id < q.id
            }
            var columns: [(lo: Double, hi: Double, w: Double, rows: [Row])] = []
            for row in rows {
                if let last = columns.last {
                    let overlap = Swift.min(last.hi, row.hi) - Swift.max(last.lo, row.lo)
                    if overlap > 0.5 * Swift.min(last.hi - last.lo, row.hi - row.lo) {
                        columns[columns.count - 1] = (Swift.min(last.lo, row.lo), Swift.max(last.hi, row.hi), Swift.max(last.w, row.w), last.rows + [row])
                        continue
                    }
                }
                columns.append((row.lo, row.hi, row.w, [row]))
            }
            let bottom: Double = rows.map(\.z0).min() ?? 0
            let height: Double = (rows.map(\.z1).max() ?? 1) - bottom
            var gap = 0.0
            for k in columns.indices.dropFirst() {
                let a = columns[k - 1], b = columns[k]
                let space: Double = ((b.lo + b.hi) / 2 - b.w / 2) - ((a.lo + a.hi) / 2 + a.w / 2)
                gap = Swift.max(gap, space)
            }
            gap = (gap * 1000).rounded() / 1000
            if withGaps.contains(id) {
                // Z przerwami (u497): ekran w miejscu ze środka rzutu, swoją szerokością.
                let left: Double = rows.map { ($0.lo + $0.hi) / 2 - $0.w / 2 }.min() ?? 0
                let right: Double = rows.map { ($0.lo + $0.hi) / 2 + $0.w / 2 }.max() ?? 0
                let total: Double = right - left
                guard total > 0, height > 0 else { continue }
                for row in rows {
                    let u0: Double = (row.lo + row.hi) / 2 - row.w / 2 - left
                    out[row.id] = Span(a0: u0 / total, b0: (row.z0 - bottom) / height, a1: (u0 + row.w) / total, b1: (row.z1 - bottom) / height,
                                       width: total, height: height, gap: gap)
                }
                continue
            }
            let total: Double = columns.reduce(0) { $0 + $1.w }
            guard total > 0, height > 0 else { continue }
            var u = 0.0
            for column in columns {
                for row in column.rows {
                    let u0: Double = u + (column.w - row.w) / 2
                    out[row.id] = Span(a0: u0 / total, b0: (row.z0 - bottom) / height, a1: (u0 + row.w) / total, b1: (row.z1 - bottom) / height,
                                       width: total, height: height, gap: gap)
                }
                u += column.w
            }
        }
        return out
    }

    /// Telewizor (u460) albo inny sprzęt z ekranem (do „Powiel na telewizory”): nazwa z karty („telewizor”, „TV”, „monitor”,
    /// „ekran”, „display”, przekątna w calach) — jak `isScreenProp` w CRM.
    static func isScreenProp(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        if item.kind == .tv || item.kind == .projection_screen { return true }
        guard item.kind == .prop, let entry else { return false }
        let text = [entry.name, entry.brand ?? "", entry.model ?? ""].joined(separator: " ")
        return text.range(of: #"telewizor|\btv\b|monitor|ekran|display|\b\d{2,3}\s?(?:"|”|cali|cal)"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    // MARK: Powielenie ekranu głównego (u467, jak `itemMirror`, `mainScreen`, `syncScreenMirrors` w CRM)

    /// Telewizor i inny sprzęt z ekranem (monitor) — mogą powielać ekran.
    static let mirrorKinds: Set<SceneKind> = [.tv, .prop, .projection_screen]

    /// Ekran, który element powiela (`params["mirror"]` — id ekranu w scenie), albo `nil`.
    static func mirror(_ item: SceneItem) -> String? {
        guard mirrorKinds.contains(item.kind), let value = item.params["mirror"]?.string, !value.isEmpty else { return nil }
        return value
    }

    /// Ekran główny do powielenia: największy ekran LED w scenie (pole frontu z kabinetów karty, bez karty — liczba kabinetów);
    /// kilka równych — pierwszy; `nil` — w scenie nie ma ekranu LED.
    static func mainScreen(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> SceneItem? {
        var best: SceneItem?
        var bestArea = -1.0
        for item in items where item.kind == .led_wall {
            let cabinets = item.number("cols", 8) * item.number("rows", 5)
            let area = entry(item)?.size.map { cabinets * $0.w * $0.h } ?? cabinets
            if area > bestArea + 1e-9 {
                best = item
                bestArea = area
            }
        }
        return best
    }

    /// Powielone ekrany: telewizor albo monitor z `params["mirror"]` pokazuje to, co ekran źródłowy — jego grafikę albo wideo (cały
    /// obraz, bez wspólnego obrazu ekranów), z własną jasnością. Źródło usunięte, samo powielające albo bez frontu na grafikę —
    /// powielenie znika, obraz zostaje. Edytor wywołuje to po każdej zmianie sceny (zapisana scena ma obraz na telewizorze).
    /// Bez zmian — ta sama tablica.
    static func syncMirrors(_ items: [SceneItem]) -> [SceneItem] {
        guard items.contains(where: { mirror($0) != nil }) else { return items }
        var byID: [String: SceneItem] = [:]
        for item in items { byID[item.id] = item }
        var next = items
        var changed = false
        for index in next.indices {
            guard let sourceID = mirror(next[index]) else { continue }
            guard let source = byID[sourceID], source.id != next[index].id, mirror(source) == nil, canHave(source) else {
                next[index].params["mirror"] = nil
                changed = true
                continue
            }
            let image = path(source)
            let film = image != nil && videoKinds.contains(next[index].kind) ? video(source) : nil
            let current = next[index].params
            if current["image"]?.string == image && current["video"]?.string == film && current["image_span"] == nil { continue }
            next[index].params["image"] = image.map { SceneParam.text($0) }
            next[index].params["video"] = film.map { SceneParam.text($0) }
            next[index].params["image_span"] = nil
            changed = true
        }
        return changed ? next : items
    }

    /// Powielenia w kopiach: kopia powiela kopię źródła, gdy źródło też skopiowano (`map` — stare id → nowe).
    static func remapMirrors(_ items: [SceneItem], _ map: [String: String]) -> [SceneItem] {
        items.map { item in
            guard let source = mirror(item), let copy = map[source] else { return item }
            var next = item
            next.params["mirror"] = .text(copy)
            return next
        }
    }
}

struct VisualizationSceneDoc: Codable, Equatable {
    var format = "mavinci-wizualizacja"
    var version = 1
    var items: [SceneItem]
    /// Sala z wymiarów — tylko bez rzutu obiektu.
    var room: SceneRoom? = nil
    /// Oś symetrii ustawiona ręcznie (brak — oś sceny) i przejście między stołami [m] (brak — 0,9 m).
    var axis: SceneAxis? = nil
    var clearance: Double? = nil
    /// Linia odniesienia (u398): ściana, od której liczą się odległości elementów.
    var reference: SceneReference? = nil
    /// Podłoga sali (u399): deski, płytki, wykładzina, beton; brak — jasna.
    var floor: SceneFloor? = nil
    /// Nazwy grup (`SceneItem.groups`); grupa bez nazwy — „Grupa”.
    var groupNames: [String: String]? = nil
    /// Obszary sali z trybu „Sala” (dodane, odjęte, części wspólne) — na sali bez rzutu i na rzucie obiektu.
    var shapes: [SceneRoomShape]? = nil
    /// Światła (u413, `VisualizationLights.swift`): włączone, światło sali, dym; brak — wyłączone, domyślne.
    var lighting: SceneLighting? = nil
}

/// Przejście między stołami i wysokość uszu na powierzchniach predykcji (jak w CRM i cad-service).
enum SceneClearance {
    static let standard = 0.9
    static let range = 0.3...3.0
    /// Elementy z przejściem dookoła (pierścienie przejść) — mogą mieć własne `params["passage"]` (jak `PASSAGE_KINDS` w CRM).
    static let kinds: Set<SceneKind> = [.table_round, .table_rect, .buffet, .seating]
    /// Ściana sali w `SceneLayout.Ring.blockers`.
    static let wall = "wall"

    /// Przejście wokół elementu [m]: własne (np. stół przy scenie z szerszym przejściem) albo przejście sali.
    static func passage(_ item: SceneItem, fallback: Double) -> Double {
        guard let own = item.params["passage"]?.number, own.isFinite, range.contains(own) else { return fallback }
        return own
    }
}

enum AudienceKind: String, CaseIterable, Identifiable {
    case seated, standing
    var id: String { rawValue }
    var ear: Double { self == .standing ? 1.7 : 1.2 }
    var label: String { self == .standing ? "Stojąca (uszy 1,7 m)" : "Siedząca (uszy 1,2 m)" }
    static func of(_ item: SceneItem) -> AudienceKind { item.params["ear"]?.string == "standing" ? .standing : .seated }
}

struct SceneSize: Codable, Equatable { let w: Double; let d: Double; let h: Double }

/// Kąty pokrycia głośnika z karty producenta [°].
struct SceneCoverage: Codable, Equatable { let h: Double?; let v: Double? }

/// Rozdzielczość kabinetu ekranu LED z karty (u496) [px].
struct SceneLedPixels: Codable, Equatable { let w: Int; let h: Int }

struct SceneCatalogEntry: Codable, Equatable {
    let key: String
    let name: String
    let brand: String?
    let model: String?
    let equipmentID: String
    let size: SceneSize?
    let quantityOwned: Int?
    var coverage: SceneCoverage? = nil
    /// Pobór mocy jednej sztuki z karty sprzętu [W] — tylko edytor (źródła prądu).
    var powerW: Double? = nil
    /// MAPP 3D z karty („Wizualizacja”): model Meyer Sound, rama do gron… — bryły i olinowanie Meyer Sound (`VisualizationMeyer.swift`).
    var mapp: [String: String]? = nil
    /// Capture z karty („Wizualizacja”): typ w bibliotece Capture, tryb i liczba kanałów DMX — adresy DMX (`VisualizationDmx.swift`).
    var capture: [String: SceneParam]? = nil
    /// Urządzenie oświetleniowe z karty (u414): `cells` — komórki / sekcje / diody, `layout` — układ komórek lampy retro, `beam` — kąt
    /// świecenia [°] (`VisualizationLights.swift`, bryły w `VisualizationStructures.swift`).
    var light: [String: SceneParam]? = nil
    /// Kabinet ekranu LED z karty (u496): rozdzielczość kabinetu — skala materiału w „Makiecie ekranu” (`ScreenMockup.swift`).
    var ledPx: SceneLedPixels? = nil
    enum CodingKeys: String, CodingKey {
        case key, name, brand, model, coverage, mapp, capture, light
        case ledPx = "led_px"
        case powerW = "power_w"
        case equipmentID = "equipment_id"
        case size = "size_m"
        case quantityOwned = "quantity_owned"
    }
}

struct SceneCatalogItem: Codable, Equatable, Identifiable {
    let equipmentId: String
    let kind: String
    let defaults: [String: String]
    let catalog: SceneCatalogEntry
    let hasModel: Bool?
    let fallback: Bool?
    var id: String { equipmentId }
    var sceneKind: SceneKind { SceneKind(rawValue: kind) ?? .prop }
}

// MARK: Dane z serwera

struct VisualizationOfferRef: Codable, Equatable { let id: String; let number: String?; let title: String?
    var label: String { [number, title].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " — ").nonEmpty ?? "Oferta" }
}
struct VisualizationEventRef: Codable, Equatable { let id: String; let name: String?; let date: String?
    var label: String {
        let day = date.flatMap { ISO8601DateFormatter.visualizationDate($0) }.map { $0.formatted(date: .abbreviated, time: .omitted) }
        return (name ?? "Event") + (day.map { " (\($0))" } ?? "")
    }
}

struct VisualizationListItem: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let summary: String
    let locationId: String?
    let locationName: String?
    /// Przypisany pracownik (u393; przed migracją 20261212240000 — autor).
    let ownerId: String?
    let owner: String?
    /// Publiczna — widoczna dla wszystkich z dostępem do wizualizacji.
    let isPublic: Bool?
    /// Przypisana do mnie.
    let mine: Bool?
    let offer: VisualizationOfferRef?
    let event: VisualizationEventRef?
    let author: String?
    let updatedAt: String
    let upToDate: Bool
    let shared: Bool
    let thumbnail: String?
    /// Zmiana, usunięcie, „Publiczna” i przypisanie: przypisany pracownik albo zarządzanie.
    let canEdit: Bool

    var publicFlag: Bool { isPublic ?? false }
    var mineFlag: Bool { mine ?? false }
}

/// Zakres listy wizualizacji (u393): przypisane do mnie, publiczne, wszystkie widoczne.
enum VisualizationScope: String, CaseIterable, Identifiable {
    case mine, published, all
    var id: String { rawValue }
    var label: String {
        switch self {
        case .mine: return "Moje"
        case .published: return "Publiczne"
        case .all: return "Wszystkie"
        }
    }
    var hint: String {
        switch self {
        case .mine: return "Wizualizacje przypisane do Ciebie."
        case .published: return "Wizualizacje oznaczone jako publiczne — widzą je wszyscy z dostępem do wizualizacji; „Zacznij od tej” robi kopię dla Ciebie."
        case .all: return "Wszystkie, które widzisz: Twoje, publiczne i przypięte do ofert lub eventów, do których masz dostęp (z zarządzaniem — wszystkie)."
        }
    }
    func contains(_ item: VisualizationListItem) -> Bool {
        switch self {
        case .mine: return item.mineFlag
        case .published: return item.publicFlag
        case .all: return true
        }
    }
}

/// Pracownik do przypisania wizualizacji (`op=owners`).
struct VisualizationOwner: Codable, Identifiable, Equatable {
    let id: String
    let name: String
}

struct VisualizationPlanPart: Codable, Equatable { let name: String; let heightM: Double?; let outline: [[Double]] }

struct VisualizationPlan: Codable, Equatable {
    let id: String
    let name: String
    let locationId: String
    let preview: String?
    let lines: String?
    let parts: [VisualizationPlanPart]
    let partitions: [String: [String]]
}

struct VisualizationBuildFile: Codable, Equatable { let url: String?; let name: String; let label: String }

struct VisualizationMappSummary: Codable, Equatable {
    let glosniki: Int?
    let skrzynie: Int?
    let mikrofony: [String]?
    let pobor_pradu_230V_A: Double?
}
struct VisualizationStockLine: Codable, Equatable { let sprzet: String; let uzyte: Int; let w_magazynie: Int?; let wystarczy: Bool? }
struct VisualizationBuildSummary: Codable, Equatable { let mapp3d: VisualizationMappSummary?; let magazyn: [VisualizationStockLine]? }

struct VisualizationBuild: Codable, Equatable {
    let revision: Int?
    let builtAt: String?
    let files: [String: VisualizationBuildFile]?
    let summary: VisualizationBuildSummary?
    let problems: [String]
    /// Lista użytego sprzętu z ostatniego przeliczenia i jej zakres (u538) — do checklisty eventu i kalkulacji.
    var equipment: [VisualizationEquipmentSource.Line]? = nil
    var equipmentScope: VisualizationEquipmentSource.Scope? = nil
}

struct VisualizationDetail: Codable, Equatable {
    let id: String
    let name: String
    let locationId: String?
    let locationName: String?
    let planId: String?
    let parts: [String]
    let scene: VisualizationSceneDoc
    let revision: Int
    let offer: VisualizationOfferRef?
    let event: VisualizationEventRef?
    let build: VisualizationBuild?
    let upToDate: Bool
    let shareUrl: String?
    let sentToEventAt: String?
    let updatedAt: String
    let canEdit: Bool
    /// Przypisanie i widoczność (u393); brak — serwer albo baza sprzed migracji 20261212240000.
    let ownerId: String?
    let owner: String?
    let mine: Bool?
    let isPublic: Bool?
    let owners: Bool?
    /// Przekazanie innemu pracownikowi: przypisany pracownik albo zarządzanie.
    let canAssign: Bool?
    /// Grafiki na ekranach (u398): ścieżka `params["image"]` → podpisany adres (na godzinę); brak — starszy serwer.
    let graphics: [String: String]?
    /// Wideo na ekranach (u422): ścieżka `params["video"]` → podpisany adres; brak — starszy serwer.
    let videos: [String: String]?
    /// Akceptacja materiału i skali ekranu przez klienta (u496); brak — nie zaakceptował (albo starszy serwer).
    let screenApproval: VisualizationScreenApproval?
}

/// Akceptacja materiału i skali ekranu LED w linku dla klienta (u496, jak `ScreenApproval` w CRM): kto, kiedy, czy dotyczy zapisanej
/// sceny (`current` — `false`: ekrany zmieniono po akceptacji, klient akceptuje od nowa).
struct VisualizationScreenApproval: Codable, Equatable {
    let name: String
    let at: String
    let current: Bool
}

struct VisualizationPayload: Codable, Equatable {
    let visualization: VisualizationDetail
    let plan: VisualizationPlan?
    let catalog: [String: SceneCatalogItem]
    /// Źródła prądu z lokalizacji (u384); brak — starszy serwer.
    var power: VisualizationPower? = nil
}

struct PlanLinesFile: Codable, Equatable {
    struct Groups: Codable, Equatable { let sciany: [Double]; let podzialy: [Double]; let drzwi: [Double]; let inne: [Double] }
    let zakres: [Double]
    let linie: Groups
}

/// Sala z karty lokalizacji (`locations.rooms`) z wymiarami z „Danych technicznych”.
struct VisualizationLocationRoom: Codable, Equatable {
    let id: String
    let name: String
    let length: Double?
    let width: Double?
    let height: Double?
    var sized: Bool { (length ?? 0) > 0 && (width ?? 0) > 0 }
}

struct VisualizationLocation: Codable, Identifiable, Equatable {
    struct Plan: Codable, Identifiable, Equatable {
        let id: String
        let name: String
        let parts: [String]
        /// `object`, `room`, `layout` (u412; starszy serwer — bez).
        let kind: String?
        /// Na liście wyboru: rodzaj rzutu przed nazwą (jak `planOptionLabel` w CRM).
        var label: String { kind == "layout" ? "Układ sal: \(name)" : kind == "room" ? "Rzut sali: \(name)" : name }
    }
    let id: String
    let name: String
    let rooms: [VisualizationLocationRoom]
    let plans: [Plan]
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        rooms = (try? c.decodeIfPresent([VisualizationLocationRoom].self, forKey: .rooms)) ?? []
        plans = (try? c.decodeIfPresent([Plan].self, forKey: .plans)) ?? []
    }
}

/// Podpowiedź do nowej wizualizacji z oferty (`op=locations&offerId=…`).
struct VisualizationSuggestion: Codable, Equatable {
    let name: String?
    let locationId: String?
    let rooms: [String]
    let offer: VisualizationOfferRef
}

struct VisualizationLinks: Codable, Equatable { let offers: [VisualizationOfferLink]; let events: [VisualizationEventRef] }
struct VisualizationOfferLink: Codable, Identifiable, Equatable { let id: String; let number: String?; let title: String?; let eventId: String?
    var label: String { [number, title].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " — ").nonEmpty ?? "Oferta" }
}

extension ISO8601DateFormatter {
    /// Data z serwera z ułamkami sekund albo bez.
    static func visualizationDate(_ text: String) -> Date? {
        let full = ISO8601DateFormatter()
        full.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return full.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }
}

// MARK: Geometria (jak `sceneItemShape` i `sceneItemTop` w CRM)

enum SceneShape {
    case polygon([CGPoint])
    case circle(center: CGPoint, radius: Double, inner: Double)
}

// MARK: Wieża z kratownicy (u430, jak `trussTower` / `linkAnchor` w CRM, `visualizationScene.ts`)

/// Kratownica stojąca: odcinki z magazynu od dołu (najdłuższe niżej), podstawa przy podłodze, płyta 31 × 31 cm na górze pod lampę.
struct SceneTower: Equatable {
    /// Odcinków jednej długości najwyżej i łączna długość odcinków [m].
    static let each = 6
    static let maxHeight = 10.0
    /// Kratownica pozioma (u535, jak `TRUSS_LINE_LIMITS` w CRM): odcinków jednej długości najwyżej i łączna długość [m].
    static let lineEach = 30
    static let lineMaxLength = 60.0

    /// Kratownica pozioma złożona z odcinków różnej długości (u535, jak `hasLineSegments` w CRM): co najmniej jeden `seg_2000` …
    /// większy od zera.
    static func hasLineSegments(_ params: [String: SceneParam]) -> Bool {
        SceneStructures.towerSegments.contains { (params[SceneStructures.towerSegmentKey($0)]?.number ?? 0) >= 1 }
    }

    /// Odcinki kratownicy poziomej wzdłuż osi elementu [m] (u535, jak `trussLine` w CRM): z `seg_2000` … (od końca po prawej stronie
    /// elementu — −y — najdłuższe); bez nich — `count` odcinków z karty.
    static func line(_ params: [String: SceneParam], cardLength: Double = 2) -> [Double] {
        guard hasLineSegments(params) else {
            let raw = params["count"]?.number ?? 4
            return Array(repeating: cardLength, count: Swift.max(1, Int((raw.isFinite ? raw : 4).rounded())))
        }
        var list: [Double] = []
        for length in SceneStructures.towerSegments {
            let raw = params[SceneStructures.towerSegmentKey(length)]?.number ?? 0
            let n = raw.isFinite ? Int(Swift.max(0, Swift.min(Double(lineEach), raw.rounded()))) : 0
            list += Array(repeating: length, count: n)
        }
        return list
    }

    /// Długość kratownicy poziomej [m] (u535): suma odcinków.
    static func lineLength(_ params: [String: SceneParam], cardLength: Double = 2) -> Double {
        line(params, cardLength: cardLength).reduce(0, +)
    }

    /// Długości odcinków od dołu [m].
    var segments: [Double]
    /// Podstawa (`alu60`, `steel60`, `heavy60`, `steel80`; od u528 `corner` — Corner Box z trawersami w przód i w tył); `nil` — bez
    /// podstawy.
    var base: String?
    /// Płyta 31 × 31 cm na górze.
    var top: Bool
    /// Długość trawersów stabilizujących przy podstawie `corner` [m] (odcinek z magazynu, domyślnie 1 m).
    var foot: Double

    /// Podstawa „Corner Box + trawersy” (u528, `TOWER_CORNER_BASE` w CRM): opis w panelu i domyślna długość trawersów.
    static let cornerBaseLabel = "Corner Box + trawersy w przód i w tył"
    static let standardFoot = 1.0

    static func isTower(_ item: SceneItem) -> Bool { item.kind == .truss && item.params["upright"]?.bool == true }

    /// Horyzont przy kratownicy poziomej (u448, jak `TRUSS_HORIZON` / `trussHorizon` w CRM): tkanina od wierzchu kratownicy do podłogi,
    /// na całej długości, za kratownicą (`horizon = back` — strona przeciwna do przodu elementu) albo przed nią (`front`), 5 cm od
    /// kratownicy, 2 cm grubości. Od u468: kolor (`horizon_color`, domyślnie jasna tkanina pod światło i projekcję) i delikatne fałdy
    /// (`horizon_folds` — fałd na metr, 0 — gładka): pełne fale na długości, wychylenie 7% szerokości fali (od 1 do 3,5 cm w każdą stronę).
    static let horizonStyle = (gap: 0.05, thickness: 0.02, color: "#ecebe6")
    static let horizonFoldRange = (min: 0.0, max: 6.0, step: 0.5, standard: 2.0)
    static let horizonDepth = (factor: 0.07, min: 0.01, max: 0.035)
    static let horizonSides: [(value: String, label: String)] = [("", "Bez horyzontu"), ("back", "Za kratownicą"), ("front", "Przed kratownicą")]

    /// Horyzont w układzie elementu (u448, u468).
    struct Horizon {
        /// Środek tkaniny w poprzek (w fałdach — środek fal), długość, grubość tkaniny i wierzch nad `item.z` [m].
        let x: Double, length: Double, thickness: Double, top: Double
        /// Głębokość całości w poprzek (grubość i fałdy) [m] — obrys; najbliższy punkt tkaniny 5 cm od kratownicy.
        let depth: Double
        /// Pełne fale na długości (0 — gładka) i ich wychylenie od środka w każdą stronę [m].
        let waves: Int, amplitude: Double
        let color: String
    }

    /// Kolor horyzontu (u468): `#rrggbb` z parametru, domyślnie jasna tkanina.
    static func horizonColor(_ params: [String: SceneParam]) -> String {
        if let own = params["horizon_color"]?.string, own.count == 7, NSColor(hex: own) != nil { return own.lowercased() }
        return horizonStyle.color
    }

    /// Fałdy horyzontu na metr (u468): z parametru w zakresie, co 0,5; bez parametru — delikatne fałdy (2 na metr), 0 — gładki.
    static func horizonFolds(_ params: [String: SceneParam]) -> Double {
        let F = horizonFoldRange
        guard let raw = params["horizon_folds"]?.number, raw.isFinite else { return F.standard }
        return Swift.min(F.max, Swift.max(F.min, (raw / F.step).rounded() * F.step))
    }

    /// Horyzont kratownicy poziomej w układzie elementu; `nil` — bez horyzontu.
    static func horizon(_ item: SceneItem, size: SceneSize) -> Horizon? {
        let raw = item.params["horizon"]?.string
        let side: Double = raw == "back" ? -1 : raw == "front" ? 1 : 0
        guard item.kind == .truss, !isTower(item), side != 0 else { return nil }
        let length = lineLength(item.params, cardLength: size.d)
        let folds = horizonFolds(item.params)
        let waves = folds > 0 ? max(1, Int((folds * length).rounded())) : 0
        let D = horizonDepth
        let amplitude = waves > 0 ? Swift.min(D.max, Swift.max(D.min, D.factor * length / Double(waves))) : 0
        let depth = horizonStyle.thickness + 2 * amplitude
        let x = side * (size.w / 2 + horizonStyle.gap + depth / 2)
        return Horizon(x: x, length: length, thickness: horizonStyle.thickness, top: size.w / 2, depth: depth, waves: waves,
                       amplitude: amplitude, color: horizonColor(item.params))
    }

    /// Wieża z parametrów elementu (`seg_2000` …, `base`, `top_plate`, u528: `foot_length` — trawersy przy podstawie `corner`); bez
    /// odcinków — jeden odcinek z karty.
    init(_ params: [String: SceneParam], cardLength: Double = 2) {
        var list: [Double] = []
        for length in SceneStructures.towerSegments {
            let raw = params[SceneStructures.towerSegmentKey(length)]?.number ?? 0
            let n = raw.isFinite ? Int(Swift.max(0, Swift.min(Double(Self.each), raw.rounded()))) : 0
            list += Array(repeating: length, count: n)
        }
        segments = list.isEmpty ? [cardLength] : list
        let raw = params["base"]?.string
        if raw == "none" {
            base = nil
        } else if raw == SceneStructures.towerCornerBase {
            base = raw
        } else if let raw, SceneStructures.trussBases.contains(raw) {
            base = raw
        } else {
            base = "alu60"
        }
        top = params["top_plate"]?.bool == true
        let footLength = params["foot_length"]?.number ?? Self.standardFoot
        foot = SceneStructures.towerSegments.first { abs($0 - footLength) < 0.005 } ?? Self.standardFoot
    }

    /// Wysokość od spodu podstawy do wierzchu [m].
    var height: Double { SceneStructures.towerHeight(segments, base: base, top: top) }

    /// Podstawa na Corner Boksie z trawersami (u528).
    var cornerBase: Bool { base == SceneStructures.towerCornerBase }

    /// Bok kwadratu obrysu w rzucie [m]: podstawa, płyta na górze albo przekrój kratownicy (Corner Box — bok sześcianu).
    func side(_ section: Double) -> Double {
        let plate = cornerBase ? SceneStructures.cornerBox : base.flatMap { SceneStructures.trussPlates[$0] }?.side ?? 0
        return Swift.max(section, plate, top ? SceneStructures.trussTopPlate.side : 0)
    }

    /// Obrys w układzie elementu [m] (u528, jak `trussTowerBounds` w CRM): kwadrat podstawy albo — na Corner Boksie — trawersy
    /// w przód i w tył (wzdłuż x) i boks w poprzek.
    func bounds(_ section: Double) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let half = side(section) / 2
        let along = cornerBase ? Swift.max(half, SceneStructures.cornerBox / 2 + foot) : half
        return (-along, along, -half, half)
    }

    private static func isID(_ value: SceneParam?) -> String? {
        guard let text = value?.string, UUID(uuidString: text) != nil else { return nil }
        return text
    }

    /// Karty magazynu wieży i sztuki: odcinki (`seg_2000_id` …; bez wpisu — karta elementu tej długości) i podstawa (`base_id`; przy
    /// `corner` — Corner Box). Trawersy przy podstawie `corner` (u528): 2 sztuki karty `foot_id` (bez wpisu — karta odcinka wieży tej
    /// długości albo elementu).
    static func warehouse(_ item: SceneItem, cardLength: Double?) -> [(equipmentId: String, count: Int)] {
        let tower = SceneTower(item.params, cardLength: cardLength ?? 2)
        var out = segmentsWarehouse(item, tower.segments, cardLength: cardLength)
        func add(_ id: String, _ n: Int) {
            if let i = out.firstIndex(where: { $0.equipmentId == id }) { out[i].count += n } else { out.append((id, n)) }
        }
        if tower.base != nil, let base = isID(item.params["base_id"]) { add(base, 1) }
        if tower.cornerBase {
            let own = isID(item.params["foot_id"]) ?? isID(item.params["\(SceneStructures.towerSegmentKey(tower.foot))_id"])
            let sameCard: Bool = cardLength.map { abs($0 - tower.foot) < 0.005 } ?? false
            if let card = own ?? (sameCard ? item.equipmentId : nil) { add(card, 2) }
        }
        return out
    }

    /// Odcinki z magazynu (u430, u535): karta długości (`seg_2000_id` …) albo karta elementu tej długości; bez karty — bez pozycji.
    private static func segmentsWarehouse(_ item: SceneItem, _ segments: [Double], cardLength: Double?) -> [(equipmentId: String, count: Int)] {
        var out: [(equipmentId: String, count: Int)] = []
        var seen: [Double] = []
        for length in segments where !seen.contains(length) {
            seen.append(length)
            let n = segments.filter { $0 == length }.count
            let own = isID(item.params["\(SceneStructures.towerSegmentKey(length))_id"])
            let sameCard: Bool = cardLength.map { abs($0 - length) < 0.005 } ?? false
            guard let card = own ?? (sameCard ? item.equipmentId : nil) else { continue }
            if let i = out.firstIndex(where: { $0.equipmentId == card }) { out[i].count += n } else { out.append((card, n)) }
        }
        return out
    }

    /// Karty magazynu kratownicy poziomej (u535, jak `trussLineWarehouse` w CRM): odcinki różnej długości jak w wieży; bez nich —
    /// `count` sztuk karty elementu.
    static func lineWarehouse(_ item: SceneItem, cardLength: Double?) -> [(equipmentId: String, count: Int)] {
        guard hasLineSegments(item.params) else { return item.equipmentId.map { [($0, Int(item.number("count", 4)))] } ?? [] }
        return segmentsWarehouse(item, line(item.params, cardLength: cardLength ?? 2), cardLength: cardLength)
    }

    /// Rodzaj podstawy z nazwy karty magazynu; `nil` — to nie podstawa Quadro.
    static func baseKind(_ name: String) -> String? {
        let n = name.lowercased()
        func has(_ pattern: String) -> Bool { n.range(of: pattern, options: .regularExpression) != nil }
        guard has("podstaw|base"), n.contains("quadro") else { return nil }
        if has(#"80\s*(cm)?\s*x\s*80"#) { return "steel80" }
        guard has(#"60\s*(cm)?\s*x\s*60"#) else { return nil }
        if n.contains("alu") { return "alu60" }
        if has("ciężk|ciezk|heavy") { return "heavy60" }
        return "steel60"
    }

    /// Długość odcinka Quadro 290 z karty [m] (z wymiarów, inaczej z nazwy „TRAWERS 1,5m …”); `nil` — to nie odcinek.
    static func segmentLength(_ entry: SceneCatalogEntry) -> Double? {
        let n = entry.name.lowercased()
        func has(_ pattern: String) -> Bool { n.range(of: pattern, options: .regularExpression) != nil }
        guard has("trawers|kratownic|truss"), has("quadro|290"), !has("rurk|tube|złącz|zlacz|uchwyt") else { return nil }
        var length = entry.size?.d ?? .nan
        if entry.size == nil, let range = n.range(of: #"\d+([.,]\d+)?(?=\s*m\b)"#, options: .regularExpression) {
            length = Double(n[range].replacingOccurrences(of: ",", with: ".")) ?? .nan
        }
        return SceneStructures.towerSegments.first { abs($0 - length) < 0.005 }
    }

    /// Karty wieży z wyników szukania „Quadro” i „corner” w magazynie: odcinki według parametru długości, podstawy według rodzaju,
    /// od u526 narożniki (`box`, `l` — `cornerKind`).
    struct Parts: Equatable {
        var segments: [String: SceneCatalogItem] = [:]
        var bases: [String: SceneCatalogItem] = [:]
        var corners: [String: SceneCatalogItem] = [:]
    }

    static func parts(_ items: [SceneCatalogItem]) -> Parts {
        var out = Parts()
        for item in items.sorted(by: { $0.catalog.name.localizedCompare($1.catalog.name) == .orderedAscending }) {
            if let length = segmentLength(item.catalog) {
                let key = SceneStructures.towerSegmentKey(length)
                if out.segments[key] == nil { out.segments[key] = item }
                continue
            }
            if let corner = cornerKind(item.catalog) {
                if out.corners[corner] == nil { out.corners[corner] = item }
                continue
            }
            if let base = baseKind(item.catalog.name), out.bases[base] == nil { out.bases[base] = item }
        }
        return out
    }

    /// Przesunięcie kotwiczące przy szybkim łączeniu; `rotation` (u578, telewizor na kratownicy) — nowy kierunek elementu `id`.
    struct Anchor: Equatable {
        let id: String
        let dx: Double, dy: Double, dz: Double
        let text: String
        var rotation: Double? = nil
    }

    static func metres(_ value: Double) -> String {
        String(format: "%g", (value * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") + " m"
    }

    /// Kotwiczenie przy szybkim łączeniu: lampa stojąca, dekoracja albo rekwizyt — na środku wierzchu wieży; urządzenie wiszące —
    /// pod kratownicą poziomą na bliższej dolnej rurze, w obrębie odcinków; stojące — na niej; przy narożniku (u526) — na środku węzła.
    /// `nil` — bez zmiany położenia. Dwie kratownice — `link` (`VisualizationTrussJoints.swift`).
    static func anchor(_ a: SceneItem, _ b: SceneItem, entry: (SceneItem) -> SceneCatalogEntry?) -> Anchor? {
        // Scenografia (u523): bok przy boku, góra nad ekranem na wierzchu boku (`SceneScenery.anchor`).
        if a.kind == .scenery && b.kind == .scenery { return SceneScenery.anchor(a, b) }
        // Sztyca w subwooferze (u438): głośnik na podłodze (też LINA na jarzmie albo uchwycie U z adapterem) staje spodem na wierzchu
        // sztycy, w jej osi.
        for (sub, other) in [(a, b), (b, a)] {
            guard sub.kind == .speaker, other.kind == .speaker, (other.params["stack"]?.string ?? "ground") == "ground",
                  let pole = ScenePole.pole(sub, entry(sub)) else { continue }
            let top = sub.z + pole.top
            let dx = ((sub.x - other.x) * 1000).rounded() / 1000
            let dy = ((sub.y - other.y) * 1000).rounded() / 1000
            let dz = ((top - other.z) * 1000).rounded() / 1000
            return dx != 0 || dy != 0 || dz != 0 ? Anchor(id: other.id, dx: dx, dy: dy, dz: dz, text: "na sztycy subwoofera (\(metres(top)))") : nil
        }
        for (truss, other) in [(a, b), (b, a)] {
            guard truss.kind == .truss, other.kind != .truss else { continue }
            // Telewizor na kratownicy (u578, jak `linkAnchor` w CRM): półzłącza uchwytu na dolnej rurze kratownicy poziomej po stronie,
            // w którą patrzy ekran (kierunek — prostopadle do kratownicy, szerokość wzdłuż rury), w obrębie odcinków.
            if other.kind == .tv {
                let spec = SceneStructures.Tv.of(other, entry(other))
                guard spec.mount == .truss, corner(truss) == nil, !isTower(truss) else { return nil }
                let size = entry(truss)?.size ?? SceneGeometry.defaultSize
                let r = truss.rotation * .pi / 180
                let c = cos(r), s = sin(r)
                let facing: Double = cos((other.rotation - truss.rotation) * .pi / 180) >= 0 ? 1 : -1
                let half = SceneTower.lineLength(truss.params, cardLength: size.d) / 2
                let reach = Swift.max(0, half - (SceneStructures.Tv.rails(spec)?.s ?? 0) - SceneStructures.Tv.couplerW / 2)
                let along = Swift.max(-reach, Swift.min(reach, -(other.x - truss.x) * s + (other.y - truss.y) * c))
                let across = facing * (size.w / 2 - SceneStructures.chord)
                let z = truss.z - size.w / 2
                let rotation = SceneGeometry.normalize(truss.rotation + (facing > 0 ? 0 : 180))
                let dx = ((truss.x + across * c - along * s - other.x) * 1000).rounded() / 1000
                let dy = ((truss.y + across * s + along * c - other.y) * 1000).rounded() / 1000
                let dz = ((z - other.z) * 1000).rounded() / 1000
                let turn = SceneGeometry.normalize(rotation - other.rotation) != 0
                guard dx != 0 || dy != 0 || dz != 0 || turn else { return nil }
                return Anchor(id: other.id, dx: dx, dy: dy, dz: dz, text: "na uchwycie na kratownicy (rura na \(metres(z)))",
                              rotation: turn ? rotation : nil)
            }
            let mount: String?
            switch other.kind {
            case .fixture:
                let m = other.params["mount"]?.string
                mount = m == "hanging" ? "hanging" : m == "stand" ? "stand" : "standing"
            case .speaker:
                // Ustawienie dozwolone dla karty (u440: subwoofer ze starszej sceny „na statywie” — na podłodze).
                let m = SceneSubwoofer.stack(other, entry(other))
                mount = m == "flown" ? "hanging" : m == "stand" ? "stand" : "standing"
            case .prop, .composition, .decor:
                mount = "standing"
            case .mirror_ball:
                mount = "hanging"
            default:
                mount = nil
            }
            guard let mount, mount != "stand" else { return nil }
            let size = entry(truss)?.size ?? SceneGeometry.defaultSize
            func move(_ x: Double, _ y: Double, _ z: Double, _ text: String) -> Anchor? {
                let dx = ((x - other.x) * 1000).rounded() / 1000
                let dy = ((y - other.y) * 1000).rounded() / 1000
                let dz = ((z - other.z) * 1000).rounded() / 1000
                return dx != 0 || dy != 0 || dz != 0 ? Anchor(id: other.id, dx: dx, dy: dy, dz: dz, text: text) : nil
            }
            // Narożnik (u526): na środku węzła — stojące na wierzchu, wiszące pod spodem.
            if let kind = corner(truss) {
                let b = cornerBounds(kind, cornerPlane(truss))
                let z = truss.z + (mount == "hanging" ? b.z0 : b.z1)
                return move(truss.x, truss.y, z, "\(mount == "hanging" ? "pod narożnikiem" : "na narożniku") (\(metres(z)))")
            }
            if isTower(truss) {
                guard mount == "standing" else { return nil }
                let top = truss.z + SceneTower(truss.params, cardLength: size.d).height
                return move(truss.x, truss.y, top, "na wierzchu wieży (\(metres(top)))")
            }
            // Kratownica pozioma: odcinki wzdłuż lokalnej osi y, przekrój w poprzek.
            let r = truss.rotation * .pi / 180
            let c = cos(r), s = sin(r)
            let dx = other.x - truss.x, dy = other.y - truss.y
            let half = SceneTower.lineLength(truss.params, cardLength: size.d) / 2
            let along = Swift.max(-half, Swift.min(half, -dx * s + dy * c))
            let chord = size.w / 2 - SceneStructures.chord
            let across = mount == "hanging" ? (dx * c + dy * s >= 0 ? chord : -chord) : 0
            let x = truss.x + across * c - along * s
            let y = truss.y + across * s + along * c
            if mount == "hanging" {
                let z = truss.z - size.w / 2
                return move(x, y, z, "pod kratownicą (\(metres(z)))")
            }
            let z = truss.z + size.w / 2
            return move(x, y, z, "na kratownicy (\(metres(z)))")
        }
        return nil
    }
}

enum SceneGeometry {
    static let chairZone = 0.55
    static let defaultSize = SceneSize(w: 0.5, d: 0.5, h: 0.5)

    static func normalize(_ degrees: Double) -> Double {
        var d = degrees.truncatingRemainder(dividingBy: 360)
        if d < 0 { d += 360 }
        if d > 180 { d -= 360 }
        return (d * 100).rounded() / 100
    }

    /// Głowa ruchoma Claypaky A.leda B-EYE K10 (u470, jak `isBeeEye` w CRM) — bryła, obrys i wysokość z rysunku producenta.
    static func isBeeEye(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        item.kind == .fixture && FixtureAim.kind(item.params["type"]?.string) == "moving_head" && SceneStructures.beeEyeModel(entry) != nil
    }

    /// Głowa ruchoma z opisu (u499, jak `sceneHeadModel` w CRM): SHEHDS 19x15, IMRELAX 300 W — model bryły; inna — `nil`.
    static func headModel(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> String? {
        item.kind == .fixture && FixtureAim.kind(item.params["type"]?.string) == "moving_head" ? SceneStructures.headModel(entry) : nil
    }

    /// Głowa ruchoma Stairville BSW-350 LED (u498, jak `isBsw` w CRM) — bryła, obrys i wysokość z rysunku producenta.
    static func isBsw(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        item.kind == .fixture && FixtureAim.kind(item.params["type"]?.string) == "moving_head" && SceneStructures.bswModel(entry) != nil
    }

    /// Reflektor profilowy Stairville RevueLED 150 Profile (u531, jak `isRevue` w CRM; projektor) — bryła, obrys i wysokość
    /// z instrukcji i zdjęć producenta.
    static func isRevue(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        item.kind == .fixture && FixtureAim.kind(item.params["type"]?.string) == "gobo" && SceneStructures.revueModel(entry) != nil
    }

    /// Panel matrycowy Cameo Matrix Panel 3 WW (u532, jak `isMatrix` w CRM; lampa retro) — bryła, obrys i wysokość z rysunku
    /// producenta.
    static func isMatrix(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        item.kind == .fixture && FixtureAim.kind(item.params["type"]?.string) == "retro" && SceneStructures.matrixModel(entry) != nil
    }

    static func shape(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> SceneShape {
        // Claypaky A.leda B-EYE K10 (u470): obrys z rysunku producenta (podstawa 360 mm, jarzmo 358 mm), nie z karty.
        let B = SceneStructures.BeeEye.self
        let BSW = SceneStructures.Bsw350.self
        var size: SceneSize = entry?.size ?? defaultSize
        if let head = headModel(item, entry), let modelled = SceneStructures.headModelSize(head) {
            size = modelled
        } else if isBeeEye(item, entry) {
            size = SceneSize(w: B.width, d: B.base.d, h: B.height)
        } else if isBsw(item, entry) {
            size = SceneSize(w: BSW.width, d: BSW.base.d, h: BSW.height)
        } else if isRevue(item, entry) {
            // Stairville RevueLED 150 Profile (u531): 360 × 643 mm z instrukcji (niżej — od tyłu do ramki filtra względem osi pałąka).
            size = SceneSize(w: SceneStructures.Revue150.width, d: SceneStructures.Revue150.depth, h: SceneStructures.Revue150.height)
        } else if isMatrix(item, entry) {
            // Cameo Matrix Panel 3 WW (u532): 637,7 × 65 mm z rysunku (z pokrętłami; niżej — od tyłu do frontu względem osi).
            size = SceneSize(w: SceneStructures.Matrix3ww.width, d: SceneStructures.Matrix3ww.depth, h: SceneStructures.Matrix3ww.height)
        }
        if item.kind == .table_round {
            let r = item.number("diameter", 1.8) / 2
            return .circle(center: CGPoint(x: item.x, y: item.y), radius: r + (item.number("seats", 0) > 0 ? chairZone : 0), inner: r)
        }
        if (item.kind == .decor || item.kind == .column) && item.params["shape"]?.string == "cylinder" {
            let r = max(item.number("width", 0.5), item.number("depth", 0.5)) / 2
            return .circle(center: CGPoint(x: item.x, y: item.y), radius: r, inner: r)
        }
        if item.kind == .composition {
            let r = item.decor.map { SceneDecor.info($0).radius } ?? 0.15
            return .circle(center: CGPoint(x: item.x, y: item.y), radius: r, inner: r)
        }
        if item.kind == .mirror_ball {
            let r = mirrorBallDiameter(item, entry) / 2
            return .circle(center: CGPoint(x: item.x, y: item.y), radius: r, inner: r)
        }
        var x0 = -size.d / 2, x1 = size.d / 2, y0 = -size.w / 2, y1 = size.w / 2
        switch item.kind {
        case .stage:
            x0 = -item.number("depth", 4); x1 = 0; y0 = -item.number("width", 6) / 2; y1 = -y0
        case .led_wall:
            let width = item.number("cols", 8) * size.w
            x0 = -size.d; x1 = 0; y0 = -width / 2; y1 = width / 2
        case .truss:
            if let corner = SceneTower.corner(item) {
                // Narożnik (u526): obrys ramion (L) albo sześcianu w rzucie.
                let b = SceneTower.cornerBounds(corner, SceneTower.cornerPlane(item))
                x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
            } else if SceneTower.isTower(item) {
                // Wieża (u430): kwadrat podstawy; na Corner Boksie (u528) — z trawersami w przód i w tył.
                let b = SceneTower(item.params, cardLength: size.d).bounds(size.w)
                x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
            } else {
                // Odcinki różnej długości (u535) albo `count` odcinków z karty.
                let length = SceneTower.lineLength(item.params, cardLength: size.d)
                x0 = -size.w / 2; x1 = size.w / 2; y0 = -length / 2; y1 = length / 2
                // Horyzont (u448) — w obrysie.
                if let h = SceneTower.horizon(item, size: size) {
                    x0 = Swift.min(x0, h.x - h.depth / 2); x1 = Swift.max(x1, h.x + h.depth / 2)
                }
            }
        case .stanchion:
            // Słupki z kordonem (u454): rząd wzdłuż osi Y, w obrysie podstawy skrajnych słupków.
            let S = SceneStructures.Stanchion.self
            let half = S.length(S.of(item)) / 2 + S.base / 2
            x0 = -S.base / 2; x1 = S.base / 2; y0 = -half; y1 = half
        case .tv:
            // Telewizor (u460): obudowa z podstawą stojaka, nóżkami albo uchwytem ściennym.
            let f = SceneStructures.Tv.footprint(SceneStructures.Tv.of(item, entry))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .projection_screen:
            // Ekran zwijany z sufitu (u475): kaseta albo maskownica w suficie.
            let f = SceneRollScreen.footprint(SceneRollScreen.of(item), mount: item.z)
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .furniture:
            // Meble i parawany (u471): obrys mebla, parawan — zygzak paneli ze stopkami.
            let f = SceneFurniture.footprint(SceneFurniture.of(item, entry))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .attraction:
            // Atrakcje (u477): obrys stołu, koła, fotolustra z lampą albo ścianki na łuku.
            let f = SceneAttractions.footprint(SceneAttractions.of(item, entry))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .scenery:
            // Scenografia (u523): płyta z nadrukiem.
            let f = SceneScenery.footprint(SceneScenery.of(item))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .banner:
            // Plakat (u557): tkanina z tunelami, z płytami statywów.
            let f = SceneBanner.footprint(SceneBanner.of(item))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .person:
            // Postać (u472): obrys postaci z instrumentem (z brył).
            let b = ScenePeople.bounds(ScenePeople.of(item))
            x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
        case .dancers:
            // Bawiący się goście (u559): parkiet.
            let f = SceneDancers.footprint(SceneDancers.of(item))
            x0 = f.x0; x1 = f.x1; y0 = f.y0; y1 = f.y1
        case .dj_booth:
            // Stół Gravity FDJT 01 (u560): blat, półka na laptopa za szyną, gramofony za bokami blatu.
            if SceneStructures.djBoothLook(entry) == "gravity" {
                let b = SceneDjDesk.bounds(SceneDjDesk.of(item))
                x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
            }
        case .table_rect:
            let chairs = item.number("sides", 2) > 0 && item.number("seats_per_side", 0) > 0 ? chairZone : 0
            let half = item.number("length", 1.8) / 2
            x0 = -item.number("width", 0.8) / 2 - (item.number("sides", 2) >= 2 ? chairs : 0); x1 = item.number("width", 0.8) / 2 + chairs
            y0 = -half; y1 = half
        case .dance_floor:
            x0 = 0; x1 = item.number("length", 6); y0 = -item.number("width", 6) / 2; y1 = -y0
        case .lift:
            // Podpory windy (Work Pro LW 265 D, `SceneStructures.lift`: 1,8 × 1,8 m).
            x0 = -0.9; x1 = 0.9; y0 = -0.9; y1 = 0.9
        case .buffet:
            x0 = -item.number("width", 0.8) / 2; x1 = -x0; y0 = -item.number("length", 2.4) / 2; y1 = -y0
        case .seating:
            let chairs = seatingChairs(item)
            let xs = chairs.map { $0.lx }, ys = chairs.map { $0.ly }
            x0 = (xs.min() ?? 0) - 0.3; x1 = (xs.max() ?? 0) + 0.3
            y0 = (ys.min() ?? 0) - 0.3; y1 = (ys.max() ?? 0) + 0.3
        case .decor, .column:
            x0 = -item.number("depth", 0.5) / 2; x1 = -x0; y0 = -item.number("width", 0.5) / 2; y1 = -y0
        case .window, .door:
            x0 = -0.08; x1 = 0.08; y0 = -item.number("width", 1) / 2; y1 = -y0
        case .audience:
            x0 = -item.number("length", 10) / 2; x1 = -x0; y0 = -item.number("width", 8) / 2; y1 = -y0
        case .speaker_line:
            x0 = -0.06; x1 = 0.06; y0 = -item.number("length", 8) / 2; y1 = -y0
        case .fixture:
            // Stairville RevueLED 150 Profile (u531): od tyłu obudowy do czoła ramki filtra względem osi pałąka (punktu montażu).
            if isRevue(item, entry) {
                x0 = -SceneStructures.Revue150.rear; x1 = SceneStructures.Revue150.front
            }
            // Cameo Matrix Panel 3 WW (u532): od tyłu do frontu panelu względem osi pałąka; ściana z paneli (u534) — panele bez szczelin.
            if isMatrix(item, entry) {
                x0 = -SceneStructures.Matrix3ww.rear; x1 = SceneStructures.Matrix3ww.front
                if let wall = SceneStructures.Matrix3ww.wall(item, entry) {
                    y1 = Double(wall.cols) * SceneStructures.Matrix3ww.panel / 2; y0 = -y1
                }
            }
            // Belka LED pionowo (u533): od tyłu wsporników do soczewek, w poprzek — stopka wspornika; na statywie — ze sztycą za belką.
            let mount = FixtureAim.mount(item.params)
            if FixtureAim.kind(item.params["type"]?.string) == "bar", mount == "upright" || mount == "stand" {
                let b = SceneStructures.Bar.uprightBounds(size.d, size.h)
                x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
                if mount == "stand" { x0 = Swift.min(x0, SceneStructures.Bar.standOffset(size.h) - SceneStand.poleHalf) }
            }
        case .speaker:
            // Meyer Sound: obrys skrzyń, ramy i uchwytów z olinowania (`VisualizationMeyer.swift`).
            if let rig = SceneMeyer.rig(item, entry) {
                x0 = rig.x0; x1 = rig.x1; y0 = -rig.half; y1 = rig.half
            } else if SceneSpeakerLay.laid(item, entry) {
                // KS212C na boku (u443): w poprzek — wysokość skrzyni stojącej.
                y0 = -size.h / 2; y1 = size.h / 2
            }
        default:
            break
        }
        let t = item.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        let corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)].map { lx, ly in
            CGPoint(x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c)
        }
        return .polygon(corners)
    }

    static func top(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Double {
        let size = entry?.size ?? defaultSize
        switch item.kind {
        case .stage: return item.number("height", 0.4)
        case .led_wall: return item.z + item.number("rows", 5) * size.h
        case .truss:
            if let corner = SceneTower.corner(item) { return item.z + SceneTower.cornerBounds(corner, SceneTower.cornerPlane(item)).z1 }
            return SceneTower.isTower(item) ? item.z + SceneTower(item.params, cardLength: size.d).height : item.z + size.w / 2
        case .lift: return item.number("height", 3.35)
        case .speaker:
            // Meyer Sound: góra brył, ramy i uchwytów z olinowania (`VisualizationMeyer.swift`); sztyca w gnieździe (u438) — jej wierzch.
            let top: Double
            if let rig = SceneMeyer.rig(item, entry) {
                top = item.z + rig.z1
            } else if SceneSpeakerLay.laid(item, entry), let laid = ScenePole.stackTop(item, entry) {
                top = item.z + laid
            } else {
                top = item.params["stack"]?.string == "flown" ? item.z : item.z + item.number("count", 1) * size.h
            }
            if let pole = ScenePole.pole(item, entry) { return Swift.max(top, item.z + pole.top) }
            return top
        case .fixture:
            // Portman P1 / P2 EVO (u439): wysokość z rysunku producenta (P2 stojąca — z podstawą i przedłużką z zestawu); A.leda
            // B-EYE K10 (u470) — z rysunku Claypaky, z pochyleniem głowicy; RevueLED 150 Profile (u531) — z pochyleniem, z dźwigniami
            // noży.
            let mount = item.params["mount"]?.string ?? "standing"
            let retro = FixtureAim.kind(item.params["type"]?.string) == "retro"
            let portman = retro ? SceneStructures.portmanHeight(SceneStructures.portman(entry), mount: mount) : nil
            let tilt = SceneLights.aim(item).tilt
            var beeEye: Double? = nil
            if let head = headModel(item, entry) {
                beeEye = SceneStructures.headModelHeight(head, tilt)
            } else if isBeeEye(item, entry) {
                beeEye = SceneStructures.BeeEye.top(tilt: tilt)
            } else if isBsw(item, entry) {
                beeEye = SceneStructures.Bsw350.top(tilt: tilt)
            } else if isRevue(item, entry) {
                beeEye = SceneStructures.Revue150.top(tilt: tilt)
            } else if isMatrix(item, entry) {
                beeEye = SceneStructures.Matrix3ww.top(tilt: tilt)
            }
            // Ściana z paneli Matrix (u534): stojąca — spód na wysokości elementu, wisząca — wierzch.
            if let wall = SceneStructures.Matrix3ww.wall(item, entry) {
                return mount == "hanging" ? item.z : item.z + Double(wall.rows) * SceneStructures.Matrix3ww.panel
            }
            // Belka LED pionowo (u533): stojąca — od pokrętła do pokrętła; na statywie wisi od wierzchu sztycy (`item.z`).
            if FixtureAim.kind(item.params["type"]?.string) == "bar" {
                let bar = FixtureAim.mount(item.params)
                if bar == "upright" { return item.z + SceneStructures.Bar.uprightHeight(size.w) }
                if bar == "stand" { return item.z }
            }
            return mount == "hanging" ? item.z : item.z + (portman ?? beeEye ?? size.h)
        case .table_round, .table_rect: return 0.76
        case .dance_floor: return 0.01
        case .buffet: return item.number("height", 0.9) + SceneTableware.buffetTop(item.params)
        case .seating: return 0.9
        case .decor: return item.z + item.number("height", 1)
        case .composition: return item.z + (item.decor.map { SceneDecor.info($0).height } ?? 0.5)
        case .column: return 0
        case .window: return item.number("sill", 0.9) + item.number("height", 1.5)
        case .door: return item.number("height", 2.1)
        case .audience: return AudienceKind.of(item).ear
        case .speaker_line: return 0
        // Kula lustrzana (u452): wysokość elementu to punkt zawieszenia (wierzch silnika).
        case .mirror_ball: return item.z
        case .stanchion: return item.z + SceneStructures.Stanchion.height
        case .furniture: return item.z + SceneFurniture.of(item, entry).h
        case .attraction: return item.z + SceneAttractions.top(SceneAttractions.of(item, entry))
        case .scenery: return item.z + SceneScenery.top(SceneScenery.of(item))
        // Plakat (u557): wysokość elementu to górna krawędź (obejma na statywie wystaje 5 mm).
        case .banner: return item.z + SceneBanner.topExtra(SceneBanner.of(item))
        case .person: return item.z + ScenePeople.bounds(ScenePeople.of(item)).top
        case .dancers: return item.z + SceneDancers.top(SceneDancers.of(item))
        // Stół Gravity FDJT 01 (u560): blat z półkami, urządzeniami i laptopem (wysokość blatu z ustawień, nie z karty).
        case .dj_booth: return item.z + (SceneStructures.djBoothLook(entry) == "gravity" ? SceneDjDesk.top(SceneDjDesk.of(item)) : size.h)
        case .tv: return item.z + SceneStructures.Tv.top(SceneStructures.Tv.of(item, entry))
        case .projection_screen: return item.z
        default: return item.z + size.h
        }
    }

    /// Kula lustrzana (u452, jak `mirrorBallDiameter` w CRM): średnica z karty (największy wymiar), bez karty — z parametru (domyślnie 50 cm).
    static let mirrorBallLimits = (min: 0.1, max: 1.5)
    static func mirrorBallDiameter(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Double {
        let d = entry?.size.map { Swift.max($0.w, $0.d, $0.h) } ?? item.number("diameter", 0.5)
        return Swift.min(mirrorBallLimits.max, Swift.max(mirrorBallLimits.min, d))
    }
    /// Silnik kuli (u452, jak `mirrorBallMotorOf` w CRM): z parametru `motor` (domyślnie jest), rodzaj ze średnicy.
    static func mirrorBallMotor(_ item: SceneItem, diameter: Double) -> SceneStructures.MirrorBall.Motor? {
        SceneStructures.MirrorBall.motor(diameter, on: item.params["motor"]?.bool != false)
    }
    /// Łańcuch kuli (u555, jak `mirrorBallChainOf` w CRM): parametr `chain` [m], 0–5 m (domyślnie 0 — kula tuż pod silnikiem).
    static func mirrorBallChain(_ item: SceneItem) -> Double {
        let v = item.number("chain", 0)
        return v.isFinite ? Swift.min(SceneStructures.MirrorBall.chainMax, Swift.max(0, v)) : 0
    }

    /// Krzesła bloku w rzędach w układzie elementu (jak `seatingChairs` w CRM): pierwszy rząd w x = 0, kolejne do tyłu,
    /// miejsca w poprzek z przejściem w środku; łuk — rzędy na okręgach wokół punktu przed blokiem, przodem do niego.
    static func seatingChairs(_ item: SceneItem) -> [(lx: Double, ly: Double, face: Double)] {
        let rows = max(1, Int(item.number("rows", 8).rounded()))
        let seats = max(1, Int(item.number("seats", 12).rounded()))
        let w = item.number("chair_width", 0.5), pitch = item.number("row_pitch", 0.9)
        let aisle = item.number("aisle", 0), curve = item.number("curve", 0)
        let left = aisle > 0 ? (seats + 1) / 2 : seats
        func lateral(_ k: Int) -> Double {
            if aisle <= 0 { return (Double(seats - 1) / 2 - Double(k)) * w }
            return k < left ? aisle / 2 + w / 2 + Double(left - 1 - k) * w : -(aisle / 2 + w / 2 + Double(k - left) * w)
        }
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        var out: [(lx: Double, ly: Double, face: Double)] = []
        for r in 0..<rows {
            for k in 0..<seats {
                let s = lateral(k)
                if curve > 0 {
                    let radius = curve + Double(r) * pitch
                    let a = s / radius
                    let lx = curve - radius * cos(a), ly = radius * sin(a)
                    out.append((r3(lx), r3(ly), normalize(atan2(-ly, curve - lx) * 180 / .pi)))
                } else {
                    out.append((r3(-Double(r) * pitch), r3(s), 0))
                }
            }
        }
        return out
    }

    /// Punkt w układzie elementu (x — w przód, y — w lewo).
    private static func local(_ item: SceneItem, _ x: Double, _ y: Double) -> (lx: Double, ly: Double) {
        let t = item.rotation * .pi / 180
        let dx = x - item.x, dy = y - item.y
        return (dx * cos(t) + dy * sin(t), -dx * sin(t) + dy * cos(t))
    }

    /// Wysokość powierzchni pod punktem (stoły, bufety, scena, dekoracje); 0 — podłoga (jak `surfaceTop` w CRM).
    static func surfaceTop(_ x: Double, _ y: Double, items: [SceneItem], except: String? = nil) -> Double {
        var top = 0.0
        for item in items where item.id != except {
            let (lx, ly) = local(item, x, y)
            var h: Double?
            switch item.kind {
            case .table_round:
                if hypot(lx, ly) <= item.number("diameter", 1.8) / 2 { h = tableHeight }
            case .table_rect:
                if abs(lx) <= item.number("width", 0.8) / 2 && abs(ly) <= item.number("length", 1.8) / 2 { h = tableHeight }
            case .buffet:
                if abs(lx) <= item.number("width", 0.8) / 2 && abs(ly) <= item.number("length", 2.4) / 2 { h = item.number("height", 0.9) }
            case .stage:
                if lx <= 0 && lx >= -item.number("depth", 4) && abs(ly) <= item.number("width", 6) / 2 { h = item.number("height", 0.4) }
            case .decor:
                let inside = item.params["shape"]?.string == "cylinder"
                    ? hypot(lx, ly) <= max(item.number("width", 1), item.number("depth", 1)) / 2
                    : abs(lx) <= item.number("depth", 1) / 2 && abs(ly) <= item.number("width", 1) / 2
                if inside { h = item.z + item.number("height", 1) }
            case .truss:
                // Wierzch narożnika (u526): nad węzłem (29 × 29 cm); wieży (u430): płyta 31 × 31 cm albo przekrój kratownicy (29 × 29 cm).
                if let corner = SceneTower.corner(item) {
                    let half = SceneStructures.cornerSection / 2
                    if abs(lx) <= half && abs(ly) <= half { h = item.z + SceneTower.cornerBounds(corner, SceneTower.cornerPlane(item)).z1 }
                } else if SceneTower.isTower(item) {
                    let tower = SceneTower(item.params)
                    let half = (tower.top ? SceneStructures.trussTopPlate.side : 0.29) / 2
                    if abs(lx) <= half && abs(ly) <= half { h = item.z + tower.height }
                }
            default:
                break
            }
            if let h, h > top { top = h }
        }
        return (top * 1000).rounded() / 1000
    }

    /// Okno / drzwi przy najbliższej ścianie do `maxDistance` m: punkt na ścianie i kierunek prostopadły (jak `snapToWall`).
    static func snapToWall(_ x: Double, _ y: Double, walls: [Double], maxDistance: Double = 0.8) -> (x: Double, y: Double, rotation: Double)? {
        var best: (x: Double, y: Double, rotation: Double, d: Double)?
        var i = 0
        while i + 3 < walls.count {
            let ax = walls[i], ay = walls[i + 1], bx = walls[i + 2], by = walls[i + 3]
            i += 4
            let vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy
            guard len2 > 1e-9 else { continue }
            let t = max(0, min(1, ((x - ax) * vx + (y - ay) * vy) / len2))
            let px = ax + vx * t, py = ay + vy * t
            let d = hypot(x - px, y - py)
            if d <= maxDistance, best.map({ d < $0.d }) ?? true {
                best = ((px * 1000).rounded() / 1000, (py * 1000).rounded() / 1000, normalize(atan2(vy, vx) * 180 / .pi + 90), d)
            }
        }
        return best.map { ($0.x, $0.y, $0.rotation) }
    }

    static func contains(_ shape: SceneShape, _ p: CGPoint) -> Bool {
        switch shape {
        case .circle(let center, let radius, _):
            return hypot(p.x - center.x, p.y - center.y) <= radius
        case .polygon(let pts):
            var inside = false
            var j = pts.count - 1
            for i in 0..<pts.count {
                let a = pts[i], b = pts[j]
                if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { inside.toggle() }
                j = i
            }
            return inside
        }
    }

    static func reach(_ shape: SceneShape, from center: CGPoint) -> Double {
        switch shape {
        case .circle(_, let radius, _): return radius
        case .polygon(let pts): return pts.map { hypot($0.x - center.x, $0.y - center.y) }.max() ?? 0.5
        }
    }

    /// Nowy element (jak `newSceneItem` w CRM): parametry domyślne rodzaju i sprzętu.
    static func newItem(_ kind: SceneKind, at point: CGPoint, rotation: Double, entry: SceneCatalogItem?, stageHeight: Double, preset: String? = nil) -> SceneItem {
        var params: [String: SceneParam] = [:]
        var z = 0.0
        var name = entry?.catalog.name ?? kind.label
        switch kind {
        case .stage:
            let deck = entry?.catalog.size ?? SceneSize(w: 1, d: 2, h: 0.09)
            params["width"] = .number(max(1, (6 / deck.w).rounded()) * deck.w)
            params["depth"] = .number(max(1, (4 / deck.d).rounded()) * deck.d)
            params["height"] = .number(0.4)
            params["cover"] = .text(SceneStage.Cover.skirt.rawValue)
            params["cover_sides"] = .text(SceneStage.Sides.three.rawValue)
            name = "Scena"
        case .stairs: params["steps"] = .number(SceneStage.stairsSteps)
        case .led_wall: params["cols"] = .number(8); params["rows"] = .number(5); z = stageHeight; name = "Ekran LED"
        case .truss:
            // Narożnik (u526): Corner Box albo L 90° (poziomo) na wysokości kratownicy — karta z magazynu albo bez karty.
            // Wieża (u430): jeden odcinek z karty na podstawie aluminiowej 60 × 60 cm (kartę podstawy dokłada edytor).
            if let corner = SceneTower.cornerFromPreset(preset) {
                params["corner"] = .text(corner)
                z = 3.5
                name = entry?.catalog.name ?? SceneTower.cornerLabel(corner)
            } else if preset == "tower" {
                params["upright"] = .flag(true)
                if let entry, let length = SceneTower.segmentLength(entry.catalog) {
                    params[SceneStructures.towerSegmentKey(length)] = .number(1)
                }
                params["base"] = .text("alu60")
                name = "Wieża z kratownicy"
            } else {
                params["count"] = .number(4); z = 3.5; name = "Kratownica"
            }
        case .lift: params["height"] = .number(3.35)
        case .fixture:
            let mount = entry?.defaults["mount"] ?? "standing"
            params["type"] = .text(entry?.defaults["type"] ?? "moving_head")
            params["mount"] = .text(mount)
            z = mount == "hanging" ? 3.35 : stageHeight
        case .speaker:
            // Ustawienie domyślne z karty, gdy dozwolone (u440: subwoofer nie staje na statywie).
            let wanted = entry?.defaults["stack"] ?? "ground"
            let stack = SceneSubwoofer.allowed(entry?.catalog).contains(where: { $0.value == wanted }) ? wanted : "ground"
            params["count"] = .number(1); params["stack"] = .text(stack)
            z = stack == "stand" ? 1.8 : 0
        case .table_round: params["diameter"] = .number(1.8); params["seats"] = .number(10); name = "Stół"
        case .table_rect:
            params["length"] = .number(1.8); params["width"] = .number(0.8); params["seats_per_side"] = .number(3); params["sides"] = .number(2)
            name = "Stół prostokątny"
        case .dance_floor: params["length"] = .number(6); params["width"] = .number(6); name = "Parkiet"
        case .buffet:
            params = ["length": .number(2.4), "width": .number(0.8), "height": .number(0.9), "dishes": .number(3), "dish_shape": .text("rect")]
            name = "Bufet"
        case .seating:
            params = ["rows": .number(8), "seats": .number(12), "chair_width": .number(0.5), "row_pitch": .number(0.9), "aisle": .number(1.2), "curve": .number(0)]
            name = "Krzesła"
        case .decor:
            let d = DecorPreset.all.first { $0.id == preset } ?? DecorPreset.all[DecorPreset.all.count - 1]
            params = ["shape": .text(d.shape), "width": .number(d.width), "depth": .number(d.depth), "height": .number(d.height),
                      "color": .text(d.color), "preset": .text(d.id)]
            name = d.label
        case .column: params = ["shape": .text("box"), "width": .number(0.4), "depth": .number(0.4)]; name = "Słup"
        case .window: params = ["width": .number(1.5), "height": .number(1.5), "sill": .number(0.9)]; name = "Okno"
        case .door: params = ["width": .number(1), "height": .number(2.1)]; name = "Drzwi"
        case .audience: params = ["length": .number(10), "width": .number(8), "ear": .text("seated")]; name = "Widownia"
        case .speaker_line: params = ["length": .number(8)]; name = "Linia głośników"
        case .mirror_ball:
            // Kula lustrzana (u452): wisi z silnikiem, punkt zawieszenia jak urządzenie wiszące (3,35 m); bez karty — 50 cm.
            if entry?.catalog.size == nil { params["diameter"] = .number(0.5) }
            params["motor"] = .flag(true)
            z = 3.35
            if entry == nil { name = "Kula lustrzana" }
        case .furniture:
            // Meble sceniczne i parawany (u471): rodzaj z karty magazynu albo z gotowego wpisu palety (sofa — 2 albo 3 miejsca).
            let ready = SceneFurniture.presets.first { $0.id == preset }
            let type = SceneFurniture.cardType(entry?.catalog) ?? ready?.kind ?? .chair
            params["type"] = .text(type.rawValue)
            if type == .sofa { params["seats"] = .number(Double(ready?.seats ?? 3)) }
            if type == .screen { params["style"] = .text((SceneFurniture.cardStyle(entry?.catalog) ?? .frame).rawValue) }
            z = stageHeight
            if entry == nil { name = ready?.label ?? "Mebel" }
        case .attraction:
            // Atrakcje (u477): rodzaj z karty magazynu albo z wpisu palety; wymiary z karty albo typowe, ustawienia — domyślne.
            let type = SceneAttractions.cardType(entry?.catalog) ?? preset.flatMap(SceneAttractions.Kind.init(rawValue:)) ?? .roulette
            params["type"] = .text(type.rawValue)
            z = 0
            if entry == nil { name = type.label }
        case .scenery:
            // Scenografia (u523): kształt i strona z wpisu palety (`gatsby-b2:left`); góra nad ekranem — na wysokości boków (3 m).
            let chosen = SceneScenery.preset(preset) ?? (piece: .b1, side: .left)
            params["piece"] = .text(chosen.piece.rawValue)
            params["side"] = .text(chosen.side.rawValue)
            z = chosen.piece == .top ? SceneScenery.topZ : 0
            name = SceneScenery.label(chosen.piece, chosen.side)
        case .banner:
            // Plakat (u557): 2 × 3 m, mocowanie z wpisu palety; górna krawędź — na najdłuższej sztycy statywu albo 3,2 m podwieszony.
            let mount = SceneBanner.preset(preset) ?? .stands
            params["width"] = .number(SceneBanner.width)
            params["height"] = .number(SceneBanner.height)
            params["mount"] = .text(mount.rawValue)
            z = mount == .stands ? SceneBanner.topStands : SceneBanner.topHanging
            name = "Plakat"
        case .person:
            // Postać (u472): rola z wpisu palety (`rola` albo `rola:female` — kobieta, u476); wzrost i kolory — domyślne (w ustawieniach).
            let key = preset?.split(separator: ":", omittingEmptySubsequences: false).map(String.init) ?? []
            let role = key.first.flatMap(ScenePeople.Role.init(rawValue:)) ?? .vocalist
            let body: ScenePeople.Body = key.count > 1 && key[1] == ScenePeople.Body.female.rawValue ? .female : .male
            params["role"] = .text(role.rawValue)
            if body == .female { params["body"] = .text(body.rawValue) }
            z = stageHeight
            name = role.title(body)
        case .dancers:
            // Bawiący się goście (u559): parkiet 6 × 6 m, 40 osób (udziały par, grup i kobiet — domyślne).
            params = ["count": .number(Double(SceneDancers.countDefault)), "length": .number(SceneDancers.sizeDefault),
                      "width": .number(SceneDancers.sizeDefault)]
            z = 0
            name = "Bawiący się goście"
        case .stanchion:
            // Słupki z kordonem (u454): cztery słupki co 1,4 m, kordon czerwony, słupki złote.
            params = ["count": .number(Double(SceneStructures.Stanchion.countDefault)), "spacing": .number(SceneStructures.Stanchion.spacingDefault),
                      "rope": .text("red"), "post": .text("gold")]
            if entry == nil { name = "Słupki z kordonem" }
        case .tv:
            // Telewizor (u460): na stojaku (do 65" North Bayou, większy — Neomounts), środek ekranu 1,5 m; spoza magazynu — 65".
            let T = SceneStructures.Tv.self
            let own = entry.flatMap { T.cardInches($0.catalog) }
            if own == nil { params["diagonal"] = .number(T.inchesDefault) }
            let inches = own ?? T.inchesDefault
            params["mount"] = .text("stand")
            params["stand"] = .text(inches > T.stand("ava1500").inches.upperBound ? "m1950e" : "ava1500")
            params["height"] = .number(T.heightDefault)
            if entry == nil { name = T.name(inches) }
        case .projection_screen:
            // Ekran zwijany z sufitu (u475): obraz 3 m 16:9, dolna krawędź 1 m nad podłogą, biała kaseta; montaż na suficie — sklep
            // ustawia wysokość sufitu sali.
            let R = SceneRollScreen.self
            params = ["width": .number(R.widthDefault), "format": .text("16:9"), "bottom": .number(R.bottomDefault), "casing": .text("white")]
            z = 3
            name = "Ekran zwijany"
        default: break
        }
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16)
        return SceneItem(id: String(id), kind: kind, name: String(name.prefix(120)), equipmentId: entry?.equipmentId,
                         x: (point.x * 1000).rounded() / 1000, y: (point.y * 1000).rounded() / 1000, z: z,
                         rotation: normalize(rotation), tilt: 0, params: params)
    }

    /// Kompozycja dekoracji w punkcie (na stole — `z` to wysokość blatu), jak `newCompositionItem` w CRM.
    static func newComposition(_ config: DecorConfig, name: String, at point: CGPoint, rotation: Double, z: Double, library: String? = nil) -> SceneItem {
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16)
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        var params: [String: SceneParam] = [:]
        if let library, UUID(uuidString: library) != nil { params["library"] = .text(library) }
        return SceneItem(id: String(id), kind: .composition, name: String((trimmed.isEmpty ? config.base.name : trimmed).prefix(120)), equipmentId: nil,
                         x: (point.x * 1000).rounded() / 1000, y: (point.y * 1000).rounded() / 1000, z: (z * 1000).rounded() / 1000,
                         rotation: normalize(rotation), tilt: 0, params: params, decor: config)
    }

    static func seats(_ items: [SceneItem]) -> (tables: Int, seats: Int) {
        var tables = 0, seats = 0
        for item in items {
            if item.kind == .table_round { tables += 1; seats += Int(item.number("seats", 0)) }
            if item.kind == .table_rect { tables += 1; seats += Int(item.number("seats_per_side", 0) * item.number("sides", 2)) }
            if item.kind == .seating { seats += Int(item.number("rows", 8).rounded()) * Int(item.number("seats", 12).rounded()) }
        }
        return (tables, seats)
    }

    /// Sala z sal lokalizacji (jak `roomFromLocationRooms` w CRM): jedna — jej wymiary; kilka — obok siebie (długość
    /// najdłuższej, szerokości zsumowane), wysokość najniższa znana; `nil` — żadna nie ma długości i szerokości.
    static func room(from rooms: [VisualizationLocationRoom]) -> SceneRoom? {
        let sized = rooms.filter(\.sized)
        guard !sized.isEmpty else { return nil }
        let heights = rooms.compactMap(\.height).filter { $0 > 0 }
        func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { min(hi, max(lo, (v * 100).rounded() / 100)) }
        return SceneRoom(length: clamp(sized.compactMap(\.length).max() ?? 0, 2, 300),
                         width: clamp(sized.compactMap(\.width).reduce(0, +), 2, 300),
                         height: clamp(heights.min() ?? SceneRoom.defaultCeiling, 2, 40),
                         rooms: Array(rooms.map(\.name).filter { !$0.isEmpty }.prefix(20)))
    }

    /// Wysokość sali: najniższa z wybranych części rzutu, sala z wymiarów albo domyślna (jak `sceneCeiling` w CRM).
    /// Zakres sali: linie rzutu, obrysy części rzutu albo sala z wymiarów (jak `venueBounds` w CRM).
    static func venueBounds(lines: PlanLinesFile?, plan: VisualizationPlan?, room: SceneRoom?) -> CGRect? {
        if let z = lines?.zakres, z.count == 4 { return CGRect(x: z[0], y: z[1], width: z[2] - z[0], height: z[3] - z[1]) }
        let pts = (plan?.parts ?? []).flatMap(\.outline).filter { $0.count > 1 }
        if let x0 = pts.map({ $0[0] }).min(), let x1 = pts.map({ $0[0] }).max(), let y0 = pts.map({ $0[1] }).min(), let y1 = pts.map({ $0[1] }).max() {
            return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
        }
        return room?.bounds
    }

    static func ceiling(_ plan: VisualizationPlan?, chosen: [String], room: SceneRoom?) -> Double {
        if let plan, !plan.parts.isEmpty {
            let heights = plan.parts.filter { chosen.isEmpty || chosen.contains($0.name) }.compactMap(\.heightM).filter { $0 > 0 }
            return heights.min() ?? SceneRoom.defaultCeiling
        }
        return room?.height ?? SceneRoom.defaultCeiling
    }

    /// Sprzęt w scenie: ile sztuk (skrzynie, kabinety, odcinki, podesty) — jak `sceneEquipmentCounts` w CRM.
    static func counts(_ items: [SceneItem], _ catalog: [String: SceneCatalogItem]) -> [SceneEquipmentCount] {
        var counts: [String: Int] = [:]
        for item in items {
            // Kompozycja: wazon / świecznik i pióra z magazynu.
            if item.kind == .composition, let decor = item.decor {
                for line in SceneDecor.bom(decor) { counts[line.equipmentId, default: 0] += line.count }
                continue
            }
            // Nakrycie stołu: podkładki pod talerz i kieliszki do szampana z magazynu — po sztuce na miejsce (u402).
            for line in SceneTableware.warehouse(item) { counts[line.equipmentId, default: 0] += line.count }
            // Stojak telewizora z magazynu (u460) — także pod telewizorem spoza magazynu.
            if let stand = SceneStructures.Tv.standCard(item) { counts[stand, default: 0] += 1 }
            // Atrakcje (u477): koło na stole do ruletki, lampa i czasza przy fotolustrze.
            for card in SceneAttractions.cards(item) { counts[card, default: 0] += 1 }
            // Statyw pod urządzeniem (u529): płyta (raz na płytę — drugie urządzenie stoi na płycie pierwszego) i sztyca.
            for card in SceneStand.warehouse(item, items) { counts[card, default: 0] += 1 }
            // Statywy plakatu (u557): płyta, sztyca i przedłużka na każdy statyw.
            for card in SceneBanner.warehouse(item) { counts[card, default: 0] += 1 }
            // Spadająca gwiazda (u558): cały dekor albo gwiazda, ogon i dwie podstawy.
            for card in SceneFallingStar.warehouse(item) { counts[card, default: 0] += 1 }
            // Stół Gravity FDJT 01 (u560): kontroler albo mikser i dwa gramofony na blacie.
            for card in SceneDjDesk.warehouse(item) { counts[card, default: 0] += 1 }
            guard let id = item.equipmentId else { continue }
            // Wieża (u430): odcinki różnej długości i podstawa — każda karta osobno.
            // Kratownica pozioma (u535): odcinki różnej długości (bez nich — `count` sztuk karty).
            if item.kind == .truss, SceneTower.corner(item) == nil {
                let cardLength = catalog[id]?.catalog.size?.d
                let lines = SceneTower.isTower(item) ? SceneTower.warehouse(item, cardLength: cardLength) : SceneTower.lineWarehouse(item, cardLength: cardLength)
                for line in lines { counts[line.equipmentId, default: 0] += line.count }
                continue
            }
            var n = 1.0
            switch item.kind {
            case .speaker: n = item.number("count", 1)
            case .led_wall: n = item.number("cols", 8) * item.number("rows", 5)
            // Narożnik (u526) — sztuka karty (odcinki w linii i wieża — wyżej).
            case .truss: n = 1
            // Słupki z kordonem (u454): każdy słupek z kordonem — sztuka karty.
            case .stanchion: n = Double(SceneStructures.Stanchion.of(item).count)
            // Ściana z paneli Matrix (u534) — każdy panel.
            case .fixture: n = Double(SceneStructures.Matrix3ww.units(item, catalog[id]?.catalog))
            case .stage:
                let deck = catalog[id]?.catalog.size ?? SceneSize(w: 1, d: 2, h: 0.09)
                n = (item.number("width", 6) / deck.w).rounded() * (item.number("depth", 4) / deck.d).rounded()
            default: break
            }
            counts[id, default: 0] += Int(n)
        }
        return counts.map { SceneEquipmentCount(id: $0.key, name: catalog[$0.key]?.catalog.name ?? "Sprzęt", count: $0.value, owned: catalog[$0.key]?.catalog.quantityOwned) }
            .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
    }
}

struct SceneEquipmentCount: Identifiable, Equatable { let id: String; let name: String; let count: Int; let owned: Int? }

// MARK: Bryły 3D (jak `sceneItemSolids` w CRM, `visualizationSolids.ts`)

/// Bryła elementu w układzie rzutu: środek (z — wysokość środka), wymiary (wzdłuż kierunku, w poprzek, wysokość; walec —
/// średnica, średnica, wysokość), kierunek przodu i pochylenie przodu w dół w stopniach.
struct SceneSolid: Equatable {
    enum Shape { case box, cylinder }
    let shape: Shape
    let x: Double, y: Double, z: Double
    let forward: Double, lateral: Double, height: Double
    let yaw: Double
    let pitch: Double
    let color: NSColor
    let opacity: Double
    /// Siatka kompozycji dekoracji: część `meshPart` z `SceneDecor.parts` dla elementu w `origin` (układ rzutu) obróconego o `yaw`;
    /// środek i wymiary to wtedy prostopadłościan obejmujący siatkę (zaznaczanie, wysokość).
    var meshKey: String? = nil
    var meshPart = 0
    var origin: SIMD3<Double>? = nil
    /// Skala siatki we wszystkich osiach (u559: wzrost bawiącego się gościa), domyślnie 1.
    var meshScale = 1.0
    /// Część bryły bez znaczenia dla pokrycia (dalsze części skrzyni Meyer Sound, rama, łączniki) — nie jest osobną skrzynią.
    var detail = false
}

extension SceneGeometry {
    static let tableHeight = 0.76
    private static let cloth = NSColor(red: 0.957, green: 0.945, blue: 0.918, alpha: 1)
    private static let dish = NSColor(red: 0.72, green: 0.75, blue: 0.78, alpha: 1)
    /// Strefa stojąca (powierzchnia predykcji 1,7 m).
    static let standing = NSColor(red: 0.94, green: 0.55, blue: 0.0, alpha: 1)

    /// Spód statywu Gravity (u445, jak `standSupport` w CRM): urządzenie albo głośnik na statywie nad podwyższeniem (scena, podest
    /// z dekoracji, stół, bufet) — statyw stoi na jego wierzchu (`surfaceTop`), a nie przebija go od podłogi; 0 — podłoga (także gdy
    /// wierzch nie jest co najmniej 10 cm pod spodem urządzenia). Argument `support` w `solids`.
    static func standSupport(_ item: SceneItem, _ items: [SceneItem]) -> Double {
        // Plakat na statywach (u557): płyty na podwyższeniu pod środkiem plakatu, gdy jest niżej niż sztyca.
        if item.kind == .banner {
            guard !SceneBanner.stands(SceneBanner.of(item)).isEmpty else { return 0 }
            let top = surfaceTop(item.x, item.y, items: items, except: item.id)
            return top > 0 && top < item.z - 1 ? top : 0
        }
        let onStand = (item.kind == .fixture && item.params["mount"]?.string == "stand")
            || (item.kind == .speaker && item.params["stack"]?.string == "stand")
        guard onStand else { return 0 }
        // Na płycie innego urządzenia (u529): płyta leży tam, gdzie płyta gospodarza.
        if let shared = SceneStand.host(item, items) { return standSupport(shared.host, items) }
        let top = surfaceTop(item.x, item.y, items: items, except: item.id)
        return top > 0 && top < item.z - 0.1 ? top : 0
    }

    /// Bryły elementu; `stairsCover` (u458) — obicie schodów jak scena, przy której stoją (`SceneStage.stairsCover`); `plate` (u529,
    /// `SceneStand.plate`) — `false`: urządzenie na płycie innego, pod nim sama sztyca od gniazda.
    static func solids(_ item: SceneItem, _ entry: SceneCatalogEntry?, ceiling: Double = SceneRoom.defaultCeiling, support: Double = 0,
                       stairsCover: SceneStructures.StairsCover? = nil, plate: Bool = true) -> [SceneSolid] {
        let size = entry?.size ?? defaultSize
        let color = NSColor(item.kind.color)
        let t = item.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        var out: [SceneSolid] = []
        func add(_ shape: SceneSolid.Shape, _ lx: Double, _ ly: Double, _ lz: Double, _ sx: Double, _ sy: Double, _ sz: Double,
                 _ fill: NSColor? = nil, yaw: Double = 0, pitch: Double = 0, opacity: Double = 1) {
            guard sx > 0, sy > 0, sz > 0 else { return }
            out.append(SceneSolid(shape: shape, x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c, z: lz,
                                  forward: sx, lateral: sy, height: sz, yaw: item.rotation + yaw, pitch: pitch,
                                  color: fill ?? color, opacity: opacity))
        }
        /// Siatki konstrukcji albo urządzenia (`SceneStructures`) w punkcie lx, ly układu elementu, z = lz: każda część z ramką
        /// zaznaczania z zakresu swojej siatki; pierwsza część główna, reszta — `detail` (`attached` — wszystkie, np. statyw pod
        /// urządzeniem).
        /// `opacity` — krycie części (np. plexi stanowiska DJ, u450).
        func parts(_ list: [StructureMesh], _ lx: Double, _ ly: Double, _ lz: Double, attached: Bool = false,
                   opacity: (StructureMesh) -> Double = { _ in 1 }) {
            let origin = SIMD3(item.x + lx * c - ly * s, item.y + lx * s + ly * c, lz)
            for (index, part) in list.enumerated() {
                let mx = (part.min.x + part.max.x) / 2, my = (part.min.y + part.max.y) / 2
                out.append(SceneSolid(shape: .box, x: origin.x + mx * c - my * s, y: origin.y + mx * s + my * c,
                                      z: lz + (part.min.z + part.max.z) / 2, forward: part.max.x - part.min.x,
                                      lateral: part.max.y - part.min.y, height: part.max.z - part.min.z, yaw: item.rotation, pitch: 0,
                                      color: part.mesh.color, opacity: opacity(part), meshKey: part.mesh.key, origin: origin,
                                      detail: attached || index > 0))
            }
        }
        /// Siatki nakrycia stołu (`SceneTableware`: krzesło albo nakrycie miejsca) w punkcie lx, ly, lz układu elementu, obrócone
        /// o `face` (kierunek przodu względem elementu); kolor i krycie części z jej roli i ustawień stołu albo rzędów krzeseł.
        func tableware(_ list: [StructureMesh], _ dress: TableDressing, _ lx: Double, _ ly: Double, _ lz: Double, _ face: Double) {
            let origin = SIMD3(item.x + lx * c - ly * s, item.y + lx * s + ly * c, lz)
            let yaw = item.rotation + face
            let cy = cos(yaw * .pi / 180), sy = sin(yaw * .pi / 180)
            for part in list {
                guard let look = SceneTableware.look(dress, SceneTableware.role(part.mesh.key)) else { continue }
                let mx = (part.min.x + part.max.x) / 2, my = (part.min.y + part.max.y) / 2
                out.append(SceneSolid(shape: .box, x: origin.x + mx * cy - my * sy, y: origin.y + mx * sy + my * cy,
                                      z: lz + (part.min.z + part.max.z) / 2, forward: part.max.x - part.min.x,
                                      lateral: part.max.y - part.min.y, height: part.max.z - part.min.z, yaw: yaw, pitch: 0,
                                      color: NSColor(hex: look.color) ?? .gray, opacity: look.opacity, meshKey: part.mesh.key, origin: origin,
                                      detail: true))
            }
        }
        /// Stół z nakryciem (u402): obrus do ziemi, ze zwisem 30 cm (nogi stołu widać pod obrusem) albo blat bez obrusa; przy każdym
        /// miejscu krzesło (`chairAt`) i nakrycie od krawędzi stołu (`edgeAt`) przodem do stołu (`face`).
        func table(round: Bool, width: Double, length: Double, dress: TableDressing, seats: [TableSeat]) {
            let shape: SceneSolid.Shape = round ? .cylinder : .box
            let clothColor = NSColor(hex: dress.clothColor) ?? cloth
            switch dress.cloth {
            case .floor:
                add(shape, 0, 0, tableHeight / 2, width, length, tableHeight, clothColor)
            case .drop, .bare:
                if dress.cloth == .drop {
                    add(shape, 0, 0, tableHeight - SceneTableware.drop / 2 + 0.001, width + 0.02, length + 0.02, SceneTableware.drop + 0.002, clothColor)
                } else {
                    add(shape, 0, 0, tableHeight - 0.015, width, length, 0.03, NSColor(hex: SceneTableware.top) ?? cloth)
                }
                let r = max(0.1, min(0.35, width / 2 - 0.15)) / 2.0.squareRoot()
                let ax = round ? r : max(0.05, width / 2 - 0.06), ay = round ? r : max(0.05, length / 2 - 0.06)
                let legColor = NSColor(hex: SceneTableware.legs) ?? .darkGray
                for (a, b) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                    add(.box, a * ax, b * ay, (tableHeight - 0.03) / 2, 0.04, 0.04, tableHeight - 0.03, legColor)
                }
            }
            let top = dress.cloth == .drop ? tableHeight + 0.002 : tableHeight
            let chairs = SceneTableware.chairs(dress.chair)
            let place = SceneTableware.place(dress)
            // Serweta przewieszona przez krawędź pod nakryciem i wianek na środku stołu (u473); obrus ze zwisem wystaje 1 cm za blat.
            let drape = SceneTableware.drape(dress, radius: round ? width / 2 : nil, extra: dress.cloth == .drop ? 0.01 : 0)
            for seat in seats {
                tableware(chairs, dress, seat.chairAt.x, seat.chairAt.y, 0, seat.face)
                if !drape.isEmpty { tableware(drape, dress, seat.edgeAt.x, seat.edgeAt.y, top, seat.face) }
                if !place.isEmpty { tableware(place, dress, seat.edgeAt.x, seat.edgeAt.y, top, seat.face) }
            }
            let wreath = SceneTableware.wreath(dress)
            if !wreath.isEmpty {
                for spot in SceneTableware.wreathSpots(round: round, length: length) { tableware(wreath, dress, spot.x, spot.y, top, 0) }
            }
        }
        switch item.kind {
        case .stage:
            // Podesty 1 × 2 m (jak w magazynie, `SceneStage.layout`): rama, sklejka, nogi; obicie z przodu, z boków albo dookoła.
            let layout = SceneStage.layout(item, entry)
            let height = item.number("height", 0.4)
            let frame = layout.thickness
            for deck in layout.decks {
                let fa = deck.along - SceneStage.gap, fc = deck.across - SceneStage.gap
                let rim = min(SceneStage.rim, fa / 4, fc / 4)
                add(.box, deck.lx, deck.ly, height - frame / 2, fa, fc, frame, SceneStage.frameColor)
                add(.box, deck.lx, deck.ly, height - 0.009, fa - 2 * rim, fc - 2 * rim, 0.022, SceneStage.topColor)
                let legH = height - frame
                if legH > 0.005 {
                    for sx in [-1.0, 1.0] {
                        for sy in [-1.0, 1.0] {
                            add(.box, deck.lx + sx * (fa / 2 - 0.05 - SceneStage.leg / 2), deck.ly + sy * (fc / 2 - 0.05 - SceneStage.leg / 2),
                                legH / 2, SceneStage.leg, SceneStage.leg, legH, SceneStage.frameColor)
                        }
                    }
                }
            }
            for panel in SceneStage.coverPanels(item, layout: layout) {
                add(.box, panel.lx, panel.ly, panel.lz, panel.sx, panel.sy, panel.sz, panel.color)
            }
        case .stairs:
            // Schody Alustage SM-04 (u458): moduły z ramy stalowej, stopnie ze sklejki z listwą; najniższy z przodu; obicie jak scena.
            parts(SceneStructures.stairs(w: size.w, d: size.d, h: size.h, steps: item.number("steps", 2), cover: stairsCover), 0, 0, item.z)
        case .led_wall:
            let width = item.number("cols", 8) * size.w, height = item.number("rows", 5) * size.h
            add(.box, -size.d / 2, 0, item.z + height / 2, size.d, width, height)
        case .truss where SceneTower.corner(item) != nil:
            // Narożnik (u526): Corner Box albo L 90° w ułożeniu — środek węzła na wysokości `item.z`.
            parts(SceneStructures.trussCorner(kind: SceneTower.corner(item) ?? "box", plane: SceneTower.cornerPlane(item)), 0, 0, item.z)
        case .truss where SceneTower.isTower(item):
            // Wieża (u430): podstawa na wysokości `item.z`, odcinki pionowo jeden na drugim, płyta 31 × 31 cm na górze.
            let tower = SceneTower(item.params, cardLength: size.d)
            parts(SceneStructures.trussTower(segments: tower.segments, section: size.w, base: tower.base, top: tower.top, foot: tower.foot),
                  0, 0, item.z)
        case .truss:
            // Segmenty (Alustage System Quadro 290: rury, diagonale, złącza stożkowe) wzdłuż osi elementu w poprzek — od u535 różnej
            // długości (od końca po prawej stronie elementu najdłuższe), bez nich — `count` odcinków z karty.
            let segments = SceneTower.line(item.params, cardLength: size.d)
            var along = -segments.reduce(0, +) / 2
            for length in segments {
                parts(SceneStructures.truss(length: length, section: size.w), 0, along + length / 2, item.z)
                along += length
            }
            // Horyzont (u448): tkanina od wierzchu kratownicy do podłogi, za albo przed nią; kolor i fałdy z parametrów (u468).
            if let h = SceneTower.horizon(item, size: size) {
                let top = item.z + h.top
                if h.waves > 0 {
                    parts(SceneStructures.horizon(length: h.length, top: top, thickness: h.thickness, waves: h.waves, amplitude: h.amplitude,
                                                  color: h.color), h.x, 0, 0)
                } else {
                    add(.box, h.x, 0, top / 2, h.thickness, h.length, top, NSColor(hex: h.color))
                }
            }
        case .lift:
            // Work Pro LW 265 D: podpory 1,8 × 1,8 m, 5 sekcji masztu, korba, widły na kratownicę na wysokości `height`.
            parts(SceneStructures.lift(height: item.number("height", 3.35)), 0, 0, 0)
        case .fixture:
            // Głowa ruchoma albo PAR z wymiarów karty; wiszące — pod punktem montażu (`item.z`), stojące — na nim; głowica ustawiona
            // pochyleniem i obrotem (u413). Portman P1 / P2 EVO (u439) — z rysunków producenta, P2 stojąca na podstawie z zestawu. Belka
            // LED (u533): leżąca, pionowo na końcu albo pionowo na statywie — wisi od wierzchu sztycy (`item.z`) przed nią.
            let mount = FixtureAim.mount(item.params)
            // Ściana z paneli Matrix bez pałąków (u534): ten sam panel w każdym miejscu ściany, bez szczelin.
            if let wall = SceneStructures.Matrix3ww.wall(item, entry) {
                for p in SceneStructures.Matrix3ww.wallPanels(wall, mount: item.params["mount"]?.string ?? "standing") {
                    parts(SceneStructures.matrixPanelMeshes(), 0, p.x, item.z + p.y)
                }
            } else {
                parts(SceneStructures.fixture(type: item.params["type"]?.string ?? "moving_head", look: SceneStructures.look(entry), mount: mount,
                                              w: size.w, d: size.d, h: size.h, aim: SceneLights.aim(item), spec: FixtureSpec.of(entry)), 0, 0, item.z)
            }
            // Na statywie Gravity (u416): podstawa WB 431 B i sztyca do spodu urządzenia; na podwyższeniu (u445) — od jego wierzchu. Od u529
            // sztyca z panelu, a na płycie innego urządzenia — sama sztyca od gniazda. Belka LED (u533) — sztyca za belką.
            if item.params["mount"]?.string == "stand" {
                let behind = FixtureAim.kind(item.params["type"]?.string) == "bar" ? SceneStructures.Bar.standOffset(size.h) : 0
                parts(SceneStructures.stand(top: item.z - support, pole: SceneStand.pole(item), withPlate: plate), behind, 0, support, attached: true)
            }
        case .speaker:
            let count = max(1, Int(item.number("count", 1).rounded()))
            // Ustawienie dozwolone dla karty (u440: subwoofer nie stoi na statywie).
            let stack = SceneSubwoofer.stack(item, entry)
            // Statyw Gravity (u416): podstawa WB 431 B, sztyca SP 2332 B albo TLS P 431 do spodu skrzyni; na podwyższeniu (u445) — od jego
            // wierzchu.
            if stack == "stand" && item.z - support > 0.1 {
                parts(SceneStructures.stand(top: item.z - support), 0, 0, support, attached: true)
            }
            // Sztyca w gnieździe na wierzchu stosu (u438): Gravity SP 2332 B albo TLS P 431 od wierzchu górnej skrzyni.
            if let pole = ScenePole.pole(item, entry) { parts(SceneStructures.pole(base: pole.base, top: pole.top), 0, 0, item.z, attached: true) }
            // Skrzynie stosu (u437, od góry): tyłem — obrócone o 180° wokół swojego środka; grono na ramie — zawsze przodem.
            let cabinets: [SpeakerCabinet]? = SceneSpeakerStack.stack(item, entry) != nil
                ? SceneSpeakerStack.cabinets(item.params, count: count) : nil
            if let rig = SceneMeyer.rig(item, entry) {
                out += meyerSolids(item, rig, cabinets: cabinets)
                break
            }
            // Gotowy model z pliku CAD producenta (ULTRA-X40, ART 932-A, SUB 8004-AS) w miejscu każdej skrzyni; ramka z karty.
            // Model stoi dołem na spodzie miejsca skrzyni (nóżki SUB 8004-AS na podłodze), podwieszony — wierzchem pod punktem.
            // KS212C na boku (u443): bryła położona na lewym boku, skrzynie co szerokość skrzyni (nóżki w gniazdach skrzyni niżej).
            let laid = SceneSpeakerLay.laid(item, entry)
            let model: String? = laid ? "QSC-KS212C-side" : SceneLibrary.model(entry)
            let library = model.map { SceneLibrary.meshes($0) } ?? []
            let half: Double = (model.flatMap { SceneLibrary.files[$0]?.h } ?? size.h) / 2
            let step: Double = laid ? SceneStructures.qscKsSide.pitch : size.h
            let lateral: Double = laid ? size.h : size.w
            let tall: Double = laid ? SceneStructures.qscKsSide.height : size.h
            for k in 0..<count {
                let fromTop: Int = stack == "flown" ? k : count - 1 - k
                let back: Bool = cabinets.map { fromTop < $0.count && $0[fromTop].rear } ?? false
                let pitch: Double = back ? -item.tilt : item.tilt
                if library.isEmpty {
                    let z = stack == "flown" ? item.z - (Double(k) + 0.5) * size.h : item.z + (Double(k) + 0.5) * size.h
                    add(.box, 0, 0, z, size.d, size.w, size.h, yaw: back ? 180 : 0, pitch: pitch)
                    continue
                }
                let z: Double = stack == "flown" ? item.z - Double(k) * size.h - half : item.z + Double(k) * step + half
                let yaw: Double = item.rotation + (back ? 180 : 0)
                for (index, mesh) in library.enumerated() {
                    out.append(SceneSolid(shape: .box, x: item.x, y: item.y, z: z, forward: size.d, lateral: lateral, height: tall,
                                          yaw: yaw, pitch: pitch, color: mesh.color, opacity: 1, meshKey: mesh.key,
                                          origin: SIMD3(item.x, item.y, z), detail: index > 0))
                }
            }
        case .table_round:
            let diameter = item.number("diameter", 1.8)
            let seats = max(0, Int(item.number("seats", 10).rounded()))
            let r = diameter / 2 + chairZone / 2
            table(round: true, width: diameter, length: diameter, dress: SceneTableware.dressing(item.params), seats: (0..<seats).map { k -> TableSeat in
                let a = Double(k) / Double(seats) * 360, ar = a * .pi / 180
                return (SIMD2(cos(ar) * r, sin(ar) * r), SIMD2(cos(ar) * diameter / 2, sin(ar) * diameter / 2), a + 180)
            })
        case .table_rect:
            let length = item.number("length", 1.8), width = item.number("width", 0.8)
            let perSide = max(0, Int(item.number("seats_per_side", 3).rounded()))
            let sides = max(0, Int(item.number("sides", 2).rounded()))
            var seats: [TableSeat] = []
            for side in 0..<min(2, sides) {
                let sign = side == 0 ? 1.0 : -1.0
                for k in 0..<perSide {
                    let ly = -length / 2 + (Double(k) + 0.5) * length / Double(perSide)
                    seats.append((SIMD2(sign * (width / 2 + chairZone / 2), ly), SIMD2(sign * width / 2, ly), side == 0 ? 180 : 0))
                }
            }
            table(round: false, width: width, length: length, dress: SceneTableware.dressing(item.params), seats: seats)
        case .dance_floor:
            let length = item.number("length", 6), width = item.number("width", 6)
            // Z nawierzchnią (u407) — płyta w kolorze nawierzchni, wzór albo próbka ze zdjęcia na wierzchu (`floorTop`).
            let surface = SceneFloor.of(item)
            add(.box, length / 2, 0, 0.01, length, width, 0.02, surface.flatMap { NSColor(hex: $0.resolvedColor) },
                opacity: surface == nil ? 0.8 : 1)
        case .prop:
            // Gotowy model z pliku CAD producenta (telewizor Sony FW-85BZ40L, u417): dołem na wysokości elementu, ramka z wymiarów
            // modelu (wymiary na karcie mogą być np. z opakowania).
            if let model = SceneLibrary.model(entry, kind: .prop), let info = SceneLibrary.files[model] {
                let library = SceneLibrary.meshes(model)
                if !library.isEmpty {
                    let z: Double = item.z + info.h / 2
                    for (index, mesh) in library.enumerated() {
                        out.append(SceneSolid(shape: .box, x: item.x, y: item.y, z: z, forward: info.d, lateral: info.w, height: info.h,
                                              yaw: item.rotation, pitch: 0, color: mesh.color, opacity: 1, meshKey: mesh.key,
                                              origin: SIMD3(item.x, item.y, z), detail: index > 0))
                    }
                    break
                }
            }
            add(.box, 0, 0, item.z + size.h / 2, size.d, size.w, size.h)
        case .dj_booth:
            // Stanowisko „na jednej nodze” (u450): blat z kompletem (2 × RP-8000 MK2, DJM-900NXS, DDJ-XP2 na plexi), kolumna, podstawa.
            if SceneStructures.djBoothLook(entry) == "one-leg" {
                parts(SceneStructures.djBooth(w: size.w, d: size.d, h: size.h), 0, 0, item.z) { part in
                    SceneStructures.djBoothPlexi(part) ? SceneStructures.DJBooth.plexiOpacity : 1
                }
            } else if SceneStructures.djBoothLook(entry) == "gravity" {
                // Stół Gravity FDJT 01 (u560): stół z półkami (część główna), laptop i urządzenia na blacie.
                let spec = SceneDjDesk.of(item)
                for part in SceneDjDesk.parts(spec) {
                    parts(SceneDjDesk.meshes(spec, part), 0, 0, item.z + SceneDjDesk.partZ(spec, part), attached: part != .desk)
                }
            } else {
                add(.box, 0, 0, item.z + size.h / 2, size.d, size.w, size.h)
            }
        case .buffet:
            let length = item.number("length", 2.4), width = item.number("width", 0.8), height = item.number("height", 0.9)
            add(.box, 0, 0, height / 2, width, length, height, cloth)
            // Bemary, ekspres do kawy, szklanki i patery z ciastem (u540) — bryły z `SceneTableware`, kolory z ról.
            let dress = SceneTableware.dressing([:])
            for slot in SceneTableware.buffetLayout(item.params) {
                tableware(SceneTableware.buffetWareMeshes(slot.ware, scale: slot.scale, count: slot.count, cols: slot.cols), dress, 0, slot.ly, height, 0)
            }
        case .seating:
            // Krzesła jak przy stołach (u402): rodzaj i kolor z ustawień rzędów.
            let dress = SceneTableware.dressing(item.params)
            let chairs = SceneTableware.chairs(dress.chair)
            for c in seatingChairs(item) { tableware(chairs, dress, c.lx, c.ly, 0, c.face) }
        case .decor:
            let height = item.number("height", 1)
            let fill = item.params["color"]?.string.flatMap { NSColor(hex: $0) } ?? color
            add(item.params["shape"]?.string == "cylinder" ? .cylinder : .box, 0, 0, item.z + height / 2,
                item.number("depth", 1), item.number("width", 1), height, fill)
        case .column:
            add(item.params["shape"]?.string == "cylinder" ? .cylinder : .box, 0, 0, ceiling / 2,
                item.number("depth", 0.4), item.number("width", 0.4), ceiling)
        case .window:
            let height = item.number("height", 1.5)
            add(.box, 0, 0, item.number("sill", 0.9) + height / 2, 0.1, item.number("width", 1.5), height, opacity: 0.55)
        case .door:
            let height = item.number("height", 2.1)
            add(.box, 0, 0, height / 2, 0.12, item.number("width", 1), height)
        case .audience:
            // Powierzchnia predykcji: płaska strefa na podłodze (siedząca — niebieska, stojąca — pomarańczowa).
            add(.box, 0, 0, 0.012, item.number("length", 10), item.number("width", 8), 0.02,
                AudienceKind.of(item) == .standing ? standing : nil, opacity: 0.32)
        case .speaker_line:
            add(.box, 0, 0, 0.02, 0.08, item.number("length", 8), 0.03)
        case .mirror_ball:
            // Kula lustrzana (u452): lusterka, pręt, silnik i łańcuch (u555); punkt zawieszenia na wysokości elementu.
            let d = mirrorBallDiameter(item, entry)
            parts(SceneStructures.mirrorBall(d, motor: mirrorBallMotor(item, diameter: d), chain: mirrorBallChain(item)), 0, 0, item.z)
        case .stanchion:
            // Słupki z kordonem (u454): słupki w rzędzie, kordony między nimi.
            parts(SceneStructures.stanchion(SceneStructures.Stanchion.of(item)), 0, 0, item.z)
        case .furniture:
            // Meble i parawany (u471): bryła z rodzaju, wymiarów (karta albo typowe) i ustawień; spód na wysokości elementu.
            parts(SceneFurniture.meshes(SceneFurniture.of(item, entry)), 0, 0, item.z)
        case .attraction:
            // Atrakcje (u477): stół do gry, koło, fotolustro z lampą albo ścianka; spód na wysokości elementu.
            parts(SceneAttractions.meshes(SceneAttractions.of(item, entry)), 0, 0, item.z)
        case .scenery:
            // Scenografia (u523): płyta z obrysu z nadrukiem; spód na wysokości elementu.
            parts(SceneScenery.meshes(SceneScenery.of(item)), 0, 0, item.z)
        case .banner:
            // Plakat (u557, jak w CRM): tkanina — pierwsza bryła, grafika na jej froncie (`screen`); tunele z rurkami, obejmy i przedłużki
            // od górnej krawędzi; pod przedłużkami statywy Gravity (płyta WB 431 B, sztyca TLS P 431) od podłogi albo podwyższenia.
            let spec = SceneBanner.of(item)
            let t = SceneBanner.fabric
            add(.box, -t / 2, 0, item.z - spec.height / 2, t, spec.width, spec.height, NSColor(hex: SceneBanner.frontColor))
            parts(SceneBanner.meshes(spec), 0, 0, item.z, attached: true)
            for stand in SceneBanner.stands(spec) {
                parts(SceneStructures.stand(top: SceneBanner.poleTop(item.z) - support, pole: "tls"), SceneBanner.poleX, stand.y, support, attached: true)
            }
        case .person:
            // Postać (u472): postać z instrumentem; stopy na wysokości elementu.
            parts(ScenePeople.meshes(ScenePeople.of(item)), 0, 0, item.z)
        case .dancers:
            // Bawiący się goście (u559, jak w CRM): obrys parkietu na podłodze, osoby z układu — siatka postawy w skali wzrostu, obrócona
            // o kierunek osoby, ubranie w kolorze osoby (wspólne siatki).
            let spec = SceneDancers.of(item)
            let w = SceneDancers.borderWidth, h = SceneDancers.borderHeight
            let border = NSColor(hex: SceneDancers.borderColor)
            let bz = item.z + h / 2
            add(.box, 0, (spec.width - w) / 2, bz, spec.length, w, h, border)
            add(.box, 0, -(spec.width - w) / 2, bz, spec.length, w, h, border)
            add(.box, (spec.length - w) / 2, 0, bz, w, spec.width - 2 * w, h, border)
            add(.box, -(spec.length - w) / 2, 0, bz, w, spec.width - 2 * w, h, border)
            for dancer in SceneDancers.layout(spec).people {
                let k = dancer.height / ScenePeople.base
                let origin = SIMD3(item.x + dancer.x * c - dancer.y * s, item.y + dancer.x * s + dancer.y * c, item.z)
                let yaw = item.rotation + dancer.yaw
                let cy = cos(yaw * .pi / 180), sy = sin(yaw * .pi / 180)
                for part in ScenePeople.dancerMeshes(dancer.pose, dancer.body, dancer.dress) {
                    let mx = (part.min.x + part.max.x) / 2 * k, my = (part.min.y + part.max.y) / 2 * k
                    out.append(SceneSolid(shape: .box, x: origin.x + mx * cy - my * sy, y: origin.y + mx * sy + my * cy,
                                          z: item.z + (part.min.z + part.max.z) / 2 * k, forward: (part.max.x - part.min.x) * k,
                                          lateral: (part.max.y - part.min.y) * k, height: (part.max.z - part.min.z) * k, yaw: yaw, pitch: 0,
                                          color: SceneDancers.partColor(part.mesh.color, dancer), opacity: 1, meshKey: part.mesh.key, origin: origin,
                                          meshScale: k, detail: true))
                }
            }
        case .projection_screen:
            // Ekran zwijany z sufitu (u475): kaseta (maskownica) na suficie na wysokości elementu, płótno w dół.
            parts(SceneRollScreen.meshes(SceneRollScreen.of(item), mount: item.z), 0, 0, item.z)
        case .tv:
            // Telewizor (u460): obudowa z ramką i szybą (Sony — gotowy model z pliku producenta) na stojaku, nóżkach, uchwycie
            // ściennym albo na kratownicy (u578), pochylona o `tilt` wokół osi pochyłu; pierwsza część — obudowa.
            let spec = SceneStructures.Tv.of(item, entry)
            let library: [MeyerMesh] = spec.model ? SceneLibrary.model(entry, kind: .prop).map { SceneLibrary.meshes($0) } ?? [] : []
            let body = SceneStructures.Tv.tilted(spec, spec.x, spec.center)
            if !library.isEmpty {
                let center = SIMD3(item.x + body.x * c, item.y + body.x * s, item.z + body.z)
                for (index, mesh) in library.enumerated() {
                    out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: spec.d, lateral: spec.w, height: spec.h,
                                          yaw: item.rotation, pitch: spec.tilt, color: mesh.color, opacity: 1, meshKey: mesh.key, origin: center,
                                          detail: index > 0))
                }
            } else if spec.model {
                // Bez pliku modelu (kompilacja bez zasobów) — obudowa jako prostopadłościan.
                add(.box, body.x, 0, item.z + body.z, spec.d, spec.w, spec.h, NSColor(hex: SceneStructures.Tv.frameColor), pitch: spec.tilt)
            }
            parts(SceneStructures.tv(spec), 0, 0, item.z, attached: spec.model)
        case .composition:
            guard let decor = item.decor else {
                add(.cylinder, 0, 0, item.z + 0.25, 0.3, 0.3, 0.5, opacity: 0.5)
                break
            }
            let key = SceneDecor.canonical(decor)
            for (index, part) in SceneDecor.parts(decor).enumerated() {
                let cx = (part.min.x + part.max.x) / 2, cy = (part.min.y + part.max.y) / 2
                out.append(SceneSolid(shape: .box, x: item.x + cx * c - cy * s, y: item.y + cx * s + cy * c, z: item.z + (part.min.z + part.max.z) / 2,
                                      forward: part.max.x - part.min.x, lateral: part.max.y - part.min.y, height: part.max.z - part.min.z,
                                      yaw: item.rotation, pitch: 0, color: NSColor(hex: part.color) ?? .white, opacity: part.material.opacity,
                                      meshKey: key, meshPart: index, origin: SIMD3(item.x, item.y, item.z)))
            }
        }
        return out
    }

    /// Bryły głośnika Meyer Sound (`VisualizationMeyer.swift`, jak `meyerSolids` w CRM): siatki skrzyń, ram MG-MINA/LINA
    /// i MG-LEOPARD/900 oraz wózka MCF-900 (modele z plików CAD producenta, bez pliku — bryły z rysunków), łączniki GuideALinks
    /// jako pręty po obu stronach skrzyń. Pierwsza część każdej skrzyni to skrzynia (pokrycie, zaznaczanie), dalsze części, rama,
    /// wózek i łączniki — `detail`.
    /// Bryły Meyer Sound; `cabinets` — ustawienia skrzyń stosu od góry (u437, skrzynia tyłem obrócona o 180° wokół swojego środka
    /// razem z olinowaniem); grono — `nil`, zawsze przodem.
    static func meyerSolids(_ item: SceneItem, _ rig: MeyerRig, cabinets: [SpeakerCabinet]?) -> [SceneSolid] {
        let t = item.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        func at(_ lx: Double, _ ly: Double, _ lz: Double) -> SIMD3<Double> {
            SIMD3(item.x + lx * c - ly * s, item.y + lx * s + ly * c, item.z + lz)
        }
        var out: [SceneSolid] = []
        let meshes = SceneMeyer.meshes(rig.model.rawValue)
        // Olinowanie MRK-900 900-LFC (łączniki i sworznie z pliku CAD, w układzie skrzyni) — gdy włączone; bez niego same uchwyty.
        let rigging = rig.rigging ? SceneMeyer.meshes("rig-900") : []
        for (k, pose) in rig.cabinets.enumerated() {
            let center = at(pose.x, 0, pose.z)
            let back: Bool = cabinets.map { k < $0.count && $0[k].rear } ?? false
            let yaw: Double = item.rotation + (back ? 180 : 0)
            let pitch: Double = back ? -pose.a : pose.a
            for (index, mesh) in (meshes + rigging).enumerated() {
                out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: rig.cabinet.depth,
                                      lateral: rig.cabinet.overall, height: rig.cabinet.height, yaw: yaw, pitch: pitch,
                                      color: mesh.color, opacity: 1, meshKey: mesh.key, origin: center, detail: index > 0))
            }
        }
        if let g = rig.grid {
            let box = SceneMeyer.gridBox(for: g.model)
            let mid = SceneMeyer.gridPoint(g, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2)
            let center = at(mid.x, 0, mid.y)
            let origin = at(g.x, 0, g.z)
            for mesh in SceneMeyer.meshes(g.model == SceneMeyer.lfcGridLabel ? "grid-900" : "grid") {
                out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: box.x1 - box.x0, lateral: box.half * 2,
                                      height: box.z1 - box.z0, yaw: item.rotation + (g.reversed ? 180 : 0), pitch: g.reversed ? -g.a : g.a,
                                      color: mesh.color, opacity: 1, meshKey: mesh.key, origin: origin, detail: true))
            }
        }
        if let pose = rig.caster {
            let box = SceneMeyer.casterBox
            let mid = SceneMeyer.point(pose, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2)
            let center = at(mid.x, 0, mid.y)
            let origin = at(pose.x, 0, pose.z)
            for mesh in SceneMeyer.meshes("caster-900") {
                out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: box.x1 - box.x0, lateral: box.half * 2,
                                      height: box.z1 - box.z0, yaw: item.rotation, pitch: pose.a, color: mesh.color, opacity: 1,
                                      meshKey: mesh.key, origin: origin, detail: true))
            }
        }
        // Jarzmo MYA-MINA/LINA (pionowo w osi obrotu), płytka MPA (z kątem skrzyń), uchwyt U (od u444 w obu ustawieniach, ze śrubami)
        // i adapter na sztycę (u438).
        if let hw = rig.hardware {
            func piece(_ kind: String, _ x: Double, _ z: Double, _ a: Double) {
                let box = SceneMeyer.hardwareBox(kind)
                let mid = SceneMeyer.point(MeyerPose(x: x, z: z, a: a), (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2)
                let center = at(mid.x, 0, mid.y)
                let origin = at(x, 0, z)
                for mesh in SceneMeyer.meshes(kind) {
                    out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: box.x1 - box.x0, lateral: box.half * 2,
                                          height: box.z1 - box.z0, yaw: item.rotation, pitch: a, color: mesh.color, opacity: 1,
                                          meshKey: mesh.key, origin: origin, detail: true))
                }
            }
            if hw.kind == "mya" {
                piece(hw.inverted ? "yoke-down" : "yoke", hw.pivot.x, hw.pivot.y, 0)
            } else {
                piece("ubracket" + (hw.hung ? "-hung" : "") + (hw.reversed ? "-back" : ""), 0, hw.base, 0)
                // Śruby uchwytu U w punktach dolnej skrzyni (u444).
                for bolt in hw.bolts { piece("ubolt", bolt.x, bolt.y, 0) }
            }
            if let plate = hw.plate { piece(plate.kind, plate.pose.x, plate.pose.z, plate.pose.a) }
            if hw.adapter { piece("adapter", 0, 0, 0) }
        }
        let link = SceneMeyer.link
        let linkColor = NSColor(hex: link.color) ?? .darkGray
        for l in rig.links {
            let d = l.to - l.from
            let length = (d * d).sum().squareRoot()
            guard length > 1e-4 else { continue }
            // Pręt wzdłuż osi „w górę” bryły pochylonej tak, by oś szła od sworznia do sworznia.
            let pitch = atan2(d.x, d.y) * 180 / .pi
            let mid = (l.from + l.to) / 2
            for side in [1.0, -1.0] {
                let center = at(mid.x, side * link.offset, mid.y)
                out.append(SceneSolid(shape: .box, x: center.x, y: center.y, z: center.z, forward: link.width, lateral: link.thickness,
                                      height: length + link.width, yaw: item.rotation, pitch: pitch, color: linkColor, opacity: 1,
                                      detail: true))
            }
        }
        return out
    }

    /// Front elementu z grafiką (u398, jak `itemScreen` w `visualizationSolids.ts`): przednia ściana pierwszej bryły, `gap` m przed nią.
    /// Środek frontu (układ rzutu, z — wysokość), kierunek przodu [°], pochylenie przodu w dół [°] (telewizor, u578), szerokość
    /// i wysokość; `nil` — element bez frontu na grafikę.
    static func screen(_ item: SceneItem, _ entry: SceneCatalogEntry?, gap: Double = 0.003)
        -> (center: SIMD3<Double>, yaw: Double, pitch: Double, width: Double, height: Double)? {
        guard SceneGraphics.canHave(item) else { return nil }
        // Ekran zwijany z sufitu (u475): grafika na białej powierzchni obrazu; zwinięty — bez grafiki.
        if item.kind == .projection_screen {
            guard let r = SceneRollScreen.image(SceneRollScreen.of(item), mount: item.z) else { return nil }
            let a = item.rotation * .pi / 180
            let fx: Double = r.x + gap
            let ly: Double = (r.y0 + r.y1) / 2
            let x: Double = item.x + fx * cos(a) - ly * sin(a)
            let y: Double = item.y + fx * sin(a) + ly * cos(a)
            return (SIMD3(x, y, item.z + (r.z0 + r.z1) / 2), item.rotation, 0, r.y1 - r.y0, r.z1 - r.z0)
        }
        // Telewizor (u460): grafika na szybie (w ramce), pochylona razem z telewizorem (u578).
        if item.kind == .tv {
            let spec = SceneStructures.Tv.of(item, entry)
            let r = SceneStructures.Tv.screenRect(spec)
            let a = item.rotation * .pi / 180
            let mid = SceneStructures.Tv.tilted(spec, r.x + gap, (r.z0 + r.z1) / 2)
            let ly: Double = (r.y0 + r.y1) / 2
            let x: Double = item.x + mid.x * cos(a) - ly * sin(a)
            let y: Double = item.y + mid.x * sin(a) + ly * cos(a)
            return (SIMD3(x, y, item.z + mid.z), item.rotation, spec.tilt, r.y1 - r.y0, r.z1 - r.z0)
        }
        guard let solid = solids(item, entry).first, solid.shape == .box else { return nil }
        let t = solid.yaw * .pi / 180
        // Model z szybą (telewizor Sony, u417): grafika na szybie w ramce, nie na całym przodzie.
        if solid.meshKey != nil {
            guard item.kind == .prop, let model = SceneLibrary.model(entry, kind: .prop), let glass = SceneLibrary.files[model]?.screen else {
                return nil
            }
            let fx: Double = glass.x + gap
            let ly: Double = (glass.y0 + glass.y1) / 2
            let x: Double = solid.x + fx * cos(t) - ly * sin(t)
            let y: Double = solid.y + fx * sin(t) + ly * cos(t)
            return (SIMD3(x, y, solid.z + (glass.z0 + glass.z1) / 2), solid.yaw, 0, glass.y1 - glass.y0, glass.z1 - glass.z0)
        }
        let reach = solid.forward / 2 + gap
        return (SIMD3(solid.x + cos(t) * reach, solid.y + sin(t) * reach, solid.z), solid.yaw, 0, solid.lateral, solid.height)
    }
}

enum VisualizationFiles {
    static let images = ["widok_scena", "widok_calosc", "rzut_png"]
}
