-- Podsumowanie eventu: sprzedawca zewnętrzny wybrany z kontaktów (u548, docs/event-commissions.md → „Sprzedawca z kontaktów”).
--
-- „Dodaj sprzedawcę zewnętrznego” pokazuje także osoby z kontaktów, które nie są jeszcze sprzedawcami, oraz sprzedawców
-- bez warunków dla marki eventu. Po wyborze osoby: stawka % od zysku i sposób wypłaty → `add_event_settlement_contact_seller`
-- zakłada kartę sprzedawcy (bez portalu; wynagrodzenie w portalu niewidoczne, jak przy każdej nowej karcie) i warunki marki
-- eventu z tą stawką, a potem dodaje sprzedawcę do podsumowania jak dotąd (`add_event_settlement_seller`).
-- 1. `private.settlement_contact_visible(contact)` — kontakt widoczny dla pracownika (te same zasady co polityka
--    `contacts_read_scope` tabeli `contacts`; zmiana polityki — zmienić też tutaj).
-- 2. `list_event_seller_candidates(event, search, include_contacts)` — trzeci argument domyślnie `false`: dotychczasowe
--    wywołania (starsze wersje aplikacji) dostają tę samą listę co wcześniej.
-- 3. `add_event_settlement_contact_seller(event, contact, rate, payment_method)` — te same uprawnienia co dodanie
--    sprzedawcy (wersja robocza podsumowania: sprzedawca eventu, finanse, administrator).
-- Ponowne uruchomienie nic nie zmienia.

CREATE OR REPLACE FUNCTION private.settlement_contact_visible(p_contact uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.contacts c
     WHERE c.id = p_contact
       AND NOT coalesce(public.current_session_is_seller_portal(), true)
       AND (public.crm_can_read_client_directory()
         OR c.owner_id = public.sales_employee_id()
         OR c.created_by = ANY (ARRAY[public.sales_employee_id(), auth.uid()])
         OR EXISTS (SELECT 1 FROM public.events e
                     WHERE e.contact_person_id = c.id AND public.can_view_event_area(e.id, 'client'))
         OR EXISTS (SELECT 1 FROM public.event_contact_persons p
                     WHERE p.contact_id = c.id AND public.can_view_event_area(p.event_id, 'client'))));
$function$;

DROP FUNCTION IF EXISTS public.list_event_seller_candidates(uuid, text);

