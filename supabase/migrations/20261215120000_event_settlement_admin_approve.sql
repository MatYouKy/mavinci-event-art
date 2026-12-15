-- Podsumowanie eventu a administrator (właściciel) — decyzja właściciela, 15.12.2026: administrator sam rozlicza swoje eventy
-- i działa na własną odpowiedzialność, więc:
--   1. Nie wysyła podsumowania do zatwierdzenia — zatwierdza je od razu z wersji roboczej („Zatwierdź podsumowanie”,
--      `approve_event_settlement_directly`: te same sprawdzenia co wysłanie i zatwierdzenie, w jednej transakcji, bez
--      powiadomienia „do zatwierdzenia”). Obieg sprzedawca → administrator dla pozostałych osób bez zmian.
--   2. Administrator jako sprzedawca eventu nie dostaje prowizji od sprzedaży — podsumowanie nie ostrzega już
--      „… nie ma włączonej prowizji od sprzedaży”, a pozycja w prowizjach ma znacznik `is_admin` (CRM, Mac i telefon
--      pokazują „Administrator — bez prowizji od sprzedaży”).
-- Funkcje podsumowania zmieniane są przez podmianę dokładnych fragmentów treści (pg_get_functiondef → replace → CREATE OR REPLACE):
-- każdy fragment musi wystąpić dokładnie raz; ponowne uruchomienie niczego nie zmienia. `source_key` (klucz danych) się nie
-- zmienia — wysłane podsumowania można dalej zatwierdzać.
-- Opis: docs/event-commissions.md (obieg podsumowania — „Administrator”).

-- Pracownik z rolą administratora CRM (jak `current_employee_is_crm_admin`, dla dowolnego pracownika).
CREATE OR REPLACE FUNCTION private.employee_is_crm_admin(p_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce((
    SELECT e.role::text = 'admin' OR e.access_level::text = 'admin' OR 'admin' = ANY (coalesce(e.permissions, '{}'::text[]))
      FROM public.employees e WHERE e.id = p_employee_id
  ), false);
$function$;

REVOKE ALL ON FUNCTION private.employee_is_crm_admin(uuid) FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE
  patches text[] := ARRAY[
    -- Pozycja prowizji pracownika: znacznik administratora.
    'private', 'event_settlement_compute',
    $t$'blocked_reason', z.blocked_reason,$t$,
    $t$'blocked_reason', z.blocked_reason, 'is_admin', private.employee_is_crm_admin(z.employee_id),$t$,
    -- Bez ostrzeżenia „nie ma włączonej prowizji od sprzedaży” dla administratora.
    'private', 'event_settlement_compute',
    $t$INTO v_warnings FROM jsonb_array_elements(v_internal) x WHERE NOT (x->>'enabled')::boolean;$t$,
    $t$INTO v_warnings FROM jsonb_array_elements(v_internal) x WHERE NOT (x->>'enabled')::boolean AND NOT coalesce((x->>'is_admin')::boolean, false);$t$,
    -- Administrator: zatwierdzenie od razu z wersji roboczej.
    'public', 'get_event_settlement',
    $t$    'can_return', v_status = 'submitted' AND private.event_settlement_can_approve(p_event_id),$t$,
    $t$    'can_approve_direct', v_status = 'draft' AND private.event_settlement_can_approve(p_event_id)
                          AND private.event_settlement_can_edit(p_event_id) AND jsonb_array_length(ctx->'issues') = 0,
    'can_return', v_status = 'submitted' AND private.event_settlement_can_approve(p_event_id),$t$
  ];
  i integer;
  def text;
  occurrences integer;
BEGIN
  i := 1;
  WHILE i <= array_length(patches, 1) LOOP
    SELECT pg_get_functiondef(p.oid) INTO def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = patches[i] AND p.proname = patches[i + 1];
    IF def IS NULL THEN
      RAISE EXCEPTION 'Brak funkcji %.% — przerwano bez zmian.', patches[i], patches[i + 1];
    END IF;
    IF position(patches[i + 3] IN def) = 0 THEN
      occurrences := (length(def) - length(replace(def, patches[i + 2], ''))) / length(patches[i + 2]);
      IF occurrences <> 1 THEN
        RAISE EXCEPTION 'Funkcja %.% różni się od wersji, na której powstała ta migracja (fragment występuje % razy) — przerwano bez zmian.',
          patches[i], patches[i + 1], occurrences;
      END IF;
      EXECUTE replace(def, patches[i + 2], patches[i + 3]);
    END IF;
    i := i + 4;
  END LOOP;
END $mig$;

-- ---------------------------------------------------------------------------------------------------------------
-- Zatwierdzenie od razu (administrator): wersja robocza → zatwierdzone. Sprawdzenia jak przy wysłaniu (przeliczenie prowizji,
-- klucz danych widzianych przez administratora, brak pozycji do uzupełnienia), potem zwykłe zatwierdzenie
-- (`approve_event_settlement`: prowizje do wypłaty, wersja w historii, powiadomienie osób sprzedających). Bez powiadomienia
-- „do zatwierdzenia” i bez wpisu „wysłane” w historii.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_event_settlement_directly(p_event_id uuid, p_expected_source_key text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  ctx jsonb;
  st public.event_settlements%ROWTYPE;
  v_actor uuid := public.current_invoice_employee_id();
BEGIN
  IF NOT private.event_settlement_can_approve(p_event_id) THEN
    RAISE EXCEPTION 'Podsumowanie od razu zatwierdza administrator — wyślij je do zatwierdzenia.' USING ERRCODE = '42501';
  END IF;
  IF length(p_note) > 2000 THEN RAISE EXCEPTION 'Notatka może mieć najwyżej 2000 znaków.'; END IF;
  IF p_expected_source_key IS NULL THEN RAISE EXCEPTION 'Odśwież podsumowanie przed zatwierdzeniem.'; END IF;
  PERFORM private.lock_event_settlement(p_event_id);
  SELECT * INTO st FROM public.event_settlements WHERE event_id = p_event_id FOR UPDATE;
  IF NOT FOUND OR st.status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Podsumowanie nie jest już wersją roboczą. Odśwież je.';
  END IF;
  IF NOT private.event_settlement_can_edit(p_event_id) THEN
    RAISE EXCEPTION 'Brak dostępu do tego podsumowania.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.refresh_event_commissions(p_event_id);
  ctx := private.event_settlement_compute(p_event_id);
  IF p_expected_source_key IS DISTINCT FROM ctx->>'source_key' THEN
    RAISE EXCEPTION 'Dane eventu zmieniły się w międzyczasie. Odśwież podsumowanie i sprawdź kwoty.';
  END IF;
  IF jsonb_array_length(ctx->'issues') > 0 THEN RAISE EXCEPTION '%', ctx->'issues'->>0; END IF;
  UPDATE public.event_settlements SET status = 'submitted', submitted_by = v_actor, submitted_at = now(),
         submitted_note = nullif(btrim(p_note), ''), submitted_source_key = ctx->>'source_key',
         returned_by = NULL, returned_at = NULL, returned_note = NULL, updated_at = now()
   WHERE event_id = p_event_id;
  RETURN public.approve_event_settlement(p_event_id, ctx->>'source_key');
END $function$;

REVOKE ALL ON FUNCTION public.approve_event_settlement_directly(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_event_settlement_directly(uuid, text, text) TO authenticated, service_role;
