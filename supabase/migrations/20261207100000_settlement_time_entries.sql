-- Podsumowanie eventu → „Nowa pozycja” → Pracownik: czas pracy osoby wokół eventu.
--   • event_settlement_time_entries — wpisy czasu pracy z dnia przed eventem, dni eventu i dnia po nim: ile osoba ma wpisane
--     w czas pracy i ile z tego przypada na event (wpisy powiązane z eventem + część wpisów bez eventu w godzinach eventu —
--     tak samo liczy pozycja „Ekipa: …”, private.event_settlement_crew_lines);
--   • event_settlement_link_time_entry — powiązanie wpisu z eventem albo odpięcie (time_entries.event_id), zwraca podsumowanie;
--   • event_settlement_save_pay_profile — zasada wpisana w formularzu (stawka godzinowa / pensja miesięczna) zapisana jako
--     wynagrodzenie w karcie pracownika (Umowy i rozliczenia, save_employee_compensation), zwraca podsumowanie.
-- Opis: docs/event-settlement-costs.md → „Czas pracy wokół eventu”.
--
-- Uprawnienia: podsumowanie wypełnia sprzedawca eventu, finanse albo administrator (event_settlement_can_fill). Wpisy czasu
-- innej osoby widzi kadra / ewidencja czasu (private.can_read_employee_time) — osoba z ekipy eventu jest widoczna także dla
-- sprzedawcy (jej godziny i tak liczy pozycja „Ekipa”), ale bez tytułów i opisów wpisów. Wiązanie — tylko w szkicu podsumowania;
-- reguły czasu pracy (rozliczony okres, umowy w Personelu) pilnują jak dotąd triggery time_entries.

-- Okno pracy osoby w evencie: jej etapy (przypisania), inaczej etapy eventu, inaczej dni eventu — jak `win` w crew_lines.
CREATE OR REPLACE FUNCTION private.event_settlement_person_window(p_event_id uuid, p_employee_id uuid)
RETURNS tstzmultirange
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(
    (SELECT range_agg(tstzrange(x.s, x.e, '[)'))
       FROM (SELECT coalesce(a.assignment_start, a.phase_work_start, ph.start_time) AS s,
                    coalesce(a.assignment_end, a.phase_work_end, ph.end_time) AS e
               FROM public.event_phase_assignments a JOIN public.event_phases ph ON ph.id = a.phase_id
              WHERE ph.event_id = p_event_id AND a.employee_id = p_employee_id AND a.invitation_status = 'accepted') x
      WHERE x.s < x.e),
    (SELECT tstzmultirange(tstzrange(min(ph.start_time), max(ph.end_time), '[)'))
       FROM public.event_phases ph WHERE ph.event_id = p_event_id AND ph.start_time < ph.end_time HAVING count(*) > 0),
    (SELECT tstzmultirange(tstzrange(date_trunc('day', e.event_date AT TIME ZONE 'Europe/Warsaw') AT TIME ZONE 'Europe/Warsaw',
                                     (date_trunc('day', coalesce(e.event_end_date, e.event_date) AT TIME ZONE 'Europe/Warsaw') + interval '1 day')
                                       AT TIME ZONE 'Europe/Warsaw', '[)'))
       FROM public.events e
      WHERE e.id = p_event_id AND e.event_date IS NOT NULL AND coalesce(e.event_end_date, e.event_date) >= e.event_date),
    '{}'::tstzmultirange);
$function$;

-- Osoba w ekipie eventu — jak `crew` w crew_lines (przypisanie, etap albo wpis czasu powiązany z eventem).
CREATE OR REPLACE FUNCTION private.event_settlement_in_crew(p_event_id uuid, p_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.employee_assignments a
                  WHERE a.event_id = p_event_id AND a.employee_id = p_employee_id AND a.status = 'accepted')
      OR EXISTS (SELECT 1 FROM public.event_phase_assignments a JOIN public.event_phases ph ON ph.id = a.phase_id
                  WHERE ph.event_id = p_event_id AND a.employee_id = p_employee_id AND a.invitation_status = 'accepted')
      OR EXISTS (SELECT 1 FROM public.time_entries t WHERE t.event_id = p_event_id AND t.employee_id = p_employee_id);
