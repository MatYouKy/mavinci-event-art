# Karta pracownika — edycja sekcjami, zdjęcie, „Umowy i rozliczenia” (1.12.2026)

## Edycja sekcjami (CRM i Mac)

Jak karta sprzętu w Magazynie: **każda sekcja ma własne „Edytuj”**, a w edycji **„Anuluj” i „Zapisz”** — zapis obejmuje tylko
pola tej sekcji. Gdy edytowana jest jedna sekcja, „Edytuj” w pozostałych jest nieaktywne (najpierw zapisz albo anuluj).
Globalny przycisk „Edytuj” w pasku zniknął; trwałe usunięcie pracownika (administrator, cudzy profil) — w pasku CRM
(„Usuń pracownika”) i w menu „Więcej” na Macu.

| Sekcja | Pola | Kto edytuje |
|---|---|---|
| Informacje podstawowe | imię, nazwisko, pseudonim, e-mail, telefon, stanowisko; administrator: e-mail prywatny, powiadomienia, rola firmowa | „Zarządzanie pracownikami” albo własny profil |
| Adres | ulica, kod, miasto, region | jw. |
| Widoczność na stronie | wyświetlanie na /zespół, kolejność, bio, linki | administrator |
| Notatki | notatki (karta widoczna także pusta, „Brak notatek”) | „Zarządzanie pracownikami” albo własny profil |
| Tło (CRM) | kadr / zdjęcie tła nagłówka — „Edytuj tło” | „Zarządzanie pracownikami” |
| Wynagrodzenie i koszt pracy | sposób naliczania, kwota, netto/brutto, podstawa, wypłata, finansowanie | administrator, Personel — zarządzanie |

Dział i przełożony mają jak dotąd własne okno („Zmień dział i przełożonego…”).

Baza (RLS `employees`) pozwala zmieniać profil administratorowi i samemu pracownikowi. Gdy zapis nie zmieni wiersza (np. osoba
z „Zarządzaniem pracownikami” bez roli administratora zmienia cudzy profil), CRM i Mac pokazują komunikat zamiast cichego błędu.

## Zdjęcie pracownika

- **CRM:** ołówek przy zdjęciu i kliknięcie zdjęcia otwierają „Zdjęcie pracownika” (`AvatarEditorModal`) **bez trybu edycji** —
  dla „Zarządzania pracownikami” i na własnym profilu.
- **Mac (nowe):** ołówek przy zdjęciu w nagłówku karty → `EmployeePhotoSheet`: „Wybierz / Zmień zdjęcie…” (JPG, PNG, WebP, HEIC;
  zmniejszone do 2000 px), podgląd awatara (kółko) i kart strony (/zespół — kwadrat, główna — 3:4), przeciąganie zdjęcia
  i suwak powiększenia, „Przywróć kadr”. Zapis jak w CRM: plik w `site-images/employee-avatars`, `avatar_url`,
  `avatar_metadata` (desktop i mobile) i `team_page_metadata` (kadr strony bez `src`) — serwer: `saveEmployeePhoto`
  (`src/lib/native/teamPersonnel.ts`, operacja `photo` w `/bridge/native/v1/employees`).
- **Przeciągnij i upuść (u295):** plik ze zdjęciem z dysku (Finder, Eksplorator, pulpit) można upuścić gdziekolwiek na okno
  „Zdjęcie pracownika” — w CRM (`AvatarEditorModal`: podświetlenie „Upuść zdjęcie, aby je wczytać”, ta sama walidacja co
  „Wybierz zdjęcie…”: obraz do 25 MB; kilka plików — pierwsze zdjęcie; plik upuszczony obok okna nie otwiera się w karcie
  przeglądarki) i na Macu (`EmployeePhotoSheet`, `.onDrop(of: [.fileURL])` jak miniaturka stopki w „Kontach Email”).
  Przeciąganie zdjęcia w podglądzie nadal ustawia kadr (to gest wskaźnika, nie przeciąganie pliku).
- Telefon pokazuje zapisane zdjęcie i kadr awatara jak dotąd.
- **Kadr bez ucinania zdjęcia (u515):** kadr awatara (`translate(posX%, posY%) scale()`, % rozmiaru ramki) przesuwa zdjęcie,
  które wypełnia kółko jak „cover”, ale **nie jest do niego przycięte przed przesunięciem** — przesunięcie odsłania też części
  obcinane przez „cover” (np. czubek głowy na pionowym zdjęciu). Tak rysował już Mac (`EmployeeAvatarView`, `EmployeePhotoSheet`);
  CRM i telefon przycinały zdjęcie do kwadratu, więc kadr przesunięty w dół pokazywał pusty pas i ucięte czoło. Teraz:
  CRM — `FramedPhoto` / `AvatarPhoto` (`src/components/team/FramedPhoto.tsx`) w `EmployeeAvatar`, edytorze „Zdjęcie pracownika”,
  pasku strony (`Navbar`), opiekunie w strefie sprzedawcy, komunikatorze (lista rozmów, rozmowa, nowa rozmowa — z
  `avatar_metadata`), zadaniach eventu, oknach przypisania wiadomości i zapytania, harmonogramie zasobów, kreatorze eventu, trybie
  testowym i broszurze oferty technicznej (`useCurrentEmployee` pobiera `avatar_metadata`); telefon — `EmployeeAvatar`
  (proporcje zdjęcia po wczytaniu). Kadry, w których nic się nie odsłaniało, wyglądają jak dotąd; zapisanych kadrów nie zmieniamy.

## „Umowy i rozliczenia”

