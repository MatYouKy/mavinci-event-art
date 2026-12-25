import AppKit
import Foundation

// Światła w wizualizacji (u413) — te same reguły co `visualizationLights.ts` w CRM: podgląd, jak urządzenia oświetleniowe
// rysują się w sali — sala przygaszona (suwak „Sala”), każde urządzenie świeci swoim kolorem, jasnością i kątem w kierunku
// głowicy (głowa ruchoma: pochylenie i obrót, PAR: pochylenie na pałąku), snop widać w powietrzu (suwak „Dym”), plama
// światła pada na podłogę, ściany i bryły, soczewki świecą. To wygląd do oceny aranżacji, nie symulacja fotometryczna:
// jasność i kąt są umowne (bez danych z kart producentów), cieni brak.
// Ustawienia sceny: `VisualizationSceneDoc.lighting`; urządzenia: `params["light_*"]`, `beam`, `aim_tilt`, `aim_pan`.

/// Światła sceny: włączone (sala przygaszona), światło sali i dym [0–100].
struct SceneLighting: Codable, Equatable {
    var on: Bool
    var ambient: Double
    var haze: Double

    static let standard = SceneLighting(on: false, ambient: 20, haze: 40)

    /// Do zapisu w scenie: domyślne — `nil` (jak `checkSceneLighting` w CRM).
    var saved: SceneLighting? {
        let next = SceneLighting(on: on, ambient: Self.clamp(ambient), haze: Self.clamp(haze))
        return next == Self.standard ? nil : next
    }
    private static func clamp(_ v: Double) -> Double { v.isFinite ? Swift.min(100, Swift.max(0, v.rounded())) : 0 }
}

/// Barwa do wyboru w panelu urządzenia.
struct LightColor: Identifiable {
    let label: String
    let hex: String
    var id: String { hex }
}

/// Światło urządzenia z parametrów elementu.
struct FixtureLight: Equatable {
    var on: Bool
    var color: String
    var level: Double
    var beam: Double
    var aim: FixtureAim
}

/// Światło urządzenia w sali (układ rzutu: metry, z w górę).
struct SceneLight {
    let itemID: String
    /// Środek przedniej soczewki i kierunek świecenia (jednostkowy).
    let origin: SIMD3<Double>
    let dir: SIMD3<Double>
    let color: String
    /// Jasność 0–1 (0 — urządzenie nie świeci, soczewki ciemne).
    let level: Double
    /// Pełny kąt stożka [°].
    let beam: Double
    /// Promień soczewki (początek snopa) [m].
    let aperture: Double
    /// Środki soczewek (poświata) i ich promień [m].
    let cells: [SIMD3<Double>]
    let cellRadius: Double
    /// Długość snopa: do podłogi, sufitu albo ściany, najwyżej `SceneLights.reach` (u453: snop cały w kuli lustrzanej — do kuli).
    var length: Double
    /// Gdzie snop się kończy: podłoga, ściana (odcinek ściany) albo sufit / otwarta przestrzeń (i kula lustrzana).
    var end: SceneLights.End
    /// Gobo (u423) i układ tarczy w snopie (`SceneGobos.frame`); `nil` — bez gobo.
    var gobo: FixtureGobo? = nil
    var goboU = SIMD3<Double>(0, 0, 0)
    var goboV = SIMD3<Double>(0, 0, 0)
    /// Kierunek poświat (u453: odblask w kuli lustrzanej — do głowy, która ją oświetla); `nil` — kierunek świecenia.
    var cellDir: SIMD3<Double>? = nil
}

/// Gobo urządzenia (u423, jak `FixtureGobo` w CRM): wzór (`SceneGobos.patterns`) albo własny obraz (`grafika/…png`), obrót [°], negatyw.
struct FixtureGobo: Equatable {
    var key: String
    var angle: Double
    var invert: Bool
}

/// Kształt na tarczy gobo w kole jednostkowym (x w prawo, y w górę): koło, pierścień albo wielokąt — jak `GoboShape` w CRM.
enum GoboShape: Equatable {
    case circle(Double, Double, Double)
    case ring(Double, Double, Double, Double)
    case polygon([SIMD2<Double>])
}

