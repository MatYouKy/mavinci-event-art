-- Podsumowanie eventu: koszt ekipy z wynagrodzenia (pensja miesięczna według wymiaru czasu pracy w miesiącu), „Gotówka z zysku”
-- przy kosztach eventu i pozycjach ręcznych, dane do „Nowa pozycja” (pracownik z zasadą wynagrodzenia, pojazd z kosztem za km).
-- Opis: docs/event-settlement-costs.md → „Ekipa z wynagrodzenia, gotówka z zysku, nowa pozycja”.
--
-- 1. Ekipa: pensja miesięczna (profil wynagrodzenia albo umowa w Personelu) liczy się na godzinę według wymiaru czasu pracy
--    w miesiącu wpisu czasu (dni robocze × 8 h, ze świętami — `working_time_norm`), więc stawka godzinowa jest inna w każdym
--    miesiącu. Koszt czasu w evencie jest wliczany (wcześniej pensja była domyślnie pominięta jako koszt stały). Wypłata
--    z zysku (gotówka) — koszt firmy z CIT i podatkiem od dywidendy, jak dotąd. Pozycja pokazuje średni koszt firmy za godzinę.
-- 2. „Gotówka z zysku” przy koszcie eventu bez faktury (np. operator z planu oferty) i przy pozycji ręcznej (kolumna
--    `event_settlement_lines.cash_payout`): osobna pozycja „Koszt wypłaty gotówką” z kosztem CIT i podatku od dywidendy,
--    liczona od kwoty po korekcie i wliczana razem z pozycją — jak przy zleceniach podwykonawców płaconych gotówką. Koszty
--    z oferty z rozliczeniem „gotówka, finansowanie z zysku” mają ją domyślnie; wyłączenie — z powodem.
-- 3. `event_settlement_cost_presets(event)` — pracownicy z zasadą wynagrodzenia i kosztem firmy za godzinę w miesiącu eventu
--    (czy są już w ekipie eventu) oraz pojazdy floty z kosztem paliwa za km (czy są w logistyce eventu);
--    `event_settlement_pay_cost(event, wynagrodzenie)` — koszt firmy dla wpisanej zasady (stawka / pensja / ryczałt, netto /
--    brutto, rodzaj umowy, wypłata z zysku).
--
-- Zabezpieczenie: cztery funkcje podsumowania są podmieniane w całości tylko na wersjach z 20261204110000 / 20261205110000
-- (albo już tych z tej migracji — ponowne uruchomienie).

DO $guard$
DECLARE r record; v_md5 text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private', 'event_settlement_auto_lines', '850b2449cd183044ce27dd353c7c0cd7', '4968343ba91c97064774821a8fbc56a2'),
    ('private', 'event_settlement_crew_lines', '81e2fcc085cd9cd19b4fd92cbf320275', 'e24e7201d88556a2763de9525f510c35'),
    ('private', 'event_settlement_compute', 'c246a797b50faff6b94bbdb520097289', '14fdd18503cfa88f3b6cc45b43318760'),
    ('public', 'save_event_settlement_line', '13160a1fb2ee41072d58d320c58e00c8', '3b881ffa37f724d3cccc79085e2e1224')
  ) AS x(schema_name, fn, before_md5, after_md5) LOOP
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = r.schema_name AND p.proname = r.fn;
    IF v_md5 IS NULL OR v_md5 NOT IN (r.before_md5, r.after_md5) THEN
      RAISE EXCEPTION 'Funkcja %.% różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
        r.schema_name, r.fn, coalesce(v_md5, 'brak');
    END IF;
  END LOOP;
END $guard$;

-- Wypłata gotówką z zysku: koszt eventu (korekta pozycji; NULL — jak w ofercie) i pozycja ręczna.
ALTER TABLE public.event_settlement_lines ADD COLUMN IF NOT EXISTS cash_payout boolean;
COMMENT ON COLUMN public.event_settlement_lines.cash_payout IS
  'Wypłata gotówką z zysku — podsumowanie dolicza „Koszt wypłaty gotówką” (CIT i podatek od dywidendy). Koszt eventu: NULL — jak w ofercie.';

-- Wymiar czasu pracy w miesiącu dnia (dni robocze × 8 h, ze świętami — `working_time_norm`); bez danych — godziny porównawcze z Ustawień.
CREATE OR REPLACE FUNCTION private.month_norm_hours(p_day date)
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(
    nullif((public.working_time_norm(extract(year FROM p_day)::int, extract(month FROM p_day)::int)->>'hours_full_time')::numeric, 0),
    nullif((SELECT s.reference_hours FROM public.compensation_settings s WHERE s.id = 1), 0),
    160);
$function$;

