import AppKit
import Foundation

// Stół DJ Gravity FDJT 01 z urządzeniami na blacie (u560) — te same liczby i bryły co `visualizationDjDesk.ts` w CRM
// i `mavinci_cad/dj_desk.py` w wizualizatorze; rodzaj `dj_booth` z kartą Gravity FDJT 01 (`SceneStructures.djBoothLook` → `gravity`).
// Stół (karta katalogowa Gravity GFDJT01): blat 1190 × 560 mm (głębokość użytkowa 500 mm — z tyłu szyna półek), wysokość blatu
// 680–1090 mm (`height`, domyślnie 95 cm), dwie półki na monitory 250 × 250 mm po bokach i półka na laptopa 480 × 330 mm na środku,
// na słupkach w szynie, 263–358 mm nad blatem (`trays`, domyślnie 30 cm). Rama ze zdjęć producenta: nogi teleskopowe po bokach pochylone
// dołem do DJ-a (rozstaw osi 1077 mm, rura górna 27 mm, dolna 38 mm, pokrętło z zielonym pierścieniem od środka), płozy od przodu do tyłu
// (52 cm) ze stopkami, rura poprzeczna z tyłu, skośny łącznik od lewej nogi pod blatem do prawego tylnego narożnika ramy.
// Urządzenia (`gear`), przodem do DJ-a, 3 cm od przedniej krawędzi blatu: `flx10` (domyślnie) — Pioneer DJ DDJ-FLX10 (716 × 400,3
// × 73,4 mm, jog Ø 206 mm; układ z widoku z góry producenta), `turntables` — Pioneer DJM-900NXS (331 × 409 × 108 mm z karty) i 2 × Reloop
// RP-8000 MK2 (`SceneStructures.DJBooth.deck`) — razem 1,25 m, gramofony wystają ok. 3 cm za boki blatu, `none` — sam stół. Laptop na
// półce (`laptop`): MacBook Pro 16″ (355,7 × 248,1 × 16,8 mm), otwarty ekranem do DJ-a. Karty urządzeń z magazynu w parametrach
// (`controller_id`, `mixer_id`, `turntable_id` — gramofon × 2) liczą się do listy sprzętu.
// Układ: x — do widowni (szyna z półkami), DJ stoi od −x, y — w lewo, z — w górę; środek blatu w (0, 0). Stół od podłogi, laptop
// i urządzenia od wierzchu blatu (`partZ`).

enum SceneDjDesk {
    private typealias V3 = SIMD3<Double>

    // MARK: Wymiary [m]

    static let w = 1.19, d = 0.56
    static let height = (min: 0.68, max: 1.09, def: 0.95)
    /// Płyta blatu i stalowa rama pod nią (krawędź 36 mm), rama cofnięta od krawędzi płyty.
    static let board = 0.02, frame = 0.016, frameInset = 0.004
    /// Nogi: oś od środka (y), rura górna i dolna, długość dolnej wzdłuż osi, oś przy płozie (x), pochylenie (tangens, dołem do DJ-a).
    static let leg = (y: 0.5385, inner: 0.027, outer: 0.038, outerLength: 0.52, x: -0.26, slope: 0.167)
    static let bracket = (d: 0.08, w: 0.04, h: 0.03)
    static let foot = (x0: -0.275, x1: 0.245, t: 0.035, lift: 0.012, pad: 0.03)
    static let cross = (x: 0.215, t: 0.03, lift: 0.0025)
    static let brace = (t: 0.022, drop: 0.05)
    static let knob = (r: 0.017, l: 0.022, ring: 0.0185, ringT: 0.004, at: 0.04)
    static let level = (r: 0.012, h: 0.012, ring: 0.0135, ringT: 0.003)
    static let rail = (d: 0.045, h: 0.012, inset: 0.01)
    static let post = (y: 0.425, lower: 0.016, upper: 0.0115, clampS: 0.05, clampH: 0.028, headD: 0.04, headW: 0.05, headH: 0.035,
                       knobR: 0.011, knobL: 0.016, knobRing: 0.0125, knobRingT: 0.003, knobBelow: 0.02)
    static let trays = (min: 0.263, max: 0.358, def: 0.3, t: 0.004, flange: 0.012, speaker: 0.25, laptopW: 0.48, laptopD: 0.33,
                        stopW: 0.03, stopD: 0.012, stopH: 0.02, stopY: 0.2)
    static let steel = "#1d1e21", boardColor = "#2b2c30", green = "#8cc63f", knobColor = "#18191b"
    /// Urządzenia od przedniej krawędzi blatu, odstęp mikser–gramofon.
    static let gearFront = 0.03, gearGap = 0.004

