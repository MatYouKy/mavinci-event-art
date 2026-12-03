-- Social media: oznaczenia w postach, oznaczenia naszych kont i powiadomienia z wyłącznikiem w profilu (u338).
--
-- 1. Miejsca marki (`social_places`): strony na Facebooku z adresem (hotel, sala, plener), wybierane jako lokalizacja
--    posta na Instagramie i Facebooku. Dodaje i usuwa każdy, kto tworzy posty marki.
-- 2. Oznaczenia posta (`social_posts`): lokalizacja (ID strony i nazwa z chwili wyboru), współtwórcy Instagram (do 3),
--    oznaczone konta na zdjęciach posta (konto + numer zdjęcia; miejsce na zdjęciu ustala serwer) i w relacji.
-- 3. Współtwórcy w publikacji (`social_publications.collaborators`): stan zaproszeń odczytany z Instagrama.
-- 4. Oznaczenia naszych kont (`social_mentions`): posty i zdjęcia innych kont, na których nas oznaczono (zapis — serwer).
-- 5. Wyłącznik powiadomień w profilu: employees.preferences.notifications.socialPosts / socialComments / socialMentions
--    (brak klucza = włączone); odczyt i zapis RPC dla Maca i telefonu, CRM zapisuje preferencje jak dotąd.
-- 6. social_post_problems: zgoda klienta na zdjęcie nie blokuje już akceptacji ani publikacji (zostaje informacją).
-- 7. social_posts_guard: zmiana oznaczeń to zmiana treści (po akceptacji post wraca do szkicu, jak przy zmianie opisu).
-- 8. enqueue_crm_business_notification: rodzaje `social_*` pomijają odbiorców z wyłączonym powiadomieniem.
-- 9. Powiadomienia o oznaczeniach (`social_mention`) i odpowiedzi współtwórców (`social_collab`).

-- Nazwy kont Instagram: małe litery, cyfry, kropka i podkreślenie, do 30 znaków; bez powtórzeń.
CREATE OR REPLACE FUNCTION public.social_usernames_valid(p_usernames text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT NOT EXISTS (SELECT 1 FROM unnest(coalesce(p_usernames, '{}'::text[])) AS u WHERE u IS NULL OR u !~ '^[a-z0-9._]{1,30}$')
    AND (SELECT count(*) FROM unnest(coalesce(p_usernames, '{}'::text[])))
      = (SELECT count(DISTINCT u) FROM unnest(coalesce(p_usernames, '{}'::text[])) AS u);
$function$;

-- Oznaczenia na zdjęciach posta: [{"username": "konto", "photo": 1}], do 20, zdjęcie 1–20, bez powtórzeń konta na zdjęciu.
CREATE OR REPLACE FUNCTION public.social_user_tags_valid(p_tags jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_tags) IS DISTINCT FROM 'array' THEN false ELSE
    jsonb_array_length(p_tags) <= 20
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_tags) AS e
      WHERE jsonb_typeof(e) IS DISTINCT FROM 'object'
        OR coalesce(e ->> 'username', '') !~ '^[a-z0-9._]{1,30}$'
        OR jsonb_typeof(e -> 'photo') IS DISTINCT FROM 'number'
        OR CASE WHEN (e ->> 'photo') ~ '^[0-9]{1,2}$' THEN (e ->> 'photo')::int NOT BETWEEN 1 AND 20 ELSE true END)
    AND (SELECT count(*) FROM jsonb_array_elements(p_tags))
      = (SELECT count(DISTINCT (e ->> 'username', e ->> 'photo')) FROM jsonb_array_elements(p_tags) AS e)
  END;
$function$;