/// Gobo (u423, jak „Gobo” w `visualizationLights.ts` — te same wzory i liczby): wzory, parametry urządzenia, układ tarczy w snopie,
/// obraz tarczy (czarne tło, kształty przepuszczające światło białe, poza kołem czarno).
enum SceneGobos {
    struct Pattern: Identifiable {
        let id: String
        let label: String
        let shapes: [GoboShape]
    }

    /// Najdłuższy bok własnego gobo po przygotowaniu [px].
    static let maxPixels = 512
    /// Bok obrazu tarczy [px] i promień tarczy w obrazie (ułamek połowy boku).
    static let side = 256
    private static let disc = 0.98

    private static func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
    private static func polar(_ degrees: Double, _ r: Double) -> SIMD2<Double> {
        SIMD2(r3(cos(degrees * .pi / 180) * r), r3(sin(degrees * .pi / 180) * r))
    }
    private static func star(_ points: Int, _ outer: Double, _ inner: Double, turn: Double = 90) -> [SIMD2<Double>] {
        (0..<(points * 2)).map { k in polar(turn + Double(k) * 180 / Double(points), k % 2 == 0 ? outer : inner) }
    }
    private static func around(_ n: Int, _ radius: Double, _ size: Double, turn: Double = 90) -> [GoboShape] {
        (0..<n).map { k in
            let p = polar(turn + Double(k) * 360 / Double(n), radius)
            return .circle(p.x, p.y, size)
        }
    }

    static let patterns: [Pattern] = [
        Pattern(id: "kropki", label: "Kropki", shapes: [.circle(0, 0, 0.17)] + around(6, 0.55, 0.17)),
        Pattern(id: "gwiazda", label: "Gwiazda", shapes: [.polygon(star(5, 0.92, 0.38))]),
        Pattern(id: "pierscienie", label: "Pierścienie", shapes: [.circle(0, 0, 0.14), .ring(0, 0, 0.32, 0.48), .ring(0, 0, 0.66, 0.84)]),
        Pattern(id: "paski", label: "Paski", shapes: [-0.72, -0.36, 0, 0.36, 0.72].map { (x: Double) -> GoboShape in
            let a = x - 0.09, b = x + 0.09
            return .polygon([SIMD2<Double>(a, -1), SIMD2<Double>(b, -1), SIMD2<Double>(b, 1), SIMD2<Double>(a, 1)])
        }),
        Pattern(id: "kwiat", label: "Kwiat", shapes: [.circle(0, 0, 0.2)] + around(8, 0.6, 0.24)),
        Pattern(id: "trojkaty", label: "Trójkąty", shapes: [90.0, 210, 330].map { (t: Double) -> GoboShape in
            .polygon([polar(t, 0.88), polar(t + 60, 0.3), polar(t - 60, 0.3)])
        }),
        Pattern(id: "lisc", label: "Rozbicie (liście)", shapes: [
            [0.38, 0.53, 0.11], [-0.5, -0.11, 0.08], [-0.16, -0.01, 0.08], [0.22, 0.1, 0.13], [0.13, -0.25, 0.13], [-0.56, -0.57, 0.1],
            [-0.61, 0.46, 0.15], [-0.18, 0.73, 0.16], [0.59, 0.24, 0.16], [0.52, -0.47, 0.14], [-0.72, -0.32, 0.12], [-0.28, 0.4, 0.1],
            [0.07, 0.38, 0.12], [-0.24, -0.36, 0.2], [-0.7, 0.12, 0.09], [0.15, -0.71, 0.16], [0.5, -0.15, 0.1], [0.78, -0.19, 0.1],
        ].map { (v: [Double]) -> GoboShape in .circle(v[0], v[1], v[2]) }),
    ]

    static func pattern(_ key: String) -> Pattern? { patterns.first { $0.id == key } }
    /// Własne gobo (ścieżka grafiki) albo `nil` — wzór.
    static func file(_ key: String) -> String? { SceneGraphics.isPath(key) ? key : nil }
    static func isKey(_ key: String) -> Bool { pattern(key) != nil || file(key) != nil }

