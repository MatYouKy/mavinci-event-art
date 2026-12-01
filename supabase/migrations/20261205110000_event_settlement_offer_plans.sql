-- Podsumowanie eventu: ekipa z czasu pracy, transport z logistyki zamiast planu z oferty (docs/event-settlement-costs.md → „Plan
-- z oferty a dane rzeczywiste”).
--
-- Przy akceptacji oferty `import_costs_from_accepted_offer` zapisuje w kosztach eventu koszty z oferty: obsadę produktów
-- (np. „DJ — DJ Eventowy — Premium”, kategoria Personel), transport i logistykę oraz koszt produktów. Podsumowanie liczyło je
-- jak zwykłe koszty bezpośrednie, więc obok ekipy z czasu pracy i paliwa z logistyki wciąż widać było plan z oferty
-- (i oba liczyły się naraz albo plan zasłaniał brak danych). Teraz:
-- 1. Koszty z oferty mają opis „Plan z oferty OF/…”, netto bez potwierdzania (to kwoty netto z oferty), obsada — w sekcji Ekipa.
-- 2. Plan obsady wyłącza się sam, gdy koszt ekipy jest znany z czasu pracy / umów w Personelu (pozycje „Ekipa” > 0 zł);
--    gdy czas pracy jest, ale bez stawki — plan zostaje z podpowiedzią, żeby uzupełnić wynagrodzenie.
-- 3. Plan transportu i logistyki wyłącza się sam, gdy są koszty z zakładki Logistyka (paliwo, opłaty drogowe, wynajem > 0 zł).
--    Każdy plan można włączyć z powrotem z powodem (np. obsada przez zewnętrznego wykonawcę bez zlecenia).
-- 4. Każda osoba z ekipy eventu jest widoczna w podsumowaniu — także bez czasu pracy, planu etapów i stawki (0 zł
--    z podpowiedzią, liczy się do ostrzeżenia „Ekipa bez stawki”); pensja miesięczna bez czasu — wyłączona (koszt stały).
--
-- Zabezpieczenie: funkcje są podmieniane w całości tylko na wersji z 20261204110000_event_settlement_auto_costs.sql
-- (albo już tej z tej migracji — ponowne uruchomienie).

DO $guard$
DECLARE r record; v_md5 text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private', 'event_settlement_auto_lines', '05fc05b04d758092df881926997dea1c', '850b2449cd183044ce27dd353c7c0cd7'),
    ('private', 'event_settlement_crew_lines', 'd9b7186a6557500486cf7402e8f9837b', '81e2fcc085cd9cd19b4fd92cbf320275')
  ) AS x(schema_name, fn, before_md5, after_md5) LOOP
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = r.schema_name AND p.proname = r.fn;
    IF v_md5 IS NULL OR v_md5 NOT IN (r.before_md5, r.after_md5) THEN
      RAISE EXCEPTION 'Funkcja %.% różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
        r.schema_name, r.fn, coalesce(v_md5, 'brak');
    END IF;
  END LOOP;
END $guard$;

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
                -- Bez czasu, planu i stawki też widać osobę w ekipie (0 zł), żeby brak danych nie znikał z podsumowania.
                WHEN j.plan_rate > 0 AND j.plan_basis = 'monthly' THEN 'idle_monthly'
                ELSE 'empty'
           END AS mode
      FROM judged j
  )
  SELECT 'team'::text, m.person_key, 'cost'::text, 'team'::text, 'Ekipa: ' || m.person_name,
         concat_ws(' · ',
           CASE WHEN m.mode IN ('nothing', 'idle_monthly', 'empty') THEN 'brak czasu pracy i planu etapów' END,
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
         m.mode NOT IN ('monthly', 'plan_monthly', 'idle_monthly'),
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
           WHEN 'idle_monthly' THEN 'Wynagrodzenie miesięczne — koszt stały firmy, domyślnie poza eventem. Brak czasu pracy w tym evencie.'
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
           nullif(btrim(o.offer_number), '') AS offer_number
      FROM public.event_costs ec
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
         CASE WHEN p.plan_kind = 'crew' AND a.crew_known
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
         CASE WHEN p.plan_kind = 'crew' THEN 69 ELSE l.sort_order END,
         l.group_id, l.ref_partner, l.ref_contact, l.ref_employee, l.precedes
    FROM lines l
    CROSS JOIN actual a
    LEFT JOIN planned p ON l.source_type = 'event_cost' AND p.id = l.source_id;
$function$;

REVOKE ALL ON FUNCTION private.event_settlement_crew_lines(uuid), private.event_settlement_auto_lines(uuid) FROM PUBLIC, anon, authenticated;
