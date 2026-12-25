import Foundation

// Spadająca gwiazda (u558, element scenografii `falling-star`) — te same liczby i kształty co `visualizationFallingStar.ts` w CRM
// i `mavinci_cad/falling_star.py` w wizualizatorze: jeden dekor z trzech kart magazynu (płyta 1 cm, złote) — gwiazda złota pięcioramienna
// 125 × 125 cm (wierzchołki wewnętrzne na 0,425 promienia, jak na zdjęciu karty; na froncie trzy rowki 6 mm równoległe do krawędzi,
// osie 4,2, 7,2 i 10,2 cm od krawędzi), ogon spadającej gwiazdy 121 × 139 cm (obrys ze zdjęcia karty wypoziomowany po dolnej krawędzi,
// w prostokącie z karty) i dwie podstawy stabilizujące 60 × 11 cm (narożniki r 2 cm) wsunięte w nacięcia u dołu ogona (14 i 61,6 cm od
// lewego końca), prostopadle do ogona. Gwiazda przykręcona środkiem na froncie ogona, 12 cm pod środkiem ściętego końca na osi ogona.
// Całość 166,54 × 190,7 cm. Układ jak w scenografii: front w +x (ogon z tyłu, gwiazda przed nim), środek szerokości w y = 0, spód
// w z = 0; `left` — ogon w lewo (jak na zdjęciu karty), `right` — odbity. Rowki 1 mm przed frontem gwiazdy, kolor płyty × 0,55.
// Karty magazynu w parametrach (`star_id`, `tail_id`, `base_id`); jedna pozycja na cały dekor (karta „Spadająca gwiazda”) — `set_id`.

enum SceneFallingStar {
    typealias P2 = SIMD2<Double>
    typealias Side = SceneScenery.Side

    static let piece = "falling-star"
    /// Całość: szerokość i wysokość (szczyt gwiazdy: środek gwiazdy + jej wysokość nad środkiem) [m].
    static let w = 1.6654, h = 1.216 + 1.25 / (1 + sin(54 * Double.pi / 180))
    /// Grubość płyt z kart (1 cm), kolor płyt, rowki — kolor płyty × `shade`.
    static let thickness = 0.01, color = "#ba9036", shade = 0.55
    /// Gwiazda: prostokąt z karty, wierzchołki wewnętrzne, środek w układzie ogona (u od lewego końca dołu, v od dołu), osie rowków
    /// od krawędzi, szerokość rowka, rowki przed frontem.
    static let star = (w: 1.25, h: 1.25, inner: 0.425, center: P2(1.0404, 1.216), grooves: [0.042, 0.072, 0.102], groove: 0.006, gap: 0.001)
    /// Ogon: prostokąt z karty, obrys (u, v) przeciwnie do ruchu wskazówek zegara patrząc na front, trójkąty (indeksy obrysu).
    static let tailSize = (w: 1.21, h: 1.39)
    static let tailPoints: [P2] = [
        P2(0.9945, 1.3326), P2(0.9084, 1.2682), P2(0.8286, 1.2032), P2(0.7482, 1.1318), P2(0.6709, 1.0572), P2(0.5936, 0.9761), P2(0.5197, 0.892),
        P2(0.449, 0.805), P2(0.3817, 0.7154), P2(0.3154, 0.6198), P2(0.2528, 0.5218), P2(0.194, 0.4218), P2(0.1368, 0.316), P2(0.0838, 0.2084),
        P2(0.0369, 0.103), P2(0, 0), P2(1.051, 0), P2(1.051, 0.004), P2(1.0422, 0.015), P2(1.029, 0.0215), P2(0.9719, 0.033),
        P2(0.925, 0.0454), P2(0.8711, 0.0629), P2(0.822, 0.0823), P2(0.7602, 0.1137), P2(0.7331, 0.1323), P2(0.7112, 0.1511), P2(0.6857, 0.1784),
        P2(0.6636, 0.2087), P2(0.6455, 0.2413), P2(0.633, 0.2718), P2(0.6243, 0.3033), P2(0.6197, 0.3354), P2(0.6189, 0.3718), P2(0.6223, 0.4081),
        P2(0.6309, 0.4521), P2(0.6434, 0.495), P2(0.6607, 0.5404), P2(0.6831, 0.5884), P2(0.7087, 0.6348), P2(0.7413, 0.6869), P2(0.8184, 0.7934),
        P2(0.9039, 0.8935), P2(0.9971, 0.9866), P2(1.1003, 1.075), P2(1.21, 1.1608), P2(1.0793, 1.39),
    ]
    static let tailTris: [Int] = [
        44, 45, 46, 44, 46, 0, 44, 0, 1, 43, 44, 1, 43, 1, 2, 42, 43, 2, 42, 2, 3, 42, 3, 4, 41, 42, 4, 41, 4, 5,
        40, 41, 5, 40, 5, 6, 40, 6, 7, 40, 7, 8, 40, 8, 9, 17, 18, 19, 40, 9, 10, 17, 19, 20, 40, 10, 11, 14, 15, 16,
        13, 14, 16, 12, 13, 16, 40, 11, 12, 16, 17, 20, 16, 20, 21, 39, 40, 12, 38, 39, 12, 37, 38, 12, 36, 37, 12, 35, 36, 12,
        34, 35, 12, 33, 34, 12, 32, 33, 12, 31, 32, 12, 30, 31, 12, 29, 30, 12, 28, 29, 12, 27, 28, 12, 26, 27, 12, 25, 26, 12,
        24, 25, 12, 23, 24, 12, 16, 21, 22, 22, 23, 12, 12, 16, 22,
    ]
    /// Podstawy: osie nacięć w ogonie (u), długość, wysokość, promień narożników, odcinki łuku narożnika.
    static let base = (at: [0.14, 0.616], length: 0.6, height: 0.11, radius: 0.02, segments: 4)