CREATE OR REPLACE FUNCTION public.list_event_seller_candidates(p_event_id uuid, p_search text DEFAULT NULL,
  p_include_contacts boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.events%ROWTYPE; ctx jsonb; v_rows jsonb; v_q text; v_contacts boolean := coalesce(p_include_contacts, false);
BEGIN
  IF NOT coalesce(private.event_settlement_can_fill(p_event_id), false) THEN
    RAISE EXCEPTION 'Brak uprawnień do podsumowania tego eventu.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO e FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono eventu.'; END IF;
  v_q := nullif(btrim(coalesce(p_search, '')), '');
  IF v_q IS NOT NULL THEN
    v_q := '%' || replace(replace(replace(left(v_q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;
  ctx := private.event_settlement_compute(p_event_id);

  WITH base AS (
    SELECT p.id, p.contact_id, p.organization_id,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''),
                    nullif(btrim(concat_ws(' ', emp.name, emp.surname)), ''), 'Sprzedawca') AS person,
           coalesce(nullif(btrim(o.alias), ''), o.name) AS org_name,
           t.is_active AS terms_active, t.commission_enabled, t.default_commission_rate AS rate,
           t.default_payment_method AS payment_method,
           CASE WHEN p.contact_id IS NOT NULL AND p.contact_id = e.contact_person_id THEN 'Osoba kontaktowa eventu'
                WHEN p.contact_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.event_billing_contacts b
                                                           WHERE b.event_id = e.id AND b.contact_id = p.contact_id)
                  THEN 'Kontakt rozliczeniowy eventu'
                WHEN p.organization_id IS NOT NULL AND p.organization_id IN (e.organization_id, e.billing_organization_id)
                  THEN 'Pracuje u klienta eventu'
           END AS suggestion
      FROM public.sales_partner_profiles p
      LEFT JOIN public.contacts c ON c.id = p.contact_id
      LEFT JOIN public.employees emp ON emp.id = p.employee_id
      LEFT JOIN public.organizations o ON o.id = p.organization_id
      LEFT JOIN public.sales_partner_brand_terms t ON t.sales_partner_id = p.id AND t.my_company_id = e.my_company_id
     WHERE p.status = 'active' AND p.partner_type <> 'internal_employee'
       -- Z kontaktami: sprzedawca bez warunków marki eventu jest na liście jako osoba z kontaktów (stawka w oknie).
       AND NOT (v_contacts AND t.id IS NULL AND p.contact_id IS NOT NULL)
  ),
  picked AS (
    SELECT * FROM base b
     WHERE (v_q IS NULL AND b.suggestion IS NOT NULL)
        OR (v_q IS NOT NULL AND (b.person ILIKE v_q OR coalesce(b.org_name, '') ILIKE v_q))
     ORDER BY (b.suggestion IS NULL), b.person
     LIMIT 20
  ),
  people AS (
    SELECT c.id AS contact_id, prof.id AS partner_id, prof.status AS partner_status,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), 'Kontakt') AS person,
           coalesce(nullif(btrim(org.alias), ''), org.name) AS org_name,
           CASE WHEN c.id = e.contact_person_id THEN 'Osoba kontaktowa eventu'
                WHEN EXISTS (SELECT 1 FROM public.event_billing_contacts b WHERE b.event_id = e.id AND b.contact_id = c.id)
                  THEN 'Kontakt rozliczeniowy eventu'
                WHEN org.id IS NOT NULL AND org.id IN (e.organization_id, e.billing_organization_id) THEN 'Pracuje u klienta eventu'
           END AS suggestion
      FROM public.contacts c
      -- Karta sprzedawcy tej osoby (najpierw aktywna) — sprzedawca z warunkami marki jest już na liście sprzedawców.
      LEFT JOIN LATERAL (
        SELECT x.id, x.status, x.partner_type, bt.id IS NOT NULL AS has_terms
          FROM public.sales_partner_profiles x
          LEFT JOIN public.sales_partner_brand_terms bt ON bt.sales_partner_id = x.id AND bt.my_company_id = e.my_company_id
         WHERE x.contact_id = c.id
         ORDER BY (x.status = 'active') DESC, (x.partner_type <> 'internal_employee') DESC, (bt.id IS NOT NULL) DESC, x.created_at
         LIMIT 1
      ) prof ON true
      -- Obecna (najpierw główna) firma osoby — do nazwy na liście i podpowiedzi „Pracuje u klienta eventu”.
      LEFT JOIN LATERAL (
        SELECT o.id, o.name, o.alias
          FROM public.contact_organizations co
          JOIN public.organizations o ON o.id = co.organization_id
         WHERE co.contact_id = c.id AND co.ended_at IS NULL AND coalesce(co.is_current, true)
         ORDER BY co.is_primary DESC NULLS LAST, co.created_at DESC
         LIMIT 1
      ) org ON true
     WHERE v_contacts
       AND coalesce(c.status, 'active') = 'active' AND coalesce(c.contact_type, 'contact') <> 'organization'
       AND (prof.id IS NULL OR (prof.partner_type <> 'internal_employee' AND NOT (prof.status = 'active' AND prof.has_terms)))
       AND private.settlement_contact_visible(c.id)
  ),
  picked_people AS (
    SELECT * FROM people pp
     WHERE (v_q IS NULL AND pp.suggestion IS NOT NULL)
        OR (v_q IS NOT NULL AND (pp.person ILIKE v_q OR coalesce(pp.org_name, '') ILIKE v_q))
     ORDER BY (pp.suggestion IS NULL), pp.person
     LIMIT 20
  ),
  entries AS (
    SELECT 0 AS kind_order, b.suggestion, b.person, jsonb_build_object(
             'kind', 'partner', 'partner_id', b.id, 'contact_id', b.contact_id, 'name', b.person, 'organization', b.org_name,
             'rate', b.rate, 'payment_method', b.payment_method,
             'ready', coalesce(b.terms_active AND b.commission_enabled, false),
             'suggestion', b.suggestion, 'note', NULL::text,
             'in_event', EXISTS (SELECT 1 FROM jsonb_array_elements(ctx->'external') x WHERE x->>'partner_id' = b.id::text)) AS item
      FROM picked b
    UNION ALL
    SELECT 1, pp.suggestion, pp.person, jsonb_build_object(
             'kind', 'contact', 'partner_id', pp.partner_id, 'contact_id', pp.contact_id, 'name', pp.person,
             'organization', pp.org_name, 'rate', NULL::numeric, 'payment_method', NULL::text,
             'ready', pp.partner_id IS NULL OR pp.partner_status = 'active',
             'suggestion', pp.suggestion,
             'note', CASE WHEN pp.partner_id IS NULL THEN 'Z kontaktów — dodanie utworzy kartę sprzedawcy'
                          WHEN pp.partner_status = 'active' THEN 'Sprzedawca bez warunków dla marki eventu — stawka trafi na kartę'
                          ELSE 'Karta sprzedawcy nieaktywna — włącz ją na karcie sprzedawcy' END,
             'in_event', pp.partner_id IS NOT NULL
                         AND EXISTS (SELECT 1 FROM jsonb_array_elements(ctx->'external') x WHERE x->>'partner_id' = pp.partner_id::text))
      FROM picked_people pp
  )
  SELECT coalesce(jsonb_agg(r.item ORDER BY (r.suggestion IS NULL), r.kind_order, r.person), '[]'::jsonb) INTO v_rows FROM entries r;
  RETURN v_rows;
