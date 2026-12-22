-- Katalog wizualizatora: panel matrycowy Cameo Matrix Panel 3 WW (u532, docs/wizualizator.md → „Panel matrycowy Cameo Matrix Panel
-- 3 WW”).
--
-- Bryła „Lampa retro” (u414, migracja 20261212260000 — musi być uruchomiona wcześniej) dla karty „Cameo MATRIX PANEL 3 WW”:
-- wizualizator rozpoznaje model z marki i modelu karty i rysuje panel z rysunku wymiarowego producenta (Adam Hall, D001819:
-- 580 × 580 × 65 mm, pałąk 613 mm), nie z wymiarów karty. Wymiary z karty bez zamiany (58 × 58 × 6,7 cm), stojący na pałąku
-- (w wizualizacji można go podwiesić), 25 komórek (5 × 5 diod 3 W w odbłyśnikach), kąt 40° z instrukcji, bez typu z biblioteki
-- Capture. Tylko gdy karta nie ma jeszcze wpisu — z wpisem w historii karty (bez autora, opis jak `visualProfileSummary`).
-- Ponowne uruchomienie nic nie zmienia.

DO $matrix$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, notes, summary) AS (
    VALUES
      ('85b8c07f-a9f1-44a3-a51c-1488003bbc15'::uuid,
       'Panel matrycowy 5 × 5 (25 × 3 W, 3300 K) — bryła z rysunku producenta: 580 × 580 × 65 mm, pałąk 613 mm. Kąt 40° z instrukcji.'::text,
       'Urządzenie oświetleniowe · Lampa retro, stojące · 25 komórek, kąt 40° · Capture: typ niewskazany · notatka: Panel matrycowy 5 × 5 (25 × 3 W, 3300 K) — bryła z rysunku producenta: 580 × 580 × 65 mm, pałąk 613 mm. Kąt 40° z instrukcji.'::text)
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount, fixture_cells, beam_deg, notes)
    SELECT s.equipment_id, 'fixture', 'width', 'length', 'height', 'retro', 'standing', 25, 40, s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: Cameo Matrix Panel 3 WW — dodane wpisy: %.', inserted;
END
$matrix$;
