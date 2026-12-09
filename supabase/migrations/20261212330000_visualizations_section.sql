-- Wizualizacje jako osobna sekcja (u466, docs/wizualizator.md → „Wizualizacje — osobna sekcja menu i własne uprawnienia”).
--
-- Dotąd wizualizacje były częścią Strefy sprzedawcy: dostęp dawały zakresy Prezentacji (`presentations_view`,
-- `presentations_manage`) albo dostęp do ofert. Teraz mają własne zakresy:
--   `visualizations_view`   — podgląd (publiczne, swoje, przypięte do widocznych ofert, eventów i zapytań),
--   `visualizations_create` — tworzenie i zmiana wizualizacji przypisanych do siebie,
--   `visualizations_manage` — zmiana, przypisanie i usuwanie wszystkich.
-- Dostęp do ofert nadal daje je automatycznie (podgląd — `offers_view` / `offers_create` / `offers_manage`, tworzenie —
-- `offers_create` / `offers_manage`, zarządzanie — `offers_manage`). Zakresy Prezentacji już ich nie dają — kto je miał,
-- dostaje odpowiednie zakresy wizualizacji (pracownicy i poziomy dostępu), więc nikt nie traci dostępu.
-- 1. `visualizations_can` i `visualization_can_own` — nowe zakresy zamiast zakresów Prezentacji.
-- 2. `admin_set_employee_section_permissions` — sekcja „Wizualizacje” w „Dostępie według sekcji” (lista znanych zakresów).
-- 3. Przeniesienie: `presentations_view` → + `visualizations_view`, `presentations_manage` → + `visualizations_manage`.
-- Ponowne uruchomienie nic nie zmienia.

-- ─── 1. Dostęp do wizualizacji ────────────────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.visualizations_can(p_scope text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce((
    SELECT NOT public.current_session_is_seller_portal() AND (
      e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'::text[]))
      OR coalesce(e.permissions, '{}'::text[]) && CASE p_scope
        WHEN 'view' THEN ARRAY['visualizations_view', 'visualizations_create', 'visualizations_manage', 'offers_view', 'offers_create', 'offers_manage']
        WHEN 'edit' THEN ARRAY['visualizations_create', 'visualizations_manage', 'offers_create', 'offers_manage']
        WHEN 'manage' THEN ARRAY['visualizations_manage', 'offers_manage']
        ELSE ARRAY[]::text[]
      END
    )
    FROM public.employees e
    WHERE e.id = public.current_crm_employee_id() AND coalesce(e.is_active, true)
  ), false);
$function$;
REVOKE ALL ON FUNCTION public.visualizations_can(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualizations_can(text) TO authenticated, service_role;

-- Pracownik, któremu można przypisać wizualizację: aktywny i może tworzyć wizualizacje (jak `visualizations_can('edit')`).
CREATE OR REPLACE FUNCTION public.visualization_can_own(p_employee uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.id = p_employee AND coalesce(e.is_active, true)
      AND (e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY(coalesce(e.permissions, '{}'::text[]))
        OR coalesce(e.permissions, '{}'::text[]) && ARRAY['visualizations_create', 'visualizations_manage', 'offers_create', 'offers_manage'])
  );
$function$;
REVOKE ALL ON FUNCTION public.visualization_can_own(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.visualization_can_own(uuid) TO service_role;

-- ─── 2. „Dostęp według sekcji” ───────────────────────────────────────────────────────────────────────────────────────────

-- Sekcja „Wizualizacje” (moduł `visualizations`). Treść funkcji bez zmian (wersja z 20261130180000_employee_purchases) poza
-- listą znanych zakresów: + visualizations_view, visualizations_create, visualizations_manage.
CREATE OR REPLACE FUNCTION public.admin_set_employee_section_permissions(p_employee_id uuid, p_module text, p_permissions text[], p_expected_permissions text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_employee public.employees%ROWTYPE; v_current text[]; v_expected text[]; v_next text[];
 v_known constant text[] := ARRAY['events_view','events_view_planning','events_view_operational','events_manage','events_create','event_categories_manage','calendar_view','calendar_manage','calendar_view_accepted_only','tasks_view','tasks_manage','tasks_create','offers_view','offers_manage','offers_create','offers_brochures_view_own','offers_brochures_view_all','contracts_view','contracts_manage','contracts_create','contracts_own_only','offers_own_only','events_own_only','attractions_view','attractions_manage','attractions_create','clients_view','clients_manage','clients_create','contacts_view','contacts_manage','contacts_create','inquiries_view','inquiries_manage','inquiries_view_pool','inquiries_view_own','inquiries_manage_own','inquiries_view_team','inquiries_manage_team','inquiries_view_all','inquiries_manage_all','inquiries_assign','messages_view','messages_manage','messages_assign','marketing_campaigns_view','marketing_campaigns_manage','marketing_campaigns_approve','marketing_social_view','marketing_social_create','marketing_social_approve','marketing_social_publish','materials_view','materials_manage','presentations_view','presentations_manage','visualizations_view','visualizations_create','visualizations_manage','chat_view','chat_manage','chat_create_group','webhooks_view','webhooks_manage','equipment_view','equipment_manage','equipment_create','fleet_view','fleet_manage','fleet_create','locations_view','locations_manage','locations_create','subcontractors_manage','time_tracking_view_own','time_tracking_view','time_tracking_manage','mavinci_live_view','mavinci_live_manage','mavinci_live_light_magic','mavinci_live_quiz_show','mavinci_live_familiada','mavinci_live_wedding_show','mavinci_live_streaming','finances_view','finances_manage','finances_purchases','invoices_view','invoices_manage','databases_view','databases_manage','tenders_view','personnel_view','personnel_manage','employees_view','employees_manage','employees_create','employees_permissions','page_view','page_manage','website_edit'];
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

-- ─── 3. Przeniesienie zakresów Prezentacji ───────────────────────────────────────────────────────────────────────────────

-- Kto miał podgląd albo przygotowanie Prezentacji (a przez nie wizualizacje), dostaje te same poziomy wizualizacji.
UPDATE public.employees
SET permissions = (
  SELECT array_agg(DISTINCT s ORDER BY s)
  FROM unnest(
    coalesce(permissions, '{}'::text[])
    || CASE WHEN 'presentations_view' = ANY(permissions) THEN ARRAY['visualizations_view'] ELSE ARRAY[]::text[] END
    || CASE WHEN 'presentations_manage' = ANY(permissions) THEN ARRAY['visualizations_manage'] ELSE ARRAY[]::text[] END
  ) AS s
)
WHERE ('presentations_view' = ANY(permissions) AND NOT ('visualizations_view' = ANY(permissions)))
   OR ('presentations_manage' = ANY(permissions) AND NOT ('visualizations_manage' = ANY(permissions)));

UPDATE public.access_levels
SET default_permissions = (
  SELECT array_agg(DISTINCT s ORDER BY s)
  FROM unnest(
    coalesce(default_permissions, '{}'::text[])
    || CASE WHEN 'presentations_view' = ANY(default_permissions) THEN ARRAY['visualizations_view'] ELSE ARRAY[]::text[] END
    || CASE WHEN 'presentations_manage' = ANY(default_permissions) THEN ARRAY['visualizations_manage'] ELSE ARRAY[]::text[] END
  ) AS s
)
WHERE ('presentations_view' = ANY(default_permissions) AND NOT ('visualizations_view' = ANY(default_permissions)))
   OR ('presentations_manage' = ANY(default_permissions) AND NOT ('visualizations_manage' = ANY(default_permissions)));
