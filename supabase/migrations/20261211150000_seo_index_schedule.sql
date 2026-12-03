-- SEO i indeksowanie → „Harmonogram zgłoszeń do Google” (u349). Google przyjmuje ok. 10 próśb o zindeksowanie dziennie
-- (Search Console → „Sprawdź adres URL” → „Poproś o zindeksowanie”; dla zwykłych stron Google nie udostępnia tego w API).
-- Codziennie o wybranej godzinie serwer CRM układa listę kolejnych stron według znaczenia dla ruchu (strona główna, Olsztyn
-- i region, główne oferty, duże rynki, popyt z Search Console, nowe i zmienione strony), wcześniej sprawdza w Google
-- (URL Inspection API), których jeszcze nie ma w indeksie, i wysyła powiadomienie. Zgłoszenie w Search Console — jedno
-- kliknięcie przy każdej stronie (CRM, Mac, telefon).
--
-- 1. seo_index_settings — jeden wiersz: harmonogram włączony, godzina (8–14 czasu polskiego — powiadomienia biznesowe
--    dochodzą 8:00–15:00), stron dziennie (1–12), kto dostaje powiadomienie. Odczyt — pracownicy CRM; zmiana — edycja strony.
-- 2. seo_index_batches — lista na dzień: pozycje, stan przygotowania, liczba sprawdzeń w Google i popyt z Search Console
--    (do ułożenia planu kolejnych dni). Odczyt — pracownicy CRM; zapis — wyłącznie serwer CRM (service_role).
-- 3. seo_index_requests — szczegóły ostatniego sprawdzenia w Google: pobranie strony, zgoda na indeksowanie, robots.txt
--    i adres kanoniczny wybrany przez Google (strony, którym zgłoszenie nie pomoże, nie trafiają na listę).
-- 4. invoke_seo_index_worker + pg_cron co godzinę (minuta 3): od wybranej godziny do 20:00 wywołuje
--    `/bridge/website/seo-worker`, dopóki na dziś nie ma gotowej listy (najwyżej 3 próby; sekrety w vault jak social media).

-- 1. Ustawienia harmonogramu ------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.seo_index_settings (
  id boolean PRIMARY KEY DEFAULT true,
  enabled boolean NOT NULL DEFAULT false,
  daily_limit integer NOT NULL DEFAULT 10,
  send_hour integer NOT NULL DEFAULT 9,
  notify_employee_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT seo_index_settings_single CHECK (id),
  CONSTRAINT seo_index_settings_limit_check CHECK (daily_limit BETWEEN 1 AND 12),
  CONSTRAINT seo_index_settings_hour_check CHECK (send_hour BETWEEN 8 AND 14),
  CONSTRAINT seo_index_settings_notify_check CHECK (cardinality(notify_employee_ids) <= 20)
);

INSERT INTO public.seo_index_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.seo_index_settings_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.id := true;
  NEW.updated_at := now();
  NEW.updated_by := coalesce(public.current_crm_employee_id(), NEW.updated_by);
  NEW.notify_employee_ids := ARRAY(
    SELECT DISTINCT x FROM unnest(coalesce(NEW.notify_employee_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL ORDER BY x);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS seo_index_settings_touch ON public.seo_index_settings;
CREATE TRIGGER seo_index_settings_touch BEFORE INSERT OR UPDATE ON public.seo_index_settings
  FOR EACH ROW EXECUTE FUNCTION public.seo_index_settings_touch();

ALTER TABLE public.seo_index_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_index_settings_read ON public.seo_index_settings;
CREATE POLICY seo_index_settings_read ON public.seo_index_settings FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);

DROP POLICY IF EXISTS seo_index_settings_update ON public.seo_index_settings;
CREATE POLICY seo_index_settings_update ON public.seo_index_settings FOR UPDATE TO authenticated
  USING (public.can_edit_website()) WITH CHECK (public.can_edit_website());

REVOKE ALL ON public.seo_index_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.seo_index_settings TO authenticated;
GRANT ALL ON public.seo_index_settings TO service_role;

COMMENT ON TABLE public.seo_index_settings IS 'SEO i indeksowanie: harmonogram codziennej listy stron do zgłoszenia w Google Search Console.';

-- 2. Listy dzienne ----------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.seo_index_batches (
  day date PRIMARY KEY,
  status text NOT NULL DEFAULT 'preparing',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  demand jsonb NOT NULL DEFAULT '{}'::jsonb,
  checked integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 1,
  source text NOT NULL DEFAULT 'schedule',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  notified_at timestamptz,
  error text,
  CONSTRAINT seo_index_batches_status_check CHECK (status IN ('preparing', 'ready', 'failed')),
  CONSTRAINT seo_index_batches_source_check CHECK (source IN ('schedule', 'manual')),
  CONSTRAINT seo_index_batches_items_check CHECK (
    jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 12 AND pg_column_size(items) <= 65536),
  CONSTRAINT seo_index_batches_demand_check CHECK (jsonb_typeof(demand) = 'object' AND pg_column_size(demand) <= 262144),
  CONSTRAINT seo_index_batches_counts_check CHECK (checked BETWEEN 0 AND 2000 AND skipped BETWEEN 0 AND 2000 AND attempts BETWEEN 1 AND 10),
  CONSTRAINT seo_index_batches_error_check CHECK (error IS NULL OR char_length(error) <= 2000)
);

ALTER TABLE public.seo_index_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_index_batches_read ON public.seo_index_batches;
CREATE POLICY seo_index_batches_read ON public.seo_index_batches FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);

