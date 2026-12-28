import AppKit
import PDFKit
import SwiftUI

// Podgląd skanu / zdjęcia / PDF z powiększaniem (u577): gest szczypania, ⌘+ / ⌘− / ⌘0, przyciski −, %, + i „Dopasuj”,
// przesuwanie przeciąganiem myszą (łapka) albo dwoma palcami, dwuklik — przybliżenie 2× w miejscu kliknięcia / powrót
// do dopasowania. Używają: okno „Dodaj dokument spoza KSeF” (`ExternalDocumentWindow`) i okno skanera (`ScanWindow`).

/// Sterowanie powiększeniem podglądu — przyciski SwiftUI wołają widok AppKit.
@MainActor final class DocumentZoom: ObservableObject {
    /// Powiększenie względem dopasowania do szerokości (100% = cała strona w szerokości podglądu).
    @Published var percent = 100
    fileprivate weak var scrollView: ZoomScrollView?
    fileprivate weak var pdfView: PanPDFView?
    static let steps: [CGFloat] = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6, 8]

    func zoomIn() { step(+1) }
    func zoomOut() { step(-1) }
    func fit() {
        if let pdfView {
            pdfView.autoScales = true
            refresh()
        } else if let scrollView {
            scrollView.animator().magnification = 1
            refresh(after: 0.25)
        }
    }

    private func step(_ direction: Int) {
        let current = CGFloat(percent) / 100
        let next = direction > 0 ? (Self.steps.first { $0 > current + 0.01 } ?? Self.steps.last!) : (Self.steps.last { $0 < current - 0.01 } ?? Self.steps.first!)
        if let pdfView {
            pdfView.autoScales = false
            pdfView.scaleFactor = pdfView.scaleFactorForSizeToFit * next
        } else if let scrollView {
            scrollView.setMagnification(next, centeredAt: scrollView.visibleCenter)
        }
        refresh()
    }

    fileprivate func refresh(after delay: Double = 0) {
        let update = { [weak self] in
            guard let self else { return }
            if let pdfView = self.pdfView {
                let fit = max(pdfView.scaleFactorForSizeToFit, 0.0001)
                self.percent = Int((pdfView.scaleFactor / fit * 100).rounded())
            } else if let scrollView = self.scrollView {
                self.percent = Int((scrollView.magnification * 100).rounded())
            }
        }
        if delay > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + delay) { update() } } else { update() }
    }
}

/// Pasek powiększenia nad podglądem.
struct DocumentZoomBar: View {
    @ObservedObject var zoom: DocumentZoom
    var body: some View {
        HStack(spacing: 4) {
            Button { zoom.zoomOut() } label: { Image(systemName: "minus.magnifyingglass") }
                .keyboardShortcut("-", modifiers: .command).help("Oddal (⌘−)")
            Text("\(zoom.percent)%").monospacedDigit().font(.caption).frame(minWidth: 44)
            Button { zoom.zoomIn() } label: { Image(systemName: "plus.magnifyingglass") }
                .keyboardShortcut("+", modifiers: .command).help("Przybliż (⌘+)")
            Button("Dopasuj") { zoom.fit() }
                .keyboardShortcut("0", modifiers: .command).help("Cała strona w szerokości podglądu (⌘0)")
        }
        .buttonStyle(.borderless)
        .controlSize(.small)
        .padding(.horizontal, 8).padding(.vertical, 4)
        .background(.regularMaterial, in: Capsule())
        .help("Szczypanie albo ⌘ + kółko — powiększenie; przeciąganie — przesuwanie; dwuklik — 2× / dopasuj")
    }
}

/// Podgląd z powiększaniem: PDF (wszystkie strony) albo obrazy jeden pod drugim.
struct ZoomableDocumentPreview: View {
    let pdf: PDFDocument?
    let images: [NSImage]
    @StateObject private var zoom = DocumentZoom()

    var body: some View {
        Group {
            if let pdf {
                ZoomablePDFRepresentable(document: pdf, zoom: zoom)
            } else {
                ZoomableImagesRepresentable(images: images, zoom: zoom)
            }
        }
        .overlay(alignment: .topTrailing) { DocumentZoomBar(zoom: zoom).padding(10) }
    }
}

// MARK: PDF

/// PDFView z przesuwaniem przeciąganiem (skany — zaznaczanie tekstu niepotrzebne) i dwuklikiem 2× / dopasuj.
final class PanPDFView: PDFView {
    var onScale: (() -> Void)?
    private var dragStart: NSPoint?
    private var originStart: NSPoint?

    private var clip: NSClipView? { documentView?.enclosingScrollView?.contentView }