    /// Pioneer DJ DDJ-FLX10 (jak `FLX10` w CRM): `u` od lewej krawędzi (od DJ-a), `v` od przedniej.
    enum Flx10 {
        static let w = 0.716, d = 0.4003, h = 0.0734, body = 0.388, panel = 0.054, skin = 0.0005
        static let plinth = (h: 0.01, inset: 0.011)
        static let jacks = (half: 0.3, z0: 0.018, z1: 0.046)
        static let mixer = (u0: 0.247, u1: 0.469, inset: 0.004)
        static let deck = 0.4672
        static let jog = (u: 0.1244, v: 0.216, ring: 0.103, silver: 0.0835, platter: 0.08, display: 0.039, ringH: 0.008, silverH: 0.0145,
                          platterH: 0.016, displayH: 0.0165)
        static let pads = (u: 0.0752, pitch: 0.0319, v: [0.0574, 0.026], w: 0.0255, d: 0.026, h: 0.003)
        static let cue = (u: 0.03, v: [0.0756, 0.0286], r: 0.0185, top: 0.0145, h: 0.003, topH: 0.0035)
        static let tempo = (u: 0.2222, v: 0.073, length: 0.12, slot: 0.003, capD: 0.012, capW: 0.016, capH: 0.012)
        static let browse = (u: 0.222, v: 0.359, r: 0.011, h: 0.014)
        static let channels = [0.302, 0.346, 0.389, 0.433]
        static let rows = [0.335, 0.3066, 0.275, 0.242]
        static let colorRow = 0.202
        static let knobs: [(Double, Double)] = [(0.263, 0.335), (0.263, 0.307), (0.263, 0.275), (0.263, 0.242), (0.45, 0.345), (0.45, 0.315),
                                                (0.264, 0.132), (0.264, 0.085), (0.264, 0.043), (0.45, 0.098), (0.45, 0.043)]
        static let knob = (r: 0.0065, big: 0.0085, h: 0.0194)
        static let faders = (v0: 0.074, v1: 0.132, cap: 0.103, slot: 0.002, capD: 0.008, capW: 0.012, capH: 0.012)
        static let xfader = (u: 0.3566, v: 0.0193, length: 0.068, slot: 0.003, capD: 0.014, capW: 0.008, capH: 0.012)
        static let fx = (u: 0.45, v: 0.0187, r: 0.011, h: 0.004)
        static let bodyColor = "#1d1e21", panelColor = "#232427", mixerColor = "#121315", ringColor = "#2e2f33", silverColor = "#c3c6cc"
        static let platterColor = "#141518", displayColor = "#2f4a66", padColor = "#27344d", cueColor = "#f0901e", playColor = "#45b649"
        static let buttonColor = "#1b1c1f", knobColor = "#3a3c41", colorKnobColor = "#a3a7ad", capColor = "#cfd1d4", slotColor = "#0b0b0c"
        static let fxColor = "#5b8def"
    }

    /// Pioneer DJM-900NXS (jak `DJM900` w CRM; wymiary — `SceneStructures.DJBooth.mixer`): `u` od lewej, `v` od tyłu (części).
    enum Djm900 {
        static let body = 0.088
        static let columns = [0.243, 0.37, 0.498, 0.625]
        static let rows = [0.115, 0.184, 0.256, 0.334, 0.409]
        static let colorRow = 0.497
        static let knobs: [(Double, Double)] = [(0.052, 0.256), (0.125, 0.256), (0.087, 0.31), (0.087, 0.36), (0.741, 0.115), (0.741, 0.495),
                                                (0.741, 0.655), (0.087, 0.585), (0.087, 0.75), (0.087, 0.82), (0.85, 0.19), (0.88, 0.62),
                                                (0.88, 0.69), (0.88, 0.77), (0.88, 0.85)]
        static let knob = (r: 0.0065, input: 0.007, big: 0.0095)
        static let cue = (v: 0.567, u: [0.243, 0.37, 0.498, 0.625, 0.741], w: 0.016, d: 0.01, h: 0.004)
        static let faders = (v0: 0.669, v1: 0.794, cap: 0.731)
        static let xfader = (u: 0.434, v: 0.92, length: 0.06)
        static let display = (u0: 0.8, u1: 0.96, v0: 0.234, v1: 0.33)
        static let fx = (u: 0.935, v: 0.196, r: 0.0095, h: 0.004)
    }

