-- Katalog wizualizatora: lampy retro i belki LED, komórki i kąt świecenia (u414, docs/wizualizator.md → „Lampy retro i belki LED
-- (u414)”).
--
-- 1. equipment_visual_profiles.fixture_type — nowe bryły urządzeń: `retro` (lampa retro: okrągłe komórki z odbłyśnikami
--    i żarówkami, np. Portman) i `bar` (belka LED: sekcje diod w rzędzie, np. do podświetlenia ściany).
-- 2. fixture_cells — ile komórek / sekcji / diod widać z przodu (1–64; lampa retro, belka LED, PAR), fixture_layout — układ
--    komórek lampy retro (`hex` — w plastrze, `line` — w jednym rzędzie), beam_deg — kąt świecenia z karty producenta (2–120°,
--    urządzenie oświetleniowe). Puste — liczba z bryły, układ z wymiarów, w wizualizacji kąt domyślny bryły.
-- 3. Wpisy dla sprzętu z magazynu — tylko gdy sprzęt istnieje i nie ma jeszcze wpisu; każdy z wpisem w historii zmian karty
--    (bez autora, opis jak `visualProfileSummary`). Ponowne uruchomienie nic nie zmienia.
--    - Portman P1 EVO — lampa retro, 7 komórek w plastrze, 94° (bhphotovideo.com: „Pixel Zones 7”, „Beam Angle 94°”);
--    - Portman Lights P2 EVO — lampa retro, 6 komórek w jednym rzędzie („six vertically arranged … light cells”), 94° jak
--      EVO Element (połowa P2 EVO z tymi samymi źródłami światła i pikselami — fullcompass.com);
--    - Chińczyk 6x50W RGB LED Retro (YUER) — lampa retro, 6 komórek w jednym rzędzie (z nazwy: 6 × 50 W), kąt nieznany;
--    - LedBar Basic Light BAR LED 8 (Light4Me) — belka LED, 8 sekcji, 30° („8 independent sections”, „30° beam angle” —
--      musicexpress.pl, muziker.pt); LEDBAR Mega Light Bar Led 8 RGB — belka LED, 8 sekcji (z nazwy), kąt nieznany. Długość belki
--      107 cm jest w polu „Długość” karty — szerokość w wizualizatorze = „Długość”, głębokość = „Szerokość”;
--    - Pixel Bar RGBWA+UV 18 (SHEHDS) — belka LED, 18 diod (z nazwy), kąt nieznany;
--    - LED PAR 18X18 IP65 (AICPOSE) — reflektor PAR, 18 diod (z nazwy), kąt nieznany.
--    Wszystkie stojące (na podłodze / statywie); typ z biblioteki Capture — do wskazania na karcie.

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_fixture_type_check;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_fixture_type_check
  CHECK (fixture_type IS NULL OR fixture_type IN ('moving_head', 'par', 'retro', 'bar'));

ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS fixture_cells smallint;
ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS fixture_layout text;
ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS beam_deg numeric(4,1);

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_fixture_light;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_fixture_light CHECK (
  (fixture_cells IS NULL OR (fixture_cells BETWEEN 1 AND 64 AND kind = 'fixture' AND fixture_type IN ('par', 'retro', 'bar')))
  AND (fixture_layout IS NULL OR (fixture_layout IN ('hex', 'line') AND kind = 'fixture' AND fixture_type = 'retro'))
  AND (beam_deg IS NULL OR (beam_deg BETWEEN 2 AND 120 AND kind = 'fixture'))
);

COMMENT ON COLUMN public.equipment_visual_profiles.fixture_cells IS
  'Urządzenie oświetleniowe (lampa retro, belka LED, PAR): komórki / sekcje / diody widoczne z przodu; puste — z bryły.';
COMMENT ON COLUMN public.equipment_visual_profiles.fixture_layout IS
  'Lampa retro: układ komórek — hex (w plastrze) albo line (w jednym rzędzie); puste — z wymiarów.';
COMMENT ON COLUMN public.equipment_visual_profiles.beam_deg IS
  'Urządzenie oświetleniowe: kąt świecenia z karty producenta [°] — domyślny kąt w „Światłach” wizualizacji; puste — nieznany.';

DO $seed$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, axis_width, axis_depth, axis_height, fixture_type, fixture_cells, fixture_layout, beam_deg, notes, summary) AS (
    VALUES
      ('c271f2a0-63e3-4c22-bf61-69e591721bd0'::uuid, 'width', 'length', 'height', 'retro', 7::smallint, 'hex', 94.0::numeric, NULL,
       'Urządzenie oświetleniowe · Lampa retro, stojące · 7 komórek w plastrze, kąt 94° · Capture: typ niewskazany'),
      ('ef3d7bec-b3d2-4069-8370-6cb4cef83e86'::uuid, 'width', 'length', 'height', 'retro', 6::smallint, 'line', 94.0::numeric,
       'Kąt 94° jak w EVO Element — połowa P2 EVO z tymi samymi źródłami światła i pikselami (fullcompass.com).',
       'Urządzenie oświetleniowe · Lampa retro, stojące · 6 komórek w jednym rzędzie, kąt 94° · Capture: typ niewskazany · notatka: Kąt 94° jak w EVO Element — połowa P2 EVO z tymi samymi źródłami światła i pikselami (fullcompass.com).'),
      ('f582ad56-6aee-4c3f-b673-f43fdf3ea186'::uuid, 'width', 'length', 'height', 'retro', 6::smallint, 'line', NULL::numeric, NULL,
       'Urządzenie oświetleniowe · Lampa retro, stojące · 6 komórek w jednym rzędzie · Capture: typ niewskazany'),
      ('b208d582-a5bb-4b77-87c1-a579f412f38d'::uuid, 'length', 'width', 'height', 'bar', 8::smallint, NULL, 30.0::numeric, NULL,
       'Urządzenie oświetleniowe · wymiary z karty: szerokość = Długość, głębokość = Szerokość, wysokość = Wysokość · Belka LED, stojące · 8 sekcji, kąt 30° · Capture: typ niewskazany'),
      ('7be76da2-1241-4c20-a4ed-5d5f74bc1b50'::uuid, 'length', 'width', 'height', 'bar', 8::smallint, NULL, NULL::numeric, NULL,
       'Urządzenie oświetleniowe · wymiary z karty: szerokość = Długość, głębokość = Szerokość, wysokość = Wysokość · Belka LED, stojące · 8 sekcji · Capture: typ niewskazany'),
      ('f2f267b8-9e7d-4d7c-b976-4af1e606e83e'::uuid, 'width', 'length', 'height', 'bar', 18::smallint, NULL, NULL::numeric, NULL,
       'Urządzenie oświetleniowe · Belka LED, stojące · 18 sekcji · Capture: typ niewskazany'),
      ('3942b2d6-a2dd-4f72-bd36-aa93c1f89b5b'::uuid, 'width', 'length', 'height', 'par', 18::smallint, NULL, NULL::numeric, NULL,
       'Urządzenie oświetleniowe · Reflektor PAR, stojące · 18 diod · Capture: typ niewskazany')
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount,
      fixture_cells, fixture_layout, beam_deg, notes)
    SELECT s.equipment_id, 'fixture', s.axis_width, s.axis_depth, s.axis_height, s.fixture_type, 'standing', s.fixture_cells,
           s.fixture_layout, s.beam_deg, s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: dodano % wpisów lamp retro, belek LED i PAR.', inserted;
END
$seed$;
