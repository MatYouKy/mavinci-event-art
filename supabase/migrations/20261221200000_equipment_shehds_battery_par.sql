-- Magazyn i katalog wizualizatora: akumulatorowy PAR SHEHDS 6x18W Wireless Battery Par (u530, docs/wizualizator.md →
-- „Akumulatorowy PAR SHEHDS 6x18W (u530)”).
--
-- Sprzęt zamówiony 21.12.2026 (zestaw SHEHDS „8/10 PCS … Wireless Battery Par With Flight Case”), jeszcze niedostarczony:
-- karta bez egzemplarzy (stan 0 szt.) — egzemplarze dodaje magazyn przy przyjęciu dostawy (karta sprzętu → egzemplarze),
-- stan liczy się wtedy sam. Do tego czasu sprzęt jest w palecie wizualizatora, a lista sprzętu sceny pokazuje „0 w magazynie”.
--
-- Dane ze strony produktu SHEHDS (shehds.com, SHE-RCBaP0618F, sprawdzone 21.12.2026): 6 × 18 W RGBWA+UV 6 w 1, kąt 40°,
-- 13,5 × 13,5 × 20 cm, 2,35 kg, akumulator 8800 mAh (4 h pełna jasność, 10–12 h tryb auto, 20 h jeden kolor, ładowanie 7–8 h),
-- zasilanie przy ładowaniu AC 100–240 V, sterowanie: WiFi 2,4 GHz (aplikacja, pilot), DMX512, 6/10 kanałów, RDM, IP44.
-- Moc zostaje pusta: w pracy lampa nie potrzebuje gniazda (źródła prądu w wizualizatorze jej nie liczą).
--
-- Wizualizator: reflektor PAR stojący (uplight), 6 diod, kąt 40°; wymiary z karty bez zamiany osi. Wpis w historii karty
-- (bez autora, opis jak `visualProfileSummary`). Gdy w magazynie jest już karta tego PAR-a (SHEHDS, „battery” w nazwie albo
-- modelu) — nic nie dodaje (NOTICE). Ponowne uruchomienie nic nie zmienia.

DO $shehds$
DECLARE
  card constant uuid := 'd6c8e8be-37d5-4ba8-8ba0-e932fa730584';
  category uuid;
  existing uuid;
  added integer := 0;
BEGIN
  SELECT i.id INTO existing
  FROM public.equipment_items i
  WHERE i.deleted_at IS NULL AND i.id <> card
    AND (coalesce(i.brand, '') ILIKE '%shehds%' OR i.name ILIKE '%shehds%')
    AND (i.name ILIKE '%battery%' OR coalesce(i.model, '') ILIKE '%battery%' OR coalesce(i.model, '') ILIKE '%RCBaP0618F%')
  LIMIT 1;
  IF existing IS NOT NULL THEN
    RAISE NOTICE 'Akumulatorowy PAR SHEHDS: w magazynie jest już karta % — bez zmian.', existing;
    RETURN;
  END IF;

  -- Kategoria jak PAR LED SHEHDS 7x18 W (Oświetlenie → PAR LED); bez niej — bez kategorii.
  SELECT c.id INTO category FROM public.warehouse_categories c WHERE c.id = '7f1e89c9-0bf7-4b47-9cf0-501d9af53ac3';

  INSERT INTO public.equipment_items (id, name, brand, model, description, notes, warehouse_category_id, dimensions_cm, weight_kg,
    power_specs, total_quantity, is_active)
  VALUES (
    card,
    'SHEHDS 6x18W Wireless Battery Par — akumulatorowy PAR LED RGBWA+UV',
    'SHEHDS',
    '6x18W Battery Par (SHE-RCBaP0618F)',
    'Bezprzewodowy reflektor PAR LED na akumulatorze: 6 diod 18 W RGBWA+UV (6 w 1), kąt świecenia 40°, stroboskop do 20 Hz. '
      || 'Akumulator 8800 mAh — do 4 h pełnej jasności, 10–12 h w trybie automatycznym, do 20 h w jednym kolorze; ładowanie 7–8 h. '
      || 'Sterowanie: WiFi 2,4 GHz (aplikacja, zasięg do 17 m), pilot, DMX512 (6/10 kanałów), RDM. Obudowa IP44 — do wnętrz. '
      || 'Dane: SHEHDS (strona produktu SHE-RCBaP0618F).',
    'Zamówione 21.12.2026 (zestaw 8 albo 10 szt. ze skrzynią ładującą) — jeszcze nie dotarły. Egzemplarze dodać przy przyjęciu dostawy.',
    category,
    '{"width": 13.5, "length": 13.5, "height": 20}'::jsonb,
    2.35,
    jsonb_build_object(
      'power_phase', 'single_phase', 'power_watts', NULL, 'current_amps', NULL, 'voltage_volts', 230, 'power_connector', NULL,
      'power_notes', 'Akumulator 8800 mAh — w pracy bez kabla zasilającego. Ładowanie z sieci AC 100–240 V (7–8 h), w zestawie w skrzyni ładującej.'),
    0,
    true
  )
  ON CONFLICT (id) DO NOTHING;

  WITH profile AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount,
      fixture_cells, beam_deg, notes)
    SELECT i.id, 'fixture', 'width', 'length', 'height', 'par', 'standing', 6, 40,
      'Akumulatorowy PAR z WiFi / DMX — stawiany bez kabla zasilającego (uplight). Kąt 40° z karty SHEHDS.'
    FROM public.equipment_items i
    WHERE i.id = card AND i.deleted_at IS NULL
    ON CONFLICT (equipment_id) DO NOTHING
    RETURNING equipment_id
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT p.equipment_id, NULL, 'visual_profile', NULL,
      'Urządzenie oświetleniowe · Reflektor PAR, stojące · 6 diod, kąt 40° · Capture: typ niewskazany · notatka: '
        || 'Akumulatorowy PAR z WiFi / DMX — stawiany bez kabla zasilającego (uplight). Kąt 40° z karty SHEHDS.',
      'create'
    FROM profile p
    RETURNING 1
  )
  SELECT count(*) INTO added FROM logged;
  RAISE NOTICE 'Akumulatorowy PAR SHEHDS: karta %, wpis wizualizatora: %.', card, added;
END
$shehds$;
