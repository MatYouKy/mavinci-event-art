-- Strefa kasynowa — cena od liczby stołów (decyzja właściciela 11.12.2026, paczka u484)
-- ===============================================================================================================
-- Można uruchomić ponownie. Tylko dane katalogu jednego produktu („Strefa Kasynowa”). Zapisane oferty mają własne kopie cen.
--
-- Zasada (ceny katalogowe netto; hotel bez stawki indywidualnej widzi +20%):
--   1 stół 1800 zł · 2 stoły 3000 zł · 3 stoły (komplet) 4500 zł · każdy kolejny +1500 zł
--   + 400 zł za każdy stół ruletki · + logistyka 700 zł raz za realizację (montaż i demontaż — zawsze 2 osoby).
-- W katalogu: cena pakietu 1800 zł = 1 stół dowolnego rodzaju; dodatki:
--   „Stoły ponad pierwszy”            — ponad limit, w pakiecie 1 stół, 1200 zł / stół   (2. stół → 3000 zł)
--   „Stoły od trzeciego — dopłata”    — ponad limit, w pakiecie 2 stoły, 300 zł / stół   (3. stół → 4500 zł, każdy kolejny +1500)
--   „Dopłata — stół ruletka”          — ilość = liczba stołów ruletki, 400 zł / stół
--   „Logistyka strefy kasynowej”      — 700 zł raz za realizację (bez zmian)
-- Rodzaje stołów = warianty (blackjack, poker, ruletka — każdy 1800 zł; dopłata za ruletkę jest dodatkiem, więc wariant ruletki
-- nie kosztuje już 2200 zł — inaczej dopłata liczyłaby się dwa razy).
-- Portal sprzedawcy: karty rodzajów ze zdjęciem i −/+, ilości dodatków liczy serwer (`src/lib/seller/tablePackage.ts`).
-- CRM: w „Stołach ponad pierwszy” i „Stołach od trzeciego” wpisz łączną liczbę stołów, w dopłacie — liczbę ruletek.

BEGIN;

UPDATE public.offer_products
SET pricing_addons = jsonb_build_array(
  jsonb_build_object(
    'id', 'e01a7409-41f0-5fd8-ab1e-9df6d99410cd', 'kind', 'quantity', 'name', 'Logistyka strefy kasynowej', 'unit', 'realizacja',
    'enabled', true, 'quantity', 1, 'unit_price', 700, 'included_quantity', 0, 'price_on_request', false,
    'description', '700 zł netto raz za jedną realizację strefy, niezależnie od liczby stołów. Montaż i demontaż wymagają minimum 2 osób również przy jednym stole. Ilość zawsze 1.'),
  jsonb_build_object(
    'id', '5a1c0e3e-7d1b-5c2a-9a51-1b7c6f0a2b01', 'kind', 'over_limit', 'name', 'Stoły ponad pierwszy', 'unit', 'stół',
    'enabled', true, 'quantity', 1, 'unit_price', 1200, 'included_quantity', 1, 'price_on_request', false,
    'description', 'Wpisz łączną liczbę stołów w strefie (wszystkie rodzaje). Pierwszy stół jest w cenie pakietu, każdy kolejny +1200 zł. Razem z dopłatą od 3. stołu: 2 stoły 3000 zł, 3 stoły 4500 zł, każdy kolejny +1500 zł.'),
  jsonb_build_object(
    'id', '5a1c0e3e-7d1b-5c2a-9a51-1b7c6f0a2b02', 'kind', 'over_limit', 'name', 'Stoły od trzeciego — dopłata', 'unit', 'stół',
    'enabled', true, 'quantity', 1, 'unit_price', 300, 'included_quantity', 2, 'price_on_request', false,
    'description', 'Wpisz tę samą łączną liczbę stołów co wyżej. Od 3. stołu +300 zł za stół (razem z poprzednią pozycją: każdy kolejny stół +1500 zł). Od 3 stołów dodatkowa dekoracja w cenie.'),
  jsonb_build_object(
    'id', '5a1c0e3e-7d1b-5c2a-9a51-1b7c6f0a2b03', 'kind', 'quantity', 'name', 'Dopłata — stół ruletka', 'unit', 'stół',
    'enabled', false, 'quantity', 0, 'unit_price', 400, 'included_quantity', 0, 'price_on_request', false,
    'description', 'Wpisz liczbę stołów ruletki w strefie (także gdy ruletka jest pierwszym stołem). +400 zł za każdy.')
)
WHERE id = '32072a07-439e-4942-9b97-5ea2b60e4f89';

-- Wszystkie rodzaje stołów w tej samej cenie pakietu; dopłata za ruletkę — dodatkiem.
UPDATE public.offer_product_variants
SET price_net = 1800, price_gross = 2214, updated_at = now()
WHERE product_id = '32072a07-439e-4942-9b97-5ea2b60e4f89' AND name = 'Stół ruletka' AND price_net <> 1800;

COMMIT;
