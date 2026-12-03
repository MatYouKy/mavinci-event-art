-- Strona → „SEO i indeksowanie” → „Analiza AI” (u348): raporty z danych Google Search Console (wyszukiwania, strony, pozycje),
-- treści stron (długość, nagłówki) i — gdy się uda — wyszukiwania konkurencji w sieci. Wpis tworzy osoba z edycją strony
-- (status running), wynik zapisuje serwer CRM w tle (klucz serwisowy); odczyt — pracownicy CRM. Dane zagregowane, bez danych osobowych.

CREATE TABLE IF NOT EXISTS public.seo_ai_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT public.current_crm_employee_id(),
  period_start date NOT NULL,
  period_end date NOT NULL,
  model text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  report jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Analiza trwa kilka minut: running (w toku, serwer kończy w tle), ready, failed (z opisem błędu).
  status text NOT NULL DEFAULT 'running',
  error text,
  finished_at timestamptz,
  CONSTRAINT seo_ai_reports_period_check CHECK (period_end >= period_start),
  CONSTRAINT seo_ai_reports_status_check CHECK (status IN ('running', 'ready', 'failed')),
  CONSTRAINT seo_ai_reports_error_check CHECK (error IS NULL OR char_length(error) <= 2000),
  CONSTRAINT seo_ai_reports_size_check CHECK (pg_column_size(data) <= 400000 AND pg_column_size(report) <= 200000)
);

CREATE INDEX IF NOT EXISTS seo_ai_reports_created_idx ON public.seo_ai_reports (created_at DESC);

ALTER TABLE public.seo_ai_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_ai_reports_read ON public.seo_ai_reports;
CREATE POLICY seo_ai_reports_read ON public.seo_ai_reports FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);

DROP POLICY IF EXISTS seo_ai_reports_write ON public.seo_ai_reports;
CREATE POLICY seo_ai_reports_write ON public.seo_ai_reports FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_website());

DROP POLICY IF EXISTS seo_ai_reports_delete ON public.seo_ai_reports;
CREATE POLICY seo_ai_reports_delete ON public.seo_ai_reports FOR DELETE TO authenticated
  USING (public.can_edit_website());

REVOKE ALL ON public.seo_ai_reports FROM anon;
GRANT SELECT, INSERT, DELETE ON public.seo_ai_reports TO authenticated;

COMMENT ON TABLE public.seo_ai_reports IS 'Analiza AI SEO (Strona → SEO i indeksowanie): dane Search Console, treści stron, konkurencja z wyszukiwania i rekomendacje.';
