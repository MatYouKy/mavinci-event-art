-- Kroki realizacji — „sztafeta” (decyzje właściciela 29.11.2026; opis w projekcie: „Kroki realizacji — sztafeta”).
-- Cel: kroki to punkty kontrolne, nie dziennik — przycisk jest tylko u osoby, u której jest teraz piłka, a powiadomienia
-- przychodzą dopiero przy przekroczeniu terminu.
--   1. Terminy liczone od daty eventu: dane i umowa — 14 dni przed, przekazanie do magazynu — 10, przyjęcie w magazynie
--      i kierownik — 7, karta weselna — 21, zespół — 7, agenda — 5 (event przyjęty na krótko przed datą — dzień po
--      akceptacji). Autor eventu, sprzedawca albo administrator może ustawić własny termin kroku dla eventu
--      (event_step_deadlines, set_event_step_deadline); domyślny termin zostaje w event_steps.default_due_at.
--   2. Kolejność jak w wizardzie: przyjęcie w magazynie i wyznaczenie kierownika pojawiają się po przekazaniu eventu przez
--      sprzedawcę. „Moje kroki” pokazują krok od jego okna: formalności i przekazanie — 30 dni przed eventem, pozostałe —
--      tydzień przed terminem, rozliczenie — po evencie (wcześniej można go wykonać w karcie eventu, bez przypomnień).
--   3. Profil kroków w kategorii eventu (event_categories.step_profile): Prosty — bez magazynu i transportu; Standard;
--      Pełny — także zespół, agenda, wymagania obiektu i karta weselna. Zmiana profilu przelicza kroki eventów kategorii.
--   4. Przyjęcie w magazynie: tylko osoby z uprawnieniem „Przyjmowanie eventów w magazynie” (event_warehouse_intake);
--      dopóki nikt go nie ma — jak dotąd każdy z zarządzaniem magazynem. Administrator w wyjątkowej sytuacji przyjmuje
--      ze wskazaniem opiekuna (accept_warehouse_event_for): zapis na jego nazwisko, wskazany pracownik magazynu prowadzi
--      dalsze kroki magazynu i trafia do zespołu eventu (event_warehouse_handoffs.caretaker_id).
--   5. Powiadomienia tylko przy przekroczeniu: właściciel kroku — raz po terminie; administratorzy — gdy przyjęcie
--      w magazynie, kierownik albo „Gotowe” są po terminie, a event jest w ciągu 3 dni; magazyn — raz, gdy sprzedawca
--      przekaże event; kierownik — „Czy event się odbył?” po evencie bez zakończenia. Bez „Nowy krok”, „Termin mija
--      w ciągu doby” i bez powiadomienia całego magazynu o każdej zaakceptowanej ofercie.
--   6. Po dacie eventu kroki przygotowania wygasają (pominięte: „Wygasło po dacie eventu.”); start realizacji bez
--      potwierdzenia — kierownik kończy realizację z raportem.
-- Funkcje kroków (plan, synchronizacja, update_event_step, get_event_steps, opis kroku, powiadomienie kroku, opiekun roli,
-- zespół magazynu) odtworzone ze stanu bazy z 29.11.2026 (zgodność treści sprawdzona sumą md5) i zmienione tylko
-- w opisanych miejscach.

-- 1. Schemat -----------------------------------------------------------------------------------------------------------
ALTER TABLE public.event_categories ADD COLUMN IF NOT EXISTS step_profile text NOT NULL DEFAULT 'standard';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_categories_step_profile_check') THEN
    ALTER TABLE public.event_categories ADD CONSTRAINT event_categories_step_profile_check
      CHECK (step_profile IN ('simple','standard','full'));
  END IF;
END $$;
COMMENT ON COLUMN public.event_categories.step_profile IS
  'Profil kroków realizacji: simple — bez magazynu i transportu, standard, full — także zespół, agenda, wymagania obiektu i karta weselna.';

ALTER TABLE public.event_warehouse_handoffs
  ADD COLUMN IF NOT EXISTS handed_over_at timestamptz,
  ADD COLUMN IF NOT EXISTS caretaker_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS caretaker_name text;
COMMENT ON COLUMN public.event_warehouse_handoffs.handed_over_at IS 'Kiedy sprzedawca przekazał event do magazynu (krok „Przekaż realizację do magazynu”).';
COMMENT ON COLUMN public.event_warehouse_handoffs.caretaker_id IS 'Opiekun przygotowania w magazynie: osoba przyjmująca albo pracownik wskazany przez administratora.';

ALTER TABLE public.event_steps ADD COLUMN IF NOT EXISTS default_due_at timestamptz;
COMMENT ON COLUMN public.event_steps.default_due_at IS 'Termin z planu kroków (przed własnym terminem ustawionym dla eventu).';

CREATE TABLE IF NOT EXISTS public.event_step_deadlines (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  step_key text NOT NULL,
  due_at timestamptz NOT NULL,
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, step_key)
);
ALTER TABLE public.event_step_deadlines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS event_step_deadlines_select ON public.event_step_deadlines;
CREATE POLICY event_step_deadlines_select ON public.event_step_deadlines FOR SELECT TO authenticated
  USING (public.can_view_event_steps(event_id));
-- Bez zapisu z API: termin zmienia wyłącznie set_event_step_deadline.
REVOKE ALL ON public.event_step_deadlines FROM anon, authenticated;
GRANT SELECT ON public.event_step_deadlines TO authenticated;

-- 2. Stan magazynu sprzed zmiany (przed nowymi wyzwalaczami): przyjęte eventy — przekazane, opiekun = osoba przyjmująca;
--    oczekujące — przekazane, jeśli sprzedawca zamknął już krok przekazania.
UPDATE public.event_warehouse_handoffs h SET caretaker_id = h.accepted_by, caretaker_name = h.accepted_by_name
 WHERE h.accepted_at IS NOT NULL AND h.accepted_by IS NOT NULL AND h.caretaker_id IS NULL;
UPDATE public.event_warehouse_handoffs h SET handed_over_at = coalesce(h.accepted_at, h.requested_at)
 WHERE h.accepted_at IS NOT NULL AND h.handed_over_at IS NULL;
UPDATE public.event_warehouse_handoffs h SET handed_over_at = coalesce(s.completed_at, s.updated_at)
  FROM public.event_steps s
 WHERE s.event_id = h.event_id AND s.step_key = 'sales_handoff' AND s.status IN ('done','skipped')
   AND h.accepted_at IS NULL AND h.handed_over_at IS NULL;

-- 3. Pomocnicze ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.has_warehouse_intake(p_employee uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee AND e.is_active
    AND 'event_warehouse_intake' = ANY(coalesce(e.permissions, '{}')));
$$;

-- Przyjmują osoby z uprawnieniem; dopóki nikt go nie ma — jak dotąd każdy z zarządzaniem magazynem.
CREATE OR REPLACE FUNCTION private.warehouse_intake_allowed(p_employee uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT private.has_warehouse_intake(p_employee)
      OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.is_active
                      AND 'event_warehouse_intake' = ANY(coalesce(e.permissions, '{}')));
$$;

CREATE OR REPLACE FUNCTION private.is_crm_admin(p_employee uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee AND e.is_active
    AND (e.role = 'admin' OR e.access_level = 'admin'));
$$;

-- Od kiedy krok jest na liście „Moje kroki” (wcześniej można go wykonać w karcie eventu, bez przypomnień).
CREATE OR REPLACE FUNCTION private.event_step_listed_from(p_step public.event_steps)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT CASE
    WHEN p_step.step_key IN ('warehouse_accept','manager_appointed') AND cardinality(p_step.depends_on) > 0
      THEN '-infinity'::timestamptz
    WHEN p_step.stage IN ('formalities','handoff') OR p_step.step_key IN ('client_requirements','wedding_card')
      THEN least(coalesce(p_step.due_at, e.event_date) - interval '7 days', e.event_date - interval '30 days')
    WHEN p_step.stage = 'settlement'
      THEN greatest(coalesce(e.event_end_date, e.event_date), coalesce(p_step.due_at, e.event_date) - interval '7 days')
    ELSE coalesce(p_step.due_at, e.event_date, now()) - interval '7 days'
  END
  FROM public.events e WHERE e.id = p_step.event_id;
$$;

-- Czy bieżący pracownik może teraz przyjąć event do magazynu (przycisk „Przyjmij” w krokach i w panelu magazynu).
CREATE OR REPLACE FUNCTION public.can_accept_warehouse_event(p_event_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT public.sales_employee_id() IS NOT NULL AND NOT public.current_session_is_seller_portal()
     AND public.can_prepare_warehouse_event(p_event_id)
     AND private.warehouse_intake_allowed(public.sales_employee_id())
     AND EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.status::text IN ('offer_accepted','in_preparation'))
     AND NOT EXISTS (SELECT 1 FROM public.event_warehouse_handoffs h WHERE h.event_id = p_event_id AND h.accepted_at IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.event_steps s WHERE s.event_id = p_event_id AND s.step_key = 'sales_handoff'
                      AND s.status IN ('open','in_progress','problem'));
$$;

-- Kto ustawia własne terminy kroków eventu: autor, sprzedawca eventu, administrator albo osoba z zarządzaniem eventami.
CREATE OR REPLACE FUNCTION private.event_step_can_set_deadlines(p_event uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e JOIN public.events v ON v.id = p_event
    WHERE e.id = public.sales_employee_id() AND e.is_active AND NOT public.current_session_is_seller_portal()
      AND public.employee_can_access_company(e.id, v.my_company_id)
      AND v.status::text IN ('offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced')
      AND (e.role = 'admin' OR e.access_level = 'admin' OR 'events_manage' = ANY(coalesce(e.permissions, '{}'))
        OR v.created_by IN (e.id, e.auth_user_id) OR e.id = public.event_step_assignee(p_event, 'sales')));
$$;

