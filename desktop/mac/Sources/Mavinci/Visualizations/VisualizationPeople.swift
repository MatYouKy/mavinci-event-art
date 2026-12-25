import AppKit
import Foundation

// Postacie na scenie (u472, rodzaj `person`) — te same liczby i bryły co `visualizationPeople.ts` w CRM i `mavinci_cad/people.py`
// w wizualizatorze: DJ (słuchawki przy uchu, ręka na sprzęcie), wokalista (mikrofon przy ustach), gitarzysta (gitara elektryczna),
// basista (gitara basowa), perkusista (na stołku za zestawem perkusyjnym) i klawiszowiec (klawiatura 88 klawiszy na statywie X).
// Postać przodem w +x (do widowni, jak scena), stopy na z = 0, środek w (0, 0); bryły w proporcjach człowieka 178 cm — wzrost
// z ustawień skaluje postać razem z instrumentem. Instrumenty w typowych wymiarach: gitara 99 cm (menzura 65 cm), bas 120 cm
// (menzura 86 cm), perkusja — centrala 22″, werbel 14″, tomy 12″ i 13″, kocioł 16″, hi-hat 14″, crash 16″, ride 20″; klawiatura
// 132 × 32 cm, klawisze na 1 m. Kolor ubrania (`color`) i instrumentu (`accent`: korpus gitary / basu, kotły perkusji) z ustawień.
// Od u476 postać kobiety (`body: "female"`, domyślnie 168 cm): węższe ramiona, talia i szersze biodra, długie włosy; wokalistka
// w sukience do kolan (nogi w kolorze skóry, mniejsze buty), pozostałe role — w spodniach.
// Od u559 postacie tańczące (`dancerMeshes`, bawiący się goście na parkiecie, jak w CRM): bez instrumentów, postawy taneczne — solo
// (ręce w górze, pięść w górze, klaskanie, kołysanie, „disco point”, krok z wymachem rąk) i w parze (trzymanie taneczne, wolny taniec);
// kobieta w sukience albo w spodniach; siatka w skali 178 cm, ubranie w kolorze `dancerOutfit` — podmieniany na kolor osoby.

enum ScenePeople {
    enum Role: String, CaseIterable, Identifiable {
        case dj, vocalist, guitarist, bassist, drummer, keyboardist
        var id: String { rawValue }
        var label: String {
            switch self {
            case .dj: return "DJ"
            case .vocalist: return "Wokalista"
            case .guitarist: return "Gitarzysta"
            case .bassist: return "Basista"
            case .drummer: return "Perkusista"
            case .keyboardist: return "Klawiszowiec"
            }
        }
        /// Nazwa roli dla postaci (u476, jak `personRoleLabel` w CRM).
        func title(_ body: Body) -> String {
            guard body == .female else { return label }
            switch self {
            case .dj: return "DJ-ka"
            case .vocalist: return "Wokalistka"
            case .guitarist: return "Gitarzystka"
            case .bassist: return "Basistka"
            case .drummer: return "Perkusistka"
            case .keyboardist: return "Klawiszowczyni"
            }
        }
        /// Domyślny kolor ubrania (jak `PEOPLE.shirt` w CRM).
        var shirt: String {
            switch self {
            case .dj, .drummer: return "#1d1d21"
            case .vocalist: return "#7a1f2b"
            case .guitarist: return "#2f3a4a"
            case .bassist: return "#3b3b3b"
            case .keyboardist: return "#e6e3dc"
            }
        }
        /// Domyślny kolor instrumentu (jak `PEOPLE.accent` w CRM).
        var accent: String {
            switch self {
            case .dj, .vocalist: return "#1d1d21"
            case .guitarist: return "#8b1e1e"
            case .bassist: return "#1c3f6e"
            case .drummer: return "#7a1f2b"
            case .keyboardist: return "#1a1a1c"
            }
        }
        /// Instrument w kolorze `accent` (gitara, bas, perkusja — jak `personHasAccent` w CRM).
        var hasAccent: Bool { self == .guitarist || self == .bassist || self == .drummer }
    }

    /// Postać (u476): mężczyzna albo kobieta.
    enum Body: String, CaseIterable, Identifiable {
        case male, female
        var id: String { rawValue }
        var label: String { self == .female ? "Kobieta" : "Mężczyzna" }
    }

    /// Wzrost (zakres w ustawieniach; domyślny kobiety — u476); postać budowana dla `base`.
    static let heights = 1.5...2.0, heightDefault = 1.78, heightFemale = 1.68, base = 1.78
    static let skin = "#d1a684", hair = "#2b2119", hairFemale = "#4a2f1d", pants = "#2c3440", shoes = "#141414"
    /// Domyślny wzrost postaci.
    static func defaultHeight(_ body: Body) -> Double { body == .female ? heightFemale : heightDefault }
    static let maple = "#c9a46b", rosewood = "#3a2418", pickguard = "#efede6", chrome = "#c8ccd0", black = "#121214", drumHead = "#efeee9"
    static let bronze = "#c9a24a", white = "#f2f2ee", stick = "#d8b98a", grille = "#a9adb3"

    /// Postać do bryły (jak `PersonSpec` w CRM).
    struct Spec: Equatable {
        var role: Role
        var body: Body
        var height: Double
        var color: String
        var accent: String
    }

