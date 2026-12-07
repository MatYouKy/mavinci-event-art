import SwiftUI
import AppKit
import Combine

// Płótno edytorów „Rzuty i układ sal” (u412) — jak `planCanvas.ts` w CRM: rzut w metrach (oś Y w górę), kółko myszy albo gest
// szczypania — powiększenie wokół kursora, przewijanie gładzikiem, prawy przycisk albo przeciągnięcie pustego miejsca —
// przesuwanie widoku, linie rzutu (`linie.json` z wizualizatora) rysowane jako ścieżki. Edytory dziedziczą `PlanCanvasNSView`
// (`PlanDrawingSheet.swift`, `RoomLayoutSheet.swift`).

/// Linie rzutu z podpisanego adresu (`linie.json`); `nil` — brak albo błąd.
enum PlanLinesLoader {
    static func load(_ address: String?) async -> PlanLinesFile? {
        guard let address, let url = URL(string: address) else { return nil }
        guard let loaded = try? await URLSession.shared.data(from: url) else { return nil }
        if let http = loaded.1 as? HTTPURLResponse, !(200..<300).contains(http.statusCode) { return nil }
        return try? JSONDecoder().decode(PlanLinesFile.self, from: loaded.0)
    }
}

/// Ścieżki linii rzutu w metrach: ściany, ściany przesuwne z pliku, reszta.
struct PlanLinePaths {
    let walls: CGPath
    let partitions: CGPath
    let other: CGPath

    init(_ lines: PlanLinesFile) {
        func make(_ groups: [[Double]]) -> CGPath {
            let path = CGMutablePath()
            for flat in groups {
                var i = 0
                while i + 3 < flat.count {
                    path.move(to: CGPoint(x: flat[i], y: flat[i + 1]))
                    path.addLine(to: CGPoint(x: flat[i + 2], y: flat[i + 3]))
                    i += 4
                }
            }
            return path
        }
        walls = make([lines.linie.sciany])
        partitions = make([lines.linie.podzialy])
        other = make([lines.linie.drzwi, lines.linie.inne])
    }
}

enum PlanColors {
    static let paper = NSColor(srgbRed: 0.984, green: 0.984, blue: 0.973, alpha: 1)
    static let ink = NSColor(srgbRed: 0.11, green: 0.12, blue: 0.2, alpha: 1)
    static let wall = NSColor(srgbRed: 0.17, green: 0.18, blue: 0.26, alpha: 1)
    static let thin = NSColor(srgbRed: 0.6, green: 0.6, blue: 0.6, alpha: 1)
    static let filePartition = NSColor(srgbRed: 0.79, green: 0.54, blue: 0.23, alpha: 1)
    static let sliding = NSColor(srgbRed: 0.88, green: 0.48, blue: 0.0, alpha: 1)
    static let fixed = NSColor(srgbRed: 0.29, green: 0.31, blue: 0.34, alpha: 1)
    static let grid = NSColor(srgbRed: 0.925, green: 0.922, blue: 0.894, alpha: 1)
    /// Kolory sal (jak w CRM), zapis 0xRRGGBB.
    private static let partHex: [Int] = [0xd3bb73, 0x4dabf7, 0x69db7c, 0xf783ac, 0xffa94d, 0x9775fa, 0x3bc9db, 0xe599f7]
    static let parts: [NSColor] = partHex.map { rgb($0) }
    static func part(_ index: Int) -> NSColor { parts[index % parts.count] }

    /// Kolor z zapisu 0xRRGGBB (osobne kroki — jedno długie wyrażenie przekraczało czas sprawdzania typów w kompilatorze).
    private static func rgb(_ hex: Int) -> NSColor {
        let red = CGFloat((hex >> 16) & 0xff) / 255
        let green = CGFloat((hex >> 8) & 0xff) / 255
        let blue = CGFloat(hex & 0xff) / 255
        return NSColor(srgbRed: red, green: green, blue: blue, alpha: 1)
    }
}

