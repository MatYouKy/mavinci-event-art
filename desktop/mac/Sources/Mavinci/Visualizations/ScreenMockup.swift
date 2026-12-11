import AppKit
import SwiftUI

// MARK: Makieta ekranu LED (u496) — 1:1 z CRM (`screenLayout.ts`, `screenMockupDraw.ts`, `ScreenLayoutDialog.tsx`)
//
// Ekran LED (albo wspólny obraz kilku ekranów — u461) z kabinetami, rozdzielczość z karty kabinetu („Wizualizacja” → rozdzielczość
// kabinetu, np. 192 × 192 px na 500 × 500 mm — P2,6, 384 px na metr), ułożenie materiału, skala piksel do piksela, przycięcie
// i czarne pola, najmniejszy czytelny tekst i odległość oglądania. „Zapisz ułożenie” składa materiał w rozdzielczości ekranu
// (grafika do 4096 px, wideo do 3840 px) i daje go na ekran — widok, link dla klienta i pliki wizualizatora pokazują to samo.

/// Sposób ułożenia materiału (jak `SCREEN_FITS` w CRM): wypełnia ekran (przycięty), cały materiał (czarne pola), własna skala.
enum ScreenFit: String, CaseIterable { case fill, fit, scale }

/// Ułożenie materiału: sposób, skala [%] (tylko `scale`; 100 — piksel materiału na piksel ekranu), przesunięcie środka materiału
/// od środka ekranu w częściach szerokości (w prawo) i wysokości (w dół) ekranu.
struct ScreenLayout: Equatable {
    var fit: ScreenFit = .fill
    var scale: Double = 100
    var x: Double = 0
    var y: Double = 0
    static let standard = ScreenLayout()
    /// Wypełnienie bez przesunięcia — jak bez ułożenia (zapis bez składania, oryginał wraca na ekran).
    var isDefault: Bool { fit == .fill && abs(x) < 1e-6 && abs(y) < 1e-6 }
}

/// Oryginał materiału: grafika (albo klatka wideo), wideo i rozmiar [px].
struct ScreenSource: Equatable {
    var image: String
    var video: String?
    var width: Int
    var height: Int
}

/// Ekran w makiecie: część płótna (od lewej `x0`, od góry `y0`, do prawej `x1`, do dołu `y1` — 0–1) i kabinety ekranu LED.
struct ScreenPanel: Equatable {
    let id: String
    let name: String
    let kind: SceneKind
    let x0: Double, y0: Double, x1: Double, y1: Double
    /// Kabinety w poziomie i w pionie (ekran LED); `nil` — inny ekran (telewizor, ścianka).
    let cols: Int?
    let rows: Int?
}

/// Ekran do makiety (jak `ScreenGroup` w CRM): jeden ekran LED albo wspólny obraz kilku ekranów z co najmniej jednym ekranem LED.
struct ScreenGroup: Equatable {
    let key: String
    let panels: [ScreenPanel]
    /// Płótno ekranu [m].
    let width: Double
    let height: Double
    /// Rozdzielczość płótna [px] z kabinetów; `nil` — brak rozdzielczości kabinetu na karcie sprzętu.
    let pixelsW: Int?
    let pixelsH: Int?
    /// Rozstaw pikseli [mm].
    let pitch: Double?
    let image: String
    let video: String?
    let layout: ScreenLayout?
    let source: ScreenSource?
    /// Wspólny obraz kilku ekranów (u497): największa przerwa między ekranami obok siebie [m] (0 — stykają się) i czy obraz ją
    /// uwzględnia (`image_gaps` — ekrany w miejscach jak w przestrzeni, płótno z przerwami).
    var gap: Double = 0
    var gaps = false
    var hasPixels: Bool { pixelsW != nil && pixelsH != nil }
}

/// Wiersz opisu skali; `warn` — do sprawdzenia, `ok` — piksel w piksel.
struct ScreenInfoLine: Identifiable, Equatable {
    enum Tone { case plain, warn, ok }
    let label: String
    let value: String
    var tone: Tone = .plain
    var id: String { label }
}

enum ScreenMockup {
    /// Wysokość znaku czytelnego na ekranie LED [px ekranu] — orientacyjnie.
    static let textPx = 10
    /// Złożenie w rozdzielczości ekranu: grafika (serwer — PNG do 4096 px) i wideo (MP4, do 4K).
    static let imageMax = 4096
    static let videoMax = 3840
    /// Materiał przy wgrywaniu na ekran LED: dłuższy bok jak rozdzielczość ekranu, od 1920 do 3840 px.
    static let uploadMin = 1920
    static let uploadMax = 3840
    static let scaleMin = 1.0
    static let scaleMax = 1000.0
    static let shiftLimit = 2.0
    static let gold = CGColor(srgbRed: 0xd3 / 255, green: 0xbb / 255, blue: 0x73 / 255, alpha: 1)

    // MARK: Parametry elementu

    private static func number(_ item: SceneItem, _ key: String, _ fallback: Double) -> Double {
        guard let param = item.params[key] else { return fallback }
        switch param {
        case .number(let v): return v.isFinite ? v : fallback
        case .text(let t): return Double(t).flatMap { $0.isFinite ? $0 : nil } ?? fallback
        case .flag: return fallback
        }
    }

    /// Ułożenie zapisane na ekranie; `nil` — bez ułożenia.
    static func layout(_ item: SceneItem) -> ScreenLayout? {
        guard let raw = item.params["layout_fit"]?.string, let fit = ScreenFit(rawValue: raw) else { return nil }
        return ScreenLayout(fit: fit, scale: min(scaleMax, max(scaleMin, number(item, "layout_scale", 100))),
                            x: number(item, "layout_x", 0), y: number(item, "layout_y", 0))
    }

