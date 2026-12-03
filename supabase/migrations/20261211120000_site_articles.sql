-- Strona www: poradniki dla organizatorów wydarzeń (/poradniki) prowadzone w CRM (Marketing → Poradniki) i na Macu (u344).
--
-- Kopia robocza i publikacja (status), adres (slug), tytuł, wstęp (opis w Google), treść w prostym Markdownie, okładka
-- 1200×630 (publiczny site-images/articles/<id>/), miasta powiązane (linki do stron ofert w miastach).
-- Odczyt publiczny — tylko opublikowane; zapis — osoby z edycją strony (can_edit_website), jak Realizacje.

CREATE TABLE IF NOT EXISTS public.site_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  title text NOT NULL,
  lead text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  cover_url text,
  cover_alt text NOT NULL DEFAULT '',
  city_slugs text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  created_by uuid DEFAULT public.current_crm_employee_id(),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_articles_slug_key UNIQUE (slug),
  CONSTRAINT site_articles_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 90),
  CONSTRAINT site_articles_title_check CHECK (char_length(title) BETWEEN 3 AND 120),
  CONSTRAINT site_articles_lead_check CHECK (char_length(lead) <= 320),
  CONSTRAINT site_articles_body_check CHECK (char_length(body) <= 60000),
  CONSTRAINT site_articles_cover_check CHECK (cover_url IS NULL OR (cover_url ~ '^https://\S+$' AND char_length(cover_url) <= 1000)),
  CONSTRAINT site_articles_cover_alt_check CHECK (char_length(cover_alt) <= 200),
  CONSTRAINT site_articles_cities_check CHECK (cardinality(city_slugs) <= 12),
  CONSTRAINT site_articles_status_check CHECK (status IN ('draft', 'published'))
);

CREATE INDEX IF NOT EXISTS site_articles_published_idx ON public.site_articles (published_at DESC) WHERE status = 'published';

-- Data pierwszej publikacji, autor zmiany i znacznik czasu ustawia baza (klient ich nie podaje).
CREATE OR REPLACE FUNCTION public.site_articles_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := coalesce(public.current_crm_employee_id(), NEW.created_by);
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
  END IF;
  IF NEW.status = 'published' THEN
    NEW.published_at := CASE WHEN TG_OP = 'UPDATE' AND OLD.published_at IS NOT NULL THEN OLD.published_at ELSE now() END;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.published_at := OLD.published_at;
  ELSE
    NEW.published_at := NULL;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := public.current_crm_employee_id();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS site_articles_guard ON public.site_articles;
CREATE TRIGGER site_articles_guard BEFORE INSERT OR UPDATE ON public.site_articles
  FOR EACH ROW EXECUTE FUNCTION public.site_articles_guard();

ALTER TABLE public.site_articles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_articles_public_read ON public.site_articles;
CREATE POLICY site_articles_public_read ON public.site_articles FOR SELECT TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS site_articles_editors ON public.site_articles;
CREATE POLICY site_articles_editors ON public.site_articles FOR ALL TO authenticated
  USING (public.can_edit_website()) WITH CHECK (public.can_edit_website());

GRANT SELECT ON public.site_articles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_articles TO authenticated;

COMMENT ON TABLE public.site_articles IS 'Poradniki na stronie /poradniki (Marketing → Poradniki): kopia robocza / opublikowany, Markdown, okładka, miasta powiązane.';
