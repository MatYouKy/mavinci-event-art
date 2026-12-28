import AppKit
import Foundation

// Konstrukcje, urządzenia oświetleniowe i gotowe modele głośników w wizualizacjach (u400) — te same liczby i reguły co
// `visualizationStructures.ts` i `visualizationLibrary.ts` w CRM oraz `mavinci_cad/structures.py` w wizualizatorze:
// - kratownica Alustage System Quadro 290 (rury 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe ze sworzniami, poprzeczki
//   przy końcach, diagonale w zygzak ok. 45°), długość i bok z karty segmentu;
// - winda Work Pro LW 265 D (5 sekcji, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem, widły na kratownicę);
// - urządzenia z wymiarów karty: głowa ruchoma (głowica 45° w przód, 7 soczewek LED albo jedna soczewka) i PAR płaski;
//   od u413 głowica ustawiana pochyleniem i obrotem (`FixtureAim`), a `fixtureBeam` podaje soczewki i kierunek świecenia
//   do świateł w wizualizacji (`VisualizationLights.swift`); od u414 lampa retro (np. Portman: okrągłe komórki z odbłyśnikiem
//   i żarówką, w plastrze albo w rzędzie) i belka LED (sekcje diod w rzędzie, na nóżkach), liczba komórek / sekcji / diod (także
//   PAR) i układ — z karty („Wizualizacja”, `SceneCatalogEntry.light`); od u439 lampy Portman P1 EVO i P2 EVO (marka i model
//   z karty) — bryły z rysunków wymiarowych z instrukcji producenta;
// - gotowe modele z plików CAD producentów (głośniki ULTRA-X40, RCF ART 932-A i SUB 8004-AS, telewizor Sony FW-85BZ40L)
//   z zasobów aplikacji; od u441 głośniki QSC K10.2, K12.2 i subwoofer KS212C — bryły z rysunków producenta
//   (`SceneStructures.qscMeshes`, jak `visualizationQsc.ts` w CRM), w tym samym miejscu co gotowe modele.
// Układ elementu: x — w przód, y — w lewo, z — w górę [m]. Części według koloru (i grupy — osobne ramki zaznaczania).

/// Ustawienie głowicy (u413, jak `FixtureAim` w CRM): pochylenie [°] — głowa ruchoma: nad poziom w przód (stojąca; wisząca — pod),
/// PAR: od pionu w przód; obrót [°] wokół pionu (tylko głowa ruchoma).
struct FixtureAim: Equatable {
    var tilt: Double
    var pan: Double

    /// Bryła z typu elementu (`params["type"]`): głowa ruchoma, PAR, lampa retro, belka LED (u414), projektor gobo (u424; jak
    /// `fixtureKind` w CRM).
    static func kind(_ type: String?) -> String { ["par", "retro", "bar", "gobo"].contains(type ?? "") ? (type ?? "moving_head") : "moving_head" }

    /// Domyślnie jak przed u413: głowica 45° w przód, PAR (i belka LED) przodem w górę, lampa retro przodem do przodu.
    static func defaults(_ type: String) -> FixtureAim { kind(type) == "moving_head" ? FixtureAim(tilt: 45, pan: 0) : FixtureAim(tilt: 0, pan: 0) }

    /// Mocowanie urządzenia dla bryły i światła (jak `fixtureMount` w CRM): "hanging", "standing", "stand"; belka LED (u533) stojąca
    /// pionowo (`upright`) — "upright", na statywie zawsze pionowo.
    static func mount(_ params: [String: SceneParam]) -> String {
        if let raw = params["mount"]?.string, raw == "hanging" || raw == "stand" { return raw }
        return kind(params["type"]?.string) == "bar" && params["upright"]?.bool == true ? "upright" : "standing"
    }
    static func tiltRange(_ type: String) -> ClosedRange<Double> { kind(type) == "moving_head" ? -45.0...90.0 : -90.0...90.0 }
    static func panRange(_ type: String) -> ClosedRange<Double> { kind(type) == "moving_head" ? -180.0...180.0 : 0.0...0.0 }

    /// W zakresie bryły, zaokrąglone do 0,1° (jak `clampAim` w CRM).
    func clamped(_ type: String) -> FixtureAim {
        func fit(_ v: Double, _ r: ClosedRange<Double>) -> Double {
            ((Swift.min(r.upperBound, Swift.max(r.lowerBound, v.isFinite ? v : 0))) * 10).rounded(.toNearestOrAwayFromZero) / 10
        }
        return FixtureAim(tilt: fit(tilt, Self.tiltRange(type)), pan: fit(pan, Self.panRange(type)))
    }
}

/// Komórki / sekcje / diody i układ z karty (`SceneCatalogEntry.light`, u414); `nil` — z bryły. `portman` (u439) — lampa Portman
/// P1 / P2 EVO z marki i modelu karty ("p1", "p2"; lampa retro rysowana z rysunków producenta). `leds` (u455) — diody głowy
/// ruchomej wash z nazwy albo modelu karty („19x15” — 19); brak — siedem soczewek jak dotąd.
struct FixtureSpec: Equatable {
    var cells: Int?
    var layout: String?
    var portman: String? = nil
    var leds: Int? = nil
    /// Claypaky A.leda B-EYE K10 (u470, "k10") z rysunku producenta zamiast bryły z wymiarów karty.
    var beeEye: String? = nil
    /// Stairville BSW-350 LED („Wulkan”, u498, "bsw350") z rysunku producenta zamiast bryły z wymiarów karty.
    var bsw: String? = nil
    /// Głowa ruchoma z opisu (u499, "wash1915" — SHEHDS 19x15, "imrelax300" — IMRELAX 300 W).
    var head: String? = nil
    /// Reflektor profilowy Stairville RevueLED 150 Profile (u531, "revue150") z instrukcji i zdjęć producenta zamiast bryły
    /// z wymiarów karty.
    var revue: String? = nil
    /// Panel matrycowy Cameo Matrix Panel 3 WW (u532, "matrix3ww") z rysunku producenta zamiast lampy retro z wymiarów karty.
    var matrix: String? = nil

    static func of(_ entry: SceneCatalogEntry?) -> FixtureSpec {
        let light = entry?.light ?? [:]
        let raw = light["cells"]?.number ?? light["cells"]?.string.flatMap { Double($0) }
        let cells = raw.flatMap { v -> Int? in v == v.rounded() && v >= 1 && v <= 64 ? Int(v) : nil }
        let layout = light["layout"]?.string
        let checked = layout == "hex" || layout == "line" ? layout : nil
        return FixtureSpec(cells: cells, layout: checked, portman: SceneStructures.portman(entry), leds: SceneStructures.ledCount(entry),
                           beeEye: SceneStructures.beeEyeModel(entry), bsw: SceneStructures.bswModel(entry),
                           head: SceneStructures.headModel(entry), revue: SceneStructures.revueModel(entry),
                           matrix: SceneStructures.matrixModel(entry))
    }
}

/// Światło urządzenia w układzie elementu (x — w przód, y — w lewo, z — w górę; wiszące — po obrocie o 180° wokół x):
/// punkty świecenia (środek przodu; belka LED — kilka odcinków wzdłuż belki, u414), kierunek świecenia, promień przodu (początek
/// snopa), środki soczewek / komórek i ich promień.
struct FixtureBeam {
    let origins: [SIMD3<Double>]
    var origin: SIMD3<Double> { origins.first ?? SIMD3(0, 0, 0) }
    let dir: SIMD3<Double>
    let aperture: Double
    let cells: [SIMD3<Double>]
    let radius: Double
}

/// Część bryły konstrukcji z zakresem siatki (ramka zaznaczania).
struct StructureMesh {
    let mesh: MeyerMesh
    let min: SIMD3<Double>
    let max: SIMD3<Double>
}

enum SceneStructures {
    // Kratownica Alustage System Quadro 290.
    static let chord = 0.025, brace = 0.01, sleeve = 0.029, sleeveLength = 0.05, pin = 0.005, pinFrom = 0.025, endBrace = 0.075
    static let trussBlack = "#1e1f22", trussSilver = "#c4c8cc", trussSteel = "#b8bdc3"
    // Winda Work Pro LW 265 D.
    static let liftFoot = 0.9, liftMin = 1.8, liftMax = 6.5, liftStep = 0.04
    static let liftSections = [0.16, 0.135, 0.11, 0.085, 0.06]
    static let liftBody = "#26272a", liftSection = "#2f3135", liftCollar = "#3c3f44", liftSteel = "#8d939a", liftKnob = "#1b1c1f"
    // Oświetlenie.
    static let fxBody = "#1b1c1f", fxYoke = "#25262a", fxBezel = "#0f1012", fxLens = "#a9c1d9", fxCells = "#eef3f8"
    static let fxDisplay = "#35506d", fxSteel = "#8d939a"
    // Lampa retro (u414): obudowy komórek, odbłyśniki (chrom młotkowany), pierścień frontu; belka LED — nóżki 3 cm.
    static let retroPod = "#2a2b2e", retroReflector = "#c8c1b2", retroRim = "#141518"
    static let barLift = 0.03
    /// Części świecące przy włączonych światłach i ich jasność względem światła (szkło — pełna, odbłyśnik lampy retro — połowa;
    /// u439: Portman — soczewki plastra 0,7, pasek GLOW pełną).
    static let glow: [String: Double] = [fxLens: 1, fxCells: 1, retroReflector: 0.5, Portman.honey: 0.7, Portman.filament: 1]

    /// Wygląd głowicy z nazwy karty: `cells` — 7 soczewek LED (wash, B-EYE / Bee Eye, K10/K15/K20), `lens` — jedna soczewka.
    static func look(_ entry: SceneCatalogEntry?) -> String {
        guard let entry else { return "lens" }
        let text = [entry.name, entry.brand ?? "", entry.model ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        let pattern = #"b-?eye|bee\s*-?eyes?|wash|\bk\s?(10|15|20)\b"#
        return text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil ? "cells" : "lens"
    }

    /// Najwięcej diod w głowicy wash z nazwy (pełne pierścienie: 1, 7, 19, 37, 61) — jak `HEAD_LEDS_MAX` w CRM.
    static let headLedsMax = 61

    /// Liczba diod z nazwy albo modelu karty (u455, jak `ledCount` w CRM): „19x15”, „19 x 15W”, „7×40 W” — pierwsza liczba (3–61);
    /// inne — `nil`.
    static func ledCount(_ entry: SceneCatalogEntry?) -> Int? {
        guard let entry else { return nil }
        let text = [entry.name, entry.model ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        let pattern = #"(?:^|[^\d.,])(\d{1,2})\s*[x×]\s*\d{1,3}(?:[.,]\d+)?\s*w?(?![\d.,])"#
        guard let found = text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) else { return nil }
        // Dopasowanie zaczyna się znakiem przed liczbą (albo od początku) — liczba diod to pierwsze cyfry.
        let isDigit: (Character) -> Bool = { ("0"..."9").contains($0) }
        let digits = text[found].drop { !isDigit($0) }.prefix(while: isDigit)
        guard let n = Int(digits) else { return nil }
        return n >= 3 && n <= headLedsMax ? n : nil
    }

    /// Diody w głowicy głowy ruchomej (u455, jak `headLeds` w CRM): wash z liczbą diod z nazwy inną niż 7 — tyle diod; inaczej `nil`.
    private static func headLeds(_ look: String, _ spec: FixtureSpec) -> Int? {
        guard look == "cells", let n = spec.leds, n != 7 else { return nil }
        return n
    }

    // MARK: Budowa siatek (jak `Piece` w CRM)

    static func cross(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> SIMD3<Double> {
        SIMD3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
    }
    static func dot(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> Double { (a * b).sum() }
    static func unit(_ a: SIMD3<Double>) -> SIMD3<Double> {
        let l = dot(a, a).squareRoot()
        return l < 1e-12 ? SIMD3(0, 0, 0) : a / l
    }
    static func frame(_ w: SIMD3<Double>) -> (SIMD3<Double>, SIMD3<Double>) {
        let helper = abs(w.z) < 0.9 ? SIMD3<Double>(0, 0, 1) : SIMD3<Double>(1, 0, 0)
        let u = unit(cross(w, helper))
        return (u, cross(w, u))
    }

    /// Siatka jednej części (też zastawa stołów — `VisualizationTableware.swift`).
    final class Piece {
        var positions: [SIMD3<Double>] = []
        var normals: [SIMD3<Double>] = []

        func tri(_ a: SIMD3<Double>, _ b: SIMD3<Double>, _ c: SIMD3<Double>, _ na: SIMD3<Double>, _ nb: SIMD3<Double>, _ nc: SIMD3<Double>) {
            positions += [a, b, c]
            normals += [na, nb, nc]
        }

        /// Wielokąt płaski (wypukły) z normalną `n`; kolejność wierzchołków tak, by trójkąty patrzyły w stronę `n`.
        func flat(_ points: [SIMD3<Double>], _ n: SIMD3<Double>) {
            guard points.count >= 3 else { return }
            let e = SceneStructures.cross(points[1] - points[0], points[2] - points[0])
            let pts = SceneStructures.dot(e, n) < 0 ? Array(points.reversed()) : points
            for i in 1..<(pts.count - 1) { tri(pts[0], pts[i], pts[i + 1], n, n, n) }
        }

        /// Stożek ścięty (walec przy r0 = r1): boki z gładkimi normalnymi, dna płaskie (`caps`).
        func frustum(_ p0: SIMD3<Double>, _ p1: SIMD3<Double>, _ r0: Double, _ r1: Double, _ sides: Int, caps: Bool = true) {
            let axis = p1 - p0
            let length = SceneStructures.dot(axis, axis).squareRoot()
            guard length > 1e-9 else { return }
            let w = axis / length
            let (u, v) = SceneStructures.frame(w)
            let slope = (r0 - r1) / length
            var ringA: [SIMD3<Double>] = [], ringB: [SIMD3<Double>] = [], ns: [SIMD3<Double>] = []
            for k in 0..<sides {
                let t = Double(k) / Double(sides) * .pi * 2
                let d = u * cos(t) + v * sin(t)
                ringA.append(p0 + d * r0)
                ringB.append(p1 + d * r1)
                ns.append(SceneStructures.unit(d + w * slope))
            }
            for k in 0..<sides {
                let k1 = (k + 1) % sides
                tri(ringA[k], ringA[k1], ringB[k1], ns[k], ns[k1], ns[k1])
                tri(ringA[k], ringB[k1], ringB[k], ns[k], ns[k1], ns[k])
            }
            if caps {
                if r0 > 1e-6 { flat(ringA, -w) }
                if r1 > 1e-6 { flat(ringB, w) }
            }
        }

        /// Obrót wierzchołków od `start` wokół osi `axis` (jednostkowej) przez `pivot` o `angle` [rad] — głowica i jarzmo ustawione
        /// po zbudowaniu (u413).
        func rotate(from start: Int, pivot: SIMD3<Double>, axis: SIMD3<Double>, angle: Double) {
            guard start < positions.count else { return }
            let c = cos(angle), s = sin(angle)
            func turn(_ v: SIMD3<Double>) -> SIMD3<Double> {
                v * c + SceneStructures.cross(axis, v) * s + axis * (SceneStructures.dot(axis, v) * (1 - c))
            }
            for i in start..<positions.count {
                positions[i] = turn(positions[i] - pivot) + pivot
                normals[i] = turn(normals[i])
            }
        }

        /// Koło płaskie (środek `c`, normalna `n`) — dno odbłyśnika, tył obudowy (u414).
        func disk(_ c: SIMD3<Double>, _ n: SIMD3<Double>, _ r: Double, _ sides: Int) {
            let w = SceneStructures.unit(n)
            let (u, v) = SceneStructures.frame(w)
            let ring = (0..<sides).map { k -> SIMD3<Double> in
                let t = Double(k) / Double(sides) * .pi * 2
                return c + u * (cos(t) * r) + v * (sin(t) * r)
            }
            flat(ring, w)
        }

        /// Pierścień płaski od `r0` do `r1` — front obudowy wokół odbłyśnika (u414).
        func annulus(_ c: SIMD3<Double>, _ n: SIMD3<Double>, _ r0: Double, _ r1: Double, _ sides: Int) {
            let w = SceneStructures.unit(n)
            let (u, v) = SceneStructures.frame(w)
            for k in 0..<sides {
                let t0 = Double(k) / Double(sides) * .pi * 2, t1 = Double(k + 1) / Double(sides) * .pi * 2
                let d0 = u * cos(t0) + v * sin(t0), d1 = u * cos(t1) + v * sin(t1)
                flat([c + d0 * r0, c + d0 * r1, c + d1 * r1, c + d1 * r0], w)
            }
        }

        /// Kula z pasów (stożki ścięte wzdłuż `axis`) — żarówka lampy retro (u414).
        func sphere(_ c: SIMD3<Double>, _ axis: SIMD3<Double>, _ r: Double, _ rings: Int, _ sides: Int) {
            let a = SceneStructures.unit(axis)
            for i in 0..<rings {
                let t0 = Double.pi * Double(i) / Double(rings), t1 = Double.pi * Double(i + 1) / Double(rings)
                frustum(c + a * (-r * cos(t0)), c + a * (-r * cos(t1)), r * sin(t0), r * sin(t1), sides, caps: false)
            }
        }

        /// Prostopadłościan osiowy.
        func box(_ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, _ z0: Double, _ z1: Double) {
            let c = [SIMD3(x0, y0, z0), SIMD3(x1, y0, z0), SIMD3(x1, y1, z0), SIMD3(x0, y1, z0),
                     SIMD3(x0, y0, z1), SIMD3(x1, y0, z1), SIMD3(x1, y1, z1), SIMD3(x0, y1, z1)]
            let quads: [([Int], SIMD3<Double>)] = [
                ([0, 1, 2, 3], SIMD3(0, 0, -1)), ([4, 5, 6, 7], SIMD3(0, 0, 1)), ([0, 1, 5, 4], SIMD3(0, -1, 0)),
                ([3, 2, 6, 7], SIMD3(0, 1, 0)), ([1, 2, 6, 5], SIMD3(1, 0, 0)), ([0, 3, 7, 4], SIMD3(-1, 0, 0)),
            ]
            for (q, n) in quads { flat(q.map { c[$0] }, n) }
        }

        /// Belka prostokątna od p0 do p1: przekrój 2·hw (wzdłuż `side`) × 2·hh.
        func beam(_ p0: SIMD3<Double>, _ p1: SIMD3<Double>, _ hw: Double, _ hh: Double, _ side: SIMD3<Double>) {
            let w = SceneStructures.unit(p1 - p0)
            let s = SceneStructures.unit(side - w * SceneStructures.dot(side, w))
            let t = SceneStructures.cross(w, s)
            let signs: [(Double, Double)] = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            let a = signs.map { p0 + s * ($0.0 * hw) + t * ($0.1 * hh) }
            let b = signs.map { p1 + s * ($0.0 * hw) + t * ($0.1 * hh) }
            let ns = [-t, s, t, -s]
            for k in 0..<4 {
                let k1 = (k + 1) % 4
                flat([a[k], a[k1], b[k1], b[k]], ns[k])
            }
            flat(a, -w)
            flat(b, w)
        }

        /// Graniastosłup z wielokąta wypukłego w płaszczyźnie x–y, od z0 do z1.
        func prismZ(_ profile: [SIMD2<Double>], _ z0: Double, _ z1: Double) {
            let n = Double(profile.count)
            let cx = profile.map(\.x).reduce(0, +) / n, cy = profile.map(\.y).reduce(0, +) / n
            for i in profile.indices {
                let a = profile[i], b = profile[(i + 1) % profile.count]
                flat([SIMD3(a.x, a.y, z0), SIMD3(b.x, b.y, z0), SIMD3(b.x, b.y, z1), SIMD3(a.x, a.y, z1)],
                     SceneStructures.unit(SIMD3((a.x + b.x) / 2 - cx, (a.y + b.y) / 2 - cy, 0)))
            }
            flat(profile.map { SIMD3($0.x, $0.y, z0) }, SIMD3(0, 0, -1))
            flat(profile.map { SIMD3($0.x, $0.y, z1) }, SIMD3(0, 0, 1))
        }
    }

    /// Części według koloru (i grupy), w kolejności pierwszego użycia.
    private final class Pieces {
        private var order: [String] = []
        private var items: [String: (color: String, piece: Piece)] = [:]
        let prefix: String
        init(_ prefix: String) { self.prefix = prefix }
        func of(_ color: String, _ group: String = "") -> Piece {
            let id = "\(group)|\(color)"
            if let found = items[id] { return found.piece }
            let piece = Piece()
            items[id] = (color, piece)
            order.append(id)
            return piece
        }
        /// Stan części (liczba wierzchołków) — `rotateSince` obraca to, co dodano później (u413).
        func mark() -> [ObjectIdentifier: Int] {
            var out: [ObjectIdentifier: Int] = [:]
            for item in items.values { out[ObjectIdentifier(item.piece)] = item.piece.positions.count }
            return out
        }
        /// Obrót wszystkiego, co dodano do części po `mark` (części nowe — w całości).
        func rotateSince(_ mark: [ObjectIdentifier: Int], pivot: SIMD3<Double>, axis: SIMD3<Double>, angle: Double) {
            guard abs(angle) > 1e-9 else { return }
            for item in items.values {
                item.piece.rotate(from: mark[ObjectIdentifier(item.piece)] ?? 0, pivot: pivot, axis: axis, angle: angle)
            }
        }
        /// `flip` — obrót o 180° wokół osi x (urządzenie wiszące: y → −y, z → −z).
        func done(flip: Bool = false) -> [StructureMesh] {
            var out: [StructureMesh] = []
            for id in order {
                guard let item = items[id], !item.piece.positions.isEmpty else { continue }
                let m = SIMD3<Double>(1, flip ? -1 : 1, flip ? -1 : 1)
                let positions = item.piece.positions.map { $0 * m }
                let normals = item.piece.normals.map { $0 * m }
                var lo = SIMD3<Double>(repeating: .infinity), hi = SIMD3<Double>(repeating: -.infinity)
                for p in positions {
                    lo = pointwiseMin(lo, p)
                    hi = pointwiseMax(hi, p)
                }
                let mesh = MeyerMesh(key: "\(prefix):\(out.count)", color: NSColor(hex: item.color) ?? .black, positions: positions,
                                     normals: normals)
                out.append(StructureMesh(mesh: mesh, min: lo, max: hi))
            }
            return out
        }
    }

    private static var cache: [String: [StructureMesh]] = [:]
    private static var byKey: [String: MeyerMesh] = [:]
    /// Siatki pod kluczem (raz na klucz; przy 256 kluczach pamięć czyszczona) — też zastawa stołów.
    static func cached(_ id: String, _ make: () -> [StructureMesh]) -> [StructureMesh] {
        if let found = cache[id] { return found }
        if cache.count > 256 {
            cache.removeAll()
            byKey.removeAll()
        }
        let made = make()
        cache[id] = made
        for part in made { byKey[part.mesh.key] = part.mesh }
        return made
    }

    /// Siatka dla klucza `prop:…` (bryły w `SceneSolid.meshKey`) — zbudowana wcześniej przez `truss`/`lift`/`fixture`.
    static func mesh(forKey key: String) -> MeyerMesh? { key.hasPrefix("prop:") ? byKey[key] : nil }

    static func mm(_ v: Double) -> Int { Int((v * 1000).rounded(.toNearestOrAwayFromZero)) }

    private static func chamfered(_ hx: Double, _ hy: Double, _ cut: Double) -> [SIMD2<Double>] {
        [SIMD2(-hx + cut, -hy), SIMD2(hx - cut, -hy), SIMD2(hx, -hy + cut), SIMD2(hx, hy - cut), SIMD2(hx - cut, hy),
         SIMD2(-hx + cut, hy), SIMD2(-hx, hy - cut), SIMD2(-hx, -hy + cut)]
    }

    // MARK: Horyzont w fałdach

    /// Odcinki siatki na jedną falę horyzontu i najwięcej na całość (u468, jak `HORIZON_MESH` w CRM).
    static let horizonMesh = (perWave: 12, max: 2400)

    /// Horyzont w fałdach (u468, jak `horizonMeshes` w CRM; `SceneTower.horizon`): tkanina grubości `thickness` od podłogi (z = 0)
    /// do `top`, wzdłuż osi y (±length/2), środek fal w x = 0: x = amplitude·sin(2π·waves·(y + length/2)/length) — pełne fale, na
    /// końcach w środku. Przód i tył z gładkimi normalnymi, wierzch, spód i końce zamknięte; jeden kolor.
    static func horizon(length: Double, top: Double, thickness: Double, waves: Int, amplitude: Double, color: String) -> [StructureMesh] {
        let id = "horizon:\(mm(length)):\(mm(top)):\(mm(thickness)):\(waves):\(mm(amplitude)):\(color)"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            let cloth = parts.of(color)
            let n = Swift.min(horizonMesh.max, Swift.max(1, waves) * horizonMesh.perWave)
            let k = 2 * Double.pi * Double(waves) / length
            let half = thickness / 2
            let ys: [Double] = (0...n).map { -length / 2 + length * Double($0) / Double(n) }
            let cx: [Double] = ys.map { amplitude * sin(k * ($0 + length / 2)) }
            // Normalna przodu: (1, −x′(y), 0) — tył przeciwnie.
            let nf: [SIMD3<Double>] = ys.map { unit(SIMD3<Double>(1, -amplitude * k * cos(k * ($0 + length / 2)), 0)) }
            for i in 0..<n {
                let y0 = ys[i], y1 = ys[i + 1]
                let f0 = SIMD3<Double>(cx[i] + half, y0, 0), f1 = SIMD3<Double>(cx[i + 1] + half, y1, 0)
                let ft0 = SIMD3<Double>(cx[i] + half, y0, top), ft1 = SIMD3<Double>(cx[i + 1] + half, y1, top)
                let b0 = SIMD3<Double>(cx[i] - half, y0, 0), b1 = SIMD3<Double>(cx[i + 1] - half, y1, 0)
                let bt0 = SIMD3<Double>(cx[i] - half, y0, top), bt1 = SIMD3<Double>(cx[i + 1] - half, y1, top)
                let n0 = nf[i], n1 = nf[i + 1]
                cloth.tri(f0, f1, ft1, n0, n1, n1)
                cloth.tri(f0, ft1, ft0, n0, n1, n0)
                cloth.tri(b0, bt1, b1, -n0, -n1, -n1)
                cloth.tri(b0, bt0, bt1, -n0, -n0, -n1)
                cloth.flat([ft0, ft1, bt1, bt0], SIMD3<Double>(0, 0, 1))
                cloth.flat([f0, f1, b1, b0], SIMD3<Double>(0, 0, -1))
            }
            let e0 = cx[0], e1 = cx[n], ya = ys[0], yb = ys[n]
            cloth.flat([SIMD3<Double>(e0 + half, ya, 0), SIMD3<Double>(e0 - half, ya, 0), SIMD3<Double>(e0 - half, ya, top),
                        SIMD3<Double>(e0 + half, ya, top)], SIMD3<Double>(0, -1, 0))
            cloth.flat([SIMD3<Double>(e1 + half, yb, 0), SIMD3<Double>(e1 - half, yb, 0), SIMD3<Double>(e1 - half, yb, top),
                        SIMD3<Double>(e1 + half, yb, top)], SIMD3<Double>(0, 1, 0))
            return parts.done()
        }
    }

    // MARK: Kratownica

    /// Liczba przęseł diagonali między poprzeczkami końcowymi (diagonale ok. 45° — przęsło ≈ rozstaw rur).
    static func trussBays(_ length: Double, _ section: Double) -> Int {
        let span = length - 2 * endBrace
        let spacing = Swift.max(0.05, section - 2 * chord)
        return span > 0.05 ? Swift.max(1, Int((span / spacing + 0.5).rounded(.down))) : 0
    }

    /// Jeden segment (rury, gniazda złączy ze sworzniami, poprzeczki, diagonale); `at3(x, along, y)` — punkt przekroju (x, y)
    /// i położenie wzdłuż segmentu (−L/2…L/2) na punkt bryły: poziomo wzdłuż y albo pionowo w wieży (u430, jak `trussSegment` w CRM).
    private static func trussSegment(_ metal: Piece, _ pins: Piece, _ L: Double, _ S: Double,
                                     _ at3: @escaping (Double, Double, Double) -> SIMD3<Double>) {
        let c = S / 2 - chord
        let corners = [SIMD2(-c, -c), SIMD2(c, -c), SIMD2(c, c), SIMD2(-c, c)]
        func at(_ k: Int, _ y: Double) -> SIMD3<Double> { at3(corners[k].x, y, corners[k].y) }
        let h = L / 2
        let sl = Swift.min(sleeveLength, L / 4)
        for k in 0..<4 {
            metal.frustum(at(k, -h + sl), at(k, h - sl), chord, chord, 12, caps: false)
            for end in [-1.0, 1.0] {
                metal.frustum(at(k, end * h), at(k, end * (h - sl)), sleeve, sleeve, 12, caps: true)
                let y = end * (h - Swift.min(pinFrom, sl / 2))
                let x = corners[k].x, z = corners[k].y
                pins.frustum(at3(x - sleeve - 0.012, y, z), at3(x + sleeve + 0.012, y, z), pin, pin, 6, caps: true)
            }
        }
        let eb = Swift.min(endBrace, L / 3)
        for end in [-1.0, 1.0] {
            let y = end * (h - eb)
            for f in 0..<4 { metal.frustum(at(f, y), at((f + 1) % 4, y), brace, brace, 6, caps: false) }
        }
        let bays = trussBays(L, S)
        if bays > 0 {
            let y0 = -h + eb
            let step = (L - 2 * eb) / Double(bays)
            for f in 0..<4 {
                let a = f, b = (f + 1) % 4
                for k in 0..<bays {
                    let (p, q) = (k + f) % 2 == 0 ? (a, b) : (b, a)
                    metal.frustum(at(p, y0 + Double(k) * step), at(q, y0 + Double(k + 1) * step), brace, brace, 6, caps: false)
                }
            }
        }
    }

    /// Segment kratownicy wzdłuż osi y (środek w (0, 0, 0)): rury, gniazda złączy ze sworzniami, poprzeczki, diagonale.
    static func truss(length: Double, section: Double, black: Bool = true) -> [StructureMesh] {
        let L = Swift.max(0.1, length), S = Swift.max(0.1, section)
        let id = "truss:\(mm(L)):\(mm(S)):\(black ? 1 : 0)"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            trussSegment(parts.of(black ? trussBlack : trussSilver), parts.of(trussSteel), L, S) { x, along, y in SIMD3(x, along, y) }
            return parts.done()
        }
    }

    // MARK: Wieża z kratownicy (u430)

    /// Odcinki Alustage System Quadro 290 [m] (karty „TRAWERS 0,75m / 1m / 1,5m / 2m …”; od u535 także 0,5 m — bez karty
    /// w magazynie) — wieża od dołu najdłuższe, od u535 kratownica pozioma od jednego końca najdłuższe (jak `TRUSS_SEGMENTS` w CRM).
    static let towerSegments: [Double] = [2, 1.5, 1, 0.75, 0.5]
    /// Parametr liczby odcinków danej długości w wieży (`seg_2000` …) i karty magazynu (`seg_2000_id` …).
    static func towerSegmentKey(_ length: Double) -> String { "seg_\(Int((length * 1000).rounded()))" }

    /// Płyta wieży: podstawa przy podłodze albo płyta na górze pod lampę.
    struct TrussPlate {
        let label: String
        let side: Double
        let thickness: Double
        let color: String
    }

    /// Podstawy (karty „Podstawa … System Quadro 60cm x 60cm / 80cm x 80cm”, grubość blachy z karty; aluminiowa — karta bez
    /// wymiarów, 5 mm jak Alustage W.PDS98.00) w kolejności wyboru — jak `TRUSS_PLATES` w CRM.
    static let trussBases = ["alu60", "steel60", "heavy60", "steel80"]
    static let trussPlates: [String: TrussPlate] = [
        "alu60": TrussPlate(label: "Aluminiowa Quadro 60 × 60 cm", side: 0.6, thickness: 0.005, color: trussSilver),
        "steel60": TrussPlate(label: "Stalowa Quadro 60 × 60 cm", side: 0.6, thickness: 0.005, color: trussSteel),
        "heavy60": TrussPlate(label: "Ciężka stalowa Quadro 60 × 60 cm", side: 0.6, thickness: 0.01, color: trussSteel),
        "steel80": TrussPlate(label: "Stalowa Quadro 80 × 80 cm", side: 0.8, thickness: 0.005, color: trussSteel),
    ]
    /// Typowa płyta Quadro 290 31 × 31 cm na górze (grubość przyjęta 8 mm; takiej karty nie ma w magazynie).
    static let trussTopPlate = TrussPlate(label: "Płyta Quadro 290 31 × 31 cm", side: 0.31, thickness: 0.008, color: trussBlack)

    /// Podstawa wieży „Corner Box + trawersy w przód i w tył” (u528, `TowerBase` `corner` w CRM): Corner Box na podłodze, z niego
    /// trawersy stabilizujące (odcinki z magazynu) leżące na podłodze, żeby wieża się nie kołysała.
    static let towerCornerBase = "corner"
    /// Ściany Corner Boksu w podstawie wieży ze sworzniami złączy (u528, jak `TOWER_BOX_PINS`): trawersy (−x, +x) i odcinek wieży
    /// (+z) — w dolnej ścianie i z boków nic nie wystaje pod podłogę. Bit `2k` — ściana −k, `2k + 1` — +k.
    static let towerBoxPins = 0b100011

    /// Grubość podstawy wieży [m]: płyta — blacha, Corner Box (u528) — bok sześcianu (odcinki zaczynają się na jego wierzchu).
    static func towerBaseThickness(_ base: String?) -> Double {
        guard let base else { return 0 }
        return base == towerCornerBase ? cornerBox : trussPlates[base]?.thickness ?? 0
    }

    /// Wysokość wieży [m] od spodu podstawy do wierzchu (na nim stoi lampa).
    static func towerHeight(_ segments: [Double], base: String?, top: Bool) -> Double {
        towerBaseThickness(base) + segments.reduce(0, +) + (top ? trussTopPlate.thickness : 0)
    }

    /// Wieża: podstawa na podłodze (środek w (0, 0)), odcinki pionowo jeden na drugim, na górze opcjonalnie płyta 31 × 31 cm. Od u528
    /// podstawa `corner`: Corner Box na podłodze i trawersy długości `foot` w przód i w tył (wzdłuż osi x elementu).
    static func trussTower(segments: [Double], section: Double, base: String?, top: Bool, black: Bool = true,
                           foot: Double = 1) -> [StructureMesh] {
        let S = Swift.max(0.1, section)
        let list = segments.map { Swift.max(0.1, $0) }
        let F = Swift.max(0.1, foot)
        let corner = base == towerCornerBase
        let plate = corner ? nil : base.flatMap { trussPlates[$0] }
        let baseKey = (base ?? "none") + (corner ? "-\(mm(F))" : "")
        let key = "\(list.map { String(mm($0)) }.joined(separator: "+")):\(mm(S)):\(baseKey):\(top ? 1 : 0):\(black ? 1 : 0)"
        return cached("tower:\(key)") {
            let parts = Pieces("prop:tower:\(key)")
            let metal = parts.of(black ? trussBlack : trussSilver)
            let pins = parts.of(trussSteel)
            var z = 0.0
            if corner {
                let h = cornerBox / 2
                trussBox(metal, pins, cornerSection, SIMD3(0, 0, h), faces: towerBoxPins)
                // Trawers: odcinek poziomy obrócony o 90° — wzdłuż −x, przekrój w y i z (jak `truss_foot_parts` w cad-service).
                for side in [-1.0, 1.0] {
                    let cx = side * (h + F / 2)
                    trussSegment(metal, pins, F, S) { x, along, y in SIMD3(cx - along, x, h + y) }
                }
                z = cornerBox
            } else if let plate {
                parts.of(plate.color).box(-plate.side / 2, plate.side / 2, -plate.side / 2, plate.side / 2, 0, plate.thickness)
                z = plate.thickness
            }
            for L in list {
                let mid = z + L / 2
                trussSegment(metal, pins, L, S) { x, along, y in SIMD3(x, y, mid + along) }
                z += L
            }
            if top {
                let t = trussTopPlate
                parts.of(t.color).box(-t.side / 2, t.side / 2, -t.side / 2, t.side / 2, z, z + t.thickness)
            }
            return parts.done()
        }
    }

    // MARK: Narożniki kratownicy (u526)

    /// Narożniki Quadro 290 z magazynu (karty producentów) — jak `TRUSS_CORNER` / `trussCornerMeshes` w CRM: Corner Box Stageworx
    /// ST34B-Box (sześcian 29 × 29 × 29 cm: 12 rur Ø50 na krawędziach, w każdej ścianie 4 gniazda złączy ze sworzniami i diagonala)
    /// i L Alustage AL34C21 (QUAD 290 2-way 90°, 500 × 500 × 290 mm: ramiona po 50 cm od zewnętrznego narożnika, zgięcia rur ze
    /// spawem, w węźle słupki, poprzeczki i diagonala, przy końcach ramion poprzeczki i gniazda złączy). Środek bryły — węzeł
    /// (przecięcie osi ramion, w połowie wysokości przekroju).
    static let cornerSection = 0.29, cornerBox = 0.29, cornerLeg = 0.5

    /// Punkt narożnika L w ułożeniu (`flat`, `down`, `up` — obrót wokół osi x): ramię A wzdłuż x zostaje, ramię B (wzdłuż y) — w dół
    /// albo w górę.
    static func cornerPoint(_ plane: String, _ x: Double, _ y: Double, _ z: Double) -> SIMD3<Double> {
        switch plane {
        case "down": return SIMD3(x, z, -y)
        case "up": return SIMD3(x, -z, y)
        default: return SIMD3(x, y, z)
        }
    }

    /// Przęsła diagonali na odcinku `span` między poprzeczkami (jak `trussBays`).
    private static func cornerBays(_ span: Double, _ section: Double) -> Int {
        let spacing = Swift.max(0.05, section - 2 * chord)
        return span > 0.05 ? Swift.max(1, Int((span / spacing + 0.5).rounded(.down))) : 0
    }

    /// Corner Box: 12 rur na krawędziach z gniazdami złączy na obu końcach i jedna diagonala na każdej ścianie; środek w `o`, sworznie
    /// w ścianach z maski `faces` (u528: podstawa wieży — `towerBoxPins`).
    private static func trussBox(_ metal: Piece, _ pins: Piece, _ S: Double, _ o: SIMD3<Double> = .zero, faces: Int = 0b111111) {
        let c = S / 2 - chord, h = S / 2
        let sl = Swift.min(sleeveLength, S / 4)
        // Punkt: `a` wzdłuż osi `k`, `u` i `v` wzdłuż dwóch kolejnych osi.
        func at(_ k: Int, _ a: Double, _ u: Double, _ v: Double) -> SIMD3<Double> {
            var p = SIMD3<Double>(0, 0, 0)
            p[k] = a
            p[(k + 1) % 3] = u
            p[(k + 2) % 3] = v
            return p + o
        }
        let corners: [(Double, Double)] = [(-c, -c), (c, -c), (c, c), (-c, c)]
        for k in 0..<3 {
            for (u, v) in corners {
                metal.frustum(at(k, -h + sl, u, v), at(k, h - sl, u, v), chord, chord, 12, caps: false)
                for end in [-1.0, 1.0] {
                    metal.frustum(at(k, end * h, u, v), at(k, end * (h - sl), u, v), sleeve, sleeve, 12, caps: true)
                    guard faces & (1 << (2 * k + (end > 0 ? 1 : 0))) != 0 else { continue }
                    let a = end * (h - Swift.min(pinFrom, sl / 2))
                    pins.frustum(at(k, a, u - sleeve - 0.012, v), at(k, a, u + sleeve + 0.012, v), pin, pin, 6, caps: true)
                }
            }
            // Ściany prostopadłe do osi `k`: diagonala od węzła do węzła, na przeciwległych ścianach w drugą stronę.
            for side in [-1.0, 1.0] {
                metal.frustum(at(k, side * c, -c, -side * c), at(k, side * c, c, side * c), brace, brace, 6, caps: false)
            }
        }
    }

    /// Narożnik L (ułożenie `plane`): ramiona A (wzdłuż x) i B (wzdłuż y) od węzła do ścian złączy w odległości `leg − S/2`.
    private static func trussL(_ metal: Piece, _ pins: Piece, _ S: Double, _ leg: Double, _ plane: String) {
        let c = S / 2 - chord, f = leg - S / 2, sl = sleeveLength
        func p(_ x: Double, _ y: Double, _ z: Double) -> SIMD3<Double> { cornerPoint(plane, x, y, z) }
        // Punkt ramienia `axis` (0 — A, 1 — B): `a` wzdłuż, `u` w poprzek (minus — strona zewnętrzna), `z` w pionie przekroju.
        func arm(_ axis: Int, _ a: Double, _ u: Double, _ z: Double) -> SIMD3<Double> { axis == 0 ? p(a, u, z) : p(u, a, z) }
        let corners: [(Double, Double)] = [(-c, -c), (c, -c), (c, c), (-c, c)]
        let end = f - endBrace
        let bays = cornerBays(end - c, S)
        for axis in 0..<2 {
            for (u, z) in corners {
                // Rura zewnętrzna od zgięcia zewnętrznego, wewnętrzna — od wewnętrznego.
                metal.frustum(arm(axis, u < 0 ? -c : c, u, z), arm(axis, f - sl, u, z), chord, chord, 12, caps: false)
                metal.frustum(arm(axis, f, u, z), arm(axis, f - sl, u, z), sleeve, sleeve, 12, caps: true)
                let a = f - Swift.min(pinFrom, sl / 2)
                pins.frustum(arm(axis, a, u - sleeve - 0.012, z), arm(axis, a, u + sleeve + 0.012, z), pin, pin, 6, caps: true)
            }
            // Poprzeczki przy końcu ramienia, diagonale na jego ścianach — od poprzeczek węzła (`a = c`) do poprzeczek końca, w zygzak.
            for k in 0..<4 {
                let (u0, z0) = corners[k], (u1, z1) = corners[(k + 1) % 4]
                metal.frustum(arm(axis, end, u0, z0), arm(axis, end, u1, z1), brace, brace, 6, caps: false)
            }
            if bays > 0 {
                let step = (end - c) / Double(bays)
                for face in 0..<4 {
                    let fa = face, fb = (face + 1) % 4
                    for k in 0..<bays {
                        let (pp, qq) = (k + face) % 2 == 0 ? (fa, fb) : (fb, fa)
                        metal.frustum(arm(axis, c + Double(k) * step, corners[pp].0, corners[pp].1),
                                      arm(axis, c + Double(k + 1) * step, corners[qq].0, corners[qq].1), brace, brace, 6, caps: false)
                    }
                }
            }
        }
        // Węzeł: słupki w czterech narożnikach przekroju, poprzeczki początku obu ramion i diagonala od zgięcia zewnętrznego
        // do wewnętrznego (góra i dół).
        for (x, y) in corners { metal.frustum(p(x, y, -c), p(x, y, c), brace, brace, 6, caps: false) }
        for z in [-c, c] {
            metal.frustum(p(c, -c, z), p(c, c, z), brace, brace, 6, caps: false)
            metal.frustum(p(-c, c, z), p(c, c, z), brace, brace, 6, caps: false)
            metal.frustum(p(-c, -c, z), p(c, c, z), brace, brace, 6, caps: false)
        }
        // Zgięcia rur (zewnętrzne i wewnętrzne, góra i dół) — spaw jak kula średnicy rury.
        let up = p(0, 0, 1)
        for (x, y) in [(-c, -c), (c, c)] {
            for z in [-c, c] { metal.sphere(p(x, y, z), up, chord, 6, 12) }
        }
    }

    /// Narożnik kratownicy (u526) w układzie elementu: środek węzła w (0, 0, 0); `kind` — `box` albo `l`, `plane` — ułożenie L.
    static func trussCorner(kind: String, plane: String, black: Bool = true) -> [StructureMesh] {
        let laid = kind == "l" ? plane : "flat"
        let key = "\(kind):\(laid):\(black ? 1 : 0)"
        return cached("corner:\(key)") {
            let parts = Pieces("prop:corner:\(key)")
            let metal = parts.of(black ? trussBlack : trussSilver)
            let pins = parts.of(trussSteel)
            if kind == "box" {
                trussBox(metal, pins, cornerSection)
            } else {
                trussL(metal, pins, cornerSection, cornerLeg, laid)
            }
            return parts.done()
        }
    }

    // MARK: Winda

    static func liftHeight(_ height: Double) -> Double { Swift.min(12, Swift.max(1, height.isFinite ? height : liftMin)) }

    /// Winda w (0, 0) na podłodze, widełki na wysokości `height` (jak `liftMeshes` w CRM).
    static func lift(height: Double) -> [StructureMesh] {
        let H = liftHeight(height)
        let id = "lift:\(mm(H))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            let legs = parts.of(liftBody, "legs"), feet = parts.of(liftSteel, "legs")
            let mast = parts.of(liftSection, "mast"), collars = parts.of(liftCollar, "mast"), base = parts.of(liftBody, "mast")
            let steel = parts.of(liftSteel, "mast"), knob = parts.of(liftKnob, "mast")
            for k in 0..<4 {
                let a = Double.pi / 4 + Double(k) * Double.pi / 2
                let d = SIMD3<Double>(cos(a), sin(a), 0)
                let reach = liftFoot * 2.0.squareRoot() - 0.05
                legs.beam(d * 0.12 + SIMD3(0, 0, 0.24), d * (reach - 0.02) + SIMD3(0, 0, 0.1), 0.025, 0.035, SIMD3(-d.y, d.x, 0))
                let jack = d * reach
                feet.frustum(SIMD3(jack.x, jack.y, 0.03), SIMD3(jack.x, jack.y, 0.24), 0.012, 0.012, 8, caps: true)
                feet.frustum(SIMD3(jack.x, jack.y, 0), SIMD3(jack.x, jack.y, 0.03), 0.055, 0.04, 12, caps: true)
                let leg = 0.62
                let t = (leg - 0.12) / (reach - 0.02 - 0.12)
                legs.frustum(d * 0.07 + SIMD3(0, 0, 0.85), d * leg + SIMD3(0, 0, 0.24 + (0.1 - 0.24) * t + 0.03), 0.013, 0.013, 8, caps: true)
            }
            base.box(-0.13, 0.13, -0.13, 0.13, 0.06, 0.3)
            let baseTop = Swift.min(1.62, Swift.max(0.6, H - 0.18))
            let s0 = liftSections[0]
            mast.box(-s0 / 2, s0 / 2, -s0 / 2, s0 / 2, 0.3, baseTop)
            let n = liftSections.count - 1
            let extra = Swift.max(0, (H - 0.02 - baseTop) / Double(n) - liftStep)
            var below = baseTop
            for k in 0...n {
                let s = liftSections[k]
                let top = baseTop + Double(k) * (liftStep + extra)
                if k > 0 { mast.box(-s / 2, s / 2, -s / 2, s / 2, Swift.max(0.3, Swift.min(below, top - 1.45)), top) }
                let r = s / 2 + 0.008
                collars.box(-r, r, -r, r, top - 0.03, top)
                below = top
            }
            let top = baseTop + Double(n) * (liftStep + extra)
            steel.frustum(SIMD3(0, 0, top), SIMD3(0, 0, H - 0.02), 0.0175, 0.0175, 12, caps: false)
            base.box(-0.06, 0.06, -0.175, 0.175, H - 0.02, H)
            for side in [-1.0, 1.0] { base.box(-0.06, 0.06, side * 0.165 - 0.006, side * 0.165 + 0.006, H, H + 0.14) }
            let wz = Swift.min(1.05, baseTop - 0.2)
            base.box(-s0 / 2 - 0.12, -s0 / 2, -0.07, 0.07, wz - 0.11, wz + 0.11)
            steel.frustum(SIMD3(-s0 / 2 - 0.06, -0.09, wz), SIMD3(-s0 / 2 - 0.06, 0.09, wz), 0.045, 0.045, 16, caps: true)
            steel.frustum(SIMD3(-s0 / 2 - 0.06, 0.09, wz), SIMD3(-s0 / 2 - 0.06, 0.15, wz), 0.008, 0.008, 8, caps: true)
            steel.beam(SIMD3(-s0 / 2 - 0.06, 0.15, wz), SIMD3(-s0 / 2 - 0.06, 0.15, wz - 0.15), 0.012, 0.006, SIMD3(1, 0, 0))
            knob.frustum(SIMD3(-s0 / 2 - 0.06, 0.15, wz - 0.15), SIMD3(-s0 / 2 - 0.06, 0.23, wz - 0.15), 0.015, 0.015, 10, caps: true)
            return parts.done()
        }
    }

