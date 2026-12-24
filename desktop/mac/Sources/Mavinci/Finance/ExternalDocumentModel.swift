import AppKit
import ImageIO
import PDFKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: „Dodaj dokument spoza KSeF” — dane i czynności okna (`ExternalDocumentWindow.swift`)
//
// Natywny odpowiednik formularza CRM (`InvoiceFormModal`): plik dokumentu z Findera (przeciągnięty albo wybrany), ze skanera
// (`Scanner/DocumentScanner.swift` — kilka stron w jeden PDF), z iPhone'a lub iPada (Continuity Camera — zdjęcie albo skan
// dokumentów, `Scanner/ContinuityCameraImport.swift`) albo ze schowka. Serwer (`/bridge/native/v1/finance/external`,
// `src/lib/native/financeExternal.ts`) zapisuje plik, odczytuje go AI tą samą funkcją co „Odczytaj AI” w CRM i od razu
// sprawdza duplikaty (`src/lib/invoices/externalDuplicates.ts`): ta sama faktura w KSeF, ten sam numer i wystawca, ta sama kwota
// w bliskiej dacie. Pola i reguły zapisu jak w CRM; AI nie potwierdza płatności — po odczycie trzeba zaznaczyć, że status
// i data zapłaty są sprawdzone. Duplikat pewny (KSeF albo ten sam numer i wystawca) wymaga „Zapisz mimo to”.

/// Otwarcie okna z działalnością wybraną w Finansach; `initial` — skan z okna „Skanuj dokument” (od razu wysłany i odczytany);
/// `onSaved` — zapisany dokument wraca do miejsca, z którego otwarto okno (np. „Dodaj fakturę kosztową” w podsumowaniu eventu).
struct ExternalDocumentRequest: Identifiable {
    let id = UUID()
    var companyID: String?
    var initial: ExtLocalFile?
    var onSaved: (@MainActor (ExtSavedDocument) -> Void)?
    /// Edycja istniejącego dokumentu (u546, jak „Edytuj” w CRM).
    var editID: String?
    /// „Duplikuj” — nowy dokument z danymi wzoru, bez numeru, dat i pliku (jak „Dodaj podobny” w CRM).
    var copyFromID: String?
    var isEdit: Bool { editID != nil }
}

/// Dokument z serwera do edycji albo kopii (`GET /finance/external?op=document`).
struct ExtDocumentReply: Decodable {
    struct Document: Decodable {
        var id: String
        var document_kind: String?
        var my_company_id: String?
        var category_id: String?
        var seller_name: String?
        var seller_nip: String?
        var invoice_number: String?
        var label: String?
        var seller_account_ref: String?
        var invoice_date: String?
        var payment_method: String?
        var payment_status: String?
        var payment_date: String?
        var paid_amount: Double?
        var amount_net: Double?
        var amount_gross: Double?
        var currency: String?
        var bank_debit_amount_pln: Double?
        var notes: String?
        var contract_term: String?
        var contract_start_date: String?
        var contract_end_date: String?
    }
    var document: Document
    var fileName: String?
    var bankLinks: Int
}

/// Zapisany dokument (dane z formularza) — dla `ExternalDocumentRequest.onSaved`.
struct ExtSavedDocument {
    var id: String
    var number: String
    var seller: String
    var nip: String?
    var label: String?
    var date: String
    var gross: Double?
    var net: Double?
}

struct ExtCompany: Decodable, Identifiable, Hashable {
    var id: String
    var name: String
    var nip: String
    var isDefault: Bool
}

struct ExtCategory: Decodable, Identifiable, Hashable {
    var id: String
    var name: String
}

/// Wystawca z wcześniejszych dokumentów i subskrypcji (jak „Zapisany sprzedawca” w CRM).
struct ExtSeller: Decodable, Identifiable, Hashable {
    var name: String
    var nip: String
    var count: Int
    var id: String { name + "|" + nip }
}

struct ExtKind: Decodable, Identifiable, Hashable {
    var value: String
    var label: String
    var id: String { value }
}

struct ExtLimits: Decodable {
    var fileBytes: Int
    var pageBytes: Int
    var pages: Int
    var aiBytes: Int
}

struct ExtSetup: Decodable {
    var companies: [ExtCompany]
    var categories: [ExtCategory]
    var sellers: [ExtSeller]
    var kinds: [ExtKind]
    var paymentMethods: [String]
    var limits: ExtLimits
}

struct ExtReadingFields: Decodable {
    var sellerName: String?
    var sellerNip: String?
    var number: String?
    var date: String?
    var label: String?
    var paymentMethod: String?
    var currency: String?
    var net: Double?
    var gross: Double?

    enum CodingKeys: String, CodingKey {
        case sellerName = "seller_name", sellerNip = "seller_nip", number = "invoice_number", date = "invoice_date", label
        case paymentMethod = "payment_method", currency, net = "amount_net", gross = "amount_gross"
    }
}

/// Odczyt AI (pola formularza, nabywca, ostrzeżenia); `buyerCompanyId` — działalność rozpoznana po NIP-ie nabywcy.
struct ExtReading: Decodable {
    var kind: String
    var fields: ExtReadingFields
    var amountVat: Double?
    var buyerName: String?
    var buyerNip: String?
    var buyerCompanyId: String?
    var warnings: [String]
}

