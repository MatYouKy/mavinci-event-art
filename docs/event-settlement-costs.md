# Podsumowanie eventu — koszty (faktury, paliwo, ekipa, podwykonawcy, gotówka)

Podsumowanie eventu (CRM: zakładka „Podsumowanie”, Mac: „Rozliczenie”, telefon: „Podsumowanie”) liczy baza:
`private.event_settlement_auto_lines` (pozycje automatyczne) i `private.event_settlement_compute` (korekty, sumy, prowizje).
Koszty netto zmniejszają zysk, od którego liczą się **prowizja sprzedawcy zewnętrznego** (podstawa = zysk po koszcie jego
prowizji) i **prowizja pracownika-sprzedawcy** (udział × stawka × zysk netto po prowizjach zewnętrznych) — każda nowa pozycja
kosztu od razu zmienia obie kwoty w podsumowaniu i w ewidencji prowizji (prognoza do zatwierdzenia).

## Etap 1 — faktury kosztowe (30.11.2026, migracja `20261204100000_event_cost_invoice_candidates.sql`)

- **Event marki bez NIP** (np. Event Rulers): faktury kosztowe są zapisane na działalności (firma z NIP, np. Mavinci), więc
  „Dodaj fakturę kosztową” pokazuje faktury wszystkich działalności (wcześniej — żadnej faktury z KSeF, a przypisanie kończyło
  się błędem). Event działalności — tylko jej faktury, jak dotąd. Koszt z faktury przypisanej do eventu marki należy do
  działalności z faktury (`private.event_cost_company`).
- **Wyszukiwanie** po numerze, sprzedawcy, NIP, pozycji faktury i **kwocie** („1234,56”, „1 234.56”): brutto, netto albo kwota
  jeszcze do przypisania (±0,01 zł).
- **„Pokaż więcej faktur”** — lista rośnie po 30, najwyżej 300 (CRM, Mac).
- **„Dodaj dokument spoza KSeF”** w tym samym oknie: CRM — formularz `InvoiceFormModal` (plik, skaner, odczyt AI, duplikaty),
  Mac — okno „Dodaj dokument spoza KSeF” (plik, skaner, iPhone, odczyt AI, duplikaty). Zapisany dokument trafia do
  „Wszystkich dokumentów” i od razu wraca do przypisania (część brutto, rodzaj kosztu, nazwa) — po „Przypisz fakturę” jest
  kosztem eventu.

## Etapy 2–4 — koszty liczone z danych eventu (30.11.2026, migracja `20261204110000_event_settlement_auto_costs.sql`)

Nowe pozycje automatyczne (`private.event_settlement_logistics_lines`, `…_subcontractor_lines`, `…_crew_lines`, dołączone
w `event_settlement_auto_lines`). Każdą można wyłączyć z powodem albo poprawić kwotę netto (niższy koszt — z powodem).
Kwota źródłowa zmieniona po korekcie (np. nowy przebieg auta) wymaga ponownego potwierdzenia, jak dotąd.

### Logistyka (koszty bezpośrednie)
- **Paliwo** (`vehicle`, jedna pozycja na pojazd z zakładki Logistyka): szacunek z logistyki (trasa × spalanie × cena,
  brutto) przeliczony na faktycznie przejechane km — licznik przy wydaniu / zdaniu auta albo wpisany dystans.
  Bez szacunku: km × spalanie z karty auta × cena z tankowań (to auto, a bez niego to samo paliwo; najbliżej daty wyjazdu —
  od 120 dni przed do 14 dni po), auto elektryczne — cena prądu z karty auta.
- **Netto po odliczeniu VAT**: dostawcze (van, plandeka) — 100% VAT, osobowe i auta zewnętrzne — 50% VAT.
- **Paragony za paliwo** w kosztach eventu (kategoria „Paliwo”) pomniejszają szacunek: najpierw paragony przypisane do auta,
  potem paragony bez auta — kolejno według godziny wyjazdu. Szacunek w pełni pokryty paragonami wyłącza się sam.
- Pojazd bez danych o paliwie: 0 zł i ostrzeżenie „Pojazdy bez kosztu paliwa” (nie blokuje wysłania) — uzupełnij logistykę
  albo wpisz kwotę w pozycji.
