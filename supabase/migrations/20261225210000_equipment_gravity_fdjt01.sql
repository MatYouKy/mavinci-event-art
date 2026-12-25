-- Magazyn i katalog wizualizatora: stół DJ Gravity FDJT 01 (u560, docs/wizualizator.md → „Stół DJ Gravity FDJT 01 (u560)”).
--
-- Karta bez egzemplarzy (stan 0 szt.) — egzemplarze dodaje magazyn (karta sprzętu → egzemplarze), stan liczy się wtedy sam.
-- Dane z karty katalogowej producenta (Gravity GFDJT01, Adam Hall): blat 1190 × 560 mm (głębokość użytkowa 500 mm), wysokość blatu
-- 680–1090 mm (wysokość na karcie — największa), maks. obciążenie blatu 50 kg; półki na monitory 250 × 250 mm, 263–358 mm nad blatem,
-- pochylenie ±15°, obrót 360°, do 15 kg; półka na laptopa 480 × 330 mm; masa 25,24 kg. Bez zasilania (moc z domyślnych pól karty).
--
-- Wizualizator: stanowisko DJ (`dj_booth`) — karta „FDJT 01” dostaje bryłę stołu z półkami i urządzeniami na blacie
-- (`visualizationDjDesk.ts`); wysokość blatu i półek ustawia się przy stanowisku. Wpis w historii karty (bez autora, opis jak
-- `visualProfileSummary`). Gdy w magazynie jest już karta tego stołu („FDJT” w nazwie albo modelu) — nic nie dodaje (NOTICE).
-- Ponowne uruchomienie nic nie zmienia.

DO $gravity$
DECLARE
  card constant uuid := '0b28575d-b4cb-4b24-a5ff-b2d56f93ae27';
  category uuid;
  existing uuid;
  added integer := 0;
BEGIN
  SELECT i.id INTO existing
  FROM public.equipment_items i
  WHERE i.deleted_at IS NULL AND i.id <> card
    AND (i.name ILIKE '%FDJT%' OR coalesce(i.model, '') ILIKE '%FDJT%')
  LIMIT 1;
  IF existing IS NOT NULL THEN
    RAISE NOTICE 'Stół DJ Gravity FDJT 01: w magazynie jest już karta % — bez zmian.', existing;
    RETURN;
  END IF;

  -- Kategoria „STANOWISKO DJ”; bez niej — bez kategorii.
  SELECT c.id INTO category FROM public.warehouse_categories c WHERE c.id = '792497e5-037b-472d-a3bf-514277f72c1c';

  INSERT INTO public.equipment_items (id, name, brand, model, description, notes, warehouse_category_id, dimensions_cm, weight_kg,
    total_quantity, is_active)
  VALUES (
    card,
    'Stół DJ Gravity FDJT 01',
    'Gravity',
    'FDJT 01',
    'Stół DJ z regulowanymi półkami na monitory i laptopa (nr kat. GFDJT01): blat 1190 × 560 mm (głębokość użytkowa 500 mm), '
      || 'wysokość blatu 680–1090 mm, maks. obciążenie blatu 50 kg. Dwie półki na monitory 250 × 250 mm (263–358 mm nad blatem, '
      || 'pochylenie ±15°, obrót 360°, do 15 kg) i półka na laptopa 480 × 330 mm na szynie z tyłu blatu. Stal malowana proszkowo, '
      || 'czarna. Dane: karta katalogowa Gravity (Adam Hall).',
    'Wysokość na karcie — największa wysokość blatu (109 cm); w wizualizatorze wysokość blatu i półek ustawia się przy stanowisku. '
      || 'Egzemplarze dodaje magazyn.',
    category,
    '{"width": 119, "length": 56, "height": 109}'::jsonb,
    25.24,
    0,
    true
  )
  ON CONFLICT (id) DO NOTHING;

  WITH profile AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, notes)
    SELECT i.id, 'dj_booth', 'width', 'length', 'height',
      'Stół Gravity FDJT 01 z półkami — na blacie DDJ-FLX10 albo DJM-900NXS z 2 × RP-8000 MK2, laptop na półce.'
    FROM public.equipment_items i
    WHERE i.id = card AND i.deleted_at IS NULL
    ON CONFLICT (equipment_id) DO NOTHING
    RETURNING equipment_id
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT p.equipment_id, NULL, 'visual_profile', NULL,
      'Stanowisko DJ · notatka: Stół Gravity FDJT 01 z półkami — na blacie DDJ-FLX10 albo DJM-900NXS z 2 × RP-8000 MK2, laptop na półce.',
      'create'
    FROM profile p
    RETURNING 1
  )
  SELECT count(*) INTO added FROM logged;
  RAISE NOTICE 'Stół DJ Gravity FDJT 01: karta %, wpis wizualizatora: %.', card, added;
END
$gravity$;
