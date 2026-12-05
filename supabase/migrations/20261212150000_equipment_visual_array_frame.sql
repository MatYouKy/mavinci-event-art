-- Katalog wizualizatora: grona głośników (u374, docs/wizualizator.md → „Grona głośników”).
--
-- 1. equipment_visual_profiles.mapp_array_frame — rama do gron w MAPP 3D (np. „MG-MINA forward” dla LINA). Gdy jest wpisana,
--    skrzynie tego modelu ustawione w scenie razem są jednym gronem: w MAPP 3D jeden system „Flown Loudspeaker System” z ramą
--    i kątami między skrzyniami (także grono stojące na subie). W scenie można wybrać skrzynie osobno. Tylko dla głośnika
--    z modelem Meyer Sound.
-- 2. LINA (sprawdzone w MAPP 3D 1.26.1, 05.12.2026): rama „MG-MINA forward” i poprawiona notatka — tylko gdy wpis jest jeszcze
--    taki, jak dodała go migracja 20261212140000 (inaczej nic nie zmienia). Zmiana z wpisem w historii karty (bez autora).
--    Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.equipment_visual_profiles ADD COLUMN IF NOT EXISTS mapp_array_frame text;

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_array_frame;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_array_frame CHECK (
  mapp_array_frame IS NULL
  OR (char_length(btrim(mapp_array_frame)) BETWEEN 1 AND 120 AND kind = 'speaker' AND mapp_model IS NOT NULL)
);

COMMENT ON COLUMN public.equipment_visual_profiles.mapp_array_frame IS
  'Rama do gron w MAPP 3D (np. MG-MINA forward): skrzynie tego modelu w scenie są jednym gronem (Flown Loudspeaker System).';

DO $lina$
DECLARE
  changed integer;
BEGIN
  WITH updated AS (
    UPDATE public.equipment_visual_profiles p
    SET mapp_array_frame = 'MG-MINA forward',
        notes = 'W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — grono na 900-LFC to system z ramą MG-MINA forward (sprawdzone w MAPP 3D 1.26.1).'
    WHERE p.equipment_id = '278b281c-9ddf-4dc3-80df-1e78c7eadc57'
      AND p.kind = 'speaker' AND p.axis_width = 'width' AND p.axis_depth = 'length' AND p.axis_height = 'height'
      AND p.mapp_model = 'LINA' AND p.mapp_proxy IS NULL AND p.mapp_groundstack IS NULL AND p.mapp_array_frame IS NULL
      AND p.speaker_stack = 'ground'
      AND p.notes = 'W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — na 900-LFC idzie skrzynia po skrzyni.'
    RETURNING p.equipment_id
  ), logged AS (
    INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
    SELECT u.equipment_id, NULL, 'visual_profile',
           'Głośnik · MAPP 3D: LINA · na podłodze · notatka: W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — na 900-LFC idzie skrzynia po skrzyni.',
           'Głośnik · MAPP 3D: LINA · grona: rama MG-MINA forward · na podłodze · notatka: W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — grono na 900-LFC to system z ramą MG-MINA forward (sprawdzone w MAPP 3D 1.26.1).',
           'update'
    FROM updated u
    RETURNING 1
  )
  SELECT count(*) INTO changed FROM logged;
  RAISE NOTICE 'Katalog wizualizatora: rama do gron dla LINA — zmienione wpisy: %.', changed;
END
$lina$;
