import Foundation
import CoreGraphics

// Rzuty sal i układ sal w lokalizacji (u412) — geometria jak `src/lib/CRM/locations/roomLayout.ts` w CRM (ten sam algorytm):
// obrysy sal, ustawienie sali w układzie (`R(obrót)·(p − środek) + (x, y)`, środek — środek prostokąta opisanego na obrysie),
// styki sal (krawędzie naprzeciw siebie, odstęp do 0,6 m, wspólna długość od 0,5 m — miejsca na ściany przesuwne), przyciąganie
// przesuwanej sali, przyciąganie punktów do końców linii rzutu i domyślny obrys sali z rzutu (wnętrze ścian).

typealias PlanRing = [CGPoint]

/// Styk dwóch sal: ściana przesuwna na środku między krawędziami (`segment` — x1, y1, x2, y2 w metrach).
struct PlanContact: Equatable {
    let a: String
    let b: String
    let segment: [Double]
    let gap: Double
    let length: Double
}

/// Para sal ze stykiem (długość — suma odcinków styku).
struct PlanPair: Identifiable, Equatable {
    let id: String
    let a: String
    let b: String
    var length: Double
    let gap: Double
}

/// Sala narysowana na rzucie (podział rzutu obiektu albo obrys sali na jej rzucie).
struct PlanSplitPart: Equatable {
    var name: String
    var outline: PlanRing
}

/// Sala w układzie sal.
struct PlanLayoutRoom: Equatable {
    var roomId: String
    var x: Double
    var y: Double
    var rotation: Double
}

enum RoomLayoutGeometry {
    static let maxRooms = 30
    static let maxParts = 30
    static let maxOutlinePoints = 200
    static let contactMaxGap = 0.6
    static let contactMinOverlap = 0.5
    static let minArea = 0.25
    private static let contactOverlap = 0.05
    private static let parallelSin = sin(2 * Double.pi / 180)

    static func round(_ v: Double, _ digits: Double = 4) -> Double { (v * pow(10, digits)).rounded() / pow(10, digits) }

    /// Pole ze znakiem (dodatnie — obrys przeciwnie do ruchu wskazówek zegara).
    static func area(_ ring: PlanRing) -> Double {
        guard ring.count >= 3 else { return 0 }
        var sum = 0.0
        for i in ring.indices {
            let a = ring[i], b = ring[(i + 1) % ring.count]
            sum += Double(a.x * b.y - b.x * a.y)
        }
        return sum / 2
    }

    static func ccw(_ ring: PlanRing) -> PlanRing { area(ring) < 0 ? ring.reversed() : ring }

