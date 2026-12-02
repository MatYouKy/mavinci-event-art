import AppKit
import PDFKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: „Skanuj dokument” — skan zapisany w wybranym miejscu (przycisk skanu na pasku okna, Mavinci → „Skanuj dokument…”)
//
// Osobne okno macOS (`FormWindows.swift`, rodzaj `.scan`). Z lewej skan z podglądem: skaner podłączony do Maca albo w sieci
// (`DocumentScannerSheet` — kilka stron w jeden PDF), iPhone lub iPad w pobliżu (Continuity Camera: zdjęcie albo skan
// dokumentów — `ContinuityCameraImport.swift`) albo schowek. „Dodaj strony” dokłada kolejne strony z każdego z tych źródeł do
// tego samego pliku (jeden PDF — `ScanPages.swift`); strony można przestawić i usunąć na liście stron. Z prawej miejsce zapisu:
// - **Dokument spoza KSeF** — skan otwiera się w oknie „Dodaj dokument spoza KSeF” (odczyt AI, duplikaty, formularz),
// - **Dysk CRM** — folder, do którego można dodawać pliki (te same reguły co Dysk: Koszty miesiąca → dokument spoza KSeF
//   z odczytem AI, Dokumenty spółki, umowa stała, sprzęt w Magazynie, dokumenty pracownika), ze skrótami „Koszty — bieżący
//   miesiąc” i „Moje dokumenty”; wysyłka jak w Dysku (`prepareUpload` → podpisany adres → `completeUpload`),
// - **Pliki eventu** — wybrany event (`tabAction files prepareUpload / registerUploads`, jak zakładka Pliki),
// - **Na tym Macu** — okno zapisu (domyślnie Pobrane).
// Uprawnienia sprawdza serwer CRM (token pracownika); lista miejsc pokazuje tylko dostępne działy.

/// Otwarcie okna skanowania; `scanner` — od razu okno skanera.
struct ScanRequest: Identifiable {
    let id = UUID()
    var scanner = true
}

enum ScanDestination: String, CaseIterable, Identifiable {
    case external, drive, event, mac
    var id: String { rawValue }
    var title: String {
        switch self {
        case .external: return "Dokument spoza KSeF (Finanse)"
        case .drive: return "Dysk CRM"
        case .event: return "Pliki eventu"
        case .mac: return "Na tym Macu"
        }
    }
    var detail: String {
        switch self {
        case .external: return "Skan otworzy się w oknie „Dodaj dokument spoza KSeF”: AI odczyta dane, CRM sprawdzi duplikaty, a Ty sprawdzisz formularz przed zapisem."
        case .drive: return "Koszty miesiąca (dokument spoza KSeF z odczytem AI), Dokumenty spółki, umowa stała, sprzęt w Magazynie albo dokumenty pracownika."
        case .event: return "Plik trafi do zakładki Pliki wybranego eventu (i do jego folderu w Finderze)."
        case .mac: return "Okno zapisu pozwoli wybrać folder na tym Macu — domyślnie Pobrane."
        }
    }
    var symbol: String {
        switch self {
        case .external: return "doc.badge.plus"
        case .drive: return "externaldrive.badge.icloud"
        case .event: return "calendar"
        case .mac: return "laptopcomputer"
        }
    }
    var action: String {
        switch self {
        case .external: return "Dalej — dokument spoza KSeF"
        case .drive: return "Zapisz na Dysku"
        case .event: return "Dodaj do plików eventu"
        case .mac: return "Zapisz na Macu…"
        }
    }
}

/// Zeskanowany plik: PDF (skaner, skan dokumentów z iPhone'a) albo zdjęcie (JPEG / PNG).
struct ScanFile {
    var data: Data
    /// `pdf`, `jpg` albo `png`.
    var ext: String
    var pages: Int
    var mime: String { ext == "pdf" ? "application/pdf" : ext == "png" ? "image/png" : "image/jpeg" }
    var type: UTType { ext == "pdf" ? .pdf : ext == "png" ? .png : .jpeg }
    /// Ten sam skan w oknie „Dodaj dokument spoza KSeF”.
    var local: ExtLocalFile {
        ExtLocalFile(content: ext == "pdf" ? .pdf(data) : .images([data]), name: "Skan (\(DocumentScanner.pagesLabel(pages)))", pages: pages)
    }
}

