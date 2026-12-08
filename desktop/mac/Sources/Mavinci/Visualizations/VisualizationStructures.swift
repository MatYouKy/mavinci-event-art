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
//   z zasobów aplikacji.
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
/// P1 / P2 EVO z marki i modelu karty ("p1", "p2"; lampa retro rysowana z rysunków producenta).
struct FixtureSpec: Equatable {
    var cells: Int?
    var layout: String?
    var portman: String? = nil

    static func of(_ entry: SceneCatalogEntry?) -> FixtureSpec {
        let light = entry?.light ?? [:]
        let raw = light["cells"]?.number ?? light["cells"]?.string.flatMap { Double($0) }
        let cells = raw.flatMap { v -> Int? in v == v.rounded() && v >= 1 && v <= 64 ? Int(v) : nil }
        let layout = light["layout"]?.string
        let checked = layout == "hex" || layout == "line" ? layout : nil
        return FixtureSpec(cells: cells, layout: checked, portman: SceneStructures.portman(entry))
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

    /// Odcinki Alustage System Quadro 290 z magazynu [m] (karty „TRAWERS 0,75m / 1m / 1,5m / 2m …”) — od dołu najdłuższe.
    static let towerSegments: [Double] = [2, 1.5, 1, 0.75]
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

    /// Wysokość wieży [m] od spodu podstawy do wierzchu (na nim stoi lampa).
    static func towerHeight(_ segments: [Double], base: String?, top: Bool) -> Double {
        let plate = base.flatMap { trussPlates[$0] }?.thickness ?? 0
        return plate + segments.reduce(0, +) + (top ? trussTopPlate.thickness : 0)
    }

    /// Wieża: podstawa na podłodze (środek w (0, 0)), odcinki pionowo jeden na drugim, na górze opcjonalnie płyta 31 × 31 cm.
    static func trussTower(segments: [Double], section: Double, base: String?, top: Bool, black: Bool = true) -> [StructureMesh] {
        let S = Swift.max(0.1, section)
        let list = segments.map { Swift.max(0.1, $0) }
        let plate = base.flatMap { trussPlates[$0] }
        let key = "\(list.map { String(mm($0)) }.joined(separator: "+")):\(mm(S)):\(base ?? "none"):\(top ? 1 : 0):\(black ? 1 : 0)"
        return cached("tower:\(key)") {
            let parts = Pieces("prop:tower:\(key)")
            let metal = parts.of(black ? trussBlack : trussSilver)
            let pins = parts.of(trussSteel)
            var z = 0.0
            if let plate {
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
    }

    /// Łuk narożnika płyty (środek, kąty od–do [rad], 4 odcinki — 5 punktów).
    private static func cornerArc(_ cx: Double, _ cy: Double, _ r: Double, _ a0: Double, _ a1: Double) -> [SIMD2<Double>] {
        (0...4).map { k -> SIMD2<Double> in
            let a = a0 + (a1 - a0) * Double(k) / 4
            return SIMD2(cx + cos(a) * r, cy + sin(a) * r)
        }
    }

    /// Statyw Gravity od podłogi do `top` (wierzch sztycy) w układzie elementu — jak `standMeshes` w CRM: podstawa WB 431 B, sztyca
    /// według wysokości; gniazda M20 po stronie −x, uchwyty na krawędziach ±y.
    static func stand(top: Double) -> [StructureMesh] {
        typealias G = Gravity
        let T = G.top(top)
        let id = "stand:\(mm(T))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            let plate = parts.of(G.plateColor, "stand"), black = parts.of(G.plastic, "stand"), chrome = parts.of(G.chrome, "stand")
            let feet = parts.of(G.feet, "stand"), tube = parts.of(G.tube, "stand")
            let h = G.plate / 2, r = G.corner, sw = G.slotW / 2
            let inner = h - G.slotEdge - G.slotD, outer = h - G.slotEdge
            let z0 = G.feetH, z1 = G.plateTop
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
            gravityPole(black, chrome, tube, z1, T, tls: G.isTLS(T))
            return parts.done()
        }
    }

    /// Sztyca Gravity od gniazda M20 (`z1`) do wierzchu (`T`) — w statywie (u416) i w gnieździe subwoofera (u438), jak
    /// `gravityPoleParts` w CRM: TLS P 431 z tuleją stabilizującą albo SP 2332 B z nakrętką M20, rury, zacisk z pokrętłem.
    private static func gravityPole(_ black: Piece, _ chrome: Piece, _ tube: Piece, _ z1: Double, _ T: Double, tls: Bool) {
        typealias G = Gravity
        let pole = tls ? G.tls : G.sp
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
        } else {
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
                        tls: Gravity.isTLS(length: T - base))
            return parts.done()
        }
    }

