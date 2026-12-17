import AppKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers
import WebKit

// MARK: Treść nowej wiadomości z formatowaniem (jak w Thunderbirdzie)
//
// Edytor HTML w `WKWebView` (`contenteditable`): pogrubienie, kursywa, podkreślenie, przekreślenie, rozmiar i kolor tekstu,
// wypunktowanie i numeracja, wcięcia, wyrównanie, linki i „Wyczyść formatowanie”. Treść ma ten sam krój, rozmiar i odstępy co
// wiadomość u odbiorcy (Arial 14 px, interlinia 1,6, wiersze bez dodatkowych odstępów), a pod treścią — stopka wybranej skrzynki,
// tak jak zobaczy ją odbiorca (stopki nie edytuje się tutaj). Do wysyłki idzie HTML z odstępami zapisanymi w stylach
// (serwer zostawia tylko znaczniki formatowania — `sanitizeMailContentHtml`) i zwykły tekst. Pliki upuszczone na treść trafiają
// do załączników (okno wiadomości). Wklejony tekst zachowuje pogrubienia, kursywę, podkreślenia, listy, wyrównanie i linki
// (bez obcych krojów, kolorów tła i obrazów).
// Odpowiedź i przekazanie (u339) — jak w Thunderbirdzie jeden dokument: treść, stopka i pod nią cytowana albo przekazywana
// wiadomość (`setQuote`), którą można skrócić lub poprawić; pasek formatowania działa w treści i w cytacie. Cytat idzie do wysyłki
// osobno (`currentQuote`) — serwer kładzie go pod treścią i stopką w szablonie skrzynki.
// Obrazy w treści (u491, jak w Thunderbirdzie): „Wstaw obraz”, wklejony obraz (zrzut ekranu, „Kopiuj obraz”) i zdjęcie upuszczone
// na treść trafiają do treści jako `data:image` (zmniejszone jak w CRM — `src/components/crm/email/mailInlineImages.ts`); funkcja
// poczty wysyła je jako część wiadomości z Content-ID. Kliknięty obraz — rozmiar na pasku. Inne upuszczone pliki — załączniki.
// Obraz jest osobnym blokiem treści (u492): kursor nie staje obok obrazu (na całej jego wysokości), a nad i pod obrazem zawsze
// jest wiersz na tekst. Klik w obraz — zaznaczenie (⌫ / Delete usuwa, ↩ — nowy wiersz pod obrazem, Esc — odznaczenie).

/// Stan formatowania w miejscu kursora (podświetlenie przycisków paska).
struct MailEditorState: Equatable {
    var bold = false
    var italic = false
    var underline = false
    var strike = false
    var bullets = false
    var numbers = false
    var align = "left"
    /// Adres linku pod kursorem (pusty — poza linkiem).
    var link = ""
    /// Zaznaczony obraz w treści: szerokość w treści i szerokość obrazu [px] (0 — bez zaznaczonego obrazu).
    var image = 0
    var imageNatural = 0
}

/// Edytor treści i pasek formatowania: polecenia w `WKWebView` (skrypt edytora działa w osobnym świecie skryptów aplikacji,
/// treść i stopka nie uruchamiają własnych skryptów), stan formatowania i zmiany treści z edytora.
@MainActor final class MailEditorController: NSObject, ObservableObject {
    @Published fileprivate(set) var state = MailEditorState()
    /// Prośba o okno linku (⌘K w treści).
    @Published fileprivate(set) var linkRequest = 0
    /// Obrazy w treści (u491): wstawianie w toku i komunikat (pominięty obraz, limit).
    @Published fileprivate(set) var imageBusy = false
    @Published var imageNote: String?
    fileprivate weak var webView: WKWebView?
    /// Zmiana treści: HTML do wysyłki i zwykły tekst (z krótkim opóźnieniem po pisaniu).
    fileprivate var onChange: ((_ html: String, _ text: String) -> Void)?
    private var initialHTML: String
    /// Ostatnia treść z edytora — gdy widok edytora powstaje od nowa (np. wiersz formularza poza ekranem), treść wraca (u512).
    private var latestHTML: String?
    private var ready = false
    private var signatureHTML = ""
    private var appliedSignature: String?
    /// Cytat odpowiedzi / przekazywana wiadomość: wstawiany raz (później edytuje go użytkownik) i bieżąca wersja z edytora
    /// (`nil` — okno bez cytatu albo cytat jeszcze niewczytany).
    private var quoteHTML: String?
    private var quoteApplied = false
    private(set) var currentQuote: String?

    init(initialHTML: String) {
        self.initialHTML = initialHTML
    }

    /// Nowa treść całego edytora (wczytany szkic, propozycja AI — u512); przed wczytaniem edytora zostaje treścią początkową.
    func replaceContent(_ html: String) {
        initialHTML = html
        latestHTML = nil
        guard ready else { return }
        run("return window.__mail ? window.__mail.setContent(html) : false", ["html": html])
    }

    private func run(_ body: String, _ arguments: [String: Any]) {
        webView?.callAsyncJavaScript(body, arguments: arguments, in: nil, in: .defaultClient, completionHandler: nil)
    }

    /// Polecenie edycji (`bold`, `italic`, `underline`, `strikeThrough`, `insertUnorderedList`, `insertOrderedList`, `indent`,
    /// `outdent`, `justifyLeft`, `justifyCenter`, `justifyRight`, `justifyFull`, `removeFormat`, `unlink`).
    func exec(_ command: String) { run("return window.__mail ? window.__mail.exec(command) : false", ["command": command]) }
    /// Rozmiar zaznaczonego tekstu w pikselach (14 — zwykły).
    func size(_ pixels: Int) { run("return window.__mail ? window.__mail.size(pixels) : false", ["pixels": pixels]) }
    /// Kolor zaznaczonego tekstu (`#rrggbb`).
    func color(_ hex: String) { run("return window.__mail ? window.__mail.color(hex) : false", ["hex": hex]) }
    /// Link dla zaznaczenia (bez zaznaczenia — wstawia adres jako link).
    func link(_ url: String) { run("return window.__mail ? window.__mail.link(url) : false", ["url": url]) }

    /// Obrazy w treści (u491): pliki obrazów w miejscu kursora albo w punkcie upuszczenia (współrzędne strony edytora). Obraz
    /// większy niż 1600 px albo w innym formacie niż PNG, JPEG i GIF (HEIC, TIFF, WebP…) aplikacja zmniejsza i zapisuje jako
    /// JPEG (PNG — z przezroczystością) z orientacją z EXIF; dalej edytor jak w CRM (rozmiar w treści, limity).
    func insertImages(_ urls: [URL], at point: CGPoint? = nil) {
        guard !urls.isEmpty else { return }
        imageBusy = true
        imageNote = nil
        Task {
            let prepared = await Task.detached(priority: .userInitiated) { urls.map { ($0.lastPathComponent, Self.prepareImage($0)) } }.value
            var items: [[String: String]] = []
            var skipped: [String] = []
            for (name, image) in prepared {
                guard let image else { skipped.append(name); continue }
                items.append(["name": name, "type": image.type, "data": image.data.base64EncodedString()])
            }
            imageBusy = false
            imageNote = skipped.isEmpty ? nil : "Nie udało się odczytać obrazu: \(skipped.joined(separator: ", "))."
            guard !items.isEmpty else { return }
            run("return window.__mail ? window.__mail.insertImages(items, x, y) : false",
                ["items": items, "x": Double(point?.x ?? -1), "y": Double(point?.y ?? -1)])
        }
    }

