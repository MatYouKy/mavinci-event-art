# Tryb testowy „widok jako”

Administrator może wejść w CRM (albo w portal sprzedawcy) oczami wybranej osoby i sprawdzić, co widzi, jakie ma funkcje
i czy działają — czy nie ma za dużych albo za małych uprawnień. Ustawienia → zakładka **„Tryb testowy”** (tylko
administrator). Migracje: `20261202100000_crm_test_mode.sql` i `20261202110000_test_mode_postgrest_tx.sql` (PostgREST
`db_tx_end = commit-allow-override` — bez tego Data API pomija `Prefer: tx=rollback` i zatwierdza zapis; serwer wykrywa to zapisem
próbnym i nie otwiera trybu).

## Karta pracownika na liście

Najechanie albo kliknięcie zdjęcia / nazwiska (CRM: popover `TestModePersonPopover`; Mac: popover `TestModePersonCard`; telefon:
rozwinięcie wiersza) — większe zdjęcie, dział, poziom dostępu, rola, przełożony, e-mail i telefon służbowy, ostatnia aktywność
i uprawnienia pracownika w grupach jak w edytorze uprawnień (`src/lib/permissionCatalog.ts`; Mac i telefon —
`GET /bridge/native/v1/permission-labels`), „Otwórz kartę pracownika” (`/crm/employees/<id>` w nowej karcie przeglądarki; Mac —
nowa karta okna z ekranem Zespołu; telefon — CRM w przeglądarce) i „Wejdź jako”. Dane: `test_mode_targets` (migracja
`20261202120000_test_mode_target_details.sql` — e-mail, telefon, kadrowanie zdjęcia, lista uprawnień, przełożony, ostatnia
aktywność; tylko administrator).

## Kogo można oglądać

- aktywnych pracowników z kontem logowania (bez administratorów i bez siebie),
- sprzedawców zewnętrznych z włączonym portalem (wejście prowadzi do `/seller`).

## Jak to działa

1. „Wejdź jako” (`POST /bridge/test-mode/start`): serwer CRM sprawdza administratora (`test_mode_prepare`), sprawdza, że
   baza naprawdę wycofuje zapisy próbne (`test_mode_probe` z `Prefer: tx=rollback` + `test_mode_probe_take`), otwiera w tle
   sesję wybranej osoby (link logowania wygenerowany na serwerze — **bez e-maila do osoby**) i zapisuje ją w bazie
   zaszyfrowaną (AES-GCM) kluczem z sekretu, który ma tylko przeglądarka administratora (`private.test_mode_sessions`).
2. Przeglądarka dostaje **sesję zastępczą** (ciasteczko sesji Supabase z kluczem zastępczym — bez prawdziwego klucza osoby),
   ciasteczko httpOnly `mavinci_test_key` (sesja i sekret) i czytelne `mavinci_test_mode` (kogo oglądamy). Sesja
   administratora jest zapisana (zaszyfrowana) do przywrócenia.
3. Klient Supabase w przeglądarce (`src/lib/supabase/browser.ts` → `browserConfig.ts`) wysyła zapytania do
   `/bridge/test-mode/sb/*`; serwer podstawia klucz osoby (`src/lib/testMode/session.server.ts`):
   - **odczyt** — jak u tej osoby (RLS, funkcje bazy, menu, zakładki, przyciski),
   - **zapis do bazy** — wykonany jako ta osoba i **wycofany** (`Prefer: tx=rollback, handling=strict`): baza sprawdza
     uprawnienia, walidacje i wyzwalacze, ale nic nie zostaje i osoba niczego nie zobaczy. Po odświeżeniu strony zmiany nie
     ma. Gdy baza nie potwierdzi wycofania (`Preference-Applied`), tryb zostaje natychmiast przerwany,
   - **pliki** (przesyłanie, przenoszenie, usuwanie), **funkcje Edge** i **zmiany konta** (hasło, e-mail) — zablokowane
     z komunikatem; podgląd plików (podpisane adresy, lista) działa,
   - powiadomienia na żywo (Realtime) w trybie testowym nie działają.
4. Strony renderowane na serwerze i trasy serwera CRM używają tej samej tożsamości (`createSupabaseServerClient`,
   `src/lib/server.ts`, `requestSupabaseClient`, `bridgeUserClient`, `requireSessionEmployee`, `nativeContext`, trasy
   sprzedawcy `/bridge/seller/offers/[id]` i `/bridge/seller/catalog/[id]/configuration`).
