# Tablice (whiteboard) — u562

Wspólne rysowanie na spotkaniach: CRM w przeglądarce, aplikacja na Maca i tablet (aplikacja mobilna) na żywo.

## Jak to działa
- Edytor: [Excalidraw](https://github.com/excalidraw/excalidraw) (`@excalidraw/excalidraw` ^0.18, licencja MIT), polski język,
  ciemny motyw z kolorem marki. Komponent: `src/components/whiteboards/WhiteboardEditor.tsx`.
- Zapis: tabela `whiteboards` (elementy sceny jako JSON) i `whiteboard_files` (obrazy wklejone na tablicę, data URL do 3 MB),
  migracja `supabase/migrations/20261226220000_whiteboards.sql`. Zapis `whiteboard_save` scala elementy po wersji
  (`whiteboard_merge_elements`: wyższa `version`, przy równej mniejszy `versionNonce`) — zapisy z kilku urządzeń nic nie gubią.
- Na żywo: prywatny kanał Realtime `whiteboard:<id>` (polityki na `realtime.messages`, tylko osoby z dostępem do tablicy):
  - `elements` — elementy o zmienionej wersji (paczki co ~60 ms, do ~180 kB na wiadomość), odbiorca scala `whiteboardMerge`
    (`src/lib/whiteboards/whiteboardShared.ts`, test `tests/whiteboard-merge.test.mts`);
  - `hello` — nowa osoba prosi o bieżącą scenę, odpowiada jedna (najmniejszy klucz obecności);
  - `pointer` — kursory (co ~45 ms), `file` — nowy obraz, `title` — zmiana nazwy;
  - obecność (presence) — lista osób w nagłówku tablicy (komputer / Mac / tablet).
- Zapis do bazy co ~1,5 s po zmianie (najdalej 8 s), przy zamknięciu karty — od razu.

## Dostęp (`can_access_whiteboard`)
Autor; tablica zespołu (`visibility = 'team'`, domyślnie) — każdy aktywny pracownik; tablica prywatna — autor, organizator
i uczestnicy powiązanego spotkania, osoby widzące powiązany event; administrator. Każdy z dostępem może rysować. Usuwa
(archiwizuje) tylko autor.

## Miejsca
- CRM: menu „Tablice” (`/crm/whiteboards`, lista, nowa tablica), tablica na pełnym ekranie `/crm/whiteboards/<id>`;
  przycisk „Tablica” na stronie spotkania i w pasku akcji eventu (otwiera istniejącą tablicę spotkania/eventu albo tworzy nową).
- „Zadanie z karteczki”: zaznacz karteczkę / tekst → zadanie w CRM (API zadań; tablica eventu → zadanie eventu, inaczej
  firmowe), na karteczce zostaje link do zadania.
- Aplikacja mobilna (tablet): menu „Tablice” (`WhiteboardsScreen`), tablica na pełnym ekranie (`WhiteboardScreen` — WebView
  strony `/tablica/<id>?client=tablet`), przycisk „Tablica spotkania” w szczegółach spotkania. Rysik (Apple Pencil) działa
  w Excalidraw (tryb pióra włącza się sam).
- Mac: sekcja „Tablice” (`Whiteboards/WhiteboardsView.swift`), tablica w osobnym oknie (WKWebView, `/tablica/<id>?client=mac`),
  przycisk „Tablica spotkania” w szczegółach spotkania i „Tablica” w pasku karty eventu.
- Strona dla aplikacji `/tablica/<id>` (`src/app/(board)`): sesja w części `#s=` adresu — osobna sesja tego samego konta
  (`POST /bridge/native/v1/whiteboards op=session`, `createDeviceSession(…, { purpose: 'whiteboard' })`), żeby WebView nie
  odświeżał tokenów aplikacji (jednorazowe tokeny odświeżania).

## API `/bridge/native/v1/whiteboards`
GET `op=list[&meetingId|&eventId|&q]`, `links`, `board&id`, `file&id&fileId`;
POST `create {title?, visibility?, meetingId?, eventId?, reuse?}`, `save {id, elements, appState?}`,
`update {id, title?, visibility?, meetingId?, eventId?}`, `archive {id}`, `file {id, fileId, mimeType, dataURL}`, `session`.

## Wdrożenie
1. `yarn add @excalidraw/excalidraw@^0.18` (wpis jest już w `package.json` — wystarczy `yarn install`).
2. Migracja `20261226220000_whiteboards.sql`.
3. `yarn deploy`, `yarn build:mac`, nowa wersja aplikacji mobilnej.

## Ekrany TV (u564)
- Telewizor otwiera `/ekran` (`src/app/(board)/ekran`, `ScreenApp`): Sony Bravia (Android TV) — aplikacja `tv/android`
  (WebView, budowanie w Android Studio, opis w `tv/android/README.md`), Samsung (Tizen) — przeglądarka.
- Parowanie: ekran pokazuje kod (6 cyfr, 10 min) i QR → administrator w CRM „Ekrany TV” (`/crm/screens`) wpisuje kod i nazwę →
  ekran odbiera swój sekret (w bazie skrót) i klucz kanału. Odłączenie w CRM unieważnia sekret i klucz.
- Ekran nie ma konta: dane czyta serwer kluczem serwisowym (`/bridge/screen`: pairStart, pairStatus, ping, state, file) —
  tylko wybraną tablicę albo weekly (bez prywatnych spotkań i zadań).
- Tryby: tablica (Excalidraw tylko do oglądania; pokazuje ten sam obszar płótna co osoba, która ostatnio przybliżyła lub
  przesunęła tablicę — zdarzenie „view” z edytora; zanim ktoś ruszy widokiem, sam dopasowuje się do zawartości), weekly (`WeeklyTvView`), zegar.
- Na żywo: kanał `screen-live:<klucz>` (polityki dla `anon` i `authenticated`, tylko znany klucz sparowanego ekranu).
  Edytor tablicy przekazuje tam zmiany, obrazy i kursory, jeśli tablica jest na jakimś ekranie (`screensForBoard`, co 30 s
  i na sygnał „screens”), i odpowiada na „hello” ekranu pełną sceną; CRM wysyła „control” (przełączenie) i „weekly”
  (odświeżenie po zmianie w weekly). Ekran i tak sprawdza stan co 10 s.
- Przełączanie: „Pokaż na TV” w tablicy i w weekly (`ShowOnScreenButton`) albo w „Ekrany TV” (zegar / weekly / tablica).
- Bezpieczeństwo: `/ekran` może otworzyć każdy, ale bez sparowania widzi tylko kod — żadnych danych. Przy parowaniu CRM
  pokazuje urządzenie i adres ekranu (`op=preview`) i blokuje parowanie, gdy ekran jest w innej sieci niż administrator
  (podsunięty kod) — chyba że administrator potwierdzi. Limit 3 oczekujących kodów na adres. Opcjonalnie `SCREEN_ALLOWED_IPS`
  (np. `83.12.34.56, 10.0.0.*`) — strona ekranu działa wtedy tylko z sieci biura. Ostatni adres ekranu widać na liście.
- Migracja `20261226240000_display_screens.sql` (po migracjach tablic i weekly).

## Kształty: lista zadań, strzałki, wyrównanie (u565)
- **Lista zadań w kształcie**: zaznacz jeden kształt (prostokąt, elipsa, romb) → „Lista zadań”. Każdy wiersz to zadanie
  firmowe (bez przypisania — każdy może kliknąć „Biorę”); w oknie: odhaczanie, zapis/rezygnacja, otwarcie w CRM, odpięcie.
  Kształt trzyma identyfikatory w `customData.mavinciTasks`, tekst listy (☐/☑ i inicjały) to osobny element w grupie
  z kształtem (`customData.mavinciTaskListFor`), wewnątrz kształtu (kształt rośnie) albo pod nim, gdy kształt ma podpis.
  Stan zadań: `GET op=tasks&ids=` (dostęp jak w zadaniach); odświeżany po wejściu i co 45 s — zapisuje tylko osoba
  prowadząca (najmniejszy klucz obecności), żeby kilka osób nie nadpisywało tekstu.
- **Połącz**: 2+ zaznaczone kształty → strzałki →, ←, ↔ między kolejnymi (od lewej do prawej albo z góry na dół),
  przyklejone do kształtów (`startBinding`/`endBinding` + `boundElements`) — idą za kształtami przy przesuwaniu.
  Geometria: `src/lib/whiteboards/whiteboardShapes.ts`, testy `tests/whiteboard-shapes.test.mts`.
- **Linie wyrównania**: przyciąganie do obiektów Excalidraw (`objectsSnapModeEnabled`) domyślnie włączone; przycisk
  z magnesem albo Alt+S.

## Uprawnienia: edytuje administrator, reszta ogląda (u569)
- Migracja `20261227170000_whiteboard_members.sql`: tabela `whiteboard_members`, `can_access_whiteboard` = administrator,
  tablica „Wszyscy pracownicy” (`visibility = team`) albo osoba dodana; `can_edit_whiteboard` = administrator.
  Zakładanie, zmiany, zapis sceny, obrazy, usuwanie — tylko administrator. Kanał na żywo: obecność dla oglądających,
  wiadomości (zmiany, kursory) wysyła tylko edytujący.
- Tablica spotkania: przy zakładaniu uczestnicy spotkania (i autor spotkania) trafiają do osób tablicy.
- Edytor: `board.canEdit === false` → Excalidraw `viewModeEnabled`, bez wysyłania i zapisu, znaczek „Podgląd”;
  administrator — przycisk „Osoby” (Wybrane osoby / Wszyscy pracownicy, dodawanie i usuwanie, `POST op=member`).

## Kolejność rysowania i ochrona przed pętlą synchronizacji (u573)

- Excalidraw trzyma kolejność rysowania w `index` elementu (klucz ułamkowy, znaki `0-9A-Za-z`, porównanie bajtowe).
- Scalanie (`whiteboardMerge` w aplikacji, `whiteboard_merge_elements` w bazie) zawsze układa elementy po `index`
  (`whiteboardOrder`). Wcześniej zdalny element trafiał na lokalne miejsce w tablicy, Excalidraw nadawał mu nowy,
  dłuższy klucz i podbijał wersję, a druga otwarta kopia robiła to samo — pętla (tablica PIASTPOL: wersje ~2400,
  klucze 447 znaków).
- Klucz dłuższy niż 64 znaki (`WHITEBOARD_INDEX_MAX`) albo z innymi znakami jest odrzucany przy scalaniu, zapisie,
  odczycie tablicy i na ekranie TV — Excalidraw nadaje krótki od nowa.
- Edytor nie odsyła zmian, które Excalidraw zrobił sam w odpowiedzi na zdalną zmianę (`applyRemote` oznacza je jako
  wysłane) — żadna podobna poprawka nie może już krążyć między urządzeniami.
- Baza usuwa ślady usuniętych elementów starsze niż 30 dni (pole `updated`).
- Migracja `20261227210000_whiteboard_index_guard.sql` naprawia zapisane tablice (bez klucza, wersja +1).
- Test: `tests/whiteboard-merge.test.mts`.

## Ekrany TV — instrukcja i sygnał z serwera (u576)

- Instrukcja „Jak podłączyć ekran” (Sony Bravia — aplikacja `tv/android` albo przeglądarka; Samsung / LG — przeglądarka; Android TV,
  Fire TV, mini‑komputer w trybie kiosku; ustawienia i rozwiązywanie problemów): `src/lib/screens/screensHelp.ts`, okno „?” w CRM
  i na Macu.
- `screenSignal(liveKeys, event)` w `src/lib/screens/screens.server.ts` wysyła sygnał na kanał ekranu przez REST Realtime
  (klucz serwisowy) po `show` i `settings`; `signalWeeklyScreens()` — po zapisie weekly (kierunek, cele, kroki, notatki).
