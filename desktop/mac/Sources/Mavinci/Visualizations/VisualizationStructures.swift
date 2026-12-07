import AppKit
import Foundation

// Konstrukcje, urządzenia oświetleniowe i gotowe modele głośników w wizualizacjach (u400) — te same liczby i reguły co
// `visualizationStructures.ts` i `visualizationLibrary.ts` w CRM oraz `mavinci_cad/structures.py` w wizualizatorze:
// - kratownica Alustage System Quadro 290 (rury 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe ze sworzniami, poprzeczki
//   przy końcach, diagonale w zygzak ok. 45°), długość i bok z karty segmentu;
// - winda Work Pro LW 265 D (5 sekcji, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem, widły na kratownicę);
// - urządzenia z wymiarów karty: głowa ruchoma (głowica 45° w przód, 7 soczewek LED albo jedna soczewka) i PAR płaski;
//   od u413 głowica ustawiana pochyleniem i obrotem (`FixtureAim`), a `fixtureBeam` podaje soczewki i kierunek świecenia
//   do świateł w wizualizacji (`VisualizationLights.swift`);
// - gotowe modele głośników z plików CAD producentów (ULTRA-X40, RCF ART 932-A) z zasobów aplikacji.
// Układ elementu: x — w przód, y — w lewo, z — w górę [m]. Części według koloru (i grupy — osobne ramki zaznaczania).

/// Ustawienie głowicy (u413, jak `FixtureAim` w CRM): pochylenie [°] — głowa ruchoma: nad poziom w przód (stojąca; wisząca — pod),
/// PAR: od pionu w przód; obrót [°] wokół pionu (tylko głowa ruchoma).
struct FixtureAim: Equatable {
    var tilt: Double
    var pan: Double

    /// Domyślnie jak przed u413: głowica 45° w przód, PAR przodem w górę.
    static func defaults(_ type: String) -> FixtureAim { type == "par" ? FixtureAim(tilt: 0, pan: 0) : FixtureAim(tilt: 45, pan: 0) }
    static func tiltRange(_ type: String) -> ClosedRange<Double> { type == "par" ? -90.0...90.0 : -45.0...90.0 }
    static func panRange(_ type: String) -> ClosedRange<Double> { type == "par" ? 0.0...0.0 : -180.0...180.0 }

    /// W zakresie bryły, zaokrąglone do 0,1° (jak `clampAim` w CRM).
    func clamped(_ type: String) -> FixtureAim {
        let kind = type == "par" ? "par" : "moving_head"
        func fit(_ v: Double, _ r: ClosedRange<Double>) -> Double {
            ((Swift.min(r.upperBound, Swift.max(r.lowerBound, v.isFinite ? v : 0))) * 10).rounded(.toNearestOrAwayFromZero) / 10
        }
        return FixtureAim(tilt: fit(tilt, Self.tiltRange(kind)), pan: fit(pan, Self.panRange(kind)))
    }
}

/// Światło urządzenia w układzie elementu (x — w przód, y — w lewo, z — w górę; wiszące — po obrocie o 180° wokół x):
/// środek przedniej soczewki, kierunek świecenia, promień przodu (początek snopa), środki soczewek i ich promień.
struct FixtureBeam {
    let origin: SIMD3<Double>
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

