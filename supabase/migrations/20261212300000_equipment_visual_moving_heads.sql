-- Katalog wizualizatora: głowy ruchome IMRELAX LED 300W, Stairville BSW-350 LED i SHEHDS 19x15 BEAM/WASH (u455, docs/wizualizator.md
-- → „Głowy ruchome IMRELAX, BSW-350 i 19x15”).
--
-- 1. IMRELAX LED 300W — 3 in 1: spot / beam / wash z jedną soczewką (zdjęcia karty). Na karcie „Szerokość” 27 cm to głębokość,
--    a „Długość” 34 cm — szerokość (podstawa i jarzmo szersze niż głębokie), stąd: szerokość = Długość, głębokość = Szerokość.
-- 2. Stairville BSW-350 LED: beam / spot / wash, zoom 5–35°, soczewka Ø 150 mm (Thomann); wymiary z karty bez zamiany
--    (42 × 26,5 × 69,8 cm, szerokość × głębokość × wysokość).
-- 3. SHEHDS 19x15 BEAM/WASH: wash z zoomem 8–55°, kąt 15° (SHEHDS), 19 diod RGBW po 15 W — w wizualizacji 19 diod w głowicy (z nazwy
--    „19x15”). Na karcie „Wysokość” 27 cm wygląda na głębokość, a „Długość” 45 cm — na wysokość, stąd: głębokość = Wysokość,
--    wysokość = Długość (do sprawdzenia na urządzeniu).
-- Wszystkie stojące (mocowanie zmienia się w wizualizacji na „wiszące” albo „na statywie”), bez typu z biblioteki Capture (Capture
-- zapyta o typ przy imporcie — „Identyfikuj…”). Tylko gdy karta nie ma jeszcze wpisu — z wpisem w historii karty (bez autora, opis
-- jak `visualProfileSummary`). Ponowne uruchomienie nic nie zmienia.

DO $heads$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, axis_width, axis_depth, axis_height, beam_deg, notes, summary) AS (
    VALUES
      -- imrelax
      ('59859b2f-499b-4b9d-96f4-7edf5ec92e81'::uuid, 'length', 'width', 'height', NULL::numeric,
       'Na karcie „Szerokość” 27 cm to głębokość, „Długość” 34 cm — szerokość (podstawa i jarzmo szersze niż głębokie, zdjęcie z karty). Spot / beam / wash 3 w 1, jedna soczewka.'::text,
       'Urządzenie oświetleniowe · wymiary z karty: szerokość = Długość, głębokość = Szerokość, wysokość = Wysokość · Głowa ruchoma, stojące · Capture: typ niewskazany · notatka: Na karcie „Szerokość” 27 cm to głębokość, „Długość” 34 cm — szerokość (podstawa i jarzmo szersze niż głębokie, zdjęcie z karty). Spot / beam / wash 3 w 1, jedna soczewka.'::text),
      -- bsw350
      ('a904c8db-8ca3-464a-829d-fc08bd20179d'::uuid, 'width', 'length', 'height', NULL::numeric,
       'Beam / spot / wash, zoom 5–35°, soczewka Ø 150 mm (Stairville).',
       'Urządzenie oświetleniowe · Głowa ruchoma, stojące · Capture: typ niewskazany · notatka: Beam / spot / wash, zoom 5–35°, soczewka Ø 150 mm (Stairville).'),
      -- shehds 19x15
      ('fb4bdeb3-870f-43bf-92c5-476be4cfca3f'::uuid, 'width', 'height', 'length', 15.0::numeric,
       'Na karcie „Wysokość” 27 cm to głębokość, „Długość” 45 cm — wysokość (do sprawdzenia na urządzeniu). Wash z zoomem 8–55°, kąt 15° (SHEHDS), 19 diod RGBW po 15 W.',
       'Urządzenie oświetleniowe · wymiary z karty: szerokość = Szerokość, głębokość = Wysokość, wysokość = Długość · Głowa ruchoma, stojące · kąt 15° · Capture: typ niewskazany · notatka: Na karcie „Wysokość” 27 cm to głębokość, „Długość” 45 cm — wysokość (do sprawdzenia na urządzeniu). Wash z zoomem 8–55°, kąt 15° (SHEHDS), 19 diod RGBW po 15 W.')
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount,
      beam_deg, notes)
    SELECT s.equipment_id, 'fixture', s.axis_width, s.axis_depth, s.axis_height, 'moving_head', 'standing', s.beam_deg, s.notes
    FROM seed s
    JOIN public.equipment_items i ON i.id = s.equipment_id AND i.deleted_at IS NULL
    ON CONFLICT (equipment_id) DO NOTHING
    RETURNING equipment_id
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT a.equipment_id, NULL, 'visual_profile', NULL, s.summary, 'create'
    FROM added a
    JOIN seed s ON s.equipment_id = a.equipment_id
    RETURNING 1
  )
  SELECT count(*) INTO inserted FROM logged;
  RAISE NOTICE 'Katalog wizualizatora: głowy ruchome — dodane wpisy: %.', inserted;
END
$heads$;
