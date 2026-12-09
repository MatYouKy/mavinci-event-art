import AppKit
import Foundation

// Ekran projekcyjny zwijany z sufitu (u475, rodzaj `projection_screen`) — te same liczby i bryły co `visualizationRollScreen.ts`
// w CRM i `rollscreen.py` w wizualizatorze: kaseta pod sufitem (biała albo czarna) albo maskownica ze szczeliną w suficie, płótno
// z czarną ramką (5 cm po bokach i na dole) i czarnym pasem u góry (tyle, ile trzeba, żeby dolna krawędź zeszła tak nisko, jak
// w sali), biała powierzchnia obrazu (grafika i wideo jak na ekranie LED i telewizorze), listwa obciążająca. Punkt montażu (z
// elementu) — sufit, środek kasety; x — przód ekranu (do widowni), z = 0 na suficie, w dół ujemne.

enum SceneRollScreen {
    enum Format: String, CaseIterable, Identifiable {
        case wide = "16:9", wide10 = "16:10", classic = "4:3"
        var id: String { rawValue }
        var ratio: Double {
            switch self {
            case .wide: return 16.0 / 9
            case .wide10: return 16.0 / 10
            case .classic: return 4.0 / 3
            }
        }
    }

    enum Casing: String, CaseIterable, Identifiable {
        case white, black, ceiling
        var id: String { rawValue }
        var label: String {
            switch self {
            case .white: return "Biała kaseta pod sufitem"
            case .black: return "Czarna kaseta pod sufitem"
            case .ceiling: return "W suficie (maskownica ze szczeliną)"
            }
        }
    }

    // Wymiary [m] (jak `ROLL_SCREEN` w CRM): szerokość obrazu, dolna krawędź po wysunięciu, ramka, najkrótszy pas u góry, kaseta
    // 10 × 10 cm z zaślepkami 8 cm, maskownica 7 cm × 4 mm ze szczeliną 12 mm, listwa 25 × 18 mm, płótno 1 mm.
    static let widths = 1.0...8.0, widthDefault = 3.0, bottoms = 0.2...6.0, bottomDefault = 1.0
    static let border = 0.05, minDrop = 0.05, casingSize = 0.1, cap = 0.08
    static let trimWidth = 0.07, trimThickness = 0.004, trimSlot = 0.012, trimReach = 0.04
    static let barHeight = 0.025, barDepth = 0.018, fabric = 0.001
    static let whiteColor = "#efefec", blackColor = "#1c1c1e", capColor = "#2b2c2f", borderColor = "#111113", surfaceColor = "#f4f4f1"
    static let slotColor = "#151516"

    struct Spec: Equatable {
        var width: Double
        var format: Format
        var bottom: Double
        var rolled: Bool
        var casing: Casing
        var ratio: Double { format.ratio }
    }

    /// Ekran z parametrów elementu (jak `rollScreenOf` w CRM): wartości spoza zakresu — do zakresu, brak — domyślne.
    static func of(_ item: SceneItem) -> Spec {
        let p = item.params
        func clamped(_ v: Double?, _ range: ClosedRange<Double>, _ fallback: Double) -> Double {
            guard let v, v.isFinite else { return fallback }
            return Swift.min(range.upperBound, Swift.max(range.lowerBound, v))
        }
        return Spec(width: clamped(p["width"]?.number, widths, widthDefault),
                    format: p["format"]?.string.flatMap(Format.init(rawValue:)) ?? .wide,
                    bottom: clamped(p["bottom"]?.number, bottoms, bottomDefault),
                    rolled: p["rolled"]?.bool == true,
                    casing: p["casing"]?.string.flatMap(Casing.init(rawValue:)) ?? .white)
    }

    struct Layout {
        var imageW, imageH, fabricW, length, depth, top, bottom, z0, z1, drop, lowest: Double
        var fits: Bool
    }