    private static func hex(_ value: String?) -> String? {
        guard let value, value.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil else { return nil }
        return value.lowercased()
    }

    /// Postać z parametrów elementu (jak `personOf` w CRM): rola, wzrost w granicach, kolory — domyślne dla roli.
    static func of(_ item: SceneItem) -> Spec {
        let p = item.params
        let role = p["role"]?.string.flatMap(Role.init(rawValue:)) ?? .vocalist
        let body: Body = p["body"]?.string == Body.female.rawValue ? .female : .male
        let height = p["height"]?.number.flatMap { v -> Double? in v.isFinite ? Swift.min(heights.upperBound, Swift.max(heights.lowerBound, v)) : nil }
            ?? defaultHeight(body)
        return Spec(role: role, body: body, height: height, color: hex(p["color"]?.string) ?? role.shirt,
                    accent: hex(p["accent"]?.string) ?? role.accent)
    }

    // MARK: Bryły

    private typealias V3 = SIMD3<Double>
    private typealias Piece = SceneStructures.Piece

    /// Części według koloru, w kolejności pierwszego użycia (jak `Pieces` w CRM); `done` — w skali wzrostu.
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
        func done(_ prefix: String, scale k: Double) -> [StructureMesh] {
            var out: [StructureMesh] = []
            for color in order {
                guard let piece = pieces[color], !piece.positions.isEmpty else { continue }
                let positions = piece.positions.map { $0 * k }
                var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
                for p in positions {
                    lo = pointwiseMin(lo, p)
                    hi = pointwiseMax(hi, p)
                }
                let mesh = MeyerMesh(key: "\(prefix):\(out.count)", color: NSColor(hex: color) ?? .gray, positions: positions, normals: piece.normals)
                out.append(StructureMesh(mesh: mesh, min: lo, max: hi))
            }
            return out
        }
    }

    private static func unit(_ a: V3) -> V3 { SceneStructures.unit(a) }

    /// Elipsoida o osiach x, y, z: pierścienie od dołu do góry, normalne z gradientu; bieguny bez zdegenerowanych trójkątów.
    private static func ellipsoid(_ piece: Piece, _ c: V3, _ r: V3, _ rings: Int = 10, _ sides: Int = 16) {
        func pt(_ i: Int, _ j: Int) -> V3 {
            let th = -Double.pi / 2 + Double.pi * Double(i) / Double(rings)
            let ph = 2 * Double.pi * Double(j) / Double(sides)
            return V3(c.x + r.x * cos(th) * cos(ph), c.y + r.y * cos(th) * sin(ph), c.z + r.z * sin(th))
        }
        func nr(_ p: V3) -> V3 { unit(V3((p.x - c.x) / (r.x * r.x), (p.y - c.y) / (r.y * r.y), (p.z - c.z) / (r.z * r.z))) }
        for i in 0..<rings {
            for j in 0..<sides {
                let a = pt(i, j), b = pt(i, j + 1), e = pt(i + 1, j + 1), d = pt(i + 1, j)
                if i > 0 { piece.tri(a, b, e, nr(a), nr(b), nr(e)) }
                if i < rings - 1 { piece.tri(a, e, d, nr(a), nr(e), nr(d)) }
            }
        }
    }

    private static func ball(_ piece: Piece, _ c: V3, _ r: Double) { ellipsoid(piece, c, V3(r, r, r), 6, 12) }

    /// Pierścień bryły: środek (x, y, z) i półosie w x i y.
    private struct Ring { var x, y, z, rx, ry: Double }

    /// Bryła z pierścieni eliptycznych od dołu do góry: normalne z obwodu i nachylenia boku, dno i wierzch płaskie.
    private static func loft(_ piece: Piece, _ rings: [Ring], _ sides: Int = 18, caps: Bool = true) {
        func pt(_ i: Int, _ j: Int) -> V3 {
            let q = rings[i]
            let ph = 2 * Double.pi * Double(j) / Double(sides)
            return V3(q.x + q.rx * cos(ph), q.y + q.ry * sin(ph), q.z)
        }
        func nr(_ i: Int, _ j: Int) -> V3 {
            let q = rings[i]
            let ph = 2 * Double.pi * Double(j) / Double(sides)
            let t1 = V3(-q.rx * sin(ph), q.ry * cos(ph), 0)
            let t2 = pt(Swift.min(rings.count - 1, i + 1), j) - pt(Swift.max(0, i - 1), j)
            return unit(SceneStructures.cross(t1, t2))
        }
        for i in 0..<(rings.count - 1) {
            for j in 0..<sides {
                piece.tri(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), nr(i, j), nr(i, j + 1), nr(i + 1, j + 1))
                piece.tri(pt(i, j), pt(i + 1, j + 1), pt(i + 1, j), nr(i, j), nr(i + 1, j + 1), nr(i + 1, j))
            }
        }
        guard caps else { return }
        piece.flat((0..<sides).map { pt(0, $0) }, V3(0, 0, -1))
        piece.flat((0..<sides).map { pt(rings.count - 1, $0) }, V3(0, 0, 1))
    }

    /// Tułów stojącej postaci 178 cm: miednica w spodniach i tors w koszulce (z, przesunięcie w przód, półosie x i y).
    private static let pelvis: [(z: Double, x: Double, rx: Double, ry: Double)] = [
        (0.84, 0, 0.095, 0.14), (0.9, 0, 0.11, 0.165), (0.97, 0, 0.11, 0.165), (1.03, 0, 0.105, 0.155),
    ]
    private static let torso: [(z: Double, x: Double, rx: Double, ry: Double)] = [
        (1.0, 0, 0.112, 0.162), (1.1, 0, 0.105, 0.152), (1.2, 0.005, 0.112, 0.163), (1.3, 0.012, 0.125, 0.182), (1.38, 0.01, 0.122, 0.19),
        (1.44, 0, 0.105, 0.185), (1.48, 0, 0.08, 0.15), (1.5, 0, 0.05, 0.07),
    ]
    /// Kobieta (u476, w skali postaci 178 cm): szersze biodra, wąska talia, biust, węższe ramiona; spódnica sukienki do kolan.
    private static let pelvisFemale: [(z: Double, x: Double, rx: Double, ry: Double)] = [
        (0.84, 0, 0.1, 0.15), (0.9, 0, 0.115, 0.18), (0.97, 0, 0.11, 0.175), (1.03, 0, 0.1, 0.16),
    ]
    private static let torsoFemale: [(z: Double, x: Double, rx: Double, ry: Double)] = [
        (1.0, 0, 0.105, 0.165), (1.1, 0, 0.092, 0.132), (1.2, 0.008, 0.1, 0.142), (1.28, 0.03, 0.13, 0.158), (1.35, 0.025, 0.12, 0.165),
        (1.42, 0, 0.1, 0.165), (1.47, 0, 0.075, 0.13), (1.5, 0, 0.045, 0.06),
    ]
    private static let skirt: [(z: Double, x: Double, rx: Double, ry: Double)] = [
        (1.0, 0, 0.108, 0.162), (0.9, 0, 0.125, 0.185), (0.75, 0, 0.15, 0.215), (0.58, 0, 0.175, 0.24), (0.5, 0, 0.18, 0.245),
    ]
    /// Ramiona kobiety: o 2 cm bliżej środka.
    private static let shoulderIn = 0.02

    /// Kończyna: odcinki stożków ściętych przez punkty.
    private static func limb(_ piece: Piece, _ pts: [V3], _ radii: [Double]) {
        for k in 0..<(pts.count - 1) { piece.frustum(pts[k], pts[k + 1], radii[k], radii[k + 1], 12, caps: false) }
    }

    private struct Arm { var shoulder, elbow, wrist, tip: SIMD3<Double> }
    private struct Leg { var hip, knee, ankle: SIMD3<Double> }
    /// Postawa: tułów przesunięty w pionie o `dz` i pochylony w przód o `lean` (przesunięcie na metr wysokości nad biodrami).
    private struct Pose {
        var dz: Double, lean: Double
        var neck: (SIMD3<Double>, SIMD3<Double>)
        var head: SIMD3<Double>
        var arms: [Arm]
        var legs: [Leg]
    }

    /// Postawa stojąca (lewa strona — +y): ręce z roli (łokieć, nadgarstek, czubek dłoni).
    private static func standing(_ left: (V3, V3, V3), _ right: (V3, V3, V3)) -> Pose {
        Pose(dz: 0, lean: 0, neck: (V3(0, 0, 1.47), V3(0.005, 0, 1.56)), head: V3(0.01, 0, 1.635),
             arms: [Arm(shoulder: V3(0, 0.185, 1.44), elbow: left.0, wrist: left.1, tip: left.2),
                    Arm(shoulder: V3(0, -0.185, 1.44), elbow: right.0, wrist: right.1, tip: right.2)],
             legs: [Leg(hip: V3(0, 0.09, 0.93), knee: V3(0.02, 0.1, 0.5), ankle: V3(0, 0.11, 0.085)),
                    Leg(hip: V3(0, -0.09, 0.93), knee: V3(0.02, -0.1, 0.5), ankle: V3(0, -0.11, 0.085))])
    }

    private static func pose(_ role: Role) -> Pose {
        switch role {
        case .dj:
            // Lewa ręka trzyma muszlę słuchawek przy uchu, prawa na sprzęcie (blat ok. 1 m).
            return standing((V3(0.03, 0.33, 1.36), V3(0.0, 0.17, 1.55), V3(0.0, 0.115, 1.64)),
                            (V3(0.1, -0.26, 1.17), V3(0.32, -0.17, 1.03), V3(0.47, -0.14, 1.0)))
        case .vocalist:
            return standing((V3(0.03, 0.26, 1.17), V3(0.12, 0.3, 0.97), V3(0.16, 0.31, 0.83)),
                            (V3(0.06, -0.26, 1.2), V3(0.16, -0.1, 1.4), V3(0.15, -0.03, 1.47)))
        case .guitarist:
            return standing((V3(0.15, 0.31, 1.13), V3(0.12, 0.47, 1.16), V3(0.185, 0.53, 1.2)),
                            (V3(0.03, -0.27, 1.16), V3(0.17, -0.12, 1.02), V3(0.22, -0.02, 0.98)))
        case .bassist:
            return standing((V3(0.15, 0.31, 1.11), V3(0.12, 0.49, 1.17), V3(0.185, 0.55, 1.22)),
                            (V3(0.03, -0.27, 1.13), V3(0.17, -0.12, 0.98), V3(0.22, -0.02, 0.94)))
        case .keyboardist:
            return standing((V3(0.1, 0.26, 1.18), V3(0.3, 0.21, 1.03), V3(0.38, 0.2, 1.012)),
                            (V3(0.1, -0.26, 1.18), V3(0.3, -0.19, 1.03), V3(0.38, -0.17, 1.012)))
        case .drummer:
            // Na stołku (siedzisko 55 cm): prawa ręka przez werbel do hi-hatu, lewa na werblu; prawa stopa na pedale centrali.
            return Pose(dz: -0.31, lean: 0.09, neck: (V3(0.025, 0, 1.16), V3(0.03, 0, 1.25)), head: V3(0.04, 0, 1.325),
                        arms: [Arm(shoulder: V3(0.02, 0.185, 1.13), elbow: V3(0.16, 0.27, 0.9), wrist: V3(0.32, 0.16, 0.79), tip: V3(0.37, 0.14, 0.77)),
                               Arm(shoulder: V3(0.02, -0.185, 1.13), elbow: V3(0.14, -0.22, 0.9), wrist: V3(0.33, 0.04, 0.86), tip: V3(0.38, 0.1, 0.87))],
                        legs: [Leg(hip: V3(0, 0.09, 0.62), knee: V3(0.38, 0.24, 0.57), ankle: V3(0.43, 0.31, 0.085)),
                               Leg(hip: V3(0, -0.09, 0.62), knee: V3(0.4, -0.14, 0.57), ankle: V3(0.45, -0.12, 0.085))])
        }
    }

    /// Postać: głowa z włosami i nosem, szyja, tułów (koszulka; miednica — spodnie), ręce, nogi, buty; kobieta (u476) — długie
    /// włosy, węższe ramiona, wokalistka w sukience do kolan (tułów i spódnica w kolorze ubrania, nogi w kolorze skóry).
    private static func figure(_ parts: Parts, _ spec: Spec, _ p: Pose, dressed: Bool? = nil) {
        let female = spec.body == .female
        // Tańcząca kobieta (u559) — sukienka z `dressed`.
        let dress = dressed ?? (female && spec.role == .vocalist)
        let skinP = parts.of(skin), hairP = parts.of(female ? hairFemale : hair), shirt = parts.of(spec.color)
        let pantsP = dress ? skinP : parts.of(pants)
        let shoesP = parts.of(shoes)
        ellipsoid(skinP, p.head, female ? V3(0.08, 0.07, 0.105) : V3(0.085, 0.075, 0.11))
        ellipsoid(hairP, p.head + V3(-0.022, 0, 0.043), female ? V3(0.088, 0.079, 0.098) : V3(0.09, 0.08, 0.1))
        if female { ellipsoid(hairP, p.head + V3(-0.05, 0, -0.1), V3(0.06, 0.088, 0.17)) }
        ellipsoid(skinP, p.head + V3(female ? 0.08 : 0.085, 0, -0.005), V3(0.02, 0.012, 0.025), 6, 10)
        skinP.frustum(p.neck.0, p.neck.1, female ? 0.042 : 0.05, female ? 0.04 : 0.048, 12, caps: false)
        func ring(_ q: (z: Double, x: Double, rx: Double, ry: Double)) -> Ring {
            Ring(x: q.x + p.lean * (q.z - 0.93), y: 0, z: q.z + p.dz, rx: q.rx, ry: q.ry)
        }
        loft(dress ? shirt : pantsP, (female ? pelvisFemale : pelvis).map(ring))
        loft(shirt, (female ? torsoFemale : torso).map(ring))
        if dress { loft(shirt, skirt.map(ring)) }
        let top = dress ? skinP : shirt
        for a in p.arms {
            var shoulder: V3 = a.shoulder
            if female {
                let side: Double = a.shoulder.y > 0 ? 1 : (a.shoulder.y < 0 ? -1 : 0)
                shoulder.y -= side * shoulderIn
            }
            ball(top, shoulder, female ? 0.048 : 0.055)
            limb(top, [shoulder, a.elbow], female ? [0.042, 0.035] : [0.048, 0.04])
            ball(skinP, a.elbow, female ? 0.034 : 0.038)
            limb(skinP, [a.elbow, a.wrist, a.tip], female ? [0.034, 0.026, 0.02] : [0.038, 0.03, 0.022])
            ball(skinP, a.tip, female ? 0.02 : 0.022)
        }
        for l in p.legs {
            ball(pantsP, l.hip, female ? 0.072 : 0.075)
            limb(pantsP, [l.hip, l.knee], female ? [0.072, 0.05] : [0.075, 0.055])
            ball(pantsP, l.knee, female ? 0.05 : 0.055)
            limb(pantsP, [l.knee, l.ankle], female ? [0.046, 0.034] : [0.052, 0.04])
            if female {
                ellipsoid(shoesP, V3(l.ankle.x + 0.05, l.ankle.y, 0.04), V3(0.115, 0.042, 0.04), 6, 12)
            } else {
                ellipsoid(shoesP, V3(l.ankle.x + 0.06, l.ankle.y, 0.045), V3(0.13, 0.052, 0.045), 6, 12)
            }
        }
    }

    /// Obrót punktu wokół osi przez `pivot` (Rodrigues).
    private static func turn(_ p: V3, _ pivot: V3, _ axis: V3, _ angle: Double) -> V3 {
        let k = unit(axis)
        let v = p - pivot
        let c = cos(angle), s = sin(angle)
        let kv = SceneStructures.cross(k, v)
        let d = SceneStructures.dot(k, v)
        return pivot + (v * c + kv * s + k * (d * (1 - c)))
    }

    /// Elipsa w płaszczyźnie x–y (wypukła) — obrys korpusu gitary.
    private static func ellipse(_ cx: Double, _ cy: Double, _ rx: Double, _ ry: Double, _ n: Int = 20) -> [SIMD2<Double>] {
        (0..<n).map { k in SIMD2(cx + rx * cos(2 * Double.pi * Double(k) / Double(n)), cy + ry * sin(2 * Double.pi * Double(k) / Double(n))) }
    }

    /// Gitara (elektryczna albo basowa) przed postacią: korpus z dwóch elips, gryf z podstrunnicą, główka z kluczami, przetworniki,
    /// mostek, osłona; budowana w układzie: środek korpusu `c`, gryf wzdłuż +y, czoło +z — potem obrót czołem do przodu i gryfem
    /// w górę o `rise`. Pasek przez lewe ramię.
    private static func guitar(_ parts: Parts, _ spec: Spec, bass: Bool) {
        let body = parts.of(spec.accent), mapleP = parts.of(maple), board = parts.of(rosewood), guardP = parts.of(pickguard)
        let metal = parts.of(chrome), blackP = parts.of(black)
        let c = bass ? V3(0.16, -0.03, 0.95) : V3(0.16, -0.02, 1.0)
        let rise = (bass ? 25.0 : 20.0) * Double.pi / 180
        let G: (lower: (Double, Double), upper: (Double, Double), join: Double, scale: Double, head: Double, strings: Int) = bass
            ? ((0.175, 0.15), (0.15, 0.12), 0.2, 0.86, 0.2, 4)
            : ((0.165, 0.13), (0.14, 0.11), 0.18, 0.65, 0.18, 6)
        let t = 0.0225
        let mark = parts.mark()
        body.prismZ(ellipse(c.x, c.y - 0.06, G.lower.0, G.lower.1), c.z - t, c.z + t)
        body.prismZ(ellipse(c.x, c.y + 0.1, G.upper.0, G.upper.1), c.z - t + 0.001, c.z + t - 0.001)
        guardP.prismZ(ellipse(c.x + 0.02, c.y - 0.02, 0.11, 0.1), c.z + t, c.z + t + 0.002)
        let y0 = c.y + G.join - 0.06
        let y1 = c.y + G.join + G.scale
        mapleP.box(c.x - 0.022, c.x + 0.022, y0, y1, c.z + t - 0.01, c.z + t + 0.012)
        board.box(c.x - 0.024, c.x + 0.024, c.y + G.join, y1, c.z + t + 0.012, c.z + t + 0.018)
        mapleP.box(c.x - 0.045, c.x + 0.045, y1, y1 + G.head, c.z + t - 0.004, c.z + t + 0.012)
        let half = G.strings / 2
        for k in 0..<G.strings {
            let y = y1 + 0.03 + Double(k % half) * ((G.head - 0.05) / (Double(G.strings) / 2 - 0.5))
            let side: Double = k < half ? -1 : 1
            let x = c.x + side * 0.045
            metal.frustum(V3(x, y, c.z + t + 0.004), V3(x + side * 0.018, y, c.z + t + 0.004), 0.006, 0.006, 8)
        }
        for dy in bass ? [-0.02] : [-0.11, -0.03, 0.05] {
            blackP.box(c.x - 0.038, c.x + 0.038, c.y + dy - 0.012, c.y + dy + 0.012, c.z + t + 0.002, c.z + t + 0.008)
        }
        metal.box(c.x - 0.04, c.x + 0.04, c.y - 0.17, c.y - 0.14, c.z + t, c.z + t + 0.01)
        for k in 0..<2 {
            let x = c.x + 0.1 + 0.03 * Double(k), y = c.y - 0.16 + 0.05 * Double(k)
            metal.frustum(V3(x, y, c.z + t), V3(x, y, c.z + t + 0.014), 0.011, 0.01, 10)
        }
        parts.rotateSince(mark, pivot: c, axis: V3(0, 1, 0), angle: Double.pi / 2)
        parts.rotateSince(mark, pivot: c, axis: V3(1, 0, 0), angle: rise)
        // Pasek: od gryfu przez lewe ramię, po plecach do dołu korpusu.
        func place(_ q: V3) -> V3 { turn(turn(q, c, V3(0, 1, 0), Double.pi / 2), c, V3(1, 0, 0), rise) }
        let strap = [place(V3(c.x, c.y + G.join, c.z)), V3(0.02, 0.16, 1.49), V3(-0.12, 0.02, 1.3), place(V3(c.x, c.y - 0.06 - G.lower.1, c.z))]
        for k in 0..<(strap.count - 1) { blackP.frustum(strap[k], strap[k + 1], 0.012, 0.012, 8) }
    }

    /// Mikrofon w prawej dłoni wokalisty: rękojeść i kula siatki przy ustach.
    private static func microphone(_ parts: Parts) {
        let handle = parts.of(black), grilleP = parts.of(grille)
        let a = V3(0.17, -0.06, 1.42), b = V3(0.125, -0.015, 1.545)
        handle.frustum(a, b, 0.017, 0.022, 12)
        ball(grilleP, b + unit(b - a) * 0.022, 0.028)
    }

    /// Słuchawki DJ: muszle przy uszach i pałąk nad głową.
    private static func headphones(_ parts: Parts, _ head: V3) {
        let blackP = parts.of(black)
        for s in [1.0, -1.0] {
            blackP.frustum(V3(head.x - 0.015, s * 0.078, head.z - 0.01), V3(head.x - 0.015, s * 0.112, head.z - 0.01), 0.042, 0.04, 16)
        }
        let n = 10
        let center = V3(head.x - 0.015, 0, head.z + 0.005)
        let pts = (0...n).map { k -> V3 in
            let a = Double.pi * (20 + 140 * Double(k) / Double(n)) / 180
            return V3(center.x, center.y + 0.118 * cos(a), center.z + 0.118 * sin(a))
        }
        for k in 0..<n { blackP.frustum(pts[k], pts[k + 1], 0.009, 0.009, 8) }
    }

    /// Klawiatura 88 klawiszy (52 białe, 36 czarnych) na statywie X przed klawiszowcem.
    private static func keyboard(_ parts: Parts, _ spec: Spec) {
        let body = parts.of(spec.accent), whiteP = parts.of(white), blackP = parts.of(black), metal = parts.of(chrome)
        body.box(0.24, 0.56, -0.66, 0.66, 0.87, 0.99)
        whiteP.box(0.245, 0.395, -0.62, 0.62, 0.99, 1.005)
        let ww = 1.24 / 52
        // Od A0: czarny klawisz za A, C, D, F i G.
        let names = ["A", "B", "C", "D", "E", "F", "G"]
        for i in 0..<51 where ["A", "C", "D", "F", "G"].contains(names[i % 7]) {
            let y = -0.62 + Double(i + 1) * ww
            blackP.box(0.3, 0.395, y - 0.3 * ww, y + 0.3 * ww, 1.005, 1.018)
        }
        // Statyw X: dwie rurki na krzyż (widok z przodu), u góry wsporniki, na dole stopy.
        let r = 0.016
        metal.frustum(V3(0.4, -0.42, 0.03), V3(0.4, 0.42, 0.85), r, r, 10)
        metal.frustum(V3(0.4, 0.42, 0.03), V3(0.4, -0.42, 0.85), r, r, 10)
        for y in [-0.42, 0.42] {
            metal.frustum(V3(0.25, y, 0.86), V3(0.55, y, 0.86), r, r, 10)
            metal.frustum(V3(0.25, y, 0.02), V3(0.55, y, 0.02), r, r, 10)
        }
        ball(metal, V3(0.4, 0, 0.44), 0.03)
    }

    /// Bęben: korpus od `a` do `b` (oś), naciąg na końcu `b`, obręcze chromowane na obu końcach.
    private static func drum(_ shell: Piece, _ skinP: Piece, _ hoop: Piece, _ a: V3, _ b: V3, _ r: Double) {
        let ax = unit(b - a)
        shell.frustum(a, b, r, r, 24, caps: false)
        skinP.frustum(b, b + ax * 0.002, r, r, 24)
        hoop.frustum(b + ax * -0.012, b + ax * 0.004, r + 0.006, r + 0.006, 24, caps: false)
        hoop.frustum(a, a + ax * 0.016, r + 0.006, r + 0.006, 24, caps: false)
    }

    /// Statyw na trzech nogach: kolumna od `z0` do `top`, nogi do podłogi na promieniu `spread`.
    private static func tripod(_ metal: Piece, _ x: Double, _ y: Double, _ z0: Double, _ top: Double, _ spread: Double) {
        metal.frustum(V3(x, y, z0), V3(x, y, top), 0.012, 0.01, 8)
        for deg in [90.0, 210.0, 330.0] {
            let a = deg * Double.pi / 180
            metal.frustum(V3(x, y, z0), V3(x + spread * cos(a), y + spread * sin(a), 0.012), 0.009, 0.009, 8)
        }
    }

    /// Talerz: płaski stożek (kopułka w środku) w `c`, nachylony do perkusisty o `tilt`.
    private static func cymbal(_ bronzeP: Piece, _ c: V3, _ r: Double, _ tilt: Double) {
        let ax = V3(-sin(tilt), 0, cos(tilt))
        bronzeP.frustum(c, c + ax * 0.018, r, 0.035, 24)
    }

    /// Zestaw perkusyjny przed perkusistą i stołek pod nim.
    private static func drumKit(_ parts: Parts, _ spec: Spec) {
        let shell = parts.of(spec.accent), skinP = parts.of(drumHead), hoop = parts.of(chrome), blackP = parts.of(black)
        let bronzeP = parts.of(bronze), stickP = parts.of(stick)
        // Stołek.
        blackP.frustum(V3(0, 0, 0.48), V3(0, 0, 0.55), 0.18, 0.17, 20)
        tripod(hoop, 0, 0, 0.15, 0.48, 0.3)
        // Centrala 22″ (oś do widowni), pedał i bijak.
        drum(shell, skinP, hoop, V3(1.075, -0.02, 0.29), V3(0.625, -0.02, 0.29), 0.28)
        blackP.frustum(V3(1.075, -0.02, 0.29), V3(1.077, -0.02, 0.29), 0.28, 0.28, 24)
        blackP.box(0.5, 0.62, -0.1, -0.02, 0, 0.035)
        hoop.frustum(V3(0.6, -0.06, 0.04), V3(0.615, -0.06, 0.3), 0.006, 0.006, 8)
        ball(blackP, V3(0.615, -0.06, 0.3), 0.025)
        // Werbel 14″ na statywie, tomy 12″ i 13″ na centrali (pochylone do perkusisty), kocioł 16″ na nogach.
        drum(shell, skinP, hoop, V3(0.43, 0.1, 0.55), V3(0.43, 0.1, 0.69), 0.178)
        tripod(hoop, 0.43, 0.1, 0.25, 0.55, 0.22)
        let tilt = 20 * Double.pi / 180
        let tomAxis = V3(-sin(tilt), 0, cos(tilt))
        for (y, r, depth) in [(0.14, 0.152, 0.2), (-0.17, 0.165, 0.22)] {
            let c = V3(0.76, y, 0.82)
            drum(shell, skinP, hoop, c + tomAxis * (-depth / 2), c + tomAxis * (depth / 2), r)
        }
        hoop.frustum(V3(0.8, -0.02, 0.57), V3(0.78, -0.015, 0.72), 0.012, 0.012, 8)
        drum(shell, skinP, hoop, V3(0.4, -0.42, 0.28), V3(0.4, -0.42, 0.68), 0.2)
        for deg in [30.0, 150.0, 270.0] {
            let a = deg * Double.pi / 180
            hoop.frustum(V3(0.4 + 0.21 * cos(a), -0.42 + 0.21 * sin(a), 0.4), V3(0.4 + 0.25 * cos(a), -0.42 + 0.25 * sin(a), 0.012), 0.007, 0.007, 8)
        }
        // Hi-hat 14″, crash 16″, ride 20″ na statywach.
        tripod(hoop, 0.45, 0.42, 0.25, 0.95, 0.24)
        bronzeP.frustum(V3(0.45, 0.42, 0.93), V3(0.45, 0.42, 0.912), 0.178, 0.035, 24)
        bronzeP.frustum(V3(0.45, 0.42, 0.94), V3(0.45, 0.42, 0.958), 0.178, 0.035, 24)
        blackP.box(0.44, 0.56, 0.37, 0.45, 0, 0.035)
        tripod(hoop, 0.8, 0.52, 0.3, 1.3, 0.26)
        cymbal(bronzeP, V3(0.74, 0.44, 1.31), 0.203, 15 * Double.pi / 180)
        tripod(hoop, 0.75, -0.6, 0.3, 1.1, 0.26)
        cymbal(bronzeP, V3(0.68, -0.52, 1.12), 0.254, 10 * Double.pi / 180)
        // Pałki: prawa do hi-hatu, lewa do werbla.
        for (from, to) in [(V3(0.38, 0.1, 0.87), V3(0.45, 0.42, 0.97)), (V3(0.37, 0.14, 0.77), V3(0.43, 0.1, 0.7))] {
            let d = unit(to - from)
            stickP.frustum(from + d * -0.05, from + d * 0.36, 0.007, 0.005, 8)
        }
    }

    /// Bryła postaci z instrumentem (jak `personMeshes` w CRM); klucz z roli, postaci (u476), wzrostu i kolorów.
    static func meshes(_ spec: Spec) -> [StructureMesh] {
        let id = "person:\(spec.role.rawValue):\(spec.body.rawValue):\(SceneStructures.mm(spec.height)):\(spec.color):\(spec.accent)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            let p = pose(spec.role)
            figure(parts, spec, p)
            switch spec.role {
            case .guitarist, .bassist: guitar(parts, spec, bass: spec.role == .bassist)
            case .vocalist: microphone(parts)
            case .dj: headphones(parts, p.head)
            case .keyboardist: keyboard(parts, spec)
            case .drummer: drumKit(parts, spec)
            }
            return parts.done("prop:\(id)", scale: spec.height / base)
        }
    }

    // MARK: Postacie tańczące (u559)

    /// Postawy solo (w miejscu i w grupach) i kolor ubrania w siatce postaci tańczącej (jak `SOLO_POSES`, `DANCER_OUTFIT` w CRM).
    static let soloPoses = ["up", "pump", "clap", "sway", "point", "swing"]
    static let dancerOutfit = "#808081"
    /// Postawy taneczne w skali 178 cm (jak `DANCE_POSES` w CRM): ręce — łokieć, nadgarstek, czubek dłoni; nogi — biodro, kolano,
    /// kostka. Pary: partner przodem do partnerki — trzymanie taneczne 38 cm, wolny taniec 32 cm.
    private static let dancePoses: [String: (arms: [[V3]], legs: [[V3]])] = [
        "up": (arms: [[V3(0.016, 0.353, 1.663), V3(0.07, 0.349, 1.907), V3(0.09, 0.394, 2.038)], [V3(0.016, -0.353, 1.663), V3(0.07, -0.349, 1.907), V3(0.09, -0.394, 2.038)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.05, 0.1, 0.5), V3(0, 0.12, 0.085)], [V3(0, -0.09, 0.93), V3(0.05, -0.1, 0.5), V3(0, -0.12, 0.085)]]),
        "pump": (arms: [[V3(0.022, 0.266, 1.173), V3(0.25, 0.22, 1.08), V3(0.387, 0.206, 1.053)], [V3(0.021, -0.341, 1.672), V3(0.094, -0.326, 1.91), V3(0.12, -0.366, 2.042)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "clap": (arms: [[V3(0.22, 0.237, 1.275), V3(0.3, 0.05, 1.42), V3(0.338, 0.006, 1.547)], [V3(0.22, -0.237, 1.275), V3(0.3, -0.05, 1.42), V3(0.338, -0.006, 1.547)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "sway": (arms: [[V3(0.061, 0.28, 1.184), V3(0.28, 0.16, 1.18), V3(0.417, 0.16, 1.207)], [V3(0.062, -0.281, 1.184), V3(0.28, -0.16, 1.2), V3(0.416, -0.16, 1.234)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.09, 0.11, 0.5), V3(0.02, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "point": (arms: [[V3(-0.056, 0.31, 1.196), V3(0.02, 0.21, 0.98), V3(0.074, 0.102, 0.908)], [V3(0.065, -0.379, 1.632), V3(0.13, -0.47, 1.855), V3(0.165, -0.547, 1.967)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.04, 0.17, 0.5), V3(0.05, 0.25, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "swing": (arms: [[V3(0.18, 0.244, 1.234), V3(0.42, 0.22, 1.3), V3(0.559, 0.22, 1.314)], [V3(-0.014, -0.245, 1.167), V3(-0.2, -0.24, 1), V3(-0.252, -0.24, 0.87)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.12, 0.1, 0.5), V3(0.16, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(-0.04, -0.1, 0.5), V3(-0.12, -0.11, 0.085)]]),
        "closed_man": (arms: [[V3(-0.034, 0.352, 1.218), V3(0.16, 0.42, 1.36), V3(0.174, 0.42, 1.499)], [V3(0.202, -0.24, 1.254), V3(0.4, -0.12, 1.16), V3(0.457, 0.008, 1.16)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "closed_woman": (arms: [[V3(0.212, 0.329, 1.328), V3(0.3, 0.17, 1.5), V3(0.408, 0.17, 1.59)], [V3(0.023, -0.384, 1.244), V3(0.2, -0.4, 1.42), V3(0.214, -0.4, 1.559)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "slow_man": (arms: [[V3(0.098, 0.249, 1.186), V3(0.24, 0.16, 1), V3(0.33, 0.052, 1)], [V3(0.098, -0.249, 1.186), V3(0.24, -0.16, 1), V3(0.33, -0.052, 1)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
        "slow_woman": (arms: [[V3(0.221, 0.327, 1.343), V3(0.22, 0.15, 1.52), V3(0.334, 0.093, 1.577)], [V3(0.221, -0.327, 1.343), V3(0.22, -0.15, 1.52), V3(0.334, -0.093, 1.577)]],
                 legs: [[V3(0, 0.09, 0.93), V3(0.02, 0.1, 0.5), V3(0, 0.11, 0.085)], [V3(0, -0.09, 0.93), V3(0.02, -0.1, 0.5), V3(0, -0.11, 0.085)]]),
    ]
    /// Postawa taneczna: tułów, szyja i głowa jak w postawie stojącej.
    private static func dancePose(_ name: String) -> Pose {
        guard let d = dancePoses[name] ?? dancePoses["sway"] else { return pose(.dj) }
        var p = standing((d.arms[0][0], d.arms[0][1], d.arms[0][2]), (d.arms[1][0], d.arms[1][1], d.arms[1][2]))
        p.legs = d.legs.map { Leg(hip: $0[0], knee: $0[1], ankle: $0[2]) }
        return p
    }

    /// Bryła postaci tańczącej (jak `dancerMeshes` w CRM) w skali 178 cm: postawa, postać, sukienka; ubranie w kolorze `dancerOutfit`.
    static func dancerMeshes(_ pose: String, _ body: Body, _ dress: Bool) -> [StructureMesh] {
        let dressed = dress && body == .female
        let id = "dancer:\(pose):\(body.rawValue):\(dressed ? 1 : 0)"
        return SceneStructures.cached(id) {
            let parts = Parts()
            figure(parts, Spec(role: .dj, body: body, height: base, color: dancerOutfit, accent: dancerOutfit), dancePose(pose), dressed: dressed)
            return parts.done("prop:\(id)", scale: 1)
        }
    }

    /// Obrys postaci z instrumentem w układzie elementu i wysokość (jak `personBounds` w CRM, zaokrąglone do milimetra).
    static func bounds(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double, top: Double) {
        var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
        for m in meshes(spec) {
            lo = pointwiseMin(lo, m.min)
            hi = pointwiseMax(hi, m.max)
        }
        func r(_ v: Double) -> Double { (v * 1000 + 0.5).rounded(.down) / 1000 }
        return (r(lo.x), r(hi.x), r(lo.y), r(hi.y), r(hi.z))
    }
}
