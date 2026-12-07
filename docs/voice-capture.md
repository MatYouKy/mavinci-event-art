# Szybki wpis głosem: spotkanie, zadanie, zapytanie (u354)

Dyktujesz jedno zdanie — CRM rozpoznaje, czy to **spotkanie**, **zadanie** czy **zapytanie**, zapisuje wpis i odpowiada
zdaniem potwierdzenia. Szczegóły można dopisać później.

## Gdzie

- **Aplikacja Mavinci na Apple Watch** (u362, watchOS 10+): ikona Mavinci na zegarku i komplikacja z sygnetem na tarczy;
  „Powiedz” albo Spotkanie / Zadanie / Zapytanie → dyktowanie → zapis; niżej (koronka) najbliższe eventy i Twoje spotkania
  (u365). Łączy się sama z kontem zalogowanym w aplikacji na iPhonie (szczegóły niżej).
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
     z transkrypcją i powiązaniem (kontakt, zapytanie z ostatniej rozmowy). **Osoby w zadaniu** (u359): „dodaj do zadania
     Mariusza Jeglińskiego”, „przypisz Mariusza”, „dla Mariusza” — AI zna imiona aktywnych pracowników, serwer dopasowuje
     osobę jednoznacznie (imię i nazwisko, odmiana, samo imię albo pseudonim, gdy pasuje jedna osoba). Zadanie z innymi
     osobami jest zadaniem firmowym (jak w „Zadaniach” w CRM; Ty jako właściciel i przypisany), wymaga prawa tworzenia
     zadań (administrator, „Zadania — tworzenie” albo „Zadania — zarządzanie”). Osoba nieznaleziona albo niejednoznaczna —
     zadanie zapisuje się bez niej, a odpowiedź i opis mówią, kogo dodać w aplikacji. Powiadomienie w CRM — zawsze; push
     na telefon — przy wpisie z aplikacji (skrót Siri nie ma sesji potrzebnej do pushu);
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

## Aplikacja Mavinci na Apple Watch (u362)

- **Na zegarku** (`mobile/watch/MavinciWatch`, SwiftUI): nagłówek MAVINCI, przycisk „Powiedz” (rodzaj rozpozna serwer) i trzy
  przyciski — Spotkanie, Zadanie, Zapytanie (dopisują to słowo na początku wypowiedzi). Każdy otwiera systemowe pole tekstu
  z dyktowaniem; po zatwierdzeniu „Zapisuję…”, potem zdanie potwierdzenia z wibracją albo wybór terminu (jak w skrócie).
  Zapis: `POST /bridge/public/voice` z kluczem i nagłówkiem `x-mavinci-client: watch` — w opisie wpisu „Dodano głosem
  (Apple Watch)”, w dzienniku źródło `shortcut` z `parsed.via = 'watch'` (bez migracji).
- **Eventy i spotkania** (u365, `AgendaViews.swift`, `WatchAgenda.swift`, `WatchSession.swift`): strony pod „Zapisz”
  (koronka albo przesunięcie w pionie) — „Eventy”: trwające i na 30 dni, „Spotkania”: Twoje (autor albo uczestnik) na
  14 dni; pogrupowane według dnia („Trwa”, „Dziś”, „Jutro”, „środa, 26.11”), dotknięcie — szczegóły (termin, miejsce,
  klient, kategoria, etap; przy spotkaniu — organizator, uczestnicy, odpowiedź). Dane jak widżety Mavinci
  (`/bridge/native/v1/widgets?op=events|meetings`) z osobną sesją zegarka (`/bridge/native/v1/device-session`, jak
  rozszerzenie Plików) — uprawnienia jak w CRM. Zegarek odświeża sesję sam; ten sam kontekst dostarczony ponownie nie
  nadpisuje odświeżonej sesji (`linkId`). Ostatnia lista zostaje na zegarku — bez internetu „Bez połączenia · dane z …”.
  Sesja unieważniona — zegarek prosi iPhone'a o nowe połączenie; odłączenie — sesja wylogowana.
- **Komplikacje** (`mobile/watch/MavinciWatchWidgets`, WidgetKit): okrągła, narożna, prostokątna (też w Smart Stacku)
  i w linii. **„Mavinci — mów”** (rodzaj `MavinciCapture` — ta sama, którą ustawiono na tarczy wcześniej, więc po
  aktualizacji działa sama): sygnet z mikrofonem, dotknięcie otwiera aplikację od razu w nagrywaniu (`mavinciwatch://nagraj`,
  u394 — niżej). **„Mavinci”** (`MavinciOpen`): sam sygnet, otwiera aplikację (Zapisz, Eventy, Spotkania). Na tarczy:
  przytrzymaj tarczę → Edytuj → Komplikacje → Mavinci — mów albo Mavinci.