REVOKE ALL ON FUNCTION public.social_usernames_valid(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.social_user_tags_valid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.social_usernames_valid(text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.social_user_tags_valid(jsonb) TO authenticated, service_role;

-- 1. Miejsca marki.
CREATE TABLE IF NOT EXISTS public.social_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.my_companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  page_id text NOT NULL CHECK (page_id ~ '^[0-9]{5,25}$'),
  address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
  -- Strona ma adres (Instagram przyjmuje tylko takie); NULL — nie udało się sprawdzić przy dodaniu.
  has_location boolean,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_places_company_page_key UNIQUE (company_id, page_id)
);

CREATE OR REPLACE FUNCTION public.social_places_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.name := btrim(regexp_replace(NEW.name, '\s+', ' ', 'g'));
  NEW.address := btrim(regexp_replace(coalesce(NEW.address, ''), '\s+', ' ', 'g'));
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(public.current_crm_employee_id(), NEW.created_by);
    NEW.created_at := now();
  ELSIF NEW.company_id <> OLD.company_id THEN
    RAISE EXCEPTION 'Nie można przenieść miejsca do innej marki.' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS social_places_guard ON public.social_places;
CREATE TRIGGER social_places_guard BEFORE INSERT OR UPDATE ON public.social_places
  FOR EACH ROW EXECUTE FUNCTION public.social_places_guard();

ALTER TABLE public.social_places ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_places_select ON public.social_places;
DROP POLICY IF EXISTS social_places_insert ON public.social_places;
DROP POLICY IF EXISTS social_places_update ON public.social_places;
DROP POLICY IF EXISTS social_places_delete ON public.social_places;
CREATE POLICY social_places_select ON public.social_places FOR SELECT TO authenticated
  USING (public.social_media_can(company_id, 'view'));
CREATE POLICY social_places_insert ON public.social_places FOR INSERT TO authenticated
  WITH CHECK (public.social_media_can(company_id, 'create'));
CREATE POLICY social_places_update ON public.social_places FOR UPDATE TO authenticated
  USING (public.social_media_can(company_id, 'create')) WITH CHECK (public.social_media_can(company_id, 'create'));
CREATE POLICY social_places_delete ON public.social_places FOR DELETE TO authenticated
  USING (public.social_media_can(company_id, 'create'));
REVOKE ALL ON TABLE public.social_places FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.social_places TO authenticated;
GRANT ALL ON TABLE public.social_places TO service_role;

-- 2. Oznaczenia posta.
ALTER TABLE public.social_posts
  ADD COLUMN IF NOT EXISTS location_page_id text,
  ADD COLUMN IF NOT EXISTS location_name text,
  ADD COLUMN IF NOT EXISTS collaborators text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS user_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS story_tags text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.social_posts
  DROP CONSTRAINT IF EXISTS social_posts_location_check,
  DROP CONSTRAINT IF EXISTS social_posts_collaborators_check,
  DROP CONSTRAINT IF EXISTS social_posts_user_tags_check,
  DROP CONSTRAINT IF EXISTS social_posts_story_tags_check;
ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_location_check CHECK (
    (location_page_id IS NULL AND location_name IS NULL)
    OR (coalesce(location_page_id ~ '^[0-9]{5,25}$', false)
      AND coalesce(char_length(btrim(location_name)) BETWEEN 1 AND 120, false))),
  ADD CONSTRAINT social_posts_collaborators_check CHECK (cardinality(collaborators) <= 3 AND public.social_usernames_valid(collaborators)),
  ADD CONSTRAINT social_posts_user_tags_check CHECK (public.social_user_tags_valid(user_tags)),
  ADD CONSTRAINT social_posts_story_tags_check CHECK (cardinality(story_tags) <= 20 AND public.social_usernames_valid(story_tags));

COMMENT ON COLUMN public.social_posts.location_page_id IS 'Lokalizacja posta: ID strony na Facebooku z adresem (Instagram — location_id, Facebook — place).';
COMMENT ON COLUMN public.social_posts.collaborators IS 'Współtwórcy posta na Instagramie (do 3 kont) — post pojawia się też na ich profilu po przyjęciu zaproszenia.';
COMMENT ON COLUMN public.social_posts.user_tags IS 'Oznaczone konta Instagram na zdjęciach posta: [{"username", "photo"}] — photo to numer zdjęcia (1 — okładka).';
COMMENT ON COLUMN public.social_posts.story_tags IS 'Oznaczone konta Instagram w relacji (bez naklejki — API Instagrama nie publikuje naklejek).';

-- 3. Współtwórcy w publikacji.
ALTER TABLE public.social_publications
  ADD COLUMN IF NOT EXISTS collaborators jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS collaborators_synced_at timestamptz;
COMMENT ON COLUMN public.social_publications.collaborators IS 'Stan zaproszeń do współpracy z Instagrama: [{"username", "status": "pending" | "accepted" | "declined"}].';

-- 4. Oznaczenia naszych kont.
CREATE TABLE IF NOT EXISTS public.social_mentions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.my_companies(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('instagram', 'facebook')),
  -- `tag` — oznaczenie na zdjęciu albo w poście, `mention` — @wzmianka w opisie lub komentarzu.
  kind text NOT NULL DEFAULT 'tag' CHECK (kind IN ('tag', 'mention')),
  external_id text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
  author_name text,
  author_username text,
  message text,
  permalink text,
  media_url text,
  mentioned_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_mentions_external_key UNIQUE (company_id, platform, external_id)
);
CREATE INDEX IF NOT EXISTS social_mentions_company_time_idx ON public.social_mentions (company_id, mentioned_at DESC NULLS LAST);