    override func resetCursorRects() {
        super.resetCursorRects()
        addCursorRect(bounds, cursor: .openHand)
    }
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 {
            if autoScales || scaleFactor <= scaleFactorForSizeToFit * 1.05 {
                autoScales = false
                scaleFactor = scaleFactorForSizeToFit * 2
                // Środek przybliżenia — kliknięty punkt.
                let point = convert(event.locationInWindow, from: nil)
                if let page = page(for: point, nearest: true) {
                    go(to: NSRect(origin: convert(point, to: page), size: .zero), on: page)
                }
            } else {
                autoScales = true
            }
            onScale?()
            return
        }
        dragStart = event.locationInWindow
        originStart = clip?.bounds.origin
        NSCursor.closedHand.push()
    }
    override func mouseDragged(with event: NSEvent) {
        guard let dragStart, let originStart, let clip else { return }
        let scale = max(clip.bounds.width / max(clip.frame.width, 1), 0.0001)
        let dx = (event.locationInWindow.x - dragStart.x) * scale
        let dy = (event.locationInWindow.y - dragStart.y) * scale
        // Clip PDFView jest „odwrócony” (y w dół) — przeciągnięcie w górę przesuwa treść w górę.
        let flipped = clip.isFlipped
        clip.scroll(to: NSPoint(x: originStart.x - dx, y: flipped ? originStart.y + dy : originStart.y - dy))
        documentView?.enclosingScrollView?.reflectScrolledClipView(clip)
    }
    override func mouseUp(with event: NSEvent) {
        if dragStart != nil { NSCursor.pop() }
        dragStart = nil
        originStart = nil
    }
}

private struct ZoomablePDFRepresentable: NSViewRepresentable {
    let document: PDFDocument
    let zoom: DocumentZoom

    func makeNSView(context: Context) -> PanPDFView {
        let view = PanPDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.minScaleFactor = 0.05
        view.maxScaleFactor = 20
        view.backgroundColor = .clear
        view.document = document
        view.onScale = { [weak zoom] in zoom?.refresh() }
        context.coordinator.observe(view)
        zoom.pdfView = view
        zoom.refresh(after: 0.1)
        return view
    }
    func updateNSView(_ view: PanPDFView, context: Context) {
        if view.document !== document {
            view.document = document
            view.autoScales = true
            zoom.refresh(after: 0.1)
        }
        zoom.pdfView = view
    }
    func makeCoordinator() -> Coordinator { Coordinator(zoom: zoom) }

    @MainActor final class Coordinator {
        let zoom: DocumentZoom
        private var token: NSObjectProtocol?
        init(zoom: DocumentZoom) { self.zoom = zoom }
        func observe(_ view: PDFView) {
            token = NotificationCenter.default.addObserver(forName: .PDFViewScaleChanged, object: view, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.zoom.refresh() }
            }
        }
        deinit { if let token { NotificationCenter.default.removeObserver(token) } }
    }
}

// MARK: Obrazy

/// Przewijane pole z powiększaniem (szczypanie, ⌘ + kółko); przy 100% strony mieszczą się w szerokości podglądu.
final class ZoomScrollView: NSScrollView {
    var onMagnify: (() -> Void)?
    var visibleCenter: NSPoint { NSPoint(x: contentView.bounds.midX, y: contentView.bounds.midY) }

    override func tile() {
        super.tile()
        (documentView as? ImageStackView)?.layoutPages(width: contentSize.width)
    }
    override func scrollWheel(with event: NSEvent) {
        // ⌘ + kółko myszy — powiększanie (bez trackpada).
        if event.modifierFlags.contains(.command), event.scrollingDeltaY != 0 {
            let factor: CGFloat = event.scrollingDeltaY > 0 ? 1.1 : 1 / 1.1
            let point = contentView.convert(event.locationInWindow, from: nil)
            setMagnification(min(maxMagnification, max(minMagnification, magnification * factor)), centeredAt: point)
            onMagnify?()
            return
        }
        super.scrollWheel(with: event)
    }
    override func magnify(with event: NSEvent) {
        super.magnify(with: event)
        onMagnify?()
    }
}

/// Strony (obrazy) jedna pod drugą, szerokość dopasowana do pola; przeciąganie przesuwa, dwuklik — 2× / dopasuj.
final class ImageStackView: NSView {
    private var views: [NSImageView] = []
    private var images: [NSImage] = []
    private var laidOutWidth: CGFloat = 0
    private var dragStart: NSPoint?
    private var originStart: NSPoint?
    var onScale: (() -> Void)?
    private let padding: CGFloat = 16
    private let gap: CGFloat = 14

