-- Kopiowanie kalkulacji do innego eventu albo zapytania (u540, docs/mobile-parity.md → u540).
--
-- 1. `copy_calculation_to(p_calculation, p_event, p_inquiry, p_request_id)` — nowa kalkulacja w wybranym evencie
--    (`p_event`) albo zapytaniu (`p_inquiry`): nazwa, notatki i wszystkie pozycje źródła (kategorie, kolejność, ceny, dni,
--    VAT, moc, waga, trasa). Bez PDF i akceptacji. Kalkulacja w zapytaniu dostaje wydarzenie zapytania (gdy już powstało),
--    kalkulacja eventu — bez zapytania (jak „Stwórz kalkulację” w evencie i „Utwórz kalkulację” w zapytaniu).
--    Prawa wywołującego: źródło musi być dla pracownika widoczne, a kalkulację w miejscu docelowym musi móc utworzyć —
--    te same zasady RLS co w CRM. Ponowienie z tym samym `p_request_id` zwraca już utworzoną kopię.
-- 2. `log_calculation_copy(p_calculation)` — wpis „Skopiowano kalkulację…” w historii zapytania docelowego; tylko dla
--    własnej kopii z innego eventu lub zapytania, raz (klucz `calculation-copy:<id>`).
-- Ponowne uruchomienie nic nie zmienia.

CREATE OR REPLACE FUNCTION public.log_calculation_copy(p_calculation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.event_calculations; v_employee uuid := public.sales_employee_id();
BEGIN
  SELECT * INTO c FROM public.event_calculations WHERE id = p_calculation;
  IF c.id IS NULL OR v_employee IS NULL OR c.inquiry_id IS NULL OR c.copied_from_id IS NULL
     OR c.created_by IS DISTINCT FROM v_employee OR NOT public.sales_can_manage_calculation(c.id) THEN
    RETURN;
  END IF;
  -- Kopia w tym samym zapytaniu to „Duplikuj” (`duplicate_sales_calculation` ma własny wpis).
  IF EXISTS (SELECT 1 FROM public.event_calculations s WHERE s.id = c.copied_from_id AND s.inquiry_id = c.inquiry_id) THEN
    RETURN;
  END IF;
  PERFORM public.sales_log(c.inquiry_id, 'calculation', 'Skopiowano kalkulację z innego eventu lub zapytania',
    jsonb_build_object('calculation_id', c.id, 'copied_from_id', c.copied_from_id), 'calculation-copy:' || c.id::text);
END $function$;

COMMENT ON FUNCTION public.log_calculation_copy(uuid) IS
  'Wpis w historii zapytania po skopiowaniu kalkulacji z innego eventu lub zapytania (copy_calculation_to) — tylko własna kopia, raz.';

CREATE OR REPLACE FUNCTION public.copy_calculation_to(p_calculation uuid, p_event uuid DEFAULT NULL, p_inquiry uuid DEFAULT NULL,
  p_request_id uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  c public.event_calculations;
  v_id uuid := coalesce(p_request_id, gen_random_uuid());
  v_existing uuid;
  v_copied_from uuid;
  v_event uuid;
  v_columns text;
BEGIN
  IF (p_event IS NULL) = (p_inquiry IS NULL) THEN
    RAISE EXCEPTION 'Wybierz jeden event albo jedno zapytanie.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO c FROM public.event_calculations WHERE id = p_calculation;
  IF c.id IS NULL THEN
    RAISE EXCEPTION 'Nie znaleziono kalkulacji.' USING ERRCODE = 'P0002';
  END IF;

  SELECT id, copied_from_id INTO v_existing, v_copied_from FROM public.event_calculations WHERE id = v_id;
  IF v_existing IS NOT NULL THEN
    IF v_copied_from IS DISTINCT FROM c.id THEN
      RAISE EXCEPTION 'Nieprawidłowe żądanie kopii kalkulacji.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_inquiry IS NOT NULL THEN
      SELECT t.event_id INTO v_event FROM public.tasks t WHERE t.id = p_inquiry AND t.is_inquiry AND t.archived_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Nie znaleziono zapytania.' USING ERRCODE = 'P0002';
      END IF;
    ELSE
      PERFORM 1 FROM public.events e WHERE e.id = p_event;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Nie znaleziono eventu.' USING ERRCODE = 'P0002';
      END IF;
      v_event := p_event;
    END IF;

    INSERT INTO public.event_calculations (id, event_id, inquiry_id, name, notes, created_by, copied_from_id)
    VALUES (v_id, v_event, p_inquiry, c.name, c.notes, public.sales_employee_id(), c.id);
    -- Kalkulacja, której pracownik nie zobaczy (np. bez dostępu do wartości eventu) — bez kopii.
    IF NOT EXISTS (SELECT 1 FROM public.event_calculations WHERE id = v_id) THEN
      RAISE EXCEPTION 'Nie masz uprawnień do kalkulacji w wybranym miejscu.' USING ERRCODE = '42501';
    END IF;

    -- Wszystkie kolumny pozycji poza identyfikatorem, kalkulacją i datami — także dodane w przyszłości.
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_columns
      FROM pg_catalog.pg_attribute a
     WHERE a.attrelid = 'public.event_calculation_items'::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND a.attgenerated = '' AND a.attidentity = ''
       AND a.attname NOT IN ('id', 'calculation_id', 'created_at', 'updated_at');
    EXECUTE format(
      'INSERT INTO public.event_calculation_items (calculation_id, %1$s) SELECT $1, %1$s FROM public.event_calculation_items WHERE calculation_id = $2 ORDER BY position, id',
      v_columns)
    USING v_id, c.id;

    PERFORM public.log_calculation_copy(v_id);
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'calculation', to_jsonb(x),
      'items', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.position, i.id), '[]'::jsonb)
                  FROM public.event_calculation_items i WHERE i.calculation_id = x.id))
      FROM public.event_calculations x WHERE x.id = v_id
  );
END $function$;

COMMENT ON FUNCTION public.copy_calculation_to(uuid, uuid, uuid, uuid) IS
  'Kopia kalkulacji (nazwa, notatki, pozycje; bez PDF i akceptacji) do innego eventu albo zapytania — z prawami wywołującego (RLS).';

REVOKE ALL ON FUNCTION public.log_calculation_copy(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_calculation_copy(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.copy_calculation_to(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_calculation_to(uuid, uuid, uuid, uuid) TO authenticated;
