-- Social media: powiadomienia o akceptacji postów od razu (u502, prośba właściciela 16.12.2026). Dotąd „Post do akceptacji”
-- (do akceptujących) i „Post zatwierdzony” / „Post do poprawy” (do autora) czekały — jak inne powiadomienia biznesowe — na okno
-- 08:00–15:00, więc prośba wysłana po 15:00 docierała dopiero następnego dnia rano. Teraz:
--   1. `social_post_review` i `social_post_reviewed` trafiają do odbiorców od razu (także push), o każdej porze; pozostałe
--      powiadomienia biznesowe — w oknie 08:00–15:00 jak dotąd. Wyłącznik w profilu („Posty: akceptacja i publikacja”) działa.
--   2. Gdy post przejdzie dalej, nieaktualne powiadomienia tego posta są oznaczane jako przeczytane: po zatwierdzeniu, odesłaniu
--      do poprawy, przywróceniu szkicu albo anulowaniu — „Post do akceptacji” u wszystkich akceptujących; po ponownym wysłaniu
--      do akceptacji — wcześniejsze „Post do akceptacji” i „Post zatwierdzony / do poprawy” autora.
--   3. Jednorazowo: czekające w kolejce powiadomienia o akceptacji — aktualne doręczone od razu, nieaktualne pominięte;
--      nieaktualne, już doręczone — oznaczone jako przeczytane.
-- Opis: docs/social-review-notifications.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Rodzaje powiadomień biznesowych doręczane od razu (bez okna 08:00–15:00).
CREATE OR REPLACE FUNCTION private.crm_notification_is_immediate(p_kind text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT coalesce(p_kind, '') = ANY (ARRAY['social_post_review', 'social_post_reviewed']);
$$;
REVOKE ALL ON FUNCTION private.crm_notification_is_immediate(text) FROM PUBLIC, anon, authenticated;

-- Kolejka powiadomień: rodzaje „od razu” z pominięciem okna (dokładna podmiana fragmentów — każdy występuje raz).
DO $migration$
DECLARE
  v_def text := pg_get_functiondef(
    'public.enqueue_crm_business_notification(text,text,text,text,text,text,text,text,uuid,jsonb,uuid[])'::regprocedure);
  v_old text;
  v_new text;
BEGIN
  IF position('private.crm_notification_is_immediate' IN v_def) > 0 THEN
    RAISE NOTICE 'enqueue_crm_business_notification: już po zmianie';
    RETURN;
  END IF;
  v_old := '  IF public.crm_business_notification_window_is_open(now()) THEN';
  v_new := '  IF public.crm_business_notification_window_is_open(now()) OR private.crm_notification_is_immediate(p_notification_kind) THEN';
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'enqueue_crm_business_notification: nieoczekiwana treść (warunek okna)';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  v_old := '''delivery_window'', ''08:00-15:00 Europe/Warsaw''';
  v_new := '''delivery_window'', CASE WHEN private.crm_notification_is_immediate(p_notification_kind) THEN ''immediate'' ELSE ''08:00-15:00 Europe/Warsaw'' END';
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'enqueue_crm_business_notification: nieoczekiwana treść (okno w metadanych)';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END
$migration$;

CREATE INDEX IF NOT EXISTS notifications_social_post_idx ON public.notifications ((metadata->>'social_post_id'))
  WHERE (metadata->>'social_post_id') IS NOT NULL;

-- Powiadomienia posta, które przestały być aktualne: przeczytane u wszystkich odbiorców; w kolejce — pominięte
-- (zostają w kolejce z adnotacją, nie są doręczane).
CREATE OR REPLACE FUNCTION private.social_post_settle_notifications(p_post_id uuid, p_kinds text[], p_before timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.notification_recipients r SET is_read = true, read_at = coalesce(r.read_at, now())
  FROM public.notifications n
  WHERE n.id = r.notification_id AND NOT r.is_read
    AND n.metadata->>'social_post_id' = p_post_id::text AND n.metadata->>'notification_kind' = ANY (p_kinds)
    AND (p_before IS NULL OR n.created_at < p_before);
  UPDATE public.crm_business_notification_outbox o
  SET delivered_at = now(), last_error = 'Pominięte: post zmienił status.', updated_at = now()
  WHERE o.delivered_at IS NULL AND o.notification_kind = ANY (p_kinds) AND o.metadata->>'social_post_id' = p_post_id::text
    AND (p_before IS NULL OR o.created_at < p_before);
END $$;
REVOKE ALL ON FUNCTION private.social_post_settle_notifications(uuid, text[], timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.social_post_review_notifications_settle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  BEGIN
    IF NEW.status = 'in_review' THEN
      -- Ponowne wysłanie do akceptacji: nowe „Post do akceptacji” powstaje po tej zmianie (w tej samej transakcji).
      PERFORM private.social_post_settle_notifications(NEW.id, ARRAY['social_post_review', 'social_post_reviewed']);
    ELSIF OLD.status = 'in_review' THEN
      PERFORM private.social_post_settle_notifications(NEW.id, ARRAY['social_post_review']);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Powiadomienia posta % nie zostały uporządkowane: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.social_post_review_notifications_settle() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS social_posts_review_notifications ON public.social_posts;
CREATE TRIGGER social_posts_review_notifications AFTER UPDATE OF status ON public.social_posts
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION private.social_post_review_notifications_settle();

-- Jednorazowo, kolejka: nieaktualne pominięte, aktualne (najnowsze dla posta) doręczone od razu.
DO $outbox$
DECLARE
  v_item record;
  v_id uuid;
BEGIN
  UPDATE public.crm_business_notification_outbox o
  SET delivered_at = now(), last_error = 'Pominięte: post zmienił status.', updated_at = now()
  FROM public.social_posts p
  WHERE o.delivered_at IS NULL AND private.crm_notification_is_immediate(o.notification_kind)
    AND p.id::text = o.metadata->>'social_post_id'
    AND (o.notification_kind = 'social_post_review' AND p.status <> 'in_review'
      OR o.notification_kind = 'social_post_reviewed' AND o.created_at < p.submitted_at
      OR EXISTS (SELECT 1 FROM public.crm_business_notification_outbox o2
                 WHERE o2.delivered_at IS NULL AND o2.notification_kind = o.notification_kind
                   AND o2.metadata->>'social_post_id' = o.metadata->>'social_post_id'
                   AND (o2.created_at, o2.id) > (o.created_at, o.id)));

  FOR v_item IN SELECT o.* FROM public.crm_business_notification_outbox o
    WHERE o.delivered_at IS NULL AND private.crm_notification_is_immediate(o.notification_kind)
    ORDER BY o.created_at FOR UPDATE
  LOOP
    INSERT INTO public.notifications(title, message, type, category, action_url, related_entity_type, related_entity_id,
      metadata, created_at)
    VALUES (v_item.title, v_item.message, v_item.type, v_item.category, v_item.action_url, v_item.related_entity_type,
      v_item.related_entity_id, coalesce(v_item.metadata, '{}'::jsonb) || jsonb_build_object(
        'notification_kind', v_item.notification_kind, 'delivery_window', 'immediate', 'queued_at', v_item.created_at), now())
    RETURNING id INTO v_id;
    INSERT INTO public.notification_recipients(notification_id, user_id, is_read)
    SELECT v_id, r.user_id, false FROM (SELECT DISTINCT unnest(v_item.recipient_user_ids) AS user_id) r
    WHERE r.user_id IS NOT NULL
    ON CONFLICT (notification_id, user_id) DO NOTHING;
    UPDATE public.crm_business_notification_outbox
    SET delivered_notification_id = v_id, delivered_at = now(), attempt_count = attempt_count + 1, last_error = NULL,
      updated_at = now()
    WHERE id = v_item.id;
  END LOOP;
END
$outbox$;

-- Jednorazowo, doręczone: „Post do akceptacji” postów, które już nie czekają na akceptację (gdy czeka — zostaje najnowsze),
-- i „zatwierdzony / do poprawy” sprzed ponownego wysłania posta do akceptacji.
DO $cleanup$
DECLARE v_post record;
BEGIN
  FOR v_post IN SELECT p.id, p.status, p.submitted_at FROM public.social_posts p
    WHERE p.id::text IN (SELECT n.metadata->>'social_post_id' FROM public.notifications n
                         WHERE n.metadata->>'notification_kind' IN ('social_post_review', 'social_post_reviewed'))
  LOOP
    IF v_post.status <> 'in_review' THEN
      PERFORM private.social_post_settle_notifications(v_post.id, ARRAY['social_post_review']);
    ELSE
      PERFORM private.social_post_settle_notifications(v_post.id, ARRAY['social_post_review'],
        (SELECT max(n.created_at) FROM public.notifications n WHERE n.metadata->>'social_post_id' = v_post.id::text
           AND n.metadata->>'notification_kind' = 'social_post_review'));
    END IF;
    IF v_post.submitted_at IS NOT NULL THEN
      UPDATE public.notification_recipients r SET is_read = true, read_at = coalesce(r.read_at, now())
      FROM public.notifications n
      WHERE n.id = r.notification_id AND NOT r.is_read
        AND n.metadata->>'social_post_id' = v_post.id::text AND n.metadata->>'notification_kind' = 'social_post_reviewed'
        AND coalesce(nullif(n.metadata->>'queued_at', '')::timestamptz, n.created_at) < v_post.submitted_at;
    END IF;
  END LOOP;
END
$cleanup$;

COMMIT;
