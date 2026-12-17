-- Social media: kompozycja na każdej klatce relacji (u510, prośba właściciela 17.12.2026 — „kompozycje jak przy dodawaniu
-- posta”). Klatka może mieć własny styl albo układ z jednym zdjęciem (migawka definicji) oraz własny tytuł, podpis i napis
-- nad tytułem; brak (`NULL`) — jak dotąd: styl okładki bez tekstów. Opis: docs/social-stories.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.social_post_slides ADD COLUMN IF NOT EXISTS composition jsonb;
ALTER TABLE public.social_post_slides DROP CONSTRAINT IF EXISTS social_post_slides_composition_check;
ALTER TABLE public.social_post_slides ADD CONSTRAINT social_post_slides_composition_check
  CHECK (composition IS NULL OR (jsonb_typeof(composition) = 'object' AND pg_column_size(composition) <= 65536));

-- Zmiana kompozycji klatki to zmiana treści posta — nowa wersja (jak kadr i napisy, u508).
CREATE OR REPLACE FUNCTION public.social_post_slides_touch_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.position IS NOT DISTINCT FROM OLD.position AND NEW.format IS NOT DISTINCT FROM OLD.format
    AND NEW.asset_id IS NOT DISTINCT FROM OLD.asset_id AND NEW.crop IS NOT DISTINCT FROM OLD.crop
    AND NEW.texts IS NOT DISTINCT FROM OLD.texts AND NEW.composition IS NOT DISTINCT FROM OLD.composition THEN
    RETURN NULL;
  END IF;
  UPDATE public.social_posts SET revision = revision + 1
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.post_id ELSE NEW.post_id END;
  RETURN NULL;
END;
$function$;

COMMIT;