    /// y w układzie elementu z u ogona: `left` — ogon w lewo, `right` — odbity.
    static func y(_ side: Side, _ u: Double) -> Double { side == .left ? u - w / 2 : w / 2 - u }

    /// Obrys gwiazdy (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front: od szczytu, co 36°.
    static func starRing(_ side: Side) -> [P2] {
        let rx = star.w / (2 * cos(18 * Double.pi / 180))
        let ry = star.h / (1 + sin(54 * Double.pi / 180))
        let cy = y(side, star.center.x), cz = star.center.y
        return (0..<10).map { k in
            let a = Double(90 + 36 * k) * Double.pi / 180
            let r = k % 2 == 0 ? 1 : star.inner
            return P2(cy + rx * r * cos(a), cz + ry * r * sin(a))
        }
    }

    /// Ogon: obrys (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front i trójkąty przodu i tyłu.
    static func tail(_ side: Side) -> (ring: [P2], tris: [[P2]]) {
        let pts = tailPoints.map { P2(y(side, $0.x), $0.y) }
        let tris = stride(from: 0, to: tailTris.count - 2, by: 3).map { [pts[tailTris[$0]], pts[tailTris[$0 + 1]], pts[tailTris[$0 + 2]]] }
        return (side == .right ? Array(pts.reversed()) : pts, tris)
    }

    /// Obrys przesunięty do środka o `d` (każda krawędź równolegle) — wielokąt przeciwnie do ruchu wskazówek zegara.
    static func inset(_ ring: [P2], _ d: Double) -> [P2] {
        let n = ring.count
        let lines: [(p: P2, e: P2)] = ring.indices.map { i in
            let a = ring[i], b = ring[(i + 1) % n]
            let ey = b.x - a.x, ez = b.y - a.y
            let l = (ey * ey + ez * ez).squareRoot()
            return (p: P2(a.x - ez / l * d, a.y + ey / l * d), e: P2(ey, ez))
        }
        return lines.indices.map { i in
            let prev = lines[(i + n - 1) % n], cur = lines[i]
            let cross = prev.e.x * cur.e.y - prev.e.y * cur.e.x
            let t = ((cur.p.x - prev.p.x) * cur.e.y - (cur.p.y - prev.p.y) * cur.e.x) / cross
            return P2(prev.p.x + t * prev.e.x, prev.p.y + t * prev.e.y)
        }
    }

