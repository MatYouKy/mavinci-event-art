-- Wizualizacje: przypisanie do pracownika i wizualizacje publiczne (u393, docs/wizualizator.md → „Moje i publiczne”).
--
-- 1. `owner_id` — pracownik, do którego wizualizacja jest przypisana (nowa — autor; istniejące — autor). Przypisany
--    pracownik może przekazać wizualizację innemu, osoba z zarządzaniem (`visualizations_can('manage')`) — przypisać każdą
--    (`visualization_assign`; lista pracowników do wyboru — `visualization_owner_candidates`: aktywni, którzy mogą tworzyć
--    wizualizacje).
-- 2. `is_public` — wizualizacja publiczna: widzą ją wszyscy z dostępem do wizualizacji (lista „Publiczne”, gotowe
--    wizualizacje lokalizacji przy nowej wizualizacji — „Zacznij od tej” robi kopię przypisaną do siebie). `published_at` —
--    kiedy ostatnio upubliczniona.
-- 3. Prywatną wizualizację widzi przypisany pracownik, zarządzanie i osoby, które widzą przypiętą ofertę, event albo
--    zapytanie (RLS tych tabel). Zmienia i usuwa przypisany pracownik albo zarządzanie (dawniej: autor).
-- 4. Pliki wizualizacji (magazyn `visualizations`) — te same reguły co wiersz (funkcja z prawami wywołującego).
-- Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.visualizations ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.employees(id) ON DELETE SET NULL;
ALTER TABLE public.visualizations ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE public.visualizations ADD COLUMN IF NOT EXISTS published_at timestamptz;
CREATE INDEX IF NOT EXISTS visualizations_owner ON public.visualizations (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visualizations_public ON public.visualizations (location_id, updated_at DESC) WHERE is_public;

COMMENT ON COLUMN public.visualizations.owner_id IS
  'Pracownik, do którego wizualizacja jest przypisana: zmienia ją i usuwa (obok zarządzania); prywatna — widzi ją on, zarządzanie i osoby z dostępem do przypiętej oferty, eventu albo zapytania.';
COMMENT ON COLUMN public.visualizations.is_public IS
  'Wizualizacja publiczna — widoczna dla wszystkich z dostępem do wizualizacji (lista „Publiczne”, gotowe wizualizacje lokalizacji).';
COMMENT ON COLUMN public.visualizations.published_at IS 'Kiedy wizualizacja została ostatnio upubliczniona (`is_public`).';

-- Istniejące wizualizacje: przypisane do autora (bez zmiany daty i autora zmian — wyzwalacz wyłączony na czas wpisu).
DO $backfill$
BEGIN
  IF EXISTS (SELECT 1 FROM public.visualizations WHERE owner_id IS NULL AND created_by IS NOT NULL) THEN
    ALTER TABLE public.visualizations DISABLE TRIGGER visualizations_touch;
    UPDATE public.visualizations SET owner_id = created_by WHERE owner_id IS NULL AND created_by IS NOT NULL;
    ALTER TABLE public.visualizations ENABLE TRIGGER visualizations_touch;
  END IF;
END
$backfill$;

-- Data, autor, przypisanie i wersja sceny (autor z sesji pracownika; nowa wizualizacja bez przypisania — do autora).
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
    NEW.owner_id := coalesce(NEW.owner_id, NEW.created_by);
    NEW.revision := 1;
    NEW.published_at := CASE WHEN NEW.is_public THEN now() END;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.revision := CASE WHEN NEW.scene IS DISTINCT FROM OLD.scene OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
      OR NEW.parts IS DISTINCT FROM OLD.parts THEN OLD.revision + 1 ELSE OLD.revision END;
    NEW.published_at := CASE
      WHEN NEW.is_public IS NOT DISTINCT FROM OLD.is_public THEN OLD.published_at
      WHEN NEW.is_public THEN now()
    END;
  END IF;
  RETURN NEW;
END;
$function$;

DROP POLICY IF EXISTS visualizations_read ON public.visualizations;
CREATE POLICY visualizations_read ON public.visualizations FOR SELECT TO authenticated
  USING (public.visualizations_can('view') AND (
    is_public
    OR owner_id = public.current_crm_employee_id()
    OR public.visualizations_can('manage')
    OR (offer_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.offers o WHERE o.id = visualizations.offer_id))
    OR (event_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.events ev WHERE ev.id = visualizations.event_id))
    OR (inquiry_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = visualizations.inquiry_id))
  ));

