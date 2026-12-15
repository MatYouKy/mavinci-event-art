# Rozliczenia prowizji (u498)

Zakładka **„Prowizje”** na karcie pracownika (CRM `/crm/employees/[id]?tab=commissions`, Mac — zakładka „Prowizje”) zbiera warunki „Prowizja od sprzedaży”, listę prowizji ze wszystkich eventów i ich rozliczenia. Wcześniej rejestr prowizji był w „Przeglądzie” — od u498 jest osobną zakładką. Ten sam panel rozliczeń mają konta sprzedawców, kontaktów i organizacji (karta sprzedawcy, kontakt, organizacja).

## Okres listy

Nad listą: **Wszystkie**, **Miesiąc** (lista miesięcy z eventów na koncie i bieżący) albo **Nierozliczone do dnia** (data). Okres działa według:

- daty eventu — „Do rozliczenia” i „Wszystkie naliczenia” (dzień w czasie polskim; prowizja bez daty eventu jest tylko w „Wszystkie”),
- daty wypłaty — „Historia wypłat”,
- daty rozliczenia — „Rozliczenia”.

Przy miesiącu i „do dnia” pod przełącznikiem są sumy okresu: naliczone (zatwierdzone, po potrąceniach), wypłacone, do rozliczenia (po otwartych potrąceniach) i planowane (prognoza). Sumy w kafelkach nad listą obejmują całą historię, jak dotąd.

## Rozlicz zaznaczone

Osoba z „Zarządzaniem finansami” zaznacza eventy, za które się rozliczacie (pole przy prowizji albo „Zaznacz wszystkie” w okresie), i wybiera **„Rozlicz zaznaczone…”**. Zaznaczyć można tylko prowizje gotowe do wypłaty: zatwierdzone (prowizja z podsumowania eventu — po zatwierdzeniu podsumowania), z ustaloną podstawą i kwotą do wypłaty. Jedno rozliczenie obejmuje prowizje jednej marki.

Formularz:

| Pole | Opis |
| --- | --- |
| Sposób rozliczenia | **Z wynagrodzeniem** (tylko pracownik) — nasze netto = brutto pracownika. **Gotówka z zysku** — z naszego netto CIT i podatek od dywidendy, reszta na rękę. **Faktura / rachunek**, **Inny sposób** — kwota bez potrąceń. Domyślnie sposób z prowizji (pracownik — z wynagrodzeniem). |
| CIT (%), podatek od dywidendy (%) | Przy gotówce; domyślnie z Ustawień → Wynagrodzenia (`compensation_settings`), można zmienić dla tego rozliczenia. |
| Data rozliczenia (wypłaty) | Nie późniejsza niż dzisiaj. |
| Opis rozliczenia | Domyślnie „Prowizje 11/2026” (miesiąc), „Prowizje do 15.12.2026” albo „Prowizje — rozliczenie 15.12.2026”. Trafia też do każdej wypłaty jako numer dokumentu. |
| Notatka | Opcjonalnie. |
| Najpierw potrąć otwarte nadpłaty | Gdy osoba ma otwarte potrącenia tej marki. |

Obok formularza — **wyliczenie** (podgląd; ostateczne kwoty liczy baza przy zapisie):

- prowizje (nasze netto), potrącenia nadpłat, kwota rozliczenia;
- z wynagrodzeniem: brutto pracownika (= kwota rozliczenia), składki społeczne pracownika, składka zdrowotna (od brutto po składkach), zaliczka PIT (od tej samej podstawy, w pełnych złotych), **na konto (szacunek netto)**, składki pracodawcy i koszt firmy. Szacunek jak premia do pensji — ulga podatkowa i koszty uzyskania są wykorzystane w pensji; dokładną kwotę liczy lista płac (próg 32% PIT i limit składek nie są uwzględnione);
- gotówka z zysku: CIT od kwoty, dywidenda (po CIT), podatek od dywidendy, **na rękę**;
- faktura / inny sposób: do wypłaty.

„Rozlicz i oznacz jako wypłacone” zapisuje w jednej transakcji (`save_commission_statement`): potrącenia nadpłat z zaznaczonych prowizji (zasady jak „Potrąć z prowizji”), wypłatę pozostałej kwoty każdej zaznaczonej prowizji (rejestr wypłat jak dotąd — prowizja dostaje status „Wypłacona”, opis i data rozliczenia) i zestawienie z wyliczeniem. Błąd którejkolwiek części — nic się nie zapisuje. Zmienione w międzyczasie kwoty (inne saldo niż w podglądzie) — rozliczenie jest odrzucane z prośbą o odświeżenie. Ponowienie po niepewnej odpowiedzi używa tego samego identyfikatora i nie rozlicza drugi raz.

Rozliczenia i wypłaty są trwałe — nie można ich zmienić ani usunąć (jak rejestr wypłat).

## Lista „Rozliczenia” — pełna przejrzystość

Widok „Rozliczenia” pokazuje zapisane rozliczenia od najnowszego: data, opis, sposób, okres, marka, liczba prowizji i kwota dla osoby (na konto / na rękę / do wypłaty). Rozwinięcie: pełne wyliczenie ze stawkami z dnia rozliczenia, rozliczone eventy (z potrąceniami), notatka, kto i kiedy rozliczył.

Pracownik widzi na swojej karcie tę samą zakładkę: listę prowizji, okresy i rozliczenia z wyliczeniem — bez zaznaczania i zapisu. Inni widzą rozliczenia osoby, gdy mają dostęp do rozliczeń jej prowizji (finanse wydarzeń albo działalności od poziomu „Faktury”; rozliczenia marki bez dostępu do jej finansów są ukryte).

## Baza i API

- Migracja `20261215100000_commission_statements.sql`: tabele `commission_statements` (zestawienie z wyliczeniem i stawkami) i `commission_statement_items` (rozliczone prowizje: wypłata i potrącenie, nazwa i dzień eventu), funkcje `get_commission_statements(konto)` (rozliczenia, stawki do podglądu, czy można rozliczać) i `save_commission_statement(...)`. Tabele tylko przez funkcje (RLS bez polityk), wiersze trwałe (wyzwalacz).
- CRM: `GET /bridge/commissions/settlements` zwraca też `statements` (przed migracją `null` — lista działa bez rozliczeń), `POST /bridge/commissions/statements` zapisuje rozliczenie.
- Mac: `op=commissions` zwraca `statements` i `statementRates`, `POST op=commissionStatement` (karta pracownika i sprzedawcy). Bez migracji — dotychczasowe „Rozlicz przy wypłacie”.
- Wspólne wyliczenie i walidacja: `src/lib/CRM/events/commissionStatements.ts` (Swift: `Team/CommissionStatements.swift`), test `tests/commission-statements.test.mts`.
