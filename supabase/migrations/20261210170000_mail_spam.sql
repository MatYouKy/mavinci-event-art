-- Poczta: folder „Spam” w CRM (jak „Niechciane” w Thunderbirdzie), blokada nadawcy i automatyczne usuwanie po 60 dniach.
--
-- • `received_emails.spam_at` / `spam_reason` / `spam_by` — wiadomość w Spamie (CRM): `manual` — oznaczona przez pracownika,
--   `sender` / `domain` — przeniesiona automatycznie, bo nadawca (adres albo cała domena) jest zablokowany w tej skrzynce.
--   Wiadomość w Spamie jest oznaczana jako przeczytana (bez liczników i powiadomień); na serwerze pocztowym zostaje bez zmian.
-- • `email_spam_senders` — zablokowani nadawcy skrzynki (adres albo domena). Nowe wiadomości od nich trafiają od razu do Spamu
--   (wyzwalacz przy zapisie z synchronizacji poczty), bez powiadomień i bez kwalifikacji AI.
-- • `mark_email_spam` / `unmark_email_spam` / `remove_email_spam_sender` — oznaczenie (z przeniesieniem wcześniejszych
--   wiadomości nadawcy), „To nie spam” i odblokowanie (wiadomości nadawcy wracają do Odebranych). Uprawnienia jak przy koszu:
--   członek skrzynki z dostępem do wiadomości (`can_trash_mailbox`).
-- • `crm_mailbox_unread_counts` — liczniki nieprzeczytanych bez Spamu.
-- • `private.purge_spam_emails` (pg_cron, codziennie) — wiadomości w Spamie dłużej niż 60 dni są usuwane z CRM; ich
--   identyfikatory zostają w `private.email_purged_messages`, żeby synchronizacja poczty nie pobrała ich ponownie.

ALTER TABLE public.received_emails
  ADD COLUMN IF NOT EXISTS spam_at timestamptz,
  ADD COLUMN IF NOT EXISTS spam_reason text,
  ADD COLUMN IF NOT EXISTS spam_by uuid REFERENCES public.employees(id) ON DELETE SET NULL;
ALTER TABLE public.received_emails DROP CONSTRAINT IF EXISTS received_emails_spam_reason_check;
ALTER TABLE public.received_emails
  ADD CONSTRAINT received_emails_spam_reason_check CHECK (spam_reason IS NULL OR spam_reason IN ('manual', 'sender', 'domain'));
CREATE INDEX IF NOT EXISTS idx_received_emails_spam ON public.received_emails(email_account_id, spam_at) WHERE spam_at IS NOT NULL;
COMMENT ON COLUMN public.received_emails.spam_at IS 'Wiadomość w folderze Spam w CRM (od kiedy). Usuwana automatycznie po 60 dniach.';

CREATE TABLE IF NOT EXISTS public.email_spam_senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_account_id uuid NOT NULL REFERENCES public.employee_email_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('address', 'domain')),
  value text NOT NULL CHECK (value = lower(btrim(value)) AND length(value) BETWEEN 3 AND 320),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email_account_id, kind, value)
);
ALTER TABLE public.email_spam_senders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_spam_senders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.email_spam_senders TO authenticated;
GRANT ALL ON public.email_spam_senders TO service_role;
DROP POLICY IF EXISTS email_spam_senders_select ON public.email_spam_senders;
CREATE POLICY email_spam_senders_select ON public.email_spam_senders FOR SELECT TO authenticated
  USING (public.can_trash_mailbox(email_account_id));

CREATE TABLE IF NOT EXISTS private.email_purged_messages (
  email_account_id uuid NOT NULL,
  message_id text NOT NULL,
  purged_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email_account_id, message_id)
);
REVOKE ALL ON private.email_purged_messages FROM PUBLIC, anon, authenticated;

