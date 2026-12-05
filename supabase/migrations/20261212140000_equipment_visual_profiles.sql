-- Katalog wizualizatora (u373, docs/wizualizator.md): jak sprzęt z magazynu pokazuje się w wizualizatorze sceny i w plikach
-- dla Capture (MVR) i MAPP 3D. Jeden wpis na pozycję magazynu (`equipment_items`), edycja na karcie sprzętu → „Wizualizacja”
-- (CRM, Mac; telefon — odczyt).
--
-- 1. equipment_visual_profiles:
--    - kind — czym sprzęt jest w wizualizatorze (głośnik, urządzenie oświetleniowe, podest, schody, kabinet LED, segment
--      kratownicy, wieża, stanowisko DJ, inny element);
--    - axis_width / axis_depth / axis_height — który wymiar z CRM (`dimensions_cm`: width, length, height) to szerokość,
--      głębokość i wysokość w wizualizatorze (w CRM wymiary bywają zapisane w innej orientacji, np. kabinet LED);
--    - urządzenie oświetleniowe: typ bryły i domyślne mocowanie, typ z biblioteki Capture (producent, model, tryb DMX,
--      liczba kanałów — Capture dopasowuje urządzenia z MVR po tej nazwie);
--    - głośnik: model Meyer Sound w MAPP 3D albo model zastępczy (inne marki), element nad podstawą w systemie Groundstacked
--      MAPP 3D (bez niego stos idzie skrzynia po skrzyni) i domyślne ustawienie (podłoga / statyw / podwieszenie);
--    - notatka.
--    Pola spoza rodzaju są puste (pilnują tego ograniczenia). Odczyt — każdy aktywny pracownik CRM; zmiany — administrator
--    i „Magazyn — zarządzanie” (equipment_manage), jak sprzęt. Portal sprzedawców bez dostępu.
-- 2. Wpisy dla sprzętu sprawdzonego w Capture i MAPP 3D 1.26.1 (scena testowa, 05.12.2026) — tylko gdy sprzęt istnieje
--    i nie ma jeszcze wpisu; każdy wpis z wpisem w historii zmian karty (bez autora). Ponowne uruchomienie nic nie zmienia.

CREATE TABLE IF NOT EXISTS public.equipment_visual_profiles (
  equipment_id uuid PRIMARY KEY REFERENCES public.equipment_items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('stage', 'stairs', 'led_wall', 'truss', 'lift', 'fixture', 'speaker', 'dj_booth', 'prop')),
  axis_width text NOT NULL DEFAULT 'width' CHECK (axis_width IN ('width', 'length', 'height')),
  axis_depth text NOT NULL DEFAULT 'length' CHECK (axis_depth IN ('width', 'length', 'height')),
  axis_height text NOT NULL DEFAULT 'height' CHECK (axis_height IN ('width', 'length', 'height')),
  fixture_type text CHECK (fixture_type IS NULL OR fixture_type IN ('moving_head', 'par')),
  fixture_mount text CHECK (fixture_mount IS NULL OR fixture_mount IN ('hanging', 'standing')),
  capture_manufacturer text CHECK (capture_manufacturer IS NULL OR char_length(btrim(capture_manufacturer)) BETWEEN 1 AND 120),
  capture_name text CHECK (capture_name IS NULL OR char_length(btrim(capture_name)) BETWEEN 1 AND 200),
  capture_mode text CHECK (capture_mode IS NULL OR char_length(btrim(capture_mode)) BETWEEN 1 AND 200),
  capture_channels integer CHECK (capture_channels IS NULL OR capture_channels BETWEEN 1 AND 512),
  mapp_model text CHECK (mapp_model IS NULL OR char_length(btrim(mapp_model)) BETWEEN 1 AND 120),
  mapp_proxy text CHECK (mapp_proxy IS NULL OR char_length(btrim(mapp_proxy)) BETWEEN 1 AND 120),
  mapp_groundstack text CHECK (mapp_groundstack IS NULL OR char_length(btrim(mapp_groundstack)) BETWEEN 1 AND 120),
  speaker_stack text CHECK (speaker_stack IS NULL OR speaker_stack IN ('ground', 'stand', 'flown')),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT equipment_visual_profiles_axes_distinct
    CHECK (axis_width <> axis_depth AND axis_width <> axis_height AND axis_depth <> axis_height),
  CONSTRAINT equipment_visual_profiles_fixture_fields CHECK (kind = 'fixture' OR (fixture_type IS NULL AND fixture_mount IS NULL
    AND capture_manufacturer IS NULL AND capture_name IS NULL AND capture_mode IS NULL AND capture_channels IS NULL)),
  CONSTRAINT equipment_visual_profiles_fixture_required CHECK (kind <> 'fixture' OR (fixture_type IS NOT NULL AND fixture_mount IS NOT NULL)),
  CONSTRAINT equipment_visual_profiles_capture_name
    CHECK ((capture_manufacturer IS NULL) = (capture_name IS NULL) AND (capture_name IS NOT NULL OR (capture_mode IS NULL AND capture_channels IS NULL))),
  CONSTRAINT equipment_visual_profiles_speaker_fields CHECK (kind = 'speaker'
    OR (mapp_model IS NULL AND mapp_proxy IS NULL AND mapp_groundstack IS NULL AND speaker_stack IS NULL)),
  CONSTRAINT equipment_visual_profiles_speaker_required
    CHECK (kind <> 'speaker' OR (speaker_stack IS NOT NULL AND ((mapp_model IS NULL) <> (mapp_proxy IS NULL)))),
  CONSTRAINT equipment_visual_profiles_groundstack CHECK (mapp_groundstack IS NULL OR mapp_model IS NOT NULL)
);