    // MARK: Oświetlenie

    /// Urządzenie z wymiarów karty: stojące — podstawa na z = 0; wiszące — punkt montażu w z = 0, korpus pod nim; `aim` (u413) —
    /// pochylenie i obrót głowicy (brak — domyślne). `mount`: "hanging", "standing" albo "stand" (na statywie — jak stojące; u439:
    /// Portman P2 stojąca stoi na podstawie z przedłużką, na statywie — bez nich). Portman P1 / P2 EVO — z rysunków producenta.
    static func fixture(type: String, look: String, mount: String, w: Double, d: Double, h: Double, aim: FixtureAim? = nil,
                        spec: FixtureSpec = FixtureSpec()) -> [StructureMesh] {
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let kind = FixtureAim.kind(type)
        if kind == "retro", let portman = spec.portman { return portmanMeshes(portman, mount: mount, aim: aim) }
        let style = kind == "moving_head" ? (look == "cells" ? "cells" : "lens") : "cells"
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults(kind)).clamped(kind)
        let cells = kind == "moving_head" ? nil : spec.cells
        let layout = kind == "retro" ? spec.layout : nil
        let id = "fx:\(kind):\(style):\(hanging ? "h" : "s"):\(mm(W)):\(mm(D)):\(mm(Hh)):\(Int((a.tilt * 10).rounded())):\(Int((a.pan * 10).rounded()))"
            + ":\(cells.map(String.init) ?? ""):\(layout ?? "")"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            switch kind {
            case "par": par(parts, W, D, Hh, a, cells)
            case "retro": retro(parts, W, D, Hh, a, FixtureSpec(cells: cells, layout: layout))
            case "bar": bar(parts, W, D, Hh, a, cells)
            case "gobo": projector(parts, W, D, Hh, a)
            default: movingHead(parts, style, W, D, Hh, a)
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

    /// Soczewki głowicy (środki i promień) w układzie głowicy przed obrotem jarzma.
    private static func headCells(_ look: String, _ rim: SIMD3<Double>, _ a: SIMD3<Double>, _ rh: Double) -> (centers: [SIMD3<Double>], radius: Double) {
        guard look == "cells" else { return ([rim], 0.72 * rh) }
        let u = SIMD3<Double>(0, 1, 0)
        let v = cross(a, u)
        var cells = [SIMD2<Double>(0, 0)]
        for i in 0..<6 { cells.append(SIMD2(cos(Double(i) * .pi / 3) * 0.58 * rh, sin(Double(i) * .pi / 3) * 0.58 * rh)) }
        return (cells.map { rim + u * $0.x + v * $0.y }, 0.24 * rh)
    }

    private static func movingHead(_ parts: Pieces, _ look: String, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim) {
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
        let cells = headCells(look, rim, a, f.rh)
        let cap = look == "cells" ? 0.22 * f.rh : 0.68 * f.rh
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

    /// Belka LED: sekcje wzdłuż szerokości, oś pochylenia na środku korpusu, odcinki świecenia (co ok. 0,35 m, najwyżej 4).
    private static func barFrame(_ w: Double, _ d: Double, _ h: Double, _ cells: Int?)
        -> (n: Int, pitch: Double, top: Double, half: Double, centers: [Double], pivot: SIMD3<Double>, segments: Int) {
        let n = Swift.min(64, Swift.max(1, cells ?? Swift.max(1, roundHalfUp(w / 0.12))))
        let inner = Swift.max(0.02, w - 0.04)
        let pitch = inner / Double(n)
        let top = barLift + h
        return (n, pitch, top, 0.28 * d, (0..<n).map { -inner / 2 + (Double($0) + 0.5) * pitch }, SIMD3(0, 0, barLift + h / 2),
                Swift.min(4, Swift.max(1, roundHalfUp(w / 0.35))))
    }

    /// Belka LED: korpus na nóżkach, sekcje diod na wierzchu, wsporniki na końcach; pochylenie — wierzch w przód (+x).
    private static func bar(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim, _ cells: Int?) {
        let body = parts.of(fxBody), bezel = parts.of(fxBezel), glass = parts.of(fxCells), steel = parts.of(fxSteel)
        let f = barFrame(w, d, h, cells)
        let tilted = parts.mark()
        body.box(-d / 2, d / 2, -w / 2, w / 2, barLift, f.top - 0.003)
        bezel.box(-d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f.top - 0.003, f.top)
        for y in f.centers { glass.box(-f.half, f.half, y - 0.42 * f.pitch, y + 0.42 * f.pitch, f.top, f.top + 0.003) }
        parts.rotateSince(tilted, pivot: f.pivot, axis: SIMD3(0, 1, 0), angle: aim.tilt * .pi / 180)
        for side in [-1.0, 1.0] {
            let y0 = side * (w / 2 + 0.001), y1 = side * (w / 2 + 0.007)
            steel.box(-0.02, 0.02, Swift.min(y0, y1), Swift.max(y0, y1), 0, f.pivot.z + 0.015)
            let foot = Swift.max(0.05, d / 2 + 0.02)
            steel.box(-foot, foot, Swift.min(y0, y1), Swift.max(y0, y1), 0, 0.006)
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
                            spec: FixtureSpec = FixtureSpec()) -> FixtureBeam {
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let kind = FixtureAim.kind(type)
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
            origins = (0..<f.segments).map { k in
                rotated(SIMD3(0, -W / 2 + (Double(k) + 0.5) * length, f.top + 0.003), pivot: f.pivot, axis: y, angle: t)
            }
            dir = SIMD3(sin(t), 0, cos(t))
            cells = f.centers.map { rotated(SIMD3(0, $0, f.top + 0.003), pivot: f.pivot, axis: y, angle: t) }
            radius = Swift.min(0.45 * f.pitch, f.half)
            aperture = Swift.min(length / 2, 0.2)
        default:
            let style = look == "cells" ? "cells" : "lens"
            let f = movingHeadFrame(style, W, D, Hh)
            let axis = headAxis(a.tilt)
            let rim = SIMD3<Double>(0, 0, f.zt) + axis * (f.lh / 2) + axis * 0.01
            let head = headCells(style, rim, axis, f.rh)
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
    /// Plik w zasobach, rodzaj elementu sceny, wymiary modelu (głębokość, szerokość, wysokość) i szyba (telewizor).
    struct Info {
        let folder: String, name: String, kind: SceneKind
        let d: Double, w: Double, h: Double
        var screen: Screen? = nil
    }

    static let files: [String: Info] = [
        "ULTRA-X40": Info(folder: "Meyer", name: "ULTRA-X40", kind: .speaker, d: 0.358, w: 0.318, h: 0.567),
        "ART-932-A": Info(folder: "RCF", name: "ART-932-A", kind: .speaker, d: 0.363, w: 0.37, h: 0.642),
        "SUB-8004-AS": Info(folder: "RCF", name: "SUB-8004-AS", kind: .speaker, d: 0.7, w: 0.5725, h: 0.715),
        // Szyba w ramce z pliku Sony: 1882,6 × 1063 mm, 2,1 mm za czołem ramki — tam grafika.
        "FW-85BZ40L": Info(folder: "Sony", name: "FW-85BZ40L", kind: .prop, d: 0.0717, w: 1.8986, h: 1.0886,
                           screen: Screen(x: 0.03373, y0: -0.9413, y1: 0.94129, z0: -0.52668, z1: 0.53632)),
    ]

    /// ULTRA-X40 — model Meyer w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40 (nie zastępczy `proxy`);
    /// ART 932-A — marka RCF i model ART 932/912 (ta sama obudowa); SUB 8004-AS — marka RCF i model SUB 8004;
    /// FW-85BZ40L — marka Sony i model 85BZ40L (albo 85BZ30L — ta sama obudowa). Tylko dla elementu rodzaju `kind`.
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
        return nil
    }

    private static var cache: [String: [MeyerMesh]] = [:]
    /// Siatki modelu z zasobów aplikacji (pierwsza — korpus); pusta lista — brak pliku (kompilacja bez zasobów).
    static func meshes(_ model: String) -> [MeyerMesh] {
        if let found = cache[model] { return found }
        var made: [MeyerMesh] = []
        if let file = files[model], let url = Bundle.main.url(forResource: file.name, withExtension: "glb", subdirectory: file.folder),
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