5. `src/middleware.ts`: w trybie testowym serwer CRM nie wykonuje operacji zapisujących — trasy `/bridge/*` innymi metodami
   niż GET i akcje serwera Next zwracają 423 („Tryb testowy: ta operacja serwera jest wyłączona…”), bo mogłyby wysłać e-mail,
   wystawić dokument (KSeF) albo zapisać plik naprawdę.
   Odczyty, które CRM robi w tle, idą metodą GET, więc działają też w trybie testowym — np. odświeżenie listy eventów
   (`GET /bridge/events/page-snapshot`, dotąd akcja serwera). Synchronizacja przeczytanych wiadomości ze skrzynką
   (`sync-email-read-state`, funkcja serwera — zapis) w trybie testowym nie rusza.
6. **„Wyjdź z trybu”** — pasek zawsze na środku u góry (CRM i portal sprzedawcy, `TestModeBar`): `POST /bridge/test-mode/exit`
   unieważnia sesję osoby (`auth.sessions`, tylko ta jedna — jej prawdziwe logowania zostają), usuwa dane zaszyfrowane
   i przywraca sesję administratora. Wylogowanie w trybie testowym działa jak wyjście. Inne karty przeglądarki przeładowują
   się same po wejściu w tryb i po wyjściu.

Tryb kończy się sam po 8 godzinach (`test_mode_close_expired` przy kolejnym wejściu). Każde wejście zostaje w dzienniku
(Ustawienia → „Tryb testowy” → „Dziennik wejść”: kto, kogo, kiedy, jak zakończono). Administrator ma jedną sesję testową naraz
(nowe wejście — także na Macu — kończy poprzednią).

### Sesja zakończona na innym urządzeniu albo po 8 godzinach (przeglądarka)

- Zastąpiona sesja („Zastąpiona nowym wejściem”) nie obsługuje już zapytań, ale jej dane zaszyfrowane zostają na dobę — jak po
  wygaśnięciu (migracja `20261210150000_test_mode_restore_after_replace.sql`; dotąd `test_mode_open` kasował je od razu, a z nimi
  kopię sesji administratora). „Wyjdź z trybu” w tamtej przeglądarce przywraca więc administratora.
- Pasek trybu (`TestModeBar`) sprawdza przy powrocie do karty i co minutę `GET /bridge/test-mode/status`; gdy sesja już się
  skończyła, sam wychodzi z trybu (administrator albo strona logowania).
- Strona logowania najpierw wywołuje `POST /bridge/test-mode/exit` z `{ ifActive: true }`: bez ciasteczek trybu nic się nie dzieje,
  z ciasteczkami — wyjście z trybu i pełne przeładowanie (administrator albo czysta strona logowania z informacją „Tryb testowy
  został zakończony”). Dotąd pozostawione ciasteczka kierowały logowanie przez serwer trybu i kończyło się ono błędem
  „Sesja testowa nie istnieje albo została zakończona”.

## Wyjątek: przyjęcie eventu do magazynu przez administratora

W trybie testowym zapis jest wycofywany — z jednym wyjątkiem, który ma się wykonać naprawdę: administrator, oglądając widok
pracownika magazynu, może **przyjąć event do magazynu** (krok „Przyjęcie w magazynie”, przycisk „Przyjmij do magazynu…”).
Musi wskazać pracownika magazynu, który poprowadzi przygotowanie (opiekun przygotowania). Przyjęcie zapisuje się na
**administratora** („Przyjął: <administrator>”), nie na oglądaną osobę, i nie zostawia śladu wejścia w jej widok — dla
pracowników to zwykłe przyjęcie przez administratora (to samo jest w karcie eventu poza trybem testowym:
`accept_warehouse_event_for`).
- `POST /bridge/test-mode/admin-action` (`src/app/bridge/test-mode/admin-action/route.ts`; przeglądarka — ciasteczko
  `mavinci_test_key` i ta sama strona, Mac i telefon — klucz zastępczy w `Authorization`): `{op: 'warehouseCandidates', eventId}`
  → pracownicy magazynu do wyboru, `{op: 'warehouseAcceptFor', eventId, caretakerId}` → przyjęcie.
