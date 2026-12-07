-- Katalog wizualizatora: kąty pokrycia głośników (u383, docs/wizualizator.md → „Oś symetrii, przejścia i predykcja (u383)”).
--
-- 1. equipment_visual_profiles.coverage_h_deg / coverage_v_deg — kąt pokrycia z karty producenta: poziomy 1–360°, pionowy
--    1–180°, tylko dla głośnika (puste — nieznany albo zależny od grona, np. subwoofer, pionowe pokrycie line arraya). Edytor
--    wizualizacji rysuje z nich krawędzie pokrycia do wysokości uszu widowni; do cad-service nie trafiają.
-- 2. Kąty z kart producentów (sprawdzone 06.12.2026): QSC K10.2 — 90° × 90° („90° Axisymetric”, qsc.com), RCF ART 932-A —
--    100° × 60° (rcf.it), Meyer Sound LINA — 100° poziomo (pionowe „varies, depending on array length and configuration”,
--    docs.meyersound.com); 900-LFC bez kątów. Tylko gdy pola są jeszcze puste — z wpisem w historii karty (bez autora).
--    Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS coverage_h_deg numeric(4,1);
ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS coverage_v_deg numeric(4,1);

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_coverage;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_coverage CHECK (
  (coverage_h_deg IS NULL OR (coverage_h_deg BETWEEN 1 AND 360 AND kind = 'speaker'))
  AND (coverage_v_deg IS NULL OR (coverage_v_deg BETWEEN 1 AND 180 AND kind = 'speaker'))
);

COMMENT ON COLUMN public.equipment_visual_profiles.coverage_h_deg IS
  'Głośnik: poziomy kąt pokrycia z karty producenta [°] — krawędzie pokrycia w edytorze wizualizacji.';
COMMENT ON COLUMN public.equipment_visual_profiles.coverage_v_deg IS
  'Głośnik: pionowy kąt pokrycia z karty producenta [°]; pusty dla gron (zależy od kątów między skrzyniami) i subwooferów.';

DO $coverage$
DECLARE
  changed integer;
BEGIN
  WITH wanted (equipment_id, h, v, old_summary, new_summary) AS (
    VALUES
      ('b3ad5957-b855-4cd8-b4d1-66221e10bcbb'::uuid, 90.0, 90.0,
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · na statywie',
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · pokrycie 90° × 90° · na statywie'),
      ('6be5c33b-6f0c-4c3e-98d7-fdbbde714565'::uuid, 100.0, 60.0,
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · na statywie',
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · pokrycie 100° × 60° · na statywie'),
      ('278b281c-9ddf-4dc3-80df-1e78c7eadc57'::uuid, 100.0, NULL,
       'Głośnik · MAPP 3D: LINA · grona: rama MG-MINA forward · na podłodze · notatka: W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — grono na 900-LFC to system z ramą MG-MINA forward (sprawdzone w MAPP 3D 1.26.1).',
       'Głośnik · MAPP 3D: LINA · grona: rama MG-MINA forward · pokrycie 100° poziomo · na podłodze · notatka: W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — grono na 900-LFC to system z ramą MG-MINA forward (sprawdzone w MAPP 3D 1.26.1).')
  ), updated AS (
    UPDATE public.equipment_visual_profiles p
    SET coverage_h_deg = w.h, coverage_v_deg = w.v
    FROM wanted w
    WHERE p.equipment_id = w.equipment_id
      AND p.kind = 'speaker' AND p.coverage_h_deg IS NULL AND p.coverage_v_deg IS NULL
    RETURNING p.equipment_id, w.old_summary, w.new_summary
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT u.equipment_id, NULL, 'visual_profile', u.old_summary, u.new_summary, 'update'
    FROM updated u
    RETURNING 1
  )
  SELECT count(*) INTO changed FROM logged;
  RAISE NOTICE 'Katalog wizualizatora: kąty pokrycia głośników — zmienione wpisy: %.', changed;
END
$coverage$;