    // MARK: Statywy Gravity (u416)

    /// Statywy Gravity z dokumentów producenta (Adam Hall: karty, instrukcje, listy części) [m] — jak `GRAVITY` w CRM: podstawa
    /// WB 431 B (563 × 563 mm, z nóżkami 15 mm, blacha 6 mm z masy 13,8 kg, 3 gniazda M20, dwa uchwyty), sztyce TLS P 431
    /// (1430–2400 mm) i SP 2332 B (820–1400 mm); rura dolna 40 / 38 mm z proporcji zdjęć producenta (rura wysuwana 35 mm z karty).
    enum Gravity {
        static let plate = 0.563, plateT = 0.006, feetH = 0.009, corner = 0.012, footR = 0.018, footInset = 0.028
        static let slotW = 0.168, slotD = 0.048, slotEdge = 0.035
        static let sockets: [SIMD2<Double>] = [SIMD2(0, 0), SIMD2(-0.21, 0), SIMD2(-0.21, -0.2)]
        static let socketR = 0.022, threadR = 0.01
        struct Pole { let lowerR: Double, upperR: Double, min: Double, max: Double, reserve: Double }
        static let tls = Pole(lowerR: 0.02, upperR: 0.0175, min: 1.43, max: 2.4, reserve: 0.1)
        static let sp = Pole(lowerR: 0.019, upperR: 0.0175, min: 0.82, max: 1.4, reserve: 0.06)
        static let plateColor = "#2a2b2f", tube = "#18191c", plastic = "#101113", chrome = "#b9bcc2", feet = "#0e0e0f"
        /// Wierzch płyty podstawy nad podłogą.
        static let plateTop = feetH + plateT
        /// Zakres wysokości statywu (wierzch sztycy nad podłogą): SP 2332 B od dołu, TLS P 431 od góry.
        static let range = (plateTop + sp.min)...(plateTop + tls.max)
        /// Sztyca pod wysokość wierzchu: do 1,415 m SP 2332 B, wyżej TLS P 431 (jak `gravityPole` w CRM).
        static func isTLS(_ top: Double) -> Bool { isTLS(length: top - plateTop) }
        /// Sztyca pod długość nad gniazdem M20 (u438 — też w gnieździe subwoofera): do 1,40 m SP 2332 B, dłuższa — TLS P 431.
        static func isTLS(length: Double) -> Bool { length > sp.max + 1e-9 }
        static func top(_ top: Double) -> Double { Swift.min(4, Swift.max(plateTop + 0.1, top.isFinite ? top : 1.8)) }
        /// Długość sztycy nad gniazdem: od najkrótszej SP 2332 B do najdłuższej TLS P 431 (między 1,40 a 1,43 m — luka).
        static let poleRange = (min: sp.min, max: tls.max, gap: (sp.max, tls.min))
        /// Sztyce statywu do wyboru (u529, jak `STAND_POLES` w CRM): Athletic SAT-3 z magazynu (karta: M20, rura 35 mm, 760–1160 mm,
        /// zacisk śrubą; rura dolna 38 mm jak w SP 2332 B), Gravity SP 2332 B i TLS P 431.
        static let sat3 = Pole(lowerR: 0.019, upperR: 0.0175, min: 0.76, max: 1.16, reserve: 0.06)
        static let poleKinds = ["sat3", "sp", "tls"]
        static func standPole(_ kind: String) -> Pole { kind == "tls" ? tls : kind == "sp" ? sp : sat3 }
        static func poleLabel(_ kind: String) -> String {
            kind == "tls" ? "Gravity TLS P 431" : kind == "sp" ? "Gravity SP 2332 B" : "Athletic SAT-3"
        }
        /// Sztyca Gravity dobrana po wysokości wierzchu (starsze sceny bez `stand_pole`).
        static func autoPole(_ top: Double) -> String { isTLS(top) ? "tls" : "sp" }
    }

    /// Łuk narożnika płyty (środek, kąty od–do [rad], 4 odcinki — 5 punktów).
    private static func cornerArc(_ cx: Double, _ cy: Double, _ r: Double, _ a0: Double, _ a1: Double) -> [SIMD2<Double>] {
        (0...4).map { k -> SIMD2<Double> in
            let a = a0 + (a1 - a0) * Double(k) / 4
            return SIMD2(cx + cos(a) * r, cy + sin(a) * r)
        }
    }

