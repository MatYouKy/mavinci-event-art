-- Podsumowanie eventu, etapy 2–4: koszty liczone automatycznie z danych eventu.
--   • Logistyka: paliwo z szacunku trasy (przeliczone na przejechane km, minus paragony za paliwo), opłaty drogowe,
--     wynajem pojazdów zewnętrznych.
--   • Ekipa osoba po osobie: czas pracy × stawka kosztu firmy (profil wynagrodzenia z ZUS / dywidendą, umowy w Personelu),
--     akord i ryczałt z umów, plan z etapów do potwierdzenia.
--   • Podwykonawcy według formy rozliczenia: faktura VAT / bez VAT, gotówka (+ koszt CIT i dywidendy), umowa
--     cywilnoprawna (koszt z umowy w Personelu albo kwota + ZUS pracodawcy; bez ZUS: dzieło, student, zbieg tytułów).
-- Wszystkie nowe koszty pomniejszają zysk przed prowizjami — prowizja sprzedawcy zewnętrznego (od zysku po jej koszcie)
-- i prowizja pracownika-sprzedawcy (udział × stawka × zysk netto) liczą się jak dotąd, już po tych kosztach.
-- Opis: docs/event-settlement-costs.md.

-- Zabezpieczenie: migracja podmienia cztery funkcje podsumowania w całości — tylko jeśli w bazie jest wersja, na której
-- powstała (po 20261125130000_event_nomenclature.sql) albo już ta z tej migracji (ponowne uruchomienie).
DO $guard$
DECLARE r record; v_md5 text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private', 'event_settlement_auto_lines', '4e107a590a57ff51c3d60e0b66e3ea52', '05fc05b04d758092df881926997dea1c'),
    ('private', 'event_settlement_compute', '651ee4d14555017c3aa952d7acbd3a2c', 'c246a797b50faff6b94bbdb520097289'),
    ('public', 'save_event_settlement_line', 'ae82b0b94153cfc0089b5bdebffe99b1', '13160a1fb2ee41072d58d320c58e00c8'),
    ('private', 'settlement_rows_changed', 'cf66a7b580f78419be9653efb8e4f7c8', '06cdd44ad39217f74a5fef7a2282b79c')
  ) AS x(schema_name, fn, before_md5, after_md5) LOOP
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = r.schema_name AND p.proname = r.fn;
    IF v_md5 IS NULL OR v_md5 NOT IN (r.before_md5, r.after_md5) THEN
      RAISE EXCEPTION 'Funkcja %.% różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
        r.schema_name, r.fn, coalesce(v_md5, 'brak');
    END IF;
  END LOOP;
END $guard$;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Koszt firmy godziny pracy z profilu wynagrodzenia — ta sama symulacja co `timeEntryCompanyRate`
--    (src/lib/personnel/compensation.ts): netto ↔ brutto (UoP / zlecenie), składki pracodawcy, wypłata z dywidendy.
--    Szacunek planistyczny (nie lista płac), stawki z Ustawień → Wynagrodzenia (compensation_settings).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.payroll_estimate(p_gross numeric, p_kind text, p_settings jsonb,
                                                    OUT net numeric, OUT company numeric)
LANGUAGE plpgsql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_social numeric; v_health numeric; v_deduction numeric; v_pit numeric;
BEGIN
  v_social := round(p_gross * CASE WHEN p_kind = 'employment' THEN coalesce((p_settings->>'employee_social_rate')::numeric, 0)
                                   ELSE coalesce((p_settings->>'mandate_social_rate')::numeric, 0) END / 100, 2);
  v_health := round((p_gross - v_social) * coalesce((p_settings->>'health_rate')::numeric, 0) / 100, 2);
  v_deduction := CASE WHEN p_kind = 'employment' THEN coalesce((p_settings->>'employment_deduction')::numeric, 0)
                      ELSE (p_gross - v_social) * coalesce((p_settings->>'mandate_deduction_rate')::numeric, 0) / 100 END;
  v_pit := greatest(0, round(greatest(0, p_gross - v_social - v_deduction) * coalesce((p_settings->>'pit_rate')::numeric, 0) / 100
                             - coalesce((p_settings->>'monthly_tax_credit')::numeric, 0)));
  net := round(p_gross - v_social - v_health - v_pit, 2);
  company := round(p_gross * (1 + coalesce((p_settings->>'employer_social_rate')::numeric, 0) / 100), 2);
END $function$;

-- Koszt firmy (brutto + składki pracodawcy) dla wypłaty netto `p_net` — jak `grossForTargetNet(...).companyCost`.
CREATE OR REPLACE FUNCTION private.payroll_company_for_net(p_net numeric, p_kind text, p_settings jsonb)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_low numeric; v_high numeric; v_mid numeric; v_gross numeric; i integer;
BEGIN
  IF p_net IS NULL OR p_net < 0 THEN RETURN NULL; END IF;
  IF p_net = 0 THEN RETURN 0; END IF;
  v_low := p_net;
  v_high := greatest(1, p_net * 2);
  WHILE (private.payroll_estimate(v_high, p_kind, p_settings)).net < p_net AND v_high < 1e9 LOOP
    v_high := v_high * 2;
  END LOOP;
  IF (private.payroll_estimate(v_high, p_kind, p_settings)).net < p_net THEN RETURN NULL; END IF;
  FOR i IN 1..60 LOOP
    v_mid := (v_low + v_high) / 2;
    IF (private.payroll_estimate(v_mid, p_kind, p_settings)).net < p_net THEN v_low := v_mid; ELSE v_high := v_mid; END IF;
  END LOOP;
  -- Zaokrąglenia PIT do złotych dają drobne skoki netto — szukamy najbliższego grosza, przy którym netto ≥ cel.
  v_gross := ceil(v_high * 100) / 100;
  FOR i IN 1..10000 LOOP
    EXIT WHEN (private.payroll_estimate(v_gross, p_kind, p_settings)).net >= p_net;
    v_gross := v_gross + 0.01;
  END LOOP;
  RETURN (private.payroll_estimate(v_gross, p_kind, p_settings)).company;
END $function$;

-- Koszt firmy jednej godziny: profil wynagrodzenia (stawka godzinowa albo pensja miesięczna) i ustawienia wynagrodzeń.
-- Pensja miesięczna: koszt miesiąca / godziny w miesiącu porównawczym (udział czasu w evencie). NULL — brak danych.
CREATE OR REPLACE FUNCTION private.compensation_hour_cost(p_profile jsonb, p_settings jsonb, p_hourly numeric)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_hours numeric := (p_settings->>'reference_hours')::numeric;
  v_kind text := p_profile->>'contract_kind';
  v_nominal numeric; v_net numeric; v_total numeric; v_cit numeric; v_div numeric;
BEGIN
  IF p_profile IS NULL OR p_settings IS NULL OR v_hours IS NULL OR v_hours <= 0 THEN RETURN NULL; END IF;
  v_nominal := CASE WHEN p_profile->>'pay_basis' = 'monthly' THEN (p_profile->>'monthly_salary')::numeric
                    ELSE coalesce(p_hourly, (p_profile->>'hourly_rate')::numeric) * v_hours END;
  IF v_nominal IS NULL OR v_nominal < 0 THEN RETURN NULL; END IF;
  -- Brutto przy innej umowie: bez symulacji — sama stawka (jak w CRM).
  IF p_profile->>'rate_basis' = 'gross' AND coalesce(v_kind, '') NOT IN ('employment', 'mandate') THEN
    RETURN v_nominal / v_hours;
  END IF;
  v_net := CASE WHEN p_profile->>'rate_basis' = 'gross' THEN (private.payroll_estimate(v_nominal, v_kind, p_settings)).net
                ELSE v_nominal END;
  IF p_profile->>'funding_source' = 'dividend' THEN
    v_cit := coalesce((p_settings->>'cit_rate')::numeric, 0);
    v_div := coalesce((p_settings->>'dividend_rate')::numeric, 0);
    IF v_cit < 0 OR v_cit >= 100 OR v_div < 0 OR v_div >= 100 THEN RETURN NULL; END IF;
    v_total := round(v_net / ((1 - v_cit / 100) * (1 - v_div / 100)), 2);
  ELSIF v_kind IN ('employment', 'mandate') THEN
    v_total := private.payroll_company_for_net(v_net, v_kind, p_settings);
  ELSE
    v_total := round(v_net, 2);
  END IF;
  RETURN v_total / v_hours;
END $function$;

