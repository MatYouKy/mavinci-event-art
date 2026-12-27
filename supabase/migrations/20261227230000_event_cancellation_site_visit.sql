-- Wydarzenie: anulowanie jako proces (u574) i wizja lokalna (u575). Opis: docs/event-cancellation.md, docs/event-site-visit.md.
--
-- Anulowanie: zamiast zwykłej zmiany statusu — „Anuluj wydarzenie” z powodem i decyzją o kosztach anulowania (umowa: bez
-- kosztów / zatrzymanie zaliczki / koszt anulowania netto / do decyzji administratora). Funkcja `cancel_event` w jednej
-- transakcji: status „anulowane”, auta i zlecenia podwykonawców anulowane, ekipa zwolniona z etapów i zespołu (lista zostaje
-- w zapisie anulowania), niezapłacone pozycje harmonogramu płatności „odstąpione”, powiadomienie zespołu, kierowców, kierownika,
-- magazynu i sprzedawcy; administrator dostaje zadanie decyzji / faktury za anulowanie. Kroki realizacji archiwizuje
-- dotychczasowy `sync_event_steps`, rezerwacje sprzętu zwalniają funkcje dostępności (pomijają anulowane wydarzenia).
-- Bezpośrednia zmiana statusu na „anulowane” i z „anulowane” (CRM, aplikacje) jest zablokowana — przywraca administrator
-- (`restore_cancelled_event`). Kwota kosztu anulowania tylko dla obszaru „kwoty” (`values`, docs/event-access.md).
--
-- Wizja lokalna: opcjonalny zapis przy wydarzeniu — data, kto był, kluczowe informacje, prąd, wjazd i rozładunek, godziny
-- montażu, wymiary (etykieta + wartość), problemy (informacja / uwaga / blokuje) i zdjęcia (bucket `event-files`, ścieżka
-- `<event>/site-visit/<wizja>/…`). Obszar „realizacja” (`operations`). Zapis: osoby zarządzające wydarzeniem, kierownik
-- realizacji, prowadzący i magazyn. Nowy problem „blokuje” → powiadomienie sprzedawcy i kierownika.

-- ═════════════════════════════ Anulowanie ═════════════════════════════

CREATE TABLE IF NOT EXISTS public.event_cancellations (
  event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  previous_status text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN ('client_resigned', 'no_deposit', 'date_change', 'force_majeure', 'internal', 'other')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 2000),
  fee_mode text NOT NULL DEFAULT 'undecided' CHECK (fee_mode IN ('undecided', 'none', 'keep_deposit', 'fee')),
  fee_net numeric(12, 2) CHECK (fee_net IS NULL OR fee_net > 0),
  fee_note text CHECK (fee_note IS NULL OR char_length(fee_note) <= 2000),
  fee_decided_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  fee_decided_at timestamptz,
  equipment_out boolean NOT NULL DEFAULT false,
  released jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(released) = 'object'),
  cancelled_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  cancelled_at timestamptz NOT NULL DEFAULT now(),
  restored_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  restored_at timestamptz,
  restore_reason text CHECK (restore_reason IS NULL OR char_length(restore_reason) <= 2000),
  CONSTRAINT event_cancellations_fee_amount CHECK ((fee_mode = 'fee') = (fee_net IS NOT NULL))
);

COMMENT ON TABLE public.event_cancellations IS
  'Anulowanie wydarzenia (u574): powód, decyzja o kosztach, co zwolniono. Odczyt i zapis przez get_event_cancellation / cancel_event / set_event_cancellation_fee / restore_cancelled_event.';

ALTER TABLE public.event_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_cancellations FROM anon, authenticated;
GRANT SELECT ON public.event_cancellations TO authenticated;
DROP POLICY IF EXISTS event_cancellations_admin_read ON public.event_cancellations;
CREATE POLICY event_cancellations_admin_read ON public.event_cancellations FOR SELECT TO authenticated
  USING (public.current_employee_is_admin());