/// Możliwy duplikat: `ksef` — ta sama faktura jest w KSeF, `exact` — ten sam numer i wystawca (albo kwota), `likely` — podobny.
struct ExtDuplicate: Decodable, Identifiable, Equatable {
    var source: String
    var documentID: String
    var level: String
    var reason: String
    var number: String
    var kindLabel: String
    var seller: String?
    var nip: String?
    var date: String?
    var gross: Double?
    var currency: String
    var companyId: String?
    var companyName: String?
    var previewable: Bool

    enum CodingKeys: String, CodingKey {
        case source, documentID = "id", level, reason, number, kindLabel, seller, nip, date, gross, currency, companyId, companyName, previewable
    }
    var id: String { source + ":" + documentID }
    /// Wymaga „Zapisz mimo to”.
    var blocking: Bool { level != "likely" }
}

struct ExtUploadFile: Decodable {
    var path: String
    var mime: String
    var size: Int
    var pages: Int
}

struct ExtUploadReply: Decodable {
    var file: ExtUploadFile
    var reading: ExtReading?
    var readingError: String?
    var duplicates: [ExtDuplicate]
}

struct ExtReadReply: Decodable {
    var reading: ExtReading?
    var readingError: String?
    var duplicates: [ExtDuplicate]
}

struct ExtDuplicatesReply: Decodable {
    var duplicates: [ExtDuplicate]
}

struct ExtSaveReply: Decodable {
    var saved: Bool
    var id: String?
    var message: String?
    var duplicates: [ExtDuplicate]
}

// MARK: Formularz

/// Pola formularza jak w CRM (daty „rrrr-MM-dd”, kwoty jako tekst „1234,56”).
struct ExtDraft: Equatable {
    var kind = "invoice"
    var companyID = ""
    var categoryID = ""
    var sellerName = ""
    var sellerNip = ""
    var number = ""
    var label = ""
    /// Numer konta u sprzedawcy z tytułu płatności (np. Google Ads 970-187-1913) — podpowiedź w uzgodnieniu wyciągów (u545).
    var accountRef = ""
    var date = ExtText.today()
    var paymentMethod = "Przelew"
    var paymentStatus = "paid"
    var paymentDate = ExtText.today()
    var paidAmount = ""
    var net = ""
    var gross = ""
    var currency = "PLN"
    var bankDebit = ""
    var notes = ""
    var contractTerm = "fixed"
    var contractStart = ExtText.today()
    var contractEnd = ""
    var contractEnding = false

    static let invoiceKinds: Set<String> = ["invoice", "receipt", "credit_note"]
    var isInvoiceDocument: Bool { Self.invoiceKinds.contains(kind) }
    var isPolicy: Bool { kind == "insurance_policy" }
    var isContract: Bool { kind == "contract" }
    var isPaid: Bool { paymentStatus == "paid" || paymentStatus == "partially_paid" }
    /// Umowa terminowa albo bezterminowa z datą zakończenia — wymaga daty końca.
    var contractNeedsEnd: Bool { contractTerm == "fixed" || contractEnding }

    var issuerLabel: String { isPolicy ? "Ubezpieczyciel" : isInvoiceDocument ? "Sprzedawca" : "Wystawca / kontrahent" }
    var nipLabel: String { isPolicy ? "NIP ubezpieczyciela" : isInvoiceDocument ? "NIP sprzedawcy" : "NIP wystawcy / kontrahenta" }
    var numberLabel: String {
        if isPolicy { return "Numer polisy" }
        if kind == "contract" { return "Numer / oznaczenie umowy" }
        if kind == "other" { return "Numer / własne oznaczenie dokumentu" }
        return "Numer dokumentu"
    }
    var dateLabel: String { isPolicy ? "Data wystawienia polisy" : "Data dokumentu" }
    var labelLabel: String { isPolicy ? "Nazwa opisowa (np. OC samochodu)" : "Nazwa opisowa dokumentu" }
    var grossLabel: String { isPolicy ? "Składka za całą polisę" : isInvoiceDocument ? "Kwota brutto" : "Całkowita kwota dokumentu" }
    var kindHint: String {
        isPolicy
            ? "Wpisz składkę należną za całą polisę, nie sumę ubezpieczenia. Przy ratach wybierz płatność częściową i wpisz tylko faktycznie zapłaconą kwotę. Przelew dopasujesz osobno po zapisaniu dokumentu."
            : "Możesz dodać również dokument inny niż faktura. Samo dodanie dokumentu nie potwierdza płatności ani nie przesądza jego kwalifikacji księgowej."
    }

    /// Odczytane pola AI (tylko dane dokumentu — nigdy status płatności); data zapłaty idzie za datą dokumentu.
    mutating func apply(_ reading: ExtReading, kinds: [ExtKind]) {
        if kinds.contains(where: { $0.value == reading.kind }) { kind = reading.kind }
        let fields = reading.fields
        if let value = fields.sellerName { sellerName = value }
        if let value = fields.sellerNip { sellerNip = value }
        if let value = fields.number { number = value }
        if let value = fields.date { date = value; paymentDate = value }
        if let value = fields.label { label = value }
        if let value = fields.paymentMethod { paymentMethod = value }
        if let value = fields.currency { currency = value }
        if let value = fields.net { net = BankFormat.plain(value) }
        if let value = fields.gross { gross = BankFormat.plain(value) }
    }