- **Opłaty drogowe** (`vehicle_toll`) z szacunku logistyki (VAT jak przy paliwie) i **wynajem** pojazdu / przyczepy
  zewnętrznej (`vehicle_rental`, kwota do potwierdzenia netto). Fakturę za wynajem albo przejazdy przypisaną do kosztów
  liczymy zamiast tych pozycji — wyłącz je wtedy z powodem.

### Podwykonawcy (wykonawcy zewnętrzni) według formy rozliczenia zlecenia
- **Faktura VAT** — kwota uzgodniona netto; **faktura bez VAT** — cała kwota jest kosztem.
- **Gotówka** — kwota wypłaty + pozycja **„Koszt wypłaty gotówką”** (`cash_cost`): gotówka bez faktury nie jest kosztem
  podatkowym, firma wypłaca ją z zysku po CIT i podatku od dywidendy — koszt = wypłata / ((1 − CIT) × (1 − dywidenda)) − wypłata
  (stawki z Ustawień → Wynagrodzenia; przy 19% i 19% to ×1,524). Liczona od kwoty zlecenia po korekcie, wyłącza się razem
  ze zleceniem.
- **Umowa cywilnoprawna** — koszt firmy z umowy w Personelu przypisanej do zlecenia (wpisy pracy: godziny, akord; ryczałt),
  a bez wpisów: kwota uzgodniona (brutto umowy) + składki ZUS pracodawcy. Bez ZUS: umowa o dzieło, uczeń / student przed
  26. urodzinami (data urodzenia i okres nauki z umowy osoby w Personelu), zbieg tytułów (tylko składka zdrowotna).
  Brak umowy w Personelu — przyjmujemy ZUS (dla studenta popraw kwotę z powodem).
- Koszty podwykonawcy już wpisane (np. jego faktura) nadal pomniejszają zlecenie — bez podwójnego liczenia.

### Ekipa — osoba po osobie (`team`)
- **Kto**: przypisani do eventu i do jego etapów (zaakceptowani), osoby z czasem pracy przypisanym do eventu, osoby z umów
  w Personelu (wpisy pracy dla eventu, umowa na event).
- **Czas pracy**: wpisy przypisane do eventu + wpisy bez eventu w oknie pracy osoby (jej etapy z dojazdem; bez etapów — etapy
  eventu, a bez nich dni eventu). Liczy się tylko część wpisu w oknie, nakładające się etapy — raz.
- **Stawka = koszt firmy za godzinę**: umowa w Personelu (stawka kosztu firmy) → profil wynagrodzenia z chwili wpisu
  (symulacja jak w Personelu: netto ↔ brutto, składki pracodawcy, wypłata z dywidendy) → stawka wpisu → aktualny profil.
- **Akord** i godziny z ewidencji umów w Personelu, **ryczałt** z umowy na event.
- **Bez wpisów czasu**: plan z etapów (albo godziny z przypisania) × stawka — pozycja do potwierdzenia po evencie.
  Osoba ze stawką godzinową bez czasu i planu: 0 zł do potwierdzenia. Osoba bez czasu, planu i stawki też jest widoczna
  (0 zł, „brak czasu pracy i planu etapów”, liczy się do ostrzeżenia „Ekipa bez stawki”).
- **Pensja miesięczna** — na godzinę według wymiaru czasu pracy w miesiącu (patrz niżej „Ekipa z wynagrodzenia…”) i wliczana
  jak inne stawki (do 1.12.2026 była kosztem stałym, domyślnie wyłączonym).
- Bez stawki: 0 zł i ostrzeżenie „Ekipa bez stawki” — uzupełnij wynagrodzenie w Personelu albo wpisz kwotę.
- Wpisy czasu z umowy przypisanej do zlecenia podwykonawcy liczy pozycja zlecenia (nie ekipa).

### Prowizje
Nowe koszty pomniejszają zysk przed prowizjami. Kolejność bez zmian: zysk przed prowizjami → prowizja sprzedawcy
zewnętrznego (od zysku po koszcie jego prowizji, wypłata gotówką z dywidendy × 1/(1 − dywidenda)) → zysk netto → prowizja
pracownika-sprzedawcy (udział × stawka 5% / 10% przy kliencie własnym × zysk netto). Prognoza prowizji odświeża się po zmianie
logistyki, ekipy, etapów, czasu pracy i umów w Personelu.