    /// Obraz do treści: PNG, JPEG i GIF do 1600 px bez zmian, inne — zmniejszone do 1600 px (`nil` — plik nie jest obrazem).
    nonisolated private static func prepareImage(_ url: URL) -> (type: String, data: Data)? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 0 else { return nil }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
        let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
        let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
        let longEdge = max(width, height)
        let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
        let direct: [(UTType, String)] = [(.png, "image/png"), (.jpeg, "image/jpeg"), (.gif, "image/gif")]
        if longEdge > 0, longEdge <= 1600, let type, let match = direct.first(where: { type.conforms(to: $0.0) }),
           let data = try? Data(contentsOf: url) {
            return (match.1, data)
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: longEdge > 0 ? min(1600, longEdge) : 1600,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let opaque: [CGImageAlphaInfo] = [.none, .noneSkipFirst, .noneSkipLast]
        let alpha = !opaque.contains(image.alphaInfo)
        let output = NSMutableData()
        let format: UTType = alpha ? .png : .jpeg
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, format.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, image, alpha ? nil : [kCGImageDestinationLossyCompressionQuality: 0.88] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return (alpha ? "image/png" : "image/jpeg", output as Data)
    }
    /// Szerokość zaznaczonego obrazu w treści [px].
    func imageSize(_ pixels: Int) { run("return window.__mail ? window.__mail.imageSize(pixels) : false", ["pixels": pixels]) }
    /// Usunięcie zaznaczonego obrazu z treści.
    func removeImage() { run("return window.__mail ? window.__mail.removeImage() : false", [:]) }

    /// Stopka wybranej skrzynki pod treścią (pusta — bez stopki).
    fileprivate func setSignature(_ html: String) {
        signatureHTML = html
        applySignature()
    }

    private func applySignature() {
        guard ready, appliedSignature != signatureHTML else { return }
        appliedSignature = signatureHTML
        run("return window.__mail ? window.__mail.setSignature(html) : false", ["html": signatureHTML])
    }

    /// Cytat pod stopką — tylko pierwszy raz (zmiany wprowadza potem użytkownik w edytorze).
    fileprivate func setQuote(_ html: String?) {
        guard let html, quoteHTML == nil else { return }
        quoteHTML = html
        applyQuote()
    }

    private func applyQuote() {
        guard ready, !quoteApplied, let quoteHTML else { return }
        quoteApplied = true
        currentQuote = quoteHTML
        run("return window.__mail ? window.__mail.setQuote(html) : false", ["html": quoteHTML])
    }

    fileprivate func receive(_ body: Any) {
        guard let message = body as? [String: Any], let type = message["type"] as? String else { return }
        switch type {
        case "ready":
            ready = true
            run("return window.__mail ? window.__mail.setContent(html) : false", ["html": latestHTML ?? initialHTML])
            applySignature()
            applyQuote()
        case "change":
            if quoteApplied, let quote = message["quote"] as? String { currentQuote = quote }
            let html = message["html"] as? String ?? ""
            latestHTML = html
            onChange?(html, message["text"] as? String ?? "")
        case "state":
            let next = MailEditorState(
                bold: message["bold"] as? Bool ?? false, italic: message["italic"] as? Bool ?? false,
                underline: message["underline"] as? Bool ?? false, strike: message["strike"] as? Bool ?? false,
                bullets: message["bullets"] as? Bool ?? false, numbers: message["numbers"] as? Bool ?? false,
                align: message["align"] as? String ?? "left", link: message["link"] as? String ?? "",
                image: (message["image"] as? NSNumber)?.intValue ?? 0, imageNatural: (message["imageNatural"] as? NSNumber)?.intValue ?? 0)
            if state != next { state = next }
        case "link":
            linkRequest += 1
        case "imageBusy":
            imageBusy = message["busy"] as? Bool ?? false
        case "imageNote":
            let text = message["text"] as? String ?? ""
            imageNote = text.isEmpty ? nil : text
        default:
            break
        }
    }
}

/// Pośrednik komunikatów edytora (bez cyklu: WebKit trzyma pośrednika, pośrednik — słabą referencję do kontrolera).
private final class MailEditorMessages: NSObject, WKScriptMessageHandler {
    weak var controller: MailEditorController?
    init(_ controller: MailEditorController) { self.controller = controller }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body
        Task { @MainActor [weak controller] in controller?.receive(body) }
    }
}