    /// Błąd formularza (jak sprawdzenia CRM przed zapisem) albo `nil`.
    var problem: String? {
        if companyID.isEmpty || sellerName.extTrimmed.isEmpty || number.extTrimmed.isEmpty || date.isEmpty {
            return "Uzupełnij działalność, wystawcę, numer lub oznaczenie oraz datę dokumentu."
        }
        if isContract {
            if contractTerm.isEmpty { return "Wybierz zakres umowy: czas określony albo nieokreślony." }
            if contractStart.isEmpty || (contractNeedsEnd && (contractEnd.isEmpty || contractEnd < contractStart)) {
                return "Podaj poprawną datę początku oraz datę zakończenia nie wcześniejszą od początku. Umowa terminowa i zakończenie bezterminowej wymagają daty końca."
            }
        }
        if isPaid && paymentDate.isEmpty { return "Podaj poprawną datę zapłaty." }
        if !net.extTrimmed.isEmpty && BankFormat.parse(net) == nil { return "Kwota netto musi być liczbą, np. 1234,56." }
        if !gross.extTrimmed.isEmpty && BankFormat.parse(gross) == nil { return "Kwota dokumentu musi być liczbą, np. 1234,56." }
        let debit = bankDebit.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "\u{00a0}", with: "")
        if !debit.isEmpty {
            let valid = debit.range(of: #"^\d+(?:[.,]\d{1,2})?$"#, options: .regularExpression) != nil
            guard valid, let value = BankFormat.parse(debit), value > 0, value < 10_000_000_000_000 else {
                return "Podaj dodatnią kwotę pobraną z konta w PLN, maksymalnie z dwoma miejscami po przecinku, albo pozostaw pole puste."
            }
        }
        if paymentStatus == "partially_paid" {
            let paid = BankFormat.parse(paidAmount) ?? 0
            let total = abs(BankFormat.parse(gross) ?? 0)
            if paid <= 0 || total <= 0 || paid >= total {
                return "Dla płatności częściowej podaj kwotę większą od zera i mniejszą od całkowitej kwoty dokumentu."
            }
        }
        return nil
    }

    /// Treść zapisu (`op=save`, pole `data`) — serwer sprawdza ją ponownie.
    var payload: [String: JSONValue] {
        func text(_ value: String) -> JSONValue { .string(value.extTrimmed) }
        var data: [String: JSONValue] = [
            "document_kind": .string(kind),
            "my_company_id": .string(companyID),
            "category_id": text(categoryID),
            "seller_name": text(sellerName),
            "seller_nip": text(sellerNip),
            "invoice_number": text(number),
            "label": text(label),
            "seller_account_ref": text(accountRef),
            "invoice_date": .string(date),
            "payment_method": .string(paymentMethod),
            "payment_status": .string(paymentStatus),
            "payment_date": .string(isPaid ? paymentDate : ""),
            "paid_amount": text(paymentStatus == "partially_paid" ? paidAmount : ""),
            "amount_net": text(net),
            "amount_gross": text(gross),
            "currency": .string(currency),
            "bank_debit_amount_pln": text(bankDebit),
            "notes": text(notes),
        ]
        if isContract {
            data["contract_term"] = .string(contractTerm)
            data["contract_start_date"] = .string(contractStart)
            data["contract_end_date"] = .string(contractNeedsEnd ? contractEnd : "")
            data["contract_ending"] = .bool(contractEnding)
        }
        return data
    }

    /// Dane do sprawdzenia duplikatów (zmiana — nowe sprawdzenie po chwili).
    var duplicateQuery: [String: String] {
        [
            "op": "duplicates", "companyId": companyID, "sellerNip": sellerNip.extTrimmed, "sellerName": sellerName.extTrimmed,
            "number": number.extTrimmed, "date": date, "gross": BankFormat.parse(gross).map { String($0) } ?? "", "currency": currency,
        ]
    }
    var canCheckDuplicates: Bool {
        number.extTrimmed.count >= 3 || (BankFormat.parse(gross) != nil && !(sellerNip.extTrimmed.isEmpty && sellerName.extTrimmed.isEmpty))
    }
}

enum ExtText {
    static let paymentStatuses: [(String, String)] = [
        ("paid", "Opłacony"), ("unpaid", "Nieopłacony"), ("partially_paid", "Częściowo opłacony"), ("cancelled", "Anulowany"),
    ]
    static let currencies: [(String, String)] = [("PLN", "PLN - złoty"), ("EUR", "EUR - euro"), ("USD", "USD - dolar"), ("GBP", "GBP - funt")]
    static func today() -> String { FinanceText.dayString(Date()) }
    static func size(_ bytes: Int) -> String { DocumentScanner.size(bytes) }
    static func duplicateLine(_ item: ExtDuplicate) -> String {
        var parts = [item.kindLabel, item.number]
        if let seller = item.seller, !seller.isEmpty { parts.append(seller) }
        if let date = item.date { parts.append(FinFormat.day(date)) }
        if let gross = item.gross { parts.append(FinFormat.money(gross, item.currency)) }
        return parts.joined(separator: " · ")
    }
}

extension String {
    var extTrimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

// MARK: Plik dokumentu

/// Plik dokumentu w oknie: PDF albo zdjęcia stron (podgląd z pamięci; serwer z kilku zdjęć składa PDF).
struct ExtLocalFile {
    enum Content {
        case pdf(Data)
        case images([Data])
    }
    var content: Content
    /// Skąd plik: nazwa pliku, „Skan (3 strony)”, „Zdjęcie z iPhone'a”…
    var name: String
    var pages: Int
    var bytes: Int {
        switch content {
        case .pdf(let data): return data.count
        case .images(let list): return list.reduce(0) { $0 + $1.count }
        }
    }
    /// Zdjęcia stron (serwer składa z nich PDF).
    var isPhotos: Bool {
        if case .images = content { return true }
        return false
    }
}

enum ExtFiles {
    struct Part {
        let data: Data
        let name: String
        let mime: String
    }