## Plan z oferty a dane rzeczywiste (1.12.2026, migracja `20261205110000_event_settlement_offer_plans.sql`)

Przy akceptacji oferty `import_costs_from_accepted_offer` zapisuje w kosztach eventu koszty z oferty: obsadę produktów (np.
„DJ — DJ Eventowy — Premium”, kategoria Personel), transport i logistykę oraz koszt produktów. To plan — podsumowanie
pokazuje je z opisem **„Plan z oferty OF/…”** (netto z oferty, bez potwierdzania) i zastępuje danymi rzeczywistymi:

- **Obsada → Ekipa**: plan obsady jest w sekcji Ekipa i wyłącza się sam, gdy koszt ekipy jest znany z czasu pracy albo umów
  w Personelu (pozycje „Ekipa: …” powyżej 0 zł). Czas pracy wpisany, ale bez stawki — plan zostaje (z podpowiedzią, żeby
  uzupełnić wynagrodzenie w Personelu), żeby zysk nie był zawyżony.
- **Transport i logistyka → Logistyka**: plan wyłącza się sam, gdy są koszty z zakładki Logistyka (paliwo, opłaty drogowe,
  wynajem pojazdów powyżej 0 zł).
- **Koszt produktów** z oferty zostaje (netto) — po przypisaniu faktury za ten koszt wyłącz pozycję.
- Każdy wyłączony plan można włączyć z powrotem z powodem (np. obsadę realizuje zewnętrzny wykonawca bez zlecenia).

Bez danych rzeczywistych (np. brak czasu pracy, brak pojazdów w logistyce) podsumowanie nadal liczy plan z oferty — po
uzupełnieniu czasu pracy (ze stawkami w Personelu) i logistyki przelicza się samo.

## Ekipa z wynagrodzenia, gotówka z zysku, nowa pozycja (1.12.2026, migracja `20261205120000_event_settlement_crew_cash.sql`)

### Pensja miesięczna według wymiaru czasu pracy
- Koszt firmy za miesiąc (profil wynagrodzenia albo umowa w Personelu; z ZUS / podatkami albo — przy wypłacie z zysku —
  z CIT i podatkiem od dywidendy) dzielony przez **wymiar czasu pracy miesiąca** (`working_time_norm`: dni robocze × 8 h,
  bez świąt; brak danych — godziny porównawcze z Ustawień → Wynagrodzenia). Stawka za godzinę jest więc inna w każdym
  miesiącu, a wpis czasu liczy się według swojego miesiąca (event na przełomie miesięcy — dwie stawki).
- Przykład (CIT 19%, dywidenda 19%, listopad 2026 = 160 h): pensja 5 000 zł netto wypłacana gotówką z zysku → koszt firmy
  7 620,79 zł / mies. → 47,63 zł/h. Pozycja „Ekipa: …” pokazuje średni koszt firmy za godzinę (≈ … zł/h kosztu firmy).
- Pensja jest wliczana jak stawka godzinowa (czas pracy, a bez wpisów — plan z etapów × stawka do potwierdzenia).

### „Gotówka z zysku” przy pozycji kosztu
- Przełącznik przy **koszcie eventu bez faktury kosztowej** (np. plan z oferty „Operator punktacji…”) i przy **pozycji ręcznej**
  kosztu (`event_settlement_lines.cash_payout`). Włączony — podsumowanie dolicza osobną pozycję **„Koszt wypłaty gotówką”**
  (`cash_cost`, ta sama zasada co przy zleceniach podwykonawców płaconych gotówką: wypłata / ((1 − CIT) × (1 − dywidenda)) −
  wypłata, przy 19% / 19% to +52,4%). Liczona od kwoty po korekcie, wyłącza się razem z pozycją, ma jej rodzaj kosztu.