/// Pole treści wiadomości: edytor z formatowaniem, stopka skrzynki pod treścią i — przy odpowiedzi lub przekazaniu — cytat.
struct MailRichEditor: NSViewRepresentable {
    @ObservedObject var controller: MailEditorController
    let signatureHTML: String
    /// Cytat odpowiedzi / przekazywana wiadomość pod stopką (`nil` — bez cytatu albo jeszcze niewczytany).
    var quoteHTML: String? = nil
    /// Pliki upuszczone na treść, które nie są obrazami (u491) — załączniki okna wiadomości.
    var onFiles: (([URL]) -> Void)? = nil
    let onChange: (_ html: String, _ text: String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> MailEditorWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        configuration.websiteDataStore = .nonPersistent()
        let content = WKUserContentController()
        content.addUserScript(WKUserScript(source: MailEditorDocument.script, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        content.add(MailEditorMessages(controller), contentWorld: .defaultClient, name: "mailEditor")
        configuration.userContentController = content
        let view = MailEditorWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = false
        view.allowsMagnification = false
        view.underPageBackgroundColor = .white
        controller.webView = view
        controller.onChange = onChange
        controller.setSignature(signatureHTML)
        controller.setQuote(quoteHTML)
        view.editorController = controller
        view.onFiles = onFiles
        view.loadHTMLString(MailEditorDocument.html, baseURL: nil)
        return view
    }

    func updateNSView(_ view: MailEditorWebView, context: Context) {
        controller.webView = view
        view.editorController = controller
        view.onFiles = onFiles
        controller.onChange = onChange
        controller.setSignature(signatureHTML)
        controller.setQuote(quoteHTML)
    }

    static func dismantleNSView(_ view: MailEditorWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeAllScriptMessageHandlers()
        view.navigationDelegate = nil
    }

    /// Tylko wczytanie dokumentu edytora — linki w treści i stopce się nie otwierają, upuszczone pliki nie zastępują edytora.
    final class Coordinator: NSObject, WKNavigationDelegate {
        private var loaded = false
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if !loaded && action.navigationType == .other && (action.request.url?.scheme == "about" || action.request.url == nil) {
                loaded = true
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
        }
    }
}

/// Przeciągane pliki obsługuje aplikacja (u491): obrazy upuszczone na treść — w treść w miejscu upuszczenia, inne pliki —
/// do załączników okna wiadomości (`onFiles`). Adresy z sieci edytor pomija; przeciągnięty tekst wstawia się jak zwykle.
final class MailEditorWebView: WKWebView {
    weak var editorController: MailEditorController?
    var onFiles: (([URL]) -> Void)?
    private static let blocked: Set<String> = [
        NSPasteboard.PasteboardType.URL.rawValue, "Apple URL pasteboard type", "WebURLsWithTitlesPboardType", "CorePasteboardFlavorType 0x75726C20",
    ]
    override func registerForDraggedTypes(_ newTypes: [NSPasteboard.PasteboardType]) {
        var types = newTypes.filter { !Self.blocked.contains($0.rawValue) }
        if !types.contains(.fileURL) { types.append(.fileURL) }
        super.registerForDraggedTypes(types)
    }

    /// Pliki z przeciągnięcia (Finder) — `nil`, gdy przeciągany jest tekst.
    private func fileURLs(_ info: NSDraggingInfo) -> [URL]? {
        let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        return urls.isEmpty ? nil : urls
    }
    private static func isImage(_ url: URL) -> Bool { UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) ?? false }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        fileURLs(sender) != nil ? .copy : super.draggingEntered(sender)
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        fileURLs(sender) != nil ? .copy : super.draggingUpdated(sender)
    }
    override func draggingExited(_ sender: NSDraggingInfo?) {
        if let sender, fileURLs(sender) != nil { return }
        super.draggingExited(sender)
    }
    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool {
        fileURLs(sender) != nil ? true : super.prepareForDragOperation(sender)
    }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        guard let urls = fileURLs(sender) else { return super.performDragOperation(sender) }
        let images = urls.filter(Self.isImage)
        let others = urls.filter { !Self.isImage($0) }
        if !images.isEmpty {
            let point = convert(sender.draggingLocation, from: nil)
            editorController?.insertImages(images, at: CGPoint(x: point.x, y: isFlipped ? point.y : bounds.height - point.y))
        }
        if !others.isEmpty { onFiles?(others) }
        return true
    }
    override func concludeDragOperation(_ sender: NSDraggingInfo?) {
        if let sender, fileURLs(sender) != nil { return }
        super.concludeDragOperation(sender)
    }
}

/// Rozmiar obrazów `data:image` w HTML treści [B] (ten sam obraz liczony raz) — wspólny limit wiadomości z załącznikami (u491).
enum MailInlineImageSize {
    static func bytes(_ html: String) -> Int {
        var total = 0
        var seen = Set<Int>()
        var search = html.startIndex..<html.endIndex
        while let start = html.range(of: "data:image/", range: search) {
            guard let comma = html.range(of: ",", range: start.upperBound..<html.endIndex),
                  let end = html.range(of: "\"", range: comma.upperBound..<html.endIndex) else { break }
            if seen.insert(html[start.lowerBound..<end.lowerBound].hashValue).inserted {
                total += html.distance(from: comma.upperBound, to: end.lowerBound) * 3 / 4
            }
            search = end.upperBound..<html.endIndex
        }
        return total
    }
}

/// Zwykły tekst (np. przekazywana wiadomość) → wiersze edytora.
enum MailEditorText {
    static func html(_ text: String) -> String {
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
        return lines.map { line in
            let escaped = line.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
                .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\t", with: "    ")
            return escaped.isEmpty ? "<div><br></div>" : "<div>\(escaped)</div>"
        }.joined()
    }
}

// MARK: Pasek formatowania

@MainActor struct MailEditorToolbar: View {
    @ObservedObject var controller: MailEditorController
    @Environment(\.crmTheme) private var theme
    @State private var linkOpen = false
    @State private var linkURL = ""

    private struct Choice: Identifiable {
        let name: String
        let value: String
        var id: String { value }
    }
    /// Kolory tekstu („Automatyczny” — kolor treści wiadomości).
    private static let colors = [
        Choice(name: "Automatyczny", value: "#1c1f33"), Choice(name: "Szary", value: "#6b7280"), Choice(name: "Czerwony", value: "#c0392b"),
        Choice(name: "Pomarańczowy", value: "#d35400"), Choice(name: "Złoty", value: "#a8842c"), Choice(name: "Zielony", value: "#2e7d32"),
        Choice(name: "Niebieski", value: "#1a5fb4"), Choice(name: "Bordowy", value: "#7f1734"),
    ]
    /// Rozmiary tekstu w pikselach (14 — zwykły rozmiar treści wiadomości).
    private static let sizes = [
        Choice(name: "Mały", value: "12"), Choice(name: "Zwykły", value: "14"), Choice(name: "Duży", value: "18"), Choice(name: "Bardzo duży", value: "22"),
    ]

    var body: some View {
        HStack(spacing: 2) {
            toggle("bold", "Pogrubienie (⌘B)", on: controller.state.bold) { controller.exec("bold") }
            toggle("italic", "Kursywa (⌘I)", on: controller.state.italic) { controller.exec("italic") }
            toggle("underline", "Podkreślenie (⌘U)", on: controller.state.underline) { controller.exec("underline") }
            toggle("strikethrough", "Przekreślenie", on: controller.state.strike) { controller.exec("strikeThrough") }
            Menu {
                ForEach(Self.sizes) { item in Button(item.name) { controller.size(Int(item.value) ?? 14) } }
            } label: { Image(systemName: "textformat.size") }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Rozmiar tekstu")
            Menu {
                ForEach(Self.colors) { item in
                    Button { controller.color(item.value) } label: {
                        Label { Text(item.name) } icon: { Image(nsImage: Self.swatch(item.value)) }
                    }
                }
            } label: { Image(systemName: "paintpalette") }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Kolor tekstu")
            separator
            toggle("list.bullet", "Wypunktowanie", on: controller.state.bullets) { controller.exec("insertUnorderedList") }
            toggle("list.number", "Numeracja", on: controller.state.numbers) { controller.exec("insertOrderedList") }
            toggle("decrease.indent", "Zmniejsz wcięcie", on: false) { controller.exec("outdent") }
            toggle("increase.indent", "Zwiększ wcięcie", on: false) { controller.exec("indent") }
            separator
            toggle("text.alignleft", "Do lewej", on: controller.state.align == "left") { controller.exec("justifyLeft") }
            toggle("text.aligncenter", "Wyśrodkuj", on: controller.state.align == "center") { controller.exec("justifyCenter") }
            toggle("text.alignright", "Do prawej", on: controller.state.align == "right") { controller.exec("justifyRight") }
            toggle("text.justify", "Wyjustuj", on: controller.state.align == "justify") { controller.exec("justifyFull") }
            separator
            toggle("link", "Wstaw link (⌘K)", on: !controller.state.link.isEmpty) { openLink() }
                .popover(isPresented: $linkOpen, arrowEdge: .bottom) { linkPopover }
            toggle("eraser", "Wyczyść formatowanie", on: false) { controller.exec("removeFormat") }
            separator
            toggle("photo", "Wstaw obraz w treść", on: false) { chooseImages() }
            if controller.state.image > 0 {
                Menu {
                    ForEach(Self.imageSizes(natural: controller.state.imageNatural), id: \.name) { item in
                        Button { controller.imageSize(Int(item.value) ?? 360) } label: {
                            if Int(item.value) == controller.state.image { Label(item.name, systemImage: "checkmark") } else { Text(item.name) }
                        }
                    }
                    Divider()
                    Button("Usuń obraz", role: .destructive) { controller.removeImage() }
                } label: { Image(systemName: "photo.badge.checkmark") }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help("Rozmiar zaznaczonego obrazu")
            }
            if controller.imageBusy { ProgressView().controlSize(.mini).help("Wstawiam obraz…") }
            Spacer(minLength: 0)
        }
        .controlSize(.small)
        .onChange(of: controller.linkRequest) { _, _ in openLink() }
    }