$function$;

-- Dni wokół eventu: od dnia przed pierwszym dniem eventu do dnia po ostatnim (czas polski; najwyżej 31 dni eventu).
CREATE OR REPLACE FUNCTION private.event_settlement_days(p_event_id uuid, OUT first_day date, OUT last_day date,
                                                         OUT event_first date, OUT event_last date)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  SELECT (coalesce(e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date,
         (coalesce(e.event_end_date, e.event_date, now()) AT TIME ZONE 'Europe/Warsaw')::date
    INTO event_first, event_last
    FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono eventu.' USING ERRCODE = 'P0002'; END IF;
  IF event_last < event_first THEN event_last := event_first; END IF;
  IF event_last - event_first > 31 THEN event_last := event_first + 31; END IF;
  first_day := event_first - 1;
  last_day := event_last + 1;
END $function$;

CREATE OR REPLACE FUNCTION public.event_settlement_time_entries(p_event_id uuid, p_employee_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  d record; v_from timestamptz; v_to timestamptz; v_window tstzmultirange; v_crew boolean; v_details boolean;
  v_settled timestamptz; v_entries jsonb; v_pay_manage boolean := coalesce(public.compensation_can_access(true), false);
  v_profile public.employee_compensation;
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee_id) THEN
    RAISE EXCEPTION 'Nie znaleziono pracownika.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO d FROM private.event_settlement_days(p_event_id);
  v_crew := private.event_settlement_in_crew(p_event_id, p_employee_id);
  v_details := coalesce(private.can_read_employee_time(p_employee_id), false);
  IF NOT (v_details OR v_crew) THEN
    RAISE EXCEPTION 'Czas pracy tej osoby widzi kadra, administrator albo osoba z dostępem do ewidencji czasu. Osoba z ekipy eventu jest widoczna dla sprzedawcy.'
      USING ERRCODE = '42501';
  END IF;
  v_from := d.first_day::timestamp AT TIME ZONE 'Europe/Warsaw';
  v_to := (d.last_day + 1)::timestamp AT TIME ZONE 'Europe/Warsaw';
  v_window := private.event_settlement_person_window(p_event_id, p_employee_id);
  v_settled := private.time_entry_settled_until(p_employee_id);

  WITH te_rows AS (
    SELECT t.id, t.start_time, t.end_time, t.title, t.description, t.event_id,
           extract(epoch FROM (t.end_time - t.start_time)) / 60 AS minutes,
           (SELECT coalesce(sum(extract(epoch FROM (upper(r) - lower(r)))), 0) / 60
              FROM unnest(v_window * tstzmultirange(tstzrange(t.start_time, t.end_time, '[)'))) r) AS window_minutes,
           (v_settled IS NOT NULL AND t.start_time < v_settled) AS settled,
           pc.event_id IS NOT NULL AS contract_event
      FROM public.time_entries t
      LEFT JOIN public.personnel_contracts pc ON pc.id = t.personnel_contract_id
     WHERE t.employee_id = p_employee_id AND t.end_time IS NOT NULL AND t.end_time > t.start_time
       AND t.start_time < v_to AND t.end_time > v_from
       -- Wpisy z umów do zleceń podwykonawców liczy pozycja zlecenia — nie ma ich tu, jak w crew_lines.
       AND pc.subcontractor_task_id IS NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'start_time', r.start_time, 'end_time', r.end_time,
           'day', (r.start_time AT TIME ZONE 'Europe/Warsaw')::date,
           'minutes', round(r.minutes),
           'title', CASE WHEN v_details THEN nullif(btrim(r.title), '') END,
           'description', CASE WHEN v_details THEN left(nullif(btrim(r.description), ''), 300) END,
           'linked', r.event_id IS NOT DISTINCT FROM p_event_id,
           'other_event', r.event_id IS NOT NULL AND r.event_id IS DISTINCT FROM p_event_id,
           'other_event_name', CASE WHEN r.event_id IS NOT NULL AND r.event_id IS DISTINCT FROM p_event_id
                                     AND public.can_view_event_area(r.event_id, 'operations')
                                    THEN (SELECT ev.name FROM public.events ev WHERE ev.id = r.event_id) END,
           -- Na ten event: cały wpis powiązany z eventem; wpis bez eventu — część w godzinach eventu.
           'event_minutes', round(CASE WHEN r.event_id IS NOT DISTINCT FROM p_event_id THEN r.minutes
                                       WHEN r.event_id IS NULL THEN r.window_minutes ELSE 0 END),
           'window_minutes', round(CASE WHEN r.event_id IS NULL THEN r.window_minutes ELSE 0 END),
           'locked', r.settled OR r.contract_event,
           'locked_reason', CASE WHEN r.settled THEN 'Okres czasu pracy jest rozliczony — najpierw cofnij rozliczenie w Czasie pracy.'
                                 WHEN r.contract_event THEN 'Wpis należy do umowy na konkretną realizację w Personelu — jego event ustawia umowa.' END
         ) ORDER BY r.start_time), '[]'::jsonb)
    INTO v_entries FROM te_rows r;

  IF v_pay_manage THEN
    SELECT * INTO v_profile FROM public.employee_compensation p WHERE p.employee_id = p_employee_id;
  END IF;

  RETURN jsonb_build_object(
    'first_day', d.first_day, 'last_day', d.last_day, 'event_first', d.event_first, 'event_last', d.event_last,
    'in_crew', v_crew, 'details', v_details, 'can_link', private.event_settlement_can_edit(p_event_id),
    'settled_until', v_settled,
    'total_minutes', (SELECT coalesce(sum((x->>'minutes')::numeric), 0) FROM jsonb_array_elements(v_entries) x),
    'event_minutes', (SELECT coalesce(sum((x->>'event_minutes')::numeric), 0) FROM jsonb_array_elements(v_entries) x),
    'entries', v_entries,
    'can_save_profile', v_pay_manage,
    'profile', CASE WHEN v_pay_manage AND v_profile.employee_id IS NOT NULL
                    THEN jsonb_build_object('pay_basis', v_profile.pay_basis, 'updated_at', v_profile.updated_at) END);
