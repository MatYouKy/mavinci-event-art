-- Rozliczenia prowizji (zestawienia): jednym zapisem rozlicza się zaznaczone prowizje osoby (np. za miesiąc albo wszystkie
-- nierozliczone do dnia) — najpierw potrącenia nadpłat, potem wypłata pozostałej kwoty każdej prowizji (rejestr wypłat jak dotąd,
-- `record_commission_settlement`), wszystko w jednej transakcji. Zestawienie zapisuje sposób rozliczenia i wyliczenie:
--   • z wynagrodzeniem (umowa o pracę): nasze netto = brutto pracownika; szacunek składek, zdrowotnej, PIT, kwoty na konto
--     i kosztu firmy (składki pracodawcy) — jak premia do pensji (ulga i koszty uzyskania wykorzystane w pensji);
--   • gotówka z zysku: z naszego netto CIT i podatek od dywidendy, reszta na rękę;
--   • faktura / rachunek, inny sposób: kwota bez potrąceń.
-- Zestawienie widzi osoba rozliczana (własne konto pracownika) i osoby z dostępem do rozliczeń jej prowizji.
-- Stawki: Ustawienia → Wynagrodzenia (`compensation_settings`); CIT i dywidendę można zmienić w rozliczeniu.
-- Opis: docs/commission-statements.md.

CREATE TABLE IF NOT EXISTS public.commission_statements (
  id uuid PRIMARY KEY,
  account_type text NOT NULL CHECK (account_type IN ('employee', 'contact', 'partner', 'organization')),
  account_id uuid NOT NULL,
  my_company_id uuid REFERENCES public.my_companies(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('payroll', 'cash_dividend', 'invoice', 'other')),
  period_from date,
  period_to date,
  payment_date date NOT NULL,
  reference text CHECK (length(reference) <= 200),
  note text CHECK (length(note) <= 2000),
  commissions_amount numeric(14,2) NOT NULL CHECK (commissions_amount > 0),
  offset_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (offset_amount >= 0),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  gross_amount numeric(14,2),
  employee_social_amount numeric(14,2),
  health_amount numeric(14,2),
  pit_amount numeric(14,2),
  employer_social_amount numeric(14,2),
  employer_cost_amount numeric(14,2),
  cit_rate numeric(5,2),
  cit_amount numeric(14,2),
  dividend_rate numeric(5,2),
  dividend_tax_amount numeric(14,2),
  payout_amount numeric(14,2) NOT NULL CHECK (payout_amount >= 0),
  rates jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_statements_period_check CHECK (period_from IS NULL OR period_to IS NULL OR period_from <= period_to),
  CONSTRAINT commission_statements_total_check CHECK (amount + offset_amount = commissions_amount)
);

