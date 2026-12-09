import AppKit
import Foundation

// Meble sceniczne i parawany (u471, rodzaj `furniture`) — te same liczby i bryły co `visualizationFurniture.ts` w CRM
// i `mavinci_cad/furniture.py` w wizualizatorze: sofa (2- albo 3-osobowa), fotel, krzesło, krzesło reżyserskie, hoker barowy
// składany i parawan (rama z tkaniną jak Vonyx DJ Screen — 4 panele 70 × 120 cm, pikowany, trzcinowy). Bryła przodem w +x, środek
// w (0, 0), podłoga w z = 0; wymiary z karty magazynu albo typowe (sofa 88 × 80 cm, 65 cm na miejsce, fotel 86 × 86 × 80 cm,
// krzesło 46 × 52 × 88 cm, krzesło reżyserskie 56 × 50 × 86 cm, hoker 45 × 40 × 96 cm). Parawan — panele w zygzak (co drugi
// odchylony o `fold` w drugą stronę), środek obrysu w (0, 0).

enum SceneFurniture {
    enum Kind: String, CaseIterable, Identifiable {
        case sofa, armchair, chair, director, barStool = "bar_stool", screen
        var id: String { rawValue }
        var label: String {
            switch self {
            case .sofa: return "Sofa"
            case .armchair: return "Fotel"
            case .chair: return "Krzesło"
            case .director: return "Krzesło reżyserskie"
            case .barStool: return "Hoker barowy"
            case .screen: return "Parawan"
            }
        }
        /// Początkowe szukanie karty w magazynie (jak `furnitureQuery` w CRM).
        var query: String {
            switch self {
            case .screen: return "parawan"
            case .barStool: return "hoker"
            case .sofa: return "sofa"
            case .armchair: return "fotel"
            case .chair, .director: return "krzesło"
            }
        }
    }

    enum Style: String, CaseIterable, Identifiable {
        case frame, quilted, reed
        var id: String { rawValue }
        var label: String {
            switch self {
            case .frame: return "Rama z tkaniną (Lycra)"
            case .quilted: return "Pikowany"
            case .reed: return "Trzcinowy"
            }
        }
    }

    /// Gotowe meble w palecie (bez karty z magazynu, jak `FURNITURE_PRESETS` w CRM).
    static let presets: [(id: String, kind: Kind, seats: Int?, label: String)] = [
        ("sofa3", .sofa, 3, "Sofa 3-osobowa"), ("sofa2", .sofa, 2, "Sofa 2-osobowa"), ("armchair", .armchair, nil, "Fotel"),
        ("chair", .chair, nil, "Krzesło"), ("director", .director, nil, "Krzesło reżyserskie"), ("bar_stool", .barStool, nil, "Hoker barowy"),
        ("screen", .screen, nil, "Parawan"),
    ]

    static let metal = "#1c1c1e", legs = "#2b2622"
    static let sofa = (seat: 0.65, arm: 0.16, d: 0.88, h: 0.8, legs: 0.1, base: 0.36, seatTop: 0.45, armTop: 0.63, back: 0.2, recline: 12.0,
                       color: "#4f5560")
    static let armchair = (w: 0.86, d: 0.86, h: 0.8, arm: 0.17, color: "#4f5560")
    static let chair = (w: 0.46, d: 0.52, h: 0.88, seat: 0.46, color: "#2a2a2d")
    static let director = (w: 0.56, d: 0.5, h: 0.86, seat: 0.53, arm: 0.76, color: "#1c1c1e")
    static let barStool = (w: 0.45, d: 0.4, h: 0.96, seat: 0.77, tube: 0.011, footrest: 0.3, color: "#1c1c1e")
    /// Wymiary krzeseł i hokera z karty — w tych granicach.
    static let cardW = 0.3...1.2, cardD = 0.3...1.2, cardH = 0.4...1.4
    static let screenPanels = 2...12, screenFold = 0.0...80.0, screenWidth = 0.5...12.0, screenHeight = 0.3...3.0
    static let frame = (panels: 4, width: 2.8, height: 1.2, thickness: 0.03, fold: 20.0, tube: 0.0125, foot: 0.14, color: "#f2f1ec")
    static let quilted = (panel: 0.5, width: 3.5, height: 1.2, thickness: 0.02, fold: 25.0, tuft: 0.15, color: "#1a1a1d")
    static let reed = (segment: 0.3, width: 5.0, height: 1.5, thickness: 0.005, fold: 30.0, strip: 0.012, shade: 0.82, color: "#c9ab74")

