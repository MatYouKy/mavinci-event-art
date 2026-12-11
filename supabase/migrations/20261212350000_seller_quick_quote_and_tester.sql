-- Szybka wycena w portalu sprzedawcy i tryb testera portalu (paczka u482)
-- ===============================================================================================================
-- Można uruchomić ponownie. Opis: docs/seller-quick-quote.md, docs/test-mode.md („Tryb testera”).
--
-- 1. Szybka wycena: reguły dla marki (`seller_quick_quote_configs`) — poziomy, pakiety produktów dla rodzaju wydarzenia,
--    ilości zależne od liczby gości i godzin, dodatki. Zapis tylko przez RPC (zarządzanie ofertami albo administrator),
--    odczyt w CRM (dostęp do ofert / sprzedawców), w portalu — sprzedawca z aktywnymi warunkami tej marki i tylko włączone
--    reguły. Ceny liczy jak dotąd baza przy zapisie oferty (`save_seller_portal_offer_v5`, cennik sprzedawcy).
-- 2. Tryb testera: pracownik (uprawnienie „Strefa sprzedawcy — tryb testera”, zarządzanie lub tworzenie ofert, administrator)
--    wchodzi jednym kliknięciem do portalu jako sprzedawca oznaczony przez administratora jako konto testowe
--    (`seller_test_accounts`). Rodzaj sesji `tester` w `private.test_mode_sessions`: w odróżnieniu od „widoku jako”
--    zapis jest prawdziwy (konto testowe), działa PDF oferty; serwer CRM dalej blokuje funkcje Edge i zmiany konta.

BEGIN;

-- ─── 1. Szybka wycena ────────────────────────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.seller_quick_quote_configs (
  my_company_id uuid PRIMARY KEY REFERENCES public.my_companies(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  version integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.seller_quick_quote_configs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_quick_quote_configs FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.seller_quick_quote_configs IS
  'Szybka wycena w portalu sprzedawcy — reguły marki (src/lib/seller/quickQuote.ts). Tylko przez RPC.';

-- Kto w CRM widzi i kto zmienia reguły.
CREATE OR REPLACE FUNCTION private.quick_quote_employee(p_manage boolean)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT e.id FROM public.employees e
   WHERE e.is_active AND (e.id = auth.uid() OR e.auth_user_id = auth.uid())
     AND (e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY (coalesce(e.permissions, '{}'::text[]))
          OR coalesce(e.permissions, '{}'::text[]) && CASE WHEN p_manage THEN ARRAY['offers_manage']
             ELSE ARRAY['offers_view', 'offers_create', 'offers_manage', 'contacts_manage', 'presentations_view', 'presentations_manage'] END)
   ORDER BY (e.id = auth.uid()) DESC
   LIMIT 1;
$$;

-- CRM: marki z regułami (puste marki też — do pierwszego zapisu).
CREATE OR REPLACE FUNCTION public.get_seller_quick_quote_configs()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF private.quick_quote_employee(false) IS NULL THEN
    RAISE EXCEPTION 'Brak dostępu do szybkiej wyceny.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_manage', private.quick_quote_employee(true) IS NOT NULL,
    'brands', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'my_company_id', c.id, 'name', c.name,
               'is_active', coalesce(q.is_active, false),
               'config', q.config,
               'version', coalesce(q.version, 0),
               'updated_at', q.updated_at,
               'updated_by_name', nullif(btrim(concat_ws(' ', e.name, e.surname)), ''),
               'sellers', (SELECT count(DISTINCT t.sales_partner_id) FROM public.sales_partner_brand_terms t
                            WHERE t.my_company_id = c.id AND t.is_active))
             ORDER BY coalesce(c.is_default, false) DESC, c.name), '[]'::jsonb)
        FROM public.my_companies c
        LEFT JOIN public.seller_quick_quote_configs q ON q.my_company_id = c.id
        LEFT JOIN public.employees e ON e.id = q.updated_by
       WHERE coalesce(c.is_active, true)));
END $$;

