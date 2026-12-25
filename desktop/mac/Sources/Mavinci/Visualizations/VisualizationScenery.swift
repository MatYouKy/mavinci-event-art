import AppKit
import Foundation

// Scenografia (u523, rodzaj `scenery`) — te same liczby i bryły co `visualizationScenery.ts` w CRM i `mavinci_cad/scenery.py`
// w wizualizatorze: płyty wycinane według projektu 2D — scenografia Gatsby (Art Deco) wokół ekranu: bok B1 (110 × 300 cm), bok B2
// (110 × 300 cm z łukiem w górnym narożniku), bok B3 (110 × 215,18 cm z tym samym łukiem) i góra nad ekranem (280 cm: 139,46 cm
// o wysokości 70 cm, dalej 50,27 cm), od u524 także dekor stojący „wnęka” (211,24 × 220 cm: czarne skrzydła z tyłu, złote pasy,
// czarny środek z przodu — trzy warstwy płyt). Łuk — krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm (z plików DXF projektu). Lewy
// i prawy element: łuk w zewnętrznym narożniku, wyższa część góry od środka; nadruk Art Deco z projektu SCENA-BACKDROP-1.ai
// (`VisualizationSceneryPrints.swift`, generowany z JSON w CRM). Bryła przodem w +x, środek obrysu w (0, 0), spód w z = 0;
// płyta grubości `thickness` (domyślnie 2 cm), nadruk 2 mm przed frontem. Komplet „Backdrop Gatsby” — 8 elementów w grupach wokół
// miejsca na ekran 3,40 m, góra na wierzchu boków B1 (3 m). Łączenie: bok do boku, góra na wierzchu boku; rozłączenie — „Rozgrupuj”.
// Spadająca gwiazda (u558, `falling-star`): gwiazda na ogonie z dwiema podstawami — kształty i liczby w `VisualizationFallingStar.swift`;
// dwie warstwy płyt (ogon z tyłu, gwiazda przed nim), rowki na froncie gwiazdy, podstawy prostopadle do ogona; strona — ogon w lewo
// albo w prawo.

enum SceneScenery {
    enum Piece: String, CaseIterable, Identifiable {
        case b1 = "gatsby-b1", b2 = "gatsby-b2", b3 = "gatsby-b3", top = "gatsby-top", stand = "gatsby-stand"
        case fallingStar = "falling-star"
        var id: String { rawValue }
        var label: String {
            switch self {
            case .b1: return "Bok B1 (110 × 300 cm)"
            case .b2: return "Bok B2 z łukiem (110 × 300 cm)"
            case .b3: return "Bok B3 z łukiem (110 × 215 cm)"
            case .top: return "Góra nad ekranem (280 × 70 cm)"
            case .stand: return "Dekor stojący — wnęka (211 × 220 cm)"
            case .fallingStar: return "Spadająca gwiazda (gwiazda, ogon, 2 podstawy)"
            }
        }
        /// Szerokość × wysokość [m] (góra — długość × wysokość wyższej części).
        var w: Double {
            switch self {
            case .top: return 2.8
            case .stand: return 2.1124
            case .fallingStar: return SceneFallingStar.w
            default: return 1.1
            }
        }
        var h: Double {
            switch self {
            case .b1, .b2: return 3.0
            case .b3: return 2.1518
            case .top: return 0.7
            case .stand: return 2.2
            case .fallingStar: return SceneFallingStar.h
            }
        }
        /// Kolor płyty w projekcie.
        var color: String {
            switch self {
            case .b1, .b2: return "#c9b375"
            case .b3: return "#404041"
            case .top: return "#58595b"
            case .stand: return "#1d1d1b"
            case .fallingStar: return SceneFallingStar.color
            }
        }
        /// Element lewy i prawy (łuk, nadruk; spadająca gwiazda — ogon w lewo albo w prawo); `false` — jeden element.
        var sided: Bool { self != .stand }
        /// Nadruk z projektu.
        var printed: Bool { self != .stand && self != .fallingStar }
        /// Grubość płyty nowego elementu: 2 cm, spadająca gwiazda (u558) — 1 cm z kart.
        var thickness: Double { self == .fallingStar ? SceneFallingStar.thickness : SceneScenery.thicknessDefault }
    }

    /// Strona w panelu elementu (jak `scenerySideLabel` w CRM): lewy / prawy, spadająca gwiazda — ogon w lewo / w prawo.
    static func sideLabel(_ piece: Piece, _ side: Side) -> String {
        piece == .fallingStar ? "Ogon w \(side == .left ? "lewo" : "prawo")" : side.label
    }

