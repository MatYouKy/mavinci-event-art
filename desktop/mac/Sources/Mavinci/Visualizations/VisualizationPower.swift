import Foundation

// Źródła prądu w wizualizacji (Mac; te same reguły co `visualizationPower.ts` w CRM): gniazda 230 V i przyłącza 400 V z karty
// lokalizacji, położenie na planie zapisane w lokalizacji, obciążenie — pobór sprzętu z karty przypisany do najbliższego
// ustawionego źródła.

struct VisualizationPowerSpot: Codable, Equatable {
    var x: Double
    var y: Double
    var rotation: Double
}

struct VisualizationPowerPoint: Codable, Equatable, Identifiable {
    enum Rating: Equatable { case amps(Double), other }
    let key: String
    let roomId: String
    let roomName: String
    let voltage: Int
    let rating: Rating?
    let quantity: Int?
    let detail: String
    let position: String
    let at: VisualizationPowerSpot?
    var id: String { key }

    enum CodingKeys: String, CodingKey { case key, roomId, roomName, voltage, rating, quantity, detail, position, at }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        roomId = try c.decode(String.self, forKey: .roomId)
        roomName = (try? c.decode(String.self, forKey: .roomName)) ?? ""
        voltage = try c.decode(Int.self, forKey: .voltage)
        if let amps = try? c.decode(Double.self, forKey: .rating) { rating = .amps(amps) }
        else if (try? c.decode(String.self, forKey: .rating)) == "other" { rating = .other }
        else { rating = nil }
        quantity = try? c.decodeIfPresent(Int.self, forKey: .quantity)
        detail = (try? c.decode(String.self, forKey: .detail)) ?? ""
        position = (try? c.decode(String.self, forKey: .position)) ?? ""
        at = try? c.decodeIfPresent(VisualizationPowerSpot.self, forKey: .at)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(key, forKey: .key); try c.encode(roomId, forKey: .roomId); try c.encode(roomName, forKey: .roomName)
        try c.encode(voltage, forKey: .voltage)
        switch rating {
        case .amps(let value)?: try c.encode(value, forKey: .rating)
        case .other?: try c.encode("other", forKey: .rating)
        case nil: try c.encodeNil(forKey: .rating)
        }
        try c.encodeIfPresent(quantity, forKey: .quantity); try c.encode(detail, forKey: .detail); try c.encode(position, forKey: .position)
        try c.encodeIfPresent(at, forKey: .at)
    }

    /// Moc dostępna z punktu [W]: 230 V — jeden obwód 16 A, 400 V — 3 fazy × liczba złączy.
    var capacity: Double? {
        if voltage == 230 { return 230 * 16 }
        guard case .amps(let amps)? = rating else { return nil }
        return (3.0.squareRoot() * 400 * amps * Double(max(1, quantity ?? 1))).rounded()
    }

    var label: String {
        var kind = "230 V"
        if voltage == 400 {
            switch rating {
            case .amps(let amps)?: kind = "400 V \(Int(amps)) A"
            case .other?: kind = "400 V (inne złącze)"
            case nil: kind = "400 V"
            }
        }
        return kind + ((quantity ?? 1) > 1 ? " × \(quantity!)" : "") + (detail.isEmpty ? "" : " · \(detail)")
    }
}

struct VisualizationPower: Codable, Equatable {
    let points: [VisualizationPowerPoint]
    let editable: Bool
    let frame: String?
    let note: String?
}

/// Wskazanie na widoku: punkt osi symetrii, miejsce źródła prądu z lokalizacji albo nowego źródła.
enum ScenePick: Equatable {
    case axis
    /// Linia odniesienia (u398): ściana najbliżej kliknięcia.
    case reference
    case place(String)
    case add(voltage: Int, rating: Int)
}

enum ScenePower {
    static let ratings400 = [16, 32, 63]

    /// Sztuki sprzętu w elemencie (skrzynie, kabinety LED, panele ściany Matrix — u534…).
    static func units(_ item: SceneItem, _ entry: SceneCatalogEntry? = nil) -> Double {
        switch item.kind {
        case .speaker: return max(1, item.number("count", 1).rounded())
        case .led_wall: return max(1, item.number("cols", 8).rounded() * item.number("rows", 5).rounded())
        default: return Double(SceneStructures.Matrix3ww.units(item, entry))
        }
    }

    struct Slot: Equatable { var watts = 0.0; var items = 0; var farthest = 0.0 }
    struct Load: Equatable { var perPoint: [String: Slot] = [:]; var links: [(CGPoint, CGPoint)] = []; var total = 0.0; var unknown = 0
        static func == (a: Load, b: Load) -> Bool { a.perPoint == b.perPoint && a.total == b.total && a.unknown == b.unknown && a.links.count == b.links.count }
    }

    /// Pobór sprzętu przypisany do najbliższego ustawionego źródła (w linii prostej).
    static func load(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, points: [VisualizationPowerPoint]) -> Load {
        let placed = points.filter { $0.at != nil }
        var out = Load()
        for p in placed { out.perPoint[p.key] = Slot() }
        for item in items where item.equipmentId != nil {
            let card = entry(item)
            guard let watts = card?.powerW else { out.unknown += 1; continue }
            let load = watts * units(item, card)
            out.total += load
            var best: (VisualizationPowerPoint, Double)?
            for point in placed {
                let d = hypot(point.at!.x - item.x, point.at!.y - item.y)
                if best == nil || d < best!.1 { best = (point, d) }
            }
            guard let found = best else { continue }
            let (point, d) = found
            var slot = out.perPoint[point.key] ?? Slot()
            slot.watts += load
            slot.items += 1
            slot.farthest = max(slot.farthest, (d * 10).rounded() / 10)
            out.perPoint[point.key] = slot
            out.links.append((CGPoint(x: item.x, y: item.y), CGPoint(x: point.at!.x, y: point.at!.y)))
        }
        return out
    }

    static func kilowatts(_ watts: Double) -> String {
        String(format: "%g", (watts / 100).rounded() / 10).replacingOccurrences(of: ".", with: ",") + " kW"
    }
}