- Serwer wywołuje kluczem serwisowym `test_mode_warehouse_intake_candidates` / `test_mode_accept_warehouse_event_for`
  (migracja `20261203100000_event_steps_relay.sql`, tylko klucz serwisowy); baza sprawdza, że sesja testowa jest otwarta,
  nie wygasła i należy do administratora (`private.test_mode_session_admin`), i wykonuje przyjęcie w imieniu tego administratora.
- Inne zapisy w trybie testowym bez zmian (wycofane albo zablokowane).

## Tryb testera portalu sprzedawcy (u482)

Pracownicy testują portal hotelu bez logowania na „fałszywych” sprzedawców. Sprzedawcy → przycisk **„Tryb testera”**
(`SellerTesterPanel`) → „Wejdź do portalu” przy koncie testowym. Migracja `20261212350000_seller_quick_quote_and_tester.sql`.

- **Kto**: administrator, uprawnienie „Strefa sprzedawcy — tryb testera” (`presentations_seller_test`) albo tworzenie /
  zarządzanie ofertami (`offers_create`, `offers_manage`) — `private.seller_tester_employee`. Bez prawa przycisk się nie pokazuje.
- **Na kogo**: tylko sprzedawców oznaczonych przez administratora jako **konto testowe** (`seller_test_accounts`, osobna tabela —
  zmiana profilu sprzedawcy przelicza prowizje), aktywnych, z włączonym portalem i kontem logowania. Oznaczanie: w tym samym
  oknie, „Oznacz jako testowe” / „Zdejmij oznaczenie” (`set_seller_test_account`, tylko administrator), lista:
  `get_seller_tester_state()`.
- **Sesja**: ten sam mechanizm co „widok jako” (sesja w tle, klucz zastępczy, `private.test_mode_sessions`), rodzaj `tester`
  (`test_mode_prepare` / `test_mode_open` sprawdzają prawo testera i oznaczenie konta). Pasek „Tryb testera · konto: … · zmiany
  zapisują się na koncie testowym”, „Wyjdź z trybu” wraca do `/crm/salespeople?tester=1`. Jedna sesja na pracownika; kilka osób
  może testować to samo konto naraz. 8 godzin. Wpis w dzienniku wejść (Ustawienia → „Tryb testowy”, oznaczenie „tryb testera”).
- **Zapis jest prawdziwy** (konto testowe): baza i pliki bez wycofania (`testModeDecision(…, 'tester')`), trasy portalu
  z zapisem — PDF oferty i konfigurator (`/bridge/seller/offers/*`, `/bridge/seller/catalog/*`) — przepuszcza middleware po
  ciasteczku trybu, a same trasy sprawdzają rodzaj sesji w bazie (`assertTestModeServerWrite`): „widok jako” administratora
  dostaje tam nadal 423. Zablokowane: funkcje Edge (e-maile), zmiana hasła i danych konta, pozostałe zapisy serwera CRM.
  Bez sprawdzania wycofania przy wejściu (nie jest potrzebne).
- Oferty konta testowego trafiają do jego opiekuna jak każde inne — ustaw opiekunem osobę, która testuje także stronę opiekuna.
- Mac i telefon: nie dotyczy (portal sprzedawcy jest w przeglądarce; `/bridge/test-mode/start` z kluczem w nagłówku odrzuca
  rodzaj `tester`).

## Aplikacja na Maca

Ustawienia (⌘,) → „Tryb testowy” (tylko administrator, tylko pracownicy — widok portalu sprzedawcy sprawdza się w przeglądarce).
Opis aplikacji: `desktop/mac/README.md` („Tryb testowy „widok jako””).
1. `POST /bridge/test-mode/start` z `Authorization: Bearer <klucz administratora>` (bez ciasteczek): ta sama kontrola i to samo
   otwarcie sesji co w przeglądarce (`openTestSessionFor`); odpowiedź `{id, label, proxy, expires_at, session}` — sesja zastępcza.
2. Aplikacja łączy się z bazą przez `/bridge/test-mode/sb` kluczem zastępczym (nagłówek `Authorization`; odświeżenie sesji —
   pole `refresh_token` w `/auth/v1/token`): odczyt jak u osoby, zapis wycofany, pliki / funkcje Edge / zmiany konta zablokowane.