REVOKE ALL ON FUNCTION private.payroll_estimate(numeric, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.payroll_company_for_net(numeric, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.compensation_hour_cost(jsonb, jsonb, numeric) FROM PUBLIC, anon, authenticated;

-- Data z tekstu (RRRR-MM-DD) albo NULL — błędna data w danych osoby nie może zatrzymać podsumowania.
CREATE OR REPLACE FUNCTION private.safe_date(p_text text)
RETURNS date
LANGUAGE plpgsql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF p_text IS NULL OR p_text !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN NULL; END IF;
  RETURN p_text::date;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $function$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Zlecenia podwykonawców według formy rozliczenia:
--    • faktura VAT — kwota uzgodniona netto; faktura bez VAT — cała kwota jest kosztem;
--    • gotówka — kwota wypłaty + osobna pozycja „Koszt wypłaty gotówką” (CIT i podatek od dywidendy z Ustawień →
--      Wynagrodzenia: gotówka bez faktury nie jest kosztem podatkowym, firma wypłaca ją z zysku po opodatkowaniu);
--    • umowa cywilnoprawna — koszt firmy z umowy w Personelu (wpisy pracy: godziny, akord; ryczałt), a bez wpisów:
--      kwota uzgodniona (brutto umowy) + składki ZUS pracodawcy; bez ZUS: umowa o dzieło, uczeń / student przed
--      26. urodzinami (dane z umowy w Personelu), zbieg tytułów (tylko składka zdrowotna).
--    Koszty podwykonawcy już wpisane (np. jego faktura) pomniejszają zlecenie w event_settlement_compute.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.event_settlement_subcontractor_lines(p_event_id uuid)
RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date,
              suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text,
              sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (
    SELECT e.id, (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date AS day FROM public.events e WHERE e.id = p_event_id
  ),
  st AS (
    SELECT coalesce(max(s.cit_rate), 19) AS cit, coalesce(max(s.dividend_rate), 19) AS div,
           coalesce(max(s.employer_social_rate), 20.48) AS employer
      FROM public.compensation_settings s WHERE s.id = 1
  ),
  t AS (
    SELECT t.id, t.subcontractor_id, t.settlement_type, s.company_name,
           coalesce(nullif(btrim(t.task_name), ''), 'Zlecenie podwykonawcy') AS task_name,
           coalesce(t.start_date, t.scheduled_start::date) AS day,
           round(coalesce(nullif(t.agreed_cost, 0), nullif(t.total_cost, 0), nullif(t.fixed_price, 0),
                          t.hourly_rate * coalesce(t.actual_hours, t.estimated_hours)), 2) AS agreed
      FROM public.subcontractor_tasks t
      LEFT JOIN public.subcontractors s ON s.id = t.subcontractor_id
     WHERE t.event_id = p_event_id AND coalesce(t.status::text, '') NOT IN ('cancelled', 'declined', 'rejected')
  ),
  -- Umowy w Personelu przypisane do zlecenia: koszt firmy ze stawek (wpisy pracy, czas pracy w CRM, ryczałt).
  task_contracts AS (
    SELECT c.id, c.subcontractor_task_id AS task_id, c.currency FROM public.personnel_contracts c JOIN t ON t.id = c.subcontractor_task_id
     WHERE c.status <> 'draft'
  ),
  pc_items AS (
    SELECT tc.task_id,
           CASE WHEN coalesce(w.rate_snapshot->>'currency', tc.currency, 'PLN') <> 'PLN' THEN NULL
                WHEN w.rate_snapshot->>'pay_basis' = 'piecework' THEN coalesce(w.quantity, 0) * (w.rate_snapshot->>'company_cost_rate')::numeric
                WHEN w.rate_snapshot->>'pay_basis' = 'hourly' THEN coalesce(w.minutes, 0) / 60.0 * (w.rate_snapshot->>'company_cost_rate')::numeric
           END AS cost
      FROM task_contracts tc
      JOIN public.personnel_work_entries w ON w.contract_id = tc.id AND w.event_id = p_event_id
    UNION ALL
    SELECT tc.task_id,
           CASE WHEN coalesce(te.personnel_rate_snapshot->>'currency', tc.currency, 'PLN') <> 'PLN' THEN NULL
                WHEN te.personnel_rate_snapshot->>'pay_basis' = 'hourly'
                  THEN extract(epoch FROM (te.end_time - te.start_time)) / 3600 * (te.personnel_rate_snapshot->>'company_cost_rate')::numeric
           END
      FROM task_contracts tc
      JOIN public.time_entries te ON te.personnel_contract_id = tc.id AND te.event_id = p_event_id
     WHERE te.end_time IS NOT NULL AND te.end_time > te.start_time
    UNION ALL
    SELECT tc.task_id, CASE WHEN coalesce(r.rate->>'currency', 'PLN') = 'PLN' THEN (r.rate->>'company_cost_rate')::numeric END
      FROM task_contracts tc
      CROSS JOIN ev
      CROSS JOIN LATERAL (SELECT public.personnel_rate_at(tc.id, ev.day) AS rate) r
     WHERE r.rate->>'pay_basis' = 'fixed'
       AND NOT EXISTS (SELECT 1 FROM public.personnel_work_entries w WHERE w.contract_id = tc.id AND w.event_id = p_event_id)
       AND NOT EXISTS (SELECT 1 FROM public.time_entries te WHERE te.personnel_contract_id = tc.id AND te.event_id = p_event_id)
  ),
  pc AS (
    SELECT i.task_id, sum(i.cost) AS cost, count(*) FILTER (WHERE i.cost IS NULL) AS missing FROM pc_items i GROUP BY i.task_id
  ),
  -- Umowa osoby: przypisana do zlecenia, a bez niej — ostatnia umowa tego podwykonawcy (rodzaj umowy, status studenta).
  ctr AS (
    SELECT t.id AS task_id, c.contract_kind, c.payroll_profile, c.net_cost_settings
      FROM t
      LEFT JOIN LATERAL (
        SELECT c.contract_kind, c.payroll_profile, c.net_cost_settings
          FROM public.personnel_contracts c
          LEFT JOIN public.personnel_people pp ON pp.id = c.person_id
         WHERE c.status <> 'draft'
           AND (c.subcontractor_task_id = t.id
                OR (t.subcontractor_id IS NOT NULL AND (c.subcontractor_id = t.subcontractor_id OR pp.subcontractor_id = t.subcontractor_id)))
         ORDER BY (c.subcontractor_task_id IS NOT DISTINCT FROM t.id) DESC, c.start_date DESC NULLS LAST, c.created_at DESC NULLS LAST
         LIMIT 1) c ON true
  ),
  calc AS (
    SELECT t.*, pc.cost AS pc_cost, coalesce(pc.missing, 0) AS pc_missing, ctr.contract_kind,
           (ctr.contract_kind = 'mandate' AND ctr.payroll_profile->>'education' IN ('pupil', 'student')
             AND coalesce(t.day, ev.day) < private.safe_date(ctr.payroll_profile->>'birth_date') + interval '26 years'
             AND private.safe_date(ctr.payroll_profile->>'education_from') <= coalesce(t.day, ev.day)
             AND private.safe_date(ctr.payroll_profile->>'education_to') >= coalesce(t.day, ev.day)) AS student,
           (ctr.contract_kind = 'mandate' AND ctr.net_cost_settings->>'insurance' = 'health_only') AS health_only,
           st.cit, st.div, st.employer
      FROM t
      CROSS JOIN ev
      CROSS JOIN st
      LEFT JOIN pc ON pc.task_id = t.id
      LEFT JOIN ctr ON ctr.task_id = t.id
  ),
  zus AS (
    SELECT c.*,
           CASE WHEN c.settlement_type <> 'civil_contract' THEN 0
                WHEN c.contract_kind = 'specific_work' OR coalesce(c.student, false) OR coalesce(c.health_only, false) THEN 0
                ELSE c.employer END AS zus_rate
      FROM calc c
  )
  SELECT 'subcontractor_task'::text, z.id, 'cost'::text, 'subcontractor'::text, z.task_name,
         concat_ws(' · ', z.company_name,
           CASE z.settlement_type
             WHEN 'invoice_vat' THEN 'faktura VAT'
             WHEN 'invoice_no_vat' THEN 'faktura bez VAT'
             WHEN 'cash' THEN 'gotówka'
             WHEN 'civil_contract' THEN CASE WHEN z.contract_kind = 'specific_work' THEN 'umowa o dzieło' ELSE 'umowa zlecenie' END
             ELSE 'kwota uzgodniona' END,
           CASE WHEN z.settlement_type = 'civil_contract' AND coalesce(z.pc_cost, 0) > 0 THEN 'koszt firmy z umowy w Personelu'
                WHEN z.settlement_type = 'civil_contract' AND z.zus_rate > 0
                  THEN private.pl_money(z.agreed) || ' zł brutto + ZUS pracodawcy ' || private.pl_number(z.zus_rate) || '%'
                WHEN z.settlement_type = 'civil_contract' THEN private.pl_money(z.agreed) || ' zł brutto, bez ZUS' END),
         z.day,
         CASE WHEN z.settlement_type = 'civil_contract' AND coalesce(z.pc_cost, 0) > 0 THEN round(z.pc_cost, 2)
              WHEN z.settlement_type = 'civil_contract' THEN round(coalesce(z.agreed, 0) * (1 + z.zus_rate / 100), 2)
              ELSE z.agreed END,
         NULL::numeric, true, false,
         CASE
           WHEN z.settlement_type = 'invoice_vat' THEN 'Kwota uzgodniona z podwykonawcą (netto, faktura VAT).'
           WHEN z.settlement_type = 'invoice_no_vat' THEN 'Faktura bez VAT — cała kwota uzgodniona jest kosztem.'
           WHEN z.settlement_type = 'cash' THEN 'Wypłata gotówką — koszt CIT i podatku od dywidendy w osobnej pozycji.'
           WHEN z.settlement_type = 'civil_contract' AND coalesce(z.pc_cost, 0) > 0 AND z.pc_missing > 0
             THEN 'Koszt firmy z umowy w Personelu — część wpisów pracy bez stawki kosztu, sprawdź kwotę.'
           WHEN z.settlement_type = 'civil_contract' AND coalesce(z.pc_cost, 0) > 0
             THEN 'Koszt firmy z umowy w Personelu (stawka z ZUS / ulgami według umowy i wpisy pracy).'
           WHEN z.settlement_type = 'civil_contract' AND z.contract_kind = 'specific_work'
             THEN 'Umowa o dzieło — bez ZUS: kosztem jest kwota brutto umowy.'
           WHEN z.settlement_type = 'civil_contract' AND coalesce(z.student, false)
             THEN 'Uczeń / student przed 26. urodzinami (dane z umowy w Personelu) — bez ZUS: kosztem jest kwota brutto umowy.'
           WHEN z.settlement_type = 'civil_contract' AND coalesce(z.health_only, false)
             THEN 'Zbieg tytułów (tylko składka zdrowotna) — bez ZUS pracodawcy: kosztem jest kwota brutto umowy.'
           WHEN z.settlement_type = 'civil_contract' AND z.contract_kind IS NULL
             THEN 'Umowa zlecenie: kwota uzgodniona (brutto umowy) + składki ZUS pracodawcy. Brak umowy w Personelu — dla ucznia / studenta przed 26. urodzinami popraw kwotę (bez ZUS).'
           WHEN z.settlement_type = 'civil_contract'
             THEN 'Umowa zlecenie: kwota uzgodniona (brutto umowy) + składki ZUS pracodawcy (Ustawienia → Wynagrodzenia).'
           ELSE 'Kwota uzgodniona z podwykonawcą (netto).' END,
         60, z.subcontractor_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
    FROM zus z
   WHERE coalesce(z.agreed, 0) > 0 OR coalesce(z.pc_cost, 0) > 0
  UNION ALL
  SELECT 'cash_cost', z.id, 'cost', 'subcontractor', 'Koszt wypłaty gotówką: ' || z.task_name,
         concat_ws(' · ', z.company_name,
           'wypłata ' || private.pl_money(z.agreed) || ' zł × '
             || replace(round(1 / ((1 - least(z.cit, 99) / 100) * (1 - least(z.div, 99) / 100)), 3)::text, '.', ',')),
         z.day,
         greatest(0, public.calculate_non_deductible_cash_economic_cost(z.agreed, z.cit, z.div) - z.agreed),
         NULL::numeric, true, false,
         format('Gotówka bez faktury nie jest kosztem podatkowym — firma wypłaca ją z zysku po CIT (%s%%) i podatku od dywidendy (%s%%).',
                private.pl_number(z.cit), private.pl_number(z.div)),
         61, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
    FROM zus z
   WHERE z.settlement_type = 'cash' AND z.agreed > 0;
$function$;

REVOKE ALL ON FUNCTION private.safe_date(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.event_settlement_subcontractor_lines(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Logistyka eventu w podsumowaniu (event_vehicles):
--    • paliwo — szacunek z logistyki (trasa × spalanie × cena, brutto) przeliczony na faktycznie przejechane km
--      (licznik przy wydaniu / zdaniu auta albo wpisany dystans); bez szacunku: km × spalanie auta × cena z tankowań;
--      netto po odliczeniu VAT: 100% dla dostawczych (van, plandeka), 50% dla osobowych i aut zewnętrznych;
--      paragony za paliwo w kosztach eventu (kategoria „Paliwo”) pomniejszają szacunek — najpierw paragony tego auta,
--      potem paragony bez auta, kolejno według wyjazdu (bez podwójnego liczenia);
--    • opłaty drogowe — szacunek z logistyki (brutto, VAT jak przy paliwie);
--    • wynajem pojazdu / przyczepy zewnętrznej — kwota z logistyki do potwierdzenia netto.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.event_settlement_logistics_lines(p_event_id uuid)
RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date,
              suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text,
              sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (
    SELECT e.id, (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date AS day FROM public.events e WHERE e.id = p_event_id
  ),
  v AS (
    SELECT x.id, x.vehicle_id, x.is_external, x.external_company_name, x.fuel_cost_estimate, x.toll_cost_estimate,
           x.external_rental_cost, x.is_trailer_external, x.external_trailer_rental_cost,
           coalesce(nullif(btrim(x.external_trailer_company), ''), nullif(btrim(x.external_trailer_name), '')) AS trailer_name,
           coalesce((x.departure_time AT TIME ZONE 'Europe/Warsaw')::date, ev.day) AS day,
           CASE WHEN x.vehicle_id IS NOT NULL AND NOT coalesce(x.is_external, false)
                  THEN coalesce(nullif(btrim(veh.name), ''), nullif(btrim(concat_ws(' ', veh.brand, veh.model)), ''), 'Pojazd')
                       || coalesce(' (' || nullif(btrim(veh.registration_number), '') || ')', '')
                ELSE coalesce('pojazd zewnętrzny — ' || nullif(btrim(x.external_company_name), ''), 'pojazd zewnętrzny') END AS label,
           -- Odliczenie VAT: dostawcze (van, plandeka) 100%, osobowe i zewnętrzne 50% (auto do użytku mieszanego).
           (veh.category IN ('van', 'plandeka') AND NOT coalesce(x.is_external, false)) AS full_vat,
           veh.fuel_type, veh.average_fuel_consumption, veh.energy_price_per_kwh,
           CASE WHEN x.estimated_distance_km > 0 THEN x.estimated_distance_km END AS est_km,
           CASE WHEN x.actual_distance_km > 0 AND x.actual_distance_km < 20000 THEN x.actual_distance_km
                WHEN x.return_odometer > x.pickup_odometer AND x.return_odometer - x.pickup_odometer < 20000
                  THEN (x.return_odometer - x.pickup_odometer)::numeric END AS act_km,
           (x.actual_distance_km > 0 AND x.actual_distance_km < 20000) AS act_entered,
           row_number() OVER (ORDER BY x.departure_time NULLS LAST, x.created_at, x.id) AS ord
      FROM public.event_vehicles x
      CROSS JOIN ev
      LEFT JOIN public.vehicles veh ON veh.id = x.vehicle_id
     WHERE x.event_id = p_event_id AND coalesce(x.status, '') <> 'cancelled'
  ),
  priced AS (
    SELECT v.*, price.p AS unit_price,
           CASE WHEN v.fuel_cost_estimate > 0 AND v.est_km IS NOT NULL AND v.act_km IS NOT NULL
                  THEN round(v.fuel_cost_estimate * v.act_km / v.est_km, 2)
                WHEN v.fuel_cost_estimate > 0 THEN round(v.fuel_cost_estimate, 2)
                WHEN coalesce(v.act_km, v.est_km) IS NOT NULL AND v.average_fuel_consumption > 0 AND price.p > 0
                  THEN round(coalesce(v.act_km, v.est_km) * v.average_fuel_consumption / 100 * price.p, 2) END AS fuel_gross,
           CASE WHEN v.fuel_cost_estimate > 0 AND v.est_km IS NOT NULL AND v.act_km IS NOT NULL THEN 'scaled'
                WHEN v.fuel_cost_estimate > 0 THEN 'estimate'
                WHEN coalesce(v.act_km, v.est_km) IS NOT NULL AND v.average_fuel_consumption > 0 AND price.p > 0 THEN 'consumption' END AS method
      FROM v
      LEFT JOIN LATERAL (
        -- Cena: prąd z karty auta elektrycznego; paliwo — tankowanie tego auta najbliższe dacie wyjazdu
        -- (120 dni przed – 14 dni po), a bez niego tankowanie tym samym paliwem.
        SELECT CASE WHEN v.fuel_type ILIKE 'elektr%' THEN nullif(v.energy_price_per_kwh, 0)
               ELSE coalesce(
                 (SELECT f.price_per_liter FROM public.fuel_entries f
                   WHERE f.vehicle_id = v.vehicle_id AND f.price_per_liter > 0 AND f.date BETWEEN v.day - 120 AND v.day + 14
                   ORDER BY abs(f.date - v.day), f.date DESC, f.created_at DESC LIMIT 1),
                 (SELECT f.price_per_liter FROM public.fuel_entries f
                   WHERE v.fuel_type IS NOT NULL AND f.fuel_type = v.fuel_type AND f.price_per_liter > 0
                     AND f.date BETWEEN v.day - 120 AND v.day + 14
                   ORDER BY abs(f.date - v.day), f.date DESC, f.created_at DESC LIMIT 1)) END AS p
      ) price ON true
  ),
  fuel AS (
    SELECT p.*,
           CASE WHEN p.fuel_gross IS NULL THEN NULL
                WHEN p.full_vat THEN round(p.fuel_gross / 1.23, 2)
                ELSE round(p.fuel_gross - (p.fuel_gross - p.fuel_gross / 1.23) / 2, 2) END AS fuel_net
      FROM priced p
  ),
  -- Paragony / faktury za paliwo w kosztach eventu — netto po korektach podsumowania, tylko pozycje wliczane.
  receipts AS (
    SELECT ec.vehicle_id,
           CASE WHEN ov.net_amount IS NOT NULL AND ov.source_net IS NOT DISTINCT FROM s.net THEN ov.net_amount ELSE s.net END AS net
      FROM public.event_costs ec
      JOIN public.event_cost_categories cat ON cat.id = ec.category_id AND lower(btrim(cat.name)) = 'paliwo'
      LEFT JOIN public.ksef_invoices k ON k.id = ec.ksef_invoice_id
      LEFT JOIN public.external_invoices x ON x.id = ec.external_invoice_id
      CROSS JOIN LATERAL (
        SELECT CASE WHEN k.id IS NOT NULL AND coalesce(k.gross_amount, 0) <> 0 AND k.net_amount IS NOT NULL
                      THEN round(ec.amount * k.net_amount / k.gross_amount, 2)
                    WHEN x.id IS NOT NULL AND coalesce(x.amount_gross, 0) <> 0 AND x.amount_net IS NOT NULL
                      THEN round(ec.amount * x.amount_net / x.amount_gross, 2)
                    ELSE ec.amount END AS net) s
      LEFT JOIN public.event_settlement_lines ov
        ON ov.event_id = p_event_id AND ov.source_type = 'event_cost' AND ov.source_id = ec.id
     WHERE ec.event_id = p_event_id AND coalesce(ec.status, '') <> 'rejected' AND coalesce(ov.included, true)
  ),
  own AS (
    SELECT f.id, coalesce((SELECT sum(r.net) FROM receipts r WHERE f.vehicle_id IS NOT NULL AND r.vehicle_id = f.vehicle_id), 0) AS own_cover
      FROM fuel f
  ),
  pool AS (
    SELECT coalesce(sum(r.net), 0) AS amount FROM receipts r
     WHERE r.vehicle_id IS NULL OR NOT EXISTS (SELECT 1 FROM fuel f WHERE f.vehicle_id = r.vehicle_id)
  ),
  covered AS (
    SELECT f.*, o.own_cover,
           greatest(0, coalesce(f.fuel_net, 0) - o.own_cover) AS rest
      FROM fuel f JOIN own o ON o.id = f.id
  ),
  final AS (
    SELECT c.*,
           least(c.rest, greatest(0, (SELECT amount FROM pool)
                 - coalesce(sum(c.rest) OVER (ORDER BY c.ord ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0))) AS pool_cover
      FROM covered c
  ),
  lines AS (
    SELECT 'vehicle'::text AS source_type, f.id AS source_id, 'cost'::text AS kind, 'direct_cost'::text AS category,
           'Paliwo: ' || f.label AS name,
           concat_ws(' · ',
             CASE WHEN f.act_km IS NOT NULL THEN private.pl_number(f.act_km) || ' km przejechane'
                       || CASE WHEN f.act_entered THEN '' ELSE ' (licznik)' END
                  WHEN f.est_km IS NOT NULL THEN private.pl_number(f.est_km) || ' km z planu trasy' END,
             CASE f.method
               WHEN 'scaled' THEN 'szacunek ' || private.pl_money(f.fuel_cost_estimate) || ' zł brutto na '
                                  || private.pl_number(f.est_km) || ' km przeliczony na przejechane km'
               WHEN 'estimate' THEN 'szacunek z logistyki ' || private.pl_money(f.fuel_cost_estimate) || ' zł brutto'
               WHEN 'consumption' THEN private.pl_number(f.average_fuel_consumption)
                                       || CASE WHEN f.fuel_type ILIKE 'elektr%' THEN ' kWh' ELSE ' l' END || '/100 km × '
                                       || private.pl_money(f.unit_price) || CASE WHEN f.fuel_type ILIKE 'elektr%' THEN ' zł/kWh' ELSE ' zł/l' END END,
             CASE WHEN f.fuel_gross IS NOT NULL THEN CASE WHEN f.full_vat THEN 'VAT odliczony w 100%' ELSE 'VAT odliczony w 50%' END END) AS detail,
           f.day AS line_date,
           greatest(0, round(coalesce(f.fuel_net, 0) - f.own_cover - f.pool_cover, 2)) AS suggested_net,
           f.fuel_gross AS gross_amount,
           (f.fuel_net IS NULL OR f.rest - f.pool_cover > 0) AS auto_included,
           false AS needs_confirmation,
           CASE WHEN f.fuel_net IS NULL
                  THEN 'Brak danych do wyliczenia paliwa — uzupełnij w logistyce trasę i koszt paliwa (albo spalanie auta) lub wpisz koszt netto.'
                WHEN f.own_cover + f.pool_cover > 0 AND f.rest - f.pool_cover <= 0
                  THEN format('Pokryte paragonami za paliwo w kosztach eventu (%s zł netto) — szacunek %s zł netto nie liczy się drugi raz.',
                              private.pl_money(least(f.fuel_net, f.own_cover + f.pool_cover)), private.pl_money(f.fuel_net))
                WHEN f.own_cover + f.pool_cover > 0
                  THEN format('Szacunek %s zł netto − paragony za paliwo w kosztach eventu %s zł netto.',
                              private.pl_money(f.fuel_net), private.pl_money(f.own_cover + f.pool_cover))
                WHEN f.method = 'estimate' AND f.act_km IS NULL
                  THEN 'Szacunek z logistyki — po evencie wpisz przebieg (licznik przy zdaniu auta), a koszt przeliczy się na przejechane km.'
                ELSE 'Paliwo wyliczone z logistyki (netto po odliczeniu VAT). Paragon za paliwo dodany do kosztów eventu pomniejszy tę kwotę.' END AS auto_note,
           55 AS sort_order, NULL::uuid AS group_id, NULL::uuid AS ref_partner, NULL::uuid AS ref_contact,
           NULL::uuid AS ref_employee, NULL::boolean AS precedes
      FROM final f
    UNION ALL
    SELECT 'vehicle_toll', f.id, 'cost', 'direct_cost', 'Opłaty drogowe: ' || f.label,
           concat_ws(' · ', 'szacunek z logistyki ' || private.pl_money(f.toll_cost_estimate) || ' zł brutto',
                     CASE WHEN f.full_vat THEN 'VAT odliczony w 100%' ELSE 'VAT odliczony w 50%' END),
           f.day,
           CASE WHEN f.full_vat THEN round(f.toll_cost_estimate / 1.23, 2)
                ELSE round(f.toll_cost_estimate - (f.toll_cost_estimate - f.toll_cost_estimate / 1.23) / 2, 2) END,
           round(f.toll_cost_estimate, 2), true, false,
           'Opłaty drogowe z logistyki (netto po odliczeniu VAT). Gdy przypiszesz fakturę za przejazdy do kosztów, wyłącz tę pozycję.',
           56, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM final f
     WHERE f.toll_cost_estimate > 0
    UNION ALL
    SELECT 'vehicle_rental', f.id, 'cost', 'direct_cost',
           'Wynajem: ' || CASE WHEN coalesce(f.is_external, false) AND f.external_rental_cost > 0 THEN f.label
                               ELSE 'przyczepa' || coalesce(' — ' || f.trailer_name, '') END,
           concat_ws(' · ',
             CASE WHEN coalesce(f.is_external, false) AND f.external_rental_cost > 0
                  THEN 'pojazd ' || private.pl_money(f.external_rental_cost) || ' zł' END,
             CASE WHEN coalesce(f.is_trailer_external, false) AND f.external_trailer_rental_cost > 0
                  THEN 'przyczepa' || coalesce(' ' || f.trailer_name, '') || ' ' || private.pl_money(f.external_trailer_rental_cost) || ' zł' END),
           f.day,
           round(CASE WHEN coalesce(f.is_external, false) THEN coalesce(f.external_rental_cost, 0) ELSE 0 END
                 + CASE WHEN coalesce(f.is_trailer_external, false) THEN coalesce(f.external_trailer_rental_cost, 0) ELSE 0 END, 2),
           NULL::numeric, true, true,
           'Kwota wynajmu z logistyki — potwierdź, ile wynosi netto. Gdy przypiszesz fakturę za wynajem do kosztów, wyłącz tę pozycję.',
           57, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM final f
     WHERE (coalesce(f.is_external, false) AND f.external_rental_cost > 0)
        OR (coalesce(f.is_trailer_external, false) AND f.external_trailer_rental_cost > 0)
  )
  SELECT * FROM lines;
$function$;

REVOKE ALL ON FUNCTION private.event_settlement_logistics_lines(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Ekipa eventu — jedna pozycja na osobę (koszt firmy):
--    • kto: przypisani do eventu (zaakceptowani), przypisani do etapów (zaakceptowani), osoby z czasem pracy
--      przypisanym do eventu i osoby z umów w Personelu (wpisy pracy, umowa na event);
--    • czas pracy: wpisy przypisane do eventu + wpisy bez eventu w oknie pracy osoby (jej etapy z dojazdem; bez etapów —
--      etapy eventu, a bez nich dni eventu); liczy się tylko część wpisu w oknie;
--    • stawka (koszt firmy za godzinę): umowa w Personelu (stawka kosztu firmy) → profil wynagrodzenia z chwili wpisu
--      (symulacja UoP / zlecenie / dywidenda) → stawka wpisu → aktualny profil wynagrodzenia;
--    • akord i godziny z ewidencji umów (personnel_work_entries), ryczałt z umowy na event;
--    • bez wpisów czasu: plan z etapów (albo godziny z przypisania) × stawka — do potwierdzenia po evencie;
--    • pensja miesięczna to koszt stały: kwota (udział czasu w koszcie miesiąca) jest podpowiedzią, pozycja domyślnie
--      wyłączona. Zlecenia podwykonawców z umową w Personelu liczy pozycja zlecenia (bez podwójnego liczenia).
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.event_settlement_crew_lines(p_event_id uuid)
RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date,
              suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text,
              sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (
    SELECT e.id, e.event_date, coalesce(e.event_end_date, e.event_date) AS event_end,
           (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date AS day
      FROM public.events e WHERE e.id = p_event_id
  ),
  settings AS (SELECT to_jsonb(s) AS j FROM public.compensation_settings s WHERE s.id = 1),
  ph AS (SELECT p.id, p.start_time, p.end_time FROM public.event_phases p WHERE p.event_id = p_event_id),
  pa AS (
    SELECT a.employee_id,
           coalesce(a.assignment_start, a.phase_work_start, ph.start_time) AS s,
           coalesce(a.assignment_end, a.phase_work_end, ph.end_time) AS e
      FROM public.event_phase_assignments a JOIN ph ON ph.id = a.phase_id
     WHERE a.employee_id IS NOT NULL AND a.invitation_status = 'accepted'
  ),
  event_window AS (
    SELECT coalesce(
             (SELECT tstzmultirange(tstzrange(min(ph.start_time), max(ph.end_time), '[)'))
                FROM ph WHERE ph.start_time < ph.end_time HAVING count(*) > 0),
             (SELECT tstzmultirange(tstzrange(date_trunc('day', ev.event_date AT TIME ZONE 'Europe/Warsaw') AT TIME ZONE 'Europe/Warsaw',
                                              (date_trunc('day', ev.event_end AT TIME ZONE 'Europe/Warsaw') + interval '1 day') AT TIME ZONE 'Europe/Warsaw',
                                              '[)'))
                FROM ev WHERE ev.event_date IS NOT NULL AND ev.event_end >= ev.event_date),
             '{}'::tstzmultirange) AS w
  ),
  crew AS (
    SELECT a.employee_id FROM public.employee_assignments a
     WHERE a.event_id = p_event_id AND a.status = 'accepted' AND a.employee_id IS NOT NULL
    UNION
    SELECT pa.employee_id FROM pa
    UNION
    SELECT te.employee_id FROM public.time_entries te WHERE te.event_id = p_event_id AND te.employee_id IS NOT NULL
  ),
  win AS (
    SELECT c.employee_id, coalesce(m.own, (SELECT w FROM event_window)) AS w,
           (SELECT sum(extract(epoch FROM (upper(r) - lower(r)))) / 60 FROM unnest(m.own) r) AS plan_minutes
      FROM crew c
      LEFT JOIN LATERAL (SELECT range_agg(tstzrange(pa.s, pa.e, '[)')) AS own
                           FROM pa WHERE pa.employee_id = c.employee_id AND pa.s < pa.e) m ON true
  ),
  -- Wpisy czasu pracy (bez wpisów z umów przypisanych do zleceń podwykonawców — te liczy pozycja zlecenia).
  te AS (
    SELECT w.employee_id, t.hourly_rate, t.compensation_snapshot, t.personnel_rate_snapshot, t.end_time,
           CASE WHEN t.event_id = p_event_id THEN extract(epoch FROM (t.end_time - t.start_time)) / 60
                ELSE (SELECT coalesce(sum(extract(epoch FROM (upper(r) - lower(r)))), 0) / 60
                        FROM unnest(w.w * tstzmultirange(tstzrange(t.start_time, t.end_time, '[)'))) r) END AS minutes
      FROM win w
      JOIN public.time_entries t ON t.employee_id = w.employee_id
      LEFT JOIN public.personnel_contracts pc ON pc.id = t.personnel_contract_id
     WHERE t.end_time IS NOT NULL AND t.end_time > t.start_time AND pc.subcontractor_task_id IS NULL
       AND (t.event_id = p_event_id
            OR (t.event_id IS NULL AND t.start_time < upper(w.w) AND t.end_time > lower(w.w)
                AND tstzmultirange(tstzrange(t.start_time, t.end_time, '[)')) && w.w))
  ),
  cur AS (
    SELECT p.employee_id, to_jsonb(p) AS profile, p.pay_basis,
           private.compensation_hour_cost(to_jsonb(p), (SELECT j FROM settings), NULL) AS rate
      FROM public.employee_compensation p
     WHERE p.employee_id IN (SELECT c.employee_id FROM crew c)
  ),
  rated AS (
    SELECT te.employee_id, te.minutes, te.end_time,
           CASE WHEN te.personnel_rate_snapshot IS NOT NULL THEN
                  CASE WHEN coalesce(te.personnel_rate_snapshot->>'currency', 'PLN') <> 'PLN' THEN 'unknown'
                       WHEN te.personnel_rate_snapshot->>'pay_basis' IN ('hourly', 'monthly') THEN te.personnel_rate_snapshot->>'pay_basis'
                       ELSE 'contract' END
                WHEN te.compensation_snapshot IS NOT NULL OR coalesce(te.hourly_rate, 0) > 0 THEN 'hourly'
                WHEN cur.pay_basis IN ('hourly', 'monthly') THEN cur.pay_basis
                ELSE 'unknown' END AS basis,
           CASE WHEN te.personnel_rate_snapshot IS NOT NULL THEN
                  CASE WHEN coalesce(te.personnel_rate_snapshot->>'currency', 'PLN') <> 'PLN' THEN NULL
                       WHEN te.personnel_rate_snapshot->>'pay_basis' = 'hourly' THEN (te.personnel_rate_snapshot->>'company_cost_rate')::numeric
                       WHEN te.personnel_rate_snapshot->>'pay_basis' = 'monthly'
                         THEN (te.personnel_rate_snapshot->>'company_cost_rate')::numeric
                              / nullif((SELECT (j->>'reference_hours')::numeric FROM settings), 0) END
                WHEN te.compensation_snapshot IS NOT NULL
                  THEN coalesce(private.compensation_hour_cost(te.compensation_snapshot->'profile', te.compensation_snapshot->'settings',
                                                              te.hourly_rate), te.hourly_rate)
                WHEN coalesce(te.hourly_rate, 0) > 0 THEN te.hourly_rate
                ELSE cur.rate END AS rate
      FROM te LEFT JOIN cur ON cur.employee_id = te.employee_id
     WHERE te.minutes > 0
  ),
  time_agg AS (
    SELECT r.employee_id, sum(r.minutes) AS minutes,
           sum(r.minutes / 60 * r.rate) FILTER (WHERE r.basis = 'hourly' AND r.rate > 0) AS cost,
           sum(r.minutes / 60 * r.rate) FILTER (WHERE r.basis = 'monthly' AND r.rate > 0) AS monthly_cost,
           sum(r.minutes) FILTER (WHERE r.basis = 'monthly' AND r.rate > 0) AS monthly_minutes,
           sum(r.minutes) FILTER (WHERE r.basis <> 'contract' AND NOT (r.basis IN ('hourly', 'monthly') AND r.rate > 0)) AS unknown_minutes,
           max(r.end_time) AS last_end
      FROM rated r GROUP BY r.employee_id
  ),
  -- Plan bez wpisów czasu: etapy osoby (albo godziny z przypisania) × stawka z umowy na dzień eventu albo z profilu.
  plan AS (
    SELECT w.employee_id,
           coalesce(w.plan_minutes,
                    (SELECT max(a.hours) * 60 FROM public.employee_assignments a
                      WHERE a.event_id = p_event_id AND a.employee_id = w.employee_id AND a.status = 'accepted' AND a.hours > 0)) AS minutes,
           coalesce(cr.rate, cur.rate) AS rate,
           CASE WHEN cr.rate IS NOT NULL THEN cr.basis ELSE cur.pay_basis END AS basis
      FROM win w
      LEFT JOIN cur ON cur.employee_id = w.employee_id
      LEFT JOIN LATERAL (
        SELECT r.rate->>'pay_basis' AS basis,
               CASE WHEN r.rate->>'pay_basis' = 'hourly' THEN (r.rate->>'company_cost_rate')::numeric
                    ELSE (r.rate->>'company_cost_rate')::numeric / nullif((SELECT (j->>'reference_hours')::numeric FROM settings), 0) END AS rate
          FROM public.personnel_contracts c
          LEFT JOIN public.personnel_people pp ON pp.id = c.person_id
          CROSS JOIN ev
          CROSS JOIN LATERAL (SELECT public.personnel_rate_at(c.id, ev.day) AS rate) r
         WHERE coalesce(pp.employee_id, c.employee_id) = w.employee_id AND c.status <> 'draft' AND c.subcontractor_task_id IS NULL
           AND (c.event_id IS NULL OR c.event_id = p_event_id)
           AND r.rate->>'pay_basis' IN ('hourly', 'monthly') AND coalesce(r.rate->>'currency', 'PLN') = 'PLN'
         ORDER BY (c.event_id IS NOT NULL) DESC, c.start_date DESC NULLS LAST
         LIMIT 1) cr ON true
  ),
  -- Ewidencja umów w Personelu dla eventu: akord (jednostki × stawka kosztu) i godziny; umowa na event z ryczałtem.
  work AS (
    SELECT coalesce(pp.employee_id, c.employee_id, c.person_id, c.id) AS person_key, coalesce(pp.employee_id, c.employee_id) AS employee_id,
           coalesce(nullif(btrim(concat_ws(' ', pp.name, pp.surname)), ''), nullif(btrim(c.party_name), '')) AS person_name,
           w.minutes, w.quantity, w.work_date, w.rate_snapshot->>'pay_basis' AS pay_basis,
           CASE WHEN coalesce(w.rate_snapshot->>'currency', c.currency, 'PLN') <> 'PLN' THEN NULL
                WHEN w.rate_snapshot->>'pay_basis' = 'piecework' THEN coalesce(w.quantity, 0) * (w.rate_snapshot->>'company_cost_rate')::numeric
                WHEN w.rate_snapshot->>'pay_basis' = 'hourly' THEN coalesce(w.minutes, 0) / 60.0 * (w.rate_snapshot->>'company_cost_rate')::numeric
           END AS cost
      FROM public.personnel_work_entries w
      JOIN public.personnel_contracts c ON c.id = w.contract_id
      LEFT JOIN public.personnel_people pp ON pp.id = c.person_id
     WHERE w.event_id = p_event_id AND c.subcontractor_task_id IS NULL
  ),
  work_agg AS (
    SELECT w.person_key, (array_agg(w.employee_id) FILTER (WHERE w.employee_id IS NOT NULL))[1] AS employee_id,
           max(w.person_name) AS person_name, sum(w.cost) AS cost, count(*) FILTER (WHERE w.cost IS NULL) AS missing,
           sum(w.minutes) FILTER (WHERE w.pay_basis = 'hourly') AS minutes,
           sum(w.quantity) FILTER (WHERE w.pay_basis = 'piecework') AS quantity,
           max(w.work_date) AS last_day, count(*) AS entries
      FROM work w GROUP BY w.person_key
  ),
  fixed AS (
    SELECT coalesce(pp.employee_id, c.employee_id, c.person_id, c.id) AS person_key, coalesce(pp.employee_id, c.employee_id) AS employee_id,
           coalesce(nullif(btrim(concat_ws(' ', pp.name, pp.surname)), ''), nullif(btrim(c.party_name), '')) AS person_name,
           CASE WHEN coalesce(r.rate->>'currency', 'PLN') = 'PLN' THEN (r.rate->>'company_cost_rate')::numeric END AS cost
      FROM public.personnel_contracts c
      LEFT JOIN public.personnel_people pp ON pp.id = c.person_id
      CROSS JOIN ev
      CROSS JOIN LATERAL (SELECT public.personnel_rate_at(c.id, ev.day) AS rate) r
     WHERE c.event_id = p_event_id AND c.subcontractor_task_id IS NULL AND c.status <> 'draft'
       AND r.rate->>'pay_basis' = 'fixed'
       AND NOT EXISTS (SELECT 1 FROM public.personnel_work_entries w WHERE w.contract_id = c.id AND w.event_id = p_event_id)
  ),
  fixed_agg AS (
    SELECT f.person_key, (array_agg(f.employee_id) FILTER (WHERE f.employee_id IS NOT NULL))[1] AS employee_id,
           max(f.person_name) AS person_name, sum(f.cost) AS cost, count(*) FILTER (WHERE f.cost IS NULL) AS missing
      FROM fixed f GROUP BY f.person_key
  ),
  people AS (
    SELECT w.employee_id AS person_key FROM win w
    UNION SELECT wa.person_key FROM work_agg wa
    UNION SELECT fa.person_key FROM fixed_agg fa
  ),
  merged AS (
    SELECT p.person_key,
           coalesce(wa.employee_id, fa.employee_id, w.employee_id) AS employee_id,
           coalesce(nullif(btrim(concat_ws(' ', emp.name, emp.surname)), ''), wa.person_name, fa.person_name, 'osoba z umowy') AS person_name,
           coalesce(ta.minutes, 0) AS time_minutes, coalesce(ta.cost, 0) AS time_cost, coalesce(ta.monthly_cost, 0) AS monthly_cost,
           coalesce(ta.monthly_minutes, 0) AS monthly_minutes, coalesce(ta.unknown_minutes, 0) AS unknown_minutes, ta.last_end,
           coalesce(wa.entries, 0) AS work_entries, coalesce(wa.cost, 0) AS work_cost, coalesce(wa.missing, 0) AS work_missing,
           coalesce(wa.minutes, 0) AS work_minutes, coalesce(wa.quantity, 0) AS work_quantity, wa.last_day,
           fa.person_key IS NOT NULL AS has_fixed, coalesce(fa.cost, 0) AS fixed_cost, coalesce(fa.missing, 0) AS fixed_missing,
           coalesce(pl.minutes, 0) AS plan_minutes, pl.rate AS plan_rate, pl.basis AS plan_basis
      FROM people p
      LEFT JOIN win w ON w.employee_id = p.person_key
      LEFT JOIN time_agg ta ON ta.employee_id = p.person_key
      LEFT JOIN plan pl ON pl.employee_id = p.person_key
      LEFT JOIN work_agg wa ON wa.person_key = p.person_key
      LEFT JOIN fixed_agg fa ON fa.person_key = p.person_key
      LEFT JOIN public.employees emp ON emp.id = coalesce(wa.employee_id, fa.employee_id, w.employee_id)
  ),
  judged AS (
    SELECT m.*,
           (m.time_minutes = 0 AND m.work_entries = 0 AND NOT m.has_fixed) AS no_records,
           round(m.time_cost + m.work_cost + m.fixed_cost, 2) AS known_cost,
           round(m.unknown_minutes / 60, 2) AS unknown_hours,
           (m.unknown_minutes > 0 OR m.work_missing > 0 OR m.fixed_missing > 0) AS partly_unknown
      FROM merged m
  ),
  moded AS (
    SELECT j.*,
           CASE WHEN NOT j.no_records THEN
                  CASE WHEN j.known_cost > 0 THEN 'records'
                       WHEN j.monthly_cost > 0 THEN 'monthly'
                       ELSE 'unrated' END
                WHEN j.plan_minutes > 0 AND j.plan_rate > 0 AND j.plan_basis = 'hourly' THEN 'plan'
                WHEN j.plan_minutes > 0 AND j.plan_rate > 0 AND j.plan_basis = 'monthly' THEN 'plan_monthly'
                WHEN j.plan_minutes > 0 THEN 'unrated'
                WHEN j.plan_rate > 0 AND j.plan_basis = 'hourly' THEN 'nothing'
           END AS mode
      FROM judged j
  )
  SELECT 'team'::text, m.person_key, 'cost'::text, 'team'::text, 'Ekipa: ' || m.person_name,
         concat_ws(' · ',
           CASE WHEN m.time_minutes > 0 THEN private.pl_number(round(m.time_minutes / 60, 2)) || ' h z czasu pracy' END,
           CASE WHEN m.work_minutes > 0 THEN private.pl_number(round(m.work_minutes / 60.0, 2)) || ' h z ewidencji umowy' END,
           CASE WHEN m.work_quantity > 0 THEN 'akord: ' || private.pl_number(m.work_quantity) || ' jedn.' END,
           CASE WHEN m.has_fixed THEN 'ryczałt z umowy na event' END,
           CASE WHEN m.mode IN ('plan', 'plan_monthly') OR (m.mode = 'unrated' AND m.no_records)
                THEN private.pl_number(round(m.plan_minutes / 60, 2)) || ' h z planu' END,
           CASE WHEN m.mode IN ('plan', 'nothing') THEN private.pl_money(m.plan_rate) || ' zł/h kosztu firmy' END),
         coalesce((m.last_end AT TIME ZONE 'Europe/Warsaw')::date, m.last_day, (SELECT ev.day FROM ev)),
         CASE m.mode
           WHEN 'records' THEN m.known_cost
           WHEN 'monthly' THEN round(m.monthly_cost, 2)
           WHEN 'plan' THEN round(m.plan_minutes / 60 * m.plan_rate, 2)
           WHEN 'plan_monthly' THEN round(m.plan_minutes / 60 * m.plan_rate, 2)
           ELSE 0 END,
         NULL::numeric,
         m.mode NOT IN ('monthly', 'plan_monthly'),
         m.mode IN ('plan', 'nothing'),
         CASE m.mode
           WHEN 'records' THEN
             CASE WHEN m.partly_unknown
                    THEN 'Część czasu bez stawki' || CASE WHEN m.unknown_hours > 0 THEN ' (' || private.pl_number(m.unknown_hours) || ' h)' ELSE '' END
                         || ' — koszt może być zaniżony. Uzupełnij stawkę w Personelu albo popraw kwotę.'
                  WHEN m.monthly_minutes > 0
                    THEN 'Koszt firmy ze stawek (z ZUS / podatkami). Czas z pensją miesięczną nie jest liczony (koszt stały).'
                  ELSE 'Koszt firmy ze stawek (z ZUS / podatkami według profilu wynagrodzenia albo umowy w Personelu).' END
           WHEN 'monthly' THEN
             format('Wynagrodzenie miesięczne — koszt stały firmy, domyślnie poza eventem. Kwota to udział %s h w koszcie miesiąca; włącz pozycję, aby ją wliczyć.',
                    private.pl_number(round(m.monthly_minutes / 60, 2)))
           WHEN 'plan_monthly' THEN
             format('Wynagrodzenie miesięczne — koszt stały firmy, domyślnie poza eventem. Kwota to udział %s h z planu w koszcie miesiąca; włącz pozycję, aby ją wliczyć.',
                    private.pl_number(round(m.plan_minutes / 60, 2)))
           WHEN 'plan' THEN 'Brak wpisów czasu pracy — koszt z planu etapów × stawka. Po evencie dodaj czas pracy albo potwierdź kwotę.'
           WHEN 'nothing' THEN 'Brak czasu pracy i planu etapów — wpisz koszt netto albo potwierdź 0 zł.'
           ELSE 'Brak stawki — uzupełnij wynagrodzenie w Personelu (profil godzinowy albo umowa) albo wpisz koszt netto.' END,
         70, NULL::uuid, NULL::uuid, NULL::uuid, m.employee_id, NULL::boolean
    FROM moded m
   WHERE m.mode IS NOT NULL;
$function$;

REVOKE ALL ON FUNCTION private.event_settlement_crew_lines(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.event_settlement_auto_lines(p_event_id uuid)
 RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date, suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text, sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (SELECT * FROM public.events WHERE id = p_event_id),
  inv AS (
    SELECT i.*, CASE WHEN a.total_weight > 0 THEN coalesce(a.my_weight, 0) / a.total_weight ELSE 1 END AS share
      FROM public.invoices i
      LEFT JOIN LATERAL (
        SELECT sum(x.allocation_weight) AS total_weight,
               sum(x.allocation_weight) FILTER (WHERE x.event_id = p_event_id) AS my_weight
          FROM public.invoice_event_allocations x WHERE x.invoice_id = i.id) a ON true
     WHERE (i.event_id = p_event_id OR EXISTS (SELECT 1 FROM public.invoice_event_allocations x
                                                WHERE x.invoice_id = i.id AND x.event_id = p_event_id))
       AND NOT coalesce(i.is_proforma, false) AND coalesce(i.invoice_type, 'vat') <> 'proforma'
       AND coalesce(i.status, '') NOT IN ('draft', 'cancelled', 'proforma')
  ),
  full_invoice AS (SELECT EXISTS (SELECT 1 FROM inv WHERE inv.invoice_type IN ('vat', 'final') AND inv.share > 0)
                       OR EXISTS (SELECT 1 FROM public.event_financials f WHERE f.event_id = p_event_id AND coalesce(f.actual_cash_revenue, 0) > 0)
                       AS present),
  off AS (
    SELECT o.*, private.offer_net_amount(o) AS net FROM public.offers o
     WHERE o.event_id = p_event_id AND o.status::text = 'accepted'
  ),
  lines AS (
    -- Faktury sprzedaży. Zaliczka rozliczona w fakturze końcowej nie liczy się drugi raz (jak w raporcie finansowym).
    SELECT 'invoice'::text AS source_type, i.id AS source_id, 'revenue'::text AS kind, 'revenue'::text AS category,
           coalesce(nullif(btrim(i.invoice_number), ''), 'Faktura bez numeru') AS name,
           concat_ws(' · ',
             CASE i.invoice_type WHEN 'advance' THEN 'Faktura zaliczkowa' WHEN 'final' THEN 'Faktura końcowa (pełna wartość)'
               WHEN 'corrective' THEN 'Faktura korygująca' ELSE 'Faktura VAT' END,
             nullif(btrim(i.buyer_name), ''),
             CASE WHEN i.share < 1 THEN 'udział ' || replace(round(i.share * 100, 1)::text, '.', ',') || '%' END) AS detail,
           i.issue_date AS line_date,
           round(coalesce(i.total_net, 0) * i.share, 2) AS suggested_net,
           round(coalesce(i.total_gross, 0) * i.share, 2) AS gross_amount,
           CASE WHEN fin.number IS NOT NULL THEN false
                WHEN i.invoice_type = 'advance' AND NOT (SELECT present FROM full_invoice) AND EXISTS (SELECT 1 FROM off) THEN false
                ELSE true END AS auto_included,
           false AS needs_confirmation,
           CASE WHEN fin.number IS NOT NULL THEN 'Rozliczona w fakturze końcowej ' || fin.number || ' — nie liczymy jej drugi raz.'
                WHEN i.invoice_type = 'advance' AND NOT (SELECT present FROM full_invoice) AND EXISTS (SELECT 1 FROM off)
                  THEN 'Zaliczka — do czasu faktury końcowej przychód prognozujemy z oferty.' END AS auto_note,
           10 AS sort_order, NULL::uuid AS group_id, NULL::uuid AS ref_partner, NULL::uuid AS ref_contact,
           NULL::uuid AS ref_employee, NULL::boolean AS precedes
      FROM inv i
      LEFT JOIN LATERAL (
        SELECT coalesce(nullif(btrim(f.invoice_number), ''), 'bez numeru') AS number
          FROM public.invoices f
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.settled_invoices) = 'array' THEN f.settled_invoices ELSE '[]'::jsonb END) s
         WHERE i.invoice_type = 'advance' AND f.invoice_type = 'final' AND coalesce(f.status, '') NOT IN ('draft', 'cancelled', 'proforma')
           AND s->>'id' = i.id::text
         LIMIT 1) fin ON true
     WHERE i.share > 0
    UNION ALL
    -- Prognoza z zaakceptowanej oferty (do czasu faktury VAT / końcowej albo gotówki).
    SELECT 'offer', o.id, 'revenue', 'revenue',
           'Oferta ' || coalesce(nullif(btrim(o.offer_number), ''), 'bez numeru'),
           CASE WHEN o.commercial_model = 'markup' THEN 'Prognoza z zaakceptowanej oferty (z narzutem sprzedawcy)'
                ELSE 'Prognoza z zaakceptowanej oferty' END,
           o.accepted_at::date, o.net, NULL::numeric,
           NOT (SELECT present FROM full_invoice), false,
           CASE WHEN (SELECT present FROM full_invoice) THEN 'Zastąpiona fakturami sprzedaży lub przychodem gotówkowym.'
                ELSE 'Prognoza — do rozliczenia potrzebna jest faktura sprzedaży.' END,
           20, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM off o
    UNION ALL
    -- Przychód gotówkowy z rozliczenia wydarzenia.
    SELECT 'cash', f.event_id, 'revenue', 'revenue', 'Przychód gotówkowy', 'Z rozliczenia gotówki eventu',
           NULL::date, f.actual_cash_revenue, f.actual_cash_revenue,
           true, true, 'Potwierdź kwotę netto przychodu gotówkowego.', 30,
           NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_financials f
     WHERE f.event_id = p_event_id AND coalesce(f.actual_cash_revenue, 0) > 0
    UNION ALL
    -- Prognoza z kalkulacji / budżetu, gdy nie ma zaakceptowanej oferty.
    SELECT 'forecast', f.event_id, 'revenue', 'revenue', 'Przychód planowany', 'Prognoza z kalkulacji lub budżetu eventu',
           NULL::date, f.expected_revenue, NULL::numeric,
           NOT (SELECT present FROM full_invoice), false,
           'Prognoza — do rozliczenia potrzebna jest faktura sprzedaży.', 40,
           NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_financials f
     WHERE f.event_id = p_event_id AND coalesce(f.expected_revenue, 0) > 0 AND NOT EXISTS (SELECT 1 FROM off)
    UNION ALL
    -- Koszty wydarzenia (także faktury kosztowe KSeF i spoza KSeF przypisane do wydarzenia).
    SELECT 'event_cost', ec.id, 'cost',
           CASE WHEN ec.subcontractor_id IS NOT NULL THEN 'subcontractor' ELSE 'direct_cost' END,
           coalesce(nullif(btrim(ec.name), ''), 'Koszt'),
           concat_ws(' · ', cat.name, coalesce(k.seller_name, x.seller_name, s.company_name),
             CASE WHEN k.id IS NOT NULL THEN 'KSeF ' || coalesce(k.invoice_number, '') WHEN x.id IS NOT NULL THEN 'faktura ' || x.invoice_number END),
           ec.cost_date,
           CASE WHEN k.id IS NOT NULL AND coalesce(k.gross_amount, 0) <> 0 AND k.net_amount IS NOT NULL
                  THEN round(ec.amount * k.net_amount / k.gross_amount, 2)
                WHEN x.id IS NOT NULL AND coalesce(x.amount_gross, 0) <> 0 AND x.amount_net IS NOT NULL
                  THEN round(ec.amount * x.amount_net / x.amount_gross, 2)
                ELSE ec.amount END,
           ec.amount,
           true,
           NOT ((k.id IS NOT NULL AND coalesce(k.gross_amount, 0) <> 0 AND k.net_amount IS NOT NULL)
             OR (x.id IS NOT NULL AND coalesce(x.amount_gross, 0) <> 0 AND x.amount_net IS NOT NULL)),
           CASE WHEN k.id IS NULL AND x.id IS NULL THEN 'Koszt wpisany ręcznie — potwierdź, ile wynosi netto.'
                ELSE 'Netto z faktury kosztowej.' END,
           50, ec.subcontractor_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_costs ec
      LEFT JOIN public.event_cost_categories cat ON cat.id = ec.category_id
      LEFT JOIN public.ksef_invoices k ON k.id = ec.ksef_invoice_id
      LEFT JOIN public.external_invoices x ON x.id = ec.external_invoice_id
      LEFT JOIN public.subcontractors s ON s.id = ec.subcontractor_id
     WHERE ec.event_id = p_event_id AND coalesce(ec.status, '') <> 'rejected'
    UNION ALL
    -- Logistyka: paliwo (szacunek z trasy przeliczony na przejechane km, minus paragony za paliwo), opłaty drogowe,
    -- wynajem pojazdów zewnętrznych.
    SELECT * FROM private.event_settlement_logistics_lines(p_event_id)
    UNION ALL
    -- Zlecenia podwykonawców według formy rozliczenia (faktura, gotówka + koszt CIT i dywidendy, umowa cywilnoprawna).
    -- Kwotę pomniejszają koszty tego podwykonawcy już wpisane (np. jego faktura) — liczy event_settlement_compute.
    SELECT * FROM private.event_settlement_subcontractor_lines(p_event_id)
    UNION ALL
    -- Ekipa: osoba po osobie — czas pracy × stawka kosztu firmy, akord i ryczałt z umów w Personelu, plan z etapów.
    SELECT * FROM private.event_settlement_crew_lines(p_event_id)
    UNION ALL
    -- Narzut sprzedawcy zewnętrznego (oferta z narzutem): narzut nie jest naszym przychodem.
    SELECT 'markup', o.id, 'cost', 'external_commission', 'Narzut sprzedawcy zewnętrznego',
           'Oferta ' || coalesce(nullif(btrim(o.offer_number), ''), 'bez numeru') || ' rozliczana narzutem',
           o.accepted_at::date, round(o.net - o.partner_base_net, 2), NULL::numeric,
           coalesce(ev.billing_arrangement, 'direct') = 'direct', false,
           CASE WHEN coalesce(ev.billing_arrangement, 'direct') <> 'direct'
                THEN 'Rozliczenie przez hotel / agencję — narzut jest poza naszą fakturą.'
                ELSE 'Narzut jest w naszej fakturze, ale należy się sprzedawcy.' END,
           80, NULL::uuid, o.sales_partner_id, NULL::uuid, NULL::uuid, NULL::boolean
      FROM off o CROSS JOIN ev
     WHERE o.commercial_model = 'markup' AND o.partner_base_net IS NOT NULL AND o.net > o.partner_base_net
    UNION ALL
    -- Prowizje wpisane ręcznie (koszt firmy). Prowizje liczone przez podsumowanie dochodzą osobno.
    SELECT 'commission', c.id, 'cost', 'external_commission',
           'Prowizja: ' || coalesce(nullif(btrim(c.beneficiary_name), ''), 'odbiorca'),
           'Wpis ręczny' || CASE WHEN c.status = 'paid' THEN ' · wypłacona' WHEN c.status = 'approved' THEN ' · zatwierdzona' ELSE ' · czeka na zatwierdzenie' END,
           c.created_at::date, coalesce(c.company_cost_amount, c.amount), c.amount,
           NOT own.present, false,
           CASE WHEN own.present THEN 'Ręczna prowizja sprzedawcy eventu — prowizje pracowników nie pomniejszają zysku.' END,
           90, NULL::uuid, c.sales_partner_id, c.contact_id, c.employee_id, private.commission_manual_precedes(c)
      FROM public.event_commissions c
      CROSS JOIN LATERAL (SELECT c.employee_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.event_sales_shares sh
         WHERE sh.event_id = p_event_id AND sh.employee_id = c.employee_id) AS present) own
     WHERE c.event_id = p_event_id AND c.status <> 'cancelled' AND c.entry_kind = 'accrual'
       AND c.owner_profit_review_id IS NULL
       AND (c.automatic_source IS NULL OR NOT (c.automatic_source = ANY (private.commission_auto_sources())))
  )
  SELECT * FROM lines;
$function$;

CREATE OR REPLACE FUNCTION private.event_settlement_compute(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  e public.events%ROWTYPE;
  settings public.compensation_settings%ROWTYPE;
  v_raw jsonb; v_lines jsonb;
  v_revenue numeric := 0; v_sub numeric := 0; v_direct numeric := 0; v_team numeric := 0; v_ext_lines numeric := 0;
  v_partner_base numeric := 0; v_external jsonb := '[]'; v_ext_auto numeric := 0; v_profit numeric := 0;
  v_internal jsonb := '[]'; v_internal_total numeric := 0; v_internal_cost numeric := 0;
  v_issues jsonb := '[]'; v_warnings jsonb := '[]';
  v_unconfirmed integer := 0; v_forecast_lines integer := 0; v_share_sum numeric; v_share_count integer;
  v_finished boolean; v_cancelled boolean; v_key_input jsonb; v_revision integer; v_clawback boolean;
  v_refresh_rates boolean;
  v_profit_before numeric := 0; v_rk numeric := 0; v_cand numeric; v_try numeric; v_gap numeric; v_best_gap numeric;
  v_missing_rates integer := 0; v_missing_fuel integer := 0;
BEGIN
  SELECT * INTO e FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO settings FROM public.compensation_settings WHERE id = 1;
  SELECT s.revision, s.refresh_rates INTO v_revision, v_refresh_rates FROM public.event_settlements s WHERE s.event_id = p_event_id;
  v_revision := coalesce(v_revision, 0);
  -- Administrator otworzył podsumowanie z przeliczeniem stawek: nie zachowujemy stawek z poprzedniego zatwierdzenia.
  v_refresh_rates := coalesce(v_refresh_rates, false);
  v_cancelled := e.status::text = 'cancelled';
  -- Anulowanie po zatwierdzeniu: ponowne zatwierdzenie zeruje prowizje (dopłaty / potrącenia).
  v_clawback := v_cancelled AND v_revision > 0;
  v_finished := e.status::text IN ('completed', 'invoiced', 'settled')
    OR coalesce(e.event_end_date, e.event_date) < now();

  -- 1. Pozycje: automatyczne + korekty + ręczne. Korekta kwoty / potwierdzenie obowiązuje, dopóki kwota źródła
  --    się nie zmieni (source_net); po zmianie źródła pozycja wymaga ponownego potwierdzenia.
  WITH auto AS (SELECT * FROM private.event_settlement_auto_lines(p_event_id)),
  ov AS (SELECT * FROM public.event_settlement_lines l WHERE l.event_id = p_event_id AND l.source_type <> 'manual'),
  joined AS (
    SELECT a.*, ov.id AS ov_id, ov.category AS ov_category, ov.net_amount AS ov_net, ov.source_net AS ov_source_net,
           ov.included AS ov_included, ov.confirmed AS ov_confirmed, ov.note AS ov_note, ov.updated_at AS ov_updated_at,
           ov.updated_by AS ov_updated_by,
           (ov.id IS NOT NULL AND (ov.net_amount IS NOT NULL OR ov.confirmed)) AS ov_has_value,
           (ov.source_net IS NOT DISTINCT FROM a.suggested_net) AS ov_valid
      FROM auto a LEFT JOIN ov ON ov.source_type = a.source_type AND ov.source_id = a.source_id
  ),
  merged AS (
    SELECT jsonb_build_object(
             'key', j.source_type || ':' || j.source_id, 'line_id', j.ov_id, 'source_type', j.source_type,
             'source_id', j.source_id, 'kind', j.kind,
             'category', CASE WHEN j.source_type IN ('event_cost', 'subcontractor_task') AND j.ov_category IN ('subcontractor', 'direct_cost')
                              THEN j.ov_category ELSE j.category END,
             'name', j.name, 'detail', nullif(j.detail, ''), 'date', j.line_date, 'suggested_net', j.suggested_net,
             'net_amount', coalesce(CASE WHEN j.source_type IN ('event_cost', 'subcontractor_task', 'team', 'cash', 'forecast',
                                                                 'vehicle', 'vehicle_toll', 'vehicle_rental')
                                              AND j.ov_net IS NOT NULL AND j.ov_valid
                                         THEN j.ov_net ELSE j.suggested_net END, 0),
             'gross_amount', j.gross_amount, 'auto_included', j.auto_included,
             'included', coalesce(j.ov_included, j.auto_included),
             'needs_confirmation', (j.needs_confirmation AND NOT (coalesce(j.ov_confirmed, false) AND j.ov_valid))
                                   OR (j.ov_has_value AND NOT j.ov_valid),
             'confirmed', CASE WHEN j.needs_confirmation THEN coalesce(j.ov_confirmed, false) AND j.ov_valid ELSE true END,
             'source_changed', j.ov_has_value AND NOT j.ov_valid,
             'previous_source_net', CASE WHEN j.ov_has_value AND NOT j.ov_valid THEN j.ov_source_net END,
             'auto', true, 'auto_note', j.auto_note, 'note', j.ov_note, 'updated_at', j.ov_updated_at,
             'updated_by', j.ov_updated_by,
             'editable', CASE j.source_type
                WHEN 'event_cost' THEN '["included","category","net","confirm","note"]'::jsonb
                WHEN 'subcontractor_task' THEN '["included","category","net","note"]'::jsonb
                WHEN 'team' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'vehicle' THEN '["included","net","note"]'::jsonb
                WHEN 'vehicle_toll' THEN '["included","net","note"]'::jsonb
                WHEN 'vehicle_rental' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'cash' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'forecast' THEN '["included","net","note"]'::jsonb
                ELSE '["included","note"]'::jsonb END,
             'sort_order', j.sort_order, 'group_id', j.group_id, 'ref_partner', j.ref_partner, 'ref_contact', j.ref_contact,
             'ref_employee', j.ref_employee, 'precedes', j.precedes) AS l
      FROM joined j
    UNION ALL
    SELECT jsonb_build_object(
             'key', 'manual:' || l.id, 'line_id', l.id, 'source_type', 'manual', 'source_id', NULL, 'kind', l.kind,
             'category', l.category, 'name', l.name, 'detail', NULL, 'date', l.created_at::date, 'suggested_net', l.net_amount,
             'net_amount', coalesce(l.net_amount, 0), 'gross_amount', NULL, 'auto_included', true,
             'included', coalesce(l.included, true), 'needs_confirmation', false, 'confirmed', true, 'source_changed', false,
             'previous_source_net', NULL, 'auto', false, 'auto_note', NULL, 'note', l.note, 'updated_at', l.updated_at,
             'updated_by', l.updated_by, 'editable', '["included","category","net","name","note","delete"]'::jsonb,
             'sort_order', CASE WHEN l.kind = 'revenue' THEN 15 ELSE 95 END)
      FROM public.event_settlement_lines l
     WHERE l.event_id = p_event_id AND l.source_type = 'manual'
  )
  SELECT coalesce(jsonb_agg(m.l ORDER BY (m.l->>'sort_order')::int, m.l->>'date' NULLS LAST, m.l->>'name'), '[]'::jsonb)
    INTO v_raw FROM merged m;

  -- 1a. Koszt wypłaty gotówką (CIT + podatek od dywidendy) liczony od kwoty zlecenia po korekcie (przed pokryciem
  --     kosztami podwykonawcy już wpisanymi): gotówka bez faktury jest wypłacana z zysku po opodatkowaniu.
  --     Zlecenie wyłączone z podsumowania — bez kosztu gotówki; rodzaj kosztu jak w zleceniu.
  SELECT coalesce(jsonb_agg(
           CASE WHEN el.l->>'source_type' = 'cash_cost'
                THEN el.l || jsonb_build_object(
                       'net_amount', CASE WHEN p.l IS NULL THEN 0
                                          ELSE greatest(0, public.calculate_non_deductible_cash_economic_cost(
                                                 round((p.l->>'net_amount')::numeric, 2), settings.cit_rate, settings.dividend_rate)
                                               - round((p.l->>'net_amount')::numeric, 2)) END,
                       'included', (el.l->>'included')::boolean AND coalesce((p.l->>'included')::boolean, false),
                       'category', coalesce(p.l->>'category', el.l->>'category'),
                       'detail', CASE WHEN p.l IS NOT NULL AND (p.l->>'net_amount')::numeric IS DISTINCT FROM (p.l->>'suggested_net')::numeric
                                      THEN 'wypłata po korekcie ' || private.pl_money((p.l->>'net_amount')::numeric) || ' zł'
                                      ELSE el.l->>'detail' END)
                ELSE el.l END ORDER BY el.ord), '[]'::jsonb)
    INTO v_raw
    FROM jsonb_array_elements(v_raw) WITH ORDINALITY AS el(l, ord)
    LEFT JOIN LATERAL (SELECT x.l FROM jsonb_array_elements(v_raw) AS x(l)
                        WHERE el.l->>'source_type' = 'cash_cost' AND x.l->>'source_type' = 'subcontractor_task'
                          AND x.l->>'source_id' = el.l->>'source_id'
                        LIMIT 1) p ON true;

  -- 2. Zlecenia podwykonawcy: liczy się tylko część niepokryta kosztami tego podwykonawcy już wpisanymi (np. jego
  --    fakturą). Pokrycie liczymy raz na podwykonawcę: Σ zleceń − Σ jego kosztów, rozdzielone po kolei na zlecenia
  --    (faktura za jedno zlecenie nie zeruje pozostałych).
  WITH el AS (
    SELECT t.l, t.ord FROM jsonb_array_elements(v_raw) WITH ORDINALITY AS t(l, ord)
  ),
  cov AS (
    SELECT el.l->>'group_id' AS g, sum((el.l->>'net_amount')::numeric) AS covered
      FROM el
     WHERE el.l->>'source_type' = 'event_cost' AND (el.l->>'included')::boolean AND el.l->>'group_id' IS NOT NULL
     GROUP BY 1
  ),
  tasks AS (
    SELECT el.ord, cov.covered,
           greatest(0, cov.covered - coalesce(sum((el.l->>'net_amount')::numeric) OVER (
             PARTITION BY el.l->>'group_id' ORDER BY el.ord ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) AS available
      FROM el JOIN cov ON cov.g = el.l->>'group_id'
     WHERE el.l->>'source_type' = 'subcontractor_task' AND (el.l->>'included')::boolean AND cov.covered > 0
  )
  SELECT coalesce(jsonb_agg(
           CASE WHEN tk.ord IS NOT NULL AND tk.available > 0
                THEN el.l || jsonb_build_object(
                       'net_amount', greatest(0, round((el.l->>'net_amount')::numeric - least((el.l->>'net_amount')::numeric, tk.available), 2)),
                       'auto_note', format('Kwota uzgodniona %s zł − pokryte kosztami tego podwykonawcy już wpisanymi %s zł (razem jego koszty: %s zł).',
                                           private.pl_money((el.l->>'net_amount')::numeric),
                                           private.pl_money(least((el.l->>'net_amount')::numeric, tk.available)),
                                           private.pl_money(tk.covered)))
                ELSE el.l END ORDER BY el.ord), '[]'::jsonb)
    INTO v_raw
    FROM el LEFT JOIN tasks tk ON tk.ord = el.ord;

  SELECT coalesce(sum((l->>'net_amount')::numeric) FILTER (WHERE (l->>'included')::boolean AND l->>'kind' = 'revenue'), 0),
         coalesce(sum((l->>'net_amount')::numeric) FILTER (WHERE (l->>'included')::boolean AND l->>'kind' = 'cost' AND l->>'category' = 'subcontractor'), 0),
         coalesce(sum((l->>'net_amount')::numeric) FILTER (WHERE (l->>'included')::boolean AND l->>'kind' = 'cost' AND l->>'category' = 'direct_cost'), 0),
         coalesce(sum((l->>'net_amount')::numeric) FILTER (WHERE (l->>'included')::boolean AND l->>'kind' = 'cost' AND l->>'category' = 'team'), 0),
         count(*) FILTER (WHERE (l->>'included')::boolean AND (l->>'needs_confirmation')::boolean),
         count(*) FILTER (WHERE (l->>'included')::boolean AND l->>'source_type' IN ('offer', 'forecast'))
    INTO v_revenue, v_sub, v_direct, v_team, v_unconfirmed, v_forecast_lines
    FROM jsonb_array_elements(v_raw) l;

  -- Podstawę prowizji sprzedawców zewnętrznych (zysk netto po koszcie ich prowizji) liczymy po pozycjach
  -- prowizji ręcznych i narzutów (krok 4).

  -- 3. Sprzedawcy zewnętrzni: portal (prowizja), polecenie, kontakt rozliczeniowy, pośrednik (Ustalenia), dodany ręcznie.
  IF NOT v_cancelled THEN
    WITH src AS (
      SELECT o.sales_partner_id AS pid, 'seller_portal'::text AS src, 1 AS prio, o.partner_commission_rate AS offer_rate,
             NULL::uuid AS org_id, o.commercial_model
        FROM public.offers o
       WHERE o.event_id = p_event_id AND o.status::text = 'accepted' AND o.sales_channel = 'seller_portal' AND o.sales_partner_id IS NOT NULL
      UNION ALL
      SELECT e.referring_sales_partner_id, 'event_referral', 2, NULL, NULL, NULL WHERE e.referring_sales_partner_id IS NOT NULL
      UNION ALL
      SELECT p.id, 'billing_contact', 3, NULL, b.organization_id, NULL
        FROM public.event_billing_contacts b
        JOIN public.sales_partner_profiles p ON p.contact_id = b.contact_id
       WHERE b.event_id = p_event_id AND coalesce(e.billing_arrangement, 'direct') <> 'direct'
         AND b.organization_id = e.billing_organization_id
         -- Osoba pracowała w tej organizacji w dniu wydarzenia (odejście po wydarzeniu nie odbiera prowizji).
         AND EXISTS (SELECT 1 FROM public.contact_organizations r
                      WHERE r.contact_id = b.contact_id AND r.organization_id = b.organization_id
                        AND (r.is_current OR r.ended_at::date >= e.event_date::date))
      UNION ALL
      SELECT p.id, 'partner_arrangement', 4, NULL, a.organization_id, NULL
        FROM public.event_partner_arrangements a
        JOIN public.sales_partner_profiles p ON p.contact_id = a.contact_id
       WHERE a.event_id = p_event_id AND a.enabled AND a.contact_id IS NOT NULL
         -- Tylko osoba, która pracowała w tej organizacji w dniu wydarzenia (jak przy kontakcie rozliczeniowym).
         AND (a.organization_id IS NULL OR EXISTS (SELECT 1 FROM public.contact_organizations r
                WHERE r.contact_id = a.contact_id AND r.organization_id = a.organization_id
                  AND (r.is_current OR r.ended_at::date >= e.event_date::date)))
      UNION ALL
      SELECT c.sales_partner_id, 'manual_partner', 5, NULL, c.organization_id, NULL
        FROM public.event_commissions c
       WHERE c.event_id = p_event_id AND c.automatic_source = 'manual_partner' AND c.entry_kind = 'accrual'
         AND c.sales_partner_id IS NOT NULL AND (c.status <> 'cancelled' OR c.auto_cancelled)
    ),
    picked AS (
      SELECT DISTINCT ON (s.pid) s.* FROM src s ORDER BY s.pid, s.prio
    ),
    rows AS (
      SELECT pk.pid, pk.src, pk.prio, pk.offer_rate, pk.commercial_model, p.contact_id, p.employee_id, p.partner_type,
             p.status AS profile_status,
             coalesce(pk.org_id, p.organization_id, e.billing_organization_id) AS org_id,
             coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''),
                      nullif(btrim(concat_ws(' ', emp.name, emp.surname)), '')) AS person,
             t.is_active, t.commission_enabled, t.default_payment_method, t.dividend_tax_rate, t.default_commission_rate,
             cur.id AS cur_id, cur.status AS cur_status, cur.auto_cancelled AS cur_auto_cancelled, cur.cancel_reason AS cur_cancel_reason,
             -- Prowizja już zatwierdzona: przy ponownym rozliczeniu zostaje jej stawka i sposób wypłaty
             -- (późniejsza zmiana warunków w kartotece nie działa wstecz).
             (cur.id IS NOT NULL AND cur.settlement_revision IS NOT NULL AND cur.status IN ('approved', 'paid')) AS retained,
             coalesce(lc.rate, cur.rate) AS cur_rate, cur.payment_method AS cur_payment, cur.dividend_tax_rate AS cur_dividend,
             ov.rate AS ov_rate, ov.reason AS ov_reason
        FROM picked pk
        JOIN public.sales_partner_profiles p ON p.id = pk.pid
        LEFT JOIN public.contacts c ON c.id = p.contact_id
        LEFT JOIN public.employees emp ON emp.id = p.employee_id
        LEFT JOIN public.sales_partner_brand_terms t ON t.sales_partner_id = p.id AND t.my_company_id = e.my_company_id
        -- Stawka ustalona dla tego wydarzenia (z powodem) ma pierwszeństwo przed kartą sprzedawcy.
        LEFT JOIN public.event_external_seller_rates ov ON ov.event_id = p_event_id AND ov.sales_partner_id = pk.pid
        LEFT JOIN public.event_commissions cur
          ON cur.id = private.commission_uuid('mavinci:event-commission:' || p_event_id::text || ':' || pk.pid::text)
        -- Stawka z ostatniego zatwierdzenia (dopłata / potrącenie zapisują stawkę swojej wersji).
        LEFT JOIN LATERAL (
          SELECT x.rate FROM public.event_commissions x
           WHERE (x.id = cur.id OR x.corrects_commission_id = cur.id) AND x.status <> 'cancelled'
           ORDER BY x.settlement_revision DESC NULLS LAST, x.created_at DESC LIMIT 1) lc ON true
    ),
    judged AS (
      SELECT r.*,
             CASE WHEN r.ov_rate IS NOT NULL THEN r.ov_rate
                  WHEN r.retained AND NOT v_refresh_rates THEN r.cur_rate
                  WHEN r.src = 'seller_portal' AND r.commercial_model = 'commission' THEN coalesce(r.offer_rate, r.default_commission_rate)
                  ELSE r.default_commission_rate END AS rate,
             CASE WHEN r.ov_rate IS NOT NULL THEN 'Stawka ustalona dla tego eventu: ' || r.ov_reason
                  WHEN r.retained AND NOT v_refresh_rates THEN 'Stawka z zatwierdzonego rozliczenia'
                  WHEN r.src = 'seller_portal' AND r.commercial_model = 'commission' AND r.offer_rate IS NOT NULL
                    THEN 'Stawka uzgodniona w ofercie sprzedawcy'
                  ELSE 'Stawka z kartoteki sprzedawców (marka eventu)' END AS rate_reason,
             CASE WHEN r.retained THEN r.cur_payment ELSE coalesce(r.default_payment_method, 'cash_dividend') END AS payment_method,
             CASE WHEN r.retained THEN r.cur_dividend ELSE coalesce(r.dividend_tax_rate, 19) END AS dividend,
             CASE WHEN r.cur_id IS NOT NULL AND r.cur_status = 'cancelled' AND NOT r.cur_auto_cancelled
                    THEN 'Prowizja anulowana ręcznie' || coalesce(': ' || r.cur_cancel_reason, ' w ewidencji prowizji') || '.'
                  WHEN EXISTS (SELECT 1 FROM public.event_commissions mc
                                WHERE mc.event_id = p_event_id AND mc.status <> 'cancelled' AND mc.entry_kind = 'accrual'
                                  AND (mc.automatic_source IS NULL OR NOT (mc.automatic_source = ANY (private.commission_auto_sources())))
                                  AND (mc.sales_partner_id = r.pid OR (r.contact_id IS NOT NULL AND mc.contact_id = r.contact_id))
                                  AND private.commission_manual_precedes(mc))
                    THEN 'Ma zatwierdzony ręczny wpis prowizji w tym evencie — liczymy wpis ręczny.'
                  WHEN r.src = 'seller_portal' AND r.commercial_model = 'markup' THEN 'Rozliczany narzutem w swojej ofercie — bez dodatkowej prowizji.'
                  WHEN r.partner_type = 'internal_employee' THEN 'Pracownik — jego prowizję liczy udział sprzedawcy eventu.'
                  WHEN r.retained THEN NULL
                  WHEN r.profile_status <> 'active' THEN 'Profil sprzedawcy jest nieaktywny.'
                  WHEN e.my_company_id IS NULL THEN 'Event nie ma marki — brak warunków prowizji.'
                  WHEN NOT coalesce(r.is_active AND r.commission_enabled, false) THEN 'Brak aktywnej prowizji dla marki eventu w kartotece sprzedawców.'
                  WHEN r.person IS NULL THEN 'Uzupełnij dane osoby w kartotece sprzedawców.'
             END AS skip_reason
        FROM rows r
    ),
    calc AS (
      SELECT j.*,
             coalesce(j.skip_reason, CASE WHEN coalesce(j.rate, 0) <= 0 THEN 'Stawka prowizji wynosi 0%.' END) AS reason
        FROM judged j
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'partner_id', c.pid, 'contact_id', c.contact_id, 'employee_id', c.employee_id, 'organization_id', c.org_id,
             'name', coalesce(c.person, 'Sprzedawca'), 'source', c.src, 'eligible', c.reason IS NULL,
             'skip_reason', c.reason, 'rate', c.rate, 'rate_reason', c.rate_reason, 'retained', c.retained,
             -- Kwoty uzupełnia krok 4a (podstawa od zysku po koszcie prowizji).
             'base', 0, 'amount', 0, 'company_cost', 0,
             'card_rate', c.default_commission_rate, 'rate_override', c.ov_rate IS NOT NULL,
             'previous_rate', CASE WHEN c.retained AND v_refresh_rates AND c.cur_rate IS DISTINCT FROM c.rate THEN c.cur_rate END,
             'payment_method', c.payment_method,
             'dividend_tax_rate', c.dividend,
             'commission_id', private.commission_uuid('mavinci:event-commission:' || p_event_id::text || ':' || c.pid::text))
             ORDER BY c.prio, c.person), '[]'::jsonb)
      INTO v_external
      FROM calc c;
  END IF;

  -- 4. Ręczny wpis prowizji osoby, którą liczy podsumowanie, a który nie ma pierwszeństwa (czeka na zatwierdzenie
  --    przez finanse): nie odejmujemy go podwójnie.
  SELECT coalesce(jsonb_agg(
           CASE WHEN l->>'source_type' = 'commission' AND NOT coalesce((l->>'precedes')::boolean, false)
                     AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_external) x
                                  WHERE (x->>'eligible')::boolean
                                    AND (x->>'partner_id' = l->>'ref_partner' OR (l->>'ref_contact' IS NOT NULL AND x->>'contact_id' = l->>'ref_contact')))
                THEN l || jsonb_build_object('included', false,
                       'auto_note', 'Ręczny wpis czeka na zatwierdzenie przez finanse — do tego czasu liczy się prowizja z podsumowania.')
                ELSE l END ORDER BY ord), '[]'::jsonb)
    INTO v_raw
    FROM jsonb_array_elements(v_raw) WITH ORDINALITY AS t(l, ord);

  SELECT coalesce(sum((l->>'net_amount')::numeric) FILTER (WHERE (l->>'included')::boolean AND l->>'kind' = 'cost' AND l->>'category' = 'external_commission'), 0)
    INTO v_ext_lines FROM jsonb_array_elements(v_raw) l;

  -- 4a. Prowizja sprzedawcy zewnętrznego jest kosztem firmy, więc liczymy ją od zysku netto po jej własnym koszcie
  --     (wypłata gotówką z zysku: kwota / (1 − podatek)). Podstawa B = P − Σ koszt_i, koszt_i = B × stawka_i × k_i,
  --     czyli B = P / (1 + Σ stawka_i × k_i); P = zysk przed prowizjami sprzedawców zewnętrznych.
  v_profit_before := round(v_revenue - v_sub - v_direct - v_team - v_ext_lines, 2);
  SELECT coalesce(sum((x->>'rate')::numeric / 100
           * CASE WHEN x->>'payment_method' = 'cash_dividend'
                  THEN 1 / (1 - least(99.99, greatest(0, coalesce((x->>'dividend_tax_rate')::numeric, 19))) / 100)
                  ELSE 1 END), 0)
    INTO v_rk FROM jsonb_array_elements(v_external) x WHERE (x->>'eligible')::boolean;
  IF v_profit_before <= 0 THEN
    v_partner_base := 0;
  ELSIF v_rk <= 0 THEN
    v_partner_base := v_profit_before;
  ELSE
    -- Grosze: z sąsiednich kwot wybieramy tę, przy której zysk − koszt prowizji = podstawa co do grosza.
    v_cand := round(v_profit_before / (1 + v_rk), 2);
    v_partner_base := v_cand; v_best_gap := NULL;
    FOREACH v_try IN ARRAY ARRAY[v_cand, v_cand - 0.01, v_cand + 0.01, v_cand - 0.02, v_cand + 0.02] LOOP
      CONTINUE WHEN v_try < 0;
      SELECT abs(v_profit_before - v_try - coalesce(sum(private.external_commission_cost(
               round(v_try * (x->>'rate')::numeric / 100, 2), x->>'payment_method', (x->>'dividend_tax_rate')::numeric)), 0))
        INTO v_gap FROM jsonb_array_elements(v_external) x WHERE (x->>'eligible')::boolean;
      IF v_best_gap IS NULL OR v_gap < v_best_gap THEN v_best_gap := v_gap; v_partner_base := v_try; END IF;
      EXIT WHEN v_gap = 0;
    END LOOP;
  END IF;

  SELECT coalesce(jsonb_agg(x || jsonb_build_object(
           'base', v_partner_base,
           'amount', CASE WHEN (x->>'eligible')::boolean THEN round(v_partner_base * (x->>'rate')::numeric / 100, 2) ELSE 0 END,
           'company_cost', CASE WHEN (x->>'eligible')::boolean
                                THEN private.external_commission_cost(round(v_partner_base * (x->>'rate')::numeric / 100, 2),
                                       x->>'payment_method', (x->>'dividend_tax_rate')::numeric)
                                ELSE 0 END)
           ORDER BY ord), '[]'::jsonb)
    INTO v_external FROM jsonb_array_elements(v_external) WITH ORDINALITY AS t(x, ord);

  SELECT coalesce(sum((x->>'company_cost')::numeric) FILTER (WHERE (x->>'eligible')::boolean), 0)
    INTO v_ext_auto FROM jsonb_array_elements(v_external) x;

  v_profit := round(v_profit_before - v_ext_auto, 2);

  -- 5. Pracownicy: udział sprzedawcy × stawka (5% / 10% przy kliencie własnym) × zysk netto.
  SELECT count(*), coalesce(sum(sh.share_percent), 0) INTO v_share_count, v_share_sum
    FROM public.event_sales_shares sh WHERE sh.event_id = p_event_id;

  IF NOT v_cancelled THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'employee_id', z.employee_id, 'name', z.person, 'share_percent', z.share_percent, 'source', z.source,
             'client_owned', z.client_owned, 'client_label', z.client_label, 'client_checked_at', z.client_checked_at,
             'client_check_basis', z.client_check_basis,
             'enabled', z.enabled, 'rate', z.rate, 'retained', z.retained,
             'previous_rate', CASE WHEN z.retained AND v_refresh_rates AND z.retained_rate IS DISTINCT FROM z.rate THEN z.retained_rate END,
             'blocked_reason', z.blocked_reason,
             'rate_reason', CASE WHEN z.retained AND z.keep_rate THEN 'Stawka z zatwierdzonego rozliczenia'
                                 WHEN z.client_owned THEN 'Klient własny' || coalesce(' (' || z.client_label || ')', '')
                                   || CASE WHEN z.client_check_basis = 'offer_acceptance' THEN ' — opiekun w dniu akceptacji oferty'
                                           WHEN z.client_check_basis = 'manual' THEN ' — potwierdzone przez administratora'
                                           ELSE ' — opiekun w dniu przypisania sprzedawcy' END
                                 ELSE 'Stawka podstawowa' END,
             'base', z.base, 'amount', CASE WHEN z.enabled AND z.blocked_reason IS NULL THEN z.amount ELSE 0 END,
             'payment_method', z.payment_method, 'dividend_tax_rate', z.dividend_rate,
             'employer_social_rate', z.employer_rate,
             'company_cost', CASE WHEN NOT z.enabled OR z.blocked_reason IS NOT NULL THEN 0
                                  WHEN z.payment_method = 'payroll' THEN round(z.amount * (1 + coalesce(z.employer_rate, 0) / 100), 2)
                                  WHEN z.payment_method = 'cash_dividend' THEN round(z.amount / (1 - least(99.99, z.dividend_rate) / 100), 2)
                                  ELSE z.amount END,
             'commission_id', z.commission_id)
             ORDER BY z.share_percent DESC, z.person), '[]'::jsonb)
      INTO v_internal
      FROM (
        SELECT y.*,
               round(greatest(0, v_profit) * y.share_percent / 100, 2) AS base,
               round(round(greatest(0, v_profit) * y.share_percent / 100, 2) * y.rate / 100, 2) AS amount
          FROM (
            SELECT sh.*, n.person, n.commission_id, x.retained, x.keep_rate, x.blocked_reason, x.cur_rate AS retained_rate,
                   n.enabled_now OR x.retained AS enabled,
                   CASE WHEN x.retained AND x.keep_rate THEN x.cur_rate ELSE n.rate_now END AS rate,
                   CASE WHEN x.retained THEN x.cur_payment ELSE n.payment_now END AS payment_method,
                   CASE WHEN x.retained THEN coalesce(x.cur_employer, settings.employer_social_rate) ELSE settings.employer_social_rate END AS employer_rate,
                   coalesce(settings.dividend_rate, 19) AS dividend_rate
              FROM public.event_sales_shares sh
              JOIN public.employees emp ON emp.id = sh.employee_id
              LEFT JOIN public.employee_sales_commission_terms t ON t.employee_id = sh.employee_id
              CROSS JOIN LATERAL (
                SELECT coalesce(nullif(btrim(concat_ws(' ', emp.name, emp.surname)), ''), 'Pracownik') AS person,
                       private.commission_uuid('mavinci:sales-share:' || p_event_id::text || ':' || sh.employee_id::text) AS commission_id,
                       coalesce(t.enabled, false) AS enabled_now,
                       CASE WHEN sh.client_owned THEN coalesce(t.own_client_rate, settings.sales_commission_own_client_rate, 10)
                            ELSE coalesce(t.standard_rate, settings.sales_commission_standard_rate, 5) END AS rate_now,
                       coalesce(t.payment_method, 'payroll') AS payment_now
              ) n
              LEFT JOIN public.event_commissions cur ON cur.id = n.commission_id
              LEFT JOIN LATERAL (
                SELECT x.rate, x.client_owned FROM public.event_commissions x
                 WHERE (x.id = cur.id OR x.corrects_commission_id = cur.id) AND x.status <> 'cancelled'
                 ORDER BY x.settlement_revision DESC NULLS LAST, x.created_at DESC LIMIT 1) lc ON true
              CROSS JOIN LATERAL (
                SELECT (cur.id IS NOT NULL AND cur.settlement_revision IS NOT NULL AND cur.status IN ('approved', 'paid')) AS retained,
                       -- Stawkę z zatwierdzenia zachowujemy, chyba że administrator zmienił „klient własny” albo otworzył
                       -- podsumowanie z przeliczeniem stawek.
                       (coalesce(lc.client_owned, cur.client_owned) IS NOT DISTINCT FROM sh.client_owned AND NOT v_refresh_rates) AS keep_rate,
                       coalesce(lc.rate, cur.rate) AS cur_rate, cur.payment_method AS cur_payment, cur.employer_social_rate AS cur_employer,
                       CASE WHEN cur.id IS NOT NULL AND cur.status = 'cancelled' AND NOT cur.auto_cancelled
                              THEN 'Prowizja anulowana ręcznie' || coalesce(': ' || cur.cancel_reason, ' w ewidencji prowizji') || '.'
                            WHEN EXISTS (SELECT 1 FROM public.event_commissions mc
                                          WHERE mc.event_id = p_event_id AND mc.employee_id = sh.employee_id AND mc.status <> 'cancelled'
                                            AND mc.entry_kind = 'accrual'
                                            AND (mc.automatic_source IS NULL OR NOT (mc.automatic_source = ANY (private.commission_auto_sources())))
                                            AND private.commission_manual_precedes(mc))
                              THEN 'Ma zatwierdzony ręczny wpis prowizji w tym evencie — liczymy wpis ręczny.' END AS blocked_reason
              ) x
             WHERE sh.event_id = p_event_id
          ) y
      ) z;
  END IF;

  SELECT coalesce(sum((x->>'amount')::numeric), 0), coalesce(sum((x->>'company_cost')::numeric), 0)
    INTO v_internal_total, v_internal_cost FROM jsonb_array_elements(v_internal) x;

  -- Pozycje do wyświetlenia: bez pól technicznych, z nazwiskiem ostatniej osoby, która zmieniła pozycję.
  SELECT coalesce(jsonb_agg(
           (l - 'sort_order' - 'group_id' - 'ref_partner' - 'ref_contact' - 'ref_employee' - 'precedes' - 'updated_by')
           || jsonb_build_object('updated_by_name', nullif(btrim(concat_ws(' ', u.name, u.surname)), ''),
                                 'needs_confirmation', (l->>'needs_confirmation')::boolean AND (l->>'included')::boolean)
           ORDER BY ord), '[]'::jsonb)
    INTO v_lines
    FROM jsonb_array_elements(v_raw) WITH ORDINALITY AS t(l, ord)
    LEFT JOIN public.employees u ON u.id::text = l->>'updated_by';

  -- 6. Braki blokujące wysłanie i zatwierdzenie.
  IF v_cancelled AND NOT v_clawback THEN v_issues := v_issues || jsonb_build_array('Event jest anulowany — nie ma czego rozliczać.'); END IF;
  IF NOT v_clawback THEN
    IF NOT v_finished THEN v_issues := v_issues || jsonb_build_array('Podsumowanie wyślesz po zakończeniu eventu.'); END IF;
    IF v_revenue <= 0 THEN v_issues := v_issues || jsonb_build_array('Brak przychodu netto — potrzebna jest faktura sprzedaży, potwierdzony przychód gotówkowy albo pozycja ręczna.'); END IF;
    IF v_forecast_lines > 0 THEN
      v_issues := v_issues || jsonb_build_array('Przychód pochodzi z prognozy (oferta lub kalkulacja). Do rozliczenia potrzebna jest faktura sprzedaży, potwierdzony przychód gotówkowy albo pozycja ręczna.');
    END IF;
    IF v_unconfirmed > 0 THEN
      v_issues := v_issues || jsonb_build_array(format('Potwierdź kwotę netto w pozycjach: %s.', v_unconfirmed));
    END IF;
    IF v_share_count > 0 AND round(v_share_sum, 2) <> 100 THEN
      v_issues := v_issues || jsonb_build_array('Udziały sprzedawców muszą dawać razem 100%.');
    END IF;
  END IF;

  -- Ostrzeżenia (nie blokują).
  IF v_clawback THEN
    v_warnings := v_warnings || jsonb_build_array('Event anulowany po zatwierdzeniu — ponowne zatwierdzenie wyzeruje prowizje (niewypłacone anuluje, wypłacone zamieni w potrącenia).');
  END IF;
  IF v_refresh_rates THEN
    v_warnings := v_warnings || jsonb_build_array('Podsumowanie otwarto z przeliczeniem stawek — przy zatwierdzeniu stawki będą według aktualnych warunków (różnica: dopłata albo potrącenie).');
  END IF;
  IF v_share_count = 0 AND NOT v_cancelled THEN
    v_warnings := v_warnings || jsonb_build_array('Event nie ma przypisanego sprzedawcy — prowizja pracownika nie zostanie naliczona.');
  END IF;
  -- Przeliczenie stawek: kto i jak się zmieni (różnica — dopłata albo potrącenie przy zatwierdzeniu).
  SELECT v_warnings || coalesce(jsonb_agg(format('%s: stawka %s%% → %s%% (przeliczenie stawek).', x->>'name',
           private.pl_number((x->>'previous_rate')::numeric), private.pl_number((x->>'rate')::numeric))), '[]'::jsonb)
    INTO v_warnings
    FROM (SELECT * FROM jsonb_array_elements(v_internal) UNION ALL SELECT * FROM jsonb_array_elements(v_external)) AS t(x)
   WHERE x->>'previous_rate' IS NOT NULL;
  SELECT v_warnings || coalesce(jsonb_agg(format('%s nie ma włączonej prowizji od sprzedaży.', x->>'name')), '[]'::jsonb)
    INTO v_warnings FROM jsonb_array_elements(v_internal) x WHERE NOT (x->>'enabled')::boolean;
  SELECT v_warnings || coalesce(jsonb_agg(format('%s: %s', x->>'name', x->>'blocked_reason')), '[]'::jsonb)
    INTO v_warnings FROM jsonb_array_elements(v_internal) x WHERE x->>'blocked_reason' IS NOT NULL;
  SELECT v_warnings || coalesce(jsonb_agg(format('%s: %s', x->>'name', x->>'skip_reason')), '[]'::jsonb)
    INTO v_warnings FROM jsonb_array_elements(v_external) x WHERE NOT (x->>'eligible')::boolean;
  IF v_profit < 0 THEN
    v_warnings := v_warnings || jsonb_build_array('Event jest na minusie — prowizja od zysku wynosi 0 zł.');
  END IF;
  -- Koszty liczone jako 0 zł (albo zaniżone) z braku danych zawyżają zysk i prowizje — dopóki ktoś nie wpisze kwoty.
  SELECT count(*) FILTER (WHERE l->>'source_type' = 'team'
                            AND (l->>'auto_note' LIKE 'Brak stawki%' OR l->>'auto_note' LIKE 'Część czasu bez stawki%')),
         count(*) FILTER (WHERE l->>'source_type' = 'vehicle' AND l->>'auto_note' LIKE 'Brak danych do wyliczenia paliwa%')
    INTO v_missing_rates, v_missing_fuel
    FROM jsonb_array_elements(v_raw) l
   WHERE (l->>'included')::boolean AND (l->>'net_amount')::numeric = coalesce((l->>'suggested_net')::numeric, 0);
  IF v_missing_rates > 0 THEN
    v_warnings := v_warnings || jsonb_build_array(format('Ekipa bez stawki (osoby: %s) — koszt liczy się jako 0 zł albo jest zaniżony, co zawyża zysk i prowizje. Uzupełnij wynagrodzenie w Personelu albo wpisz koszt w pozycji.', v_missing_rates));
  END IF;
  IF v_missing_fuel > 0 THEN
    v_warnings := v_warnings || jsonb_build_array(format('Pojazdy bez kosztu paliwa (%s) — uzupełnij w logistyce trasę i koszt paliwa (albo spalanie auta) lub wpisz koszt w pozycji.', v_missing_fuel));
  END IF;
  IF (SELECT count(*) FROM public.offers o WHERE o.event_id = p_event_id AND o.status::text = 'accepted') > 1 THEN
    v_warnings := v_warnings || jsonb_build_array('Event ma kilka zaakceptowanych ofert — sprawdź, czy przychód nie jest liczony podwójnie.');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_raw) l WHERE (l->>'source_changed')::boolean) THEN
    v_warnings := v_warnings || jsonb_build_array('Kwota źródłowa części pozycji zmieniła się po korekcie — potwierdź je ponownie.');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_raw) l
              WHERE l->>'source_type' = 'commission' AND NOT coalesce((l->>'precedes')::boolean, false)) THEN
    v_warnings := v_warnings || jsonb_build_array('Ręczne wpisy prowizji czekają na zatwierdzenie przez finanse.');
  END IF;

  -- Liczby w kluczu w jednej skali (stawka z ustawień „15” i zapisana w ewidencji „15.000” to ta sama wartość).
  v_key_input := jsonb_build_object(
    'lines', (SELECT coalesce(jsonb_agg(jsonb_build_array(l->>'key', l->'included', l->>'category',
                round((l->>'net_amount')::numeric, 2), l->'confirmed', l->>'kind', round((l->>'suggested_net')::numeric, 2))
                ORDER BY l->>'key'), '[]'::jsonb) FROM jsonb_array_elements(v_lines) l),
    'external', (SELECT coalesce(jsonb_agg(jsonb_build_array(x->>'partner_id', x->'eligible', round((x->>'rate')::numeric, 3),
                x->>'payment_method', round((x->>'dividend_tax_rate')::numeric, 2))
                ORDER BY x->>'partner_id'), '[]'::jsonb) FROM jsonb_array_elements(v_external) x),
    'internal', (SELECT coalesce(jsonb_agg(jsonb_build_array(x->>'employee_id', round((x->>'share_percent')::numeric, 2), x->'client_owned',
                x->'enabled', round((x->>'rate')::numeric, 3), x->>'payment_method', x->>'blocked_reason')
                ORDER BY x->>'employee_id'), '[]'::jsonb) FROM jsonb_array_elements(v_internal) x),
    'cancelled', v_cancelled);

  RETURN jsonb_build_object(
    'event_id', p_event_id,
    'lines', v_lines,
    'totals', jsonb_build_object(
      'revenue_net', round(v_revenue, 2), 'subcontractor_net', round(v_sub, 2), 'direct_cost_net', round(v_direct, 2),
      'team_net', round(v_team, 2), 'external_commission_lines', round(v_ext_lines, 2),
      'external_commission_auto', round(v_ext_auto, 2),
      'costs_net', round(v_sub + v_direct + v_team + v_ext_lines + v_ext_auto, 2),
      'profit_before_external', v_profit_before,
      'partner_base', v_partner_base, 'profit_net', v_profit,
      'internal_commissions', round(v_internal_total, 2), 'internal_commissions_cost', round(v_internal_cost, 2),
      'profit_after_commissions', round(v_profit - v_internal_cost, 2)),
    'external', v_external,
    'internal', v_internal,
    'shares_sum', v_share_sum,
    'issues', v_issues,
    'warnings', v_warnings,
    'finished', v_finished,
    'clawback', v_clawback,
    'refresh_rates', v_refresh_rates,
    'forecast', v_forecast_lines > 0 OR v_revenue <= 0,
    'source_key', md5(v_key_input::text));