    override var isFlipped: Bool { true }
    /// Kliknięcia trafiają w stos (nie w NSImageView), żeby przeciąganie i dwuklik działały na całej stronie.
    override func hitTest(_ point: NSPoint) -> NSView? {
        let local = convert(point, from: superview)
        return bounds.contains(local) ? self : nil
    }

    func set(_ images: [NSImage]) {
        guard images.count != self.images.count || zip(images, self.images).contains(where: { $0 !== $1 }) else { return }
        self.images = images
        views.forEach { $0.removeFromSuperview() }
        views = images.map { image in
            let view = NSImageView(image: image)
            view.imageScaling = .scaleProportionallyUpOrDown
            view.wantsLayer = true
            view.layer?.shadowOpacity = 0.25
            view.layer?.shadowRadius = 6
            view.layer?.shadowOffset = CGSize(width: 0, height: -2)
            addSubview(view)
            return view
        }
        laidOutWidth = 0
        if let scroll = enclosingScrollView { layoutPages(width: scroll.contentSize.width) }
    }

    func layoutPages(width: CGFloat) {
        guard width > 0, abs(width - laidOutWidth) > 0.5 || views.contains(where: { $0.frame.isEmpty }) else { return }
        laidOutWidth = width
        let pageWidth = max(width - padding * 2, 50)
        var y = padding
        for (view, image) in zip(views, images) {
            let size = image.size
            let height = size.width > 0 ? pageWidth * size.height / size.width : pageWidth
            view.frame = NSRect(x: padding, y: y, width: pageWidth, height: height)
            y += height + gap
        }
        setFrameSize(NSSize(width: width, height: max(y - gap + padding, 1)))
    }

    override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }

    override func mouseDown(with event: NSEvent) {
        guard let scroll = enclosingScrollView else { return }
        if event.clickCount == 2 {
            let point = convert(event.locationInWindow, from: nil)
            let target: CGFloat = scroll.magnification < 1.5 ? 2 : 1
            scroll.animator().setMagnification(target, centeredAt: point)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.onScale?() }
            return
        }
        dragStart = event.locationInWindow
        originStart = scroll.contentView.bounds.origin
        NSCursor.closedHand.push()
    }
    override func mouseDragged(with event: NSEvent) {
        guard let dragStart, let originStart, let scroll = enclosingScrollView else { return }
        let scale = 1 / max(scroll.magnification, 0.0001)
        let dx = (event.locationInWindow.x - dragStart.x) * scale
        let dy = (event.locationInWindow.y - dragStart.y) * scale
        // Widok odwrócony (y w dół): przeciągnięcie w dół pokazuje górę strony.
        scroll.contentView.scroll(to: NSPoint(x: originStart.x - dx, y: originStart.y + dy))
        scroll.reflectScrolledClipView(scroll.contentView)
    }
    override func mouseUp(with event: NSEvent) {
        if dragStart != nil { NSCursor.pop() }
        dragStart = nil
        originStart = nil
    }
}

private struct ZoomableImagesRepresentable: NSViewRepresentable {
    let images: [NSImage]
    let zoom: DocumentZoom

    func makeNSView(context: Context) -> ZoomScrollView {
        let scroll = ZoomScrollView()
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = true
        scroll.autohidesScrollers = true
        scroll.drawsBackground = false
        scroll.allowsMagnification = true
        scroll.minMagnification = 0.25
        scroll.maxMagnification = 8
        let stack = ImageStackView()
        scroll.documentView = stack
        stack.set(images)
        scroll.onMagnify = { [weak zoom] in zoom?.refresh() }
        stack.onScale = { [weak zoom] in zoom?.refresh() }
        context.coordinator.observe(scroll)
        zoom.scrollView = scroll
        zoom.refresh()
        return scroll
    }
    func updateNSView(_ scroll: ZoomScrollView, context: Context) {
        (scroll.documentView as? ImageStackView)?.set(images)
        zoom.scrollView = scroll
    }
    func makeCoordinator() -> Coordinator { Coordinator(zoom: zoom) }

    @MainActor final class Coordinator {
        let zoom: DocumentZoom
        private var token: NSObjectProtocol?
        init(zoom: DocumentZoom) { self.zoom = zoom }
        func observe(_ scroll: NSScrollView) {
            token = NotificationCenter.default.addObserver(forName: NSScrollView.didEndLiveMagnifyNotification, object: scroll, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.zoom.refresh() }
            }
        }
        deinit { if let token { NotificationCenter.default.removeObserver(token) } }
    }
}
