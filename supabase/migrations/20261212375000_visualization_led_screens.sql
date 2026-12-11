-- Makieta ekranu LED w wizualizatorze (u496, docs/wizualizator.md → „Makieta ekranu LED — skala materiału i akceptacja klienta
-- (u496)”).
--
-- 1. equipment_visual_profiles.led_pixels_w / led_pixels_h — rozdzielczość kabinetu ekranu LED [px] w poziomie i w pionie
--    (8–2048, oba albo żaden, tylko kind = 'led_wall'). Rozdzielczość ekranu w wizualizacji = kabinety × piksele kabinetu —
--    skala materiału w „Makiecie ekranu” i rozdzielczość, do której aplikacja kompresuje wgrywany materiał (do 3840 px).
--    Kabinety LED 50 × 50 cm bez rozdzielczości (dziś „LED OUTDOOR”) dostają 192 × 192 px (384 px na metr, rozstaw pikseli
--    2,6 mm — dane z firmy), z wpisem w historii zmian karty (bez autora). Ponowne uruchomienie nic nie zmienia.
-- 2. visualizations.screen_approval — akceptacja materiału i skali ekranu przez klienta w linku (`/wizualizacja/<token>`):
--    {"signature", "name", "accepted_at"}; `signature` — skrót SHA-256 treści ekranów LED sceny (`screenApprovalContent`
--    w visualizationScene.ts: sprzęt, kabinety, grafika / wideo, ułożenie). Zapisuje tylko serwer (klucz serwisowy, po sprawdzeniu
--    tokenu linku). Ekrany zmienione po akceptacji — inny skrót: edytor i link pokazują, że klient akceptuje od nowa.

ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS led_pixels_w smallint;
ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS led_pixels_h smallint;

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_led_pixels;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_led_pixels CHECK (
  (led_pixels_w IS NULL AND led_pixels_h IS NULL)
  OR (kind = 'led_wall' AND led_pixels_w BETWEEN 8 AND 2048 AND led_pixels_h BETWEEN 8 AND 2048)
);

COMMENT ON COLUMN public.equipment_visual_profiles.led_pixels_w IS
  'Kabinet ekranu LED: rozdzielczość kabinetu w poziomie [px] — skala materiału w „Makiecie ekranu” wizualizacji; puste — nieznana.';
COMMENT ON COLUMN public.equipment_visual_profiles.led_pixels_h IS
  'Kabinet ekranu LED: rozdzielczość kabinetu w pionie [px] — skala materiału w „Makiecie ekranu” wizualizacji; puste — nieznana.';

DO $seed$
DECLARE
  updated integer;
BEGIN
  WITH changed AS (
    UPDATE public.equipment_visual_profiles p
    SET led_pixels_w = 192, led_pixels_h = 192
    FROM public.equipment_items i
    WHERE i.id = p.equipment_id
      AND i.deleted_at IS NULL
      AND p.kind = 'led_wall'
      AND p.led_pixels_w IS NULL
      AND p.led_pixels_h IS NULL
      AND (i.dimensions_cm ->> p.axis_width) ~ '^\s*50(\.0+)?\s*$'
      AND (i.dimensions_cm ->> p.axis_height) ~ '^\s*50(\.0+)?\s*$'
    RETURNING p.equipment_id
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT c.equipment_id, NULL, 'visual_profile', NULL, 'Kabinet ekranu LED · kabinet 192 × 192 px (rozdzielczość kabinetu)', 'update'
    FROM changed c
    RETURNING 1
  )
  SELECT count(*) INTO updated FROM logged;
  RAISE NOTICE 'Katalog wizualizatora: rozdzielczość 192 × 192 px dla % kabinetów LED.', updated;
END
$seed$;

ALTER TABLE public.visualizations ADD COLUMN IF NOT EXISTS screen_approval jsonb;

ALTER TABLE public.visualizations DROP CONSTRAINT IF EXISTS visualizations_screen_approval_check;
ALTER TABLE public.visualizations ADD CONSTRAINT visualizations_screen_approval_check CHECK (
  screen_approval IS NULL OR (
    jsonb_typeof(screen_approval) = 'object'
    AND jsonb_typeof(screen_approval -> 'signature') = 'string'
    AND jsonb_typeof(screen_approval -> 'name') = 'string'
    AND jsonb_typeof(screen_approval -> 'accepted_at') = 'string'
  )
);

COMMENT ON COLUMN public.visualizations.screen_approval IS
  'Akceptacja materiału i skali ekranu LED przez klienta w linku: {signature (SHA-256 treści ekranów), name, accepted_at}; zapis tylko serwer.';