    /// Gobo mają projektory gobo (u424) i głowy spot / beam (jedna soczewka) — wash, PAR, lampy retro i belki LED go nie mają.
    static func capable(_ type: String?, look: String) -> Bool {
        FixtureAim.kind(type) == "gobo" || (FixtureAim.kind(type) == "moving_head" && look == "lens")
    }

    static func gobo(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> FixtureGobo? {
        guard capable(item.params["type"]?.string, look: SceneStructures.look(entry)), let key = item.params["gobo"]?.string, isKey(key) else { return nil }
        let angle = item.params["gobo_angle"]?.number ?? 0
        return FixtureGobo(key: key, angle: min(180, max(-180, angle.isFinite ? angle : 0)), invert: item.params["gobo_invert"] == .flag(true))
    }

    /// Nowe gobo w parametrach (`nil` — bez gobo); obrót 0 i bez negatywu — bez zapisu.
    static func apply(_ gobo: FixtureGobo?, to item: inout SceneItem) {
        for key in ["gobo", "gobo_angle", "gobo_invert"] { item.params[key] = nil }
        guard let gobo, isKey(gobo.key) else { return }
        item.params["gobo"] = .text(gobo.key)
        let angle = min(180, max(-180, gobo.angle.isFinite ? gobo.angle.rounded() : 0))
        if angle != 0 { item.params["gobo_angle"] = .number(angle) }
        if gobo.invert { item.params["gobo_invert"] = .flag(true) }
    }

    /// Układ tarczy w snopie (jak `goboFrame` w CRM): `u` — w prawo, `v` — w górę obrazu patrząc wzdłuż snopa od urządzenia,
    /// obrócone o `angle` (dodatni — w lewo).
    static func frame(_ w: SIMD3<Double>, angle: Double) -> (u: SIMD3<Double>, v: SIMD3<Double>) {
        let helper = abs(w.z) < 0.99 ? SIMD3<Double>(0, 0, 1) : SIMD3<Double>(1, 0, 0)
        let cu = SceneStructures.cross(w, helper)
        let length = SceneStructures.dot(cu, cu).squareRoot()
        let u = length > 0 ? cu / length : cu
        let v = SceneStructures.cross(u, w)
        let a = angle * .pi / 180
        return (u * cos(a) + v * sin(a), v * cos(a) - u * sin(a))
    }

    /// Obraz tarczy w odcieniach szarości (`side` × `side`): wzór z kształtów albo własny obraz przycięty do kwadratu.
    static func image(_ key: String, file: CGImage?) -> CGImage? {
        let size = side
        guard let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
        let edge = Double(size), r = edge / 2 * disc
        ctx.setFillColor(gray: 0, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: edge, height: edge))
        ctx.addEllipse(in: CGRect(x: edge / 2 - r, y: edge / 2 - r, width: 2 * r, height: 2 * r))
        ctx.clip()
        // CGContext: y w górę — jak współrzędne tarczy.
        func at(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: edge / 2 + x * r, y: edge / 2 + y * r) }
        if let pattern = pattern(key) {
            ctx.setFillColor(gray: 1, alpha: 1)
            for shape in pattern.shapes {
                switch shape {
                case .circle(let x, let y, let radius):
                    let c = at(x, y)
                    ctx.fillEllipse(in: CGRect(x: c.x - radius * r, y: c.y - radius * r, width: 2 * radius * r, height: 2 * radius * r))
                case .ring(let x, let y, let inner, let outer):
                    let c = at(x, y)
                    ctx.beginPath()
                    ctx.addEllipse(in: CGRect(x: c.x - outer * r, y: c.y - outer * r, width: 2 * outer * r, height: 2 * outer * r))
                    ctx.addEllipse(in: CGRect(x: c.x - inner * r, y: c.y - inner * r, width: 2 * inner * r, height: 2 * inner * r))
                    ctx.fillPath(using: .evenOdd)
                case .polygon(let points):
                    guard let first = points.first else { continue }
                    ctx.beginPath()
                    ctx.move(to: at(first.x, first.y))
                    for p in points.dropFirst() { ctx.addLine(to: at(p.x, p.y)) }
                    ctx.closePath()
                    ctx.fillPath()
                }
            }
        } else if let file {
            let s = min(file.width, file.height)
            guard s > 0, let square = file.cropping(to: CGRect(x: (file.width - s) / 2, y: (file.height - s) / 2, width: s, height: s)) else { return nil }
            ctx.interpolationQuality = .high
            ctx.draw(square, in: CGRect(x: 0, y: 0, width: edge, height: edge))
        } else {
            return nil
        }
        return ctx.makeImage()
    }

    /// Jasność tarczy w punkcie (x, y w kole jednostkowym, y w górę): 0–1; poza tarczą 0.
    static func sample(_ pixels: [UInt8], size: Int, x: Double, y: Double) -> Double {
        guard x * x + y * y < 1 else { return 0 }
        let px = min(size - 1, max(0, Int(((x + 1) / 2) * Double(size))))
        let py = min(size - 1, max(0, Int(((1 - y) / 2) * Double(size))))
        return Double(pixels[py * size + px]) / 255
    }

    /// Piksele obrazu tarczy (szarość, wiersz 0 — góra) i część tarczy przepuszczająca światło.
    static func bitmap(_ image: CGImage) -> (pixels: [UInt8], open: Double)? {
        let size = side
        var data = [UInt8](repeating: 0, count: size * size)
        let ok = data.withUnsafeMutableBytes { raw -> Bool in
            guard let ctx = CGContext(data: raw.baseAddress, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size,
                                      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
            return true
        }
        guard ok else { return nil }
        // Wiersz 0 bufora CGContext (bez odwrócenia) to góra obrazu.
        var sum = 0.0, n = 0.0
        let c = Double(size) / 2, r2 = pow(c * disc, 2)
        for y in 0..<size {
            for x in 0..<size where pow(Double(x) + 0.5 - c, 2) + pow(Double(y) + 0.5 - c, 2) <= r2 {
                sum += Double(data[y * size + x]); n += 1
            }
        }
        return (data, n > 0 ? sum / (255 * n) : 0)
    }
}