    /// Laptop na półce: MacBook Pro 16″ (Apple), otwarcie klapy od pionu do tyłu [°].
    enum Laptop {
        static let w = 0.3557, d = 0.2481, base = 0.011, lid = 0.006, open = 20.0
        static let keys = (from: 0.135, to: 0.02, half: 0.14, h: 0.0004)
        static let screen = (inset: 0.008, t: 0.0004)
        static let bodyColor = "#c4c6ca", keysColor = "#2a2b2e", screenColor = "#1c2b3d"
    }

    // MARK: Ustawienia

    enum Gear: String, CaseIterable, Identifiable {
        case flx10, turntables, empty = "none"
        var id: String { rawValue }
        var label: String {
            switch self {
            case .flx10: return "Pioneer DDJ-FLX10"
            case .turntables: return "Pioneer DJM-900NXS + 2 × Reloop RP-8000 MK2"
            case .empty: return "Bez sprzętu"
            }
        }
    }

    struct Spec: Equatable {
        var gear: Gear
        var height: Double
        var trays: Double
        var laptop: Bool
    }

    /// Ustawienia stołu z parametrów elementu (poza zakresem — do granic), jak `djDeskOf` w CRM.
    static func of(_ item: SceneItem) -> Spec {
        let p = item.params
        let clamp = { (v: Double, lo: Double, hi: Double) in Swift.min(hi, Swift.max(lo, v)) }
        return Spec(gear: p["gear"]?.string.flatMap(Gear.init(rawValue:)) ?? .flx10,
                    height: clamp(p["height"]?.number ?? height.def, height.min, height.max),
                    trays: clamp(p["trays"]?.number ?? trays.def, trays.min, trays.max),
                    laptop: p["laptop"]?.bool != false)
    }

    private static var postX: Double { d / 2 - rail.d / 2 }

    /// Wierzch stołu z półkami, urządzeniami i laptopem nad podłogą.
    static func top(_ spec: Spec) -> Double {
        let D = SceneStructures.DJBooth.self
        let gear = spec.gear == .flx10 ? Flx10.h : spec.gear == .turntables ? Swift.max(D.mixer.h, D.deck.body + D.deck.armH) : 0
        let a = Laptop.open * Double.pi / 180
        let laptop = spec.trays + Laptop.base + Laptop.d * cos(a) + (Laptop.lid / 2) * sin(a)
        return spec.height + Swift.max(spec.trays + trays.stopH, gear, spec.laptop ? laptop : 0)
    }

    /// Szerokość kompletu z gramofonami (mikser i dwa gramofony).
    static var turntablesWidth: Double { SceneStructures.DJBooth.mixer.w + 2 * (gearGap + SceneStructures.DJBooth.deck.w) }

    /// Obrys na rzucie w układzie elementu: blat, półka na laptopa za szyną, gramofony za bokami blatu.
    static func bounds(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let half = spec.gear == .turntables ? Swift.max(w / 2, turntablesWidth / 2) : w / 2
        return (-d / 2, Swift.max(d / 2, postX + trays.laptopD / 2), -half, half)
    }

    // MARK: Siatki

    enum Part: String { case desk, laptop, controller, mixer, turntable0, turntable1 }

    /// Części stołu w kolejności (pierwsza — stół).
    static func parts(_ spec: Spec) -> [Part] {
        var out: [Part] = [.desk]
        if spec.laptop { out.append(.laptop) }
        if spec.gear == .flx10 { out.append(.controller) }
        if spec.gear == .turntables { out += [.mixer, .turntable0, .turntable1] }
        return out
    }

    /// Wysokość początku układu części: stół od podłogi, reszta od wierzchu blatu.
    static func partZ(_ spec: Spec, _ part: Part) -> Double { part == .desk ? 0 : spec.height }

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

