import AppKit
import SceneKit

// Meyer Sound w wizualizacjach — te same wymiary i reguły co w CRM (`src/lib/CRM/visualizations/visualizationMeyer.ts`)
// i w wizualizatorze (`cad-service/mavinci_cad/meyer.py`): bryły LINA, 900-LFC i ramy MG-MINA/LINA/750-LFC z rysunków
// wymiarowych producenta oraz olinowanie QuickFly (GuideALinks) — grono podwieszone pod ramą i stos na ramie (groundstack)
// z kątami jak na łącznikach. Źródła i pomiary — w nagłówku pliku CRM.
//
// Układ skrzyni: środek bryły w (0, 0, 0), x — w przód, y — w lewo, z — w górę [m]. Układ elementu: x — w przód (kierunek
// elementu), z — w górę od `item.z`. Kąty skrzyń: dodatnie — przód w dół; w opisach jak u Meyer Sound (downtilt z minusem).

enum MeyerModel: String {
    case lina = "LINA"
    case lfc = "900-LFC"
}

struct MeyerCabinet {
    let model: MeyerModel
    /// Głębokość z maskownicą, szerokość korpusu, szerokość z olinowaniem lub uchwytami, wysokość [m].
    let depth: Double, width: Double, overall: Double, height: Double
    let weight: Double
}

/// Siatka części bryły (jeden kolor) w układzie skrzyni albo ramy.
struct MeyerMesh {
    let key: String
    let color: NSColor
    let positions: [SIMD3<Double>]
    let normals: [SIMD3<Double>]
}

/// Skrzynia w układzie elementu: środek (x — w przód, z — w górę od `item.z`) i kąt [°] (+ przód w dół).
struct MeyerPose: Equatable {
    var x: Double, z: Double, a: Double
}

struct MeyerLink {
    let from: SIMD2<Double>
    let to: SIMD2<Double>
}

struct MeyerRigParams {
    /// Orientacja ramy grona podwieszonego: `down` — maksymalny downtilt, `up` — maksymalny uptilt.
    var grid: String
    /// Grono podwieszone: kąt górnej LINA pod ramą [°, + w dół].
    var top: Double
    /// Groundstack na ramie: etykieta tylnego łącznika dolnej LINA (5 = 0°).
    var base: Double
    /// Groundstack na ramie MG-MINA/LINA (`false` — skrzynie wprost na podłożu).
    var groundFrame: Bool
    /// Kąty między kolejnymi skrzyniami od góry [°] (n − 1).
    var splays: [Double]
}

/// Rama: początek jej układu (oś łącznika przy końcu ramy), odwrócenie (koniec z łącznikami do tyłu skrzyń) i kąt [°].
struct MeyerGrid {
    let x: Double, z: Double
    let reversed: Bool
    let a: Double
}

struct MeyerRig {
    let model: MeyerModel
    let cabinet: MeyerCabinet
    /// Grono LINA na ramie (podwieszone albo stos na GuideALinks); `false` — skrzynie jedna na drugiej.
    let array: Bool
    let flown: Bool
    let params: MeyerRigParams
    /// Skrzynie od góry.
    let cabinets: [MeyerPose]
    let grid: MeyerGrid?
    /// Łączniki (po obu stronach skrzyń) w płaszczyźnie x–z elementu.
    let links: [MeyerLink]
    /// Zakres w układzie elementu [m]: x (wzdłuż kierunku), pół szerokości, z (od `item.z`).
    let x0: Double, x1: Double, half: Double, z0: Double, z1: Double
    let warnings: [String]
}