    /// Statyw Gravity od podłogi do `top` (wierzch sztycy) w układzie elementu — jak `standMeshes` w CRM: podstawa WB 431 B, sztyca
    /// według wysokości; gniazda M20 po stronie −x, uchwyty na krawędziach ±y. Od u529 sztyca do wyboru (`pole`: `sat3`, `sp`, `tls`;
    /// `nil` — dobór Gravity po wysokości) i statyw bez płyty (`withPlate: false` — drugie urządzenie na płycie innego, sama sztyca).
    static func stand(top: Double, pole: String? = nil, withPlate: Bool = true) -> [StructureMesh] {
        typealias G = Gravity
        let T = G.top(top)
        let kind = pole.flatMap { G.poleKinds.contains($0) ? $0 : nil }
        let id = kind == nil && withPlate ? "stand:\(mm(T))" : "stand:\(mm(T)):\(kind ?? "auto"):\(withPlate ? 1 : 0)"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            let plate = parts.of(G.plateColor, "stand"), black = parts.of(G.plastic, "stand"), chrome = parts.of(G.chrome, "stand")
            let feet = parts.of(G.feet, "stand"), tube = parts.of(G.tube, "stand")
            let h = G.plate / 2, r = G.corner, sw = G.slotW / 2
            let inner = h - G.slotEdge - G.slotD, outer = h - G.slotEdge
            let z0 = G.feetH, z1 = G.plateTop
            let poleKind = kind ?? G.autoPole(T)
            guard withPlate else {
                gravityPole(black, chrome, tube, z1, T, kind: poleKind)
                return parts.done()
            }
            // Płyta: boki z zaokrąglonymi narożnikami, środek między uchwytami i mostki nad wycięciami.
            for side in [-1.0, 1.0] {
                var half: [SIMD2<Double>] = [SIMD2(side * sw, -h)]
                half += cornerArc(side * (h - r), -h + r, r, -Double.pi / 2, side < 0 ? -Double.pi : 0)
                half += cornerArc(side * (h - r), h - r, r, side < 0 ? Double.pi : 0, Double.pi / 2)
                half.append(SIMD2(side * sw, h))
                plate.prismZ(half, z0, z1)
            }
            plate.prismZ([SIMD2(-sw, -inner), SIMD2(sw, -inner), SIMD2(sw, inner), SIMD2(-sw, inner)], z0, z1)
            for side in [-1.0, 1.0] {
                let y0 = side * outer, y1 = side * h
                let lo = Swift.min(y0, y1), hi = Swift.max(y0, y1)
                plate.prismZ([SIMD2(-sw, lo), SIMD2(sw, lo), SIMD2(sw, hi), SIMD2(-sw, hi)], z0, z1)
                // Gumowa nakładka uchwytu na mostku.
                black.box(-sw - 0.006, sw + 0.006, lo - 0.002, hi + 0.002, z1, z1 + 0.004)
            }
            // Nóżki z filcem w narożnikach.
            let f = h - G.footInset
            for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                feet.frustum(SIMD3(sx * f, sy * f, 0), SIMD3(sx * f, sy * f, z0), G.footR, G.footR, 12, caps: true)
            }
            // Gniazda M20 (chromowane tuleje z otworem).
            for socket in G.sockets {
                chrome.frustum(SIMD3(socket.x, socket.y, z1), SIMD3(socket.x, socket.y, z1 + 0.003), G.socketR, G.socketR, 16, caps: false)
                chrome.annulus(SIMD3(socket.x, socket.y, z1 + 0.003), SIMD3(0, 0, 1), G.threadR, G.socketR, 16)
                black.disk(SIMD3(socket.x, socket.y, z1 + 0.0005), SIMD3(0, 0, 1), G.threadR, 16)
            }
            // Sztyca w środkowym gnieździe.
            gravityPole(black, chrome, tube, z1, T, kind: poleKind)
            return parts.done()
        }
    }

    /// Sztyca od gniazda M20 (`z1`) do wierzchu (`T`) — w statywie (u416) i w gnieździe subwoofera (u438), jak `gravityPoleParts`
    /// w CRM: TLS P 431 z tuleją stabilizującą albo SP 2332 B / Athletic SAT-3 (u529) z nakrętką M20, rury, zacisk z pokrętłem
    /// (SP — z zawleczką).
    private static func gravityPole(_ black: Piece, _ chrome: Piece, _ tube: Piece, _ z1: Double, _ T: Double, kind: String) {
        let tls = kind == "tls"
        let pole = Gravity.standPole(kind)
        let lowerTop = Swift.min(z1 + pole.min - pole.reserve, T - 0.03)
        if tls {
            // Tuleja stabilizująca z kołnierzem.
            black.frustum(SIMD3(0, 0, z1), SIMD3(0, 0, z1 + 0.004), 0.028, 0.028, 20, caps: true)
            black.frustum(SIMD3(0, 0, z1 + 0.004), SIMD3(0, 0, z1 + 0.06), 0.024, 0.024, 20, caps: true)
        } else {
            // Nakrętka gwintu M20 na płycie (w subwooferze — na wierzchu skrzyni).
            black.frustum(SIMD3(0, 0, z1), SIMD3(0, 0, z1 + 0.015), 0.022, 0.022, 6, caps: true)
        }
        tube.frustum(SIMD3(0, 0, z1), SIMD3(0, 0, lowerTop), pole.lowerR, pole.lowerR, 20, caps: false)
        // Rura wysuwana 35 mm z zaślepką (gwint M10 / gniazdo głośnika).
        tube.frustum(SIMD3(0, 0, lowerTop - 0.06), SIMD3(0, 0, T - 0.02), pole.upperR, pole.upperR, 20, caps: false)
        tube.frustum(SIMD3(0, 0, T - 0.02), SIMD3(0, 0, T), pole.upperR, pole.upperR - 0.003, 20, caps: true)
        // Zacisk z pokrętłem; TLS — dźwignia LockPin pod pokrętłem, SP — zawleczka.
        let collarR = pole.lowerR + 0.008
        black.frustum(SIMD3(0, 0, lowerTop - 0.07), SIMD3(0, 0, lowerTop), collarR, collarR, 20, caps: true)
        let knob = tls ? 0.022 : 0.016
        black.frustum(SIMD3(collarR - 0.002, 0, lowerTop - 0.035), SIMD3(collarR + 0.024, 0, lowerTop - 0.035), knob, knob, 20, caps: true)
        if tls {
            black.box(collarR - 0.004, collarR + 0.018, -0.012, 0.012, lowerTop - 0.115, lowerTop - 0.07)
        } else if kind == "sp" {
            chrome.frustum(SIMD3(0, -collarR - 0.02, lowerTop - 0.1), SIMD3(0, collarR + 0.02, lowerTop - 0.1), 0.003, 0.003, 8, caps: true)
        }
    }

    /// Sztyca w gnieździe na wierzchu subwoofera (u438, `params.pole` głośnika na podłodze): od wierzchu stosu `z1` do `top` [m od
    /// `item.z`], dobór sztycy po długości — jak `poleMeshes` w CRM i `pole_parts` w `structures.py`.
    static func pole(base z1: Double, top: Double) -> [StructureMesh] {
        let base = Swift.max(0, z1.isFinite ? z1 : 0)
        let T = Swift.max(base + 0.1, Swift.min(base + 4, top.isFinite ? top : base + 1))
        let id = "subpole:\(mm(base)):\(mm(T))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            gravityPole(parts.of(Gravity.plastic, "pole"), parts.of(Gravity.chrome, "pole"), parts.of(Gravity.tube, "pole"), base, T,
                        kind: Gravity.isTLS(length: T - base) ? "tls" : "sp")
            return parts.done()
        }
    }

    // MARK: Oświetlenie

    /// Urządzenie z wymiarów karty: stojące — podstawa na z = 0; wiszące — punkt montażu w z = 0, korpus pod nim; `aim` (u413) —
    /// pochylenie i obrót głowicy (brak — domyślne). `mount`: "hanging", "standing" albo "stand" (na statywie — jak stojące; u439:
    /// Portman P2 stojąca stoi na podstawie z przedłużką, na statywie — bez nich), "upright" — belka LED stojąca pionowo (u533,
    /// `FixtureAim.mount`; na statywie też pionowo). Portman P1 / P2 EVO — z rysunków producenta.
    static func fixture(type: String, look: String, mount: String, w: Double, d: Double, h: Double, aim: FixtureAim? = nil,
                        spec: FixtureSpec = FixtureSpec()) -> [StructureMesh] {
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let kind = FixtureAim.kind(type)
        if kind == "retro", let portman = spec.portman { return portmanMeshes(portman, mount: mount, aim: aim) }
        if kind == "retro", spec.matrix != nil { return matrixMeshes(mount: mount, aim: aim) }
        if kind == "moving_head", spec.beeEye != nil { return beeEyeMeshes(mount: mount, aim: aim) }
        if kind == "moving_head", spec.bsw != nil { return bswMeshes(mount: mount, aim: aim) }
        if kind == "moving_head", let head = spec.head { return headModelMeshes(head, mount: mount, aim: aim) }
        if kind == "gobo", spec.revue != nil { return revueMeshes(mount: mount, aim: aim) }
        let style = kind == "moving_head" ? (look == "cells" ? "cells" : "lens") : "cells"
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults(kind)).clamped(kind)
        // Głowa ruchoma wash (u455): liczba diod z nazwy karty („19x15” — 19 diod).
        let cells = kind == "moving_head" ? headLeds(style, spec) : spec.cells
        let layout = kind == "retro" ? spec.layout : nil
        // Belka LED pionowo (u533): stojąca na końcu albo na statywie Gravity (górnym wspornikiem przy sztycy za belką).
        let upright = kind == "bar" ? Bar.upright(mount) : nil
        let id = "fx:\(kind):\(style):\(hanging ? "h" : "s"):\(mm(W)):\(mm(D)):\(mm(Hh)):\(Int((a.tilt * 10).rounded())):\(Int((a.pan * 10).rounded()))"
            + ":\(cells.map(String.init) ?? ""):\(layout ?? "")" + (upright.map { ":u\($0)" } ?? "")
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            switch kind {
            case "par": par(parts, W, D, Hh, a, cells)
            case "retro": retro(parts, W, D, Hh, a, FixtureSpec(cells: cells, layout: layout))
            case "bar": bar(parts, W, D, Hh, a, cells, upright: upright)
            case "gobo": projector(parts, W, D, Hh, a)
            default: movingHead(parts, style, W, D, Hh, a, cells)
            }
            return parts.done(flip: hanging)
        }
    }

    /// Zaokrąglenie jak `Math.round` w CRM (połówki w górę).
    private static func roundHalfUp(_ v: Double) -> Int { Int((v + 0.5).rounded(.down)) }

    /// Punkty siatki heksagonalnej najbliżej środka (jak `hexPoints` w CRM): rzędy co √3/2, co drugi przesunięty o ½; `center` —
    /// ze środkiem, inaczej od pierwszego pierścienia; po odległości i kącie.
    static func hexPoints(_ n: Int, center: Bool = true) -> [SIMD2<Double>] {
        let reach = Int(Double(n).squareRoot().rounded(.up)) + 2
        var all: [(d: Int, a: Int, p: SIMD2<Double>)] = []
        for j in -reach...reach {
            for i in -reach...reach {
                let x = Double(i) + (abs(j) % 2 == 1 ? 0.5 : 0), y = Double(j) * 3.0.squareRoot() / 2
                let dist = (x * x + y * y).squareRoot()
                if !center && dist < 1e-9 { continue }
                var angle = atan2(y, x)
                if angle < -1e-9 { angle += .pi * 2 }
                all.append((d: roundHalfUp(dist * 1000), a: roundHalfUp(angle * 1000), p: SIMD2<Double>(x, y)))
            }
        }
        all.sort { $0.d != $1.d ? $0.d < $1.d : $0.a < $1.a }
        return all.prefix(n).map { $0.p }
    }

    /// Wymiary głowicy głowy ruchomej (wspólne dla siatki i świateł): głowica mieści się między ramionami i pod górą urządzenia
    /// przy 45° (najdalej sięga) — przy innym pochyleniu też.
    private static func movingHeadFrame(_ look: String, _ w: Double, _ d: Double, _ h: Double)
        -> (hb: Double, arm: Double, half: Double, rh: Double, lh: Double, zt: Double) {
        let hb = 0.3 * h
        let arm = 0.11 * w, half = 0.18 * d
        var rh = Swift.max(0.01, Swift.min(w / 2 - arm - 0.006, 0.475 * d))
        var lh = (look == "cells" ? 1.2 : 1.9) * rh
        let s2 = 0.5.squareRoot()
        func reach(_ r: Double, _ l: Double) -> Double { s2 * (l / 2 + r) }
        let room = (h - hb - 0.06) / 2
        let k = Swift.min(1, room / Swift.max(1e-6, reach(rh, lh)))
        rh *= k
        lh *= k
        return (hb, arm, half, rh, lh, h - reach(rh, lh))
    }

    /// Kierunek głowicy przed obrotem jarzma: pochylenie nad poziom w przód.
    private static func headAxis(_ tilt: Double) -> SIMD3<Double> { SIMD3(cos(tilt * .pi / 180), 0, sin(tilt * .pi / 180)) }

    /// Soczewki głowicy (środki i promień) w układzie głowicy przed obrotem jarzma; `leds` (u455) — diody wash w plastrze (19 — środek
    /// i dwa pierścienie), inaczej siedem soczewek.
    private static func headCells(_ look: String, _ rim: SIMD3<Double>, _ a: SIMD3<Double>, _ rh: Double,
                                  _ leds: Int? = nil) -> (centers: [SIMD3<Double>], radius: Double) {
        guard look == "cells" else { return ([rim], 0.72 * rh) }
        let u = SIMD3<Double>(0, 1, 0)
        let v = cross(a, u)
        if let leds {
            let pts = hexPoints(leds)
            let reach = pts.map { ($0.x * $0.x + $0.y * $0.y).squareRoot() }.max() ?? 0
            let pitch = 0.9 * rh / (reach + 0.41)
            return (pts.map { rim + u * ($0.x * pitch) + v * ($0.y * pitch) }, 0.41 * pitch)
        }
        var cells = [SIMD2<Double>(0, 0)]
        for i in 0..<6 { cells.append(SIMD2(cos(Double(i) * .pi / 3) * 0.58 * rh, sin(Double(i) * .pi / 3) * 0.58 * rh)) }
        return (cells.map { rim + u * $0.x + v * $0.y }, 0.24 * rh)
    }

    private static func movingHead(_ parts: Pieces, _ look: String, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim,
                                   _ leds: Int? = nil) {
        let body = parts.of(fxBody), yoke = parts.of(fxYoke), bezel = parts.of(fxBezel)
        let glass = parts.of(look == "cells" ? fxCells : fxLens), display = parts.of(fxDisplay)
        let f = movingHeadFrame(look, w, d, h)
        body.prismZ(chamfered(d / 2, 0.43 * w, 0.12 * Swift.min(d, 0.86 * w)), 0, f.hb)
        display.box(d / 2, d / 2 + 0.002, -0.15 * w, 0.15 * w, 0.35 * f.hb, 0.75 * f.hb)
        // Obrotnica, jarzmo i głowica — obracane razem o `pan` wokół pionu (podstawa zostaje).
        let turned = parts.mark()
        yoke.frustum(SIMD3(0, 0, f.hb), SIMD3(0, 0, f.hb + 0.025), 0.36 * Swift.min(w, d), 0.33 * Swift.min(w, d), 20, caps: true)
        yoke.box(-f.half, f.half, -w / 2, w / 2, f.hb + 0.025, f.hb + 0.055)
        for side in [-1.0, 1.0] {
            yoke.box(-f.half, f.half, side * (w / 2 - f.arm / 2) - f.arm / 2, side * (w / 2 - f.arm / 2) + f.arm / 2, f.hb + 0.055, f.zt + 0.3 * f.rh)
        }
        // Głowica: walec wzdłuż kierunku świecenia (pochylenie `tilt` nad poziom w przód).
        let a = headAxis(aim.tilt)
        let p = SIMD3<Double>(0, 0, f.zt)
        let back = p - a * (f.lh / 2), front = p + a * (f.lh / 2)
        body.frustum(back, front, 0.82 * f.rh, f.rh, 20, caps: true)
        let rim = front + a * 0.006
        bezel.frustum(front, rim, f.rh, 0.96 * f.rh, 20, caps: true)
        let cells = headCells(look, rim, a, f.rh, leds)
        let cap = look == "cells" ? (leds != nil ? 0.92 * cells.radius : 0.22 * f.rh) : 0.68 * f.rh
        for c in cells.centers { glass.frustum(c, c + a * 0.004, cells.radius, cap, look == "cells" ? 12 : 20, caps: true) }
        parts.rotateSince(turned, pivot: SIMD3(0, 0, 0), axis: SIMD3(0, 0, 1), angle: aim.pan * .pi / 180)
    }

    /// Wymiary PAR (wspólne dla siatki i świateł); `cells` (u414) — liczba diod z karty, brak albo 7 — jak dotąd, inaczej siatka
    /// heksagonalna (pełne pierścienie ze środkową, inaczej od pierwszego pierścienia) w obrysie przodu.
    private static func parFrame(_ w: Double, _ d: Double, _ h: Double, _ cells: Int? = nil)
        -> (hb: Double, cx: Double, cy: Double, r: Double, ring: Double, leds: [SIMD2<Double>], pivot: SIMD3<Double>) {
        let cx = d / 2, cy = w / 2 - 0.016
        let m = Swift.min(d, 2 * cy)
        var r = 0.13 * m
        var leds = [SIMD2<Double>(0, 0)]
        if cells == nil || cells == 7 {
            let ring = 0.3 * m
            for i in 0..<6 {
                let t = Double(i) * .pi / 3 + .pi / 6
                leds.append(SIMD2(cos(t) * ring, sin(t) * ring))
            }
        } else if let n = cells {
            let pts = hexPoints(n, center: [1, 7, 19, 37, 61].contains(n))
            let far = pts.map { ($0.x * $0.x + $0.y * $0.y).squareRoot() }.max() ?? 0
            let s = 0.43 * m / (Swift.max(0, far) + 0.42)
            r = 0.42 * s
            leds = pts.map { $0 * s }
        }
        let ring = leds.count > 1 ? (leds.map { ($0.x * $0.x + $0.y * $0.y).squareRoot() }.max() ?? 0) : 0
        return (0.18 * h, cx, cy, r, ring, leds, SIMD3(0, 0, 0.55 * h))
    }

    private static func par(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim, _ cells: Int? = nil) {
        let body = parts.of(fxBody), bezel = parts.of(fxBezel), glass = parts.of(fxCells), steel = parts.of(fxSteel)
        let f = parFrame(w, d, h, cells)
        // Korpus ze ściętymi narożnikami, przód (diody) u góry — pochylany na pałąku o `tilt` w przód (oś pokręteł).
        let tilted = parts.mark()
        let profile = chamfered(f.cx, f.cy, 0.12 * Swift.min(d, 2 * f.cy))
        body.prismZ(profile, f.hb, h - 0.004)
        bezel.prismZ(profile.map { $0 * 0.96 }, h - 0.004, h)
        for led in f.leds { glass.frustum(SIMD3(led.x, led.y, h), SIMD3(led.x, led.y, h + 0.004), f.r, 0.9 * f.r, 12, caps: true) }
        parts.rotateSince(tilted, pivot: f.pivot, axis: SIMD3(0, 1, 0), angle: aim.tilt * .pi / 180)
        for side in [-1.0, 1.0] {
            let y = side * (f.cy + 0.008)
            steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0, 0.62 * h)
            steel.frustum(SIMD3(0, side * (f.cy + 0.012), 0.55 * h), SIMD3(0, side * (f.cy + 0.026), 0.55 * h), 0.012, 0.012, 10, caps: true)
        }
        steel.box(-0.04, 0.04, -f.cy - 0.012, f.cy + 0.012, 0, 0.008)
    }

    // MARK: Projektor gobo (u424)

    /// Projektor gobo z wymiarów karty (jak `projectorFrame` w CRM): korpus, tuba obiektywu (30% długości), pałąk jak PAR;
    /// 0° — obiektywem poziomo w przód, dodatnie — w górę; oś pałąka na 0,55 wysokości.
    private static func projectorFrame(_ w: Double, _ d: Double, _ h: Double)
        -> (hb: Double, cy: Double, zc: Double, x1: Double, r: Double, pivot: SIMD3<Double>) {
        let hb = 0.18 * h, cy = w / 2 - 0.016
        return (hb, cy, (hb + h) / 2, d / 2 - 0.3 * d, 0.3 * Swift.min(2 * cy, h - hb), SIMD3(0, 0, 0.55 * h))
    }

    private static func projector(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim) {
        let body = parts.of(fxBody), bezel = parts.of(fxBezel), glass = parts.of(fxLens), steel = parts.of(fxSteel)
        let f = projectorFrame(w, d, h)
        let tilted = parts.mark()
        body.box(-d / 2, f.x1, -f.cy, f.cy, f.hb, h)
        body.frustum(SIMD3(f.x1, 0, f.zc), SIMD3(d / 2 - 0.006, 0, f.zc), f.r, 0.92 * f.r, 20, caps: true)
        bezel.frustum(SIMD3(d / 2 - 0.006, 0, f.zc), SIMD3(d / 2, 0, f.zc), 0.92 * f.r, 0.86 * f.r, 20, caps: true)
        glass.frustum(SIMD3(d / 2, 0, f.zc), SIMD3(d / 2 + 0.003, 0, f.zc), 0.78 * f.r, 0.74 * f.r, 20, caps: true)
        parts.rotateSince(tilted, pivot: f.pivot, axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
        for side in [-1.0, 1.0] {
            let y = side * (f.cy + 0.008)
            steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0, 0.62 * h)
            steel.frustum(SIMD3(0, side * (f.cy + 0.012), 0.55 * h), SIMD3(0, side * (f.cy + 0.026), 0.55 * h), 0.012, 0.012, 10, caps: true)
        }
        steel.box(-0.04, 0.04, -f.cy - 0.012, f.cy + 0.012, 0, 0.008)
    }

    // MARK: Lampa retro i belka LED (u414)

    /// Komórki lampy retro (jak `retroFrame` w CRM): w plastrze albo w jednym rzędzie wzdłuż dłuższego boku; bez układu — prawie
    /// kwadrat (do 1,6 : 1) w plastrze, wydłużona w rzędzie; bez liczby — w plastrze 7, w rzędzie tyle, ile mieści się kwadratów.
    private static func retroFrame(_ w: Double, _ h: Double, _ spec: FixtureSpec) -> (centers: [SIMD2<Double>], pod: Double) {
        let long = Swift.max(w, h), short = Swift.min(w, h)
        let layout = spec.layout ?? (long / short < 1.6 ? "hex" : "line")
        let n = Swift.min(64, Swift.max(1, spec.cells ?? (layout == "hex" ? 7 : Swift.max(1, roundHalfUp(long / short)))))
        let vertical = h >= w
        let pts: [SIMD2<Double>] = layout == "hex" ? hexPoints(n)
            : (0..<n).map { i -> SIMD2<Double> in
                let k = Double(i) - Double(n - 1) / 2
                return vertical ? SIMD2(0, k) : SIMD2(k, 0)
            }
        let ys = pts.map(\.x), zs = pts.map(\.y)
        let y0 = ys.min() ?? 0, y1 = ys.max() ?? 0, z0 = zs.min() ?? 0, z1 = zs.max() ?? 0
        let spacing = Swift.min(w / (y1 - y0 + 1), h / (z1 - z0 + 1))
        let midY = (y0 + y1) / 2, midZ = (z0 + z1) / 2
        return (pts.map { SIMD2(($0.x - midY) * spacing, h / 2 + ($0.y - midZ) * spacing) }, 0.49 * spacing)
    }

    /// Odbłyśnik i żarówka komórki (x — od tyłu do przodu).
    private static func retroCup(_ d: Double, _ pod: Double) -> (bottom: Double, base: Double, front: Double, mouth: Double, bulbX: Double, bulb: Double) {
        let bottom = -d / 2 + 0.25 * d
        let bulb = Swift.min(0.22 * pod, 0.3 * d)
        return (bottom, 0.3 * pod, d / 2 - 0.004, 0.86 * pod, bottom + bulb * 1.1, bulb)
    }

    /// Lampa retro: obudowy komórek, odbłyśniki, żarówki, pierścienie frontu; przód w stronę +x, pochylenie wokół środka lampy.
    private static func retro(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim, _ spec: FixtureSpec) {
        let pod = parts.of(retroPod), rim = parts.of(retroRim), reflector = parts.of(retroReflector), glass = parts.of(fxCells)
        let frame = retroFrame(w, h, spec)
        let cup = retroCup(d, frame.pod)
        let x = SIMD3<Double>(1, 0, 0)
        let tilted = parts.mark()
        for c in frame.centers {
            let y = c.x, z = c.y
            pod.frustum(SIMD3(-d / 2, y, z), SIMD3(cup.front, y, z), frame.pod, frame.pod, 24, caps: false)
            pod.disk(SIMD3(-d / 2, y, z), SIMD3(-1, 0, 0), frame.pod, 24)
            rim.annulus(SIMD3(cup.front, y, z), x, cup.mouth, frame.pod, 24)
            reflector.frustum(SIMD3(cup.bottom, y, z), SIMD3(cup.front, y, z), cup.base, cup.mouth, 24, caps: false)
            reflector.disk(SIMD3(cup.bottom, y, z), x, cup.base, 24)
            glass.sphere(SIMD3(cup.bulbX, y, z), x, cup.bulb, 6, 12)
        }
        parts.rotateSince(tilted, pivot: SIMD3(0, 0, h / 2), axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
    }

    /// Soczewki belki LED (u469, jak `BAR_LENS` w CRM): okrągłe, promień 40% odstępu diod (najwyżej 35% głębokości korpusu),
    /// w kołnierzu (promień soczewki × 1,18), soczewka 3 mm nad kołnierzem.
    static let barLens = (pitch: 0.4, depth: 0.35, collar: 1.18, rise: 0.003, sides: 20)

    /// Belka LED: diody wzdłuż szerokości, oś pochylenia na środku korpusu, odcinki świecenia (co ok. 0,35 m, najwyżej 4).
    private static func barFrame(_ w: Double, _ d: Double, _ h: Double, _ cells: Int?)
        -> (n: Int, pitch: Double, top: Double, lens: Double, centers: [Double], pivot: SIMD3<Double>, segments: Int) {
        let n = Swift.min(64, Swift.max(1, cells ?? Swift.max(1, roundHalfUp(w / 0.12))))
        let inner = Swift.max(0.02, w - 0.04)
        let pitch = inner / Double(n)
        let top = barLift + h
        return (n, pitch, top, Swift.min(barLens.pitch * pitch, barLens.depth * d), (0..<n).map { -inner / 2 + (Double($0) + 0.5) * pitch },
                SIMD3(0, 0, barLift + h / 2), Swift.min(4, Swift.max(1, roundHalfUp(w / 0.35))))
    }

    /// Belka LED pionowo (u533, jak `BAR_UPRIGHT`, `barUprightHeight`, `barStandOffset`, `barUprightBounds` w CRM): stojąca na końcu
    /// ("floor" — dolne pokrętło na podłodze) albo na statywie Gravity ("stand" — górny wspornik w uchwycie na sztycy za belką, oś
    /// sztycy `gap` za wspornikami, uchwyt `clamp` wysokości; wierzch belki i sztycy na wysokości elementu).
    enum Bar {
        /// Pokrętło blokady na końcu belki: od końca korpusu do końca pokrętła [m].
        static let knob = 0.022
        static let gap = 0.03, clamp = 0.03
        static func upright(_ mount: String) -> String? { mount == "upright" ? "floor" : mount == "stand" ? "stand" : nil }
        /// Wysokość belki pionowej — od pokrętła do pokrętła [m].
        static func uprightHeight(_ w: Double) -> Double { Swift.max(0.05, w) + 2 * knob }
        /// Oś sztycy statywu za belką pionową w układzie elementu: x od środka korpusu [m].
        static func standOffset(_ h: Double) -> Double { -(barLift + Swift.max(0.05, h) / 2) - gap }
        /// Obrys belki pionowej w rzucie: od tyłu wsporników do soczewek (x), stopka wspornika (y) [m].
        static func uprightBounds(_ d: Double, _ h: Double) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
            let D = Swift.max(0.05, d), H = Swift.max(0.05, h)
            let half = Swift.max(0.05, D / 2 + 0.02)
            return (-(barLift + H / 2), H / 2 + 2 * barLens.rise, -half, half)
        }
    }

    /// Belka LED: korpus na nóżkach, okrągłe soczewki diod w kołnierzach na wierzchu (u469), wsporniki na końcach z pokrętłem na osi;
    /// pochylenie — wierzch w przód (+x). Pionowo (u533, `upright`): ta sama belka obrócona — z leżącej z (od podłogi) → x (od środka
    /// korpusu), x → y, y → z; pochylenie obraca belkę wokół jej osi (dodatnie — soczewki w lewo); na statywie uchwyt górnego
    /// wspornika na sztycy za belką.
    private static func bar(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim, _ cells: Int?, upright: String? = nil) {
        let body = parts.of(fxBody), bezel = parts.of(fxBezel), glass = parts.of(fxCells), steel = parts.of(fxSteel)
        let f = barFrame(w, d, h, cells)
        let L = barLens
        let zp = f.pivot.z
        let lift = (upright == "stand" ? -1.0 : 1.0) * (w / 2 + Bar.knob)
        func at(_ p: SIMD3<Double>) -> SIMD3<Double> { upright != nil ? SIMD3(p.z - zp, p.x, p.y + lift) : p }
        func box(_ piece: Piece, _ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, _ z0: Double, _ z1: Double) {
            if upright != nil { piece.box(z0 - zp, z1 - zp, x0, x1, y0 + lift, y1 + lift) } else { piece.box(x0, x1, y0, y1, z0, z1) }
        }
        let tilted = parts.mark()
        box(body, -d / 2, d / 2, -w / 2, w / 2, barLift, f.top - 0.003)
        box(bezel, -d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f.top - 0.003, f.top)
        for y in f.centers {
            bezel.frustum(at(SIMD3(0, y, f.top)), at(SIMD3(0, y, f.top + L.rise)), L.collar * f.lens, (L.collar - 0.06) * f.lens, L.sides)
            glass.frustum(at(SIMD3(0, y, f.top + L.rise)), at(SIMD3(0, y, f.top + 2 * L.rise)), f.lens, 0.85 * f.lens, L.sides)
        }
        parts.rotateSince(tilted, pivot: at(f.pivot), axis: upright != nil ? SIMD3(0, 0, 1) : SIMD3(0, 1, 0), angle: aim.tilt * .pi / 180)
        for side in [-1.0, 1.0] {
            let y0 = side * (w / 2 + 0.001), y1 = side * (w / 2 + 0.007)
            box(steel, -0.02, 0.02, Swift.min(y0, y1), Swift.max(y0, y1), 0, zp + 0.015)
            let foot = Swift.max(0.05, d / 2 + 0.02)
            box(steel, -foot, foot, Swift.min(y0, y1), Swift.max(y0, y1), 0, 0.006)
            // Pokrętło blokady pochylenia na osi.
            steel.frustum(at(SIMD3(0, side * (w / 2 + 0.007), zp)), at(SIMD3(0, side * (w / 2 + Bar.knob), zp)), 0.014, 0.012, 12)
        }
        // Na statywie: uchwyt górnego wspornika obejmujący sztycę za belką (oś sztycy — `Bar.standOffset`).
        if upright == "stand" {
            steel.box(-zp - Bar.gap - 0.02, -zp, -0.015, 0.015, -Bar.knob + 0.004 - Bar.clamp / 2, -Bar.knob + 0.004 + Bar.clamp / 2)
        }
    }

    // MARK: Portman P1 EVO i P2 EVO (u439)

    /// Lampy Portman — bryły z rysunków wymiarowych z instrukcji producenta (jak sekcja „Portman” w `visualizationStructures.ts`
    /// i `structures.py`; P1 EVO: 1002 × 842 × 168 mm, P2 EVO: 1687 × 189 mm, podstawa 324 × 286 mm, przedłużka 181 mm), niezależnie
    /// od wymiarów karty: komórka sześciokątna (202 mm między wierzchołkami, okno plastra 166 mm cofnięte o 4 mm, soczewki plastra,
    /// pasek GLOW, radiator); P1 — dwie obręcze spięte 8 łącznikami, 7 komórek na 6 szprychach, skrzynka elektroniki, jarzmo z dwóch
    /// łuków z piastami, dźwigniami, poprzeczkami i stopką, oś obrotu 446,5 mm nad spodem jarzma, pochylenie obraca głowicę;
    /// P2 — kręgosłup 52 × 52 mm, 6 komórek w 3 ramionach, skrzynka elektroniki, 2 uchwyty, zawiasy z pokrętłami, stojąca na
    /// podstawie z przedłużką (wierzch 1894 mm), bez pochylenia.
    enum Portman {
        static let frame = "#1c1d20", pod = "#2a2b2e", bezel = "#141518", grid = "#0c0d0f", honey = "#d8cfbe", filament = "#6e5233"
        static let steel = "#8d939a", knob = "#0f1012", display = "#35506d"
        /// Komórka: promień obudowy, okno plastra, wnęka okna, bok siatki plastra, soczewka plastra, pasek GLOW.
        static let cellR = 0.101, window = 0.083, recess = 0.004, pitch = 0.0153, hole = 0.0115, glowLength = 0.108, glowWidth = 0.018

        /// P1 EVO: y — od osi lampy, z — od osi obrotu, x — od środka głębokości 168 mm.
        enum P1 {
            static let pivot = 0.4465
            static let ringR = 0.3835, ringTube = 0.0115, ringX = 0.072
            static let link = 0.009
            static let linkAngles: [Double] = [0, 60, 90, 120, 180, 240, 270, 300]
            static let yokeR = 0.4345, yokeTube = 0.012, yokeX = 0.0595
            static let hubR0 = 0.403, hubR1 = 0.446, hubHalf = 0.019, hubX = 0.0755
            static let bolt = 0.011, axle = 0.01
            static let collarR1 = 0.456, collarRadius = 0.012
            static let leverR1 = 0.491, leverEnd = 0.497, leverDrop = 0.08
            static let braceAngle = 42.4, braceTube = 0.0105
            static let footHalf = 0.04, footT = 0.006
            static let cellPitch = 0.235, cellX0 = 0.019, cellX1 = 0.066
            static let sinkX0 = -0.011, sinkX1 = 0.019, sinkLength = 0.131, sinkWidth = 0.059
            static let boxR = 0.157, boxX0 = -0.06, boxX1 = -0.013
            static let spokeR0 = 0.1, spokeHalf = 0.014, spokeX0 = -0.013, spokeX1 = 0.006
        }

        /// P2 EVO: z — wzdłuż kręgosłupa od dolnego końca, x — od środka głębokości 189 mm.
        enum P2 {
            static let length = 1.687, lift = 0.207
            static let spineHalf = 0.026, spineX0 = -0.0225, spineX1 = 0.0295
            static let first = 0.178, cellPitch = 0.2743, cellX0 = 0.0255, cellX1 = 0.0945
            static let sinkX0 = 0.0015, sinkX1 = 0.0255, sinkHalf = 0.045, sinkLength = 0.113
            static let boxHalf = 0.0925, boxLength = 0.305, boxX0 = -0.0875, boxX1 = -0.0185
            static let bracketAt = 0.453, bracketHalf = 0.026, bracketLength = 0.068, bracketX0 = -0.0945, bracketX1 = -0.0225
            static let bracketHole = 0.0065
            static let hingeR = 0.04, hingeX = -0.0025, hingeY0 = 0.026, hingeY1 = 0.034, hingeRod = 0.005, hingeReach = 0.095
            static let hingeBall = 0.011
            static let baseT = 0.007, socket = 0.016, socketTop = 0.049, tube = 0.026
        }

        /// Środki soczewek plastra względem środka komórki: kolumny co 1,5 boku siatki, co druga przesunięta o pół rzędu; soczewki
        /// co najmniej w połowie w oknie (resztę chowa ramka czoła) — 31 w komórce.
        static let honeyCenters: [SIMD2<Double>] = {
            let s = 3.0.squareRoot() / 2
            let limit = (Portman.window - Portman.hole / 2) * s
            var out: [SIMD2<Double>] = []
            for i in -6...6 {
                for j in -6...6 {
                    let y = 1.5 * Portman.pitch * Double(i)
                    let z = 3.0.squareRoot() * Portman.pitch * (Double(j) + Double(abs(i) % 2) / 2)
                    let inZ = abs(z) <= limit + 1e-9
                    let inA = abs(s * y + z / 2) <= limit + 1e-9
                    let inB = abs(s * y - z / 2) <= limit + 1e-9
                    if inZ && inA && inB { out.append(SIMD2(y, z)) }
                }
            }
            return out
        }()
    }

    /// Model B-EYE z karty (u470, jak `beeEyeModel` w CRM): K10 w modelu albo nazwie i A.leda, Claypaky albo B-EYE / Bee Eye(s)
    /// w marce, modelu albo nazwie (np. „A.LEDA Bee Eyes K10”) — "k10"; `nil` — inna głowa.
    static func beeEyeModel(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        return has(#"\ba[.\s-]?leda\b|clay\s*-?paky|\bb-?eye\b|\bbee\s*-?eyes?\b"#) && has(#"\bk\s?-?10\b"#) ? "k10" : nil
    }

    /// Claypaky A.leda B-EYE K10 (u470; od u499 wzorem głów ruchomych z opisu — `headModels["k10"]`, jak `BEE_EYE_K10` w CRM):
    /// wymiary z rysunku Claypaky (z głowicą w górę 479 mm, poziomo 423 mm, jarzmo 358 mm, oś pochylenia 299 mm), wygląd jak lampa
    /// z magazynu (głowica — zaokrąglony kwadrat z 19 komórkami sześciokątnymi, podstawa z pałąkami).
    enum BeeEye {
        static let height = 0.479, flat = 0.423, width = 0.358, pivot = 0.299
        static let base = (d: 0.25, w: 0.27)

        /// Wysokość K10 stojącej nad spodem (jak `beeEyeHeight` w CRM): 0° — 423 mm, 90° — 479 mm.
        static func top(tilt: Double) -> Double { SceneStructures.headModelHeight("k10", tilt) }
    }

    /// Bryła K10 (u470, jak `beeEyeMeshes` w CRM); `mount` — "hanging" (pod punktem montażu), "standing" albo "stand".
    static func beeEyeMeshes(mount: String, aim: FixtureAim?) -> [StructureMesh] { headModelMeshes("k10", mount: mount, aim: aim) }

    /// Światło K10 (przed obrotem wiszącej): środek czoła i 19 komórek, pochylone i obrócone z głowicą.
    private static func beeEyeBeam(_ aim: FixtureAim)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        headModelBeam("k10", aim)
    }

    // MARK: Głowy ruchome z opisu (u499)

    /// Głowa ruchoma z opisu (u499, jak `HeadModel` / `HEAD_MODELS` w CRM i `HEAD_MODELS` w `structures.py`): podstawa na stopkach
    /// z panelem, uchwytami i kratkami, obrotnica i jarzmo z pokrywami silników i kratkami, głowica z przekrojów (x, pół szerokości,
    /// pół wysokości, promień narożnika) z kratką wentylatora z tyłu, czoło: plaster soczewek ("round"), komórki sześciokątne
    /// ("hex") albo jedna soczewka ("lens"). Wymiary z instrukcji i kart, kształty ze zdjęć na kartach sprzętu.
    struct HeadModel {
        let base: (d: Double, w: Double, h: Double, cut: Double, feet: Double, foot: Double, loop: Bool, reach: Double, vents: Int)
        let pivot: Double
        let yoke: (turntable: Double, plate: (Double, Double, Double), depth: Double, inner: Double, arm: Double, cover: Double, vents: Int)
        let sections: [(Double, Double, Double, Double)]
        let vents: (Double, Double, Int)
        let face: (kind: String, count: Int, plate: Double, recess: Double, fill: Double, dome: Double)
        let beam: (Double, Double)
        /// Soczewki w koncentrycznych pierścieniach (liczba, promień) zamiast plastra, ich promień i ringi między pierścieniami.
        var rings: [(Int, Double)] = []
        var lensR: Double = 0
        var dividers: [Double] = []
    }

    static let headModels: [String: HeadModel] = {
        func circle(_ x: Double, _ r: Double) -> (Double, Double, Double, Double) { (x, r, r, r) }
        return [
            "k10": HeadModel(
                base: (0.25, 0.27, 0.115, 0.03, 0.01, 0.018, true, 0.03, 4), pivot: 0.299,
                yoke: (0.06, (0.115, 0.135, 0.165), 0.12, 0.143, 0.036, 0.05, 5),
                sections: [(-0.11, 0.095, 0.095, 0.03), (-0.095, 0.115, 0.115, 0.035), (-0.06, 0.124, 0.124, 0.04), (0.15, 0.124, 0.124, 0.04),
                           (0.172, 0.121, 0.121, 0.039), (0.18, 0.118, 0.118, 0.037)],
                vents: (0, 0, 0), face: ("hex", 19, 0.106, 0.008, 1 / 3.0.squareRoot(), 0.007), beam: (4, 60)),
            "wash1915": HeadModel(
                base: (0.22, 0.29, 0.105, 0.02, 0.012, 0.016, false, 0.012, 4), pivot: 0.29,
                yoke: (0.05, (0.105, 0.115, 0.135), 0.13, 0.123, 0.03, 0.042, 5),
                sections: [circle(-0.105, 0.07), circle(-0.095, 0.095), circle(-0.075, 0.11), circle(-0.04, 0.115), circle(0.07, 0.115),
                           circle(0.095, 0.115), circle(0.1, 0.112)],
                vents: (0, 0, 0), face: ("round", 19, 0.098, 0.006, 0.47, 0.009), beam: (10, 60),
                rings: [(1, 0), (6, 0.036), (12, 0.076)], lensR: 0.016, dividers: [0.018, 0.056, 0.094]),
            "imrelax300": HeadModel(
                base: (0.27, 0.31, 0.11, 0.055, 0.012, 0.02, false, 0.015, 3), pivot: 0.37,
                yoke: (0.07, (0.11, 0.113, 0.13), 0.15, 0.128, 0.04, 0.048, 6),
                sections: [(-0.17, 0.075, 0.07, 0.05), (-0.15, 0.1, 0.095, 0.05), (-0.1, 0.118, 0.112, 0.05), (0.05, 0.12, 0.115, 0.05),
                           (0.15, 0.105, 0.1, 0.05), (0.2, 0.09, 0.088, 0.045), (0.22, 0.088, 0.086, 0.045)],
                vents: (-0.09, 0.0, 5), face: ("lens", 1, 0.068, 0.028, 0.85, 0.006), beam: (7, 21)),
        ]
    }()

    /// Model z karty (u499, jak `headModel` w CRM): SHEHDS 19x15 — "wash1915", IMRELAX 300 W — "imrelax300"; `nil` — inna lampa.
    static func headModel(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = [entry.brand, entry.model, entry.name].compactMap { $0 }.joined(separator: " ")
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if has(#"\bshehds\b"#) && has(#"\b19\s*[x×]\s*15\b"#) { return "wash1915" }
        if has(#"\bimrelax\b"#) && has(#"\b300\s*w?\b"#) { return "imrelax300" }
        return nil
    }

    /// Wysokość lampy z opisu stojącej nad spodem przy pochyleniu `tilt` (jak `headModelHeight` w CRM).
    static func headModelHeight(_ key: String, _ tilt: Double) -> Double {
        guard let M = headModels[key] else { return 0 }
        let t = Swift.max(-90, Swift.min(90, tilt)) * .pi / 180
        let head = M.sections.map { $0.0 * sin(t) + $0.2 * cos(t) }.max() ?? 0
        return M.pivot + Swift.max(M.yoke.depth / 2, head)
    }

    /// Obrys lampy z opisu (jak `headModelSize` w CRM): szerokość przez jarzmo albo podstawę z uchwytami, głębokość, wysokość
    /// z głowicą w górę.
    static func headModelSize(_ key: String) -> SceneSize? {
        guard let M = headModels[key] else { return nil }
        let outer = M.yoke.inner + M.yoke.arm
        return SceneSize(w: 2 * Swift.max(outer, M.base.w / 2 + M.base.reach), d: Swift.max(M.base.d, M.yoke.depth), h: headModelHeight(key, 90))
    }

    private static func headLenses(_ M: HeadModel) -> (pts: [SIMD2<Double>], r: Double, pitch: Double) {
        let F = M.face
        if !M.rings.isEmpty && M.lensR > 0 {
            var pts: [SIMD2<Double>] = []
            for (n, R) in M.rings {
                for j in 0..<n {
                    let a = Double.pi / 2 + Double(j) * 2 * .pi / Double(n)
                    pts.append(R > 0 ? SIMD2(R * cos(a), R * sin(a)) : SIMD2(0, 0))
                }
            }
            return (pts, M.lensR, 0)
        }
        if F.count <= 1 { return ([SIMD2(0, 0)], F.plate * F.fill, 0) }
        let pts = hexPoints(F.count)
        let reach = pts.map { ($0.x * $0.x + $0.y * $0.y).squareRoot() }.max() ?? 0
        let pitch = F.plate / (reach + F.fill)
        return (pts.map { $0 * pitch }, F.fill * pitch, pitch)
    }

    private static func hexUp(_ x: Double, _ y: Double, _ z: Double, _ R: Double) -> [SIMD3<Double>] {
        (0..<6).map { k -> SIMD3<Double> in
            let a = (30 + 60 * Double(k)) * .pi / 180
            return SIMD3(x, y + R * cos(a), z + R * sin(a))
        }
    }

    private static func headRing(_ x: Double, _ hw: Double, _ hh: Double, _ r: Double, _ z: Double) -> (pts: [SIMD3<Double>], ns: [SIMD3<Double>]) {
        var pts: [SIMD3<Double>] = [], ns: [SIMD3<Double>] = []
        for (cy, cz, a0) in [(hw - r, hh - r, 0.0), (-(hw - r), hh - r, 90.0), (-(hw - r), -(hh - r), 180.0), (hw - r, -(hh - r), 270.0)] {
            for k in 0..<9 {
                let t = (a0 + Double(k) * 90 / 8) * .pi / 180
                pts.append(SIMD3(x, cy + r * cos(t), z + cz + r * sin(t)))
                ns.append(SIMD3(0, cos(t), sin(t)))
            }
        }
        return (pts, ns)
    }

    private static func armProfile(_ M: HeadModel) -> [SIMD2<Double>] {
        let r = M.yoke.depth / 2
        var pts = [SIMD2(-r, M.yoke.plate.2), SIMD2(r, M.yoke.plate.2)]
        for k in 0...12 {
            let a = Double(k) / 12 * .pi
            pts.append(SIMD2(r * cos(a), M.pivot + r * sin(a)))
        }
        return pts
    }

    /// Bryła lampy z opisu (u499, jak `headModelMeshes` w CRM); `mount` — "hanging" (pod punktem montażu), "standing" albo "stand".
    static func headModelMeshes(_ key: String, mount: String, aim: FixtureAim?) -> [StructureMesh] {
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults("moving_head")).clamped("moving_head")
        let id = "fx:head:\(key):\(hanging ? "h" : "s"):\(Int((a.tilt * 10).rounded())):\(Int((a.pan * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            if let M = headModels[key] { headModelBuild(parts, M, a) }
            return parts.done(flip: hanging)
        }
    }

    private static func headModelBuild(_ parts: Pieces, _ M: HeadModel, _ aim: FixtureAim) {
        let body = parts.of(fxBody), yokeP = parts.of(fxYoke), bezel = parts.of(fxBezel), glass = parts.of(fxCells)
        let display = parts.of(fxDisplay), steel = parts.of(fxSteel)
        let b = M.base
        for (x, y) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let c = SIMD2<Double>(x * (b.d / 2 - b.cut - 0.012), y * (b.w / 2 - b.cut - 0.012))
            bezel.frustum(SIMD3(c.x, c.y, 0), SIMD3(c.x, c.y, b.feet), b.foot, b.foot, 12)
        }
        body.prismZ(chamfered(b.d / 2, b.w / 2, b.cut), b.feet, b.h)
        yokeP.prismZ(chamfered(b.d / 2 - 0.005, b.w / 2 - 0.005, b.cut), b.h, b.h + 0.004)
        let fx = b.d / 2
        bezel.box(fx, fx + 0.002, -0.08, 0.065, b.feet + 0.2 * (b.h - b.feet), b.feet + 0.9 * (b.h - b.feet))
        let zMid = b.feet + 0.55 * (b.h - b.feet)
        display.box(fx + 0.002, fx + 0.0035, -0.065, -0.015, zMid - 0.022, zMid + 0.022)
        for (y, z) in [(0.03, zMid), (0.03, zMid + 0.016), (0.03, zMid - 0.016), (0.014, zMid), (0.046, zMid)] {
            steel.box(fx + 0.002, fx + 0.005, y - 0.005, y + 0.005, z - 0.005, z + 0.005)
        }
        for side in [-1.0, 1.0] {
            let ys = side * (b.w / 2)
            for i in 0..<b.vents {
                let z = b.feet + 0.25 * (b.h - b.feet) + Double(i) * 0.012
                bezel.box(-b.d / 2 + b.cut + 0.01, -0.03, Swift.min(ys, ys + side * 0.002), Swift.max(ys, ys + side * 0.002), z - 0.003, z + 0.003)
            }
            let zh = b.feet + 0.6 * (b.h - b.feet), yo = side * (b.w / 2 + b.reach)
            if b.loop {
                for x in [-0.075, 0.075] { bezel.beam(SIMD3(x, ys, zh), SIMD3(x, yo, zh), 0.008, 0.01, SIMD3(1, 0, 0)) }
                bezel.beam(SIMD3(-0.083, yo, zh), SIMD3(0.083, yo, zh), 0.008, 0.01, SIMD3(0, 1, 0))
            } else {
                bezel.box(-0.07, 0.03, Swift.min(ys, yo), Swift.max(ys, yo), zh - 0.012, zh + 0.012)
            }
        }
        let k = M.yoke, outer = k.inner + k.arm
        let turned = parts.mark()
        steel.frustum(SIMD3(0, 0, k.plate.0), SIMD3(0, 0, k.plate.1), k.turntable, k.turntable, 32)
        yokeP.box(-k.depth / 2, k.depth / 2, -outer, outer, k.plate.1, k.plate.2)
        let hubR = M.sections.map { $0.1 }.max() ?? 0
        for side in [-1.0, 1.0] {
            let a0 = side * k.inner, a1 = side * outer
            slabY(yokeP, armProfile(M), Swift.min(a0, a1), Swift.max(a0, a1))
            bezel.frustum(SIMD3(0, a1, M.pivot), SIMD3(0, a1 + side * 0.003, M.pivot), k.cover, 0.92 * k.cover, 32)
            steel.disk(SIMD3(0, a1 + side * 0.0035, M.pivot), SIMD3(0, side, 0), 0.012, 16)
            for i in 0..<k.vents {
                let z = k.plate.2 + 0.025 + Double(i) * 0.012
                if z > M.pivot - k.cover - 0.01 { break }
                bezel.box(-k.depth / 2 + 0.02, k.depth / 2 - 0.02, Swift.min(a1, a1 + side * 0.002), Swift.max(a1, a1 + side * 0.002), z - 0.003, z + 0.003)
            }
            yokeP.frustum(SIMD3(0, side * (hubR - 0.004), M.pivot), SIMD3(0, a0, M.pivot), 0.04, 0.04, 24)
        }
        let z = M.pivot
        let tilted = parts.mark()
        let S = M.sections
        let rings = S.map { headRing($0.0, $0.1, $0.2, $0.3, z) }
        for i in 0..<(rings.count - 1) {
            let a = rings[i], c = rings[i + 1]
            for j in 0..<a.pts.count {
                let j1 = (j + 1) % a.pts.count
                body.tri(a.pts[j], a.pts[j1], c.pts[j1], a.ns[j], a.ns[j1], c.ns[j1])
                body.tri(a.pts[j], c.pts[j1], c.pts[j], a.ns[j], c.ns[j1], c.ns[j])
            }
        }
        let first = S[0]
        body.flat(rings[0].pts, SIMD3(-1, 0, 0))
        let fan = 0.75 * Swift.min(first.1, first.2)
        bezel.disk(SIMD3(first.0 - 0.001, 0, z), SIMD3(-1, 0, 0), fan, 32)
        for f in [0.35, 0.65] { yokeP.annulus(SIMD3(first.0 - 0.0015, 0, z), SIMD3(-1, 0, 0), f * fan, f * fan + 0.004, 32) }
        let (vx0, vx1, vn) = M.vents
        for i in 0..<vn {
            let dz = (Double(i) - Double(vn - 1) / 2) * 0.014
            for side in [-1.0, 1.0] {
                let y = side * hubR
                bezel.box(vx0, vx1, Swift.min(y - side * 0.001, y + side * 0.002), Swift.max(y - side * 0.001, y + side * 0.002), z + dz - 0.0035, z + dz + 0.0035)
            }
        }
        let F = M.face
        let front = rings[rings.count - 1]
        let xf = S[S.count - 1].0, rim = F.plate + 0.004
        func at(_ p: SIMD3<Double>) -> SIMD3<Double> {
            let a = atan2(p.z - z, p.y)
            return SIMD3(xf, rim * cos(a), z + rim * sin(a))
        }
        for j in 0..<front.pts.count {
            let j1 = (j + 1) % front.pts.count
            bezel.flat([front.pts[j], front.pts[j1], at(front.pts[j1]), at(front.pts[j])], SIMD3(1, 0, 0))
        }
        let xp = xf - F.recess
        bezel.frustum(SIMD3(xp, 0, z), SIMD3(xf, 0, z), rim, rim, 48, caps: false)
        bezel.disk(SIMD3(xp, 0, z), SIMD3(1, 0, 0), rim, 48)
        let lens = headLenses(M)
        if F.kind == "hex" {
            let R = lens.pitch / 3.0.squareRoot(), cell = 0.006
            for p in lens.pts {
                let outerHex = hexUp(xp + cell, p.x, z + p.y, 0.97 * R), innerHex = hexUp(xp + cell, p.x, z + p.y, 0.8 * R)
                let base0 = hexUp(xp, p.x, z + p.y, 0.8 * R)
                for q in 0..<6 {
                    let q1 = (q + 1) % 6
                    yokeP.flat([innerHex[q], outerHex[q], outerHex[q1], innerHex[q1]], SIMD3(1, 0, 0))
                    let t = (60 + 60 * Double(q)) * .pi / 180
                    steel.flat([base0[q], base0[q1], innerHex[q1], innerHex[q]], SIMD3(0, -cos(t), -sin(t)))
                }
                glass.frustum(SIMD3(xp + 0.001, p.x, z + p.y), SIMD3(xp + 0.001 + F.dome, p.x, z + p.y), 0.62 * R, 0.35 * R, 16)
            }
        } else {
            // Ringi między pierścieniami soczewek: wystające o 4 mm, 2,5 mm szerokości.
            for R in M.dividers {
                let r0 = R - 0.00125, r1 = R + 0.00125, t = 0.004
                yokeP.frustum(SIMD3(xp, 0, z), SIMD3(xp + t, 0, z), r1, r1, 64, caps: false)
                yokeP.frustum(SIMD3(xp + t, 0, z), SIMD3(xp, 0, z), r0, r0, 64, caps: false)
                yokeP.annulus(SIMD3(xp + t, 0, z), SIMD3(1, 0, 0), r0, r1, 64)
            }
            for p in lens.pts {
                yokeP.annulus(SIMD3(xp + 0.0005, p.x, z + p.y), SIMD3(1, 0, 0), lens.r, Swift.min(lens.r * 1.12, lens.r + 0.006), 24)
                glass.frustum(SIMD3(xp, p.x, z + p.y), SIMD3(xp + F.dome, p.x, z + p.y), lens.r, 0.55 * lens.r, F.kind == "lens" ? 40 : 18)
            }
        }
        parts.rotateSince(tilted, pivot: SIMD3(0, 0, z), axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
        parts.rotateSince(turned, pivot: SIMD3(0, 0, 0), axis: SIMD3(0, 0, 1), angle: aim.pan * .pi / 180)
    }

    /// Światło lampy z opisu (przed obrotem wiszącej): środek czoła i soczewki, pochylone i obrócone z głowicą.
    private static func headModelBeam(_ key: String, _ aim: FixtureAim)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        let M = headModels[key] ?? headModels["k10"]!
        let t = -aim.tilt * .pi / 180, pan = aim.pan * .pi / 180
        let pv = SIMD3<Double>(0, 0, M.pivot), o = SIMD3<Double>(0, 0, 0)
        let y = SIMD3<Double>(0, 1, 0), zA = SIMD3<Double>(0, 0, 1)
        let face = M.sections[M.sections.count - 1].0 - M.face.recess + M.face.dome
        func place(_ p: SIMD3<Double>) -> SIMD3<Double> { rotated(rotated(p, pivot: pv, axis: y, angle: t), pivot: o, axis: zA, angle: pan) }
        let lens = headLenses(M)
        let dir = rotated(rotated(SIMD3(1, 0, 0), pivot: o, axis: y, angle: t), pivot: o, axis: zA, angle: pan)
        return ([place(SIMD3(face, 0, M.pivot))], dir, lens.pts.map { place(SIMD3(face, $0.x, M.pivot + $0.y)) }, lens.r, M.face.plate)
    }

    /// Model Stairville z karty (u498, jak `bswModel` w CRM): BSW-350 (BSW 350, BSW350) w marce, modelu albo nazwie — "bsw350";
    /// `nil` — inna głowa.
    static func bswModel(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)"
        return text.range(of: #"\bbsw\s*-?\s*350\b"#, options: [.regularExpression, .caseInsensitive]) != nil ? "bsw350" : nil
    }

    /// Stairville BSW-350 LED (u498, jak sekcja „Stairville BSW-350 LED” w `visualizationStructures.ts` i `BSW_350` w
    /// `structures.py`) — z rysunku wymiarowego w instrukcji Thomann: wysokość z głowicą w górę 698 mm, poziomo 547 mm, szerokość
    /// 420 / 422 mm, podstawa 265 × 122 mm, ramiona do 488 mm, głowica 500 mm (271 mm przed osią pochylenia — soczewka Ø 150 mm,
    /// 229 mm za nią — wentylator), 239 mm grubości, ok. 300 mm szerokości przy osi i 190 mm przy czole; oś pochylenia 427,5 mm.
    enum Bsw350 {
        static let height = 0.698, flat = 0.547, width = 0.422, pivot = 0.4275
        static let base = (d: 0.265, w: 0.395, h: 0.122, cut: 0.03, feet: 0.008, foot: 0.02, handle: 0.0135)
        static let head = (front: 0.271, back: 0.229, hh: 0.1195, lens: 0.075, fan: 0.055)
        /// Przekroje głowicy wzdłuż osi świecenia: (x, pół szerokości y, pół grubości z, promień narożnika).
        static let sections: [(Double, Double, Double, Double)] = [
            (-0.229, 0.1, 0.085, 0.05), (-0.19, 0.13, 0.105, 0.06), (-0.08, 0.15, 0.118, 0.07), (0.06, 0.15, 0.1195, 0.07),
            (0.2, 0.12, 0.1195, 0.06), (0.25, 0.1, 0.1195, 0.05), (0.271, 0.095, 0.1195, 0.05),
        ]
        static let yoke = (turntable: 0.11, plate: (0.122, 0.135, 0.165), depth: 0.121, arm: 0.05, half: 0.21)

        /// Wysokość BSW-350 stojącej nad spodem (jak `bswHeight` w CRM): 0° — 547 mm, 90° — 698 mm.
        static func top(tilt: Double) -> Double {
            let t = Swift.max(-90, Swift.min(90, tilt)) * .pi / 180
            let top = pivot + Swift.max(head.front * sin(t), -head.back * sin(t)) + head.hh * cos(t)
            return Swift.max(pivot + yoke.depth / 2, top)
        }

        /// Przekrój głowicy (zaokrąglony prostokąt w płaszczyźnie y–z na wysokości osi `z`): punkty i normalne.
        static func ring(_ x: Double, _ hw: Double, _ hh: Double, _ r: Double, _ z: Double) -> (pts: [SIMD3<Double>], ns: [SIMD3<Double>]) {
            var pts: [SIMD3<Double>] = [], ns: [SIMD3<Double>] = []
            for (cy, cz, a0) in [(hw - r, hh - r, 0.0), (-(hw - r), hh - r, 90.0), (-(hw - r), -(hh - r), 180.0), (hw - r, -(hh - r), 270.0)] {
                for k in 0...4 {
                    let t = (a0 + Double(k) * 90 / 4) * .pi / 180
                    pts.append(SIMD3(x, cy + r * cos(t), z + cz + r * sin(t)))
                    ns.append(SIMD3(0, cos(t), sin(t)))
                }
            }
            return (pts, ns)
        }
    }

    /// Bryła BSW-350 (u498, jak `bswMeshes` w CRM); `mount` — "hanging" (pod punktem montażu), "standing" albo "stand".
    static func bswMeshes(mount: String, aim: FixtureAim?) -> [StructureMesh] {
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults("moving_head")).clamped("moving_head")
        let id = "fx:bsw:350:\(hanging ? "h" : "s"):\(Int((a.tilt * 10).rounded())):\(Int((a.pan * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            bswBuild(parts, a)
            return parts.done(flip: hanging)
        }
    }

    private static func bswBuild(_ parts: Pieces, _ aim: FixtureAim) {
        let B = Bsw350.self
        let body = parts.of(fxBody), yokeP = parts.of(fxYoke), bezel = parts.of(fxBezel), glass = parts.of(fxLens)
        let display = parts.of(fxDisplay)
        let b = B.base
        // Podstawa na stopkach, wyświetlacz i przyciski z przodu, uchwyty po bokach (z nimi 422 mm).
        for (x, y) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let c = SIMD2<Double>(x * (b.d / 2 - 0.035), y * (b.w / 2 - 0.04))
            bezel.frustum(SIMD3(c.x, c.y, 0), SIMD3(c.x, c.y, b.feet), b.foot, b.foot, 12)
        }
        body.prismZ(chamfered(b.d / 2, b.w / 2, b.cut), b.feet, b.h)
        display.box(b.d / 2, b.d / 2 + 0.002, -0.06, -0.01, 0.045, 0.095)
        for (y, z) in [(0.01, 0.08), (0.03, 0.08), (0.01, 0.06), (0.03, 0.06)] {
            bezel.box(b.d / 2, b.d / 2 + 0.003, y - 0.006, y + 0.006, z - 0.006, z + 0.006)
        }
        for side in [-1.0, 1.0] {
            let y0 = side * (b.w / 2), y1 = side * (b.w / 2 + b.handle)
            body.box(-0.09, 0.09, Swift.min(y0, y1), Swift.max(y0, y1), 0.04, 0.09)
        }
        // Obrotnica, poprzeczka jarzma i dwa ramiona zaokrąglone wokół osi pochylenia — obracane o `pan` razem z głowicą.
        let k = B.yoke, pivot = B.pivot, h = B.head
        let turned = parts.mark()
        yokeP.frustum(SIMD3(0, 0, k.plate.0), SIMD3(0, 0, k.plate.1), k.turntable, 0.95 * k.turntable, 32)
        yokeP.box(-k.depth / 2, k.depth / 2, -k.half, k.half, k.plate.1, k.plate.2)
        let inner = k.half - k.arm
        for side in [-1.0, 1.0] {
            let a0 = side * inner, a1 = side * k.half
            yokeP.box(-k.depth / 2, k.depth / 2, Swift.min(a0, a1), Swift.max(a0, a1), k.plate.2, pivot)
            yokeP.frustum(SIMD3(0, a0, pivot), SIMD3(0, a1, pivot), k.depth / 2, k.depth / 2, 32)
            // Okno pokrywy silnika na ramieniu i piasta głowicy na osi pochylenia.
            bezel.box(-0.025, 0.025, Swift.min(a1, a1 + side * 0.003), Swift.max(a1, a1 + side * 0.003), k.plate.2 + 0.06, pivot - 0.08)
            yokeP.frustum(SIMD3(0, side * (B.sections[3].1 - 0.004), pivot), SIMD3(0, a0, pivot), 0.04, 0.04, 24)
        }
        // Głowica wzdłuż +x (przed pochyleniem): bryła z przekrojów, z tyłu kratka wentylatora, z przodu pierścień i soczewka.
        let z = pivot
        let tilted = parts.mark()
        let rings = B.sections.map { Bsw350.ring($0.0, $0.1, $0.2, $0.3, z) }
        for i in 0..<(rings.count - 1) {
            let a = rings[i], c = rings[i + 1], n = a.pts.count
            for j in 0..<n {
                let j1 = (j + 1) % n
                body.tri(a.pts[j], a.pts[j1], c.pts[j1], a.ns[j], a.ns[j1], c.ns[j1])
                body.tri(a.pts[j], c.pts[j1], c.pts[j], a.ns[j], c.ns[j1], c.ns[j])
            }
        }
        body.flat(rings[0].pts, SIMD3(-1, 0, 0))
        body.flat(rings[rings.count - 1].pts, SIMD3(1, 0, 0))
        bezel.disk(SIMD3(-h.back - 0.002, 0, z), SIMD3(-1, 0, 0), h.fan, 24)
        bezel.annulus(SIMD3(h.front + 0.001, 0, z), SIMD3(1, 0, 0), h.lens, h.lens + 0.012, 32)
        glass.frustum(SIMD3(h.front, 0, z), SIMD3(h.front + 0.004, 0, z), h.lens, 0.96 * h.lens, 32)
        parts.rotateSince(tilted, pivot: SIMD3(0, 0, z), axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
        parts.rotateSince(turned, pivot: SIMD3(0, 0, 0), axis: SIMD3(0, 0, 1), angle: aim.pan * .pi / 180)
    }

    /// Światło BSW-350 (przed obrotem wiszącej): środek soczewki w czole, pochylony i obrócony z głowicą.
    private static func bswBeam(_ aim: FixtureAim)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        let B = Bsw350.self
        let t = -aim.tilt * .pi / 180, pan = aim.pan * .pi / 180
        let pv = SIMD3<Double>(0, 0, B.pivot), o = SIMD3<Double>(0, 0, 0)
        let y = SIMD3<Double>(0, 1, 0), z = SIMD3<Double>(0, 0, 1)
        let origin = rotated(rotated(SIMD3(B.head.front + 0.004, 0, B.pivot), pivot: pv, axis: y, angle: t), pivot: o, axis: z, angle: pan)
        let dir = rotated(rotated(SIMD3(1, 0, 0), pivot: o, axis: y, angle: t), pivot: o, axis: z, angle: pan)
        return ([origin], dir, [origin], B.head.lens, B.head.lens)
    }

    /// Model Stairville z karty (u531, jak `revueModel` w CRM): RevueLED 150 (Revue LED 150) i „Profile” / „Profil” w marce,
    /// modelu albo nazwie — "revue150"; `nil` — inna lampa.
    static func revueModel(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        return has(#"\brevue\s*-?\s*led\s*-?\s*150\b"#) && has(#"\bprofil"#) ? "revue150" : nil
    }

    /// Stairville RevueLED 150 Profile (u531, jak sekcja „Stairville RevueLED 150 Profile” w `visualizationStructures.ts`
    /// i `REVUE_150` w `structures.py`) — z instrukcji Thomann (W × H × D 360 × 465 × 643 mm) i zdjęć produktu (widok z boku
    /// z obrotu 360°, skala z długości 643 mm): bryła obrotowa wzdłuż osi świecenia (tylna obudowa Ø 196 mm z wentylatorem,
    /// wyświetlaczem i uchwytami, szyjka, korpus Ø 203–208 mm z dźwigniami noży, tubus Ø 167 mm z pokrętłami ostrości, przód
    /// Ø 205 mm), kwadratowa ramka filtra 205 × 205 mm z otworem na soczewkę Ø 132 mm, pałąk 246 mm z piastami i pokrętłami
    /// blokady; oś pochylenia 266 mm przed tyłem i 361 mm nad poprzeczką. Stojąca — poprzeczka na z = 0.
    enum Revue150 {
        static let width = 0.36, height = 0.465, depth = 0.643
        static let pivot = 0.3612, rear = 0.2662, front = 0.3768, body = 0.1017
        /// Obrys bryły obrotowej od tyłu do ramki filtra: (x od osi pochylenia, promień) [m].
        static let profile: [(Double, Double)] = [
            (-0.2662, 0.0892), (-0.2621, 0.0963), (-0.2579, 0.098), (-0.1641, 0.098), (-0.1616, 0.0954), (-0.1574, 0.0879),
            (-0.1532, 0.077), (-0.149, 0.0548), (-0.1465, 0.0255), (-0.1306, 0.0255), (-0.1281, 0.0607), (-0.1239, 0.0783),
            (-0.1197, 0.0829), (-0.1155, 0.0883), (-0.1114, 0.0929), (-0.1072, 0.0984), (-0.103, 0.1009), (-0.0988, 0.1017),
            (0.0477, 0.1017), (0.0561, 0.1038), (0.1147, 0.1038), (0.1189, 0.0988), (0.1482, 0.0835), (0.247, 0.0835),
            (0.2487, 0.077), (0.2528, 0.0754), (0.257, 0.0758), (0.3115, 0.1009), (0.3173, 0.1026), (0.3508, 0.1026),
        ]
        static let lens = 0.066, frame = 0.1026, fan = 0.035
        static let yoke = (half: 0.123, bar: 0.0067, arm: 0.02, hub: 0.0435, knob: 0.157)
        static let loops = (x0: -0.2428, x1: -0.2185, r: 0.1381, half: 0.05, bar: 0.012)
        static let shutters = (x: 0.0519, t: 0.004, tip: 0.18, half: 0.015)
        static let focus = (x: 0.1691, r: 0.0085, from: 0.0795, top: 0.1034)

        /// Punkty skrajne głowicy w płaszczyźnie x–z (od osi pochylenia, przed pochyleniem) — jak `revueReach` w CRM.
        static func reach() -> [(Double, Double)] {
            var pts: [(Double, Double)] = []
            func pair(_ x: Double, _ z: Double) { pts += [(x, z), (x, -z)] }
            for (x, r) in profile { pair(x, r) }
            pair(profile[profile.count - 1].0, frame)
            pair(front, frame)
            pair(loops.x0, loops.r)
            pair(loops.x1, loops.r)
            pair(shutters.x - shutters.t / 2, shutters.tip)
            pair(shutters.x + shutters.t / 2, shutters.tip)
            pair(focus.x - focus.r, focus.top)
            pair(focus.x + focus.r, focus.top)
            pair(-rear - 0.002, fan)
            return pts
        }

        /// Wysokość stojącej na pałąku (jak `revueHeight` w CRM): 0° — 541 mm, 90° — 738 mm.
        static func top(tilt: Double) -> Double {
            let t = Swift.max(-90, Swift.min(90, tilt)) * .pi / 180
            let head = reach().map { $0.0 * sin(t) + $0.1 * cos(t) }.max() ?? 0
            return pivot + Swift.max(yoke.hub, head)
        }
    }

    /// Bryła RevueLED 150 Profile (u531, jak `revueMeshes` w CRM); `mount` — "hanging" (pod punktem montażu), "standing" albo "stand".
    static func revueMeshes(mount: String, aim: FixtureAim?) -> [StructureMesh] {
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults("gobo")).clamped("gobo")
        let id = "fx:revue:150:\(hanging ? "h" : "s"):\(Int((a.tilt * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            revueBuild(parts, a)
            return parts.done(flip: hanging)
        }
    }

    private static func revueBuild(_ parts: Pieces, _ aim: FixtureAim) {
        let R = Revue150.self
        let body = parts.of(fxBody), yokeP = parts.of(fxYoke), bezel = parts.of(fxBezel), glass = parts.of(fxLens)
        let display = parts.of(fxDisplay)
        let k = R.yoke, z = R.pivot
        // Pałąk: poprzeczka na z = 0, ramiona zaokrąglone przy osi, piasty przy korpusie i pokrętła blokady na zewnątrz ramion.
        yokeP.box(-k.arm, k.arm, -k.half, k.half, 0, k.bar)
        let inner = k.half - k.bar
        for side in [-1.0, 1.0] {
            let a0 = side * inner, a1 = side * k.half
            yokeP.box(-k.arm, k.arm, Swift.min(a0, a1), Swift.max(a0, a1), k.bar, z)
            yokeP.frustum(SIMD3(0, a0, z), SIMD3(0, a1, z), k.arm, k.arm, 24)
            yokeP.frustum(SIMD3(0, side * (R.body - 0.004), z), SIMD3(0, a0, z), k.hub, k.hub, 32)
            let stem = side * (k.half + 0.014)
            bezel.frustum(SIMD3(0, a1, z), SIMD3(0, stem, z), 0.007, 0.007, 12)
            bezel.box(-0.012, 0.012, Swift.min(stem, side * k.knob), Swift.max(stem, side * k.knob), z - 0.032, z + 0.032)
        }
        // Głowica wzdłuż +x (przed pochyleniem): bryła obrotowa z obrysu, z tyłu wentylator, wyświetlacz (nad wentylatorem
        // w wiszącej, jak na zdjęciach) i uchwyty.
        let tilted = parts.mark()
        let P = R.profile
        for i in 0..<(P.count - 1) {
            body.frustum(SIMD3(P[i].0, 0, z), SIMD3(P[i + 1].0, 0, z), P[i].1, P[i + 1].1, 32, caps: false)
        }
        body.disk(SIMD3(P[0].0, 0, z), SIMD3(-1, 0, 0), P[0].1, 32)
        bezel.disk(SIMD3(-R.rear - 0.002, 0, z), SIMD3(-1, 0, 0), R.fan, 24)
        display.box(-R.rear - 0.002, -R.rear, -0.025, 0.025, z - 0.065, z - 0.045)
        let L = R.loops
        for s in [-1.0, 1.0] {
            let r0 = z + s * 0.09, r1 = z + s * L.r
            for y in [-L.half, L.half - L.bar] { body.box(L.x0, L.x1, y, y + L.bar, Swift.min(r0, r1), Swift.max(r0, r1)) }
            let b0 = z + s * (L.r - L.bar), b1 = z + s * L.r
            body.box(L.x0, L.x1, -L.half, L.half, Swift.min(b0, b1), Swift.max(b0, b1))
        }
        // Dźwignie noży w płaszczyźnie noży (góra, dół, boki) i pokrętła ostrości na tubusie.
        let S = R.shutters
        let x0 = S.x - S.t / 2, x1 = S.x + S.t / 2
        for s in [-1.0, 1.0] {
            let r0 = s * (R.body - 0.007), r1 = s * S.tip
            bezel.box(x0, x1, -S.half, S.half, z + Swift.min(r0, r1), z + Swift.max(r0, r1))
            bezel.box(x0, x1, Swift.min(r0, r1), Swift.max(r0, r1), z - S.half, z + S.half)
        }
        let F = R.focus
        for s in [-1.0, 1.0] { bezel.frustum(SIMD3(F.x, 0, z + s * F.from), SIMD3(F.x, 0, z + s * F.top), F.r, F.r, 12) }
        // Ramka filtra: kwadrat z okrągłym otworem (32 czworokąty między okręgiem soczewki a kwadratem), za otworem soczewka.
        let f0 = P[P.count - 1].0, f1 = R.front
        let ring = (0...32).map { i -> (c: SIMD2<Double>, q: SIMD2<Double>) in
            let t = Double(i % 32) / 32 * .pi * 2
            let c = cos(t), sn = sin(t)
            let q = R.frame / Swift.max(abs(c), abs(sn))
            return (SIMD2(c * R.lens, sn * R.lens), SIMD2(c * q, sn * q))
        }
        for i in 0..<32 {
            let a = ring[i], b = ring[i + 1]
            for (x, n) in [(f1, 1.0), (f0, -1.0)] {
                bezel.flat([SIMD3(x, a.c.x, z + a.c.y), SIMD3(x, a.q.x, z + a.q.y), SIMD3(x, b.q.x, z + b.q.y), SIMD3(x, b.c.x, z + b.c.y)],
                           SIMD3(n, 0, 0))
            }
            // Ścianka otworu — normalne do osi.
            let wall = unit(SIMD3(0, -(a.c.x + b.c.x), -(a.c.y + b.c.y)))
            bezel.flat([SIMD3(f0, a.c.x, z + a.c.y), SIMD3(f1, a.c.x, z + a.c.y), SIMD3(f1, b.c.x, z + b.c.y), SIMD3(f0, b.c.x, z + b.c.y)],
                       wall)
        }
        let h = R.frame
        bezel.flat([SIMD3(f0, -h, z + h), SIMD3(f1, -h, z + h), SIMD3(f1, h, z + h), SIMD3(f0, h, z + h)], SIMD3(0, 0, 1))
        bezel.flat([SIMD3(f0, -h, z - h), SIMD3(f1, -h, z - h), SIMD3(f1, h, z - h), SIMD3(f0, h, z - h)], SIMD3(0, 0, -1))
        bezel.flat([SIMD3(f0, h, z - h), SIMD3(f1, h, z - h), SIMD3(f1, h, z + h), SIMD3(f0, h, z + h)], SIMD3(0, 1, 0))
        bezel.flat([SIMD3(f0, -h, z - h), SIMD3(f1, -h, z - h), SIMD3(f1, -h, z + h), SIMD3(f0, -h, z + h)], SIMD3(0, -1, 0))
        glass.frustum(SIMD3(f0 - 0.004, 0, z), SIMD3(f0, 0, z), R.lens, 0.96 * R.lens, 32)
        parts.rotateSince(tilted, pivot: SIMD3(0, 0, z), axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
    }

    /// Światło RevueLED 150 Profile (przed obrotem wiszącej): czoło ramki filtra na osi, soczewka Ø 132 mm, pochylone z głowicą.
    private static func revueBeam(_ aim: FixtureAim)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        let R = Revue150.self
        let t = -aim.tilt * .pi / 180
        let y = SIMD3<Double>(0, 1, 0), o = SIMD3<Double>(0, 0, 0)
        let origin = rotated(SIMD3(R.front + 0.002, 0, R.pivot), pivot: SIMD3(0, 0, R.pivot), axis: y, angle: t)
        return ([origin], rotated(SIMD3(1, 0, 0), pivot: o, axis: y, angle: t), [origin], R.lens, R.lens)
    }

    /// Model z karty (u532, jak `matrixModel` w CRM): „Matrix Panel 3 WW” albo numer CLMP3WW w marce, modelu albo nazwie —
    /// "matrix3ww"; `nil` — inna lampa.
    static func matrixModel(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        return has(#"\bmatrix\s*-?\s*panel\s*-?\s*3\s*-?\s*ww\b"#) || has(#"\bclmp\s*-?\s*3\s*-?\s*ww\b"#) ? "matrix3ww" : nil
    }

    /// Cameo Matrix Panel 3 WW (u532, jak sekcja „Cameo Matrix Panel 3 WW” w `visualizationStructures.ts` i `MATRIX_3WW`
    /// w `structures.py`) — z rysunku wymiarowego producenta (Adam Hall, D001819: panel 580 × 580 × 65 mm, pałąk 613 mm i 631 mm
    /// z panelem, z pokrętłami 637,7 mm): obudowa z frontem z 25 otworami Ø 90 mm co 116 mm (odbłyśniki z diodami), po dwa
    /// zatrzaski na każdym boku, z tyłu złącza, wyświetlacz i ucho do linki; pałąk z ceownika 40 × 10 × 2,5 mm z odgięciem do płytki
    /// z hakiem, podkładką i pokrętłem z dźwignią. Oś pochylenia w środku panelu, 33,5 mm za frontem, 341 mm od zewnętrznej strony
    /// poprzeczki. Stojący — poprzeczka na z = 0; 0° — frontem poziomo w przód, dodatnie — w górę (wiszący — w dół).
    enum Matrix3ww {
        static let width = 0.6377, height = 0.6311, depth = 0.065, panel = 0.58
        static let pivot = 0.3411, front = 0.0335, rear = 0.0315
        static let grid = (n: 5, pitch: 0.116, mouth: 0.045, cup: 0.04, base: 0.012, led: 0.006)
        static let bracket = (half: 0.3065, sheet: 0.0025, flange: 0.01, web: 0.02, arm: 0.0417, flangeEnd: 0.0457, joggle: 0.025)
        static let plate = (y0: 0.2943, y1: 0.2968, half: 0.03, round: 0.005, top: 0.0252)
        static let spacer = (y0: 0.29, r: 0.0135)
        static let knob = (y0: 0.30675, y1: 0.3188, hw: 0.0065, down: 0.0192, up: 0.0397, bolt: 0.006)
        static let latch = (at: 0.174, length: 0.058, x0: -0.014, x1: 0.0009)
        /// Z tyłu (wiszący, patrząc na front: y — w prawo, z — w górę od środka): [y0, y1, z0, z1, wysunięcie].
        static let sockets: [Double] = [0.04, 0.149, -0.19, -0.107, 0.005]
        static let display: [Double] = [-0.093, -0.057, -0.106, -0.094, 0.001]
        static let eyelet: [Double] = [-0.271, -0.249, 0.257, 0.263, 0.018]

        /// Z tyłu: wiszący → stojący względem osi (obrót o 180° wokół x) — jak `matrixBack` w CRM.
        static func back(_ b: [Double]) -> (y0: Double, y1: Double, z0: Double, z1: Double, out: Double) {
            (-b[1], -b[0], -b[3], -b[2], b[4])
        }

        /// Środki diod względem osi (stojący): rzędami od lewej górnej wiszącego, patrząc na front — jak `matrixCells` w CRM.
        static func cells() -> [SIMD2<Double>] {
            let half = Double(grid.n - 1) / 2 * grid.pitch
            return (0..<(grid.n * grid.n)).map { k in
                SIMD2(half - Double(k % grid.n) * grid.pitch, -half + Double(k / grid.n) * grid.pitch)
            }
        }

        /// Punkty skrajne panelu w płaszczyźnie x–z (od osi, przed pochyleniem) — jak `matrixReach` w CRM.
        static func reach() -> [(Double, Double)] {
            let h = panel / 2
            var pts: [(Double, Double)] = []
            func pair(_ x: Double, _ z: Double) { pts += [(x, z), (x, -z)] }
            pair(-rear, h)
            pair(front, h)
            pair(latch.x0, h + 0.0005)
            pair(latch.x1, h + 0.0005)
            for b in [sockets, display, eyelet] {
                let r = back(b)
                pts += [(-rear - r.out, r.z0), (-rear - r.out, r.z1)]
            }
            return pts
        }

        /// Wysokość stojącego na pałąku (jak `matrixHeight` w CRM): 0° — 632 mm, 90° — 381 mm (pokrętła).
        static func top(tilt: Double) -> Double {
            let t = Swift.max(-90, Swift.min(90, tilt)) * .pi / 180
            let head = reach().map { $0.0 * sin(t) + $0.1 * cos(t) }.max() ?? 0
            return pivot + Swift.max(knob.up, head)
        }

        /// Ściana z paneli bez pałąków (u534, jak `MatrixWall` w CRM): panele łączone zatrzaskami bokami, bez szczelin — `cols`
        /// w poziomie, `rows` w pionie (instrukcja Cameo: najwyżej 5 jeden nad drugim; w poziomie w edytorze do 20).
        struct Wall: Equatable {
            let cols: Int
            let rows: Int
        }
        static let wallMax = (cols: 20, rows: 5)

        /// Ściana z parametrów elementu (jak `matrixWallOf` w CRM): lampa retro z kartą Matrix Panel 3 WW i `matrix_wall`;
        /// liczby paneli poza zakresem — 1; `nil` — panel na pałąku albo inne urządzenie.
        static func wall(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Wall? {
            guard item.kind == .fixture, FixtureAim.kind(item.params["type"]?.string) == "retro", matrixModel(entry) != nil,
                  item.params["matrix_wall"]?.bool == true else { return nil }
            func count(_ key: String, _ max: Int) -> Int {
                guard let v = item.params[key]?.number, v == v.rounded(), v >= 1, v <= Double(max) else { return 1 }
                return Int(v)
            }
            return Wall(cols: count("matrix_cols", wallMax.cols), rows: count("matrix_rows", wallMax.rows))
        }

        /// Sztuki sprzętu w urządzeniu (jak `fixtureUnits` w CRM): ściana — panele, inne — 1.
        static func units(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Int {
            wall(item, entry).map { $0.cols * $0.rows } ?? 1
        }

        /// Środki paneli ściany w układzie elementu [y, z od wysokości elementu] (jak `matrixWallPanels` w CRM): rzędami od góry,
        /// w rzędzie od lewej patrząc na front; stojąca — spód ściany na wysokości elementu, wisząca — wierzch.
        static func wallPanels(_ wall: Wall, mount: String) -> [SIMD2<Double>] {
            let top = mount == "hanging" ? 0 : Double(wall.rows) * panel
            let left: Double = -Double(wall.cols) * panel / 2
            return (0..<(wall.cols * wall.rows)).map { k -> SIMD2<Double> in
                let c = Double(k % wall.cols), r = Double(k / wall.cols)
                return SIMD2(left + (c + 0.5) * panel, top - (r + 0.5) * panel)
            }
        }
    }

    /// Bryła Matrix Panel 3 WW (u532, jak `matrixMeshes` w CRM); `mount` — "hanging" (pod punktem montażu), "standing" albo "stand".
    static func matrixMeshes(mount: String, aim: FixtureAim?) -> [StructureMesh] {
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults("retro")).clamped("retro")
        let id = "fx:matrix:3ww:\(hanging ? "h" : "s"):\(Int((a.tilt * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            matrixBuild(parts, a)
            return parts.done(flip: hanging)
        }
    }

    /// Części panelu Matrix w stałej kolejności kolorów (obudowa, pałąk, ramki, odbłyśniki, diody, wyświetlacz) — jak `matrixPieces` w CRM.
    private static func matrixPieces(_ parts: Pieces)
        -> (body: Piece, yoke: Piece, bezel: Piece, reflector: Piece, glass: Piece, display: Piece) {
        (parts.of(fxBody), parts.of(fxYoke), parts.of(fxBezel), parts.of(retroReflector), parts.of(fxCells), parts.of(fxDisplay))
    }

    private static func matrixBuild(_ parts: Pieces, _ aim: FixtureAim) {
        let M = Matrix3ww.self
        let pieces = matrixPieces(parts)
        let yoke = pieces.yoke, bezel = pieces.bezel
        let z = M.pivot, B = M.bracket, P = M.plate, K = M.knob
        // Pałąk (ceownik półkami do panelu): poprzeczka na z = 0, ramiona, odgięcie do płytki z hakiem, podkładka, śruba i pokrętło.
        yoke.box(-B.web, B.web, -B.half, B.half, 0, B.sheet)
        for x in [-B.web, B.web - B.sheet] { yoke.box(x, x + B.sheet, -B.half, B.half, B.sheet, B.flange) }
        for side in [-1.0, 1.0] {
            let w0 = side * (B.half - B.sheet), w1 = side * B.half
            yoke.box(-B.web, B.web, Swift.min(w0, w1), Swift.max(w0, w1), B.sheet, z - B.arm)
            let f0 = side * (B.half - B.flange), f1 = side * (B.half - B.sheet)
            for x in [-B.web, B.web - B.sheet] {
                yoke.box(x, x + B.sheet, Swift.min(f0, f1), Swift.max(f0, f1), B.flange, z - B.flangeEnd)
            }
            let mid = B.sheet / 2
            yoke.beam(SIMD3(0, side * (B.half - mid), z - B.arm), SIMD3(0, side * (P.y1 - mid), z - B.joggle), B.web, mid, SIMD3(1, 0, 0))
            let p0 = side * P.y0, p1 = side * P.y1
            yoke.box(-P.half, P.half, Swift.min(p0, p1), Swift.max(p0, p1), z - P.top, z - P.round)
            yoke.frustum(SIMD3(0, p0, z - P.round), SIMD3(0, p1, z - P.round), P.half, P.half, 24)
            yoke.frustum(SIMD3(0, side * (M.panel / 2), z), SIMD3(0, p0, z), M.spacer.r, M.spacer.r, 16)
            bezel.frustum(SIMD3(0, p1, z), SIMD3(0, side * K.y0, z), K.bolt, K.bolt, 12)
            let k0 = side * K.y0, k1 = side * K.y1
            bezel.box(-K.hw, K.hw, Swift.min(k0, k1), Swift.max(k0, k1), z - K.down, z + K.up)
        }
        // Panel wzdłuż +x (przed pochyleniem).
        let tilted = parts.mark()
        matrixPanel(parts, z: z)
        parts.rotateSince(tilted, pivot: SIMD3(0, 0, z), axis: SIMD3(0, 1, 0), angle: -aim.tilt * .pi / 180)
    }

    /// Panel Matrix (stojący, środek na wysokości `z`; jak `matrixPanel` w CRM): obudowa za odbłyśnikami, ścianki boczne do frontu,
    /// front z otworami, odbłyśniki i diody, zatrzaski do łączenia paneli i tył (złącza, wyświetlacz, ucho do linki).
    private static func matrixPanel(_ parts: Pieces, z: Double) {
        let M = Matrix3ww.self
        let (body, yoke, bezel, reflector, glass, display) = matrixPieces(parts)
        let g = M.grid
        let h = M.panel / 2
        let x0 = -M.rear, x1 = M.front
        let deep = x1 - g.cup
        body.box(x0, deep, -h, h, z - h, z + h)
        body.flat([SIMD3(deep, -h, z + h), SIMD3(x1, -h, z + h), SIMD3(x1, h, z + h), SIMD3(deep, h, z + h)], SIMD3(0, 0, 1))
        body.flat([SIMD3(deep, -h, z - h), SIMD3(x1, -h, z - h), SIMD3(x1, h, z - h), SIMD3(deep, h, z - h)], SIMD3(0, 0, -1))
        body.flat([SIMD3(deep, h, z - h), SIMD3(x1, h, z - h), SIMD3(x1, h, z + h), SIMD3(deep, h, z + h)], SIMD3(0, 1, 0))
        body.flat([SIMD3(deep, -h, z - h), SIMD3(x1, -h, z - h), SIMD3(x1, -h, z + h), SIMD3(deep, -h, z + h)], SIMD3(0, -1, 0))
        // Front: dla każdej diody kwadrat 116 × 116 mm z okrągłym otworem (32 czworokąty między okręgiem a kwadratem).
        let ring = (0...32).map { i -> (c: SIMD2<Double>, q: SIMD2<Double>) in
            let t = Double(i % 32) / 32 * .pi * 2
            let c = cos(t), sn = sin(t)
            let q = g.pitch / 2 / Swift.max(abs(c), abs(sn))
            return (SIMD2(c * g.mouth, sn * g.mouth), SIMD2(c * q, sn * q))
        }
        let ax = SIMD3<Double>(1, 0, 0)
        for cell in Matrix3ww.cells() {
            let cy = cell.x, cz = cell.y
            for i in 0..<32 {
                let a = ring[i], b = ring[i + 1]
                let pa = SIMD3(x1, cy + a.c.x, z + cz + a.c.y), qa = SIMD3(x1, cy + a.q.x, z + cz + a.q.y)
                let qb = SIMD3(x1, cy + b.q.x, z + cz + b.q.y), pb = SIMD3(x1, cy + b.c.x, z + cz + b.c.y)
                bezel.flat([pa, qa, qb, pb], ax)
            }
            reflector.frustum(SIMD3(deep, cy, z + cz), SIMD3(x1, cy, z + cz), g.base, g.mouth, 32, caps: false)
            reflector.disk(SIMD3(deep, cy, z + cz), ax, g.base, 16)
            glass.frustum(SIMD3(deep, cy, z + cz), SIMD3(deep + 0.004, cy, z + cz), g.led, 0.8 * g.led, 12)
        }
        // Zatrzaski do łączenia paneli: po dwa na każdym boku (góra, dół, lewy, prawy).
        let L = M.latch
        for s in [-1.0, 1.0] {
            for at in [-L.at, L.at] {
                let a0 = at - L.length / 2, a1 = at + L.length / 2
                let o0 = s * h, o1 = s * (h + 0.0005)
                bezel.box(L.x0, L.x1, a0, a1, z + Swift.min(o0, o1), z + Swift.max(o0, o1))
                bezel.box(L.x0, L.x1, Swift.min(o0, o1), Swift.max(o0, o1), z + a0, z + a1)
            }
        }
        // Tył: złącza, wyświetlacz (nad złączami po prawej, patrząc na tył wiszącego) i ucho do linki zabezpieczającej.
        for (piece, b) in [(bezel, M.sockets), (display, M.display), (yoke, M.eyelet)] {
            let r = Matrix3ww.back(b)
            piece.box(x0 - r.out, x0, r.y0, r.y1, z + r.z0, z + r.z1)
        }
    }

    /// Panel Matrix bez pałąka (u534, jak `matrixPanelMeshes` w CRM) do ściany z paneli: środek panelu w (0, 0, 0), front w +x,
    /// ułożony jak wiszący (diody rzędami od lewej górnej, patrząc na front); ta sama siatka w każdym miejscu ściany.
    static func matrixPanelMeshes() -> [StructureMesh] {
        let id = "fx:matrix:3ww:panel"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            matrixPanel(parts, z: 0)
            return parts.done(flip: true)
        }
    }

    /// Światło ściany z paneli (u534, jak `matrixWallBeam` w CRM): snopy z siatki najwyżej 4 × 3 na froncie (rzędami od góry, od
    /// lewej), diody paneli w kolejności `wallPanels` (w panelu — jak wiszący), bez pochylenia.
    static func matrixWallBeam(_ wall: Matrix3ww.Wall, mount: String) -> FixtureBeam {
        let M = Matrix3ww.self
        let W = Double(wall.cols) * M.panel, H = Double(wall.rows) * M.panel
        let top = mount == "hanging" ? 0 : H
        let nx = Swift.min(wall.cols, 4), ny = Swift.min(wall.rows, 3)
        var origins: [SIMD3<Double>] = []
        let dy = W / Double(nx), dz = H / Double(ny)
        for j in 0..<ny {
            for i in 0..<nx {
                let y: Double = -W / 2 + (Double(i) + 0.5) * dy
                let z: Double = top - (Double(j) + 0.5) * dz
                origins.append(SIMD3(M.front + 0.002, y, z))
            }
        }
        let led = M.front - M.grid.cup + 0.004
        let cells = M.wallPanels(wall, mount: mount).flatMap { p in M.cells().map { SIMD3(led, p.x - $0.x, p.y - $0.y) } }
        return FixtureBeam(origins: origins, dir: SIMD3(1, 0, 0), aperture: Swift.min(dy, dz) / 2, cells: cells, radius: M.grid.mouth)
    }

    /// Światło Matrix Panel 3 WW (przed obrotem wiszącego): środek frontu, diody w odbłyśnikach (rzędami jak `cells()`), z panelem.
    private static func matrixBeam(_ aim: FixtureAim)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        let M = Matrix3ww.self
        let t = -aim.tilt * .pi / 180
        let y = SIMD3<Double>(0, 1, 0), o = SIMD3<Double>(0, 0, 0), pv = SIMD3<Double>(0, 0, M.pivot)
        let led = M.front - M.grid.cup + 0.004
        let origin = rotated(SIMD3(M.front + 0.002, 0, M.pivot), pivot: pv, axis: y, angle: t)
        let cells = Matrix3ww.cells().map { rotated(SIMD3(led, $0.x, M.pivot + $0.y), pivot: pv, axis: y, angle: t) }
        return ([origin], rotated(SIMD3(1, 0, 0), pivot: o, axis: y, angle: t), cells, M.grid.mouth, M.panel / 2)
    }

    /// Model Portman z karty (u439, jak `portmanModel` w CRM): marka Portman (albo nazwa od „Portman”) i P1 / P2 w modelu albo
    /// nazwie — bez P1 Hexaline i wersji mini; `nil` — inna lampa.
    static func portman(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        func has(_ text: String, _ pattern: String) -> Bool {
            text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }
        let brand = has(entry.brand ?? "", "portman") || has(entry.name, #"^\s*portman\b"#)
        let text = "\(entry.model ?? "") \(entry.name)"
        guard brand, !has(text, "hexaline|mini") else { return nil }
        guard let found = text.range(of: #"\bp\s?([12])\b"#, options: [.regularExpression, .caseInsensitive]) else { return nil }
        return text[found].hasSuffix("1") ? "p1" : "p2"
    }

    /// Wysokość lampy Portman nad punktem montażu stojącej: P2 na podstawie — 1894 mm, P1 — 842 mm; `nil` — inna lampa.
    static func portmanHeight(_ model: String?, mount: String) -> Double? {
        if model == "p1" { return Portman.P1.pivot + Portman.P1.ringR + Portman.P1.ringTube }
        if model == "p2" { return Portman.P2.length + (mount == "standing" ? Portman.P2.lift : 0) }
        return nil
    }

    /// Wierzchołki sześciokąta (wierzchołki na ±y) o środku (y, z) i promieniu `R` w płaszczyźnie x.
    private static func hexAt(_ x: Double, _ y: Double, _ z: Double, _ R: Double) -> [SIMD3<Double>] {
        (0..<6).map { k -> SIMD3<Double> in
            let a = Double(k) * .pi / 3
            return SIMD3(x, y + R * cos(a), z + R * sin(a))
        }
    }

    /// Graniastosłup sześciokątny wzdłuż x od `x0` do `x1`: ściany boczne na zewnątrz (albo do środka — wnęka okna), dno i czoło.
    private static func hexPrismX(_ piece: Piece, _ y: Double, _ z: Double, _ R: Double, _ x0: Double, _ x1: Double,
                                  back: Bool, front: Bool, inward: Bool = false) {
        let a = hexAt(x0, y, z, R), b = hexAt(x1, y, z, R)
        let sign: Double = inward ? -1 : 1
        for k in 0..<6 {
            let k1 = (k + 1) % 6
            let t = (Double(k) + 0.5) * .pi / 3
            piece.flat([a[k], a[k1], b[k1], b[k]], SIMD3(0, sign * cos(t), sign * sin(t)))
        }
        if back { piece.flat(a, SIMD3(-1, 0, 0)) }
        if front { piece.flat(b, SIMD3(1, 0, 0)) }
    }

    /// Pierścień sześciokątny od `r0` do `r1` w płaszczyźnie x, przodem do +x — ramka czoła komórki.
    private static func hexRingX(_ piece: Piece, _ x: Double, _ y: Double, _ z: Double, _ r0: Double, _ r1: Double) {
        let inner = hexAt(x, y, z, r0), outer = hexAt(x, y, z, r1)
        for k in 0..<6 {
            let k1 = (k + 1) % 6
            piece.flat([inner[k], outer[k], outer[k1], inner[k1]], SIMD3(1, 0, 0))
        }
    }

    /// Rura wygięta w łuk (obręcze i jarzmo P1): oś po okręgu `c` + R·(cos a·u + sin a·v) od `a0` do `a1` [rad], przekrój o promieniu
    /// `r`; gładkie normalne, bez den.
    private static func arcTube(_ piece: Piece, _ c: SIMD3<Double>, _ u: SIMD3<Double>, _ v: SIMD3<Double>, _ R: Double, _ r: Double,
                                _ a0: Double, _ a1: Double, _ segments: Int, _ sides: Int) {
        let w = cross(u, v)
        var ringP: [[SIMD3<Double>]] = [], ringN: [[SIMD3<Double>]] = []
        for i in 0...segments {
            let a = a0 + (a1 - a0) * Double(i) / Double(segments)
            let e: SIMD3<Double> = u * cos(a) + v * sin(a)
            let center: SIMD3<Double> = c + e * R
            var p: [SIMD3<Double>] = [], n: [SIMD3<Double>] = []
            for k in 0..<sides {
                let t = Double(k) / Double(sides) * .pi * 2
                let d: SIMD3<Double> = e * cos(t) - w * sin(t)
                p.append(center + d * r)
                n.append(d)
            }
            ringP.append(p)
            ringN.append(n)
        }
        for i in 0..<segments {
            let pa = ringP[i], pb = ringP[i + 1], na = ringN[i], nb = ringN[i + 1]
            for k in 0..<sides {
                let k1 = (k + 1) % sides
                piece.tri(pa[k], pa[k1], pb[k1], na[k], na[k1], nb[k1])
                piece.tri(pa[k], pb[k1], pb[k], na[k], nb[k1], nb[k])
            }
        }
    }

    /// Komórka Portman w (y, z): obudowa od `x0` do czoła `x1`, ramka, wnęka okna, tło i soczewki plastra, pasek GLOW wzdłuż `axis`.
    private static func portmanCell(_ parts: Pieces, _ y: Double, _ z: Double, _ x0: Double, _ x1: Double, _ axis: SIMD2<Double>) {
        typealias P = Portman
        let bezel = parts.of(P.bezel)
        let xw = x1 - P.recess
        hexPrismX(parts.of(P.pod), y, z, P.cellR, x0, x1, back: true, front: false)
        hexRingX(bezel, x1, y, z, P.window, P.cellR)
        hexPrismX(bezel, y, z, P.window, xw, x1, back: false, front: false, inward: true)
        parts.of(P.grid).flat(hexAt(xw, y, z, P.window), SIMD3(1, 0, 0))
        let honey = parts.of(P.honey)
        for c in P.honeyCenters { honey.flat(hexAt(xw + 0.0005, y + c.x, z + c.y, P.hole), SIMD3(1, 0, 0)) }
        let half = P.glowLength / 2
        let xg = xw + 0.0025
        let g0 = SIMD3<Double>(xg, y - axis.x * half, z - axis.y * half)
        let g1 = SIMD3<Double>(xg, y + axis.x * half, z + axis.y * half)
        parts.of(P.filament).beam(g0, g1, 0.0015, P.glowWidth / 2, SIMD3(1, 0, 0))
    }

    /// Komórki P1 EVO względem osi obrotu: (y, z) środka i kierunek paska GLOW — środkowa pionowo, 6 wokół co 60° promieniście.
    private static func portmanP1Cells() -> [(y: Double, z: Double, ay: Double, az: Double)] {
        var out: [(y: Double, z: Double, ay: Double, az: Double)] = [(0, 0, 0, 1)]
        for k in 0..<6 {
            let t = Double(k) * .pi / 3
            out.append((Portman.P1.cellPitch * sin(t), Portman.P1.cellPitch * cos(t), sin(t), cos(t)))
        }
        return out
    }

    /// Portman P1 EVO stojąca (spód jarzma w z = 0): jarzmo nieruchome, głowica pochylona o `tilt` (front nad poziom) wokół osi piast.
    private static func portmanP1(_ parts: Pieces, _ tilt: Double) {
        typealias P = Portman
        typealias Q = Portman.P1
        let zp = Q.pivot
        let frame = parts.of(P.frame), knob = parts.of(P.knob), steel = parts.of(P.steel)
        let x = SIMD3<Double>(1, 0, 0), yAxis = SIMD3<Double>(0, 1, 0), zAxis = SIMD3<Double>(0, 0, 1)
        // Jarzmo: dwa łuki pod osią obrotu, piasty ze śrubą poprzeczną, tuleje i dźwignie zacisku.
        for xl in [-Q.yokeX, Q.yokeX] {
            arcTube(frame, SIMD3(xl, 0, zp), yAxis, zAxis, Q.yokeR, Q.yokeTube, .pi, 2 * .pi, 24, 12)
        }
        for side in [-1.0, 1.0] {
            let y0 = side * Q.hubR0, y1 = side * Q.hubR1
            frame.box(-Q.hubX, Q.hubX, Swift.min(y0, y1), Swift.max(y0, y1), zp - Q.hubHalf, zp + Q.hubHalf)
            let yb = side * (Q.hubR0 + Q.hubR1) / 2
            steel.frustum(SIMD3(-Q.hubX - 0.003, yb, zp), SIMD3(Q.hubX + 0.003, yb, zp), Q.bolt, Q.bolt, 16, caps: true)
            knob.frustum(SIMD3(0, y1, zp), SIMD3(0, side * Q.collarR1, zp), Q.collarRadius, Q.collarRadius, 16, caps: true)
            let l0 = side * Q.collarR1, l1 = side * Q.leverR1
            knob.box(-0.01, 0.01, Swift.min(l0, l1), Swift.max(l0, l1), zp - 0.01, zp + 0.01)
            knob.beam(SIMD3(0, side * (Q.leverR1 - 0.002), zp), SIMD3(0, side * Q.leverEnd, zp - Q.leverDrop), 0.008, 0.005, x)
        }
        // Poprzeczki jarzma i stopka z otworem 13 mm na spodzie (sworzeń statywu, obejma albo śruba).
        let b = Q.braceAngle * .pi / 180
        for side in [-1.0, 1.0] {
            let yb = side * Q.yokeR * sin(b), zb = zp - Q.yokeR * cos(b)
            frame.frustum(SIMD3(-Q.yokeX, yb, zb), SIMD3(Q.yokeX, yb, zb), Q.braceTube, Q.braceTube, 12, caps: false)
        }
        let bottom = zp - Q.yokeR - Q.yokeTube
        frame.box(-Q.yokeX, Q.yokeX, -Q.footHalf, Q.footHalf, bottom, bottom + Q.footT)
        // Głowica: obręcze z łącznikami i osiami, szprychy, skrzynka elektroniki, 7 komórek z radiatorami.
        let head = parts.mark()
        for xr in [-Q.ringX, Q.ringX] {
            arcTube(frame, SIMD3(xr, 0, zp), yAxis, zAxis, Q.ringR, Q.ringTube, 0, 2 * .pi, 48, 12)
        }
        for deg in Q.linkAngles {
            let t = deg * .pi / 180
            let yl = Q.ringR * sin(t), zl = zp + Q.ringR * cos(t)
            frame.frustum(SIMD3(-Q.ringX, yl, zl), SIMD3(Q.ringX, yl, zl), Q.link, Q.link, 12, caps: false)
        }
        for side in [-1.0, 1.0] {
            frame.frustum(SIMD3(0, side * Q.ringR, zp), SIMD3(0, side * Q.hubR0, zp), Q.axle, Q.axle, 12, caps: true)
        }
        let xs = (Q.spokeX0 + Q.spokeX1) / 2
        for k in 0..<6 {
            let t = Double(k) * .pi / 3
            let dy = sin(t), dz = cos(t)
            let s0 = SIMD3<Double>(xs, dy * Q.spokeR0, zp + dz * Q.spokeR0)
            let s1 = SIMD3<Double>(xs, dy * Q.ringR, zp + dz * Q.ringR)
            frame.beam(s0, s1, (Q.spokeX1 - Q.spokeX0) / 2, Q.spokeHalf, x)
        }
        let pod = parts.of(P.pod)
        hexPrismX(pod, 0, zp, Q.boxR, Q.boxX0, Q.boxX1, back: true, front: true)
        parts.of(P.display).box(Q.boxX0 - 0.0015, Q.boxX0, -0.03, 0.03, zp + 0.0245, zp + 0.0535)
        for yb in [-0.027, -0.009, 0.009, 0.027] {
            steel.box(Q.boxX0 - 0.002, Q.boxX0, yb - 0.006, yb + 0.006, zp + 0.004, zp + 0.016)
        }
        let xk = (Q.sinkX0 + Q.sinkX1) / 2
        for c in portmanP1Cells() {
            let half = Q.sinkLength / 2, zc = zp + c.z
            let k0 = SIMD3<Double>(xk, c.y - c.ay * half, zc - c.az * half)
            let k1 = SIMD3<Double>(xk, c.y + c.ay * half, zc + c.az * half)
            pod.beam(k0, k1, (Q.sinkX1 - Q.sinkX0) / 2, Q.sinkWidth / 2, x)
            portmanCell(parts, c.y, zc, Q.cellX0, Q.cellX1, SIMD2(c.ay, c.az))
        }
        parts.rotateSince(head, pivot: SIMD3(0, 0, zp), axis: yAxis, angle: -tilt * .pi / 180)
    }

    /// Środek komórki P2 EVO (z) przy dolnym końcu kręgosłupa w `z0`: od górnej, co 274,3 mm.
    private static func portmanP2Cell(_ z0: Double, _ k: Double) -> Double {
        z0 + Portman.P2.length - Portman.P2.first - k * Portman.P2.cellPitch
    }

    /// Podstawa P2 EVO z zestawu (324 × 286 mm, płyta 7 mm: belka z zaokrąglonymi końcami z tyłu, szyjka, trapez z przodu), gniazdo
    /// do 49 mm i przedłużka do dolnego końca kręgosłupa; gniazdo w osi kręgosłupa.
    private static func portmanP2Base(_ frame: Piece) {
        typealias Q = Portman.P2
        let xs = (Q.spineX0 + Q.spineX1) / 2
        var pill: [SIMD2<Double>] = []
        for k in 0...8 {
            let t = Double(k) / 8 * .pi
            pill.append(SIMD2(xs - 0.12 + 0.023 * cos(t), 0.139 + 0.023 * sin(t)))
        }
        for k in 0...8 {
            let t = Double.pi + Double(k) / 8 * .pi
            pill.append(SIMD2(xs - 0.12 + 0.023 * cos(t), -0.139 + 0.023 * sin(t)))
        }
        frame.prismZ(pill, 0, Q.baseT)
        let neck: [SIMD2<Double>] = [SIMD2(xs - 0.1, -0.057), SIMD2(xs - 0.08, -0.057), SIMD2(xs - 0.08, 0.057), SIMD2(xs - 0.1, 0.057)]
        frame.prismZ(neck, 0, Q.baseT)
        let trapezoid: [SIMD2<Double>] = [
            SIMD2(xs - 0.083, -0.062), SIMD2(xs + 0.125, -0.162), SIMD2(xs + 0.143, -0.144), SIMD2(xs + 0.143, 0.144),
            SIMD2(xs + 0.125, 0.162), SIMD2(xs - 0.083, 0.062),
        ]
        frame.prismZ(trapezoid, 0, Q.baseT)
        frame.frustum(SIMD3(xs, 0, Q.baseT), SIMD3(xs, 0, Q.socketTop), Q.socket, Q.socket, 16, caps: true)
        frame.box(xs - Q.tube, xs + Q.tube, -Q.tube, Q.tube, Q.socketTop, Q.lift)
    }

    /// Portman P2 EVO pionowo, dolny koniec kręgosłupa w z = 0 albo (`base`) na podstawie z przedłużką.
    private static func portmanP2(_ parts: Pieces, base: Bool) {
        typealias P = Portman
        typealias Q = Portman.P2
        let z0 = base ? Q.lift : 0
        let frame = parts.of(P.frame), pod = parts.of(P.pod), steel = parts.of(P.steel), knob = parts.of(P.knob)
        frame.box(Q.spineX0, Q.spineX1, -Q.spineHalf, Q.spineHalf, z0, z0 + Q.length)
        for k in 0..<6 {
            let z = portmanP2Cell(z0, Double(k))
            pod.box(Q.sinkX0, Q.sinkX1, -Q.sinkHalf, Q.sinkHalf, z - Q.sinkLength / 2, z + Q.sinkLength / 2)
            portmanCell(parts, 0, z, Q.cellX0, Q.cellX1, SIMD2(0, 1))
        }
        // Środkowe ramię: skrzynka elektroniki z przełącznikiem i 4 przyciskami.
        let mid = portmanP2Cell(z0, 2.5)
        pod.box(Q.boxX0, Q.boxX1, -Q.boxHalf, Q.boxHalf, mid - Q.boxLength / 2, mid + Q.boxLength / 2)
        for yb in [-0.0315, -0.0105, 0.0105, 0.0315] {
            steel.box(Q.boxX0 - 0.002, Q.boxX0, yb - 0.0055, yb + 0.0055, mid - 0.0105, mid + 0.0005)
        }
        knob.box(Q.boxX0 - 0.003, Q.boxX0, 0.056, 0.068, mid - 0.01, mid + 0.01)
        // Uchwyty montażowe na tyle (otwór 13 mm).
        let grid = parts.of(P.grid)
        for s in [-1.0, 1.0] {
            let z = mid + s * Q.bracketAt
            frame.box(Q.bracketX0, Q.bracketX1, -Q.bracketHalf, Q.bracketHalf, z - Q.bracketLength / 2, z + Q.bracketLength / 2)
            grid.disk(SIMD3(Q.bracketX0 - 0.0005, 0, z), SIMD3(-1, 0, 0), Q.bracketHole, 16)
        }
        // Zawiasy ramion (tarcze po obu stronach kręgosłupa) z pokrętłem blokady: górny — w prawo patrząc od tyłu, dolny — w lewo.
        for s in [1.0, -1.0] {
            let z = mid + s * Q.cellPitch
            for side in [-1.0, 1.0] {
                let h0 = SIMD3<Double>(Q.hingeX, side * Q.hingeY0, z), h1 = SIMD3<Double>(Q.hingeX, side * Q.hingeY1, z)
                frame.frustum(h0, h1, Q.hingeR, Q.hingeR, 24, caps: true)
            }
            let side: Double = s > 0 ? -1 : 1
            let r0 = SIMD3<Double>(Q.hingeX, side * Q.hingeY1, z), r1 = SIMD3<Double>(Q.hingeX, side * Q.hingeReach, z)
            knob.frustum(r0, r1, Q.hingeRod, Q.hingeRod, 10, caps: true)
            knob.sphere(SIMD3(Q.hingeX, side * (Q.hingeReach + Q.hingeBall / 2), z), SIMD3(0, 1, 0), Q.hingeBall, 6, 12)
        }
        if base { portmanP2Base(frame) }
    }

    /// Bryła lampy Portman (u439, jak `portmanMeshes` w CRM); `mount` — "hanging", "standing" (P2 — na podstawie) albo "stand".
    private static func portmanMeshes(_ model: String, mount: String, aim: FixtureAim?) -> [StructureMesh] {
        let hanging = mount == "hanging"
        let base = model == "p2" && mount == "standing"
        let tilt = model == "p1" ? (aim ?? FixtureAim.defaults("retro")).clamped("retro").tilt : 0
        let id = "fx:portman:\(model):\(hanging ? "h" : base ? "b" : "s"):\(Int((tilt * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            if model == "p1" { portmanP1(parts, tilt) } else { portmanP2(parts, base: base) }
            return parts.done(flip: hanging)
        }
    }

    /// Światło lampy Portman (przed obrotem wiszącej): P1 — środek czoła i 7 komórek pochylonych z głowicą; P2 — 3 punkty świecenia
    /// (środki ramion) i 6 komórek, przodem do przodu.
    private static func portmanBeam(_ model: String, mount: String, tilt: Double)
        -> (origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>], radius: Double, aperture: Double) {
        let yAxis = SIMD3<Double>(0, 1, 0)
        if model == "p1" {
            typealias Q = Portman.P1
            let zp = Q.pivot, t = -tilt * .pi / 180
            let pivot = SIMD3<Double>(0, 0, zp)
            let origin = rotated(SIMD3(Q.cellX1 + 0.004, 0, zp), pivot: pivot, axis: yAxis, angle: t)
            let dir = rotated(SIMD3(1, 0, 0), pivot: SIMD3(0, 0, 0), axis: yAxis, angle: t)
            let cells = portmanP1Cells().map { c -> SIMD3<Double> in
                rotated(SIMD3(Q.cellX1, c.y, zp + c.z), pivot: pivot, axis: yAxis, angle: t)
            }
            return ([origin], dir, cells, 0.07, 0.3)
        }
        let z0 = mount == "standing" ? Portman.P2.lift : 0
        let x1 = Portman.P2.cellX1
        let origins = (0..<3).map { j -> SIMD3<Double> in SIMD3(x1 + 0.004, 0, portmanP2Cell(z0, Double(2 * j) + 0.5)) }
        let cells = (0..<6).map { k -> SIMD3<Double> in SIMD3(x1, 0, portmanP2Cell(z0, Double(k))) }
        return (origins, SIMD3(1, 0, 0), cells, 0.07, 0.2)
    }

    /// Obrót punktu wokół osi przez `pivot` (jak `Piece.rotate`).
    private static func rotated(_ p: SIMD3<Double>, pivot: SIMD3<Double>, axis: SIMD3<Double>, angle: Double) -> SIMD3<Double> {
        let piece = Piece()
        piece.positions = [p]
        piece.normals = [SIMD3(0, 0, 0)]
        piece.rotate(from: 0, pivot: pivot, axis: axis, angle: angle)
        return piece.positions[0]
    }

    /// Światło urządzenia (u413, jak `fixtureBeam` w CRM) w układzie elementu; `spec` (u414) — komórki i układ z karty (u439: lampa
    /// Portman); `mount` jak w `fixture`.
    static func fixtureBeam(type: String, look: String, mount: String, w: Double, d: Double, h: Double, aim: FixtureAim?,
                            spec: FixtureSpec = FixtureSpec(), wall: Matrix3ww.Wall? = nil) -> FixtureBeam {
        let kind = FixtureAim.kind(type)
        // Ściana z paneli Matrix bez pałąków (u534): od razu w układzie elementu (wisząca — wierzch na wysokości elementu).
        if kind == "retro", spec.matrix != nil, let wall { return matrixWallBeam(wall, mount: mount) }
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let a = (aim ?? FixtureAim.defaults(kind)).clamped(kind)
        let cellsSpec = kind == "moving_head" ? nil : spec.cells
        let y = SIMD3<Double>(0, 1, 0)
        var origins: [SIMD3<Double>], dir: SIMD3<Double>, cells: [SIMD3<Double>]
        let radius: Double, aperture: Double
        switch kind {
        case "par":
            let f = parFrame(W, D, Hh, cellsSpec)
            let t = a.tilt * .pi / 180
            origins = [rotated(SIMD3(0, 0, Hh + 0.004), pivot: f.pivot, axis: y, angle: t)]
            dir = SIMD3(sin(t), 0, cos(t))
            cells = f.leds.map { rotated(SIMD3($0.x, $0.y, Hh + 0.004), pivot: f.pivot, axis: y, angle: t) }
            radius = f.r
            aperture = f.ring + f.r
        case "retro":
            if let portman = spec.portman {
                // Portman P1 / P2 EVO (u439): czoła komórek z rysunków producenta.
                let b = portmanBeam(portman, mount: mount, tilt: a.tilt)
                origins = b.origins
                dir = b.dir
                cells = b.cells
                radius = b.radius
                aperture = b.aperture
            } else if spec.matrix != nil {
                // Cameo Matrix Panel 3 WW (u532): diody w odbłyśnikach Ø 90 mm z rysunku producenta.
                let b = matrixBeam(a)
                origins = b.origins
                dir = b.dir
                cells = b.cells
                radius = b.radius
                aperture = b.aperture
            } else {
                let frame = retroFrame(W, Hh, FixtureSpec(cells: cellsSpec, layout: spec.layout))
                let cup = retroCup(D, frame.pod)
                let t = -a.tilt * .pi / 180
                let pivot = SIMD3<Double>(0, 0, Hh / 2)
                origins = [rotated(SIMD3(D / 2, 0, Hh / 2), pivot: pivot, axis: y, angle: t)]
                dir = rotated(SIMD3(1, 0, 0), pivot: SIMD3(0, 0, 0), axis: y, angle: t)
                cells = frame.centers.map { rotated(SIMD3(cup.bulbX, $0.x, $0.y), pivot: pivot, axis: y, angle: t) }
                radius = 0.6 * frame.pod
                aperture = 0.5 * Swift.min(W, Hh)
            }
        case "gobo" where spec.revue != nil:
            // Stairville RevueLED 150 Profile (u531): soczewka Ø 132 mm w otworze ramki filtra z instrukcji i zdjęć producenta.
            let b = revueBeam(a)
            origins = b.origins
            dir = b.dir
            cells = b.cells
            radius = b.radius
            aperture = b.aperture
        case "gobo":
            let f = projectorFrame(W, D, Hh)
            let t = -a.tilt * .pi / 180
            let front = rotated(SIMD3(D / 2 + 0.004, 0, f.zc), pivot: f.pivot, axis: y, angle: t)
            origins = [front]
            dir = rotated(SIMD3(1, 0, 0), pivot: SIMD3(0, 0, 0), axis: y, angle: t)
            cells = [front]
            radius = 0.76 * f.r
            aperture = 0.76 * f.r
        case "bar":
            let f = barFrame(W, D, Hh, cellsSpec)
            let t = a.tilt * .pi / 180
            let length = W / Double(f.segments)
            let face = f.top + 2 * barLens.rise
            // Belka pionowo (u533): układ jak w `bar` — z leżącej z → x, x → y, y → z.
            let upright = Bar.upright(mount)
            let lift = (upright == "stand" ? -1.0 : 1.0) * (W / 2 + Bar.knob)
            func at(_ p: SIMD3<Double>) -> SIMD3<Double> { upright != nil ? SIMD3(p.z - f.pivot.z, p.x, p.y + lift) : p }
            let pivot = at(f.pivot)
            let axis: SIMD3<Double> = upright != nil ? SIMD3(0, 0, 1) : y
            origins = (0..<f.segments).map { k in
                rotated(at(SIMD3(0, -W / 2 + (Double(k) + 0.5) * length, face)), pivot: pivot, axis: axis, angle: t)
            }
            dir = upright != nil ? SIMD3(cos(t), sin(t), 0) : SIMD3(sin(t), 0, cos(t))
            cells = f.centers.map { rotated(at(SIMD3(0, $0, face)), pivot: pivot, axis: axis, angle: t) }
            radius = f.lens
            aperture = Swift.min(length / 2, 0.2)
        case "moving_head" where spec.bsw != nil:
            // Stairville BSW-350 LED (u498): soczewka Ø 150 mm w czole głowicy z rysunku producenta.
            let b = bswBeam(a)
            origins = b.origins
            dir = b.dir
            cells = b.cells
            radius = b.radius
            aperture = b.aperture
        case "moving_head" where spec.beeEye != nil || spec.head != nil:
            // Claypaky A.leda B-EYE K10 (u470) i głowy ruchome z opisu (u499): czoło i soczewki z bryły.
            let b = spec.head.map { headModelBeam($0, a) } ?? beeEyeBeam(a)
            origins = b.origins
            dir = b.dir
            cells = b.cells
            radius = b.radius
            aperture = b.aperture
        default:
            let style = look == "cells" ? "cells" : "lens"
            let f = movingHeadFrame(style, W, D, Hh)
            let axis = headAxis(a.tilt)
            let rim = SIMD3<Double>(0, 0, f.zt) + axis * (f.lh / 2) + axis * 0.01
            let head = headCells(style, rim, axis, f.rh, headLeds(style, spec))
            let pan = a.pan * .pi / 180
            let z = SIMD3<Double>(0, 0, 1), o = SIMD3<Double>(0, 0, 0)
            origins = [rotated(rim, pivot: o, axis: z, angle: pan)]
            dir = rotated(axis, pivot: o, axis: z, angle: pan)
            cells = head.centers.map { rotated($0 + axis * 0.004, pivot: o, axis: z, angle: pan) }
            radius = head.radius
            aperture = style == "cells" ? 0.82 * f.rh : 0.72 * f.rh
        }
        if mount == "hanging" {
            let m = SIMD3<Double>(1, -1, -1)
            origins = origins.map { $0 * m }
            dir *= m
            cells = cells.map { $0 * m }
        }
        return FixtureBeam(origins: origins, dir: unit(dir), aperture: aperture, cells: cells, radius: radius)
    }
}