    /// Pokrętło: walec od `p0` w kierunku `dir` z pierścieniem przy nasadzie.
    private static func knobWithRing(_ body: SceneStructures.Piece, _ ring: SceneStructures.Piece, _ p0: V3, _ dir: V3, _ r: Double, _ l: Double,
                                     _ ringR: Double, _ ringT: Double, _ sides: Int) {
        ring.frustum(p0, p0 + dir * ringT, ringR, ringR, sides)
        body.frustum(p0, p0 + dir * l, r, r, sides)
    }

    /// Gałka: walec zwężony ku górze od `z0` do `z1`.
    private static func knobAt(_ piece: SceneStructures.Piece, _ x: Double, _ y: Double, _ z0: Double, _ z1: Double, _ r: Double, _ sides: Int = 16) {
        piece.frustum(V3(x, y, z0), V3(x, y, z1), r, r * 0.85, sides)
    }

    /// Stół: blat z ramą, nogi, płozy, rura poprzeczna, łącznik, szyna, słupki i półki; od podłogi.
    private static func desk(_ spec: Spec, _ parts: Parts) {
        let H = spec.height
        let steelPiece = parts.of(steel), boardPiece = parts.of(boardColor), knobPiece = parts.of(knobColor), greenPiece = parts.of(green)
        let under = H - board - frame
        boardPiece.box(-d / 2, d / 2, -w / 2, w / 2, H - board, H)
        let fi = frameInset
        steelPiece.box(-d / 2 + fi, d / 2 - fi, -w / 2 + fi, w / 2 - fi, under, H - board)
        let L = leg, F = foot
        let z0 = F.lift + F.t
        let legTop = under - bracket.h
        let len = (L.slope * L.slope + 1).squareRoot()
        let u = V3(L.slope / len, 0, 1 / len)
        func legX(_ z: Double) -> Double { L.x + L.slope * (z - z0) }
        for side in [1.0, -1.0] {
            let y = side * L.y
            let p0 = V3(L.x, y, z0)
            let p1 = V3(L.x + u.x * L.outerLength, y, z0 + u.z * L.outerLength)
            let p2 = V3(legX(legTop), y, legTop)
            steelPiece.beam(p0, p1, L.outer / 2, L.outer / 2, V3(0, 1, 0))
            steelPiece.beam(p1, p2, L.inner / 2, L.inner / 2, V3(0, 1, 0))
            // Pokrętło zacisku od środka stołu, pod końcem dolnej rury.
            let s = L.outerLength - knob.at
            let k = V3(L.x + u.x * s, y - side * (L.outer / 2), z0 + u.z * s)
            knobWithRing(knobPiece, greenPiece, k, V3(0, -side, 0), knob.r, knob.l, knob.ring, knob.ringT, 20)
            // Wspornik pod blatem.
            let tx = legX(legTop)
            steelPiece.box(tx - bracket.d / 2, tx + bracket.d / 2, y - bracket.w / 2, y + bracket.w / 2, legTop, under)
            // Płoza ze stopkami i gałką poziomującą z tyłu.
            steelPiece.box(F.x0, F.x1, y - F.t / 2, y + F.t / 2, F.lift, F.lift + F.t)
            knobPiece.box(F.x0, F.x0 + F.pad, y - F.t / 2, y + F.t / 2, 0, F.lift)
            knobPiece.box(F.x1 - F.pad, F.x1, y - F.t / 2, y + F.t / 2, 0, F.lift)
            knobWithRing(knobPiece, greenPiece, V3(F.x1 - F.pad / 2, y, F.lift + F.t), V3(0, 0, 1), level.r, level.h, level.ring, level.ringT, 16)
        }
        // Rura poprzeczna z tyłu na płozach, skośny łącznik od lewej nogi do prawego końca rury.
        let X = cross
        steelPiece.box(X.x - X.t / 2, X.x + X.t / 2, -L.y + F.t / 2, L.y - F.t / 2, F.lift + X.lift, F.lift + X.lift + X.t)
        let zA = legTop - brace.drop
        let a = V3(legX(zA), L.y - L.inner / 2 - brace.t / 2, zA)
        let b = V3(X.x, -L.y + F.t / 2 + brace.t, F.lift + X.lift + X.t / 2)
        steelPiece.beam(a, b, brace.t / 2, brace.t / 2, V3(1, 0, 0))
        // Szyna półek wzdłuż tylnej krawędzi blatu.
        steelPiece.box(d / 2 - rail.d, d / 2, -w / 2 + rail.inset, w / 2 - rail.inset, H, H + rail.h)
        // Słupki z półkami: monitory po bokach, laptop na środku.
        let P = post, T = trays
        let xp = postX
        let zt = H + spec.trays, zb = zt - T.t
        for y in [P.y, 0, -P.y] {
            let zr = H + rail.h
            steelPiece.box(xp - P.clampS / 2, xp + P.clampS / 2, y - P.clampS / 2, y + P.clampS / 2, zr, zr + P.clampH)
            let zLow = zr + P.clampH, zHigh = zb - P.headH
            let zm = (zLow + zHigh) / 2
            steelPiece.frustum(V3(xp, y, zLow), V3(xp, y, zm), P.lower, P.lower, 20)
            steelPiece.frustum(V3(xp, y, zm), V3(xp, y, zHigh), P.upper, P.upper, 20)
            knobWithRing(knobPiece, greenPiece, V3(xp, y - P.lower, zm - P.knobBelow), V3(0, -1, 0), P.knobR, P.knobL, P.knobRing, P.knobRingT, 16)
            steelPiece.box(xp - P.headD / 2, xp + P.headD / 2, y - P.headW / 2, y + P.headW / 2, zHigh, zb)
            let hx = y == 0 ? T.laptopD / 2 : T.speaker / 2
            let hy = y == 0 ? T.laptopW / 2 : T.speaker / 2
            steelPiece.box(xp - hx, xp + hx, y - hy, y + hy, zb, zt)
            steelPiece.box(xp - hx, xp + hx, y + hy - T.t, y + hy, zt - T.flange, zb)
            steelPiece.box(xp - hx, xp + hx, y - hy, y - hy + T.t, zt - T.flange, zb)
            if y == 0 {
                for sy in [T.stopY, -T.stopY] { steelPiece.box(xp - hx, xp - hx + T.stopD, sy - T.stopW / 2, sy + T.stopW / 2, zt, zt + T.stopH) }
            }
        }
    }

