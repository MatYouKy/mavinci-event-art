-- Social media: wideo w relacjach (u506, decyzja właściciela 17.12.2026 — relacje „zdjęcia i wideo”). Zmiany:
--   1. Biblioteka: wideo (`kind = 'video'`) MP4 / MOV do 100 MB z długością (`duration_ms`); okładka (miniatura i wersja
--      robocza) — opcjonalna (telefon wysyła film bez okładki).
--   2. Magazyn `social-media`: pliki wideo (MP4, MOV) i limit 100 MB (zdjęcia — nadal najwyżej 40 MB, sprawdza serwer CRM).
--   3. Braki posta: wideo tylko w relacji (post wyłącznie z kanałami relacji), nie w kolażu, relacja z wideo — od 3 do 60 s.
-- Wymaga 20261217170000_social_stories.sql (`private.social_post_is_story`). Opis: docs/social-stories.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.social_assets ADD COLUMN IF NOT EXISTS duration_ms integer;
ALTER TABLE public.social_assets DROP CONSTRAINT social_assets_kind_check;
ALTER TABLE public.social_assets ADD CONSTRAINT social_assets_kind_check
  CHECK (kind = ANY (ARRAY['photo', 'graphic', 'video']::text[]));
-- Gotowe zdjęcie: wersja robocza, miniatura i wymiary; gotowe wideo: wymiary i długość (okładka opcjonalna).
ALTER TABLE public.social_assets DROP CONSTRAINT social_assets_ready_check;
ALTER TABLE public.social_assets ADD CONSTRAINT social_assets_ready_check CHECK (
  status = ANY (ARRAY['uploading', 'archived']::text[])
  OR (width > 0 AND height > 0 AND CASE WHEN kind = 'video' THEN coalesce(duration_ms, 0) > 0
    ELSE work_path IS NOT NULL AND thumbnail_path IS NOT NULL END)
);
ALTER TABLE public.social_assets DROP CONSTRAINT IF EXISTS social_assets_duration_check;
ALTER TABLE public.social_assets ADD CONSTRAINT social_assets_duration_check
  CHECK (duration_ms IS NULL OR (kind = 'video' AND duration_ms > 0 AND duration_ms <= 3600000));

UPDATE storage.buckets
SET file_size_limit = 104857600,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']::text[]
WHERE id = 'social-media';

-- Dokładna podmiana fragmentu bieżącej definicji funkcji (fragment musi wystąpić dokładnie raz).
CREATE OR REPLACE FUNCTION private.social_replace_once(p_def text, p_old text, p_new text, p_label text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF (length(p_def) - length(replace(p_def, p_old, ''))) / length(p_old) <> 1 THEN
    RAISE EXCEPTION 'Migracja wideo w relacjach: nieoczekiwana treść funkcji (%).', p_label;
  END IF;
  RETURN replace(p_def, p_old, p_new);
END $$;
REVOKE ALL ON FUNCTION private.social_replace_once(text, text, text, text) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
  v_def text;
BEGIN
  -- Braki posta: wideo — tylko relacja, bez kolażu, 3–60 s (przed sprawdzeniem archiwum, także bez wymogu zgody).
  v_def := pg_get_functiondef('public.social_post_problems(uuid,boolean)'::regprocedure);
  IF position('wideo trafia tylko do relacji' IN v_def) = 0 THEN
    v_def := private.social_replace_once(v_def,
      $f$  IF NOT p_require_consent THEN
    RETURN v_problems;
  END IF;$f$,
      $f$  -- Wideo (u506): tylko w relacji (post wyłącznie z kanałami relacji), nie w kolażu; relacja z wideo ma od 3 do 60 s.
  FOR v_asset IN
    SELECT a.* FROM public.social_assets a
    WHERE a.kind = 'video' AND a.id IN (
      SELECT v.asset_id FROM public.social_post_variants v WHERE v.post_id = p_post_id AND v.asset_id IS NOT NULL
      UNION
      SELECT s.asset_id FROM public.social_post_slides s WHERE s.post_id = p_post_id
      UNION
      SELECT c.asset_id FROM public.social_post_slots c WHERE c.post_id = p_post_id
    )
    ORDER BY a.created_at
  LOOP
    v_label := coalesce(nullif(btrim(v_asset.title), ''), nullif(btrim(v_asset.original_name), ''), 'wideo');
    IF NOT private.social_post_is_story(v_post.channels) THEN
      v_problems := array_append(v_problems,
        format('„%s”: wideo trafia tylko do relacji — zostaw same kanały relacji albo wybierz zdjęcie.', v_label));
    ELSIF EXISTS (SELECT 1 FROM public.social_post_slots c WHERE c.post_id = p_post_id AND c.asset_id = v_asset.id) THEN
      v_problems := array_append(v_problems, format('„%s”: wideo nie może być w kolażu.', v_label));
    END IF;
    IF v_asset.duration_ms IS NULL OR v_asset.duration_ms < 3000 OR v_asset.duration_ms > 60000 THEN
      v_problems := array_append(v_problems, format('„%s”: wideo w relacji ma od 3 do 60 s (ten film: %s s).', v_label,
        replace(to_char(coalesce(v_asset.duration_ms, 0) / 1000.0, 'FM9990.0'), '.', ',')));
    END IF;
  END LOOP;
  IF NOT p_require_consent THEN
    RETURN v_problems;
  END IF;$f$, 'braki: wideo');
    EXECUTE v_def;
  END IF;
END $migration$;

DROP FUNCTION private.social_replace_once(text, text, text, text);

COMMIT;
