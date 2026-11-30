import AppKit
import SwiftUI

// MARK: Import z iPhone'a lub iPada (Continuity Camera)
//
// Przycisk z menu systemowym „Importuj z iPhone'a lub iPada”: macOS sam wstawia w nie urządzenia w pobliżu (to samo konto
// Apple, Bluetooth i Wi-Fi) z czynnościami „Zrób zdjęcie” i „Skanuj dokumenty”. Wynik wraca przez schowek usług
// (`NSServicesMenuRequestor.readSelection`): skan dokumentów — PDF, zdjęcie — obraz. Widok przed pokazaniem menu staje się
// pierwszym obiektem odpowiadającym okna (`validRequestor` — przyjmuje PDF i obrazy), bo tylko wtedy macOS włącza te pozycje.
// Użycie: „Dodaj dokument spoza KSeF” (`Finance/ExternalDocumentWindow.swift`).

/// Wynik z iPhone'a / iPada: skan dokumentów (PDF) albo zdjęcie (JPEG, PNG albo inny obraz zamieniony na JPEG).
enum ContinuityImport {
    case pdf(Data)
    case image(Data)
}

struct ContinuityCameraButton: NSViewRepresentable {
    var title = "Z iPhone'a"
    let onImport: (ContinuityImport) -> Void

    func makeNSView(context: Context) -> ContinuityCameraView {
        let view = ContinuityCameraView()
        view.title = title
        view.onImport = onImport
        view.enabled = context.environment.isEnabled
        return view
    }

    func updateNSView(_ view: ContinuityCameraView, context: Context) {
        view.title = title
        view.onImport = onImport
        view.enabled = context.environment.isEnabled
    }
}

final class ContinuityCameraView: NSView, NSServicesMenuRequestor {
    var onImport: ((ContinuityImport) -> Void)?
    var title = "" {
        didSet {
            guard title != oldValue else { return }
            button.title = title
            invalidateIntrinsicContentSize()
        }
    }
    /// `.disabled(…)` widoku SwiftUI.
    var enabled = true {
        didSet { button.isEnabled = enabled }
    }
    private let button = NSButton(title: "", target: nil, action: nil)

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        button.image = NSImage(systemSymbolName: "iphone", accessibilityDescription: nil)
        button.imagePosition = .imageLeading
        button.target = self
        button.action = #selector(openMenu(_:))
        button.toolTip = "Zdjęcie albo skan dokumentu z iPhone'a lub iPada w pobliżu (Continuity Camera)"
        button.translatesAutoresizingMaskIntoConstraints = false
        addSubview(button)
        NSLayoutConstraint.activate([
            button.leadingAnchor.constraint(equalTo: leadingAnchor),
            button.trailingAnchor.constraint(equalTo: trailingAnchor),
            button.topAnchor.constraint(equalTo: topAnchor),
            button.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
    }

    required init?(coder: NSCoder) { nil }

    override var intrinsicContentSize: NSSize { button.intrinsicContentSize }
    override var acceptsFirstResponder: Bool { true }

    @objc private func openMenu(_ sender: NSButton) {
        window?.makeFirstResponder(self)
        let menu = NSMenu()
        let item = NSMenuItem(title: "Importuj z iPhone'a lub iPada", action: nil, keyEquivalent: "")
        item.identifier = NSMenuItem.importFromDeviceIdentifier
        menu.addItem(item)
        // Menu pod przyciskiem (współrzędne przycisku: odwrócone — od góry, zwykłe — od dołu).
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: sender.isFlipped ? sender.bounds.height + 4 : -4), in: sender)
    }

    /// Continuity Camera pyta o obiekt przyjmujący obraz albo PDF.
    override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?, returnType: NSPasteboard.PasteboardType?) -> Any? {
        if let returnType, returnType == .pdf || NSImage.imageTypes.contains(returnType.rawValue) { return self }
        return super.validRequestor(forSendType: sendType, returnType: returnType)
    }

    func readSelection(from pasteboard: NSPasteboard) -> Bool {
        if let data = pasteboard.data(forType: .pdf), data.starts(with: [0x25, 0x50, 0x44, 0x46]) {
            onImport?(.pdf(data))
            return true
        }
        for type in [NSPasteboard.PasteboardType("public.jpeg"), .png] {
            if let data = pasteboard.data(forType: type), !data.isEmpty {
                onImport?(.image(data))
                return true
            }
        }
        if let image = NSImage(pasteboard: pasteboard), let tiff = image.tiffRepresentation {
            onImport?(.image(tiff))
            return true
        }
        return false
    }
}