    static func failure(_ message: String) -> NativeFailure { NativeFailure(status: 400, message: message, fieldErrors: [:]) }

    static func isPDF(_ data: Data) -> Bool { data.starts(with: [0x25, 0x50, 0x44, 0x46]) }
    static func isJPEG(_ data: Data) -> Bool { data.starts(with: [0xff, 0xd8, 0xff]) }
    static func isPNG(_ data: Data) -> Bool { data.starts(with: [0x89, 0x50, 0x4e, 0x47]) }

    /// Zdjęcie jako JPEG: bez pomniejszania (z orientacją z EXIF) albo pomniejszone do `maxPixel` (orientacja już zastosowana).
    static func jpeg(_ data: Data, maxPixel: Int?) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        if let maxPixel {
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPixel,
            ]
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
            CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
        } else {
            CGImageDestinationAddImageFromSource(destination, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        }
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }

    /// Obraz ze schowka albo z iPhone'a (TIFF, HEIC…) jako JPEG.
    static func jpeg(from image: NSImage) -> Data? {
        guard let tiff = image.tiffRepresentation else { return nil }
        return jpeg(tiff, maxPixel: nil)
    }

    /// Zdjęcie strony do wysyłki: JPEG / PNG bez zmian (do `limit`), inne formaty — JPEG; za duże — pomniejszone.
    static func image(_ data: Data, name: String, limit: Int) throws -> Data {
        guard !data.isEmpty else { throw failure("Plik „\(name)” jest pusty.") }
        var result = data
        if !isJPEG(data) && !isPNG(data) {
            guard let converted = jpeg(data, maxPixel: nil) else { throw failure("Nie udało się odczytać zdjęcia „\(name)” — zapisz je jako JPG albo PNG.") }
            result = converted
        }
        if result.count > limit {
            guard let smaller = jpeg(data, maxPixel: 3200), smaller.count <= limit else {
                throw failure("Zdjęcie „\(name)” jest za duże — najwyżej \(ExtText.size(limit)).")
            }
            result = smaller
        }
        return result
    }

    /// Strony ze zdjęć: jedno zdjęcie mieści się w limicie odczytu AI, kilka — tak, by połączony PDF też się mieścił.
    static func images(_ list: [(Data, String)], limits: ExtLimits) throws -> [Data] {
        guard !list.isEmpty else { throw failure("Dodaj plik, skan albo zdjęcie dokumentu.") }
        guard list.count <= limits.pages else { throw failure("Dokument może mieć najwyżej \(limits.pages) stron (zdjęć).") }
        let limit = list.count == 1 ? min(limits.fileBytes, limits.aiBytes) : max(1_000_000, min(limits.pageBytes, limits.aiBytes / list.count))
        return try list.map { try image($0.0, name: $0.1, limit: limit) }
    }

    /// Pliki z Findera: jeden PDF albo zdjęcia stron jednego dokumentu (JPG, PNG, HEIC, TIFF, WebP).
    static func load(_ urls: [URL], limits: ExtLimits) throws -> ExtLocalFile {
        guard !urls.isEmpty else { throw failure("Dodaj plik, skan albo zdjęcie dokumentu.") }
        var pdfs: [(Data, String)] = []
        var photos: [(Data, String)] = []
        for url in urls {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let name = url.lastPathComponent
            let data = try Data(contentsOf: url)
            guard !data.isEmpty else { throw failure("Plik „\(name)” jest pusty.") }
            let type = UTType(filenameExtension: url.pathExtension.lowercased())
            if isPDF(data) || type?.conforms(to: .pdf) == true {
                pdfs.append((data, name))
            } else if type?.conforms(to: .image) == true || isJPEG(data) || isPNG(data) {
                photos.append((data, name))
            } else {
                throw failure("Obsługiwane są pliki PDF i zdjęcia (JPG, PNG, HEIC, WebP) — „\(name)” ma inny format.")
            }
        }
        if !pdfs.isEmpty {
            guard pdfs.count == 1, photos.isEmpty else {
                throw failure("Jeden dokument to jeden PDF albo zdjęcia jego stron. Każdy PDF dodaj osobno.")
            }
            let (data, name) = pdfs[0]
            guard isPDF(data) else { throw failure("Plik „\(name)” nie jest poprawnym PDF.") }
            guard data.count <= limits.fileBytes else { throw failure("Plik „\(name)” jest za duży — najwyżej \(ExtText.size(limits.fileBytes)).") }
            return ExtLocalFile(content: .pdf(data), name: name, pages: PDFDocument(data: data)?.pageCount ?? 1)
        }
        let pages = try images(photos, limits: limits)
        let name = photos.count == 1 ? photos[0].1 : "Zdjęcia stron (\(DocumentScanner.pagesLabel(photos.count)))"
        return ExtLocalFile(content: .images(pages), name: name, pages: pages.count)
    }