END $function$;

CREATE OR REPLACE FUNCTION public.event_settlement_link_time_entry(p_event_id uuid, p_entry_id uuid, p_link boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t public.time_entries%ROWTYPE; d record; v_from timestamptz; v_to timestamptz;
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.lock_event_settlement(p_event_id);
  IF NOT private.event_settlement_can_edit(p_event_id) THEN
    RAISE EXCEPTION 'Czas pracy wiąże się z eventem, gdy podsumowanie jest w szkicu — najpierw cofnij je do szkicu.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.time_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono wpisu czasu pracy.' USING ERRCODE = 'P0002'; END IF;
  IF NOT (coalesce(private.can_read_employee_time(t.employee_id), false) OR private.event_settlement_in_crew(p_event_id, t.employee_id)) THEN
    RAISE EXCEPTION 'Czas pracy tej osoby wiąże kadra, administrator albo osoba z dostępem do ewidencji czasu.' USING ERRCODE = '42501';
  END IF;
  IF t.end_time IS NULL THEN
    RAISE EXCEPTION 'Wpis jeszcze trwa — zakończ licznik, zanim powiążesz go z eventem.';
  END IF;
  SELECT * INTO d FROM private.event_settlement_days(p_event_id);
  v_from := d.first_day::timestamp AT TIME ZONE 'Europe/Warsaw';
  v_to := (d.last_day + 1)::timestamp AT TIME ZONE 'Europe/Warsaw';
  IF NOT (t.start_time < v_to AND t.end_time > v_from) THEN
    RAISE EXCEPTION 'Wpis jest poza dniami eventu (od dnia przed do dnia po evencie).';
  END IF;
  IF p_link THEN
    IF t.event_id IS NOT NULL AND t.event_id <> p_event_id THEN
      RAISE EXCEPTION 'Wpis jest już powiązany z innym eventem — zmień to w Czasie pracy.';
    END IF;
    IF t.event_id IS NULL THEN
      UPDATE public.time_entries SET event_id = p_event_id WHERE id = t.id;
    END IF;
  ELSE
    IF t.event_id IS DISTINCT FROM p_event_id THEN
      RAISE EXCEPTION 'Ten wpis nie jest powiązany z tym eventem.';
    END IF;
    UPDATE public.time_entries SET event_id = NULL WHERE id = t.id;
  END IF;
  PERFORM private.refresh_event_commissions(p_event_id);
  RETURN public.get_event_settlement(p_event_id);
END $function$;

CREATE OR REPLACE FUNCTION public.event_settlement_save_pay_profile(p_event_id uuid, p_employee_id uuid, p_pay jsonb,
                                                                    p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_basis text := p_pay->>'pay_basis'; v_amount numeric; v_kind text; v_funding text;
BEGIN
  IF NOT private.event_settlement_can_fill(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie zmienia osoba sprzedająca event, finanse lub administrator.' USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce(public.compensation_can_access(true), false) THEN
    RAISE EXCEPTION 'Wynagrodzenie w karcie pracownika zapisuje administrator albo osoba z uprawnieniem do zarządzania Personelem.' USING ERRCODE = '42501';
  END IF;
  IF v_basis IS NULL OR v_basis NOT IN ('hourly', 'monthly') THEN
    RAISE EXCEPTION 'W karcie pracownika zapiszesz stawkę godzinową albo pensję miesięczną — ryczałt dotyczy jednego eventu.';
  END IF;
  BEGIN v_amount := (p_pay->>'amount')::numeric; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa kwota wynagrodzenia.'; END;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount >= 10000000 THEN RAISE EXCEPTION 'Podaj kwotę wynagrodzenia.'; END IF;
  v_kind := CASE WHEN p_pay->>'contract_kind' IN ('employment', 'mandate') THEN p_pay->>'contract_kind' ELSE 'other' END;
  v_funding := CASE WHEN p_pay->>'funding_source' = 'dividend' THEN 'dividend' ELSE 'company' END;
  -- Jak `settlementPayInput`: gotówka z zysku — na rękę (netto), umowa — netto albo brutto, faktura / rachunek — netto.
  PERFORM public.save_employee_compensation(p_employee_id, jsonb_build_object(
    'pay_basis', v_basis,
    'rate_basis', CASE WHEN v_kind IN ('employment', 'mandate') AND p_pay->>'rate_basis' = 'gross' THEN 'gross' ELSE 'net' END,
    'hourly_rate', CASE WHEN v_basis = 'hourly' THEN v_amount ELSE 0 END,
    'monthly_salary', CASE WHEN v_basis = 'monthly' THEN v_amount ELSE 0 END,
    'contract_kind', v_kind,
    'payment_method', CASE WHEN v_funding = 'dividend' OR p_pay->>'payment_method' = 'cash' THEN 'cash' ELSE 'bank' END,
    'funding_source', v_funding), p_expected_updated_at);
  PERFORM private.refresh_event_commissions(p_event_id);
  RETURN public.get_event_settlement(p_event_id);
END $function$;

REVOKE ALL ON FUNCTION private.event_settlement_person_window(uuid, uuid), private.event_settlement_in_crew(uuid, uuid),
  private.event_settlement_days(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.event_settlement_time_entries(uuid, uuid), public.event_settlement_link_time_entry(uuid, uuid, boolean),
  public.event_settlement_save_pay_profile(uuid, uuid, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.event_settlement_time_entries(uuid, uuid), public.event_settlement_link_time_entry(uuid, uuid, boolean),
  public.event_settlement_save_pay_profile(uuid, uuid, jsonb, timestamptz) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