-- Koszt eventu z zaakceptowanej oferty z rozliczeniem „gotówka, finansowanie z zysku” — domyślnie z kosztem CIT i dywidendy.
CREATE OR REPLACE FUNCTION private.event_cost_cash_default(p_notes text, p_payment_method text, p_description text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT coalesce(p_notes LIKE 'Automatycznie z oferty %' AND p_payment_method = 'cash'
                  AND p_description ILIKE '%finansowanie z zysku%', false);
$function$;

-- „Styczeń 2026” itd. (nazwy miesięcy w mianowniku).
CREATE OR REPLACE FUNCTION private.pl_month_label(p_day date)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT (ARRAY['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik',
                'listopad', 'grudzień'])[extract(month FROM p_day)::int] || ' ' || extract(year FROM p_day)::int;
$function$;

CREATE OR REPLACE FUNCTION private.event_settlement_crew_lines(p_event_id uuid)
RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date,
              suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text,
              sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (
    SELECT e.id, e.event_date, coalesce(e.event_end_date, e.event_date) AS event_end,
           (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date AS day,
           private.month_norm_hours((coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date) AS norm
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
           private.month_norm_hours((t.start_time AT TIME ZONE 'Europe/Warsaw')::date) AS norm_hours,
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
           private.compensation_hour_cost(to_jsonb(p), (SELECT j FROM settings), NULL) AS rate,
           -- Pensja miesięczna: koszt firmy za miesiąc (stawka godzinowa = koszt miesiąca / wymiar czasu pracy w danym miesiącu).
           CASE WHEN p.pay_basis = 'monthly'
                THEN private.compensation_hour_cost(to_jsonb(p), (SELECT j FROM settings), NULL)
                     * (SELECT (j->>'reference_hours')::numeric FROM settings) END AS monthly_cost
      FROM public.employee_compensation p
     WHERE p.employee_id IN (SELECT c.employee_id FROM crew c)
  ),
  rated AS (
    SELECT te.employee_id, te.minutes, te.end_time,
           CASE WHEN te.personnel_rate_snapshot IS NOT NULL THEN
                  CASE WHEN coalesce(te.personnel_rate_snapshot->>'currency', 'PLN') <> 'PLN' THEN 'unknown'
                       WHEN te.personnel_rate_snapshot->>'pay_basis' IN ('hourly', 'monthly') THEN te.personnel_rate_snapshot->>'pay_basis'
                       ELSE 'contract' END
                WHEN te.compensation_snapshot IS NOT NULL
                  THEN CASE WHEN te.compensation_snapshot->'profile'->>'pay_basis' = 'monthly' THEN 'monthly' ELSE 'hourly' END
                WHEN coalesce(te.hourly_rate, 0) > 0 THEN 'hourly'
                WHEN cur.pay_basis IN ('hourly', 'monthly') THEN cur.pay_basis
                ELSE 'unknown' END AS basis,
           CASE WHEN te.personnel_rate_snapshot IS NOT NULL THEN
                  CASE WHEN coalesce(te.personnel_rate_snapshot->>'currency', 'PLN') <> 'PLN' THEN NULL
                       WHEN te.personnel_rate_snapshot->>'pay_basis' = 'hourly' THEN (te.personnel_rate_snapshot->>'company_cost_rate')::numeric
                       -- Pensja miesięczna: koszt miesiąca / wymiar czasu pracy w miesiącu wpisu (dni robocze × 8 h).
                       WHEN te.personnel_rate_snapshot->>'pay_basis' = 'monthly'
                         THEN (te.personnel_rate_snapshot->>'company_cost_rate')::numeric / te.norm_hours END
                WHEN te.compensation_snapshot IS NOT NULL AND te.compensation_snapshot->'profile'->>'pay_basis' = 'monthly'
                  THEN private.compensation_hour_cost(te.compensation_snapshot->'profile', te.compensation_snapshot->'settings', NULL)
                       * (te.compensation_snapshot->'settings'->>'reference_hours')::numeric / te.norm_hours
                WHEN te.compensation_snapshot IS NOT NULL
                  THEN coalesce(private.compensation_hour_cost(te.compensation_snapshot->'profile', te.compensation_snapshot->'settings',
                                                              te.hourly_rate), te.hourly_rate)
                WHEN coalesce(te.hourly_rate, 0) > 0 THEN te.hourly_rate
                WHEN cur.pay_basis = 'monthly' THEN cur.monthly_cost / te.norm_hours
                ELSE cur.rate END AS rate
      FROM te LEFT JOIN cur ON cur.employee_id = te.employee_id
     WHERE te.minutes > 0
  ),
  time_agg AS (
    SELECT r.employee_id, sum(r.minutes) AS minutes,
           sum(r.minutes / 60 * r.rate) FILTER (WHERE r.basis IN ('hourly', 'monthly') AND r.rate > 0) AS cost,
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
           coalesce(cr.rate, CASE WHEN cur.pay_basis = 'monthly' THEN cur.monthly_cost / (SELECT ev.norm FROM ev) ELSE cur.rate END) AS rate,
           CASE WHEN cr.rate IS NOT NULL THEN cr.basis ELSE cur.pay_basis END AS basis
      FROM win w
      LEFT JOIN cur ON cur.employee_id = w.employee_id
      LEFT JOIN LATERAL (
        SELECT r.rate->>'pay_basis' AS basis,
               CASE WHEN r.rate->>'pay_basis' = 'hourly' THEN (r.rate->>'company_cost_rate')::numeric
                    ELSE (r.rate->>'company_cost_rate')::numeric / ev.norm END AS rate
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
           coalesce(ta.minutes, 0) AS time_minutes, coalesce(ta.cost, 0) AS time_cost,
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
                  CASE WHEN j.known_cost > 0 THEN 'records' ELSE 'unrated' END
                WHEN j.plan_minutes > 0 AND j.plan_rate > 0 THEN 'plan'
                WHEN j.plan_minutes > 0 THEN 'unrated'
                WHEN j.plan_rate > 0 THEN 'nothing'
                -- Bez czasu, planu i stawki też widać osobę w ekipie (0 zł), żeby brak danych nie znikał z podsumowania.
                ELSE 'empty'
           END AS mode
      FROM judged j
  )
  SELECT 'team'::text, m.person_key, 'cost'::text, 'team'::text, 'Ekipa: ' || m.person_name,
         concat_ws(' · ',
           CASE WHEN m.mode IN ('nothing', 'empty') THEN 'brak czasu pracy i planu etapów' END,
           CASE WHEN m.time_minutes > 0 THEN private.pl_number(round(m.time_minutes / 60, 2)) || ' h z czasu pracy' END,
           CASE WHEN m.time_minutes > 0 AND m.time_cost > 0 AND m.unknown_minutes = 0
                THEN '≈ ' || private.pl_money(round(m.time_cost / (m.time_minutes / 60), 2)) || ' zł/h kosztu firmy' END,
           CASE WHEN m.work_minutes > 0 THEN private.pl_number(round(m.work_minutes / 60.0, 2)) || ' h z ewidencji umowy' END,
           CASE WHEN m.work_quantity > 0 THEN 'akord: ' || private.pl_number(m.work_quantity) || ' jedn.' END,
           CASE WHEN m.has_fixed THEN 'ryczałt z umowy na event' END,
           CASE WHEN m.mode = 'plan' OR (m.mode = 'unrated' AND m.no_records)
                THEN private.pl_number(round(m.plan_minutes / 60, 2)) || ' h z planu' END,
           CASE WHEN m.mode IN ('plan', 'nothing') THEN private.pl_money(m.plan_rate) || ' zł/h kosztu firmy' END),
         coalesce((m.last_end AT TIME ZONE 'Europe/Warsaw')::date, m.last_day, (SELECT ev.day FROM ev)),
         CASE m.mode
           WHEN 'records' THEN m.known_cost
           WHEN 'plan' THEN round(m.plan_minutes / 60 * m.plan_rate, 2)
           ELSE 0 END,
         NULL::numeric,
         true,
         m.mode IN ('plan', 'nothing'),
         CASE m.mode
           WHEN 'records' THEN
             CASE WHEN m.partly_unknown
                    THEN 'Część czasu bez stawki' || CASE WHEN m.unknown_hours > 0 THEN ' (' || private.pl_number(m.unknown_hours) || ' h)' ELSE '' END
                         || ' — koszt może być zaniżony. Uzupełnij stawkę w Personelu albo popraw kwotę.'
                  WHEN m.monthly_minutes > 0
                    THEN 'Koszt firmy ze stawek (z ZUS / podatkami albo wypłata z zysku). Pensja miesięczna — na godzinę według wymiaru czasu pracy w miesiącu (dni robocze × 8 h).'
                  ELSE 'Koszt firmy ze stawek (z ZUS / podatkami według profilu wynagrodzenia albo umowy w Personelu).' END
           WHEN 'plan' THEN 'Brak wpisów czasu pracy — koszt z planu etapów × stawka. Po evencie dodaj czas pracy albo potwierdź kwotę.'
           WHEN 'nothing' THEN 'Brak czasu pracy i planu etapów — wpisz koszt netto albo potwierdź 0 zł.'
           WHEN 'empty' THEN 'Brak stawki i czasu pracy — dodaj czas pracy (Czas pracy) i wynagrodzenie w Personelu albo wpisz koszt netto.'
           ELSE 'Brak stawki — uzupełnij wynagrodzenie w Personelu (profil godzinowy albo umowa) albo wpisz koszt netto.' END,
         70, NULL::uuid, NULL::uuid, NULL::uuid, m.employee_id, NULL::boolean
    FROM moded m;
$function$;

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
    -- Wypłata gotówką z zysku (koszt eventu bez faktury, np. operator z planu oferty, albo pozycja ręczna — przełącznik
    -- „Gotówka z zysku”): koszt CIT i podatku od dywidendy w osobnej pozycji. Kwotę od wypłaty po korekcie i wliczenie razem
    -- z pozycją wypłaty liczy event_settlement_compute (jak przy zleceniach podwykonawców płaconych gotówką).
    SELECT 'cash_cost', ec.id, 'cost', CASE WHEN ec.subcontractor_id IS NOT NULL THEN 'subcontractor' ELSE 'direct_cost' END,
           'Koszt wypłaty gotówką: ' || coalesce(nullif(btrim(ec.name), ''), 'koszt'),
           'wypłata ' || private.pl_money(ec.amount) || ' zł',
           ec.cost_date,
           greatest(0, public.calculate_non_deductible_cash_economic_cost(ec.amount, cs.cit, cs.div) - ec.amount),
           NULL::numeric, true, false,
           format('Gotówka bez faktury nie jest kosztem podatkowym — firma wypłaca ją z zysku po CIT (%s%%) i podatku od dywidendy (%s%%).',
                  private.pl_number(cs.cit), private.pl_number(cs.div)),
           51, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_costs ec
      CROSS JOIN (SELECT coalesce(max(s.cit_rate), 19) AS cit, coalesce(max(s.dividend_rate), 19) AS div
                    FROM public.compensation_settings s WHERE s.id = 1) cs
      LEFT JOIN public.event_settlement_lines ov
        ON ov.event_id = p_event_id AND ov.source_type = 'event_cost' AND ov.source_id = ec.id
     WHERE ec.event_id = p_event_id AND coalesce(ec.status, '') <> 'rejected'
       AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL
       AND coalesce(ov.cash_payout, private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description))
    UNION ALL
    SELECT 'cash_cost', l.id, 'cost', l.category, 'Koszt wypłaty gotówką: ' || l.name,
           'wypłata ' || private.pl_money(l.net_amount) || ' zł',
           l.created_at::date,
           greatest(0, public.calculate_non_deductible_cash_economic_cost(l.net_amount, cs.cit, cs.div) - l.net_amount),
           NULL::numeric, true, false,
           format('Gotówka bez faktury nie jest kosztem podatkowym — firma wypłaca ją z zysku po CIT (%s%%) i podatku od dywidendy (%s%%).',
                  private.pl_number(cs.cit), private.pl_number(cs.div)),
           96, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_settlement_lines l
      CROSS JOIN (SELECT coalesce(max(s.cit_rate), 19) AS cit, coalesce(max(s.dividend_rate), 19) AS div
                    FROM public.compensation_settings s WHERE s.id = 1) cs
     WHERE l.event_id = p_event_id AND l.source_type = 'manual' AND l.kind = 'cost' AND coalesce(l.cash_payout, false)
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
  ),
  -- Koszty zapisane przy akceptacji oferty (`import_costs_from_accepted_offer`) to plan: obsada produktów (ekipa),
  -- transport i logistyka, koszt produktów — netto z oferty. Gdy są dane rzeczywiste — koszt ekipy z czasu pracy / umów
  -- w Personelu albo koszty z zakładki Logistyka (paliwo, opłaty, wynajem) — plan obsady / transportu wyłącza się sam
  -- (można go włączyć z powodem, np. gdy obsadę realizuje zewnętrzny wykonawca bez zlecenia).
  planned AS (
    SELECT ec.id,
           CASE WHEN ec.notes LIKE '% — obsada produktu%' OR cat.name ILIKE '%personel%' OR cat.name ILIKE '%pracown%' THEN 'crew'
                WHEN ec.notes LIKE '% — logistyka wspólna%' OR cat.name ILIKE '%transport%' OR cat.name ILIKE '%logistyk%'
                  OR ec.name LIKE '% (transport)' OR ec.name LIKE '% (logistyka)' THEN 'transport'
                ELSE 'product' END AS plan_kind,
           nullif(btrim(o.offer_number), '') AS offer_number,
           -- Wypłata gotówką w ofercie bez włączonej „Gotówki z zysku” — podpowiedź przy pozycji.
           (ec.payment_method = 'cash'
            AND NOT coalesce(ov.cash_payout, private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description))) AS cash_hint
      FROM public.event_costs ec
      LEFT JOIN public.event_settlement_lines ov
        ON ov.event_id = p_event_id AND ov.source_type = 'event_cost' AND ov.source_id = ec.id
      LEFT JOIN public.event_cost_categories cat ON cat.id = ec.category_id
      LEFT JOIN public.offers o ON o.id::text = substring(ec.notes FROM 'Automatycznie z oferty ([0-9a-f-]{36})')
     WHERE ec.event_id = p_event_id AND ec.notes LIKE 'Automatycznie z oferty %'
       AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL AND ec.subcontractor_id IS NULL
  ),
  actual AS (
    SELECT coalesce(bool_or(l.source_type = 'team' AND l.suggested_net > 0), false) AS crew_known,
           coalesce(bool_or(l.source_type = 'team' AND l.detail LIKE '%z czasu pracy%'), false) AS crew_time,
           coalesce(bool_or(l.source_type IN ('vehicle', 'vehicle_toll', 'vehicle_rental') AND l.suggested_net > 0), false) AS transport_known
      FROM lines l
  )
  SELECT l.source_type, l.source_id, l.kind,
         CASE WHEN p.plan_kind = 'crew' THEN 'team' ELSE l.category END,
         l.name,
         CASE WHEN p.id IS NOT NULL THEN concat_ws(' · ', 'Plan z oferty' || coalesce(' ' || p.offer_number, ''), l.detail) ELSE l.detail END,
         l.line_date, l.suggested_net, l.gross_amount,
         CASE WHEN p.plan_kind = 'crew' THEN NOT a.crew_known
              WHEN p.plan_kind = 'transport' THEN NOT a.transport_known
              ELSE l.auto_included END,
         CASE WHEN p.id IS NOT NULL THEN false ELSE l.needs_confirmation END,
         nullif(concat_ws(' ', CASE WHEN p.plan_kind = 'crew' AND a.crew_known
                THEN 'Zastąpiony kosztem ekipy z czasu pracy i umów w Personelu (pozycje „Ekipa”). Włącz z powodem, jeśli to osobny koszt, np. zewnętrzny wykonawca.'
              WHEN p.plan_kind = 'crew' AND a.crew_time
                THEN 'Plan z oferty. Czas pracy ekipy jest wpisany, ale bez stawki — po uzupełnieniu wynagrodzenia w Personelu koszt policzy się z czasu pracy, a plan wyłączy się sam.'
              WHEN p.plan_kind = 'crew'
                THEN 'Plan z oferty — gdy ekipa wpisze czas pracy (ze stawką w Personelu), koszt policzy się z czasu pracy, a plan wyłączy się sam.'
              WHEN p.plan_kind = 'transport' AND a.transport_known
                THEN 'Zastąpiony kosztami z logistyki (paliwo, opłaty drogowe, wynajem pojazdów). Włącz z powodem, jeśli to osobny koszt.'
              WHEN p.plan_kind = 'transport'
                THEN 'Plan z oferty — gdy w zakładce Logistyka będą pojazdy z trasą, koszt policzy się z logistyki, a plan wyłączy się sam.'
              WHEN p.id IS NOT NULL
                THEN 'Koszt z zaakceptowanej oferty (netto). Gdy przypiszesz fakturę za ten koszt, wyłącz tę pozycję.'
              ELSE l.auto_note END,
           CASE WHEN p.cash_hint
                THEN 'W ofercie: wypłata gotówką — jeśli bez dokumentu (z zysku), włącz „Gotówka z zysku”, aby doliczyć CIT i podatek od dywidendy.' END), ''),
         CASE WHEN p.plan_kind = 'crew' THEN 69 ELSE l.sort_order END,
         l.group_id, l.ref_partner, l.ref_contact, l.ref_employee, l.precedes
    FROM lines l
    CROSS JOIN actual a
    LEFT JOIN planned p ON l.source_type = 'event_cost' AND p.id = l.source_id;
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
                -- „Gotówka z zysku” — tylko koszt bez faktury kosztowej (faktura jest kosztem podatkowym).
                WHEN 'event_cost' THEN CASE WHEN EXISTS (SELECT 1 FROM public.event_costs ec WHERE ec.id = j.source_id
                                                            AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL)
                                            THEN '["included","category","net","confirm","note","cash"]'::jsonb
                                            ELSE '["included","category","net","confirm","note"]'::jsonb END
                WHEN 'subcontractor_task' THEN '["included","category","net","note"]'::jsonb
                WHEN 'team' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'vehicle' THEN '["included","net","note"]'::jsonb
                WHEN 'vehicle_toll' THEN '["included","net","note"]'::jsonb
                WHEN 'vehicle_rental' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'cash' THEN '["included","net","confirm","note"]'::jsonb
                WHEN 'forecast' THEN '["included","net","note"]'::jsonb
                ELSE '["included","note"]'::jsonb END,
             'sort_order', j.sort_order, 'group_id', j.group_id, 'ref_partner', j.ref_partner, 'ref_contact', j.ref_contact,
             'ref_employee', j.ref_employee, 'precedes', j.precedes,
             -- Wypłata gotówką z zysku (osobna pozycja „Koszt wypłaty gotówką”): koszt eventu — przełącznik, zlecenie — forma rozliczenia.
             'cash_payout', j.source_type IN ('event_cost', 'subcontractor_task')
                            AND EXISTS (SELECT 1 FROM auto c WHERE c.source_type = 'cash_cost' AND c.source_id = j.source_id),
             -- Koszt z oferty „gotówka, finansowanie z zysku” — gotówka domyślnie włączona (wyłączenie wymaga powodu).
             'cash_default', j.source_type = 'event_cost'
                             AND EXISTS (SELECT 1 FROM public.event_costs ec WHERE ec.id = j.source_id
                                            AND private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description))) AS l
      FROM joined j
    UNION ALL
    SELECT jsonb_build_object(
             'key', 'manual:' || l.id, 'line_id', l.id, 'source_type', 'manual', 'source_id', NULL, 'kind', l.kind,
             'category', l.category, 'name', l.name, 'detail', NULL, 'date', l.created_at::date, 'suggested_net', l.net_amount,
             'net_amount', coalesce(l.net_amount, 0), 'gross_amount', NULL, 'auto_included', true,
             'included', coalesce(l.included, true), 'needs_confirmation', false, 'confirmed', true, 'source_changed', false,
             'previous_source_net', NULL, 'auto', false, 'auto_note', NULL, 'note', l.note, 'updated_at', l.updated_at,
             'updated_by', l.updated_by,
             'editable', CASE WHEN l.kind = 'cost' THEN '["included","category","net","name","note","delete","cash"]'::jsonb
                              ELSE '["included","category","net","name","note","delete"]'::jsonb END,
             'sort_order', CASE WHEN l.kind = 'revenue' THEN 15 ELSE 95 END,
             'cash_payout', l.kind = 'cost' AND coalesce(l.cash_payout, false), 'cash_default', false)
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
                        WHERE el.l->>'source_type' = 'cash_cost'
                          AND ((x.l->>'source_type' IN ('subcontractor_task', 'event_cost') AND x.l->>'source_id' = el.l->>'source_id')
                            OR (x.l->>'source_type' = 'manual' AND x.l->>'line_id' = el.l->>'source_id'))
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
  v_cash boolean; v_cash_default boolean;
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
             included = v_included, confirmed = true, note = v_note, updated_by = v_actor, updated_at = now(),
             -- Gotówka z zysku (pozycja „Koszt wypłaty gotówką”) — tylko koszt; bez klucza w zapisie zostaje jak była.
             cash_payout = CASE WHEN v_kind <> 'cost' THEN NULL
                                WHEN p_line ? 'cash_payout' THEN coalesce((p_line->>'cash_payout')::boolean, false)
                                ELSE cash_payout END
       WHERE id = (p_line->>'line_id')::uuid AND event_id = p_event_id AND source_type = 'manual';
      IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono pozycji.'; END IF;
    ELSE
      INSERT INTO public.event_settlement_lines (event_id, source_type, source_id, kind, category, name, net_amount, included,
        confirmed, note, created_by, updated_by, cash_payout)
      VALUES (p_event_id, 'manual', NULL, v_kind, v_category, v_name, v_net, v_included, true, v_note, v_actor, v_actor,
        CASE WHEN v_kind = 'cost' THEN coalesce((p_line->>'cash_payout')::boolean, false) END);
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
    -- Koszt eventu bez faktury wypłacany gotówką z zysku: osobna pozycja z kosztem CIT i podatku od dywidendy.
    v_cash := ov.cash_payout;
    IF p_line ? 'cash_payout' THEN
      IF v_type <> 'event_cost' OR NOT EXISTS (SELECT 1 FROM public.event_costs ec WHERE ec.id = v_source AND ec.event_id = p_event_id
                                                  AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL) THEN
        RAISE EXCEPTION 'Gotówkę z zysku można ustawić tylko dla kosztu eventu bez faktury kosztowej.';
      END IF;
      SELECT private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description) INTO v_cash_default
        FROM public.event_costs ec WHERE ec.id = v_source;
      v_cash := coalesce((p_line->>'cash_payout')::boolean, false);
      -- Wyłączenie gotówki z zysku ustawionej w ofercie obniża koszt (zmienia podstawę prowizji) — z powodem.
      IF NOT v_cash AND v_cash_default AND v_note IS NULL THEN
        RAISE EXCEPTION 'Podaj powód: w ofercie ten koszt jest wypłacany gotówką z zysku — bez tego koszt będzie niższy (zmienia podstawę prowizji).';
      END IF;
      IF v_cash = v_cash_default THEN v_cash := NULL; END IF;
    END IF;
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

    IF v_included IS NULL AND v_category IS NULL AND v_net IS NULL AND NOT v_confirmed AND v_note IS NULL AND v_cash IS NULL THEN
      DELETE FROM public.event_settlement_lines WHERE id = ov.id;
    ELSIF ov.id IS NOT NULL THEN
      UPDATE public.event_settlement_lines SET included = v_included, category = v_category, net_amount = v_net,
             confirmed = v_confirmed, note = v_note, kind = a.kind, source_net = a.suggested_net, cash_payout = v_cash,
             updated_by = v_actor, updated_at = now()
       WHERE id = ov.id;
    ELSE
      INSERT INTO public.event_settlement_lines (event_id, source_type, source_id, kind, category, net_amount, source_net,
        included, confirmed, note, created_by, updated_by, cash_payout)
      VALUES (p_event_id, v_type, v_source, a.kind, v_category, v_net, a.suggested_net, v_included, v_confirmed, v_note,
        v_actor, v_actor, v_cash);
    END IF;
  END IF;

  PERFORM private.refresh_event_commissions(p_event_id);
  RETURN public.get_event_settlement(p_event_id);