    /// Schowek: pliki skopiowane w Finderze, PDF albo obraz (np. zdjęcie skopiowane na iPhonie — wspólny schowek).
    static func pasteboard(_ pasteboard: NSPasteboard, limits: ExtLimits, name: String) throws -> ExtLocalFile? {
        if let urls = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty {
            return try load(urls, limits: limits)
        }
        if let data = pasteboard.data(forType: .pdf), isPDF(data) {
            guard data.count <= limits.fileBytes else { throw failure("PDF jest za duży — najwyżej \(ExtText.size(limits.fileBytes)).") }
            return ExtLocalFile(content: .pdf(data), name: name, pages: PDFDocument(data: data)?.pageCount ?? 1)
        }
        for type in [NSPasteboard.PasteboardType("public.jpeg"), .png] {
            if let data = pasteboard.data(forType: type), !data.isEmpty {
                return ExtLocalFile(content: .images(try images([(data, name)], limits: limits)), name: name, pages: 1)
            }
        }
        if let image = NSImage(pasteboard: pasteboard), let data = jpeg(from: image) {
            return ExtLocalFile(content: .images(try images([(data, name)], limits: limits)), name: name, pages: 1)
        }
        return nil
    }

    /// Części wysyłki (`files`): PDF albo zdjęcia stron.
    static func parts(_ file: ExtLocalFile) -> [Part] {
        switch file.content {
        case .pdf(let data):
            return [Part(data: data, name: "dokument.pdf", mime: "application/pdf")]
        case .images(let list):
            return list.enumerated().map { index, data in
                isPNG(data)
                    ? Part(data: data, name: "strona-\(index + 1).png", mime: "image/png")
                    : Part(data: data, name: "strona-\(index + 1).jpg", mime: "image/jpeg")
            }
        }
    }
}

// MARK: Model okna

@MainActor final class ExternalDocumentModel: ObservableObject {
    let request: ExternalDocumentRequest
    weak var workspace: Workspace?
    weak var bank: FinanceBankStore?

    @Published private(set) var setup: ExtSetup?
    @Published private(set) var loadError: String?
    @Published var draft = ExtDraft()
    @Published private(set) var file: ExtLocalFile?
    /// Podgląd: PDF albo zdjęcia stron.
    @Published private(set) var pdf: PDFDocument?
    @Published private(set) var images: [NSImage] = []
    @Published private(set) var uploaded: ExtUploadFile?
    @Published private(set) var reading: ExtReading?
    @Published private(set) var readingError: String?
    @Published private(set) var duplicates: [ExtDuplicate] = []
    @Published private(set) var checkingDuplicates = false
    @Published private(set) var working: String?
    @Published var problem: String?
    /// Pola uzupełnione odczytem AI — przed zapisem trzeba potwierdzić status i datę płatności.
    @Published private(set) var aiApplied = false
    @Published var paymentReviewed = false
    /// „Zapisz mimo to” dla bieżącej listy duplikatów.
    @Published var acknowledged = false
    @Published var confirmDuplicate = false
    @Published var sellerQuery = ""
    @Published private(set) var registryLoading = false
    /// Dokumenty dodane w tym oknie („Zapisz i dodaj następny”).
    @Published private(set) var added = 0
    private var statusTouched = false
    /// Plik wysłany na serwer, a jeszcze bez dokumentu — znika przy zamknięciu okna albo zamianie pliku.
    private var pendingPath: String?
    /// Edycja (u546): plik już wgrany do dokumentu (nowy plik go zastąpi), „Usuń plik” i liczba powiązań z wyciągiem.
    @Published private(set) var existingFileName: String?
    @Published var removeExistingFile = false
    @Published private(set) var bankLinks = 0
    /// Numer dokumentu, z którego zrobiono kopię („Duplikuj”).
    @Published private(set) var copiedFrom: String?
    private var originalCompanyID: String?

    init(request: ExternalDocumentRequest) {
        self.request = request
    }

    private var api: NativeAPI? { workspace?.nativeAPI() }
    var companies: [ExtCompany] { setup?.companies ?? [] }
    var limits: ExtLimits { setup?.limits ?? ExtLimits(fileBytes: 20 << 20, pageBytes: 15 << 20, pages: 10, aiBytes: 10 << 20) }
    var blockingDuplicates: [ExtDuplicate] { duplicates.filter(\.blocking) }
    var needsPaymentReview: Bool { aiApplied && !paymentReviewed }

    func failureText(_ error: Error, _ fallback: String) -> String {
        if let failure = error as? NativeFailure { return failure.message }
        if error is URLError { return "Brak połączenia z serwerem CRM. Spróbuj ponownie." }
        if let error = error as? AppError { return error.localizedDescription }
        return fallback
    }

    // MARK: Wczytanie
    func load() async {
        guard setup == nil, let api else {
            if api == nil { loadError = "Brak połączenia z serwerem CRM." }
            return
        }
        loadError = nil
        do {
            let reply = try JSONDecoder().decode(ExtSetup.self, from: try await api.get("/finance/external", query: ["op": "setup"]))
            setup = reply
            let preferred = reply.companies.first { $0.id == request.companyID }
                ?? reply.companies.first(where: \.isDefault) ?? reply.companies.first
            if draft.companyID.isEmpty { draft.companyID = preferred?.id ?? "" }
        } catch {
            loadError = failureText(error, "Nie udało się przygotować formularza dokumentu.")
            return
        }
        // Edycja albo kopia istniejącego dokumentu (u546).
        if let source = request.editID ?? request.copyFromID {
            do {
                let reply = try JSONDecoder().decode(ExtDocumentReply.self, from: try await api.get("/finance/external", query: ["op": "document", "id": source]))
                fill(reply, copy: request.editID == nil)
            } catch {
                setup = nil
                loadError = failureText(error, "Nie udało się wczytać dokumentu.")
                return
            }
        }
        // Skan z okna „Skanuj dokument”: zdjęcie w limitach odczytu AI, potem wysyłka i odczyt jak plik dodany tutaj.
        guard var next = request.initial, file == nil else { return }
        if case .images(let list) = next.content {
            let name = next.name
            do {
                let pages = try ExtFiles.images(list.map { ($0, name) }, limits: limits)
                next.content = .images(pages)
            } catch {
                problem = failureText(error, "Nie udało się przygotować skanu.")
                return
            }
        }
        await use(next)
    }