END $function$;

CREATE OR REPLACE FUNCTION public.save_event_settlement_line(p_event_id uuid, p_line jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_type text := p_line->>'source_type'; v_source uuid; v_line uuid; a record; ov public.event_settlement_lines%ROWTYPE;
  v_kind text; v_category text; v_name text; v_net numeric; v_note text; v_included boolean; v_confirmed boolean;
  v_actor uuid := public.current_invoice_employee_id();
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.lock_event_settlement(p_event_id);
  IF NOT private.event_settlement_can_edit(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie można zmieniać w wersji roboczej — zostało już wysłane albo zatwierdzone.' USING ERRCODE = '42501';
  END IF;
  v_note := nullif(btrim(p_line->>'note'), '');
  IF length(v_note) > 2000 THEN RAISE EXCEPTION 'Notatka może mieć najwyżej 2000 znaków.'; END IF;
  IF p_line ? 'net_amount' AND p_line->>'net_amount' IS NOT NULL THEN
    BEGIN v_net := (p_line->>'net_amount')::numeric; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa kwota netto.'; END;
    IF v_net::text IN ('NaN', 'Infinity', '-Infinity') OR abs(v_net) >= 1000000000 OR v_net <> round(v_net, 2) THEN
      RAISE EXCEPTION 'Podaj kwotę netto z dokładnością do grosza.';
    END IF;
    IF v_net < 0 THEN
      RAISE EXCEPTION 'Kwota netto nie może być ujemna. Korektę przychodu wystawia się fakturą korygującą.';
    END IF;
  END IF;

  IF v_type = 'manual' THEN
    v_kind := p_line->>'kind';
    v_category := CASE WHEN v_kind = 'revenue' THEN 'revenue' ELSE p_line->>'category' END;
    v_name := nullif(btrim(p_line->>'name'), '');
    v_included := coalesce((p_line->>'included')::boolean, true);
    IF v_kind NOT IN ('revenue', 'cost') OR v_kind IS NULL THEN RAISE EXCEPTION 'Wybierz przychód albo koszt.'; END IF;
    IF v_kind = 'cost' AND (v_category IS NULL OR v_category NOT IN ('subcontractor', 'direct_cost', 'team', 'external_commission')) THEN
      RAISE EXCEPTION 'Wybierz rodzaj kosztu.';
    END IF;
    IF v_name IS NULL OR length(v_name) > 300 THEN RAISE EXCEPTION 'Podaj nazwę pozycji (do 300 znaków).'; END IF;
    IF v_net IS NULL THEN RAISE EXCEPTION 'Podaj kwotę netto.'; END IF;
    IF nullif(p_line->>'line_id', '') IS NOT NULL THEN
      UPDATE public.event_settlement_lines SET kind = v_kind, category = v_category, name = v_name, net_amount = v_net,
             included = v_included, confirmed = true, note = v_note, updated_by = v_actor, updated_at = now()
       WHERE id = (p_line->>'line_id')::uuid AND event_id = p_event_id AND source_type = 'manual';
      IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono pozycji.'; END IF;
    ELSE
      INSERT INTO public.event_settlement_lines (event_id, source_type, source_id, kind, category, name, net_amount, included,
        confirmed, note, created_by, updated_by)
      VALUES (p_event_id, 'manual', NULL, v_kind, v_category, v_name, v_net, v_included, true, v_note, v_actor, v_actor);
    END IF;
  ELSE
    BEGIN v_source := (p_line->>'source_id')::uuid; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa pozycja.'; END;
    SELECT * INTO a FROM private.event_settlement_auto_lines(p_event_id) x WHERE x.source_type = v_type AND x.source_id = v_source;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ta pozycja nie należy już do eventu. Odśwież podsumowanie.'; END IF;
    SELECT * INTO ov FROM public.event_settlement_lines l
     WHERE l.event_id = p_event_id AND l.source_type = v_type AND l.source_id = v_source FOR UPDATE;

    v_included := CASE WHEN p_line ? 'included' THEN (p_line->>'included')::boolean ELSE ov.included END;
    v_category := ov.category; v_confirmed := coalesce(ov.confirmed, false);
    IF p_line ? 'category' THEN
      IF v_type NOT IN ('event_cost', 'subcontractor_task') OR p_line->>'category' NOT IN ('subcontractor', 'direct_cost') THEN
        RAISE EXCEPTION 'Rodzaj można zmienić tylko dla kosztu: wykonawca zewnętrzny albo koszt bezpośredni.';
      END IF;
      v_category := CASE WHEN p_line->>'category' = a.category THEN NULL ELSE p_line->>'category' END;
    END IF;
    IF p_line ? 'net_amount' THEN
      IF v_type NOT IN ('event_cost', 'subcontractor_task', 'team', 'cash', 'forecast', 'vehicle', 'vehicle_toll', 'vehicle_rental') THEN
        RAISE EXCEPTION 'Kwoty tej pozycji nie zmienia się w podsumowaniu (pochodzi z dokumentu). Możesz ją wyłączyć z uzasadnieniem.';
      END IF;
      v_net := CASE WHEN v_net IS NULL OR v_net = a.suggested_net THEN NULL ELSE v_net END;
      IF p_line->>'net_amount' IS NOT NULL THEN v_confirmed := true; END IF;
    ELSE
      -- Korekta kwoty z innym stanem źródła już nie obowiązuje (trzeba ją wpisać ponownie).
      v_net := CASE WHEN ov.source_net IS NOT DISTINCT FROM a.suggested_net THEN ov.net_amount END;
      IF ov.source_net IS DISTINCT FROM a.suggested_net AND NOT (p_line ? 'confirmed') THEN v_confirmed := false; END IF;
    END IF;
    IF p_line ? 'confirmed' THEN
      IF NOT a.needs_confirmation THEN v_confirmed := false;
      ELSE v_confirmed := coalesce((p_line->>'confirmed')::boolean, false); END IF;
    END IF;
    IF NOT (p_line ? 'note') THEN v_note := ov.note; END IF;
    IF v_included IS NOT NULL AND v_included = a.auto_included THEN v_included := NULL; END IF;
    -- Zaliczka rozliczona w fakturze końcowej jest już w jej pełnej wartości — liczenie jej drugi raz zawyżyłoby przychód.
    IF v_included AND v_type = 'invoice' AND NOT a.auto_included AND a.auto_note LIKE 'Rozliczona w fakturze końcowej%' THEN
      RAISE EXCEPTION 'Ta zaliczka jest rozliczona w fakturze końcowej (pełna wartość) — nie można jej liczyć drugi raz.';
    END IF;
    -- Wyłączenie pozycji wliczanej automatycznie, włączenie pozycji wyłączonej automatycznie i zmiana rodzaju kosztu
    -- zmieniają prowizje — zawsze z powodem.
    IF v_included IS NOT NULL AND v_included = false AND a.auto_included AND v_note IS NULL THEN
      RAISE EXCEPTION 'Podaj powód wyłączenia tej pozycji z podsumowania.';
    END IF;
    IF v_included AND NOT a.auto_included AND v_note IS NULL THEN
      RAISE EXCEPTION 'Podaj powód włączenia tej pozycji (system ją pominął: %).', coalesce(rtrim(a.auto_note, '.'), 'pozycja wyłączona automatycznie');
    END IF;
    -- Kwota niższa niż w źródle przy koszcie (albo wyższa przy przychodzie) podnosi zysk i prowizję — z powodem.
    -- Przy pozycji do potwierdzenia netto (kwota wpisana brutto) dopuszczamy przeliczenie do netto (VAT do 23%).
    IF v_net IS NOT NULL AND v_note IS NULL AND a.suggested_net IS NOT NULL AND (
         (a.kind = 'cost' AND v_net < CASE WHEN a.needs_confirmation THEN trunc(a.suggested_net / 1.23, 2) - 0.05 ELSE a.suggested_net END)
      OR (a.kind = 'revenue' AND v_net > a.suggested_net)) THEN
      RAISE EXCEPTION 'Podaj powód zmiany kwoty: % zł zamiast % zł z danych źródłowych (zmienia podstawę prowizji).',
        private.pl_money(v_net), private.pl_money(a.suggested_net);
    END IF;
    IF v_category IS DISTINCT FROM ov.category AND v_category IS NOT NULL AND v_note IS NULL THEN
      RAISE EXCEPTION 'Podaj powód zmiany rodzaju kosztu (zmienia podstawę prowizji).';
    END IF;
    IF NOT a.needs_confirmation THEN v_confirmed := false; END IF;

    IF v_included IS NULL AND v_category IS NULL AND v_net IS NULL AND NOT v_confirmed AND v_note IS NULL THEN
      DELETE FROM public.event_settlement_lines WHERE id = ov.id;
    ELSIF ov.id IS NOT NULL THEN
      UPDATE public.event_settlement_lines SET included = v_included, category = v_category, net_amount = v_net,
             confirmed = v_confirmed, note = v_note, kind = a.kind, source_net = a.suggested_net,
             updated_by = v_actor, updated_at = now()
       WHERE id = ov.id;
    ELSE
      INSERT INTO public.event_settlement_lines (event_id, source_type, source_id, kind, category, net_amount, source_net,
        included, confirmed, note, created_by, updated_by)
      VALUES (p_event_id, v_type, v_source, a.kind, v_category, v_net, a.suggested_net, v_included, v_confirmed, v_note,
        v_actor, v_actor);
    END IF;
  END IF;

  PERFORM private.refresh_event_commissions(p_event_id);
  RETURN public.get_event_settlement(p_event_id);
END $function$;

CREATE OR REPLACE FUNCTION private.settlement_rows_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_ids uuid[] := '{}'; v_more uuid[];
BEGIN
  IF private.commission_engine_active() THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'events' THEN
    SELECT array_agg(n.id) INTO v_ids FROM new_rows n JOIN old_rows o ON o.id = n.id
     WHERE ROW(o.status, o.referring_sales_partner_id, o.my_company_id, o.organization_id, o.contact_person_id,
               o.event_date, o.event_end_date, o.billing_arrangement, o.billing_organization_id)
           IS DISTINCT FROM
           ROW(n.status, n.referring_sales_partner_id, n.my_company_id, n.organization_id, n.contact_person_id,
               n.event_date, n.event_end_date, n.billing_arrangement, n.billing_organization_id);
  ELSIF TG_TABLE_NAME = 'event_commissions' THEN
    -- Tylko ręczne wpisy wpływają na koszty podsumowania (wpisy automatyczne zmienia sam silnik).
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(n.event_id), '{}') INTO v_ids FROM new_rows n
       WHERE n.entry_kind = 'accrual' AND NOT coalesce(n.automatic_source = ANY (private.commission_auto_sources()), false);
    END IF;
    IF TG_OP IN ('DELETE', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(o.event_id), '{}') INTO v_ids FROM old_rows o
       WHERE o.entry_kind = 'accrual' AND NOT coalesce(o.automatic_source = ANY (private.commission_auto_sources()), false);
    END IF;
  ELSIF TG_TABLE_NAME = 'offers' THEN
    SELECT array_agg(o.event_id) INTO v_ids FROM old_rows o WHERE o.status::text = 'accepted';
  ELSIF TG_TABLE_NAME = 'event_phase_assignments' THEN
    -- Etapy wyznaczają okno pracy i plan ekipy.
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(p.event_id), '{}') INTO v_ids FROM new_rows n JOIN public.event_phases p ON p.id = n.phase_id;
    END IF;
    IF TG_OP IN ('DELETE', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(p.event_id), '{}') INTO v_ids FROM old_rows o JOIN public.event_phases p ON p.id = o.phase_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'personnel_contracts' THEN
    -- Umowa na event albo do zlecenia podwykonawcy.
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(n.event_id), '{}') INTO v_ids FROM new_rows n;
      SELECT v_ids || coalesce(array_agg(t.event_id), '{}') INTO v_ids FROM public.subcontractor_tasks t
       WHERE t.id IN (SELECT n.subcontractor_task_id FROM new_rows n);
    END IF;
    IF TG_OP IN ('DELETE', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(o.event_id), '{}') INTO v_ids FROM old_rows o;
      SELECT v_ids || coalesce(array_agg(t.event_id), '{}') INTO v_ids FROM public.subcontractor_tasks t
       WHERE t.id IN (SELECT o.subcontractor_task_id FROM old_rows o);
    END IF;
  ELSIF TG_TABLE_NAME = 'personnel_contract_rates' THEN
    -- Stawka umowy na event albo do zlecenia podwykonawcy (ryczałt, plan ekipy).
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(c.event_id), '{}') || coalesce(array_agg(t.event_id), '{}') INTO v_ids
        FROM public.personnel_contracts c LEFT JOIN public.subcontractor_tasks t ON t.id = c.subcontractor_task_id
       WHERE c.id IN (SELECT n.contract_id FROM new_rows n);
    END IF;
    IF TG_OP IN ('DELETE', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(c.event_id), '{}') || coalesce(array_agg(t.event_id), '{}') INTO v_ids
        FROM public.personnel_contracts c LEFT JOIN public.subcontractor_tasks t ON t.id = c.subcontractor_task_id
       WHERE c.id IN (SELECT o.contract_id FROM old_rows o);
    END IF;
  ELSE
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(n.event_id), '{}') INTO v_ids FROM new_rows n;
    END IF;
    IF TG_OP IN ('DELETE', 'UPDATE') THEN
      SELECT v_ids || coalesce(array_agg(o.event_id), '{}') INTO v_ids FROM old_rows o;
    END IF;
    -- Wpis czasu pracy bez eventu liczy się w ekipie eventu, w którego oknie pracy wypada (osoba przypisana do eventu
    -- albo do jego etapu).
    IF TG_TABLE_NAME = 'time_entries' THEN
      IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT coalesce(array_agg(DISTINCT e.id), '{}') INTO v_more
          FROM new_rows n
          JOIN public.events e ON n.end_time IS NOT NULL AND e.event_date IS NOT NULL
               AND n.start_time < coalesce(e.event_end_date, e.event_date) + interval '3 days'
               AND n.end_time > e.event_date - interval '3 days'
         WHERE n.event_id IS NULL
           AND (EXISTS (SELECT 1 FROM public.employee_assignments a
                         WHERE a.event_id = e.id AND a.employee_id = n.employee_id AND a.status = 'accepted')
                OR EXISTS (SELECT 1 FROM public.event_phase_assignments pa JOIN public.event_phases p ON p.id = pa.phase_id
                            WHERE p.event_id = e.id AND pa.employee_id = n.employee_id AND pa.invitation_status = 'accepted'));
        v_ids := v_ids || v_more;
      END IF;
      IF TG_OP IN ('DELETE', 'UPDATE') THEN
        SELECT coalesce(array_agg(DISTINCT e.id), '{}') INTO v_more
          FROM old_rows o
          JOIN public.events e ON o.end_time IS NOT NULL AND e.event_date IS NOT NULL
               AND o.start_time < coalesce(e.event_end_date, e.event_date) + interval '3 days'
               AND o.end_time > e.event_date - interval '3 days'
         WHERE o.event_id IS NULL
           AND (EXISTS (SELECT 1 FROM public.employee_assignments a
                         WHERE a.event_id = e.id AND a.employee_id = o.employee_id AND a.status = 'accepted')
                OR EXISTS (SELECT 1 FROM public.event_phase_assignments pa JOIN public.event_phases p ON p.id = pa.phase_id
                            WHERE p.event_id = e.id AND pa.employee_id = o.employee_id AND pa.invitation_status = 'accepted'));
        v_ids := v_ids || v_more;
      END IF;
    -- Faktura na kilka wydarzeń (udziały): odśwież też pozostałe wydarzenia tej faktury.
    ELSIF TG_TABLE_NAME = 'invoices' THEN
      IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT coalesce(array_agg(a.event_id), '{}') INTO v_more FROM public.invoice_event_allocations a
         WHERE a.invoice_id IN (SELECT n.id FROM new_rows n);
        v_ids := v_ids || v_more;
      END IF;
    ELSIF TG_TABLE_NAME = 'invoice_event_allocations' THEN
      IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT coalesce(array_agg(a.event_id), '{}') INTO v_more FROM public.invoice_event_allocations a
         WHERE a.invoice_id IN (SELECT n.invoice_id FROM new_rows n);
        v_ids := v_ids || v_more;
        SELECT coalesce(array_agg(i.event_id), '{}') INTO v_more FROM public.invoices i WHERE i.id IN (SELECT n.invoice_id FROM new_rows n);
        v_ids := v_ids || v_more;
      END IF;
      IF TG_OP IN ('DELETE', 'UPDATE') THEN
        SELECT coalesce(array_agg(a.event_id), '{}') INTO v_more FROM public.invoice_event_allocations a
         WHERE a.invoice_id IN (SELECT o.invoice_id FROM old_rows o);
        v_ids := v_ids || v_more;
      END IF;
    END IF;
  END IF;
  PERFORM private.refresh_events_safe(v_ids);
  RETURN NULL;