/// Skrót do folderu Dysku (Koszty bieżącego miesiąca, Moje dokumenty).
struct ScanShortcut: Identifiable, Hashable {
    let id: String
    let title: String
    let symbol: String
}

enum ScanText {
    static let sections: [DriveSection] = [.finance, .warehouse, .employees]
    static let destinationKey = "scan.destination"
    static func defaultName() -> String { "Skan " + MeetingDates.format(Date(), "yyyy-MM-dd HH.mm") }
    /// Nazwa pliku bez znaków niedozwolonych w Finderze i na Dysku.
    static func fileName(_ name: String, ext: String) -> String {
        let cleaned = name.components(separatedBy: CharacterSet(charactersIn: "/\\:*?\"<>|\n\r\t")).joined(separator: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let base = cleaned.lowercased().hasSuffix("." + ext) ? String(cleaned.dropLast(ext.count + 1)) : cleaned
        return (base.isEmpty ? defaultName() : String(base.prefix(150))) + "." + ext
    }
}

private struct ScanEventSlots: Decodable {
    struct Slot: Decodable { var name: String; var path: String; var url: String }
    var slots: [Slot]
}

private struct ScanEventReply: Decodable {
    var added: Int
    var failed: [String]
}

// MARK: Model

@MainActor final class ScanModel: ObservableObject {
    weak var workspace: Workspace?
    @Published private(set) var file: ScanFile?
    @Published private(set) var pdf: PDFDocument?
    @Published private(set) var image: NSImage?
    /// Miniatury stron PDF (lista stron z przestawianiem i usuwaniem przy dokumencie wielostronicowym).
    @Published private(set) var thumbnails: [NSImage] = []
    @Published var name = ScanText.defaultName()
    @Published var destination: ScanDestination = .drive {
        didSet { UserDefaults.standard.set(destination.rawValue, forKey: ScanText.destinationKey) }
    }
    /// Otwarty folder Dysku (`nil` — lista działów).
    @Published var driveNode: String?
    @Published var eventQuery = ""
    @Published var eventID: String?
    @Published private(set) var working: String?
    @Published var problem: String?

    private var api: NativeAPI? { workspace?.nativeAPI() }
    var fileName: String { ScanText.fileName(name, ext: file?.ext ?? "pdf") }

    func failureText(_ error: Error, _ fallback: String) -> String {
        if let failure = error as? NativeFailure { return failure.message }
        if error is URLError { return "Brak połączenia z serwerem CRM. Spróbuj ponownie." }
        if let error = error as? AppError { return error.localizedDescription }
        return fallback
    }

    // MARK: Skan
    // `append` — „Dodaj strony”: nowe strony trafiają na koniec bieżącego pliku (jeden PDF) zamiast go zastąpić.

    func scanned(_ data: Data, pages: Int, append: Bool = false) {
        set(ScanFile(data: data, ext: "pdf", pages: pages), append: append)
    }

    func continuity(_ item: ContinuityImport, append: Bool = false) {
        switch item {
        case .pdf(let data):
            set(ScanFile(data: data, ext: "pdf", pages: PDFDocument(data: data)?.pageCount ?? 1), append: append)
        case .image(let data):
            photo(data, append: append)
        }
    }

    /// Schowek: PDF, zdjęcie albo plik PDF / zdjęcie skopiowany w Finderze.
    func paste(append: Bool = false) {
        let board = NSPasteboard.general
        if let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], let url = urls.first {
            guard urls.count == 1, let data = try? Data(contentsOf: url) else {
                problem = "Wklej jeden plik PDF albo jedno zdjęcie."
                return
            }
            if ExtFiles.isPDF(data) {
                set(ScanFile(data: data, ext: "pdf", pages: PDFDocument(data: data)?.pageCount ?? 1), append: append)
            } else {
                photo(data, append: append)
            }
            return
        }
        if let data = board.data(forType: .pdf), ExtFiles.isPDF(data) {
            set(ScanFile(data: data, ext: "pdf", pages: PDFDocument(data: data)?.pageCount ?? 1), append: append)
            return
        }
        for type in [NSPasteboard.PasteboardType("public.jpeg"), .png] {
            if let data = board.data(forType: type), !data.isEmpty { photo(data, append: append); return }
        }
        if let picture = NSImage(pasteboard: board), let data = ExtFiles.jpeg(from: picture) {
            photo(data, append: append)
            return
        }
        problem = "W schowku nie ma pliku PDF ani zdjęcia. Skopiuj skan albo zdjęcie (także na iPhonie — wspólny schowek)."
    }