DROP POLICY IF EXISTS visualizations_insert ON public.visualizations;
CREATE POLICY visualizations_insert ON public.visualizations FOR INSERT TO authenticated
  WITH CHECK (public.visualizations_can('edit')
    AND (owner_id = public.current_crm_employee_id() OR public.visualizations_can('manage')));

-- Zmienia przypisany pracownik albo zarządzanie; przekazanie innemu pracownikowi — `visualization_assign` (po przekazaniu
-- prywatnej wizualizacji dotychczasowy pracownik może jej już nie widzieć, więc nie zwykłym UPDATE z odczytem wiersza).
DROP POLICY IF EXISTS visualizations_update ON public.visualizations;
CREATE POLICY visualizations_update ON public.visualizations FOR UPDATE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND owner_id = public.current_crm_employee_id()))
  WITH CHECK (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND owner_id = public.current_crm_employee_id()));

DROP POLICY IF EXISTS visualizations_delete ON public.visualizations;
CREATE POLICY visualizations_delete ON public.visualizations FOR DELETE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND owner_id = public.current_crm_employee_id()));

-- Pliki wizualizacji (pierwszy folder ścieżki = id wizualizacji): odczyt — gdy wiersz jest widoczny (RLS powyżej, prawa
-- wywołującego), zapis — przypisany pracownik albo zarządzanie.
CREATE OR REPLACE FUNCTION public.visualization_file_access(p_folder text, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.visualizations v
    WHERE v.id::text = p_folder
      AND (NOT p_write OR public.visualizations_can('manage')
        OR (public.visualizations_can('edit') AND v.owner_id = public.current_crm_employee_id()))
  );
$function$;
REVOKE ALL ON FUNCTION public.visualization_file_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualization_file_access(text, boolean) TO authenticated, service_role;

-- Pracownik, któremu można przypisać wizualizację: aktywny i może tworzyć wizualizacje (jak `visualizations_can('edit')`).
CREATE OR REPLACE FUNCTION public.visualization_can_own(p_employee uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.id = p_employee AND coalesce(e.is_active, true)
      AND (e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'::text[]))
        OR coalesce(e.permissions, '{}'::text[]) && ARRAY['presentations_manage', 'offers_create', 'offers_manage'])
  );
$function$;
REVOKE ALL ON FUNCTION public.visualization_can_own(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.visualization_can_own(uuid) TO service_role;

-- Pracownicy do wyboru przy przypisaniu (dla osób z dostępem do wizualizacji).
CREATE OR REPLACE FUNCTION public.visualization_owner_candidates()
 RETURNS TABLE (id uuid, name text, surname text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT e.id, e.name::text, e.surname::text
  FROM public.employees e
  WHERE public.visualizations_can('view') AND public.visualization_can_own(e.id)
  ORDER BY e.name, e.surname;
$function$;
REVOKE ALL ON FUNCTION public.visualization_owner_candidates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualization_owner_candidates() TO authenticated, service_role;

-- Przypisanie wizualizacji pracownikowi: przypisany pracownik (przekazanie) albo zarządzanie.
CREATE OR REPLACE FUNCTION public.visualization_assign(p_id uuid, p_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_me uuid := public.current_crm_employee_id();
  v_owner uuid;
BEGIN
  IF v_me IS NULL OR NOT public.visualizations_can('edit') THEN
    RAISE EXCEPTION 'Nie masz uprawnień do zmiany przypisania wizualizacji.' USING ERRCODE = '42501';
  END IF;
  SELECT v.owner_id INTO v_owner FROM public.visualizations v WHERE v.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono wizualizacji.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.visualizations_can('manage') OR v_owner = v_me) THEN
    RAISE EXCEPTION 'Przypisanie zmienia przypisany pracownik albo osoba z zarządzaniem wizualizacjami.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.visualization_can_own(p_owner) THEN
    RAISE EXCEPTION 'Wizualizację można przypisać tylko aktywnemu pracownikowi, który może tworzyć wizualizacje.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.visualizations SET owner_id = p_owner WHERE id = p_id AND owner_id IS DISTINCT FROM p_owner;
END;
$function$;
REVOKE ALL ON FUNCTION public.visualization_assign(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualization_assign(uuid, uuid) TO authenticated, service_role;