    enum Side: String, CaseIterable, Identifiable {
        case left, right
        var id: String { rawValue }
        var label: String { self == .left ? "Lewy" : "Prawy" }
    }

    static let corner = (w: 1.0984, h: 0.8472, handle: 0.6066, segments: 24)
    static let topPart = (full: 1.3946, low: 0.5027)
    static let thicknessRange = 0.003...0.3, thicknessDefault = 0.02
    static let printGap = 0.002
    /// Komplet: miejsce na ekran między bokami B1 i wysokość spodu góry nad ekranem.
    static let setGap = 3.4, topZ = 3.0
    static let setLabel = "Backdrop Gatsby — komplet (8 elementów)"
    /// Dekor stojący „wnęka” (u524, jak `SCENERY.stand` w CRM): płyty patrząc na front — y od osi środka, z od podłogi [m], przeciwnie
    /// do ruchu wskazówek zegara; warstwa 0 — z tyłu; `accent` — płyta złota. Z rysunku 1:1, dolne narożniki skrzydeł na podłodze.
    static let standAccent = "#d3bb73", standLayers = 3
    static let standPanels: [(layer: Int, accent: Bool, points: [SIMD2<Double>])] = [
        (0, false, [SIMD2(-0.7323, 0), SIMD2(-0.3181, 0), SIMD2(-0.42, 1.253), SIMD2(-1.0551, 1.0548)]),
        (0, false, [SIMD2(0.3181, 0), SIMD2(0.7324, 0), SIMD2(1.0573, 1.0799), SIMD2(0.4225, 1.2813)]),
        (1, true, [SIMD2(-0.5266, 0), SIMD2(-0.2286, 0), SIMD2(-0.2286, 1.786), SIMD2(-0.7714, 1.6017)]),
        (1, true, [SIMD2(0.2286, 0), SIMD2(0.5266, 0), SIMD2(0.7714, 1.6004), SIMD2(0.2286, 1.7846)]),
        (2, false, [SIMD2(-0.298, 0), SIMD2(0.298, 0), SIMD2(0.5, 2.0), SIMD2(0, 2.2), SIMD2(-0.5, 2.0)]),
    ]

    /// Element scenografii (jak `ScenerySpec` w CRM).
    struct Spec: Equatable {
        var piece: Piece
        var side: Side
        var thickness: Double
        var color: String
        /// Kolor płyt złotych dekoru stojącego.
        var accent: String
        var print: Bool
        var w: Double { piece.w }
        var h: Double { piece.h }
        var top: Bool { piece == .top }
    }

    /// Nazwa elementu: „Gatsby — bok B1 lewy”, „Gatsby — góra nad ekranem prawa” (jak `sceneryLabel` w CRM).
    static func label(_ piece: Piece, _ side: Side) -> String {
        if piece == .fallingStar { return "Spadająca gwiazda — ogon w \(side == .left ? "lewo" : "prawo")" }
        if piece == .stand { return "Gatsby — dekor stojący (wnęka)" }
        if piece == .top { return "Gatsby — góra nad ekranem \(side == .left ? "lewa" : "prawa")" }
        return "Gatsby — bok \(String(piece.rawValue.suffix(2)).uppercased()) \(side == .left ? "lewy" : "prawy")"
    }

    /// Wpis palety `kształt:strona` (np. `gatsby-b2:left`); `nil` — inny wpis (np. komplet `set:gatsby`).
    static func preset(_ value: String?) -> (piece: Piece, side: Side)? {
        let parts = (value ?? "").split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 2, let piece = Piece(rawValue: parts[0]), let side = Side(rawValue: parts[1]) else { return nil }
        return (piece, side)
    }

    /// Element z parametrów (jak `sceneryOf` w CRM).
    static func of(_ item: SceneItem) -> Spec {
        let p = item.params
        let piece = p["piece"]?.string.flatMap(Piece.init(rawValue:)) ?? .b1
        let thickness = p["thickness"]?.number.map { Swift.min(thicknessRange.upperBound, Swift.max(thicknessRange.lowerBound, $0)) } ?? piece.thickness
        func hex(_ key: String) -> String? {
            p[key]?.string.flatMap { $0.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil ? $0.lowercased() : nil }
        }
        return Spec(piece: piece, side: piece.sided && p["side"]?.string == "right" ? .right : .left, thickness: thickness, color: hex("color") ?? piece.color,
                    accent: piece == .stand ? hex("accent") ?? standAccent : standAccent, print: piece.printed && p["print"]?.bool != false)
    }