enum SceneLights {
    /// Kolory do wyboru (barwy jak z filtrów i diod RGBW; „Biel ciepła” ok. 3000 K).
    static let colors: [LightColor] = [
        LightColor(label: "Żarówka", hex: "#ffa046"),
        LightColor(label: "Biel ciepła", hex: "#ffc27a"), LightColor(label: "Biel", hex: "#fff3e2"),
        LightColor(label: "Biel zimna", hex: "#e4eeff"), LightColor(label: "Bursztyn", hex: "#ff9a1f"),
        LightColor(label: "Czerwony", hex: "#ff2a1a"), LightColor(label: "Magenta", hex: "#ff1ad6"),
        LightColor(label: "Różowy", hex: "#ff4f9e"), LightColor(label: "Fiolet", hex: "#8a3cff"),
        LightColor(label: "Niebieski", hex: "#2c5cff"), LightColor(label: "Turkus", hex: "#18d0c8"),
        LightColor(label: "Zielony", hex: "#2ae05a"),
    ]
    static let defaultColor = "#fff3e2"
    /// Lampa retro (u414) świeci domyślnie jak żarówka (emulacja halogenu w Portman EVO).
    static let retroColor = "#ffa046"
    /// Cameo Matrix Panel 3 WW (u532, lampa retro) — diody 3300 K: „Biel ciepła” (jak `MATRIX_DEFAULT_COLOR` w CRM).
    static let matrixColor = "#ffc27a"
    static func defaultColor(_ type: String, _ entry: SceneCatalogEntry? = nil) -> String {
        guard FixtureAim.kind(type) == "retro" else { return defaultColor }
        return SceneStructures.matrixModel(entry) != nil ? matrixColor : retroColor
    }
    /// Kąt świecenia [°] (pełny kąt stożka).
    static let beamRange = 2.0...120.0
    /// Snop najdalej na tyle metrów (duże sale, światło w otwartą przestrzeń).
    static let reach = 30.0

