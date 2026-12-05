-- Rzuty obiektu w lokalizacji (u377, docs/wizualizator.md → „Rzuty obiektu”).
--
-- Jeden rzut na obiekt albo jego część (np. Hotel Omega: Nautica I–III i Concordia na jednym rysunku). Plik od hotelu
-- albo architekta (DXF, DWG, wektorowy PDF) przetwarza wizualizator na serwerze (cad-service, `POST /v1/rzut`):
-- podsumowanie, części sal z warstwy CZESCI_SAL (nazwa, wysokość, pole, obrys), ściany przesuwne między nimi, podgląd PNG
-- i — dla DWG i PDF — DXF w metrach. Części sal są dopasowane do sal lokalizacji (`locations.rooms`) po nazwie.
--
-- 1. Prywatny magazyn plików `location-plans` (do 100 MB na plik): `<id lokalizacji>/<id rzutu>/…`.
-- 2. Tabela `location_plans`. Odczyt — pracownicy CRM (bez portalu sprzedawców); zmiany — administrator albo
--    „Lokalizacje — zarządzanie” (`locations_manage`), jak materiały lokalizacji.
-- Ponowne uruchomienie nic nie zmienia.

CREATE OR REPLACE FUNCTION public.location_plans_can_manage()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = public.current_crm_employee_id() AND e.is_active
    AND NOT public.current_session_is_seller_portal()
    AND (e.role = 'admin' OR e.access_level = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'))
      OR 'locations_manage' = ANY(coalesce(e.permissions, '{}'))));
$function$;
REVOKE ALL ON FUNCTION public.location_plans_can_manage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.location_plans_can_manage() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.location_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  name text NOT NULL,
  source_name text NOT NULL,
  source_path text NOT NULL,
  dxf_path text,
  preview_path text NOT NULL,
  report jsonb NOT NULL,
  room_ids uuid[] NOT NULL DEFAULT '{}',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT location_plans_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT location_plans_source_name CHECK (char_length(btrim(source_name)) BETWEEN 1 AND 255),
  CONSTRAINT location_plans_paths CHECK (
    source_path LIKE location_id::text || '/' || id::text || '/%'
    AND preview_path LIKE location_id::text || '/' || id::text || '/%.png'
    AND (dxf_path IS NULL OR dxf_path LIKE location_id::text || '/' || id::text || '/%.dxf')
  ),
  CONSTRAINT location_plans_report CHECK (jsonb_typeof(report) = 'object')
);
CREATE INDEX IF NOT EXISTS location_plans_location ON public.location_plans (location_id, sort_order);
CREATE INDEX IF NOT EXISTS location_plans_rooms ON public.location_plans USING gin (room_ids);

COMMENT ON TABLE public.location_plans IS
  'Rzuty obiektu w lokalizacji: plik od hotelu/architekta, DXF w metrach, podgląd i raport wizualizatora (części sal dopasowane do sal po nazwie).';
COMMENT ON COLUMN public.location_plans.report IS
  'Raport wizualizatora (cad-service, POST /v1/rzut): sala, czesci (nazwa, wysokosc_m, pole_m2, obrys), sciany_przesuwne, sciany, ostrzezenia.';
COMMENT ON COLUMN public.location_plans.room_ids IS 'Sale lokalizacji (locations.rooms[].id) dopasowane po nazwie do części rzutu.';

-- Data i autor zmian (autor z sesji pracownika).
CREATE OR REPLACE FUNCTION public.location_plans_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := public.current_crm_employee_id();
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := public.current_crm_employee_id();
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.location_id := OLD.location_id;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS location_plans_touch ON public.location_plans;
CREATE TRIGGER location_plans_touch BEFORE INSERT OR UPDATE ON public.location_plans
  FOR EACH ROW EXECUTE FUNCTION public.location_plans_touch();

ALTER TABLE public.location_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.location_plans FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.location_plans TO authenticated;
GRANT ALL ON public.location_plans TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_location_plans ON public.location_plans;
CREATE POLICY seller_portal_deny_location_plans ON public.location_plans AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS location_plans_read ON public.location_plans;
CREATE POLICY location_plans_read ON public.location_plans FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);
DROP POLICY IF EXISTS location_plans_manage ON public.location_plans;
CREATE POLICY location_plans_manage ON public.location_plans FOR ALL TO authenticated
  USING (public.location_plans_can_manage()) WITH CHECK (public.location_plans_can_manage());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('location-plans', 'location-plans', false, 104857600,
        ARRAY['image/vnd.dxf', 'image/vnd.dwg', 'application/acad', 'application/pdf', 'image/png'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Location plans view" ON storage.objects;
CREATE POLICY "Location plans view" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'location-plans' AND public.current_crm_employee_id() IS NOT NULL
    AND NOT public.current_session_is_seller_portal()
    AND EXISTS (SELECT 1 FROM public.locations l WHERE l.id::text = (storage.foldername(objects.name))[1]));

DROP POLICY IF EXISTS "Location plans insert" ON storage.objects;
CREATE POLICY "Location plans insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'location-plans' AND public.location_plans_can_manage()
    AND EXISTS (SELECT 1 FROM public.locations l WHERE l.id::text = (storage.foldername(objects.name))[1]));

DROP POLICY IF EXISTS "Location plans update" ON storage.objects;
CREATE POLICY "Location plans update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'location-plans' AND public.location_plans_can_manage())
  WITH CHECK (bucket_id = 'location-plans' AND public.location_plans_can_manage());

DROP POLICY IF EXISTS "Location plans delete" ON storage.objects;
CREATE POLICY "Location plans delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'location-plans' AND public.location_plans_can_manage());
