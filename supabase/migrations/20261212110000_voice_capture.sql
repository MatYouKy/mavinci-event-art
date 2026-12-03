-- Szybki wpis głosem (u354, docs/voice-capture.md): skrót Siri na iPhonie i Apple Watch (przycisk czynności, komplikacja,
-- „Hej Siri”) oraz „Głosem” w aplikacji na telefon. AI rozpoznaje rodzaj wpisu — spotkanie, zadanie albo zapytanie — i to, co
-- padło w wypowiedzi; serwer CRM rozstrzyga termin (sprzeczny dzień tygodnia → pytanie z wyborem), dopasowuje lokalizację
-- i kontakt (osoba z wypowiedzi, ostatnia rozmowa z aplikacji Mavinci, numer ze schowka) i zapisuje wpis w imieniu pracownika.
--
-- 1. employee_shortcut_keys — osobiste klucze skrótu: w bazie tylko skrót SHA-256 i końcówka do rozpoznania, ostatnie użycie,
--    wyłączenie. Klucz pozwala wyłącznie na szybki wpis głosem właściciela. Zarządzanie — serwer CRM w imieniu pracownika.
-- 2. voice_capture_requests — dziennik wypowiedzi (transkrypcja, rozpoznanie, wybór terminu, utworzony wpis), 90 dni.
-- 3. save_voice_meeting / save_voice_task / save_voice_inquiry — zapis w imieniu pracownika (skrót nie ma sesji; aplikacja
--    przechodzi przez ten sam serwer). Funkcje ustawiają w transakcji tożsamość pracownika (auth.uid), więc reguły bazy działają
--    jak przy zapisie z aplikacji: opiekun zapytania, brak powiadomień o własnym wpisie. Uprawnienia jak w CRM:
--    spotkanie — dostęp do kalendarza; zadanie — prywatne zadanie w „Moje zadania” (każdy pracownik); zapytanie — jak zapis
--    zapytania w CRM (administrator albo „Zadania — zarządzanie” z prawem tworzenia zapytań). Tylko service_role.

CREATE TABLE IF NOT EXISTS public.employee_shortcut_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 60),
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  key_hint text NOT NULL CHECK (char_length(key_hint) BETWEEN 4 AND 12),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS employee_shortcut_keys_employee_idx ON public.employee_shortcut_keys (employee_id, created_at DESC);
ALTER TABLE public.employee_shortcut_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_shortcut_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.employee_shortcut_keys TO service_role;