/// Gotowe modele z plików CAD producentów (jak `visualizationLibrary.ts` w CRM): głośniki ULTRA-X40 (zasoby `Meyer/`),
/// RCF ART 932-A i SUB 8004-AS (zasoby `RCF/`) oraz telewizor Sony FW-85BZ40L jako inny sprzęt (zasoby `Sony/`), w układzie
/// skrzyni (środek prostopadłościanu obejmującego w (0, 0, 0), x — przód, y — lewo, z — góra [m]).
enum SceneLibrary {
    /// Prostokąt szyby w układzie modelu: płaszczyzna x, od prawej (y0) do lewej (y1) strony modelu, od dołu (z0) do góry (z1).
    struct Screen { let x: Double, y0: Double, y1: Double, z0: Double, z1: Double }
    /// Plik w zasobach, rodzaj elementu sceny, wymiary modelu (głębokość, szerokość, wysokość) i szyba (telewizor);
    /// `built` — bryła zbudowana w kodzie z rysunków producenta, bez pliku (u441: QSC — `SceneStructures.qscMeshes`).
    struct Info {
        let folder: String, name: String, kind: SceneKind
        let d: Double, w: Double, h: Double
        var screen: Screen? = nil
        var built = false
    }

    static let files: [String: Info] = [
        "ULTRA-X40": Info(folder: "Meyer", name: "ULTRA-X40", kind: .speaker, d: 0.358, w: 0.318, h: 0.567),
        "ART-932-A": Info(folder: "RCF", name: "ART-932-A", kind: .speaker, d: 0.363, w: 0.37, h: 0.642),
        "SUB-8004-AS": Info(folder: "RCF", name: "SUB-8004-AS", kind: .speaker, d: 0.7, w: 0.5725, h: 0.715),
        // Szyba w ramce z pliku Sony: 1882,6 × 1063 mm, 2,1 mm za czołem ramki — tam grafika.
        "FW-85BZ40L": Info(folder: "Sony", name: "FW-85BZ40L", kind: .prop, d: 0.0717, w: 1.8986, h: 1.0886,
                           screen: Screen(x: 0.03373, y0: -0.9413, y1: 0.94129, z0: -0.52668, z1: 0.53632)),
        // u441: QSC K10.2, K12.2 i KS212C — bryły z rysunków producenta, bez pliku.
        "QSC-K10.2": Info(folder: "", name: "", kind: .speaker, d: 0.3, w: 0.32, h: 0.519, built: true),
        "QSC-K12.2": Info(folder: "", name: "", kind: .speaker, d: 0.35, w: 0.356, h: 0.602, built: true),
        "QSC-KS212C": Info(folder: "", name: "", kind: .speaker, d: 0.851, w: 0.394, h: 0.622, built: true),
        // u443: KS212C na boku — ta sama bryła położona na lewym boku; nie z karty, z ułożenia elementu (`SceneSpeakerLay.laid`).
        "QSC-KS212C-side": Info(folder: "", name: "", kind: .speaker, d: 0.851, w: 0.622, h: 0.3943, built: true),
    ]

