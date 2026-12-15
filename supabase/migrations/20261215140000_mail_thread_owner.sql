-- Wątek w skrzynce wspólnej ma swoją osobę (u500, decyzja właściciela 15.12.2026). Skrzynka wspólna (np. biuro@) zostaje
-- jedynym adresem dla klienta — całą korespondencję widać w CRM — ale odpowiedzi trafiają do osoby, która prowadzi rozmowę:
--   1. Nowa wiadomość w skrzynce wspólnej dostaje osobę wątku od razu przy zapisie (`private.received_email_thread_owner`):
--      opiekun zapytania, z którym wątek jest powiązany → osoba przypisana do ostatniej wiadomości wątku → osoba, która
--      ostatnia odpowiedziała z tej skrzynki (gdy nikt nie był przypisany). Wątek jak na liście Wiadomości
--      (`src/lib/CRM/messages/mailThreads.ts`): nagłówki `In-Reply-To` / `References` / ten sam `Message-ID`, a przy
--      „Re:” / „Odp:” / „Fwd:”… ten sam temat (do 90 dni) z tą samą osobą po drugiej stronie.
--   2. Odpowiedź z CRM w nieprzypisanym wątku przypisuje wiadomość, na którą odpowiedziano, do osoby odpowiadającej
--      (`private.sent_email_claims_thread`); wiadomości zapytania przypisuje dalej zapytanie (opiekun).
--   3. Powiadomienie o nowej wiadomości w przypisanym wątku dostaje tylko ta osoba — także gdy nie jest członkiem skrzynki
--      albo skrzynkę wyciszyła (wyciszenie dotyczy wiadomości nieprzypisanych); bez powiadomienia o własnej wiadomości.
--   4. Przypisanie wiadomości samemu sobie (także przez odpowiedź) nie powiadamia już tej osoby.
-- Błąd ustalania osoby nigdy nie blokuje zapisu poczty ani wysłanej wiadomości (ostrzeżenie w logu bazy).
-- Opis: docs/messages-threads.md („Osoba wątku w skrzynce wspólnej”).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Identyfikator wiadomości bez nawiasów i wielkości liter (`<a@b>` = `a@b`), pusto → NULL (jak `mailMessageId`).
CREATE OR REPLACE FUNCTION private.mail_message_id(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT nullif(lower(btrim(coalesce((regexp_match(coalesce(p_value, ''), '<([^>]+)>'))[1], btrim(coalesce(p_value, ''))))), '');
$$;

-- Temat wątku bez „Re:”, „Odp:”, „Fwd:”, „PD:”… (także powtórzonych), z pojedynczymi spacjami, małymi literami
-- (jak `mailThreadSubject`).
CREATE OR REPLACE FUNCTION private.mail_thread_subject(p_subject text)
RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
DECLARE
  v text := regexp_replace(coalesce(p_subject, ''), '^\s+|\s+$', '', 'g');
  previous text;
BEGIN
  LOOP
    previous := v;
    v := regexp_replace(regexp_replace(v, '^\s*(re|odp|fwd?|pd|aw|wg|sv|tr|rv)\s*(\[\d+\])?\s*:\s*', '', 'i'), '^\s+|\s+$', '', 'g');
    EXIT WHEN v = previous;
  END LOOP;
  RETURN lower(regexp_replace(v, '\s+', ' ', 'g'));
END $$;

-- Temat odpowiedzi albo przekazania (jak `mailSubjectIsReply`).
CREATE OR REPLACE FUNCTION private.mail_subject_is_reply(p_subject text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT coalesce(p_subject, '') ~* '^\s*(re|odp|fwd?|pd|aw|wg|sv|tr|rv)\s*(\[\d+\])?\s*:\s*';
$$;

-- Adresy e-mail z pola nadawcy / adresatów, małymi literami, bez powtórzeń (jak `mailAddresses`).
CREATE OR REPLACE FUNCTION private.mail_addresses(p_value text)
RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT coalesce(array_agg(DISTINCT lower(m[1])), '{}'::text[])
  FROM regexp_matches(coalesce(p_value, ''), '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})', 'g') AS m;
$$;

-- Pracownik, który może prowadzić wątek: aktywny, z dostępem do Wiadomości (jak polityki RLS `received_emails`).
-- `p_person` — identyfikator pracownika albo jego konta logowania (`sent_emails.employee_id` bywa jednym albo drugim).
CREATE OR REPLACE FUNCTION private.mail_thread_person(p_person uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT e.id FROM public.employees e
  WHERE p_person IS NOT NULL AND (e.id = p_person OR e.auth_user_id = p_person) AND e.is_active
    AND e.permissions && ARRAY['messages_view', 'messages_manage']::text[]
  ORDER BY (e.id = p_person) DESC
  LIMIT 1;
$$;

-- Osoba wątku dla nowej wiadomości w skrzynce `p_account` (NULL — nikt; wtedy powiadomienie dostaje cała skrzynka).
CREATE OR REPLACE FUNCTION private.mail_thread_owner(
  p_account uuid, p_subject text, p_from text, p_to text, p_refs text[], p_message_id text, p_at timestamptz
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_subject text := private.mail_thread_subject(p_subject);
  v_reply boolean := private.mail_subject_is_reply(p_subject);
  v_at timestamptz := coalesce(p_at, now());
  v_own text[];
  v_people text[];
  v_candidates text[];
  v_ids text[];
  v_previous jsonb;
  v_owner uuid;
  v_received_found boolean := false;
  v_received_at timestamptz;
  v_received_person uuid;
  v_sent_at timestamptz;
  v_sent_person uuid;
BEGIN
  IF p_account IS NULL THEN RETURN NULL; END IF;

  -- Identyfikatory: `In-Reply-To` / `References` i własny `Message-ID` (wysłana z CRM i jej odebrana kopia).
  SELECT coalesce(array_agg(DISTINCT x.id) FILTER (WHERE x.id IS NOT NULL), '{}'::text[]) INTO v_ids
  FROM unnest(coalesce(p_refs, '{}'::text[]) || ARRAY[p_message_id]) AS r(value)
  CROSS JOIN LATERAL (SELECT private.mail_message_id(r.value) AS id) x;

  -- Druga strona rozmowy: adresy spoza własnych skrzynek; wiadomość wewnętrzna — dowolny wspólny adres.
  SELECT coalesce(array_agg(DISTINCT lower(btrim(a.email_address))) FILTER (WHERE btrim(coalesce(a.email_address, '')) <> ''), '{}'::text[])
    INTO v_own FROM public.employee_email_accounts a;
  SELECT coalesce(array_agg(DISTINCT p.value), '{}'::text[]) INTO v_people
  FROM unnest(private.mail_addresses(p_from) || private.mail_addresses(p_to)) AS p(value);
  SELECT coalesce(array_agg(p.value), '{}'::text[]) INTO v_candidates FROM unnest(v_people) AS p(value) WHERE NOT (p.value = ANY (v_own));
  IF cardinality(v_candidates) = 0 THEN v_candidates := v_people; END IF;
  IF cardinality(v_ids) = 0 AND NOT (v_reply AND v_subject <> '' AND cardinality(v_candidates) > 0) THEN RETURN NULL; END IF;

  -- Wcześniejsze wiadomości wątku w tej skrzynce (odebrane i wysłane), od najnowszej.
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'at', w.at, 'person', w.person) ORDER BY w.at DESC, w.id), '[]'::jsonb)
    INTO v_previous
  FROM (
    SELECT 'received'::text AS kind, e.id, coalesce(e.received_date, e.created_at) AS at, e.assigned_to AS person
    FROM public.received_emails e
    WHERE e.email_account_id = p_account AND e.deleted_at IS NULL AND e.spam_at IS NULL
      AND coalesce(e.received_date, e.created_at) <= v_at
      AND coalesce(e.received_date, e.created_at) >= v_at - interval '365 days'
      AND (
        (cardinality(v_ids) > 0 AND private.mail_message_id(e.message_id) = ANY (v_ids))
        OR (v_reply AND v_subject <> '' AND cardinality(v_candidates) > 0
            AND coalesce(e.received_date, e.created_at) >= v_at - interval '90 days'
            AND private.mail_thread_subject(e.subject) = v_subject
            AND (private.mail_addresses(e.from_address) || private.mail_addresses(e.to_address)) && v_candidates)
      )
    UNION ALL
    SELECT 'sent'::text, s.id, coalesce(s.sent_at, s.created_at), s.employee_id
    FROM public.sent_emails s
    WHERE s.email_account_id = p_account AND s.deleted_at IS NULL
      AND coalesce(s.sent_at, s.created_at) <= v_at
      AND coalesce(s.sent_at, s.created_at) >= v_at - interval '365 days'
      AND (
        (cardinality(v_ids) > 0 AND private.mail_message_id(s.message_id) = ANY (v_ids))
        OR (v_reply AND v_subject <> '' AND cardinality(v_candidates) > 0
            AND coalesce(s.sent_at, s.created_at) >= v_at - interval '90 days'
            AND private.mail_thread_subject(s.subject) = v_subject
            AND private.mail_addresses(s.to_address) && v_candidates)
      )
  ) w;
  IF jsonb_array_length(v_previous) = 0 THEN RETURN NULL; END IF;

  -- 1. Wątek zapytania: opiekun zapytania (najnowsza wiadomość z powiązaniem, najnowsze zapytanie).
  SELECT private.mail_thread_person(nullif(i.item->>'ownerId', '')::uuid) INTO v_owner
  FROM public.crm_message_sales_context((
         SELECT jsonb_agg(jsonb_build_object('type', q.kind, 'id', q.id))
         FROM (SELECT x.kind, x.id FROM jsonb_to_recordset(v_previous) AS x(kind text, id uuid, at timestamptz) ORDER BY x.at DESC LIMIT 100) q
       )) c
  JOIN jsonb_to_recordset(v_previous) AS p(kind text, id uuid, at timestamptz) ON p.kind = c.message_type AND p.id = c.message_id
  CROSS JOIN LATERAL jsonb_array_elements(c.inquiries) WITH ORDINALITY AS i(item, position)
  WHERE private.mail_thread_person(nullif(i.item->>'ownerId', '')::uuid) IS NOT NULL
  ORDER BY p.at DESC, i.position DESC
  LIMIT 1;
  IF v_owner IS NOT NULL THEN RETURN v_owner; END IF;

  -- 2. Osoba przypisana do ostatniej odebranej wiadomości wątku.
  SELECT true, p.at, p.person INTO v_received_found, v_received_at, v_received_person
  FROM jsonb_to_recordset(v_previous) AS p(kind text, id uuid, at timestamptz, person uuid)
  WHERE p.kind = 'received' ORDER BY p.at DESC, p.id LIMIT 1;
  IF v_received_found THEN
    v_owner := private.mail_thread_person(v_received_person);
    IF v_owner IS NOT NULL THEN RETURN v_owner; END IF;
  END IF;

  -- 3. Nikt nie był przypisany: osoba, która ostatnia odpowiedziała z tej skrzynki (po ostatniej odebranej wiadomości).
  SELECT p.at, private.mail_thread_person(p.person) INTO v_sent_at, v_sent_person
  FROM jsonb_to_recordset(v_previous) AS p(kind text, id uuid, at timestamptz, person uuid)
  WHERE p.kind = 'sent' AND private.mail_thread_person(p.person) IS NOT NULL
  ORDER BY p.at DESC, p.id LIMIT 1;
  IF v_sent_person IS NOT NULL AND (NOT coalesce(v_received_found, false) OR v_sent_at >= v_received_at) THEN
    RETURN v_sent_person;
  END IF;
  RETURN NULL;
END $$;

-- Przy zapisie wiadomości w skrzynce wspólnej: osoba wątku (po wykryciu spamu — wyzwalacz `aa_…` działa wcześniej).
CREATE OR REPLACE FUNCTION private.received_email_thread_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_refs text[] := '{}'::text[];
  v_owner uuid;
BEGIN
  IF NEW.assigned_to IS NOT NULL OR NEW.spam_at IS NOT NULL OR NEW.deleted_at IS NOT NULL OR NEW.email_account_id IS NULL THEN
    RETURN NEW;
  END IF;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.employee_email_accounts a
                   WHERE a.id = NEW.email_account_id AND a.is_active AND a.account_type = 'shared') THEN
      RETURN NEW;
    END IF;
    IF jsonb_typeof(NEW.raw_headers) = 'object' THEN
      SELECT coalesce(array_agg(DISTINCT ref.value), '{}'::text[]) INTO v_refs
      FROM jsonb_each_text(NEW.raw_headers) h
      CROSS JOIN LATERAL unnest(public.crm_email_reference_ids(h.value)) AS ref(value)
      WHERE lower(h.key) IN ('in-reply-to', 'references');
    END IF;
    v_owner := private.mail_thread_owner(NEW.email_account_id, NEW.subject, NEW.from_address, NEW.to_address, v_refs,
                                         NEW.message_id, coalesce(NEW.received_date, now()));
    IF v_owner IS NOT NULL THEN
      NEW.assigned_to := v_owner;
      NEW.assigned_at := now();
      NEW.assigned_by := NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Osoba wątku dla wiadomości % nie została ustalona: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ab_received_email_thread_owner ON public.received_emails;
