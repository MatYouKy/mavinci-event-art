-- Social media: napisy na relacji (u508, prośba właściciela 17.12.2026 — „napisy” jak w relacjach Instagrama). Napisy
-- w dowolnym miejscu grafiki relacji (okładka 9:16 i kolejne klatki) — tekst, położenie, wielkość, kolor, tło, font marki;
-- serwer CRM wypala je w grafice (Meta nie przyjmuje naklejek ani napisów przez API). Opis: docs/social-stories.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.social_post_variants ADD COLUMN IF NOT EXISTS texts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.social_post_variants DROP CONSTRAINT IF EXISTS social_post_variants_texts_check;
ALTER TABLE public.social_post_variants ADD CONSTRAINT social_post_variants_texts_check
  CHECK (jsonb_typeof(texts) = 'array' AND jsonb_array_length(texts) <= 6 AND pg_column_size(texts) <= 16384);

ALTER TABLE public.social_post_slides ADD COLUMN IF NOT EXISTS texts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.social_post_slides DROP CONSTRAINT IF EXISTS social_post_slides_texts_check;
ALTER TABLE public.social_post_slides ADD CONSTRAINT social_post_slides_texts_check
  CHECK (jsonb_typeof(texts) = 'array' AND jsonb_array_length(texts) <= 6 AND pg_column_size(texts) <= 16384);

-- Zmiana napisów to zmiana treści posta — nowa wersja (zatwierdzona wersja przestaje się zgadzać), jak przy kadrze i tekstach.
CREATE OR REPLACE FUNCTION public.social_post_variants_touch_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.format IS NOT DISTINCT FROM OLD.format AND NEW.asset_id IS NOT DISTINCT FROM OLD.asset_id
    AND NEW.crop IS NOT DISTINCT FROM OLD.crop AND NEW.headline IS NOT DISTINCT FROM OLD.headline
    AND NEW.subline IS NOT DISTINCT FROM OLD.subline AND NEW.style IS NOT DISTINCT FROM OLD.style
    AND NEW.kicker IS NOT DISTINCT FROM OLD.kicker AND NEW.layout IS NOT DISTINCT FROM OLD.layout
    AND NEW.texts IS NOT DISTINCT FROM OLD.texts THEN
    RETURN NULL;
  END IF;
  UPDATE public.social_posts SET revision = revision + 1
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.post_id ELSE NEW.post_id END;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.social_post_slides_touch_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.position IS NOT DISTINCT FROM OLD.position AND NEW.format IS NOT DISTINCT FROM OLD.format
    AND NEW.asset_id IS NOT DISTINCT FROM OLD.asset_id AND NEW.crop IS NOT DISTINCT FROM OLD.crop
    AND NEW.texts IS NOT DISTINCT FROM OLD.texts THEN
    RETURN NULL;
  END IF;
  UPDATE public.social_posts SET revision = revision + 1
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.post_id ELSE NEW.post_id END;
  RETURN NULL;
END;
$function$;

COMMIT;