- **„Stuknij i mów”** (u394): komplikacja „Mavinci — mów” albo przycisk „Mów” → wibracja i nagrywanie od razu
  (`WatchRecorder.swift`: AAC 16 kHz mono, ok. 4 KB/s; gdy koder zawiedzie — WAV). Koniec sam: po wypowiedzi 1,6 s ciszy
  (cisza liczona względem szumu tła z ostatnich 4 s — działa też w jadącym samochodzie), bez wypowiedzi przez 8 s —
  „Nie usłyszałem”, najdłużej 90 s; „Gotowe” kończy od razu, „Anuluj” — bez zapisu. Nagranie idzie na
  `POST /bridge/public/voice/audio` (klucz zegarka, `Content-Type: audio/mp4`, do 8 MB): limity jak dla wpisu głosem
  (przed rozpoznaniem), rozpoznanie mowy po polsku (`voiceTranscribe`: OpenAI `gpt-transcribe` z podpowiedziami — rodzaje
  wpisów i imiona pracowników; `OPENAI_TRANSCRIBE_MODEL` zmienia model, odrzucony model — raz `gpt-4o-mini-transcribe`),
  potem to samo co tekst (`voiceCapture`: rodzaj, termin, zapis). Odpowiedź jak `/bridge/public/voice` i `transcript`.
  Na zegarku: wibracja, zdanie potwierdzenia, „Usłyszałem: …” i — gdy włączone „Czytaj na głos” (przełącznik na stronie
  „Zapisz”, domyślnie włączony) — potwierdzenie odczytane głosem po polsku (np. w samochodzie). Pytanie o termin — wybór
  na ekranie (`/bridge/public/voice` z `option`). Bez połączenia albo przy chwilowym błędzie serwera nagranie czeka na
  zegarku — „Wyślij ponownie”. Pierwsze nagranie — systemowe pytanie o mikrofon. Przyciski Spotkanie / Zadanie / Zapytanie
  zostają (systemowe dyktowanie z wybranym rodzajem).
- **Połączenie z kontem**: zegarek się nie loguje. Zalogowana aplikacja na iPhonie (`src/lib/watchLink.ts`, przy każdym
  otwarciu) — gdy Mavinci jest na zegarku, a zegarek nie ma klucza tego konta albo prosi o nowy — tworzy klucz
  „Apple Watch” (widoczny na liście kluczy w CRM, na Macu i w telefonie), wyłącza poprzednie klucze zegarka i przekazuje
  nowy przez WatchConnectivity (`modules/mavinci-watch`, kontekst aplikacji — dostarczany także po instalacji aplikacji
  na zegarku). Zegarek trzyma klucz w pęku kluczy. Klucz odrzucony przez serwer (401) — zegarek go usuwa i prosi
  iPhone'a o nowy (`transferUserInfo`). Ustawienia telefonu → „Siri i Apple Watch”: stan zegarka, „Połącz zegarek”,
  „Odłącz zegarek” (wyłącza klucz i łączenie samo do ponownego „Połącz zegarek”). Wylogowanie na iPhonie wyłącza klucz
  i odłącza zegarek; po zalogowaniu zegarek połączy się sam. Tryb testowy — bez zmian na zegarku.
- **Instalacja**: aplikacja na zegarek jest częścią aplikacji Mavinci na iPhone'a (nowa wersja — EAS Build, aktualizacja
  OTA jej nie doda). Z „Automatyczną instalacją aplikacji” (aplikacja Watch na iPhonie → Ogólne) pojawia się na zegarku
  sama; inaczej: aplikacja Watch → Mavinci → Instaluj.
- **Budowanie**: `mobile/plugins/withMavinciWatch.js` — cele `MavinciWatch` (watchOS 10, `com.mavinci.crm.watchkitapp`,
  osadzony w „Embed Watch Content”) i `MavinciWatchWidgets` (`com.mavinci.crm.watchkitapp.widgets`), ikona — ikona
  aplikacji zmniejszona do koła tarczy, krój MBF Atom, wersja i numer kompilacji z Info.plist aplikacji na iPhone'a
  (faza skryptu), profile EAS (`appExtensions`). W App Store Connect przed wysłaniem do recenzji potrzebne są zrzuty ekranu
  z zegarka (TestFlight — bez nich).
- Przycisk czynności (Ultra) i fraza „Cześć Mavinci” na iPhonie — skrót „Zapisz w Mavinci” (niżej).

## Przykłady

- „Spotkanie w środę 16.12 od 12 do 13 w hotelu Omega z Janem Kowalskim”
- „Zadanie: wysłać ofertę do Hotelu Omega do piątku”
- „Zapytanie od Jana Kowalskiego z Hotelu Omega: konferencja 14 maja, 120 osób, nagłośnienie i ekran LED”
- „Zadanie z ostatnim numerem: oddzwonić jutro o 10”
- „Zadanie: przygotować sprzęt na piątek, dodaj do zadania Mariusza Jeglińskiego”

## Poprawki

- u394: „Stuknij i mów” na zegarku — komplikacja zaczyna nagrywanie od razu, zapis po chwili ciszy (wcześniej komplikacja
  otwierała ekran wyboru i systemowe dyktowanie wymagało kilku stuknięć).
- u365: eventy i spotkania na zegarku (osobna sesja zegarka).
- u362: aplikacja Mavinci na Apple Watch i komplikacja (wcześniej zegarek miał tylko skrót do zbudowania ręcznie).
- u359: zadania głosem nie zapisywały się (`priority` w `tasks` ma typ `task_priority`) — migracja
  `20261212120000_voice_task_assignees.sql`; tamże osoby w zadaniu i odporne na puste role sprawdzenie uprawnień zapytania.