    /// Laptop na półce (od wierzchu blatu): podstawa z klawiaturą, klapa otwarta do tyłu, ekran do DJ-a.
    private static func laptop(_ spec: Spec, _ parts: Parts) {
        let L = Laptop.self
        let xp = postX, z = spec.trays
        let body = parts.of(L.bodyColor)
        let x0 = xp - L.d / 2, x1 = xp + L.d / 2
        body.box(x0, x1, -L.w / 2, L.w / 2, z, z + L.base)
        parts.of(L.keysColor).box(x1 - L.keys.from, x1 - L.keys.to, -L.keys.half, L.keys.half, z + L.base, z + L.base + L.keys.h)
        let a = L.open * Double.pi / 180
        let e = V3(sin(a), 0, cos(a)), n = V3(-cos(a), 0, sin(a))
        let h = V3(x1, 0, z + L.base)
        body.beam(h, V3(h.x + e.x * L.d, 0, h.z + e.z * L.d), L.w / 2, L.lid / 2, V3(0, 1, 0))
        let off = L.lid / 2 + L.screen.t
        let s0 = V3(h.x + n.x * off + e.x * L.screen.inset, 0, h.z + n.z * off + e.z * L.screen.inset)
        let s1 = V3(h.x + n.x * off + e.x * (L.d - L.screen.inset), 0, h.z + n.z * off + e.z * (L.d - L.screen.inset))
        parts.of(L.screenColor).beam(s0, s1, L.w / 2 - L.screen.inset, L.screen.t, V3(0, 1, 0))
    }