- Koszty z oferty z rozliczeniem „gotówka, finansowanie z zysku” mają gotówkę **domyślnie włączoną**; wyłączenie (koszt niższy,
  prowizje wyższe) — z powodem. Pozostałe koszty z oferty płacone gotówką mają podpowiedź „W ofercie: wypłata gotówką…”.
- Koszt z fakturą kosztową (KSeF albo spoza KSeF) jest kosztem podatkowym — bez przełącznika.
- „Przywróć automatyczne” przywraca też gotówkę do ustawienia z oferty.

### „Nowa pozycja” — Kwota / Pracownik / Pojazd (CRM, Mac, telefon)
- **Pracownik** (rodzaj kosztu: Ekipa): lista aktywnych pracowników (najpierw ekipa eventu) z zasadą wynagrodzenia
  z Personelu — umowa (stawka kosztu firmy, pensja ÷ wymiar, ryczałt) albo profil wynagrodzenia — i kosztem firmy za godzinę
  w miesiącu eventu (`event_settlement_cost_presets`). Godziny × koszt za godzinę (ryczałt — kwota za event) = netto pozycji
  „Ekipa: Jan Kowalski — 8 h”; notatka z wyliczeniem dopisuje się sama.
  **„Inna zasada niż w Personelu”** (albo brak zasady): stawka godzinowa / pensja miesięczna / ryczałt za event i **forma
  wypłaty** — **gotówka z zysku** (domyślnie; kwota to wypłata na rękę, koszt firmy z CIT i podatkiem od dywidendy, np. ryczałt
  500 zł → 762,08 zł), **umowa o pracę / zlecenie** (kwota netto albo brutto; koszt z ZUS i podatkami), **faktura / rachunek**
  (B2B, dzieło — kosztem jest kwota netto). Koszt firmy liczy baza tak jak w Personelu (`event_settlement_pay_cost`; opis
  wyliczenia według formy wypłaty — migracja `20261205130000_event_settlement_pay_cost_cash.sql`). Koszt z wynagrodzenia
  zawiera już ZUS / podatki albo CIT i dywidendę, więc pozycja nie ma osobnej „Gotówki z zysku”.
  Osoba już w ekipie eventu — ostrzeżenie (dodaj tylko pracę, której nie ma w pozycji „Ekipa: …”).
- **Pojazd** (Koszt bezpośredni): pojazdy floty (najpierw z logistyki eventu) z kosztem paliwa netto za km (spalanie z karty
  auta × cena z tankowań, VAT odliczony 100% dostawcze / 50% osobowe — jak w logistyce). Km × koszt za km = „Transport: Bus
  (WX 1) — 120 km”. Pojazd w logistyce eventu — ostrzeżenie: paliwo, opłaty i wynajem liczą się już w pozycjach „Logistyka”.
- **Kwota**: jak dotąd (nazwa, netto, rodzaj kosztu) + „Gotówka z zysku”.
- **Kwoty wynagrodzeń** (pensja, stawka, koszt miesięczny) widzi osoba z dostępem do wynagrodzeń w Personelu
  (`compensation_can_access`). Pozostali (np. sprzedawca eventu) widzą koszt firmy za godzinę tylko osób z ekipy tego eventu
  (ten sam, co w pozycjach „Ekipa”), a dla innych osób wpisują zasadę wynagrodzenia sami.

## Czas pracy wokół eventu (1.12.2026, migracja `20261207100000_settlement_time_entries.sql`)

„Nowa pozycja” → **Pracownik** pokazuje pod opisem wynagrodzenia **wpisy czasu pracy osoby z dnia przed eventem, z dni eventu
i z dnia po nim** (CRM `SettlementTimeEntries`, Mac `SettlementTimeEntriesView`, telefon `SettlementTimeEntriesPanel`;
baza `event_settlement_time_entries`):

- dni podpisane „dzień przed eventem / dzień eventu / dzień po evencie”, przy wpisie godziny, czas, tytuł i opis;
- podsumowanie: **„W czasie pracy: 27 h · Na ten event: 13 h”**. Na event liczy się **cały wpis powiązany z eventem** i **część
  wpisu bez eventu w godzinach eventu** (etapy osoby, etapy eventu albo dni eventu) — dokładnie tak, jak liczy pozycja
  „Ekipa: …” (`private.event_settlement_crew_lines`);
