# Szybki wpis głosem: spotkanie, zadanie, zapytanie (u354)

Dyktujesz jedno zdanie — CRM rozpoznaje, czy to **spotkanie**, **zadanie** czy **zapytanie**, zapisuje wpis i odpowiada
zdaniem potwierdzenia. Szczegóły można dopisać później.

## Gdzie

- **Apple Watch i iPhone — skrót „Zapisz w Mavinci”**: przycisk czynności na zegarku (Ultra), komplikacja Skróty na
  tarczy, na iPhonie fraza **„Cześć Mavinci”** (Skróty głosowe) albo przycisk czynności iPhone'a. Skrót wysyła tekst do
  `POST /bridge/public/voice` z osobistym kluczem (`Authorization: Bearer mvk_…`).
- **Aplikacja na telefon — „Głosem”**: Pulpit (karta) i Spotkania (ikona mikrofonu). Tekst dyktuje się mikrofonem klawiatury;
  zapis przez `/bridge/native/v1/voice` (`capture`, `choose`) sesją pracownika.
- **Klucze skrótu**: CRM → Ustawienia → Ogólne → „Siri i Apple Watch”, Mac → Ustawienia → „Siri i zegarek”, telefon →
  Ustawienia → „Siri i Apple Watch” (`keys`, `keyCreate`, `keyRevoke`). Klucz widać tylko przy tworzeniu; w bazie jest
  skrót SHA-256 i końcówka. Najwyżej 5 aktywnych kluczy na osobę. Klucz pozwala wyłącznie na szybki wpis właściciela.

## Jak działa

1. AI (`OPENAI_VOICE_MODEL` albo `OPENAI_INQUIRY_ASSISTANT_MODEL`, domyślnie `gpt-5-mini`) zwraca rodzaj wpisu i to, co
   padło: datę, dzień tygodnia, godziny, miejsce, osobę, firmę, numer, „ostatni numer”, liczbę gości, budżet, zakres,
   źródło, priorytet. Niczego nie zgaduje — puste pola zostają puste.
2. Serwer (`src/lib/voice/voiceParse.ts`, bez AI) rozstrzyga:
   - **termin** — data z wypowiedzi; sam dzień tygodnia → najbliższy taki dzień; **data sprzeczna z dniem tygodnia**
     („środa 15.12”, a 15.12 to wtorek) → pytanie „Który termin?” z dwiema odpowiedziami (skrót: „Wybierz z listy”,
     aplikacja: dwa przyciski); pytanie ważne 15 minut;
   - **godziny** — brak końca → 1 h (albo podany czas trwania), brak godziny → cały dzień i „Do uzupełnienia: godzina”;
   - **miejsce** — jednoznaczne dopasowanie lokalizacji z CRM („hotelu Omegi” → „Hotel Omega”), inaczej tekst;
   - **osoba** — kontakt z CRM po imieniu i nazwisku, numerze (podyktowanym albo ze schowka w skrócie) albo
     **„z ostatnim numerem”** — ostatnia rozmowa wykonana z aplikacji Mavinci (`crm_call_activities`, 12 godzin; kontakt,
     event i zapytanie z tej rozmowy). iPhone nie udostępnia listy połączeń żadnej aplikacji ani skrótom.
3. Zapis w imieniu pracownika (`save_voice_meeting`, `save_voice_task`, `save_voice_inquiry`; migracja
   `20261212110000_voice_capture.sql`) — tożsamość pracownika w transakcji, więc reguły bazy działają jak przy zapisie
   z aplikacji (opiekun zapytania, bez powiadomień o własnym wpisie):
   - **spotkanie** — organizator i rozpoznane kontakty, przypomnienia jak w nowym spotkaniu (24 h, 2 h, 30 min), notatka
     z transkrypcją i tym, co do uzupełnienia; wymaga dostępu do kalendarza;
   - **zadanie** — prywatne zadanie w „Moje zadania”, przypisane do Ciebie, termin (dzień albo dzień i godzina), opis
     z transkrypcją i powiązaniem (kontakt, zapytanie z ostatniej rozmowy);
   - **zapytanie** — jak „Zapisz zapytanie” w CRM: etap „Nowe”, źródło (domyślnie telefon), klient, termin, miejsce, liczba
     gości, zakres, budżet; wymaga klienta (osoba, firma albo numer) i uprawnień do dodawania zapytań.