    private var separator: some View { Divider().frame(height: 16).padding(.horizontal, 4) }

    /// Rozmiary obrazu w treści (jak w CRM): mały, średni, duży — do szerokości kolumny treści albo obrazu.
    private static func imageSizes(natural: Int) -> [Choice] {
        [Choice(name: "Mały", value: "200"), Choice(name: "Średni", value: "360"),
         Choice(name: "Duży", value: String(natural > 0 ? min(560, natural) : 560))]
    }

    /// „Wstaw obraz”: wybór plików obrazów (kilka naraz) — w miejscu kursora.
    private func chooseImages() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true; panel.canChooseDirectories = false; panel.canChooseFiles = true
        panel.allowedContentTypes = [.image]
        panel.prompt = "Wstaw"
        guard panel.runModal() == .OK else { return }
        controller.insertImages(panel.urls)
    }

    private func toggle(_ symbol: String, _ help: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .frame(width: 24, height: 22)
                .background(on ? theme.accent.opacity(0.22) : Color.clear, in: RoundedRectangle(cornerRadius: 5))
                .foregroundStyle(on ? theme.accent : Color.primary)
        }
        .buttonStyle(.borderless)
        .help(help)
        .accessibilityLabel(help)
    }

    private func openLink() {
        linkURL = controller.state.link
        linkOpen = true
    }

    private var linkPopover: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(controller.state.link.isEmpty ? "Wstaw link" : "Edytuj link").font(.headline)
            TextField("Adres", text: $linkURL, prompt: Text("https://… albo adres e-mail")).textFieldStyle(.roundedBorder).frame(width: 320)
            Text("Zaznaczony tekst stanie się linkiem; bez zaznaczenia wstawimy sam adres.").font(.caption).foregroundStyle(.secondary)
            HStack {
                if !controller.state.link.isEmpty {
                    Button("Usuń link", role: .destructive) { controller.exec("unlink"); linkOpen = false }
                }
                Spacer()
                Button("Anuluj") { linkOpen = false }.keyboardShortcut(.cancelAction)
                Button("Wstaw") {
                    if let url = Self.normalizedURL(linkURL) { controller.link(url) }
                    linkOpen = false
                }
                .keyboardShortcut(.defaultAction)
                .disabled(Self.normalizedURL(linkURL) == nil)
            }
        }
        .padding(14)
    }

    /// „mavinci.pl” → „https://mavinci.pl”, „jan@firma.pl” → „mailto:jan@firma.pl”; inne protokoły niż http(s), mailto i tel — brak.
    static func normalizedURL(_ raw: String) -> String? {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !value.contains(" ") else { return nil }
        let lower = value.lowercased()
        if lower.hasPrefix("http://") || lower.hasPrefix("https://") || lower.hasPrefix("mailto:") || lower.hasPrefix("tel:") { return value }
        if value.contains("@"), !value.contains("/") { return "mailto:" + value }
        if lower.contains(":") { return nil }
        return "https://" + value
    }

    private static func swatch(_ hex: String) -> NSImage {
        let value = Int(hex.dropFirst(), radix: 16) ?? 0
        let color = NSColor(srgbRed: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255, blue: CGFloat(value & 255) / 255, alpha: 1)
        let image = NSImage(size: NSSize(width: 12, height: 12), flipped: false) { rect in
            color.setFill()
            NSBezierPath(ovalIn: rect.insetBy(dx: 0.5, dy: 0.5)).fill()
            NSColor.separatorColor.setStroke()
            NSBezierPath(ovalIn: rect.insetBy(dx: 0.5, dy: 0.5)).stroke()
            return true
        }
        return image
    }
}

// MARK: Dokument edytora