- **„Powiąż z eventem” / „Odepnij”** (`event_settlement_link_time_entry`, tylko w szkicu podsumowania) ustawia
  `time_entries.event_id`. Powiązany wpis liczy się w całości (np. przygotowanie dzień wcześniej), a osoba trafia do ekipy eventu.
  Odpowiedź to pełne podsumowanie — pozycja „Ekipa” przelicza się od razu. Bez zmiany: wpis z innego eventu, z rozliczonego
  okresu czasu pracy albo z umowy w Personelu na konkretną realizację (blokady jak w Czasie pracy).

**Godziny w pozycji:**

- osoba **w ekipie z wynagrodzeniem w Personelu** — czas pracy na event liczy już „Ekipa: …”; pole to **„Dodatkowe godziny
  (poza czasem pracy)”** (puste) — żeby koszt nie policzył się dwa razy;
- pozostali (bez wynagrodzenia albo spoza ekipy) — pole **„Godziny pracy w evencie”** podpowiada się godzinami „Na ten event”,
  dopóki ich nie zmienisz.

**„Zapisz jako wynagrodzenie w karcie pracownika”** (przy wpisanej zasadzie — stawka godzinowa albo pensja miesięczna; nie przy
ryczałcie i nie gdy osoba ma umowę w Personelu): `event_settlement_save_pay_profile` zapisuje zasadę jako wynagrodzenie
pracownika (`save_employee_compensation`, ta sama karta „Umowy i rozliczenia”) — gotówka z zysku: netto, wypłata gotówką
z zysku; umowa o pracę / zlecenie: netto albo brutto, przelew; faktura / rachunek: netto, przelew. Potem koszt czasu pracy
powiązanego z eventem liczy pozycja „Ekipa: …” (i każdy kolejny event tej osoby) — ręcznej pozycji nie trzeba dodawać.
Zapis: administrator albo osoba z uprawnieniem do zarządzania Personelem.

**Kto widzi wpisy:** podsumowanie wypełnia sprzedawca eventu, finanse albo administrator. Wpisy dowolnej osoby widzi kadra,
administrator i osoba z dostępem do ewidencji czasu (`private.can_read_employee_time`); osoby z ekipy eventu — także
sprzedawca, ale bez tytułów i opisów wpisów (same godziny).

## Zaliczka a prognoza przychodu (18.12.2026, migracja `20261218160000_event_settlement_advance_forecast.sql`)

Do czasu faktury VAT / końcowej (albo przychodu gotówkowego) przychód eventu jest prognozą: z zaakceptowanej oferty, a bez
oferty — **„Przychód planowany”** z kalkulacji lub budżetu eventu. Prognoza obejmuje całe zamówienie, więc **faktura
zaliczkowa jest jej częścią** i nie liczy się drugi raz: pozycja zaliczki jest widoczna, ale niewliczona, z notatką
„Zaliczka — do czasu faktury końcowej przychód prognozujemy z oferty” albo „… z kalkulacji lub budżetu eventu”. Wcześniej
pomijana była tylko przy ofercie — przy kalkulacji przychód netto wychodził zawyżony o zaliczkę (np. 16 260,16 + 40 459,14).

Po fakturze końcowej: liczy się faktura końcowa (pełna wartość zamówienia), prognoza znika, a zaliczka rozliczona w fakturze
końcowej nie liczy się drugi raz — bez zmian.

**Faktura końcowa z kalkulacji** (CRM, Mac — „Wystaw fakturę końcową (rozliczenie zaliczek)”): pozycje i pełna wartość
zamówienia pochodzą z zaakceptowanej kalkulacji eventu (netto pozycji w groszach, VAT liczony pozycjami — jak podsumowanie
kalkulacji). Zaliczki pomniejszają wyłącznie kwotę do zapłaty. Wcześniej podsumowanie kalkulacji wychodziło zerowe
(`getAcceptedCalculationInvoicePrefill`), więc faktura końcowa z kalkulacji kończyła się błędem „Kwoty pozycji eventu …
nie odpowiadają jego uzgodnionemu podsumowaniu”, a wybór źródła pozycji w formularzu faktury pokazywał 0 zł.