    /// Formularz z dokumentu: edycja — wszystkie pola; kopia — bez numeru, dat dokumentu i zapłaty oraz bez pliku (jak w CRM).
    private func fill(_ reply: ExtDocumentReply, copy: Bool) {
        let d = reply.document
        func amount(_ value: Double?) -> String {
            guard let value else { return "" }
            return String(format: "%.2f", value).replacingOccurrences(of: ".", with: ",")
        }
        func day(_ value: String?) -> String { String((value ?? "").prefix(10)) }
        var next = ExtDraft()
        next.kind = d.document_kind ?? "invoice"
        next.companyID = d.my_company_id ?? draft.companyID
        next.categoryID = d.category_id ?? ""
        next.sellerName = d.seller_name ?? ""
        next.sellerNip = d.seller_nip ?? ""
        next.label = d.label ?? ""
        next.accountRef = d.seller_account_ref ?? ""
        next.paymentMethod = d.payment_method ?? "Przelew"
        next.paymentStatus = d.payment_status ?? "unpaid"
        next.paidAmount = next.paymentStatus == "partially_paid" ? amount(d.paid_amount) : ""
        next.net = amount(d.amount_net)
        next.gross = amount(d.amount_gross)
        next.currency = d.currency ?? "PLN"
        next.bankDebit = copy ? "" : amount(d.bank_debit_amount_pln)
        next.notes = d.notes ?? ""
        if let term = d.contract_term { next.contractTerm = term }
        if !copy {
            next.number = d.invoice_number ?? ""
            if !day(d.invoice_date).isEmpty { next.date = day(d.invoice_date) }
            if !day(d.payment_date).isEmpty { next.paymentDate = day(d.payment_date) }
            if !day(d.contract_start_date).isEmpty { next.contractStart = day(d.contract_start_date) }
            next.contractEnd = day(d.contract_end_date)
            next.contractEnding = d.contract_term == "indefinite" && !next.contractEnd.isEmpty
            existingFileName = reply.fileName
            bankLinks = reply.bankLinks
            originalCompanyID = d.my_company_id
        } else {
            copiedFrom = d.invoice_number
        }
        statusTouched = true
        draft = next
    }

    // MARK: Pola zależne
    /// Zmiana rodzaju jak w CRM: dokument inny niż faktura / paragon / korekta — „Nieopłacony”, jeśli status nie był zmieniany.
    func setKind(_ kind: String) {
        draft.kind = kind
        if !statusTouched && !ExtDraft.invoiceKinds.contains(kind) { draft.paymentStatus = "unpaid" }
        paymentReviewed = false
    }

    func setStatus(_ status: String) {
        draft.paymentStatus = status
        statusTouched = true
        paymentReviewed = false
    }

    var sellerMatches: [ExtSeller] {
        let query = sellerQuery.extTrimmed.lowercased()
        guard !query.isEmpty, let sellers = setup?.sellers else { return [] }
        let digits = query.filter(\.isNumber)
        return Array(sellers.filter { seller in
            seller.name.lowercased().contains(query) || (!digits.isEmpty && seller.nip.filter(\.isNumber).contains(digits))
        }.prefix(8))
    }

    func selectSeller(_ seller: ExtSeller) {
        draft.sellerName = seller.name
        draft.sellerNip = seller.nip
        sellerQuery = ""
    }

    /// Nazwa wystawcy z GUS / Białej Listy VAT po NIP-ie (jak przycisk „GUS” w CRM).
    func fetchRegistry() async {
        let nip = draft.sellerNip.filter(\.isNumber)
        guard nip.count == 10 else { problem = "Wprowadź poprawny polski NIP wystawcy (10 cyfr)."; return }
        guard let api else { return }
        registryLoading = true
        defer { registryLoading = false }
        do {
            let company = RegistryCompany(try await api.bridge("/bridge/gus/company", ["nip": .string(nip)]))
            guard !company.name.isEmpty else { problem = "Nie znaleziono firmy w GUS ani na Białej Liście VAT."; return }
            draft.sellerName = company.name
            draft.sellerNip = company.nip.isEmpty ? nip : company.nip
            problem = nil
            workspace?.succeed("Pobrano dane wystawcy z rejestru publicznego.")
        } catch {
            problem = failureText(error, "Nie udało się pobrać danych wystawcy.")
        }
    }

    // MARK: Plik: wybór, skan, iPhone, schowek
    func choose(_ urls: [URL]) async {
        do {
            let file = try ExtFiles.load(urls, limits: limits)
            await use(file)
        } catch {
            problem = failureText(error, "Nie udało się odczytać pliku.")
        }
    }

