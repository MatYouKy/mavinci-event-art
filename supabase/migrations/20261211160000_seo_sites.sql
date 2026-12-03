-- SEO i indeksowanie dla wszystkich stron marek (u350): mavinci.pl oraz strony marek z „Moje firmy” (adres www), np.
-- eventrulers.pl i nastrojowo-event.pl. Każda domena to osobna właściwość w Google Search Console z własnym limitem ok. 10 próśb
-- o zindeksowanie dziennie — więc osobny stan zgłoszeń, harmonogram, lista dnia i analizy AI.
--
-- 1. seo_index_requests: dowolny adres https (domenę marki sprawdza serwer CRM), kolumna `site` (domena bez „www.”, liczona z adresu).
-- 2. seo_index_settings: jeden wiersz na domenę (`site`); wiersz dodaje osoba z edycją strony przy pierwszej zmianie harmonogramu.
-- 3. seo_index_batches: lista dnia na domenę — klucz (site, day).
-- 4. seo_ai_reports: domena analizy (`site`; dotychczasowe — mavinci.pl).
-- 5. invoke_seo_index_worker: każda domena z włączonym harmonogramem osobno (od swojej godziny do 20:00, dopóki na dziś nie ma
--    gotowej listy; najwyżej 3 próby) — osobne wywołanie `/bridge/website/seo-worker` z `site`.

-- 1. Adresy wszystkich stron marek ---------------------------------------------------------------------------------------------

ALTER TABLE public.seo_index_requests DROP CONSTRAINT IF EXISTS seo_index_requests_url_check;
ALTER TABLE public.seo_index_requests ADD CONSTRAINT seo_index_requests_url_check CHECK (
  url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(/\S*)?$' AND char_length(url) <= 500);

ALTER TABLE public.seo_index_requests
  ADD COLUMN IF NOT EXISTS site text GENERATED ALWAYS AS (regexp_replace(lower(substring(url FROM '^https://([^/?#]+)')), '^www\.', '')) STORED;

CREATE INDEX IF NOT EXISTS seo_index_requests_site_idx ON public.seo_index_requests (site);

COMMENT ON COLUMN public.seo_index_requests.site IS 'Domena strony marki bez „www.” (z adresu).';

-- 2. Harmonogram na domenę ------------------------------------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'seo_index_settings' AND column_name = 'id') THEN
    ALTER TABLE public.seo_index_settings ADD COLUMN IF NOT EXISTS site text;
    UPDATE public.seo_index_settings SET site = 'mavinci.pl' WHERE site IS NULL;
    ALTER TABLE public.seo_index_settings ALTER COLUMN site SET NOT NULL;
    ALTER TABLE public.seo_index_settings DROP CONSTRAINT IF EXISTS seo_index_settings_pkey;
    ALTER TABLE public.seo_index_settings DROP CONSTRAINT IF EXISTS seo_index_settings_single;
    ALTER TABLE public.seo_index_settings DROP COLUMN id;
    ALTER TABLE public.seo_index_settings ADD CONSTRAINT seo_index_settings_pkey PRIMARY KEY (site);
  END IF;
END $$;

ALTER TABLE public.seo_index_settings DROP CONSTRAINT IF EXISTS seo_index_settings_site_check;
ALTER TABLE public.seo_index_settings ADD CONSTRAINT seo_index_settings_site_check
  CHECK (site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' AND char_length(site) <= 100);

CREATE OR REPLACE FUNCTION public.seo_index_settings_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.site := lower(NEW.site);
  NEW.updated_at := now();
  NEW.updated_by := coalesce(public.current_crm_employee_id(), NEW.updated_by);
  NEW.notify_employee_ids := ARRAY(
    SELECT DISTINCT x FROM unnest(coalesce(NEW.notify_employee_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL ORDER BY x);
  RETURN NEW;
END;
$function$;

DROP POLICY IF EXISTS seo_index_settings_insert ON public.seo_index_settings;
CREATE POLICY seo_index_settings_insert ON public.seo_index_settings FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_website());

GRANT SELECT, INSERT, UPDATE ON public.seo_index_settings TO authenticated;

-- 3. Lista dnia na domenę -------------------------------------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'seo_index_batches' AND column_name = 'site') THEN
    ALTER TABLE public.seo_index_batches ADD COLUMN site text;
    UPDATE public.seo_index_batches SET site = 'mavinci.pl' WHERE site IS NULL;
    ALTER TABLE public.seo_index_batches ALTER COLUMN site SET NOT NULL;
    ALTER TABLE public.seo_index_batches DROP CONSTRAINT IF EXISTS seo_index_batches_pkey;
    ALTER TABLE public.seo_index_batches ADD CONSTRAINT seo_index_batches_pkey PRIMARY KEY (site, day);
  END IF;
END $$;

ALTER TABLE public.seo_index_batches DROP CONSTRAINT IF EXISTS seo_index_batches_site_check;
ALTER TABLE public.seo_index_batches ADD CONSTRAINT seo_index_batches_site_check
  CHECK (site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' AND char_length(site) <= 100);

-- 4. Analizy AI na domenę -------------------------------------------------------------------------------------------------------

ALTER TABLE public.seo_ai_reports ADD COLUMN IF NOT EXISTS site text NOT NULL DEFAULT 'mavinci.pl';
ALTER TABLE public.seo_ai_reports DROP CONSTRAINT IF EXISTS seo_ai_reports_site_check;
ALTER TABLE public.seo_ai_reports ADD CONSTRAINT seo_ai_reports_site_check
  CHECK (site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' AND char_length(site) <= 100);
CREATE INDEX IF NOT EXISTS seo_ai_reports_site_created_idx ON public.seo_ai_reports (site, created_at DESC);

-- 5. Harmonogram: każda domena osobno ------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.invoke_seo_index_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_local timestamp := now() AT TIME ZONE 'Europe/Warsaw';
  v_site text;
  base_url text := NULLIF(current_setting('app.settings.crm_base_url', true), '');
  cron_secret text := NULLIF(current_setting('app.settings.marketing_cron_secret', true), '');
  v_calls bigint := 0;
BEGIN
  IF extract(hour FROM v_local) >= 20 THEN
    RETURN 0;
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

  -- Od godziny z harmonogramu domeny; gdy serwer nie odpowiedział albo lista się nie udała — kolejne próby co godzinę.
  FOR v_site IN
    SELECT s.site FROM public.seo_index_settings s
    WHERE s.enabled AND extract(hour FROM v_local) >= s.send_hour
      AND NOT EXISTS (
        SELECT 1 FROM public.seo_index_batches b
        WHERE b.site = s.site AND b.day = v_local::date
          AND (b.status = 'ready'
            OR (b.status = 'preparing' AND b.started_at > now() - interval '15 minutes')
            OR b.attempts >= 3))
    ORDER BY s.site
  LOOP
    IF base_url IS NULL OR cron_secret IS NULL THEN
      RAISE WARNING 'SEO index worker skipped: crm_base_url or marketing_cron_secret is missing.';
      RETURN 0;
    END IF;
    PERFORM net.http_post(
      url := rtrim(base_url, '/') || '/bridge/website/seo-worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-marketing-cron-secret', cron_secret
      ),
      body := jsonb_build_object('task', 'daily', 'site', v_site, 'source', 'pg_cron'),
      timeout_milliseconds := 300000
    );
    v_calls := v_calls + 1;
  END LOOP;

  RETURN v_calls;
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_seo_index_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_seo_index_worker() TO service_role;