CREATE TRIGGER ab_received_email_thread_owner BEFORE INSERT ON public.received_emails
  FOR EACH ROW EXECUTE FUNCTION private.received_email_thread_owner();

-- Odpowiedź z CRM ze skrzynki wspólnej na nieprzypisaną wiadomość: wiadomość (i dalej wątek) przypisana do odpowiadającego.
CREATE OR REPLACE FUNCTION private.sent_email_claims_thread()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_ref text := private.mail_message_id(NEW.in_reply_to);
  v_person uuid;
  v_target uuid;
  v_links jsonb;
BEGIN
  IF v_ref IS NULL OR NEW.email_account_id IS NULL OR NEW.employee_id IS NULL THEN RETURN NEW; END IF;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.employee_email_accounts a
                   WHERE a.id = NEW.email_account_id AND a.is_active AND a.account_type = 'shared') THEN
      RETURN NEW;
    END IF;
    v_person := private.mail_thread_person(NEW.employee_id);
    IF v_person IS NULL THEN RETURN NEW; END IF;
    SELECT r.id INTO v_target FROM public.received_emails r
    WHERE r.email_account_id = NEW.email_account_id AND r.deleted_at IS NULL AND r.spam_at IS NULL
      AND r.assigned_to IS NULL AND private.mail_message_id(r.message_id) = v_ref
    ORDER BY r.received_date DESC NULLS LAST
    LIMIT 1;
    IF v_target IS NULL THEN RETURN NEW; END IF;
    -- Wiadomość zapytania przypisuje zapytanie (przekazanie zapytania), nie odpowiedź.
    SELECT c.inquiries INTO v_links
    FROM public.crm_message_sales_context(jsonb_build_array(jsonb_build_object('type', 'received', 'id', v_target))) c;
    IF coalesce(jsonb_array_length(v_links), 0) > 0 THEN RETURN NEW; END IF;
    UPDATE public.received_emails SET assigned_to = v_person, assigned_at = now(), assigned_by = v_person
    WHERE id = v_target AND assigned_to IS NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Odpowiedź % nie przypisała wątku: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sent_email_claims_thread ON public.sent_emails;