3. Natywne API (`/bridge/native/v1/*`) z kluczem zastępczym działa w imieniu osoby (`nativeContext` → `testModeFetch`).
   `src/middleware.ts` przepuszcza GET i — z metod zapisujących — tylko odczyty wysyłane metodą POST
   (`testModeNativeReadAllowed` w `src/lib/testMode/shared.ts`: `sync`, `sync/items`, `op=items` sekcji, treści poczty,
   adresy obrazów broszur); resztę zwraca jako 423. Drugi raz sprawdza to `readJson` (`src/lib/native/auth.ts`). Nowy odczyt
   wysyłany metodą POST trzeba dopisać do listy — inaczej w trybie testowym będzie „operacja wyłączona”.
4. `POST /bridge/test-mode/exit` z kluczem zastępczym — koniec sesji testowej; sesję administratora aplikacja trzyma u siebie.

## Telefon

Ustawienia → „Tryb testowy” (tylko administrator, tylko pracownicy): „Wybierz pracownika” — działy, wyszukiwarka, poziom dostępu
i liczba uprawnień, „Wejdź jako”, dziennik wejść; sprzedawcy zewnętrzni — „Otwórz w przeglądarce”
(`mobile/src/components/TestModeSection.tsx`).
1. Wejście (`mobile/src/lib/testModeApi.ts`): `/bridge/test-mode/start` kluczem administratora (jak Mac); sesja administratora
   i stan trybu zapisane na telefonie (`mobile/src/lib/testMode.ts`), sesja zastępcza ustawiona w kliencie Supabase.
2. Klient Supabase (`mobile/src/lib/supabase.ts`, `global.fetch` = `testModeFetch`) wysyła w trybie zapytania do bazy, plików,
   logowania i funkcji na `/bridge/test-mode/sb` (odświeżenie sesji zastępczej też). Natywne API — kluczem zastępczym wprost
   (ta sama lista odczytów POST co na Macu). Realtime nie przyjmuje klucza zastępczego — powiadomienia na żywo nie działają.
3. Telefon administratora bez zmian: bez rejestracji powiadomień push dla oglądanej osoby, bez sprzątania przypomnień
   o spotkaniach, bez synchronizacji kontaktów, bez zmiany motywu, „Mavinci” w Plikach i widżety zostają przy sesji
   administratora; komunikator nie wysyła powiadomień push.
4. Pasek „Tryb testowy · … · Wyjdź z trybu” zawsze na górze, na środku ekranu (`mobile/src/components/TestModeBanner.tsx`).
   Wyjście (pasek, Ustawienia, „Wyloguj”, a także odrzucone odświeżenie sesji zastępczej — sesja wygasła albo została zakończona),
   po kolei: `/bridge/test-mode/exit` kończy sesję testową (czekamy najwyżej 8 s), zapytania znów do Supabase, wraca sesja
   administratora zapisana przy wejściu (odświeżona, gdy wygasła). Gdy nie da się jej przywrócić — wylogowanie i ekran logowania
   („Sesja administratora wygasła w tym czasie — zaloguj się ponownie”); bez sieci — tryb zostaje, „Spróbuj ponownie”.
   Tryb przetrwa ponowne uruchomienie aplikacji (stan z telefonu).
5. Dokąd idzie zapytanie do Supabase, decyduje sam klucz w zapytaniu (`isTestModeToken`, `mobile/src/lib/testMode.ts`): klucz
   zastępczy (`…mavinci-test`, także `refresh_token` w treści odświeżenia) — zawsze przez serwer CRM, prawdziwy klucz — zawsze prosto
   do Supabase. Dotąd decydował stan w pamięci, więc przy podmianie sesji klucz administratora mógł trafić na serwer trybu
   („Tryb testowy nie jest włączony”) i wyjście kończyło się kontem bez profilu („Użytkownik”).
6. Sesja z kluczem zastępczym bez trwającego trybu (np. aplikacja zamknięta w trakcie wyjścia) — `AuthContext` wylogowuje
   lokalnie (ekran logowania) zamiast pokazywać konto bez profilu.

## Uwagi

- Wejście ustawia osobie „ostatnie logowanie” (Supabase Auth) i może unieważnić niewykorzystany link logowania albo zmiany
  hasła wysłany jej wcześniej e-mailem (Supabase wydaje nowy jednorazowy link).
- Na Macu i w telefonie tryb obejmuje tylko pracowników (portal sprzedawcy — przeglądarka).
- Funkcje bazy (`test_mode_prepare`, `_open`, `_get`, `_store`, `_touch`, `_close`, `_close_expired`, `_probe`,
  `_probe_take`) — tylko klucz serwisowy; `test_mode_targets`, `test_mode_history` — tylko administrator.