COMMENT ON TABLE public.equipment_visual_profiles IS
  'Katalog wizualizatora: rodzaj sprzętu w wizualizatorze, orientacja wymiarów z CRM, typ w bibliotece Capture, model MAPP 3D.';

-- Zmiana katalogu wizualizatora: administrator albo „Magazyn — zarządzanie” (jak `can(…, 'equipment_manage')` w aplikacji), bez
-- portalu sprzedawców.
CREATE OR REPLACE FUNCTION public.equipment_visual_can_manage()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = public.current_crm_employee_id() AND e.is_active
    AND NOT public.current_session_is_seller_portal()
    AND (e.role = 'admin' OR e.access_level = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'))
      OR 'equipment_manage' = ANY(coalesce(e.permissions, '{}'))));
$function$;
REVOKE ALL ON FUNCTION public.equipment_visual_can_manage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipment_visual_can_manage() TO authenticated, service_role;

-- Data i autor ostatniej zmiany (autor z sesji pracownika; zapis bez sesji, np. migracja — bez autora).
CREATE OR REPLACE FUNCTION public.equipment_visual_profiles_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := public.current_crm_employee_id();
  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS equipment_visual_profiles_touch ON public.equipment_visual_profiles;
CREATE TRIGGER equipment_visual_profiles_touch BEFORE INSERT OR UPDATE ON public.equipment_visual_profiles
  FOR EACH ROW EXECUTE FUNCTION public.equipment_visual_profiles_touch();

ALTER TABLE public.equipment_visual_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equipment_visual_profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.equipment_visual_profiles TO authenticated;
GRANT ALL ON public.equipment_visual_profiles TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_equipment_visual_profiles ON public.equipment_visual_profiles;
CREATE POLICY seller_portal_deny_equipment_visual_profiles ON public.equipment_visual_profiles AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS equipment_visual_profiles_read ON public.equipment_visual_profiles;
CREATE POLICY equipment_visual_profiles_read ON public.equipment_visual_profiles FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);
DROP POLICY IF EXISTS equipment_visual_profiles_manage ON public.equipment_visual_profiles;
CREATE POLICY equipment_visual_profiles_manage ON public.equipment_visual_profiles FOR ALL TO authenticated
  USING (public.equipment_visual_can_manage()) WITH CHECK (public.equipment_visual_can_manage());

-- 2. Sprzęt sprawdzony w Capture i MAPP 3D (scena testowa wizualizatora, u366–u371). Opis w historii zmian karty — jak
--    `visualProfileSummary` w `src/lib/CRM/equipment/visualProfile.ts` (wpisy wygenerowane tym modułem).
DO $seed$
DECLARE
  inserted integer;