-- CRM: katalog do edytora i podglądu (ceny katalogowe MAVINCI; hotel widzi ceny ze swojego cennika).
CREATE OR REPLACE FUNCTION public.get_seller_quick_quote_catalog()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF private.quick_quote_employee(false) IS NULL THEN
    RAISE EXCEPTION 'Brak dostępu do szybkiej wyceny.' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id, 'name', p.name, 'unit', p.unit, 'base_price', p.base_price,
             'description', p.description, 'offer_description', p.offer_description,
             'offer_short_description', p.offer_short_description, 'offer_image_path', p.offer_image_path,
             'category', cat.name,
             'configurable', p.configuration_schema IS NOT NULL OR coalesce(jsonb_array_length(p.pricing_addons), 0) > 0,
             -- Pakiet z kalkulatorem „kwota stała + za osobę + za stół” (np. Wieczór Gatsby) — portal liczy go jeszcze
             -- ceną bazową, więc szybka wycena go nie przyjmuje (cena na ekranie różniłaby się od PDF).
             'audience_priced', coalesce(jsonb_typeof(p.sales_packages) = 'array' AND (
               EXISTS (SELECT 1 FROM jsonb_array_elements(p.sales_packages) pkg WHERE jsonb_typeof(pkg -> 'audience_pricing') = 'object')
               OR p.sales_packages::text ~ '"quantity_source"\s*:\s*"(guests|tables)"'), false),
             'variants', coalesce((
               SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'price_net', v.price_net,
                        'description', v.description, 'short_description', v.short_description,
                        'offer_image_path', v.offer_image_path) ORDER BY v.display_order, v.name)
                 FROM public.offer_product_variants v
                WHERE v.product_id = p.id AND v.is_active AND v.partner_portal_visible), '[]'::jsonb))
           ORDER BY cat.name NULLS LAST, p.display_order, p.name), '[]'::jsonb)
      FROM public.offer_products p
      LEFT JOIN public.event_categories cat ON cat.id = p.category_id
     WHERE p.is_active AND p.partner_portal_visible);
END $$;

-- CRM: zapis reguł marki (zarządzanie ofertami albo administrator). `p_expected_version` — wersja, którą edytor wczytał
-- (0 — jeszcze bez zapisu); inna wersja w bazie = ktoś zapisał w innym oknie.
CREATE OR REPLACE FUNCTION public.save_seller_quick_quote_config(
  p_company uuid, p_config jsonb, p_active boolean, p_expected_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_employee uuid := private.quick_quote_employee(true); v_current integer; v_version integer;
BEGIN
  IF v_employee IS NULL THEN
    RAISE EXCEPTION 'Reguły szybkiej wyceny zmienia osoba z zarządzaniem ofertami albo administrator.' USING ERRCODE = '42501';
  END IF;
  IF p_company IS NULL OR NOT EXISTS (SELECT 1 FROM public.my_companies WHERE id = p_company) THEN
    RAISE EXCEPTION 'Nie znaleziono marki.' USING ERRCODE = '22023';
  END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' OR octet_length(p_config::text) > 200000 THEN
    RAISE EXCEPTION 'Nieprawidłowe reguły szybkiej wyceny.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_active, false) AND (
       jsonb_typeof(p_config -> 'packages') IS DISTINCT FROM 'array'
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_config -> 'packages') pkg
                       WHERE jsonb_typeof(pkg -> 'lines') = 'array' AND jsonb_array_length(pkg -> 'lines') > 0)) THEN
    RAISE EXCEPTION 'Włącz szybką wycenę dopiero, gdy co najmniej jeden poziom ma pozycje.' USING ERRCODE = '22023';
  END IF;
  SELECT version INTO v_current FROM public.seller_quick_quote_configs WHERE my_company_id = p_company FOR UPDATE;
  IF coalesce(v_current, 0) IS DISTINCT FROM coalesce(p_expected_version, 0) THEN
    RAISE EXCEPTION 'Reguły tej marki zapisano w innym oknie. Wczytaj je ponownie.' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.seller_quick_quote_configs AS q (my_company_id, is_active, config, version, updated_by, updated_at)
  VALUES (p_company, coalesce(p_active, false), p_config, 1, v_employee, now())
  ON CONFLICT (my_company_id) DO UPDATE
    SET is_active = EXCLUDED.is_active, config = EXCLUDED.config, version = q.version + 1,
        updated_by = EXCLUDED.updated_by, updated_at = now()
  RETURNING version INTO v_version;
  RETURN jsonb_build_object('ok', true, 'version', v_version);
