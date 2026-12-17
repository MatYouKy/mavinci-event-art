# Treść wiadomości z formatowaniem jak w Thunderbirdzie (17.12.2026, u512)

Na Macu każde okno wiadomości do klienta ma ten sam edytor treści co „Nowa wiadomość” w Wiadomościach — jak w Thunderbirdzie
i jak `UnifiedEmailComposer` w CRM. Pasek nad treścią:

- pogrubienie, kursywa, podkreślenie, przekreślenie, rozmiar i kolor tekstu,
- **wypunktowanie i numeracja**, zmniejszenie i zwiększenie wcięcia (Tab / ⇧Tab w liście),
- **wyrównanie do lewej, do środka, do prawej i justowanie**,
- link (⌘K), „Wyczyść formatowanie”, obraz w treści (także wklejony albo upuszczony; inne upuszczone pliki — załączniki).

## Okna

| Okno na Macu | Plik | Serwer |
| --- | --- | --- |
| „Wiadomość do klienta” (zapytanie) | `Inquiries/InquiryWorkspaceTools.swift` | `src/lib/native/inquiryWorkspaceTools.ts` |
| „Wyślij ofertę przez email” | `Offers/OfferActionSheets.swift` | `src/lib/native/offerActions.ts` |
| „Wyślij kalkulację przez email” (event i zapytanie) | `Events/CalculationEmailSheet.swift` | `src/lib/native/eventCalculations.ts` |
| „Wyślij umowę / draft umowy przez email” | `Events/EventContractEmailSheet.swift` | `src/lib/native/eventContractEmail.ts` |
| Agenda i Karta Weselna e-mailem | `Events/EventDocumentEmailSheet.swift` | `src/lib/native/eventDocumentEmail.ts` |
| Korespondencja eventu (nowa wiadomość i odpowiedź) | `Events/EventCorrespondenceTab.swift` | `src/lib/native/eventCorrespondence.ts` |
| Faktura e-mailem i przypomnienie o płatności | `Finance/FinanceReminderSheet.swift` | `src/lib/native/finance.ts` |
| „Wyślij broszurę” i zapisana wersja PDF | `Brochures/BrochureMail.swift`, `Brochures/BrochureClientBrochures.swift` | `src/lib/native/brochureMail.ts` |

Wspólny widok: `desktop/mac/Sources/Mavinci/Messages/MailBodyEditor.swift` (`MailEditorToolbar` + `MailRichEditor` bez stopki —
stopkę i szablon skrzynki dokłada serwer, widać je w „Podglądzie”).

## Jak to działa

- Okno wysyła `html` (treść z edytora) i `text` (ta sama treść jako zwykły tekst — wymagane pola, „Popraw z AI”, historia).
- Serwer składa treść przez `mailContentHtml(text, html)` (`src/lib/native/messages.ts`): `html` po `sanitizeMailContentHtml`
  (tylko znaczniki i style treści, obrazy `data:image`), a bez niego — zwykły tekst jak dotąd. Starsza aplikacja i telefon
  działają więc bez zmian.
- Obrazy w treści i pliki z komputera / Dysku mają wspólny limit wiadomości (`MailBodyLimits`). Wiadomość z broszurą ma
  dodatkowo limit treści przygotowanej wysyłki (2 000 000 znaków) — przy zbyt dużych obrazach serwer prosi o zmniejszenie.
- „Popraw z AI” / „Redaguj AI” / pomoc AI w broszurze pracują na zwykłym tekście: wybrana propozycja zastępuje treść razem
  z formatowaniem. Edycja przygotowanej wiadomości z broszurą wraca jako zwykły tekst — formatowanie nadaje się ponownie.
- Telefon: pola treści pozostają zwykłym tekstem (jak cała poczta w aplikacji mobilnej); serwer przyjmuje oba warianty.
