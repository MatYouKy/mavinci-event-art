import AppKit
import Foundation

// Plakat (u557, rodzaj `banner`) — te same liczby i bryły co `visualizationBanner.ts` w CRM i `mavinci_cad/banner.py` w wizualizatorze:
// wydruk na tkaninie z tunelami u góry i u dołu na rurki Ø 35 mm (Alustage), domyślnie 2 × 3 m (pliki Disco-1…5.pdf), grafika na froncie
// jak na ekranie (`params["image"]`). Mocowanie: `stands` — statywy Gravity na końcach górnej rurki (płyta WB 431 B, sztyca TLS P 431,
// przedłużka 50 cm Ø 35 mm i obejma obrotowa 35 mm: dwie obejmy plecami, szerokość 30 mm, rozstaw osi 64 mm — typowe wymiary, np. Doughty
// Atom 35 mm), `hanging` — podwieszony. Rząd plakatów: sąsiednie dzielą statyw na styku (`stand_left` / `stand_right` = false, patrząc
// na front). Układ elementu: front w +x, środek szerokości w y = 0 (patrząc na front lewa strona to −y), `z` — górna krawędź plakatu.
// Siatki tuneli, rurek, obejm i przedłużek — względem górnej krawędzi; płyta i sztyca — `SceneStructures.stand` (jak statyw pod lampą).

enum SceneBanner {
    enum Mount: String, CaseIterable, Identifiable {
        case stands, hanging
        var id: String { rawValue }
        var label: String { self == .stands ? "Na statywach Gravity" : "Podwieszony" }
    }

    enum Side: String { case left, right }

    struct Spec: Equatable {
        var width: Double
        var height: Double
        var mount: Mount
        /// Statyw z lewej / z prawej (patrząc na front); `false` — wspólny z sąsiednim plakatem.
        var left: Bool
        var right: Bool
    }

    /// Format domyślny i zakres [m].
    static let width = 2.0, height = 3.0, sizeRange = 0.5...6.0
    /// Grubość tkaniny w bryle, rurka Alustage Ø 35 mm, wycięcie tunelu przy krawędzi (obejma).
    static let fabric = 0.001, tubeR = 0.0175, sides = 16, cut = 0.05
    /// Obejma obrotowa 35 mm: promień zewnętrzny, szerokość, rozstaw osi obejm, wysokość łącznika.
    static let clampR = 0.0235, clampW = 0.03, clampCentres = 0.064, clampBody = 0.024
    /// Przedłużka sztycy 50 cm Ø 35 mm z tuleją łączącą ze sztycą.
    static let extLength = 0.5, extR = 0.0175, sleeveR = 0.0215, sleeveH = 0.06
    /// Górna krawędź nowego plakatu: na statywach (najdłuższa sztyca, w dół do centymetra) i podwieszonego.
    static let topStands = 2.91, topHanging = 3.2
    /// Rząd plakatów w palecie (ile).
    static let rows = [2, 3, 4, 5]
    static let frontColor = "#e9e6df", backColor = "#d9d6cf", tubeColor = "#c4c8cd", clampColor = "#b9bcc2", extColor = "#18191c"

    /// Oś rurki za frontem: obejma (promień zewnętrzny) dochodzi do tyłu tkaniny.
    static let tubeX = -(fabric + clampR)
    /// Oś rurki górnej poniżej górnej krawędzi.
    static let tubeDrop = fabric + tubeR
    /// Oś sztycy statywu za frontem: rozstaw osi obejmy obrotowej.
    static let poleX = tubeX - clampCentres
    /// Wierzch przedłużki poniżej górnej krawędzi (obejma sztycy równo z wierzchem przedłużki).
    static let extDrop = tubeDrop - clampW / 2
    private static let pocketBack = tubeX - tubeR - fabric
    private static let pocketH = 2 * fabric + 2 * tubeR

    private static func size(_ value: SceneParam?, _ fallback: Double) -> Double {
        guard let v = value?.number, v.isFinite else { return fallback }
        return Swift.min(sizeRange.upperBound, Swift.max(sizeRange.lowerBound, v))
    }

    /// Plakat z parametrów elementu (jak `bannerOf` w CRM).
    static func of(_ item: SceneItem) -> Spec {
        Spec(width: size(item.params["width"], width), height: size(item.params["height"], height),
             mount: item.params["mount"]?.string == Mount.hanging.rawValue ? .hanging : .stands,
             left: item.params["stand_left"]?.bool != false, right: item.params["stand_right"]?.bool != false)
    }

    /// Mocowanie z wpisu palety (`stands`, `hanging`); `nil` — rząd plakatów albo nieznany wpis.
    static func preset(_ preset: String?) -> Mount? { preset.flatMap(Mount.init(rawValue:)) }
    /// Liczba plakatów w rzędzie z wpisu palety (`row:3`); `nil` — pojedynczy plakat.
    static func rowPreset(_ preset: String?) -> Int? {
        guard let preset, preset.hasPrefix("row:"), let n = Int(preset.dropFirst(4)), rows.contains(n) else { return nil }
        return n
    }