enum SceneMeyer {
    static let cabinets: [MeyerModel: MeyerCabinet] = [
        .lina: MeyerCabinet(model: .lina, depth: 0.389, width: 0.471, overall: 0.515, height: 0.213, weight: 19.5),
        .lfc: MeyerCabinet(model: .lfc, depth: 0.632, width: 0.622, overall: 0.698, height: 0.621, weight: 61.7),
    ]
    /// Rama MG-MINA/LINA/750-LFC (PN 40.207.101.01).
    static let gridLabel = "MG-MINA/LINA"
    static let gridWeight = 15.74
    static let gridHeight = 0.076
    /// Kąty między LINA na tylnym GuideALinku [°] (te same etykiety ma łącznik przy groundstacku na ramie).
    static let splays: [Double] = [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    static let orientations: [(value: String, label: String, hint: String)] = [
        ("down", "Maksymalny downtilt", "łączniki ramy nad przodem skrzyń, rama wystaje do tyłu"),
        ("up", "Maksymalny uptilt", "łączniki ramy nad tyłem skrzyń, rama wystaje do przodu"),
    ]
    static let flownMax = 16
    static let groundMax = 6
    /// Etykieta tylnego łącznika dolnej LINA na ramie dla 0° — etykieta 0 = −5°, 11 = +6°.
    static let baseLevel = 5.0

    /// Kąt górnej LINA pod ramą [°, + w dół] dla orientacji ramy.
    static func gridTop(_ orientation: String) -> [Double] { orientation == "up" ? [5, 10] : [0, 5] }

    // MARK: Wymiary z rysunków (m)

    // LINA: profil boczny — przód pełnej wysokości na 23 mm, dalej zwężenie o 5° z góry i z dołu; tył 149 mm.
    private static let hd = 0.1945, hh = 0.1065, hw = 0.2355, taper = 0.1715, slope = 0.032 / 0.366, pitch = 0.22
    // Sworznie GuideALinks: przednie 27 mm za frontem, 17,5 mm od góry i dołu; tylne 52,5 mm przed tyłem, 16,5 mm od krawędzi.
    private static let frontX = 0.1675, frontZ = 0.089, rearX = -0.142, rearZ = 0.0626
    private static let linkY = 0.2395, gap = 0.007
    // Rama: łącznik przy końcu ramy — oś 57 mm od końca i 14,4 mm nad spodem, sworznie łącznika co 39,4 mm; łącznik środkowy
    // 309,5 mm dalej. Groundstack: przedni otwór 50,7 mm od końca ramy, tylny 311,7 mm za nim.
    private static let gEnd = 0.057, gBack = 0.553, gUp = 0.0144, gTop = 0.0616, gHalf = 0.262, gInner = 0.2395
    private static let gEndLink = 0.0394, gMiddle = 0.3095, gStackFront = 0.0507, gStackSpan = 0.3117

    /// Zakres ramy w jej układzie [m].
    static let gridBox = (x0: -gBack, x1: gEnd, z0: -gUp, z1: gTop, half: gHalf)
    /// Łączniki: szerokość pręta w płaszczyźnie x–z, grubość i odległość od osi skrzyń [m].
    static let link = (width: 0.025, thickness: 0.008, offset: linkY, color: "#4a4e55")

    private static let colors = (body: "#2a2c30", grille: "#141517", rig: "#4a4e55", grid: "#33363c", pin: "#a9aeb5",
                                 amp: "#3b3e44", handle: "#8c929a", hole: "#0e0f11")

    // MARK: Model z katalogu

    /// Model Meyer Sound z katalogu wizualizatora (`mapp.model`); `nil` — inny głośnik.
    static func model(_ entry: SceneCatalogEntry?) -> MeyerModel? {
        let raw = (entry?.mapp?["model"] ?? "").trimmingCharacters(in: .whitespaces).uppercased()
            .split(whereSeparator: { $0.isWhitespace }).joined(separator: "-")
        return MeyerModel(rawValue: raw)
    }

    /// Rama do gron z katalogu to MG-MINA/LINA (w MAPP 3D „MG-MINA forward”).
    static func hasGrid(_ entry: SceneCatalogEntry?) -> Bool {
        (entry?.mapp?["array_frame"] ?? "").trimmingCharacters(in: .whitespaces).uppercased().hasPrefix("MG-MINA")
    }

    // MARK: Siatki brył

    private final class Mesh {
        var positions: [SIMD3<Double>] = []
        var normals: [SIMD3<Double>] = []

        /// Wielokąt płaski (wypukły) z normalną na zewnątrz — kierunek obiegu poprawiany według `outward`.
        func face(_ points: [SIMD3<Double>], _ outward: SIMD3<Double>) {
            guard points.count >= 3 else { return }
            var n = SIMD3<Double>(0, 0, 0)
            for i in points.indices {
                let a = points[i], b = points[(i + 1) % points.count]
                n += SIMD3((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y))
            }
            let length = (n * n).sum().squareRoot()
            guard length > 1e-12 else { return }
            n /= length
            var pts = points
            if (n * outward).sum() < 0 {
                pts.reverse()
                n = -n
            }
            for i in 1..<(pts.count - 1) {
                positions += [pts[0], pts[i], pts[i + 1]]
                normals += [n, n, n]
            }
        }

        func box(_ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, _ z0: Double, _ z1: Double) {
            prism([SIMD2(x0, z0), SIMD2(x1, z0), SIMD2(x1, z1), SIMD2(x0, z1)], y0, y1)
        }

        /// Bryła z wypukłego wielokąta w płaszczyźnie x–z, wyciągnięta od y0 do y1.
        func prism(_ profile: [SIMD2<Double>], _ y0: Double, _ y1: Double) {
            let cx = profile.map(\.x).reduce(0, +) / Double(profile.count)
            let cz = profile.map(\.y).reduce(0, +) / Double(profile.count)
            for i in profile.indices {
                let a = profile[i], b = profile[(i + 1) % profile.count]
                face([SIMD3(a.x, y0, a.y), SIMD3(b.x, y0, b.y), SIMD3(b.x, y1, b.y), SIMD3(a.x, y1, a.y)],
                     SIMD3((a.x + b.x) / 2 - cx, 0, (a.y + b.y) / 2 - cz))
            }
            face(profile.map { SIMD3($0.x, y0, $0.y) }, SIMD3(0, -1, 0))
            face(profile.map { SIMD3($0.x, y1, $0.y) }, SIMD3(0, 1, 0))
        }

        /// Walec od p0 do p1 o promieniu r.
        func cylinder(_ p0: SIMD3<Double>, _ p1: SIMD3<Double>, _ r: Double, _ segments: Int = 12) {
            let axis = p1 - p0
            let length = (axis * axis).sum().squareRoot()
            guard length > 1e-9 else { return }
            let w = axis / length
            let helper = abs(w.z) < 0.9 ? SIMD3<Double>(0, 0, 1) : SIMD3<Double>(1, 0, 0)
            var u = SIMD3(w.y * helper.z - w.z * helper.y, w.z * helper.x - w.x * helper.z, w.x * helper.y - w.y * helper.x)
            u /= (u * u).sum().squareRoot()
            let v = SIMD3(w.y * u.z - w.z * u.y, w.z * u.x - w.x * u.z, w.x * u.y - w.y * u.x)
            func ring(_ p: SIMD3<Double>) -> [SIMD3<Double>] {
                (0..<segments).map { k in
                    let t = Double(k) / Double(segments) * .pi * 2
                    return p + u * (cos(t) * r) + v * (sin(t) * r)
                }
            }
            let a = ring(p0), b = ring(p1)
            for k in 0..<segments {
                let k1 = (k + 1) % segments
                let t = (Double(k) + 0.5) / Double(segments) * .pi * 2
                face([a[k], a[k1], b[k1], b[k]], u * cos(t) + v * sin(t))
            }
            face(a, -w)
            face(b, w)
        }
    }

    /// Części jednej bryły według koloru (każda część — jedna siatka), w kolejności pierwszego użycia.
    private final class Parts {
        private var order: [String] = []
        private var meshes: [String: Mesh] = [:]
        let prefix: String
        init(_ prefix: String) { self.prefix = prefix }
        func of(_ color: String) -> Mesh {
            if let found = meshes[color] { return found }
            let mesh = Mesh()
            meshes[color] = mesh
            order.append(color)
            return mesh
        }
        func done() -> [MeyerMesh] {
            var out: [MeyerMesh] = []
            for color in order {
                guard let mesh = meshes[color], !mesh.positions.isEmpty else { continue }
                out.append(MeyerMesh(key: "\(prefix):\(out.count)", color: NSColor(hex: color) ?? .black, positions: mesh.positions,
                                     normals: mesh.normals))
            }
            return out
        }
    }

    /// Górna krawędź profilu LINA w punkcie x (dolna — symetrycznie).
    private static func linaTop(_ x: Double) -> Double { x >= taper ? hh : hh - (taper - x) * slope }

    private static func linaMeshes() -> [MeyerMesh] {
        let parts = Parts("meyer:LINA")
        let front = 0.1915, rear = -0.1825
        func profile(_ x0: Double, _ x1: Double, _ inset: Double) -> [SIMD2<Double>] {
            [SIMD2(x1, -hh + inset), SIMD2(x1, hh - inset), SIMD2(taper, hh - inset), SIMD2(x0, linaTop(x0) - inset),
             SIMD2(x0, -linaTop(x0) + inset), SIMD2(taper, -hh + inset)]
        }
        // Korpus (sklejka brzozowa, czarne wykończenie), maskownica stalowa z czarną siatką.
        parts.of(colors.body).prism(profile(rear, front, 0), -hw, hw)
        parts.of(colors.grille).box(front, hd, -0.2295, 0.2295, -0.1005, 0.1005)
        // Ramy olinowania po bokach (płyty z sworzniami przednich i tylnych GuideALinks) i wnęki uchwytów.
        for side in [1.0, -1.0] {
            let y0 = side * hw, y1 = side * 0.2435, out = side * 0.2445
            parts.of(colors.rig).prism(profile(-0.1915, 0.1915, 0.003), min(y0, y1), max(y0, y1))
            parts.of(colors.hole).box(-0.075, 0.095, min(y1, out), max(y1, out), -0.04, 0.045)
            for (x, z) in [(frontX, frontZ), (frontX, -frontZ), (rearX, rearZ), (rearX, -rearZ)] {
                parts.of(colors.pin).cylinder(SIMD3(x, y1, z), SIMD3(x, side * 0.2575, z), 0.0085, 10)
            }
        }
        // Tył: moduł wzmacniacza — płyta, panel użytkownika ze złączami i radiator.
        parts.of(colors.amp).box(-0.1885, rear, -0.19, 0.19, -0.062, 0.062)
        parts.of(colors.amp).box(-0.1925, -0.1885, 0.045, 0.185, -0.055, 0.055)
        for (y, z) in [(0.15, 0.025), (0.105, 0.025), (0.128, -0.03)] {
            parts.of(colors.pin).cylinder(SIMD3(-0.1925, y, z), SIMD3(-0.1945, y, z), 0.011, 10)
        }
        for i in 0..<14 {
            let y = -0.185 + Double(i) * 0.016
            parts.of(colors.amp).box(-hd, -0.1885, y, y + 0.004, -0.055, 0.055)
        }
        return parts.done()
    }

    private static func lfcMeshes() -> [MeyerMesh] {
        let parts = Parts("meyer:900-LFC")
        // Korpus, maskownica z ramką, płozy na górze i na dole (stos skrzyń).
        parts.of(colors.body).box(-0.31, 0.31, -0.311, 0.311, -0.3005, 0.2985)
        parts.of(colors.grille).box(0.31, 0.316, -0.294, 0.294, -0.2855, 0.2835)
        for x in [0.208, -0.208] {
            parts.of(colors.rig).box(x - 0.0135, x + 0.0135, -0.278, 0.278, 0.2985, 0.3105)
            parts.of(colors.rig).box(x - 0.0135, x + 0.0135, -0.278, 0.278, -0.3105, -0.3005)
        }
        // Uchwyty boczne (rurka na wspornikach) — szerokość z uchwytami 698 mm.
        for side in [1.0, -1.0] {
            parts.of(colors.handle).cylinder(SIMD3(0.283, side * 0.3365, 0.0035), SIMD3(-0.13, side * 0.3365, 0.0035), 0.0125, 12)
            for x in [0.283, -0.13] {
                let y0 = side * 0.311, y1 = side * 0.349
                parts.of(colors.rig).box(x - 0.015, x + 0.015, min(y0, y1), max(y0, y1), -0.0315, 0.0385)
            }
        }
        // Gniazdo statywu na górze (Ø35 mm w Europie).
        parts.of(colors.rig).cylinder(SIMD3(0, 0, 0.2985), SIMD3(0, 0, 0.3015), 0.055, 24)
        parts.of(colors.hole).cylinder(SIMD3(0, 0, 0.2985), SIMD3(0, 0, 0.302), 0.0175, 16)
        // Tył: moduł wzmacniacza (panel użytkownika i radiator) w górnej części.
        parts.of(colors.amp).box(-0.314, -0.31, -0.28, 0.28, 0.0985, 0.2745)
        parts.of(colors.amp).box(-0.316, -0.314, 0.13, 0.28, 0.11, 0.265)
        for i in 0..<24 {
            let y = -0.275 + Double(i) * 0.0165
            parts.of(colors.amp).box(-0.316, -0.314, y, y + 0.004, 0.105, 0.268)
        }
        return parts.done()
    }

    /// Rama MG-MINA/LINA w układzie ramy: początek w osi łącznika przy końcu ramy, x — w stronę tego końca, z — w górę.
    private static func gridMeshes() -> [MeyerMesh] {
        let parts = Parts("meyer:grid")
        let z0 = -gUp, z1 = gTop, zc = (z0 + z1) / 2
        for side in [1.0, -1.0] {
            let a = side * gInner, b = side * gHalf
            parts.of(colors.grid).box(-gBack, gEnd, min(a, b), max(a, b), z0, z1)
            // Boczne punkty podwieszenia (otwory na szekle) przy końcach belek.
            for x in [0.02, -0.516] {
                parts.of(colors.hole).cylinder(SIMD3(x, side * 0.2385, zc), SIMD3(x, side * 0.2622, zc), 0.016, 14)
            }
        }
        parts.of(colors.grid).box(gEnd - 0.02, gEnd, -gInner, gInner, z0, z1)
        parts.of(colors.grid).box(-gBack, -gBack + 0.02, -gInner, gInner, z0, z1)
        // Belka środkowa z 11 otworami co 51 mm (środkowe punkty podwieszenia).
        parts.of(colors.grid).box(-gBack + 0.02, gEnd - 0.02, -0.0254, 0.0254, z0, z1)
        let middle = (gEnd - gBack) / 2
        for k in 0..<11 {
            let x = middle + Double(k - 5) * 0.0508
            parts.of(colors.hole).cylinder(SIMD3(x, -0.0264, zc), SIMD3(x, 0.0264, zc), 0.012, 12)
        }
        return parts.done()
    }

    private static var meshCache: [String: [MeyerMesh]] = [:]
    /// Siatki skrzyni modelu (w układzie skrzyni) albo ramy (`grid`, w układzie ramy).
    static func meshes(_ kind: String) -> [MeyerMesh] {
        if let found = meshCache[kind] { return found }
        let made = kind == MeyerModel.lina.rawValue ? linaMeshes() : kind == MeyerModel.lfc.rawValue ? lfcMeshes() : gridMeshes()
        meshCache[kind] = made
        return made
    }

    /// Części dla klucza siatki `meyer:<model albo grid>:<numer>` (bryły w `SceneSolid.meshKey`).
    static func mesh(forKey key: String) -> MeyerMesh? {
        let parts = key.split(separator: ":")
        guard parts.count == 3, parts[0] == "meyer", let index = Int(parts[2]) else { return nil }
        let list = meshes(String(parts[1]))
        return list.indices.contains(index) ? list[index] : nil
    }

    /// Geometria SceneKit części (układ: x — w przód, y SceneKit — w górę, z SceneKit — w prawo, jak `scn` w edytorze).
    static func geometry(_ mesh: MeyerMesh) -> SCNGeometry {
        let vertices = mesh.positions.map { SCNVector3(x: CGFloat($0.x), y: CGFloat($0.z), z: CGFloat(-$0.y)) }
        let normals = mesh.normals.map { SCNVector3(x: CGFloat($0.x), y: CGFloat($0.z), z: CGFloat(-$0.y)) }
        let indices = (0..<Int32(vertices.count)).map { $0 }
        let element = SCNGeometryElement(indices: indices, primitiveType: .triangles)
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals)], elements: [element])
    }

    // MARK: Olinowanie

    /// Kąty z parametru `splays` (liczby rozdzielone spacjami, od góry).
    static func parseSplays(_ value: String?) -> [Double] {
        guard let text = value?.trimmingCharacters(in: .whitespaces), !text.isEmpty else { return [] }
        return text.split(whereSeparator: { $0 == " " || $0 == ";" || $0 == "\t" })
            .map { Double($0.replacingOccurrences(of: ",", with: ".")) ?? 0 }
    }

    /// Parametr `splays` z listy kątów (jak `formatSplays` w CRM: zaokrąglenie do 0,1, bez zbędnych zer).
    static func formatSplays(_ splays: [Double]) -> String {
        splays.map { value -> String in
            let v = (value * 10).rounded() / 10
            return v == v.rounded() ? String(Int(v)) : String(v)
        }.joined(separator: " ")
    }

    private static func snap(_ value: Double, _ allowed: [Double]) -> Double {
        allowed.min(by: { abs($0 - value) < abs($1 - value) }) ?? value
    }

    /// Parametry olinowania elementu: dopasowane do łączników LINA (kąty z dozwolonych, n − 1 kątów między skrzyniami).
    static func params(_ item: SceneItem, count: Int) -> MeyerRigParams {
        let grid = item.params["grid"]?.string == "up" ? "up" : "down"
        let raw = parseSplays(item.params["splays"]?.string)
        let splays = (0..<max(0, count - 1)).map { k in snap(k < raw.count ? raw[k] : 0, Self.splays) }
        return MeyerRigParams(grid: grid, top: snap(item.params["top"]?.number ?? gridTop(grid)[0], gridTop(grid)),
                              base: snap(item.params["base"]?.number ?? baseLevel, Self.splays),
                              groundFrame: item.params["ground_frame"]?.bool ?? true, splays: splays)
    }

    /// Punkt skrzyni (px, pz) w układzie elementu dla położenia skrzyni.
    static func point(_ pose: MeyerPose, _ px: Double, _ pz: Double) -> SIMD2<Double> {
        let t = pose.a * .pi / 180
        return SIMD2(pose.x + px * cos(t) + pz * sin(t), pose.z - px * sin(t) + pz * cos(t))
    }

    /// Punkt ramy (px, pz w układzie ramy) w układzie elementu — rama odwrócona ma oś x ramy w stronę tyłu skrzyń.
    static func gridPoint(_ grid: MeyerGrid, _ px: Double, _ pz: Double) -> SIMD2<Double> {
        point(MeyerPose(x: grid.x, z: grid.z, a: grid.a), grid.reversed ? -px : px, pz)
    }

    /// Skrzynia pod kątem `a`, której punkt (px, pz) leży w `at`.
    private static func through(_ at: SIMD2<Double>, _ px: Double, _ pz: Double, _ a: Double) -> MeyerPose {
        let t = a * .pi / 180
        return MeyerPose(x: at.x - (px * cos(t) + pz * sin(t)), z: at.y - (-px * sin(t) + pz * cos(t)), a: a)
    }

    /// Olinowanie elementu `speaker` z modelem Meyer Sound (`nil` — inny głośnik), jak `meyerRig` w CRM: grono LINA na ramie
    /// MG-MINA/LINA (podwieszone albo stos na podłodze, od dwóch skrzyń), inaczej skrzynie jedna na drugiej. Pochylenie elementu
    /// obraca całość wokół punktu elementu.
    static func rig(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> MeyerRig? {
        guard item.kind == .speaker, let model = Self.model(entry), let cabinet = cabinets[model] else { return nil }
        let count = max(1, Int(item.number("count", 1).rounded()))
        let stack = item.params["stack"]?.string ?? "ground"
        let params = Self.params(item, count: count)
        let array = model == .lina && hasGrid(entry) && count >= 2 && (stack == "flown" || stack == "ground")
            && item.params["array"]?.bool != false
        let flown = stack == "flown"
        var poses: [MeyerPose] = []
        var links: [MeyerLink] = []
        var warnings: [String] = []
        var grid: MeyerGrid?
        func front(_ pose: MeyerPose, _ top: Bool) -> SIMD2<Double> { point(pose, frontX, top ? frontZ : -frontZ) }
        func rear(_ pose: MeyerPose, _ top: Bool) -> SIMD2<Double> { point(pose, rearX, top ? rearZ : -rearZ) }

        if array && flown {
            // Górna LINA na łącznikach ramy; rama nad nią (orientacja: łączniki nad przodem albo nad tyłem skrzyń).
            let first: MeyerPose
            if params.grid == "down" {
                let pin = SIMD2(frontX, -hh + frontZ)
                first = through(pin, frontX, frontZ, params.top)
                let g = pin + SIMD2(0, gEndLink)
                grid = MeyerGrid(x: g.x, z: g.y, reversed: false, a: 0)
                links += [MeyerLink(from: g, to: pin), MeyerLink(from: g - SIMD2(gMiddle, 0), to: rear(first, true))]
            } else {
                let pin = SIMD2(rearX, -hh + rearZ)
                first = through(pin, rearX, rearZ, params.top)
                let g = pin + SIMD2(0, gEndLink)
                grid = MeyerGrid(x: g.x, z: g.y, reversed: true, a: 0)
                links += [MeyerLink(from: g, to: pin), MeyerLink(from: g + SIMD2(gMiddle, 0), to: front(first, true))]
            }
            poses.append(first)
            for k in 1..<count {
                let upper = poses[k - 1]
                let hinge = point(upper, frontX, frontZ - pitch)
                let lower = through(hinge, frontX, frontZ, upper.a + params.splays[k - 1])
                links += [MeyerLink(from: front(upper, false), to: hinge), MeyerLink(from: rear(upper, false), to: rear(lower, true))]
                poses.append(lower)
            }
            if count > flownMax { warnings.append("Rama MG-MINA/LINA unosi najwyżej \(flownMax) LINA (współczynnik 5:1).") }
        } else if array {
            // Groundstack: dolna LINA na ramie (albo wprost na podłożu), kolejne wyżej na GuideALinks.
            var fromBottom: [MeyerPose] = []
            if params.groundFrame {
                // Przedni otwór ramy: tam, gdzie przy 0° wypada dolny sworzeń przedniego łącznika dolnej LINA (7 mm nad ramą).
                let hole = SIMD2(frontX, gridHeight + gap + hh + frontZ - pitch)
                let bottom = through(hole, frontX, frontZ - pitch, baseLevel - params.base)
                fromBottom.append(bottom)
                grid = MeyerGrid(x: hole.x + gStackFront - gEnd, z: gUp, reversed: false, a: 0)
                links += [MeyerLink(from: front(bottom, false), to: hole), MeyerLink(from: rear(bottom, false), to: hole - SIMD2(gStackSpan, 0))]
                if count > groundMax {
                    warnings.append("Na ramie MG-MINA/LINA stoi najwyżej \(groundMax) LINA (więcej — tylko ze środkiem ciężkości nad środkiem ramy, sprawdź w MAPP 3D).")
                }
            } else {
                fromBottom.append(MeyerPose(x: 0, z: gap + hh, a: 0))
            }
            for j in 1..<count {
                let lower = fromBottom[j - 1]
                // Kąt między skrzyniami od góry: para (górna k − 1, dolna k) ma kąt splays[k − 1].
                let splay = params.splays[count - 1 - j]
                let hinge = point(lower, frontX, frontZ)
                let upper = through(hinge, frontX, frontZ - pitch, lower.a - splay)
                links += [MeyerLink(from: front(upper, false), to: hinge), MeyerLink(from: rear(upper, false), to: rear(lower, true))]
                fromBottom.append(upper)
            }
            poses = fromBottom.reversed()
        } else {
            let h = cabinet.height
            poses = (0..<count).map { k in MeyerPose(x: 0, z: flown ? -(Double(k) + 0.5) * h : (Double(count - k) - 0.5) * h, a: 0) }
        }

        // Pochylenie elementu: obrót całości wokół punktu elementu.
        let t = item.tilt, tr = t * .pi / 180
        func turn(_ p: SIMD2<Double>) -> SIMD2<Double> { SIMD2(p.x * cos(tr) + p.y * sin(tr), -p.x * sin(tr) + p.y * cos(tr)) }
        let tilted = poses.map { pose -> MeyerPose in
            let p = turn(SIMD2(pose.x, pose.z))
            return MeyerPose(x: p.x, z: p.y, a: pose.a + t)
        }
        let turnedLinks = links.map { MeyerLink(from: turn($0.from), to: turn($0.to)) }
        if let g = grid {
            let p = turn(SIMD2(g.x, g.z))
            grid = MeyerGrid(x: p.x, z: p.y, reversed: g.reversed, a: t)
        }

        // Zakres: narożniki skrzyń i ramy po obrocie.
        var xs: [Double] = [], zs: [Double] = []
        for pose in tilted {
            for px in [-cabinet.depth / 2, cabinet.depth / 2] {
                for pz in [-cabinet.height / 2, cabinet.height / 2] {
                    let p = point(pose, px, pz)
                    xs.append(p.x); zs.append(p.y)
                }
            }
        }
        if let g = grid {
            for px in [gEnd, -gBack] {
                for pz in [-gUp, gTop] {
                    let p = gridPoint(g, px, pz)
                    xs.append(p.x); zs.append(p.y)
                }
            }
        }
        return MeyerRig(model: model, cabinet: cabinet, array: array, flown: flown, params: params, cabinets: tilted, grid: grid,
                        links: turnedLinks, x0: xs.min() ?? 0, x1: xs.max() ?? 0,
                        half: max(cabinet.overall / 2, grid == nil ? 0 : gHalf), z0: zs.min() ?? 0, z1: zs.max() ?? 0,
                        warnings: warnings)
    }

    // MARK: Opis

    private static func number(_ v: Double) -> String {
        (v == v.rounded() ? String(Int(v)) : String(v)).replacingOccurrences(of: ".", with: ",")
    }

    /// Kąt dla ludzi jak u Meyer Sound: downtilt ze znakiem minus („−5°”, „+6°”, „0°”).
    static func angleText(_ down: Double) -> String {
        let v = (-down * 10).rounded() / 10
        return v == 0 ? "0°" : "\(v < 0 ? "−" : "+")\(number(abs(v)))°"
    }

    /// Kąt między skrzyniami („0,5°”).
    static func splayText(_ splay: Double) -> String { "\(number((splay * 10).rounded() / 10))°" }

    /// Etykieta tylnego łącznika dolnej LINA na ramie i kąt („5 — 0°”).
    static func baseText(_ label: Double) -> String { "\(number(label)) — \(angleText(baseLevel - label))" }
}