- **CRM:** karta **„Wynagrodzenie i koszt pracy”** (pensja miesięczna albo stawka godzinowa, porównanie kosztu UoP / zlecenia
  i dywidendy) przeniesiona z „Przeglądu” do tej zakładki, nad rejestr umów; edycja sekcją („Edytuj / Zapisz”).
  Pensję można też zapisać z podsumowania eventu („Zapisz jako wynagrodzenie w karcie pracownika” — `docs/event-settlement-costs.md`).
- **Kwota miesięczna rozliczana godzinowo** (CRM i Mac, migracja `20261210160000_monthly_pay_by_hours.sql`): „Sposób naliczania” →
  „Kwota miesięczna rozliczana godzinowo” (`employee_compensation.monthly_payout = 'hours'`), np. 6000 zł netto gotówką — stawka
  miesiąca = kwota ÷ wymiar godzin (`working_time_norm`: dni robocze × 8 h bez świąt), wypłata = godziny z ewidencji × stawka.
  Ewidencja godzin → „Rozlicz pracownika” podpowiada stawkę i kwotę za każdy miesiąc (`get_employee_time_settlement_preview` → `pay`),
  przy kilku miesiącach — „Rozlicz do końca: <miesiąc>”. Koszt pracy w podsumowaniu eventu bez zmian (pensja ÷ wymiar godzin).
- **Koszt dla spółki w „Rozlicz pracownika”** (u514, CRM i Mac, bez migracji): obok „Do wypłaty netto” — godziny × koszt godziny
  dla wpisanej stawki netto według „Wynagrodzenie i koszt pracy” (podstawa współpracy, gotówka / przelew, finansowanie):
  zlecenie / UoP — z ZUS i podatkami, „Zysk po CIT i dywidendzie” — z CIT i podatkiem od dywidendy, „Inna — ustalenia
  indywidualne” ze środków firmowych — równy wypłacie (`settlementCompanyCost` w `src/lib/personnel/compensation.ts`, jak koszt
  godzin w rozliczeniu eventu; Mac — `op=settlementCost`). Widać go tylko z dostępem do wynagrodzeń; bez „Wynagrodzenie i koszt
  pracy” pracownika — podpowiedź, co uzupełnić. Sposób wypłaty (gotówka / przelew) w opisie formularza też z tej karty.
- **Stawka umowy z wypłatą gotówką** (u514): w szczegółach umowy „Warunki wynagrodzenia” → „Podstawa” przy umowie ze sposobem
  wypłaty „Gotówka” (np. ustalenia ustne) — „Netto — gotówką na rękę” (domyślnie) albo „Brutto”; stawka w opisie: „30,00 zł netto
  na rękę (gotówka) · Za godzinę” (CRM i szczegóły umowy na Macu).
- **Mac (nowe, bez przekierowania do CRM):** `EmployeePersonnelView`
  - „Wynagrodzenie i koszt pracy” — podgląd, edycja sekcji, porównanie dla godzin w miesiącu (liczy serwer `compensationComparison`,
    także dla niezapisanego formularza), skróty „Ewidencja godzin” i (administrator) „Wspólne parametry kosztów”;
  - „Umowy pracowników i wykonawców” — umowy osoby (pracownik i jego karta w Personelu), filtry: rok, miesiąc, zawarte /
    obowiązujące, status, rodzaj; liczniki, zatwierdzone rozliczenia, wiersze z rodzajem, numerem, okresem, wartością
    (plan netto / brutto), wypłatami i statusem; **szczegóły umowy**: dane, stawki, wersje dokumentu, rozliczenia i wypłaty.
  - Dodanie umowy, zmiana stawek, utrwalenie dokumentu (PDF) i zatwierdzanie rozliczeń — kreator w CRM („Dodaj umowę w CRM”,
    „Otwórz w CRM” w szczegółach). Kolejny etap: kreator umowy na Macu.
- Dostęp jak w CRM: wynagrodzenie — administrator, Personel — podgląd / zarządzanie, własny podgląd; umowy — `personnel_can_access`
  albo własny profil (RLS Personelu).

## Konta email — kilka kont osobistych (u295)

- Pracownik może mieć **kilka kont osobistych** (np. dominika@mavinci.pl i kontakt@nastrojowo-event.pl) — baza nie miała
  ograniczenia, blokowały to tylko ekrany (edycja zawsze pierwszego konta).
- **CRM** (`EmployeeEmailAccountsTab`) i **Mac** (`EmployeeEmailAccountsView`), tylko administrator: „Dodaj konto” w nagłówku
  „Konta osobiste” zawsze dodaje kolejne konto; przy każdym koncie „Edytuj” (to konkretne konto) i „Odłącz” (z potwierdzeniem;
  `is_active = false` jak w Ustawieniach → Konta email — konto znika z Wiadomości i przestaje się synchronizować, pobrane
  wiadomości zostają).
- Ten sam adres nie może być drugim aktywnym kontem w CRM (wiadomości pobierałyby się dwa razy) — sprawdzane w CRM i na serwerze.
- Serwer dla Maca: `savePersonalAccount` (`src/lib/native/teamProfile.ts`) przyjmuje `accountId` (edycja tego konta osoby; bez
  niego — nowe konto; starsza aplikacja bez `accountId` z adresem istniejącego konta tej osoby edytuje to konto);
  `deactivatePersonalAccount` — operacja `personalAccountRemove` w `/bridge/native/v1/employees/profile` (administrator).
- Wysyłka i Wiadomości już obsługiwały kilka skrzynek: domyślna skrzynka nadawcy według `sendingAccountRank`
  (`src/lib/CRM/messages/sendingAccount.ts`), na telefonie lista skrzynek w Wiadomościach. Bez migracji.