-- 4. Funkcje kroków odtworzone ze stanu bazy i zmienione w opisanych miejscach ---------------------------------------
CREATE OR REPLACE FUNCTION public.event_step_assignee(p_event uuid, p_role text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
  SELECT CASE p_role
    WHEN 'warehouse' THEN (SELECT e.id FROM public.event_warehouse_handoffs h
      JOIN public.employees e ON e.id = coalesce(h.caretaker_id, h.accepted_by) AND e.is_active WHERE h.event_id = p_event)
    WHEN 'manager' THEN (SELECT r.manager_id FROM public.event_realizations r
      JOIN public.employees e ON e.id = r.manager_id AND e.is_active WHERE r.event_id = p_event)
    WHEN 'driver' THEN (SELECT v.driver_id FROM public.event_vehicles v
      JOIN public.employees e ON e.id = v.driver_id AND e.is_active
      WHERE v.event_id = p_event AND coalesce(v.status,'planned') <> 'cancelled'
      ORDER BY v.departure_time NULLS LAST, v.created_at LIMIT 1)
    WHEN 'sales' THEN coalesce(
      (SELECT s.employee_id FROM public.event_sales_shares s JOIN public.employees e ON e.id = s.employee_id AND e.is_active
        WHERE s.event_id = p_event ORDER BY s.share_percent DESC, s.created_at LIMIT 1),
      (SELECT o.created_by FROM public.offers o JOIN public.employees e ON e.id = o.created_by AND e.is_active
        WHERE o.event_id = p_event AND o.status::text = 'accepted' ORDER BY o.updated_at DESC LIMIT 1),
      (SELECT e.id FROM public.events ev JOIN public.employees e ON ev.created_by IN (e.id, e.auth_user_id) AND e.is_active
        WHERE ev.id = p_event LIMIT 1))
    WHEN 'author' THEN (SELECT e.id FROM public.events ev JOIN public.employees e ON ev.created_by IN (e.id, e.auth_user_id) AND e.is_active
        WHERE ev.id = p_event LIMIT 1)
    ELSE NULL
  END;
$function$;

CREATE OR REPLACE FUNCTION private.event_step_plan(p_event uuid)
 RETURNS TABLE(step_key text, stage text, kind text, source text, source_id uuid, title text, details text, quantity numeric, unit text, supplier text, owner_role text, due_at timestamp with time zone, blocks_ready boolean, sort_order integer, depends_on text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  ev record;
  t_accept timestamptz; t_start timestamptz; t_end timestamptz; t_loading timestamptz; t_paid timestamptz;
  has_equipment boolean; has_driver boolean; requirements text; manual_blocking text[];
  is_wedding boolean; has_deposit boolean; t_deposit timestamptz;
  v_profile text;
BEGIN
  SELECT e.id, e.status::text AS status, e.event_date, e.event_end_date INTO ev FROM public.events e WHERE e.id = p_event;
  IF ev.id IS NULL OR ev.event_date IS NULL
     OR ev.status NOT IN ('offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced','settled') THEN
    RETURN;
  END IF;

  t_start := ev.event_date;
  t_end := greatest(coalesce(ev.event_end_date, ev.event_date), ev.event_date);
  t_accept := coalesce(
    (SELECT h.requested_at FROM public.event_warehouse_handoffs h WHERE h.event_id = p_event),
    (SELECT max(o.updated_at) FROM public.offers o WHERE o.event_id = p_event AND o.status::text = 'accepted'),
    least(now(), t_start));
  SELECT min(p.start_time) INTO t_loading FROM public.event_phases p
    LEFT JOIN public.event_phase_types t ON t.id = p.phase_type_id
   WHERE p.event_id = p_event AND p.start_time IS NOT NULL AND coalesce(t.name, p.name) ILIKE 'za_adunek%';
  t_loading := least(coalesce(t_loading, t_start - interval '6 hours'), t_start);
  t_paid := (SELECT max(i.payment_due_date)::timestamptz + interval '12 hours' FROM public.invoices i
              WHERE i.event_id = p_event AND i.invoice_type IN ('vat','final','advance')
                AND i.status NOT IN ('draft','cancelled','proforma'));

  has_equipment := EXISTS (SELECT 1 FROM public.event_equipment x WHERE x.event_id = p_event
    AND NOT coalesce(x.removed_from_offer, false));
  has_driver := EXISTS (SELECT 1 FROM public.event_vehicles v WHERE v.event_id = p_event
    AND v.driver_id IS NOT NULL AND coalesce(v.status,'planned') <> 'cancelled');
  -- Profil kroków z kategorii eventu: Prosty — bez magazynu i transportu, Standard, Pełny — także zespół, agenda,
  -- wymagania obiektu i karta weselna.
  SELECT c.step_profile INTO v_profile FROM public.events e JOIN public.event_categories c ON c.id = e.category_id
   WHERE e.id = p_event;
  v_profile := coalesce(v_profile, 'standard');
  IF v_profile = 'simple' THEN has_equipment := false; END IF;
  is_wedding := EXISTS (SELECT 1 FROM public.wedding_cards w WHERE w.event_id = p_event);
  SELECT min(m.due_date)::timestamptz + interval '12 hours', count(*) > 0 INTO t_deposit, has_deposit
    FROM public.event_payment_milestones m
   WHERE m.event_id = p_event AND m.milestone_type = 'deposit' AND m.status <> 'waived';
  SELECT coalesce(array_agg(s.step_key ORDER BY s.created_at), '{}') INTO manual_blocking FROM public.event_steps s
   WHERE s.event_id = p_event AND s.source = 'manual' AND s.blocks_ready AND s.status <> 'archived';

  -- Wymagania usług wobec klienta i obiektu (zgody, czujki, zasilanie).
  SELECT string_agg(DISTINCT '• ' || coalesce(nullif(btrim(oi.name),''), op.name) || ': ' || btrim(r->>'title')
           || CASE WHEN nullif(btrim(r->>'description'),'') IS NOT NULL THEN ' — ' || btrim(r->>'description') ELSE '' END, E'\n')
    INTO requirements
    FROM public.offers o
    JOIN public.offer_items oi ON oi.offer_id = o.id
    JOIN public.offer_products op ON op.id = oi.product_id
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(op.offer_additional_requirements) = 'array'
      THEN op.offer_additional_requirements ELSE '[]'::jsonb END) r
   WHERE o.event_id = p_event AND o.status::text = 'accepted' AND jsonb_typeof(r) = 'object'
     AND nullif(btrim(r->>'title'),'') IS NOT NULL;

  RETURN QUERY
  WITH prep_all AS (
    -- Zamówienia / sprawdzenia / potwierdzenia z konfiguracji usług zaakceptowanej oferty.
    SELECT 'product:' || tpl.id || ':' || oi.id AS step_key, 'preparation'::text AS stage, tpl.kind, 'product'::text AS source,
           tpl.id AS source_id, tpl.title,
           nullif(concat_ws(E'\n', nullif(btrim(tpl.details),''), 'Usługa: ' || coalesce(nullif(btrim(oi.name),''), op.name)), '') AS details,
           CASE WHEN tpl.quantity_per_unit IS NOT NULL THEN round(tpl.quantity_per_unit * greatest(coalesce(oi.quantity,1),1), 2) END AS quantity,
           tpl.unit, tpl.supplier, tpl.owner_role,
           (CASE WHEN tpl.anchor = 'loading' THEN t_loading ELSE t_start END) - make_interval(days => tpl.lead_days) AS due_at,
           tpl.blocks_ready, 100 + tpl.order_index AS sort_order,
           CASE WHEN tpl.owner_role = 'warehouse' THEN ARRAY['warehouse_accept'] ELSE '{}'::text[] END AS depends_on
      FROM public.offers o
      JOIN public.offer_items oi ON oi.offer_id = o.id
      JOIN public.offer_products op ON op.id = oi.product_id
      JOIN public.offer_product_preparation_items tpl ON tpl.product_id = oi.product_id AND tpl.is_active
     WHERE o.event_id = p_event AND o.status::text = 'accepted'
    UNION ALL
    -- Zaakceptowane braki w magazynie.
    SELECT 'shortage:' || x.id, 'preparation', 'order', 'shortage', x.id,
           'Zapewnij brakujący sprzęt: ' || coalesce(i.name, k.name, c.name, 'sprzęt') || ' × ' || coalesce(x.quantity, 1),
           'Brak w magazynie zaakceptowany przy rezerwacji — wynajem, zakup albo zamiana.',
           x.quantity::numeric, 'szt.', NULL, 'warehouse', t_loading - interval '2 days', true, 200, ARRAY['warehouse_accept']
      FROM public.event_equipment x
      LEFT JOIN public.equipment_items i ON i.id = x.equipment_id
      LEFT JOIN public.equipment_kits k ON k.id = x.kit_id
      LEFT JOIN public.cables c ON c.id = x.cable_id
     WHERE x.event_id = p_event AND coalesce(x.is_optional, false) AND x.reservation_status::text = 'planned'
       AND NOT coalesce(x.removed_from_offer, false)
    UNION ALL
    -- Wynajem zewnętrzny.
    SELECT 'rental:' || x.id, 'preparation', 'order', 'rental', x.id,
           'Potwierdź wynajem zewnętrzny: ' || coalesce(i.name, k.name, c.name, 'sprzęt') || ' × ' || coalesce(x.quantity, 1),
           'Ustal odbiór i zwrot u wynajmującego.', x.quantity::numeric, 'szt.', NULL, 'warehouse', t_loading - interval '2 days', true, 210,
           ARRAY['warehouse_accept']
      FROM public.event_equipment x
      LEFT JOIN public.equipment_items i ON i.id = x.equipment_id
      LEFT JOIN public.equipment_kits k ON k.id = x.kit_id
      LEFT JOIN public.cables c ON c.id = x.cable_id
     WHERE x.event_id = p_event AND coalesce(x.use_external_rental, false)
       AND NOT coalesce(x.is_optional, false) AND NOT coalesce(x.removed_from_offer, false)
    UNION ALL
    -- Sprzęt ze sprawdzeniem stanu przed wydaniem (pozycje i składniki zestawów).
    SELECT 'check:' || i.id, 'preparation', 'stock_check', 'equipment', i.id,
           'Sprawdź stan: ' || i.name, nullif(btrim(i.pre_check_instructions), ''), NULL::numeric, NULL, NULL, 'warehouse',
           t_loading - interval '2 days', true, 220, ARRAY['warehouse_accept']
      FROM public.equipment_items i
     WHERE i.requires_pre_check AND i.deleted_at IS NULL
       AND i.id IN (
         SELECT x.equipment_id FROM public.event_equipment x
          WHERE x.event_id = p_event AND x.equipment_id IS NOT NULL
            AND NOT coalesce(x.is_optional, false) AND NOT coalesce(x.removed_from_offer, false)
         UNION
         SELECT ki.equipment_id FROM public.event_equipment x JOIN public.equipment_kit_items ki ON ki.kit_id = x.kit_id
          WHERE x.event_id = p_event AND ki.equipment_id IS NOT NULL
            AND NOT coalesce(x.is_optional, false) AND NOT coalesce(x.removed_from_offer, false))
  ), prep AS (
    -- Profil „Prosty”: bez kroków magazynu.
    SELECT pa.* FROM prep_all pa WHERE v_profile <> 'simple' OR pa.owner_role <> 'warehouse'
  ), flags AS (
    SELECT coalesce(array_agg(p.step_key ORDER BY p.sort_order, p.step_key) FILTER (WHERE p.blocks_ready), '{}') AS blocking_keys,
           coalesce(bool_or(p.owner_role = 'warehouse'), false) AS warehouse_prep
      FROM prep p
  ), sys AS (
    SELECT v.* FROM flags f CROSS JOIN LATERAL (VALUES
      ('formal_details','formalities','approval','Uzupełnij kluczowe dane eventu',
       'Data, miejsce i klient (organizacja albo osoba kontaktowa). Krok zamyka się sam po uzupełnieniu danych.',
       'sales', greatest(t_start - interval '14 days', least(t_accept + interval '1 day', t_start)), false, 1, '{}'::text[], true),
      ('formal_contract','formalities','approval','Podpisana umowa z klientem',
       'Wyślij umowę i zapisz ją jako podpisaną w zakładce Umowa. Krok zamyka się sam (także gdy ustalenia z partnerem nie wymagają umowy).',
       'sales', greatest(t_start - interval '14 days', least(t_accept + interval '1 day', t_start)),
       false, 2, '{}'::text[], true),
      ('formal_deposit','formalities','approval','Zaliczka lub zadatek wpłacone',
       'Krok zamyka się sam po zaksięgowaniu wpłaty z harmonogramu płatności (zakładka Finanse).',
       'sales', greatest(t_accept, coalesce(t_deposit, t_start - interval '7 days')), false, 3, '{}'::text[], has_deposit),
      ('sales_handoff','handoff','handoff','Przekaż realizację do magazynu',
       'Sprawdź, że sprzęt jest zarezerwowany (braki oznaczone), miejsce, kontakt i godziny są uzupełnione, a klient zna wymagania usług. Krok zamyka się też sam, gdy magazyn przyjmie realizację.',
       'sales', greatest(t_start - interval '10 days', least(t_accept + interval '1 day', t_start)), false, 10, '{}'::text[], has_equipment OR f.warehouse_prep),
      ('warehouse_accept','handoff','handoff','Przyjmij realizację do przygotowania',
       'Przyjęcie oznacza, że magazyn odpowiada za przygotowanie sprzętu, zamówienia i sprawdzenia stanu tego eventu. Przyjmująca osoba zostaje opiekunem eventu w magazynie.',
       'warehouse', greatest(t_start - interval '7 days', least(t_accept + interval '1 day', t_start)), false, 20, ARRAY['sales_handoff'],
       has_equipment OR f.warehouse_prep),
      ('manager_appointed','handoff','approval','Wyznacz kierownika realizacji',
       'Kierownik realizacji prowadzi event na miejscu: odbiera sprzęt, startuje i kończy realizację, oddaje sprzęt do magazynu. Wyznaczasz go w zakładce Zespół — krok zamknie się sam.',
       'author', greatest(t_start - interval '7 days', least(t_accept + interval '1 day', t_start)),
       false, 30, CASE WHEN has_equipment OR f.warehouse_prep THEN ARRAY['sales_handoff'] ELSE '{}'::text[] END, true),
      ('client_requirements','preparation','venue_confirmation','Potwierdź z klientem i obiektem wymagania usług',
       coalesce(requirements, ''), 'sales',
       greatest(t_start - interval '7 days', least(t_accept + interval '1 day', t_start)),
       false, 40, '{}'::text[], requirements IS NOT NULL AND v_profile = 'full'),
      ('wedding_card','preparation','venue_confirmation','Karta weselna wysłana do akceptacji',
       'Uzupełnij kartę weselną z parą młodą i wyślij ją do akceptacji. Krok zamyka się sam.',
       'sales', greatest(t_start - interval '21 days', least(t_accept + interval '1 day', t_start)), false, 45, '{}'::text[], is_wedding AND v_profile = 'full'),
      ('team_ready','preparation','approval','Zespół przypisany i potwierdzony',
       'Przypisz osoby w zakładce Zespół. Krok zamyka się sam, gdy wszyscy zaproszeni potwierdzą udział.',
       'author', greatest(t_start - interval '7 days', least(t_accept + interval '1 day', t_start)), false, 50, '{}'::text[], v_profile = 'full'),
      ('agenda_ready','preparation','approval','Agenda realizacji gotowa',
       'Przygotuj agendę (harmonogram dnia) w zakładce Agenda. Krok zamyka się sam.',
       'author', greatest(t_start - interval '5 days', least(t_accept + interval '1 day', t_start)), false, 52, '{}'::text[], v_profile = 'full'),
      ('transport_planned','preparation','approval','Transport zaplanowany',
       'Dodaj auta i kierowców w zakładce Logistyka. Krok zamyka się sam, gdy każde auto ma kierowcę.',
       'author', greatest(t_accept, t_loading - interval '2 days'), false, 54, '{}'::text[], has_equipment),
      ('warehouse_ready','preparation','approval','Oznacz przygotowanie jako gotowe',
       'Możliwe dopiero, gdy zamówienia, sprawdzenia stanu, braki i wynajmy są zamknięte, a kierownik realizacji wyznaczony.',
       'warehouse', greatest(t_accept, t_loading - interval '1 day'), false, 300,
       ARRAY['warehouse_accept','manager_appointed'] || f.blocking_keys || manual_blocking,
       has_equipment OR f.warehouse_prep),
      ('dispatch_out','dispatch','handoff','Wydaj sprzęt — załadunek zgodny z listą',
       'Checklista sprzętu → Wydanie: odhacz spakowane ilości, braki oznacz z powodem i poproś o zgodę sprzedawcę lub administratora, potem potwierdź wydanie. Krok zamyka się sam; potwierdzenie blokuje listę.',
       'warehouse', t_loading, false, 400, ARRAY['warehouse_ready'], has_equipment),
      ('dispatch_receive','dispatch','handoff','Odbierz sprzęt i auto',
       'Odbierający potwierdza zgodność załadunku z listą (albo zgłasza problem). Od tej chwili odpowiada za sprzęt w drodze i na miejscu. Krok zamyka się też sam po odbiorze auta z licznikiem.',
       CASE WHEN has_driver THEN 'driver' ELSE 'manager' END, t_loading, false, 410, ARRAY['dispatch_out'], has_equipment),
      ('realization_start','realization','approval','Przejmij realizację na miejscu',
       'Kierownik realizacji potwierdza start na miejscu.', 'manager', t_start, false, 500,
       CASE WHEN has_equipment OR f.warehouse_prep THEN ARRAY['warehouse_ready']
            ELSE ARRAY['manager_appointed'] || f.blocking_keys || manual_blocking END, true),
      ('realization_complete','realization','approval','Zakończ realizację z raportem',
       'Raport: przebieg, dodatkowe godziny, uwagi klienta, szkody.', 'manager', t_end + interval '12 hours', false, 510,
       ARRAY['realization_start'], true),
      ('return_handover','return','handoff','Oddaj sprzęt do magazynu',
       'Checklista sprzętu → Załadunek powrotny: kierownik odhacza przy załadunku po evencie, co wraca z wydanego sprzętu, braki opisuje i zatwierdza listę. Krok zamyka się sam.', 'manager',
       t_end + interval '1 day', false, 600, ARRAY['realization_complete'], has_equipment),
      ('return_check','return','handoff','Przyjmij zwrot i sprawdź sprzęt',
       'Checklista sprzętu → Zwrot: magazyn wpisuje, ile wróciło sprawne, uszkodzone i czego brakuje (opis, zdjęcia), i zatwierdza zwrot. Rozbieżności przyjmuje sprzedawca lub administrator — wtedy krok się zamyka.', 'warehouse',
       t_end + interval '2 days', false, 610, ARRAY['return_handover'], has_equipment),
      ('settlement_invoice','settlement','approval','Wystaw fakturę za event',
       'Krok zamyka się sam po wystawieniu faktury powiązanej z eventem.', 'admin',
       t_end + interval '7 days', false, 700, '{}'::text[], true),
      ('settlement_paid','settlement','approval','Potwierdź wpłatę za event',
       'Krok zamyka się sam, gdy faktury eventu są opłacone.', 'admin',
       coalesce(t_paid, t_end + interval '21 days'), false, 710, ARRAY['settlement_invoice'], true),
      ('settlement_summary','settlement','task','Wyślij podsumowanie eventu',
       'W zakładce Podsumowanie potwierdź koszty netto i wyślij do zatwierdzenia — z podsumowania liczą się prowizje. Krok zamyka się sam po wysłaniu.',
       'sales', t_end + interval '5 days', false, 720, '{}'::text[], true),
      ('settlement_summary_approval','settlement','approval','Zatwierdź podsumowanie eventu',
       'Sprawdź przychody, koszty i prowizje. Zatwierdzenie zamraża prowizje do wypłaty. Krok zamyka się sam po zatwierdzeniu.',
       'admin', t_end + interval '10 days', false, 730, ARRAY['settlement_summary'], true)
    ) AS v(step_key, stage, kind, title, details, owner_role, due_at, blocks_ready, sort_order, depends_on, include)
  )
  SELECT s.step_key, s.stage, s.kind, 'system'::text, NULL::uuid, s.title, nullif(s.details,''), NULL::numeric, NULL::text, NULL::text,
         s.owner_role, s.due_at, s.blocks_ready, s.sort_order, s.depends_on
    FROM sys s WHERE s.include
  UNION ALL
  SELECT p.step_key, p.stage, p.kind, p.source, p.source_id, p.title, p.details, p.quantity, p.unit, p.supplier,
         p.owner_role, p.due_at, p.blocks_ready, p.sort_order, p.depends_on
    FROM prep p;
END $function$;

CREATE OR REPLACE FUNCTION public.sync_event_steps(p_event uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE ev record; planned text[]; h record; r record; invoiced boolean; paid boolean; picked_up boolean;
  details_ok boolean; contract_ok boolean; deposit_ok boolean; wedding_ok boolean; team_ok boolean; agenda_ok boolean; transport_ok boolean;
  st record; ck record; t_end timestamptz;
BEGIN
  IF p_event IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('event_steps:' || p_event::text));
  SELECT e.id, e.status::text AS status, coalesce(e.loading_confirmed, false) AS loading_ok, e.loading_confirmed_at, e.loading_confirmed_by,
         e.event_date, e.event_end_date
    INTO ev FROM public.events e WHERE e.id = p_event;
  IF ev.id IS NULL THEN RETURN; END IF;

  IF ev.status = 'cancelled' THEN
    UPDATE public.event_steps s SET status = 'archived', updated_at = now(),
           status_note = CASE WHEN s.status = 'problem' THEN 'Problem: ' || s.status_note || ' · event anulowany.' ELSE 'Event anulowany.' END
     WHERE s.event_id = p_event AND s.status IN ('open','in_progress','problem');
    RETURN;
  END IF;

  IF ev.status <> 'settled' THEN
    SELECT coalesce(array_agg(p.step_key), '{}') INTO planned FROM private.event_step_plan(p_event) p;

    INSERT INTO public.event_steps AS s (event_id, step_key, stage, kind, source, source_id, title, details, quantity, unit,
        supplier, owner_role, assignee_id, due_at, default_due_at, blocks_ready, sort_order, depends_on)
    SELECT p_event, p.step_key, p.stage, p.kind, p.source, p.source_id, p.title, p.details, p.quantity, p.unit,
           p.supplier, p.owner_role, public.event_step_assignee(p_event, p.owner_role), coalesce(dl.due_at, p.due_at), p.due_at,
           p.blocks_ready, p.sort_order, p.depends_on
      FROM private.event_step_plan(p_event) p
      -- Własny termin kroku ustawiony dla eventu (set_event_step_deadline).
      LEFT JOIN public.event_step_deadlines dl ON dl.event_id = p_event AND dl.step_key = p.step_key
    ON CONFLICT (event_id, step_key) DO UPDATE SET
      stage = excluded.stage, kind = excluded.kind, source = excluded.source, source_id = excluded.source_id,
      title = excluded.title, details = excluded.details, quantity = excluded.quantity, unit = excluded.unit,
      supplier = coalesce(s.supplier, excluded.supplier), owner_role = excluded.owner_role,
      assignee_id = CASE WHEN s.assigned_manually AND s.owner_role = excluded.owner_role THEN s.assignee_id
                         ELSE coalesce(excluded.assignee_id, CASE WHEN s.owner_role = excluded.owner_role THEN s.assignee_id END) END,
      assigned_manually = s.assigned_manually AND s.owner_role = excluded.owner_role,
      due_at = CASE WHEN s.status IN ('done','skipped') THEN s.due_at ELSE excluded.due_at END,
      default_due_at = excluded.default_due_at,
      blocks_ready = excluded.blocks_ready, sort_order = excluded.sort_order, depends_on = excluded.depends_on,
      status = CASE WHEN s.status = 'archived' THEN 'open' ELSE s.status END,
      status_note = CASE WHEN s.status = 'archived' THEN NULL ELSE s.status_note END,
      updated_at = now()
    WHERE (s.stage, s.kind, s.source, s.source_id, s.title, s.details, s.quantity, s.unit, s.owner_role,
           s.due_at, s.default_due_at, s.blocks_ready, s.sort_order, s.depends_on, s.status)
          IS DISTINCT FROM
          (excluded.stage, excluded.kind, excluded.source, excluded.source_id, excluded.title, excluded.details,
           excluded.quantity, excluded.unit, excluded.owner_role,
           CASE WHEN s.status IN ('done','skipped') THEN s.due_at ELSE excluded.due_at END,
           excluded.default_due_at, excluded.blocks_ready, excluded.sort_order, excluded.depends_on,
           CASE WHEN s.status = 'archived' THEN 'open' ELSE s.status END)
       OR (NOT s.assigned_manually AND excluded.assignee_id IS NOT NULL AND s.assignee_id IS DISTINCT FROM excluded.assignee_id);

    -- Braki rozwiązane w rezerwacji zamykamy; pozostałe kroki spoza planu archiwizujemy.
    UPDATE public.event_steps s SET status = 'done', completed_at = now(), completed_by = NULL,
           completed_by_name = 'Rezerwacja sprzętu', status_note = 'Brak rozwiązany w rezerwacji sprzętu.', updated_at = now()
     WHERE s.event_id = p_event AND s.status IN ('open','in_progress','problem') AND s.source = 'shortage'
       AND NOT (s.step_key = ANY(planned))
       AND EXISTS (SELECT 1 FROM public.event_equipment x WHERE x.id = s.source_id AND NOT coalesce(x.removed_from_offer, false));
    UPDATE public.event_steps s SET status = 'archived', updated_at = now(),
           status_note = CASE WHEN s.status = 'problem' THEN 'Problem: ' || s.status_note || ' · poza zakresem eventu.' ELSE 'Poza zakresem eventu.' END
     WHERE s.event_id = p_event AND s.status IN ('open','in_progress','problem') AND s.source <> 'manual'
       AND NOT (s.step_key = ANY(planned));
  END IF;

  -- Prawda procesu → kroki systemowe. Dwukierunkowo (zamknij / otwórz ponownie) tam, gdzie proces jest źródłem prawdy.
  SELECT hh.accepted_at, hh.accepted_by, hh.accepted_by_name, hh.ready_at, hh.ready_by, hh.ready_by_name INTO h
    FROM public.event_warehouse_handoffs hh WHERE hh.event_id = p_event;
  SELECT rr.manager_id, rr.started_at, rr.started_by, rr.completed_at, rr.completed_by INTO r
    FROM public.event_realizations rr JOIN public.employees e ON e.id = rr.manager_id AND e.is_active WHERE rr.event_id = p_event;
  invoiced := EXISTS (SELECT 1 FROM public.invoices i WHERE i.event_id = p_event AND i.invoice_type IN ('vat','final','advance')
                AND i.status NOT IN ('draft','cancelled','proforma'));
  paid := ev.status = 'settled' OR (invoiced AND NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.event_id = p_event
                AND i.invoice_type IN ('vat','final','advance') AND i.status NOT IN ('draft','cancelled','proforma')
                AND coalesce(i.payment_status, 'unpaid') IN ('unpaid','partially_paid','overdue')));
  picked_up := EXISTS (SELECT 1 FROM public.event_vehicles v WHERE v.event_id = p_event AND v.pickup_timestamp IS NOT NULL
                AND coalesce(v.status,'planned') <> 'cancelled');

  details_ok := EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event AND e.event_date IS NOT NULL
                  AND nullif(btrim(coalesce(e.location, '')), '') IS NOT NULL
                  AND (e.contact_person_id IS NOT NULL OR e.organization_id IS NOT NULL));
  contract_ok := EXISTS (SELECT 1 FROM public.event_partner_arrangements a WHERE a.event_id = p_event AND a.enabled AND NOT a.include_contract)
              OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.event_id = p_event
                          AND c.status::text IN ('signed_by_client','signed_returned','completed'));
  deposit_ok := NOT EXISTS (SELECT 1 FROM public.event_payment_milestones m WHERE m.event_id = p_event
                  AND m.milestone_type = 'deposit' AND m.status NOT IN ('paid','waived'));
  wedding_ok := EXISTS (SELECT 1 FROM public.wedding_cards w WHERE w.event_id = p_event AND w.status IN ('submitted','approved'));
  team_ok := EXISTS (SELECT 1 FROM public.employee_assignments a WHERE a.event_id = p_event AND a.status = 'accepted')
         AND NOT EXISTS (SELECT 1 FROM public.employee_assignments a WHERE a.event_id = p_event AND coalesce(a.status, 'pending') = 'pending');
  agenda_ok := EXISTS (SELECT 1 FROM public.event_agendas g WHERE g.event_id = p_event);
  transport_ok := EXISTS (SELECT 1 FROM public.event_vehicles v WHERE v.event_id = p_event AND coalesce(v.status, 'planned') <> 'cancelled')
              AND NOT EXISTS (SELECT 1 FROM public.event_vehicles v WHERE v.event_id = p_event AND coalesce(v.status, 'planned') <> 'cancelled'
                               AND v.driver_id IS NULL AND NOT coalesce(v.is_external, false));

  SELECT s.status, s.submitted_at, s.submitted_by, s.approved_at, s.approved_by INTO st
    FROM public.event_settlements s WHERE s.event_id = p_event;
  -- Checklista sprzętu: załadunek powrotny (kierownik) i zwrot (magazyn, rozbieżności przyjęte przez sprzedawcę / administratora).
  SELECT c.loadback_confirmed_at, c.loadback_confirmed_by, c.loadback_confirmed_name, c.return_confirmed_at, c.return_confirmed_by,
         c.return_confirmed_name, c.return_issue_count, c.issues_ack_at, c.issues_ack_by, c.issues_ack_name
    INTO ck FROM public.event_equipment_checklists c WHERE c.event_id = p_event;

  WITH truth(step_key, met, at, who, who_name, two_way) AS (VALUES
      ('formal_details', details_ok, NULL::timestamptz, NULL::uuid, 'Dane eventu'::text, true),
      ('formal_contract', contract_ok, NULL::timestamptz, NULL::uuid, 'Umowa'::text, true),
      ('formal_deposit', deposit_ok, NULL::timestamptz, NULL::uuid, 'Płatność'::text, true),
      ('wedding_card', wedding_ok, NULL::timestamptz, NULL::uuid, 'Karta weselna'::text, true),
      ('team_ready', team_ok, NULL::timestamptz, NULL::uuid, 'Zespół'::text, true),
      ('agenda_ready', agenda_ok, NULL::timestamptz, NULL::uuid, 'Agenda'::text, true),
      ('transport_planned', transport_ok, NULL::timestamptz, NULL::uuid, 'Logistyka'::text, true),
      ('warehouse_accept', h.accepted_at IS NOT NULL, h.accepted_at, h.accepted_by, h.accepted_by_name, true),
      ('sales_handoff', h.accepted_at IS NOT NULL, h.accepted_at, NULL::uuid, 'Przyjęte przez magazyn'::text, false),
      ('warehouse_ready', h.ready_at IS NOT NULL, h.ready_at, h.ready_by, h.ready_by_name, true),
      ('manager_appointed', r.manager_id IS NOT NULL, NULL::timestamptz, NULL::uuid,
        (SELECT coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname) FROM public.employees e WHERE e.id = r.manager_id), true),
      ('dispatch_out', ev.loading_ok, ev.loading_confirmed_at, ev.loading_confirmed_by, NULL::text, true),
      ('dispatch_receive', picked_up, NULL::timestamptz, NULL::uuid, 'Odbiór auta'::text, false),
      -- Jednokierunkowe: wcześniejsze wydarzenia z ręcznie zamkniętym krokiem zostają zamknięte (cofanie: reopen_event_equipment_stage).
      -- „Oddaj sprzęt” zamyka też zwrot zatwierdzony przez magazyn (kierownik nie zdążył zatwierdzić załadunku).
      ('return_handover', ck.loadback_confirmed_at IS NOT NULL OR ck.return_confirmed_at IS NOT NULL,
        coalesce(ck.loadback_confirmed_at, ck.return_confirmed_at), coalesce(ck.loadback_confirmed_by, ck.return_confirmed_by),
        coalesce(ck.loadback_confirmed_name, ck.return_confirmed_name), false),
      ('return_check', ck.return_confirmed_at IS NOT NULL AND (coalesce(ck.return_issue_count, 0) = 0 OR ck.issues_ack_at IS NOT NULL),
        coalesce(ck.issues_ack_at, ck.return_confirmed_at), coalesce(ck.issues_ack_by, ck.return_confirmed_by),
        coalesce(ck.issues_ack_name, ck.return_confirmed_name), false),
      ('realization_start', r.started_at IS NOT NULL, r.started_at, r.started_by, NULL::text, true),
      ('realization_complete', r.completed_at IS NOT NULL, r.completed_at, r.completed_by, NULL::text, true),
      ('settlement_invoice', invoiced OR ev.status = 'settled', NULL::timestamptz, NULL::uuid, 'Faktura'::text, true),
      ('settlement_paid', paid, NULL::timestamptz, NULL::uuid, 'Rozliczenie'::text, true),
      ('settlement_summary', coalesce(st.status IN ('submitted','approved'), false), st.submitted_at, st.submitted_by, NULL::text, true),
      ('settlement_summary_approval', coalesce(st.status = 'approved', false), st.approved_at, st.approved_by, NULL::text, true)
  ), changes AS (
    SELECT s.id, s.status AS old_status, t.met, t.at, t.who, t.who_name
      FROM public.event_steps s JOIN truth t ON t.step_key = s.step_key
     WHERE s.event_id = p_event AND s.status <> 'archived'
       AND ((t.met AND s.status NOT IN ('done','skipped')) OR (t.two_way AND NOT t.met AND s.status = 'done'))
  ), applied AS (
    UPDATE public.event_steps s SET
      status = CASE WHEN c.met THEN 'done' ELSE 'open' END,
      completed_at = CASE WHEN c.met THEN coalesce(c.at, now()) END,
      completed_by = CASE WHEN c.met THEN c.who END,
      completed_by_name = CASE WHEN c.met THEN coalesce(c.who_name,
        (SELECT coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname) FROM public.employees e WHERE e.id = c.who)) END,
      status_note = CASE WHEN c.met THEN s.status_note ELSE 'Cofnięto w procesie eventu.' END,
      updated_at = now()
    FROM changes c WHERE s.id = c.id
    RETURNING s.id, s.event_id, c.old_status, s.status
  )
  INSERT INTO public.event_step_activity(step_id, event_id, action, from_status, to_status, performed_by_name)
  SELECT a.id, a.event_id, CASE WHEN a.status = 'done' THEN 'auto_done' ELSE 'auto_reopen' END, a.old_status, a.status, 'System'
    FROM applied a
   -- Krok zamykany właśnie przez update_event_step ma własny wpis w historii.
   WHERE a.id::text IS DISTINCT FROM nullif(current_setting('mavinci.event_step_in_action', true), '');

  -- Po dacie eventu kroki przygotowania (formalności, przekazanie, przygotowanie, wydanie) wygasają — nic już nie zmienią.
  -- Start realizacji bez potwierdzenia: kierownik kończy realizację z raportem; bez kierownika nie ma kogo pytać.
  IF ev.status <> 'settled' AND ev.event_date IS NOT NULL THEN
    t_end := greatest(coalesce(ev.event_end_date, ev.event_date), ev.event_date);
    WITH gone AS (
      SELECT s.id, s.status AS old_status,
             CASE WHEN s.stage IN ('formalities','handoff','preparation','dispatch') THEN 'Wygasło po dacie eventu.'
                  WHEN r.manager_id IS NULL THEN 'Event bez kierownika realizacji — przebiegu nie odnotowano.'
                  ELSE 'Start realizacji nieodnotowany — event się odbył.' END AS note
        FROM public.event_steps s
       WHERE s.event_id = p_event AND s.status IN ('open','in_progress','problem')
         AND ((s.stage IN ('formalities','handoff','preparation','dispatch') AND t_end + interval '1 day' < now())
           OR (s.step_key = 'realization_start' AND t_end + interval '12 hours' < now())
           OR (s.step_key = 'realization_complete' AND r.manager_id IS NULL AND t_end + interval '12 hours' < now()))
    ), expired AS (
      UPDATE public.event_steps s SET status = 'skipped', status_note = g.note, completed_at = now(), completed_by = NULL,
             completed_by_name = 'System', updated_at = now()
        FROM gone g WHERE s.id = g.id
      RETURNING s.id, s.event_id, g.old_status, g.note
    )
    INSERT INTO public.event_step_activity(step_id, event_id, action, from_status, to_status, note, performed_by_name)
    SELECT x.id, x.event_id, 'auto_expired', x.old_status, 'skipped', x.note, 'System' FROM expired x;
  END IF;

  -- Wydarzenie rozliczone = zamknięte: pozostałe otwarte kroki archiwizujemy.
  IF ev.status = 'settled' THEN
    UPDATE public.event_steps s SET status = 'archived', updated_at = now(),
           status_note = CASE WHEN s.status = 'problem' THEN 'Problem: ' || s.status_note || ' · event rozliczony.' ELSE 'Event rozliczony.' END
     WHERE s.event_id = p_event AND s.status IN ('open','in_progress','problem');
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.update_event_step(p_step_id uuid, p_action text, p_note text DEFAULT NULL, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  actor uuid := public.sales_employee_id(); actor_name text; target_event uuid;
  s public.event_steps%ROWTYPE; can_act boolean; can_override boolean; blocked text; note text := nullif(btrim(p_note), '');
  new_status text; expected timestamptz; unloaded int;
BEGIN
  IF actor IS NULL OR public.current_session_is_seller_portal() THEN
    RAISE EXCEPTION 'Wymagane konto pracownika CRM.' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('take','start','done','problem','reopen','skip') THEN
    RAISE EXCEPTION 'Nieprawidłowa czynność kroku.' USING ERRCODE = '22023';
  END IF;
  IF note IS NOT NULL AND length(note) > 2000 THEN
    RAISE EXCEPTION 'Notatka może mieć najwyżej 2000 znaków.' USING ERRCODE = '22023';
  END IF;
  SELECT st.event_id INTO target_event FROM public.event_steps st WHERE st.id = p_step_id;
  IF target_event IS NULL OR NOT public.can_view_event_steps(target_event) THEN
    RAISE EXCEPTION 'Nie znaleziono kroku.' USING ERRCODE = 'P0002';
  END IF;
  -- Kolejność blokad jak w całym procesie: wydarzenie → blokada doradcza → krok.
  PERFORM 1 FROM public.events WHERE id = target_event FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext('event_steps:' || target_event::text));
  SELECT * INTO s FROM public.event_steps WHERE id = p_step_id FOR UPDATE;
  PERFORM set_config('mavinci.event_step_in_action', s.id::text, true);
  IF NOT public.event_step_stage_visible(s.event_id, s.stage) THEN
    RAISE EXCEPTION 'Nie znaleziono kroku.' USING ERRCODE = 'P0002';
  END IF;
  IF s.status = 'archived' THEN RAISE EXCEPTION 'Ten krok jest zamknięty (archiwum).' USING ERRCODE = '22023'; END IF;
  can_act := private.event_step_can_act(s.event_id, s.owner_role);
  can_override := private.event_step_can_override(s.event_id);
  SELECT coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname) INTO actor_name FROM public.employees e WHERE e.id = actor;
  SELECT string_agg(d.title, '; ' ORDER BY d.sort_order) INTO blocked FROM public.event_steps d
   WHERE d.event_id = s.event_id AND d.step_key = ANY(s.depends_on) AND d.status NOT IN ('done','skipped','archived');

  IF p_action IN ('take','start','done','problem') AND NOT can_act THEN
    RAISE EXCEPTION 'Ten krok należy do innej roli. Poproś właściciela kroku albo kierownika o jego wykonanie.' USING ERRCODE = '42501';
  END IF;
  IF p_action IN ('take','start','done','problem','skip') AND s.status NOT IN ('open','in_progress','problem') THEN
    RAISE EXCEPTION 'Krok jest już zamknięty.' USING ERRCODE = '22023';
  END IF;
  IF p_action IN ('done','start') AND blocked IS NOT NULL THEN
    RAISE EXCEPTION 'Najpierw muszą być zamknięte: %', blocked USING ERRCODE = '22023';
  END IF;

  IF p_action = 'take' THEN
    UPDATE public.event_steps SET assignee_id = actor, assigned_manually = true, updated_at = now() WHERE id = s.id;
    new_status := s.status;

  ELSIF p_action = 'start' THEN
    IF s.status NOT IN ('open','problem') THEN RAISE EXCEPTION 'Krok jest już w toku.' USING ERRCODE = '22023'; END IF;
    IF s.source = 'system' THEN RAISE EXCEPTION 'Ten krok potwierdza się przyciskiem „Gotowe”.' USING ERRCODE = '22023'; END IF;
    BEGIN expected := nullif(p_payload->>'expected_at', '')::timestamptz;
    EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa data dostawy.' USING ERRCODE = '22023'; END;
    UPDATE public.event_steps SET status = 'in_progress', status_note = coalesce(note, status_note),
           ordered_at = CASE WHEN kind = 'order' THEN coalesce(ordered_at, now()) ELSE ordered_at END,
           supplier = coalesce(nullif(left(btrim(p_payload->>'supplier'), 300), ''), supplier),
           expected_at = coalesce(expected, expected_at),
           assignee_id = coalesce(assignee_id, actor), updated_at = now()
     WHERE id = s.id;
    new_status := 'in_progress';

  ELSIF p_action = 'done' THEN
    IF s.step_key = 'manager_appointed' THEN
      RAISE EXCEPTION 'Kierownika realizacji wyznacza się w zakładce Zespół — krok zamknie się sam.' USING ERRCODE = '22023';
    ELSIF s.step_key IN ('settlement_invoice','settlement_paid') THEN
      RAISE EXCEPTION 'Ten krok zamyka się sam po wystawieniu faktury lub zaksięgowaniu wpłaty.' USING ERRCODE = '22023';
    ELSIF s.step_key = ANY(private.event_step_auto_keys()) THEN
      RAISE EXCEPTION 'Ten krok zamyka się sam, gdy dane w evencie są uzupełnione — przejdź do zakładki opisanej w kroku.' USING ERRCODE = '22023';
    ELSIF s.step_key = 'warehouse_accept' THEN
      PERFORM public.accept_warehouse_event(s.event_id);
    ELSIF s.step_key = 'warehouse_ready' THEN
      PERFORM public.advance_warehouse_event(s.event_id, 'ready');
    ELSIF s.step_key = 'realization_start' THEN
      PERFORM public.advance_realization(s.event_id, 'start', note);
    ELSIF s.step_key = 'realization_complete' THEN
      IF note IS NULL OR length(note) < 5 THEN RAISE EXCEPTION 'Dodaj krótki raport z realizacji.' USING ERRCODE = '22023'; END IF;
      -- Event już się odbył, a start nie został potwierdzony: kierownik kończy realizację z raportem (start = początek eventu).
      IF public.is_realization_manager(s.event_id) THEN
        UPDATE public.event_realizations rr SET started_at = least(e.event_date, clock_timestamp()), started_by = actor
          FROM public.events e
         WHERE rr.event_id = s.event_id AND e.id = s.event_id AND rr.started_at IS NULL
           AND e.event_date IS NOT NULL AND e.event_date <= now();
      END IF;
      PERFORM public.advance_realization(s.event_id, 'complete', note);
    ELSIF s.step_key = 'dispatch_out' THEN
      SELECT count(*) INTO unloaded FROM public.event_equipment x WHERE x.event_id = s.event_id
         AND NOT coalesce(x.is_loaded, false) AND NOT coalesce(x.removed_from_offer, false) AND NOT coalesce(x.is_optional, false);
      IF unloaded > 0 AND (note IS NULL OR length(note) < 5) THEN
        RAISE EXCEPTION 'Nieodhaczone pozycje załadunku: %. Odhacz je albo opisz rozbieżność w notatce.', unloaded USING ERRCODE = '22023';
      END IF;
      UPDATE public.events SET loading_confirmed = true, loading_confirmed_at = now(), loading_confirmed_by = actor,
             loading_locked = true, loading_notes = coalesce(note, loading_notes)
       WHERE id = s.event_id;
    END IF;
    UPDATE public.event_steps SET status = 'done', completed_at = coalesce(completed_at, now()), completed_by = coalesce(completed_by, actor),
           completed_by_name = coalesce(completed_by_name, actor_name), status_note = coalesce(note, status_note),
           assignee_id = coalesce(assignee_id, actor), updated_at = now()
     WHERE id = s.id;
    new_status := 'done';

  ELSIF p_action = 'problem' THEN
    IF note IS NULL OR length(note) < 5 THEN RAISE EXCEPTION 'Opisz problem (co, ile, co proponujesz).' USING ERRCODE = '22023'; END IF;
    UPDATE public.event_steps SET status = 'problem', status_note = note, updated_at = now() WHERE id = s.id;
    new_status := 'problem';

  ELSIF p_action = 'reopen' THEN
    IF s.status NOT IN ('done','skipped') THEN RAISE EXCEPTION 'Krok jest otwarty.' USING ERRCODE = '22023'; END IF;
    IF s.status = 'done' AND (s.step_key IN ('warehouse_accept','warehouse_ready','dispatch_out','realization_start',
         'realization_complete') OR s.step_key = ANY(private.event_step_auto_keys())) THEN
      RAISE EXCEPTION 'Ten krok wynika z procesu eventu — cofnij go tam, gdzie został potwierdzony.' USING ERRCODE = '22023';
    END IF;
    IF NOT can_override AND NOT (can_act AND s.completed_by = actor) THEN
      RAISE EXCEPTION 'Cofnąć krok może osoba, która go zamknęła, administrator albo osoba z uprawnieniem do zarządzania eventami.' USING ERRCODE = '42501';
    END IF;
    IF NOT can_override AND EXISTS (SELECT 1 FROM public.event_steps d WHERE d.event_id = s.event_id
               AND s.step_key = ANY(d.depends_on) AND d.status = 'done') THEN
      RAISE EXCEPTION 'Kolejny krok jest już potwierdzony — cofnięcie wymaga administratora.' USING ERRCODE = '42501';
    END IF;
    IF note IS NULL THEN RAISE EXCEPTION 'Podaj powód cofnięcia.' USING ERRCODE = '22023'; END IF;
    UPDATE public.event_steps SET status = 'open', completed_at = NULL, completed_by = NULL, completed_by_name = NULL,
           status_note = note, updated_at = now() WHERE id = s.id;
    new_status := 'open';

  ELSIF p_action = 'skip' THEN
    IF NOT can_override THEN
      RAISE EXCEPTION 'Pominąć krok może administrator albo osoba z uprawnieniem do zarządzania eventami.' USING ERRCODE = '42501';
    END IF;
    IF note IS NULL OR length(note) < 5 THEN RAISE EXCEPTION 'Podaj powód pominięcia.' USING ERRCODE = '22023'; END IF;
    UPDATE public.event_steps SET status = 'skipped', status_note = note, completed_at = now(), completed_by = actor,
           completed_by_name = actor_name, updated_at = now() WHERE id = s.id;
    new_status := 'skipped';
  END IF;

  INSERT INTO public.event_step_activity(step_id, event_id, action, from_status, to_status, note, performed_by, performed_by_name)
  VALUES (s.id, s.event_id, p_action, s.status, new_status, note, actor, actor_name);

  IF p_action = 'problem' THEN
    PERFORM private.notify_event_step(s.id, 'problem:' || s.id || ':' || floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint,
      'Problem w kroku realizacji', s.title || ' — ' || note, 'warning', true, false);
  END IF;

  PERFORM public.sync_event_steps(s.event_id);
  PERFORM set_config('mavinci.event_step_in_action', '', true);
  RETURN public.get_event_steps(s.event_id);