    /// Oryginał materiału ułożonego na ekranie; `nil` — bez ułożenia.
    static func source(_ item: SceneItem) -> ScreenSource? {
        guard layout(item) != nil, let image = item.params["source_image"]?.string, SceneGraphics.isPath(image) else { return nil }
        let w = number(item, "source_w", 0), h = number(item, "source_h", 0)
        guard w >= 1, h >= 1 else { return nil }
        let video = item.params["source_video"]?.string.flatMap { SceneGraphics.isVideoPath($0) ? $0 : nil }
        return ScreenSource(image: image, video: video, width: Int(w.rounded()), height: Int(h.rounded()))
    }

    /// Ekrany do makiety: ekran LED z grafiką (bez wspólnego obrazu) i wspólne obrazy ekranów z co najmniej jednym ekranem LED.
    static func groups(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> [ScreenGroup] {
        let spans = SceneGraphics.spans(items, entry: entry)
        var order: [String] = []
        var sets: [String: [SceneItem]] = [:]
        for item in items {
            guard let image = SceneGraphics.path(item) else { continue }
            let span = SceneGraphics.span(item)
            if span == nil && item.kind != .led_wall { continue }
            let key = span.map { "span:\($0)|\(image)" } ?? "item:\(item.id)"
            if sets[key] == nil { order.append(key) }
            sets[key, default: []].append(item)
        }
        var out: [ScreenGroup] = []
        for key in order {
            guard let members = sets[key], members.contains(where: { $0.kind == .led_wall }) else { continue }
            var panels: [ScreenPanel] = []
            var size: (w: Double, h: Double)?
            for item in members {
                guard let screen = SceneGeometry.screen(item, entry(item)), screen.width > 0, screen.height > 0 else { continue }
                let cols = item.kind == .led_wall ? max(1, Int(number(item, "cols", 8).rounded())) : nil
                let rows = item.kind == .led_wall ? max(1, Int(number(item, "rows", 5).rounded())) : nil
                if key.hasPrefix("span:") {
                    guard let part = spans[item.id] else { continue }
                    size = (part.width, part.height)
                    panels.append(ScreenPanel(id: item.id, name: item.name, kind: item.kind, x0: part.a0, y0: 1 - part.b1, x1: part.a1, y1: 1 - part.b0,
                                              cols: cols, rows: rows))
                } else {
                    size = (screen.width, screen.height)
                    panels.append(ScreenPanel(id: item.id, name: item.name, kind: item.kind, x0: 0, y0: 0, x1: 1, y1: 1, cols: cols, rows: rows))
                }
            }
            guard !panels.isEmpty, let size else { continue }
            var pixels: (w: Int, h: Int)?
            var pitch: Double?
            for panel in panels where panel.kind == .led_wall {
                guard let item = members.first(where: { $0.id == panel.id }), let catalog = entry(item), let px = catalog.ledPx,
                      let cabinet = catalog.size, px.w > 0, px.h > 0, cabinet.w > 0, cabinet.h > 0 else { continue }
                let dx = Double(px.w) / cabinet.w, dy = Double(px.h) / cabinet.h
                pixels = (max(1, Int((size.w * dx).rounded())), max(1, Int((size.h * dy).rounded())))
                pitch = 1000 / dx
                break
            }
            let first = members.first(where: { layout($0) != nil }) ?? members[0]
            let gap = key.hasPrefix("span:") ? panels.map { spans[$0.id]?.gap ?? 0 }.reduce(0, max) : 0
            out.append(ScreenGroup(key: key, panels: panels, width: size.w, height: size.h, pixelsW: pixels?.w, pixelsH: pixels?.h, pitch: pitch,
                                   image: SceneGraphics.path(first) ?? "", video: members.lazy.compactMap { SceneGraphics.video($0) }.first,
                                   layout: layout(first), source: source(first), gap: gap, gaps: members.contains { SceneGraphics.spanGaps($0) }))
        }
        return out
    }

    /// Ekran do makiety z tym elementem; `nil` — element nie jest ekranem LED z grafiką ani częścią takiego wspólnego obrazu.
    static func group(of itemID: String, in items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> ScreenGroup? {
        groups(items, entry: entry).first { $0.panels.contains { $0.id == itemID } }
    }

    /// Środek zbliżenia (u497, jak `closeupCenter` w CRM): wybrane miejsce na ekranie, a w przerwie między ekranami (wspólny obraz
    /// z przerwami) albo poza ekranami — środek najbliższego ekranu (na wysokości wybranego miejsca).
    static func closeupCenter(_ group: ScreenGroup, _ center: CGPoint) -> CGPoint {
        let cx = Double(center.x), cy = Double(center.y)
        var best = center
        var distance = Double.infinity
        for panel in group.panels {
            let dx = max(panel.x0 - cx, 0, cx - panel.x1)
            let dy = max(panel.y0 - cy, 0, cy - panel.y1)
            if dx == 0 && dy == 0 { return center }
            if dx * dx + dy * dy < distance {
                distance = dx * dx + dy * dy
                best = CGPoint(x: (panel.x0 + panel.x1) / 2, y: min(panel.y1, max(panel.y0, cy)))
            }
        }
        return best
    }

    /// Elementy z przerwami między ekranami wspólnego obrazu włączonymi albo wyłączonymi (u497, jak `withSpanGaps` w CRM) — dla
    /// ekranów z `ids`.
    static func withGaps(_ items: [SceneItem], ids: [String], gaps: Bool) -> [SceneItem] {
        let chosen = Set(ids)
        return items.map { item in
            guard chosen.contains(item.id), SceneGraphics.span(item) != nil else { return item }
            var copy = item
            copy.params["image_gaps"] = gaps ? .flag(true) : nil
            return copy
        }
    }

    // MARK: Ułożenie

    /// Piksele płótna, do których odnosi się skala: rozdzielczość ekranu, a bez niej — dłuższy bok 1920 px w proporcjach ekranu.
    static func base(_ group: ScreenGroup) -> (w: Double, h: Double) {
        if let w = group.pixelsW, let h = group.pixelsH { return (Double(w), Double(h)) }
        return group.width >= group.height ? (1920, max(1, (1920 * group.height / group.width).rounded()))
            : (max(1, (1920 * group.width / group.height).rounded()), 1920)
    }

    /// Skala materiału [piksele ekranu na piksel materiału].
    static func factor(_ layout: ScreenLayout, material: (w: Double, h: Double), base: (w: Double, h: Double)) -> Double {
        switch layout.fit {
        case .fill: return max(base.w / material.w, base.h / material.h)
        case .fit: return min(base.w / material.w, base.h / material.h)
        case .scale: return layout.scale / 100
        }
    }

    /// Prostokąt materiału na płótnie `target` [px, od lewego górnego rogu]; lewy górny róg na pełnym pikselu ekranu (jak w CRM).
    static func rect(_ layout: ScreenLayout, material: (w: Double, h: Double), base: (w: Double, h: Double), target: (w: Double, h: Double)) -> CGRect {
        let k = factor(layout, material: material, base: base)
        let w = material.w * k, h = material.h * k
        let x = (base.w * (0.5 + layout.x) - w / 2).rounded()
        let y = (base.h * (0.5 + layout.y) - h / 2).rounded()
        let sx = target.w / base.w, sy = target.h / base.h
        return CGRect(x: x * sx, y: y * sy, width: w * sx, height: h * sy)
    }

    /// Ułożenie przy zmianie sposobu: własna skala zaczyna od skali poprzedniego sposobu.
    static func withFit(_ layout: ScreenLayout, _ fit: ScreenFit, material: (w: Double, h: Double), base: (w: Double, h: Double)) -> ScreenLayout {
        guard fit != layout.fit else { return layout }
        var next = layout
        next.fit = fit
        if fit == .scale {
            let scale = (factor(layout, material: material, base: base) * 1000).rounded() / 10
            next.scale = min(scaleMax, max(scaleMin, scale))
        }
        return next
    }

    /// Przesunięcie do brzegu: `-1` — lewa / górna krawędź przy krawędzi ekranu, `0` — środek, `1` — prawa / dolna.
    static func aligned(_ layout: ScreenLayout, material: (w: Double, h: Double), base: (w: Double, h: Double), h: Int, v: Int) -> ScreenLayout {
        let k = factor(layout, material: material, base: base)
        let fx = material.w * k / base.w, fy = material.h * k / base.h
        func clamp(_ value: Double) -> Double {
            let rounded = (min(shiftLimit, max(-shiftLimit, value)) * 1e6).rounded() / 1e6
            return rounded == 0 ? 0 : rounded
        }
        var next = layout
        next.x = clamp(Double(h) * (1 - fx) / 2)
        next.y = clamp(Double(v) * (1 - fy) / 2)
        return next
    }

    /// Przesunięcie z pikseli ekranu (pole „W prawo / W dół [px]”).
    static func shift(_ px: Double, size: Double) -> Double {
        (min(shiftLimit, max(-shiftLimit, px / size)) * 1e6).rounded() / 1e6
    }

    /// Wymiary złożenia: płótno zmniejszone do `max` px na dłuższym boku; `even` — liczby parzyste (wideo H.264).
    static func bakeSize(_ w: Double, _ h: Double, max limit: Int, even: Bool = false) -> (w: Int, h: Int) {
        let scale = min(1, Double(limit) / max(w, h))
        func round(_ v: Double) -> Int { even ? max(2, Int((v * scale / 2).rounded()) * 2) : max(1, Int((v * scale).rounded())) }
        return (round(w), round(h))
    }

    /// Parametry elementu po ułożeniu (jak `withScreenLayout` w CRM): złożona grafika (i wideo — tylko ekrany z wideo), oryginał
    /// i ułożenie; `layout` `nil` — powrót do oryginału bez ułożenia. `gaps` (u497) — przerwy między ekranami wspólnego obrazu
    /// (tylko ekrany ze wspólnym obrazem); `nil` — bez zmiany.
    static func apply(_ item: inout SceneItem, image: String, video: String?, source: ScreenSource, layout: ScreenLayout?, gaps: Bool? = nil) {
        let withVideo = SceneGraphics.videoKinds.contains(item.kind) && item.params["video"]?.string != nil
        if let gaps, item.params["image_span"]?.string != nil { item.params["image_gaps"] = gaps ? .flag(true) : nil }
        for key in SceneGraphics.layoutParams { item.params[key] = nil }
        item.params["image"] = .text(image)
        item.params["video"] = withVideo ? video.map { SceneParam.text($0) } : nil
        guard let layout else { return }
        item.params["layout_fit"] = .text(layout.fit.rawValue)
        if layout.fit == .scale { item.params["layout_scale"] = .number((layout.scale * 10).rounded() / 10) }
        let x = (layout.x * 1e6).rounded() / 1e6, y = (layout.y * 1e6).rounded() / 1e6
        if x != 0 { item.params["layout_x"] = .number(x) }
        if y != 0 { item.params["layout_y"] = .number(y) }
        item.params["source_image"] = .text(source.image)
        if withVideo, let clip = source.video { item.params["source_video"] = .text(clip) }
        item.params["source_w"] = .number(Double(source.width))
        item.params["source_h"] = .number(Double(source.height))
    }

    /// Dłuższy bok materiału przy wgrywaniu (jak `uploadLongEdge` w CRM): rozdzielczość ekranu LED (albo wspólnego obrazu
    /// zaznaczonych ekranów), 1920–3840 px; bez ekranu LED z rozdzielczością kabinetu — 1920 px.
    static func uploadLongEdge(_ items: [SceneItem], ids: [String], entry: (SceneItem) -> SceneCatalogEntry?) -> Int {
        let chosen = Set(ids)
        let probe = items.filter { chosen.contains($0.id) }.map { item -> SceneItem in
            var copy = item
            copy.params["image"] = .text("grafika/0000000000000000.png")
            if ids.count > 1 { copy.params["image_span"] = .text("u496") }
            return copy
        }
        var long = 0
        for group in groups(probe, entry: entry) {
            if let w = group.pixelsW, let h = group.pixelsH { long = max(long, w, h) }
        }
        return long > 0 ? min(uploadMax, max(uploadMin, long)) : uploadMin
    }

    // MARK: Opis skali (jak `screenInfoLines` w CRM — te same teksty)

    /// Liczba po polsku: najwyżej `digits` miejsc po przecinku, bez zbędnych zer.
    static func text(_ value: Double, _ digits: Int = 2) -> String {
        let f = pow(10, Double(digits))
        let rounded = (value * f).rounded() / f
        if rounded == rounded.rounded() { return String(Int(rounded)) }
        var s = String(format: "%.\(digits)f", rounded)
        while s.hasSuffix("0") { s.removeLast() }
        if s.hasSuffix(".") { s.removeLast() }
        return s.replacingOccurrences(of: ".", with: ",")
    }

    private static func few(_ n: Int) -> Bool { (2...4).contains(n % 10) && !(12...14).contains(n % 100) }
    private static func cabinetsWord(_ n: Int) -> String { n == 1 ? "kabinet" : few(n) ? "kabinety" : "kabinetów" }

    /// Część materiału poza ekranem (z każdej strony, 0–1) i część ekranu bez materiału (czarne pola, 0–1).
    static func coverage(_ layout: ScreenLayout, material: (w: Double, h: Double), base: (w: Double, h: Double))
        -> (left: Double, right: Double, top: Double, bottom: Double, black: Double) {
        let r = rect(layout, material: material, base: base, target: base)
        let x = Double(r.minX), y = Double(r.minY), w = Double(r.width), h = Double(r.height)
        let iw = max(0, min(base.w, x + w) - max(0, x))
        let ih = max(0, min(base.h, y + h) - max(0, y))
        let left: Double = max(0, -x) / w, right: Double = max(0, x + w - base.w) / w
        let top: Double = max(0, -y) / h, bottom: Double = max(0, y + h - base.h) / h
        return (left, right, top, bottom, 1 - (iw * ih) / (base.w * base.h))
    }

    /// Opis ekranu i skali materiału.
    static func info(_ group: ScreenGroup, layout: ScreenLayout, material: (w: Int, h: Int), video: Bool) -> [ScreenInfoLine] {
        var lines: [ScreenInfoLine] = []
        let metres = "\(text(group.width)) × \(text(group.height)) m"
        if group.panels.count == 1, let cols = group.panels[0].cols, let rows = group.panels[0].rows {
            lines.append(ScreenInfoLine(label: "Ekran", value: "\(metres) · \(cols) × \(rows) \(cabinetsWord(cols * rows))"))
        } else {
            let n = group.panels.count
            lines.append(ScreenInfoLine(label: "Ekran", value: "\(n) \(SceneGraphics.screensWord(n)) jako jeden obraz · \(metres)"))
        }
        // Przerwy między ekranami wspólnego obrazu (u497).
        let gapped = group.panels.count > 1 && group.gap > 0.01
        if gapped {
            lines.append(ScreenInfoLine(label: "Przerwy między ekranami", value: group.gaps
                ? "uwzględnione — do \(text(group.gap)) m; obraz ciągły jak w przestrzeni, w przerwach niewidoczny"
                : "pominięte — ekrany obok siebie jak jedno wyjście procesora (przerwa do \(text(group.gap)) m)"))
        }
        if let pw = group.pixelsW, let ph = group.pixelsH {
            let pitch = group.pitch.map { text($0, 1) }
            lines.append(ScreenInfoLine(label: gapped && group.gaps ? "Rozdzielczość płótna (z przerwami)" : "Rozdzielczość ekranu",
                                        value: "\(pw) × \(ph) px" + (pitch.map { " · rozstaw pikseli \($0) mm (P\($0))" } ?? "")))
        } else {
            lines.append(ScreenInfoLine(label: "Rozdzielczość ekranu",
                                        value: "nieznana — uzupełnij rozdzielczość kabinetu na karcie sprzętu (zakładka „Wizualizacja”)", tone: .warn))
        }
        lines.append(ScreenInfoLine(label: "Materiał", value: "\(material.w) × \(material.h) px\(video ? " · wideo" : "")"))
        let b = base(group)
        let m = (w: Double(material.w), h: Double(material.h))
        let k = factor(layout, material: m, base: b)
        if let pw = group.pixelsW, let ph = group.pixelsH {
            if abs(k - 1) <= 0.02 {
                lines.append(ScreenInfoLine(label: "Skala", value: "piksel w piksel (1 px materiału = 1 px ekranu)", tone: .ok))
            } else if k < 1 {
                lines.append(ScreenInfoLine(label: "Skala", value: "pomniejszony ×\(text(k)) — drobne detale i tekst tracą ostrość", tone: k < 0.75 ? .warn : .plain))
            } else {
                lines.append(ScreenInfoLine(label: "Skala", value: "powiększony ×\(text(k)) — obraz miększy; najlepiej materiał \(pw) × \(ph) px",
                                            tone: k > 1.25 ? .warn : .plain))
            }
        } else {
            lines.append(ScreenInfoLine(label: "Skala", value: "\(text(k * 100, 0))% (orientacyjnie — bez rozdzielczości ekranu)"))
        }
        let c = coverage(layout, material: m, base: b)
        let sides = [("z lewej", c.left), ("z prawej", c.right), ("u góry", c.top), ("u dołu", c.bottom)]
            .filter { $0.1 > 0.005 }.map { "\($0.0) \(text($0.1 * 100, 0))%" }
        if !sides.isEmpty { lines.append(ScreenInfoLine(label: "Przycięte", value: "\(sides.joined(separator: ", ")) materiału")) }
        if c.black > 0.005 { lines.append(ScreenInfoLine(label: "Czarne pola", value: "\(text(c.black * 100, 0))% ekranu")) }
        if group.hasPixels, let pitch = group.pitch {
            let cm = Double(textPx) * pitch / 10
            lines.append(ScreenInfoLine(label: "Najmniejszy czytelny tekst",
                                        value: "ok. \(textPx) px ekranu = \(text(cm, 1)) cm wysokości = \(text(Double(textPx) / k, 0)) px w materiale"))
            lines.append(ScreenInfoLine(label: "Odległość oglądania", value: "od ok. \(text(pitch, 1)) m (1 m na każdy mm rozstawu pikseli)"))
        }
        return lines
    }

    // MARK: Rysunek (układ Core Graphics — początek w lewym dolnym rogu)

    static func context(_ w: Int, _ h: Int) -> CGContext? {
        guard w > 0, h > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                         bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    }

    /// Ekran `w` × `h` [px]: czarne tło i materiał według ułożenia (podgląd, złożenie, plik dla realizatora).
    static func paint(_ ctx: CGContext, _ w: Double, _ h: Double, group: ScreenGroup, material: CGImage, layout: ScreenLayout) {
        ctx.saveGState()
        ctx.setFillColor(CGColor(gray: 0, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let r = rect(layout, material: (Double(material.width), Double(material.height)), base: base(group), target: (w, h))
        let x = Double(r.minX), top = Double(r.minY), rw = Double(r.width), rh = Double(r.height)
        ctx.interpolationQuality = .high
        ctx.draw(material, in: CGRect(x: x, y: h - top - rh, width: rw, height: rh))
        ctx.restoreGState()
    }

    /// Części płótna poza ekranami (wspólny obraz ekranów różnej wysokości) — przyciemnione. Płótno `canvas` w układzie CG.
    private static func maskOutside(_ ctx: CGContext, group: ScreenGroup, canvas: CGRect) {
        ctx.saveGState()
        ctx.addRect(canvas)
        for p in group.panels {
            ctx.addRect(CGRect(x: canvas.minX + p.x0 * canvas.width, y: canvas.minY + (1 - p.y1) * canvas.height,
                               width: (p.x1 - p.x0) * canvas.width, height: (p.y1 - p.y0) * canvas.height))
        }
        ctx.setFillColor(CGColor(srgbRed: 28 / 255, green: 31 / 255, blue: 51 / 255, alpha: 0.92))
        ctx.fillPath(using: .evenOdd)
        ctx.restoreGState()
    }

    /// Cały ekran (z widowni) `w` × `h` [px]: materiał, części poza ekranami, krawędzie kabinetów i ekranów, ramka zbliżenia
    /// (`focus` — część ekranu 0–1 od lewego górnego rogu).
    static func overview(_ w: Int, _ h: Int, line: Double, group: ScreenGroup, material: CGImage, layout: ScreenLayout, focus: CGRect?) -> CGImage? {
        guard let ctx = context(w, h) else { return nil }
        let W = Double(w), H = Double(h)
        paint(ctx, W, H, group: group, material: material, layout: layout)
        maskOutside(ctx, group: group, canvas: CGRect(x: 0, y: 0, width: W, height: H))
        ctx.setLineWidth(line)
        for p in group.panels {
            let fx: Double = p.x0 * W, fy: Double = (1 - p.y1) * H
            let fw: Double = (p.x1 - p.x0) * W, fh: Double = (p.y1 - p.y0) * H
            if let cols = p.cols, let rows = p.rows {
                ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.22))
                for i in 1..<max(1, cols) {
                    let x: Double = fx + fw * Double(i) / Double(cols)
                    ctx.move(to: CGPoint(x: x, y: fy))
                    ctx.addLine(to: CGPoint(x: x, y: fy + fh))
                }
                for j in 1..<max(1, rows) {
                    let y: Double = fy + fh * Double(j) / Double(rows)
                    ctx.move(to: CGPoint(x: fx, y: y))
                    ctx.addLine(to: CGPoint(x: fx + fw, y: y))
                }
                ctx.strokePath()
            }
            ctx.setStrokeColor(gold.copy(alpha: 0.9) ?? gold)
            ctx.stroke(CGRect(x: fx + line / 2, y: fy + line / 2, width: max(0, fw - line), height: max(0, fh - line)))
        }
        if let focus {
            let x = Double(focus.minX), y = Double(focus.minY), w = Double(focus.width), h = Double(focus.height)
            ctx.setStrokeColor(gold)
            ctx.setLineWidth(line * 2)
            ctx.stroke(CGRect(x: x * W, y: (1 - y - h) * H, width: w * W, height: h * H))
        }
        return ctx.makeImage()
    }

    /// Zbliżenie `w` × `h` [px] (wymaga rozdzielczości ekranu): wycinek wokół `center` (0–1 od lewego górnego rogu) złożony
    /// w rozdzielczości ekranu i powiększony `zoom` razy bez wygładzania; piksel ekranu — kwadrat z ciemną przerwą, krawędzie
    /// kabinetów złote. Zwraca obraz i pokazaną część ekranu (0–1 od lewego górnego rogu).
    static func closeup(_ w: Int, _ h: Int, zoom: Double, line: Double, group: ScreenGroup, material: CGImage, layout: ScreenLayout,
                        center: CGPoint) -> (image: CGImage, focus: CGRect)? {
        guard let pwi = group.pixelsW, let phi = group.pixelsH, zoom > 0, let view = context(w, h) else { return nil }
        let pw = Double(pwi), ph = Double(phi)
        let cx = Double(center.x), cy = Double(center.y)
        let cols = min(pwi, max(1, Int((Double(w) / zoom).rounded(.up))))
        let rows = min(phi, max(1, Int((Double(h) / zoom).rounded(.up))))
        let x0 = min(max(0, pwi - cols), max(0, Int((cx * pw - Double(cols) / 2).rounded())))
        let y0 = min(max(0, phi - rows), max(0, Int((cy * ph - Double(rows) / 2).rounded())))
        guard let off = context(cols, rows) else { return nil }
        // Wycinek płótna w rozdzielczości ekranu (układ CG: dół wycinka na wysokości `ph - y0 - rows`).
        off.translateBy(x: -Double(x0), y: -(ph - Double(y0) - Double(rows)))
        paint(off, pw, ph, group: group, material: material, layout: layout)
        guard let region = off.makeImage() else { return nil }
        let H = Double(h)
        view.setFillColor(CGColor(srgbRed: 5 / 255, green: 6 / 255, blue: 10 / 255, alpha: 1))
        view.fill(CGRect(x: 0, y: 0, width: Double(w), height: H))
        view.interpolationQuality = .none
        let shownW: Double = Double(cols) * zoom, shownH: Double = Double(rows) * zoom
        view.draw(region, in: CGRect(x: 0, y: H - shownH, width: shownW, height: shownH))
        // Poza ekranami (wspólny obraz) — przyciemnione, jak w widoku całego ekranu.
        maskOutside(view, group: group, canvas: CGRect(x: -Double(x0) * zoom, y: H - (ph - Double(y0)) * zoom, width: pw * zoom, height: ph * zoom))
        if zoom >= 4 {
            let gap = max(1, (zoom * 0.22).rounded())
            view.setFillColor(CGColor(srgbRed: 5 / 255, green: 6 / 255, blue: 10 / 255, alpha: 0.85))
            for i in 0...cols { view.fill(CGRect(x: Double(i) * zoom - gap / 2, y: H - shownH, width: gap, height: shownH)) }
            for j in 0...rows { view.fill(CGRect(x: 0, y: H - Double(j) * zoom - gap / 2, width: shownW, height: gap)) }
        }
        view.setStrokeColor(gold.copy(alpha: 0.75) ?? gold)
        view.setLineWidth(line)
        for p in group.panels {
            guard let pc = p.cols, let pr = p.rows else { continue }
            let left = (p.x0 * pw - Double(x0)) * zoom, right = (p.x1 * pw - Double(x0)) * zoom
            let top = (p.y0 * ph - Double(y0)) * zoom, bottom = (p.y1 * ph - Double(y0)) * zoom
            for i in 0...pc {
                let x = left + (right - left) * Double(i) / Double(pc)
                if x < -1 || x > Double(w) + 1 { continue }
                view.move(to: CGPoint(x: x, y: H - max(0, top)))
                view.addLine(to: CGPoint(x: x, y: H - min(shownH, bottom)))
            }
            for j in 0...pr {
                let y = top + (bottom - top) * Double(j) / Double(pr)
                if y < -1 || y > H + 1 { continue }
                view.move(to: CGPoint(x: max(0, left), y: H - y))
                view.addLine(to: CGPoint(x: min(shownW, right), y: H - y))
            }
        }
        view.strokePath()
        guard let image = view.makeImage() else { return nil }
        return (image, CGRect(x: Double(x0) / pw, y: Double(y0) / ph, width: Double(cols) / pw, height: Double(rows) / ph))
    }

    /// PNG ekranu `w` × `h` [px]; `nil` — brak pamięci na obraz.
    static func png(_ w: Int, _ h: Int, group: ScreenGroup, material: CGImage, layout: ScreenLayout) -> Data? {
        guard let ctx = context(w, h) else { return nil }
        paint(ctx, Double(w), Double(h), group: group, material: material, layout: layout)
        guard let image = ctx.makeImage() else { return nil }
        return SceneGraphicFile.png(image)
    }
}

// MARK: Okno „Makieta ekranu”

/// Makieta ekranu (u496, jak `ScreenLayoutDialog` w CRM): podgląd ekranu z kabinetami i zbliżenie, ułożenie, opis skali,
/// akceptacja klienta, „Pobierz w rozdzielczości ekranu” i „Zapisz ułożenie”. Od u497 przerwy między ekranami wspólnego
/// obrazu (przełącznik) oraz suwaki z polami skali i przesunięcia.
@MainActor struct ScreenLayoutSheet: View {
    @ObservedObject var store: VisualizationsStore
    let itemID: String
    /// Ekran jak w wizualizacji (przy otwarciu okna i po zmianach sceny).
    let initial: ScreenGroup
    @Environment(\.dismiss) private var dismiss
    @Environment(\.displayScale) private var displayScale
    @State private var layout: ScreenLayout
    @State private var material: CGImage?
    @State private var failed: String?
    @State private var center = CGPoint(x: 0.5, y: 0.5)
    @State private var zoom = 8
    @State private var dragStart: ScreenLayout?
    @State private var busy = false
    /// Przerwy między ekranami wspólnego obrazu (u497): płótno z przerwami albo ekrany obok siebie; `alternate` — ten sam ekran
    /// z przełącznikiem innym niż w wizualizacji (podgląd przed zapisem).
    @State private var gaps: Bool
    @State private var alternate: ScreenGroup?

    private static let overviewMax = CGSize(width: 760, height: 400)
    private static let closeupHeight: CGFloat = 190
    private static let controlsWidth: CGFloat = 330

    init(store: VisualizationsStore, itemID: String, group: ScreenGroup) {
        self.store = store
        self.itemID = itemID
        initial = group
        _layout = State(initialValue: group.layout ?? .standard)
        _gaps = State(initialValue: group.gaps)
    }

    /// Ekran w oknie: jak w wizualizacji albo — po zmianie przełącznika przerw — z przerwami włączonymi albo wyłączonymi.
    private var group: ScreenGroup { gaps == initial.gaps ? initial : alternate ?? initial }
    private var canGap: Bool { initial.panels.count > 1 && initial.gap > 0.01 }

    private var sourceImage: String { group.source?.image ?? group.image }
    private var sourceVideo: String? { group.source != nil ? group.source?.video : group.video }
    private var size: (w: Int, h: Int)? {
        if let s = group.source { return (s.width, s.height) }
        return material.map { ($0.width, $0.height) }
    }
    private var base: (w: Double, h: Double) { ScreenMockup.base(group) }
    private var overviewSize: CGSize {
        let aspect: Double = group.width / group.height
        let w: Double = min(Double(Self.overviewMax.width), Double(Self.overviewMax.height) * aspect)
        return CGSize(width: w, height: w / aspect)
    }
    private var pixelMode: Bool { layout.fit == .scale && abs(layout.scale - 100) < 0.05 }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Makieta ekranu").font(.title3.weight(.light))
            HStack(alignment: .top, spacing: 18) {
                preview.frame(width: Self.overviewMax.width)
                controls.frame(width: Self.controlsWidth)
            }
            HStack {
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction).disabled(busy)
                Spacer()
                Button { Task { await download() } } label: { Label("Pobierz w rozdzielczości ekranu", systemImage: "arrow.down.circle") }
                    .disabled(material == nil || !group.hasPixels || busy)
                    .help(group.hasPixels ? "Plik dla realizatora: \(group.pixelsW ?? 0) × \(group.pixelsH ?? 0) px" : "Uzupełnij rozdzielczość kabinetu na karcie sprzętu")
                if store.canEdit {
                    Button { Task { await save() } } label: { Label("Zapisz ułożenie", systemImage: "checkmark") }
                        .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(material == nil || busy)
                }
            }
        }
        .padding(20)
        .frame(width: Self.overviewMax.width + Self.controlsWidth + 18 + 40)
        .task { await loadMaterial() }
        .onChange(of: gaps) { _, next in
            alternate = next == initial.gaps ? nil : store.screenGroup(of: itemID, gaps: next)
        }
    }

    // MARK: Podgląd

    @ViewBuilder private var preview: some View {
        if let failed {
            Text(failed).foregroundStyle(.red).frame(maxWidth: .infinity, minHeight: 200)
        } else if let material {
            VStack(alignment: .leading, spacing: 8) {
                let shown = overviewSize
                let scale = max(1, displayScale)
                let close = group.hasPixels ? ScreenMockup.closeup(Int(Self.overviewMax.width * scale), Int(Self.closeupHeight * scale),
                                                                    zoom: Double(zoom) * Double(scale), line: Double(scale), group: group,
                                                                    material: material, layout: layout,
                                                                    center: ScreenMockup.closeupCenter(group, center)) : nil
                if let image = ScreenMockup.overview(Int(shown.width * scale), Int(shown.height * scale), line: Double(scale), group: group,
                                                     material: material, layout: layout, focus: close?.focus) {
                    Image(decorative: image, scale: scale)
                        .frame(width: shown.width, height: shown.height)
                        .contentShape(Rectangle())
                        .gesture(overviewGesture(shown))
                        .frame(maxWidth: .infinity)
                        .accessibilityLabel("Ekran \(ScreenMockup.text(group.width)) × \(ScreenMockup.text(group.height)) m z materiałem")
                }
                if let close {
                    HStack {
                        Text("Zbliżenie — każdy kwadrat to piksel ekranu\(group.pitch.map { " (\(ScreenMockup.text($0, 1)) mm)" } ?? ""); kliknij ekran, aby przesunąć")
                            .font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Picker("Powiększenie", selection: $zoom) {
                            ForEach([4, 8, 16], id: \.self) { Text("×\($0)").tag($0) }
                        }
                        .pickerStyle(.segmented).labelsHidden().fixedSize()
                    }
                    Image(decorative: close.image, scale: scale)
                        .frame(width: Self.overviewMax.width, height: Self.closeupHeight)
                        .clipShape(RoundedRectangle(cornerRadius: 4))
                        .accessibilityLabel("Zbliżenie ekranu piksel po pikselu")
                }
            }
        } else {
            ProgressView("Wczytuję materiał…").frame(maxWidth: .infinity, minHeight: 200)
        }
    }

    /// Przeciąganie materiału (edycja) albo kliknięcie — miejsce zbliżenia.
    private func overviewGesture(_ shown: CGSize) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { value in
                let moved = hypot(value.translation.width, value.translation.height) >= 4
                guard moved, store.canEdit else { return }
                let start = dragStart ?? layout
                if dragStart == nil { dragStart = layout }
                func clamp(_ v: Double) -> Double { (min(ScreenMockup.shiftLimit, max(-ScreenMockup.shiftLimit, v)) * 1e6).rounded() / 1e6 }
                layout.x = clamp(start.x + Double(value.translation.width / shown.width))
                layout.y = clamp(start.y + Double(value.translation.height / shown.height))
            }
            .onEnded { value in
                if dragStart == nil && hypot(value.translation.width, value.translation.height) < 4 {
                    center = CGPoint(x: min(1, max(0, value.location.x / shown.width)), y: min(1, max(0, value.location.y / shown.height)))
                }
                dragStart = nil
            }
    }

    // MARK: Ustawienia

    private var fitBinding: Binding<String> {
        Binding(get: { pixelMode ? "pixel" : layout.fit.rawValue }, set: { value in
            guard let size else { return }
            if value == "pixel" {
                layout.fit = .scale
                layout.scale = 100
            } else if let fit = ScreenFit(rawValue: value) {
                layout = ScreenMockup.withFit(layout, fit, material: (Double(size.w), Double(size.h)), base: base)
            }
        })
    }

    private func shiftBinding(_ horizontal: Bool) -> Binding<Double> {
        Binding(get: { ((horizontal ? layout.x * base.w : layout.y * base.h)).rounded() }, set: { px in
            guard px.isFinite else { return }
            if horizontal { layout.x = ScreenMockup.shift(px, size: base.w) } else { layout.y = ScreenMockup.shift(px, size: base.h) }
        })
    }

    private var scaleBinding: Binding<Double> {
        Binding(get: { (layout.scale * 10).rounded() / 10 }, set: { value in
            guard value.isFinite else { return }
            layout.fit = .scale
            layout.scale = min(ScreenMockup.scaleMax, max(ScreenMockup.scaleMin, value))
        })
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 12) {
            if store.canEdit { layoutControls }
            infoBlock
            Text(approvalText.text).font(.caption).foregroundStyle(approvalText.color).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var layoutControls: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("Ułożenie", selection: fitBinding) {
                Text("Wypełnij").tag("fill")
                Text("Dopasuj").tag("fit")
                if group.hasPixels { Text("1:1 px").tag("pixel") }
                Text("Skala").tag("scale")
            }
            .pickerStyle(.segmented).labelsHidden().disabled(size == nil)
            .help("Wypełnij — przycięte brzegi · Dopasuj — cały materiał, czarne pola · 1:1 px — piksel w piksel · Skala — własna (100% = piksel w piksel)")
            if canGap {
                Toggle("Uwzględnij przerwy między ekranami (\(ScreenMockup.text(initial.gap)) m)", isOn: $gaps)
                    .toggleStyle(.checkbox)
            }
            if layout.fit == .scale {
                SliderNumberField(title: "Skala [%]", value: scaleBinding, slider: ScreenMockup.scaleMin...400, step: 1,
                                  range: ScreenMockup.scaleMin...ScreenMockup.scaleMax, digits: 0...1)
            }
            HStack(alignment: .top, spacing: 12) {
                alignGrid
                shiftFields
            }
            if let size {
                let k = ScreenMockup.factor(layout, material: (Double(size.w), Double(size.h)), base: base)
                Text("Przeciągnij materiał na ekranie, aby go przesunąć · skala ×\(ScreenMockup.text(k))")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private var alignGrid: some View {
        Grid(horizontalSpacing: 3, verticalSpacing: 3) {
            ForEach([-1, 0, 1], id: \.self) { v in
                GridRow {
                    ForEach([-1, 0, 1], id: \.self) { h in
                        Button { align(h, v) } label: { Circle().fill(Color.accentColor).frame(width: 6, height: 6).frame(width: 18, height: 18) }
                            .buttonStyle(.bordered).controlSize(.mini).disabled(size == nil)
                            .help(alignLabel(h, v))
                    }
                }
            }
        }
    }

    /// Przesunięcie [px ekranu]: suwak o szerokość / wysokość płótna w obie strony, w polu — do dwóch (jak granica przesunięcia).
    private var shiftFields: some View {
        let b = base
        let limit = ScreenMockup.shiftLimit
        return VStack(alignment: .leading, spacing: 8) {
            SliderNumberField(title: "W prawo [px]", value: shiftBinding(true), slider: -b.w...b.w, step: 1,
                              range: (-b.w * limit)...(b.w * limit))
            SliderNumberField(title: "W dół [px]", value: shiftBinding(false), slider: -b.h...b.h, step: 1,
                              range: (-b.h * limit)...(b.h * limit))
        }
    }

    @ViewBuilder private var infoBlock: some View {
        if let size {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(ScreenMockup.info(group, layout: layout, material: size, video: sourceVideo != nil)) { line in
                    infoRow(line)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
        }
    }

    private func infoRow(_ line: ScreenInfoLine) -> some View {
        let color: Color = line.tone == .warn ? .orange : line.tone == .ok ? .green : .primary
        return VStack(alignment: .leading, spacing: 1) {
            Text(line.label).font(.caption).foregroundStyle(.secondary)
            Text(line.value).font(.callout).foregroundStyle(color).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func alignLabel(_ h: Int, _ v: Int) -> String {
        switch (h, v) {
        case (-1, -1): return "Lewy górny róg"
        case (0, -1): return "Do góry"
        case (1, -1): return "Prawy górny róg"
        case (-1, 0): return "Do lewej"
        case (0, 0): return "Środek"
        case (1, 0): return "Do prawej"
        case (-1, 1): return "Lewy dolny róg"
        case (0, 1): return "Do dołu"
        default: return "Prawy dolny róg"
        }
    }

    private func align(_ h: Int, _ v: Int) {
        guard let size else { return }
        layout = ScreenMockup.aligned(layout, material: (Double(size.w), Double(size.h)), base: base, h: h, v: v)
    }

    private var approvalText: (text: String, color: Color) {
        if let approval = store.screenApproval {
            let at = MeetingDates.parse(approval.at).map { MeetingDates.format($0, "dd.MM.yyyy HH:mm") } ?? approval.at
            if approval.current { return ("Klient zaakceptował materiał i skalę: \(approval.name), \(at).", Color.green) }
            return ("Klient zaakceptował wcześniejszą wersję (\(approval.name), \(at)) — po zmianach akceptuje od nowa w linku.", Color.orange)
        }
        if store.payload?.visualization.shareUrl != nil {
            return ("Klient zaakceptuje materiał i skalę w linku dla klienta (po zapisaniu wizualizacji).", Color.secondary)
        }
        return ("Udostępnij link dla klienta — klient zaakceptuje w nim materiał i skalę.", Color.secondary)
    }

    // MARK: Działania

    private func loadMaterial() async {
        if let image = store.graphicImages[sourceImage] { material = image; return }
        guard let image = await store.loadGraphicImage(sourceImage) else {
            failed = "Brak podglądu materiału — odśwież wizualizację."
            return
        }
        material = image
    }

    private func download() async {
        guard let material else { return }
        busy = true
        defer { busy = false }
        // Wideo z ekranu powstaje przy zapisie — po zmianie przerw najpierw zapis (jak w CRM).
        await store.downloadScreen(group: group, material: material, layout: layout, video: sourceVideo != nil, saved: gaps == initial.gaps)
    }

    private func save() async {
        guard let material, let size else { return }
        let source = ScreenSource(image: sourceImage, video: sourceVideo, width: size.w, height: size.h)
        if layout.isDefault && initial.layout == nil && gaps == initial.gaps { dismiss(); return }
        busy = true
        let done = await store.applyScreenLayout(group: group, source: source, material: material, layout: layout.isDefault ? nil : layout, gaps: gaps)
        busy = false
        if done { dismiss() }
    }
}