/// Dokument (bez skryptów — `allowsContentJavaScript = false`) i skrypt edytora w świecie `.defaultClient`.
enum MailEditorDocument {
    static let html = #"""
<!doctype html>
<html><head><meta charset="utf-8"><meta name="color-scheme" content="light">
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; height: 100%; }
  body { color: #1c1f33; font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
  #page { box-sizing: border-box; min-height: 100%; padding: 14px 16px 24px; cursor: text; }
  #editor { outline: none; }
  #editor p, #editor div { margin: 0; }
  #editor ul, #editor ol { margin: 0; padding-left: 26px; }
  #editor li { margin: 0; }
  #editor a { color: #7f1734; }
  #editor img { max-width: 100%; height: auto; }
  #editor .mail-image { margin: 0; cursor: default; }
  #editor .mail-image img { display: block; }
  #editor .mail-image.mail-picked img { outline: 2px solid #d3bb73; outline-offset: 2px; }
  #editor.mail-picking { caret-color: transparent; }
  #editor:empty::before { content: attr(data-placeholder); color: #9aa0a6; }
  #signature { cursor: default; -webkit-user-select: none; user-select: none; }
  #signature img { max-width: 100%; height: auto; }
  #quote { outline: none; }
  #quote img { max-width: 100%; height: auto; }
</style></head>
<body><div id="page"><div id="editor" contenteditable="true" spellcheck="true" data-placeholder="Wpisz treść wiadomości…"></div><div id="signature" title="Stopka wybranej skrzynki — dodawana automatycznie"></div><div id="quote" contenteditable="true" spellcheck="false" hidden></div></div>
</body></html>
"""#

    static let script = #"""
(function () {
  const editor = document.getElementById('editor');
  const signature = document.getElementById('signature');
  const quote = document.getElementById('quote');
  const page = document.getElementById('page');
  let hasQuote = false;
  const post = (type, body) => {
    try { window.webkit.messageHandlers.mailEditor.postMessage(Object.assign({ type }, body || {})); } catch (error) {}
  };
  let savedRange = null;
  let timer = null;
  let lastState = '';
  // Edytowalne części dokumentu: treść i (przy odpowiedzi / przekazaniu) cytat pod stopką.
  const regionOf = (node) => {
    if (!node) return null;
    if (node === editor || editor.contains(node)) return editor;
    if (hasQuote && (node === quote || quote.contains(node))) return quote;
    return null;
  };
  const inEditor = (node) => Boolean(regionOf(node));
  document.execCommand('defaultParagraphSeparator', false, 'div');

  // HTML do wysyłki: odstępy zapisane w stylach, tak jak w oknie treści (programy poczty nie znają arkusza edytora).
  function serialize() {
    const clone = editor.cloneNode(true);
    clone.querySelectorAll('p, div').forEach((element) => { element.style.margin = '0'; });
    clone.querySelectorAll('ul, ol').forEach((element) => { element.style.margin = '0'; element.style.paddingLeft = '26px'; });
    clone.querySelectorAll('li').forEach((element) => { element.style.margin = '0'; });
    clone.querySelectorAll('a').forEach((element) => { if (!element.style.color) element.style.color = '#7f1734'; });
    // Obrazy w treści (u491, u492): blok z obrazem dopasowanym do szerokości u odbiorcy; pusty wiersz przed pierwszym
    // i po ostatnim obrazie (miejsce na tekst w oknie) nie trafia do wiadomości.
    while (isEmptyLine(clone.firstChild) && isImageBlock(clone.firstChild.nextSibling)) clone.firstChild.remove();
    while (isEmptyLine(clone.lastChild) && isImageBlock(clone.lastChild.previousSibling)) clone.lastChild.remove();
    clone.querySelectorAll('.mail-image').forEach((block) => {
      block.removeAttribute('contenteditable');
      block.removeAttribute('class');
    });
    clone.querySelectorAll('img').forEach((image) => {
      image.removeAttribute('class');
      image.removeAttribute('draggable');
      image.removeAttribute('height');
      image.style.display = 'block';
      image.style.maxWidth = '100%';
      image.style.height = 'auto';
      image.style.border = '0';
    });
    return clone.innerHTML;
  }
  function plainText() { return (editor.innerText || '').replace(/ /g, ' '); }
  function notifyNow() { clearTimeout(timer); timer = null; post('change', { html: serialize(), text: plainText(), quote: hasQuote ? quote.innerHTML : null }); }
  function notify() { clearTimeout(timer); timer = setTimeout(notifyNow, 150); }

  function anchorAtSelection() {
    const selection = document.getSelection();
    let node = selection && selection.rangeCount ? selection.getRangeAt(0).commonAncestorContainer : null;
    while (node && node !== editor && node !== quote) { if (node.nodeName === 'A') return node; node = node.parentNode; }
    return null;
  }
  function alignment() {
    if (document.queryCommandState('justifyCenter')) return 'center';
    if (document.queryCommandState('justifyRight')) return 'right';
    if (document.queryCommandState('justifyFull')) return 'justify';
    return 'left';
  }
  function reportState() {
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount || !inEditor(selection.anchorNode)) return;
    savedRange = selection.getRangeAt(0).cloneRange();
    const anchor = anchorAtSelection();
    const picked = pickedBlock ? pickedBlock.querySelector('img') : null;
    const state = {
      bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'), strike: document.queryCommandState('strikeThrough'),
      bullets: document.queryCommandState('insertUnorderedList'), numbers: document.queryCommandState('insertOrderedList'),
      align: alignment(), link: anchor ? (anchor.getAttribute('href') || '') : '',
      image: picked ? (parseInt(picked.getAttribute('width') || '', 10) || Math.round(picked.getBoundingClientRect().width)) : 0,
      imageNatural: picked ? picked.naturalWidth : 0,
    };
    const key = JSON.stringify(state);
    if (key !== lastState) { lastState = key; post('state', state); }
  }
  function restore() {
    const region = savedRange ? regionOf(savedRange.startContainer) : null;
    const target = region || editor;
    if (document.activeElement !== target) target.focus();
    if (savedRange && region) {
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
  }
  function focusEnd(target) {
    const region = target === quote && hasQuote ? quote : editor;
    region.focus();
    const range = document.createRange();
    range.selectNodeContents(region);
    range.collapse(false);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    reportState();
  }
  function done() { notify(); reportState(); }
  const escapeHtml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Obrazy w treści (u491) — jak w CRM (`mailInlineImages.ts`): dłuższy bok do 1600 px, w treści do 560 px, łącznie do 10 MB.
  const IMAGES = { longEdge: 1600, displayWidth: 560, totalBytes: 10 * 1024 * 1024, imageBytes: 5 * 1024 * 1024 };
  const isImageType = (type, name) => /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml|heic|heif|avif|tiff)$/i.test(type || '')
    || (!type && /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif|tiff?)$/i.test(name || ''));
  const dataBytes = (src) => { const comma = src.indexOf(','); return comma < 0 ? 0 : Math.floor(((src.length - comma - 1) * 3) / 4); };
  const formatBytes = (bytes) => bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';
  function imagesBytes() {
    const seen = new Set();
    let total = 0;
    editor.querySelectorAll('img').forEach((image) => {
      const src = image.getAttribute('src') || '';
      if (src.startsWith('data:') && !seen.has(src)) { seen.add(src); total += dataBytes(src); }
    });
    return total;
  }

  // Obraz w treści jest osobnym blokiem (u492) `<div class="mail-image" contenteditable="false">` między wierszami treści:
  // kursor nie staje obok obrazu, a nad i pod obrazem zawsze jest wiersz na tekst — jak w Thunderbirdzie.
  let pickedBlock = null;
  const isImageBlock = (node) => Boolean(node && node.nodeType === 1 && node.classList.contains('mail-image'));
  function emptyLine() {
    const line = document.createElement('div');
    line.appendChild(document.createElement('br'));
    return line;
  }
  function isEmptyLine(node) {
    if (!node || isImageBlock(node)) return false;
    if (node.nodeType === 3) return !node.nodeValue.replace(/[​\n]/g, '').length;
    if (node.nodeType !== 1 || (node.nodeName !== 'DIV' && node.nodeName !== 'P')) return false;
    return !node.querySelector('img') && !(node.textContent || '').replace(/​/g, '').length;
  }
  function imageBlock(src, width) {
    const block = document.createElement('div');
    block.className = 'mail-image';
    block.setAttribute('contenteditable', 'false');
    const image = document.createElement('img');
    image.setAttribute('src', src);
    if (width > 0) image.setAttribute('width', String(Math.min(width, IMAGES.displayWidth)));
    image.setAttribute('draggable', 'false');
    block.appendChild(image);
    return block;
  }
  /** Wiersz treści (dziecko edytora), w którym jest węzeł. */
  function lineOf(node) {
    if (!node || node === editor || !editor.contains(node)) return null;
    while (node.parentNode !== editor) node = node.parentNode;
    return node;
  }
  /** Obrazy poza blokiem (wklejone) — w osobny blok; wiersz przed pierwszym, po ostatnim i między sąsiednimi obrazami. */
  function normalizeImages() {
    editor.querySelectorAll('img').forEach((image) => {
      const holder = image.parentNode;
      if (isImageBlock(holder) && holder.parentNode === editor && holder.querySelectorAll('img').length === 1) return;
      const src = image.getAttribute('src') || '';
      const width = parseInt(image.getAttribute('width') || '', 10) || 0;
      const line = lineOf(image);
      image.remove();
      if (!/^data:image\//i.test(src)) return;
      const block = imageBlock(src, width);
      if (line && isEmptyLine(line)) line.replaceWith(block);
      else if (line) line.after(block);
      else editor.appendChild(block);
    });
    editor.querySelectorAll('.mail-image').forEach((block) => { if (!block.querySelector('img')) block.remove(); });
    Array.from(editor.children).forEach((block) => {
      if (!isImageBlock(block)) return;
      if (!block.previousSibling) block.before(emptyLine());
      if (!block.nextSibling || isImageBlock(block.nextSibling)) block.after(emptyLine());
    });
    if (pickedBlock && !editor.contains(pickedBlock)) pickedBlock = null;
  }
  /** Kursor na początku albo na końcu wiersza treści. */
  function caretIn(node, atEnd) {
    if (document.activeElement !== editor) editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(!atEnd);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    savedRange = range.cloneRange();
  }
  /** Zaznaczenie obrazu (ramka, kursor ukryty w wierszu pod obrazem); `null` — bez zaznaczenia. */
  function pick(block) {
    if (pickedBlock && pickedBlock !== block) pickedBlock.classList.remove('mail-picked');
    pickedBlock = block && editor.contains(block) ? block : null;
    editor.classList.toggle('mail-picking', Boolean(pickedBlock));
    if (pickedBlock) {
      pickedBlock.classList.add('mail-picked');
      normalizeImages();
      caretIn(pickedBlock.nextSibling, false);
    }
    reportState();
  }
  function unpick() { if (pickedBlock) pick(null); }
  /** Usunięcie zaznaczonego obrazu; pusty wiersz po nim znika, gdy nad obrazem jest tekst. */
  function deletePicked() {
    const block = pickedBlock;
    if (!block) return false;
    const previous = block.previousSibling;
    const next = block.nextSibling;
    pick(null);
    block.remove();
    if (previous && next && isEmptyLine(next) && !isImageBlock(previous)) {
      next.remove();
      normalizeImages();
      caretIn(previous, true);
    } else {
      normalizeImages();
      const target = next && editor.contains(next) ? next : (previous && editor.contains(previous) ? previous : null);
      if (target) caretIn(target, target !== next); else focusEnd(editor);
    }
    done();
    return true;
  }
  /** Czy przed kursorem (albo za nim — `end`) w wierszu nie ma tekstu ani obrazu. */
  function atLineEdge(line, container, offset, end) {
    const probe = document.createRange();
    if (end) { probe.setStart(container, offset); probe.setEnd(line, line.nodeType === 3 ? line.length : line.childNodes.length); }
    else { probe.setStart(line, 0); probe.setEnd(container, offset); }
    return !probe.toString() && !probe.cloneContents().querySelector('img');
  }
  /** Klawisze przy obrazie: zaznaczony obraz (⌫ / Delete, ↩, strzałki, Esc) i ⌫ / Delete tuż przy obrazie. */
  function handleImageKeys(event) {
    if (pickedBlock) {
      const block = pickedBlock;
      if (event.metaKey || event.ctrlKey || event.altKey) { unpick(); return false; }
      if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); deletePicked(); return true; }
      if (event.key === 'Enter') {
        event.preventDefault();
        const line = emptyLine();
        block.after(line);
        pick(null);
        caretIn(line, false);
        done();
        return true;
      }
      if (event.key === 'Escape' || event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        pick(null);
        return true;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const previous = block.previousSibling;
        pick(null);
        if (previous && !isImageBlock(previous)) caretIn(previous, true);
        return true;
      }
      unpick();
      return false;
    }
    if ((event.key !== 'Backspace' && event.key !== 'Delete') || event.metaKey || event.ctrlKey || event.altKey) return false;
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount || !selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    const line = lineOf(range.startContainer);
    if (!line || isImageBlock(line)) return false;
    const forward = event.key === 'Delete';
    const neighbour = forward ? line.nextSibling : line.previousSibling;
    if (!isImageBlock(neighbour) || !atLineEdge(line, range.startContainer, range.startOffset, forward)) return false;
    event.preventDefault();
    // Pusty wiersz między obrazem a tekstem znika jak zwykły pusty wiersz; inaczej ⌫ / Delete zaznacza obraz (drugi raz — usuwa).
    const other = forward ? line.previousSibling : line.nextSibling;
    if (isEmptyLine(line) && other && !isImageBlock(other)) {
      line.remove();
      caretIn(other, forward);
      done();
    } else {
      pick(neighbour);
    }
    return true;
  }
  /**
   * Obraz w miejscu kursora: pusty wiersz — zamiast niego, początek wiersza — nad nim, koniec — pod nim, środek — wiersz
   * dzielony na dwa. Kursor w wierszu pod obrazem.
   */
  function insertImageBlock(block) {
    let selection = document.getSelection();
    if (!selection || !selection.rangeCount || regionOf(selection.getRangeAt(0).startContainer) !== editor) {
      focusEnd(editor);
      selection = document.getSelection();
    }
    const range = selection.getRangeAt(0);
    if (!range.collapsed) { range.deleteContents(); range.collapse(true); }
    const container = range.startContainer;
    const offset = range.startOffset;
    let line = lineOf(container);
    if (!line) {
      const child = container === editor ? editor.childNodes[offset] : null;
      if (child) child.before(block); else editor.appendChild(block);
    } else if (isImageBlock(line)) {
      line.after(block);
    } else if (isEmptyLine(line)) {
      line.replaceWith(block);
    } else {
      if (line.nodeType === 3) {
        const wrapper = document.createElement('div');
        line.replaceWith(wrapper);
        wrapper.appendChild(line);
        line = wrapper;
      }
      if (atLineEdge(line, container, offset, false)) line.before(block);
      else if (atLineEdge(line, container, offset, true)) line.after(block);
      else {
        const tail = document.createRange();
        tail.setStart(container, offset);
        tail.setEnd(line, line.childNodes.length);
        const rest = line.cloneNode(false);
        rest.appendChild(tail.extractContents());
        line.after(block);
        block.after(rest);
      }
    }
    normalizeImages();
    caretIn(block.nextSibling, false);
  }
  const loadImage = (url) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode'));
    image.src = url;
  });
  function hasAlpha(image) {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) return true;
    context.drawImage(image, 0, 0, 64, 64);
    const pixels = context.getImageData(0, 0, 64, 64).data;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] < 250) return true;
    return false;
  }
  async function prepareImage(item) {
    const name = item.name || 'obraz';
    let image = null;
    try { image = await loadImage(item.src); } catch (error) { image = null; }
    if (!image || !image.naturalWidth || !image.naturalHeight) throw new Error('Nie udało się odczytać obrazu „' + name + '” — zapisz go jako JPG albo PNG i wstaw ponownie.');
    const type = (item.type || item.src.slice(5, item.src.indexOf(';'))).toLowerCase();
    const scale = Math.min(1, IMAGES.longEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    let src = item.src;
    if (!(/^image\/(png|jpe?g|gif)$/.test(type) && scale === 1 && dataBytes(item.src) <= 1.5 * 1048576)) {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Nie udało się przygotować obrazu „' + name + '”.');
      const png = /^image\/(png|gif)$/.test(type) || (!/^image\/jpe?g$/.test(type) && hasAlpha(image));
      if (!png) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height); }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width, height);
      src = canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88);
      if (png && dataBytes(src) > 2.5 * 1048576 && !hasAlpha(image)) {
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        src = canvas.toDataURL('image/jpeg', 0.88);
      }
    }
    const bytes = dataBytes(src);
    if (bytes > IMAGES.imageBytes) throw new Error('Obraz „' + name + '” ma po zmniejszeniu ' + formatBytes(bytes) + ' — limit jednego obrazu to ' + formatBytes(IMAGES.imageBytes) + '.');
    return { src, width: Math.min(width, IMAGES.displayWidth), bytes };
  }
  const readFile = (file) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, src: String(reader.result || '') });
    reader.onerror = () => resolve({ name: file.name, type: file.type, src: '' });
    reader.readAsDataURL(file);
  });
  /** Kursor w treści: w punkcie (upuszczenie), w zapamiętanym miejscu treści albo na końcu treści (nie w cytacie). */
  function caretForImages(x, y) {
    if (x >= 0 && y >= 0 && document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(x, y);
      if (range && regionOf(range.startContainer) === editor) {
        editor.focus();
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        savedRange = range.cloneRange();
        return;
      }
    }
    if (savedRange && regionOf(savedRange.startContainer) === editor) restore(); else focusEnd(editor);
  }
  async function insertImageItems(items, x, y) {
    post('imageBusy', { busy: true });
    const problems = [];
    let used = imagesBytes();
    unpick();
    caretForImages(typeof x === 'number' ? x : -1, typeof y === 'number' ? y : -1);
    for (const item of items) {
      try {
        if (!item.src || !item.src.startsWith('data:')) throw new Error('Nie udało się odczytać pliku „' + (item.name || 'obraz') + '”.');
        const image = await prepareImage(item);
        if (used + image.bytes > IMAGES.totalBytes) {
          problems.push('Obrazy w treści mogą mieć łącznie najwyżej ' + formatBytes(IMAGES.totalBytes) + ' — „' + (item.name || 'obraz') + '” pominięty. Dodaj go jako załącznik.');
          continue;
        }
        if (savedRange && regionOf(savedRange.startContainer) === editor) restore();
        insertImageBlock(imageBlock(image.src, image.width));
        used += image.bytes;
      } catch (error) {
        problems.push(error && error.message ? error.message : 'Nie udało się wstawić obrazu.');
      }
    }
    post('imageNote', { text: problems.join(' ') });
    post('imageBusy', { busy: false });
    done();
    return true;
  }

  // Wklejanie: tylko formatowanie treści (bez obcych krojów, tła, obrazów z sieci i skryptów); obrazy zapisane w treści
  // (`data:image`) zostają, obraz ze schowka bez tekstu (zrzut ekranu) — w treść (u491).
  const KEEP = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'SPAN', 'SUB', 'SUP']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'IMG', 'SVG', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE',
    'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'VIDEO', 'AUDIO', 'CANVAS', 'PICTURE', 'SOURCE']);
  const BLOCK = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TBODY', 'THEAD', 'TR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'PRE', 'ADDRESS', 'FIGURE', 'MAIN', 'NAV', 'ASIDE']);
  // Pogrubienie, kursywa, podkreślenie i przekreślenie ze stylów (np. z Dokumentów Google) → znaczniki; wyrównanie bloków zostaje.
  function cleanInto(source, target) {
    source.childNodes.forEach((node) => {
      if (node.nodeType === 3) { target.appendChild(document.createTextNode(node.nodeValue)); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === 'IMG') {
        const src = node.getAttribute('src') || '';
        if (/^data:image\/(png|jpe?g|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(src)) {
          const image = document.createElement('img');
          image.setAttribute('src', src);
          const width = parseInt(node.getAttribute('width') || '', 10);
          if (width > 0) image.setAttribute('width', String(Math.min(width, IMAGES.displayWidth)));
          target.appendChild(image);
        }
        return;
      }
      if (DROP.has(tag)) return;
      const style = node.style || {};
      const href = tag === 'A' ? (node.getAttribute('href') || '').trim() : '';
      const plainBold = (tag === 'B' || tag === 'STRONG') && /^(normal|[1-5]00)$/.test(style.fontWeight || '');
      if (!KEEP.has(tag) || plainBold || (tag === 'A' && !/^(https?:\/\/|mailto:|tel:)/i.test(href))) {
        if (BLOCK.has(tag)) { const line = document.createElement('div'); cleanInto(node, line); target.appendChild(line); }
        else { cleanInto(node, target); if (tag === 'TD' || tag === 'TH') target.appendChild(document.createTextNode(' ')); }
        return;
      }
      const copy = document.createElement(tag);
      if (tag === 'A') copy.setAttribute('href', href);
      if (/^(center|right|justify)$/.test(style.textAlign || '') && ['P', 'DIV', 'LI', 'BLOCKQUOTE'].includes(tag)) copy.style.textAlign = style.textAlign;
      let inner = copy;
      const wrap = (name) => { const element = document.createElement(name); inner.appendChild(element); inner = element; };
      const decoration = style.textDecorationLine || style.textDecoration || '';
      if (/^(bold|bolder|[6-9]00)$/.test(style.fontWeight || '') && tag !== 'B' && tag !== 'STRONG') wrap('b');
      if (style.fontStyle === 'italic' && tag !== 'I' && tag !== 'EM') wrap('i');
      if (/underline/.test(decoration) && tag !== 'U') wrap('u');
      if (/line-through/.test(decoration) && !['S', 'STRIKE', 'DEL'].includes(tag)) wrap('s');
      cleanInto(node, inner);
      if (tag === 'SPAN' && !copy.getAttribute('style')) { while (copy.firstChild) target.appendChild(copy.firstChild); }
      else target.appendChild(copy);
    });
  }
  function onPaste(event) {
    const data = event.clipboardData;
    if (!data) return;
    const files = Array.from(data.files || []).filter((file) => isImageType(file.type, file.name));
    if (files.length && !(data.getData('text/plain') || '').trim()) {
      event.preventDefault();
      if (regionOf(event.target) !== editor) return;
      const selection = document.getSelection();
      if (selection && selection.rangeCount) savedRange = selection.getRangeAt(0).cloneRange();
      Promise.all(files.map(readFile)).then((items) => insertImageItems(items));
      return;
    }
    event.preventDefault();
    const html = data.getData('text/html');
    const text = data.getData('text/plain');
    if (html) {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      const holder = document.createElement('div');
      cleanInto(parsed.body, holder);
      document.execCommand('insertHTML', false, holder.innerHTML);
      if (regionOf(event.target) === editor) { normalizeImages(); done(); }
    } else if (text) {
      document.execCommand('insertText', false, text);
    }
  }
  function onDrop(event) {
    // Pliki obsługuje aplikacja (obrazy — w treść, inne — załączniki); obrazy przeciągnięte ze stron nie trafiają do treści.
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) event.preventDefault();
  }
  function onKeyDown(event) {
    if (event.currentTarget === editor && handleImageKeys(event)) return;
    if (event.metaKey && !event.altKey && !event.ctrlKey) {
      const key = event.key.toLowerCase();
      const command = { b: 'bold', i: 'italic', u: 'underline' }[key];
      if (command && !event.shiftKey) { event.preventDefault(); document.execCommand(command); done(); return; }
      if (key === 'k' && !event.shiftKey) { event.preventDefault(); reportState(); post('link'); return; }
    }
    if (event.key === 'Tab' && !event.metaKey && !event.altKey && !event.ctrlKey) {
      event.preventDefault();
      if (document.queryCommandState('insertUnorderedList') || document.queryCommandState('insertOrderedList')) {
        document.execCommand(event.shiftKey ? 'outdent' : 'indent');
      } else if (!event.shiftKey) {
        document.execCommand('insertText', false, '    ');
      }
      done();
    }
  }
  [editor, quote].forEach((region) => {
    region.addEventListener('paste', onPaste);
    region.addEventListener('drop', onDrop);
    region.addEventListener('keydown', onKeyDown);
    region.addEventListener('input', () => { if (region === editor) normalizeImages(); done(); });
  });
  document.addEventListener('selectionchange', reportState);
  // Klik w obraz — zaznaczenie (pasek: rozmiar, usunięcie); klik obok obrazu — kursor w wierszu pod nim.
  editor.addEventListener('mousedown', (event) => {
    const block = event.target && event.target.closest ? event.target.closest('.mail-image') : null;
    if (!block || !editor.contains(block)) { unpick(); return; }
    event.preventDefault();
    if (event.target.nodeName === 'IMG') { pick(block); return; }
    pick(null);
    normalizeImages();
    caretIn(block.nextSibling, false);
  });
  // Klik poza edytowalnymi częściami (stopka, margines): kursor na końcu treści albo — poniżej początku cytatu — na końcu cytatu.
  page.addEventListener('mousedown', (event) => {
    if (inEditor(event.target)) return;
    event.preventDefault();
    unpick();
    focusEnd(hasQuote && event.clientY >= quote.getBoundingClientRect().top ? quote : editor);
  });
  signature.addEventListener('click', (event) => event.preventDefault());

  function safeSignature(html) {
    const parsed = new DOMParser().parseFromString(html || '', 'text/html');
    parsed.querySelectorAll('script, iframe, object, embed, form, input, button, meta, link, base, style').forEach((element) => element.remove());
    parsed.body.querySelectorAll('*').forEach((element) => {
      Array.from(element.attributes).forEach((attribute) => {
        const name = attribute.name.toLowerCase();
        if (name.startsWith('on') || ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(attribute.value))) element.removeAttribute(attribute.name);
      });
    });
    return parsed.body.innerHTML;
  }

  window.__mail = {
    setContent(html) {
      editor.innerHTML = html && html.trim() ? html : '<div><br></div>';
      savedRange = null;
      pickedBlock = null;
      normalizeImages();
      notifyNow();
    },
    setSignature(html) {
      signature.innerHTML = safeSignature(html);
      signature.hidden = !signature.innerHTML.trim();
    },
    setQuote(html) {
      quote.innerHTML = safeSignature(html);
      hasQuote = true;
      quote.hidden = false;
      notifyNow();
    },
    exec(command) {
      restore();
      if (command === 'unlink') {
        const anchor = anchorAtSelection();
        const selection = document.getSelection();
        if (anchor && selection.isCollapsed) { const range = document.createRange(); range.selectNodeContents(anchor); selection.removeAllRanges(); selection.addRange(range); }
      }
      document.execCommand('styleWithCSS', false, false);
      document.execCommand(command, false, null);
      if (command === 'removeFormat') document.execCommand('unlink', false, null);
      done();
    },
    size(pixels) {
      restore();
      document.execCommand('styleWithCSS', false, false);
      document.execCommand('fontSize', false, '7');
      const spans = [];
      document.querySelectorAll('#editor font[size="7"], #quote font[size="7"]').forEach((font) => {
        font.querySelectorAll('[style]').forEach((inner) => {
          inner.style.fontSize = '';
          if (!inner.getAttribute('style')) inner.removeAttribute('style');
        });
        const span = document.createElement('span');
        if (pixels !== 14) span.style.fontSize = pixels + 'px';
        while (font.firstChild) span.appendChild(font.firstChild);
        font.replaceWith(span);
        spans.push(span);
      });
      if (spans.length) {
        const range = document.createRange();
        range.setStart(spans[0], 0);
        const last = spans[spans.length - 1];
        range.setEnd(last, last.childNodes.length);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      done();
    },
    color(hex) {
      restore();
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('foreColor', false, hex);
      document.execCommand('styleWithCSS', false, false);
      done();
    },
    link(url) {
      restore();
      const selection = document.getSelection();
      const anchor = anchorAtSelection();
      if (anchor && selection.isCollapsed) anchor.setAttribute('href', url);
      else if (selection.isCollapsed) document.execCommand('insertHTML', false, '<a href="' + escapeHtml(url) + '">' + escapeHtml(url.replace(/^mailto:/i, '')) + '</a>');
      else document.execCommand('createLink', false, url);
      done();
    },
    focusEnd,
    insertImages(items, x, y) {
      return insertImageItems((items || []).map((item) => ({ name: item.name, type: item.type, src: 'data:' + (item.type || 'application/octet-stream') + ';base64,' + item.data })), x, y);
    },
    imageSize(pixels) {
      const image = pickedBlock ? pickedBlock.querySelector('img') : null;
      if (!image) return false;
      image.setAttribute('width', String(pixels));
      image.removeAttribute('height');
      done();
      return true;
    },
    removeImage() {
      return deletePicked();
    },
  };
  post('ready');
})();
"""#
}
