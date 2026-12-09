-- Wizualizacje — tylko własne zakresy dostępu (u467, docs/wizualizator.md → „Telewizory: powielenie ekranu głównego…, własny
-- dostęp do wizualizacji”).
--
-- Od u466 (migracja 20261212330000) wizualizacje mają własne zakresy: `visualizations_view` (korzystanie — otwieranie, widoki,
-- pliki, link dla klienta), `visualizations_create` (tworzenie i zmiana przypisanych do siebie) i `visualizations_manage`
-- (wszystkie), ale dostęp do ofert dawał je nadal automatycznie. Teraz decydują tylko one (prośba Mateusza 09.12.2026:
-- odrębny zakres dostępu, z różnicą między korzystaniem a tworzeniem).
-- 1. `visualizations_can` i `visualization_can_own` — bez zakresów ofert.
-- 2. Przeniesienie: kto korzystał z wizualizacji przez dostęp do ofert (`offers_view`, `offers_create`, `offers_manage`), dostaje
--    `visualizations_view` (pracownicy i poziomy dostępu); kto ma już przypisaną wizualizację i mógł ją zmieniać
--    (`offers_create` / `offers_manage`) — także `visualizations_create`. Tworzenie i zarządzanie dla pozostałych nadaje
--    administrator w „Dostępie według sekcji” → „Wizualizacje”.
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
        WHEN 'view' THEN ARRAY['visualizations_view', 'visualizations_create', 'visualizations_manage']
        WHEN 'edit' THEN ARRAY['visualizations_create', 'visualizations_manage']
        WHEN 'manage' THEN ARRAY['visualizations_manage']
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
        OR coalesce(e.permissions, '{}'::text[]) && ARRAY['visualizations_create', 'visualizations_manage'])
  );
$function$;
REVOKE ALL ON FUNCTION public.visualization_can_own(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.visualization_can_own(uuid) TO service_role;

-- ─── 2. Przeniesienie dostępu z ofert ────────────────────────────────────────────────────────────────────────────────────

-- Korzystanie: każdy, kto widział wizualizacje przez dostęp do ofert.
UPDATE public.employees
SET permissions = (SELECT array_agg(DISTINCT s ORDER BY s) FROM unnest(coalesce(permissions, '{}'::text[]) || ARRAY['visualizations_view']) AS s)
WHERE permissions && ARRAY['offers_view', 'offers_create', 'offers_manage']
  AND NOT (permissions && ARRAY['visualizations_view', 'visualizations_create', 'visualizations_manage']);

-- Tworzenie: kto ma przypisaną wizualizację i mógł ją zmieniać przez oferty — dalej ją zmienia.
UPDATE public.employees e
SET permissions = (SELECT array_agg(DISTINCT s ORDER BY s) FROM unnest(coalesce(e.permissions, '{}'::text[]) || ARRAY['visualizations_create']) AS s)
WHERE e.permissions && ARRAY['offers_create', 'offers_manage']
  AND NOT (e.permissions && ARRAY['visualizations_create', 'visualizations_manage'])
  AND EXISTS (SELECT 1 FROM public.visualizations v WHERE v.owner_id = e.id);

UPDATE public.access_levels
SET default_permissions = (
  SELECT array_agg(DISTINCT s ORDER BY s) FROM unnest(coalesce(default_permissions, '{}'::text[]) || ARRAY['visualizations_view']) AS s
)
WHERE default_permissions && ARRAY['offers_view', 'offers_create', 'offers_manage']
  AND NOT (default_permissions && ARRAY['visualizations_view', 'visualizations_create', 'visualizations_manage']);