    /// Zdjęcie: JPEG i PNG bez zmian, inne formaty (HEIC, TIFF) — JPEG.
    private func photo(_ data: Data, append: Bool) {
        if ExtFiles.isJPEG(data) { set(ScanFile(data: data, ext: "jpg", pages: 1), append: append); return }
        if ExtFiles.isPNG(data) { set(ScanFile(data: data, ext: "png", pages: 1), append: append); return }
        guard let jpeg = ExtFiles.jpeg(data, maxPixel: nil) else {
            problem = "Nie udało się odczytać zdjęcia — zapisz je jako JPG albo PNG."
            return
        }
        set(ScanFile(data: jpeg, ext: "jpg", pages: 1), append: append)
    }

    /// Nowy plik albo — przy „Dodaj strony” — bieżący plik z dołączonymi stronami (jeden PDF).
    private func set(_ next: ScanFile, append: Bool = false) {
        guard append, let current = file else {
            apply(next)
            return
        }
        do {
            let merged = try ScanPages.merge([current.data, next.data])
            let count = PDFDocument(data: merged)?.pageCount ?? current.pages + next.pages
            apply(ScanFile(data: merged, ext: "pdf", pages: count))
        } catch {
            problem = error.localizedDescription
        }
    }

    private func apply(_ next: ScanFile) {
        file = next
        let document = next.ext == "pdf" ? PDFDocument(data: next.data) : nil
        pdf = document
        image = next.ext == "pdf" ? nil : NSImage(data: next.data)
        thumbnails = document.map { ($0.pageCount > 1) ? ScanPages.thumbnails($0) : [] } ?? []
        problem = nil
    }

    // MARK: Strony

    /// Zmiana stron bieżącego PDF (przestawienie, usunięcie); bez stron — skan znika.
    private func editPages(_ change: (PDFDocument) -> Void) {
        guard let file, file.ext == "pdf", let document = PDFDocument(data: file.data) else { return }
        change(document)
        if document.pageCount == 0 {
            clear()
            return
        }
        guard let data = document.dataRepresentation() else {
            problem = "Nie udało się zmienić stron skanu."
            return
        }
        apply(ScanFile(data: data, ext: "pdf", pages: document.pageCount))
    }

    func movePage(_ index: Int, by offset: Int) {
        editPages { document in
            let target = index + offset
            guard index >= 0, index < document.pageCount, target >= 0, target < document.pageCount else { return }
            document.exchangePage(at: index, withPageAt: target)
        }
    }

    func removePage(_ index: Int) {
        editPages { document in
            guard index >= 0, index < document.pageCount else { return }
            document.removePage(at: index)
        }
    }

    func clear() {
        file = nil
        pdf = nil
        image = nil
        thumbnails = []
    }

    // MARK: Zapis
    /// Na tym Macu — okno zapisu (domyślnie Pobrane); `true` — zapisano.
    func saveOnMac() -> Bool {
        guard let file else { return false }
        let panel = NSSavePanel()
        panel.title = "Zapisz skan"
        panel.allowedContentTypes = [file.type]
        panel.canCreateDirectories = true
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.nameFieldStringValue = fileName
        guard panel.runModal() == .OK, let url = panel.url else { return false }
        do {
            try file.data.write(to: url, options: .atomic)
            workspace?.succeed("Zapisano skan (\(DocumentScanner.pagesLabel(file.pages))) — \(url.lastPathComponent).")
            return true
        } catch {
            problem = "Nie udało się zapisać pliku: \(error.localizedDescription)"
            return false
        }
    }