CREATE INDEX IF NOT EXISTS commission_statements_account_idx
  ON public.commission_statements (account_type, account_id, payment_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.commission_statement_items (
  statement_id uuid NOT NULL REFERENCES public.commission_statements(id) ON DELETE RESTRICT,
  commission_id uuid NOT NULL REFERENCES public.event_commissions(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('paid', 'offset')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payout_id uuid REFERENCES public.event_commission_payouts(id) ON DELETE RESTRICT,
  event_id uuid,
  event_name text,
  event_date date,
  PRIMARY KEY (statement_id, commission_id, kind)
);

CREATE INDEX IF NOT EXISTS commission_statement_items_commission_idx ON public.commission_statement_items (commission_id);

-- Zestawienia są trwałe jak rejestr wypłat (wypłat nie można usunąć ani zmienić).
CREATE OR REPLACE FUNCTION private.prevent_commission_statement_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'Rozliczenie prowizji jest trwałe — nie można go zmienić ani usunąć.';
END $function$;

DROP TRIGGER IF EXISTS commission_statements_immutable ON public.commission_statements;
CREATE TRIGGER commission_statements_immutable BEFORE UPDATE OR DELETE ON public.commission_statements
  FOR EACH ROW EXECUTE FUNCTION private.prevent_commission_statement_mutation();
DROP TRIGGER IF EXISTS commission_statement_items_immutable ON public.commission_statement_items;
CREATE TRIGGER commission_statement_items_immutable BEFORE UPDATE OR DELETE ON public.commission_statement_items
  FOR EACH ROW EXECUTE FUNCTION private.prevent_commission_statement_mutation();

-- Tylko przez funkcje poniżej (dostęp sprawdzają one).
ALTER TABLE public.commission_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_statement_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.commission_statements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.commission_statement_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.commission_statements TO service_role;
GRANT ALL ON TABLE public.commission_statement_items TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Dostęp do konta prowizji — ta sama zasada co w get_commission_settlements (własne konto pracownika, opiekun sprzedawcy
-- w zakresie „sprzedaż”, dostęp do finansów).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.commission_account_can_view(p_account_type text, p_account_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_account_id IS NULL
     OR p_account_type IS NULL OR p_account_type NOT IN ('contact', 'partner', 'employee', 'organization') THEN
    RETURN false;
  END IF;
  IF p_account_type = 'employee' AND p_account_id = public.current_invoice_employee_id() THEN RETURN true; END IF;
  IF public.invoice_finance_scope() = 'sales' THEN
    RETURN (p_account_type = 'partner' AND public.seller_partner_is_mine(p_account_id))
        OR (p_account_type = 'contact' AND (
              EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = p_account_id AND c.owner_id = public.current_invoice_employee_id())
           OR EXISTS (SELECT 1 FROM public.sales_partner_profiles p WHERE p.contact_id = p_account_id AND public.seller_partner_is_mine(p.id))));
  END IF;
  RETURN public.commission_settlement_can_access(NULL, false);
END $function$;

-- Stawki do wyliczeń (Ustawienia → Wynagrodzenia); brak ustawień — wartości domyślne z ustawień wynagrodzeń.
CREATE OR REPLACE FUNCTION private.commission_statement_rates()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'employee_social_rate', coalesce(max(s.employee_social_rate), 13.71),
    'health_rate', coalesce(max(s.health_rate), 9),
    'pit_rate', coalesce(max(s.pit_rate), 12),
    'employer_social_rate', coalesce(max(s.employer_social_rate), 20.48),
    'cit_rate', coalesce(max(s.cit_rate), 19),
    'dividend_rate', coalesce(max(s.dividend_rate), 19))
  FROM public.compensation_settings s;
$function$;

-- Zestawienie jako JSON (lista w CRM i na Macu).
CREATE OR REPLACE FUNCTION private.commission_statement_json(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', s.id, 'account_type', s.account_type, 'account_id', s.account_id,
    'my_company_id', s.my_company_id, 'company_name', company.name,
    'method', s.method, 'period_from', s.period_from, 'period_to', s.period_to, 'payment_date', s.payment_date,
    'reference', s.reference, 'note', s.note,
    'commissions_amount', s.commissions_amount, 'offset_amount', s.offset_amount, 'amount', s.amount,
    'gross_amount', s.gross_amount, 'employee_social_amount', s.employee_social_amount, 'health_amount', s.health_amount,
    'pit_amount', s.pit_amount, 'employer_social_amount', s.employer_social_amount, 'employer_cost_amount', s.employer_cost_amount,
    'cit_rate', s.cit_rate, 'cit_amount', s.cit_amount, 'dividend_rate', s.dividend_rate, 'dividend_tax_amount', s.dividend_tax_amount,
    'payout_amount', s.payout_amount, 'rates', s.rates, 'created_at', s.created_at,
    'created_by_name', (SELECT nullif(btrim(concat_ws(' ', e.name, e.surname)), '') FROM public.employees e
                         WHERE e.id = s.created_by OR e.auth_user_id = s.created_by ORDER BY (e.id = s.created_by) DESC LIMIT 1),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'commission_id', i.commission_id, 'kind', i.kind, 'amount', i.amount, 'payout_id', i.payout_id,
        'event_id', i.event_id, 'event_name', i.event_name, 'event_date', i.event_date)
        ORDER BY i.event_date NULLS LAST, i.event_name, i.commission_id, i.kind)
      FROM public.commission_statement_items i WHERE i.statement_id = s.id), '[]'::jsonb))
  FROM public.commission_statements s
  LEFT JOIN public.my_companies company ON company.id = s.my_company_id
  WHERE s.id = p_id;
$function$;