END $function$;

-- Koszt firmy za wynagrodzenie (podsumowanie eventu → „Nowa pozycja” → Ekipa): stawka godzinowa albo pensja miesięczna
-- (na godzinę według wymiaru czasu pracy w miesiącu eventu) albo ryczałt za event; netto / brutto, umowa o pracę, zlecenie,
-- inna; wypłata z zysku (gotówka) — z kosztem CIT i podatku od dywidendy. Symulacja jak w Personelu (`compensation_hour_cost`).
CREATE OR REPLACE FUNCTION private.settlement_pay_cost(p_pay jsonb, p_day date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_settings jsonb; v_ref numeric; v_norm numeric; v_basis text := p_pay->>'pay_basis'; v_amount numeric;
  v_profile jsonb; v_hour numeric; v_month numeric; v_fixed numeric;
BEGIN
  SELECT to_jsonb(s) INTO v_settings FROM public.compensation_settings s WHERE s.id = 1;
  v_ref := (v_settings->>'reference_hours')::numeric;
  v_norm := private.month_norm_hours(p_day);
  BEGIN v_amount := (p_pay->>'amount')::numeric; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa kwota wynagrodzenia.'; END;
  IF v_amount IS NULL OR v_amount < 0 OR v_amount >= 10000000 THEN RAISE EXCEPTION 'Podaj kwotę wynagrodzenia.'; END IF;
  IF v_basis NOT IN ('hourly', 'monthly', 'fixed') THEN RAISE EXCEPTION 'Wybierz: stawka godzinowa, pensja miesięczna albo ryczałt.'; END IF;
  v_profile := jsonb_build_object(
    'pay_basis', CASE WHEN v_basis = 'hourly' THEN 'hourly' ELSE 'monthly' END,
    'rate_basis', CASE WHEN p_pay->>'rate_basis' = 'gross' THEN 'gross' ELSE 'net' END,
    'contract_kind', CASE WHEN p_pay->>'contract_kind' IN ('employment', 'mandate') THEN p_pay->>'contract_kind' ELSE 'other' END,
    'funding_source', CASE WHEN p_pay->>'funding_source' = 'dividend' THEN 'dividend' ELSE 'company' END,
    'hourly_rate', CASE WHEN v_basis = 'hourly' THEN v_amount ELSE 0 END,
    'monthly_salary', CASE WHEN v_basis = 'hourly' THEN 0 ELSE v_amount END);
  v_hour := private.compensation_hour_cost(v_profile, v_settings, NULL);
  IF v_hour IS NULL THEN RAISE EXCEPTION 'Nie udało się policzyć kosztu — sprawdź Ustawienia → Wynagrodzenia.'; END IF;
  IF v_basis = 'monthly' THEN
    v_month := round(v_hour * v_ref, 2);
    v_hour := round(v_month / v_norm, 2);
  ELSIF v_basis = 'fixed' THEN
    v_fixed := round(v_hour * v_ref, 2);
    v_hour := NULL;
  ELSE
    v_hour := round(v_hour, 2);
  END IF;
  RETURN jsonb_build_object('pay_basis', v_basis, 'hourly_cost', v_hour, 'monthly_cost', v_month, 'fixed_cost', v_fixed,
    'norm_hours', v_norm, 'month', private.pl_month_label(p_day),
    'summary', concat_ws(' · ',
        CASE v_basis WHEN 'monthly' THEN 'Pensja ' || private.pl_money(v_amount) || ' zł'
                     WHEN 'fixed' THEN 'Ryczałt ' || private.pl_money(v_amount) || ' zł'
                     ELSE 'Stawka ' || private.pl_money(v_amount) || ' zł/h' END
          || CASE WHEN v_profile->>'rate_basis' = 'gross' THEN ' brutto' ELSE ' netto' END
          || CASE WHEN v_basis = 'monthly' THEN ' / mies.' ELSE '' END,
        CASE v_profile->>'contract_kind' WHEN 'employment' THEN 'umowa o pracę' WHEN 'mandate' THEN 'umowa zlecenie' ELSE 'inna forma' END,
        CASE WHEN v_profile->>'funding_source' = 'dividend' THEN 'wypłata z zysku (gotówka)' END)
      || ' → koszt firmy '
      || CASE v_basis
           WHEN 'monthly' THEN format('%s zł / mies. ÷ %s h (%s) = %s zł/h', private.pl_money(v_month), private.pl_number(v_norm),
                                      private.pl_month_label(p_day), private.pl_money(v_hour))
           WHEN 'fixed' THEN private.pl_money(v_fixed) || ' zł'
           ELSE private.pl_money(v_hour) || ' zł/h' END);
END $function$;

CREATE OR REPLACE FUNCTION public.event_settlement_pay_cost(p_event_id uuid, p_pay jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_day date;
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date INTO v_day FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono eventu.' USING ERRCODE = 'P0002'; END IF;
  RETURN private.settlement_pay_cost(p_pay, v_day);
END $function$;

-- Dane do „Nowa pozycja” w podsumowaniu eventu: pracownicy z zasadą wynagrodzenia (umowa w Personelu albo profil
-- wynagrodzenia) i kosztem firmy za godzinę w miesiącu eventu, czy są już w ekipie eventu; pojazdy floty z kosztem paliwa
-- za km (spalanie z karty × cena z tankowań, netto po odliczeniu VAT) i informacją, czy są w logistyce eventu.
-- Kwoty wynagrodzeń (pensja, stawka, koszt miesięczny) widzi osoba z dostępem do wynagrodzeń w Personelu; pozostali —
-- tylko koszt firmy za godzinę osób z ekipy tego eventu (ten sam, który pokazują pozycje „Ekipa”).
CREATE OR REPLACE FUNCTION public.event_settlement_cost_presets(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_day date; v_norm numeric; v_settings jsonb; v_ref numeric; v_crew uuid[]; v_employees jsonb; v_vehicles jsonb;
  v_pay_access boolean := coalesce(public.compensation_can_access(false), false);
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date INTO v_day FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono eventu.' USING ERRCODE = 'P0002'; END IF;
  v_norm := private.month_norm_hours(v_day);
  SELECT to_jsonb(s) INTO v_settings FROM public.compensation_settings s WHERE s.id = 1;
  v_ref := (v_settings->>'reference_hours')::numeric;
  SELECT array_agg(c.ref_employee) INTO v_crew FROM private.event_settlement_crew_lines(p_event_id) c WHERE c.ref_employee IS NOT NULL;

  WITH emp AS (
    SELECT e.id, coalesce(nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'Pracownik') AS person,
           cr.pay_basis AS c_basis, cr.cost AS c_cost, cr.label AS c_label,
           p.pay_basis AS p_basis, p.rate_basis, p.contract_kind, p.payment_method, p.funding_source,
           CASE WHEN p.pay_basis = 'monthly' THEN p.monthly_salary ELSE p.hourly_rate END AS p_amount,
           private.compensation_hour_cost(to_jsonb(p), v_settings, NULL) AS p_hour
      FROM public.employees e
      LEFT JOIN public.employee_compensation p ON p.employee_id = e.id
      LEFT JOIN LATERAL (
        SELECT r.rate->>'pay_basis' AS pay_basis, (r.rate->>'company_cost_rate')::numeric AS cost,
               coalesce(nullif(btrim(c.title), ''), nullif(btrim(c.contract_number), ''), 'umowa w Personelu') AS label
          FROM public.personnel_contracts c
          LEFT JOIN public.personnel_people pp ON pp.id = c.person_id
          CROSS JOIN LATERAL (SELECT public.personnel_rate_at(c.id, v_day) AS rate) r
         WHERE coalesce(pp.employee_id, c.employee_id) = e.id AND c.status <> 'draft' AND c.subcontractor_task_id IS NULL
           AND (c.event_id IS NULL OR c.event_id = p_event_id)
           AND r.rate->>'pay_basis' IN ('hourly', 'monthly', 'fixed') AND coalesce(r.rate->>'currency', 'PLN') = 'PLN'
           AND (r.rate->>'company_cost_rate')::numeric > 0
         ORDER BY (c.event_id IS NOT NULL) DESC, c.start_date DESC NULLS LAST
         LIMIT 1) cr ON true
     WHERE e.is_active
  ),
  rated AS (
    SELECT m.*, (v_pay_access OR m.id = ANY (coalesce(v_crew, ARRAY[]::uuid[]))) AS visible,
           CASE WHEN m.c_basis IS NOT NULL THEN 'contract' WHEN m.p_basis IS NOT NULL AND m.p_hour > 0 THEN 'profile' END AS source,
           CASE WHEN m.c_basis = 'hourly' THEN round(m.c_cost, 2)
                WHEN m.c_basis = 'monthly' THEN round(m.c_cost / v_norm, 2)
                WHEN m.c_basis IS NULL AND m.p_basis = 'monthly' AND m.p_hour > 0 THEN round(m.p_hour * v_ref / v_norm, 2)
                WHEN m.c_basis IS NULL AND m.p_hour > 0 THEN round(m.p_hour, 2) END AS hourly_cost,
           CASE WHEN m.c_basis = 'monthly' THEN round(m.c_cost, 2)
                WHEN m.c_basis IS NULL AND m.p_basis = 'monthly' AND m.p_hour > 0 THEN round(m.p_hour * v_ref, 2) END AS monthly_cost,
           CASE WHEN m.c_basis = 'fixed' THEN round(m.c_cost, 2) END AS fixed_cost
      FROM emp m
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'employee_id', r.id, 'name', r.person, 'in_crew', r.id = ANY (coalesce(v_crew, ARRAY[]::uuid[])),
           'source', CASE WHEN r.visible THEN r.source END,
           'pay_basis', CASE WHEN NOT r.visible THEN NULL WHEN r.source = 'contract' THEN r.c_basis WHEN r.source = 'profile' THEN r.p_basis END,
           'hourly_cost', CASE WHEN r.visible THEN r.hourly_cost END,
           'monthly_cost', CASE WHEN v_pay_access THEN r.monthly_cost END,
           'fixed_cost', CASE WHEN r.visible THEN r.fixed_cost END,
           'summary', CASE
             WHEN NOT r.visible AND r.source IS NOT NULL
               THEN 'Wynagrodzenie zapisane w Personelu — kwoty widzi osoba z dostępem do wynagrodzeń. Wybierz zasadę wynagrodzenia poniżej albo wpisz kwotę.'
             WHEN NOT v_pay_access AND r.source IS NOT NULL
               THEN concat_ws(' · ',
                      CASE WHEN r.source = 'contract' THEN 'Umowa w Personelu (' || r.c_label || ')' ELSE 'Profil wynagrodzenia w Personelu' END,
                      CASE coalesce(r.c_basis, r.p_basis) WHEN 'monthly' THEN 'pensja miesięczna — na godzinę według wymiaru ' || private.pl_number(v_norm) || ' h ('
                                                                               || private.pl_month_label(v_day) || ')'
                                                          WHEN 'fixed' THEN 'ryczałt' ELSE 'stawka godzinowa' END,
                      CASE WHEN r.source = 'profile' AND r.funding_source = 'dividend' THEN 'wypłata z zysku (gotówka)' END)
                    || ' → koszt firmy '
                    || CASE WHEN coalesce(r.c_basis, r.p_basis) = 'fixed' THEN private.pl_money(r.fixed_cost) || ' zł'
                            ELSE private.pl_money(r.hourly_cost) || ' zł/h' END
             WHEN r.source = 'contract' AND r.c_basis = 'fixed'
               THEN format('Umowa w Personelu (%s): ryczałt — koszt firmy %s zł', r.c_label, private.pl_money(r.fixed_cost))
             WHEN r.source = 'contract' AND r.c_basis = 'monthly'
               THEN format('Umowa w Personelu (%s): koszt firmy %s zł / mies. ÷ %s h (%s) = %s zł/h', r.c_label,
                           private.pl_money(r.monthly_cost), private.pl_number(v_norm), private.pl_month_label(v_day), private.pl_money(r.hourly_cost))
             WHEN r.source = 'contract'
               THEN format('Umowa w Personelu (%s): koszt firmy %s zł/h', r.c_label, private.pl_money(r.hourly_cost))
             WHEN r.source = 'profile'
               THEN concat_ws(' · ',
                      CASE WHEN r.p_basis = 'monthly' THEN 'Pensja ' || private.pl_money(r.p_amount) || ' zł' ELSE 'Stawka ' || private.pl_money(r.p_amount) || ' zł/h' END
                        || CASE WHEN r.rate_basis = 'gross' THEN ' brutto' ELSE ' netto' END || CASE WHEN r.p_basis = 'monthly' THEN ' / mies.' ELSE '' END,
                      CASE r.contract_kind WHEN 'employment' THEN 'umowa o pracę' WHEN 'mandate' THEN 'umowa zlecenie' ELSE 'inna forma' END,
                      CASE WHEN r.funding_source = 'dividend' THEN 'wypłata z zysku (gotówka)' WHEN r.payment_method = 'cash' THEN 'gotówka' ELSE 'przelew' END)
                    || ' → koszt firmy '
                    || CASE WHEN r.p_basis = 'monthly'
                            THEN format('%s zł / mies. ÷ %s h (%s) = %s zł/h', private.pl_money(r.monthly_cost), private.pl_number(v_norm),
                                        private.pl_month_label(v_day), private.pl_money(r.hourly_cost))
                            ELSE private.pl_money(r.hourly_cost) || ' zł/h' END
             ELSE 'Brak umowy i profilu wynagrodzenia w Personelu — wybierz zasadę wynagrodzenia poniżej.' END)
         ORDER BY r.person), '[]'::jsonb)
    INTO v_employees FROM rated r;

  WITH ev_veh AS (
    SELECT x.id, x.vehicle_id FROM public.event_vehicles x
     WHERE x.event_id = p_event_id AND coalesce(x.status, '') <> 'cancelled' AND x.vehicle_id IS NOT NULL AND NOT coalesce(x.is_external, false)
  ),
  logi AS (
    SELECT ev.vehicle_id, sum(l.suggested_net) AS net
      FROM private.event_settlement_logistics_lines(p_event_id) l JOIN ev_veh ev ON ev.id = l.source_id
     GROUP BY ev.vehicle_id
  ),
  veh AS (
    SELECT v.id, coalesce(nullif(btrim(v.name), ''), nullif(btrim(concat_ws(' ', v.brand, v.model)), ''), 'Pojazd')
                 || coalesce(' (' || nullif(btrim(v.registration_number), '') || ')', '') AS label,
           v.category IN ('van', 'plandeka') AS full_vat, v.fuel_type, v.average_fuel_consumption AS consumption,
           CASE WHEN v.fuel_type ILIKE 'elektr%' THEN nullif(v.energy_price_per_kwh, 0)
                ELSE coalesce(
                  (SELECT f.price_per_liter FROM public.fuel_entries f
                    WHERE f.vehicle_id = v.id AND f.price_per_liter > 0 AND f.date BETWEEN v_day - 120 AND v_day + 14
                    ORDER BY abs(f.date - v_day), f.date DESC, f.created_at DESC LIMIT 1),
                  (SELECT f.price_per_liter FROM public.fuel_entries f
                    WHERE v.fuel_type IS NOT NULL AND f.fuel_type = v.fuel_type AND f.price_per_liter > 0
                      AND f.date BETWEEN v_day - 120 AND v_day + 14
                    ORDER BY abs(f.date - v_day), f.date DESC, f.created_at DESC LIMIT 1)) END AS price
      FROM public.vehicles v
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'vehicle_id', v.id, 'name', v.label, 'in_logistics', g.vehicle_id IS NOT NULL, 'logistics_net', round(g.net, 2),
           'consumption', v.consumption, 'unit_price', v.price, 'full_vat', v.full_vat,
           'cost_per_km_net', CASE WHEN v.consumption > 0 AND v.price > 0 THEN
             round(CASE WHEN v.full_vat THEN v.consumption / 100 * v.price / 1.23
                        ELSE v.consumption / 100 * v.price - (v.consumption / 100 * v.price - v.consumption / 100 * v.price / 1.23) / 2 END, 4) END,
           'summary', CASE WHEN v.consumption > 0 AND v.price > 0
             THEN format('%s %s/100 km × %s zł · VAT odliczony w %s%%', private.pl_number(v.consumption),
                         CASE WHEN v.fuel_type ILIKE 'elektr%' THEN 'kWh' ELSE 'l' END, private.pl_money(v.price),
                         CASE WHEN v.full_vat THEN '100' ELSE '50' END)
             ELSE 'Brak spalania na karcie auta albo ceny paliwa z tankowań — wpisz kwotę.' END)
         ORDER BY g.vehicle_id IS NULL, v.label), '[]'::jsonb)
    INTO v_vehicles FROM veh v LEFT JOIN logi g ON g.vehicle_id = v.id;

  RETURN jsonb_build_object(
    'month', private.pl_month_label(v_day), 'norm_hours', v_norm,
    'cit_rate', v_settings->'cit_rate', 'dividend_rate', v_settings->'dividend_rate',
    'employees', v_employees, 'vehicles', v_vehicles);
END $function$;

REVOKE ALL ON FUNCTION private.month_norm_hours(date), private.event_cost_cash_default(text, text, text), private.pl_month_label(date),
  private.settlement_pay_cost(jsonb, date), private.event_settlement_crew_lines(uuid), private.event_settlement_auto_lines(uuid)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.event_settlement_cost_presets(uuid), public.event_settlement_pay_cost(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.event_settlement_cost_presets(uuid), public.event_settlement_pay_cost(uuid, jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.event_settlement_cost_presets(uuid) IS
  'Podsumowanie eventu → „Nowa pozycja”: pracownicy z zasadą wynagrodzenia i kosztem firmy za godzinę (miesiąc eventu), pojazdy z kosztem paliwa za km. docs/event-settlement-costs.md.';
COMMENT ON FUNCTION public.event_settlement_pay_cost(uuid, jsonb) IS
  'Podsumowanie eventu → „Nowa pozycja” → Ekipa: koszt firmy dla wpisanej zasady wynagrodzenia (miesiąc eventu). docs/event-settlement-costs.md.';
