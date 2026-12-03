-- Strona → „SEO i indeksowanie” (u345): stan zgłoszeń adresów do indeksowania w Google Search Console i ostatni wynik
-- sprawdzenia w Google (URL Inspection API). Lista adresów pochodzi z map strony (kod), tu tylko stan.
--
-- Odczyt — pracownicy CRM; zapis — osoby z edycją strony (can_edit_website). Znacznik czasu ustawia baza.

CREATE TABLE IF NOT EXISTS public.seo_index_requests (
  url text PRIMARY KEY,
  requested_at timestamptz,
  requested_by uuid,
  google_verdict text,
  google_state text,
  google_last_crawl timestamptz,
  google_checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seo_index_requests_url_check CHECK (url ~ '^https://mavinci\.pl(/\S*)?$' AND char_length(url) <= 500),
  CONSTRAINT seo_index_requests_verdict_check CHECK (google_verdict IS NULL OR google_verdict IN ('PASS', 'PARTIAL', 'FAIL', 'NEUTRAL', 'VERDICT_UNSPECIFIED')),
  CONSTRAINT seo_index_requests_state_check CHECK (google_state IS NULL OR char_length(google_state) <= 200)
);

CREATE OR REPLACE FUNCTION public.seo_index_requests_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS seo_index_requests_touch ON public.seo_index_requests;
CREATE TRIGGER seo_index_requests_touch BEFORE INSERT OR UPDATE ON public.seo_index_requests
  FOR EACH ROW EXECUTE FUNCTION public.seo_index_requests_touch();

ALTER TABLE public.seo_index_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_index_requests_read ON public.seo_index_requests;
CREATE POLICY seo_index_requests_read ON public.seo_index_requests FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);

DROP POLICY IF EXISTS seo_index_requests_write ON public.seo_index_requests;
CREATE POLICY seo_index_requests_write ON public.seo_index_requests FOR ALL TO authenticated
  USING (public.can_edit_website()) WITH CHECK (public.can_edit_website());

REVOKE ALL ON public.seo_index_requests FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.seo_index_requests TO authenticated;

COMMENT ON TABLE public.seo_index_requests IS 'SEO i indeksowanie: zgłoszenia adresów w Google Search Console i ostatni wynik URL Inspection API.';
