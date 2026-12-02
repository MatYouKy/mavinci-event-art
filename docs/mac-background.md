# Mac: praca w tle — jak OneDrive

Aplikacja na Maca działa cały czas, także bez okna: synchronizuje dane, przyjmuje wiadomości z komunikatora, obsługuje
„Mavinci” w Finderze i wysyła pliki na Dysk. Startuje razem z systemem. Opis dla użytkownika: `desktop/mac/README.md`
(„Praca w tle — jak OneDrive”). Kod: `desktop/mac/Sources/Mavinci/Finder/BackgroundMode.swift`.

## Zachowanie

| Sytuacja | Co się dzieje |
| --- | --- |
| Pierwsze uruchomienie z folderu Aplikacje | „Uruchamiaj przy logowaniu” włącza się samo (raz; `SMAppService.mainApp`). Wyłączenie na pasku menu zostaje. |
| Logowanie do macOS | Mavinci startuje w tle: bez okna, bez ikony w Docku; sesja z pęku kluczy; sygnet na pasku menu. |
| Zamknięcie ostatniego okna | Aplikacja zostaje na pasku menu, ikona w Docku znika. Okno wraca z tym samym widokiem („Otwórz Mavinci”, kliknięcie w Aplikacjach). |
| Bez okna | Dane co ~5 min (po wybudzeniu — od razu), sygnał zmian dla Findera co 5 min, komunikator i aktualizacje bez zmian. |
| Wysyłka na Dysk, okno zamknięte | Wysyłka trwa (obszar okna zostaje w pamięci do końca), postęp i „Przerwij wysyłkę” na pasku menu, wynik w powiadomieniu macOS. |
| ⌘Q w trakcie wysyłki | Pytanie: „Wysyłaj w tle” (domyślne — zamyka okna), „Zakończ”, „Anuluj”. |
| Zakończenie / wylogowanie z macOS / restart / aktualizacja w trakcie wysyłki | Kolejka zapisana na Macu, plik w drodze wycofany na serwerze (`cancelUpload`); po ponownym uruchomieniu wysyłka rusza dalej. |
| „Przerwij wysyłkę”, wylogowanie z Mavinci | Kolejka na Macu czyszczona — nic nie wznawia się po ponownym uruchomieniu. |

## Elementy

- `BackgroundMode.launchedAtLogin` — Apple Event `kAEOpenApplication` z `keyAELaunchedAsLogInItem` (odczyt
  w `applicationDidFinishLaunching`). Start w tle: `.accessory`, pierwsze okno pierwszego obszaru zamyka się przy podpięciu
  (`Workspace.attach` → `takeLaunchWindow`, wcześniej `alphaValue = 0` w `WorkspaceWindowReader`), `LaunchFullScreen` czeka
  na okno otwarte przez użytkownika. Odtwarzanie sesji w oknie działa w osobnym zadaniu — zamknięcie okna go nie przerywa.
- Ikona w Docku: `updateDock()` po `didBecomeKey` / `didBecomeMain` / `didDeminiaturize` i 0,4 s po `willClose` — `.regular`,
  gdy jest widoczne (albo zminimalizowane) okno z paskiem tytułu, inaczej `.accessory`. Ukryta aplikacja (⌘H) zostaje w Docku.
- Pętla w tle (`start`, co 30 s, od `WorkspaceHub.init`): sesja z pęku kluczy (gdy okno zamknęło się przed jej odtworzeniem),
  `chat.start()`, `updater.start()`, `materials.resumePendingUploads()`, `FinderDomain.signal()` co 5 min,
  `refreshIfIdle(after: 270)` bez okna pierwszego obszaru. Tryb testowy — bez pracy w tle.
- `keepUploading` (`Workspace.shutdown`) — obszar zamkniętego okna kolejnego obszaru zostaje w pamięci, dopóki wysyła
  (+30 s na odświeżenie i komunikat). Wylogowanie i tryb testowy przerywają te wysyłki (`cancelKeptUploads`).
- `BackgroundActivity` — postęp wysyłek ze wszystkich magazynów Materiałów (co 1 s) i nieprzeczytane w komunikatorze;
  sygnet `MenuBarSignet.uploading` / `.unread`, pozycje w `MenuBarActivityItems`.
- `MaterialsUploadJournal` — `SealedFile` `materials-uploads-<przestrzeń konta>`: plik w drodze i kolejka ze wszystkich okien
  (zapis 0,6 s po zmianie, od razu przy zamykaniu — `freeze`). Kopie z przeciągania (katalog tymczasowy) nie są usuwane
  przy zamykaniu, żeby dało się je wysłać po ponownym uruchomieniu.

## Do sprawdzenia po wdrożeniu

1. Zainstalowana wersja w Aplikacjach → pasek menu: „Uruchamiaj przy logowaniu” zaznaczone; Ustawienia systemowe → Ogólne →
   Rzeczy otwierane podczas logowania — Mavinci na liście.
2. Wyloguj się z macOS i zaloguj: brak okna i ikony w Docku, sygnet na pasku menu, „Połączono · …”; po chwili wiadomość
   na komunikatorze daje powiadomienie. „Otwórz Mavinci” — okno (pełny ekran, jeśli włączony), ikona w Docku.
3. Zamknij okno: ikona w Docku znika, sygnet zostaje; kliknięcie Mavinci w Aplikacjach otwiera okno z poprzednim widokiem.
4. Materiały → wgraj kilkadziesiąt plików, zamknij okno: na pasku menu „Wysyłanie na Dysk: x z y”, sygnet ze strzałką;
   po końcu — powiadomienie „Wysyłka na Dysk zakończona”.
5. W trakcie wysyłki ⌘Q → „Zakończ”; uruchom ponownie: „Wznowiono wysyłkę na Dysk…”, pliki dochodzą bez „(2)” w nazwach.
6. W trakcie wysyłki ⌘Q → „Wysyłaj w tle”: okna się zamykają, wysyłka trwa. „Przerwij wysyłkę” na pasku menu — koniec,
   po ponownym uruchomieniu nic się nie wznawia.

Telefon / tablet: bez zmian — aplikacja mobilna działa w tle według zasad iOS / Androida (powiadomienia push z serwera).