END $function$;


-- Nowe rodzaje pozycji podsumowania (korekty: wliczenie, kwota netto, notatka).
ALTER TABLE public.event_settlement_lines DROP CONSTRAINT IF EXISTS event_settlement_lines_source_check;
ALTER TABLE public.event_settlement_lines ADD CONSTRAINT event_settlement_lines_source_check
  CHECK (source_type = ANY (ARRAY['manual', 'invoice', 'offer', 'cash', 'forecast', 'event_cost', 'subcontractor_task', 'team',
                                  'markup', 'commission', 'vehicle', 'vehicle_toll', 'vehicle_rental', 'cash_cost']::text[]));

-- Prognoza prowizji odświeża się po zmianie logistyki, ekipy, etapów i umów w Personelu (jak po zmianie kosztów).
DO $$
DECLARE t text; op text;
BEGIN
  FOREACH t IN ARRAY ARRAY['event_vehicles', 'employee_assignments', 'event_phases', 'event_phase_assignments',
                           'personnel_work_entries', 'personnel_contracts', 'personnel_contract_rates'] LOOP
    FOREACH op IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS zz_settlement_%s_%s ON public.%I', t, op, t);
      EXECUTE format('CREATE TRIGGER zz_settlement_%s_%s AFTER %s ON public.%I REFERENCING %s FOR EACH STATEMENT EXECUTE FUNCTION private.settlement_rows_changed()',
        t, op, upper(op), t,
        CASE op WHEN 'insert' THEN 'NEW TABLE AS new_rows' WHEN 'delete' THEN 'OLD TABLE AS old_rows'
                ELSE 'OLD TABLE AS old_rows NEW TABLE AS new_rows' END);
    END LOOP;
  END LOOP;
END $$;

COMMENT ON FUNCTION private.event_settlement_auto_lines(uuid) IS
  'Pozycje automatyczne podsumowania eventu: przychody, koszty eventu, logistyka (paliwo, opłaty, wynajem), podwykonawcy wg formy rozliczenia (+ koszt gotówki), ekipa osoba po osobie, narzuty i prowizje ręczne. Opis: docs/event-settlement-costs.md.';
