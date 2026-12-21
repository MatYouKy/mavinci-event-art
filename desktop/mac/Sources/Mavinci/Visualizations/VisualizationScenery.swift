import AppKit
import Foundation

// Scenografia (u523, rodzaj `scenery`) — te same liczby i bryły co `visualizationScenery.ts` w CRM i `mavinci_cad/scenery.py`
// w wizualizatorze: płyty wycinane według projektu 2D — scenografia Gatsby (Art Deco) wokół ekranu: bok B1 (110 × 300 cm), bok B2
// (110 × 300 cm z łukiem w górnym narożniku), bok B3 (110 × 215,18 cm z tym samym łukiem) i góra nad ekranem (280 cm: 139,46 cm
// o wysokości 70 cm, dalej 50,27 cm). Łuk — krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm (z plików DXF projektu). Lewy
// i prawy element: łuk w zewnętrznym narożniku, wyższa część góry od środka; nadruk Art Deco z projektu SCENA-BACKDROP-1.ai
// (`VisualizationSceneryPrints.swift`, generowany z JSON w CRM). Bryła przodem w +x, środek obrysu w (0, 0), spód w z = 0;
// płyta grubości `thickness` (domyślnie 2 cm), nadruk 2 mm przed frontem. Komplet „Backdrop Gatsby” — 8 elementów w grupach wokół
// miejsca na ekran 3,40 m, góra na wierzchu boków B1 (3 m). Łączenie: bok do boku, góra na wierzchu boku; rozłączenie — „Rozgrupuj”.

enum SceneScenery {
    enum Piece: String, CaseIterable, Identifiable {
        case b1 = "gatsby-b1", b2 = "gatsby-b2", b3 = "gatsby-b3", top = "gatsby-top"
        var id: String { rawValue }
        var label: String {
            switch self {
            case .b1: return "Bok B1 (110 × 300 cm)"
            case .b2: return "Bok B2 z łukiem (110 × 300 cm)"
            case .b3: return "Bok B3 z łukiem (110 × 215 cm)"
            case .top: return "Góra nad ekranem (280 × 70 cm)"
            }
        }
        /// Szerokość × wysokość [m] (góra — długość × wysokość wyższej części).
        var w: Double { self == .top ? 2.8 : 1.1 }
        var h: Double {
            switch self {
            case .b1, .b2: return 3.0
            case .b3: return 2.1518
            case .top: return 0.7
            }
        }
        /// Kolor płyty w projekcie.
        var color: String {
            switch self {
            case .b1, .b2: return "#c9b375"
            case .b3: return "#404041"
            case .top: return "#58595b"
            }
        }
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

    /// Element scenografii (jak `ScenerySpec` w CRM).
    struct Spec: Equatable {
        var piece: Piece
        var side: Side
        var thickness: Double
        var color: String
        var print: Bool
        var w: Double { piece.w }
        var h: Double { piece.h }
        var top: Bool { piece == .top }
    }

    /// Nazwa elementu: „Gatsby — bok B1 lewy”, „Gatsby — góra nad ekranem prawa” (jak `sceneryLabel` w CRM).
    static func label(_ piece: Piece, _ side: Side) -> String {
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
        let thickness = p["thickness"]?.number.map { Swift.min(thicknessRange.upperBound, Swift.max(thicknessRange.lowerBound, $0)) } ?? thicknessDefault
        let color = p["color"]?.string.flatMap { $0.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil ? $0.lowercased() : nil } ?? piece.color
        return Spec(piece: piece, side: p["side"]?.string == "right" ? .right : .left, thickness: thickness, color: color, print: p["print"]?.bool != false)
    }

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
        case .b1:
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

    /// Obrys na rzucie w układzie elementu (płyta z nadrukiem).
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        (-spec.thickness / 2, spec.thickness / 2 + (spec.print ? printGap : 0), -spec.w / 2, spec.w / 2)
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

    /// Bryła (jak `sceneryMeshes` w CRM): płyta z obrysu (przód, tył, boki) i nadruk przed frontem.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let id = "scenery:\(spec.piece.rawValue):\(spec.side.rawValue):\(SceneStructures.mm(spec.thickness)):\(spec.color):\(spec.print ? 1 : 0)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            let body = parts.of(spec.color)
            let hw = spec.w / 2, x0 = -spec.thickness / 2, x1 = spec.thickness / 2
            func at(_ u: Double, _ v: Double, _ x: Double) -> V3 { V3(x, u - hw, v) }
            for poly in convexParts(spec.piece, spec.side) {
                body.flat(poly.map { at($0.x, $0.y, x1) }, V3(1, 0, 0))
                body.flat(poly.map { at($0.x, $0.y, x0) }, V3(-1, 0, 0))
            }
            let ring = outline(spec.piece, spec.side)
            for i in ring.indices {
                let a = ring[i], b = ring[(i + 1) % ring.count]
                let du = b.x - a.x, dv = b.y - a.y
                let l = (du * du + dv * dv).squareRoot()
                guard l >= 1e-9 else { continue }
                body.flat([at(a.x, a.y, x0), at(b.x, b.y, x0), at(b.x, b.y, x1), at(a.x, a.y, x1)], V3(0, dv / l, -du / l))
            }
            if spec.print {
                let x = x1 + printGap
                let n = V3(1, 0, 0)
                for layer in SceneSceneryPrints.all[spec.piece.rawValue]?[spec.side.rawValue] ?? [] {
                    let piece = parts.of(layer.color, "print")
                    let t = layer.tris.map { Double($0) / 1000 }
                    var k = 0
                    while k + 5 < t.count {
                        piece.tri(at(t[k], t[k + 1], x), at(t[k + 2], t[k + 3], x), at(t[k + 4], t[k + 5], x), n, n, n)
                        k += 6
                    }
                }
            }
            return parts.done("prop:\(id)")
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
        let along = (F.thickness - M.thickness) / 2
        let ty: Double, tz: Double, text: String
        if M.top && !F.top {
            ty = M.side == .left ? -F.w / 2 + M.w / 2 : F.w / 2 - M.w / 2
            tz = fixed.z + F.h
            text = "na wierzchu „\(fixed.name)” (\(SceneTower.metres(tz)))"
        } else {
            ty = (across >= 0 ? 1 : -1) * (F.w / 2 + M.w / 2)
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