-- Status „anulowane” ustawia i zdejmuje tylko proces anulowania / przywrócenia.
CREATE OR REPLACE FUNCTION private.guard_event_cancel_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF (NEW.status::text = 'cancelled') IS DISTINCT FROM (OLD.status::text = 'cancelled')
     AND coalesce(current_setting('mavinci.event_cancel', true), '') <> 'on'
     AND coalesce(auth.role(), '') = 'authenticated' THEN
    IF NEW.status::text = 'cancelled' THEN
      RAISE EXCEPTION 'Wydarzenie anuluj przyciskiem „Anuluj wydarzenie” — z powodem i decyzją o kosztach anulowania.' USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'Anulowane wydarzenie przywraca administrator przyciskiem „Przywróć wydarzenie”.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS a_guard_event_cancel_status ON public.events;
CREATE TRIGGER a_guard_event_cancel_status BEFORE UPDATE OF status ON public.events
  FOR EACH ROW EXECUTE FUNCTION private.guard_event_cancel_status();

-- Co anulowanie zwolni / zwolniło: ekipa, auta, podwykonawcy, sprzęt poza magazynem, umowa, faktury, harmonogram płatności.
CREATE OR REPLACE FUNCTION private.event_cancellation_snapshot(p_event uuid, p_values boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public'
AS $$
  WITH ev AS (SELECT * FROM public.events WHERE id = p_event)
  SELECT jsonb_build_object(
    'team', coalesce((
      SELECT jsonb_agg(jsonb_build_object('employee_id', a.employee_id, 'name', coalesce(nullif(e.name, ''), e.email, 'Pracownik'),
               'role', a.role, 'status', a.status) ORDER BY e.name)
        FROM public.employee_assignments a
        JOIN public.employees e ON e.id = a.employee_id
        JOIN ev ON ev.id = a.event_id
       WHERE a.event_id = p_event AND ev.created_by IS DISTINCT FROM e.id AND ev.created_by IS DISTINCT FROM e.auth_user_id), '[]'::jsonb),
    'phase_assignments', (SELECT count(*) FROM public.event_phase_assignments pa JOIN public.event_phases p ON p.id = pa.phase_id
                           WHERE p.event_id = p_event),
    'vehicles', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'name', CASE WHEN v.is_external THEN coalesce(nullif(v.external_company_name, ''), 'Auto zewnętrzne')
                            ELSE coalesce(nullif(vh.name, ''), concat_ws(' ', vh.brand, vh.model), 'Auto') END,
               'registration', vh.registration_number, 'driver', d.name, 'external', coalesce(v.is_external, false)))
        FROM public.event_vehicles v
        LEFT JOIN public.vehicles vh ON vh.id = v.vehicle_id
        LEFT JOIN public.employees d ON d.id = v.driver_id
       WHERE v.event_id = p_event AND coalesce(v.status, 'planned') NOT IN ('completed', 'cancelled')), '[]'::jsonb),
    'subcontractors', coalesce((
      SELECT jsonb_agg(jsonb_build_object('company', s.company_name, 'contact', s.contact_person, 'phone', s.phone,
               'email', s.email, 'task', t.task_name))
        FROM public.subcontractor_tasks t
        LEFT JOIN public.subcontractors s ON s.id = t.subcontractor_id
       WHERE t.event_id = p_event AND coalesce(t.status, 'planned') IN ('planned', 'in_progress')), '[]'::jsonb),
    'equipment_out', EXISTS (SELECT 1 FROM public.event_equipment_checklists c
                              WHERE c.event_id = p_event AND c.dispatch_confirmed_at IS NOT NULL AND c.return_confirmed_at IS NULL),
    'contract_signed', EXISTS (SELECT 1 FROM public.contracts k WHERE k.event_id = p_event
                                AND k.status::text IN ('signed_by_client', 'signed_returned', 'signed', 'accepted'))
                       OR coalesce((SELECT ev.contract_status FROM ev) IN ('signed_client', 'signed_returned'), false),
    'invoices', (SELECT count(*) FROM public.invoices i WHERE i.event_id = p_event
                  AND coalesce(i.status, '') NOT IN ('draft', 'cancelled')),
    'deposit_paid', CASE WHEN p_values THEN (SELECT coalesce(sum(m.amount), 0) FROM public.event_payment_milestones m
                                             WHERE m.event_id = p_event AND m.status = 'paid') END,
    'milestones_open', (SELECT count(*) FROM public.event_payment_milestones m
                         WHERE m.event_id = p_event AND m.status IN ('planned', 'overdue'))
  );
