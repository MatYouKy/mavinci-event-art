-- Kompozycje dekoracji stołów (u392, docs/wizualizator.md → „Kompozycje dekoracji”).
--
-- `decor_shapes` — kształt sprzętu do kompozycji: szablon bryły (wazon spiralny, ryflowany, ozdobny, kryształowy, świecznik
-- z prętami i kloszami, pióro strusie), własna wysokość podstawy / długość pióra (`size_cm`; brak — z karty sprzętu),
-- największa średnica (czasza, wylot; świecznik — podstawa; brak — z proporcji szablonu), kolor piór. Odczyt — pracownicy CRM,
-- zmiany — administrator i „Magazyn — zarządzanie” (jak katalog wizualizatora, `equipment_visual_can_manage`).
--
-- `decor_compositions` — biblioteka kompozycji: wazon albo świecznik i pióra z ustawieniami (liczba, kolory, warstwy,
-- średnica, wysokość) w formacie `DecorConfig` (`src/lib/CRM/visualizations/visualizationDecor.ts`, sprawdza serwer CRM).
-- Wizualizacja ma własną kopię ustawień (element `composition`), więc zmiana albo usunięcie w bibliotece jej nie zmienia.
-- Dostęp jak do biblioteki grup (`visualizations_can`): podgląd — `view`, nowa kompozycja — `edit`, zmiana i usunięcie —
-- autor z `edit` albo `manage`. Portal sprzedawców bez dostępu.
--
-- Migracja wpisuje kształty sprzętu z magazynu (po nazwie karty; średnice góry ze zdjęć — do sprawdzenia taśmą).
-- Ponowne uruchomienie nic nie zmienia.

CREATE TABLE IF NOT EXISTS public.decor_shapes (
  equipment_id uuid PRIMARY KEY REFERENCES public.equipment_items(id) ON DELETE CASCADE,
  template text NOT NULL,
  size_cm numeric(6, 1),
  diameter_cm numeric(6, 1),
  color text,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT decor_shapes_template CHECK (template IN ('vase_spiral', 'vase_fluted', 'vase_ornate', 'vase_crystal', 'candelabra_rods', 'feather')),
  CONSTRAINT decor_shapes_size CHECK (size_cm IS NULL OR size_cm BETWEEN 10 AND 250),
  CONSTRAINT decor_shapes_diameter CHECK (diameter_cm IS NULL OR diameter_cm BETWEEN 5 AND 120),
  CONSTRAINT decor_shapes_color CHECK (color IS NULL OR color ~ '^#[0-9a-f]{6}$'),
  CONSTRAINT decor_shapes_note CHECK (note IS NULL OR char_length(note) <= 300)
);

COMMENT ON TABLE public.decor_shapes IS
  'Kształt sprzętu do kompozycji dekoracji (wazon, świecznik, pióro): szablon bryły, wymiary ponad kartę sprzętu, kolor piór.';
COMMENT ON COLUMN public.decor_shapes.size_cm IS 'Wysokość podstawy albo długość pióra [cm]; brak — z karty sprzętu.';
COMMENT ON COLUMN public.decor_shapes.diameter_cm IS 'Największa średnica [cm] (czasza, wylot; świecznik — podstawa); brak — z proporcji szablonu.';

CREATE TABLE IF NOT EXISTS public.decor_compositions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'table',
  config jsonb NOT NULL,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT decor_compositions_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT decor_compositions_kind CHECK (kind IN ('table', 'wall')),
  CONSTRAINT decor_compositions_config CHECK (jsonb_typeof(config) = 'object' AND jsonb_typeof(config -> 'base') = 'object'),
  CONSTRAINT decor_compositions_summary CHECK (summary IS NULL OR char_length(summary) <= 300)
);
CREATE INDEX IF NOT EXISTS decor_compositions_name_idx ON public.decor_compositions (lower(name));

COMMENT ON TABLE public.decor_compositions IS
  'Biblioteka kompozycji dekoracji (stół: wazon albo świecznik i pióra) do wstawiania w wizualizacjach — wizualizacja ma kopię ustawień.';
COMMENT ON COLUMN public.decor_compositions.config IS
  'Ustawienia DecorConfig: base (sprzęt, szablon, wysokość, średnica), plume (pióra z magazynu, warstwy, średnica, wysokość od blatu).';

-- Data i autor (z sesji pracownika).
CREATE OR REPLACE FUNCTION public.decor_shapes_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := public.current_crm_employee_id();
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS decor_shapes_touch ON public.decor_shapes;
CREATE TRIGGER decor_shapes_touch BEFORE INSERT OR UPDATE ON public.decor_shapes
  FOR EACH ROW EXECUTE FUNCTION public.decor_shapes_touch();

