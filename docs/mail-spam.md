# Poczta — Spam, blokada nadawców i ocena bezpieczeństwa wiadomości

## Spam (jak „Niechciane” w Thunderbirdzie)

Folder **Spam** jest w każdej skrzynce — w CRM (`/crm/messages`, pasek skrzynek), na Macu (Wiadomości) i w telefonie
(panel skrzynek). Wiadomość w Spamie:

- nie pojawia się w Odebranych, Wszystkich ani w wyszukiwaniu poza folderem Spam (`messageMatchesFolder`);
- nie liczy się do nieprzeczytanych (`crm_mailbox_unread_counts`, licznik w menu, liczniki Maca) i nie wysyła powiadomień
  ani nie trafia do kwalifikacji AI (wyzwalacze `trigger_notify_new_received_email` i `trigger_enqueue_received_email_for_ai`
  działają tylko dla wiadomości spoza Spamu);
- jest usuwana automatycznie po **60 dniach** (pg_cron `purge-spam-emails`, codziennie 2:41 → `private.purge_spam_emails(60)`,
  razem z wpisami w `email_attachments`). Identyfikator usuniętej wiadomości zostaje w `private.email_purged_messages`
  (ok. 13 miesięcy), żeby synchronizacja poczty nie pobrała jej ponownie.

Na serwerze pocztowym (np. w Thunderbirdzie) wiadomość zostaje bez zmian — Spam działa w CRM. Przeniesienie do folderu
„Junk” na serwerze wymagałoby zmiany w `smtp-relay-worker` (jak kosz: `/api/imap/trash`).

**Oznacz jako spam** (menu wiadomości, podgląd, „Przenieś do Spamu” przy ostrzeżeniu): okno wyboru

- **Zablokuj nadawcę** (domyślnie) — adres trafia do `email_spam_senders` tej skrzynki; kolejne wiadomości z niego idą od
  razu do Spamu (wyzwalacz `aa_received_email_spam_route` przy zapisie z synchronizacji), a wcześniejsze są tam przenoszone;
- **Zablokuj całą domenę** — wszystkie adresy z domeny; niedostępne dla poczty ogólnodostępnej (gmail.com, wp.pl, onet.pl…
  — `private.email_free_domain`) i domeny skrzynki;
- **Tylko ta wiadomość** — bez blokady (jedyna opcja dla adresu z domeny firmy).

**To nie spam** — wiadomość wraca do Odebranych, a nadawca (adres i domena) zostaje odblokowany; jego wiadomości ze Spamu
wracają razem z nią (chyba że obejmuje je jeszcze inna blokada). **Zablokowani nadawcy** (pasek nad listą w folderze Spam;
na Macu także menu folderu Spam) — lista adresów i domen skrzynki z „Odblokuj”.

Uprawnienia jak przy koszu: członek skrzynki z dostępem do wiadomości (`can_trash_mailbox`). Kolumn Spamu nie da się zmienić
zwykłym `UPDATE` (`guard_email_trash_sync`) — tylko funkcjami `mark_email_spam`, `unmark_email_spam`,
`remove_email_spam_sender` (migracja `20261210170000_mail_spam.sql`).

## Ocena bezpieczeństwa („Sprawdź wiadomość”)

`src/lib/CRM/messages/mailSafety.ts` (kopia `mobile/src/lib/mailSafety.ts`, CI `check-shared-copies.mjs`; Mac dostaje wynik
z serwera) ocenia odebraną wiadomość bez sieci i bez zewnętrznych usług:

- **podszywanie się** — nazwa firmy w nadawcy (kurierzy: DPD, InPost, DHL, Poczta Polska, GLS, UPS, FedEx, ORLEN Paczka;
  Allegro, OLX, Vinted, Amazon; Facebook/Meta, Instagram, WhatsApp, TikTok, LinkedIn, X, YouTube; Google, Microsoft, Apple;
  PayPal, banki, BLIK, Przelewy24, PayU; ZUS, Urząd Skarbowy, gov.pl), a adres spoza jej domen lub z darmowej poczty; temat
  o firmie przy nadawcy spoza niej i typowych sformułowaniach; domena udająca firmę (`dpd-paczka.top`); adres w nazwie
  nadawcy inny niż faktyczny; „administrator poczty” spoza domeny firmy;
- **linki** — tekst linku pokazuje inny adres niż cel (szczególnie adres firmy), adres IP, znaki z innych alfabetów
  (punycode), skracacze (bit.ly…), domeny często używane do oszustw (.sbs, .top, .xyz…), „@” w adresie, linki firmy
  prowadzące gdzie indziej; systemy mailingowe (np. mlsend.com, sendgrid.net) nie są traktowane jako podejrzane;
- **treść** — wstrzymana paczka, dopłata, „potwierdź adres”; blokada konta / strony, naruszenie praw autorskich, weryfikacja
  konta, pełna skrzynka; prośba o płatność, zwrot, wygrana; presja czasu; prośba o hasło, dane karty, kod BLIK;
- **załączniki** — programy i skrypty, strony HTML/SVG, makra, archiwa, podwójne rozszerzenia.

Wynik: **Nie znaleziono oznak oszustwa** / **Wiadomość podejrzana** / **Prawdopodobne oszustwo (phishing)** z powodami po
polsku i listą „Dokąd naprawdę prowadzą linki”. Podejrzana i niebezpieczna wiadomość ma ostrzeżenie nad treścią (z „Przenieś
do Spamu”), a jej linki — i linki wiadomości w Spamie — otwierają się dopiero po potwierdzeniu z prawdziwym adresem.
Bezpieczna — szczegóły po „Sprawdź wiadomość”. Na liście ikona tarczy / trójkąta przy nadawcy (ocena z nadawcy i tematu).

Synchronizacja poczty nie zapisuje nagłówków SPF / DKIM / DMARC, więc ocena opiera się na tym, co widać w wiadomości —
nie daje gwarancji.

Gdzie: CRM — `MessagePreviewPane`, `MailSafetyPanel.tsx`, `SpamDialog.tsx`, `SpamSendersModal.tsx`, pełny widok
`messages/[id]`; serwer — `messageDetails` (`safetyReport`), `listMessages` / `searchMessages` (`safety`),
`/bridge/native/v1/messages` (op `spam`, `notSpam`, `unblockSender`, `spamSenders`, `safety`), kopia Maca `mail.ts`;
Mac — `MailSafetyViews.swift`, `MessagesStore` (`markSpam`, `notSpam`, `loadSafety`); telefon — `MailSafety.tsx`,
`MessagesScreen`, `EmailMessageDetailScreen`, `MailBody` (`onOpenLink`).