    /// Plik do podpisanego adresu magazynu (jak wysyłka w Dysku i w zakładce Pliki eventu).
    private func put(_ file: ScanFile, to address: String) async throws {
        guard let target = URL(string: address) else { throw AppError.invalidResponse }
        var request = URLRequest(url: target)
        request.httpMethod = "PUT"
        request.setValue(file.mime, forHTTPHeaderField: "Content-Type")
        request.setValue("max-age=3600", forHTTPHeaderField: "cache-control")
        request.setValue("false", forHTTPHeaderField: "x-upsert")
        let (_, response) = try await URLSession.shared.upload(for: request, from: file.data)
        guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? false else { throw AppError.server }
    }

    /// Dysk CRM — folder `node` (Koszty, Dokumenty spółki, umowa, sprzęt, dokumenty pracownika); `true` — zapisano.
    func uploadToDrive(node: String, folder: String, drive: DriveStore) async -> Bool {
        guard let file, let workspace, let api, working == nil else { return false }
        guard workspace.canWrite else { problem = "Zapis wymaga połączenia z serwerem CRM."; return false }
        let name = fileName
        let size = JSONValue.number(Double(file.data.count))
        problem = nil
        working = "Zapisywanie skanu na Dysku…"
        defer { working = nil }
        do {
            let prepared = try JSONDecoder().decode(DriveUpload.self, from: try await api.post("/drive", [
                "op": .string("prepareUpload"), "parentId": .string(node), "name": .string(name), "size": size, "mime": .string(file.mime),
            ]))
            let reply: Data
            do {
                try await put(file, to: prepared.signedUrl)
                reply = try await api.post("/drive", [
                    "op": .string("completeUpload"), "parentId": .string(node), "bucket": .string(prepared.bucket), "path": .string(prepared.path),
                    "name": .string(name), "size": size, "mime": .string(file.mime),
                ], timeout: 150)
            } catch {
                _ = try? await api.post("/drive", [
                    "op": .string("cancelUpload"), "parentId": .string(node), "bucket": .string(prepared.bucket), "path": .string(prepared.path),
                ])
                throw error
            }
            let notice = (try? JSONDecoder().decode(DriveUploadNotice.self, from: reply))?.notice
            FinderDomain.driveChanged()
            Task { await drive.loadListing(node, quiet: true, expandPath: false) }
            workspace.succeed((["Zapisano skan w folderze „\(folder)”"] + [notice].compactMap { $0 }).joined(separator: ". "))
            return true
        } catch {
            problem = failureText(error, "Nie udało się zapisać skanu na Dysku.")
            return false
        }
    }

    /// Pliki eventu (główny folder zakładki Pliki); `true` — zapisano.
    func uploadToEvent(_ event: DriveEvent) async -> Bool {
        guard let file, let workspace, let api, working == nil else { return false }
        guard workspace.canWrite else { problem = "Zapis wymaga połączenia z serwerem CRM."; return false }
        let name = fileName
        problem = nil
        working = "Zapisywanie skanu w plikach eventu…"
        defer { working = nil }
        do {
            let prepare: [String: JSONValue] = [
                "op": .string("tabAction"), "eventId": .string(event.id), "tab": .string("files"), "action": .string("prepareUpload"),
                "names": .array([.string(name)]),
            ]
            let slots = try JSONDecoder().decode(ScanEventSlots.self, from: try await api.post("/events/card", prepare)).slots
            guard let slot = slots.first else { throw AppError.invalidResponse }
            try await put(file, to: slot.url)
            let register: [String: JSONValue] = [
                "op": .string("tabAction"), "eventId": .string(event.id), "tab": .string("files"), "action": .string("registerUploads"),
                "folderId": .null,
                "files": .array([.object([
                    "path": .string(slot.path), "name": .string(name), "size": .number(Double(file.data.count)), "mime": .string(file.mime),
                ])]),
            ]
            let result = try JSONDecoder().decode(ScanEventReply.self, from: try await api.post("/events/card", register))
            guard result.added > 0 else {
                throw NativeFailure(status: 400, message: result.failed.first ?? "Nie udało się zapisać pliku w evencie.", fieldErrors: [:])
            }
            FinderDomain.signal()
            workspace.succeed("Zapisano skan w plikach eventu „\(event.name)”.")
            return true
        } catch {
            problem = failureText(error, "Nie udało się zapisać skanu w plikach eventu.")
            return false
        }
    }
}

// MARK: Okno

