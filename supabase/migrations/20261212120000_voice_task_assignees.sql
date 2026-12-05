-- Szybki wpis głosem — zadania (u359, docs/voice-capture.md):
-- 1. Zadanie dyktowane głosem nie zapisywało się („column "priority" is of type task_priority but expression is of type
--    text”) — priorytet z wypowiedzi jest teraz rzutowany na typ kolumny.
-- 2. Osoby w zadaniu: „dodaj do zadania Mariusza Jeglińskiego” — serwer CRM rozpoznaje pracowników i przekazuje ich
--    (`assignee_ids`). Zadanie z innymi osobami jest zadaniem firmowym (jak „Zadania” w CRM z przypisanymi osobami;
--    właściciel — dyktujący, który też jest przypisany) i wymaga prawa tworzenia zadań firmowych (administrator,
--    „Zadania — tworzenie” albo „Zadania — zarządzanie”). Bez innych osób — prywatne zadanie w „Moje zadania”, jak dotąd.
--    Powiadomienie w CRM — wyzwalacz przypisania (dyktujący nie dostaje powiadomienia o sobie); push na telefon — serwer CRM.
-- 3. save_voice_inquiry: sprawdzenie uprawnień odporne na puste role (NULL nie przepuszcza zapisu).
-- Tylko service_role (jak w 20261212110000).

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
  v_perms text[];
  v_assignees uuid[] := '{}'::uuid[];
BEGIN
  actor := public.voice_capture_actor(p_employee);
  v_perms := coalesce(actor.permissions, '{}');
  IF v_title = '' THEN RAISE EXCEPTION 'Tytuł zadania jest wymagany.'; END IF;
  IF v_priority NOT IN ('low', 'medium', 'high', 'urgent') THEN v_priority := 'medium'; END IF;
  IF nullif(p_data->>'due_date', '') IS NOT NULL THEN v_due := (p_data->>'due_date')::timestamptz; END IF;
  -- Inne osoby: aktywni pracownicy z listy (bez dyktującego — jest przypisany zawsze); nieznane identyfikatory są pomijane.
  IF jsonb_typeof(p_data->'assignee_ids') = 'array' THEN
    SELECT coalesce(array_agg(DISTINCT e.id), '{}'::uuid[]) INTO v_assignees
      FROM public.employees e
     WHERE e.is_active AND e.id <> actor.id
       AND e.id::text IN (SELECT jsonb_array_elements_text(p_data->'assignee_ids'));
  END IF;
  IF cardinality(v_assignees) > 0 AND NOT coalesce(actor.role = 'admin' OR actor.access_level = 'admin'
      OR v_perms && ARRAY['admin', 'tasks_create', 'tasks_manage'], false) THEN
    RAISE EXCEPTION 'Brak uprawnień do przypisywania zadań innym osobom.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.tasks(title, description, priority, status, board_column, due_date, is_private, owner_id, created_by, is_inquiry)
  VALUES (v_title, left(nullif(btrim(coalesce(p_data->>'description', '')), ''), 10000), v_priority::public.task_priority, 'todo', 'todo',
    v_due, cardinality(v_assignees) = 0, actor.id, actor.id, false)
  RETURNING id INTO v_task;
  INSERT INTO public.task_assignees(task_id, employee_id, assigned_by)
  SELECT v_task, person, actor.id FROM unnest(array_prepend(actor.id, v_assignees)) AS person
  ON CONFLICT (task_id, employee_id) DO NOTHING;
  RETURN v_task;
END;
$function$;
REVOKE ALL ON FUNCTION public.save_voice_task(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_voice_task(uuid, jsonb) TO service_role;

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
  IF NOT coalesce(actor.role = 'admin' OR actor.access_level = 'admin' OR 'admin' = ANY(v_perms)
      OR ('tasks_manage' = ANY(v_perms) AND v_perms && ARRAY['inquiries_manage', 'inquiries_manage_all', 'tasks_create']), false) THEN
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
