-- Katalog wizualizatora: projektor gobo ADJ IKON (u457, docs/wizualizator.md → „Projektor gobo ADJ IKON w palecie”).
--
-- Bryła „Projektor gobo” (u424, migracja 20261212280000 — musi być uruchomiona wcześniej) dla karty „Gobo projektor ADJ IKON”:
-- wymiary z karty bez zamiany (23,6 × 23,6 × 21,5 cm), podwieszony (pałąk na górze obudowy — zdjęcie karty; w wizualizacji można
-- go postawić), bez kąta na karcie — 25° (obiektyw wymienny 25 / 32 / 43°), bez typu z biblioteki Capture. Bez wpisu karta nie
-- pojawiała się w palecie „Oświetlenie”. Tylko gdy karta nie ma jeszcze wpisu — z wpisem w historii karty (bez autora, opis jak
-- `visualProfileSummary`). Ponowne uruchomienie nic nie zmienia.

DO $gobo$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, notes, summary) AS (
    VALUES
      ('574027bc-ecff-421b-bf7e-058cab598f7b'::uuid,
       'Pałąk na górze obudowy — wieszany (zdjęcie karty). Obiektyw wymienny 25 / 32 / 43° — bez kąta na karcie 25°.'::text,
       'Urządzenie oświetleniowe · Projektor gobo, podwieszone · Capture: typ niewskazany · notatka: Pałąk na górze obudowy — wieszany (zdjęcie karty). Obiektyw wymienny 25 / 32 / 43° — bez kąta na karcie 25°.'::text)
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount, notes)
    SELECT s.equipment_id, 'fixture', 'width', 'length', 'height', 'gobo', 'hanging', s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: projektor gobo ADJ IKON — dodane wpisy: %.', inserted;
END
$gobo$;
