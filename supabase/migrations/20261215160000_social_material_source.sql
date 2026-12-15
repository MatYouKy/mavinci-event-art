-- Social media: zdjęcia z Materiałów w bibliotece (u501). Import kopiuje plik z Materiałów do biblioteki marki (kadry, zgoda
-- klienta jak przy innych zdjęciach); `source` = 'material', `source_ref` — identyfikator pliku w Materiałach (odnośnik do źródła).
-- Opis: docs/social-materials.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.social_assets DROP CONSTRAINT IF EXISTS social_assets_source_check;
ALTER TABLE public.social_assets ADD CONSTRAINT social_assets_source_check
  CHECK (source = ANY (ARRAY['upload'::text, 'event_file'::text, 'portfolio'::text, 'camera'::text, 'mac'::text, 'material'::text]));

-- Czy zdjęcie z pliku jest już w bibliotece marki (okno „Z Materiałów”, pliki eventu).
CREATE INDEX IF NOT EXISTS social_assets_source_ref_idx ON public.social_assets (company_id, source, source_ref) WHERE source_ref IS NOT NULL;

COMMIT;