@MainActor struct ScanWindow: View {
    let request: ScanRequest
    @ObservedObject var drive: DriveStore
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @StateObject private var model = ScanModel()
    @State private var scanning = false
    /// Skaner otwarty z „Dodaj strony” — zeskanowane strony trafią na koniec bieżącego pliku.
    @State private var scanningAppends = false
    @State private var prepared = false
    @State private var external: ExternalDocumentRequest?

    init(request: ScanRequest, drive: DriveStore) {
        self.request = request
        _drive = ObservedObject(wrappedValue: drive)
    }

    /// Dokument spoza KSeF — osoba z „Zarządzaniem finansami” w działalności.
    private var canExternal: Bool { state.finance.companies.contains(where: \.canManage) }
    /// Działy Dysku, do których można dodawać pliki (przed wczytaniem działów — wszystkie).
    private var driveSections: [DriveSectionInfo] {
        (drive.root?.available ?? []).filter { info in info.section.map { ScanText.sections.contains($0) } ?? false }
    }
    private var canDrive: Bool { drive.root == nil || !driveSections.isEmpty }
    private var canEvent: Bool { state.employee?.canView(.events) == true }
    private var destinations: [ScanDestination] {
        ScanDestination.allCases.filter { destination in
            switch destination {
            case .external: return canExternal
            case .drive: return canDrive
            case .event: return canEvent
            case .mac: return true
            }
        }
    }
    private var listing: DriveListing? { model.driveNode.flatMap { drive.listings[$0] } }
    private var selectedEvent: DriveEvent? { model.eventID.flatMap { id in drive.events?.first { $0.id == id } } }

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Skanuj dokument").font(.title2.bold())
                Text("Zeskanuj dokument skanerem albo iPhone'em i zapisz go w CRM — jako dokument spoza KSeF, na Dysku, w plikach eventu — albo na tym Macu.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding([.horizontal, .top], 20).padding(.bottom, 10)
            Divider()
            HStack(spacing: 0) {
                previewPane.frame(minWidth: 380, idealWidth: 540, maxWidth: .infinity, maxHeight: .infinity)
                Divider()
                destinationPane.frame(minWidth: 420, idealWidth: 480, maxWidth: 560, maxHeight: .infinity)
            }
            Divider()
            footer
        }
        .frame(minWidth: 880, idealWidth: 1080, maxWidth: .infinity, minHeight: 620, idealHeight: 760, maxHeight: .infinity)
        .background(theme.page)
        .navigationTitle("Skanuj dokument")
        .overlay { if let working = model.working { PendingOverlay(text: working) } }
        .task {
            guard !prepared else { return }
            prepared = true
            model.workspace = state
            let saved = ScanDestination(rawValue: UserDefaults.standard.string(forKey: ScanText.destinationKey) ?? "")
            model.destination = saved.flatMap { destinations.contains($0) ? $0 : nil } ?? destinations.first ?? .mac
            if request.scanner { scanningAppends = false; scanning = true }
            if drive.root == nil { await drive.loadRoot(quiet: true) }
            if driveSections.contains(where: { $0.section == .finance }) {
                await drive.loadListing(DriveSection.finance.rawValue, quiet: drive.listings[DriveSection.finance.rawValue] != nil, expandPath: false)
            }
        }
        .task(id: model.destination) {
            if model.destination == .event && drive.events == nil { await drive.loadEvents(quiet: true) }
        }
        .sheet(isPresented: $scanning) {
            DocumentScannerSheet(title: "Skanuj dokument",
                                 intro: "Połóż dokument na szybie albo w podajniku. Kilka stron połączy się w jeden PDF — potem wybierzesz, gdzie go zapisać.",
                                 finishLabel: scanningAppends ? "Zakończ — dodaj strony" : "Zakończ — połącz w PDF") { data, pages in
                model.scanned(data, pages: pages, append: scanningAppends)
            }
        }
        .formWindow(item: $external, kind: .externalDocument) { request in
            ExternalDocumentWindow(request: request, store: state.finance.bank)
        }
    }

    // MARK: Skan
    private var previewPane: some View {
        VStack(spacing: 0) {
            if let file = model.file {
                HStack(spacing: 8) {
                    Image(systemName: file.ext == "pdf" ? "doc.richtext" : "photo").foregroundStyle(theme.accent)
                    Text("\(file.ext == "pdf" ? "PDF" : "Zdjęcie") · \(DocumentScanner.pagesLabel(file.pages)) · \(DocumentScanner.size(file.data.count))")
                        .font(.callout)
                    Spacer(minLength: 8)
                    Button(role: .destructive) { model.clear() } label: { Label("Usuń skan", systemImage: "trash") }
                        .disabled(model.working != nil)
                }
                .controlSize(.small)
                .padding(.horizontal, 14).padding(.vertical, 8)
                Divider()
            }
            Group {
                if let pdf = model.pdf {
                    ChatPDFView(document: pdf)
                } else if let image = model.image {
                    ScrollView {
                        Image(nsImage: image).resizable().scaledToFit().frame(maxWidth: .infinity)
                            .shadow(color: .black.opacity(0.25), radius: 6, y: 2).padding(16)
                    }
                } else {
                    emptyScan
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if model.thumbnails.count > 1 {
                Divider()
                pageStrip
            }
            if model.file != nil {
                Divider()
                HStack(spacing: 8) {
                    Label("Dodaj strony:", systemImage: "plus.rectangle.on.rectangle").font(.caption).foregroundStyle(.secondary)
                    sources(append: true)
                    Spacer(minLength: 0)
                }
                .controlSize(.small)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .help("Kolejne strony trafią na koniec tego pliku — zapiszesz jeden PDF. Inny dokument: „Usuń skan” i skanuj od nowa.")
            }
        }
    }

    /// Strony pliku: kolejność (strzałki) i usuwanie — zapis zawsze jako jeden PDF w tej kolejności.
    private var pageStrip: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            HStack(spacing: 10) {
                ForEach(Array(model.thumbnails.enumerated()), id: \.offset) { index, thumbnail in
                    VStack(spacing: 4) {
                        Image(nsImage: thumbnail).resizable().scaledToFit()
                            .frame(width: 70, height: 90)
                            .background(Color.white.opacity(0.92), in: RoundedRectangle(cornerRadius: 3))
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(theme.accent.opacity(0.25)))
                        Text("Strona \(index + 1)").font(.caption2)
                        HStack(spacing: 4) {
                            Button { model.movePage(index, by: -1) } label: { Image(systemName: "arrow.left") }
                                .help("Wcześniej").disabled(index == 0)
                            Button { model.movePage(index, by: 1) } label: { Image(systemName: "arrow.right") }
                                .help("Później").disabled(index == model.thumbnails.count - 1)
                            Button(role: .destructive) { model.removePage(index) } label: { Image(systemName: "trash") }
                                .help("Usuń stronę")
                        }
                        .buttonStyle(.borderless)
                        .font(.caption)
                    }
                    .padding(6)
                    .background(theme.card, in: RoundedRectangle(cornerRadius: 6))
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
        }
        .frame(height: 150)
        .disabled(model.working != nil)
    }

    private var emptyScan: some View {
        VStack(spacing: 14) {
            Image(systemName: "doc.viewfinder").font(.system(size: 46, weight: .light)).foregroundStyle(theme.accent)
            Text("Skan dokumentu").font(.title3).textCase(.uppercase)
            Text("Skaner podłączony do Maca albo w sieci (kilka stron w jeden PDF), iPhone lub iPad w pobliżu — „Zrób zdjęcie” albo „Skanuj dokumenty” — albo skan ze schowka. Kolejne strony dodasz potem przyciskami „Dodaj strony” — zapiszą się w jednym pliku.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary).frame(maxWidth: 420).fixedSize(horizontal: false, vertical: true)
            sources(append: false)
        }
        .padding(30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.secondary.opacity(0.35), style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
                .padding(16)
        }
    }

    /// Źródła skanu; `append` — strony dokładane do bieżącego pliku („Dodaj strony”).
    private func sources(append: Bool) -> some View {
        HStack(spacing: 8) {
            Button { scanningAppends = append; scanning = true } label: { Label("Skaner…", systemImage: "scanner") }
                .help(append ? "Kolejne strony ze skanera — na koniec tego pliku" : "Skaner podłączony do Maca albo w sieci — kilka stron w jeden PDF")
            ContinuityCameraButton { item in model.continuity(item, append: append) }
                .fixedSize()
            Button { model.paste(append: append) } label: { Label("Wklej", systemImage: "doc.on.clipboard") }
                .help(append ? "Strona ze schowka — na koniec tego pliku" : "PDF albo zdjęcie ze schowka — także skopiowane na iPhonie (wspólny schowek)")
        }
        .disabled(model.working != nil)
    }

    // MARK: Miejsce zapisu
    private var destinationPane: some View {
        Form {
            Section("Gdzie zapisać") {
                Picker("Miejsce zapisu", selection: $model.destination) {
                    ForEach(destinations) { destination in Text(destination.title).tag(destination) }
                }
                .pickerStyle(.radioGroup)
                .labelsHidden()
                Text(model.destination.detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if model.destination != .external {
                Section("Nazwa pliku") {
                    HStack(spacing: 6) {
                        TextField("Nazwa pliku", text: $model.name).labelsHidden()
                        Text("." + (model.file?.ext ?? "pdf")).foregroundStyle(.secondary)
                    }
                }
            }
            switch model.destination {
            case .drive: driveBrowser
            case .event: eventPicker
            case .external, .mac: EmptyView()
            }
        }
        .formStyle(.grouped)
    }

    /// Skróty: Koszty bieżącego miesiąca w każdej firmie (Finanse) i własne dokumenty (Pracownicy).
    private var shortcuts: [ScanShortcut] {
        var list: [ScanShortcut] = []
        let month = String(FinanceText.dayString(Date()).prefix(7))
        if let finance = drive.listings[DriveSection.finance.rawValue] {
            for company in finance.folders where company.kind == "company" {
                list.append(ScanShortcut(id: "\(company.id):books:\(month):costs",
                                         title: "Koszty — \(FinFormat.monthLabel(month)) · \(company.name)", symbol: "building.columns"))
            }
        }
        if let me = state.employee?.id, driveSections.contains(where: { $0.section == .employees }) {
            list.append(ScanShortcut(id: DriveStore.documentsNode(me), title: "Moje dokumenty (Pracownicy)", symbol: "person.text.rectangle"))
        }
        return list
    }

    private func open(_ node: String?) {
        model.driveNode = node
        guard let node else { return }
        Task { await drive.loadListing(node, quiet: drive.listings[node] != nil, expandPath: false) }
    }

    @ViewBuilder private var driveBrowser: some View {
        if !shortcuts.isEmpty {
            Section("Skróty") {
                ForEach(shortcuts) { shortcut in
                    Button { open(shortcut.id) } label: {
                        HStack {
                            Label(shortcut.title, systemImage: shortcut.symbol)
                            Spacer()
                            if model.driveNode == shortcut.id { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.accent) }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        Section {
            breadcrumbs
            if model.driveNode == nil {
                if driveSections.isEmpty {
                    if drive.root == nil {
                        HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Wczytywanie Dysku…").foregroundStyle(.secondary) }
                    } else {
                        Text("Nie masz działów Dysku, do których można dodawać pliki.").foregroundStyle(.secondary)
                    }
                }
                ForEach(driveSections) { info in
                    folderRow(info.label, symbol: info.section?.symbol ?? "folder", detail: info.description) { open(info.key) }
                }
            } else if let listing {
                if listing.folders.isEmpty {
                    Text(listing.canUpload ? "Brak podfolderów — skan trafi do tego folderu." : "Ten folder nie ma podfolderów.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                ForEach(listing.folders) { folder in
                    folderRow(folder.name, symbol: folder.symbol, detail: nil) { open(folder.id) }
                }
            } else if let node = model.driveNode, let error = drive.listErrors[node] {
                Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(CrmTheme.rgb(0xfcd34d))
                Button("Spróbuj ponownie") { open(node) }
            } else {
                HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Wczytywanie folderu…").foregroundStyle(.secondary) }
            }
        } header: {
            Text("Folder na Dysku")
        } footer: {
            driveStatus
        }
    }

    private var breadcrumbs: some View {
        HStack(spacing: 4) {
            Button("Dysk") { open(nil) }.buttonStyle(.plain).foregroundStyle(theme.accent)
            ForEach(listing?.path ?? []) { crumb in
                Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.secondary)
                Button(crumb.name) { open(crumb.id) }.buttonStyle(.plain).foregroundStyle(theme.accent).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .font(.callout)
    }

    private func folderRow(_ title: String, symbol: String, detail: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: symbol).foregroundStyle(theme.accent).frame(width: 20)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).lineLimit(1)
                    if let detail, !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var driveStatus: some View {
        if let listing, listing.canUpload {
            Label(DriveText.uploadHint(listing.node.id, name: listing.node.name), systemImage: "checkmark.circle")
                .foregroundStyle(theme.accent).fixedSize(horizontal: false, vertical: true)
        } else if model.driveNode != nil && listing != nil {
            Text("Do tego folderu nie można dodawać plików. Wybierz Koszty miesiąca, kategorię Dokumentów spółki, umowę stałą, sprzęt w Magazynie albo dokumenty pracownika.")
                .fixedSize(horizontal: false, vertical: true)
        } else {
            Text("Wybierz folder, do którego trafi skan.")
        }
    }

    private var matchingEvents: [DriveEvent] {
        let query = model.eventQuery.trimmingCharacters(in: .whitespaces).lowercased()
        let today = FinanceText.dayString(Date())
        let list = (drive.events ?? []).filter { query.isEmpty || $0.name.lowercased().contains(query) }
        // Najpierw dziś i nadchodzące (od najbliższego), potem minione (od najnowszego), na końcu bez daty.
        let upcoming = list.filter { ($0.date ?? "").prefix(10) >= today.prefix(10) }.sorted { ($0.date ?? "") < ($1.date ?? "") }
        let past = list.filter { event in event.date.map { !$0.isEmpty && $0.prefix(10) < today.prefix(10) } ?? false }
            .sorted { ($0.date ?? "") > ($1.date ?? "") }
        let undated = list.filter { ($0.date ?? "").isEmpty }
        return Array((upcoming + past + undated).prefix(40))
    }

    @ViewBuilder private var eventPicker: some View {
        Section {
            TextField("Szukaj eventu", text: $model.eventQuery, prompt: Text("Nazwa eventu…"))
            if drive.events != nil {
                let events = matchingEvents
                if events.isEmpty { Text("Nie znaleziono eventu.").foregroundStyle(.secondary) }
                ForEach(events) { event in
                    Button { model.eventID = event.id } label: {
                        HStack(spacing: 8) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(event.name).lineLimit(1)
                                Text(FinFormat.day(event.date)).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 8)
                            if model.eventID == event.id { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.accent) }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            } else if let error = drive.eventsError {
                Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(CrmTheme.rgb(0xfcd34d))
                Button("Spróbuj ponownie") { Task { await drive.loadEvents() } }
            } else {
                HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Wczytywanie eventów…").foregroundStyle(.secondary) }
            }
        } header: {
            Text("Event")
        } footer: {
            if let event = selectedEvent { Text("Skan trafi do plików eventu „\(event.name)”.") }
        }
    }

    // MARK: Zapis
    private var canSave: Bool {
        guard model.file != nil, model.working == nil else { return false }
        switch model.destination {
        case .drive: return listing?.canUpload == true
        case .event: return selectedEvent != nil
        case .external, .mac: return true
        }
    }

    private var footer: some View {
        HStack(spacing: 10) {
            if let problem = model.problem {
                Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red).font(.callout)
                    .lineLimit(3).textSelection(.enabled)
            } else if model.file == nil {
                Label("Najpierw zeskanuj dokument — skanerem, iPhone'em albo wklej skan ze schowka.", systemImage: "info.circle")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
            Button(model.destination.action) { Task { await save() } }
                .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(!canSave)
        }
        .padding(16)
    }

    private func save() async {
        guard canSave, let file = model.file else { return }
        switch model.destination {
        case .external:
            external = ExternalDocumentRequest(initial: file.local)
            // Okno dokumentu otwiera się po zmianie `external` — to okno zamykamy chwilę później.
            try? await Task.sleep(for: .milliseconds(300))
            dismiss()
        case .mac:
            if model.saveOnMac() { dismiss() }
        case .drive:
            guard let listing else { return }
            if await model.uploadToDrive(node: listing.node.id, folder: listing.node.name, drive: drive) { dismiss() }
        case .event:
            guard let event = selectedEvent else { return }
            if await model.uploadToEvent(event) { dismiss() }
        }
    }
}
