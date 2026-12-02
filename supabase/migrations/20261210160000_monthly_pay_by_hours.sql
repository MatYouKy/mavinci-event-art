-- Wynagrodzenie „kwota miesięczna rozliczana godzinowo” (karta pracownika → „Umowy i rozliczenia” → „Wynagrodzenie i koszt
-- pracy”): np. 6000 zł netto gotówką na miesiąc dzielone przez wymiar godzin danego miesiąca (dni robocze × 8 h, bez świąt —
-- `public.working_time_norm`, `private.month_norm_hours`), a wypłata = godziny z ewidencji czasu pracy × stawka tego miesiąca.
--
-- 1. `employee_compensation.monthly_payout`: przy `pay_basis = 'monthly'` — `fixed` (stała pensja, jak dotąd) albo `hours`
--    (kwota ÷ wymiar godzin miesiąca × przepracowane godziny). Sposób naliczania kosztu w rozliczeniu eventu bez zmian: pensja
--    miesięczna już dziś liczy się jako kwota ÷ wymiar godzin miesiąca (`private.settlement_pay_cost`, `event_settlement_*`).
-- 2. `save_employee_compensation` zapisuje `monthly_payout`; gdy go nie ma w danych (starsza aplikacja, zapis z rozliczenia eventu
--    — `event_settlement_save_pay_profile`) — zostaje dotychczasowy.
-- 3. `get_employee_time_settlement_preview` zwraca `pay` — podpowiedź do „Rozlicz pracownika” z warunków wynagrodzenia: godziny
--    z ewidencji od poprzedniego rozliczenia w podziale na miesiące, stawka każdego miesiąca (pensja ÷ wymiar albo stawka
--    godzinowa) i kwota. Zapis rozliczenia bez zmian (godziny × stawka, `save_employee_time_settlement`).

ALTER TABLE public.employee_compensation ADD COLUMN IF NOT EXISTS monthly_payout text NOT NULL DEFAULT 'fixed';
ALTER TABLE public.employee_compensation DROP CONSTRAINT IF EXISTS employee_compensation_monthly_payout_check;
ALTER TABLE public.employee_compensation
  ADD CONSTRAINT employee_compensation_monthly_payout_check CHECK (monthly_payout IN ('fixed', 'hours'));
COMMENT ON COLUMN public.employee_compensation.monthly_payout IS
  'Przy pensji miesięcznej: fixed — stała kwota co miesiąc; hours — kwota ÷ wymiar godzin miesiąca × godziny z ewidencji.';