END $$;

CREATE OR REPLACE FUNCTION private.event_step_json(s public.event_steps, p_can_act boolean, p_can_override boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'id', s.id, 'event_id', s.event_id, 'key', s.step_key, 'stage', s.stage, 'kind', s.kind, 'source', s.source,
    'title', s.title, 'details', s.details, 'quantity', s.quantity, 'unit', s.unit, 'supplier', s.supplier,
    'owner_role', s.owner_role, 'due_at', s.due_at, 'status', s.status, 'status_note', s.status_note,
    'ordered_at', s.ordered_at, 'expected_at', s.expected_at, 'completed_at', s.completed_at,
    'completed_by_name', s.completed_by_name, 'blocks_ready', s.blocks_ready, 'sort_order', s.sort_order,
    'is_mine', s.assignee_id IS NOT NULL AND s.assignee_id = public.sales_employee_id(),
    'completed_by_me', s.completed_by IS NOT NULL AND s.completed_by = public.sales_employee_id(),
    'assignee', (SELECT jsonb_build_object('id', e.id, 'name', coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname),
                   'phone', e.phone_number) FROM public.employees e WHERE e.id = s.assignee_id),
    'blocked_by', coalesce((SELECT jsonb_agg(jsonb_build_object('key', d.step_key, 'title', d.title, 'owner_role', d.owner_role)
                   ORDER BY d.sort_order) FROM public.event_steps d WHERE d.event_id = s.event_id AND d.step_key = ANY(s.depends_on)
                    AND d.status NOT IN ('done','skipped','archived')), '[]'::jsonb),
    'overdue', s.status IN ('open','in_progress','problem') AND s.due_at IS NOT NULL AND s.due_at < now(),
    -- Przyjęcie w magazynie: tylko osoba, która może teraz przyjąć (uprawnienie, przekazanie przez sprzedawcę).
    'can_act', CASE WHEN s.step_key = 'warehouse_accept' THEN public.can_accept_warehouse_event(s.event_id) ELSE p_can_act END
               AND s.status IN ('open','in_progress','problem'),
    'can_override', p_can_override,
    'system_managed', s.step_key = ANY(private.event_step_auto_keys()),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object('action', a.action, 'to_status', a.to_status, 'note', a.note,
                   'by', a.performed_by_name, 'at', a.created_at) ORDER BY a.created_at DESC)
                   FROM (SELECT x.* FROM public.event_step_activity x WHERE x.step_id = s.id ORDER BY x.created_at DESC LIMIT 5) a), '[]'::jsonb)
  ) || jsonb_build_object(
    'default_due_at', s.default_due_at,
    'due_overridden', EXISTS (SELECT 1 FROM public.event_step_deadlines d WHERE d.event_id = s.event_id AND d.step_key = s.step_key),
    'listed_from', nullif(private.event_step_listed_from(s), '-infinity'::timestamptz),
    'caretaker', CASE WHEN s.step_key = 'warehouse_accept' THEN (SELECT jsonb_build_object('id', h.caretaker_id, 'name', h.caretaker_name)
                   FROM public.event_warehouse_handoffs h WHERE h.event_id = s.event_id AND h.caretaker_id IS NOT NULL) END,
    'can_accept_for', s.step_key = 'warehouse_accept' AND s.status IN ('open','in_progress','problem')
                   AND private.is_crm_admin(public.sales_employee_id())
  );