    /// Układ ekranu zamontowanego na wysokości `mount` (jak `rollScreenLayout` w CRM); z względem sufitu.
    static func layout(_ spec: Spec, mount: Double) -> Layout {
        let imageW = spec.width, imageH = spec.width / spec.ratio
        let fabricW = imageW + 2 * border
        let inCeiling = spec.casing == .ceiling
        let top = inCeiling ? -trimThickness : -casingSize
        let highest = top - minDrop - imageH - border
        let wanted = spec.bottom - mount
        let bottom = Swift.min(wanted, highest)
        let z0 = bottom + border
        return Layout(imageW: imageW, imageH: imageH, fabricW: fabricW,
                      length: inCeiling ? fabricW + 2 * trimReach : fabricW + 2 * cap, depth: inCeiling ? trimWidth : casingSize,
                      top: top, bottom: bottom, z0: z0, z1: z0 + imageH, drop: top - (z0 + imageH), lowest: bottom + mount,
                      fits: wanted <= highest + 1e-9)
    }

    /// Obrys na rzucie (kaseta albo maskownica) w układzie elementu.
    static func footprint(_ spec: Spec, mount: Double) -> (x0: Double, x1: Double, y0: Double, y1: Double) {
        let L = layout(spec, mount: mount)
        return (-L.depth / 2, L.depth / 2, -L.length / 2, L.length / 2)
    }

    /// Biała powierzchnia obrazu w układzie elementu (z względem sufitu); `nil` — zwinięty.
    static func image(_ spec: Spec, mount: Double) -> (x: Double, y0: Double, y1: Double, z0: Double, z1: Double)? {
        guard !spec.rolled else { return nil }
        let L = layout(spec, mount: mount)
        return (fabric / 2 + 0.0004, -L.imageW / 2, L.imageW / 2, L.z0, L.z1)
    }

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

    /// Bryła ekranu (jak `rollScreenMeshes` w CRM): punkt montażu w (0, 0, 0), w dół ujemne.
    static func meshes(_ spec: Spec, mount: Double) -> [StructureMesh] {
        let L = layout(spec, mount: mount)
        let mm = SceneStructures.mm
        let id = "rollscreen:\(mm(spec.width)):\(spec.format.rawValue):\(spec.casing.rawValue):\(spec.rolled ? "up" : String(mm(L.bottom)))"
        return SceneStructures.cached(id) {
            let parts = Parts()
            let shell = spec.casing == .black ? blackColor : whiteColor
            if spec.casing == .ceiling {
                // Maskownica w suficie ze szczeliną, przez którą wychodzi płótno; kaseta nad sufitem (niewidoczna).
                let hy = L.length / 2, hx = trimWidth / 2, s = trimSlot / 2, t = trimThickness
                let trim = parts.of(whiteColor)
                trim.box(-hx, -s, -hy, hy, -t, 0)
                trim.box(s, hx, -hy, hy, -t, 0)
                trim.box(-s, s, -hy, -L.fabricW / 2 - 0.005, -t, 0)
                trim.box(-s, s, L.fabricW / 2 + 0.005, hy, -t, 0)
                parts.of(slotColor).box(-s, s, -L.fabricW / 2 - 0.005, L.fabricW / 2 + 0.005, -t, -t + 0.0005)
            } else {
                // Kaseta pod sufitem z zaślepkami (silnik po jednej stronie).
                let hy = L.length / 2, h = casingSize / 2
                parts.of(shell).box(-h, h, -hy + cap / 4, hy - cap / 4, -casingSize, 0)
                let ends = parts.of(capColor)
                ends.box(-h - 0.002, h + 0.002, -hy, -hy + cap / 4, -casingSize - 0.002, 0)
                ends.box(-h - 0.002, h + 0.002, hy - cap / 4, hy, -casingSize - 0.002, 0)
            }
            let f = fabric / 2, half = L.fabricW / 2
            let bar = parts.of(shell)
            if spec.rolled {
                // Zwinięty: listwa pod kasetą (w szczelinie maskownicy).
                bar.box(-barDepth / 2, barDepth / 2, -half - 0.005, half + 0.005, L.top - barHeight, L.top)
            } else {
                // Płótno: czarne (ramki, pas u góry, tył), na froncie biała powierzchnia obrazu; listwa na dolnej krawędzi.
                parts.of(borderColor).box(-f, f, -half, half, L.bottom, L.top)
                parts.of(surfaceColor).box(f, f + 0.0004, -L.imageW / 2, L.imageW / 2, L.z0, L.z1)
                bar.box(-barDepth / 2, barDepth / 2, -half - 0.005, half + 0.005, L.bottom, L.bottom + barHeight)
            }
            return parts.done("prop:\(id)")
        }
    }
}