BEGIN
  WITH seed (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount, capture_manufacturer, capture_name,
             capture_mode, capture_channels, mapp_model, mapp_proxy, mapp_groundstack, speaker_stack, notes, summary) AS (
    VALUES
      -- podest
      ('470b908a-272b-447f-9f63-26809efef07b'::uuid, 'stage', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Podest sceniczny'),
      -- schody
      ('decaa66a-7f2b-4b7a-9b66-926688631067'::uuid, 'stairs', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Schody'),
      -- led
      ('2957dbf1-41aa-4914-a48c-536919a2aa8a'::uuid, 'led_wall', 'width', 'height', 'length', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, 'Kabinet 50 × 50 cm; na karcie „Wysokość” 8,2 cm to grubość kabinetu.',
       'Kabinet ekranu LED · wymiary z karty: szerokość = Szerokość, głębokość = Wysokość, wysokość = Długość · notatka: Kabinet 50 × 50 cm; na karcie „Wysokość” 8,2 cm to grubość kabinetu.'),
      -- truss2
      ('2290e482-0bf4-4e89-ac22-c3b6c402ccb0'::uuid, 'truss', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Segment kratownicy'),
      -- wieza
      ('8fe80664-954d-4783-b881-d592ab8af9e8'::uuid, 'lift', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Wieża / winda'),
      -- k10
      ('1fdfe18f-c1fd-4eb4-8f7c-fd8ffc526142'::uuid, 'fixture', 'width', 'length', 'height', 'moving_head', 'hanging', 'Clay Paky', 'A.leda B-EYE K10', 'Standard [Control=Dual]', 21, NULL, NULL, NULL, NULL, 'Typ w Capture wskazany ręcznie („Identyfikuj…”) — do potwierdzenia, czy to oryginał Clay Paky.',
       'Urządzenie oświetleniowe · Głowa ruchoma, podwieszone · Capture: Clay Paky A.leda B-EYE K10, tryb Standard [Control=Dual], 21 kan. DMX · notatka: Typ w Capture wskazany ręcznie („Identyfikuj…”) — do potwierdzenia, czy to oryginał Clay Paky.'),
      -- focus60
      ('e28be140-25d2-4a99-8138-a815776aef6a'::uuid, 'fixture', 'width', 'length', 'height', 'moving_head', 'standing', 'Light4Me', 'Focus 60 LED Spot', 'Standard', 13, NULL, NULL, NULL, NULL, NULL,
       'Urządzenie oświetleniowe · Głowa ruchoma, stojące · Capture: Light4Me Focus 60 LED Spot, tryb Standard, 13 kan. DMX'),
      -- par
      ('34ce539e-7a97-4479-8bbc-62a47e14465a'::uuid, 'fixture', 'width', 'length', 'height', 'par', 'standing', 'Shehds', 'LED Flat Par 7x18W RGBWA+UV Light', '10 Channel', 10, NULL, NULL, NULL, NULL, NULL,
       'Urządzenie oświetleniowe · Reflektor PAR, stojące · Capture: Shehds LED Flat Par 7x18W RGBWA+UV Light, tryb 10 Channel, 10 kan. DMX'),
      -- lina
      ('278b281c-9ddf-4dc3-80df-1e78c7eadc57'::uuid, 'speaker', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, 'LINA', NULL, NULL, 'ground', 'W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — na 900-LFC idzie skrzynia po skrzyni.',
       'Głośnik · MAPP 3D: LINA · na podłodze · notatka: W MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC — na 900-LFC idzie skrzynia po skrzyni.'),
      -- lfc900
      ('2f90d735-9e51-49a2-b4d3-fb2f0f22b0aa'::uuid, 'speaker', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, '900-LFC', NULL, '900-LFC front facing', 'ground', NULL,
       'Głośnik · MAPP 3D: 900-LFC (Groundstacked: 900-LFC front facing) · na podłodze'),
      -- k102
      ('b3ad5957-b855-4cd8-b4d1-66221e10bcbb'::uuid, 'speaker', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, 'ULTRA-X40 (110 x 50)', NULL, 'stand', NULL,
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · na statywie'),
      -- art932
      ('6be5c33b-6f0c-4c3e-98d7-fdbbde714565'::uuid, 'speaker', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, 'ULTRA-X40 (110 x 50)', NULL, 'stand', NULL,
       'Głośnik · MAPP 3D: model zastępczy ULTRA-X40 (110 x 50) · na statywie'),
      -- dj120
      ('7728fd07-2db3-4359-8350-e72908bceb89'::uuid, 'dj_booth', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Stanowisko DJ'),
      -- hazer
      ('bd744b17-3574-4f67-a7be-d1ed68596f6d'::uuid, 'prop', 'width', 'length', 'height', NULL, NULL, NULL, NULL, NULL, NULL::integer, NULL, NULL, NULL, NULL, NULL,
       'Inny element')
  ), added AS (
    INSERT INTO public.equipment_visual_profiles (equipment_id, kind, axis_width, axis_depth, axis_height, fixture_type, fixture_mount,
      capture_manufacturer, capture_name, capture_mode, capture_channels, mapp_model, mapp_proxy, mapp_groundstack, speaker_stack, notes)
    SELECT s.equipment_id, s.kind, s.axis_width, s.axis_depth, s.axis_height, s.fixture_type, s.fixture_mount, s.capture_manufacturer,
           s.capture_name, s.capture_mode, s.capture_channels, s.mapp_model, s.mapp_proxy, s.mapp_groundstack, s.speaker_stack, s.notes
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
  RAISE NOTICE 'Katalog wizualizatora: dodano % wpisów sprawdzonego sprzętu.', inserted;
END
$seed$;
