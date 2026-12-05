import SwiftUI

// Wizualizacje (Strefa sprzedawcy, `/bridge/native/v1/visualizations`) — te same dane i reguły co w CRM
// (`src/lib/CRM/visualizations/visualizationScene.ts`): elementy w układzie rzutu (metry, Y w górę jak w DXF), kierunek
// w stopniach (0° = +X rzutu, przeciwnie do wskazówek zegara). Scena (`stage`) wyznacza punkt 0 i kierunek widowni.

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
    case stage, stairs, led_wall, truss, lift, fixture, speaker, dj_booth, table_round, table_rect, dance_floor, prop
    var id: String { rawValue }
    var label: String {
        switch self {
        case .stage: return "Scena"
        case .stairs: return "Schody"
        case .led_wall: return "Ekran LED"
        case .truss: return "Kratownica"
        case .lift: return "Winda / wieża"
        case .fixture: return "Oświetlenie"
        case .speaker: return "Nagłośnienie"
        case .dj_booth: return "Stanowisko DJ"
        case .table_round: return "Stół okrągły"
        case .table_rect: return "Stół prostokątny"
        case .dance_floor: return "Parkiet"
        case .prop: return "Inny sprzęt"
        }
    }
    /// Rodzaj sprzętu z katalogu; `nil` — element bez sprzętu (stoły, parkiet); `.prop` — dowolny sprzęt.
    var equipmentKind: SceneKind? {
        switch self {
        case .table_round, .table_rect, .dance_floor: return nil
        default: return self
        }
    }
    var needsEquipment: Bool { equipmentKind != nil }
    /// Kolory warstw jak na rzucie z wizualizatora (`preview.py`) i w CRM.
    var color: Color {
        switch self {
        case .stage: return Color(red: 0.23, green: 0.23, blue: 0.24)
        case .stairs: return Color(red: 0.33, green: 0.33, blue: 0.35)
        case .led_wall: return Color(red: 0.11, green: 0.21, blue: 0.34)
        case .truss: return Color(red: 0.55, green: 0.60, blue: 0.68)
        case .lift: return Color(red: 0.42, green: 0.46, blue: 0.49)
        case .fixture: return Color(red: 0.91, green: 0.77, blue: 0.42)
        case .speaker: return Color(red: 0.84, green: 0.16, blue: 0.16)
        case .dj_booth: return Color(red: 0.29, green: 0.31, blue: 0.34)
        case .table_round, .table_rect: return Color(red: 0.79, green: 0.64, blue: 0.42)
        case .dance_floor: return Color(red: 0.74, green: 0.88, blue: 1.0)
        case .prop: return Color(red: 0.42, green: 0.46, blue: 0.49)
        }
    }
    var symbol: String {
        switch self {
        case .stage: return "square.split.bottomrightquarter"
        case .stairs: return "stairs"
        case .led_wall: return "tv"
        case .truss: return "line.3.horizontal"
        case .lift: return "arrow.up.to.line"
        case .fixture: return "lightbulb"
        case .speaker: return "hifispeaker"
        case .dj_booth: return "music.note"
        case .table_round: return "circle"
        case .table_rect: return "rectangle"
        case .dance_floor: return "square.dashed"
        case .prop: return "shippingbox"
        }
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

    func number(_ key: String, _ fallback: Double) -> Double { params[key]?.number ?? fallback }
}

struct VisualizationSceneDoc: Codable, Equatable {
    var format = "mavinci-wizualizacja"
    var version = 1
    var items: [SceneItem]
}

struct SceneSize: Codable, Equatable { let w: Double; let d: Double; let h: Double }

struct SceneCatalogEntry: Codable, Equatable {
    let key: String
    let name: String
    let brand: String?
    let model: String?
    let equipmentID: String
    let size: SceneSize?
    let quantityOwned: Int?
    enum CodingKeys: String, CodingKey {
        case key, name, brand, model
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
    let locationName: String?
    let offer: VisualizationOfferRef?
    let event: VisualizationEventRef?
    let author: String?
    let updatedAt: String
    let upToDate: Bool
    let shared: Bool
    let thumbnail: String?
    let canEdit: Bool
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
}

struct VisualizationPayload: Codable, Equatable {
    let visualization: VisualizationDetail
    let plan: VisualizationPlan?
    let catalog: [String: SceneCatalogItem]
}

struct PlanLinesFile: Codable, Equatable {
    struct Groups: Codable, Equatable { let sciany: [Double]; let podzialy: [Double]; let drzwi: [Double]; let inne: [Double] }
    let zakres: [Double]
    let linie: Groups
}

struct VisualizationLocation: Codable, Identifiable, Equatable {
    struct Plan: Codable, Identifiable, Equatable { let id: String; let name: String; let parts: [String] }
    let id: String
    let name: String
    let plans: [Plan]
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

enum SceneGeometry {
    static let chairZone = 0.55
    static let defaultSize = SceneSize(w: 0.5, d: 0.5, h: 0.5)

    static func normalize(_ degrees: Double) -> Double {
        var d = degrees.truncatingRemainder(dividingBy: 360)
        if d < 0 { d += 360 }
        if d > 180 { d -= 360 }
        return (d * 100).rounded() / 100
    }