    func scanned(_ data: Data, pages: Int) async {
        guard data.count <= limits.fileBytes else {
            problem = "Skan ma \(ExtText.size(data.count)) — limit to \(ExtText.size(limits.fileBytes)). Zeskanuj w niższej jakości (np. 200 DPI) albo w skali szarości."
            return
        }
        await use(ExtLocalFile(content: .pdf(data), name: "Skan (\(DocumentScanner.pagesLabel(pages)))", pages: pages))
    }

    func continuity(_ item: ContinuityImport) async {
        do {
            switch item {
            case .pdf(let data):
                guard data.count <= limits.fileBytes else { throw ExtFiles.failure("Skan z iPhone'a jest za duży — najwyżej \(ExtText.size(limits.fileBytes)).") }
                let pages = PDFDocument(data: data)?.pageCount ?? 1
                await use(ExtLocalFile(content: .pdf(data), name: "Skan z iPhone'a (\(DocumentScanner.pagesLabel(pages)))", pages: pages))
            case .image(let data):
                let pages = try ExtFiles.images([(data, "Zdjęcie z iPhone'a")], limits: limits)
                await use(ExtLocalFile(content: .images(pages), name: "Zdjęcie z iPhone'a", pages: 1))
            }
        } catch {
            problem = failureText(error, "Nie udało się odczytać zdjęcia z iPhone'a.")
        }
    }

    func paste() async {
        do {
            guard let file = try ExtFiles.pasteboard(.general, limits: limits, name: "Ze schowka") else {
                problem = "W schowku nie ma pliku PDF ani zdjęcia. Skopiuj plik w Finderze albo zdjęcie (także na iPhonie — wspólny schowek)."
                return
            }
            await use(file)
        } catch {
            problem = failureText(error, "Nie udało się odczytać schowka.")
        }
    }

    /// Nowy plik: podgląd, zapis na serwerze, odczyt AI i duplikaty; poprzedni niezapisany plik znika z serwera.
    private func use(_ next: ExtLocalFile) async {
        guard working == nil else { return }
        guard !draft.companyID.isEmpty else { problem = "Najpierw wybierz działalność."; return }
        guard workspace?.canWrite == true else { problem = "Dodanie pliku wymaga połączenia z serwerem CRM."; return }
        let previous = (file, pdf, images)
        problem = nil
        show(next)
        working = next.pages > 1 && next.isPhotos
            ? "Składanie \(DocumentScanner.pagesLabel(next.pages)) i odczytywanie dokumentu…"
            : "Zapisywanie pliku i odczytywanie dokumentu (AI)…"
        defer { working = nil }
        do {
            let reply = try await upload(next)
            if let old = pendingPath { discard(old) }
            pendingPath = reply.file.path
            uploaded = reply.file
            reading = reply.reading
            readingError = reply.readingError
            if let result = reply.reading { apply(result) }
            setDuplicates(reply.duplicates)
            if reply.reading != nil {
                workspace?.succeed("Dokument odczytany — sprawdź dane z podglądem przed zapisem.")
            } else {
                workspace?.notice = reply.readingError ?? "Plik dodany — uzupełnij dane ręcznie."
            }
        } catch {
            file = previous.0
            pdf = previous.1
            images = previous.2
            problem = failureText(error, "Nie udało się dodać pliku.")
        }
    }

    private func show(_ next: ExtLocalFile) {
        file = next
        switch next.content {
        case .pdf(let data):
            pdf = PDFDocument(data: data)
            images = []
        case .images(let list):
            pdf = nil
            images = list.compactMap { NSImage(data: $0) }
        }
    }

    private func apply(_ result: ExtReading) {
        draft.apply(result, kinds: setup?.kinds ?? [])
        if let buyer = result.buyerCompanyId, companies.contains(where: { $0.id == buyer }) { draft.companyID = buyer }
        aiApplied = true
        paymentReviewed = false
    }

    /// Ponowny odczyt AI wysłanego pliku (np. po błędzie usługi albo zmianie działalności).
    func reread() async {
        guard let path = uploaded?.path, let api, working == nil else { return }
        working = "Odczytywanie dokumentu (AI)…"
        defer { working = nil }
        do {
            let body: [String: JSONValue] = ["op": .string("read"), "companyId": .string(draft.companyID), "path": .string(path)]
            let reply = try JSONDecoder().decode(ExtReadReply.self, from: try await api.post("/finance/external", body, timeout: 180))
            reading = reply.reading
            readingError = reply.readingError
            if let result = reply.reading { apply(result) }
            setDuplicates(reply.duplicates)
            if reply.reading != nil { workspace?.succeed("Dokument odczytany ponownie — sprawdź dane.") }
        } catch {
            problem = failureText(error, "Nie udało się odczytać dokumentu.")
        }
    }

    /// Usunięcie pliku z formularza (pola zostają).
    func removeFile() {
        if let path = pendingPath { discard(path) }
        pendingPath = nil
        file = nil
        pdf = nil
        images = []
        uploaded = nil
        reading = nil
        readingError = nil
    }