    static func bounds(_ rings: [PlanRing]) -> CGRect? {
        let points = rings.flatMap { $0 }
        guard let x0 = points.map(\.x).min(), let x1 = points.map(\.x).max(), let y0 = points.map(\.y).min(), let y1 = points.map(\.y).max()
        else { return nil }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    static func rect(_ x0: Double, _ y0: Double, _ x1: Double, _ y1: Double) -> PlanRing {
        [CGPoint(x: x0, y: y0), CGPoint(x: x1, y: y0), CGPoint(x: x1, y: y1), CGPoint(x: x0, y: y1)]
    }

    static func centre(_ ring: PlanRing) -> CGPoint {
        guard let b = bounds([ring]) else { return .zero }
        return CGPoint(x: b.midX, y: b.midY)
    }

    static func inside(_ ring: PlanRing, _ p: CGPoint) -> Bool {
        var result = false
        var j = ring.count - 1
        for i in ring.indices {
            let a = ring[i], b = ring[j]
            if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { result.toggle() }
            j = i
        }
        return result
    }

    static func isConvex(_ ring: PlanRing) -> Bool {
        var sign = 0.0
        for i in ring.indices {
            let a = ring[i], b = ring[(i + 1) % ring.count], c = ring[(i + 2) % ring.count]
            let cross = Double((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x))
            if abs(cross) < 1e-9 { continue }
            let turn: Double = cross > 0 ? 1 : -1
            if sign == 0 { sign = turn } else if turn != sign { return false }
        }
        return true
    }

    static func place(_ p: CGPoint, rotation: Double, centre c: CGPoint, offset: CGPoint) -> CGPoint {
        let t = rotation * Double.pi / 180
        let dx = Double(p.x - c.x), dy = Double(p.y - c.y)
        return CGPoint(x: cos(t) * dx - sin(t) * dy + Double(offset.x), y: sin(t) * dx + cos(t) * dy + Double(offset.y))
    }

    static func place(_ ring: PlanRing, rotation: Double, centre: CGPoint, offset: CGPoint) -> PlanRing {
        ring.map { place($0, rotation: rotation, centre: centre, offset: offset) }
    }

    static func normalizeRotation(_ deg: Double) -> Double { round(((deg.truncatingRemainder(dividingBy: 360)) + 360).truncatingRemainder(dividingBy: 360), 3) }

    static func pairKey(_ a: String, _ b: String) -> String { a < b ? "\(a)\u{0}\(b)" : "\(b)\u{0}\(a)" }

    /// Styki obrysów sal (jak `contacts` w CRM).
    static func contacts(_ outlines: [(key: String, ring: PlanRing)]) -> [PlanContact] {
        let rings = outlines.map { (key: $0.key, ring: ccw($0.ring)) }
        var found: [PlanContact] = []
        for i in rings.indices {
            for j in rings.indices where j > i {
                let A = rings[i].ring, B = rings[j].ring
                for p in A.indices {
                    let a0 = A[p], a1 = A[(p + 1) % A.count]
                    let el = hypot(Double(a1.x - a0.x), Double(a1.y - a0.y))
                    if el < 1e-9 { continue }
                    let ux = Double(a1.x - a0.x) / el, uy = Double(a1.y - a0.y) / el
                    let nx = -uy, ny = ux
                    for q in B.indices {
                        let b0 = B[q], b1 = B[(q + 1) % B.count]
                        let fx = Double(b1.x - b0.x), fy = Double(b1.y - b0.y)
                        let fl = hypot(fx, fy)
                        if fl < 1e-9 || abs(ux * fy - uy * fx) / fl > parallelSin || ux * fx + uy * fy > 0 { continue }
                        let d0 = Double(b0.x - a0.x) * nx + Double(b0.y - a0.y) * ny
                        let d1 = Double(b1.x - a0.x) * nx + Double(b1.y - a0.y) * ny
                        if max(d0, d1) > contactOverlap || min(d0, d1) < -contactMaxGap { continue }
                        let t0 = Double(b0.x - a0.x) * ux + Double(b0.y - a0.y) * uy
                        let t1 = Double(b1.x - a0.x) * ux + Double(b1.y - a0.y) * uy
                        let lo = max(0, min(t0, t1)), hi = min(el, max(t0, t1))
                        if hi - lo < contactMinOverlap { continue }
                        func at(_ t: Double) -> Double { d0 + (d1 - d0) * (t - t0) / (t1 - t0) }
                        let g0 = at(lo), g1 = at(hi)
                        let x0 = Double(a0.x), y0 = Double(a0.y)
                        found.append(PlanContact(
                            a: rings[i].key, b: rings[j].key,
                            segment: [round(x0 + ux * lo + nx * g0 / 2), round(y0 + uy * lo + ny * g0 / 2),
                                      round(x0 + ux * hi + nx * g1 / 2), round(y0 + uy * hi + ny * g1 / 2)],
                            gap: round(max(0, -(g0 + g1) / 2)), length: round(hi - lo)))
                    }
                }
            }
        }
        return found
    }

    /// Przyciąganie przesuwanej sali (jak `snapRoomMove` w CRM): krawędź naprzeciw krawędzi innej sali w odstępie `gap` albo
    /// w jednej linii z nią, potem wzdłuż tej krawędzi — narożniki albo druga para krawędzi. Zwraca przesunięcie.
    static func snapMove(_ moving: PlanRing, others: [PlanRing], gap: Double, tolerance: Double) -> CGVector {
        struct Candidate { var dx: Double; var dy: Double; var dist: Double; var nx: Double; var ny: Double; var facing: Bool }
        let M = ccw(moving)
        var candidates: [Candidate] = []
        for other in others {
            let O = ccw(other)
            for p in O.indices {
                let o0 = O[p], o1 = O[(p + 1) % O.count]
                let el = hypot(Double(o1.x - o0.x), Double(o1.y - o0.y))
                if el < 1e-9 { continue }
                let ux = Double(o1.x - o0.x) / el, uy = Double(o1.y - o0.y) / el
                let nx = -uy, ny = ux
                for q in M.indices {
                    let m0 = M[q], m1 = M[(q + 1) % M.count]
                    let fx = Double(m1.x - m0.x), fy = Double(m1.y - m0.y)
                    let fl = hypot(fx, fy)
                    if fl < 1e-9 || abs(ux * fy - uy * fx) / fl > parallelSin { continue }
                    let facing = ux * fx + uy * fy < 0
                    let dm = (Double(m0.x + m1.x) / 2 - Double(o0.x)) * nx + (Double(m0.y + m1.y) / 2 - Double(o0.y)) * ny
                    let delta = (facing ? -gap : 0) - dm
                    if abs(delta) > tolerance { continue }
                    let t0 = Double(m0.x - o0.x) * ux + Double(m0.y - o0.y) * uy
                    let t1 = Double(m1.x - o0.x) * ux + Double(m1.y - o0.y) * uy
                    let apart = max(0, min(t0, t1) - el, -max(t0, t1))
                    if apart > (facing ? tolerance : 3) { continue }
                    candidates.append(Candidate(dx: nx * delta, dy: ny * delta, dist: abs(delta), nx: nx, ny: ny, facing: facing))
                }
            }
        }
        func vertexSnap(_ dir: (Double, Double)?, _ shift: (Double, Double)) -> Candidate? {
            var best: Candidate?
            for other in others {
                for o in other {
                    for m in M {
                        let mx = Double(m.x) + shift.0, my = Double(m.y) + shift.1
                        if let dir {
                            let (dx, dy) = dir
                            let along = (Double(o.x) - mx) * dx + (Double(o.y) - my) * dy
                            let across = abs((Double(o.x) - mx) * -dy + (Double(o.y) - my) * dx)
                            if abs(along) <= tolerance, across <= 3, best == nil || abs(along) < best!.dist {
                                best = Candidate(dx: dx * along, dy: dy * along, dist: abs(along), nx: dx, ny: dy, facing: false)
                            }
                        } else {
                            let dist = hypot(Double(o.x) - mx, Double(o.y) - my)
                            if dist <= tolerance, best == nil || dist < best!.dist {
                                best = Candidate(dx: Double(o.x) - mx, dy: Double(o.y) - my, dist: dist, nx: 0, ny: 0, facing: false)
                            }
                        }
                    }
                }
            }
            return best
        }
        var first: Candidate?
        for c in candidates {
            if let f = first, !(c.dist < f.dist - 1e-9 || (abs(c.dist - f.dist) <= 1e-9 && c.facing && !f.facing)) { continue }
            first = c
        }
        guard let first else {
            let v = vertexSnap(nil, (0, 0))
            return CGVector(dx: v?.dx ?? 0, dy: v?.dy ?? 0)
        }
        let tx = -first.ny, ty = first.nx
        var second: Candidate?
        for c in candidates.filter({ abs($0.nx * tx + $0.ny * ty) > 0.999 }) + [vertexSnap((tx, ty), (first.dx, first.dy))].compactMap({ $0 }) {
            if second == nil || c.dist < second!.dist { second = c }
        }
        return CGVector(dx: first.dx + (second?.dx ?? 0), dy: first.dy + (second?.dy ?? 0))
    }

    /// Styki zebrane w pary sal (jak lista „Styki sal” w CRM).
    static func pairs(_ contacts: [PlanContact]) -> [PlanPair] {
        var out: [PlanPair] = []
        for c in contacts {
            let key = pairKey(c.a, c.b)
            if let i = out.firstIndex(where: { $0.id == key }) { out[i].length += c.length } else { out.append(PlanPair(id: key, a: c.a, b: c.b, length: c.length, gap: c.gap)) }
        }
        return out
    }

    /// Pas wycinania ścian wzdłuż ściany przesuwnej — jak `slidingBand` w CRM (tylko do opisu; liczy serwer).
    static func slidingBand(_ gap: Double) -> Double { round(min(0.6, max(0.05, gap / 2 + 0.15)), 3) }

    /// Końce odcinków rzutu (bez powtórzeń, co 1 mm) — przyciąganie punktów obrysu.
    static func endpoints(_ lines: PlanLinesFile?) -> [CGPoint] {
        guard let lines else { return [] }
        var seen = Set<String>()
        var out: [CGPoint] = []
        for flat in [lines.linie.sciany, lines.linie.podzialy, lines.linie.drzwi, lines.linie.inne] {
            var i = 0
            while i + 1 < flat.count && out.count < 100_000 {
                let id = "\(Int((flat[i] * 1000).rounded())),\(Int((flat[i + 1] * 1000).rounded()))"
                if seen.insert(id).inserted { out.append(CGPoint(x: flat[i], y: flat[i + 1])) }
                i += 2
            }
        }
        return out
    }

    static func nearest(_ points: [CGPoint], to p: CGPoint, within max: Double) -> CGPoint? {
        var best: CGPoint?
        var bestD = max * max
        for q in points {
            let d = Double((q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y))
            if d <= bestD { bestD = d; best = q }
        }
        return best
    }

    /// Prostokąt opisany na ścianach rzutu (bez ścian — na całym rysunku).
    static func wallsRect(_ lines: PlanLinesFile?) -> CGRect? {
        guard let lines else { return nil }
        let flat = lines.linie.sciany.isEmpty ? lines.linie.podzialy + lines.linie.drzwi + lines.linie.inne : lines.linie.sciany
        guard flat.count >= 4 else {
            return lines.zakres.count == 4 ? CGRect(x: lines.zakres[0], y: lines.zakres[1], width: lines.zakres[2] - lines.zakres[0], height: lines.zakres[3] - lines.zakres[1]) : nil
        }
        let xs = stride(from: 0, to: flat.count - 1, by: 2).map { flat[$0] }
        let ys = stride(from: 1, to: flat.count, by: 2).map { flat[$0] }
        guard let x0 = xs.min(), let x1 = xs.max(), let y0 = ys.min(), let y1 = ys.max(), x1 - x0 > 0.1, y1 - y0 > 0.1 else { return nil }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    /// Wnętrze sali z rzutu (jak `wallsInnerRect` w CRM): po licach wewnętrznych ścian narysowanych podwójną linią.
    static func wallsInnerRect(_ lines: PlanLinesFile?) -> CGRect? {
        guard let outer = wallsRect(lines), let walls = lines?.linie.sciany, !walls.isEmpty else { return wallsRect(lines) }
        var xs: [Double] = [], ys: [Double] = []
        var i = 0
        while i + 3 < walls.count {
            let ax = walls[i], ay = walls[i + 1], bx = walls[i + 2], by = walls[i + 3]
            if abs(ax - bx) < 1e-3, abs(by - ay) >= 0.3 * Double(outer.height) { xs.append((ax + bx) / 2) }
            if abs(ay - by) < 1e-3, abs(bx - ax) >= 0.3 * Double(outer.width) { ys.append((ay + by) / 2) }
            i += 4
        }
        func inner(_ values: [Double], _ from: Double, _ dir: Double) -> Double {
            values.filter { ($0 - from) * dir > 0.02 && ($0 - from) * dir <= 0.6 }.sorted { ($0 - $1) * dir < 0 }.first ?? from
        }
        let x0 = inner(xs, Double(outer.minX), 1), y0 = inner(ys, Double(outer.minY), 1)
        let x1 = inner(xs, Double(outer.maxX), -1), y1 = inner(ys, Double(outer.maxY), -1)
        return x1 - x0 > 0.5 && y1 - y0 > 0.5 ? CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0) : outer
    }

    /// Nazwa do porównań — jak `planNameKey` w CRM (bez wielkości liter, polskich znaków i podwójnych spacji).
    static func nameKey(_ name: String) -> String {
        name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pl_PL"))
            .replacingOccurrences(of: "ł", with: "l").replacingOccurrences(of: "Ł", with: "l").lowercased()
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    static func cleanName(_ name: String) -> String {
        String(name.replacingOccurrences(of: ";", with: ",").split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(150))
    }

    static func metres(_ value: Double, _ digits: Int = 2) -> String {
        String(format: "%.\(digits)f", value).replacingOccurrences(of: ".", with: ",")
    }
}