    /// Statywy: strona (patrząc na front) i y osi sztycy w układzie elementu (na krawędzi plakatu).
    static func stands(_ spec: Spec) -> [(side: Side, y: Double)] {
        guard spec.mount == .stands else { return [] }
        var out: [(side: Side, y: Double)] = []
        if spec.left { out.append((.left, -spec.width / 2)) }
        if spec.right { out.append((.right, spec.width / 2)) }
        return out
    }

    /// Wierzch sztycy TLS P 431 (spód przedłużki) nad podłogą przy górnej krawędzi `top`.
    static func poleTop(_ top: Double) -> Double { top - extDrop - extLength }
    /// Sztyca TLS P 431 nad gniazdem płyty [m] przy górnej krawędzi `top` i płycie na `base`.
    static func poleLength(_ top: Double, base: Double = 0) -> Double { poleTop(top) - base - SceneStructures.Gravity.plateTop }
    /// Zakres górnej krawędzi na statywach (sztyca TLS P 431 od najkrótszej do najdłuższej), płyta na `base`.
    static func standRange(base: Double = 0) -> ClosedRange<Double> {
        func at(_ length: Double) -> Double { base + SceneStructures.Gravity.plateTop + length + extLength + extDrop }
        return at(SceneStructures.Gravity.tls.min)...at(SceneStructures.Gravity.tls.max)
    }
    /// Karty statywów do listy sprzętu (jak `bannerWarehouse` w CRM): płyta, sztyca i przedłużka na każdy statyw plakatu (wspólny liczy
    /// sąsiad).
    static func warehouse(_ item: SceneItem) -> [String] {
        guard item.kind == .banner else { return [] }
        let cards = ["stand_base_id", "stand_pole_id", "stand_ext_id"].compactMap { key -> String? in
            guard let text = item.params[key]?.string, UUID(uuidString: text) != nil else { return nil }
            return text
        }
        return Array(repeating: cards, count: stands(of(item)).count).flatMap { $0 }
    }

    /// Wysokość nad górną krawędzią (obejma wystaje 5 mm nad plakat).
    static func topExtra(_ spec: Spec) -> Double { stands(spec).isEmpty ? 0 : Swift.max(0, clampR - tubeDrop) }