    /// Liczba warstw płyt (dekor stojący — trzy, jedna za drugą; spadająca gwiazda — ogon i gwiazda przed nim).
    static func layers(_ piece: Piece) -> Int { piece == .stand ? standLayers : piece == .fallingStar ? 2 : 1 }

    private typealias V3 = SIMD3<Double>
    private typealias P2 = SIMD2<Double>

    private static func bezier(_ p0: P2, _ p1: P2, _ p2: P2, _ p3: P2, _ n: Int) -> [P2] {
        (1...n).map { k in
            let t = Double(k) / Double(n)
            let s = 1 - t
            let a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t
            return P2(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y)
        }
    }

    /// Obrys patrząc na front [m]: u od lewej krawędzi, v od dołu, przeciwnie do ruchu wskazówek zegara (jak `sceneryOutline`).
    static func outline(_ piece: Piece, _ side: Side) -> [SIMD2<Double>] {
        let W = piece.w, H = piece.h, C = corner
        var ring: [P2]
        switch piece {
        case .b2:
            let p0 = P2(W, H - C.h), p3 = P2(W - C.w, H)
            ring = [P2(0, 0), P2(W, 0), p0] + bezier(p0, P2(W, H - C.h + C.handle), P2(W - C.w + C.handle, H), p3, C.segments) + [P2(0, H)]
        case .b3:
            let p0 = P2(C.w, H), p3 = P2(0, H - C.h)
            ring = [P2(0, 0), P2(W, 0), P2(W, H), p0] + bezier(p0, P2(C.w - C.handle, H), P2(0, H - C.h + C.handle), p3, C.segments)
        case .top:
            let T = topPart
            ring = [P2(0, 0), P2(W, 0), P2(W, H), P2(W - T.full, H), P2(W - T.full, T.low), P2(0, T.low)]
        case .b1, .stand, .fallingStar:
            ring = [P2(0, 0), P2(W, 0), P2(W, H), P2(0, H)]
        }
        let mirrored = (piece == .b2 && side == .left) || ((piece == .b3 || piece == .top) && side == .right)
        return mirrored ? ring.reversed().map { P2(W - $0.x, $0.y) } : ring
    }

    /// Obrys jako wielokąty wypukłe (przód i tył płyty): góra — dwa prostokąty, reszta — cały obrys.
    static func convexParts(_ piece: Piece, _ side: Side) -> [[SIMD2<Double>]] {
        guard piece == .top else { return [outline(piece, side)] }
        let W = piece.w, H = piece.h, T = topPart
        let low = side == .left ? (0.0, W - T.full) : (T.full, W)
        let full = side == .left ? (W - T.full, W) : (0.0, T.full)
        return [
            [P2(low.0, 0), P2(low.1, 0), P2(low.1, T.low), P2(low.0, T.low)],
            [P2(full.0, 0), P2(full.1, 0), P2(full.1, H), P2(full.0, H)],
        ]
    }

    /// Płyta elementu w układzie elementu (y w poprzek, z od spodu): złota, warstwa od tyłu, wielokąty wypukłe i obrys (jak
    /// `SceneryPanel` w CRM).
    struct Panel {
        let accent: Bool
        let layer: Int
        let parts: [[SIMD2<Double>]]
        let ring: [SIMD2<Double>]
    }

    /// Płyty elementu (boki i góra — jedna płyta z obrysu, dekor stojący — płyty warstw; jak `sceneryPanels` w CRM).
    static func panels(_ piece: Piece, _ side: Side) -> [Panel] {
        if piece == .stand { return standPanels.map { Panel(accent: $0.accent, layer: $0.layer, parts: [$0.points], ring: $0.points) } }
        if piece == .fallingStar {
            let F = SceneFallingStar.self
            let tail = F.tail(side), star = F.starRing(side)
            let centre = P2(F.y(side, F.star.center.x), F.star.center.y)
            return [
                Panel(accent: false, layer: 0, parts: tail.tris, ring: tail.ring),
                Panel(accent: false, layer: 1, parts: star.indices.map { [centre, star[$0], star[($0 + 1) % star.count]] }, ring: star),
            ]
        }
        let hw = piece.w / 2
        func shift(_ poly: [P2]) -> [P2] { poly.map { P2($0.x - hw, $0.y) } }
        return [Panel(accent: false, layer: 0, parts: convexParts(piece, side).map(shift), ring: shift(outline(piece, side)))]
    }