CREATE TRIGGER sent_email_claims_thread AFTER INSERT ON public.sent_emails
  FOR EACH ROW EXECUTE FUNCTION private.sent_email_claims_thread();

REVOKE ALL ON FUNCTION private.mail_message_id(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mail_thread_subject(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mail_subject_is_reply(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mail_addresses(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mail_thread_person(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mail_thread_owner(uuid, text, text, text, text[], text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.received_email_thread_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sent_email_claims_thread() FROM PUBLIC, anon, authenticated;

-- Powiadomienie o nowej wiadomości: jak dotąd (właściciel skrzynki osobistej, członkowie skrzynki wspólnej / systemowej —
-- wiadomość nieprzypisana albo przypisana do nich, bez skrzynek ukrytych i wyciszonych) oraz osoba wątku w skrzynce
-- wspólnej — także spoza członków skrzynki i mimo wyciszenia. Nikt nie dostaje powiadomienia o własnej wiadomości:
-- odebranej kopii tego, co sam wysłał z CRM, ani wiadomości ze swojego adresu (karta pracownika, skrzynka osobista).
CREATE OR REPLACE FUNCTION public.notify_new_received_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
DECLARE notification_id uuid; account public.employee_email_accounts%ROWTYPE; v_from text := public.extract_email_address(NEW.from_address);
BEGIN
  SELECT * INTO account FROM public.employee_email_accounts WHERE id=NEW.email_account_id AND is_active;
  IF NOT FOUND THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(title,message,type,category,action_url,related_entity_type,related_entity_id,metadata)
  VALUES('Nowa wiadomość e-mail',format('Od: %s - %s',left(coalesce(NEW.from_address,''),50),coalesce(left(NEW.subject,100),'(bez tematu)')),
    'info','email_received',format('/crm/messages/%s?type=received',NEW.id),'received_email',NEW.id,
    jsonb_build_object('email_account_id',NEW.email_account_id,'email_account_name',account.account_name,'from_address',NEW.from_address,'subject',NEW.subject))
  RETURNING id INTO notification_id;

  INSERT INTO public.notification_recipients(notification_id,user_id)
  SELECT DISTINCT notification_id,u.id FROM public.employees e
  JOIN auth.users u ON u.id=coalesce(e.auth_user_id,e.id)
  WHERE e.is_active
    AND (e.preferences->'notifications'->>'email_received') IS DISTINCT FROM 'false'
    AND (account.account_type<>'system' OR (e.preferences->'notifications'->>'system_messages') IS DISTINCT FROM 'false')
    AND v_from IS DISTINCT FROM lower(btrim(coalesce(e.email,'')))
    AND NOT EXISTS (
      SELECT 1 FROM public.employee_email_accounts pa
      WHERE pa.employee_id=e.id AND pa.account_type='personal' AND lower(btrim(coalesce(pa.email_address,'')))=v_from)
    AND NOT EXISTS (
      SELECT 1 FROM public.sent_emails s
      WHERE s.email_account_id=NEW.email_account_id AND s.employee_id IN (e.id, e.auth_user_id)
        AND private.mail_message_id(s.message_id)=private.mail_message_id(NEW.message_id))
    AND (
      ((account.employee_id=e.id OR EXISTS (
          SELECT 1 FROM public.employee_email_account_assignments a
          WHERE a.email_account_id=account.id AND a.employee_id=e.id AND a.can_receive=true))
        AND (account.account_type='personal' OR NEW.assigned_to IS NULL OR NEW.assigned_to=e.id)
        -- Skrzynka ukryta albo wyciszona w Ustawieniach → Powiadomienia.
        AND NOT (coalesce(e.preferences->'messages'->'hiddenMailboxIds', '[]'::jsonb) ? account.id::text)
        AND NOT (coalesce(e.preferences->'messages'->'mutedMailboxIds', '[]'::jsonb) ? account.id::text))
      OR
      -- Osoba wątku w skrzynce wspólnej (u500).
      (account.account_type='shared' AND NEW.assigned_to=e.id
        AND e.permissions && ARRAY['messages_view','messages_manage']::text[])
    )
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $function$;

-- Powiadomienie o przypisaniu wiadomości: bez powiadamiania osoby, która przypisała samą siebie (także odpowiedzią w
-- nieprzypisanym wątku); odbiorca — konto logowania pracownika (jak przy nowej wiadomości), e-mail — prosto do wiadomości.
CREATE OR REPLACE FUNCTION public.notify_message_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
DECLARE
  assigned_emp record;
  v_user uuid;
  v_by uuid;
  message_subject text;
  message_from text;
  new_notification_id uuid;
BEGIN
  IF NEW.assigned_to IS NULL OR NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NEW; END IF;
  SELECT e.id, e.auth_user_id INTO assigned_emp FROM public.employees e WHERE e.id = NEW.assigned_to AND e.is_active;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_by := nullif(to_jsonb(NEW)->>'assigned_by', '')::uuid;
  IF v_by = NEW.assigned_to OR auth.uid() = assigned_emp.id OR auth.uid() = assigned_emp.auth_user_id THEN RETURN NEW; END IF;
  SELECT u.id INTO v_user FROM auth.users u WHERE u.id = coalesce(assigned_emp.auth_user_id, assigned_emp.id);
  IF v_user IS NULL THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'contact_messages' THEN
    message_subject := coalesce(to_jsonb(NEW)->>'subject', 'Wiadomość z formularza');
    message_from := format('%s (%s)', to_jsonb(NEW)->>'name', to_jsonb(NEW)->>'email');
  ELSE
    message_subject := coalesce(to_jsonb(NEW)->>'subject', 'Brak tematu');
    message_from := to_jsonb(NEW)->>'from_address';
  END IF;

  INSERT INTO public.notifications (title, message, type, category, action_url, related_entity_type, related_entity_id, created_at)
  VALUES ('Przypisano wiadomość', format('Przypisano Ci wiadomość: "%s" od %s', message_subject, message_from), 'info', 'system',
          CASE WHEN TG_TABLE_NAME = 'received_emails' THEN format('/crm/messages/%s?type=received', NEW.id) ELSE '/crm/messages' END,
          TG_TABLE_NAME, NEW.id::text, now())
  RETURNING id INTO new_notification_id;

  INSERT INTO public.notification_recipients (notification_id, user_id, is_read, created_at)
  VALUES (new_notification_id, v_user, false, now())
  ON CONFLICT (notification_id, user_id) DO NOTHING;
  RETURN NEW;
END $function$;

COMMIT;
