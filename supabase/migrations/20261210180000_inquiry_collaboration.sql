-- Współpraca nad zapytaniem (CRM, Mac, telefon — „Prowadzenie sprzedaży” i zakładka „Zespół”):
-- • zaproszenie pracownika do współpracy (`set_inquiry_team_member`) — zaproszony dostaje powiadomienie;
-- • wypisanie się ze współpracy z krótką notatką (`leave_inquiry_team`) — zapraszający (a gdy go nie ma — opiekun) dostaje
--   powiadomienie z notatką; wpis w historii zapytania;
-- • `get_inquiry_team` — przy współpracowniku: kto zaprosił i od kiedy; `canLeave` dla współpracownika.
-- Powiadomienia respektują ustawienie „Przypisania zapytań” (`employee_notification_settings.inquiry_assignments_enabled`).
-- Uwaga: `private.notify_inquiry_collaboration` zwraca boolean (DROP + CREATE przy ponownym uruchomieniu).

ALTER TABLE public.inquiry_team_members
  ADD COLUMN IF NOT EXISTS left_at timestamptz,
  ADD COLUMN IF NOT EXISTS left_note text;
ALTER TABLE public.inquiry_team_members DROP CONSTRAINT IF EXISTS inquiry_team_members_left_note_check;
ALTER TABLE public.inquiry_team_members
  ADD CONSTRAINT inquiry_team_members_left_note_check CHECK (left_note IS NULL OR length(left_note) <= 500);
COMMENT ON COLUMN public.inquiry_team_members.left_note IS 'Powód wypisania się ze współpracy (podany przez współpracownika).';

-- Powiadomienie o współpracy; `true` — zapisane (odbiorca aktywny, inny niż autor, z włączonymi powiadomieniami o zapytaniach).
DROP FUNCTION IF EXISTS private.notify_inquiry_collaboration(uuid, uuid, text, text, text, uuid);
CREATE FUNCTION private.notify_inquiry_collaboration(
  p_inquiry uuid, p_recipient uuid, p_kind text, p_title text, p_message text, p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_notice uuid; v_user uuid;
BEGIN
  SELECT coalesce(e.auth_user_id, e.id) INTO v_user
    FROM public.employees e
    LEFT JOIN public.employee_notification_settings s ON s.employee_id = e.id
   WHERE e.id = p_recipient AND e.is_active AND e.id IS DISTINCT FROM p_actor
     AND coalesce(s.inquiry_assignments_enabled, true);
  IF v_user IS NULL THEN RETURN false; END IF;
  BEGIN
    INSERT INTO public.notifications(title, message, type, category, action_url, related_entity_type, related_entity_id, metadata)
    VALUES (left(p_title, 200), left(p_message, 1000), 'info', 'tasks', '/crm/inquiries/' || p_inquiry::text, 'inquiry', p_inquiry::text,
            jsonb_build_object('kind', p_kind, 'inquiry_id', p_inquiry, 'actor_id', p_actor))
    RETURNING id INTO v_notice;
    INSERT INTO public.notification_recipients(notification_id, user_id, is_read) VALUES (v_notice, v_user, false)
    ON CONFLICT DO NOTHING;
    RETURN true;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Powiadomienie o współpracy nad zapytaniem nie zostało zapisane: %', SQLERRM;
    RETURN false;
  END;
END $$;
REVOKE ALL ON FUNCTION private.notify_inquiry_collaboration(uuid, uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_inquiry_team(p_inquiry_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t public.tasks; leader boolean; member boolean;
BEGIN
 SELECT * INTO t FROM public.tasks WHERE id=p_inquiry_id AND is_inquiry;
 IF NOT FOUND OR NOT public.can_view_inquiry(t.inquiry_owner_id,t.id) THEN
  RAISE EXCEPTION 'Brak dostępu do zapytania.' USING ERRCODE='42501';
 END IF;
 leader:=t.archived_at IS NULL AND public.can_manage_inquiry(t.inquiry_owner_id);
 member:=public.is_inquiry_team_member(t.id);
 RETURN jsonb_build_object('canManageTeam',leader,'isMember',member,
 'canLeave',member AND public.sales_employee_id() IS DISTINCT FROM t.inquiry_owner_id,
 'members',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'surname',e.surname,'active',e.is_active,
   'addedById',m.added_by,'addedByName',nullif(concat_ws(' ',a.name,a.surname),''),'since',m.updated_at) ORDER BY e.surname,e.name,e.id)
 FROM public.inquiry_team_members m JOIN public.employees e ON e.id=m.employee_id LEFT JOIN public.employees a ON a.id=m.added_by
 WHERE m.inquiry_id=t.id AND m.is_active AND m.employee_id IS DISTINCT FROM t.inquiry_owner_id),'[]'::jsonb),
 'candidates',CASE WHEN leader THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'surname',e.surname) ORDER BY e.surname,e.name,e.id)
 FROM public.employees e WHERE public.inquiry_team_candidate(e.id) AND e.id IS DISTINCT FROM t.inquiry_owner_id
 AND NOT EXISTS(SELECT 1 FROM public.inquiry_team_members m WHERE m.inquiry_id=t.id AND m.employee_id=e.id AND m.is_active)),'[]'::jsonb) ELSE '[]'::jsonb END);