    /// Rowki na froncie gwiazdy: czworokąty (y, z) między obrysami przesuniętymi o oś rowka ± połowę szerokości.
    static func grooves(_ side: Side) -> [[P2]] {
        let ring = starRing(side)
        var out: [[P2]] = []
        for axis in star.grooves {
            let outer = inset(ring, axis - star.groove / 2), inner = inset(ring, axis + star.groove / 2)
            for i in outer.indices {
                let j = (i + 1) % outer.count
                out.append([outer[i], outer[j], inner[j], inner[i]])
            }
        }
        return out
    }

    /// Podstawa w płaszczyźnie (x, z) — x od osi ogona: prostokąt z zaokrąglonymi narożnikami przeciwnie do ruchu wskazówek zegara.
    static func baseRing() -> [P2] {
        let hx = base.length / 2 - base.radius
        let centres = [P2(hx, base.radius), P2(hx, base.height - base.radius), P2(-hx, base.height - base.radius), P2(-hx, base.radius)]
        var out: [P2] = []
        for (c, centre) in centres.enumerated() {
            for k in 0...base.segments {
                let a = (-90 + 90 * Double(c) + 90 * Double(k) / Double(base.segments)) * Double.pi / 180
                out.append(P2(centre.x + base.radius * cos(a), centre.y + base.radius * sin(a)))
            }
        }
        return out
    }

    /// Kolor rowków: kolor płyty przyciemniony (`shade`).
    static func grooveColor(_ color: String) -> String {
        let chars = Array(color)
        func v(_ k: Int) -> String {
            let n = chars.count >= k + 2 ? Int(String(chars[k..<k + 2]), radix: 16) ?? 0 : 0
            return String(format: "%02x", Int((Double(n) * shade + 0.5).rounded(.down)))
        }
        return "#\(v(1))\(v(3))\(v(5))"
    }

    // MARK: Karty magazynu

    /// Szukanie kart w magazynie (jedno zapytanie).
    static let search = "gwiazd"
    static let cardKeys = ["star_id", "tail_id", "base_id", "set_id"]

    /// Karta dekoru (jak `fallingStarCardKind` w CRM): `star`, `tail`, `base` albo `set` (jedna pozycja na cały dekor); `nil` — inna karta.
    static func cardKind(_ card: SceneCatalogEntry) -> String? {
        let text = "\(card.brand ?? "") \(card.model ?? "") \(card.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        guard has("gwiazd") else { return nil }
        if has("podstaw") { return "base" }
        if has("ogo[nń]") { return "tail" }
        if has("spadaj") { return "set" }
        if has("pi[eę]cioramien") { return "star" }
        return nil
    }

    /// Karty dekoru z wyników szukania — pierwsza karta każdego rodzaju (po nazwie).
    static func cards(_ items: [SceneCatalogItem]) -> [String: SceneCatalogItem] {
        var out: [String: SceneCatalogItem] = [:]
        for item in items.sorted(by: { $0.catalog.name.localizedCompare($1.catalog.name) == .orderedAscending }) {
            if let kind = cardKind(item.catalog), out[kind] == nil { out[kind] = item }
        }
        return out
    }

    private static func card(_ item: SceneItem, _ key: String) -> String? {
        guard let text = item.params[key]?.string, UUID(uuidString: text) != nil else { return nil }
        return text
    }

    /// Karty do listy sprzętu (jak `fallingStarWarehouse` w CRM): cały dekor (`set_id`) albo gwiazda, ogon i dwie podstawy.
    static func warehouse(_ item: SceneItem) -> [String] {
        guard item.kind == .scenery, item.params["piece"]?.string == piece else { return [] }
        if let set = card(item, "set_id") { return [set] }
        let b = card(item, "base_id")
        return [card(item, "star_id"), card(item, "tail_id"), b, b].compactMap { $0 }
    }

    /// Karty z magazynu, których jeszcze nie ma w parametrach: zestaw (jest — sam) albo gwiazda, ogon i podstawa.
    static func cardPatch(_ params: [String: SceneParam], _ cards: [String: SceneCatalogItem]?) -> [String: String] {
        guard let cards else { return [:] }
        if let set = cards["set"] { return params["set_id"]?.string == nil ? ["set_id": set.equipmentId] : [:] }
        var out: [String: String] = [:]
        for (key, kind) in [("star_id", "star"), ("tail_id", "tail"), ("base_id", "base")] where params[key]?.string == nil {
            if let card = cards[kind] { out[key] = card.equipmentId }
        }
        return out
    }
}
