-- Social media: relacje (u505, prośba właściciela 17.12.2026 — „relacja pokazuje, co aktualnie robimy, i poprawia dowód
-- społeczny”). Zmiany:
--   1. Kanał „Facebook — relacja” (`facebook_story`, Facebook Stories API strony: zdjęcie bez publikacji → `photo_stories`).
--   2. Relacja z kilku klatek: kolejne zdjęcia (`social_post_slides`) także w formacie 9:16 — każda klatka to osobna relacja.
--   3. Styl grafiki „Samo zdjęcie” (`photo`) — zdjęcie bez logo i napisów (relacja „na żywo”).
--   4. Akceptacja (decyzja właściciela): osoba z uprawnieniem „Publikacja” publikuje relację od razu, bez akceptacji
--      (`social_post_transition` — akcja `publish_story`); relacja zatwierdzona przez akceptującego wychodzi od razu sama
--      (albo w zaplanowanym terminie, jeśli autor go ustawił) — bez osobnego planowania.
-- Relacja = post wyłącznie z kanałami relacji (`private.social_post_is_story`). Opis: docs/social-stories.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.social_posts DROP CONSTRAINT social_posts_channels_check;
ALTER TABLE public.social_posts ADD CONSTRAINT social_posts_channels_check
  CHECK (channels <@ ARRAY['instagram_feed', 'instagram_story', 'facebook_feed', 'facebook_story', 'linkedin_page']::text[]);
ALTER TABLE public.social_publications DROP CONSTRAINT social_publications_channel_check;
ALTER TABLE public.social_publications ADD CONSTRAINT social_publications_channel_check
  CHECK (channel = ANY (ARRAY['instagram_feed', 'instagram_story', 'facebook_feed', 'facebook_story', 'linkedin_page']::text[]));
ALTER TABLE public.social_post_metrics_daily DROP CONSTRAINT social_post_metrics_daily_channel_check;
ALTER TABLE public.social_post_metrics_daily ADD CONSTRAINT social_post_metrics_daily_channel_check
  CHECK (channel = ANY (ARRAY['instagram_feed', 'instagram_story', 'facebook_feed', 'facebook_story', 'linkedin_page']::text[]));
-- Klatki relacji publikowane osobno: `tile` 1…10 (okładka i 9 kolejnych zdjęć).
ALTER TABLE public.social_publications DROP CONSTRAINT social_publications_tile_check;
ALTER TABLE public.social_publications ADD CONSTRAINT social_publications_tile_check CHECK (tile >= 0 AND tile <= 10);
ALTER TABLE public.social_post_slides DROP CONSTRAINT social_post_slides_format_check;
ALTER TABLE public.social_post_slides ADD CONSTRAINT social_post_slides_format_check
  CHECK (format = ANY (ARRAY['4:5', '1:1', '9:16', '1.91:1']::text[]));
ALTER TABLE public.social_post_variants DROP CONSTRAINT social_post_variants_style_check;
ALTER TABLE public.social_post_variants ADD CONSTRAINT social_post_variants_style_check
  CHECK (style = ANY (ARRAY['classic', 'frame', 'mat', 'cinema', 'vignette', 'cover', 'photo']::text[]));

-- Relacja: post wyłącznie z kanałami relacji (Instagram, Facebook).
CREATE OR REPLACE FUNCTION private.social_post_is_story(p_channels text[])
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT coalesce(cardinality(p_channels), 0) > 0 AND p_channels <@ ARRAY['instagram_story', 'facebook_story']::text[];
$$;
REVOKE ALL ON FUNCTION private.social_post_is_story(text[]) FROM PUBLIC, anon, authenticated;

