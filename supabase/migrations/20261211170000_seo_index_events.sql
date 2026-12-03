-- SEO i indeksowanie → dziennik harmonogramu i zakończenie indeksowania (u351).
--
-- 1. seo_index_events — dziennik każdej strony marki: zgłoszenia w Google (kto, kiedy; cofnięcia), strona w indeksie, błąd
--    strony (co się stało — blokada, kopia innej strony, błąd pobrania po zgłoszeniu, brak indeksu mimo 3 zgłoszeń; `resolved_at`
--    — problem ustąpił), błąd sprawdzania w Google (harmonogram idzie dalej), nieudana lista dnia, zmiana fazy harmonogramu.
--    Odczyt — pracownicy CRM; zapis — wyłącznie serwer CRM (service_role).
-- 2. seo_index_settings.phase — faza harmonogramu domeny: active (są strony do zgłoszenia), submitted (wszystko zgłoszone, czekamy
--    na Google), done (indeksowanie zakończone — strony w indeksie albo opisane błędy; harmonogram czuwa i wraca sam przy nowych
--    lub zmienionych stronach). Zmianę fazy ustawia serwer i wysyła powiadomienie.

CREATE TABLE IF NOT EXISTS public.seo_index_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site text NOT NULL,
  url text,
  kind text NOT NULL,
  message text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  resolved_at timestamptz,
  CONSTRAINT seo_index_events_site_check
    CHECK (site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' AND char_length(site) <= 100),
  CONSTRAINT seo_index_events_url_check CHECK (url IS NULL OR (url ~ '^https://\S+$' AND char_length(url) <= 500)),
  CONSTRAINT seo_index_events_kind_check CHECK (kind IN (
    'request', 'request_undo', 'indexed', 'page_error', 'page_fixed', 'inspect_error', 'batch_failed', 'phase')),
  CONSTRAINT seo_index_events_message_check CHECK (char_length(message) <= 1000),
  CONSTRAINT seo_index_events_details_check CHECK (jsonb_typeof(details) = 'object' AND pg_column_size(details) <= 8192)
);

CREATE INDEX IF NOT EXISTS seo_index_events_site_created_idx ON public.seo_index_events (site, created_at DESC);
CREATE INDEX IF NOT EXISTS seo_index_events_open_errors_idx ON public.seo_index_events (site, url)
  WHERE kind = 'page_error' AND resolved_at IS NULL;

ALTER TABLE public.seo_index_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_index_events_read ON public.seo_index_events;
CREATE POLICY seo_index_events_read ON public.seo_index_events FOR SELECT TO authenticated
  USING (public.current_crm_employee_id() IS NOT NULL);

REVOKE ALL ON public.seo_index_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seo_index_events TO authenticated;
GRANT ALL ON public.seo_index_events TO service_role;

COMMENT ON TABLE public.seo_index_events IS 'SEO i indeksowanie: dziennik zgłoszeń, błędów i faz harmonogramu stron marek (zapis — serwer CRM).';

ALTER TABLE public.seo_index_settings
  ADD COLUMN IF NOT EXISTS phase text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS phase_at timestamptz;

ALTER TABLE public.seo_index_settings DROP CONSTRAINT IF EXISTS seo_index_settings_phase_check;
ALTER TABLE public.seo_index_settings ADD CONSTRAINT seo_index_settings_phase_check CHECK (phase IN ('active', 'submitted', 'done'));
