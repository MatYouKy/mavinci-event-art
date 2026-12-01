-- Podsumowanie eventu → „Dodaj fakturę kosztową” (docs/event-settlement-costs.md, etap 1).
--
-- 1. Event realizuje marka bez NIP (np. Event Rulers), a faktury kosztowe (KSeF i spoza KSeF) są zapisane na działalności —
--    podmiocie z NIP (np. Mavinci). Dotąd lista pokazywała tylko faktury „firmy eventu”, więc dla eventów marki nie było
--    żadnej faktury z KSeF, a przypisanie kończyło się błędem „Nie znaleziono faktury kosztowej tej marki”. Teraz: event
--    działalności — jej faktury (jak dotąd), event marki albo bez firmy — faktury wszystkich działalności.
-- 2. Wyszukiwanie także po kwocie („1234,56”, „1 234.56”): brutto, netto albo kwota jeszcze do przypisania (±0,01 zł).
-- 3. Lista do 300 faktur (CRM i Mac: „Pokaż więcej” zwiększa limit) zamiast 100.
-- 4. Koszt z faktury przypisanej do eventu marki należy do działalności z faktury (finanse działalności, nie marki).
-- Uprawnienia funkcji zostają (CREATE OR REPLACE, te same argumenty).

CREATE OR REPLACE FUNCTION private.event_cost_company(p_company_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  -- Działalność eventu (firma z NIP) albo NULL — marka bez NIP i event bez firmy (faktury wszystkich działalności).
  SELECT c.id FROM public.my_companies c WHERE c.id = p_company_id AND btrim(coalesce(c.nip, '')) <> '';
$function$;

REVOKE ALL ON FUNCTION private.event_cost_company(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.event_cost_company(uuid) FROM anon;

CREATE OR REPLACE FUNCTION public.list_event_cost_invoice_candidates(p_event_id uuid, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  e public.events%ROWTYPE; v_q text := nullif(btrim(p_search), ''); v_rows jsonb; v_company uuid;
  v_digits text; v_amount numeric;
BEGIN
  -- Rejestr faktur kosztowych widzi tylko osoba z dostępem do finansów (sprzedawca nie przegląda zakupów firmy).
  IF NOT private.event_settlement_can_fill(p_event_id) OR NOT public.event_finance_can_access(p_event_id, false) THEN
    RAISE EXCEPTION 'Faktury kosztowe przypisuje osoba z dostępem do finansów tego eventu.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO e FROM public.events WHERE id = p_event_id;
  v_company := private.event_cost_company(e.my_company_id);
  -- Kwota w wyszukiwaniu: spacje (także twarde) to separatory tysięcy; przy przecinku kropki też.
  IF v_q ~ '^[0-9][0-9[:space:]\u00a0.,]*$' THEN
    v_digits := regexp_replace(v_q, '[[:space:]\u00a0]', '', 'g');
    IF position(',' IN v_digits) > 0 THEN v_digits := replace(replace(v_digits, '.', ''), ',', '.'); END IF;
    IF v_digits ~ '^[0-9]+(\.[0-9]{1,2})?$' AND length(v_digits) <= 15 THEN v_amount := v_digits::numeric; END IF;
  END IF;
  WITH cand AS (
    SELECT 'ksef'::text AS source, k.id, k.invoice_number AS number, k.seller_name, k.seller_nip,
           coalesce(k.issue_date, k.ksef_issued_at::date) AS issue_date, k.net_amount AS net, k.gross_amount AS gross,
           coalesce(k.invoice_items->0->>'name', '') AS first_item,
           coalesce((SELECT sum(ec.amount) FROM public.event_costs ec WHERE ec.ksef_invoice_id = k.id), 0) AS allocated
      FROM public.ksef_invoices k
     WHERE k.invoice_type::text = 'received' AND (v_company IS NULL OR k.my_company_id = v_company)
       AND coalesce(k.gross_amount, 0) > 0
    UNION ALL
    SELECT 'external', x.id, x.invoice_number, x.seller_name, x.seller_nip, x.invoice_date, x.amount_net,
           coalesce(x.amount_gross, x.amount_net), coalesce(x.label, ''),
           coalesce((SELECT sum(ec.amount) FROM public.event_costs ec WHERE ec.external_invoice_id = x.id), 0)
      FROM public.external_invoices x
     WHERE x.payment_status <> 'cancelled' AND (v_company IS NULL OR x.my_company_id IS NULL OR x.my_company_id = v_company)
       AND coalesce(x.amount_gross, x.amount_net, 0) > 0
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('source', c.source, 'id', c.id, 'number', c.number, 'seller_name', c.seller_name,
           'seller_nip', c.seller_nip, 'issue_date', c.issue_date, 'net', c.net, 'gross', c.gross, 'first_item', nullif(c.first_item, ''),
           'allocated', c.allocated, 'remaining_gross', round(c.gross - c.allocated, 2),
           'linked_to_event', EXISTS (SELECT 1 FROM public.event_costs ec WHERE ec.event_id = p_event_id
                                        AND (ec.ksef_invoice_id = c.id OR ec.external_invoice_id = c.id)))
           ORDER BY abs(coalesce(c.issue_date, CURRENT_DATE) - coalesce(e.event_date::date, CURRENT_DATE)), c.issue_date DESC), '[]'::jsonb)
    INTO v_rows
    FROM (SELECT * FROM cand c
           WHERE c.gross - c.allocated > 0.009
             AND (v_q IS NULL OR c.number ILIKE '%' || v_q || '%' OR c.seller_name ILIKE '%' || v_q || '%'
                  OR c.seller_nip ILIKE '%' || v_q || '%' OR c.first_item ILIKE '%' || v_q || '%'
                  OR (v_amount IS NOT NULL AND (abs(c.gross - v_amount) <= 0.01 OR abs(coalesce(c.net, -1) - v_amount) <= 0.01
                                                OR abs(c.gross - c.allocated - v_amount) <= 0.01)))
           ORDER BY abs(coalesce(c.issue_date, CURRENT_DATE) - coalesce(e.event_date::date, CURRENT_DATE)), c.issue_date DESC
           LIMIT least(greatest(coalesce(p_limit, 30), 1), 300)) c;
  RETURN v_rows;
END $function$;

CREATE OR REPLACE FUNCTION public.link_event_cost_invoice(p_event_id uuid, p_source text, p_invoice_id uuid, p_gross_amount numeric DEFAULT NULL::numeric, p_category text DEFAULT 'direct_cost'::text, p_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  e public.events%ROWTYPE; v_gross numeric; v_allocated numeric; v_amount numeric; v_name text; v_date date;
  v_cost uuid; v_actor uuid := public.current_invoice_employee_id(); k public.ksef_invoices%ROWTYPE; x public.external_invoices%ROWTYPE;
  v_company uuid; v_invoice_company uuid;
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) OR NOT public.event_finance_can_access(p_event_id, false) THEN
    RAISE EXCEPTION 'Faktury kosztowe przypisuje osoba z dostępem do finansów tego eventu.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.lock_event_settlement(p_event_id);
  IF NOT private.event_settlement_can_edit(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie można zmieniać w wersji roboczej.' USING ERRCODE = '42501';
  END IF;
  IF p_category NOT IN ('subcontractor', 'direct_cost') THEN RAISE EXCEPTION 'Wybierz: wykonawca zewnętrzny albo koszt bezpośredni.'; END IF;
  SELECT * INTO e FROM public.events WHERE id = p_event_id FOR UPDATE;
  -- Event działalności — tylko jej faktury; event marki bez NIP albo bez firmy — faktury każdej działalności.
  v_company := private.event_cost_company(e.my_company_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('cost-invoice:' || p_invoice_id::text, 0));
  IF p_source = 'ksef' THEN
    SELECT * INTO k FROM public.ksef_invoices WHERE id = p_invoice_id AND invoice_type::text = 'received';
    IF NOT FOUND OR (v_company IS NOT NULL AND k.my_company_id IS DISTINCT FROM v_company) THEN
      RAISE EXCEPTION 'Nie znaleziono faktury kosztowej tej działalności.';
    END IF;
    v_gross := k.gross_amount; v_date := coalesce(k.issue_date, k.ksef_issued_at::date); v_invoice_company := k.my_company_id;
    v_name := coalesce(nullif(btrim(p_name), ''), concat_ws(' — ', nullif(btrim(k.seller_name), ''), nullif(btrim(k.invoice_items->0->>'name'), ''), k.invoice_number));
    SELECT coalesce(sum(ec.amount), 0) INTO v_allocated FROM public.event_costs ec WHERE ec.ksef_invoice_id = k.id;
  ELSIF p_source = 'external' THEN
    SELECT * INTO x FROM public.external_invoices WHERE id = p_invoice_id AND payment_status <> 'cancelled';
    IF NOT FOUND OR (v_company IS NOT NULL AND x.my_company_id IS NOT NULL AND x.my_company_id <> v_company) THEN
      RAISE EXCEPTION 'Nie znaleziono faktury kosztowej tej działalności.';
    END IF;
    v_gross := coalesce(x.amount_gross, x.amount_net); v_date := x.invoice_date; v_invoice_company := x.my_company_id;
    v_name := coalesce(nullif(btrim(p_name), ''), concat_ws(' — ', nullif(btrim(x.seller_name), ''), nullif(btrim(x.label), ''), x.invoice_number));
    SELECT coalesce(sum(ec.amount), 0) INTO v_allocated FROM public.event_costs ec WHERE ec.external_invoice_id = x.id;
  ELSE
    RAISE EXCEPTION 'Nieznane źródło faktury.';
  END IF;
  IF coalesce(v_gross, 0) <= 0 THEN RAISE EXCEPTION 'Faktura nie ma kwoty brutto.'; END IF;
  v_amount := round(coalesce(p_gross_amount, v_gross - v_allocated), 2);
  IF v_amount <= 0 OR v_allocated + v_amount > v_gross + 0.009 THEN
    RAISE EXCEPTION 'Faktura jest już przypisana do eventów na % zł z % zł brutto. Podaj mniejszą część.',
      private.pl_money(v_allocated), private.pl_money(v_gross);
  END IF;
  INSERT INTO public.event_costs (event_id, name, description, amount, currency, cost_date, status, ksef_invoice_id,
    external_invoice_id, my_company_id, created_by, notes)
  VALUES (p_event_id, left(coalesce(v_name, 'Faktura kosztowa'), 300),
    CASE WHEN v_amount < v_gross THEN format('Część faktury: %s zł z %s zł brutto', private.pl_money(v_amount), private.pl_money(v_gross)) END,
    v_amount, 'PLN', coalesce(v_date, CURRENT_DATE), 'approved',
    CASE WHEN p_source = 'ksef' THEN p_invoice_id END, CASE WHEN p_source = 'external' THEN p_invoice_id END,
    -- Koszt należy do działalności: eventu (gdy ma NIP) albo z faktury (event marki bez NIP).
    coalesce(v_company, v_invoice_company, e.my_company_id), v_actor, 'Przypisano w podsumowaniu eventu')
  RETURNING id INTO v_cost;
  IF p_category = 'subcontractor' THEN
    INSERT INTO public.event_settlement_lines (event_id, source_type, source_id, kind, category, created_by, updated_by)
    VALUES (p_event_id, 'event_cost', v_cost, 'cost', 'subcontractor', v_actor, v_actor)
    ON CONFLICT (event_id, source_type, source_id) WHERE source_id IS NOT NULL DO UPDATE SET category = 'subcontractor';
  END IF;
  PERFORM private.refresh_event_commissions(p_event_id);
  RETURN public.get_event_settlement(p_event_id);
END $function$;

COMMENT ON FUNCTION public.list_event_cost_invoice_candidates(uuid, text, integer) IS
  'Podsumowanie eventu → „Dodaj fakturę kosztową”: faktury kosztowe działalności eventu (event marki bez NIP — wszystkich działalności), wyszukiwanie po numerze, sprzedawcy, NIP, pozycji i kwocie, do 300 wyników. docs/event-settlement-costs.md.';