$$;

REVOKE ALL ON FUNCTION private.event_cancellation_snapshot(uuid, boolean) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_event_cancellation(p_event uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  ev record;
  c public.event_cancellations%ROWTYPE;
  vals boolean;
  manage boolean;
  admin boolean;
  record_json jsonb;
BEGIN
  IF p_event IS NULL OR NOT public.can_view_event_area(p_event, 'operations') THEN
    RAISE EXCEPTION 'Nie masz dostępu do tego wydarzenia.' USING ERRCODE = '42501';
  END IF;
  SELECT id, status::text AS status INTO ev FROM public.events WHERE id = p_event;
  SELECT * INTO c FROM public.event_cancellations WHERE event_id = p_event;
  vals := public.can_view_event_area(p_event, 'values');
  manage := public.current_employee_can_manage_event(p_event);
  admin := public.current_employee_is_admin();
  IF c.event_id IS NOT NULL THEN
    record_json := jsonb_build_object(
      'previous_status', c.previous_status, 'reason_code', c.reason_code, 'reason', c.reason,
      'fee_mode', CASE WHEN vals THEN c.fee_mode END,
      'fee_net', CASE WHEN vals THEN c.fee_net END,
      'fee_note', CASE WHEN vals THEN c.fee_note END,
      'fee_decided', c.fee_mode <> 'undecided',
      'fee_decided_by', (SELECT name FROM public.employees WHERE id = c.fee_decided_by), 'fee_decided_at', c.fee_decided_at,
      'equipment_out', c.equipment_out,
      'released', CASE WHEN vals THEN c.released ELSE c.released - 'deposit_paid' END,
      'cancelled_by', (SELECT name FROM public.employees WHERE id = c.cancelled_by), 'cancelled_at', c.cancelled_at,
      'restored_by', (SELECT name FROM public.employees WHERE id = c.restored_by), 'restored_at', c.restored_at,
      'restore_reason', c.restore_reason);
  END IF;
  RETURN jsonb_build_object(
    'event_id', p_event,
    'status', ev.status,
    'cancelled', ev.status = 'cancelled',
    'can_cancel', manage AND ev.status NOT IN ('cancelled', 'invoiced', 'settled'),
    'blocked', CASE WHEN ev.status IN ('invoiced', 'settled')
                    THEN 'Wydarzenie jest zafakturowane albo rozliczone — anulowanie wymaga korekty faktury i ponownego otwarcia rozliczenia.' END,
    'can_decide_fee', vals AND (admin OR manage),
    'can_restore', admin AND ev.status = 'cancelled',
    'preview', CASE WHEN ev.status <> 'cancelled' THEN private.event_cancellation_snapshot(p_event, vals) END,
    'record', record_json);
END $$;

REVOKE ALL ON FUNCTION public.get_event_cancellation(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_event_cancellation(uuid) TO authenticated;

-- Powiadomienie o anulowaniu / decyzji (jedno na osobę).
CREATE OR REPLACE FUNCTION private.notify_event_cancellation(p_event uuid, p_title text, p_message text, p_recipients uuid[], p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE nid uuid;
BEGIN
  IF coalesce(array_length(p_recipients, 1), 0) = 0 THEN RETURN; END IF;
  INSERT INTO public.notifications (category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
  VALUES ('event', p_title, p_message, 'warning', 'event', p_event::text, '/crm/events/' || p_event || '?tab=overview',
          jsonb_build_object('kind', p_kind, 'event_id', p_event, 'initial_tab', 'details'))
  RETURNING id INTO nid;
  INSERT INTO public.notification_recipients (notification_id, user_id)
  SELECT DISTINCT nid, e.id FROM public.employees e
   WHERE e.id = ANY (p_recipients) AND coalesce(e.is_active, true)
  ON CONFLICT DO NOTHING;
END $$;

REVOKE ALL ON FUNCTION private.notify_event_cancellation(uuid, text, text, uuid[], text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cancel_event(
  p_event uuid, p_reason_code text, p_reason text,
  p_fee_mode text DEFAULT 'undecided', p_fee_net numeric DEFAULT NULL, p_fee_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  actor uuid := public.current_employee_id();
  ev record;
  vals boolean;
  snap jsonb;
  mode text := coalesce(nullif(p_fee_mode, ''), 'undecided');
  net numeric := p_fee_net;
  note text := nullif(btrim(coalesce(p_fee_note, '')), '');
  v_reason text := btrim(coalesce(p_reason, ''));
  people uuid[];
  admins uuid[];
  manager uuid;
  when_text text;
  label text;
BEGIN
  IF actor IS NULL OR p_event IS NULL OR NOT public.current_employee_can_manage_event(p_event) THEN
    RAISE EXCEPTION 'Nie masz uprawnień do anulowania tego wydarzenia.' USING ERRCODE = '42501';
  END IF;
  SELECT id, name, status::text AS status, created_by, event_date INTO ev FROM public.events WHERE id = p_event FOR UPDATE;
  IF ev.status = 'cancelled' THEN RAISE EXCEPTION 'Wydarzenie jest już anulowane.' USING ERRCODE = '22023'; END IF;
  IF ev.status IN ('invoiced', 'settled') THEN
    RAISE EXCEPTION 'Wydarzenie jest zafakturowane albo rozliczone — anulowanie wymaga korekty faktury i ponownego otwarcia rozliczenia.' USING ERRCODE = '22023';
  END IF;
  IF p_reason_code IS NULL OR p_reason_code NOT IN ('client_resigned', 'no_deposit', 'date_change', 'force_majeure', 'internal', 'other') THEN
    RAISE EXCEPTION 'Wybierz powód anulowania.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_reason) < 5 THEN RAISE EXCEPTION 'Opisz powód anulowania (co najmniej 5 znaków).' USING ERRCODE = '22023'; END IF;
  vals := public.can_view_event_area(p_event, 'values');
  IF NOT vals THEN
    mode := 'undecided'; net := NULL; note := NULL;
  ELSIF mode NOT IN ('undecided', 'none', 'keep_deposit', 'fee') THEN
    RAISE EXCEPTION 'Nieznana decyzja o kosztach anulowania.' USING ERRCODE = '22023';
  ELSIF mode = 'fee' AND (net IS NULL OR net <= 0) THEN
    RAISE EXCEPTION 'Podaj koszt anulowania netto (większy od zera).' USING ERRCODE = '22023';
  ELSIF mode <> 'fee' THEN
    net := NULL;
  END IF;

  snap := private.event_cancellation_snapshot(p_event, true);
  manager := public.event_step_assignee(p_event, 'manager');
  -- Odbiorcy zanim zwolnimy ekipę: zespół, etapy, kierowcy, kierownik, magazyn, autor wydarzenia.
  SELECT array_agg(DISTINCT x) INTO people FROM (
    SELECT a.employee_id AS x FROM public.employee_assignments a WHERE a.event_id = p_event
    UNION SELECT pa.employee_id FROM public.event_phase_assignments pa JOIN public.event_phases p ON p.id = pa.phase_id WHERE p.event_id = p_event
    UNION SELECT v.driver_id FROM public.event_vehicles v WHERE v.event_id = p_event AND v.driver_id IS NOT NULL
    UNION SELECT h.accepted_by FROM public.event_warehouse_handoffs h WHERE h.event_id = p_event AND h.accepted_by IS NOT NULL
    UNION SELECT manager WHERE manager IS NOT NULL
    UNION SELECT e.id FROM public.employees e WHERE ev.created_by IN (e.id, e.auth_user_id)
  ) q WHERE x IS NOT NULL AND x <> actor;
  SELECT array_agg(e.id) INTO admins FROM public.employees e
   WHERE coalesce(e.is_active, true) AND (e.role = 'admin' OR e.access_level = 'admin' OR 'admin' = ANY (coalesce(e.permissions, '{}')));

  PERFORM set_config('mavinci.event_cancel', 'on', true);
  UPDATE public.events SET status = 'cancelled', updated_at = now() WHERE id = p_event;
  UPDATE public.event_vehicles SET status = 'cancelled'
   WHERE event_id = p_event AND coalesce(status, 'planned') NOT IN ('completed', 'cancelled');
  UPDATE public.subcontractor_tasks SET status = 'cancelled'
   WHERE event_id = p_event AND coalesce(status, 'planned') IN ('planned', 'in_progress');
  DELETE FROM public.event_phase_assignments pa USING public.event_phases p WHERE p.id = pa.phase_id AND p.event_id = p_event;
  DELETE FROM public.employee_assignments a USING public.employees e
   WHERE a.event_id = p_event AND e.id = a.employee_id
     AND ev.created_by IS DISTINCT FROM e.id AND ev.created_by IS DISTINCT FROM e.auth_user_id;
  UPDATE public.event_payment_milestones SET status = 'waived' WHERE event_id = p_event AND status IN ('planned', 'overdue');
  PERFORM set_config('mavinci.event_cancel', '', true);

  INSERT INTO public.event_cancellations AS c (event_id, previous_status, reason_code, reason, fee_mode, fee_net, fee_note,
    fee_decided_by, fee_decided_at, equipment_out, released, cancelled_by, cancelled_at)
  VALUES (p_event, ev.status, p_reason_code, v_reason, mode, net, note,
    CASE WHEN mode <> 'undecided' THEN actor END, CASE WHEN mode <> 'undecided' THEN now() END,
    coalesce((snap->>'equipment_out')::boolean, false), snap, actor, now())
  ON CONFLICT (event_id) DO UPDATE SET previous_status = EXCLUDED.previous_status, reason_code = EXCLUDED.reason_code,
    reason = EXCLUDED.reason, fee_mode = EXCLUDED.fee_mode, fee_net = EXCLUDED.fee_net, fee_note = EXCLUDED.fee_note,
    fee_decided_by = EXCLUDED.fee_decided_by, fee_decided_at = EXCLUDED.fee_decided_at, equipment_out = EXCLUDED.equipment_out,
    released = EXCLUDED.released, cancelled_by = EXCLUDED.cancelled_by, cancelled_at = EXCLUDED.cancelled_at,
    restored_by = NULL, restored_at = NULL, restore_reason = NULL;

  when_text := coalesce(to_char(ev.event_date AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY'), 'bez daty');
  label := CASE p_reason_code WHEN 'client_resigned' THEN 'rezygnacja klienta' WHEN 'no_deposit' THEN 'brak zaliczki'
    WHEN 'date_change' THEN 'zmiana terminu poza nasz kalendarz' WHEN 'force_majeure' THEN 'siła wyższa'
    WHEN 'internal' THEN 'decyzja firmy' ELSE 'inny powód' END;
  PERFORM private.notify_event_cancellation(p_event, 'Wydarzenie anulowane',
    format('Wydarzenie „%s” (%s) zostało anulowane — %s. Jesteś zwolniony z udziału.%s', ev.name, when_text, label,
      CASE WHEN coalesce((snap->>'equipment_out')::boolean, false) THEN ' Sprzęt jest poza magazynem — magazyn przyjmuje zwrot.' ELSE '' END),
    people, 'event_cancelled');
  IF mode IN ('undecided', 'keep_deposit', 'fee') THEN
    PERFORM private.notify_event_cancellation(p_event,
      CASE mode WHEN 'undecided' THEN 'Anulowanie: decyzja o kosztach' ELSE 'Anulowanie: faktura za anulowanie' END,
      format('Wydarzenie „%s” (%s) anulowane — %s. %s', ev.name, when_text, label,
        CASE mode WHEN 'undecided' THEN 'Zdecyduj o kosztach anulowania zgodnie z umową.'
          WHEN 'keep_deposit' THEN 'Zaliczka zostaje — zamień ją na fakturę końcową za anulowanie.'
          ELSE 'Wystaw fakturę za koszty anulowania.' END),
      (SELECT array_agg(a) FROM unnest(admins) a WHERE a <> actor), 'event_cancellation_fee');
  END IF;
  RETURN public.get_event_cancellation(p_event);
END $$;

REVOKE ALL ON FUNCTION public.cancel_event(uuid, text, text, text, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cancel_event(uuid, text, text, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_event_cancellation_fee(p_event uuid, p_fee_mode text, p_fee_net numeric DEFAULT NULL, p_fee_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  actor uuid := public.current_employee_id();
  c public.event_cancellations%ROWTYPE;
  ev record;
  admins uuid[];
  net numeric := p_fee_net;
BEGIN
  IF actor IS NULL OR p_event IS NULL OR NOT public.can_view_event_area(p_event, 'values')
     OR NOT (public.current_employee_is_admin() OR public.current_employee_can_manage_event(p_event)) THEN
    RAISE EXCEPTION 'Nie masz uprawnień do decyzji o kosztach anulowania.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.event_cancellations WHERE event_id = p_event FOR UPDATE;
  SELECT id, name, status::text AS status INTO ev FROM public.events WHERE id = p_event;
  IF c.event_id IS NULL OR ev.status <> 'cancelled' THEN
    RAISE EXCEPTION 'To wydarzenie nie jest anulowane.' USING ERRCODE = '22023';
  END IF;
  IF p_fee_mode IS NULL OR p_fee_mode NOT IN ('none', 'keep_deposit', 'fee') THEN
    RAISE EXCEPTION 'Wybierz decyzję o kosztach anulowania.' USING ERRCODE = '22023';
  END IF;
  IF p_fee_mode = 'fee' AND (net IS NULL OR net <= 0) THEN
    RAISE EXCEPTION 'Podaj koszt anulowania netto (większy od zera).' USING ERRCODE = '22023';
  END IF;
  IF p_fee_mode <> 'fee' THEN net := NULL; END IF;
  UPDATE public.event_cancellations SET fee_mode = p_fee_mode, fee_net = net,
    fee_note = nullif(btrim(coalesce(p_fee_note, '')), ''), fee_decided_by = actor, fee_decided_at = now()
   WHERE event_id = p_event;
  IF p_fee_mode IN ('keep_deposit', 'fee') AND NOT public.current_employee_is_admin() THEN
    SELECT array_agg(e.id) INTO admins FROM public.employees e
     WHERE coalesce(e.is_active, true) AND (e.role = 'admin' OR e.access_level = 'admin' OR 'admin' = ANY (coalesce(e.permissions, '{}')));
    PERFORM private.notify_event_cancellation(p_event, 'Anulowanie: faktura za anulowanie',
      format('Wydarzenie „%s”: %s', ev.name, CASE p_fee_mode WHEN 'keep_deposit'
        THEN 'zaliczka zostaje — zamień ją na fakturę końcową za anulowanie.' ELSE 'wystaw fakturę za koszty anulowania.' END),
      admins, 'event_cancellation_fee');
  END IF;
  RETURN public.get_event_cancellation(p_event);
END $$;

REVOKE ALL ON FUNCTION public.set_event_cancellation_fee(uuid, text, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_event_cancellation_fee(uuid, text, numeric, text) TO authenticated;

-- Przywrócenie (pomyłka, klient wraca): tylko administrator. Ekipę, auta i podwykonawców planuje się od nowa —
-- lista zwolnionych zostaje w zapisie anulowania.
CREATE OR REPLACE FUNCTION public.restore_cancelled_event(p_event uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  actor uuid := public.current_employee_id();
  ev record;
  target text;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF actor IS NULL OR NOT public.current_employee_is_admin() THEN
    RAISE EXCEPTION 'Anulowane wydarzenie przywraca administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT id, status::text AS status INTO ev FROM public.events WHERE id = p_event FOR UPDATE;
  IF ev.id IS NULL OR ev.status <> 'cancelled' THEN RAISE EXCEPTION 'To wydarzenie nie jest anulowane.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_reason) < 5 THEN RAISE EXCEPTION 'Opisz, dlaczego przywracasz wydarzenie (co najmniej 5 znaków).' USING ERRCODE = '22023'; END IF;
  SELECT CASE WHEN previous_status IN ('inquiry', 'offer_to_send', 'offer_sent', 'offer_accepted', 'in_preparation',
                                        'ready_for_live', 'in_progress', 'completed') THEN previous_status ELSE 'offer_accepted' END
    INTO target FROM public.event_cancellations WHERE event_id = p_event;
  target := coalesce(target, 'offer_accepted');
  -- Stany magazynu wracają do zaakceptowanej oferty — magazyn przyjmuje realizację od nowa.
  IF target IN ('in_preparation', 'ready_for_live') THEN target := 'offer_accepted'; END IF;
  PERFORM set_config('mavinci.event_cancel', 'on', true);
  UPDATE public.events SET status = target::public.event_status, updated_at = now() WHERE id = p_event;
  PERFORM set_config('mavinci.event_cancel', '', true);
  INSERT INTO public.event_cancellations AS c (event_id, previous_status, reason_code, reason, cancelled_at, restored_by, restored_at, restore_reason)
  VALUES (p_event, target, 'other', 'Anulowane przed wdrożeniem procesu anulowania.', now(), actor, now(), v_reason)
  ON CONFLICT (event_id) DO UPDATE SET restored_by = actor, restored_at = now(), restore_reason = v_reason;
  RETURN public.get_event_cancellation(p_event);
END $$;

REVOKE ALL ON FUNCTION public.restore_cancelled_event(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.restore_cancelled_event(uuid, text) TO authenticated;

-- ═════════════════════════════ Wizja lokalna ═════════════════════════════

CREATE TABLE IF NOT EXISTS public.event_site_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  visit_date date,
  visited_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  attendees text CHECK (attendees IS NULL OR char_length(attendees) <= 500),
  key_info text CHECK (key_info IS NULL OR char_length(key_info) <= 5000),
  power text CHECK (power IS NULL OR char_length(power) <= 2000),
  access text CHECK (access IS NULL OR char_length(access) <= 2000),
  setup_window text CHECK (setup_window IS NULL OR char_length(setup_window) <= 1000),
  dimensions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(dimensions) = 'array' AND jsonb_array_length(dimensions) <= 60),
  problems jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(problems) = 'array' AND jsonb_array_length(problems) <= 60),
  photos jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) <= 40),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_site_visits_event_idx ON public.event_site_visits (event_id, visit_date DESC NULLS LAST);

COMMENT ON TABLE public.event_site_visits IS
  'Wizja lokalna (u575): kluczowe informacje, prąd, wjazd, godziny montażu, wymiary, problemy, zdjęcia. Obszar „realizacja”.';

-- Kto zapisuje wizję lokalną: zarządzający wydarzeniem, kierownik realizacji, prowadzący, magazyn.
CREATE OR REPLACE FUNCTION public.can_edit_event_site_visit(p_event uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT p_event IS NOT NULL AND NOT public.current_session_is_seller_portal() AND (
    public.current_employee_can_manage_event(p_event)
    OR public.is_realization_manager(p_event)
    OR public.can_direct_realization(p_event)
    OR public.can_receive_warehouse_event(p_event));
$$;

REVOKE ALL ON FUNCTION public.can_edit_event_site_visit(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_event_site_visit(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.event_site_visit_before_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  item jsonb;
  dims jsonb := '[]'::jsonb;
  probs jsonb := '[]'::jsonb;
  pics jsonb := '[]'::jsonb;
  prefix text := NEW.event_id::text || '/site-visit/';
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.event_id IS DISTINCT FROM OLD.event_id THEN
    RAISE EXCEPTION 'Wizji lokalnej nie przenosi się do innego wydarzenia.' USING ERRCODE = '22023';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.dimensions) LOOP
    IF jsonb_typeof(item) <> 'object' THEN RAISE EXCEPTION 'Nieprawidłowy wymiar.' USING ERRCODE = '22023'; END IF;
    CONTINUE WHEN btrim(coalesce(item->>'label', '')) = '' AND btrim(coalesce(item->>'value', '')) = '';
    dims := dims || jsonb_build_object('label', left(btrim(coalesce(item->>'label', '')), 120), 'value', left(btrim(coalesce(item->>'value', '')), 120));
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.problems) LOOP
    IF jsonb_typeof(item) <> 'object' THEN RAISE EXCEPTION 'Nieprawidłowy problem.' USING ERRCODE = '22023'; END IF;
    CONTINUE WHEN btrim(coalesce(item->>'text', '')) = '';
    probs := probs || jsonb_build_object(
      'id', coalesce(nullif(item->>'id', ''), gen_random_uuid()::text),
      'text', left(btrim(item->>'text'), 500),
      'severity', CASE WHEN item->>'severity' IN ('info', 'warning', 'blocker') THEN item->>'severity' ELSE 'warning' END,
      'resolved', coalesce((item->>'resolved')::boolean, false));
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.photos) LOOP
    IF jsonb_typeof(item) <> 'object' OR left(coalesce(item->>'path', ''), char_length(prefix)) <> prefix OR position('..' IN item->>'path') > 0 THEN
      RAISE EXCEPTION 'Zdjęcie wizji lokalnej musi być w folderze tego wydarzenia.' USING ERRCODE = '22023';
    END IF;
    pics := pics || jsonb_build_object('path', item->>'path', 'caption', nullif(left(btrim(coalesce(item->>'caption', '')), 200), ''));
  END LOOP;
  NEW.dimensions := dims;
  NEW.problems := probs;
  NEW.photos := pics;
  NEW.attendees := nullif(btrim(coalesce(NEW.attendees, '')), '');
  NEW.key_info := nullif(btrim(coalesce(NEW.key_info, '')), '');
  NEW.power := nullif(btrim(coalesce(NEW.power, '')), '');
  NEW.access := nullif(btrim(coalesce(NEW.access, '')), '');
  NEW.setup_window := nullif(btrim(coalesce(NEW.setup_window, '')), '');
  NEW.updated_by := coalesce(public.current_employee_id(), NEW.updated_by);
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(public.current_employee_id(), NEW.created_by);
    NEW.created_at := now();
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS event_site_visit_before_write ON public.event_site_visits;
CREATE TRIGGER event_site_visit_before_write BEFORE INSERT OR UPDATE ON public.event_site_visits
  FOR EACH ROW EXECUTE FUNCTION private.event_site_visit_before_write();

-- Nowy problem „blokuje” → sprzedawca i kierownik realizacji dostają powiadomienie.
CREATE OR REPLACE FUNCTION private.event_site_visit_after_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  blocker jsonb;
  old_ids text[];
BEGIN
  old_ids := CASE WHEN TG_OP = 'UPDATE' THEN ARRAY(SELECT p->>'id' FROM jsonb_array_elements(OLD.problems) p
                                                    WHERE p->>'severity' = 'blocker') ELSE '{}' END;
  FOR blocker IN SELECT p FROM jsonb_array_elements(NEW.problems) p
                  WHERE p->>'severity' = 'blocker' AND NOT coalesce((p->>'resolved')::boolean, false) AND NOT (p->>'id' = ANY (old_ids)) LOOP
    PERFORM public.notify_event_operation(NEW.event_id, 'site_visit_blocker', 'site_visit_blocker:' || (blocker->>'id'),
      'Wizja lokalna: problem blokujący', 'Wizja lokalna — problem blokujący: ' || (blocker->>'text'),
      public.event_step_assignee(NEW.event_id, 'manager'));
  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS event_site_visit_after_write ON public.event_site_visits;
CREATE TRIGGER event_site_visit_after_write AFTER INSERT OR UPDATE OF problems ON public.event_site_visits
  FOR EACH ROW EXECUTE FUNCTION private.event_site_visit_after_write();

ALTER TABLE public.event_site_visits ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_site_visits TO authenticated;
REVOKE ALL ON public.event_site_visits FROM anon;

DROP POLICY IF EXISTS event_site_visits_select ON public.event_site_visits;
CREATE POLICY event_site_visits_select ON public.event_site_visits FOR SELECT TO authenticated
  USING (public.can_view_event_area(event_id, 'operations'));
DROP POLICY IF EXISTS event_site_visits_insert ON public.event_site_visits;
CREATE POLICY event_site_visits_insert ON public.event_site_visits FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_event_site_visit(event_id));
DROP POLICY IF EXISTS event_site_visits_update ON public.event_site_visits;
CREATE POLICY event_site_visits_update ON public.event_site_visits FOR UPDATE TO authenticated
  USING (public.can_edit_event_site_visit(event_id)) WITH CHECK (public.can_edit_event_site_visit(event_id));
DROP POLICY IF EXISTS event_site_visits_delete ON public.event_site_visits;
CREATE POLICY event_site_visits_delete ON public.event_site_visits FOR DELETE TO authenticated
  USING (public.can_edit_event_site_visit(event_id));