    /// ULTRA-X40 — model Meyer w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40 (nie zastępczy `proxy`);
    /// ART 932-A — marka RCF i model ART 932/912 (ta sama obudowa); SUB 8004-AS — marka RCF i model SUB 8004;
    /// FW-85BZ40L — marka Sony i model 85BZ40L (albo 85BZ30L — ta sama obudowa); QSC K10.2 / K12.2 / KS212C — marka QSC
    /// i model (`SceneStructures.qscModel`, u441). Tylko dla elementu rodzaju `kind`.
    static func model(_ entry: SceneCatalogEntry?, kind: SceneKind = .speaker) -> String? {
        guard let entry, let found = match(entry), files[found]?.kind == kind else { return nil }
        return found
    }

    private static func match(_ entry: SceneCatalogEntry) -> String? {
        let meyer = (entry.mapp?["model"] ?? "").trimmingCharacters(in: .whitespaces).uppercased()
            .replacingOccurrences(of: #"\s+"#, with: "-", options: .regularExpression)
        if meyer.hasPrefix("ULTRA-X40") { return "ULTRA-X40" }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)".uppercased()
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: .regularExpression) != nil }
        if has("MEYER") && has(#"ULTRA[\s-]*X\s*-?40"#) { return "ULTRA-X40" }
        if has(#"\bRCF\b"#) && has(#"ART[\s-]*9[13]2"#) { return "ART-932-A" }
        if has(#"\bRCF\b"#) && has(#"SUB[\s-]*8004"#) { return "SUB-8004-AS" }
        if has(#"\bSONY\b"#) && has(#"85[\s-]*BZ[34]0[\s-]*L"#) { return "FW-85BZ40L" }
        return SceneStructures.qscModel(text)
    }

    private static var cache: [String: [MeyerMesh]] = [:]
    /// Siatki modelu z zasobów aplikacji (pierwsza — korpus); pusta lista — brak pliku (kompilacja bez zasobów). Bryły QSC (u441)
    /// — z `SceneStructures.qscMeshes`.
    static func meshes(_ model: String) -> [MeyerMesh] {
        if let found = cache[model] { return found }
        var made: [MeyerMesh] = []
        if files[model]?.built == true {
            made = SceneStructures.qscMeshes(model)
        } else if let file = files[model],
                  let url = Bundle.main.url(forResource: file.name, withExtension: "glb", subdirectory: file.folder),
                  let data = try? Data(contentsOf: url) {
            made = SceneMeyer.parseGlb(data, kind: model, prefix: "library") ?? []
        }
        cache[model] = made
        return made
    }

    /// Część dla klucza `library:<model>:<numer>`.
    static func mesh(forKey key: String) -> MeyerMesh? {
        let parts = key.split(separator: ":")
        guard parts.count == 3, parts[0] == "library", let index = Int(parts[2]) else { return nil }
        let list = meshes(String(parts[1]))
        return list.indices.contains(index) ? list[index] : nil
    }
}

// MARK: Głośniki QSC (u441)

/// QSC K10.2, K12.2 i subwoofer KS212C — bryły z rysunków producenta (jak `visualizationQsc.ts` w CRM i `qsc_parts`
/// w `mavinci_cad/structures.py`; te same dane i kolejność części). Rysunek [mm]: x — w lewo od środka obrysu, y — od frontu
/// do tyłu, z — od podłogi; siatka: x — w przód, y — w lewo, z — w górę [m], wysokość od środka, w poziomie (0, 0) — oś gniazda
/// sztycy (K.2 — pionowe gniazdo w spodzie, KS212C — M20 na wierzchu). Siatki dostaje `SceneLibrary` (klucze `library:<model>:<n>`).
extension SceneStructures {
    /// Kolory: ABS i sklejka QSC w czerni RAL 9011, maskownica stalowa, odlewy, guma, moduł wzmacniacza.
    enum Qsc {
        static let body = "#1c1c1c", grille = "#303235", cast = "#26272a", metal = "#2e3033", rubber = "#111112", hole = "#070707"
        static let badge = "#0d0d0e", logo = "#7a7e83", led = "#4cc3ea", module = "#141516", panel = "#202226"
        static let heatsink = "#18191b", lcd = "#2f4c7a", baffle = "#232426", flange = "#151617", caster = "#3b3d41"
        static let wheel = "#121213"
    }

    /// Model QSC z tekstu karty: marka QSC i model K10.2, K12.2 albo KS212C.
    static func qscModel(_ text: String) -> String? {
        let t = text.uppercased()
        func has(_ pattern: String) -> Bool { t.range(of: pattern, options: .regularExpression) != nil }
        guard has(#"\bQSC\b"#) else { return nil }
        if has(#"\bKS[\s-]*212[\s-]*C\b"#) { return "QSC-KS212C" }
        if has(#"\bK[\s-]*12\.2\b"#) { return "QSC-K12.2" }
        if has(#"\bK[\s-]*10\.2\b"#) { return "QSC-K10.2" }
        return nil
    }

    /// KS212C na boku (u443, instrukcja QSC KS Series, jak `QSC_KS_SIDE` w CRM): leży na lewym boku — na nóżkach (8,1 mm), prawy
    /// bok z gniazdami na nóżki i gniazdem M20 u góry; w stosie (najwyżej 2) nóżki skrzyni wyżej wchodzą w gniazda skrzyni niżej, więc
    /// skok stosu to szerokość skrzyni bez nóżek (386,2 mm; głębokości gniazd rysunek nie podaje — przyjęte na całe nóżki). Na boku
    /// 394,3 mm.
    static let qscKsSide = (height: (2 * 193.1 + 8.1) / 1000, pitch: 2 * 193.1 / 1000, max: 2)

    /// Bryła KS212C położona na lewym boku (jak `laid` w CRM): obrót wokół osi x (lewy bok w dół: y → −z, z → y), w poziomie (0, 0)
    /// w osi gniazda M20 prawego boku (446,9 mm od frontu, 317,8 mm nad podłogą), wysokość od środka między spodem nóżek a prawym bokiem.
    private static func qscLaid(_ meshes: [MeyerMesh]) -> [MeyerMesh] {
        let sx = (449.4 - 446.9) / 1000, sy = (317.8 - 622.0 / 2) / 1000, sz = -8.1 / 2000
        return meshes.map { mesh -> MeyerMesh in
            MeyerMesh(key: mesh.key, color: mesh.color,
                      positions: mesh.positions.map { SIMD3($0.x - sx, $0.z - sy, -$0.y - sz) },
                      normals: mesh.normals.map { SIMD3($0.x, $0.z, -$0.y) })
        }
    }

    /// Siatki modelu QSC (pierwsza — korpus), klucze `library:<model>:<numer>`; inny model — pusta lista.
    static func qscMeshes(_ model: String) -> [MeyerMesh] {
        let prefix = "library:\(model)"
        switch model {
        case "QSC-KS212C-side": return qscLaid(qscKs(prefix))
        case "QSC-KS212C": return qscKs(prefix)
        case "QSC-K12.2": return qscK2(qscK12, prefix)
        case "QSC-K10.2": return qscK2(qscK10, prefix)
        default: return []
        }
    }

    /// Wnęka uchwytu na wierzchu: x0 < x < x1, od y0 do tyłu, dno na wysokości z [mm].
    fileprivate struct QscRecess {
        let x0: Double, x1: Double, y0: Double, z: Double
    }

    /// Obrys z góry (przód, tył — x rosnąco), profil z boku (wierzch, spód — y rosnąco), dodatkowe przekroje i głębokości,
    /// wnęka, ścięcie krawędzi przy bokach (KS212C) i maskownica (x0, x1, z0, z1) [mm].
    fileprivate struct QscBody {
        let front: [SIMD2<Double>], rear: [SIMD2<Double>], top: [SIMD2<Double>], bottom: [SIMD2<Double>]
        let cuts: [Double], depths: [Double]
        let recess: QscRecess?
        let chamfer: Double
        let grille: [Double]?
    }

    /// K10.2 / K12.2: korpus, wysokość, oś gniazda (x, y), odlew uchwytu (x0, x1, y0, y1, wx0, wx1, wy0, wy1, z0, z1), M10 (x, y),
    /// M8 (y, z), nóżki (x, y, r), logo (x0, x1, z0, z1; płytka y0, y1), tył po obrysie (x0, x1, z0, z1), uchwyt boczny
    /// (x, z0, z1) i nóżki monitorowe (x, z0, z1) na skosie.
    fileprivate struct QscK2 {
        let body: QscBody
        let height: Double
        let socket: SIMD2<Double>
        let bar: [Double]
        let m10: [SIMD2<Double>]
        let m8: SIMD2<Double>
        let feet: [SIMD3<Double>]
        let badge: [Double], logo: [Double], led: [Double]
        let badgeY: SIMD2<Double>
        let module: [Double], panel: [Double], heatsink: [Double]
        let lcd: [Double], pocket: [Double]
        let handle: SIMD3<Double>
        let bevelFeet: [SIMD3<Double>]
    }

    fileprivate static func pairs(_ v: [Double]) -> [SIMD2<Double>] {
        stride(from: 0, to: v.count - 1, by: 2).map { SIMD2(v[$0], v[$0 + 1]) }
    }

    fileprivate static func triples(_ v: [Double]) -> [SIMD3<Double>] {
        stride(from: 0, to: v.count - 2, by: 3).map { SIMD3(v[$0], v[$0 + 1], v[$0 + 2]) }
    }

    fileprivate static let qscK10 = QscK2(
        body: QscBody(
            front: pairs([
                -160, 40.8, -158, 32.1, -154.2, 23.2, -147.6, 13.9, -138.6, 6.2, -126, 0,
                -106.2, 2.1, -85.4, 3.9, -63.6, 5.2, -41.4, 6.2, -19, 6.8, 3.8, 6.9,
                22.6, 6.8, 62.4, 5.2, 83.2, 3.9, 125.2, 0, 133.8, 4.2, 139, 7.5,
                146.4, 13.6, 150, 17.7, 153.4, 23, 156, 28.6, 158, 35, 159, 40.3,
            ]),
            rear: pairs([
                -160, 41.2, -149, 171.2, -145.4, 200.3, -143.4, 206.6, -141.8, 208.7, -139, 211.1,
                -16.6, 297, -12.2, 299.2, -7.2, 300, 109.6, 300, 112.6, 299.7, 115, 299,
                117.4, 297.7, 119.6, 295.9, 121.4, 293.7, 122.6, 291.5, 126.2, 275.5, 131, 267.1,
                133, 262.3, 134.6, 256.7, 143, 206.4, 147.4, 171.2, 151.2, 136, 159, 43.3,
            ]),
            top: pairs([
                0, 512.8, 1.8, 516.9, 6.2, 518.6, 43, 518, 263.2, 511.4, 271.6, 510.8,
                277.5, 509.5, 282.8, 507.5, 287.4, 504.9, 291.2, 501.7, 294, 497.9, 296, 494.7,
                297.8, 489.7, 298.8, 485.9, 299.4, 482.5, 300, 474.7,
            ]),
            bottom: pairs([
                0, 8.8, 1.8, 4.6, 149.6, 6.2, 205, 7.6, 252.1, 9.2, 253.5, 4,
                255, 1.3, 291.6, 1.3, 293, 2.8, 298.2, 12.8, 299.4, 15.9, 300, 17.3,
            ]),
            cuts: [-154.65, 153.35, -49.5, -49.49, 60.49, 60.5], depths: [76.99, 77],
            recess: QscRecess(x0: -49.5, x1: 60.5, y0: 77, z: 455), chamfer: 0, grille: [-154.65, 153.35, 9.7, 511.6]),
        height: 519, socket: SIMD2(4, 174.1),
        bar: [-78.5, 87.6, 130, 166, -47.3, 56.7, 137.5, 158.7, 499, 517.2],
        m10: pairs([-127.6, 64.1, 126.5, 64.5]), m8: SIMD2(143.9, 268.5),
        feet: triples([-120, 51.5, 12.5, 120, 51.5, 12.5]),
        badge: [-39.45, 39.25, 10, 45], logo: [-27.65, 27.65, 26.3, 36.8], led: [-3.55, 3.65, 22.2, 25.2],
        badgeY: SIMD2(3.5, 8.5),
        module: [-36, 105, 25, 379], panel: [-33, 99, 31, 228], heatsink: [-6, 85, 236, 365],
        lcd: [31, 79, 185, 211], pocket: [-143, -45, 199.5, 314.6],
        handle: SIMD3(-111.2, 177, 337),
        bevelFeet: triples([-122.9, 454.5, 478.4, -122.9, 14, 37.9, -34, 358.4, 378.7, -32.9, 28, 52])
    )
    fileprivate static let qscK12 = QscK2(
        body: QscBody(
            front: pairs([
                -178.1, 47.8, -175.9, 37.6, -171.7, 27.3, -164.3, 16.2, -154.3, 7.3, -140.3, 0,
                -96.7, 4.5, -51.5, 7.3, -4.7, 8.3, 42.9, 7.4, 91.3, 4.7, 140.3, 0,
                149.7, 4.9, 154.9, 8.3, 163.9, 15.9, 167.9, 20.7, 171.5, 26.6, 174.5, 33.3,
                176.7, 40.4, 177.9, 47.2,
            ]),
            rear: pairs([
                -178.1, 48.1, -165.9, 199.1, -161.7, 234.6, -159.5, 241.1, -157.7, 243.6, -154.7, 246.3,
                -18.1, 346.6, -13.1, 349.1, -7.7, 350, 122.9, 350, 125.9, 349.7, 128.9, 348.7,
                131.5, 347.3, 133.7, 345.5, 135.7, 343, 137.3, 339.9, 141.7, 320.2, 146.7, 311.4,
                148.7, 306.5, 150.7, 299.2, 159.9, 241.6, 165.1, 198.2, 169.3, 157.4, 177.9, 50.1,
            ]),
            top: pairs([
                0, 596.5, 0.7, 598.1, 1.3, 599.5, 2.3, 600.6, 3.5, 601.6, 5, 602.1,
                6.6, 602.3, 42.5, 601.7, 51.2, 601.5, 305.9, 593.3, 310.5, 593, 317, 592.3,
                322.4, 591, 330.3, 588.1, 336.7, 583.8, 341.3, 579.2, 345.4, 573, 347.5, 567.5,
                348.9, 557.9, 350, 548.7,
            ]),
            bottom: pairs([
                0, 10.7, 0.9, 8.4, 2.3, 6.5, 4.3, 5.2, 38.3, 5.4, 301.4, 13.2,
                303.7, 5.5, 304.6, 3.2, 306.1, 2.8, 341.1, 2.9, 342.2, 3.9, 342.8, 5.3,
                348.4, 16.9, 349.3, 18.9, 350, 21.4,
            ]),
            cuts: [-172.9, 172.7, -53.5, -53.49, 67.99, 68], depths: [88.99, 89],
            recess: QscRecess(x0: -53.5, x1: 68, y0: 89, z: 538.7), chamfer: 0, grille: [-172.9, 172.7, 11.2, 594.5]),
        height: 602, socket: SIMD2(4.9, 203.1),
        bar: [-77.3, 89.1, 153.2, 189.3, -46.6, 56, 160.3, 182, 581, 599.8],
        m10: pairs([-130.7, 66.3, 129.9, 64.8]), m8: SIMD2(172.8, 287.5),
        feet: triples([-130.2, 53, 11.5, 130.2, 53, 11.5]),
        badge: [-39.4, 39.4, 11.2, 47.1], logo: [-27.7, 27.7, 27.6, 39.1], led: [-3.6, 3.6, 24.5, 27.5],
        badgeY: SIMD2(4.5, 9.5),
        module: [-17.1, 123.9, 25, 379], panel: [-14.1, 117.9, 31, 228], heatsink: [12.9, 103.9, 236, 365],
        lcd: [49.9, 97.9, 185, 211], pocket: [-154, -60.5, 215.5, 330.6],
        handle: SIMD3(-126.5, 193, 353),
        bevelFeet: triples([-138.6, 534, 558, -138.6, 14, 38, -35.5, 533, 557, -35.5, 358.4, 378.7, -35.5, 28, 52])
    )
    fileprivate static let qscKsBody = QscBody(
        front: pairs([-193.1, 15, -178.1, 0, 178.1, 0, 193.1, 15]),
        rear: pairs([-193.1, 726.7, -178.1, 741.7, 178.1, 741.7, 193.1, 726.7]),
        top: pairs([0, 604.4, 15, 619.4, 726.7, 619.4, 741.7, 604.4]),
        bottom: pairs([0, 30.2, 15, 15.2, 726.7, 15.2, 741.7, 30.2]),
        cuts: [0], depths: [], recess: nil, chamfer: 15, grille: nil
    )
    /// Płyta frontu KS212C (owal; połowa obrysu, x ≥ 0, od góry do dołu).
    fileprivate static let qscKsBaffle = pairs([
        0, 578.8, 33, 578.2, 57.5, 576, 79, 572.5, 93, 567, 104, 560.5,
        113, 552.5, 121.5, 542, 126, 532, 129, 526, 131, 514, 133.5, 484,
        137, 445, 140, 380, 140.5, 331, 140.5, 300, 138.5, 259, 136.7, 219,
        134, 177, 131, 148, 128.7, 136, 123.7, 124, 116.5, 113.3, 110.5, 108,
        101, 100.5, 91.5, 95, 78.7, 90.5, 58, 86.2, 33, 84.2, 0, 83.6,
    ])

    /// Wartość łamanej (pary rosnąco po pierwszej współrzędnej) w punkcie `a`; poza zakresem — wartość skrajna.
    fileprivate static func qscAlong(_ line: [SIMD2<Double>], _ a: Double) -> Double {
        if a <= line[0].x { return line[0].y }
        for i in 1..<line.count {
            let b1 = line[i]
            if a <= b1.x {
                let b0 = line[i - 1]
                return b1.x - b0.x < 1e-9 ? b1.y : b0.y + (b1.y - b0.y) * (a - b0.x) / (b1.x - b0.x)
            }
        }
        return line[line.count - 1].y
    }

    /// Wartości rosnąco, bez powtórzeń.
    fileprivate static func qscUniq(_ values: [Double]) -> [Double] {
        var out: [Double] = []
        for v in values.sorted() {
            if let last = out.last, v - last <= 1e-9 { continue }
            out.append(v)
        }
        return out
    }

    /// Odcinek łamanej obejmujący `x` (indeks początku).
    fileprivate static func qscSegmentAt(_ line: [SIMD2<Double>], _ x: Double) -> Int {
        for i in 0..<(line.count - 1) where x >= line[i].x && x <= line[i + 1].x { return i }
        return x < line[0].x ? 0 : line.count - 2
    }

    /// Kierunek odcinka łamanej i normalna na zewnątrz obrysu tylnego (w rzucie).
    fileprivate static func qscSegmentFrame(_ line: [SIMD2<Double>], _ i: Int) -> (SIMD2<Double>, SIMD2<Double>) {
        let dx = line[i + 1].x - line[i].x, dy = line[i + 1].y - line[i].y
        let h = (dx * dx + dy * dy).squareRoot()
        let len = h > 0 ? h : 1
        return (SIMD2(dx / len, dy / len), SIMD2(-dy / len, dx / len))
    }

    /// Rysunek [mm] → układ modelu [m] (oś gniazda w (0, 0), wysokość od środka).
    fileprivate struct QscDraw {
        let ox: Double, oy: Double, oz: Double

        func p(_ x: Double, _ y: Double, _ z: Double) -> SIMD3<Double> {
            SIMD3((oy - y) / 1000, (x - ox) / 1000, (z - oz) / 1000)
        }

        func p(_ v: SIMD3<Double>) -> SIMD3<Double> { p(v.x, v.y, v.z) }

        func d(_ x: Double, _ y: Double, _ z: Double) -> SIMD3<Double> { SIMD3(-y, x, z) }

        /// Wielokąt płaski (punkty w kolejności przeciwnej do wskazówek zegara patrząc z zewnątrz); zdegenerowany — pominięty.
        func quad(_ piece: Piece, _ pts: [SIMD3<Double>]) {
            func same(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> Bool { abs(a.x - b.x) + abs(a.y - b.y) + abs(a.z - b.z) < 1e-9 }
            var q: [SIMD3<Double>] = []
            for v in pts {
                if let last = q.last, same(v, last) { continue }
                q.append(v)
            }
            while q.count > 1, same(q[0], q[q.count - 1]) { q.removeLast() }
            guard q.count >= 3 else { return }
            var nx = 0.0, ny = 0.0, nz = 0.0
            for i in q.indices {
                let a = q[i], b = q[(i + 1) % q.count]
                nx += (a.y - b.y) * (a.z + b.z)
                ny += (a.z - b.z) * (a.x + b.x)
                nz += (a.x - b.x) * (a.y + b.y)
            }
            let len = (nx * nx + ny * ny + nz * nz).squareRoot()
            guard len >= 1e-6 else { return }
            piece.flat(q.map { p($0) }, SIMD3(-ny / len, nx / len, nz / len))
        }

        func box(_ piece: Piece, _ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, _ z0: Double, _ z1: Double) {
            let a = p(x0, y1, z0), b = p(x1, y0, z1)
            piece.box(a.x, b.x, a.y, b.y, a.z, b.z)
        }

        func cyl(_ piece: Piece, _ a: SIMD3<Double>, _ b: SIMD3<Double>, _ r: Double, _ sides: Int) {
            piece.frustum(p(a), p(b), r / 1000, r / 1000, sides)
        }

        /// Graniastosłup z wielokąta wypukłego (x, z) od głębokości y0 do y1 (y0 < y1).
        func prismY(_ piece: Piece, _ poly: [SIMD2<Double>], _ y0: Double, _ y1: Double) {
            let n = Double(poly.count)
            let cx = poly.map(\.x).reduce(0, +) / n, cz = poly.map(\.y).reduce(0, +) / n
            for i in poly.indices {
                let a = poly[i], b = poly[(i + 1) % poly.count]
                let mx = (a.x + b.x) / 2 - cx, mz = (a.y + b.y) / 2 - cz
                let h = (mx * mx + mz * mz).squareRoot()
                let len = h > 0 ? h : 1
                piece.flat([p(a.x, y0, a.y), p(b.x, y0, b.y), p(b.x, y1, b.y), p(a.x, y1, a.y)], d(mx / len, 0, mz / len))
            }
            piece.flat(poly.map { p($0.x, y0, $0.y) }, d(0, -1, 0))
            piece.flat(poly.map { p($0.x, y1, $0.y) }, d(0, 1, 0))
        }

        /// Nakładka na tylnym obrysie od x0 do x1, od z0 do z1 (`r`), odsunięta o `off` na zewnątrz.
        func rearDecal(_ piece: Piece, _ rear: [SIMD2<Double>], _ r: [Double], _ off: Double) {
            let x0 = r[0], x1 = r[1], z0 = r[2], z1 = r[3]
            let xs = SceneStructures.qscUniq([x0, x1] + rear.map(\.x).filter { $0 > x0 && $0 < x1 })
            for i in 0..<Swift.max(0, xs.count - 1) {
                let xa = xs[i], xb = xs[i + 1]
                let ya = SceneStructures.qscAlong(rear, xa), yb = SceneStructures.qscAlong(rear, xb)
                let len = ((xb - xa) * (xb - xa) + (yb - ya) * (yb - ya)).squareRoot()
                if len < 1e-9 { continue }
                let nx = -(yb - ya) / len, ny = (xb - xa) / len
                let ax = xa + nx * off, ay = ya + ny * off, bx = xb + nx * off, by = yb + ny * off
                quad(piece, [SIMD3(ax, ay, z0), SIMD3(ax, ay, z1), SIMD3(bx, by, z1), SIMD3(bx, by, z0)])
            }
        }

        /// Belka pionowa na tylnym obrysie przy x (od z0 do z1): hw wzdłuż obrysu, hh na zewnątrz, środek odsunięty o `off`.
        func rearBeam(_ piece: Piece, _ rear: [SIMD2<Double>], _ x: Double, _ z0: Double, _ z1: Double,
                      _ hw: Double, _ hh: Double, _ off: Double) {
            let (t, n) = SceneStructures.qscSegmentFrame(rear, SceneStructures.qscSegmentAt(rear, x))
            let y = SceneStructures.qscAlong(rear, x)
            let cx = x + n.x * off, cy = y + n.y * off
            piece.beam(p(cx, cy, z0), p(cx, cy, z1), hw / 1000, hh / 1000, d(t.x, t.y, 0))
        }
    }

    /// Przekrój korpusu przy x: punkty wierzchu i spodu na tych samych głębokościach.
    fileprivate struct QscSlice {
        let x: Double
        let top: [SIMD3<Double>]
        let bot: [SIMD3<Double>]
    }

    /// Korpus: przekroje x z obrysu z góry, w każdym profil z boku (wierzch, spód) między przodem a tyłem obrysu.
    fileprivate static func qscBody(_ d: QscDraw, _ body: Piece, _ grille: Piece?, _ b: QscBody) {
        let xs = qscUniq(b.front.map(\.x) + b.rear.map(\.x) + b.cuts)
        let x0 = xs[0], x1 = xs[xs.count - 1]
        let ds = qscUniq(b.top.map(\.x) + b.bottom.map(\.x) + b.depths)
        func edge(_ x: Double) -> Double { b.chamfer > 0 ? Swift.max(0, b.chamfer - Swift.min(x - x0, x1 - x)) : 0 }
        func zt(_ x: Double, _ y: Double) -> Double {
            var z = qscAlong(b.top, y)
            if let r = b.recess, x > r.x0, x < r.x1, y >= r.y0 { z = Swift.min(z, r.z) }
            return z - edge(x)
        }
        func zb(_ x: Double, _ y: Double) -> Double { qscAlong(b.bottom, y) + edge(x) }
        var slices: [QscSlice] = []
        for x in xs {
            let yf = qscAlong(b.front, x)
            let yr = Swift.max(yf, qscAlong(b.rear, x))
            let ys = [yf] + ds.map { Swift.min(yr, Swift.max(yf, $0)) } + [yr]
            slices.append(QscSlice(x: x, top: ys.map { SIMD3(x, $0, zt(x, $0)) }, bot: ys.map { SIMD3(x, $0, zb(x, $0)) }))
        }
        let k = slices[0].top.count
        func level(_ s: QscSlice, _ z: Double) -> SIMD3<Double> {
            SIMD3(s.bot[0].x, s.bot[0].y, Swift.min(s.top[0].z, Swift.max(s.bot[0].z, z)))
        }
        for j in 0..<(slices.count - 1) {
            let a = slices[j], c = slices[j + 1]
            for i in 0..<(k - 1) {
                d.quad(body, [a.top[i], c.top[i], c.top[i + 1], a.top[i + 1]])
                d.quad(body, [a.bot[i], a.bot[i + 1], c.bot[i + 1], c.bot[i]])
            }
            if let g = b.grille, let grille, a.x >= g[0] - 1e-9, c.x <= g[1] + 1e-9 {
                let a0 = level(a, g[2]), a1 = level(a, g[3]), c0 = level(c, g[2]), c1 = level(c, g[3])
                d.quad(body, [a.bot[0], c.bot[0], c0, a0])
                d.quad(grille, [a0, c0, c1, a1])
                d.quad(body, [a1, c1, c.top[0], a.top[0]])
            } else {
                d.quad(body, [a.bot[0], c.bot[0], c.top[0], a.top[0]])
            }
            d.quad(body, [a.bot[k - 1], a.top[k - 1], c.top[k - 1], c.bot[k - 1]])
        }
        let first = slices[0], last = slices[slices.count - 1]
        for i in 0..<(k - 1) {
            d.quad(body, [first.bot[i], first.top[i], first.top[i + 1], first.bot[i + 1]])
            d.quad(body, [last.bot[i], last.bot[i + 1], last.top[i + 1], last.top[i]])
        }
    }

    /// Punkt na boku obrysu (x > 0 dla `sign` 1, x < 0 dla −1) na głębokości y i normalna na zewnątrz.
    fileprivate static func qscSideAt(_ rear: [SIMD2<Double>], _ y: Double, _ sign: Double) -> (Double, SIMD2<Double>) {
        for i in 0..<(rear.count - 1) {
            let a = rear[i], b = rear[i + 1]
            if sign * a.x > 0, sign * b.x > 0, (a.y - y) * (b.y - y) <= 0, abs(b.y - a.y) > 1e-9 {
                return (a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), qscSegmentFrame(rear, i).1)
            }
        }
        return (sign * (rear.map { abs($0.x) }.max() ?? 0), SIMD2(sign, 0))
    }

    fileprivate static func qscK2(_ spec: QscK2, _ prefix: String) -> [MeyerMesh] {
        let parts = Pieces(prefix)
        let body = parts.of(Qsc.body)
        let grille = parts.of(Qsc.grille)
        let d = QscDraw(ox: spec.socket.x, oy: spec.socket.y, oz: spec.height / 2)
        let b = spec.body
        qscBody(d, body, grille, b)

        // Odlew uchwytu na wierzchu: końce na wierzchu obok wnęki, środek nad wnęką (węższy).
        let cast = parts.of(Qsc.cast)
        let bar = spec.bar
        d.box(cast, bar[0], bar[4], bar[2], bar[3], bar[8], bar[9])
        d.box(cast, bar[5], bar[1], bar[2], bar[3], bar[8], bar[9])
        d.box(cast, bar[4], bar[5], bar[6], bar[7], bar[8], bar[9])

        // Punkty M10 na wierzchu i M8 na bokach.
        let metal = parts.of(Qsc.metal)
        let hole = parts.of(Qsc.hole)
        for m in spec.m10 {
            let top = qscAlong(b.top, m.y)
            d.cyl(metal, SIMD3(m.x, m.y, top - 1.5), SIMD3(m.x, m.y, top + 0.8), 13, 20)
        }
        for sign in [-1.0, 1.0] {
            let (x, n) = qscSideAt(b.rear, spec.m8.x, sign)
            let y = spec.m8.x, z = spec.m8.y
            d.cyl(metal, SIMD3(x - n.x * 1.5, y - n.y * 1.5, z), SIMD3(x + n.x * 1, y + n.y * 1, z), 15.5, 20)
            d.cyl(hole, SIMD3(x, y, z), SIMD3(x + n.x * 1.3, y + n.y * 1.3, z), 6, 12)
        }

        // Nóżki pod frontem; płytka logo z napisem i diodą na maskownicy.
        let rubber = parts.of(Qsc.rubber)
        for f in spec.feet {
            d.cyl(rubber, SIMD3(f.x, f.y, 0), SIMD3(f.x, f.y, qscAlong(b.bottom, f.y) + 0.5), f.z, 16)
        }
        let y0 = spec.badgeY.x, y1 = spec.badgeY.y
        d.box(parts.of(Qsc.badge), spec.badge[0], spec.badge[1], y0, y1, spec.badge[2], spec.badge[3])
        d.box(parts.of(Qsc.logo), spec.logo[0], spec.logo[1], y0 - 0.3, y0 + 0.5, spec.logo[2], spec.logo[3])
        d.box(parts.of(Qsc.led), spec.led[0], spec.led[1], y0 - 0.3, y0 + 0.5, spec.led[2], spec.led[3])

        // Tył: moduł wzmacniacza (panel, radiator, wyświetlacz), wnęka i odlew uchwytu na skosie, nóżki monitorowe.
        d.rearDecal(parts.of(Qsc.module), b.rear, spec.module, 0.6)
        d.rearDecal(parts.of(Qsc.panel), b.rear, spec.panel, 1)
        d.rearDecal(parts.of(Qsc.heatsink), b.rear, spec.heatsink, 1)
        d.rearDecal(parts.of(Qsc.lcd), b.rear, spec.lcd, 1.4)
        d.rearDecal(hole, b.rear, spec.pocket, 0.6)
        d.rearBeam(cast, b.rear, spec.handle.x, spec.handle.y, spec.handle.z, 13.75, 8, -6)
        for f in spec.bevelFeet { d.rearBeam(rubber, b.rear, f.x, f.y, f.z, 15, 3, 2) }
        return parts.done().map(\.mesh)
    }

    /// Prostokąt zaokrąglony (x, z) — środek, połowy boków, promień; łuki po 4 odcinki.
    fileprivate static func qscRounded(_ cx: Double, _ cz: Double, _ hw: Double, _ hh: Double, _ r: Double) -> [SIMD2<Double>] {
        var out: [SIMD2<Double>] = []
        let corners: [SIMD3<Double>] = [SIMD3(hw - r, hh - r, 0), SIMD3(-(hw - r), hh - r, 90), SIMD3(-(hw - r), -(hh - r), 180),
                                        SIMD3(hw - r, -(hh - r), 270)]
        for c in corners {
            for k in 0...4 {
                let a = (c.z + Double(k) * 90 / 4) * .pi / 180
                out.append(SIMD2(cx + c.x + r * cos(a), cz + c.y + r * sin(a)))
            }
        }
        return out
    }

    fileprivate static func qscKs(_ prefix: String) -> [MeyerMesh] {
        let parts = Pieces(prefix)
        let body = parts.of(Qsc.body)
        let d = QscDraw(ox: 0, oy: 449.4, oz: 311)
        qscBody(d, body, nil, qscKsBody)
        let back = 741.7

        // Front: płyta (owal), kołnierze i otwory, logo pod płytą.
        let half = qscKsBaffle
        let outline = Array(half.reversed()) + half.dropFirst().dropLast().map { SIMD2(-$0.x, $0.y) }
        d.prismY(parts.of(Qsc.baffle), outline, -0.4, 0.5)
        let flange = parts.of(Qsc.flange)
        let hole = parts.of(Qsc.hole)
        for z in [493.7, 170.4] {
            d.prismY(flange, qscRounded(0, z, 101.5, 55, 40), -1.6, -0.2)
            d.prismY(hole, qscRounded(0, z, 88, 41.2, 30), -1.9, -1.4)
        }
        for z in [518.7, 108.8] {
            d.prismY(flange, qscRounded(0, z, 105, 66, 45), back - 0.5, back + 1.5)
            d.prismY(hole, qscRounded(0, z, 88, 50, 35), back + 1.3, back + 1.8)
        }
        d.box(parts.of(Qsc.badge), -37.2, 37.2, -0.8, 0.5, 43.8, 74.5)
        d.box(parts.of(Qsc.logo), -22, 22, -1.1, -0.6, 53, 65)

        // Wierzch: płyta uchwytów z dwoma otworami, płyta gniazda M20 z otworem.
        let cast = parts.of(Qsc.cast)
        let top = 621.1
        d.box(cast, -76.9, 76.9, 169.4, 373.6, 617, top)
        for g in [SIMD2(191.1, 263.1), SIMD2(279.1, 352.1)] { d.box(hole, -50, 50, g.x, g.y, top - 0.5, top + 0.2) }
        d.box(cast, -54, 54, 395.4, 503.4, 617, top)
        d.cyl(hole, SIMD3(0, 449.4, top - 0.5), SIMD3(0, 449.4, top + 0.2), 11.8, 20)

        // Nóżki na spodzie, nóżki na lewym boku, gniazda na nóżki i M20 na prawym boku.
        let rubber = parts.of(Qsc.rubber)
        let side = 193.1
        let footY = [SIMD2(20.1, 62.3), SIMD2(679.1, 721.6)]
        let sideZ = [SIMD2(35.0, 76.5), SIMD2(558.1, 599.7)]
        for x in [-152.7, 152.7] {
            for y in footY { d.box(rubber, x - 20, x + 20, y.x, y.y, 0, 15.7) }
        }
        for y in footY {
            for z in sideZ {
                d.box(rubber, side - 0.5, side + 8.1, y.x, y.y, z.x, z.y)
                d.box(hole, -side - 0.4, -side + 0.5, y.x, y.y, z.x, z.y)
            }
        }
        d.box(cast, -side - 1.5, -side + 2, 393.1, 500.6, 264.9, 370.6)
        d.cyl(hole, SIMD3(-side - 1.8, 446.9, 317.8), SIMD3(-side - 1, 446.9, 317.8), 11.8, 20)

        // Tył: moduł (panel, wyświetlacz), listwy ochronne, kółka.
        d.box(parts.of(Qsc.module), -139.9, 143.4, back - 0.5, back + 1.5, 196.4, 384.6)
        d.box(parts.of(Qsc.panel), -122, 124, back + 1.4, back + 2, 205, 376)
        d.box(parts.of(Qsc.lcd), -29, 7, back + 1.9, back + 2.4, 316, 339)
        let metal = parts.of(Qsc.metal)
        for r in [SIMD2(137, 160.6), SIMD2(-156.8, -133.2)] { d.box(metal, r.x, r.y, back - 0.5, back + 11.1, 147.8, 473.4) }
        let caster = parts.of(Qsc.caster)
        let wheel = parts.of(Qsc.wheel)
        let casterZ = [SIMD3(44.3, 34.7, 129.2), SIMD3(505.2, 495.6, 590.1)]
        for x in [-138.3, 138.3] {
            for c in casterZ {
                let z = c.x
                d.box(caster, x - 33.6, x + 33.6, back - 0.5, back + 4.3, c.y, c.z)
                d.box(caster, x - 19, x - 16, back + 4.3, 826, z - 12, z + 40)
                d.box(caster, x + 16, x + 19, back + 4.3, 826, z - 12, z + 40)
                d.cyl(wheel, SIMD3(x - 16, 814, z), SIMD3(x + 16, 814, z), 37, 24)
            }
        }
        return parts.done().map(\.mesh)
    }
}

// MARK: Stanowisko DJ „na jednej nodze” (u450)

extension SceneStructures {
    /// Stanowisko DJ „na jednej nodze” (u450, jak `DJ_BOOTH` / `djBoothMeshes` w CRM; karta CUSTOM ONE-LEG): blat-skrzynia ze sklejki
    /// z czarnym wierzchem, w nim zawsze — zagłębione, wierzchem równo z blatem — 2 × Reloop RP-8000 MK2 (458 × 354 × 144,6 mm, talerz
    /// Ø 332 mm; dane producenta) po bokach Pioneer DJM-900NXS (331 × 409 × 108 mm z karty) i Pioneer DDJ-XP2 (333 × 235 × 42 mm
    /// z karty) na skośnej podstawce z plexi z tyłu blatu (od widowni); kolumna i płyta podstawy. Blat z karty (szerokość × głębokość,
    /// wysokość — do wierzchu), grubość blatu, kolumna, podstawa i podstawka — z proporcji na zdjęciach karty. x — do widowni (DJ
    /// stoi od −x), y — w lewo, z — w górę.
    enum DJBooth {
        static let top = 0.11, edge = 0.012, frame = 0.035, gap = 0.008, lift = 0.003
        static let column = 0.245, columnDepth = 0.6
        static let base = (w: 0.6, d: 0.8, t: 0.025)
        static let deck = (w: 0.458, d: 0.354, body: 0.11, platter: 0.332, platterH: 0.014, mat: 0.3, platterLeft: 0.186,
                           pivot: SIMD2<Double>(0.09, -0.195), armH: 0.035, rest: SIMD2<Double>(0.04, -0.19))
        static let mixer = (w: 0.331, d: 0.409, h: 0.108)
        static let xp2 = (w: 0.333, d: 0.235, h: 0.042)
        static let stand = (depth: 0.22, front: 0.1, back: 0.19, t: 0.008)
        static let ply = "#c9a77c", topColor = "#151515", columnColor = "#121212", baseColor = "#121212", deckColor = "#1c1d20"
        static let platterColor = "#b8bbc0", matColor = "#2a2a2e", armColor = "#9a9da2", mixerColor = "#232427", xp2Color = "#19191b"
        static let plexi = "#d6e6ee"
        static let plexiOpacity = 0.35
        static let plexiColor = NSColor(hex: plexi) ?? .white
    }

    /// Stanowisko DJ z gotową bryłą (u450, jak `djBoothLook` w CRM): „na jednej nodze” — marka, model albo nazwa karty; stół Gravity
    /// FDJT 01 (u560, `VisualizationDjDesk.swift`) — „FDJT 01” / „GFDJT01”.
    static func djBoothLook(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)"
        if text.range(of: #"ONE[\s-]*LEG|JEDNEJ\s+NODZE"#, options: [.regularExpression, .caseInsensitive]) != nil { return "one-leg" }
        return text.range(of: #"G?FDJT[\s-]*0?1"#, options: [.regularExpression, .caseInsensitive]) != nil ? "gravity" : nil
    }

    /// Gramofon Reloop RP-8000 MK2 (u450, jak `rp8000Parts` w CRM) przodem do DJ-a (−x): korpus od `xf` w głąb, środek szerokości `yc`,
    /// wierzch korpusu na `top`; talerz po lewej (od DJ-a) stronie, ramię z prawej z tyłu, przeciwwaga za osią ramienia. Też na stole
    /// Gravity FDJT 01 (u560); `of` — część w kolorze.
    static func rp8000(_ of: (String) -> Piece, _ xf: Double, _ yc: Double, _ top: Double) {
        let B = DJBooth.self, T = B.deck
        of(B.deckColor).box(xf, xf + T.d, yc - T.w / 2, yc + T.w / 2, top - T.body, top)
        let px = xf + T.d / 2, py = yc + T.w / 2 - T.platterLeft
        of(B.platterColor).frustum(SIMD3(px, py, top), SIMD3(px, py, top + T.platterH), T.platter / 2, T.platter / 2, 48)
        of(B.matColor).frustum(SIMD3(px, py, top + T.platterH), SIMD3(px, py, top + T.platterH + 0.003), T.mat / 2, T.mat / 2, 48)
        let arm = of(B.armColor)
        let ax = px + T.pivot.x, ay = py + T.pivot.y
        arm.frustum(SIMD3(ax, ay, top), SIMD3(ax, ay, top + T.armH), 0.028, 0.024, 24)
        arm.beam(SIMD3(ax, ay, top + T.armH), SIMD3(xf + T.rest.x, yc + T.rest.y, top + T.armH), 0.004, 0.004, SIMD3(0, 1, 0))
        arm.frustum(SIMD3(ax + 0.02, ay, top + T.armH), SIMD3(ax + 0.07, ay, top + T.armH), 0.017, 0.017, 20)
    }

    /// Część z plexi (półprzezroczysta w widoku).
    static func djBoothPlexi(_ part: StructureMesh) -> Bool { part.mesh.color == DJBooth.plexiColor }

    /// Płyta z wielokąta wypukłego w płaszczyźnie x–z, od y0 do y1 (bok podstawki z plexi).
    private static func slabY(_ piece: Piece, _ profile: [SIMD2<Double>], _ y0: Double, _ y1: Double) {
        let n = Double(profile.count)
        let cx = profile.reduce(0) { $0 + $1.x } / n, cz = profile.reduce(0) { $0 + $1.y } / n
        for i in 0..<profile.count {
            let a = profile[i], b = profile[(i + 1) % profile.count]
            let mx = (a.x + b.x) / 2 - cx, mz = (a.y + b.y) / 2 - cz
            var nx = b.y - a.y, nz = -(b.x - a.x)
            if nx * mx + nz * mz < 0 { nx = -nx; nz = -nz }
            piece.flat([SIMD3(a.x, y0, a.y), SIMD3(b.x, y0, b.y), SIMD3(b.x, y1, b.y), SIMD3(a.x, y1, a.y)], unit(SIMD3(nx, 0, nz)))
        }
        piece.flat(profile.map { SIMD3($0.x, y0, $0.y) }, SIMD3(0, -1, 0))
        piece.flat(profile.map { SIMD3($0.x, y1, $0.y) }, SIMD3(0, 1, 0))
    }

    /// Siatki stanowiska „na jednej nodze” (u450, jak `djBoothMeshes` w CRM): blat w × d, wierzch na wysokości h; środek podstawy
    /// w (0, 0, 0).
    static func djBooth(w: Double, d: Double, h: Double) -> [StructureMesh] {
        let id = "dj-one-leg:\(mm(w)):\(mm(d)):\(mm(h))"
        return cached(id) {
            let B = DJBooth.self
            let parts = Pieces("prop:\(id)")
            // Blat: skrzynia ze sklejki, czarny wierzch z wąskim rantem sklejki.
            parts.of(B.ply).box(-d / 2, d / 2, -w / 2, w / 2, h - B.top, h - 0.004)
            parts.of(B.topColor).box(-d / 2 + B.edge, d / 2 - B.edge, -w / 2 + B.edge, w / 2 - B.edge, h - 0.004, h)
            // Kolumna i płyta podstawy.
            let cw = B.column * w, cd = cw * B.columnDepth
            parts.of(B.columnColor).box(-cd / 2, cd / 2, -cw / 2, cw / 2, B.base.t, h - B.top)
            let bw = B.base.w * w, bd = Swift.max(cd + 0.1, B.base.d * d)
            parts.of(B.baseColor).box(-bd / 2, bd / 2, -bw / 2, bw / 2, 0, B.base.t)
            // Urządzenia zagłębione w blacie, przodem do DJ-a (−x), od przedniej ramki blatu; wierzch 3 mm nad blatem.
            let top = h + B.lift
            let xf = -d / 2 + B.frame
            let M = B.mixer, T = B.deck
            parts.of(B.mixerColor).box(xf, xf + M.d, -M.w / 2, M.w / 2, top - M.h, top)
            for side in [1.0, -1.0] { rp8000({ parts.of($0) }, xf, side * (M.w / 2 + B.gap + T.w / 2), top) }
            // Podstawka z plexi z tyłu blatu: dwa skośne boki i płyta, na niej DDJ-XP2 pochylony do DJ-a.
            let S = B.stand, X = B.xp2
            let x1 = d / 2 - B.frame, x0 = x1 - S.depth
            let hw = X.w / 2 + 0.012
            let plexi = parts.of(B.plexi)
            for side in [1.0, -1.0] {
                slabY(plexi, [SIMD2(x0, h), SIMD2(x1, h), SIMD2(x1, h + S.back), SIMD2(x0, h + S.front)],
                      side * hw - S.t / 2, side * hw + S.t / 2)
            }
            let len = ((x1 - x0) * (x1 - x0) + (S.back - S.front) * (S.back - S.front)).squareRoot()
            let ux = (x1 - x0) / len, uz = (S.back - S.front) / len
            plexi.beam(SIMD3(x0, 0, h + S.front + S.t / 2), SIMD3(x1, 0, h + S.back + S.t / 2), hw + S.t / 2, S.t / 2, SIMD3(0, 1, 0))
            let off = S.t / 2 + X.h / 2
            let cx = (x0 + x1) / 2 - uz * off
            let cz = h + (S.front + S.back) / 2 + S.t / 2 + ux * off
            parts.of(B.xp2Color).beam(SIMD3(cx - ux * X.d / 2, 0, cz - uz * X.d / 2), SIMD3(cx + ux * X.d / 2, 0, cz + uz * X.d / 2),
                                      X.w / 2, X.h / 2, SIMD3(0, 1, 0))
            return parts.done()
        }
    }
}

// MARK: Kula lustrzana (u452)

extension SceneStructures {
    /// Kula lustrzana (u452, jak `MIRROR_BALL` w CRM; karty „Kula disco 15 / 20 / 40 / 50 / 75 cm”): kula z płaskich lusterek w pasach
    /// równoleżnikowych (cztery odcienie srebra, ciemna fuga pod spodem), pręt i silnik z magazynu — do kul mniejszych niż 40 cm Varytec
    /// Mirror Ball Motor 20 kg (19 × 19 × 13,3 cm z karty), od 40 cm Stairville MBM40D (28,5 × 23,5 × 19 cm z karty); bez silnika — ucho.
    /// Punkt zawieszenia (wierzch silnika) w (0, 0, 0), kula pod nim. Łańcuch (u555, jak `MIRROR_BALL.chain`): kula niżej o długość
    /// łańcucha, 0–5 m — ogniwa 32 × 14 mm z drutu 4 mm na przemian obrócone o 90°, krótszy niż ogniwo — dłuższy pręt.
    enum MirrorBall {
        enum Motor: String {
            case small, large
            var label: String { self == .small ? "Varytec Mirror Ball Motor 20 kg" : "Stairville MBM40D" }
            var size: (w: Double, d: Double, h: Double) { self == .small ? (0.19, 0.19, 0.133) : (0.285, 0.235, 0.19) }
        }
        static let rod = 0.05, rodRadius = 0.005, eye = 0.04, maxBands = 36, minTile = 0.012, grout = 0.985, gap = 0.08, largeFrom = 0.4
        static let tileColors = ["#eef1f5", "#d3d8df", "#aab1bb", "#c2c8d0"]
        static let groutColor = "#3a3d42", rodColor = "#8a8f96", motorColor = "#1c1c1f", chainColor = "#9aa0a7"
        /// Łańcuch: najdłuższy [m], ogniwo — długość, szerokość, drut, skok.
        static let chainMax = 5.0, chainLink = 0.032, chainWidth = 0.014, chainWire = 0.004, chainPitch = 0.024

        /// Silnik kuli o średnicy `d` (`nil` — bez silnika).
        static func motor(_ d: Double, on: Bool) -> Motor? { on ? (d >= largeFrom ? .large : .small) : nil }
        /// Wysokość od spodu kuli do punktu zawieszenia (z łańcuchem — u555).
        static func height(_ d: Double, motor: Motor?, chain: Double = 0) -> Double { d + (motor.map { rod + $0.size.h } ?? eye) + chain }

        /// Karta kuli lustrzanej z magazynu (nazwa, marka albo model), jak `isMirrorBallCard` w CRM.
        static func isCard(_ entry: SceneCatalogEntry) -> Bool {
            let text = "\(entry.name) \(entry.brand ?? "") \(entry.model ?? "")"
            return text.range(of: #"kula\s+(disco|lustrzan)|mirror\s*ball|disco\s*ball"#, options: [.regularExpression, .caseInsensitive]) != nil
                && entry.name.range(of: "silnik|motor", options: [.regularExpression, .caseInsensitive]) == nil
        }

        /// Lusterko: normalna, środek (szerokość, długość), kąty, pas i numer w pasie.
        struct Tile {
            let n: SIMD3<Double>
            let lat: Double, lon: Double, dLat: Double, dLon: Double
            let band: Int, k: Int
        }

        /// Lusterka kuli (jak `mirrorBallTiles` w CRM): pasy od bieguna do bieguna, co drugi przesunięty o pół lusterka.
        static func tiles(_ d: Double) -> [Tile] {
            let tile = Swift.max(minTile, d / 30)
            let bands = Swift.max(8, Swift.min(maxBands, Int((Double.pi * d / 2 / tile).rounded())))
            let dLat = Double.pi / Double(bands)
            var out: [Tile] = []
            for j in 0..<bands {
                let lat = -Double.pi / 2 + (Double(j) + 0.5) * dLat
                let count = Swift.max(4, Int((2 * Double(bands) * cos(lat)).rounded()))
                let dLon = 2 * Double.pi / Double(count)
                let shift = j % 2 == 1 ? dLon / 2 : 0
                for k in 0..<count {
                    let lon = shift + Double(k) * dLon
                    out.append(Tile(n: SIMD3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)), lat: lat, lon: lon, dLat: dLat, dLon: dLon,
                                    band: j, k: k))
                }
            }
            return out
        }

        /// Odcień lusterka 0–3 (jak `mirrorTileShade` w CRM): skrót liczb całkowitych 32-bitowy.
        static func shade(_ band: Int, _ k: Int) -> Int {
            var h = UInt32(truncatingIfNeeded: band) &* 374_761_393 &+ UInt32(truncatingIfNeeded: k) &* 668_265_263
            h = (h ^ (h >> 13)) &* 1_274_126_177
            h ^= h >> 16
            return Int(h % 4)
        }
    }

    /// Siatki kuli lustrzanej (u452, jak `mirrorBallMeshes` w CRM): średnica `d`, silnik, łańcuch (u555); punkt zawieszenia w (0, 0, 0).
    static func mirrorBall(_ d: Double, motor: MirrorBall.Motor?, chain: Double = 0) -> [StructureMesh] {
        let id = "mirror-ball:\(mm(d)):\(motor?.rawValue ?? "none")" + (chain > 0 ? ":\(mm(chain))" : "")
        return cached(id) {
            let B = MirrorBall.self
            let parts = Pieces("prop:\(id)")
            let r = d / 2
            // Spód silnika (bez silnika — punkt zawieszenia): stąd łańcuch w dół, pod nim pręt (ucho) i kula.
            let hang = motor?.size.h ?? 0
            let top = (motor.map { B.rod + $0.size.h } ?? B.eye) + chain
            let cz = -top - r
            func at(_ lat: Double, _ lon: Double, _ radius: Double) -> SIMD3<Double> {
                SIMD3(radius * cos(lat) * cos(lon), radius * cos(lat) * sin(lon), cz + radius * sin(lat))
            }
            let tiles = B.tiles(d)
            // Fuga: kula pod lusterkami (pierwsza — główna część do zaznaczania).
            let grout = parts.of(B.groutColor)
            let g = r * B.grout
            for t in tiles {
                let a = t.lat - t.dLat / 2, b = t.lat + t.dLat / 2
                grout.flat([at(a, t.lon - t.dLon / 2, g), at(a, t.lon + t.dLon / 2, g), at(b, t.lon + t.dLon / 2, g), at(b, t.lon - t.dLon / 2, g)], t.n)
            }
            // Lusterka: płaskie, odcień z położenia, odstęp od sąsiadów.
            let keep = 1 - B.gap
            for t in tiles {
                let a = t.lat - t.dLat / 2 * keep, b = t.lat + t.dLat / 2 * keep
                let w = t.dLon / 2 * keep
                parts.of(B.tileColors[B.shade(t.band, t.k)]).flat([at(a, t.lon - w, r), at(a, t.lon + w, r), at(b, t.lon + w, r), at(b, t.lon - w, r)], t.n)
            }
            // Pręt (albo ucho) nad kulą, silnik i łańcuch między nimi (krótszy niż ogniwo — pręt do silnika).
            // Liczba ogniw: połówki w górę — ten sam wzór co w CRM i w plikach wizualizatora.
            let links = chain >= B.chainLink ? Swift.max(1, Int(((chain - 2 * B.chainWire) / B.chainPitch + 0.5).rounded(.down))) : 0
            parts.of(B.rodColor).frustum(SIMD3(0, 0, cz + g), SIMD3(0, 0, -hang - (links > 0 ? chain : 0)), B.rodRadius, B.rodRadius, 12)
            if let motor {
                let m = motor.size
                parts.of(B.motorColor).box(-m.d / 2, m.d / 2, -m.w / 2, m.w / 2, -m.h, 0)
            }
            if links > 0 {
                // Ogniwa zachodzą na siebie o grubość drutu z każdej strony; co drugie obrócone o 90° — łańcuch kończy się równo na pręcie.
                let steel = parts.of(B.chainColor)
                let pitch = (chain - 2 * B.chainWire) / Double(links)
                let a = B.chainWidth / 2, t = B.chainWire / 2, w = B.chainWire
                for i in 0..<links {
                    let z1 = -hang - Double(i) * pitch
                    let z0 = z1 - pitch - 2 * w
                    let bars = [(-a, -a + w, z0, z1), (a - w, a, z0, z1), (-a + w, a - w, z1 - w, z1), (-a + w, a - w, z0, z0 + w)]
                    for (u0, u1, b0, b1) in bars {
                        if i % 2 == 1 { steel.box(-t, t, u0, u1, b0, b1) } else { steel.box(u0, u1, -t, t, b0, b1) }
                    }
                }
            }
            return parts.done()
        }
    }
}

// MARK: Słupki z kordonem (u454)

extension SceneStructures {
    /// Słupki z kordonem (u454, jak `STANCHION` w CRM; karta „Kordon Słupek Hotelowy” — 12 szt., bez wymiarów i zdjęć): słupki w rzędzie
    /// wzdłuż osi Y elementu, między sąsiednimi kordon po krzywej łańcuchowej (długość kordonu 150 cm — zwis z rozstawu). Wymiary
    /// typowe dla słupków hotelowych — podstawa Ø 32 cm, słupek Ø 5 cm, wysokość 95 cm z kulą Ø 7 cm, haki na 88 cm, kordon Ø 3,5 cm.
    enum Stanchion {
        static let height = 0.95, base = 0.32, baseH = 0.035, post = 0.05, finial = 0.07, hook = 0.88, rope = 0.035, ropeLength = 1.5
        static let fitting = 0.05, segments = 16
        static let countRange = 2...12, countDefault = 4
        static let spacingRange = 0.5...1.45, spacingDefault = 1.4
        /// Słupki i kordon: wartość parametru, etykieta, kolor.
        static let posts: [(value: String, label: String, color: String)] = [("gold", "Złote", "#b8913a"), ("chrome", "Srebrne (chrom)", "#c4c9cf")]
        static let ropes: [(value: String, label: String, color: String)] = [("red", "Czerwony", "#8e1b22"), ("gold", "Złoty", "#c9a54a")]

        struct Spec: Equatable {
            var count: Int
            var spacing: Double
            var rope: String
            var post: String
        }

        /// Karta słupków z kordonem z magazynu (nazwa albo model), jak `isStanchionCard` w CRM.
        static func isCard(_ entry: SceneCatalogEntry) -> Bool {
            "\(entry.name) \(entry.model ?? "")".range(of: #"\bkordon|słup(ek|ki)\s+hotelow|stanchion"#, options: [.regularExpression, .caseInsensitive]) != nil
        }

        /// Słupki z parametrów elementu (jak `stanchionOf` w CRM): liczba (zaokrąglona, 2–12), rozstaw osi [m], kordon i słupki.
        static func of(_ item: SceneItem) -> Spec {
            let n = item.params["count"]?.number
            let s = item.params["spacing"]?.number
            let count = n.flatMap { $0.isFinite ? Swift.min(countRange.upperBound, Swift.max(countRange.lowerBound, Int(($0 + 0.5).rounded(.down)))) : nil }
            let spacing = s.flatMap { $0.isFinite ? Swift.min(spacingRange.upperBound, Swift.max(spacingRange.lowerBound, $0)) : nil }
            return Spec(count: count ?? countDefault, spacing: spacing ?? spacingDefault,
                        rope: item.params["rope"]?.string == "gold" ? "gold" : "red", post: item.params["post"]?.string == "chrome" ? "chrome" : "gold")
        }

        /// Długość rzędu (od osi pierwszego do osi ostatniego słupka).
        static func length(_ spec: Spec) -> Double { Double(spec.count - 1) * spec.spacing }

        /// Kordon między słupkami (jak `stanchionCatenary` w CRM): rozpiętość hak–hak, parametr `a` krzywej łańcuchowej o długości
        /// kordonu (sinh(u) / u = L / rozpiętość, połowienie przedziału) i zwis; napięty — zwis 0.
        static func catenary(_ spacing: Double) -> (span: Double, a: Double, sag: Double) {
            let span = Swift.max(0.01, spacing - post)
            let q = ropeLength / span
            if q <= 1 + 1e-9 { return (span, 0, 0) }
            var lo = 1e-6, hi = 30.0
            for _ in 0..<100 {
                let u = (lo + hi) / 2
                if sinh(u) / u < q { lo = u } else { hi = u }
            }
            let a = span / 2 / ((lo + hi) / 2)
            return (span, a, a * (cosh(span / 2 / a) - 1))
        }

        static func color(_ list: [(value: String, label: String, color: String)], _ value: String) -> String {
            list.first { $0.value == value }?.color ?? list[0].color
        }
    }

    /// Siatki słupków z kordonem (u454, jak `stanchionMeshes` w CRM): pierwsza część — słupki (zaznaczanie), potem kordony; rząd wzdłuż
    /// osi Y, środek w (0, 0, 0).
    static func stanchion(_ spec: Stanchion.Spec) -> [StructureMesh] {
        let id = "stanchion:\(spec.count):\(mm(spec.spacing)):\(spec.rope):\(spec.post)"
        return cached(id) {
            let S = Stanchion.self
            let parts = Pieces("prop:\(id)")
            let metal = parts.of(S.color(S.posts, spec.post))
            let cord = parts.of(S.color(S.ropes, spec.rope))
            let ys = (0..<spec.count).map { (Double($0) - Double(spec.count - 1) / 2) * spec.spacing }
            let fr = S.finial / 2
            let zc = S.height - fr
            let lats = [-Double.pi / 2, -Double.pi / 4, 0, Double.pi / 4, Double.pi / 2]
            for y in ys {
                // Podstawa (talerz ze ściętym brzegiem), słupek i kula na szczycie (cztery stożki ścięte).
                metal.frustum(SIMD3(0, y, 0), SIMD3(0, y, S.baseH), S.base / 2, 0.8 * (S.base / 2), 32, caps: true)
                metal.frustum(SIMD3(0, y, S.baseH), SIMD3(0, y, zc - 0.7 * fr), S.post / 2, S.post / 2, 16, caps: false)
                for i in 0..<(lats.count - 1) {
                    metal.frustum(SIMD3(0, y, zc + fr * sin(lats[i])), SIMD3(0, y, zc + fr * sin(lats[i + 1])),
                                  fr * cos(lats[i]), fr * cos(lats[i + 1]), 16, caps: false)
                }
            }
            // Kordony: od haka do haka (przy powierzchni słupków), krzywa łańcuchowa — punkty co tyle samo długości kordonu; okucia na końcach.
            let curve = S.catenary(spec.spacing)
            let n = S.segments
            for k in 0..<(ys.count - 1) {
                let y0 = ys[k] + S.post / 2, y1 = ys[k + 1] - S.post / 2
                let yc = (y0 + y1) / 2
                func at(_ t: Double) -> SIMD3<Double> {
                    if curve.sag == 0 { return SIMD3(0, y0 + (y1 - y0) * t, S.hook) }
                    let w = (t - 0.5) * S.ropeLength / curve.a
                    return SIMD3(0, yc + curve.a * asinh(w), S.hook - curve.sag + curve.a * ((1 + w * w).squareRoot() - 1))
                }
                for i in 0..<n { cord.frustum(at(Double(i) / Double(n)), at(Double(i + 1) / Double(n)), S.rope / 2, S.rope / 2, 12, caps: false) }
                for (end, next) in [(at(0), at(1 / Double(n))), (at(1), at(1 - 1 / Double(n)))] {
                    let d = next - end
                    let tip = end + d * (S.fitting / SceneStructures.dot(d, d).squareRoot())
                    metal.frustum(end, tip, 0.6 * S.rope, 0.6 * S.rope, 12, caps: true)
                }
            }
            return parts.done()
        }
    }
}

// MARK: Telewizory (u460)

extension SceneStructures {
    /// Telewizor (u460, jak `TV`, `tvSpec`, `tvMeshes` w CRM): ekran 16:9 z przekątnej w calach — z karty (nazwa albo model,
    /// np. „Telewizor TV TOSHIBA 65"”) albo z parametru (`diagonal` — telewizor spoza magazynu, dowolna przekątna). Obudowa
    /// z wymiarów karty, gdy to korpus (głębokość 1–15 cm — nie karton), albo z przekątnej: ramka 12 mm po bokach i u góry, 22 mm
    /// u dołu, głębokość 7 cm (jak Toshiba 65": korpus 1462 × 843 × 74 mm, ekran 1439 × 809 mm); szyba 2 mm za czołem ramki, płyta
    /// panelu 3 cm, z tyłu obudowa elektroniki. Sony FW-85BZ40L — gotowy model z pliku producenta (`SceneLibrary`).
    /// Ustawienie: na stojaku (North Bayou AVA1500-60-1P albo Neomounts PLASMA-M1950E), na nóżkach, na ścianie albo (u578) na
    /// kratownicy — uchwyt zamontowany na telewizorze, półzłącza na dolnej rurze. Pochył (u578) — na stojaku, ścianie i kratownicy.
    enum Tv {
        enum Mount: String, CaseIterable, Identifiable {
            case stand, feet, wall, truss
            var id: String { rawValue }
            var label: String {
                switch self {
                case .stand: return "Na stojaku"
                case .feet: return "Na nóżkach"
                case .wall: return "Na ścianie"
                case .truss: return "Na kratownicy"
                }
            }
        }

        /// Stojak na kółkach (jak `TvStand` w CRM): z kart producentów przekątne, wysokość środka uchwytu VESA nad podłogą,
        /// podstawa; kolumny, półka i belka — z rysunku i zdjęć producenta, w przybliżeniu.
        struct Stand {
            let label: String
            let inches: ClosedRange<Double>
            let height: ClosedRange<Double>
            let baseW: Double, baseD: Double
            let footW: Double, footZ0: Double, footZ1: Double
            let deckD: Double, deckZ0: Double, deckZ1: Double
            let poleSpacing: Double, poleRound: Bool
            let lowerW: Double, lowerD: Double, upperW: Double, upperD: Double, joint: Double
            let shelfW: Double, shelfD: Double, shelfZ: Double, shelfT: Double, shelfX0: Double
            let plateW: Double, plateH: Double, plateT: Double
            let railsH: Double, railsSpacing: Double, railsW: Double, railsT: Double
        }

        static let inchesRange = 10.0...120.0, inchesDefault = 65.0
        static let bezel = 0.012, chin = 0.022, depth = 0.07, panel = 0.03, recess = 0.002, glass = 0.001, cardDepth = 0.15
        static let housingW = 0.72, housingZ0 = 0.1, housingZ1 = 0.72
        static let heightRange = 0.3...5.0, heightDefault = 1.5
        static let wall = 0.03, bracketW = 0.6, bracketH = 0.4
        static let feetH = 0.07, feetD = 0.26, feetW = 0.07, feetPlate = 0.012, feetNeck = 0.03, feetInset = 0.18
        static let casterR = 0.0375, casterW = 0.024, casterFork = 0.04, casterInset = 0.045
        static let frameColor = "#17181b", glassColor = "#0a0b0d", backColor = "#232428", standColor = "#1d1e21", wheelColor = "#0f1012"
        static let footColor = "#2b2c30", couplerColor = "#b9bcc2"
        /// Pochył (u578, jak `TV.tilt` w CRM): przód w dół +, w górę − [°]; zawias pochyłu — klocek od płyty uchwytu do osi pochyłu.
        static let tiltRange = -10.0...20.0
        static let hingeW = 0.03, hingeH = 0.04
        /// Uchwyt na kratownicę (u578, jak `TV.truss` w CRM) — zamontowany na telewizorze, bez karty w magazynie (typowe wymiary):
        /// dwa półzłącza 48–51 mm na rurze Ø50 (pierścień 6 mm, szerokość 30 mm, korpus 30 mm w przód od osi rury, wysokość 35 mm),
        /// ramiona z płaskownika 40 × 8 mm do zawiasu w środku ekranu, szyny VESA (rozstaw 400 mm — Toshiba 65UA2063DG 400 × 200,
        /// Sony FW-85BZ40L 400 × 400). Środek ekranu pod osią rury 0–3 m, domyślnie wierzch telewizora 5 cm pod rurą (co 1 cm).
        static let couplerRing = 0.006, couplerW = 0.03, couplerFront = 0.03, couplerH = 0.035
        static let armW = 0.04, armT = 0.008
        static let trussRailsH = 0.5, trussRailsSpacing = 0.4, trussRailsW = 0.03, trussRailsT = 0.012
        static let dropRange = 0.0...3.0, dropGap = 0.05

        /// Stojaki z magazynu: North Bayou AVA1500-60-1P — 32–65", środek uchwytu 1120–1520 mm, podstawa 848 × 577 mm, VESA do
        /// 600 × 400; Neomounts PLASMA-M1950E — 60–100", środek uchwytu (VESA) 134–166 cm, podstawa 122 × 71 cm (karta magazynu),
        /// VESA do 1000 × 600, półka na 72,5 / 77,5 / 82,5 cm.
        static let standKeys = ["ava1500", "m1950e"]
        static let stands: [String: Stand] = [
            "ava1500": Stand(label: "North Bayou AVA1500-60-1P", inches: 32...65, height: 1.12...1.52, baseW: 0.848, baseD: 0.577,
                             footW: 0.07, footZ0: 0.1, footZ1: 0.17, deckD: 0.12, deckZ0: 0.17, deckZ1: 0.25,
                             poleSpacing: 0.16, poleRound: true, lowerW: 0.038, lowerD: 0.038, upperW: 0.03, upperD: 0.03, joint: 0.96,
                             shelfW: 0.5, shelfD: 0.3, shelfZ: 0.74, shelfT: 0.006, shelfX0: -0.08,
                             plateW: 0.58, plateH: 0.17, plateT: 0.02, railsH: 0.46, railsSpacing: 0.4, railsW: 0.03, railsT: 0.012),
            "m1950e": Stand(label: "Neomounts PLASMA-M1950E", inches: 60...100, height: 1.34...1.66, baseW: 1.22, baseD: 0.71,
                            footW: 0.08, footZ0: 0.1, footZ1: 0.135, deckD: 0.42, deckZ0: 0.11, deckZ1: 0.125,
                            poleSpacing: 0.5, poleRound: false, lowerW: 0.08, lowerD: 0.04, upperW: 0.07, upperD: 0.035, joint: 1.1,
                            shelfW: 0.38, shelfD: 0.26, shelfZ: 0.775, shelfT: 0.005, shelfX0: -0.03,
                            plateW: 1.04, plateH: 0.12, plateT: 0.025, railsH: 0.62, railsSpacing: 0.4, railsW: 0.035, railsT: 0.012),
        ]
        static func stand(_ key: String) -> Stand { stands[key] ?? stands["ava1500"]! }

        /// Wysokość środka ekranu na stojaku (u467, jak `tvStandRange` w CRM): dowolna — od najniżej opuszczonej belki uchwytu
        /// (wysuwane kolumny całe w dolnych, belka 2 cm nad złączem) do 5 m; zakres z karty producenta (`Stand.height`) — tylko opis.
        static func standRange(_ S: Stand) -> ClosedRange<Double> {
            let low = ((S.joint + S.plateH / 2 + 0.02) * 1000).rounded() / 1000
            return low...heightRange.upperBound
        }

        /// Półka stojaka (u467, jak `tvStandShelf` w CRM): 5 cm pod spodem telewizora, nie wyżej niż na karcie; `nil` — nie mieści
        /// się nad podstawą.
        static func standShelf(_ S: Stand, center: Double, h: Double) -> Double? {
            let top = Swift.min(S.shelfZ, center - h / 2 - 0.05)
            return top - S.shelfT >= S.deckZ1 + 0.1 ? top : nil
        }

        /// Obudowa, szyba (środek względem środka obudowy: `sy` w lewo, `dz` w górę; `glassX` — czoło szyby od środka obudowy),
        /// ustawienie, stojak, środek obudowy nad podstawą (`center`) i w przód od punktu elementu (`x`) — przed pochyleniem; pochył
        /// (u578, `tilt` [°], przód w dół +) wokół osi poprzecznej w (`px`, `pz`): tył szyn (bez szyn — tył telewizora) na wysokości
        /// środka. Na kratownicy (u578) punkt elementu to spód rury, `drop` — środek ekranu pod osią rury (inne ustawienia — 0).
        struct Spec: Equatable {
            var inches: Double
            var w: Double, h: Double, d: Double
            var sw: Double, sh: Double, sy: Double, dz: Double, glassX: Double
            var model: Bool
            var mount: Mount
            var stand: String
            var center: Double
            var x: Double
            var tilt: Double = 0
            var px: Double = 0, pz: Double = 0
            var drop: Double = 0
        }

        /// Domyślny środek ekranu pod osią rury kratownicy (u578, jak `tvTrussDrop` w CRM): wierzch telewizora 5 cm pod rurą, co 1 cm.
        static func trussDrop(_ h: Double) -> Double { ((SceneStructures.chord + h / 2 + dropGap) * 100).rounded() / 100 }

        /// Płaszczyzna uchwytu (u578, jak `tvFace` w CRM): przód płyty stojaka, płyty ściennej albo ramion uchwytu na kratownicę.
        private static func face(_ mount: Mount, _ standKey: String) -> Double {
            switch mount {
            case .stand:
                let S = stand(standKey)
                return S.upperD / 2 + S.plateT
            case .truss: return SceneStructures.chord + couplerFront + armT
            case .wall, .feet: return wall
            }
        }

        /// Szyny VESA na tyle telewizora (jak `tvRails` w CRM): pół długości, rozstaw od osi (`s`), szerokość, grubość; `nil` — bez szyn.
        static func rails(_ spec: Spec) -> (half: Double, s: Double, w: Double, t: Double)? {
            switch spec.mount {
            case .stand:
                let S = stand(spec.stand)
                return (Swift.min(S.railsH, spec.h - 0.04) / 2, Swift.min(S.railsSpacing, spec.w - 0.1) / 2, S.railsW, S.railsT)
            case .truss:
                return (Swift.min(trussRailsH, spec.h - 0.04) / 2, Swift.min(trussRailsSpacing, spec.w - 0.1) / 2, trussRailsW, trussRailsT)
            case .wall, .feet: return nil
            }
        }

        /// Odsunięcie osi pochyłu od płyty uchwytu (u578, jak `tvTiltShift` w CRM): pochylony telewizor (obudowa `h`) i szyny
        /// (`rails` — długość, `t` — grubość) nie wchodzą za płytę uchwytu.
        static func tiltShift(_ tilt: Double, h: Double, rails: Double, t: Double) -> Double {
            guard tilt != 0 else { return 0 }
            let a = abs(tilt) * .pi / 180
            return Swift.max(0, rails / 2 * sin(a), h / 2 * sin(a) - t * cos(a))
        }

        /// Punkt telewizora (x — w przód, z — w górę, układ elementu) po pochyleniu (u578, jak `tvTilted` w CRM).
        static func tilted(_ spec: Spec, _ x: Double, _ z: Double) -> (x: Double, z: Double) {
            guard spec.tilt != 0 else { return (x, z) }
            let a = spec.tilt * .pi / 180
            let c = cos(a), s = sin(a)
            let dx = x - spec.px, dz = z - spec.pz
            return (spec.px + dx * c + dz * s, spec.pz - dx * s + dz * c)
        }

        /// Obudowa po pochyleniu (u578, jak `tvBodyExtent` w CRM): zakres w przód i w pionie w układzie elementu.
        static func bodyExtent(_ spec: Spec) -> (x0: Double, x1: Double, z0: Double, z1: Double) {
            var out = (x0: Double.infinity, x1: -Double.infinity, z0: Double.infinity, z1: -Double.infinity)
            for x in [spec.x - spec.d / 2, spec.x + spec.d / 2] {
                for z in [spec.center - spec.h / 2, spec.center + spec.h / 2] {
                    let p = tilted(spec, x, z)
                    out.x0 = Swift.min(out.x0, p.x); out.x1 = Swift.max(out.x1, p.x)
                    out.z0 = Swift.min(out.z0, p.z); out.z1 = Swift.max(out.z1, p.z)
                }
            }
            return out
        }

        private static let unitLength = 0.0254 / 337.0.squareRoot()
        /// Szerokość i wysokość ekranu 16:9 o przekątnej `inches` [m].
        static func screenSize(_ inches: Double) -> (w: Double, h: Double) { (inches * unitLength * 16, inches * unitLength * 9) }

        private static func has(_ text: String, _ pattern: String) -> Bool {
            text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }
        /// Karta telewizora z magazynu (nie stojak, uchwyt, pilot ani kabel) — jak `isTvCard` w CRM.
        static func isCard(_ entry: SceneCatalogEntry) -> Bool {
            let text = "\(entry.name) \(entry.brand ?? "") \(entry.model ?? "")"
            return has(text, #"telewizor|\btv\b|bravia"#) && !has(text, #"stojak|statyw|uchwyt|wózek|wozek|trolley|wieszak|pilot|kabel|przew[óo]d"#)
        }
        /// Karta stojaka pod telewizor (model albo „stojak / statyw … telewizor”) — jak `isTvStandCard` w CRM.
        static func isStandCard(_ entry: SceneCatalogEntry) -> Bool {
            let text = "\(entry.name) \(entry.brand ?? "") \(entry.model ?? "")"
            return has(text, #"AVA1500|M1950E"#) || (has(text, #"stojak|statyw|wózek|wozek|trolley"#) && has(text, #"telewizor|\btv\b"#))
        }
        /// Stojak z modelu karty; `nil` — inny model.
        static func standModel(_ entry: SceneCatalogEntry) -> String? {
            let text = "\(entry.name) \(entry.model ?? "")"
            return has(text, "M1950E") ? "m1950e" : has(text, "AVA1500") ? "ava1500" : nil
        }

        private static func cardBody(_ size: SceneSize?) -> SceneSize? {
            guard let size, size.d >= 0.01, size.d <= cardDepth, size.w > size.h, size.h >= 0.1 else { return nil }
            return size
        }
        /// Gotowy model z szybą dla karty (Sony FW-85BZ40L) albo `nil`.
        static func library(_ entry: SceneCatalogEntry?) -> SceneLibrary.Info? {
            guard let model = SceneLibrary.model(entry, kind: .prop), let info = SceneLibrary.files[model], info.screen != nil else { return nil }
            return info
        }
        /// Przekątna z karty: nazwa albo model („65"”, „85 cali”, „75''”, „55 in”), szyba gotowego modelu, szerokość korpusu;
        /// `nil` — karta jej nie podaje (jak `tvCardInches` w CRM).
        static func cardInches(_ entry: SceneCatalogEntry?) -> Double? {
            guard let entry else { return nil }
            let text = "\(entry.name) \(entry.model ?? "")"
            let pattern = #"(?:^|[^\d.,])(\d{2,3}(?:[.,]\d)?)\s*(?:["”″]|''|cal[ie]?\b|in(?:ch)?\b)"#
            if let found = text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) {
                let match = String(text[found])
                if let digits = match.range(of: #"\d{2,3}(?:[.,]\d)?"#, options: .regularExpression),
                   let value = Double(match[digits].replacingOccurrences(of: ",", with: ".")), inchesRange.contains(value) {
                    return value
                }
            }
            if let info = library(entry), let screen = info.screen { return (screen.y1 - screen.y0) / (16 * unitLength) }
            if let size = cardBody(entry.size) { return (size.w - 2 * bezel) / (16 * unitLength) }
            return nil
        }

        /// Telewizor elementu (jak `tvSpec` w CRM): wysokość na stojaku — w zakresie stojaka, na ścianie — nie niżej niż połowa obudowy.
        static func of(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Spec {
            let raw: Double? = item.params["diagonal"]?.number
            var given: Double? = nil
            if let raw, raw.isFinite { given = Swift.min(inchesRange.upperBound, Swift.max(inchesRange.lowerBound, raw)) }
            let inches: Double = cardInches(entry) ?? given ?? inchesDefault
            var spec = Spec(inches: inches, w: 0, h: 0, d: 0, sw: 0, sh: 0, sy: 0, dz: 0, glassX: 0, model: false, mount: .stand,
                            stand: "ava1500", center: 0, x: 0)
            if let info = library(entry), let g = info.screen {
                spec.w = info.w; spec.h = info.h; spec.d = info.d
                spec.sw = g.y1 - g.y0; spec.sh = g.z1 - g.z0; spec.sy = (g.y0 + g.y1) / 2; spec.dz = (g.z0 + g.z1) / 2; spec.glassX = g.x
                spec.model = true
            } else if let size = cardBody(entry?.size) {
                var sw: Double = Swift.min(screenSize(inches).w, size.w - 0.004)
                var sh: Double = sw * 9 / 16
                if sh > size.h - 0.004 {
                    sh = size.h - 0.004
                    sw = sh * 16 / 9
                }
                let side: Double = (size.w - sw) / 2
                let top: Double = Swift.min(side, (size.h - sh) / 2)
                let bottom: Double = size.h - sh - top
                spec.w = size.w; spec.h = size.h; spec.d = size.d
                spec.sw = sw; spec.sh = sh; spec.dz = (bottom - top) / 2; spec.glassX = size.d / 2 - recess
            } else {
                let screen = screenSize(inches)
                spec.w = screen.w + 2 * bezel; spec.h = screen.h + bezel + chin; spec.d = depth
                spec.sw = screen.w; spec.sh = screen.h; spec.dz = (chin - bezel) / 2; spec.glassX = depth / 2 - recess
            }
            spec.mount = Mount(rawValue: item.params["mount"]?.string ?? "") ?? .stand
            if let key = item.params["stand"]?.string, key == "ava1500" || key == "m1950e" {
                spec.stand = key
            } else {
                spec.stand = inches > stand("ava1500").inches.upperBound ? "m1950e" : "ava1500"
            }
            let rawHeight: Double? = item.params["height"]?.number
            let wanted: Double = rawHeight.map { $0.isFinite ? $0 : heightDefault } ?? heightDefault
            switch spec.mount {
            case .stand:
                let range = standRange(stand(spec.stand))
                spec.center = Swift.min(range.upperBound, Swift.max(range.lowerBound, wanted))
            case .wall:
                spec.center = Swift.max(spec.h / 2, Swift.min(heightRange.upperBound, Swift.max(heightRange.lowerBound, wanted)))
            case .truss:
                // Na kratownicy (u578): środek ekranu `drop` pod osią rury (bez parametru — `trussDrop`).
                if let given = item.params["drop"]?.number, given.isFinite {
                    spec.drop = Swift.min(dropRange.upperBound, Swift.max(dropRange.lowerBound, given))
                } else {
                    spec.drop = trussDrop(spec.h)
                }
                spec.center = SceneStructures.chord - spec.drop
            case .feet:
                spec.center = feetH + spec.h / 2
                spec.x = 0
                spec.px = -spec.d / 2
                spec.pz = spec.center
                return spec
            }
            // Pochył (u578): oś za szynami na wysokości środka, odsunięta od płyty uchwytu.
            let rail = rails(spec)
            let t: Double = rail?.t ?? 0
            if let raw = item.params["tilt"]?.number, raw.isFinite { spec.tilt = Swift.min(tiltRange.upperBound, Swift.max(tiltRange.lowerBound, raw)) }
            let shift = tiltShift(spec.tilt, h: spec.h, rails: rail.map { 2 * $0.half } ?? 0, t: t)
            let f = face(spec.mount, spec.stand)
            spec.x = f + shift + t + spec.d / 2
            spec.px = f + shift
            spec.pz = spec.center
            return spec
        }

        /// Szyba w układzie elementu (przed pochyleniem — `tilted`): czoło (w przód), od lewej do prawej widza (`y0` < `y1`), spód
        /// i wierzch nad podstawą.
        static func screenRect(_ spec: Spec) -> (x: Double, y0: Double, y1: Double, z0: Double, z1: Double) {
            (spec.x + spec.glassX, spec.sy - spec.sw / 2, spec.sy + spec.sw / 2, spec.center + spec.dz - spec.sh / 2, spec.center + spec.dz + spec.sh / 2)
        }

        /// Obrys na rzucie w układzie elementu (x — w przód, y — w lewo): telewizor (pochylony — u578) z podstawą stojaka, nóżkami,
        /// uchwytem ściennym albo półzłączami na rurze kratownicy.
        static func footprint(_ spec: Spec) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
            let hw = spec.w / 2
            if spec.mount == .feet {
                let half = Swift.max(feetD, spec.d) / 2
                return (-half, half, -hw, hw)
            }
            let body = bodyExtent(spec)
            switch spec.mount {
            case .stand:
                let S = stand(spec.stand)
                let half = Swift.max(hw, S.baseW / 2)
                return (Swift.min(-S.baseD / 2, body.x0), Swift.max(S.baseD / 2, body.x1), -half, half)
            case .truss:
                let half = Swift.max(hw, (rails(spec)?.s ?? 0) + couplerW / 2)
                return (-(SceneStructures.chord + couplerRing), body.x1, -half, half)
            case .wall, .feet:
                return (0, body.x1, -hw, hw)
            }
        }

        /// Stojak z magazynu do listy sprzętu (jak `tvStandCard` w CRM): na stojaku, z kartą stojaka (`stand_id`).
        static func standCard(_ item: SceneItem) -> String? {
            guard item.kind == .tv, let id = item.params["stand_id"]?.string, UUID(uuidString: id) != nil else { return nil }
            return (Mount(rawValue: item.params["mount"]?.string ?? "") ?? .stand) == .stand ? id : nil
        }

        /// Nazwa telewizora spoza magazynu z przekątnej (jak `tvName` w CRM): „Telewizor 65"”, „Telewizor 65,5"”.
        static func name(_ inches: Double) -> String {
            let v = (inches * 10).rounded() / 10
            let text = v == v.rounded() ? String(Int(v)) : String(v).replacingOccurrences(of: ".", with: ",")
            return "Telewizor \(text)\""
        }

        /// Wierzch telewizora (pochylonego — u578), kolumn stojaka albo półzłączy na rurze kratownicy nad podstawą elementu [m].
        static func top(_ spec: Spec) -> Double {
            let body = bodyExtent(spec).z1
            switch spec.mount {
            case .stand: return Swift.max(body, spec.center + stand(spec.stand).plateH / 2)
            case .truss: return Swift.max(body, 2 * SceneStructures.chord + couplerRing)
            case .wall, .feet: return Swift.max(body, 0)
            }
        }
    }

    /// Siatki telewizora (u460, jak `tvMeshes` w CRM) w układzie elementu (podstawa na z = 0): obudowa z ramką, szyba i obudowa
    /// elektroniki (bez gotowego modelu), stojak, nóżki, uchwyt ścienny albo uchwyt na kratownicę (u578: półzłącza na rurze, ramiona,
    /// szyny VESA). Pochył (u578): obudowa i szyny obrócone wokół osi pochyłu, zawias na klocku od płyty uchwytu. Pierwsza część —
    /// ramka (bez modelu) albo uchwyt.
    static func tv(_ spec: Tv.Spec) -> [StructureMesh] {
        func k(_ v: Double) -> Int { Int((v * 1e6).rounded(.toNearestOrAwayFromZero)) }
        let body = "\(spec.model ? 1 : 0):\(k(spec.w)):\(k(spec.h)):\(k(spec.d)):\(k(spec.sw)):\(k(spec.sh)):\(k(spec.sy)):\(k(spec.dz))"
        let id = "tv:\(body):\(spec.mount.rawValue):\(spec.mount == .stand ? spec.stand : ""):\(k(spec.center)):\(k(spec.x)):\(k(spec.tilt)):\(k(spec.px))"
        return cached(id) {
            let T = Tv.self
            let parts = Pieces("prop:\(id)")
            let X = spec.x, Z = spec.center
            // Kolejność części jak dotąd (obudowa, potem uchwyt); najpierw to, co się nie pochyla (stojak, płyty, ramiona, zawiasy),
            // potem obudowa i szyny VESA — obrócone razem wokół osi pochyłu.
            let frame: Piece? = spec.model ? nil : parts.of(T.frameColor)
            let glass: Piece? = spec.model ? nil : parts.of(T.glassColor)
            let back: Piece? = spec.model ? nil : parts.of(T.backColor)
            let metal = parts.of(T.standColor, "mount")
            let rails = T.rails(spec)
            // Zawias pochyłu: klocki od płyty uchwytu do osi pochyłu (w osi szyn; uchwyt ścienny — przy brzegach płyty).
            func hinge(_ face: Double, _ s: Double) {
                guard spec.px - face >= 1e-6 else { return }
                for sy in [-1.0, 1.0] {
                    metal.box(face, spec.px, sy * s - T.hingeW / 2, sy * s + T.hingeW / 2, Z - T.hingeH / 2, Z + T.hingeH / 2)
                }
            }
            switch spec.mount {
            case .stand:
                let S = T.stand(spec.stand)
                let wheel = parts.of(T.wheelColor, "mount")
                let yc = S.baseW / 2 - S.footW / 2
                let xc = S.baseD / 2 - T.casterInset
                for sy in [-1.0, 1.0] {
                    // Noga podstawy, pod jej końcami kółka (koło i widelec).
                    metal.box(-S.baseD / 2, S.baseD / 2, sy * yc - S.footW / 2, sy * yc + S.footW / 2, S.footZ0, S.footZ1)
                    for sx in [-1.0, 1.0] {
                        wheel.frustum(SIMD3(sx * xc, sy * yc - T.casterW / 2, T.casterR), SIMD3(sx * xc, sy * yc + T.casterW / 2, T.casterR),
                                      T.casterR, T.casterR, 16, caps: true)
                        metal.box(sx * xc - T.casterFork / 2, sx * xc + T.casterFork / 2, sy * yc - T.casterW / 2 - 0.004,
                                  sy * yc + T.casterW / 2 + 0.004, T.casterR, S.footZ0)
                    }
                }
                metal.box(-S.deckD / 2, S.deckD / 2, -yc, yc, S.deckZ0, S.deckZ1)
                // Kolumny: dolna część do złącza, wyżej wysuwana — do wierzchu belki uchwytu.
                let top = Z + S.plateH / 2
                func tube(_ w: Double, _ d: Double, _ y: Double, _ z0: Double, _ z1: Double) {
                    if S.poleRound {
                        metal.frustum(SIMD3(0, y, z0), SIMD3(0, y, z1), w / 2, w / 2, 16, caps: true)
                    } else {
                        metal.box(-d / 2, d / 2, y - w / 2, y + w / 2, z0, z1)
                    }
                }
                for sy in [-1.0, 1.0] {
                    tube(S.lowerW, S.lowerD, sy * S.poleSpacing / 2, S.deckZ1, S.joint)
                    tube(S.upperW, S.upperD, sy * S.poleSpacing / 2, S.joint, top)
                }
                // Półka pod telewizorem (u467: przy nisko opuszczonym telewizorze niżej, bez miejsca — bez półki).
                if let shelf = T.standShelf(S, center: Z, h: spec.h) {
                    metal.box(S.shelfX0, S.shelfX0 + S.shelfD, -S.shelfW / 2, S.shelfW / 2, shelf - S.shelfT, shelf)
                }
                // Belka uchwytu na kolumnach (szyny VESA do telewizora — z obudową, nie dłuższe niż telewizor).
                let xp = S.upperD / 2
                metal.box(xp, xp + S.plateT, -S.plateW / 2, S.plateW / 2, Z - S.plateH / 2, Z + S.plateH / 2)
                if let rails { hinge(xp + S.plateT, rails.s) }
            case .feet:
                // Dwie nóżki: stopka na podłożu i łącznik do spodu telewizora.
                let foot = parts.of(T.footColor, "mount")
                let yf = spec.w * (0.5 - T.feetInset)
                for sy in [-1.0, 1.0] {
                    foot.box(X - T.feetD / 2, X + T.feetD / 2, sy * yf - T.feetW / 2, sy * yf + T.feetW / 2, 0, T.feetPlate)
                    foot.box(X - T.feetNeck / 2, X + T.feetNeck / 2, sy * yf - T.feetNeck / 2, sy * yf + T.feetNeck / 2, T.feetPlate, T.feetH + 0.02)
                }
            case .truss:
                // Uchwyt na kratownicę (u578): półzłącza na rurze (oś rury w x = 0, z = promień rury nad punktem elementu — spodem
                // rury), korpus półzłącza w przód, ramiona z płaskownika od półzłączy do zawiasu na wysokości środka ekranu.
                guard let rails else { break }
                let R = SceneStructures.chord
                let clamp = parts.of(T.couplerColor, "mount")
                let xa = R + T.couplerFront
                for sy in [-1.0, 1.0] {
                    let y = sy * rails.s
                    clamp.frustum(SIMD3(0, y - T.couplerW / 2, R), SIMD3(0, y + T.couplerW / 2, R), R + T.couplerRing, R + T.couplerRing, 16, caps: true)
                    clamp.box(R, xa, y - T.couplerW / 2, y + T.couplerW / 2, R - T.couplerH / 2, R + T.couplerH / 2)
                    metal.box(xa, xa + T.armT, y - T.armW / 2, y + T.armW / 2, Swift.min(Z - T.hingeH / 2, R - T.couplerH / 2),
                              Swift.max(Z + T.hingeH / 2, R + T.couplerH / 2))
                }
                hinge(xa + T.armT, rails.s)
            case .wall:
                // Uchwyt ścienny płaski: płyta od ściany do tyłu telewizora.
                let bw = Swift.min(T.bracketW, 0.5 * spec.w) / 2
                let bh = Swift.min(T.bracketH, 0.5 * spec.h) / 2
                metal.box(0, T.wall, -bw, bw, Z - bh, Z + bh)
                hinge(T.wall, bw - T.hingeW / 2)
            }
            let mark = parts.mark()
            if let frame, let glass, let back {
                let hw = spec.w / 2
                let xf = X + spec.d / 2
                let tp = Swift.min(spec.d, T.panel)
                let xg = xf - T.recess
                let xb = xg - T.glass
                let zb = Z - spec.h / 2, zt = Z + spec.h / 2
                let ys0 = spec.sy - spec.sw / 2, ys1 = spec.sy + spec.sw / 2
                let zs0 = Z + spec.dz - spec.sh / 2, zs1 = Z + spec.dz + spec.sh / 2
                // Płyta panelu za szybą, ramka wokół szyby (od szyby do czoła), szyba 2 mm za czołem ramki.
                frame.box(xf - tp, xb, -hw, hw, zb, zt)
                frame.box(xb, xf, -hw, hw, zs1, zt)
                frame.box(xb, xf, -hw, hw, zb, zs0)
                frame.box(xb, xf, -hw, ys0, zs0, zs1)
                frame.box(xb, xf, ys1, hw, zs0, zs1)
                glass.box(xb, xg, ys0, ys1, zs0, zs1)
                // Obudowa elektroniki z tyłu (dolne dwie trzecie, środek szerokości).
                if spec.d - tp > 0.002 {
                    let bw = T.housingW * spec.w / 2
                    back.box(X - spec.d / 2, xf - tp, -bw, bw, zb + T.housingZ0 * spec.h, zb + T.housingZ1 * spec.h)
                }
            }
            // Szyny VESA na tyle telewizora (nie dłuższe niż telewizor), od osi pochyłu.
            if let rails {
                for sy in [-1.0, 1.0] {
                    metal.box(spec.px, spec.px + rails.t, sy * rails.s - rails.w / 2, sy * rails.s + rails.w / 2, Z - rails.half, Z + rails.half)
                }
            }
            parts.rotateSince(mark, pivot: SIMD3(spec.px, 0, spec.pz), axis: SIMD3(0, 1, 0), angle: spec.tilt * .pi / 180)
            return parts.done()
        }
    }
}

// MARK: Schody Alustage SM-04 (u458)

extension SceneStructures {
    /// Schody sceniczne (u458, jak `STAIRS` w CRM; Alustage SM-04 — zdjęcie karty i producenta): stopnie jako moduły z ramy stalowej
    /// 30 × 30 mm (nogi w narożnikach na regulowanych stopkach, rama pod stopniem i dolna), sklejka 12 mm „hexa” i listwa aluminiowa
    /// na przedniej krawędzi stopnia. Najniższy stopień z przodu (+x); obicie jak scena, przy której stoją (`StairsCover`).
    enum Stairs {
        static let tube = 0.03, foot = 0.012, footR = 0.012, tread = 0.012, nosing = 0.05, nosingT = 0.002, rail = 0.03
        static let frameColor = "#1b1c1f", treadColor = "#2a2b2e", nosingColor = "#c4c8cd", footColor = "#8d939a"
        static let coverT = 0.01, coverHips = 0.006, pleat = 0.12, pleatW = 0.05, pleatT = 0.016
        static let topCover = (bottom: 0.0025, top: 0.006)
    }

    /// Obicie schodów (u458, jak `StairsCover` w CRM): boki (`none`, `skirt`, `molton`, `hips`) i kolor, wierzch (`none`, `molton`,
    /// `hips`) i kolor.
    struct StairsCover: Equatable {
        let cover: String
        let color: String
        let top: String
        let topColor: String
    }

    /// Siatki schodów (u458, jak `stairsMeshes` w CRM): środek w (0, 0), spód na z = 0; pierwsza część — rama (zaznaczanie).
    static func stairs(w: Double, d: Double, h: Double, steps: Double, cover: StairsCover?) -> [StructureMesh] {
        let n = Swift.max(1, Int((steps + 0.5).rounded(.down)))
        let look = cover.map { "\($0.cover):\($0.color):\($0.top):\($0.topColor)" } ?? "-"
        let id = "stairs:\(mm(w)):\(mm(d)):\(mm(h)):\(n):\(look)"
        return cached(id) {
            let S = Stairs.self
            let t = S.tube, hw = w / 2, run = d / Double(n)
            let parts = Pieces("prop:\(id)")
            let frame = parts.of(S.frameColor), tread = parts.of(S.treadColor)
            let nosing = parts.of(S.nosingColor), feet = parts.of(S.footColor)
            for k in 0..<n {
                let xf = d / 2 - Double(k) * run, xb = xf - run
                let top = h * Double(k + 1) / Double(n)
                let under = top - S.tread, rail = under - t
                // Stopień: sklejka i listwa aluminiowa na przedniej krawędzi.
                tread.box(xb, xf, -hw, hw, under, top)
                nosing.box(xf - S.nosing, xf, -hw, hw, top, top + S.nosingT)
                // Rama pod stopniem (przód, tył, boki) i nogi w narożnikach na stopkach.
                frame.box(xf - t, xf, -hw, hw, rail, under)
                frame.box(xb, xb + t, -hw, hw, rail, under)
                frame.box(xb + t, xf - t, hw - t, hw, rail, under)
                frame.box(xb + t, xf - t, -hw, -hw + t, rail, under)
                for (x0, x1) in [(xf - t, xf), (xb, xb + t)] {
                    for (y0, y1) in [(hw - t, hw), (-hw, -hw + t)] {
                        frame.box(x0, x1, y0, y1, S.foot, rail)
                        let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
                        feet.frustum(SIMD3(cx, cy, 0), SIMD3(cx, cy, S.foot), S.footR, S.footR, 12, caps: true)
                    }
                }
                // Rama dolna nad stopkami (gdy moduł dość wysoki).
                let z0 = S.foot + S.rail
                if rail - (z0 + t) > 0.03 {
                    frame.box(xf - t, xf, -hw + t, hw - t, z0, z0 + t)
                    frame.box(xb, xb + t, -hw + t, hw - t, z0, z0 + t)
                    frame.box(xb + t, xf - t, hw - t, hw, z0, z0 + t)
                    frame.box(xb + t, xf - t, -hw, -hw + t, z0, z0 + t)
                }
            }
            if let cover { stairsCover(parts, w: w, d: d, h: h, n: n, cover: cover) }
            return parts.done()
        }
    }

    /// Obicie schodów (u458, jak w CRM): przody i boki stopni (wysłona — panel i fałdy co 12 cm, koc i HIPS — gładki panel), wierzch.
    private static func stairsCover(_ parts: Pieces, w: Double, d: Double, h: Double, n: Int, cover: StairsCover) {
        let S = Stairs.self
        let hw = w / 2, run = d / Double(n)
        let wrap = cover.cover == "molton" || cover.cover == "hips"
        let th = cover.cover == "hips" ? S.coverHips : S.coverT
        let topped = cover.top != "none"
        let lift = topped ? S.topCover.top : 0
        let o = 0.001
        for k in 0..<n {
            let xf = d / 2 - Double(k) * run, xb = xf - run
            let top = h * Double(k + 1) / Double(n)
            if cover.cover != "none" {
                let fab = parts.of(cover.color)
                let z1 = wrap ? top + (topped ? S.topCover.top : 0.002) : Swift.max(top - 0.002, 0.012)
                let z0 = k == 0 ? 0.005 : h * Double(k) / Double(n) + lift
                let y = hw + o + th
                // Przód stopnia i boki modułu (fałdy wysłony na zewnątrz).
                fab.box(xf + o, xf + o + th, -y, y, z0, z1)
                fab.box(xb, xf, -hw - o - th, -hw - o, 0.005, z1)
                fab.box(xb, xf, hw + o, hw + o + th, 0.005, z1)
                if cover.cover == "skirt" {
                    var c = -y + S.pleat / 2
                    while c < y - 0.02 {
                        fab.box(xf + o + th, xf + o + th + S.pleatT, c - S.pleatW / 2, c + S.pleatW / 2, z0, z1)
                        c += S.pleat
                    }
                    c = xb + S.pleat / 2
                    while c < xf - 0.02 {
                        fab.box(c - S.pleatW / 2, c + S.pleatW / 2, hw + o + th, hw + o + th + S.pleatT, 0.005, z1)
                        fab.box(c - S.pleatW / 2, c + S.pleatW / 2, -hw - o - th - S.pleatT, -hw - o - th, 0.005, z1)
                        c += S.pleat
                    }
                }
            }
            if topped {
                let e = wrap ? o + th : 0
                parts.of(cover.topColor).box(xb, xf + e, -hw - e, hw + e, top + S.topCover.bottom, top + S.topCover.top)
            }
        }
    }
}