CREATE OR REPLACE FUNCTION public.decor_compositions_touch()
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
DROP TRIGGER IF EXISTS decor_compositions_touch ON public.decor_compositions;
CREATE TRIGGER decor_compositions_touch BEFORE INSERT OR UPDATE ON public.decor_compositions
  FOR EACH ROW EXECUTE FUNCTION public.decor_compositions_touch();

ALTER TABLE public.decor_shapes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.decor_shapes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.decor_shapes TO authenticated;
GRANT ALL ON public.decor_shapes TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_decor_shapes ON public.decor_shapes;
CREATE POLICY seller_portal_deny_decor_shapes ON public.decor_shapes AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS decor_shapes_read ON public.decor_shapes;
CREATE POLICY decor_shapes_read ON public.decor_shapes FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);
DROP POLICY IF EXISTS decor_shapes_manage ON public.decor_shapes;
CREATE POLICY decor_shapes_manage ON public.decor_shapes FOR ALL TO authenticated
  USING (public.equipment_visual_can_manage()) WITH CHECK (public.equipment_visual_can_manage());

ALTER TABLE public.decor_compositions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.decor_compositions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.decor_compositions TO authenticated;
GRANT ALL ON public.decor_compositions TO service_role;

DROP POLICY IF EXISTS seller_portal_deny_decor_compositions ON public.decor_compositions;
CREATE POLICY seller_portal_deny_decor_compositions ON public.decor_compositions AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.current_session_is_seller_portal()) WITH CHECK (NOT public.current_session_is_seller_portal());
DROP POLICY IF EXISTS decor_compositions_read ON public.decor_compositions;
CREATE POLICY decor_compositions_read ON public.decor_compositions FOR SELECT TO authenticated
  USING (public.visualizations_can('view'));
DROP POLICY IF EXISTS decor_compositions_insert ON public.decor_compositions;
CREATE POLICY decor_compositions_insert ON public.decor_compositions FOR INSERT TO authenticated
  WITH CHECK (public.visualizations_can('edit'));
DROP POLICY IF EXISTS decor_compositions_update ON public.decor_compositions;
CREATE POLICY decor_compositions_update ON public.decor_compositions FOR UPDATE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()))
  WITH CHECK (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));
DROP POLICY IF EXISTS decor_compositions_delete ON public.decor_compositions;
CREATE POLICY decor_compositions_delete ON public.decor_compositions FOR DELETE TO authenticated
  USING (public.visualizations_can('manage') OR (public.visualizations_can('edit') AND created_by = public.current_crm_employee_id()));

-- Kształty sprzętu z magazynu (nazwy kart z 06.12.2026; średnica góry ze zdjęć na kartach — karty podają szerokość podstawy).
INSERT INTO public.decor_shapes (equipment_id, template, diameter_cm, color, note)
SELECT e.id, v.template, v.diameter_cm, v.color, v.note
FROM (VALUES
  ('Wazon złoty - spiralny', 'vase_spiral', 20.0::numeric, NULL::text, 'Średnica czaszy ze zdjęcia na karcie (karta: 15 cm — podstawa) — do sprawdzenia taśmą.'),
  ('Wazon złoty ryflowany', 'vase_fluted', 21.0, NULL, 'Średnica wylotu ze zdjęcia na karcie (karta: 15 cm — podstawa) — do sprawdzenia taśmą.'),
  ('Wazon złoty ozdobny', 'vase_ornate', 20.0, NULL, 'Średnica czaszy ze zdjęcia na karcie (karta: 12 cm — podstawa) — do sprawdzenia taśmą.'),
  ('Wazon kryształowy', 'vase_crystal', 24.0, NULL, 'Średnica wylotu ze zdjęcia na karcie (karta: 15 cm — podstawa) — do sprawdzenia taśmą.'),
  ('Świecznik 8-ramienny', 'candelabra_rods', 28.0, NULL, 'Średnica podstawy z karty; na zdjęciu podstawa wygląda na szerszą — do sprawdzenia taśmą.'),
  ('Pióro białe 60cm', 'feather', NULL, '#f6f3ec', NULL),
  ('Pióro czarne 60cm', 'feather', NULL, '#1c1c1c', NULL),
  ('Pióra białe 35cm', 'feather', NULL, '#f6f3ec', NULL)
) AS v(name, template, diameter_cm, color, note)
JOIN public.equipment_items e ON btrim(e.name) = v.name AND e.deleted_at IS NULL
ON CONFLICT (equipment_id) DO NOTHING;