-- Adres nadawcy z „Imię Nazwisko <adres@domena>” albo samego adresu (małe litery); `null` — brak adresu.
CREATE OR REPLACE FUNCTION private.email_address_of(p_from text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT nullif(lower(btrim(coalesce(
    substring(p_from FROM '<\s*([^<>\s@]+@[^<>\s@]+)\s*>'),
    substring(p_from FROM '([A-Za-z0-9._%+''-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})'),
    ''))), '');
$$;
CREATE OR REPLACE FUNCTION private.email_domain_of(p_address text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT nullif(split_part(coalesce(p_address, ''), '@', 2), '');
$$;
-- Poczta ogólnodostępna — takiej domeny nie blokujemy w całości (zablokowałaby tysiące osób).
CREATE OR REPLACE FUNCTION private.email_free_domain(p_domain text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT lower(coalesce(p_domain, '')) = ANY (ARRAY[
    'gmail.com', 'googlemail.com', 'wp.pl', 'o2.pl', 'onet.pl', 'onet.eu', 'op.pl', 'poczta.onet.pl', 'interia.pl', 'interia.eu',
    'poczta.fm', 'vp.pl', 'gazeta.pl', 'tlen.pl', 'buziaczek.pl', 'go2.pl', 'spoko.pl', 'autograf.pl', 'outlook.com', 'outlook.pl',
    'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.pl', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me',
    'protonmail.com', 'gmx.com', 'gmx.net', 'gmx.de', 'mail.com', 'yandex.com', 'zoho.com']);
$$;

-- Nowa wiadomość z synchronizacji: usunięta wcześniej ze Spamu — pomijana; od zablokowanego nadawcy — od razu do Spamu.
CREATE OR REPLACE FUNCTION private.received_email_spam_route()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_address text; v_kind text;
BEGIN
  IF NEW.message_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM private.email_purged_messages p WHERE p.email_account_id = NEW.email_account_id AND p.message_id = NEW.message_id
  ) THEN
    RETURN NULL;
  END IF;
  IF NEW.spam_at IS NULL THEN
    v_address := private.email_address_of(NEW.from_address);
    IF v_address IS NOT NULL THEN
      SELECT s.kind INTO v_kind FROM public.email_spam_senders s
       WHERE s.email_account_id = NEW.email_account_id
         AND ((s.kind = 'address' AND s.value = v_address) OR (s.kind = 'domain' AND s.value = private.email_domain_of(v_address)))
       ORDER BY (s.kind = 'address') DESC LIMIT 1;
      IF FOUND THEN
        NEW.spam_at := now();
        NEW.spam_reason := CASE WHEN v_kind = 'domain' THEN 'domain' ELSE 'sender' END;
        NEW.is_read := true;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS aa_received_email_spam_route ON public.received_emails;
CREATE TRIGGER aa_received_email_spam_route BEFORE INSERT ON public.received_emails
  FOR EACH ROW EXECUTE FUNCTION private.received_email_spam_route();

-- Powiadomienie o nowej wiadomości i kwalifikacja AI — bez Spamu.
DROP TRIGGER IF EXISTS trigger_notify_new_received_email ON public.received_emails;
CREATE TRIGGER trigger_notify_new_received_email AFTER INSERT ON public.received_emails
  FOR EACH ROW WHEN (NEW.spam_at IS NULL) EXECUTE FUNCTION public.notify_new_received_email();
DROP TRIGGER IF EXISTS trigger_enqueue_received_email_for_ai ON public.received_emails;
CREATE TRIGGER trigger_enqueue_received_email_for_ai AFTER INSERT ON public.received_emails
  FOR EACH ROW WHEN (NEW.spam_at IS NULL) EXECUTE FUNCTION public.enqueue_received_email_for_ai();

-- Liczniki nieprzeczytanych (CRM, Mac, telefon) — bez Spamu (synchronizacja flag z serwera pocztowego może oznaczyć spam jako
-- nieprzeczytany, bo na serwerze wiadomość zostaje w Odebranych).
CREATE OR REPLACE FUNCTION public.crm_mailbox_unread_counts(p_account_ids uuid[])
 RETURNS TABLE(email_account_id uuid, unread_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$ SELECT m.email_account_id, count(*) FROM public.received_emails m
WHERE m.email_account_id = ANY(p_account_ids) AND m.is_read = false AND m.deleted_at IS NULL AND m.spam_at IS NULL GROUP BY m.email_account_id; $function$;

-- Spam zmieniają tylko funkcje poniżej (jak kosz — `guard_email_trash_sync`).
CREATE OR REPLACE FUNCTION public.guard_email_trash_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF current_user IN ('authenticated','anon') AND (
   NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.email_account_id IS DISTINCT FROM OLD.email_account_id
   OR NEW.message_id IS DISTINCT FROM OLD.message_id OR NEW.imap_mailbox IS DISTINCT FROM OLD.imap_mailbox
   OR NEW.imap_uid IS DISTINCT FROM OLD.imap_uid OR NEW.imap_uidvalidity IS DISTINCT FROM OLD.imap_uidvalidity
   OR NEW.trash_original_mailbox IS DISTINCT FROM OLD.trash_original_mailbox) THEN
   RAISE EXCEPTION 'Przenoszenie poczty wymaga synchronizacji z serwerem pocztowym.' USING ERRCODE='42501';
 END IF;
 IF current_user IN ('authenticated','anon') AND TG_TABLE_NAME = 'received_emails' AND (
   to_jsonb(NEW)->'spam_at' IS DISTINCT FROM to_jsonb(OLD)->'spam_at'
   OR to_jsonb(NEW)->'spam_reason' IS DISTINCT FROM to_jsonb(OLD)->'spam_reason'
   OR to_jsonb(NEW)->'spam_by' IS DISTINCT FROM to_jsonb(OLD)->'spam_by') THEN
   RAISE EXCEPTION 'Do Spamu przenosi „Oznacz jako spam”.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.mark_email_spam(p_email_id uuid, p_block text DEFAULT 'address')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  m public.received_emails;
  v_actor uuid := public.current_crm_employee_id();
  v_address text; v_domain text; v_own text; v_value text; v_moved integer := 0;
BEGIN
  IF p_block IS NULL OR p_block NOT IN ('none', 'address', 'domain') THEN
    RAISE EXCEPTION 'Nieprawidłowa blokada nadawcy.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO m FROM public.received_emails WHERE id = p_email_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_trash_mailbox(m.email_account_id) THEN
    RAISE EXCEPTION 'Brak uprawnień do porządkowania tej skrzynki.' USING ERRCODE = '42501';
  END IF;
  v_address := private.email_address_of(m.from_address);
  v_domain := private.email_domain_of(v_address);
  SELECT private.email_domain_of(lower(a.email_address)) INTO v_own FROM public.employee_email_accounts a WHERE a.id = m.email_account_id;
  IF p_block = 'domain' AND (v_domain IS NULL OR private.email_free_domain(v_domain) OR v_domain = v_own) THEN
    RAISE EXCEPTION 'Tej domeny nie można zablokować w całości (poczta ogólnodostępna albo domena firmy) — zablokuj sam adres.' USING ERRCODE = '22023';
  END IF;
  IF p_block = 'address' AND v_address IS NOT NULL AND v_domain = v_own THEN
    RAISE EXCEPTION 'To adres z domeny firmy — przenieś wiadomość do Spamu bez blokowania nadawcy.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.received_emails SET spam_at = coalesce(spam_at, now()), spam_reason = 'manual', spam_by = v_actor, is_read = true WHERE id = m.id;
  IF p_block <> 'none' AND v_address IS NOT NULL THEN
    v_value := CASE WHEN p_block = 'domain' THEN v_domain ELSE v_address END;
    INSERT INTO public.email_spam_senders(email_account_id, kind, value, created_by)
    VALUES (m.email_account_id, p_block, v_value, v_actor) ON CONFLICT (email_account_id, kind, value) DO NOTHING;
    UPDATE public.received_emails r
       SET spam_at = now(), spam_reason = CASE WHEN p_block = 'domain' THEN 'domain' ELSE 'sender' END, spam_by = v_actor, is_read = true
     WHERE r.email_account_id = m.email_account_id AND r.id <> m.id AND r.spam_at IS NULL AND r.deleted_at IS NULL
       AND CASE WHEN p_block = 'domain' THEN private.email_domain_of(private.email_address_of(r.from_address))
                ELSE private.email_address_of(r.from_address) END = v_value;
    GET DIAGNOSTICS v_moved = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object('sender', v_address,
    'blocked', CASE WHEN p_block <> 'none' AND v_address IS NOT NULL THEN v_value END,
    'kind', CASE WHEN p_block <> 'none' AND v_address IS NOT NULL THEN p_block END,
    'moved', v_moved);
END $$;

-- Odblokowanie nadawcy (adres albo domena) w skrzynce — jego wiadomości wracają ze Spamu do Odebranych, chyba że obejmuje je
-- jeszcze inna blokada (np. adres zablokowany osobno od domeny).
CREATE OR REPLACE FUNCTION private.email_spam_unblock(p_account uuid, p_kind text, p_value text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_restored integer := 0;
BEGIN
  DELETE FROM public.email_spam_senders WHERE email_account_id = p_account AND kind = p_kind AND value = p_value;
  UPDATE public.received_emails r SET spam_at = NULL, spam_reason = NULL, spam_by = NULL
   WHERE r.email_account_id = p_account AND r.spam_at IS NOT NULL
     AND CASE WHEN p_kind = 'domain' THEN private.email_domain_of(private.email_address_of(r.from_address))
              ELSE private.email_address_of(r.from_address) END = p_value
     AND NOT EXISTS (
       SELECT 1 FROM public.email_spam_senders s
        WHERE s.email_account_id = p_account
          AND ((s.kind = 'address' AND s.value = private.email_address_of(r.from_address))
            OR (s.kind = 'domain' AND s.value = private.email_domain_of(private.email_address_of(r.from_address)))));
  GET DIAGNOSTICS v_restored = ROW_COUNT;
  RETURN v_restored;
END $$;
REVOKE ALL ON FUNCTION private.email_spam_unblock(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.unmark_email_spam(p_email_id uuid, p_unblock boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE m public.received_emails; v_address text; v_domain text; v_restored integer := 0; v_unblocked jsonb := '[]'::jsonb; r record;
BEGIN
  SELECT * INTO m FROM public.received_emails WHERE id = p_email_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_trash_mailbox(m.email_account_id) THEN
    RAISE EXCEPTION 'Brak uprawnień do porządkowania tej skrzynki.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.received_emails SET spam_at = NULL, spam_reason = NULL, spam_by = NULL WHERE id = m.id;
  v_address := private.email_address_of(m.from_address);
  v_domain := private.email_domain_of(v_address);
  IF coalesce(p_unblock, true) AND v_address IS NOT NULL THEN
    FOR r IN SELECT s.kind, s.value FROM public.email_spam_senders s
              WHERE s.email_account_id = m.email_account_id
                AND ((s.kind = 'address' AND s.value = v_address) OR (s.kind = 'domain' AND s.value = v_domain))
              ORDER BY s.kind LOOP
      v_restored := v_restored + private.email_spam_unblock(m.email_account_id, r.kind, r.value);
      v_unblocked := v_unblocked || jsonb_build_array(r.value);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('sender', v_address, 'unblocked', v_unblocked, 'restored', v_restored);
END $$;

CREATE OR REPLACE FUNCTION public.remove_email_spam_sender(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE s public.email_spam_senders;
BEGIN
  SELECT * INTO s FROM public.email_spam_senders WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ta blokada została już usunięta.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.can_trash_mailbox(s.email_account_id) THEN
    RAISE EXCEPTION 'Brak uprawnień do porządkowania tej skrzynki.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('kind', s.kind, 'value', s.value,
    'restored', private.email_spam_unblock(s.email_account_id, s.kind, s.value));
END $$;

REVOKE ALL ON FUNCTION public.mark_email_spam(uuid, text), public.unmark_email_spam(uuid, boolean), public.remove_email_spam_sender(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_email_spam(uuid, text), public.unmark_email_spam(uuid, boolean), public.remove_email_spam_sender(uuid)
  TO authenticated, service_role;

-- Spam starszy niż p_days dni — usunięty z CRM (z załącznikami w tabeli `email_attachments`); identyfikator zostaje, żeby
-- synchronizacja poczty nie pobrała wiadomości ponownie (dla porządku po ~13 miesiącach także on znika).
CREATE OR REPLACE FUNCTION private.purge_spam_emails(p_days integer DEFAULT 60)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_cutoff timestamptz := now() - make_interval(days => greatest(coalesce(p_days, 60), 1)); v_count integer := 0;
BEGIN
  INSERT INTO private.email_purged_messages(email_account_id, message_id)
  SELECT r.email_account_id, r.message_id FROM public.received_emails r
   WHERE r.spam_at < v_cutoff AND r.message_id IS NOT NULL
  ON CONFLICT DO NOTHING;
  DELETE FROM public.email_attachments a USING public.received_emails r
   WHERE a.email_type = 'received' AND a.email_id = r.id AND r.spam_at < v_cutoff;
  DELETE FROM public.received_emails r WHERE r.spam_at < v_cutoff;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  DELETE FROM private.email_purged_messages WHERE purged_at < now() - interval '400 days';
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION private.purge_spam_emails(integer) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-spam-emails') THEN
    PERFORM cron.unschedule('purge-spam-emails');
  END IF;
  PERFORM cron.schedule('purge-spam-emails', '41 2 * * *', 'SELECT private.purge_spam_emails(60)');
END $$;