4. Dziennik `voice_capture_requests` (transkrypcja, rozpoznanie, wynik) — 90 dni. Limity: 30 wpisów na godzinę na osobę,
   500 na dobę dla firmy.

## Skrót „Zapisz w Mavinci” (iPhone → Apple Watch)

1. Skróty → „+” → nazwa „Zapisz w Mavinci”.
2. „Podyktuj tekst” (polski).
3. „Pobierz zawartość URL”: `https://mavinci.pl/bridge/public/voice`, POST, nagłówek `Authorization` = `Bearer <klucz>`,
   treść JSON: `text` = Podyktowany tekst (opcjonalnie `phone` — patrz niżej).
4. „Pobierz wartość ze słownika” `status` → „Jeżeli” wartość jest `needs_choice`:
   „Pobierz wartość ze słownika” `options` → „Wybierz z listy” → „Pobierz zawartość URL” (ten sam adres i nagłówek,
   JSON: `option` = Wybrany element).
5. Po „Koniec Jeżeli”: „Pobierz wartość ze słownika” `speech` z ostatniej odpowiedzi → „Mów tekst”.
6. Szczegóły skrótu: „Pokaż na Apple Watch”. Zegarek: Ustawienia → Przycisk czynności → Skrót → Zapisz w Mavinci.
   iPhone: Ustawienia → Dostępność → Skróty głosowe → Dodaj czynność → „Zapisz w Mavinci”, fraza „Cześć Mavinci”,
   powiedzieć ją 3 razy (albo Ustawienia → Przycisk czynności → Skrót).
7. Opcjonalnie numer z Ostatnich: przed wysłaniem „Pobierz schowek” i „Dopasuj tekst” (`^\+?[0-9 ()-]{7,20}$`),
   w treści `phone` = Dopasowania; skopiuj numer w Ostatnich i uruchom skrót. Serwer bierze pod uwagę tylko numer.

Odpowiedź serwera: `status` (`created`, `needs_choice`, `failed`), `kind`, `speech`, `question`, `options`, `requestId`,
`record` (`kind`, `id`, `title`, `url`).

## Wywołanie głosem: „Cześć Mavinci” zamiast „Hej Siri”

- **iPhone (iOS 18+)**: Skróty głosowe (Ustawienia → Dostępność) — własna fraza uruchamia skrót bez Siri; fraza jest
  uczona na głosie właściciela (3 powtórzenia), rozpoznawanie na telefonie. Zachowanie przy zablokowanym ekranie zależy od
  wersji iOS — sprawdzić; w razie potrzeby odblokować telefon.
- **Apple Watch**: własnej frazy nie da się ustawić (Skróty głosowe są na iPhonie, iPadzie i Macu). Na zegarku jedno
  naciśnięcie przycisku czynności albo komplikacja.
- **Siri**: słowa wywołania („Siri”, „Hej Siri”) nie da się zmienić, a Siri wciąż nie przyjmuje poleceń głosowych po
  polsku — „Hej Siri, Zapisz w Mavinci” działa tylko z Siri ustawioną na inny język i nie zawsze rozpozna polską nazwę.
  Treść wpisu i tak jest po polsku: dyktuje ją czynność „Podyktuj tekst” (język: polski), nie Siri.
- Aplikacja Mavinci nie może nasłuchiwać frazy w tle — iOS na to nie pozwala.

## Przykłady

- „Spotkanie w środę 16.12 od 12 do 13 w hotelu Omega z Janem Kowalskim”
- „Zadanie: wysłać ofertę do Hotelu Omega do piątku”
- „Zapytanie od Jana Kowalskiego z Hotelu Omega: konferencja 14 maja, 120 osób, nagłośnienie i ekran LED”
- „Zadanie z ostatnim numerem: oddzwonić jutro o 10”
