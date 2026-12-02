import AppKit
import PDFKit
import UniformTypeIdentifiers

// MARK: Strony w jeden PDF — „Dodaj strony” w oknie „Skanuj dokument” (skaner, iPhone, schowek) i strony dokumentu pojazdu
//
// Strony z PDF trafiają bez zmian, zdjęcie (JPEG, PNG, HEIC, TIFF…) — jako strona w proporcjach zdjęcia mieszcząca się w A4
// (pionowa albo pozioma, JPEG ~80%). Tak samo jak łączenie w CRM (`vehicleDocumentPdf.ts`, pdf-lib).

enum ScanPages {
    /// A4 w punktach PDF.
    static let a4 = NSSize(width: 595.28, height: 841.89)

    /// Plik, który da się dołączyć jako strony: PDF albo zdjęcie.
    static func mergeable(_ url: URL) -> Bool {
        guard let type = UTType(filenameExtension: url.pathExtension.lowercased()) else { return false }
        return type.conforms(to: .pdf) || type.conforms(to: .image)
    }

    /// Strona PDF ze zdjęcia: wymiar zdjęcia dopasowany do A4 w jego orientacji.
    static func page(from image: NSImage) -> PDFPage? {
        guard let rep = image.representations.first, rep.pixelsWide > 0, rep.pixelsHigh > 0 else { return nil }
        let width = Double(rep.pixelsWide)
        let height = Double(rep.pixelsHigh)
        let box: NSSize = width > height ? NSSize(width: a4.height, height: a4.width) : a4
        let scale = min(Double(box.width) / width, Double(box.height) / height)
        let size = NSSize(width: width * scale, height: height * scale)
        image.size = size
        return PDFPage(image: image, options: [.mediaBox: NSValue(rect: NSRect(origin: .zero, size: size)), .compressionQuality: 0.8])
    }

    /// Plik (PDF albo zdjęcie) dopisany na końcu dokumentu.
    static func append(_ data: Data, to document: PDFDocument) throws {
        if data.starts(with: Data("%PDF".utf8)) {
            guard let source = PDFDocument(data: data), source.pageCount > 0 else {
                throw ScanFailure(message: "Nie udało się odczytać pliku PDF.")
            }
            for number in 0..<source.pageCount {
                guard let page = source.page(at: number) else { continue }
                document.insert((page.copy() as? PDFPage) ?? page, at: document.pageCount)
            }
            return
        }
        guard let image = NSImage(data: data), let page = page(from: image) else {
            throw ScanFailure(message: "Nie udało się odczytać zdjęcia strony.")
        }
        document.insert(page, at: document.pageCount)
    }

    /// Części w kolejności → jeden PDF.
    static func merge(_ parts: [Data]) throws -> Data {
        let document = PDFDocument()
        for part in parts { try append(part, to: document) }
        guard document.pageCount > 0, let data = document.dataRepresentation() else {
            throw ScanFailure(message: "Nie udało się połączyć stron w PDF.")
        }
        return data
    }

    /// Pliki (np. wybrane w Finderze, zeskanowane) w kolejności → jeden PDF.
    static func merge(urls: [URL]) throws -> Data {
        var parts: [Data] = []
        for url in urls {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            parts.append(try Data(contentsOf: url))
        }
        return try merge(parts)
    }

    /// Miniatury stron PDF (lista stron w oknie skanu).
    static func thumbnails(_ document: PDFDocument, side: CGFloat = 220) -> [NSImage] {
        (0..<document.pageCount).compactMap { (number: Int) -> NSImage? in
            document.page(at: number)?.thumbnail(of: NSSize(width: side, height: side), for: .mediaBox)
        }
    }
}
