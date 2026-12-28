-- u576: miejsca social media powiązane z Lokalizacjami CRM i konto miejsca na Instagramie.
--
-- Facebook nie udostępnia aplikacji wyszukiwania stron miejsc bez funkcji „Page Public Metadata Access” (App Review), a
-- Instagram — wyszukiwania kont. Podpowiedzi lokalizacji pokazują więc Lokalizacje z CRM: przy pierwszym wyborze
-- miejsca wklejamy link albo ID jego strony na Facebooku (i opcjonalnie konto na Instagramie) — zapis na liście miejsc marki
-- z powiązaniem z lokalizacją. Następnym razem miejsce wybiera się od razu, a jego konto podpowiada się przy oznaczaniu kont
-- (także po nazwie miejsca). RLS bez zmian (social_media_can marki).

ALTER TABLE public.social_places
  ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS instagram_username text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'social_places_instagram_username_check'
                 AND conrelid = 'public.social_places'::regclass) THEN
    ALTER TABLE public.social_places ADD CONSTRAINT social_places_instagram_username_check
      CHECK (instagram_username IS NULL OR instagram_username ~ '^[a-z0-9._]{1,30}$');
  END IF;
END;
$$;

-- Jedna strona na lokalizację CRM w marce.
CREATE UNIQUE INDEX IF NOT EXISTS social_places_company_location_key
  ON public.social_places (company_id, location_id) WHERE location_id IS NOT NULL;

COMMENT ON COLUMN public.social_places.location_id IS 'Lokalizacja z CRM, której to strona na Facebooku (u576) — podpowiedź lokalizacji posta po nazwie i mieście z CRM.';
COMMENT ON COLUMN public.social_places.instagram_username IS 'Konto miejsca na Instagramie (u576) — podpowiedź przy oznaczaniu kont, także po nazwie miejsca.';
