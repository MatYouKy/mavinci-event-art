-- Wizualizacje w Strefie sprzedawcy (u379, docs/wizualizator.md → „Wizualizacje”).
--
-- Wizualizacja to scena na rzucie obiektu (lokalizacja → „Rzuty obiektu”): wybrane części sal (sale łączone), scena,
-- ekran LED, kratownice, sprzęt z magazynu, stoły. Przygotowuje ją sprzedawca (CRM i Mac), przypina do oferty albo
-- eventu. Pliki liczy wizualizator na serwerze (cad-service, `POST /v1/pakiet`): MVR dla Capture, projekt MAPP 3D, GLB,
-- USDZ, rzut i widoki. „Wyślij do magazynu” kopiuje je do plików eventu (folder „Wizualizacja”); link dla klienta
-- (`/wizualizacja/<token>`) pokazuje rzut i widoki bez logowania.
--
-- 1. `location_plans.lines_path` — linie rzutu dla edytora (JSON z wizualizatora); magazyn `location-plans` przyjmuje JSON.
-- 2. `visualizations_can(scope)`: podgląd — jak Prezentacje (`presentations_*`, `offers_*`); tworzenie — przygotowanie
--    prezentacji albo ofert (`presentations_manage`, `offers_create`, `offers_manage`); zmiany cudzych — `presentations_manage`
--    albo `offers_manage`. Własne wizualizacje zmienia autor. Portal sprzedawców bez dostępu.
-- 3. Tabela `visualizations` (scena w JSON z numerem wersji, powiązania, ostatnie pliki, link dla klienta).
-- 4. Prywatny magazyn `visualizations` (do 200 MB na plik): `<id wizualizacji>/<wersja>/…`.
-- Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.location_plans ADD COLUMN IF NOT EXISTS lines_path text;
ALTER TABLE public.location_plans DROP CONSTRAINT IF EXISTS location_plans_lines_path;
ALTER TABLE public.location_plans ADD CONSTRAINT location_plans_lines_path
  CHECK (lines_path IS NULL OR lines_path LIKE location_id::text || '/' || id::text || '/%.json');
COMMENT ON COLUMN public.location_plans.lines_path IS
  'Linie rzutu dla edytora wizualizacji (cad-service: format mavinci-rzut-linie — ściany, ściany przesuwne, drzwi, reszta w metrach).';

UPDATE storage.buckets SET allowed_mime_types = array_append(allowed_mime_types, 'application/json')
WHERE id = 'location-plans' AND NOT ('application/json' = ANY(coalesce(allowed_mime_types, '{}')));