REVOKE ALL ON FUNCTION private.prevent_commission_statement_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.commission_account_can_view(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.commission_statement_rates() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.commission_statement_json(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Odczyt: zestawienia konta (od najnowszej daty rozliczenia) i stawki do podglądu wyliczenia.
-- Bez dostępu do finansów marki zestawienia z tej marki się nie pokazują (własne konto pracownika — zawsze).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_commission_statements(p_account_type text, p_account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_own boolean;
  v_list jsonb;
BEGIN
  IF NOT private.commission_account_can_view(p_account_type, p_account_id) THEN
    RAISE EXCEPTION 'Brak dostępu do rozliczeń prowizji tej osoby.' USING ERRCODE = '42501';
  END IF;
  v_own := p_account_type = 'employee' AND p_account_id = public.current_invoice_employee_id();
  SELECT coalesce(jsonb_agg(private.commission_statement_json(s.id) ORDER BY s.payment_date DESC, s.created_at DESC, s.id), '[]'::jsonb)
    INTO v_list
    FROM public.commission_statements s
   WHERE s.account_type = p_account_type AND s.account_id = p_account_id
     AND (v_own OR public.invoice_finance_scope() = 'sales' OR NOT EXISTS (
           SELECT 1 FROM public.commission_statement_items i
            WHERE i.statement_id = s.id AND i.event_id IS NOT NULL
              AND NOT public.commission_settlement_can_access(i.event_id, false)));
  RETURN jsonb_build_object(
    'statements', v_list,
    'rates', private.commission_statement_rates(),
    'canManage', public.commission_settlement_can_access(NULL, true));
END $function$;

-- ---------------------------------------------------------------------------------------------------------------
-- Zapis rozliczenia. `p_id` — identyfikator z aplikacji (ponowienie z tym samym identyfikatorem nie zapisze drugi raz).
-- `p_expected_amount` — suma kwot do wypłaty zaznaczonych prowizji z podglądu (inne saldo — dane się zmieniły).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_commission_statement(
  p_id uuid,
  p_account_type text,
  p_account_id uuid,
  p_commission_ids uuid[],
  p_method text,
  p_payment_date date,
  p_period_from date DEFAULT NULL,
  p_period_to date DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_cit_rate numeric DEFAULT NULL,
  p_dividend_rate numeric DEFAULT NULL,
  p_apply_deductions boolean DEFAULT true,
  p_expected_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_prev public.commission_statements%ROWTYPE;
  v_today date := (current_timestamp AT TIME ZONE 'Europe/Warsaw')::date;
  v_reference text := nullif(btrim(p_reference), '');
  v_note text := nullif(btrim(p_note), '');
  v_rows jsonb;
  v_row jsonb;
  v_ids uuid[];
  v_targets uuid[];
  v_deductions uuid[];
  v_company uuid;
  v_first boolean := true;
  v_total numeric := 0;
  v_paid numeric := 0;
  v_offset numeric := 0;
  v_id uuid;
  v_d uuid;
  v_t uuid;
  v_key uuid;
  v_result jsonb;
  v_left numeric;
  v_done numeric;
  v_offsets jsonb := '{}'::jsonb;
  v_payouts jsonb := '{}'::jsonb;
  v_rates jsonb;
  v_used jsonb := '{}'::jsonb;
  v_gross numeric; v_social numeric; v_health numeric; v_pit numeric; v_employer numeric; v_cost numeric;
  v_cit_rate numeric; v_div_rate numeric; v_cit numeric; v_div numeric;
  v_payout numeric;
  v_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.commission_settlement_can_access(NULL, true) THEN
    RAISE EXCEPTION 'Rozliczanie prowizji wymaga uprawnienia „Zarządzanie finansami”.' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'Brak identyfikatora rozliczenia. Otwórz formularz ponownie.'; END IF;
  IF p_account_type IS NULL OR p_account_type NOT IN ('contact', 'partner', 'employee', 'organization') OR p_account_id IS NULL THEN
    RAISE EXCEPTION 'Wybierz prawidłowe konto prowizji.';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('payroll', 'cash_dividend', 'invoice', 'other') THEN
    RAISE EXCEPTION 'Wybierz sposób rozliczenia.';
  END IF;
  IF p_method = 'payroll' AND p_account_type <> 'employee' THEN
    RAISE EXCEPTION 'Rozliczenie z wynagrodzeniem dotyczy pracownika.';
  END IF;
  IF p_payment_date IS NULL OR p_payment_date < DATE '2000-01-01' OR p_payment_date > v_today THEN
    RAISE EXCEPTION 'Wpisz prawidłową datę rozliczenia, nie późniejszą niż dzisiaj.';
  END IF;
  IF p_period_from IS NOT NULL AND p_period_to IS NOT NULL AND p_period_from > p_period_to THEN
    RAISE EXCEPTION 'Początek okresu jest późniejszy niż jego koniec.';
  END IF;
  IF length(v_reference) > 200 OR length(v_note) > 2000 THEN
    RAISE EXCEPTION 'Numer lub opis jest zbyt długi (maksymalnie 200 / 2000 znaków).';
  END IF;
  IF p_method = 'cash_dividend' AND (
       (p_cit_rate IS NOT NULL AND (p_cit_rate::text IN ('NaN', 'Infinity', '-Infinity') OR p_cit_rate < 0 OR p_cit_rate >= 100))
    OR (p_dividend_rate IS NOT NULL AND (p_dividend_rate::text IN ('NaN', 'Infinity', '-Infinity') OR p_dividend_rate < 0 OR p_dividend_rate >= 100))) THEN
    RAISE EXCEPTION 'Stawki CIT i podatku od dywidendy muszą mieścić się w zakresie 0–99,99%%.';
  END IF;
  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_commission_ids) AS x WHERE x IS NOT NULL;
  IF v_ids IS NULL OR cardinality(v_ids) = 0 OR cardinality(v_ids) > 200 THEN
    RAISE EXCEPTION 'Zaznacz od 1 do 200 prowizji do rozliczenia.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('commission-statement:' || p_id::text, 0));
  SELECT * INTO v_prev FROM public.commission_statements s WHERE s.id = p_id;
  IF FOUND THEN
    IF v_prev.account_type IS DISTINCT FROM p_account_type OR v_prev.account_id IS DISTINCT FROM p_account_id
       OR v_prev.created_by IS DISTINCT FROM auth.uid() OR v_prev.method IS DISTINCT FROM p_method
       OR v_prev.payment_date IS DISTINCT FROM p_payment_date THEN
      RAISE EXCEPTION 'Identyfikator rozliczenia został już wykorzystany z innymi danymi. Nie zapisano drugiego rozliczenia.';
    END IF;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'statement', private.commission_statement_json(p_id));
  END IF;
  -- Jedno konto naraz: dwa równoległe rozliczenia tej samej osoby nie rozliczą tej samej prowizji.
  PERFORM pg_advisory_xact_lock(hashtextextended('commission-statement-account:' || p_account_type || ':' || p_account_id::text, 0));

  -- Prowizje konta tak, jak widzi je rozliczający (te same uprawnienia i salda co lista w CRM).
  v_rows := coalesce(public.get_commission_settlements('crm', p_account_type, p_account_id) -> 'commissions', '[]'::jsonb);

  FOREACH v_id IN ARRAY v_ids LOOP
    v_row := NULL;
    SELECT r INTO v_row FROM jsonb_array_elements(v_rows) AS r WHERE r->>'id' = v_id::text LIMIT 1;
    IF v_row IS NULL THEN
      RAISE EXCEPTION 'Część zaznaczonych prowizji nie należy do tego konta albo nie masz do nich dostępu. Odśwież prowizje.';
    END IF;
    IF coalesce((v_row->>'can_manage')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Brak uprawnień do rozliczenia eventu „%”.', coalesce(v_row->>'event_name', 'Event');
    END IF;
    IF v_row->>'entry_kind' = 'deduction' THEN
      RAISE EXCEPTION 'Potrącenia „%” nie wypłaca się — odejmuje się je od prowizji.', coalesce(v_row->>'event_name', 'Event');
    END IF;
    IF v_row->>'status' IS DISTINCT FROM 'approved' OR coalesce((v_row->>'automatic_waiting_for_offer')::boolean, false)
       OR coalesce((v_row->>'remaining_amount')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'Prowizja za „%” nie jest gotowa do rozliczenia (%). Odśwież prowizje.', coalesce(v_row->>'event_name', 'Event'),
        CASE v_row->>'status' WHEN 'planned' THEN 'czeka na zatwierdzenie podsumowania eventu'
                              WHEN 'paid' THEN 'już rozliczona' WHEN 'cancelled' THEN 'anulowana' ELSE 'nic do wypłaty' END;
    END IF;
    IF v_first THEN
      v_company := nullif(v_row->>'my_company_id', '')::uuid;
      v_first := false;
    ELSIF v_company IS DISTINCT FROM nullif(v_row->>'my_company_id', '')::uuid THEN
      RAISE EXCEPTION 'Jedno rozliczenie obejmuje prowizje jednej marki — rozlicz marki osobno.';
    END IF;
    v_total := v_total + (v_row->>'remaining_amount')::numeric;
  END LOOP;
  IF p_expected_amount IS NOT NULL AND round(p_expected_amount, 2) IS DISTINCT FROM round(v_total, 2) THEN
    RAISE EXCEPTION 'Kwoty zaznaczonych prowizji zmieniły się (teraz % zł). Odśwież prowizje i rozlicz ponownie.', to_char(v_total, 'FM999999999990.00');
  END IF;

  -- Kolejność: od najstarszego eventu (jak lista i potrącenia w aplikacji na Maca).
  SELECT array_agg((r->>'id')::uuid ORDER BY r->>'event_date' NULLS LAST, r->>'created_at', r->>'id')
    INTO v_targets FROM jsonb_array_elements(v_rows) AS r WHERE (r->>'id')::uuid = ANY (v_ids);

  -- 1. Otwarte potrącenia nadpłat tej samej marki — z zaznaczonych prowizji (zasady osoby i sposobu wypłaty sprawdza
  --    settle_commission_deduction; niepasująca para jest pomijana).
  IF coalesce(p_apply_deductions, true) THEN
    SELECT array_agg((r->>'id')::uuid ORDER BY r->>'event_date' NULLS LAST, r->>'created_at', r->>'id')
      INTO v_deductions FROM jsonb_array_elements(v_rows) AS r
     WHERE r->>'entry_kind' = 'deduction' AND r->>'status' = 'approved' AND coalesce((r->>'to_offset')::numeric, 0) > 0
       AND coalesce((r->>'can_manage')::boolean, false) AND nullif(r->>'my_company_id', '')::uuid IS NOT DISTINCT FROM v_company;
    IF v_deductions IS NOT NULL THEN
      FOREACH v_d IN ARRAY v_deductions LOOP
        FOREACH v_t IN ARRAY v_targets LOOP
          v_key := md5('commission-statement|' || p_id::text || '|offset|' || v_d::text || '|' || v_t::text)::uuid;
          BEGIN
            v_result := public.settle_commission_deduction(v_d, v_t, v_key);
            v_done := coalesce((v_result->>'amount')::numeric, 0);
            IF v_done > 0 THEN
              v_offsets := jsonb_set(v_offsets, ARRAY[v_t::text], to_jsonb(coalesce((v_offsets->>v_t::text)::numeric, 0) + v_done));
              v_offset := v_offset + v_done;
            END IF;
          EXCEPTION WHEN raise_exception THEN
            NULL; -- inna osoba, inny sposób wypłaty, potrącenie wyczerpane albo prowizja bez kwoty — para pominięta
          END;
        END LOOP;
      END LOOP;
    END IF;
  END IF;

  -- 2. Wypłata pozostałej kwoty każdej zaznaczonej prowizji (te same zabezpieczenia co pojedyncza wypłata).
  FOREACH v_t IN ARRAY v_targets LOOP
    SELECT c.amount - coalesce((SELECT sum(p.amount) FROM public.event_commission_payouts p WHERE p.commission_id = c.id), 0), c.status
      INTO v_left, v_status
      FROM public.event_commissions c WHERE c.id = v_t;
    IF v_left IS NULL OR v_left <= 0 OR v_status <> 'approved' THEN CONTINUE; END IF;
    v_key := md5('commission-statement|' || p_id::text || '|payout|' || v_t::text)::uuid;
    v_result := public.record_commission_settlement(v_t, 'payout', v_left, p_payment_date, v_reference,
      coalesce(v_note, CASE p_method WHEN 'payroll' THEN 'Rozliczenie prowizji z wynagrodzeniem'
                                     WHEN 'cash_dividend' THEN 'Rozliczenie prowizji — gotówka z zysku'
                                     WHEN 'invoice' THEN 'Rozliczenie prowizji — faktura / rachunek'
                                     ELSE 'Rozliczenie prowizji' END),
      v_key, NULL);
    IF coalesce((v_result->>'ok')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Nie udało się zapisać wypłaty prowizji. Nic nie zapisano — spróbuj ponownie.';
    END IF;
    v_payouts := jsonb_set(v_payouts, ARRAY[v_t::text], jsonb_build_object('amount', v_left, 'payout', v_key));
    v_paid := v_paid + v_left;
  END LOOP;

  IF v_paid <= 0 THEN
    RAISE EXCEPTION 'Po potrąceniach nie zostaje nic do wypłaty. Potrącenia zapiszesz przyciskiem „Potrąć z prowizji”.';
  END IF;
  IF round(v_paid + v_offset, 2) IS DISTINCT FROM round(v_total, 2) THEN
    RAISE EXCEPTION 'Saldo zaznaczonych prowizji zmieniło się w trakcie rozliczenia. Nic nie zapisano — odśwież prowizje.';
  END IF;

  -- 3. Wyliczenie według sposobu rozliczenia.
  v_rates := private.commission_statement_rates();
  v_payout := v_paid;
  IF p_method = 'payroll' THEN
    -- Nasze netto = brutto pracownika; premia do pensji: bez ulgi i kosztów uzyskania (wykorzystane w pensji), PIT w pełnych zł.
    v_gross := v_paid;
    v_social := round(v_gross * (v_rates->>'employee_social_rate')::numeric / 100, 2);
    v_health := round((v_gross - v_social) * (v_rates->>'health_rate')::numeric / 100, 2);
    v_pit := greatest(0, round((v_gross - v_social) * (v_rates->>'pit_rate')::numeric / 100));
    v_payout := v_gross - v_social - v_health - v_pit;
    v_employer := round(v_gross * (v_rates->>'employer_social_rate')::numeric / 100, 2);
    v_cost := v_gross + v_employer;
    v_used := jsonb_build_object('employee_social_rate', v_rates->'employee_social_rate', 'health_rate', v_rates->'health_rate',
                                 'pit_rate', v_rates->'pit_rate', 'employer_social_rate', v_rates->'employer_social_rate');
  ELSIF p_method = 'cash_dividend' THEN
    -- Gotówka z zysku: nasze netto → CIT → dywidenda → podatek od dywidendy → na rękę.
    v_cit_rate := round(coalesce(p_cit_rate, (v_rates->>'cit_rate')::numeric), 2);
    v_div_rate := round(coalesce(p_dividend_rate, (v_rates->>'dividend_rate')::numeric), 2);
    v_cit := round(v_paid * v_cit_rate / 100, 2);
    v_div := round((v_paid - v_cit) * v_div_rate / 100, 2);
    v_payout := v_paid - v_cit - v_div;
    v_used := jsonb_build_object('cit_rate', v_cit_rate, 'dividend_rate', v_div_rate);
  END IF;

  INSERT INTO public.commission_statements (
    id, account_type, account_id, my_company_id, method, period_from, period_to, payment_date, reference, note,
    commissions_amount, offset_amount, amount, gross_amount, employee_social_amount, health_amount, pit_amount,
    employer_social_amount, employer_cost_amount, cit_rate, cit_amount, dividend_rate, dividend_tax_amount,
    payout_amount, rates, created_by
  ) VALUES (
    p_id, p_account_type, p_account_id, v_company, p_method, p_period_from, p_period_to, p_payment_date, v_reference, v_note,
    v_total, v_offset, v_paid, v_gross, v_social, v_health, v_pit, v_employer, v_cost, v_cit_rate, v_cit, v_div_rate, v_div,
    v_payout, v_used, auth.uid()
  );

  INSERT INTO public.commission_statement_items (statement_id, commission_id, kind, amount, payout_id, event_id, event_name, event_date)
  SELECT p_id, x.id, x.kind, x.amount, x.payout, (r->>'event_id')::uuid, r->>'event_name',
         CASE WHEN nullif(r->>'event_date', '') IS NULL THEN NULL
              ELSE ((r->>'event_date')::timestamptz AT TIME ZONE 'Europe/Warsaw')::date END
    FROM (
      SELECT (o.key)::uuid AS id, 'offset'::text AS kind, (o.value #>> '{}')::numeric AS amount, NULL::uuid AS payout
        FROM jsonb_each(v_offsets) AS o
      UNION ALL
      SELECT (p.key)::uuid, 'paid', (p.value->>'amount')::numeric, (p.value->>'payout')::uuid
        FROM jsonb_each(v_payouts) AS p
    ) x
    JOIN LATERAL (SELECT r FROM jsonb_array_elements(v_rows) AS r WHERE r->>'id' = x.id::text LIMIT 1) j ON true;

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'statement', private.commission_statement_json(p_id));
END $function$;

REVOKE ALL ON FUNCTION public.get_commission_statements(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_commission_statements(text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.save_commission_statement(uuid, text, uuid, uuid[], text, date, date, date, text, text, numeric, numeric, boolean, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_commission_statement(uuid, text, uuid, uuid[], text, date, date, date, text, text, numeric, numeric, boolean, numeric)
  TO authenticated, service_role;

COMMENT ON TABLE public.commission_statements IS
  'Rozliczenia prowizji (zestawienia): sposób rozliczenia, wyliczenie (brutto / netto na konto albo CIT, dywidenda i kwota na rękę) i rozliczone prowizje. Trwałe.';