/// Płótno rzutu: widok (skala w px na metr i przesunięcie), linie rzutu, mysz, kółko, gesty i klawiatura.
class PlanCanvasNSView: NSView {
    var scale: CGFloat = 20
    var ox: CGFloat = 0
    var oy: CGFloat = 0
    private var fitted = false
    private var panning: (start: CGPoint, ox: CGFloat, oy: CGFloat)?
    private var observation: AnyCancellable?

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    /// Przerysowanie przy każdej zmianie modelu edytora.
    func observe(_ model: some ObservableObject) {
        observation = model.objectWillChange.sink { [weak self] _ in Task { @MainActor in self?.needsDisplay = true } }
    }

    func toScreen(_ p: CGPoint) -> CGPoint { CGPoint(x: ox + p.x * scale, y: oy - p.y * scale) }
    func toWorld(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x - ox) / scale, y: (oy - p.y) / scale) }

    // MARK: Do nadpisania w edytorach

    /// Zakres do dopasowania widoku (metry).
    func worldExtent() -> CGRect? { nil }
    /// Czy da się już dopasować (np. linie rzutu wczytane).
    func readyToFit() -> Bool { true }
    func drawContent(_ ctx: CGContext) {}
    /// `true` — obsłużone; `false` — przesuwanie widoku.
    func pointerDown(_ world: CGPoint, screen: CGPoint, event: NSEvent) -> Bool { false }
    func pointerDragged(_ world: CGPoint, screen: CGPoint, event: NSEvent) {}
    func pointerUp(_ world: CGPoint, screen: CGPoint, event: NSEvent) {}
    func pointerMoved(_ world: CGPoint, screen: CGPoint, event: NSEvent) {}
    func pointerExited() {}
    func doubleClick(_ world: CGPoint, screen: CGPoint, event: NSEvent) {}
    /// `true` — klawisz obsłużony.
    func key(_ event: NSEvent) -> Bool { false }

    // MARK: Widok

    func fit(margin: CGFloat = 40) {
        let rect = worldExtent() ?? CGRect(x: -5, y: -5, width: 10, height: 10)
        let w = bounds.width, h = bounds.height
        guard w > 0, h > 0 else { return }
        let spanX = max(rect.width, 1), spanY = max(rect.height, 1)
        scale = max(0.5, min((w - 2 * margin) / spanX, (h - 2 * margin) / spanY, 400))
        ox = w / 2 - rect.midX * scale
        oy = h / 2 + rect.midY * scale
        needsDisplay = true
    }

    func zoom(at p: CGPoint, factor: CGFloat) {
        let next = max(0.5, min(scale * factor, 2000))
        let k = next / scale
        ox = p.x - (p.x - ox) * k
        oy = p.y - (p.y - oy) * k
        scale = next
        needsDisplay = true
    }

    /// Pierwsze dopasowanie, gdy płótno ma rozmiar i dane.
    func fitIfNeeded() {
        guard !fitted, bounds.width > 0, bounds.height > 0, readyToFit() else { return }
        fitted = true
        fit()
    }

    override func layout() {
        super.layout()
        fitIfNeeded()
    }

    override func draw(_ dirtyRect: NSRect) {
        fitIfNeeded()
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.setFillColor(PlanColors.paper.cgColor)
        ctx.fill(bounds)
        drawContent(ctx)
    }

    /// Linie rzutu (opcjonalnie ustawionego w układzie: obrót wokół środka i przesunięcie).
    func strokePlan(_ ctx: CGContext, _ paths: PlanLinePaths, place: (rotation: Double, centre: CGPoint, offset: CGPoint)? = nil, alpha: CGFloat = 1) {
        ctx.saveGState()
        ctx.concatenate(CGAffineTransform(a: scale, b: 0, c: 0, d: -scale, tx: ox, ty: oy))
        if let place {
            ctx.translateBy(x: place.offset.x, y: place.offset.y)
            ctx.rotate(by: CGFloat(place.rotation * Double.pi / 180))
            ctx.translateBy(x: -place.centre.x, y: -place.centre.y)
        }
        ctx.setAlpha(alpha)
        ctx.setLineCap(.round)
        for (path, color, width) in [(paths.other, PlanColors.thin, 0.7), (paths.partitions, PlanColors.filePartition, 1.2), (paths.walls, PlanColors.wall, 1.8)] {
            ctx.addPath(path)
            ctx.setStrokeColor(color.cgColor)
            ctx.setLineWidth(CGFloat(width) / scale)
            ctx.strokePath()
        }
        ctx.restoreGState()
    }

    /// Obrys w pikselach widoku.
    func screenPath(_ ring: PlanRing, close: Bool = true) -> CGPath {
        let path = CGMutablePath()
        for (i, p) in ring.enumerated() {
            let s = toScreen(p)
            if i == 0 { path.move(to: s) } else { path.addLine(to: s) }
        }
        if close { path.closeSubpath() }
        return path
    }

    /// Napis wyśrodkowany w punkcie widoku.
    func label(_ text: String, at p: CGPoint, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor = PlanColors.ink) {
        let attributes: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color]
        let string = text as NSString
        let measured = string.size(withAttributes: attributes)
        string.draw(at: CGPoint(x: p.x - measured.width / 2, y: p.y - measured.height / 2), withAttributes: attributes)
    }

    // MARK: Zdarzenia

    private func location(_ event: NSEvent) -> CGPoint { convert(event.locationInWindow, from: nil) }

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        let p = location(event)
        if event.clickCount == 2 {
            doubleClick(toWorld(p), screen: p, event: event)
            return
        }
        if !pointerDown(toWorld(p), screen: p, event: event) { panning = (p, ox, oy) }
    }

    override func mouseDragged(with event: NSEvent) {
        let p = location(event)
        if let pan = panning {
            ox = pan.ox + p.x - pan.start.x
            oy = pan.oy + p.y - pan.start.y
            needsDisplay = true
        } else {
            pointerDragged(toWorld(p), screen: p, event: event)
        }
    }

    override func mouseUp(with event: NSEvent) {
        let p = location(event)
        if panning != nil { panning = nil } else { pointerUp(toWorld(p), screen: p, event: event) }
    }

    override func rightMouseDown(with event: NSEvent) { panning = (location(event), ox, oy) }
    override func rightMouseDragged(with event: NSEvent) { mouseDragged(with: event) }
    override func rightMouseUp(with event: NSEvent) { panning = nil }
    override func otherMouseDown(with event: NSEvent) { panning = (location(event), ox, oy) }
    override func otherMouseDragged(with event: NSEvent) { mouseDragged(with: event) }
    override func otherMouseUp(with event: NSEvent) { panning = nil }

    override func mouseMoved(with event: NSEvent) {
        let p = location(event)
        pointerMoved(toWorld(p), screen: p, event: event)
    }

    override func mouseExited(with event: NSEvent) { pointerExited() }

    override func scrollWheel(with event: NSEvent) {
        let p = location(event)
        if event.hasPreciseScrollingDeltas && !event.modifierFlags.contains(.command) {
            // Gładzik: przewijanie dwoma palcami przesuwa widok (szczypanie — powiększa).
            ox += event.scrollingDeltaX
            oy += event.scrollingDeltaY
            needsDisplay = true
        } else {
            zoom(at: p, factor: exp(event.scrollingDeltaY * (event.hasPreciseScrollingDeltas ? 0.01 : 0.1)))
        }
    }

    override func magnify(with event: NSEvent) { zoom(at: location(event), factor: 1 + event.magnification) }

    override func keyDown(with event: NSEvent) {
        if !key(event) { super.keyDown(with: event) }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseMoved, .mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
    }
}

/// SwiftUI → płótno edytora (tworzy widok raz; przerysowuje się sam przy zmianach modelu).
struct PlanCanvasRepresentable<Canvas: PlanCanvasNSView>: NSViewRepresentable {
    let make: () -> Canvas
    func makeNSView(context: Context) -> Canvas { make() }
    func updateNSView(_ view: Canvas, context: Context) { view.needsDisplay = true }
}