CREATE OR REPLACE FUNCTION public.visualizations_can(p_scope text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce((
    SELECT NOT public.current_session_is_seller_portal() AND (
      e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'::text[]))
      OR coalesce(e.permissions, '{}'::text[]) && CASE p_scope
        WHEN 'view' THEN ARRAY['presentations_view', 'presentations_manage', 'offers_view', 'offers_create', 'offers_manage']
        WHEN 'edit' THEN ARRAY['presentations_manage', 'offers_create', 'offers_manage']
        WHEN 'manage' THEN ARRAY['presentations_manage', 'offers_manage']
        ELSE ARRAY[]::text[]
      END
    )
    FROM public.employees e
    WHERE e.id = public.current_crm_employee_id() AND coalesce(e.is_active, true)
  ), false);
$function$;
REVOKE ALL ON FUNCTION public.visualizations_can(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualizations_can(text) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.visualizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
  plan_id uuid REFERENCES public.location_plans(id) ON DELETE SET NULL,
  parts text[] NOT NULL DEFAULT '{}',
  scene jsonb NOT NULL DEFAULT '{"items": []}'::jsonb,
  revision integer NOT NULL DEFAULT 1,
  offer_id uuid REFERENCES public.offers(id) ON DELETE SET NULL,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  inquiry_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  build jsonb,
  built_revision integer,
  share_token text UNIQUE,
  shared_at timestamptz,
  sent_to_event_at timestamptz,
  sent_to_event_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT visualizations_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT visualizations_scene CHECK (jsonb_typeof(scene) = 'object' AND jsonb_typeof(scene -> 'items') = 'array'),
  CONSTRAINT visualizations_build CHECK (build IS NULL OR jsonb_typeof(build) = 'object'),
  CONSTRAINT visualizations_share_token CHECK (share_token IS NULL OR share_token ~ '^[A-Za-z0-9_-]{32,64}$'),
  CONSTRAINT visualizations_parts CHECK (cardinality(parts) <= 50)
);
CREATE INDEX IF NOT EXISTS visualizations_updated ON public.visualizations (updated_at DESC);
CREATE INDEX IF NOT EXISTS visualizations_offer ON public.visualizations (offer_id) WHERE offer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visualizations_event ON public.visualizations (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visualizations_location ON public.visualizations (location_id) WHERE location_id IS NOT NULL;

COMMENT ON TABLE public.visualizations IS
  'Wizualizacje (Strefa sprzedawcy): scena na rzucie obiektu, powiązanie z ofertą/eventem/zapytaniem, pliki z wizualizatora, link dla klienta.';
COMMENT ON COLUMN public.visualizations.scene IS
  'Scena w układzie rzutu (format mavinci-wizualizacja: elementy z pozycją w metrach i kierunkiem w stopniach) — docs/wizualizator.md.';
COMMENT ON COLUMN public.visualizations.revision IS 'Wersja sceny — rośnie przy każdej zmianie sceny (wyzwalacz); zapis z CRM i Maca sprawdza wersję.';
COMMENT ON COLUMN public.visualizations.build IS
  'Ostatnie przeliczenie w wizualizatorze: wersja sceny, ścieżki plików w magazynie visualizations, podsumowanie (MAPP 3D, magazyn).';

-- Data, autor i wersja sceny (autor z sesji pracownika).
CREATE OR REPLACE FUNCTION public.visualizations_touch()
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
    NEW.revision := 1;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.revision := CASE WHEN NEW.scene IS DISTINCT FROM OLD.scene OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
      OR NEW.parts IS DISTINCT FROM OLD.parts THEN OLD.revision + 1 ELSE OLD.revision END;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS visualizations_touch ON public.visualizations;
CREATE TRIGGER visualizations_touch BEFORE INSERT OR UPDATE ON public.visualizations
  FOR EACH ROW EXECUTE FUNCTION public.visualizations_touch();

ALTER TABLE public.visualizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visualizations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visualizations TO authenticated;
GRANT ALL ON public.visualizations TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_visualizations ON public.visualizations;
CREATE POLICY seller_portal_deny_visualizations ON public.visualizations AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS visualizations_read ON public.visualizations;
CREATE POLICY visualizations_read ON public.visualizations FOR SELECT TO authenticated
  USING (public.visualizations_can('view'));
DROP POLICY IF EXISTS visualizations_insert ON public.visualizations;
CREATE POLICY visualizations_insert ON public.visualizations FOR INSERT TO authenticated
  WITH CHECK (public.visualizations_can('edit'));
DROP POLICY IF EXISTS visualizations_update ON public.visualizations;
CREATE POLICY visualizations_update ON public.visualizations FOR UPDATE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()))
  WITH CHECK (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));
DROP POLICY IF EXISTS visualizations_delete ON public.visualizations;
CREATE POLICY visualizations_delete ON public.visualizations FOR DELETE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));

-- Dostęp do plików wizualizacji (pierwszy folder ścieżki = id wizualizacji) — te same reguły co do wiersza.
CREATE OR REPLACE FUNCTION public.visualization_file_access(p_folder text, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.visualizations v
    WHERE v.id::text = p_folder
      AND CASE WHEN p_write
        THEN public.visualizations_can('manage') OR (public.visualizations_can('edit') AND v.created_by = public.current_crm_employee_id())
        ELSE public.visualizations_can('view') END
  );
$function$;
REVOKE ALL ON FUNCTION public.visualization_file_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualization_file_access(text, boolean) TO authenticated, service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('visualizations', 'visualizations', false, 209715200,
        ARRAY['application/octet-stream', 'application/zip', 'model/gltf-binary', 'model/vnd.usdz+zip', 'image/png',
              'image/vnd.dxf', 'text/csv', 'application/json'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Visualizations view" ON storage.objects;
CREATE POLICY "Visualizations view" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'visualizations' AND public.visualization_file_access((storage.foldername(objects.name))[1], false));

DROP POLICY IF EXISTS "Visualizations insert" ON storage.objects;
CREATE POLICY "Visualizations insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'visualizations' AND public.visualization_file_access((storage.foldername(objects.name))[1], true));

DROP POLICY IF EXISTS "Visualizations update" ON storage.objects;
CREATE POLICY "Visualizations update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'visualizations' AND public.visualization_file_access((storage.foldername(objects.name))[1], true))
  WITH CHECK (bucket_id = 'visualizations' AND public.visualization_file_access((storage.foldername(objects.name))[1], true));

DROP POLICY IF EXISTS "Visualizations delete" ON storage.objects;
CREATE POLICY "Visualizations delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'visualizations' AND public.visualization_file_access((storage.foldername(objects.name))[1], true));
