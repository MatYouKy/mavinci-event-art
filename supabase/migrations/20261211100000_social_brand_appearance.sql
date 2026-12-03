-- Social media: wygląd marki w sieci (u341).
--
-- 1. Zdjęcie profilowe marki (`social_settings.profile_image_url` — kwadrat 1080 px, `profile_icon_url` — ikona 512 px):
--    publiczne pliki w `site-images/brand/<marka>/` (zapis — serwer CRM po sprawdzeniu uprawnień). Pokazywane w podglądach
--    postów (gdy Meta nie poda zdjęcia), wysyłane na żądanie jako zdjęcie strony Facebook i używane jako ikona strony www.
-- 2. Ikona strony www (`schema_org_global.favicon_url`): favicon i ikona na ekranie telefonu (pusta — `/signature.png`).
--    Miniaturka linku: `schema_org_page_metadata` strony głównej (`og_image`) i `schema_org_global.default_image`
--    (domyślna dla podstron bez własnej) — kolumny już istnieją.

ALTER TABLE public.social_settings
  ADD COLUMN IF NOT EXISTS profile_image_url text,
  ADD COLUMN IF NOT EXISTS profile_icon_url text;

ALTER TABLE public.social_settings DROP CONSTRAINT IF EXISTS social_settings_profile_image_url_check;
ALTER TABLE public.social_settings ADD CONSTRAINT social_settings_profile_image_url_check
  CHECK (profile_image_url IS NULL OR (profile_image_url ~ '^https://\S+$' AND char_length(profile_image_url) <= 1000));
ALTER TABLE public.social_settings DROP CONSTRAINT IF EXISTS social_settings_profile_icon_url_check;
ALTER TABLE public.social_settings ADD CONSTRAINT social_settings_profile_icon_url_check
  CHECK (profile_icon_url IS NULL OR (profile_icon_url ~ '^https://\S+$' AND char_length(profile_icon_url) <= 1000));

COMMENT ON COLUMN public.social_settings.profile_image_url IS
  'Zdjęcie profilowe marki (kwadrat 1080 px, publiczny site-images/brand/<marka>/) — podglądy postów, strona Facebook, ikona strony www.';
COMMENT ON COLUMN public.social_settings.profile_icon_url IS
  'Ikona 512 px zdjęcia profilowego marki (favicon strony www).';

ALTER TABLE public.schema_org_global
  ADD COLUMN IF NOT EXISTS favicon_url text;

ALTER TABLE public.schema_org_global DROP CONSTRAINT IF EXISTS schema_org_global_favicon_url_check;
ALTER TABLE public.schema_org_global ADD CONSTRAINT schema_org_global_favicon_url_check
  CHECK (favicon_url IS NULL OR (favicon_url ~ '^https://\S+$' AND char_length(favicon_url) <= 1000));

COMMENT ON COLUMN public.schema_org_global.favicon_url IS
  'Ikona strony www (favicon, apple-touch-icon); pusta — /signature.png. Ustawiana w Social media → Ustawienia → Wygląd marki.';