-- Dokładna podmiana fragmentów bieżących definicji funkcji (każdy fragment musi wystąpić dokładnie raz).
CREATE OR REPLACE FUNCTION private.social_replace_once(p_def text, p_old text, p_new text, p_label text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF (length(p_def) - length(replace(p_def, p_old, ''))) / length(p_old) <> 1 THEN
    RAISE EXCEPTION 'Migracja relacji: nieoczekiwana treść funkcji (%).', p_label;
  END IF;
  RETURN replace(p_def, p_old, p_new);
END $$;
REVOKE ALL ON FUNCTION private.social_replace_once(text, text, text, text) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
  v_def text;
BEGIN
  -- 1. Braki posta: grafika 9:16 dla relacji Facebook, panorama bez kanałów relacji.
  v_def := pg_get_functiondef('public.social_post_problems(uuid,boolean)'::regprocedure);
  IF position('facebook_story' IN v_def) = 0 THEN
    v_def := private.social_replace_once(v_def,
      $f$      WHEN 'instagram_story' THEN ARRAY['9:16']$f$,
      $f$      WHEN 'instagram_story' THEN ARRAY['9:16']
      WHEN 'facebook_story' THEN ARRAY['9:16']$f$, 'braki: formaty');
    v_def := private.social_replace_once(v_def,
      $f$        WHEN 'instagram_story' THEN 'Instagram — relacja: dodaj grafikę 9:16.'$f$,
      $f$        WHEN 'instagram_story' THEN 'Instagram — relacja: dodaj grafikę 9:16.'
        WHEN 'facebook_story' THEN 'Facebook — relacja: dodaj grafikę 9:16.'$f$, 'braki: komunikat');
    v_def := private.social_replace_once(v_def,
      $f$    IF v_canvas ->> 'mode' = 'panorama' AND 'instagram_story' = ANY(v_post.channels) THEN
      v_problems := array_append(v_problems, 'Panorama: relacja Instagram nie pokazuje karuzeli — usuń ten kanał.');$f$,
      $f$    IF v_canvas ->> 'mode' = 'panorama' AND v_post.channels && ARRAY['instagram_story', 'facebook_story']::text[] THEN
      v_problems := array_append(v_problems, 'Panorama: relacja nie pokazuje karuzeli — usuń kanały relacji.');$f$, 'braki: panorama');
    EXECUTE v_def;
  END IF;

  -- 2. Koniec publikacji: nazwa kanału „Facebook — relacja” w historii posta.
  v_def := pg_get_functiondef('public.social_publish_finish(uuid,boolean,text,uuid)'::regprocedure);
  IF position('facebook_story' IN v_def) = 0 THEN
    v_def := private.social_replace_once(v_def,
      $f$WHEN 'linkedin_page' THEN 'LinkedIn — post' ELSE 'Facebook — post' END AS label$f$,
      $f$WHEN 'linkedin_page' THEN 'LinkedIn — post' WHEN 'facebook_story' THEN 'Facebook — relacja' ELSE 'Facebook — post' END AS label$f$,
      'koniec publikacji');
    EXECUTE v_def;
  END IF;

  -- 3. Zmiany statusu: relacja bez akceptacji (uprawnienie „Publikacja”), relacja po akceptacji — publikacja od razu.
  v_def := pg_get_functiondef('public.social_post_transition(uuid,text,integer,text,text)'::regprocedure);
  IF position('publish_story' IN v_def) = 0 THEN
    v_def := private.social_replace_once(v_def,
      $f$    INSERT INTO public.social_post_events (post_id, kind, actor_id, revision, note)
    VALUES (p_post_id, CASE p_action WHEN 'approve' THEN 'approved' ELSE 'changes_requested' END, v_actor, v_post.revision, v_note);$f$,
      $f$    INSERT INTO public.social_post_events (post_id, kind, actor_id, revision, note)
    VALUES (p_post_id, CASE p_action WHEN 'approve' THEN 'approved' ELSE 'changes_requested' END, v_actor, v_post.revision, v_note);
    -- Relacja po akceptacji wychodzi od razu (albo w terminie ustawionym przez autora) — bez osobnego planowania (u505).
    IF p_action = 'approve' AND private.social_post_is_story(v_post.channels) THEN
      UPDATE public.social_posts SET status = 'scheduled', scheduled_by = v_actor,
        scheduled_at = CASE WHEN v_post.scheduled_at > now() THEN v_post.scheduled_at ELSE now() END,
        publish_error = NULL, publish_attempts = 0, publish_started_at = NULL
      WHERE id = p_post_id;
      INSERT INTO public.social_post_events (post_id, kind, actor_id, revision, note)
      VALUES (p_post_id, 'scheduled', v_actor, v_post.revision, CASE WHEN v_post.scheduled_at > now()
        THEN 'Relacja po akceptacji — publikacja ' || to_char(v_post.scheduled_at AT TIME ZONE 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || '.'
        ELSE 'Relacja po akceptacji — publikacja od razu.' END);
    END IF;$f$, 'akceptacja relacji');
    v_def := private.social_replace_once(v_def,
      $f$  ELSIF p_action = 'reopen' THEN$f$,
      $f$  ELSIF p_action = 'publish_story' THEN
    -- Relacja bez akceptacji: osoba z uprawnieniem „Publikacja” zatwierdza ją sama, publikację uruchamia serwer (u505).
    IF NOT public.social_media_can(v_post.company_id, 'publish') THEN
      RAISE EXCEPTION 'Relację bez akceptacji publikuje osoba z uprawnieniem „Publikacja”.' USING ERRCODE = '42501';
    END IF;
    IF NOT private.social_post_is_story(v_post.channels) THEN
      RAISE EXCEPTION 'Bez akceptacji można opublikować tylko relację (kanały relacji Instagram i Facebook).' USING ERRCODE = '22023';
    END IF;
    IF v_post.status NOT IN ('draft', 'changes_requested', 'in_review') THEN
      RAISE EXCEPTION 'Ta relacja jest już zatwierdzona — opublikuj ją przyciskiem „Opublikuj teraz”.' USING ERRCODE = '22023';
    END IF;
    v_problems := public.social_post_problems(p_post_id, true);
    IF cardinality(v_problems) > 0 THEN
      RAISE EXCEPTION '%', array_to_string(v_problems, ' ') USING ERRCODE = '22023';
    END IF;
    v_note := coalesce(v_note, 'Relacja bez akceptacji — uprawnienie „Publikacja”.');
    UPDATE public.social_posts SET status = 'approved', submitted_at = coalesce(submitted_at, now()),
      submitted_by = coalesce(submitted_by, v_actor), reviewed_at = now(), reviewed_by = v_actor, review_note = v_note,
      approved_revision = v_post.revision
    WHERE id = p_post_id;
    INSERT INTO public.social_post_events (post_id, kind, actor_id, revision, note)
    VALUES (p_post_id, 'approved', v_actor, v_post.revision, v_note);

  ELSIF p_action = 'reopen' THEN$f$, 'relacja bez akceptacji');
    EXECUTE v_def;
  END IF;
END
$migration$;

DROP FUNCTION private.social_replace_once(text, text, text, text);

-- Statystyki: relacje Facebook bez metryk (Meta nie udostępnia statystyk relacji strony w tym API).
CREATE OR REPLACE FUNCTION public.social_metrics_due(p_limit integer DEFAULT 40, p_company uuid DEFAULT NULL::uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p.id FROM public.social_publications p
  WHERE p.status = 'published' AND p.external_id IS NOT NULL AND p.published_at IS NOT NULL
    AND p.channel NOT IN ('linkedin_page', 'facebook_story')
    AND (p_company IS NULL OR p.company_id = p_company)
    AND CASE WHEN p.channel = 'instagram_story'
      THEN p.published_at > now() - interval '24 hours'
        AND (p.metrics_synced_at IS NULL OR p.metrics_synced_at < now() - interval '50 minutes')
      ELSE p.published_at > now() - interval '90 days'
        AND (p.metrics_synced_at IS NULL OR p.metrics_synced_at < now() - CASE
          WHEN p.published_at > now() - interval '3 days' THEN interval '170 minutes'
          WHEN p.published_at > now() - interval '30 days' THEN interval '715 minutes'
          ELSE interval '1435 minutes' END)
    END
  ORDER BY (p.channel = 'instagram_story') DESC, p.metrics_synced_at NULLS FIRST, p.published_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 40), 200));
$function$;

COMMIT;