    /// Gdzie kończy się snop (u413): plama na podłodze albo na ścianie (punkt trafienia i normalna ściany do wnętrza).
    enum End {
        case floor
        case wall(normal: SIMD2<Double>)
        case open
    }

    /// Domyślny kąt: z karty producenta (`light["beam"]`, u414), bez niego według bryły (wash z 7 soczewkami — szerszy; lampa retro
    /// 60°, belka LED 30°).
    static func defaultBeam(type: String, look: String, entry: SceneCatalogEntry? = nil) -> Double {
        if let card = entry?.light?["beam"]?.number, card.isFinite, beamRange.contains(card) { return card }
        switch FixtureAim.kind(type) {
        case "par": return 25
        case "retro": return 60
        case "bar": return 30
        // Projektor gobo (u424): obiektyw ok. 25° (np. ADJ Ikon — 25, 32 albo 43°).
        case "gobo": return 25
        default: return look == "cells" ? 30 : 15
        }
    }

    private static func isHex(_ text: String) -> Bool { NSColor(hex: text) != nil }
    private static func kind(_ params: [String: SceneParam]) -> String { FixtureAim.kind(params["type"]?.string) }

    /// Kierunek głowicy z parametrów (siatka urządzenia) — bez zapisanego: jak przed u413.
    static func aim(_ item: SceneItem) -> FixtureAim {
        let type = kind(item.params)
        let base = FixtureAim.defaults(type)
        return FixtureAim(tilt: item.params["aim_tilt"]?.number ?? base.tilt, pan: item.params["aim_pan"]?.number ?? base.pan).clamped(type)
    }

