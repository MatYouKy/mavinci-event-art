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
    /// Długość snopa: do podłogi, sufitu albo ściany, najwyżej `SceneLights.reach`.
    let length: Double
    /// Gdzie snop się kończy: podłoga, ściana (odcinek ściany) albo sufit / otwarta przestrzeń.
    let end: SceneLights.End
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
    static func defaultColor(_ type: String) -> String { FixtureAim.kind(type) == "retro" ? retroColor : defaultColor }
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
        return FixtureLight(on: p["light_on"]?.bool != false, color: color ?? defaultColor(type),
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
        let color = isHex(light.color) ? light.color.lowercased() : defaultColor(type)
        if color != defaultColor(type) { item.params["light_color"] = .text(color) }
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

    /// Światła urządzeń w scenie (kolejność elementów): położenie i kierunek z bryły urządzenia (`fixtureBeam`), obrót elementu
    /// i wysokość montażu; snop do podłogi, sufitu albo ściany.
    static func lights(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?, ceiling: Double, walls: [Double]) -> [SceneLight] {
        var out: [SceneLight] = []
        for item in items where item.kind == .fixture {
            let e = entry(item)
            let size = e?.size ?? SceneGeometry.defaultSize
            let fixture = SceneLights.light(item, e)
            let mount = item.params["mount"]?.string == "hanging" ? "hanging" : "standing"
            let beam = SceneStructures.fixtureBeam(type: item.params["type"]?.string ?? "moving_head", look: SceneStructures.look(e),
                                                   mount: mount, w: size.w, d: size.d, h: size.h, aim: fixture.aim, spec: FixtureSpec.of(e))
            let t = item.rotation * .pi / 180
            let c = cos(t), s = sin(t)
            func place(_ p: SIMD3<Double>) -> SIMD3<Double> { SIMD3(item.x + p.x * c - p.y * s, item.y + p.x * s + p.y * c, item.z + p.z) }
            let dir = SIMD3<Double>(beam.dir.x * c - beam.dir.y * s, beam.dir.x * s + beam.dir.y * c, beam.dir.z)
            // Belka LED (u414) świeci z kilku odcinków wzdłuż belki — poświaty sekcji przy pierwszym.
            for (k, local) in beam.origins.enumerated() {
                let origin = place(local)
                let hit = SceneLights.length(origin, dir, ceiling: ceiling, walls: walls)
                out.append(SceneLight(itemID: item.id, origin: origin, dir: dir, color: fixture.color, level: fixture.on ? fixture.level / 100 : 0,
                                      beam: fixture.beam, aperture: beam.aperture, cells: k == 0 ? beam.cells.map(place) : [],
                                      cellRadius: beam.radius, length: hit.length, end: hit.end))
            }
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
