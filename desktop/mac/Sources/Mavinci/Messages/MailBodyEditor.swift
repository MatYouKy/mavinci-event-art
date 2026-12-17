import SwiftUI

// MARK: Treść wiadomości do klienta z formatowaniem (u512)
//
// Okna wiadomości do klienta — zapytanie, oferta, kalkulacja, umowa, agenda i Karta Weselna, korespondencja eventu, faktura
// i przypomnienie o płatności, broszura (nowa i zapisana wersja PDF) — mają ten sam edytor co „Nowa wiadomość” w Wiadomościach
// (`MailRichEditor`, jak w Thunderbirdzie i jak `UnifiedEmailComposer` w CRM): pogrubienie, kursywa, podkreślenie, przekreślenie,
// rozmiar i kolor tekstu, wypunktowanie i numeracja, wcięcia, wyrównanie z justowaniem, linki, „Wyczyść formatowanie” i obrazy
// w treści. Stopkę i szablon skrzynki dokłada serwer (widać je w „Podglądzie”), dlatego w tym edytorze stopki nie ma.
// Do serwera idzie `html` (oczyszczany — `mailContentHtml` / `sanitizeMailContentHtml` w `src/lib/native/messages.ts`) i zwykły
// tekst `text` (wymagane pola, „Popraw z AI”, historia). Treść z serwera (szkic, propozycja AI) trafia do edytora przez
// `MailEditorController.replaceContent` — formatowanie zastępuje wtedy nowy tekst.

/// Pasek formatowania i treść wiadomości do klienta.
@MainActor struct MailBodyEditor: View {
    @ObservedObject var controller: MailEditorController
    @Binding var text: String
    @Binding var html: String
    var height: CGFloat = 260
    var disabled = false
    /// Pliki upuszczone na treść, które nie są obrazami — załączniki okna (`nil` — okno bez własnych załączników).
    var onFiles: (([URL]) -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            MailEditorToolbar(controller: controller)
            MailRichEditor(controller: controller, signatureHTML: "", onFiles: onFiles) { html, text in
                self.html = html
                self.text = text
            }
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
            .overlay {
                // W trakcie wysyłki, poprawki AI albo zapisu treść jest tylko do odczytu.
                if disabled { RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.4)) }
            }
            if let note = controller.imageNote { Text(note).font(.caption).foregroundStyle(.orange).textSelection(.enabled) }
        }
        .disabled(disabled)
    }
}

/// Obrazy w treści jadą w tej samej wiadomości co pliki z komputera i z Dysku — wspólny limit rozmiaru (jak w „Nowej wiadomości”
/// i w CRM). `nil` — można wysłać.
enum MailBodyLimits {
    static func problem(html: String, attachments: [AttachmentFile] = []) -> String? {
        if let limit = MailAttachmentLimits.problem(attachments) { return limit }
        let imageBytes = MailInlineImageSize.bytes(html)
        let fileBytes = attachments.reduce(0) { $0 + $1.size }
        guard imageBytes + fileBytes > MailAttachmentLimits.totalBytes else { return nil }
        let total = MailAttachmentLimits.sizeLabel(imageBytes + fileBytes)
        return "Załączniki i obrazy w treści mają łącznie \(total) — limit to \(MailAttachmentLimits.sizeLabel(MailAttachmentLimits.totalBytes)). Usuń część plików albo obrazów."
    }
}