END $$;

-- Portal: włączone reguły marki sprzedawcy (null — marka bez szybkiej wyceny).
CREATE OR REPLACE FUNCTION public.get_seller_quick_quote(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_partner uuid := public.current_sales_partner_id();
BEGIN
  IF v_partner IS NULL THEN RAISE EXCEPTION 'Brak dostępu do portalu sprzedawcy.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales_partner_brand_terms t
                  WHERE t.sales_partner_id = v_partner AND t.my_company_id = p_company AND t.is_active) THEN
    RAISE EXCEPTION 'Marka nie jest przypisana do sprzedawcy.' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('config', q.config, 'version', q.version,
                   -- Produkty z kalkulatorem osób / stołów — portal je pomija (jak w `get_seller_quick_quote_catalog`).
                   'audience_product_ids', (SELECT coalesce(jsonb_agg(p.id), '[]'::jsonb) FROM public.offer_products p
                                             WHERE p.is_active AND (jsonb_typeof(p.sales_packages) = 'array' AND (
               EXISTS (SELECT 1 FROM jsonb_array_elements(p.sales_packages) pkg WHERE jsonb_typeof(pkg -> 'audience_pricing') = 'object')
               OR p.sales_packages::text ~ '"quantity_source"\s*:\s*"(guests|tables)"'))))
            FROM public.seller_quick_quote_configs q WHERE q.my_company_id = p_company AND q.is_active);
END $$;

-- ─── 2. Konta testowe sprzedawców ────────────────────────────────────────────────────────────────────────────────────

-- Osobna tabela (nie kolumna profilu): zmiana profilu sprzedawcy przelicza prowizje i zapisuje historię.
CREATE TABLE IF NOT EXISTS public.seller_test_accounts (
  sales_partner_id uuid PRIMARY KEY REFERENCES public.sales_partner_profiles(id) ON DELETE CASCADE,
  marked_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  marked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.seller_test_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_test_accounts FROM PUBLIC, anon, authenticated;

-- Pracownik, który może wejść do portalu jako konto testowe.
CREATE OR REPLACE FUNCTION private.seller_tester_employee(p_auth uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT e.id FROM public.employees e
   WHERE p_auth IS NOT NULL AND e.is_active AND e.auth_user_id = p_auth
     AND (e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY (coalesce(e.permissions, '{}'::text[]))
          OR coalesce(e.permissions, '{}'::text[]) && ARRAY['presentations_seller_test', 'offers_manage', 'offers_create'])
   ORDER BY e.id
   LIMIT 1;
$$;

-- CRM (Sprzedawcy → „Tryb testera”): konta testowe do wejścia; administrator widzi też pozostałych sprzedawców z portalem,
-- żeby oznaczyć konto jako testowe.
CREATE OR REPLACE FUNCTION public.get_seller_tester_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_employee uuid := private.seller_tester_employee(auth.uid()); v_admin boolean;
BEGIN
  IF v_employee IS NULL THEN RETURN jsonb_build_object('can_test', false, 'can_mark', false, 'sellers', '[]'::jsonb); END IF;
  v_admin := private.test_mode_admin_employee(auth.uid()) IS NOT NULL;
  RETURN jsonb_build_object('can_test', true, 'can_mark', v_admin, 'sellers', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id,
             'name', coalesce(nullif(btrim(coalesce(c.full_name, concat_ws(' ', c.first_name, c.last_name))), ''), 'Sprzedawca'),
             'organization', g.name,
             'is_test', t.sales_partner_id IS NOT NULL,
             'ready', p.portal_enabled AND p.portal_auth_user_id IS NOT NULL AND p.status = 'active',
             'problem', CASE
               WHEN NOT p.portal_enabled THEN 'Portal wyłączony'
               WHEN p.portal_auth_user_id IS NULL THEN 'Brak konta portalu — wyślij zaproszenie'
               WHEN p.status <> 'active' THEN 'Sprzedawca nieaktywny'
               WHEN NOT EXISTS (SELECT 1 FROM public.sales_partner_brand_terms bt WHERE bt.sales_partner_id = p.id AND bt.is_active)
                 THEN 'Brak aktywnej marki'
             END,
             'brands', (SELECT coalesce(jsonb_agg(mc.name ORDER BY mc.name), '[]'::jsonb)
                          FROM public.sales_partner_brand_terms bt JOIN public.my_companies mc ON mc.id = bt.my_company_id
                         WHERE bt.sales_partner_id = p.id AND bt.is_active),
             'marked_at', t.marked_at)
           ORDER BY (t.sales_partner_id IS NULL), coalesce(c.full_name, c.last_name)), '[]'::jsonb)
      FROM public.sales_partner_profiles p
      JOIN public.contacts c ON c.id = p.contact_id
      LEFT JOIN public.organizations g ON g.id = p.organization_id
      LEFT JOIN public.seller_test_accounts t ON t.sales_partner_id = p.id
     WHERE t.sales_partner_id IS NOT NULL OR (v_admin AND p.portal_enabled)));