    /// Pioneer DDJ-FLX10 (od wierzchu blatu): przód 3 cm od krawędzi blatu, środek szerokości w y = 0.
    private static func flx10(_ parts: Parts) {
        let F = Flx10.self
        let xf = -d / 2 + gearFront
        func X(_ v: Double) -> Double { xf + v }
        func Y(_ u: Double) -> Double { F.w / 2 - u }
        let top = F.panel
        let body = parts.of(F.bodyColor)
        body.box(xf + F.plinth.inset, xf + F.body - F.plinth.inset, -F.w / 2 + F.plinth.inset, F.w / 2 - F.plinth.inset, 0, F.plinth.h)
        parts.of(F.panelColor).box(xf, xf + F.body, -F.w / 2, F.w / 2, F.plinth.h, top)
        body.box(xf + F.body, xf + F.d, -F.jacks.half, F.jacks.half, F.jacks.z0, F.jacks.z1)
        parts.of(F.mixerColor).box(xf + F.mixer.inset, xf + F.body - F.mixer.inset, Y(F.mixer.u1), Y(F.mixer.u0), top, top + F.skin)
        let slot = parts.of(F.slotColor), cap = parts.of(F.capColor), knobPiece = parts.of(F.knobColor)
        for du in [0.0, F.deck] {
            // Jog: pierścień, srebrny rant, talerz i wyświetlacz.
            let J = F.jog
            let jx = X(J.v), jy = Y(J.u + du)
            parts.of(F.ringColor).frustum(V3(jx, jy, top), V3(jx, jy, top + J.ringH), J.ring, J.ring, 48)
            parts.of(F.silverColor).frustum(V3(jx, jy, top + J.ringH), V3(jx, jy, top + J.silverH), J.silver, J.silver, 48)
            parts.of(F.platterColor).frustum(V3(jx, jy, top + J.ringH), V3(jx, jy, top + J.platterH), J.platter, J.platter, 48)
            parts.of(F.displayColor).frustum(V3(jx, jy, top + J.platterH), V3(jx, jy, top + J.displayH), J.display, J.display, 32)
            // Pady 2 × 4.
            let P = F.pads
            for v in P.v {
                for k in 0..<4 {
                    let pu = P.u + Double(k) * P.pitch + du
                    parts.of(F.padColor).box(X(v) - P.d / 2, X(v) + P.d / 2, Y(pu) - P.w / 2, Y(pu) + P.w / 2, top, top + P.h)
                }
            }
            // CUE i PLAY: kolorowy pierścień, ciemny przycisk.
            let Q = F.cue
            for (i, v) in Q.v.enumerated() {
                let cx = X(v), cy = Y(Q.u + du)
                parts.of(i == 0 ? F.cueColor : F.playColor).frustum(V3(cx, cy, top), V3(cx, cy, top + Q.h), Q.r, Q.r, 24)
                parts.of(F.buttonColor).frustum(V3(cx, cy, top), V3(cx, cy, top + Q.topH), Q.top, Q.top, 24)
            }
            // Tempo: szczelina i suwak.
            let T = F.tempo
            let ty = Y(T.u + du)
            slot.box(X(T.v) - T.length / 2, X(T.v) + T.length / 2, ty - T.slot, ty + T.slot, top, top + F.skin)
            cap.box(X(T.v) - T.capD / 2, X(T.v) + T.capD / 2, ty - T.capW / 2, ty + T.capW / 2, top, top + T.capH)
            // Enkoder przeglądania.
            knobAt(knobPiece, X(F.browse.v), Y(F.browse.u + du), top, top + F.browse.h, F.browse.r)
        }
        // Mikser: gałki kanałów, COLOR, pozostałe gałki, fadery kanałów, crossfader, FX ON.
        let D = F.faders
        for u in F.channels {
            for v in F.rows { knobAt(knobPiece, X(v), Y(u), top, top + F.knob.h, F.knob.r) }
            knobAt(parts.of(F.colorKnobColor), X(F.colorRow), Y(u), top, top + F.knob.h, F.knob.big)
            slot.box(X(D.v0), X(D.v1), Y(u) - D.slot, Y(u) + D.slot, top, top + F.skin)
            cap.box(X(D.cap) - D.capD / 2, X(D.cap) + D.capD / 2, Y(u) - D.capW / 2, Y(u) + D.capW / 2, top, top + D.capH)
        }
        for (u, v) in F.knobs { knobAt(knobPiece, X(v), Y(u), top, top + F.knob.h, F.knob.r) }
        let XF = F.xfader
        slot.box(X(XF.v) - XF.slot, X(XF.v) + XF.slot, Y(XF.u) - XF.length / 2, Y(XF.u) + XF.length / 2, top, top + F.skin)
        cap.box(X(XF.v) - XF.capD / 2, X(XF.v) + XF.capD / 2, Y(XF.u) - XF.capW / 2, Y(XF.u) + XF.capW / 2, top, top + XF.capH)
        parts.of(F.fxColor).frustum(V3(X(F.fx.v), Y(F.fx.u), top), V3(X(F.fx.v), Y(F.fx.u), top + F.fx.h), F.fx.r, F.fx.r, 24)
    }