$$;

CREATE OR REPLACE FUNCTION public.get_event_steps(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE override boolean; roles jsonb; steps jsonb; docs boolean;
BEGIN
  IF NOT public.can_view_event_steps(p_event_id) THEN
    RAISE EXCEPTION 'Brak dostępu do kroków tego eventu.' USING ERRCODE = '42501';
  END IF;
  override := private.event_step_can_override(p_event_id);
  docs := public.can_view_event_area(p_event_id, 'commercial_docs');
  SELECT jsonb_object_agg(role, private.event_step_can_act(p_event_id, role)) INTO roles
    FROM unnest(ARRAY['sales','warehouse','manager','driver','admin','author']) role;
  SELECT coalesce(jsonb_agg(private.event_step_json(s, coalesce((roles->>s.owner_role)::boolean, false), override)
                  ORDER BY s.sort_order, s.created_at), '[]'::jsonb)
    INTO steps FROM public.event_steps s WHERE s.event_id = p_event_id AND s.status <> 'archived'
     AND (docs OR s.stage NOT IN ('formalities','settlement'));
  RETURN jsonb_build_object(
    'event_id', p_event_id,
    'my_roles', roles,
    'can_override', override,
    'can_add', EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event_id
                 AND e.status::text IN ('offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced'))
               AND (override OR public.is_realization_manager(p_event_id) OR public.can_prepare_warehouse_event(p_event_id)
                    OR public.can_direct_realization(p_event_id) OR coalesce((roles->>'sales')::boolean, false)),
    'steps', steps,
    -- Na kogo czekamy: otwarte kroki bez niezamkniętych poprzedników, według terminu.
    'waiting_for', coalesce((SELECT jsonb_agg(w ORDER BY (w->>'due_at')::timestamptz NULLS LAST, (w->>'sort_order')::int)
       FROM jsonb_array_elements(steps) w
       WHERE w->>'status' IN ('open','in_progress','problem') AND jsonb_array_length(w->'blocked_by') = 0), '[]'::jsonb),
    'progress', coalesce((SELECT jsonb_object_agg(x.stage, jsonb_build_object('total', x.total, 'done', x.done)) FROM (
       SELECT s.stage, count(*) total, count(*) FILTER (WHERE s.status IN ('done','skipped')) done
         FROM public.event_steps s WHERE s.event_id = p_event_id AND s.status <> 'archived'
          AND (docs OR s.stage NOT IN ('formalities','settlement')) GROUP BY s.stage) x), '{}'::jsonb),
    'show_commercial', docs,
    -- Własne terminy kroków (sekcja „Terminy kroków” w zakładce Przegląd) i profil kroków z kategorii eventu.
    'can_set_deadlines', private.event_step_can_set_deadlines(p_event_id),
    'step_profile', (SELECT coalesce(c.step_profile, 'standard') FROM public.events e
                       LEFT JOIN public.event_categories c ON c.id = e.category_id WHERE e.id = p_event_id)
  );
