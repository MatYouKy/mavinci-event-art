-- Biblioteka grup wizualizacji (u389, docs/wizualizator.md → „Biblioteka grup”).
--
-- Grupa elementów sceny zapisana do ponownego użycia w innych wizualizacjach (np. stół bufetowy z bemarami i dekoracjami,
-- zestaw nagłośnienia, scena z kratownicą). Elementy są w układzie grupy: x — w głąb (od sceny), y — w poprzek (w lewo
-- patrząc ze sceny), środek obrysu grupy w 0,0, kierunek względem osi sceny — po wstawieniu grupa ustawia się względem osi
-- symetrii nowej wizualizacji. Format elementów i grup — jak `scene.items` / `scene.groupNames` (sprawdza serwer CRM,
-- `src/lib/native/visualizations.ts`).
--
-- Dostęp jak do wizualizacji (`visualizations_can`): podgląd i wstawianie — `view`, zapis nowej grupy — `edit`, zmiana nazwy
-- i usunięcie — autor z `edit` albo `manage`. Portal sprzedawców bez dostępu. Ponowne uruchomienie nic nie zmienia.

CREATE TABLE IF NOT EXISTS public.visualization_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  items jsonb NOT NULL,
  group_names jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT visualization_blocks_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT visualization_blocks_items CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 500),
  CONSTRAINT visualization_blocks_group_names CHECK (jsonb_typeof(group_names) = 'object'),
  CONSTRAINT visualization_blocks_summary CHECK (summary IS NULL OR char_length(summary) <= 300)
);
CREATE INDEX IF NOT EXISTS visualization_blocks_name_idx ON public.visualization_blocks (lower(name));

COMMENT ON TABLE public.visualization_blocks IS
  'Biblioteka grup wizualizacji: grupa elementów sceny do wstawienia w innych wizualizacjach (układ grupy względem osi sceny).';
COMMENT ON COLUMN public.visualization_blocks.items IS
  'Elementy jak scene.items: x — w głąb od sceny, y — w poprzek (w lewo patrząc ze sceny), środek obrysu w 0,0, kierunek względem osi.';
COMMENT ON COLUMN public.visualization_blocks.group_names IS 'Nazwy grup elementów (jak scene.groupNames).';

-- Data i autor (z sesji pracownika).
CREATE OR REPLACE FUNCTION public.visualization_blocks_touch()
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
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS visualization_blocks_touch ON public.visualization_blocks;
CREATE TRIGGER visualization_blocks_touch BEFORE INSERT OR UPDATE ON public.visualization_blocks
  FOR EACH ROW EXECUTE FUNCTION public.visualization_blocks_touch();

ALTER TABLE public.visualization_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visualization_blocks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visualization_blocks TO authenticated;
GRANT ALL ON public.visualization_blocks TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_visualization_blocks ON public.visualization_blocks;
CREATE POLICY seller_portal_deny_visualization_blocks ON public.visualization_blocks AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS visualization_blocks_read ON public.visualization_blocks;
CREATE POLICY visualization_blocks_read ON public.visualization_blocks FOR SELECT TO authenticated
  USING (public.visualizations_can('view'));
DROP POLICY IF EXISTS visualization_blocks_insert ON public.visualization_blocks;
CREATE POLICY visualization_blocks_insert ON public.visualization_blocks FOR INSERT TO authenticated
  WITH CHECK (public.visualizations_can('edit'));
DROP POLICY IF EXISTS visualization_blocks_update ON public.visualization_blocks;
CREATE POLICY visualization_blocks_update ON public.visualization_blocks FOR UPDATE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()))
  WITH CHECK (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));
DROP POLICY IF EXISTS visualization_blocks_delete ON public.visualization_blocks;
CREATE POLICY visualization_blocks_delete ON public.visualization_blocks FOR DELETE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));