    /// Pioneer DJM-900NXS (od wierzchu blatu): przód 3 cm od krawędzi blatu, środek szerokości w y = 0.
    private static func djm900(_ parts: Parts) {
        let M = SceneStructures.DJBooth.mixer, D = Djm900.self, F = Flx10.self
        let xf = -d / 2 + gearFront
        func X(_ v: Double) -> Double { xf + M.d * (1 - v) }
        func Y(_ u: Double) -> Double { M.w / 2 - u * M.w }
        let top = D.body
        parts.of(SceneStructures.DJBooth.mixerColor).box(xf, xf + M.d, -M.w / 2, M.w / 2, 0, top)
        let knobPiece = parts.of(F.knobColor), slot = parts.of(F.slotColor), cap = parts.of(F.capColor)
        let FD = F.faders, XF = F.xfader
        for u in D.columns {
            for (i, v) in D.rows.enumerated() { knobAt(knobPiece, X(v), Y(u), top, M.h, i == 0 ? D.knob.input : D.knob.r) }
            knobAt(parts.of(F.colorKnobColor), X(D.colorRow), Y(u), top, M.h, D.knob.big)
            slot.box(X(D.faders.v1), X(D.faders.v0), Y(u) - FD.slot, Y(u) + FD.slot, top, top + F.skin)
            let fx = X(D.faders.cap)
            cap.box(fx - FD.capD / 2, fx + FD.capD / 2, Y(u) - FD.capW / 2, Y(u) + FD.capW / 2, top, top + FD.capH)
        }
        for (u, v) in D.knobs { knobAt(knobPiece, X(v), Y(u), top, M.h, D.knob.r) }
        for u in D.cue.u {
            parts.of(F.cueColor).box(X(D.cue.v) - D.cue.d / 2, X(D.cue.v) + D.cue.d / 2, Y(u) - D.cue.w / 2, Y(u) + D.cue.w / 2, top, top + D.cue.h)
        }
        let xx = X(D.xfader.v), xu = Y(D.xfader.u)
        slot.box(xx - XF.slot, xx + XF.slot, xu - D.xfader.length / 2, xu + D.xfader.length / 2, top, top + F.skin)
        cap.box(xx - XF.capD / 2, xx + XF.capD / 2, xu - XF.capW / 2, xu + XF.capW / 2, top, top + XF.capH)
        parts.of(F.displayColor).box(X(D.display.v1), X(D.display.v0), Y(D.display.u1), Y(D.display.u0), top, top + F.skin)
        parts.of(F.fxColor).frustum(V3(X(D.fx.v), Y(D.fx.u), top), V3(X(D.fx.v), Y(D.fx.u), top + D.fx.h), D.fx.r, D.fx.r, 24)
    }

