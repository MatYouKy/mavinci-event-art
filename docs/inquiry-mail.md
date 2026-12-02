# Zapytania: „Napisz” do klienta w Mavinci

„Napisz” przy adresie klienta zapytania nie otwiera programu pocztowego (Thunderbird, Poczta, Gmail). Okno wiadomości
otwiera się w Mavinci — w CRM, na Macu i w telefonie — wszędzie, gdzie widać adres klienta: lejek (karta i szczegóły),
karta zapytania i kontekst zapytania obok edytora kalkulacji.

| Uprawnienie do zapytania | Co się otwiera | Gdzie trafia wiadomość |
| --- | --- | --- |
| Praca z zapytaniem (opiekun, współpracownik, menedżer, administrator) | „Wiadomość do klienta” ze skrzynki firmy: temat „Zapytanie: …”, powitanie, stopka i szablon skrzynki, „Popraw z AI”, załączniki (także z plików eventu), wysyłka teraz albo zaplanowana | Korespondencja zapytania (po utworzeniu eventu — także eventu), zapis jako kontakt z klientem |
| Tylko podgląd | Nowa wiadomość z Wiadomości (Poczty) z adresem klienta i tematem | Wysłane w skrzynce pracownika |

- **CRM**: `src/components/crm/inquiries/InquiryMailComposer.tsx` (`ComposeEmailModal`, `send-email` z `inquiryId`, gdy
  `linked`); karta zapytania — dotychczasowe „Napisz e-mail” (`ComposeEmailModal`) z adresu w sekcji Klient.
- **Mac**: `InquiryClientMail` / `InquiryEmailSheet` (`Inquiries/InquiryWorkspaceTools.swift`), bez uprawnień — `ComposeSheet` w oknie
  formularza.
- **Telefon / tablet**: `EmailSheet` (`components/Inquiries/WorkspaceMail.tsx`), bez uprawnień — ekran `MailCompose` (parametr
  `subject`).

## Adres klienta bez nagłówka nadawcy

Zapytania z poczty dostawały jako adres i klienta cały nagłówek nadawcy („"Róża Derbash" <r.derbash@omegahotel.pl>”).
Migracja `20261210190000_inquiry_client_address.sql`: wyzwalacz `a0_normalize_inquiry_client_address` zostawia w
`inquiry_details.client_email` sam adres, a w `client_text` — nazwę z nagłówka (gdy klient nie był wpisany osobno), przed
dopasowaniem do karty klienta 360°. Istniejące zapytania poprawia jednorazowa aktualizacja — bez zakładania kontaktów wstecz.