END $$;

CREATE OR REPLACE FUNCTION private.notify_event_step(p_step uuid, p_key text, p_title text, p_message text,
  p_type text DEFAULT 'info', p_include_leads boolean DEFAULT false, p_include_admins boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE s public.event_steps%ROWTYPE; ev public.events%ROWTYPE; nid uuid; actor uuid := public.sales_employee_id();
BEGIN
  SELECT * INTO s FROM public.event_steps WHERE id = p_step;
  SELECT * INTO ev FROM public.events WHERE id = s.event_id;
  IF s.id IS NULL OR ev.id IS NULL THEN RETURN false; END IF;
  INSERT INTO public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
  VALUES ('event', p_title, format('Event „%s”: %s', ev.name, p_message), p_type, 'event', ev.id::text,
          '/crm/events/' || ev.id || '?tab=overview',
          jsonb_build_object('event_step_key', p_key, 'event_id', ev.id, 'step_id', s.id, 'initial_tab', 'overview'))
  ON CONFLICT DO NOTHING RETURNING id INTO nid;
  IF nid IS NULL THEN RETURN false; END IF;
  INSERT INTO public.notification_recipients(notification_id, user_id)
  SELECT DISTINCT nid, e.id FROM public.employees e
   WHERE e.is_active AND e.id IS DISTINCT FROM actor AND public.employee_can_access_company(e.id, ev.my_company_id) AND (
     e.id = s.assignee_id
     OR (s.assignee_id IS NULL AND (
          (s.owner_role = 'warehouse' AND public.employee_can_prepare_event(e.id, ev.id) AND private.warehouse_intake_allowed(e.id))
       OR (s.owner_role = 'admin' AND (e.role = 'admin' OR e.access_level = 'admin'))
       OR (s.owner_role IN ('manager','author','sales') AND ev.created_by IN (e.id, e.auth_user_id))
       OR (s.owner_role = 'driver' AND e.id = public.event_step_assignee(ev.id, 'manager'))))
     OR (p_include_leads AND ((s.stage NOT IN ('formalities','settlement') AND e.id = public.event_step_assignee(ev.id, 'manager'))
                              OR ev.created_by IN (e.id, e.auth_user_id)))
     OR (p_include_admins AND (e.role = 'admin' OR e.access_level = 'admin')))
  ON CONFLICT DO NOTHING;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.assign_warehouse_preparer_to_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 -- Do zespołu trafia opiekun przygotowania (przyjmujący albo pracownik wskazany przez administratora).
 IF coalesce(NEW.caretaker_id, NEW.accepted_by) IS NULL OR NEW.accepted_at IS NULL THEN RETURN NEW; END IF;
 INSERT INTO public.employee_assignments(event_id,employee_id,status,role,responsibilities,responded_at)
 VALUES(NEW.event_id,coalesce(NEW.caretaker_id,NEW.accepted_by),'accepted','Przygotowanie magazynu','Odpowiedzialność za przygotowanie eventu w magazynie.',NEW.accepted_at)
 ON CONFLICT(event_id,employee_id) DO UPDATE SET
 status='accepted', responded_at=coalesce(employee_assignments.responded_at,excluded.responded_at),
 role=coalesce(nullif(employee_assignments.role,''),excluded.role),
 responsibilities=CASE WHEN coalesce(employee_assignments.responsibilities,'') LIKE '%Odpowiedzialność za przygotowanie eventu w magazynie.%'
 THEN employee_assignments.responsibilities ELSE concat_ws(E'\n',nullif(employee_assignments.responsibilities,''),excluded.responsibilities) END;
 RETURN NEW;
END $$;

-- 5. Kolejka „Moje kroki”: krok jest u osoby, u której jest piłka --------------------------------------------------------
-- Przyjęcie w magazynie — osoby z uprawnieniem przyjmowania, dopiero po przekazaniu przez sprzedawcę; dalsze kroki
-- magazynu — opiekun przygotowania; kroki kierownika — wyznaczony kierownik; rozliczenie — osoby od faktur; pozostałe —
-- przypisana osoba albo autor eventu. Administrator nie dostaje cudzych kroków.
CREATE OR REPLACE FUNCTION private.event_step_in_my_queue(p_step public.event_steps)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE actor uuid := public.sales_employee_id();
BEGIN
  IF actor IS NULL THEN RETURN false; END IF;
  IF p_step.step_key = 'warehouse_accept' THEN
    RETURN public.can_accept_warehouse_event(p_step.event_id);
  END IF;
  IF p_step.assignee_id IS NOT NULL THEN
    RETURN p_step.assignee_id = actor AND private.event_step_can_act(p_step.event_id, p_step.owner_role);
  END IF;
  RETURN CASE p_step.owner_role
    WHEN 'warehouse' THEN private.warehouse_intake_allowed(actor) AND public.employee_can_prepare_event(actor, p_step.event_id)
    WHEN 'admin' THEN public.can_manage_invoices()
    WHEN 'manager' THEN public.is_realization_manager(p_step.event_id)
    WHEN 'driver' THEN public.is_realization_manager(p_step.event_id)
    ELSE EXISTS (SELECT 1 FROM public.events v JOIN public.employees e ON e.id = actor
                  WHERE v.id = p_step.event_id AND v.created_by IN (e.id, e.auth_user_id))
  END;
END $$;

CREATE OR REPLACE FUNCTION public.get_my_event_steps()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE actor uuid := public.sales_employee_id();
BEGIN
  IF actor IS NULL OR public.current_session_is_seller_portal() THEN
    RAISE EXCEPTION 'Wymagane konto pracownika CRM.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(x.j || jsonb_build_object('event', jsonb_build_object('id', ev.id, 'name', ev.name,
             'event_date', ev.event_date, 'location', ev.location))
           ORDER BY x.due NULLS LAST, ev.event_date, x.sort_order)
      FROM (
        SELECT s.event_id, s.due_at AS due, s.sort_order,
               private.event_step_json(s, true, private.event_step_can_override(s.event_id)) AS j
          FROM public.event_steps s
          JOIN public.events v ON v.id = s.event_id AND v.status::text NOT IN ('cancelled','settled')
         WHERE s.status IN ('open','in_progress','problem')
           -- Krok trafia na listę w swoim oknie (private.event_step_listed_from), a nie od akceptacji oferty.
           AND coalesce(private.event_step_listed_from(s), '-infinity'::timestamptz) <= now()
           AND public.employee_can_access_company(actor, v.my_company_id)
           AND NOT EXISTS (SELECT 1 FROM public.event_steps d WHERE d.event_id = s.event_id AND d.step_key = ANY(s.depends_on)
                            AND d.status NOT IN ('done','skipped','archived'))
           AND private.event_step_in_my_queue(s)
           AND public.event_step_stage_visible(s.event_id, s.stage)
         ORDER BY s.due_at NULLS LAST
         LIMIT 300
      ) x JOIN public.events ev ON ev.id = x.event_id), '[]'::jsonb);