CREATE TABLE IF NOT EXISTS public.voice_capture_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('shortcut', 'app')),
  transcript text NOT NULL CHECK (char_length(transcript) BETWEEN 1 AND 1000),
  kind text CHECK (kind IS NULL OR kind IN ('meeting', 'task', 'inquiry')),
  status text NOT NULL CHECK (status IN ('created', 'needs_choice', 'failed')),
  parsed jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parsed) = 'object' AND octet_length(parsed::text) <= 16000),
  options jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array' AND octet_length(options::text) <= 4000),
  record_id uuid,
  error text CHECK (error IS NULL OR char_length(error) <= 500)
);
CREATE INDEX IF NOT EXISTS voice_capture_requests_employee_idx ON public.voice_capture_requests (employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_capture_requests_created_idx ON public.voice_capture_requests (created_at DESC);
ALTER TABLE public.voice_capture_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_capture_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.voice_capture_requests TO service_role;

-- Aktywny pracownik i jego tożsamość w tej transakcji (auth.uid() = konto pracownika) — reguły i wyzwalacze bazy jak w aplikacji.
CREATE OR REPLACE FUNCTION public.voice_capture_actor(p_employee uuid)
 RETURNS public.employees
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  actor public.employees;
BEGIN
  SELECT * INTO actor FROM public.employees e WHERE e.id = p_employee AND e.is_active;
  IF actor.id IS NULL THEN RAISE EXCEPTION 'Brak dostępu: konto pracownika jest nieaktywne.' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', coalesce(actor.auth_user_id, actor.id), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(actor.auth_user_id, actor.id)::text, true);
  RETURN actor;
END;
$function$;
REVOKE ALL ON FUNCTION public.voice_capture_actor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.voice_capture_actor(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.save_voice_meeting(p_employee uuid, p_data jsonb, p_contacts uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  actor public.employees;
  m public.meetings;
  roster jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(84719231);
  actor := public.voice_capture_actor(p_employee);
  IF NOT coalesce((actor.role = 'admin' OR actor.access_level = 'admin'
      OR coalesce(actor.permissions, '{}') && ARRAY['admin', 'calendar_view', 'calendar_manage']), false) THEN
    RAISE EXCEPTION 'Brak uprawnień do tworzenia spotkań.' USING ERRCODE = '42501';
  END IF;
  m := jsonb_populate_record(NULL::public.meetings, p_data);
  IF nullif(btrim(m.title), '') IS NULL OR m.datetime_start IS NULL OR m.datetime_end < m.datetime_start THEN
    RAISE EXCEPTION 'Podaj tytuł i poprawny termin spotkania.';
  END IF;
  IF coalesce(m.status, 'confirmed') NOT IN ('tentative', 'confirmed', 'cancelled') THEN RAISE EXCEPTION 'Nieprawidłowy status spotkania.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[m.alert_1_minutes, m.alert_2_minutes, m.alert_critical_minutes]) v WHERE v < 0 OR v > 10080) THEN
    RAISE EXCEPTION 'Przypomnienie można ustawić od 0 minut do 7 dni przed spotkaniem.';
  END IF;
  SELECT jsonb_build_array(jsonb_build_object('employee_id', actor.id)) || coalesce(jsonb_agg(DISTINCT jsonb_build_object('contact_id', c.id)), '[]'::jsonb)
    INTO roster FROM public.contacts c WHERE c.id = ANY(coalesce(p_contacts, '{}'::uuid[]));
  RETURN public.insert_meeting_occurrence(to_jsonb(m), roster, actor.id, NULL, NULL, 0);
END;
$function$;
REVOKE ALL ON FUNCTION public.save_voice_meeting(uuid, jsonb, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_voice_meeting(uuid, jsonb, uuid[]) TO service_role;

-- Zadanie: prywatne zadanie pracownika („Moje zadania”, jak zapis z telefonu), przypisane do niego.
CREATE OR REPLACE FUNCTION public.save_voice_task(p_employee uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  actor public.employees;
  v_task uuid;
  v_title text := left(btrim(coalesce(p_data->>'title', '')), 500);
  v_priority text := coalesce(nullif(p_data->>'priority', ''), 'medium');
  v_due timestamptz;
BEGIN
  actor := public.voice_capture_actor(p_employee);
  IF v_title = '' THEN RAISE EXCEPTION 'Tytuł zadania jest wymagany.'; END IF;
  IF v_priority NOT IN ('low', 'medium', 'high', 'urgent') THEN v_priority := 'medium'; END IF;
  IF nullif(p_data->>'due_date', '') IS NOT NULL THEN v_due := (p_data->>'due_date')::timestamptz; END IF;
  INSERT INTO public.tasks(title, description, priority, status, board_column, due_date, is_private, owner_id, created_by, is_inquiry)
  VALUES (v_title, left(nullif(btrim(coalesce(p_data->>'description', '')), ''), 10000), v_priority, 'todo', 'todo', v_due,
    true, actor.id, actor.id, false)
  RETURNING id INTO v_task;
  INSERT INTO public.task_assignees(task_id, employee_id, assigned_by) VALUES (v_task, actor.id, actor.id)
    ON CONFLICT (task_id, employee_id) DO NOTHING;
  RETURN v_task;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_voice_task(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_voice_task(uuid, jsonb) TO service_role;

-- Zapytanie: jak „Zapisz zapytanie” w CRM (na początku listy, pilne, etap „Nowe”, szansa 10%, opiekun — osoba dodająca, gdy
-- prowadzi zapytania, inaczej wspólna kolejka albo przydział rotacyjny — reguła bazy).
CREATE OR REPLACE FUNCTION public.save_voice_inquiry(p_employee uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  actor public.employees;
  v_inquiry uuid;
  v_perms text[];
  v_subject text := left(btrim(coalesce(p_data->>'subject', '')), 480);
  v_first_order integer;
  v_due timestamptz;
  v_contact uuid;
  v_organization uuid;
BEGIN
  actor := public.voice_capture_actor(p_employee);
  v_perms := coalesce(actor.permissions, '{}');
  IF NOT (actor.role = 'admin' OR actor.access_level = 'admin' OR 'admin' = ANY(v_perms)
      OR ('tasks_manage' = ANY(v_perms) AND v_perms && ARRAY['inquiries_manage', 'inquiries_manage_all', 'tasks_create'])) THEN
    RAISE EXCEPTION 'Brak uprawnień do dodawania zapytań.' USING ERRCODE = '42501';
  END IF;
  IF v_subject = '' THEN RAISE EXCEPTION 'Podaj temat zapytania.'; END IF;
  IF jsonb_typeof(p_data->'details') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Brak szczegółów zapytania.'; END IF;
  IF nullif(p_data->>'due_date', '') IS NOT NULL THEN v_due := (p_data->>'due_date')::timestamptz; END IF;
  IF nullif(p_data->>'contact_id', '') IS NOT NULL THEN
    SELECT c.id INTO v_contact FROM public.contacts c WHERE c.id = (p_data->>'contact_id')::uuid;
  END IF;
  IF nullif(p_data->>'organization_id', '') IS NOT NULL THEN
    SELECT o.id INTO v_organization FROM public.organizations o WHERE o.id = (p_data->>'organization_id')::uuid;
  END IF;
  SELECT coalesce(min(t.order_index), 0) - 1 INTO v_first_order FROM public.tasks t;
  INSERT INTO public.tasks(title, description, priority, status, board_column, order_index, due_date, created_by,
    is_inquiry, is_private, inquiry_stage, inquiry_owner_id, win_probability, estimated_value, contact_id, organization_id, inquiry_details)
  VALUES ('Zapytanie: ' || v_subject, left(nullif(btrim(coalesce(p_data->>'description', '')), ''), 10000), 'urgent', 'todo', 'todo',
    v_first_order, v_due, actor.id, true, false, 'new', NULL, 10,
    CASE WHEN coalesce(p_data->>'estimated_value', '') ~ '^\d+(\.\d+)?$' THEN (p_data->>'estimated_value')::numeric END,
    v_contact, v_organization, p_data->'details')
  RETURNING id INTO v_inquiry;
  RETURN v_inquiry;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_voice_inquiry(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_voice_inquiry(uuid, jsonb) TO service_role;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron niedostępny — sprzątanie dziennika wpisów głosem pominięte.';
    RETURN;
  END IF;
  FOR v_job_id IN SELECT jobid FROM cron.job WHERE jobname = 'voice-capture-cleanup' LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;
  PERFORM cron.schedule('voice-capture-cleanup', '47 3 * * *',
    $job$DELETE FROM public.voice_capture_requests WHERE created_at < now() - interval '90 days';$job$);
END $$;
