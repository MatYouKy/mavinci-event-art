-- Rzuty sal i układy sal w lokalizacji (u412, docs/wizualizator.md → „Rzuty i układ sal”).
--
-- `location_plans` (u377) miało jeden rodzaj: rzut obiektu z pliku. Teraz:
-- * `kind = 'object'` — rzut obiektu z pliku (jak dotąd); w CRM można na nim narysować sale i ściany przesuwne (podział);
-- * `kind = 'room'`   — rzut jednej sali (`room_id` — `locations.rooms[].id`), najwyżej jeden na salę; obrys sali rysuje się
--                       na rzucie w CRM;
-- * `kind = 'layout'` — układ sal: rzuty sal (albo sale z wymiarów) ustawione obok siebie w CRM; wizualizator składa z nich
--                       jeden rzut obiektu z częściami sal i ścianami przesuwnymi między nimi.
-- `drawing` — to, co narysowano w CRM (podział: sale z obrysami i pary sal ze ścianą przesuwną; układ: położenie i obrót
-- sal, pary sal ze ścianą przesuwną). `base_dxf_path` — DXF z pliku przed podziałem (rzut po podziale ma nowy DXF,
-- a kolejny podział liczy się zawsze od rzutu z pliku).
-- Uprawnienia bez zmian (odczyt — pracownicy CRM, zmiany — administrator albo „Lokalizacje — zarządzanie”).
-- Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.location_plans ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'object';
ALTER TABLE public.location_plans ADD COLUMN IF NOT EXISTS room_id uuid;
ALTER TABLE public.location_plans ADD COLUMN IF NOT EXISTS drawing jsonb;
ALTER TABLE public.location_plans ADD COLUMN IF NOT EXISTS base_dxf_path text;

ALTER TABLE public.location_plans DROP CONSTRAINT IF EXISTS location_plans_kind;
ALTER TABLE public.location_plans ADD CONSTRAINT location_plans_kind CHECK (
  kind IN ('object', 'room', 'layout') AND ((kind = 'room') = (room_id IS NOT NULL))
);
ALTER TABLE public.location_plans DROP CONSTRAINT IF EXISTS location_plans_drawing;
ALTER TABLE public.location_plans ADD CONSTRAINT location_plans_drawing CHECK (
  drawing IS NULL OR (jsonb_typeof(drawing) = 'object' AND octet_length(drawing::text) <= 262144)
);
ALTER TABLE public.location_plans DROP CONSTRAINT IF EXISTS location_plans_base_dxf_path;
ALTER TABLE public.location_plans ADD CONSTRAINT location_plans_base_dxf_path CHECK (
  base_dxf_path IS NULL OR base_dxf_path LIKE location_id::text || '/' || id::text || '/%.dxf'
);
CREATE UNIQUE INDEX IF NOT EXISTS location_plans_room_plan ON public.location_plans (location_id, room_id) WHERE kind = 'room';

COMMENT ON COLUMN public.location_plans.kind IS
  'object — rzut obiektu z pliku; room — rzut jednej sali (room_id); layout — układ sal złożony w CRM.';
COMMENT ON COLUMN public.location_plans.room_id IS 'Sala lokalizacji (locations.rooms[].id) rzutu sali (kind = room).';
COMMENT ON COLUMN public.location_plans.drawing IS
  'Narysowane w CRM: podział (format podzial: czesci z obrysami, przesuwne — pary części) albo układ (format uklad: sale z położeniem i obrotem, przesuwne — pary sal).';
COMMENT ON COLUMN public.location_plans.base_dxf_path IS 'DXF z pliku przed podziałem w CRM (kolejny podział liczy się od niego).';