END $$;

-- Administrator: oznaczenie / zdjęcie oznaczenia „konto testowe”.
CREATE OR REPLACE FUNCTION public.set_seller_test_account(p_partner uuid, p_is_test boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_admin uuid := private.test_mode_admin_employee(auth.uid());
BEGIN
  IF v_admin IS NULL THEN RAISE EXCEPTION 'Konto testowe oznacza administrator.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales_partner_profiles WHERE id = p_partner) THEN
    RAISE EXCEPTION 'Nie znaleziono sprzedawcy.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_is_test, false) THEN
    INSERT INTO public.seller_test_accounts(sales_partner_id, marked_by) VALUES (p_partner, v_admin)
    ON CONFLICT (sales_partner_id) DO NOTHING;
  ELSE
    DELETE FROM public.seller_test_accounts WHERE sales_partner_id = p_partner;
  END IF;
  RETURN jsonb_build_object('ok', true, 'is_test', coalesce(p_is_test, false));
END $$;

-- ─── 3. Rodzaj sesji „tester” ────────────────────────────────────────────────────────────────────────────────────────

ALTER TABLE private.test_mode_sessions DROP CONSTRAINT IF EXISTS test_mode_sessions_target_kind_check;
ALTER TABLE private.test_mode_sessions ADD CONSTRAINT test_mode_sessions_target_kind_check
  CHECK (target_kind IN ('employee', 'seller', 'tester'));

-- Jak w 20261202100000_crm_test_mode.sql + rodzaj `tester` (pracownik z prawem testowania, tylko konto testowe).
CREATE OR REPLACE FUNCTION public.test_mode_prepare(p_admin_auth uuid, p_kind text, p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_admin uuid; v_auth uuid; v_label text;
BEGIN
  IF p_kind = 'tester' THEN
    v_admin := private.seller_tester_employee(p_admin_auth);
    IF v_admin IS NULL THEN
      RAISE EXCEPTION 'Tryb testera wymaga uprawnienia „Strefa sprzedawcy — tryb testera” albo dostępu do tworzenia ofert.' USING ERRCODE = '42501';
    END IF;
    SELECT p.portal_auth_user_id,
           concat_ws(' · ', coalesce(nullif(btrim(coalesce(c.full_name, concat_ws(' ', c.first_name, c.last_name))), ''), 'Sprzedawca'),
                     coalesce(g.name, 'konto testowe'))
      INTO v_auth, v_label
      FROM public.sales_partner_profiles p
      JOIN public.seller_test_accounts t ON t.sales_partner_id = p.id
      JOIN public.contacts c ON c.id = p.contact_id
      LEFT JOIN public.organizations g ON g.id = p.organization_id
     WHERE p.id = p_id AND p.portal_enabled AND p.portal_auth_user_id IS NOT NULL AND p.status = 'active';
    IF v_auth IS NULL THEN
      RAISE EXCEPTION 'To nie jest aktywne konto testowe z włączonym portalem.' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_admin := private.test_mode_admin_employee(p_admin_auth);
    IF v_admin IS NULL THEN RAISE EXCEPTION 'Tryb testowy jest dostępny tylko dla administratora.' USING ERRCODE = '42501'; END IF;
    IF p_kind = 'employee' THEN
      SELECT e.auth_user_id,
             concat_ws(' · ', nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), coalesce(al.name, e.access_level::text, e.role::text))
        INTO v_auth, v_label
        FROM public.employees e LEFT JOIN public.access_levels al ON al.id = e.access_level_id
       WHERE e.id = p_id AND e.is_active AND e.auth_user_id IS NOT NULL;
      IF v_auth IS NULL THEN RAISE EXCEPTION 'Nie znaleziono aktywnego pracownika z kontem logowania.' USING ERRCODE = '22023'; END IF;
      IF p_id = v_admin OR private.test_mode_is_admin_employee(p_id) THEN
        RAISE EXCEPTION 'Widoku administratora nie trzeba testować — wybierz innego pracownika.' USING ERRCODE = '22023';
      END IF;
    ELSIF p_kind = 'seller' THEN
      SELECT p.portal_auth_user_id,
             concat_ws(' · ', coalesce(nullif(btrim(coalesce(c.full_name, concat_ws(' ', c.first_name, c.last_name))), ''), 'Sprzedawca'),
                       'sprzedawca zewnętrzny')
        INTO v_auth, v_label
        FROM public.sales_partner_profiles p JOIN public.contacts c ON c.id = p.contact_id
       WHERE p.id = p_id AND p.portal_enabled AND p.portal_auth_user_id IS NOT NULL;
      IF v_auth IS NULL THEN RAISE EXCEPTION 'Nie znaleziono sprzedawcy z włączonym portalem.' USING ERRCODE = '22023'; END IF;
    ELSE
      RAISE EXCEPTION 'Nieprawidłowy rodzaj osoby.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_auth = p_admin_auth THEN RAISE EXCEPTION 'To Twoje konto.' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('admin_employee_id', v_admin, 'target_auth_user_id', v_auth, 'label', left(v_label, 200),
    'landing', CASE WHEN p_kind IN ('seller', 'tester') THEN '/seller' ELSE '/crm' END);