    static func light(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> FixtureLight {
        let p = item.params
        let type = kind(p)
        let level = p["light_level"]?.number.flatMap { $0.isFinite ? $0 : nil }
        let beam = p["beam"]?.number.flatMap { $0.isFinite ? $0 : nil }
        let color = p["light_color"]?.string.flatMap { isHex($0) ? $0.lowercased() : nil }
        return FixtureLight(on: p["light_on"]?.bool != false, color: color ?? defaultColor(type, entry),
                            level: level.map { Swift.min(100, Swift.max(0, $0)) } ?? 100,
                            beam: beam.map { Swift.min(beamRange.upperBound, Swift.max(beamRange.lowerBound, $0)) }
                                ?? defaultBeam(type: type, look: SceneStructures.look(entry), entry: entry),
                            aim: aim(item))
    }

    /// Parametry z nowym światłem: zapisane tylko różne od domyślnych (`light_on` tylko `false`), domyślne usunięte
    /// (jak `withFixtureLight` w CRM).
    static func apply(_ light: FixtureLight, to item: inout SceneItem, entry: SceneCatalogEntry?) {
        let type = kind(item.params)
        for key in ["light_on", "light_color", "light_level", "beam", "aim_tilt", "aim_pan"] { item.params[key] = nil }
        let base = FixtureAim.defaults(type)
        let aim = light.aim.clamped(type)
        if !light.on { item.params["light_on"] = .flag(false) }
        let color = isHex(light.color) ? light.color.lowercased() : defaultColor(type, entry)
        if color != defaultColor(type, entry) { item.params["light_color"] = .text(color) }
        let level = Swift.min(100, Swift.max(0, light.level.rounded()))
        if level != 100 { item.params["light_level"] = .number(level) }
        let beam = Swift.min(beamRange.upperBound, Swift.max(beamRange.lowerBound, light.beam.rounded()))
        if beam != defaultBeam(type: type, look: SceneStructures.look(entry), entry: entry).rounded() { item.params["beam"] = .number(beam) }
        if aim.tilt != base.tilt { item.params["aim_tilt"] = .number(aim.tilt) }
        if type == "moving_head" && aim.pan != base.pan { item.params["aim_pan"] = .number(aim.pan) }
    }

    /// Odległość wzdłuż promienia do podłogi (z = 0), sufitu albo najbliższej ściany (odcinki x1, y1, x2, y2) i co go kończy.
    static func length(_ origin: SIMD3<Double>, _ dir: SIMD3<Double>, ceiling: Double, walls: [Double]) -> (length: Double, end: End) {
        var best = reach
        var end = End.open
        if dir.z < -1e-4 {
            let t = -origin.z / dir.z
            if t < best { best = t; end = .floor }
        } else if dir.z > 1e-4 && origin.z < ceiling {
            best = Swift.min(best, (ceiling - origin.z) / dir.z)
        }
        var i = 0
        while i + 3 < walls.count {
            let ax = walls[i], ay = walls[i + 1], ex = walls[i + 2] - ax, ey = walls[i + 3] - ay
            i += 4
            let den = dir.x * ey - dir.y * ex
            guard abs(den) > 1e-9 else { continue }
            let qx = ax - origin.x, qy = ay - origin.y
            let t = (qx * ey - qy * ex) / den
            let u = (qx * dir.y - qy * dir.x) / den
            guard t > 0.05, u >= 0, u <= 1, t < best else { continue }
            best = t
            // Normalna ściany zwrócona do urządzenia (do wnętrza).
            let l = Swift.max(1e-9, (ex * ex + ey * ey).squareRoot())
            var n = SIMD2<Double>(-ey / l, ex / l)
            if n.x * dir.x + n.y * dir.y > 0 { n = -n }
            end = .wall(normal: n)
        }
        return (Swift.max(0.05, best), end)
    }

    /// Odbicia od kuli lustrzanej (u453, jak `MIRROR_REFLECTION` w CRM): światło głowy ruchomej spot / beam (jedna soczewka), które
    /// trafia w kulę, odbija się od oświetlonych lusterek (zwróconych do głowy, w stożku jej światła) — wąskie snopy (`beam` [°])
    /// w barwie światła, słabsze (`level` × jasność głowy), od lusterka do podłogi, sufitu albo ściany. Rysowane równo co któreś
    /// lusterko: najwyżej `perHit` na trafienie (głowa × kula), przy wielu trafieniach mniej (najmniej `minPerHit`), razem najwyżej
    /// `total` (światła urządzeń mają pierwszeństwo). Snop głowy, który cały mieści się w obrysie kuli, kończy się na niej; w kuli,
    /// od strony głowy, błyszczy odblask (`glint` × promień kuli). Kula stoi (bez obrotu silnika).
    enum Reflection {
        static let beam = 1.6, level = 0.55, aperture = 0.01, glint = 0.15
        static let perHit = 48, minPerHit = 12, total = 160
    }

    /// Kula lustrzana w sali: środek, promień i normalne lusterek (obrót elementu).
    private struct Ball {
        let id: String
        let center: SIMD3<Double>
        let r: Double
        let normals: [SIMD3<Double>]
    }

    private static func ball(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Ball {
        let d = SceneGeometry.mirrorBallDiameter(item, entry)
        let t = item.rotation * .pi / 180
        let c = cos(t), s = sin(t)
        // Punkt zawieszenia na wysokości elementu, kula pod silnikiem i łańcuchem (jak `SceneStructures.mirrorBall`).
        let height = SceneStructures.MirrorBall.height(d, motor: SceneGeometry.mirrorBallMotor(item, diameter: d),
                                                       chain: SceneGeometry.mirrorBallChain(item))
        let normals = SceneStructures.MirrorBall.tiles(d).map { SIMD3<Double>($0.n.x * c - $0.n.y * s, $0.n.x * s + $0.n.y * c, $0.n.z) }
        return Ball(id: item.id, center: SIMD3(item.x, item.y, item.z - height + d / 2), r: d / 2, normals: normals)
    }

    private static func norm(_ v: SIMD3<Double>) -> Double { (v * v).sum().squareRoot() }
    /// Tangens połowy kąta snopu.
    private static func halfTan(_ light: SceneLight) -> Double { tan(Swift.min(170, light.beam) / 2 * .pi / 180) }
    /// Odległość punktu (względem soczewki) od osi snopu i odległość wzdłuż osi.
    private static func axial(_ light: SceneLight, _ q: SIMD3<Double>) -> (t: Double, off: Double) {
        let t = SceneStructures.dot(q, light.dir)
        return (t, norm(q - light.dir * t))
    }

    /// Czy snop sięga kuli (kula przed soczewką, w stożku, nie za podłogą / ścianą). Snop, który cały mieści się w obrysie kuli,
    /// kończy się na niej (`length` skracane, bez plamy).
    private static func hit(_ light: inout SceneLight, _ ball: Ball) -> Bool {
        let a = axial(light, ball.center - light.origin)
        let spread = light.aperture + a.t * halfTan(light)
        guard a.t > 0, a.off <= spread + ball.r, a.t - ball.r <= light.length else { return false }
        if a.off + spread <= ball.r {
            let stop = Swift.max(0.05, a.t - Swift.max(0, ball.r * ball.r - a.off * a.off).squareRoot())
            if stop < light.length {
                light.length = stop
                light.end = .open
            }
        }
        return true
    }

    /// Odbicia światła od kuli (najwyżej `count`, równo co któreś z oświetlonych lusterek).
    private static func reflections(_ light: SceneLight, _ ball: Ball, count: Int, ceiling: Double, walls: [Double]) -> [SceneLight] {
        let tanHalf = halfTan(light)
        // Lusterka zwrócone do głowy i w stożku jej światła; promień odbity r = d − 2 (d·n) n.
        var lit: [(at: SIMD3<Double>, dir: SIMD3<Double>)] = []
        for n in ball.normals {
            let at = ball.center + n * ball.r
            let q = at - light.origin
            let a = axial(light, q)
            guard a.t > 0, a.off <= light.aperture + a.t * tanHalf else { continue }
            let d = q / norm(q)
            let dn = SceneStructures.dot(d, n)
            guard dn < -1e-6 else { continue }
            lit.append((at: at, dir: d - n * (2 * dn)))
        }
        let k = Swift.min(count, lit.count)
        let toLight = light.origin - ball.center
        let glintDir = toLight / Swift.max(1e-9, norm(toLight))
        let glint = ball.center + glintDir * ball.r
        return (0..<k).map { (i: Int) -> SceneLight in
            let pick = lit[Int((Double(i) + 0.5) * Double(lit.count) / Double(k))]
            let unit = pick.dir / norm(pick.dir)
            let end = SceneLights.length(pick.at, unit, ceiling: ceiling, walls: walls)
            var made = SceneLight(itemID: ball.id, origin: pick.at, dir: unit, color: light.color, level: light.level * Reflection.level,
                                  beam: Reflection.beam, aperture: Reflection.aperture, cells: i == 0 ? [glint] : [],
                                  cellRadius: ball.r * Reflection.glint, length: end.length, end: end.end)
            made.cellDir = glintDir
            return made
        }
    }

    /// Światła urządzeń w scenie (kolejność elementów): położenie i kierunek z bryły urządzenia (`fixtureBeam`), obrót elementu
    /// i wysokość montażu; snop do podłogi, sufitu albo ściany. Po nich odbicia od kul lustrzanych (u453, `Reflection`).
    static func lights(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, ceiling: Double, walls: [Double]) -> [SceneLight] {
        var out: [SceneLight] = []
        // Światła głów ruchomych spot / beam (jedna soczewka; indeksy w `out`) — tylko one odbijają się od kul lustrzanych (u453).
        var spots: [Int] = []
        for item in items where item.kind == .fixture {
            let e = entry(item)
            let size = e?.size ?? SceneGeometry.defaultSize
            let fixture = SceneLights.light(item, e)
            // Na statywie — jak stojące (u439: Portman P2 stojąca świeci z wysokości na podstawie, na statywie — bez niej); belka LED
            // (u533) pionowo — stojąca albo na statywie.
            let mount = FixtureAim.mount(item.params)
            let type = item.params["type"]?.string ?? "moving_head"
            let beam = SceneStructures.fixtureBeam(type: type, look: SceneStructures.look(e),
                                                   mount: mount, w: size.w, d: size.d, h: size.h, aim: fixture.aim, spec: FixtureSpec.of(e),
                                                   wall: SceneStructures.Matrix3ww.wall(item, e))
            let spot = FixtureAim.kind(type) == "moving_head" && SceneStructures.look(e) == "lens"
            let t = item.rotation * .pi / 180
            let c = cos(t), s = sin(t)
            func place(_ p: SIMD3<Double>) -> SIMD3<Double> { SIMD3(item.x + p.x * c - p.y * s, item.y + p.x * s + p.y * c, item.z + p.z) }
            let dir = SIMD3<Double>(beam.dir.x * c - beam.dir.y * s, beam.dir.x * s + beam.dir.y * c, beam.dir.z)
            // Belka LED (u414) świeci z kilku odcinków wzdłuż belki — poświaty sekcji przy pierwszym.
            for (k, local) in beam.origins.enumerated() {
                let origin = place(local)
                let hit = SceneLights.length(origin, dir, ceiling: ceiling, walls: walls)
                var light = SceneLight(itemID: item.id, origin: origin, dir: dir, color: fixture.color, level: fixture.on ? fixture.level / 100 : 0,
                                       beam: fixture.beam, aperture: beam.aperture, cells: k == 0 ? beam.cells.map(place) : [],
                                       cellRadius: beam.radius, length: hit.length, end: hit.end)
                // Gobo (u423): tarcza i jej układ w snopie.
                if let gobo = SceneGobos.gobo(item, e) {
                    let frame = SceneGobos.frame(dir, angle: gobo.angle)
                    light.gobo = gobo
                    light.goboU = frame.u
                    light.goboV = frame.v
                }
                if spot && light.level > 0 { spots.append(out.count) }
                out.append(light)
            }
        }
        let balls: [Ball] = spots.isEmpty ? [] : items.filter { $0.kind == .mirror_ball }.map { ball($0, entry($0)) }
        guard !balls.isEmpty else { return out }
        // Trafienia (głowa × kula; kule bliżej głowy najpierw — snop zatrzymany na bliższej nie sięga dalszej) dzielą `total` odbić
        // po równo.
        var hits: [(light: Int, ball: Ball)] = []
        for index in spots {
            let order = balls.indices.sorted { (a: Int, b: Int) -> Bool in
                let ta = SceneStructures.dot(balls[a].center - out[index].origin, out[index].dir)
                let tb = SceneStructures.dot(balls[b].center - out[index].origin, out[index].dir)
                return ta != tb ? ta < tb : a < b
            }
            for b in order where hit(&out[index], balls[b]) { hits.append((light: index, ball: balls[b])) }
        }
        let per = Swift.min(Reflection.perHit, Swift.max(Reflection.minPerHit, Reflection.total / Swift.max(1, hits.count)))
        var left = Reflection.total
        for h in hits {
            if left <= 0 { break }
            let made = reflections(out[h.light], h.ball, count: Swift.min(per, left), ceiling: ceiling, walls: walls)
            left -= made.count
            out.append(contentsOf: made)
        }
        return out
    }

    /// Kolor świecącej soczewki: barwa światła rozjaśniona (jasność 0 — ciemne szkło), jak `glowColor` w CRM.
    static func glow(_ light: SceneLight) -> NSColor { glow(color: light.color, level: light.level) }

    static func glow(color: String, level: Double) -> NSColor {
        let c = (NSColor(hex: color) ?? .white).usingColorSpace(.sRGB) ?? .white
        let k = Swift.min(1, Swift.max(0, level))
        let dark: [Double] = [0.11, 0.12, 0.14]
        let lit = [c.redComponent, c.greenComponent, c.blueComponent].map { Swift.min(1, Double($0) * 0.8 + 0.25) }
        let mix = (0..<3).map { dark[$0] + (lit[$0] - dark[$0]) * k }
        return NSColor(srgbRed: CGFloat(mix[0]), green: CGFloat(mix[1]), blue: CGFloat(mix[2]), alpha: 1)
    }
}