    /// Segment kratownicy wzdłuż osi y (środek w (0, 0, 0)): rury, gniazda złączy ze sworzniami, poprzeczki, diagonale.
    static func truss(length: Double, section: Double, black: Bool = true) -> [StructureMesh] {
        let L = Swift.max(0.1, length), S = Swift.max(0.1, section)
        let id = "truss:\(mm(L)):\(mm(S)):\(black ? 1 : 0)"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            let metal = parts.of(black ? trussBlack : trussSilver)
            let pins = parts.of(trussSteel)
            let c = S / 2 - chord
            let corners = [SIMD2(-c, -c), SIMD2(c, -c), SIMD2(c, c), SIMD2(-c, c)]
            func at(_ k: Int, _ y: Double) -> SIMD3<Double> { SIMD3(corners[k].x, y, corners[k].y) }
            let h = L / 2
            let sl = Swift.min(sleeveLength, L / 4)
            for k in 0..<4 {
                metal.frustum(at(k, -h + sl), at(k, h - sl), chord, chord, 12, caps: false)
                for end in [-1.0, 1.0] {
                    metal.frustum(at(k, end * h), at(k, end * (h - sl)), sleeve, sleeve, 12, caps: true)
                    let y = end * (h - Swift.min(pinFrom, sl / 2))
                    let x = corners[k].x, z = corners[k].y
                    pins.frustum(SIMD3(x - sleeve - 0.012, y, z), SIMD3(x + sleeve + 0.012, y, z), pin, pin, 6, caps: true)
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

    // MARK: Oświetlenie

    /// Urządzenie z wymiarów karty: stojące — podstawa na z = 0; wiszące — punkt montażu w z = 0, korpus pod nim; `aim` (u413) —
    /// pochylenie i obrót głowicy (brak — domyślne).
    static func fixture(type: String, look: String, mount: String, w: Double, d: Double, h: Double, aim: FixtureAim? = nil) -> [StructureMesh] {
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let kind = type == "par" ? "par" : "moving_head"
        let style = kind == "par" ? "cells" : (look == "cells" ? "cells" : "lens")
        let hanging = mount == "hanging"
        let a = (aim ?? FixtureAim.defaults(kind)).clamped(kind)
        let id = "fx:\(kind):\(style):\(hanging ? "h" : "s"):\(mm(W)):\(mm(D)):\(mm(Hh)):\(Int((a.tilt * 10).rounded())):\(Int((a.pan * 10).rounded()))"
        return cached(id) {
            let parts = Pieces("prop:\(id)")
            if kind == "par" { par(parts, W, D, Hh, a) } else { movingHead(parts, style, W, D, Hh, a) }
            return parts.done(flip: hanging)
        }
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

    /// Wymiary PAR (wspólne dla siatki i świateł).
    private static func parFrame(_ w: Double, _ d: Double, _ h: Double)
        -> (hb: Double, cx: Double, cy: Double, r: Double, ring: Double, leds: [SIMD2<Double>], pivot: SIMD3<Double>) {
        let cx = d / 2, cy = w / 2 - 0.016
        let r = 0.13 * Swift.min(d, 2 * cy), ring = 0.3 * Swift.min(d, 2 * cy)
        var leds = [SIMD2<Double>(0, 0)]
        for i in 0..<6 {
            let t = Double(i) * .pi / 3 + .pi / 6
            leds.append(SIMD2(cos(t) * ring, sin(t) * ring))
        }
        return (0.18 * h, cx, cy, r, ring, leds, SIMD3(0, 0, 0.55 * h))
    }

    private static func par(_ parts: Pieces, _ w: Double, _ d: Double, _ h: Double, _ aim: FixtureAim) {
        let body = parts.of(fxBody), bezel = parts.of(fxBezel), glass = parts.of(fxCells), steel = parts.of(fxSteel)
        let f = parFrame(w, d, h)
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

    /// Obrót punktu wokół osi przez `pivot` (jak `Piece.rotate`).
    private static func rotated(_ p: SIMD3<Double>, pivot: SIMD3<Double>, axis: SIMD3<Double>, angle: Double) -> SIMD3<Double> {
        let piece = Piece()
        piece.positions = [p]
        piece.normals = [SIMD3(0, 0, 0)]
        piece.rotate(from: 0, pivot: pivot, axis: axis, angle: angle)
        return piece.positions[0]
    }

    /// Światło urządzenia (u413, jak `fixtureBeam` w CRM) w układzie elementu.
    static func fixtureBeam(type: String, look: String, mount: String, w: Double, d: Double, h: Double, aim: FixtureAim?) -> FixtureBeam {
        let W = Swift.max(0.05, w), D = Swift.max(0.05, d), Hh = Swift.max(0.05, h)
        let kind = type == "par" ? "par" : "moving_head"
        let a = (aim ?? FixtureAim.defaults(kind)).clamped(kind)
        var origin: SIMD3<Double>, dir: SIMD3<Double>, cells: [SIMD3<Double>]
        let radius: Double, aperture: Double
        if kind == "par" {
            let f = parFrame(W, D, Hh)
            let t = a.tilt * .pi / 180
            let y = SIMD3<Double>(0, 1, 0)
            origin = rotated(SIMD3(0, 0, Hh + 0.004), pivot: f.pivot, axis: y, angle: t)
            dir = SIMD3(sin(t), 0, cos(t))
            cells = f.leds.map { rotated(SIMD3($0.x, $0.y, Hh + 0.004), pivot: f.pivot, axis: y, angle: t) }
            radius = f.r
            aperture = f.ring + f.r
        } else {
            let style = look == "cells" ? "cells" : "lens"
            let f = movingHeadFrame(style, W, D, Hh)
            let axis = headAxis(a.tilt)
            let rim = SIMD3<Double>(0, 0, f.zt) + axis * (f.lh / 2) + axis * 0.01
            let head = headCells(style, rim, axis, f.rh)
            let pan = a.pan * .pi / 180
            let z = SIMD3<Double>(0, 0, 1), o = SIMD3<Double>(0, 0, 0)
            origin = rotated(rim, pivot: o, axis: z, angle: pan)
            dir = rotated(axis, pivot: o, axis: z, angle: pan)
            cells = head.centers.map { rotated($0 + axis * 0.004, pivot: o, axis: z, angle: pan) }
            radius = head.radius
            aperture = style == "cells" ? 0.82 * f.rh : 0.72 * f.rh
        }
        if mount == "hanging" {
            let m = SIMD3<Double>(1, -1, -1)
            origin *= m
            dir *= m
            cells = cells.map { $0 * m }
        }
        return FixtureBeam(origin: origin, dir: unit(dir), aperture: aperture, cells: cells, radius: radius)
    }
}

/// Gotowe modele głośników z plików CAD producentów (jak `visualizationLibrary.ts` w CRM): ULTRA-X40 (zasoby `Meyer/`)
/// i RCF ART 932-A (zasoby `RCF/`), w układzie skrzyni (środek w (0, 0, 0)).
enum SceneLibrary {
    static let files: [String: (folder: String, name: String)] = ["ULTRA-X40": ("Meyer", "ULTRA-X40"), "ART-932-A": ("RCF", "ART-932-A")]

    /// ULTRA-X40 — model Meyer w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40 (nie zastępczy `proxy`);
    /// ART 932-A — marka RCF i model ART 932/912 (ta sama obudowa).
    static func model(_ entry: SceneCatalogEntry?) -> String? {
        guard let entry else { return nil }
        let meyer = (entry.mapp?["model"] ?? "").trimmingCharacters(in: .whitespaces).uppercased()
            .replacingOccurrences(of: #"\s+"#, with: "-", options: .regularExpression)
        if meyer.hasPrefix("ULTRA-X40") { return "ULTRA-X40" }
        let text = "\(entry.brand ?? "") \(entry.model ?? "") \(entry.name)".uppercased()
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: .regularExpression) != nil }
        if has("MEYER") && has(#"ULTRA[\s-]*X\s*-?40"#) { return "ULTRA-X40" }
        if has(#"\bRCF\b"#) && has(#"ART[\s-]*9[13]2"#) { return "ART-932-A" }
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
