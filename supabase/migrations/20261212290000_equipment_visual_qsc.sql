-- Katalog wizualizatora: głośniki QSC K12.2 i KS212C (u441, docs/wizualizator.md → „Głośniki QSC K10.2, K12.2 i KS212C
-- z rysunków producenta”).
--
-- 1. QSC K12.2 — głośnik na statywie; w MAPP 3D model zastępczy ULTRA-X40 (110 x 50), jak K10.2 i inne głośniki punktowe innych
--    producentów; pokrycie 75° × 75° („75° Axisymetric”, instrukcja K.2 Series, sprawdzone 08.12.2026).
-- 2. QSC KS212C — subwoofer na podłodze. Na karcie „Wysokość” 85,1 cm to głębokość z kółkami, a „Długość” 62,2 cm — wysokość
--    (instrukcja KS Series: 622 × 394 × 851 mm, H × W × D z kółkami), stąd wymiary z karty: głębokość = Wysokość, wysokość =
--    Długość. W MAPP 3D model zastępczy 900-LFC do szacunków (KS212C jest kardioidalny — instrukcja: do 15 dB tłumienia do tyłu
--    przy 70 Hz; 900-LFC MAPP 3D liczy jak subwoofer bez kardioidy); bez kątów pokrycia (subwoofer).
-- Wygląd w wizualizacji (bryły z rysunków QSC) nie zależy od tych wpisów — tylko od marki i modelu karty (`visualizationQsc.ts`);
-- wpisy dodają oba głośniki do palety wizualizatora. K10.2 ma wpis od 20261212140000. Tylko gdy karta nie ma jeszcze wpisu —
-- z wpisem w historii karty (bez autora, opis jak `visualProfileSummary`). Ponowne uruchomienie nic nie zmienia.

DO $qsc$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, axis_width, axis_depth, axis_height, mapp_proxy, speaker_stack, coverage_h_deg, coverage_v_deg, notes, summary) AS (
    VALUES
      -- k122
      ('f21f36eb-f485-4c18-a113-dc786d3732d6'::uuid, 'width', 'length', 'height', 'ULTRA-X40 (110 x 50)', 'stand', 75.0::numeric, 75.0::numeric,
       NULL::text,
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · pokrycie 75° × 75° · na statywie'),
      -- ks212c
      ('abcc50da-df93-43ab-806d-84194cc43ee7'::uuid, 'width', 'height', 'length', '900-LFC', 'ground', NULL, NULL,
       'Na karcie „Wysokość” 85,1 cm to głębokość z kółkami, „Długość” 62,2 cm — wysokość (QSC: 622 × 394 × 851 mm). MAPP 3D: 900-LFC jako model zastępczy do szacunków — KS212C jest kardioidalny.',
       'Głośnik · wymiary z karty: szerokość = Szerokość, głębokość = Wysokość, wysokość = Długość · MAPP 3D: model zastępczy 900-LFC · na podłodze · notatka: Na karcie „Wysokość” 85,1 cm to głębokość z kółkami, „Długość” 62,2 cm — wysokość (QSC: 622 × 394 × 851 mm). MAPP 3D: 900-LFC jako model zastępczy do szacunków — KS212C jest kardioidalny.')
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, mapp_proxy, speaker_stack,
      coverage_h_deg, coverage_v_deg, notes)
    SELECT s.equipment_id, 'speaker', s.axis_width, s.axis_depth, s.axis_height, s.mapp_proxy, s.speaker_stack, s.coverage_h_deg,
           s.coverage_v_deg, s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: głośniki QSC — dodane wpisy: %.', inserted;
END
$qsc$;