REVOKE ALL ON public.seo_index_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seo_index_batches TO authenticated;
GRANT ALL ON public.seo_index_batches TO service_role;

COMMENT ON TABLE public.seo_index_batches IS 'SEO i indeksowanie: dzienna lista stron do zgłoszenia w Google (układa serwer CRM).';

-- 3. Szczegóły sprawdzenia w Google -----------------------------------------------------------------------------------------

ALTER TABLE public.seo_index_requests
  ADD COLUMN IF NOT EXISTS google_fetch_state text,
  ADD COLUMN IF NOT EXISTS google_indexing_state text,
  ADD COLUMN IF NOT EXISTS google_robots_state text,
  ADD COLUMN IF NOT EXISTS google_canonical text;

ALTER TABLE public.seo_index_requests DROP CONSTRAINT IF EXISTS seo_index_requests_google_details_check;
ALTER TABLE public.seo_index_requests ADD CONSTRAINT seo_index_requests_google_details_check CHECK (
  (google_fetch_state IS NULL OR google_fetch_state ~ '^[A-Z0-9_]{1,60}$')
  AND (google_indexing_state IS NULL OR google_indexing_state ~ '^[A-Z0-9_]{1,60}$')
  AND (google_robots_state IS NULL OR google_robots_state ~ '^[A-Z0-9_]{1,60}$')
  AND (google_canonical IS NULL OR char_length(google_canonical) <= 500));

-- 4. Harmonogram: pg_cron → Next (tylko gdy na dziś brak gotowej listy) -----------------------------------------------------

CREATE OR REPLACE FUNCTION public.invoke_seo_index_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_settings public.seo_index_settings%ROWTYPE;
  v_batch public.seo_index_batches%ROWTYPE;
  v_local timestamp := now() AT TIME ZONE 'Europe/Warsaw';
  base_url text := NULLIF(current_setting('app.settings.crm_base_url', true), '');
  cron_secret text := NULLIF(current_setting('app.settings.marketing_cron_secret', true), '');
  request_id bigint;
BEGIN
  SELECT * INTO v_settings FROM public.seo_index_settings WHERE id;
  IF NOT FOUND OR NOT v_settings.enabled THEN
    RETURN NULL;
  END IF;
  -- Od wybranej godziny; gdy serwer nie odpowiedział albo lista się nie udała — kolejne próby co godzinę do 20:00.
  IF extract(hour FROM v_local) < v_settings.send_hour OR extract(hour FROM v_local) >= 20 THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_batch FROM public.seo_index_batches WHERE day = v_local::date;
  IF FOUND AND (
    v_batch.status = 'ready'
    OR (v_batch.status = 'preparing' AND v_batch.started_at > now() - interval '15 minutes')
    OR v_batch.attempts >= 3) THEN
    RETURN NULL;
  END IF;

  IF to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
    EXECUTE $query$
      SELECT COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets
         WHERE name = 'crm_base_url' LIMIT 1), $1
      )
    $query$ INTO base_url USING base_url;
    EXECUTE $query$
      SELECT COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets
         WHERE name = 'marketing_cron_secret' LIMIT 1), $1
      )
    $query$ INTO cron_secret USING cron_secret;
  END IF;

  IF base_url IS NULL OR cron_secret IS NULL THEN
    RAISE WARNING 'SEO index worker skipped: crm_base_url or marketing_cron_secret is missing.';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := rtrim(base_url, '/') || '/bridge/website/seo-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-marketing-cron-secret', cron_secret
    ),
    body := jsonb_build_object('task', 'daily', 'source', 'pg_cron'),
    timeout_milliseconds := 300000
  ) INTO request_id;

  RETURN request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_seo_index_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_seo_index_worker() TO service_role;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron niedostępny — harmonogram zgłoszeń SEO pominięty.';
    RETURN;
  END IF;
  FOR v_job_id IN SELECT jobid FROM cron.job WHERE jobname = 'seo-index-daily' LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;
  PERFORM cron.schedule('seo-index-daily', '3 * * * *', 'SELECT public.invoke_seo_index_worker();');
END $$;