    /// Obrys na rzucie w układzie elementu: tkanina z tunelami, z płytami statywów.
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let list = stands(spec)
        let half = SceneStructures.Gravity.plate / 2
        return (list.isEmpty ? pocketBack : Swift.min(pocketBack, poleX - half), list.isEmpty ? 0 : poleX + half,
                -spec.width / 2 - (list.contains { $0.side == .left } ? half : 0), spec.width / 2 + (list.contains { $0.side == .right } ? half : 0))
    }

    /// Części według koloru, w kolejności pierwszego użycia (jak `Pieces` w CRM).
    private final class Parts {
        private var order: [String] = []
        private var pieces: [String: SceneStructures.Piece] = [:]
        func of(_ color: String) -> SceneStructures.Piece {
            if let found = pieces[color] { return found }
            let piece = SceneStructures.Piece()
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

    /// Siatki bez tkaniny frontu i bez płyt i sztyc (jak `bannerMeshes` w CRM): tunele z rurkami u góry i u dołu, na statywach — obejmy
    /// obrotowe i przedłużki; z względem górnej krawędzi.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let list = stands(spec)
        let tag = list.map { String($0.side.rawValue.prefix(1)) }.joined()
        let id = "banner:\(SceneStructures.mm(spec.width)):\(SceneStructures.mm(spec.height)):\(tag.isEmpty ? "none" : tag)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            let w = spec.width / 2, r = tubeR
            let edge = Swift.min(cut, w / 2)
            let pocket = parts.of(backColor), tube = parts.of(tubeColor)
            // Tunele (tkanina zawinięta za frontem, z wycięciami przy krawędziach) i rurki Ø 35 mm na całą szerokość: u góry i u dołu.
            let rows: [(z0: Double, z1: Double, zt: Double)] = [
                (-pocketH, 0, -tubeDrop),
                (-spec.height, -spec.height + pocketH, -spec.height + tubeDrop),
            ]
            for row in rows {
                pocket.box(pocketBack, -fabric, -w + edge, w - edge, row.z0, row.z1)
                tube.frustum(SIMD3(tubeX, -w, row.zt), SIMD3(tubeX, w, row.zt), r, r, sides)
            }
            let metal = parts.of(clampColor), ext = parts.of(extColor)
            let zt = -tubeDrop, extTop = -extDrop
            let px = poleX, tx = tubeX
            for stand in list {
                let y = stand.y
                // Obejma rurki (oś wzdłuż y) i obejma sztycy (oś pionowa) plecami do siebie, łącznik między nimi.
                metal.frustum(SIMD3(tx, y - clampW / 2, zt), SIMD3(tx, y + clampW / 2, zt), clampR, clampR, sides, caps: false)
                metal.annulus(SIMD3(tx, y - clampW / 2, zt), SIMD3(0, -1, 0), r, clampR, sides)
                metal.annulus(SIMD3(tx, y + clampW / 2, zt), SIMD3(0, 1, 0), r, clampR, sides)
                metal.frustum(SIMD3(px, y, zt - clampW / 2), SIMD3(px, y, zt + clampW / 2), clampR, clampR, sides, caps: false)
                metal.annulus(SIMD3(px, y, zt - clampW / 2), SIMD3(0, 0, -1), extR, clampR, sides)
                metal.annulus(SIMD3(px, y, zt + clampW / 2), SIMD3(0, 0, 1), extR, clampR, sides)
                metal.box(px + clampR, tx - clampR, y - clampW / 2, y + clampW / 2, zt - clampBody / 2, zt + clampBody / 2)
                // Przedłużka 50 cm (wierzch równo z obejmą) i tuleja na styku ze sztycą TLS P 431.
                let extBottom = extTop - extLength
                ext.frustum(SIMD3(px, y, extBottom), SIMD3(px, y, extTop), extR, extR, sides)
                ext.frustum(SIMD3(px, y, extBottom - sleeveH / 2), SIMD3(px, y, extBottom + sleeveH / 2), sleeveR, sleeveR, sides)
            }
            return parts.done("prop:\(id)")
        }
    }

    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
    private static func sameDirection(_ a: Double, _ b: Double) -> Bool {
        abs((((a - b).truncatingRemainder(dividingBy: 360) + 540).truncatingRemainder(dividingBy: 360)) - 180) < 1
    }

    /// Rząd plakatów (jak `bannerRow` w CRM): N plakatów 2 × 3 m na statywach obok siebie, od lewej (patrząc na front), sąsiednie
    /// dzielą statyw na styku; układ grupy jak biblioteka grup (fronty w +x), środek rzędu w 0,0.
    static func row(_ count: Int) -> SceneBlock {
        let items = (0..<count).map { k -> SceneItem in
            var params: [String: SceneParam] = ["mount": .text(Mount.stands.rawValue)]
            if k > 0 { params["stand_left"] = .flag(false) }
            let y = ((-Double(count - 1) * width / 2 + Double(k) * width) * 10000).rounded() / 10000
            return SceneItem(id: "banner-\(k + 1)", kind: .banner, name: "Plakat \(k + 1)", equipmentId: nil, x: 0, y: y, z: topStands,
                             rotation: 0, tilt: 0, params: params, groups: ["banners"])
        }
        return SceneBlock(id: "row:\(count)", name: "Plakaty (\(count))", summary: nil, count: items.count, items: items,
                          groupNames: ["banners": "Plakaty (\(count))"], author: nil, createdAt: nil, canEdit: false)
    }

    /// Szybkie łączenie plakatów (jak `bannerLink` w CRM): para najbliższych plakatów o tym samym kierunku; plakat drugiej jednostki
    /// dosuwa się krawędzią do pierwszego (fronty w linii, górne krawędzie równo); oba na statywach — wspólny statyw na styku.
    struct Link {
        let fixedID: String, id: String
        let dx: Double, dy: Double, dz: Double
        /// Zmiany parametrów: element → klucz → wartość (`nil` — usuń parametr).
        let params: [String: [String: SceneParam?]]
        let text: String
    }
    static func link(_ first: [SceneItem], _ second: [SceneItem]) -> Link? {
        var best: (fixed: SceneItem, moved: SceneItem, d: Double)?
        for fixed in first where fixed.kind == .banner {
            for moved in second where moved.kind == .banner && sameDirection(fixed.rotation, moved.rotation) {
                let d = hypot(moved.x - fixed.x, moved.y - fixed.y)
                if let found = best, d >= found.d - 1e-9 { continue }
                best = (fixed, moved, d)
            }
        }
        guard let pair = best else { return nil }
        let fixed = pair.fixed, moved = pair.moved
        let F = of(fixed), M = of(moved)
        let t = fixed.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        let right = -(moved.x - fixed.x) * s + (moved.y - fixed.y) * c >= 0
        let ty = (right ? 1.0 : -1.0) * (F.width + M.width) / 2
        var params: [String: [String: SceneParam?]] = [:]
        let shared = F.mount == .stands && M.mount == .stands
        if shared {
            let fixedKey = right ? "stand_right" : "stand_left", movedKey = right ? "stand_left" : "stand_right"
            params[fixed.id] = [fixedKey: Optional<SceneParam>.none]
            params[moved.id] = [movedKey: Optional<SceneParam>.some(.flag(false))]
        }
        return Link(fixedID: fixed.id, id: moved.id, dx: r3(fixed.x - ty * s - moved.x), dy: r3(fixed.y + ty * c - moved.y),
                    dz: r3(fixed.z - moved.z), params: params, text: "obok „\(fixed.name)”" + (shared ? ", wspólny statyw na styku" : ""))
    }
}