    /// Mebel do bryły (jak `FurnitureSpec` w CRM).
    struct Spec: Equatable {
        var kind: Kind
        var w: Double, d: Double, h: Double
        var seats: Int
        var color: String
        var style: Style
        var panels: Int
        var fold: Double
        var thickness: Double
    }

    private static func clamp(_ v: Double, _ r: ClosedRange<Double>) -> Double { Swift.min(r.upperBound, Swift.max(r.lowerBound, v)) }
    private static func has(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Rodzaj mebla z karty magazynu (jak `furnitureCardType` w CRM); `nil` — karta nie jest meblem ani parawanem.
    static func cardType(_ card: SceneCatalogEntry?) -> Kind? {
        guard let card else { return nil }
        let text = "\(card.name) \(card.brand ?? "") \(card.model ?? "")"
        if has(text, #"parawan|dj\s*-?screen|fasad|facade"#) { return .screen }
        if has(text, #"hoker|krzes\w*\s+barow|stołek\s+barow"#) { return .barStool }
        if has(text, #"re[żz]yser|director"#) { return .director }
        if has(text, "fotel") { return .armchair }
        if has(text, #"\bsofa|kanap"#) { return .sofa }
        if has(text, "krzes") { return .chair }
        return nil
    }

    /// Wygląd parawanu z karty (jak `screenCardStyle` w CRM).
    static func cardStyle(_ card: SceneCatalogEntry?) -> Style? {
        guard let card, cardType(card) == .screen else { return nil }
        let text = "\(card.name) \(card.brand ?? "") \(card.model ?? "")"
        if has(text, "trzcin|bambus|reed") { return .reed }
        if has(text, "pikow|materia[łl]|quilt") { return .quilted }
        return .frame
    }

    /// Domyślny kolor mebla albo parawanu.
    static func color(_ kind: Kind, _ style: Style) -> String {
        switch kind {
        case .screen:
            switch style {
            case .frame: return frame.color
            case .quilted: return quilted.color
            case .reed: return reed.color
            }
        case .sofa: return sofa.color
        case .armchair: return armchair.color
        case .chair: return chair.color
        case .director: return director.color
        case .barStool: return barStool.color
        }
    }

    /// Mebel z parametrów elementu i karty (jak `furnitureOf` w CRM).
    static func of(_ item: SceneItem, _ card: SceneCatalogEntry?) -> Spec {
        let p = item.params
        let kind = p["type"]?.string.flatMap(Kind.init(rawValue:)) ?? cardType(card) ?? .chair
        let style = p["style"]?.string.flatMap(Style.init(rawValue:)) ?? cardStyle(card) ?? .frame
        let own = p["color"]?.string
        let color = own.flatMap { $0.count == 7 && NSColor(hex: $0) != nil ? $0.lowercased() : nil } ?? Self.color(kind, style)
        let size = card?.size
        var spec = Spec(kind: kind, w: 0, d: 0, h: 0, seats: 1, color: color, style: style, panels: 1, fold: 0, thickness: 0)
        switch kind {
        case .screen:
            let look: (width: Double, height: Double, thickness: Double, fold: Double)
            switch style {
            case .frame: look = (frame.width, frame.height, frame.thickness, frame.fold)
            case .quilted: look = (quilted.width, quilted.height, quilted.thickness, quilted.fold)
            case .reed: look = (reed.width, reed.height, reed.thickness, reed.fold)
            }
            spec.w = clamp(p["width"]?.number ?? size?.w ?? look.width, screenWidth)
            spec.h = clamp(p["height"]?.number ?? size?.h ?? look.height, screenHeight)
            spec.thickness = clamp(size?.d ?? look.thickness, 0.003...0.06)
            spec.fold = clamp(p["fold"]?.number ?? look.fold, screenFold)
            let auto: Double = style == .frame ? Double(frame.panels) : (spec.w / (style == .quilted ? quilted.panel : reed.segment)).rounded()
            spec.panels = style == .reed ? Int(clamp(auto, 2...60))
                : Int(clamp((p["panels"]?.number ?? auto).rounded(), Double(screenPanels.lowerBound)...Double(screenPanels.upperBound)))
            let box = screenBounds(spec)
            spec.d = box.x1 - box.x0
        case .sofa:
            spec.seats = p["seats"]?.number == 2 ? 2 : 3
            spec.w = Double(spec.seats) * sofa.seat + 2 * sofa.arm
            spec.d = sofa.d
            spec.h = sofa.h
        case .armchair:
            spec.w = armchair.w; spec.d = armchair.d; spec.h = armchair.h
        case .chair, .director, .barStool:
            let typical: (w: Double, d: Double, h: Double) = kind == .chair ? (chair.w, chair.d, chair.h)
                : kind == .director ? (director.w, director.d, director.h) : (barStool.w, barStool.d, barStool.h)
            spec.w = clamp(size?.w ?? typical.w, cardW)
            spec.d = clamp(size?.d ?? typical.d, cardD)
            spec.h = clamp(size?.h ?? typical.h, cardH)
        }
        return spec
    }

    /// Zawiasy parawanu (x, y) od lewej do prawej, środek obrysu w (0, 0) (jak `screenHinges` w CRM).
    static func hinges(_ spec: Spec) -> [SIMD2<Double>] {
        let pw = spec.w / Double(spec.panels)
        let a = spec.fold * .pi / 180
        var pts: [SIMD2<Double>] = [SIMD2(0, 0)]
        for k in 0..<spec.panels {
            let s: Double = k % 2 == 0 ? 1 : -1
            pts.append(SIMD2(pts[k].x + s * sin(a) * pw, pts[k].y + cos(a) * pw))
        }
        let xs = pts.map(\.x), ys = pts.map(\.y)
        let cx = ((xs.min() ?? 0) + (xs.max() ?? 0)) / 2, cy = ((ys.min() ?? 0) + (ys.max() ?? 0)) / 2
        return pts.map { SIMD2($0.x - cx, $0.y - cy) }
    }

    private static func screenBounds(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let pts = hinges(spec)
        let pad = spec.style == .frame ? frame.foot + 0.012 : spec.thickness / 2
        let xs = pts.map(\.x), ys = pts.map(\.y)
        return ((xs.min() ?? 0) - pad, (xs.max() ?? 0) + pad, (ys.min() ?? 0) - pad, (ys.max() ?? 0) + pad)
    }

    /// Obrys mebla w układzie elementu (jak `furnitureFootprint` w CRM).
    static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        if spec.kind == .screen { return screenBounds(spec) }
        return (-spec.d / 2, spec.d / 2, -spec.w / 2, spec.w / 2)
    }

    /// Kolor przyciemniony (kanały × `k`, zaokrąglone jak `Math.round`).
    static func shade(_ hex: String, _ k: Double) -> String {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
        let c = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].map { Swift.min(255, Swift.max(0, Int((Double($0) * k).rounded()))) }
        return String(format: "#%02x%02x%02x", c[0], c[1], c[2])
    }

    // MARK: Bryły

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
        func mark() -> [String: Int] { pieces.mapValues { $0.positions.count } }
        func rotateSince(_ mark: [String: Int], pivot: SIMD3<Double>, axis: SIMD3<Double>, angle: Double) {
            for (color, piece) in pieces { piece.rotate(from: mark[color] ?? 0, pivot: pivot, axis: axis, angle: angle) }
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

    /// Prostokąt x0…x1 × y0…y1 ze ściętymi narożnikami.
    private static func rect(_ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, _ cut: Double) -> [SIMD2<Double>] {
        let c = Swift.min(cut, (x1 - x0) / 3, (y1 - y0) / 3)
        return [SIMD2(x0 + c, y0), SIMD2(x1 - c, y0), SIMD2(x1, y0 + c), SIMD2(x1, y1 - c), SIMD2(x1 - c, y1), SIMD2(x0 + c, y1),
                SIMD2(x0, y1 - c), SIMD2(x0, y0 + c)]
    }

    private static func buildSofa(_ parts: Parts, _ spec: Spec) {
        let S = sofa
        let arm = spec.kind == .armchair ? armchair.arm : S.arm
        let fabric = parts.of(spec.color), legsP = parts.of(legs)
        let hw = spec.w / 2, hd = spec.d / 2, inner = hw - arm
        for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let c = SIMD2<Double>(sx * (hd - 0.06), sy * (hw - 0.06))
            legsP.frustum(SIMD3(c.x, c.y, 0), SIMD3(c.x, c.y, S.legs), 0.022, 0.018, 12)
        }
        fabric.prismZ(rect(-hd, hd, -inner, inner, 0.02), S.legs, S.base)
        for side in [-1.0, 1.0] {
            let y0 = side < 0 ? -hw : inner, y1 = side < 0 ? -inner : hw
            fabric.box(-hd, hd, y0, y1, S.legs, S.armTop - arm / 2)
            fabric.frustum(SIMD3(-hd, (y0 + y1) / 2, S.armTop - arm / 2), SIMD3(hd, (y0 + y1) / 2, S.armTop - arm / 2), arm / 2, arm / 2, 16)
        }
        fabric.box(-hd, -hd + S.back, -inner, inner, S.legs, spec.h - S.back / 2)
        fabric.frustum(SIMD3(-hd + S.back / 2, -inner, spec.h - S.back / 2), SIMD3(-hd + S.back / 2, inner, spec.h - S.back / 2),
                       S.back / 2, S.back / 2, 16)
        let n = spec.kind == .armchair ? 1 : spec.seats
        let cw = 2 * inner / Double(n)
        for k in 0..<n {
            let y0 = -inner + Double(k) * cw + 0.006, y1 = y0 + cw - 0.012
            fabric.prismZ(rect(-hd + S.back, hd - 0.01, y0, y1, 0.04), S.base, S.seatTop)
            let mark = parts.mark()
            fabric.prismZ(rect(-hd + S.back, -hd + S.back + 0.15, y0, y1, 0.04), S.seatTop, spec.h - 0.04)
            parts.rotateSince(mark, pivot: SIMD3(-hd + S.back + 0.15, 0, S.seatTop), axis: SIMD3(0, 1, 0), angle: -S.recline * .pi / 180)
        }
    }

    private static func buildChair(_ parts: Parts, _ spec: Spec) {
        let frameP = parts.of(metal), pad = parts.of(spec.color)
        let hw = spec.w / 2, hd = spec.d / 2
        let seat = Swift.min(chair.seat, 0.52 * spec.h)
        let t = 0.0125
        for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let x = sx * (hd - 0.03), y = sy * (hw - 0.03)
            frameP.box(x - t, x + t, y - t, y + t, 0, sx < 0 ? spec.h : seat - 0.04)
        }
        pad.prismZ(rect(-hd, hd, -hw, hw, 0.03), seat - 0.04, seat)
        pad.box(-hd + 0.03 - t, -hd + 0.03 + t, -hw + 0.03, hw - 0.03, seat + 0.2, spec.h - 0.01)
    }

    private static func buildDirector(_ parts: Parts, _ spec: Spec) {
        let frameP = parts.of(metal), canvas = parts.of(spec.color)
        let hw = spec.w / 2, hd = spec.d / 2
        let seat = director.seat * spec.h, armH = director.arm * spec.h
        let t = 0.015
        for sy in [-1.0, 1.0] {
            let y = sy * (hw - 0.02)
            frameP.box(hd - 0.03 - t, hd - 0.03 + t, y - t, y + t, 0, armH)
            frameP.box(-hd + 0.03 - t, -hd + 0.03 + t, y - t, y + t, 0, spec.h)
            frameP.box(-hd + 0.03, hd - 0.03, y - t, y + t, seat - 0.03, seat)
            frameP.box(-hd + 0.01, hd + 0.02, y - 0.025, y + 0.025, armH, armH + 0.02)
        }
        // Krzyżaki z przodu i z tyłu pod siedziskiem.
        for x in [hd - 0.03, -hd + 0.03] {
            frameP.beam(SIMD3(x, -(hw - 0.04), 0.04), SIMD3(x, hw - 0.04, seat - 0.04), 0.012, 0.012, SIMD3(1, 0, 0))
            frameP.beam(SIMD3(x, hw - 0.04, 0.04), SIMD3(x, -(hw - 0.04), seat - 0.04), 0.012, 0.012, SIMD3(1, 0, 0))
        }
        canvas.box(-hd + 0.03, hd - 0.03, -(hw - 0.035), hw - 0.035, seat - 0.012, seat - 0.004)
        canvas.box(-hd + 0.03 + t, -hd + 0.03 + t + 0.008, -(hw - 0.02), hw - 0.02, 0.7 * spec.h, spec.h - 0.03)
    }

    private static func buildBarStool(_ parts: Parts, _ spec: Spec) {
        let B = barStool
        let metalP = parts.of(metal), pad = parts.of(spec.color)
        let hw = spec.w / 2, hd = spec.d / 2, h = spec.h
        let seat = B.seat * h, r = B.tube
        // Z boku rurki w X: przednia noga przechodzi w słupek oparcia, tylna — pod przód siedziska.
        let a0 = SIMD2<Double>(hd - 0.02, r), a1 = SIMD2<Double>(-hd + 0.05, h - 0.02)
        let b0 = SIMD2<Double>(-hd + 0.02, r), b1 = SIMD2<Double>(hd - 0.04, seat - 0.03)
        func ax(_ z: Double) -> Double { a0.x + (z - a0.y) / (a1.y - a0.y) * (a1.x - a0.x) }
        let ys = [-(hw - 0.03), hw - 0.03]
        for y in ys {
            metalP.frustum(SIMD3(a0.x, y, a0.y), SIMD3(a1.x, y, a1.y), r, r, 10)
            metalP.frustum(SIMD3(b0.x, y, b0.y), SIMD3(b1.x, y, b1.y), r, r, 10)
        }
        metalP.frustum(SIMD3(a0.x, ys[0], 0.02), SIMD3(a0.x, ys[1], 0.02), r, r, 10)
        metalP.frustum(SIMD3(b0.x, ys[0], 0.02), SIMD3(b0.x, ys[1], 0.02), r, r, 10)
        metalP.frustum(SIMD3(ax(B.footrest), ys[0], B.footrest), SIMD3(ax(B.footrest), ys[1], B.footrest), r, r, 10)
        metalP.frustum(SIMD3(b1.x, ys[0], b1.y), SIMD3(b1.x, ys[1], b1.y), r, r, 10)
        pad.prismZ(rect(-hd + 0.02, hd - 0.02, -(hw - 0.01), hw - 0.01, 0.03), seat - 0.03, seat + 0.02)
        let xb = ax(0.9 * h)
        pad.box(xb + 0.012, xb + 0.052, -(hw - 0.03), hw - 0.03, 0.8 * h, h - 0.005)
    }

    private static func buildScreen(_ parts: Parts, _ spec: Spec) {
        let pts = hinges(spec)
        let pw = spec.w / Double(spec.panels), H = spec.h, T = spec.thickness
        func panel(_ k: Int) -> (u: SIMD3<Double>, n: SIMD3<Double>, at: (Double, Double, Double) -> SIMD3<Double>) {
            let p0 = pts[k], p1 = pts[k + 1]
            let u = SIMD3<Double>((p1.x - p0.x) / pw, (p1.y - p0.y) / pw, 0)
            let n = SIMD3<Double>(u.y, -u.x, 0)
            return (u, n, { s, z, off in SIMD3(p0.x + u.x * s + n.x * off, p0.y + u.y * s + n.y * off, z) })
        }
        switch spec.style {
        case .frame:
            let fabric = parts.of(spec.color), metalP = parts.of(metal)
            let r = frame.tube
            for k in 0..<spec.panels {
                let (u, _, at) = panel(k)
                for s in [r, pw - r] {
                    metalP.frustum(at(s, 0.024, 0), at(s, H, 0), r, r, 10)
                    metalP.beam(at(s, 0.012, -frame.foot), at(s, 0.012, frame.foot), 0.012, 0.012, SIMD3(0, 0, 1))
                }
                metalP.frustum(at(r, H - r, 0), at(pw - r, H - r, 0), r, r, 10)
                metalP.frustum(at(r, 0.024 + r, 0), at(pw - r, 0.024 + r, 0), r, r, 10)
                fabric.beam(at(pw / 2, 0.024 + 2 * r, 0), at(pw / 2, H - 2 * r, 0), pw / 2 - 2 * r, 0.002, u)
            }
        case .quilted:
            let fabric = parts.of(spec.color), tufts = parts.of(shade(spec.color, 0.8))
            for k in 0..<spec.panels {
                let (u, _, at) = panel(k)
                fabric.beam(at(pw / 2, 0, 0), at(pw / 2, H, 0), pw / 2 - 0.003, T / 2, u)
                let rows = Swift.max(1, Int(((H - 0.1) / quilted.tuft).rounded(.down)))
                let cols = Swift.max(1, Int((pw / quilted.tuft).rounded(.down)))
                for i in 0..<rows {
                    let z = 0.05 + (Double(i) + 0.5) * ((H - 0.1) / Double(rows))
                    let shift = i % 2 == 0 ? 0.0 : 0.5
                    for j in 0..<cols {
                        let s = (Double(j) + 0.5 + shift) * pw / (Double(cols) + 0.5)
                        for side in [1.0, -1.0] {
                            tufts.frustum(at(s, z, side * (T / 2 - 0.002)), at(s, z, side * (T / 2 + 0.005)), 0.011, 0.008, 8)
                        }
                    }
                }
            }
        case .reed:
            // Trzcina: paski na obu stronach maty w dwóch odcieniach, wierzch maty jaśniejszy.
            let light = parts.of(spec.color), dark = parts.of(shade(spec.color, reed.shade))
            for k in 0..<spec.panels {
                let (_, n, at) = panel(k)
                let strips = Swift.max(1, Int((pw / reed.strip).rounded()))
                for j in 0..<strips {
                    let s0 = Double(j) * pw / Double(strips), s1 = Double(j + 1) * pw / Double(strips)
                    let piece = j % 2 == 0 ? light : dark
                    for side in [1.0, -1.0] {
                        let off = side * T / 2
                        piece.flat([at(s0, 0, off), at(s1, 0, off), at(s1, H, off), at(s0, H, off)], SIMD3(n.x * side, n.y * side, 0))
                    }
                }
                light.flat([at(0, H, T / 2), at(pw, H, T / 2), at(pw, H, -T / 2), at(0, H, -T / 2)], SIMD3(0, 0, 1))
            }
        }
    }

    /// Bryła mebla (jak `furnitureMeshes` w CRM): części według koloru, klucz z wymiarów i ustawień.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let mm = SceneStructures.mm
        let id = "furniture:\(spec.kind.rawValue):\(mm(spec.w)):\(mm(spec.d)):\(mm(spec.h)):\(spec.seats):\(spec.color):\(spec.style.rawValue)"
            + ":\(spec.panels):\(Int((spec.fold * 10).rounded())):\(mm(spec.thickness))"
        return SceneStructures.cached(id) {
            let parts = Parts()
            switch spec.kind {
            case .sofa, .armchair: buildSofa(parts, spec)
            case .chair: buildChair(parts, spec)
            case .director: buildDirector(parts, spec)
            case .barStool: buildBarStool(parts, spec)
            case .screen: buildScreen(parts, spec)
            }
            return parts.done("prop:\(id)")
        }
    }
}