    static func shape(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> SceneShape {
        let size = entry?.size ?? defaultSize
        if item.kind == .table_round {
            let r = item.number("diameter", 1.8) / 2
            return .circle(center: CGPoint(x: item.x, y: item.y), radius: r + (item.number("seats", 0) > 0 ? chairZone : 0), inner: r)
        }
        var x0 = -size.d / 2, x1 = size.d / 2, y0 = -size.w / 2, y1 = size.w / 2
        switch item.kind {
        case .stage:
            x0 = -item.number("depth", 4); x1 = 0; y0 = -item.number("width", 6) / 2; y1 = -y0
        case .led_wall:
            let width = item.number("cols", 8) * size.w
            x0 = -size.d; x1 = 0; y0 = -width / 2; y1 = width / 2
        case .truss:
            let length = item.number("count", 4) * size.d
            x0 = -size.w / 2; x1 = size.w / 2; y0 = -length / 2; y1 = length / 2
        case .table_rect:
            let chairs = item.number("sides", 2) > 0 && item.number("seats_per_side", 0) > 0 ? chairZone : 0
            let half = item.number("length", 1.8) / 2
            x0 = -item.number("width", 0.8) / 2 - (item.number("sides", 2) >= 2 ? chairs : 0); x1 = item.number("width", 0.8) / 2 + chairs
            y0 = -half; y1 = half
        case .dance_floor:
            x0 = 0; x1 = item.number("length", 6); y0 = -item.number("width", 6) / 2; y1 = -y0
        case .lift:
            x0 = -0.8; x1 = 0.8; y0 = -0.8; y1 = 0.8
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
        case .truss: return item.z + size.w / 2
        case .lift: return item.number("height", 3.35)
        case .speaker: return item.params["stack"]?.string == "flown" ? item.z : item.z + item.number("count", 1) * size.h
        case .fixture: return item.params["mount"]?.string == "hanging" ? item.z : item.z + size.h
        case .table_round, .table_rect: return 0.76
        case .dance_floor: return 0.01
        default: return item.z + size.h
        }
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
    static func newItem(_ kind: SceneKind, at point: CGPoint, rotation: Double, entry: SceneCatalogItem?, stageHeight: Double) -> SceneItem {
        var params: [String: SceneParam] = [:]
        var z = 0.0
        var name = entry?.catalog.name ?? kind.label
        switch kind {
        case .stage:
            let deck = entry?.catalog.size ?? SceneSize(w: 1, d: 2, h: 0.09)
            params["width"] = .number(max(1, (6 / deck.w).rounded()) * deck.w)
            params["depth"] = .number(max(1, (4 / deck.d).rounded()) * deck.d)
            params["height"] = .number(0.4)
            params["skirt"] = .flag(true)
            name = "Scena"
        case .stairs: params["steps"] = .number(2)
        case .led_wall: params["cols"] = .number(8); params["rows"] = .number(5); z = stageHeight; name = "Ekran LED"
        case .truss: params["count"] = .number(4); z = 3.5; name = "Kratownica"
        case .lift: params["height"] = .number(3.35)
        case .fixture:
            let mount = entry?.defaults["mount"] ?? "standing"
            params["type"] = .text(entry?.defaults["type"] ?? "moving_head")
            params["mount"] = .text(mount)
            z = mount == "hanging" ? 3.35 : stageHeight
        case .speaker:
            let stack = entry?.defaults["stack"] ?? "ground"
            params["count"] = .number(1); params["stack"] = .text(stack)
            z = stack == "stand" ? 1.8 : 0
        case .table_round: params["diameter"] = .number(1.8); params["seats"] = .number(10); name = "Stół"
        case .table_rect:
            params["length"] = .number(1.8); params["width"] = .number(0.8); params["seats_per_side"] = .number(3); params["sides"] = .number(2)
            name = "Stół prostokątny"
        case .dance_floor: params["length"] = .number(6); params["width"] = .number(6); name = "Parkiet"
        default: break
        }
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16)
        return SceneItem(id: String(id), kind: kind, name: String(name.prefix(120)), equipmentId: entry?.equipmentId,
                         x: (point.x * 1000).rounded() / 1000, y: (point.y * 1000).rounded() / 1000, z: z,
                         rotation: normalize(rotation), tilt: 0, params: params)
    }

    static func seats(_ items: [SceneItem]) -> (tables: Int, seats: Int) {
        var tables = 0, seats = 0
        for item in items {
            if item.kind == .table_round { tables += 1; seats += Int(item.number("seats", 0)) }
            if item.kind == .table_rect { tables += 1; seats += Int(item.number("seats_per_side", 0) * item.number("sides", 2)) }
        }
        return (tables, seats)
    }

    /// Sprzęt w scenie: ile sztuk (skrzynie, kabinety, odcinki, podesty) — jak `sceneEquipmentCounts` w CRM.
    static func counts(_ items: [SceneItem], _ catalog: [String: SceneCatalogItem]) -> [SceneEquipmentCount] {
        var counts: [String: Int] = [:]
        for item in items {
            guard let id = item.equipmentId else { continue }
            var n = 1.0
            switch item.kind {
            case .speaker: n = item.number("count", 1)
            case .led_wall: n = item.number("cols", 8) * item.number("rows", 5)
            case .truss: n = item.number("count", 4)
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

enum VisualizationFiles {
    static let images = ["widok_scena", "widok_calosc", "rzut_png"]
}
