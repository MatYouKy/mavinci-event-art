-- Faktury za własne eventy (zakres pracownika „finances_event_invoices”).
--
-- Dla osoby z poziomem „Własna sprzedaż” w działalności (finance_company_access = 'sales'): może wystawiać
-- (i wysyłać do KSeF) faktury wyłącznie za eventy ze swojej sprzedaży (invoice_sales_event_owned) — bez dostępu
-- do faktur całej firmy, kosztów działalności, banku i deklaracji. Poziom „sales” zostaje bez zmian; zakres tylko
-- dokłada wystawianie. Ograniczenia pilnuje istniejący trigger guard_sales_invoice_write (własny wystawca, event
-- z własnej sprzedaży) i — nowe — wymóg powiązania faktury z eventem.
-- Nie zmienia can_manage_invoices(): od niej zależą kolejki kroków eventów i wypożyczenia — te zostają bez zmian.

-- ─── Czy zalogowany pracownik wystawia w tej działalności faktury za własne eventy ─────────────────────────────────

CREATE OR REPLACE FUNCTION private.own_event_invoice_company(p_company_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p_company_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND NOT public.current_session_is_seller_portal()
    AND public.invoice_finance_scope() = 'sales'
    AND public.finance_company_level(p_company_id) = 'sales'
    AND EXISTS (SELECT 1 FROM public.employees e
      WHERE e.id = public.current_invoice_employee_id() AND e.is_active
        AND 'finances_event_invoices' = ANY(coalesce(e.permissions, '{}'::text[])));
$function$;

REVOKE ALL ON FUNCTION private.own_event_invoice_company(uuid) FROM PUBLIC, anon, authenticated;

-- ─── Wystawianie w działalności ─────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.can_manage_invoice_company(p_company_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.finance_company_level_at_least(p_company_id, 'invoices_issue')
    OR private.own_event_invoice_company(p_company_id);
$function$;

-- Konkretny dokument: pełny poziom jak dotąd; zakres „własne eventy” — tylko własny dokument eventu z własnej sprzedaży.
CREATE OR REPLACE FUNCTION public.can_manage_invoice(p_invoice_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = p_invoice_id
    AND (public.finance_company_level_at_least(i.my_company_id, 'invoices_issue')
      OR (private.own_event_invoice_company(i.my_company_id)
        AND i.event_id IS NOT NULL
        AND public.invoice_sales_event_owned(i.event_id)
        AND public.can_view_invoice_row(i.my_company_id, i.created_by))));
$function$;

-- ─── Trigger sprzedaży: faktura z zakresu „własne eventy” musi mieć event ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_sales_invoice_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF public.invoice_finance_scope() <> 'sales' OR auth.role() = 'service_role' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
  END IF;
  IF TG_OP <> 'INSERT' AND NOT public.can_view_invoice_row(OLD.my_company_id, OLD.created_by) THEN
    RAISE EXCEPTION 'Możesz zmieniać tylko faktury wystawione przez siebie.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NOT public.can_manage_invoice_company(NEW.my_company_id)
    OR NOT public.can_view_invoice_row(NEW.my_company_id, NEW.created_by)
    OR (TG_OP = 'UPDATE' AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'Faktura musi zachować własnego wystawcę i dostępną działalność.' USING ERRCODE = '42501';
  END IF;
  IF NEW.related_invoice_id IS NOT NULL AND NOT public.can_manage_invoice(NEW.related_invoice_id) THEN
    RAISE EXCEPTION 'Brak dostępu do faktury źródłowej.' USING ERRCODE = '42501';
  END IF;
  IF NEW.event_id IS NOT NULL AND NOT public.invoice_sales_event_owned(NEW.event_id) THEN
    RAISE EXCEPTION 'Faktura może dotyczyć wyłącznie eventu z Twojej sprzedaży.' USING ERRCODE = '42501';
  END IF;
  IF NEW.event_id IS NULL AND NOT public.finance_company_level_at_least(NEW.my_company_id, 'invoices_issue') THEN
    RAISE EXCEPTION 'Fakturę możesz wystawić tylko za event ze swojej sprzedaży — wybierz event.' USING ERRCODE = '42501';
  END IF;
  IF NEW.event_id IS NOT NULL AND NOT public.finance_company_level_at_least(NEW.my_company_id, 'invoices_issue')
    AND EXISTS (SELECT 1 FROM public.events e WHERE e.id = NEW.event_id
      AND e.my_company_id IS NOT NULL AND e.my_company_id IS DISTINCT FROM NEW.my_company_id) THEN
    RAISE EXCEPTION 'Fakturę za event wystawia działalność przypisana do eventu.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $function$;

-- ─── Dostęp na karcie Finanse eventu ──────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_event_finance_access(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'scope', public.invoice_finance_scope(),
    'companyLevel', coalesce((SELECT public.finance_company_level(e.my_company_id) FROM public.events e WHERE e.id = p_event_id), 'none'),
    'canViewCommercials', public.can_view_event_commercials(p_event_id, false),
    'canManageCommercials', public.can_view_event_commercials(p_event_id, true),
    'canViewCosts', public.event_finance_can_access(p_event_id, false) OR public.sales_lead_owns_event(p_event_id),
    'canManageCosts', public.event_finance_can_access(p_event_id, true) OR public.sales_lead_owns_event(p_event_id),
    'canApproveCosts', public.event_finance_can_access(p_event_id, true),
    'canPlanCommissions', public.event_finance_can_access(p_event_id, true) OR public.sales_lead_owns_event(p_event_id),
    'canApproveCommissions', public.event_finance_can_access(p_event_id, true),
    'canIssueInvoices', EXISTS (SELECT 1 FROM public.events e
      WHERE e.id = p_event_id AND (public.finance_company_level_at_least(e.my_company_id, 'invoices_issue')
        OR (private.own_event_invoice_company(e.my_company_id) AND public.invoice_sales_event_owned(e.id))))
  );
$function$;

-- ─── Ustawienia formularza nowej faktury ────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_invoice_settings_for_creation()
 RETURNS TABLE(company_name text, company_nip text, company_street text, company_postal_code text, company_city text, company_country text, bank_account text, bank_name text, default_payment_method text, default_payment_days integer, invoice_issue_place text, invoice_footer_text text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_employee_exists boolean;
  v_is_admin boolean;
  v_has_permissions boolean;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM employees WHERE id = v_user_id
  ) INTO v_employee_exists;

  IF NOT v_employee_exists THEN
    RAISE EXCEPTION 'Employee record not found for user %', v_user_id;
  END IF;

  SELECT ('admin' = ANY(permissions)) INTO v_is_admin FROM employees WHERE id = v_user_id;

  v_has_permissions := public.can_manage_invoices()
    OR EXISTS (SELECT 1 FROM public.my_companies c WHERE private.own_event_invoice_company(c.id));

  IF NOT (coalesce(v_is_admin, false) OR v_has_permissions) THEN
    RAISE EXCEPTION 'Brak uprawnień: wystawianie faktur wymaga poziomu „Wystawianie faktur” w co najmniej jednej działalności albo zakresu „Faktury za własne eventy”';
  END IF;

  RETURN QUERY
  SELECT i.company_name, i.company_nip, i.company_street, i.company_postal_code, i.company_city, i.company_country,
    i.bank_account, i.bank_name, i.default_payment_method, i.default_payment_days, i.invoice_issue_place, i.invoice_footer_text
  FROM invoice_settings i
  ORDER BY i.created_at
  LIMIT 1;
END;
$function$;

-- ─── Zakres dostępu do faktur (CRM, Mac) ──────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_invoice_finance_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  actor uuid := public.current_invoice_employee_id();
  scope text := public.invoice_finance_scope();
  is_lead boolean := public.sales_finance_is_lead();
  is_admin boolean := public.invoice_finance_is_admin() AND NOT public.current_session_is_seller_portal();
  levels jsonb := '{}';
  contacts jsonb := '[]'; partners jsonb := '[]'; events jsonb := '[]';
  own_companies jsonb := '[]';
  has_sales boolean;
  event_view boolean; event_manage boolean;
BEGIN
  IF actor IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Wymagane aktywne konto pracownika.' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(jsonb_object_agg(l.id::text, l.level), '{}') INTO levels
  FROM (SELECT c.id, public.finance_company_level(c.id) AS level FROM public.my_companies c) l
  WHERE l.level <> 'none';
  has_sales := EXISTS (SELECT 1 FROM jsonb_each_text(levels) j WHERE j.value = 'sales');
  IF has_sales THEN
    SELECT coalesce(jsonb_agg(c.id ORDER BY c.id), '[]') INTO contacts FROM public.contacts c
      WHERE c.owner_id = actor;
    SELECT coalesce(jsonb_agg(p.id ORDER BY p.id), '[]') INTO partners FROM public.sales_partner_profiles p
      JOIN public.contacts c ON c.id = p.contact_id WHERE c.owner_id = actor;
    SELECT coalesce(jsonb_agg(e.id ORDER BY e.id), '[]') INTO events FROM public.events e
      WHERE public.invoice_sales_event_owned(e.id);
    SELECT coalesce(jsonb_agg(c.id::text ORDER BY c.id::text), '[]') INTO own_companies FROM public.my_companies c
      WHERE private.own_event_invoice_company(c.id);
  END IF;
  SELECT is_admin OR coalesce(e.permissions, '{}'::text[]) && ARRAY['finances_view', 'finances_manage']::text[],
         is_admin OR 'finances_manage' = ANY(coalesce(e.permissions, '{}'::text[]))
    INTO event_view, event_manage
  FROM public.employees e WHERE e.id = actor;
  RETURN jsonb_build_object('employeeId', actor, 'authUserId', auth.uid(), 'scope', scope,
    'tier', CASE WHEN scope = 'sales' AND is_lead THEN 'sales_lead' ELSE scope END,
    'canViewOwnInvoices', scope IN ('sales', 'company'),
    'canIssueInvoices', public.can_manage_invoices() OR jsonb_array_length(own_companies) > 0,
    -- Tylko faktury za eventy z własnej sprzedaży (zakres „finances_event_invoices” przy poziomie „Własna sprzedaż”).
    'canIssueOwnEventInvoices', jsonb_array_length(own_companies) > 0,
    'ownEventInvoiceCompanyIds', own_companies,
    'canViewCompanyFinance', public.finance_can_view(),
    'canManageCompanyFinance', public.finance_can_manage(),
    'canPlanOwnEventCosts', scope = 'sales' AND is_lead,
    'managedSellerContactIds', contacts, 'managedSellerPartnerIds', partners, 'soldEventIds', events,
    'isAdmin', is_admin,
    'companyLevels', levels,
    'salesCompanyIds', (SELECT coalesce(jsonb_agg(j.key ORDER BY j.key), '[]') FROM jsonb_each_text(levels) j
      WHERE private.finance_level_rank(j.value) >= 1),
    'invoiceViewCompanyIds', (SELECT coalesce(jsonb_agg(j.key ORDER BY j.key), '[]') FROM jsonb_each_text(levels) j
      WHERE private.finance_level_rank(j.value) >= 2),
    'invoiceIssueCompanyIds', (SELECT coalesce(jsonb_agg(j.key ORDER BY j.key), '[]') FROM jsonb_each_text(levels) j
      WHERE private.finance_level_rank(j.value) >= 3),
    'financeViewCompanyIds', (SELECT coalesce(jsonb_agg(j.key ORDER BY j.key), '[]') FROM jsonb_each_text(levels) j
      WHERE private.finance_level_rank(j.value) >= 4),
    'financeManageCompanyIds', (SELECT coalesce(jsonb_agg(j.key ORDER BY j.key), '[]') FROM jsonb_each_text(levels) j
      WHERE private.finance_level_rank(j.value) >= 5),
    'canViewEventFinance', coalesce(event_view, false),
    'canManageEventFinance', coalesce(event_manage, false));
END $function$;

-- ─── Nowy zakres w uprawnieniach pracownika ───────────────────────────────────────────────────────────────────────
-- Treść bez zmian (wersja z 20261212350000_seller_quick_quote_and_tester) poza listą znanych zakresów: + finances_event_invoices.

CREATE OR REPLACE FUNCTION public.admin_set_employee_section_permissions(p_employee_id uuid, p_module text, p_permissions text[], p_expected_permissions text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_employee public.employees%ROWTYPE; v_current text[]; v_expected text[]; v_next text[];
 v_known constant text[] := ARRAY['events_view','events_view_planning','events_view_operational','events_manage','events_create','event_categories_manage','calendar_view','calendar_manage','calendar_view_accepted_only','tasks_view','tasks_manage','tasks_create','offers_view','offers_manage','offers_create','offers_brochures_view_own','offers_brochures_view_all','contracts_view','contracts_manage','contracts_create','contracts_own_only','offers_own_only','events_own_only','attractions_view','attractions_manage','attractions_create','clients_view','clients_manage','clients_create','contacts_view','contacts_manage','contacts_create','inquiries_view','inquiries_manage','inquiries_view_pool','inquiries_view_own','inquiries_manage_own','inquiries_view_team','inquiries_manage_team','inquiries_view_all','inquiries_manage_all','inquiries_assign','messages_view','messages_manage','messages_assign','marketing_campaigns_view','marketing_campaigns_manage','marketing_campaigns_approve','marketing_social_view','marketing_social_create','marketing_social_approve','marketing_social_publish','materials_view','materials_manage','presentations_view','presentations_manage','presentations_seller_test','visualizations_view','visualizations_create','visualizations_manage','chat_view','chat_manage','chat_create_group','webhooks_view','webhooks_manage','equipment_view','equipment_manage','equipment_create','fleet_view','fleet_manage','fleet_create','locations_view','locations_manage','locations_create','subcontractors_manage','time_tracking_view_own','time_tracking_view','time_tracking_manage','mavinci_live_view','mavinci_live_manage','mavinci_live_light_magic','mavinci_live_quiz_show','mavinci_live_familiada','mavinci_live_wedding_show','mavinci_live_streaming','finances_view','finances_manage','finances_purchases','finances_event_invoices','invoices_view','invoices_manage','databases_view','databases_manage','tenders_view','personnel_view','personnel_manage','employees_view','employees_manage','employees_create','employees_permissions','page_view','page_manage','website_edit'];
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.employees e WHERE (e.id=auth.uid() OR e.auth_user_id=auth.uid()) AND e.is_active AND (e.role='admin' OR e.access_level='admin')) THEN
  RAISE EXCEPTION 'Tylko administrator może zmieniać dostęp w ustawieniach aplikacji.' USING ERRCODE='42501';
 END IF;
 IF p_module IS NULL OR p_module !~ '^[a-z_]+$' OR NOT EXISTS(SELECT 1 FROM unnest(v_known) s WHERE starts_with(s,p_module||'_')) THEN
  RAISE EXCEPTION 'Nieznana sekcja.' USING ERRCODE='22023';
 END IF;
 IF p_permissions IS NULL OR p_expected_permissions IS NULL OR EXISTS(SELECT 1 FROM unnest(p_permissions) s WHERE s IS NULL OR NOT (s=ANY(v_known)) OR NOT starts_with(s,p_module||'_')) THEN
  RAISE EXCEPTION 'Nieprawidłowy zakres dla sekcji.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_employee FROM public.employees WHERE id=p_employee_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono pracownika.'; END IF;
 IF v_employee.role='admin' OR v_employee.access_level='admin' THEN RAISE EXCEPTION 'Administrator zachowuje pełny dostęp.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(array_agg(DISTINCT s ORDER BY s),'{}') INTO v_current FROM unnest(coalesce(v_employee.permissions,'{}')) s WHERE starts_with(s,p_module||'_');
 SELECT coalesce(array_agg(DISTINCT s ORDER BY s),'{}') INTO v_expected FROM unnest(p_expected_permissions) s;
 IF v_current IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'Uprawnienia tej sekcji zmieniono w innym oknie. Otwórz edycję ponownie.' USING ERRCODE='40001'; END IF;
 SELECT coalesce(array_agg(DISTINCT s ORDER BY s),'{}') INTO v_next FROM (
 SELECT s FROM unnest(coalesce(v_employee.permissions,'{}')) s WHERE NOT starts_with(s,p_module||'_')
 UNION SELECT unnest(p_permissions)) scope;
 UPDATE public.employees SET permissions=v_next,role_permissions_inherited=false,updated_at=clock_timestamp() WHERE id=p_employee_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_set_employee_section_permissions(uuid,text,text[],text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_employee_section_permissions(uuid,text,text[],text[]) TO authenticated;