END $function$;

CREATE OR REPLACE FUNCTION public.add_event_settlement_contact_seller(p_event_id uuid, p_contact_id uuid, p_rate numeric,
  p_payment_method text DEFAULT 'cash_dividend')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.events%ROWTYPE; c public.contacts%ROWTYPE; p public.sales_partner_profiles%ROWTYPE;
  t public.sales_partner_brand_terms%ROWTYPE; v_rate numeric := round(p_rate, 3);
  v_method text := coalesce(nullif(btrim(p_payment_method), ''), 'cash_dividend');
  v_org_id uuid; v_org_type text;
BEGIN
  PERFORM private.lock_event_settlement(p_event_id);
  IF NOT coalesce(private.event_settlement_can_edit(p_event_id), false) THEN
    RAISE EXCEPTION 'Sprzedawcę dodasz w wersji roboczej podsumowania (sprzedawca eventu, finanse lub administrator).'
      USING ERRCODE = '42501';
  END IF;
  SELECT * INTO e FROM public.events WHERE id = p_event_id;
  IF e.status::text = 'cancelled' THEN RAISE EXCEPTION 'Event jest anulowany — nie ma czego rozliczać.'; END IF;
  IF e.my_company_id IS NULL THEN RAISE EXCEPTION 'Event nie ma marki — ustaw markę, aby naliczyć prowizję sprzedawcy.'; END IF;
  IF v_rate IS NULL OR v_rate <= 0 OR v_rate > 100 THEN
    RAISE EXCEPTION 'Podaj stawkę większą od 0%% i nie większą niż 100%%.' USING ERRCODE = '22023';
  END IF;
  IF v_method NOT IN ('cash_dividend', 'invoice', 'payroll', 'other') THEN
    RAISE EXCEPTION 'Wybierz sposób wypłaty prowizji.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO c FROM public.contacts WHERE id = p_contact_id;
  IF NOT FOUND OR coalesce(c.status, 'active') <> 'active' OR coalesce(c.contact_type, 'contact') = 'organization'
     OR NOT private.settlement_contact_visible(c.id) THEN
    RAISE EXCEPTION 'Nie znaleziono osoby w kontaktach.' USING ERRCODE = 'P0002';
  END IF;

  SELECT x.* INTO p FROM public.sales_partner_profiles x
    LEFT JOIN public.sales_partner_brand_terms bt ON bt.sales_partner_id = x.id AND bt.my_company_id = e.my_company_id
   WHERE x.contact_id = c.id
   ORDER BY (x.status = 'active') DESC, (x.partner_type <> 'internal_employee') DESC, (bt.id IS NOT NULL) DESC, x.created_at
   LIMIT 1;
  IF FOUND THEN
    IF p.partner_type = 'internal_employee' THEN
      RAISE EXCEPTION 'Ta osoba jest sprzedawcą Mavinci — jej udział ustawisz w „Sprzedawca eventu”.';
    END IF;
    IF p.status <> 'active' THEN
      RAISE EXCEPTION 'Karta sprzedawcy tej osoby jest nieaktywna — włącz ją na karcie sprzedawcy.';
    END IF;
  ELSE
    -- Nowa karta: hotel (firma osoby jest hotelem) albo niezależny polecający; zmienisz ją na karcie sprzedawcy.
    SELECT o.id, o.business_type::text INTO v_org_id, v_org_type
      FROM public.contact_organizations co
      JOIN public.organizations o ON o.id = co.organization_id
     WHERE co.contact_id = c.id AND co.ended_at IS NULL AND coalesce(co.is_current, true)
     ORDER BY co.is_primary DESC NULLS LAST, co.created_at DESC
     LIMIT 1;
    INSERT INTO public.sales_partner_profiles (contact_id, partner_type, organization_id, status, portal_enabled, notes)
    VALUES (c.id, CASE WHEN v_org_type = 'hotel' THEN 'hotel_employee' ELSE 'independent_referrer' END, v_org_id, 'active', false,
            left(format('Dodany z podsumowania eventu „%s”.', coalesce(nullif(btrim(e.name), ''), 'Event')), 500))
    RETURNING * INTO p;
  END IF;

  SELECT * INTO t FROM public.sales_partner_brand_terms WHERE sales_partner_id = p.id AND my_company_id = e.my_company_id;
  IF NOT FOUND THEN
    INSERT INTO public.sales_partner_brand_terms (sales_partner_id, my_company_id, commission_enabled, default_commission_rate,
      default_payment_method, is_active)
    VALUES (p.id, e.my_company_id, true, v_rate, v_method, true);
    RETURN public.add_event_settlement_seller(p_event_id, p.id, NULL, NULL);
  END IF;
  IF NOT (t.is_active AND t.commission_enabled) THEN
    RAISE EXCEPTION 'Sprzedawca nie ma włączonej prowizji dla marki eventu. Ustaw jego %% od zysku na karcie sprzedawcy.';
  END IF;
  -- Warunki marki już są (np. ustawione w międzyczasie): inna stawka z okna — tylko dla tego eventu.
  IF v_rate IS DISTINCT FROM round(t.default_commission_rate, 3) THEN
    RETURN public.add_event_settlement_seller(p_event_id, p.id, v_rate, 'Stawka podana przy dodaniu osoby z kontaktów');
  END IF;
  RETURN public.add_event_settlement_seller(p_event_id, p.id, NULL, NULL);
END $function$;

COMMENT ON FUNCTION public.add_event_settlement_contact_seller(uuid, uuid, numeric, text) IS
  'Podsumowanie eventu: osoba z kontaktów jako sprzedawca zewnętrzny — karta sprzedawcy i warunki marki eventu (gdy ich brak) z podaną stawką, potem add_event_settlement_seller.';

REVOKE ALL ON FUNCTION private.settlement_contact_visible(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_event_seller_candidates(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_event_seller_candidates(uuid, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.add_event_settlement_contact_seller(uuid, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_event_settlement_contact_seller(uuid, uuid, numeric, text) TO authenticated;
