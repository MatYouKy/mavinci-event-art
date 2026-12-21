-- Katalog wizualizatora: reflektor profilowy Stairville RevueLED 150 Profile 3200K 26° (u531, docs/wizualizator.md →
-- „Reflektor profilowy Stairville RevueLED 150 Profile”).
--
-- Bryła „Projektor gobo” (u424, migracja 20261212280000 — musi być uruchomiona wcześniej) dla karty „Stairville RevueLED 150
-- Profile 3200K 26°”: wizualizator rozpoznaje model z marki i modelu karty i rysuje reflektor z instrukcji i zdjęć Thomann
-- (W × H × D 360 × 465 × 643 mm), nie z wymiarów karty. Na karcie szerokość (46,5 cm) i wysokość (36 cm) są zamienione względem
-- instrukcji — przypisanie wymiarów to poprawia (szerokość = Wysokość, głębokość = Długość, wysokość = Szerokość), karta bez zmian.
-- Podwieszony (w wizualizacji można go postawić), kąt 26° z nazwy i instrukcji, bez typu z biblioteki Capture. Tylko gdy karta
-- nie ma jeszcze wpisu — z wpisem w historii karty (bez autora, opis jak `visualProfileSummary`). Ponowne uruchomienie nic nie
-- zmienia.

DO $revue$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, notes, summary) AS (
    VALUES
      ('932cae76-c83c-4a54-9e54-3164a42fb009'::uuid,
       'Reflektor profilowy 26° — bryła z instrukcji i zdjęć Thomann (360 × 465 × 643 mm). Szerokość i wysokość na karcie zamienione.'::text,
       'Urządzenie oświetleniowe · wymiary z karty: szerokość = Wysokość, głębokość = Długość, wysokość = Szerokość · Projektor gobo, podwieszone · kąt 26° · Capture: typ niewskazany · notatka: Reflektor profilowy 26° — bryła z instrukcji i zdjęć Thomann (360 × 465 × 643 mm). Szerokość i wysokość na karcie zamienione.'::text)
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount, beam_deg, notes)
    SELECT s.equipment_id, 'fixture', 'height', 'length', 'width', 'gobo', 'hanging', 26, s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: Stairville RevueLED 150 Profile — dodane wpisy: %.', inserted;
END
$revue$;