END $$;

-- 6. Przyjęcie w magazynie ----------------------------------------------------------------------------------------------
-- Powiadomienie sprzedających o przyjęciu (jak dotąd; wspólne dla przyjęcia przez magazyn i przez administratora).
CREATE OR REPLACE FUNCTION private.notify_warehouse_accepted(p_event public.events, p_actor uuid, p_actor_name text, p_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE nid uuid;
BEGIN
  INSERT INTO public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
  VALUES ('event', 'Magazyn przyjął realizację', format('%s przyjął/przyjęła event „%s” do przygotowania.', p_actor_name, p_event.name),
          'success', 'event', p_event.id::text, '/crm/events/' || p_event.id || '?tab=overview',
          jsonb_build_object('warehouse_key', 'warehouse-accepted:' || p_event.id, 'event_id', p_event.id, 'accepted_by', p_actor,
                             'accepted_by_name', p_actor_name, 'accepted_at', p_at))
  ON CONFLICT DO NOTHING RETURNING id INTO nid;
  IF nid IS NULL THEN RETURN; END IF;
  INSERT INTO public.notification_recipients(notification_id, user_id)
  SELECT DISTINCT nid, e.id FROM public.employees e
   WHERE e.is_active AND e.id <> p_actor AND public.employee_can_access_company(e.id, p_event.my_company_id)
     AND (p_event.created_by IN (e.id, e.auth_user_id)
       OR EXISTS (SELECT 1 FROM public.offers o WHERE o.event_id = p_event.id AND o.status::text = 'accepted' AND o.created_by = e.id)
       OR EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = p_event.contact_person_id AND c.owner_id = e.id)
       OR EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = p_event.organization_id AND o.owner_id = e.id)
       OR EXISTS (SELECT 1 FROM public.offers o JOIN public.tasks t ON t.id = o.inquiry_id
                   WHERE o.event_id = p_event.id AND o.status::text = 'accepted' AND t.inquiry_owner_id = e.id))
  ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.accept_warehouse_event(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE ev public.events%ROWTYPE; handoff public.event_warehouse_handoffs%ROWTYPE; actor uuid := public.sales_employee_id(); v_actor_name text;
BEGIN
  IF actor IS NULL OR NOT public.can_prepare_warehouse_event(p_event_id) THEN
    RAISE EXCEPTION 'Nie masz uprawnień do przyjęcia tej realizacji.' USING ERRCODE = '42501';
  END IF;
  IF NOT private.warehouse_intake_allowed(actor) THEN
    RAISE EXCEPTION 'Event do magazynu przyjmuje osoba z uprawnieniem „Przyjmowanie eventów w magazynie”.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ev FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF ev.status::text NOT IN ('offer_accepted','in_preparation') THEN
    RAISE EXCEPTION 'Ten event nie oczekuje na rozpoczęcie przygotowania.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.event_warehouse_handoffs(event_id) VALUES (p_event_id) ON CONFLICT DO NOTHING;
  SELECT * INTO handoff FROM public.event_warehouse_handoffs WHERE event_id = p_event_id FOR UPDATE;
  IF handoff.accepted_at IS NOT NULL THEN RETURN to_jsonb(handoff); END IF;
  IF EXISTS (SELECT 1 FROM public.event_steps s WHERE s.event_id = p_event_id AND s.step_key = 'sales_handoff'
              AND s.status IN ('open','in_progress','problem')) THEN
    RAISE EXCEPTION 'Sprzedawca jeszcze nie przekazał tego eventu do magazynu.' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(nullif(concat_ws(' ', name, surname), ''), nickname, 'Pracownik magazynu') INTO v_actor_name
    FROM public.employees WHERE id = actor;
  UPDATE public.event_warehouse_handoffs
     SET accepted_by = actor, accepted_by_name = v_actor_name, accepted_at = clock_timestamp(),
         caretaker_id = actor, caretaker_name = v_actor_name, handed_over_at = coalesce(handed_over_at, clock_timestamp())
   WHERE event_id = p_event_id RETURNING * INTO handoff;
  UPDATE public.events SET status = 'in_preparation' WHERE id = p_event_id AND status::text = 'offer_accepted';
  PERFORM private.notify_warehouse_accepted(ev, actor, v_actor_name, handoff.accepted_at);
  RETURN to_jsonb(handoff);
END $$;

-- Administrator w wyjątkowej sytuacji (urlop, choroba): przyjęcie zapisane na niego, wskazany pracownik magazynu zostaje
-- opiekunem przygotowania (prowadzi dalsze kroki magazynu, trafia do zespołu eventu, dostaje jedno powiadomienie).
-- Wspólne dla CRM, aplikacji i trybu testowego („widok jako” — administrator działa jako on sam).
CREATE OR REPLACE FUNCTION private.accept_warehouse_event_for_impl(p_actor uuid, p_event_id uuid, p_caretaker_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE ev public.events%ROWTYPE; handoff public.event_warehouse_handoffs%ROWTYPE; actor uuid := p_actor;
  v_actor_name text; v_caretaker_name text; nid uuid;
BEGIN
  IF actor IS NULL OR NOT private.is_crm_admin(actor) THEN
    RAISE EXCEPTION 'Przyjęcie do magazynu ze wskazaniem opiekuna jest dostępne dla administratora.' USING ERRCODE = '42501';
  END IF;
  IF p_event_id IS NULL OR p_caretaker_id IS NULL THEN
    RAISE EXCEPTION 'Wybierz pracownika magazynu, który poprowadzi przygotowanie.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO ev FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF ev.id IS NULL OR NOT public.employee_can_access_company(actor, ev.my_company_id) THEN
    RAISE EXCEPTION 'Nie znaleziono eventu.' USING ERRCODE = 'P0002';
  END IF;
  IF ev.status::text NOT IN ('offer_accepted','in_preparation') THEN
    RAISE EXCEPTION 'Ten event nie oczekuje na rozpoczęcie przygotowania.' USING ERRCODE = '22023';
  END IF;
  IF NOT (public.employee_can_prepare_event(p_caretaker_id, p_event_id) AND private.warehouse_intake_allowed(p_caretaker_id)) THEN
    RAISE EXCEPTION 'Opiekunem przygotowania może być pracownik z uprawnieniem „Przyjmowanie eventów w magazynie” i dostępem do marki eventu.'
      USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.event_warehouse_handoffs(event_id) VALUES (p_event_id) ON CONFLICT DO NOTHING;
  SELECT * INTO handoff FROM public.event_warehouse_handoffs WHERE event_id = p_event_id FOR UPDATE;
  IF handoff.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Event jest już przyjęty do magazynu (%).', handoff.accepted_by_name USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(nullif(concat_ws(' ', name, surname), ''), nickname, 'Administrator') INTO v_actor_name
    FROM public.employees WHERE id = actor;
  SELECT coalesce(nullif(concat_ws(' ', name, surname), ''), nickname, 'Pracownik magazynu') INTO v_caretaker_name
    FROM public.employees WHERE id = p_caretaker_id;
  UPDATE public.event_warehouse_handoffs
     SET accepted_by = actor, accepted_by_name = v_actor_name, accepted_at = clock_timestamp(),
         caretaker_id = p_caretaker_id, caretaker_name = v_caretaker_name, handed_over_at = coalesce(handed_over_at, clock_timestamp())
   WHERE event_id = p_event_id RETURNING * INTO handoff;
  UPDATE public.events SET status = 'in_preparation' WHERE id = p_event_id AND status::text = 'offer_accepted';
  PERFORM private.notify_warehouse_accepted(ev, actor, v_actor_name, handoff.accepted_at);
  IF p_caretaker_id <> actor THEN
    INSERT INTO public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
    VALUES ('event', 'Prowadzisz przygotowanie eventu',
            format('%s przyjął event „%s” do magazynu i wskazał Ciebie jako opiekuna przygotowania.', v_actor_name, ev.name),
            'info', 'event', p_event_id::text, '/crm/events/' || p_event_id || '?tab=overview',
            jsonb_build_object('warehouse_key', 'warehouse-caretaker:' || p_event_id || ':' || p_caretaker_id,
                               'event_id', p_event_id, 'initial_tab', 'overview'))
    ON CONFLICT DO NOTHING RETURNING id INTO nid;
    IF nid IS NOT NULL THEN
      INSERT INTO public.notification_recipients(notification_id, user_id) VALUES (nid, p_caretaker_id) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  PERFORM public.sync_event_steps(p_event_id);
  RETURN jsonb_build_object('ok', true, 'accepted_by_name', v_actor_name, 'caretaker_id', p_caretaker_id, 'caretaker_name', v_caretaker_name);
END $$;

CREATE OR REPLACE FUNCTION public.accept_warehouse_event_for(p_event_id uuid, p_caretaker_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF public.current_session_is_seller_portal() THEN
    RAISE EXCEPTION 'Przyjęcie do magazynu ze wskazaniem opiekuna jest dostępne dla administratora.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.accept_warehouse_event_for_impl(public.sales_employee_id(), p_event_id, p_caretaker_id);
  RETURN public.get_event_steps(p_event_id);
END $$;

-- Lista opiekunów do wyboru w oknie administratora (osoby z uprawnieniem przyjmowania; dopóki nikt go nie ma — magazyn).
CREATE OR REPLACE FUNCTION private.warehouse_intake_candidates_impl(p_actor uuid, p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_actor IS NULL OR NOT private.is_crm_admin(p_actor) THEN
    RAISE EXCEPTION 'Lista opiekunów magazynu jest dostępna dla administratora.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'name', coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname),
                       'intake', private.has_warehouse_intake(e.id))
           ORDER BY private.has_warehouse_intake(e.id) DESC, e.name, e.surname)
      FROM public.employees e
     WHERE e.is_active AND public.employee_can_prepare_event(e.id, p_event_id) AND private.warehouse_intake_allowed(e.id)), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.get_warehouse_intake_candidates(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF public.current_session_is_seller_portal() THEN
    RAISE EXCEPTION 'Lista opiekunów magazynu jest dostępna dla administratora.' USING ERRCODE = '42501';
  END IF;
  RETURN private.warehouse_intake_candidates_impl(public.sales_employee_id(), p_event_id);
END $$;

-- Tryb testowy („widok jako”, docs/test-mode.md): administrator oglądający widok magazyniera przyjmuje event naprawdę
-- i jako on sam — zapis na jego nazwisko, wybór opiekuna jak w karcie eventu. Wywołuje wyłącznie serwer CRM
-- (/bridge/test-mode/admin-action, klucz serwisowy) po sprawdzeniu sesji trybu testowego.
CREATE OR REPLACE FUNCTION private.test_mode_session_admin(p_session uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_admin uuid;
BEGIN
  SELECT s.admin_employee_id INTO v_admin FROM private.test_mode_sessions s
   WHERE s.id = p_session AND s.ended_at IS NULL AND s.expires_at > now() AND s.target_kind = 'employee';
  IF v_admin IS NULL OR NOT private.is_crm_admin(v_admin) THEN
    RAISE EXCEPTION 'Sesja trybu testowego wygasła — wyjdź z trybu i wejdź ponownie.' USING ERRCODE = '42501';
  END IF;
  RETURN v_admin;
END $$;

CREATE OR REPLACE FUNCTION public.test_mode_warehouse_intake_candidates(p_session uuid, p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  RETURN private.warehouse_intake_candidates_impl(private.test_mode_session_admin(p_session), p_event_id);
END $$;

CREATE OR REPLACE FUNCTION public.test_mode_accept_warehouse_event_for(p_session uuid, p_event_id uuid, p_caretaker_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  RETURN private.accept_warehouse_event_for_impl(private.test_mode_session_admin(p_session), p_event_id, p_caretaker_id);
END $$;

-- Kolejka magazynu powstaje przy akceptacji oferty, ale magazyn dowiaduje się dopiero, gdy sprzedawca przekaże event.
CREATE OR REPLACE FUNCTION public.queue_event_for_warehouse()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.status::text <> 'offer_accepted' THEN RETURN NEW; END IF;
  INSERT INTO public.event_warehouse_handoffs(event_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

-- Przekazanie eventu przez sprzedawcę (krok „Przekaż realizację do magazynu”): znacznik w kolejce magazynu i jedno
-- powiadomienie dla osób, które przyjmują eventy do magazynu. Cofnięcie kroku zdejmuje znacznik (przed przyjęciem).
CREATE OR REPLACE FUNCTION private.event_steps_warehouse_handover()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE ev public.events%ROWTYPE; nid uuid; actor uuid := public.sales_employee_id();
  handed boolean := NEW.status IN ('done','skipped');
BEGIN
  BEGIN
    UPDATE public.event_warehouse_handoffs h
       SET handed_over_at = CASE WHEN handed THEN coalesce(h.handed_over_at, clock_timestamp()) END
     WHERE h.event_id = NEW.event_id AND h.accepted_at IS NULL AND (h.handed_over_at IS NULL) = handed;
    IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
      SELECT * INTO ev FROM public.events WHERE id = NEW.event_id;
      IF ev.status::text IN ('offer_accepted','in_preparation')
         AND NOT EXISTS (SELECT 1 FROM public.event_warehouse_handoffs h WHERE h.event_id = ev.id AND h.accepted_at IS NOT NULL) THEN
        INSERT INTO public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
        VALUES ('event', 'Event przekazany do magazynu',
                format('Event „%s”%s czeka na przyjęcie do przygotowania.', ev.name,
                       coalesce(' (' || to_char(ev.event_date AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY') || ')', '')),
                'info', 'event', ev.id::text, '/crm/events/' || ev.id || '?tab=overview',
                jsonb_build_object('warehouse_key', 'warehouse-handover:' || ev.id, 'event_id', ev.id, 'event_name', ev.name,
                                   'initial_tab', 'overview'))
        ON CONFLICT DO NOTHING RETURNING id INTO nid;
        IF nid IS NOT NULL THEN
          INSERT INTO public.notification_recipients(notification_id, user_id)
          SELECT nid, e.id FROM public.employees e
           WHERE e.is_active AND e.id IS DISTINCT FROM actor
             AND public.employee_can_prepare_event(e.id, ev.id) AND private.warehouse_intake_allowed(e.id)
          ON CONFLICT DO NOTHING;
        END IF;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'event_steps warehouse handover failed: % (%)', SQLERRM, SQLSTATE;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS event_steps_warehouse_handover ON public.event_steps;
CREATE TRIGGER event_steps_warehouse_handover AFTER UPDATE OF status ON public.event_steps
  FOR EACH ROW WHEN (NEW.step_key = 'sales_handoff' AND NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION private.event_steps_warehouse_handover();

-- Zespół magazynu: także przy zmianie opiekuna.
DROP TRIGGER IF EXISTS assign_warehouse_preparer_to_team ON public.event_warehouse_handoffs;
CREATE TRIGGER assign_warehouse_preparer_to_team AFTER INSERT OR UPDATE OF accepted_at, accepted_by, caretaker_id
  ON public.event_warehouse_handoffs FOR EACH ROW EXECUTE FUNCTION public.assign_warehouse_preparer_to_team();

-- Zmiana kategorii eventu zmienia profil kroków.
DROP TRIGGER IF EXISTS event_steps_sync_events ON public.events;
CREATE TRIGGER event_steps_sync_events AFTER INSERT OR UPDATE OF status, event_date, event_end_date, loading_confirmed, created_by,
  location, location_id, contact_person_id, organization_id, category_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION private.event_steps_after_row();

-- Zmiana profilu kroków kategorii przelicza kroki jej bieżących eventów i eventów z otwartymi krokami.
CREATE OR REPLACE FUNCTION private.event_category_steps_resync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE target uuid;
BEGIN
  FOR target IN
    SELECT e.id FROM public.events e
     WHERE e.category_id = NEW.id
       AND ((e.status::text IN ('offer_accepted','in_preparation','ready_for_live','in_progress')
             AND coalesce(e.event_end_date, e.event_date) >= now() - interval '2 days')
            OR EXISTS (SELECT 1 FROM public.event_steps st WHERE st.event_id = e.id AND st.status IN ('open','in_progress','problem')))
  LOOP
    PERFORM private.safe_sync_event_steps(target);
  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS event_category_steps_resync ON public.event_categories;
CREATE TRIGGER event_category_steps_resync AFTER UPDATE OF step_profile ON public.event_categories
  FOR EACH ROW WHEN (OLD.step_profile IS DISTINCT FROM NEW.step_profile)
  EXECUTE FUNCTION private.event_category_steps_resync();

-- 7. Własne terminy kroków eventu ----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_event_step_deadline(p_event_id uuid, p_step_key text, p_due_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE actor uuid := public.sales_employee_id(); v_actor_name text; s public.event_steps%ROWTYPE; ev public.events%ROWTYPE;
  v_note text;
BEGIN
  IF actor IS NULL OR public.current_session_is_seller_portal() THEN
    RAISE EXCEPTION 'Wymagane konto pracownika CRM.' USING ERRCODE = '42501';
  END IF;
  IF p_event_id IS NULL OR NOT private.event_step_can_set_deadlines(p_event_id) THEN
    RAISE EXCEPTION 'Terminy kroków ustawia autor eventu, sprzedawca albo administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ev FROM public.events WHERE id = p_event_id FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext('event_steps:' || p_event_id::text));
  SELECT * INTO s FROM public.event_steps st WHERE st.event_id = p_event_id AND st.step_key = p_step_key AND st.status <> 'archived';
  IF s.id IS NULL OR s.source = 'manual' OR NOT public.event_step_stage_visible(p_event_id, s.stage) THEN
    RAISE EXCEPTION 'Nie znaleziono kroku.' USING ERRCODE = 'P0002';
  END IF;
  IF s.status IN ('done','skipped') THEN
    RAISE EXCEPTION 'Krok jest już zamknięty — termin się nie zmieni.' USING ERRCODE = '22023';
  END IF;
  IF p_due_at IS NOT NULL THEN
    IF p_due_at < now() - interval '5 minutes' THEN
      RAISE EXCEPTION 'Termin nie może być w przeszłości.' USING ERRCODE = '22023';
    END IF;
    IF p_due_at > greatest(coalesce(ev.event_end_date, ev.event_date), ev.event_date, now()) + interval '60 days' THEN
      RAISE EXCEPTION 'Termin może wypaść najpóźniej 60 dni po evencie.' USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname) INTO v_actor_name FROM public.employees e WHERE e.id = actor;
  IF p_due_at IS NULL THEN
    DELETE FROM public.event_step_deadlines WHERE event_id = p_event_id AND step_key = p_step_key;
    v_note := 'Przywrócono domyślny termin'
           || coalesce(': ' || to_char(s.default_due_at AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI'), '') || '.';
  ELSE
    INSERT INTO public.event_step_deadlines(event_id, step_key, due_at, updated_by, updated_by_name, updated_at)
    VALUES (p_event_id, p_step_key, p_due_at, actor, v_actor_name, now())
    ON CONFLICT (event_id, step_key) DO UPDATE SET due_at = excluded.due_at, updated_by = excluded.updated_by,
      updated_by_name = excluded.updated_by_name, updated_at = now();
    v_note := 'Termin: ' || to_char(p_due_at AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI')
           || coalesce(' (domyślnie ' || to_char(s.default_due_at AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || ')', '') || '.';
  END IF;
  INSERT INTO public.event_step_activity(step_id, event_id, action, from_status, to_status, note, performed_by, performed_by_name)
  VALUES (s.id, s.event_id, 'deadline', s.status, s.status, v_note, actor, v_actor_name);
  PERFORM public.sync_event_steps(p_event_id);
  RETURN public.get_event_steps(p_event_id);
END $$;

-- 8. Powiadomienia tylko przy przekroczeniu terminu ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.notify_event_step_admins(p_step uuid, p_key text, p_title text, p_message text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE s public.event_steps%ROWTYPE; ev public.events%ROWTYPE; nid uuid;
BEGIN
  SELECT * INTO s FROM public.event_steps WHERE id = p_step;
  SELECT * INTO ev FROM public.events WHERE id = s.event_id;
  IF s.id IS NULL OR ev.id IS NULL THEN RETURN false; END IF;
  INSERT INTO public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
  VALUES ('event', p_title, format('Event „%s”: %s', ev.name, p_message), 'error', 'event', ev.id::text,
          '/crm/events/' || ev.id || '?tab=overview',
          jsonb_build_object('event_step_key', p_key, 'event_id', ev.id, 'step_id', s.id, 'initial_tab', 'overview'))
  ON CONFLICT DO NOTHING RETURNING id INTO nid;
  IF nid IS NULL THEN RETURN false; END IF;
  INSERT INTO public.notification_recipients(notification_id, user_id)
  SELECT nid, e.id FROM public.employees e
   WHERE e.is_active AND (e.role = 'admin' OR e.access_level = 'admin') AND public.employee_can_access_company(e.id, ev.my_company_id)
  ON CONFLICT DO NOTHING;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.run_event_steps_maintenance()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE target uuid; synced int := 0; sent int := 0; s record; local_hour int; due_label text;
BEGIN
  -- Siatka bezpieczeństwa: resynchronizacja bieżących eventów i tych, które mają otwarte kroki (także wygaszanie po fakcie).
  FOR target IN
    SELECT e.id FROM public.events e
     WHERE (e.status::text IN ('offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced')
            AND coalesce(e.event_end_date, e.event_date) >= now() - interval '2 days'
            AND e.event_date <= now() + interval '365 days')
        OR EXISTS (SELECT 1 FROM public.event_steps st WHERE st.event_id = e.id AND st.status IN ('open','in_progress','problem'))
     ORDER BY e.event_date LIMIT 300
  LOOP
    PERFORM private.safe_sync_event_steps(target);
    synced := synced + 1;
  END LOOP;

  local_hour := extract(hour FROM now() AT TIME ZONE 'Europe/Warsaw');
  IF local_hour < 7 OR local_hour >= 20 THEN
    RETURN jsonb_build_object('synced', synced, 'notified', 0, 'quiet_hours', true);
  END IF;

  -- Raz na krok i termin: właściciel kroku po terminie (po evencie bez zakończenia — kierownik: „Czy event się odbył?”);
  -- przyjęcie w magazynie, kierownik albo „Gotowe” po terminie na 3 dni przed eventem — administratorzy.
  -- Bez „Nowy krok” i „termin mija w ciągu doby”.
  FOR s IN
    SELECT st.id, st.title, st.due_at, st.step_key, e.event_date
      FROM public.event_steps st JOIN public.events e ON e.id = st.event_id AND e.status::text NOT IN ('cancelled','settled')
     WHERE st.status IN ('open','in_progress','problem')
       AND st.due_at IS NOT NULL AND st.due_at < now() AND st.due_at > now() - interval '14 days'
       AND NOT EXISTS (SELECT 1 FROM public.event_steps d WHERE d.event_id = st.event_id AND d.step_key = ANY(st.depends_on)
                        AND d.status NOT IN ('done','skipped','archived'))
     ORDER BY st.due_at LIMIT 1000
  LOOP
    due_label := to_char(s.due_at AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI');
    IF s.step_key = 'realization_complete' THEN
      IF private.notify_event_step(s.id, 'held:' || s.id, 'Czy event się odbył?',
           'zakończ realizację z raportem (przebieg, dodatkowe godziny, uwagi klienta, szkody) albo zgłoś problem.',
           'warning', false, false) THEN sent := sent + 1; END IF;
    ELSIF private.notify_event_step(s.id, 'overdue:' || s.id || ':' || to_char(s.due_at, 'YYYYMMDDHH24MI'), 'Krok po terminie',
           s.title || ' — termin minął ' || due_label, 'warning', false, false) THEN
      sent := sent + 1;
    END IF;
    IF s.step_key IN ('warehouse_accept','manager_appointed','warehouse_ready')
       AND s.event_date > now() AND s.event_date <= now() + interval '3 days' THEN
      IF private.notify_event_step_admins(s.id, 'escalated:' || s.id || ':' || to_char(s.due_at, 'YYYYMMDDHH24MI'),
           'Zagrożony event: krok po terminie',
           s.title || ' — termin minął ' || due_label || ', event '
             || to_char(s.event_date AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || '.') THEN
        sent := sent + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('synced', synced, 'notified', sent);
END $$;
-- 9. Uprawnienia funkcji --------------------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.can_accept_warehouse_event(uuid), public.accept_warehouse_event_for(uuid, uuid),
  public.get_warehouse_intake_candidates(uuid), public.set_event_step_deadline(uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_accept_warehouse_event(uuid), public.accept_warehouse_event_for(uuid, uuid),
  public.get_warehouse_intake_candidates(uuid), public.set_event_step_deadline(uuid, text, timestamptz) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.test_mode_warehouse_intake_candidates(uuid, uuid), public.test_mode_accept_warehouse_event_for(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.test_mode_warehouse_intake_candidates(uuid, uuid), public.test_mode_accept_warehouse_event_for(uuid, uuid, uuid)
  TO service_role;
REVOKE ALL ON FUNCTION private.accept_warehouse_event_for_impl(uuid, uuid, uuid), private.warehouse_intake_candidates_impl(uuid, uuid),
  private.test_mode_session_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_warehouse_intake(uuid), private.warehouse_intake_allowed(uuid), private.is_crm_admin(uuid),
  private.event_step_listed_from(public.event_steps), private.event_step_can_set_deadlines(uuid),
  private.notify_warehouse_accepted(public.events, uuid, text, timestamptz), private.event_steps_warehouse_handover(),
  private.notify_event_step_admins(uuid, text, text, text), private.event_category_steps_resync() FROM PUBLIC, anon, authenticated;

-- 10. Profile kroków kategorii (propozycja do potwierdzenia przez właściciela w ustawieniach kategorii):
--     Pełny — wesela, eventy, konferencje, studniówki, festyny, teambuildingi, koncerty, targi; reszta — Standard.
UPDATE public.event_categories SET step_profile = 'full'
 WHERE step_profile = 'standard'
   AND (name ILIKE 'wesel%' OR name ILIKE 'event' OR name ILIKE 'konferencj%' OR name ILIKE 'studni%' OR name ILIKE 'festyn%'
        OR name ILIKE 'teambuilding%' OR name ILIKE 'koncert%' OR name ILIKE 'targi%');

-- 11. Przeliczenie kroków bieżących eventów i eventów z otwartymi krokami (nowe terminy, profile, kolejność, wygaszanie).
--     Wcześniejsze eventy bez kroków zostają bez zmian.
DO $$
DECLARE target uuid; n int := 0;
BEGIN
  FOR target IN
    SELECT e.id FROM public.events e
     WHERE (e.status::text IN ('offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced')
            AND coalesce(e.event_end_date, e.event_date) >= now() - interval '2 days')
        OR EXISTS (SELECT 1 FROM public.event_steps st WHERE st.event_id = e.id AND st.status IN ('open','in_progress','problem'))
  LOOP
    PERFORM private.safe_sync_event_steps(target);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'Kroki realizacji: przeliczono % eventów.', n;
END $$;

-- 12. Kontrola końcowa.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'event_steps'
                  AND column_name = 'default_due_at') THEN
    RAISE EXCEPTION 'Brak kolumny event_steps.default_due_at';
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_steps s WHERE s.step_key = 'warehouse_accept' AND s.status <> 'archived'
              AND NOT ('sales_handoff' = ANY(s.depends_on))
              AND EXISTS (SELECT 1 FROM public.event_steps h WHERE h.event_id = s.event_id AND h.step_key = 'sales_handoff'
                           AND h.status <> 'archived')) THEN
    RAISE EXCEPTION 'Przyjęcie w magazynie bez zależności od przekazania przez sprzedawcę';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