END $$;

-- Jak w 20261210150000_test_mode_restore_after_replace.sql + rodzaj `tester`.
CREATE OR REPLACE FUNCTION public.test_mode_open(
  p_id uuid, p_secret_hash text, p_admin_auth uuid, p_admin_employee uuid, p_kind text, p_ref uuid, p_target_auth uuid,
  p_label text, p_auth_session uuid, p_payload text, p_expires_at timestamptz, p_user_agent text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r record;
BEGIN
  IF p_kind = 'tester' THEN
    IF private.seller_tester_employee(p_admin_auth) IS DISTINCT FROM p_admin_employee
       OR NOT EXISTS (SELECT 1 FROM public.seller_test_accounts WHERE sales_partner_id = p_ref) THEN
      RAISE EXCEPTION 'Tryb testera jest dostępny tylko dla kont testowych.' USING ERRCODE = '42501';
    END IF;
  ELSIF private.test_mode_admin_employee(p_admin_auth) IS DISTINCT FROM p_admin_employee THEN
    RAISE EXCEPTION 'Tryb testowy jest dostępny tylko dla administratora.' USING ERRCODE = '42501';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now() OR p_expires_at > now() + interval '12 hours' THEN
    RAISE EXCEPTION 'Nieprawidłowy czas sesji testowej.' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM private.test_mode_sessions WHERE admin_auth_user_id = p_admin_auth AND ended_at IS NULL FOR UPDATE LOOP
    PERFORM private.test_mode_revoke(r.target_auth_session_id, r.target_auth_user_id);
    UPDATE private.test_mode_sessions SET ended_at = now(), end_reason = 'replaced' WHERE id = r.id;
  END LOOP;
  INSERT INTO private.test_mode_sessions(id, secret_hash, admin_auth_user_id, admin_employee_id, target_kind, target_ref_id,
    target_auth_user_id, target_label, target_auth_session_id, payload, expires_at, user_agent, last_seen_at)
  VALUES (p_id, p_secret_hash, p_admin_auth, p_admin_employee, p_kind, p_ref, p_target_auth, left(p_label, 200), p_auth_session,
    p_payload, p_expires_at, left(p_user_agent, 300), now());
  RETURN p_id;
END $$;

-- ─── 4. Uprawnienie „Strefa sprzedawcy — tryb testera” ───────────────────────────────────────────────────────────────

-- Treść bez zmian (wersja z 20261212330000_visualizations_section) poza listą znanych zakresów: + presentations_seller_test.
CREATE OR REPLACE FUNCTION public.admin_set_employee_section_permissions(p_employee_id uuid, p_module text, p_permissions text[], p_expected_permissions text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_employee public.employees%ROWTYPE; v_current text[]; v_expected text[]; v_next text[];
 v_known constant text[] := ARRAY['events_view','events_view_planning','events_view_operational','events_manage','events_create','event_categories_manage','calendar_view','calendar_manage','calendar_view_accepted_only','tasks_view','tasks_manage','tasks_create','offers_view','offers_manage','offers_create','offers_brochures_view_own','offers_brochures_view_all','contracts_view','contracts_manage','contracts_create','contracts_own_only','offers_own_only','events_own_only','attractions_view','attractions_manage','attractions_create','clients_view','clients_manage','clients_create','contacts_view','contacts_manage','contacts_create','inquiries_view','inquiries_manage','inquiries_view_pool','inquiries_view_own','inquiries_manage_own','inquiries_view_team','inquiries_manage_team','inquiries_view_all','inquiries_manage_all','inquiries_assign','messages_view','messages_manage','messages_assign','marketing_campaigns_view','marketing_campaigns_manage','marketing_campaigns_approve','marketing_social_view','marketing_social_create','marketing_social_approve','marketing_social_publish','materials_view','materials_manage','presentations_view','presentations_manage','presentations_seller_test','visualizations_view','visualizations_create','visualizations_manage','chat_view','chat_manage','chat_create_group','webhooks_view','webhooks_manage','equipment_view','equipment_manage','equipment_create','fleet_view','fleet_manage','fleet_create','locations_view','locations_manage','locations_create','subcontractors_manage','time_tracking_view_own','time_tracking_view','time_tracking_manage','mavinci_live_view','mavinci_live_manage','mavinci_live_light_magic','mavinci_live_quiz_show','mavinci_live_familiada','mavinci_live_wedding_show','mavinci_live_streaming','finances_view','finances_manage','finances_purchases','invoices_view','invoices_manage','databases_view','databases_manage','tenders_view','personnel_view','personnel_manage','employees_view','employees_manage','employees_create','employees_permissions','page_view','page_manage','website_edit'];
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

-- ─── Uprawnienia do funkcji ──────────────────────────────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION private.quick_quote_employee(boolean), private.seller_tester_employee(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_seller_quick_quote_configs(), public.get_seller_quick_quote_catalog(),
  public.save_seller_quick_quote_config(uuid, jsonb, boolean, integer), public.get_seller_quick_quote(uuid),
  public.get_seller_tester_state(), public.set_seller_test_account(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_seller_quick_quote_configs(), public.get_seller_quick_quote_catalog(),
  public.save_seller_quick_quote_config(uuid, jsonb, boolean, integer), public.get_seller_quick_quote(uuid),
  public.get_seller_tester_state(), public.set_seller_test_account(uuid, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.test_mode_prepare(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.test_mode_prepare(uuid, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION
  public.test_mode_open(uuid, text, uuid, uuid, text, uuid, uuid, text, uuid, text, timestamptz, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.test_mode_open(uuid, text, uuid, uuid, text, uuid, uuid, text, uuid, text, timestamptz, text)
TO service_role;
REVOKE ALL ON FUNCTION public.admin_set_employee_section_permissions(uuid,text,text[],text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_employee_section_permissions(uuid,text,text[],text[]) TO authenticated;

COMMIT;
