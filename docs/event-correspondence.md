# Korespondencja eventu — wątki, wiadomość o evencie, pliki e-mailem

Zakładka **„Korespondencja”** eventu (CRM: `src/components/crm/events/correspondence/EventCorrespondenceTab.tsx`, Mac:
`desktop/mac/Sources/Mavinci/Events/EventCorrespondenceTab.swift`; dane: `get_event_correspondence`, migracja
`20261130160000_event_correspondence.sql`) zbiera wiadomości z klientem o evencie: wysłane z eventu (agenda, Karta Weselna,
kalkulacja, umowa, oferta i faktura eventu), odpowiedzi klienta w tych wątkach, korespondencję zapytania, wiadomości dołączone
ręcznie i wiadomości systemowe (np. potwierdzenie realizacji). Prywatność skrzynek jak w Wiadomościach — każdy widzi
wiadomości ze swoich skrzynek oraz systemowe wiadomości o evencie. Zakładkę widzi osoba z obszarem dokumentów handlowych
eventu (`docs/event-access.md`).

## Wątki (1.12.2026)

- Wiadomości są pogrupowane w **wątki**: ten sam temat bez przedrostków odpowiedzi i przekazania („Re:”, „Odp:”, „Fwd:”,
  „PD:”, „AW:”, „WG:”, „SV:”, „TR:”, „RV:”), bez względu na wielkość liter (`eventMailThreads` w
  `src/lib/CRM/events/eventCorrespondence.ts`, na Macu `EventMailText.threads`). Wiadomość bez tematu jest osobnym wątkiem.
- Lista: wątki od najnowszej wiadomości — temat, ostatni nadawca / adresat, liczba wiadomości, odebrane / wysłane,
  załączniki, „Systemowe”. Wątek pokazuje wiadomości od najstarszej (treść, załączniki, źródło, „Odpowiedz”, „Otwórz
  w Wiadomościach”, „Wyklucz z eventu”) i **„Odpowiedz w wątku”** — odpowiedź na najnowszą odebraną wiadomość z własnej
  skrzynki (In-Reply-To i References, cytat oryginału).
- Filtry (kierunek, „Ukryj systemowe”, wyszukiwanie) działają na wiadomościach — wątek pokazuje pasujące wiadomości.

## Wiadomość o evencie — skąd można ją wysłać

Jedno okno wysyłki (CRM: `EventMailComposeModal`, Mac: `EventCorrespondenceComposeSheet`): skrzynka nadawcy (pierwsza —
własna), adresat eventu (osoba kontaktowa, a bez niej organizacja), temat = nazwa eventu, stopka i szablon skrzynki
(„Podgląd”), DW / UDW, wysyłka teraz albo zaplanowana, załączniki z komputera (także przeciągnięte), „Z plików eventu”
i „Z Dysku”. Wysłana (albo zaplanowana) wiadomość trafia do wątku eventu (`link_event_email`, źródło „event”).

- **Korespondencja** → „Napisz do klienta”, „Odpowiedz”, „Odpowiedz w wątku”.
- **Szczegóły** → Akcje → **„Napisz wiadomość o evencie”** i link „Korespondencja eventu — wątki z klientem” (gdy osoba
  widzi zakładkę Korespondencja).
- **Pliki** → zaznacz pliki → **„Wyślij e-mailem”** (pasek nad listą, menu zaznaczonych i menu pliku): zaznaczone pliki
  (foldery są pomijane) od razu w załącznikach — można dołożyć kolejne albo usunąć. Limit jak w oknie wysyłki
  (`MAIL_ATTACHMENT_LIMITS`: 20 plików, łącznie 20 MB). Nazwa załącznika — nazwa pliku w evencie.

Aplikacja mobilna otwiera Korespondencję w CRM (jak dotąd).

## Mac — okna formularzy (1.12.2026)

Okna formularzy (`desktop/mac/Sources/Mavinci/FormWindows.swift`: wiadomość, faktura, dokument spoza KSeF, skan) otwierają
się zawsze w rozmiarze okna modalnego na środku okna CRM i są oknami pomocniczymi: nie stają się kartą ani osobnym pełnym
ekranem. Przy oknie CRM na pełnym ekranie „Wystaw fakturę” (np. z Rozliczenia) otwiera okno faktury nad nim, a nie w osobnej
przestrzeni zasłaniającej cały ekran; okno przywrócone na pełnym ekranie wraca do rozmiaru okna modalnego.