    private func upload(_ next: ExtLocalFile) async throws -> ExtUploadReply {
        guard let api, let url = URL(string: api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/bridge/native/v1/finance/external?op=upload") else {
            throw AppError.configuration
        }
        let boundary = "mavinci-\(UUID().uuidString)"
        var body = Data()
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"company\"\r\n\r\n\(draft.companyID)\r\n".utf8))
        for part in ExtFiles.parts(next) {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"files\"; filename=\"\(part.name)\"\r\nContent-Type: \(part.mime)\r\n\r\n".utf8))
            body.append(part.data)
            body.append(Data("\r\n".utf8))
        }
        body.append(Data("--\(boundary)--\r\n".utf8))
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 300
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
        request.setValue("Bearer \(try await api.backend.token())", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.upload(for: request, from: body)
        guard let http = response as? HTTPURLResponse else { throw AppError.invalidResponse }
        if http.statusCode == 401 { throw AppError.unauthorized }
        guard (200..<300).contains(http.statusCode) else {
            let object = (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
            throw NativeFailure(status: http.statusCode, message: object["error"]?.text.nonEmpty ?? "Nie udało się dodać pliku.", fieldErrors: [:])
        }
        return try JSONDecoder().decode(ExtUploadReply.self, from: data)
    }

    /// Plik wysłany, ale bez dokumentu — serwer usuwa go, jeśli nie należy do żadnego dokumentu.
    private func discard(_ path: String) {
        guard let api else { return }
        Task { _ = try? await api.post("/finance/external", ["op": .string("discard"), "path": .string(path)]) }
    }

    /// Zamknięcie okna bez zapisu.
    func close() {
        if let path = pendingPath { discard(path) }
        pendingPath = nil
    }

    // MARK: Duplikaty
    private func setDuplicates(_ list: [ExtDuplicate]) {
        if list.map(\.id) != duplicates.map(\.id) { acknowledged = false }
        duplicates = list
    }

    /// Sprawdzenie wpisanych danych (wywołanie z opóźnieniem po zmianie pól — `.task(id:)` okna).
    func checkDuplicates() async {
        guard draft.canCheckDuplicates, !draft.companyID.isEmpty else { setDuplicates([]); return }
        guard let api else { return }
        try? await Task.sleep(for: .milliseconds(600))
        guard !Task.isCancelled else { return }
        checkingDuplicates = true
        defer { checkingDuplicates = false }
        do {
            var query = draft.duplicateQuery
            if let id = request.editID { query["excludeId"] = id }
            let reply = try JSONDecoder().decode(ExtDuplicatesReply.self, from: try await api.get("/finance/external", query: query))
            guard !Task.isCancelled else { return }
            setDuplicates(reply.duplicates)
        } catch {
            // Sprawdzenie jest pomocą — błąd (np. tryb testowy) nie blokuje formularza; zapis sprawdza duplikaty jeszcze raz.
        }
    }

    // MARK: Zapis
    /// Zapis dokumentu; `next` — formularz zostaje otwarty dla kolejnego dokumentu (działalność i kategoria bez zmian).
    /// `true` — zapisano.
    func save(next: Bool) async -> Bool {
        guard working == nil else { return false }
        if let message = draft.problem { problem = message; return false }
        if needsPaymentReview {
            problem = "Sprawdź i potwierdź status oraz datę płatności. AI nie ustala, czy dokument został opłacony."
            return false
        }
        if !blockingDuplicates.isEmpty && !acknowledged { confirmDuplicate = true; return false }
        guard let api else { return false }
        guard workspace?.canWrite == true else { problem = "Zapis wymaga połączenia z serwerem CRM."; return false }
        problem = nil
        working = "Zapisywanie dokumentu…"
        defer { working = nil }
        do {
            var body: [String: JSONValue] = ["op": .string("save"), "data": .object(draft.payload), "allowDuplicate": .bool(acknowledged)]
            if let path = uploaded?.path { body["path"] = .string(path) }
            if let id = request.editID {
                body["id"] = .string(id)
                if uploaded == nil && removeExistingFile { body["removeFile"] = .bool(true) }
            }
            let reply = try JSONDecoder().decode(ExtSaveReply.self, from: try await api.post("/finance/external", body))
            guard reply.saved else {
                setDuplicates(reply.duplicates)
                acknowledged = false
                confirmDuplicate = true
                return false
            }
            pendingPath = nil
            added += 1
            workspace?.succeed(reply.message ?? "Dokument został dodany.")
            if let onSaved = request.onSaved, let id = reply.id {
                onSaved(ExtSavedDocument(
                    id: id, number: draft.number.extTrimmed, seller: draft.sellerName.extTrimmed,
                    nip: draft.sellerNip.extTrimmed.nonEmpty, label: draft.label.extTrimmed.nonEmpty, date: draft.date,
                    gross: BankFormat.parse(draft.gross), net: BankFormat.parse(draft.net)))
            }
            let company = draft.companyID
            if let bank { Task { await bank.externalDocumentAdded(company: company) } }
            if let previous = originalCompanyID, previous != company, let bank { Task { await bank.externalDocumentAdded(company: previous) } }
            if next { reset() }
            return true
        } catch {
            problem = failureText(error, "Nie udało się zapisać dokumentu.")
            return false
        }
    }

    /// Kolejny dokument: pusty formularz (działalność, kategoria i rodzaj zostają) i bez pliku.
    private func reset() {
        var fresh = ExtDraft()
        fresh.companyID = draft.companyID
        fresh.categoryID = draft.categoryID
        fresh.kind = draft.kind
        if !ExtDraft.invoiceKinds.contains(fresh.kind) { fresh.paymentStatus = "unpaid" }
        draft = fresh
        file = nil
        pdf = nil
        images = []
        uploaded = nil
        reading = nil
        readingError = nil
        duplicates = []
        acknowledged = false
        aiApplied = false
        paymentReviewed = false
        statusTouched = false
        sellerQuery = ""
    }
}