CREATE OR REPLACE FUNCTION public.save_employee_compensation(p_employee_id uuid, p_profile jsonb, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS employee_compensation
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE previous public.employee_compensation; result public.employee_compensation; v_payout text;
BEGIN
 IF NOT public.compensation_can_access(true) THEN RAISE EXCEPTION 'Brak uprawnień do wynagrodzeń'; END IF;
 PERFORM 1 FROM public.employees WHERE id=p_employee_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono pracownika'; END IF;
 SELECT * INTO previous FROM public.employee_compensation WHERE employee_id=p_employee_id FOR UPDATE;
 IF previous.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Warunki zmieniły się. Odśwież profil przed zapisem.'; END IF;
 -- Brak (albo nieznana wartość) — bez zmiany dotychczasowego sposobu wypłaty pensji.
 v_payout := CASE WHEN p_profile->>'monthly_payout' IN ('fixed', 'hours') THEN p_profile->>'monthly_payout'
                  ELSE coalesce(previous.monthly_payout, 'fixed') END;
 INSERT INTO public.employee_compensation(employee_id,pay_basis,rate_basis,hourly_rate,monthly_salary,contract_kind,payment_method,funding_source,monthly_payout)
 VALUES(p_employee_id,p_profile->>'pay_basis',p_profile->>'rate_basis',(p_profile->>'hourly_rate')::numeric,(p_profile->>'monthly_salary')::numeric,p_profile->>'contract_kind',p_profile->>'payment_method',p_profile->>'funding_source',v_payout)
 ON CONFLICT(employee_id) DO UPDATE SET pay_basis=excluded.pay_basis,rate_basis=excluded.rate_basis,hourly_rate=excluded.hourly_rate,monthly_salary=excluded.monthly_salary,contract_kind=excluded.contract_kind,payment_method=excluded.payment_method,funding_source=excluded.funding_source,monthly_payout=excluded.monthly_payout,updated_at=clock_timestamp()
 RETURNING * INTO result;
 RETURN result;
END; $function$;

-- Podpowiedź wypłaty z ewidencji (od `p_after` do `p_until`): godziny w podziale na miesiące (miesiąc początku wpisu, czas
-- polski), stawka miesiąca i kwota. `null` — brak warunków z kwotą godzinową albo pensją rozliczaną godzinowo.
CREATE OR REPLACE FUNCTION private.employee_time_pay_suggestion(p_employee uuid, p_after timestamptz, p_until timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_profile public.employee_compensation;
  v_mode text;
  v_months jsonb := '[]'::jsonb;
  v_minutes numeric := 0;
  v_amount numeric := 0;
  v_count integer := 0;
  v_hours numeric;
  v_rate numeric;
  v_norm numeric;
  v_month_rate numeric;
  v_month_hours numeric;
  v_month_amount numeric;
  v_until_month date := date_trunc('month', p_until AT TIME ZONE 'Europe/Warsaw')::date;
  r record;
BEGIN
  SELECT * INTO v_profile FROM public.employee_compensation WHERE employee_id = p_employee;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_mode := CASE WHEN v_profile.pay_basis = 'hourly' AND v_profile.hourly_rate > 0 THEN 'hourly'
                 WHEN v_profile.pay_basis = 'monthly' AND v_profile.monthly_payout = 'hours' AND v_profile.monthly_salary > 0 THEN 'monthly_hours' END;
  IF v_mode IS NULL THEN RETURN NULL; END IF;
  FOR r IN
    SELECT date_trunc('month', te.start_time AT TIME ZONE 'Europe/Warsaw')::date AS month,
           sum(coalesce(te.duration_minutes, extract(epoch FROM te.end_time - te.start_time) / 60)) AS minutes
      FROM public.time_entries te
     WHERE te.employee_id = p_employee AND te.end_time IS NOT NULL AND te.end_time <= p_until
       AND (p_after IS NULL OR te.end_time > p_after)
     GROUP BY 1
     ORDER BY 1
  LOOP
    v_norm := private.month_norm_hours(r.month);
    v_month_rate := CASE WHEN v_mode = 'hourly' THEN round(v_profile.hourly_rate, 2) ELSE round(v_profile.monthly_salary / v_norm, 2) END;
    v_month_hours := round(r.minutes / 60, 2);
    v_month_amount := round(v_month_hours * v_month_rate, 2);
    v_months := v_months || jsonb_build_object(
      'month', to_char(r.month, 'YYYY-MM'),
      'label', private.pl_month_label(r.month),
      'norm_hours', v_norm,
      'hourly_rate', v_month_rate,
      'minutes', r.minutes,
      'hours', v_month_hours,
      'amount', v_month_amount,
      -- Ostatnia sekunda miesiąca (czas polski) — „Rozlicz do końca miesiąca”.
      'last_moment', ((r.month + interval '1 month') - interval '1 second') AT TIME ZONE 'Europe/Warsaw');
    v_minutes := v_minutes + r.minutes;
    v_amount := v_amount + v_month_amount;
    v_count := v_count + 1;
  END LOOP;
  v_hours := round(v_minutes / 60, 2);
  IF v_count = 0 THEN
    v_norm := private.month_norm_hours(v_until_month);
    v_rate := CASE WHEN v_mode = 'hourly' THEN round(v_profile.hourly_rate, 2) ELSE round(v_profile.monthly_salary / v_norm, 2) END;
  ELSIF v_count = 1 THEN
    v_rate := (v_months->0->>'hourly_rate')::numeric;
  ELSE
    -- Kilka miesięcy — średnia ważona (zaokrąglona do grosza); dokładniej: rozliczenie każdego miesiąca osobno.
    v_rate := CASE WHEN v_hours > 0 THEN round(v_amount / v_hours, 2) END;
  END IF;
  RETURN jsonb_build_object(
    'mode', v_mode,
    'rate_basis', v_profile.rate_basis,
    'payment_method', v_profile.payment_method,
    'monthly_salary', CASE WHEN v_mode = 'monthly_hours' THEN v_profile.monthly_salary END,
    'hourly_rate', v_rate,
    'hours', v_hours,
    'amount', CASE WHEN v_rate IS NULL THEN NULL ELSE round(v_hours * v_rate, 2) END,
    'months', v_months,
    'multi_month', v_count > 1,
    'until_month', to_char(v_until_month, 'YYYY-MM'),
    'until_month_label', private.pl_month_label(v_until_month),
    'until_norm_hours', private.month_norm_hours(v_until_month));
END $$;
REVOKE ALL ON FUNCTION private.employee_time_pay_suggestion(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_employee_time_settlement_preview(p_employee uuid, p_until timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE last_row public.employee_time_settlements; minutes numeric; entry_count integer; crossing integer; recent jsonb; changed boolean:=false;
BEGIN
 IF public.current_session_is_seller_portal() OR NOT (public.personnel_can_access() OR p_employee=public.current_workflow_employee_id()) THEN RAISE EXCEPTION 'Brak uprawnień do rozliczeń pracownika'; END IF;
 IF p_until IS NULL OR NOT isfinite(p_until) THEN RAISE EXCEPTION 'Podaj datę i godzinę rozliczenia'; END IF;
 SELECT * INTO last_row FROM public.employee_time_settlements WHERE employee_id=p_employee AND voided_at IS NULL ORDER BY settled_until DESC LIMIT 1;
 IF last_row.id IS NOT NULL THEN changed:=last_row.report_signature IS DISTINCT FROM public.employee_time_report_signature(p_employee,last_row.settled_until); END IF;
 SELECT coalesce(sum(coalesce(duration_minutes,extract(epoch FROM end_time-start_time)/60)),0),count(*) INTO minutes,entry_count
 FROM public.time_entries WHERE employee_id=p_employee AND end_time IS NOT NULL AND end_time<=p_until AND (last_row.id IS NULL OR end_time>last_row.settled_until);
 SELECT count(*) INTO crossing FROM public.time_entries WHERE employee_id=p_employee AND start_time<p_until AND (end_time IS NULL OR end_time>p_until);
 SELECT coalesce(jsonb_agg(to_jsonb(s)-'report_signature' ORDER BY s.created_at DESC),'[]') INTO recent FROM (SELECT * FROM public.employee_time_settlements WHERE employee_id=p_employee ORDER BY created_at DESC LIMIT 20) s;
 RETURN jsonb_build_object('can_manage',public.personnel_can_access(true),'latest',CASE WHEN last_row.id IS NULL THEN NULL ELSE to_jsonb(last_row)-'report_signature' END,
 'latest_changed',changed,'history',recent,'minutes',minutes,'entry_count',entry_count,'crossing_count',crossing,'signature',public.employee_time_report_signature(p_employee,p_until),
 'pay',private.employee_time_pay_suggestion(p_employee, CASE WHEN last_row.id IS NULL THEN NULL ELSE last_row.settled_until END, p_until));
END $function$;
