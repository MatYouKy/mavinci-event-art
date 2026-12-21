-- Dostęp sprzedawcy do portalu — co sprzedawca zrobił z linkiem i z logowaniem (u522, 21.12.2026).
--
-- Dlaczego: hotele zgłaszały „nie mogę się zalogować”, a opiekun nie widział przyczyny. Baza znała tylko konto (utworzone,
-- ostatnie logowanie); nie było wiadomo, czy link dotarł i został otwarty, czy hasło zapisano, czy próby logowania kończą
-- się błędem ani czy portal odmówił dostępu po zalogowaniu. Dziennik Auth w bazie nie działa od 10.11.2026, a dziennik
-- usług trzyma tylko kilka dni i nie wie, który sprzedawca to który adres.
--
-- 1. `password_access_links`: komu (sprzedawca), jak wysłany (e-mail z CRM / skopiowany link / reset z ekranu logowania),
--    otwarcia strony z linku, unieważnienie. Nowy link zastępuje wcześniejsze niewykorzystane (`revoke_reason = 'replaced'`):
--    działa zawsze tylko najnowszy link, więc opiekun wie, który jest ważny. Opiekun może też unieważnić linki („revoked”).
-- 2. `portal_access_events`: dziennik zdarzeń dostępu sprzedawcy (tylko dopisywanie, tylko rola serwisowa) — link wysłany,
--    otwarty, zapis hasła (rozpoczęty, błąd, ustawione), unieważnienie, logowanie udane / nieudane, prośba o reset hasła,
--    odmowa portalu po zalogowaniu. Zapisuje wyłącznie `record_portal_access_event` (trasy /bridge, klucz serwisowy):
--    przypisuje zdarzenie do sprzedawcy po koncie, linku albo adresie e-mail (login lub e-mail z kontaktu), ogranicza
--    powtórzenia i nie zapisuje adresów, które nie należą do sprzedawcy.
-- 3. `get_seller_portal_access(p_partner)` — stan dla karty sprzedawcy (konto, linki, zdarzenia); `get_seller_portal_access_list()`
--    — stan wszystkich „moich” sprzedawców do listy. Widzi opiekun, zastępca, administrator i osoby, które zarządzają
--    warunkami sprzedawcy (`seller_terms_can_manage`). Diagnozę i teksty liczy wspólny kod `src/lib/seller/portalAccess.ts`.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Linki dostępowe
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.password_access_links
  ADD COLUMN IF NOT EXISTS sales_partner_id uuid REFERENCES public.sales_partner_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivery text,
  ADD COLUMN IF NOT EXISTS open_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS first_opened_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_opened_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoke_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_access_links_delivery_check') THEN
    ALTER TABLE public.password_access_links ADD CONSTRAINT password_access_links_delivery_check
      CHECK (delivery IS NULL OR delivery IN ('email', 'link', 'reset'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_access_links_revoke_reason_check') THEN
    ALTER TABLE public.password_access_links ADD CONSTRAINT password_access_links_revoke_reason_check
      CHECK (revoke_reason IS NULL OR revoke_reason IN ('replaced', 'revoked'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS password_access_links_partner_idx
  ON public.password_access_links (sales_partner_id, created_at DESC);

-- Linki sprzed migracji: sprzedawca po koncie, sposób wysyłki nieznany (null).
UPDATE public.password_access_links l
   SET sales_partner_id = p.id
  FROM public.sales_partner_profiles p
 WHERE l.sales_partner_id IS NULL AND p.portal_auth_user_id = l.auth_user_id;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Dziennik zdarzeń dostępu
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_partner_id uuid NOT NULL REFERENCES public.sales_partner_profiles(id) ON DELETE CASCADE,
  -- Bez klucza obcego: historia zostaje także po usunięciu konta logowania.
  auth_user_id uuid,
  link_id uuid REFERENCES public.password_access_links(id) ON DELETE SET NULL,
  event text NOT NULL CHECK (event IN ('link_created', 'link_opened', 'password_started', 'password_failed', 'password_set',
                                       'link_revoked', 'login_ok', 'login_failed', 'reset_requested', 'portal_denied')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_access_events_partner_idx
  ON public.portal_access_events (sales_partner_id, created_at DESC);

ALTER TABLE public.portal_access_events ENABLE ROW LEVEL SECURITY;
-- Brak polityk: odczyt przez funkcje niżej, zapis tylko przez rolę serwisową.
REVOKE ALL ON public.portal_access_events FROM anon, authenticated;

COMMENT ON TABLE public.portal_access_events IS
  'Zdarzenia dostępu sprzedawcy do portalu (link, hasło, logowanie). Zapis: record_portal_access_event (rola serwisowa).';

-- Zapis zdarzenia (trasy /bridge, klucz serwisowy). Sprzedawca: z linku, z konta albo z adresu e-mail (login konta portalu;
-- gdy nie pasuje — e-mail z kontaktu sprzedawcy, wtedy `detail.email_kind = 'contact'`). Adresy obce — bez zapisu.
-- Powtórzenia: otwarcie tego samego linku w ciągu minuty, logowanie i odmowa w ciągu 10 minut — pomijane; najwyżej 30
-- zdarzeń jednego rodzaju na godzinę (nieudane logowania, błędy zapisu hasła, otwarcia, reset).
CREATE OR REPLACE FUNCTION public.record_portal_access_event(
  p_event text,
  p_auth_user uuid DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_link uuid DEFAULT NULL,
  p_detail jsonb DEFAULT '{}'::jsonb,
  p_actor uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_partner uuid;
  v_user uuid := p_auth_user;
  v_link_id uuid;
  v_link_partner uuid;
  v_link_user uuid;
  v_detail jsonb := CASE WHEN jsonb_typeof(p_detail) = 'object' THEN p_detail ELSE '{}'::jsonb END;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_matches uuid[];
  v_users uuid[];
  v_window interval;
  v_reason text;
BEGIN
  IF p_event IS NULL OR p_event NOT IN ('link_created', 'link_opened', 'password_started', 'password_failed', 'password_set',
                                        'link_revoked', 'login_ok', 'login_failed', 'reset_requested', 'portal_denied') THEN
    RAISE EXCEPTION 'Nieznane zdarzenie dostępu: %', coalesce(p_event, '—') USING ERRCODE = '22023';
  END IF;

  IF p_link IS NOT NULL THEN
    SELECT l.id, l.sales_partner_id, l.auth_user_id INTO v_link_id, v_link_partner, v_link_user
      FROM public.password_access_links l WHERE l.id = p_link;
    v_user := coalesce(v_user, v_link_user);
    v_partner := v_link_partner;
  END IF;

  IF v_partner IS NULL AND v_user IS NOT NULL THEN
    SELECT p.id INTO v_partner FROM public.sales_partner_profiles p WHERE p.portal_auth_user_id = v_user LIMIT 1;
  END IF;

  IF v_partner IS NULL AND v_user IS NULL AND v_email <> '' THEN
    SELECT p.id, u.id INTO v_partner, v_user
      FROM auth.users u JOIN public.sales_partner_profiles p ON p.portal_auth_user_id = u.id
     WHERE lower(u.email) = v_email
     LIMIT 1;
    IF v_partner IS NOT NULL THEN
      v_detail := v_detail || jsonb_build_object('email_kind', 'account');
    ELSE
      -- Adres z kontaktu, który nie jest loginem (inne konto albo konta jeszcze nie ma) — tylko gdy wskazuje jednego sprzedawcę.
      SELECT array_agg(p.id), array_agg(p.portal_auth_user_id) INTO v_matches, v_users
        FROM public.sales_partner_profiles p JOIN public.contacts c ON c.id = p.contact_id
       WHERE lower(btrim(coalesce(c.email, ''))) = v_email AND p.partner_type <> 'internal_employee';
      IF coalesce(array_length(v_matches, 1), 0) = 1 THEN
        v_partner := v_matches[1];
        v_user := v_users[1];
        v_detail := v_detail || jsonb_build_object('email_kind', 'contact');
      END IF;
    END IF;
  END IF;

  IF v_partner IS NULL THEN
    RETURN jsonb_build_object('recorded', false);
  END IF;

  IF p_event = 'portal_denied' THEN
    SELECT CASE WHEN p.contact_id IS NULL THEN 'no_contact'
                WHEN NOT p.portal_enabled THEN 'portal_disabled'
                WHEN p.status <> 'active' THEN 'inactive'
                ELSE 'other' END
      INTO v_reason FROM public.sales_partner_profiles p WHERE p.id = v_partner;
    v_detail := (v_detail - 'reason') || jsonb_build_object('reason', v_reason);
  END IF;

  v_window := CASE p_event WHEN 'link_opened' THEN interval '1 minute'
                           WHEN 'login_ok' THEN interval '10 minutes'
                           WHEN 'portal_denied' THEN interval '10 minutes' END;
  IF v_window IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.portal_access_events e
        WHERE e.sales_partner_id = v_partner AND e.event = p_event
          AND e.link_id IS NOT DISTINCT FROM v_link_id AND e.created_at > now() - v_window) THEN
    RETURN jsonb_build_object('recorded', false, 'throttled', true);
  END IF;
  IF p_event IN ('login_failed', 'password_failed', 'link_opened', 'reset_requested') AND (
       SELECT count(*) FROM public.portal_access_events e
        WHERE e.sales_partner_id = v_partner AND e.event = p_event AND e.created_at > now() - interval '1 hour') >= 30 THEN
    RETURN jsonb_build_object('recorded', false, 'throttled', true);
  END IF;

  IF p_event = 'link_opened' AND v_link_id IS NOT NULL THEN
    UPDATE public.password_access_links
       SET open_count = open_count + 1, first_opened_at = coalesce(first_opened_at, now()), last_opened_at = now()
     WHERE id = v_link_id;
  END IF;

  INSERT INTO public.portal_access_events (sales_partner_id, auth_user_id, link_id, event, detail, actor_id)
  VALUES (v_partner, v_user, v_link_id, p_event, v_detail,
          CASE WHEN p_actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_actor) THEN p_actor END);
  RETURN jsonb_build_object('recorded', true, 'sales_partner_id', v_partner);
END $$;

REVOKE ALL ON FUNCTION public.record_portal_access_event(text, uuid, text, uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_portal_access_event(text, uuid, text, uuid, jsonb, uuid) TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Stan dostępu dla opiekuna
-- ---------------------------------------------------------------------------------------------------------------
-- Konto (bez hasła — tylko informacja, czy jest ustawione), 10 ostatnich linków, nieudane logowania od ostatniego udanego
-- wejścia, ostatnia odmowa portalu, reset hasła i ostatni błąd zapisu hasła.
CREATE OR REPLACE FUNCTION private.seller_portal_access_state(p_partner uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH p AS (
    SELECT p.id, p.portal_enabled, p.status, p.portal_auth_user_id, nullif(btrim(c.email), '') AS contact_email
      FROM public.sales_partner_profiles p LEFT JOIN public.contacts c ON c.id = p.contact_id
     WHERE p.id = p_partner
  ), u AS (
    SELECT u.id, u.email, u.created_at, u.email_confirmed_at, u.last_sign_in_at, u.banned_until,
           coalesce(u.encrypted_password, '') <> '' AS has_password
      FROM auth.users u JOIN p ON u.id = p.portal_auth_user_id
  ), links AS (
    SELECT l.*, CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' WHEN l.used_at IS NOT NULL THEN 'used'
                     WHEN l.expires_at <= now() THEN 'expired' ELSE 'active' END AS state
      FROM public.password_access_links l JOIN p ON l.sales_partner_id = p.id
        OR (p.portal_auth_user_id IS NOT NULL AND l.auth_user_id = p.portal_auth_user_id)
  ), lj AS (
    SELECT l.created_at, l.id, jsonb_build_object('id', l.id, 'created_at', l.created_at,
             'created_by_name', nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'delivery', l.delivery, 'type', l.link_type,
             'expires_at', l.expires_at, 'state', l.state, 'open_count', l.open_count, 'first_opened_at', l.first_opened_at,
             'last_opened_at', l.last_opened_at, 'redeem_count', l.redeem_count, 'last_redeemed_at', l.last_redeemed_at,
             'used_at', l.used_at, 'revoked_at', l.revoked_at, 'revoke_reason', l.revoke_reason) AS j
      FROM links l LEFT JOIN public.employees e ON e.id = l.created_by
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT 10
  ), ev AS (
    SELECT e.event, e.detail, e.created_at FROM public.portal_access_events e WHERE e.sales_partner_id = p_partner
  ), ok AS (
    SELECT greatest((SELECT u.last_sign_in_at FROM u),
                    (SELECT max(ev.created_at) FROM ev WHERE ev.event IN ('login_ok', 'password_set'))) AS at
  )
  SELECT jsonb_build_object(
    'partner_id', p.id,
    'enabled', p.portal_enabled,
    'status', p.status,
    'contact_email', p.contact_email,
    'account', (SELECT jsonb_build_object('email', u.email,
                  'email_matches', p.contact_email IS NULL OR lower(coalesce(u.email, '')) = lower(p.contact_email),
                  'created_at', u.created_at, 'confirmed_at', u.email_confirmed_at, 'has_password', u.has_password,
                  'last_sign_in_at', u.last_sign_in_at, 'banned', coalesce(u.banned_until > now(), false)) FROM u),
    'account_missing', p.portal_auth_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM u),
    'links', coalesce((SELECT jsonb_agg(lj.j ORDER BY lj.created_at DESC, lj.id DESC) FROM lj), '[]'::jsonb),
    'last_success_at', (SELECT ok.at FROM ok),
    'failed_logins', (SELECT count(*) FROM ev WHERE ev.event = 'login_failed'
                         AND ev.created_at > coalesce((SELECT ok.at FROM ok), '-infinity'::timestamptz)),
    'last_failed', (SELECT jsonb_build_object('at', ev.created_at, 'code', ev.detail ->> 'code', 'email_kind', ev.detail ->> 'email_kind')
                      FROM ev WHERE ev.event = 'login_failed'
                       AND ev.created_at > coalesce((SELECT ok.at FROM ok), '-infinity'::timestamptz)
                     ORDER BY ev.created_at DESC LIMIT 1),
    'last_login_ok_at', (SELECT max(ev.created_at) FROM ev WHERE ev.event = 'login_ok'),
    'denied', (SELECT jsonb_build_object('at', ev.created_at, 'reason', ev.detail ->> 'reason')
                 FROM ev WHERE ev.event = 'portal_denied' ORDER BY ev.created_at DESC LIMIT 1),
    'reset_requested_at', (SELECT max(ev.created_at) FROM ev WHERE ev.event = 'reset_requested'),
    'password_failure', (SELECT jsonb_build_object('at', ev.created_at, 'stage', ev.detail ->> 'stage', 'code', ev.detail ->> 'code',
                           'message', ev.detail ->> 'message')
                           FROM ev WHERE ev.event = 'password_failed' ORDER BY ev.created_at DESC LIMIT 1))
  FROM p;
$$;
REVOKE ALL ON FUNCTION private.seller_portal_access_state(uuid) FROM PUBLIC, anon, authenticated;

-- Karta sprzedawcy: stan + 60 ostatnich zdarzeń.
CREATE OR REPLACE FUNCTION public.get_seller_portal_access(p_partner uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_state jsonb;
BEGIN
  IF NOT (public.seller_partner_is_mine(p_partner) OR public.seller_terms_can_manage(p_partner)) THEN
    RAISE EXCEPTION 'Dostęp sprzedawcy do portalu widzi jego opiekun, zastępca albo administrator.' USING ERRCODE = '42501';
  END IF;
  v_state := private.seller_portal_access_state(p_partner);
  IF v_state IS NULL THEN
    RAISE EXCEPTION 'Nie znaleziono sprzedawcy.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_state || jsonb_build_object('events', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'event', e.event, 'at', e.created_at, 'detail', e.detail, 'link_id', e.link_id,
             'actor_name', nullif(btrim(concat_ws(' ', a.name, a.surname)), '')) ORDER BY e.created_at DESC, e.id)
      FROM (SELECT * FROM public.portal_access_events WHERE sales_partner_id = p_partner ORDER BY created_at DESC LIMIT 60) e
      LEFT JOIN public.employees a ON a.id = e.actor_id), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.get_seller_portal_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_seller_portal_access(uuid) TO authenticated;

-- Lista sprzedawców: ten sam stan (z 10 ostatnimi linkami), bez dziennika zdarzeń.
CREATE OR REPLACE FUNCTION public.get_seller_portal_access_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(jsonb_agg(s.state ORDER BY s.id), '[]'::jsonb)
    FROM (SELECT p.id, private.seller_portal_access_state(p.id) AS state
            FROM public.sales_partner_profiles p
           WHERE p.contact_id IS NOT NULL AND p.partner_type <> 'internal_employee'
             AND (public.seller_partner_is_mine(p.id) OR public.seller_terms_can_manage(p.id))) s
   WHERE s.state IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.get_seller_portal_access_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_seller_portal_access_list() TO authenticated;
