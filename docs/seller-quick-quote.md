# Szybka wycena w portalu sprzedawcy (u482)

Powód: hotele uznały portal za zbyt rozbudowany. Konkurencja pokazuje narzędzie „liczba osób, kilka suwaków i cena”.
Pełne możliwości zostają, ale pierwszym ekranem dla hotelu jest teraz jeden ekran z ceną na żywo.

Migracja: `supabase/migrations/20261212350000_seller_quick_quote_and_tester.sql` (można uruchomić ponownie).
Logika wspólna (portal, podgląd w CRM, testy): `src/lib/seller/quickQuote.ts`, test: `node --experimental-strip-types --test tests/quick-quote.test.mts`.

## Portal — `/seller/szybka-wycena`

- Jeden ekran (`QuickQuoteCalculator`): rodzaj wydarzenia (kafelki), liczba gości (suwak, „−” / „+”, wpis), czas obsługi
  (suwak, gdy włączony), poziom (kafelki z ceną każdego poziomu), dodatki (przełączniki z różnicą ceny), cena netto i brutto,
  „Co zawiera” (pozycje z miniaturą).
- Pod ceną: klient (imię i nazwisko albo firma), data wydarzenia, sala hotelu (pojemność → ostrzeżenie „Wybrana sala ma do N osób”).
- „Pobierz PDF oferty” — zapis `save_seller_portal_offer_v5` (te same pozycje katalogu, ilości, cena z cennika sprzedawcy;
  bazę liczy jak dotąd) i PDF z `/bridge/seller/offers/[id]` (`generate`), potem strona oferty z podglądem PDF
  i „Gotowe — co dalej?”. Ponowienie po błędzie nie tworzy drugiej oferty (klucz żądania, zapamiętana oferta).
- „Zapisz szkic” — bez PDF (data niewymagana). „Dopracuj” — zapis i pełny kreator (`/seller/offers/new?offer=…`): marża, rabat,
  pozycje własne, dane kontaktowe.
- Tytuł oferty: „Wesele — Premium, 120 gości”; opis: liczba gości, czas, dodatki. Model rozliczenia i stawka prowizji —
  jak w kreatorze (domyślny model marki sprzedawcy); cena klienta = cena z cennika (bez zgody opiekuna na cenę).
- Bez włączonych reguł marki — informacja i przejście do kreatora.
- Menu portalu: na wierzchu Szybka wycena, Pulpit, Moje oferty, Rozmowy z opiekunem, Pomoc; reszta pod „Więcej”
  (rozwija się sama, gdy tam jest bieżący ekran albo coś nowego; stan w pamięci przeglądarki). Pulpit: duży kafelek
  „Szybka wycena”. Pomoc „?”: rozdział „Szybka wycena” (`sellerHelp.ts` — do zatwierdzenia przez opiekuna).

## CRM — Sprzedawcy → „Szybka wycena” (`?view=quick`)

Reguły osobno dla marki (`QuickQuoteEditor`), z podglądem „tak zobaczy hotel” (ceny katalogowe MAVINCI) i listą braków:
- **Widoczna dla hoteli** — włącza ekran w portalu (baza odrzuca włączenie bez pozycji).
- **Rodzaje wydarzeń** — te same wartości co zapytania sprzedawcy (wesele, event firmowy, przyjęcie, gala, konferencja, inne).
- **Suwaki** — goście: od / do / krok / na start; czas: od / do / na start / w cenie (h).
- **Poziomy** — do 5 (domyślnie Standard, Premium, Efekt WOW), nazwa i jedno zdanie dla hotelu, kolejność.
- **Co zawiera poziom** — tabela rodzaj × poziom; wiersz „Każdy rodzaj” działa, gdy rodzaj nie ma własnego pakietu.
- **Pozycja** — produkt z katalogu portalu (bez konfiguratora sceny / LED), wariant, ilość: stała, według liczby gości
  (1 szt. na N osób, min, max) albo za każdą godzinę ponad czas w cenie; opcjonalnie tylko od / do N gości
  (np. większe nagłośnienie od 121 osób).
- **Dodatki** — nazwa, opis, rodzaje (puste = każdy), „włączony od razu”, pozycje jak wyżej.
- Ta sama pozycja z pakietu i dodatku sumuje się w jednej linii oferty. Pozycje spoza cennika sprzedawcy portal pomija.

## Baza

- `seller_quick_quote_configs (my_company_id PK, is_active, config jsonb, version, updated_by, updated_at)` — RLS bez polityk,
  tylko RPC.
- `get_seller_quick_quote_configs()` — CRM: marki z regułami, `can_manage`; dostęp: oferty (podgląd / tworzenie /
  zarządzanie), kontakty (zarządzanie), prezentacje albo administrator.
- `get_seller_quick_quote_catalog()` — CRM: produkty i warianty widoczne w portalu z cenami katalogowymi.
- `save_seller_quick_quote_config(p_company, p_config, p_active, p_expected_version)` — zarządzanie ofertami albo
  administrator; wersja (inne okno → „Wczytaj ponownie”), do 200 kB, włączenie tylko z pozycjami.
- `get_seller_quick_quote(p_company)` — portal: sprzedawca z aktywnymi warunkami marki; `null`, gdy reguły wyłączone.

## Sprawdzone

- Logika: 6 testów (normalizacja, wariant według gości, ilość na gości z granicami, godziny ponad czas w cenie, dodatki
  według rodzaju, sumowanie pozycji, braki w cenniku, poziomy i dodatki dostępne, tytuł).
- Migracja na lokalnym Postgresie dwa razy z rzędu + scenariusze: magazyn bez dostępu, tworzenie ofert — tylko odczyt,
  zarządzanie ofertami — zapis, włączenie bez pozycji, konflikt wersji, zły format, sprzedawca — swoja marka tak / obca nie,
  pracownik w portalu nie, tabele niedostępne wprost.

Mobile: nie dotyczy — portal sprzedawcy jest stroną WWW, a reguły ustawia się w CRM (aplikacja nie ma ustawień portalu).
Mac: nie dotyczy — „Sprzedawcy” na Macu otwierają ustawienia w CRM w przeglądarce.

## Ceny zależne od liczby osób (decyzja 10.12.2026)

- Na razie **sztywne ceny** z cennika. Liczbę osób szybka wycena uwzględnia ilością pozycji: produkt z ceną za stół albo za
  osobę i ilość „według liczby gości” (np. 1 szt. na 10 osób = liczba stołów).
- Pakiety z kalkulatorem „kwota stała + za osobę + za stół” (`sales_packages.audience_pricing`, np. „Wieczór Gatsby”:
  8000 zł + 350 zł/stół) portal liczy jeszcze ceną bazową, więc szybka wycena ich nie przyjmuje — w CRM nie ma ich na liście
  produktów, a dodane wcześniej są oznaczone; portal je pomija (`audience_product_ids` z `get_seller_quick_quote`).
  Obsługa tych pakietów w portalu (cena z kalkulatora przy zapisie oferty) — osobny etap.