END $function$;

CREATE OR REPLACE FUNCTION public.set_inquiry_team_member(p_inquiry_id uuid, p_employee_id uuid, p_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t public.tasks; person_name text; actor uuid := public.sales_employee_id(); actor_name text; changed_count integer;
BEGIN
 SELECT * INTO t FROM public.tasks WHERE id=p_inquiry_id AND is_inquiry FOR UPDATE;
 IF NOT FOUND OR t.archived_at IS NOT NULL OR NOT public.can_manage_inquiry(t.inquiry_owner_id) THEN
  RAISE EXCEPTION 'Tylko opiekun lub uprawniony kierownik może zarządzać zespołem.' USING ERRCODE='42501';
 END IF;
 IF p_active IS NULL OR p_employee_id IS NULL THEN RAISE EXCEPTION 'Wybierz pracownika.'; END IF;
 IF p_employee_id=t.inquiry_owner_id THEN RAISE EXCEPTION 'Opiekun już prowadzi ten zespół.'; END IF;
 SELECT concat_ws(' ',name,surname) INTO person_name FROM public.employees WHERE id=p_employee_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono pracownika.'; END IF;
 IF p_active THEN
  IF t.inquiry_owner_id IS NULL THEN RAISE EXCEPTION 'Najpierw przypisz opiekuna zapytania.'; END IF;
  IF NOT public.inquiry_team_candidate(p_employee_id) THEN RAISE EXCEPTION 'Pracownik musi mieć aktywne konto i dostęp do zapytań.'; END IF;
  INSERT INTO public.inquiry_team_members(inquiry_id,employee_id,added_by) VALUES(t.id,p_employee_id,actor)
  ON CONFLICT(inquiry_id,employee_id) DO UPDATE SET is_active=true,added_by=excluded.added_by,updated_at=now(),left_at=NULL,left_note=NULL
  WHERE NOT inquiry_team_members.is_active;
 ELSE
  UPDATE public.inquiry_team_members SET is_active=false,updated_at=now() WHERE inquiry_id=t.id AND employee_id=p_employee_id AND is_active;
 END IF;
 GET DIAGNOSTICS changed_count=ROW_COUNT;
 IF changed_count>0 THEN
  INSERT INTO public.inquiry_activity(inquiry_id,kind,body,actor_id,metadata)
  VALUES(t.id,'note',CASE WHEN p_active THEN 'Zaproszono do współpracy: ' ELSE 'Usunięto ze współpracy: ' END||person_name||'.',
  actor,jsonb_build_object('employee_id',p_employee_id,'active',p_active));
  UPDATE public.tasks SET updated_at=now() WHERE id=t.id;
  IF p_active THEN
   SELECT nullif(concat_ws(' ',name,surname),'') INTO actor_name FROM public.employees WHERE id=actor;
   PERFORM private.notify_inquiry_collaboration(t.id, p_employee_id, 'inquiry_collaboration_invite',
     'Zaproszenie do współpracy nad zapytaniem',
     format('%s zaprasza Cię do współpracy nad zapytaniem „%s”. Jeśli nie możesz pomóc, wypisz się w karcie zapytania (Prowadzenie sprzedaży) i napisz krótko dlaczego.',
            coalesce(actor_name, 'Opiekun zapytania'), t.title),
     actor);
  END IF;
 END IF;
 RETURN public.get_inquiry_team(t.id);
END $function$;

-- Współpracownik wypisuje się sam (z notatką); zapraszający — a gdy go nie ma albo jest nieaktywny, opiekun — dostaje powiadomienie.
-- `canView` — czy osoba nadal widzi zapytanie (bez współpracy może go już nie widzieć).
CREATE OR REPLACE FUNCTION public.leave_inquiry_team(p_inquiry_id uuid, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  t public.tasks;
  m public.inquiry_team_members;
  v_me uuid := public.sales_employee_id();
  v_note text := btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  v_name text;
  v_recipient uuid;
  v_recipient_name text;
  v_sent boolean := false;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Brak aktywnego konta pracownika.' USING ERRCODE = '42501'; END IF;
  IF length(v_note) < 3 THEN RAISE EXCEPTION 'Napisz krótko, dlaczego się wypisujesz.' USING ERRCODE = '22023'; END IF;
  IF length(v_note) > 500 THEN RAISE EXCEPTION 'Notatka może mieć najwyżej 500 znaków.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id = p_inquiry_id AND is_inquiry FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono zapytania.' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.inquiry_team_members SET is_active = false, left_at = now(), left_note = v_note, updated_at = now()
   WHERE inquiry_id = t.id AND employee_id = v_me AND is_active
  RETURNING * INTO m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie współpracujesz przy tym zapytaniu.' USING ERRCODE = 'P0002'; END IF;
  SELECT coalesce(nullif(concat_ws(' ', name, surname), ''), 'Współpracownik') INTO v_name FROM public.employees WHERE id = v_me;
  INSERT INTO public.inquiry_activity(inquiry_id, kind, body, actor_id, metadata)
  VALUES (t.id, 'note', format('%s wypisał(a) się ze współpracy. Powód: %s', v_name, v_note), v_me,
          jsonb_build_object('employee_id', v_me, 'active', false, 'left', true, 'note', v_note));
  UPDATE public.tasks SET updated_at = now() WHERE id = t.id;
  v_recipient := CASE
    WHEN m.added_by IS NOT NULL AND m.added_by <> v_me AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = m.added_by AND e.is_active)
      THEN m.added_by
    ELSE t.inquiry_owner_id END;
  IF v_recipient = v_me THEN v_recipient := NULL; END IF;
  IF v_recipient IS NOT NULL THEN
    SELECT nullif(concat_ws(' ', name, surname), '') INTO v_recipient_name FROM public.employees WHERE id = v_recipient;
    v_sent := private.notify_inquiry_collaboration(t.id, v_recipient, 'inquiry_collaboration_left',
      'Wypisanie ze współpracy nad zapytaniem',
      format('%s wypisał(a) się ze współpracy nad zapytaniem „%s”. Powód: %s', v_name, t.title, v_note), v_me);
  END IF;
  -- `notifiedName` — kto dostał powiadomienie z notatką (brak — nikt, np. wyłączone powiadomienia o zapytaniach).
  RETURN jsonb_build_object('ok', true, 'notifiedName', CASE WHEN v_sent THEN v_recipient_name END,
    'canView', public.can_view_inquiry(t.inquiry_owner_id));
END $$;

REVOKE ALL ON FUNCTION public.leave_inquiry_team(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_inquiry_team(uuid, text) TO authenticated, service_role;