    /// Front elementu (przód płyty najbliżej widowni, bez nadruku) w układzie elementu [m].
    static func front(_ spec: Spec) -> Double { Double(layers(spec.piece)) * spec.thickness / 2 }

    /// Obrys na rzucie w układzie elementu (płyty z nadrukiem).
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let ys = panels(spec.piece, spec.side).flatMap { $0.ring.map(\.x) }
        let f = front(spec)
        // Spadająca gwiazda (u558): podstawy po 30 cm przed i za osią ogona.
        let reach = spec.piece == .fallingStar ? SceneFallingStar.base.length / 2 : 0
        let axis = -spec.thickness / 2
        return (Swift.min(-f, axis - reach), Swift.max(f + (spec.print ? printGap : 0), axis + reach), ys.min() ?? -spec.w / 2, ys.max() ?? spec.w / 2)
    }

    /// Wierzch elementu nad spodem [m].
    static func top(_ spec: Spec) -> Double { spec.h }

    /// Części według koloru i grupy (nadruk osobno), w kolejności pierwszego użycia (jak `Pieces` w CRM).
    private final class Parts {
        private var order: [String] = []
        private var pieces: [String: (color: String, piece: SceneStructures.Piece)] = [:]
        func of(_ color: String, _ group: String = "") -> SceneStructures.Piece {
            let key = "\(group)|\(color)"
            if let found = pieces[key] { return found.piece }
            let piece = SceneStructures.Piece()
            pieces[key] = (color, piece)
            order.append(key)
            return piece
        }
        func done(_ prefix: String) -> [StructureMesh] {
            var out: [StructureMesh] = []
            for key in order {
                guard let entry = pieces[key], !entry.piece.positions.isEmpty else { continue }
                var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
                for p in entry.piece.positions {
                    lo = pointwiseMin(lo, p)
                    hi = pointwiseMax(hi, p)
                }
                let mesh = MeyerMesh(key: "\(prefix):\(out.count)", color: NSColor(hex: entry.color) ?? .gray, positions: entry.piece.positions,
                                     normals: entry.piece.normals)
                out.append(StructureMesh(mesh: mesh, min: lo, max: hi))
            }
            return out
        }
    }

    /// Bryła (jak `sceneryMeshes` w CRM): płyty z obrysów (przód, tył, boki; kolejne warstwy jedna przed drugą) i nadruk przed
    /// frontem.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let id = "scenery:\(spec.piece.rawValue):\(spec.side.rawValue):\(SceneStructures.mm(spec.thickness)):\(spec.color):\(spec.accent)"
            + ":\(spec.print ? 1 : 0)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            let t = spec.thickness
            let count = Double(layers(spec.piece))
            func at(_ y: Double, _ z: Double, _ x: Double) -> V3 { V3(x, y, z) }
            var front = 0.0
            for panel in panels(spec.piece, spec.side) {
                let body = parts.of(panel.accent ? spec.accent : spec.color)
                let x0 = (-count * t) / 2 + Double(panel.layer) * t
                let x1 = x0 + t
                front = Swift.max(front, x1)
                for poly in panel.parts {
                    body.flat(poly.map { at($0.x, $0.y, x1) }, V3(1, 0, 0))
                    body.flat(poly.map { at($0.x, $0.y, x0) }, V3(-1, 0, 0))
                }
                let ring = panel.ring
                for i in ring.indices {
                    let a = ring[i], b = ring[(i + 1) % ring.count]
                    let dy = b.x - a.x, dz = b.y - a.y
                    let l = (dy * dy + dz * dz).squareRoot()
                    guard l >= 1e-9 else { continue }
                    body.flat([at(a.x, a.y, x0), at(b.x, b.y, x0), at(b.x, b.y, x1), at(a.x, a.y, x1)], V3(0, dz / l, -dy / l))
                }
            }
            if spec.piece == .fallingStar { fallingStarExtras(parts, spec, front) }
            if spec.print {
                let x = front + printGap
                let hw = spec.w / 2
                let n = V3(1, 0, 0)
                for layer in SceneSceneryPrints.all[spec.piece.rawValue]?[spec.side.rawValue] ?? [] {
                    let piece = parts.of(layer.color, "print")
                    let tr = layer.tris.map { Double($0) / 1000 }
                    var k = 0
                    while k + 5 < tr.count {
                        piece.tri(at(tr[k] - hw, tr[k + 1], x), at(tr[k + 2] - hw, tr[k + 3], x), at(tr[k + 4] - hw, tr[k + 5], x), n, n, n)
                        k += 6
                    }
                }
            }
            return parts.done("prop:\(id)")
        }
    }

    /// Spadająca gwiazda (u558, jak `fallingStarExtras` w CRM): rowki przed frontem gwiazdy (kolor płyty przyciemniony) i podstawy
    /// prostopadle do ogona — płyty w płaszczyźnie (x, z) w osi ogona, grubości płyty, w osiach nacięć.
    private static func fallingStarExtras(_ parts: Parts, _ spec: Spec, _ front: Double) {
        let F = SceneFallingStar.self
        let grooves = parts.of(F.grooveColor(spec.color))
        let gx = front + F.star.gap
        for quad in F.grooves(spec.side) { grooves.flat(quad.map { V3(gx, $0.x, $0.y) }, V3(1, 0, 0)) }
        let body = parts.of(spec.color)
        let t = spec.thickness
        let axis = -t / 2
        let ring = F.baseRing()
        for u in F.base.at {
            let y = F.y(spec.side, u)
            let y0 = y - t / 2, y1 = y + t / 2
            body.flat(ring.map { V3(axis + $0.x, y1, $0.y) }, V3(0, 1, 0))
            body.flat(ring.map { V3(axis + $0.x, y0, $0.y) }, V3(0, -1, 0))
            for i in ring.indices {
                let a = ring[i], b = ring[(i + 1) % ring.count]
                let dx = b.x - a.x, dz = b.y - a.y
                let l = (dx * dx + dz * dz).squareRoot()
                guard l >= 1e-9 else { continue }
                body.flat([V3(axis + a.x, y0, a.y), V3(axis + b.x, y0, b.y), V3(axis + b.x, y1, b.y), V3(axis + a.x, y1, a.y)], V3(dz / l, 0, -dx / l))
            }
        }
    }

    // MARK: Łączenie

    private static func sameDirection(_ a: Double, _ b: Double) -> Bool {
        let d = ((a - b).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        return Swift.min(d, 360 - d) <= 0.5
    }

    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

    /// Dosunięcie przy łączeniu dwóch elementów o tym samym kierunku (jak `sceneryAnchor` w CRM): góra nad ekranem na wierzchu boku
    /// (lewa — lewym końcem równo z lewą krawędzią boku, prawa — prawym), inaczej drugi element krawędzią obok (fronty w jednej
    /// linii, ta sama wysokość podstawy). `nil` — to nie para scenografii albo już na miejscu.
    static func anchor(_ a: SceneItem, _ b: SceneItem) -> SceneTower.Anchor? {
        guard a.kind == .scenery, b.kind == .scenery, sameDirection(a.rotation, b.rotation) else { return nil }
        let sa = of(a), sb = of(b)
        let swap = sa.top && !sb.top
        let fixed = swap ? b : a, moved = swap ? a : b
        let F = swap ? sb : sa, M = swap ? sa : sb
        let r = fixed.rotation * .pi / 180
        let c = cos(r), s = sin(r)
        let across = -(moved.x - fixed.x) * s + (moved.y - fixed.y) * c
        let along = front(F) - front(M)
        let ff = footprint(F), fm = footprint(M)
        let ty: Double, tz: Double, text: String
        if M.top && !F.top {
            ty = M.side == .left ? ff.y0 - fm.y0 : ff.y1 - fm.y1
            tz = fixed.z + F.h
            text = "na wierzchu „\(fixed.name)” (\(SceneTower.metres(tz)))"
        } else {
            ty = across >= 0 ? ff.y1 - fm.y0 : ff.y0 - fm.y1
            tz = fixed.z
            text = "obok „\(fixed.name)”"
        }
        let dx = r3(fixed.x + along * c - ty * s - moved.x)
        let dy = r3(fixed.y + along * s + ty * c - moved.y)
        let dz = r3(tz - moved.z)
        return dx != 0 || dy != 0 || dz != 0 ? SceneTower.Anchor(id: moved.id, dx: dx, dy: dy, dz: dz, text: text) : nil
    }

    private static func corners(_ item: SceneItem) -> [P2] {
        let f = footprint(of(item))
        let r = item.rotation * .pi / 180
        let c = cos(r), s = sin(r)
        return [P2(f.x0, f.y0), P2(f.x1, f.y0), P2(f.x1, f.y1), P2(f.x0, f.y1)].map { P2(item.x + $0.x * c - $0.y * s, item.y + $0.x * s + $0.y * c) }
    }

    private static func segmentGap(_ p: P2, _ a: P2, _ b: P2) -> Double {
        let d = b - a
        let l2 = d.x * d.x + d.y * d.y
        let t = l2 > 0 ? Swift.min(1, Swift.max(0, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0
        let q = a + d * t
        return ((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y)).squareRoot()
    }

    /// Najmniejsza odległość obrysów dwóch elementów na rzucie — z wysokością (góra nad bokiem).
    private static func gap(_ a: SceneItem, _ b: SceneItem) -> Double {
        let ca = corners(a), cb = corners(b)
        var best = Double.infinity
        for (p, ring) in ca.map({ ($0, cb) }) + cb.map({ ($0, ca) }) {
            for i in 0..<4 { best = Swift.min(best, segmentGap(p, ring[i], ring[(i + 1) % 4])) }
        }
        let ha = of(a).h, hb = of(b).h
        let vertical = Swift.max(0, b.z - (a.z + ha), a.z - (b.z + hb))
        return (best * best + vertical * vertical).squareRoot()
    }

    /// Para do łączenia z dwóch jednostek zaznaczenia (jak `sceneryClosest` w CRM): najbliższe sobie elementy scenografii (przy
    /// równej odległości — bliższe środkami); `nil` — w którejś jednostce nie ma scenografii.
    static func closest(_ first: [SceneItem], _ second: [SceneItem]) -> (SceneItem, SceneItem)? {
        var best: (SceneItem, SceneItem)?
        var distance = Double.infinity, spread = Double.infinity
        for a in first where a.kind == .scenery {
            for b in second where b.kind == .scenery {
                let d = gap(a, b)
                let ma = V3(a.x, a.y, a.z + of(a).h / 2), mb = V3(b.x, b.y, b.z + of(b).h / 2)
                let m = ((ma - mb) * (ma - mb)).sum().squareRoot()
                if d < distance - 1e-6 || (abs(d - distance) <= 1e-6 && m < spread - 1e-9) {
                    distance = d
                    spread = m
                    best = (a, b)
                }
            }
        }
        return best
    }

    // MARK: Komplet

    /// Komplet „Backdrop Gatsby” w układzie grupy (jak `scenerySet` w CRM): x — w głąb od sceny, y — w poprzek (w lewo patrząc
    /// ze sceny, więc lewa strona patrząc na scenę to −y); grupy „Backdrop Gatsby” → „Bok lewy”, „Bok prawy”, „Góra nad ekranem”.
    static func gatsbySet() -> SceneBlock {
        func at(_ side: Side, _ offset: Double) -> Double { ((side == .left ? -1 : 1) * offset * 10000).rounded() / 10000 }
        func item(_ piece: Piece, _ side: Side, _ across: Double, _ z: Double, _ groups: [String]) -> SceneItem {
            SceneItem(id: "\(piece.rawValue)-\(side.rawValue)", kind: .scenery, name: label(piece, side), equipmentId: nil, x: 0, y: at(side, across), z: z,
                      rotation: 0, tilt: 0, params: ["piece": .text(piece.rawValue), "side": .text(side.rawValue)], groups: groups)
        }
        var items: [SceneItem] = []
        for side in Side.allCases {
            let g = ["gatsby", "gatsby-\(side.rawValue)"]
            items.append(item(.b3, side, setGap / 2 + Piece.b1.w + Piece.b2.w + Piece.b3.w / 2, 0, g))
            items.append(item(.b2, side, setGap / 2 + Piece.b1.w + Piece.b2.w / 2, 0, g))
            items.append(item(.b1, side, setGap / 2 + Piece.b1.w / 2, 0, g))
        }
        for side in Side.allCases { items.append(item(.top, side, Piece.top.w / 2, topZ, ["gatsby", "gatsby-top"])) }
        return SceneBlock(id: "set:gatsby", name: "Backdrop Gatsby", summary: nil, count: items.count, items: items,
                          groupNames: ["gatsby": "Backdrop Gatsby", "gatsby-left": "Bok lewy", "gatsby-right": "Bok prawy", "gatsby-top": "Góra nad ekranem"],
                          author: nil, createdAt: nil, canEdit: false)
    }
}