    /// Siatki części stołu (jak `djDeskPartMeshes` w CRM): `desk` — od podłogi, pozostałe od wierzchu blatu (`partZ`). Gramofony:
    /// `turntable0` po lewej (od DJ-a), `turntable1` po prawej, przody równo z mikserem.
    static func meshes(_ spec: Spec, _ part: Part) -> [StructureMesh] {
        let id = part == .desk ? "dj-gravity:desk:\(SceneStructures.mm(spec.height)):\(SceneStructures.mm(spec.trays))"
            : part == .laptop ? "dj-gravity:laptop:\(SceneStructures.mm(spec.trays))" : "dj-gravity:\(part.rawValue)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            switch part {
            case .desk: desk(spec, parts)
            case .laptop: laptop(spec, parts)
            case .controller: flx10(parts)
            case .mixer: djm900(parts)
            case .turntable0, .turntable1:
                let B = SceneStructures.DJBooth.self
                let side = part == .turntable0 ? 1.0 : -1.0
                SceneStructures.rp8000({ parts.of($0) }, -d / 2 + gearFront, side * (B.mixer.w / 2 + gearGap + B.deck.w / 2), B.deck.body)
            }
            return parts.done("prop:\(id)")
        }
    }

    // MARK: Karty magazynu

    /// Szukanie kart w magazynie (po zapytaniu na urządzenie).
    static let search = ["FLX10", "DJM-900", "RP-8000", "RP8000"]
    static let cardKeys = ["controller_id", "mixer_id", "turntable_id"]
    /// Karty potrzebne urządzeniom: klucz parametru, rodzaj karty, opis (bez karty — „poza listą sprzętu”).
    private static func gearCards(_ gear: Gear) -> [(key: String, kind: String, text: String)] {
        switch gear {
        case .flx10: return [("controller_id", "controller", "kontroler DDJ-FLX10")]
        case .turntables: return [("mixer_id", "mixer", "mikser DJM-900NXS"), ("turntable_id", "turntable", "gramofony RP-8000 MK2 × 2")]
        case .empty: return []
        }
    }

    /// Karta urządzenia (jak `djGearCardKind` w CRM): `controller`, `mixer`, `turntable`; `nil` — inna karta.
    static func cardKind(_ card: SceneCatalogEntry) -> String? {
        let text = "\(card.brand ?? "") \(card.model ?? "") \(card.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if has(#"FLX[\s-]*10"#) { return "controller" }
        if has(#"DJM[\s-]*900"#) { return "mixer" }
        if has(#"RP[\s-]*8000\s*-?\s*MK\s*-?\s*2"#) { return "turntable" }
        return nil
    }

    /// Karty urządzeń z wyników szukania — pierwsza karta każdego rodzaju (po nazwie).
    static func cards(_ items: [SceneCatalogItem]) -> [String: SceneCatalogItem] {
        var out: [String: SceneCatalogItem] = [:]
        for item in items.sorted(by: { $0.catalog.name.localizedCompare($1.catalog.name) == .orderedAscending }) {
            if let kind = cardKind(item.catalog), out[kind] == nil { out[kind] = item }
        }
        return out
    }

    private static func card(_ params: [String: SceneParam], _ key: String) -> String? {
        guard let text = params[key]?.string, UUID(uuidString: text) != nil else { return nil }
        return text
    }

    /// Karty do listy sprzętu (jak `djGearWarehouse` w CRM): kontroler albo mikser i dwa gramofony.
    static func warehouse(_ item: SceneItem) -> [String] {
        guard item.kind == .dj_booth else { return [] }
        switch of(item).gear {
        case .flx10: return [card(item.params, "controller_id")].compactMap { $0 }
        case .turntables:
            let deck = card(item.params, "turntable_id")
            return [card(item.params, "mixer_id"), deck, deck].compactMap { $0 }
        case .empty: return []
        }
    }

    /// Urządzenia na blacie bez karty w parametrach (poza listą sprzętu) — opisy.
    static func missing(_ item: SceneItem) -> [String] {
        gearCards(of(item).gear).filter { card(item.params, $0.key) == nil }.map { $0.text }
    }

    /// Karty z magazynu potrzebne urządzeniom `gear`, których jeszcze nie ma w parametrach.
    static func cardPatch(_ params: [String: SceneParam], _ cards: [String: SceneCatalogItem]?, _ gear: Gear) -> [String: String] {
        guard let cards else { return [:] }
        var out: [String: String] = [:]
        for need in gearCards(gear) where params[need.key]?.string == nil {
            if let entry = cards[need.kind] { out[need.key] = entry.equipmentId }
        }
        return out
    }

    /// Zmiana urządzeń (jak `djGearChange` w CRM): nowe urządzenia (domyślne — bez klucza), bez kart innych urządzeń, z kartami nowych.
    static func change(_ params: [String: SceneParam], _ cards: [String: SceneCatalogItem]?, _ gear: Gear) -> [String: SceneParam] {
        let keep = Set(gearCards(gear).map { $0.key })
        var out = params
        out["gear"] = gear == .flx10 ? nil : .text(gear.rawValue)
        for key in cardKeys where !keep.contains(key) { out[key] = nil }
        for (key, value) in cardPatch(out, cards, gear) { out[key] = .text(value) }
        return out
    }

    /// Parametry po zmianie karty stanowiska (jak `djDeskFromCard` w CRM): stół Gravity — z kartami urządzeń z magazynu, inne stanowisko —
    /// bez ustawień stołu.
    static func fromCard(_ params: [String: SceneParam], _ entry: SceneCatalogEntry, _ cards: [String: SceneCatalogItem]?) -> [String: SceneParam] {
        var out = params
        if SceneStructures.djBoothLook(entry) == "gravity" {
            let gear = params["gear"]?.string.flatMap(Gear.init(rawValue:)) ?? .flx10
            for (key, value) in cardPatch(params, cards, gear) { out[key] = .text(value) }
            return out
        }
        for key in ["gear", "height", "trays", "laptop"] + cardKeys { out[key] = nil }
        return out
    }
}