ALTER TABLE public.social_mentions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_mentions_select ON public.social_mentions;
CREATE POLICY social_mentions_select ON public.social_mentions FOR SELECT TO authenticated
  USING (public.social_media_can(company_id, 'view'));
REVOKE ALL ON TABLE public.social_mentions FROM anon, authenticated;
GRANT SELECT ON TABLE public.social_mentions TO authenticated;
GRANT ALL ON TABLE public.social_mentions TO service_role;

-- 5. Wyłącznik powiadomień social media w profilu (brak klucza — włączone).
CREATE OR REPLACE FUNCTION public.social_notification_allowed(p_user uuid, p_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE coalesce(e.auth_user_id, e.id) = p_user
      AND e.preferences #>> ARRAY['notifications', CASE
        WHEN p_kind = 'social_post_comments' THEN 'socialComments'
        WHEN p_kind IN ('social_mention', 'social_collab') THEN 'socialMentions'
        ELSE 'socialPosts' END] = 'false');
$function$;

CREATE OR REPLACE FUNCTION public.my_social_notification_preferences()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'socialPosts', coalesce(e.preferences #>> '{notifications,socialPosts}', '') <> 'false',
    'socialComments', coalesce(e.preferences #>> '{notifications,socialComments}', '') <> 'false',
    'socialMentions', coalesce(e.preferences #>> '{notifications,socialMentions}', '') <> 'false')
  FROM public.employees e
  WHERE e.id = public.current_crm_employee_id();
$function$;

CREATE OR REPLACE FUNCTION public.set_my_social_notification_preferences(p_values jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_employee uuid := public.current_crm_employee_id();
  v_patch jsonb := '{}'::jsonb;
  v_key text;
BEGIN
  IF v_employee IS NULL THEN
    RAISE EXCEPTION 'Brak konta pracownika.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_values) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Nieprawidłowe ustawienia powiadomień.' USING ERRCODE = '22023';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['socialPosts', 'socialComments', 'socialMentions'] LOOP
    IF p_values ? v_key THEN
      IF jsonb_typeof(p_values -> v_key) IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION 'Nieprawidłowe ustawienia powiadomień.' USING ERRCODE = '22023';
      END IF;
      v_patch := v_patch || jsonb_build_object(v_key, p_values -> v_key);
    END IF;
  END LOOP;
  UPDATE public.employees
  SET preferences = jsonb_set(
    CASE WHEN jsonb_typeof(preferences) = 'object' THEN preferences ELSE '{}'::jsonb END,
    '{notifications}',
    CASE WHEN jsonb_typeof(preferences -> 'notifications') = 'object' THEN preferences -> 'notifications' ELSE '{}'::jsonb END || v_patch,
    true)
  WHERE id = v_employee;
  RETURN public.my_social_notification_preferences();
END;
$function$;

REVOKE ALL ON FUNCTION public.social_notification_allowed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_notification_allowed(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.my_social_notification_preferences() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_social_notification_preferences(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_social_notification_preferences() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_social_notification_preferences(jsonb) TO authenticated, service_role;

-- 6. Braki posta: zgoda klienta nie blokuje akceptacji ani publikacji.
CREATE OR REPLACE FUNCTION public.social_post_problems(p_post_id uuid, p_require_consent boolean DEFAULT true)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_post public.social_posts%ROWTYPE;
  v_problems text[] := '{}'::text[];
  v_channel text;
  v_formats text[];
  v_asset public.social_assets%ROWTYPE;
  v_label text;
  v_canvas jsonb;
BEGIN
  SELECT * INTO v_post FROM public.social_posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN ARRAY['Nie znaleziono posta.'];
  END IF;
  IF cardinality(v_post.channels) = 0 THEN
    v_problems := array_append(v_problems, 'Wybierz co najmniej jeden kanał publikacji.');
  END IF;
  FOREACH v_channel IN ARRAY v_post.channels LOOP
    v_formats := CASE v_channel
      WHEN 'instagram_feed' THEN ARRAY['4:5', '1:1']
      WHEN 'instagram_story' THEN ARRAY['9:16']
      ELSE ARRAY['1.91:1', '4:5', '1:1'] END;
    IF NOT EXISTS (SELECT 1 FROM public.social_post_variants v
                   WHERE v.post_id = p_post_id AND v.format = ANY(v_formats) AND v.asset_id IS NOT NULL) THEN
      v_problems := array_append(v_problems, CASE v_channel
        WHEN 'instagram_feed' THEN 'Instagram — post: dodaj grafikę 4:5 albo 1:1.'
        WHEN 'instagram_story' THEN 'Instagram — relacja: dodaj grafikę 9:16.'
        WHEN 'linkedin_page' THEN 'LinkedIn: dodaj grafikę 1,91:1, 4:5 albo 1:1.'
        ELSE 'Facebook: dodaj grafikę 1,91:1, 4:5 albo 1:1.' END::text);
    END IF;
  END LOOP;
  -- Kolaż: każde miejsce na zdjęcie w układzie wariantu ma zdjęcie (miejsce 0 — zdjęcie wariantu).
  FOR v_label IN
    SELECT v.format FROM public.social_post_variants v
    WHERE v.post_id = p_post_id AND v.asset_id IS NOT NULL AND v.layout IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v.layout -> 'elements') = 'array' THEN v.layout -> 'elements' ELSE '[]'::jsonb END) AS e
        WHERE e ->> 'type' = 'photo' AND (e ->> 'slot') ~ '^[1-3]$'
          AND NOT EXISTS (SELECT 1 FROM public.social_post_slots c
                          WHERE c.post_id = p_post_id AND c.format = v.format AND c.slot = (e ->> 'slot')::smallint))
    ORDER BY v.format
  LOOP
    v_problems := array_append(v_problems, format('Kolaż %s: dodaj zdjęcia do wszystkich miejsc układu.', v_label));
  END LOOP;
  -- Siatka profilu / panorama (układ z dużą grafiką `canvas`): dozwolone kanały i jeden format 4:5.
  SELECT v.layout -> 'canvas' INTO v_canvas FROM public.social_post_variants v
  WHERE v.post_id = p_post_id AND jsonb_typeof(v.layout -> 'canvas') = 'object' LIMIT 1;
  IF v_canvas IS NOT NULL THEN
    IF v_canvas ->> 'mode' = 'grid' AND EXISTS (SELECT 1 FROM unnest(v_post.channels) AS c WHERE c <> 'instagram_feed') THEN
      v_problems := array_append(v_problems, 'Siatka profilu: tylko kanał „Instagram — post” (kafelki trafiają na profil Instagram).');
    END IF;
    IF v_canvas ->> 'mode' = 'panorama' AND 'instagram_story' = ANY(v_post.channels) THEN
      v_problems := array_append(v_problems, 'Panorama: relacja Instagram nie pokazuje karuzeli — usuń ten kanał.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.social_post_variants v WHERE v.post_id = p_post_id AND v.format <> '4:5') THEN
      v_problems := array_append(v_problems, 'Siatka profilu i panorama mają tylko format 4:5.');
    END IF;
  END IF;
  IF NOT p_require_consent THEN
    RETURN v_problems;
  END IF;
  -- Zgoda klienta na zdjęcie nie blokuje akceptacji ani publikacji (decyzja 3.12.2026) — zostaje informacją w bibliotece.
  -- Przed akceptacją i publikacją sprawdzamy tylko, czy zdjęcie nie trafiło do archiwum.
  FOR v_asset IN
    SELECT a.* FROM public.social_assets a
    WHERE a.id IN (
      SELECT v.asset_id FROM public.social_post_variants v WHERE v.post_id = p_post_id AND v.asset_id IS NOT NULL
      UNION
      SELECT s.asset_id FROM public.social_post_slides s WHERE s.post_id = p_post_id
      UNION
      SELECT c.asset_id FROM public.social_post_slots c WHERE c.post_id = p_post_id
    )
    ORDER BY a.created_at
  LOOP
    v_label := coalesce(nullif(btrim(v_asset.title), ''), nullif(btrim(v_asset.original_name), ''), 'zdjęcie');
    IF v_asset.status = 'archived' THEN
      v_problems := array_append(v_problems, format('„%s”: zdjęcie jest w archiwum biblioteki.', v_label));
    END IF;
  END LOOP;
  RETURN v_problems;
END;
$function$;

-- 7. Zmiana oznaczeń (lokalizacja, konta, współtwórcy) to zmiana treści — jak opis: po akceptacji post wraca do szkicu.
CREATE OR REPLACE FUNCTION public.social_posts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_actor uuid := public.current_crm_employee_id();
  v_session boolean := auth.uid() IS NOT NULL;
  v_transition boolean := coalesce(current_setting('mavinci.social_transition', true), '') = 'on';
  v_content boolean;
  v_people constant text[] := ARRAY['author_id', 'submitted_by', 'reviewed_by', 'published_by', 'scheduled_by', 'updated_by', 'updated_at'];
BEGIN
  NEW.hashtags := public.social_normalize_hashtags(NEW.hashtags);
  NEW.channels := ARRAY(SELECT DISTINCT c FROM unnest(NEW.channels) AS c ORDER BY c);
  IF TG_OP = 'INSERT' THEN
    IF v_session THEN
      NEW.author_id := v_actor;
      NEW.status := 'draft';
      NEW.revision := 1;
      NEW.submitted_at := NULL; NEW.submitted_by := NULL;
      NEW.reviewed_at := NULL; NEW.reviewed_by := NULL; NEW.review_note := NULL; NEW.approved_revision := NULL;
      NEW.published_at := NULL; NEW.published_by := NULL; NEW.published_url := NULL; NEW.cancelled_at := NULL;
      NEW.scheduled_by := NULL; NEW.publish_started_at := NULL; NEW.publish_attempts := 0; NEW.publish_error := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.updated_by := coalesce(v_actor, NEW.updated_by);
    RETURN NEW;
  END IF;

  -- Usunięcie konta pracownika (klucze obce SET NULL) — zmieniają się tylko pola osób, na NULL.
  IF (to_jsonb(NEW) - v_people) = (to_jsonb(OLD) - v_people) AND NOT EXISTS (
    SELECT 1 FROM unnest(v_people) AS column_name
    WHERE to_jsonb(NEW) -> column_name IS DISTINCT FROM to_jsonb(OLD) -> column_name
      AND column_name <> 'updated_at' AND to_jsonb(NEW) -> column_name <> 'null'::jsonb) THEN
    NEW.updated_at := OLD.updated_at;
    RETURN NEW;
  END IF;
  IF NEW.company_id <> OLD.company_id OR NEW.author_id IS DISTINCT FROM OLD.author_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Nie można zmienić marki ani autora posta.' USING ERRCODE = '22023';
  END IF;
  IF NOT v_transition AND v_session AND (
    NEW.status IS DISTINCT FROM OLD.status OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
    OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
    OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR NEW.review_note IS DISTINCT FROM OLD.review_note
    OR NEW.approved_revision IS DISTINCT FROM OLD.approved_revision OR NEW.published_at IS DISTINCT FROM OLD.published_at
    OR NEW.published_by IS DISTINCT FROM OLD.published_by OR NEW.published_url IS DISTINCT FROM OLD.published_url
    OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at OR NEW.scheduled_by IS DISTINCT FROM OLD.scheduled_by
    OR NEW.publish_started_at IS DISTINCT FROM OLD.publish_started_at OR NEW.publish_attempts IS DISTINCT FROM OLD.publish_attempts
    OR NEW.publish_error IS DISTINCT FROM OLD.publish_error) THEN
    RAISE EXCEPTION 'Status posta zmieniają przyciski akcji: akceptacja, planowanie i publikacja.' USING ERRCODE = '42501';
  END IF;

  v_content := NEW.channels IS DISTINCT FROM OLD.channels OR NEW.caption IS DISTINCT FROM OLD.caption
    OR NEW.hashtags IS DISTINCT FROM OLD.hashtags OR NEW.template_id IS DISTINCT FROM OLD.template_id
    OR NEW.event_id IS DISTINCT FROM OLD.event_id OR NEW.portfolio_project_id IS DISTINCT FROM OLD.portfolio_project_id
    OR NEW.location_page_id IS DISTINCT FROM OLD.location_page_id OR NEW.location_name IS DISTINCT FROM OLD.location_name
    OR NEW.collaborators IS DISTINCT FROM OLD.collaborators OR NEW.user_tags IS DISTINCT FROM OLD.user_tags
    OR NEW.story_tags IS DISTINCT FROM OLD.story_tags
    OR NEW.revision IS DISTINCT FROM OLD.revision;

  IF v_transition THEN
    NEW.revision := OLD.revision;
  ELSIF v_content OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at OR NEW.title IS DISTINCT FROM OLD.title THEN
    IF OLD.status IN ('published', 'cancelled') THEN
      RAISE EXCEPTION 'Opublikowanego ani anulowanego posta nie można zmieniać — przywróć go do szkicu albo utwórz kopię.'
        USING ERRCODE = '22023';
    END IF;
    IF OLD.status = 'publishing' THEN
      RAISE EXCEPTION 'Post jest właśnie publikowany — poczekaj chwilę i odśwież widok.' USING ERRCODE = '55006';
    END IF;
    IF v_content AND EXISTS (SELECT 1 FROM public.social_publications pb WHERE pb.post_id = OLD.id AND pb.status = 'published') THEN
      RAISE EXCEPTION 'Część kanałów jest już opublikowana — treści nie można zmienić. Ponów publikację pozostałych kanałów, oznacz post jako opublikowany albo zrób kopię posta.'
        USING ERRCODE = '22023';
    END IF;
    -- Termin zaplanowanej publikacji zmienia osoba z uprawnieniem „Publikacja” (np. przeciągnięcie w kalendarzu).
    IF v_session AND OLD.status = 'scheduled' AND NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at AND NOT v_content THEN
      IF NOT public.social_media_can(OLD.company_id, 'publish') THEN
        RAISE EXCEPTION 'Termin zaplanowanej publikacji zmienia osoba z uprawnieniem „Publikacja”.' USING ERRCODE = '42501';
      END IF;
      IF NEW.scheduled_at IS NULL THEN
        RAISE EXCEPTION 'Zaplanowany post musi mieć termin — żeby go usunąć, najpierw wstrzymaj publikację.' USING ERRCODE = '22023';
      END IF;
      IF NEW.scheduled_at < now() - interval '1 minute' THEN
        RAISE EXCEPTION 'Termin publikacji musi być w przyszłości.' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF v_content THEN
      NEW.revision := OLD.revision + 1;
      IF OLD.status IN ('approved', 'scheduled', 'failed') THEN
        NEW.status := 'draft';
        NEW.approved_revision := NULL;
        NEW.scheduled_by := NULL;
        NEW.publish_error := NULL;
        INSERT INTO public.social_post_events (post_id, kind, actor_id, revision, note)
        VALUES (OLD.id, 'edited_after_approval', v_actor, NEW.revision, CASE OLD.status
          WHEN 'approved' THEN 'Zmiana treści po zatwierdzeniu — post wrócił do szkicu.'
          ELSE 'Zmiana treści zaplanowanego posta — post wrócił do szkicu, publikacja wstrzymana.' END);
      END IF;
    ELSE
      NEW.revision := OLD.revision;
    END IF;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := coalesce(v_actor, NEW.updated_by);
  RETURN NEW;
END;
$function$;

-- 8. Powiadomienia social media z wyłącznikiem w profilu (rodzaje `social_*`).
CREATE OR REPLACE FUNCTION public.enqueue_crm_business_notification(p_deduplication_key text, p_notification_kind text, p_title text, p_message text, p_type text, p_category text, p_action_url text, p_related_entity_type text, p_related_entity_id uuid, p_metadata jsonb, p_recipient_user_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  notification_id_value uuid;
  outbox_id_value uuid;
BEGIN
  IF NULLIF(trim(p_deduplication_key), '') IS NULL THEN
    RAISE EXCEPTION 'deduplication_key is required';
  END IF;

  -- Social media: pomijamy odbiorców, którzy wyłączyli ten rodzaj powiadomień w profilu
  -- (Ustawienia → Powiadomienia: posty, komentarze, oznaczenia i współpraca).
  IF p_notification_kind LIKE 'social\_%' THEN
    p_recipient_user_ids := ARRAY(
      SELECT DISTINCT r FROM unnest(p_recipient_user_ids) AS r
      WHERE r IS NOT NULL AND public.social_notification_allowed(r, p_notification_kind));
  END IF;

  IF COALESCE(cardinality(p_recipient_user_ids), 0) = 0 THEN
    RETURN NULL;
  END IF;

  IF public.crm_business_notification_window_is_open(now()) THEN
    INSERT INTO public.notifications(
      title, message, type, category, action_url,
      related_entity_type, related_entity_id, metadata, created_at
    ) VALUES (
      p_title, p_message, p_type, p_category, p_action_url,
      p_related_entity_type, p_related_entity_id,
      COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
        'notification_kind', p_notification_kind,
        'delivery_window', '08:00-15:00 Europe/Warsaw'
      ),
      now()
    )
    RETURNING id INTO notification_id_value;

    INSERT INTO public.notification_recipients(notification_id, user_id, is_read)
    SELECT notification_id_value, recipient_id, false
    FROM (
      SELECT DISTINCT unnest(p_recipient_user_ids) AS recipient_id
    ) recipients
    ON CONFLICT (notification_id, user_id) DO NOTHING;

    RETURN notification_id_value;
  END IF;

  INSERT INTO public.crm_business_notification_outbox(
    deduplication_key, notification_kind, title, message, type, category,
    action_url, related_entity_type, related_entity_id, metadata,
    recipient_user_ids, deliver_after
  ) VALUES (
    p_deduplication_key, p_notification_kind, p_title, p_message,
    p_type, p_category, p_action_url, p_related_entity_type,
    p_related_entity_id, COALESCE(p_metadata, '{}'::jsonb),
    ARRAY(SELECT DISTINCT unnest(p_recipient_user_ids)),
    public.next_crm_business_notification_delivery_at(now())
  )
  ON CONFLICT (deduplication_key) DO UPDATE SET
    recipient_user_ids = EXCLUDED.recipient_user_ids,
    metadata = EXCLUDED.metadata,
    deliver_after = LEAST(
      public.crm_business_notification_outbox.deliver_after,
      EXCLUDED.deliver_after
    ),
    updated_at = now()
  WHERE public.crm_business_notification_outbox.delivered_at IS NULL
  RETURNING id INTO outbox_id_value;

  IF outbox_id_value IS NULL THEN
    SELECT id INTO outbox_id_value
    FROM public.crm_business_notification_outbox
    WHERE deduplication_key = p_deduplication_key;
  END IF;

  RETURN outbox_id_value;
END;
$function$;

-- 9. Powiadomienia: oznaczenia naszych kont (wszyscy z dostępem do social media marki) i odpowiedź współtwórcy
--    (autor, planujący i publikujący posta). Wywołuje wyłącznie serwer CRM (service_role).
CREATE OR REPLACE FUNCTION public.social_mentions_notify(p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_row public.social_mentions%ROWTYPE;
  v_who text;
  v_count integer := 0;
BEGIN
  FOR v_row IN
    SELECT m.* FROM public.social_mentions m
    WHERE m.id = ANY(coalesce(p_ids, '{}'::uuid[])) AND m.notified_at IS NULL
    ORDER BY m.mentioned_at NULLS LAST, m.created_at
    FOR UPDATE
  LOOP
    v_who := coalesce(nullif(btrim(v_row.author_name), ''), '@' || nullif(btrim(v_row.author_username), ''), 'Ktoś');
    PERFORM public.enqueue_crm_business_notification(
      'social-mention:' || v_row.id::text,
      'social_mention',
      CASE v_row.platform WHEN 'instagram' THEN 'Oznaczenie na Instagramie' ELSE 'Oznaczenie na Facebooku' END,
      concat_ws(' · ', v_who || CASE v_row.kind WHEN 'mention' THEN ' wspomina o nas' ELSE ' oznacza nas' END,
        nullif(left(btrim(regexp_replace(coalesce(v_row.message, ''), '\s+', ' ', 'g')), 140), '')),
      'info', 'system', '/crm/marketing/social?tab=comments', NULL, NULL,
      jsonb_build_object('company_id', v_row.company_id, 'social_mention_id', v_row.id, 'permalink', v_row.permalink),
      public.social_viewer_user_ids(v_row.company_id, NULL));
    UPDATE public.social_mentions SET notified_at = now(), updated_at = now() WHERE id = v_row.id;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.social_collab_notify(p_publication_id uuid, p_username text, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_post public.social_posts%ROWTYPE;
  v_recipients uuid[];
  v_label text;
BEGIN
  IF p_status NOT IN ('accepted', 'declined') OR coalesce(p_username, '') !~ '^[a-z0-9._]{1,30}$' THEN
    RETURN;
  END IF;
  SELECT p.* INTO v_post FROM public.social_posts p
  JOIN public.social_publications pb ON pb.post_id = p.id
  WHERE pb.id = p_publication_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_recipients := ARRAY(
    SELECT DISTINCT coalesce(e.auth_user_id, e.id) FROM public.employees e
    WHERE e.id IN (v_post.author_id, v_post.scheduled_by, v_post.published_by) AND e.is_active);
  v_label := coalesce(nullif(btrim(v_post.title), ''), nullif(left(btrim(v_post.caption), 60), ''), 'Post');
  PERFORM public.enqueue_crm_business_notification(
    'social-collab:' || p_publication_id::text || ':' || p_username || ':' || p_status,
    'social_collab',
    CASE p_status WHEN 'accepted' THEN 'Współpraca przyjęta' ELSE 'Współpraca odrzucona' END,
    v_label || ' · @' || p_username || CASE p_status
      WHEN 'accepted' THEN ' przyjmuje zaproszenie — post widać też na tym profilu.'
      ELSE ' odrzuca zaproszenie do współpracy.' END,
    CASE p_status WHEN 'accepted' THEN 'success' ELSE 'warning' END, 'system',
    '/crm/marketing/social?post=' || v_post.id::text, NULL, NULL,
    jsonb_build_object('social_post_id', v_post.id, 'company_id', v_post.company_id), v_recipients);
END;
$function$;

REVOKE ALL ON FUNCTION public.social_mentions_notify(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_collab_notify(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_mentions_notify(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_collab_notify(uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
