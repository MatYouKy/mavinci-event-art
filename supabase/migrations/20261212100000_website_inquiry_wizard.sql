-- Kreator zapytania na stronie WWW i asystent widełek (u352).
--
-- 1. website_inquiry_estimates — szacunki widełek z kreatora. AI wybiera wyłącznie produkty z katalogu i ilości, kwoty liczy
--    serwer CRM z cen katalogowych (price_net). Wiersz zapisuje dane wydarzenia bez danych osobowych (rodzaj, termin, miejscowość,
--    liczba gości, zakres), wynik, czy widełki pokazano klientowi i powiązanie z wysłanym zapytaniem. Zapis i odczyt — wyłącznie
--    serwer CRM (service_role); w CRM widełki są widoczne w zapytaniu (inquiry_details.web_estimate).
-- 2. website_inquiry_attempts — limity kreatora (szacunek, wysłanie) po skrócie adresu (HMAC dnia), bez adresu IP.
-- 3. inquiry_sla_settings.web_estimate_enabled — „Asystent widełek na stronie WWW” w ustawieniach SLA lejka (domyślnie włączony).
-- 4. website_intake_details(meta) + ensure_intake_inquiry — zapytanie z formularza dostaje od razu w polach: termin, liczbę gości,
--    miejsce, zakres, preferowany kontakt, kanał „strona” z podstroną wejścia i źródłem wizyty oraz szacunek widełek z serwera.
--    Dotyczy też starszych briefów (konferencje, wieczory tematyczne). Klucze zapisane przez formularz mają pierwszeństwo.
-- 5. Sprzątanie: szacunki bez wysłanego zapytania po 30 dniach, próby po 2 dniach (pg_cron, codziennie).

CREATE TABLE IF NOT EXISTS public.website_inquiry_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  client_hash text NOT NULL CHECK (client_hash ~ '^[0-9a-f]{64}$'),
  input_hash text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object' AND octet_length(input::text) <= 4000),
  status text NOT NULL CHECK (status IN ('ok', 'no_basis')),
  cached boolean NOT NULL DEFAULT false,
  min_net numeric(12,2) CHECK (min_net IS NULL OR min_net >= 0),
  max_net numeric(12,2) CHECK (max_net IS NULL OR (min_net IS NOT NULL AND max_net >= min_net)),
  shown_to_client boolean NOT NULL DEFAULT false,
  summary text CHECK (summary IS NULL OR char_length(summary) <= 1200),
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array' AND octet_length(items::text) <= 16000),
  notes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(notes) = 'array' AND octet_length(notes::text) <= 4000),
  model text CHECK (model IS NULL OR char_length(model) <= 80),
  contact_message_id uuid REFERENCES public.contact_messages(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS website_inquiry_estimates_input_idx ON public.website_inquiry_estimates (input_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS website_inquiry_estimates_created_idx ON public.website_inquiry_estimates (created_at DESC) WHERE NOT cached;
CREATE INDEX IF NOT EXISTS website_inquiry_estimates_message_idx ON public.website_inquiry_estimates (contact_message_id) WHERE contact_message_id IS NOT NULL;
ALTER TABLE public.website_inquiry_estimates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_inquiry_estimates FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.website_inquiry_estimates TO service_role;

CREATE TABLE IF NOT EXISTS public.website_inquiry_attempts (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  client_hash text NOT NULL CHECK (client_hash ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('estimate', 'submit'))
);
CREATE INDEX IF NOT EXISTS website_inquiry_attempts_client_idx ON public.website_inquiry_attempts (client_hash, kind, created_at DESC);
ALTER TABLE public.website_inquiry_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_inquiry_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.website_inquiry_attempts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.website_inquiry_attempts_id_seq TO service_role;

ALTER TABLE public.inquiry_sla_settings ADD COLUMN IF NOT EXISTS web_estimate_enabled boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.website_intake_details(p_meta jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  meta jsonb := CASE WHEN jsonb_typeof(p_meta) = 'object' THEN p_meta ELSE '{}'::jsonb END;
  result jsonb := '{}'::jsonb;
  value text;
  guests integer;
  scope_text text;
  utm jsonb := '{}'::jsonb;
  utm_key text;
  estimate public.website_inquiry_estimates%ROWTYPE;
BEGIN
  value := btrim(coalesce(meta->>'event_date', ''));
  IF value ~ '^\d{4}-\d{2}-\d{2}$' THEN
    BEGIN
      result := result || jsonb_build_object('termin', to_char(value::date, 'YYYY-MM-DD'));
    EXCEPTION WHEN others THEN
      NULL;
    END;
  END IF;

  value := btrim(coalesce(meta->>'participants', meta->>'guest_count', ''));
  IF value ~ '^[0-9]{1,6}$' THEN
    guests := value::integer;
    IF guests BETWEEN 1 AND 100000 THEN result := result || jsonb_build_object('guest_count', guests); END IF;
  END IF;

  value := left(btrim(coalesce(nullif(btrim(meta->>'location_text'), ''), meta->>'city', '')), 200);
  IF value <> '' THEN result := result || jsonb_build_object('location_text', value); END IF;

  IF nullif(btrim(meta->>'scope_text'), '') IS NOT NULL THEN
    scope_text := left(btrim(meta->>'scope_text'), 500);
  ELSIF jsonb_typeof(meta->'technical_scope') = 'array' THEN
    SELECT left(string_agg(btrim(item), ', '), 500) INTO scope_text
    FROM jsonb_array_elements_text(meta->'technical_scope') AS item
    WHERE btrim(item) <> '';
  END IF;
  IF coalesce(scope_text, '') <> '' THEN result := result || jsonb_build_object('scope', scope_text); END IF;

  value := left(btrim(coalesce(meta->>'venue', '')), 200);
  IF value <> '' THEN result := result || jsonb_build_object('venue_text', value); END IF;
  value := left(btrim(coalesce(meta->>'preferred_contact', '')), 200);
  IF value <> '' THEN result := result || jsonb_build_object('preferred_contact', value); END IF;
  value := left(btrim(coalesce(meta->>'landing_page', '')), 300);
  IF value ~ '^/' THEN result := result || jsonb_build_object('landing_page', value); END IF;
  value := left(lower(btrim(coalesce(meta->>'referrer_host', ''))), 120);
  IF value ~ '^[a-z0-9.-]+$' THEN result := result || jsonb_build_object('referrer_host', value); END IF;
  IF jsonb_typeof(meta->'utm') = 'object' THEN
    FOREACH utm_key IN ARRAY ARRAY['source', 'medium', 'campaign', 'term', 'content'] LOOP
      value := left(btrim(coalesce(meta->'utm'->>utm_key, '')), 100);
      IF value <> '' THEN utm := utm || jsonb_build_object(utm_key, value); END IF;
    END LOOP;
    IF utm <> '{}'::jsonb THEN result := result || jsonb_build_object('utm', utm); END IF;
  END IF;
  IF coalesce(meta->>'wizard', '') <> '' THEN
    result := result || jsonb_build_object('channel', 'website', 'intake_form', 'wizard');
  END IF;

  IF coalesce(meta->>'estimate_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO estimate FROM public.website_inquiry_estimates WHERE id = (meta->>'estimate_id')::uuid;
    IF FOUND THEN
      result := result || jsonb_build_object('web_estimate', jsonb_strip_nulls(jsonb_build_object(
        'id', estimate.id, 'status', estimate.status, 'min_net', estimate.min_net, 'max_net', estimate.max_net,
        'shown_to_client', estimate.shown_to_client, 'summary', estimate.summary, 'items', estimate.items,
        'notes', estimate.notes, 'model', estimate.model, 'created_at', estimate.created_at,
        'client_feedback', CASE WHEN meta->>'estimate_feedback' IN ('ok', 'lower', 'discuss') THEN meta->>'estimate_feedback' END)));
    END IF;
  END IF;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.website_intake_details(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.website_intake_details(jsonb) TO service_role;

-- Zapytanie z formularza (contact_form): uzupełnienie briefu z kreatora; reszta funkcji bez zmian.
CREATE OR REPLACE FUNCTION public.ensure_intake_inquiry(p_kind text, p_source uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  source_data jsonb; source_name text; source_slug text; details jsonb; inquiry_title text; inquiry_body text;
  existing public.tasks%ROWTYPE; result uuid; lock_key text;
BEGIN
  SELECT inquiry_id INTO result FROM public.inquiry_intake_reviews WHERE source_kind=p_kind AND source_id=p_source AND status='linked'; IF result IS NOT NULL THEN RETURN result; END IF;
  IF coalesce(current_setting('mavinci.resolve_intake',true),'')<>'yes' AND EXISTS(SELECT 1 FROM public.inquiry_intake_reviews WHERE source_kind=p_kind AND source_id=p_source AND status IN ('pending','ignored')) THEN RETURN NULL; END IF;
  IF p_kind='contact_form' THEN
    SELECT to_jsonb(m) INTO STRICT source_data FROM public.contact_messages m WHERE m.id=p_source;
    IF source_data->>'category'='team_join' AND coalesce(current_setting('mavinci.resolve_intake',true),'')<>'yes' THEN
      INSERT INTO public.inquiry_intake_reviews(source_kind,source_id,status,reason) VALUES(p_kind,p_source,'ignored','Zgłoszenie do zespołu — pozostaje w wiadomościach') ON CONFLICT DO NOTHING; RETURN NULL; END IF;
    lock_key:='contact_form:'||p_source;
    details:=jsonb_strip_nulls(jsonb_build_object('source_kind','contact_form','source_message_type','contact_form',
      'source_message_id',p_source,'source_message_date',source_data->>'created_at',
      'source_message_content',source_data->>'message','source_page',source_data->>'source_page',
      'event_type',source_data#>>'{intake_metadata,event_type}','location_text',source_data#>>'{intake_metadata,location_text}','category',source_data->>'category','subject',source_data->>'subject','client_text',source_data->>'name',
      'client_email',source_data->>'email','client_phone',source_data->>'phone','client_company',source_data->>'company'));
    -- Kreator na stronie (u352) i starsze briefy: termin, liczba gości, miejsce, zakres, kanał i szacunek widełek z serwera.
    -- Klucze z formularza mają pierwszeństwo przed uzupełnieniem (prawy operand ||).
    details:=public.website_intake_details(source_data->'intake_metadata')||details;
    inquiry_title:='Zapytanie: '||coalesce(nullif(btrim(source_data->>'subject'),''),nullif(btrim(source_data->>'name'),''),'formularz WWW');
    inquiry_body:=concat_ws(E'\n','Źródło: formularz '||coalesce(nullif(source_data->>'source_page',''),'mavinci.pl'),
      'Nadawca: '||(source_data->>'name'),'Firma: '||(source_data->>'company'),
      'E-mail: '||(source_data->>'email'),'Telefon: '||(source_data->>'phone'),'',source_data->>'message');
  ELSIF p_kind='webhook' THEN
    SELECT to_jsonb(e),s.name,s.slug INTO STRICT source_data,source_name,source_slug
      FROM public.inbound_events e JOIN public.webhook_sources s ON s.id=e.source_id WHERE e.id=p_source;
    -- Dedupe uses the provider's stable key, also after an old failed delivery
    -- deleted/recreated the inbound row. Never infer identity from e-mail/title.
    lock_key:='webhook:'||(source_data->>'source_id')||':'||(source_data->>'external_event_id');
    details:=jsonb_strip_nulls(jsonb_build_object('source_kind','webhook','inbound_event_id',p_source,
      'external_event_id',source_data->>'external_event_id','source_id',source_data->>'source_id',
      'source_name',source_name,'source_slug',source_slug,'event_type',source_data->>'event_type',
      'event_time',source_data->>'event_time','source_message_date',source_data->>'created_at',
      'source_message_content',source_data->>'body','detail_url',source_data->>'detail_url',
      'client_text',coalesce(source_data#>>'{metadata,name}',source_data#>>'{metadata,client_name}'),
      'client_email',source_data#>>'{metadata,email}','client_phone',source_data#>>'{metadata,phone}',
      'client_company',coalesce(source_data#>>'{metadata,company}',source_data#>>'{metadata,client_company}'),
      'location_text',coalesce(source_data#>>'{metadata,location}',source_data#>>'{metadata,city}'),'termin',source_data#>>'{metadata,event_date}','scope',source_data#>>'{metadata,event_type}','metadata',source_data->'metadata'));
    inquiry_title:='Zapytanie: '||coalesce(nullif(source_data->>'title',''),source_name,'webhook');
    inquiry_body:=concat_ws(E'\n','Źródło: '||source_name,'Typ zdarzenia: '||(source_data->>'event_type'),
      'Nadawca: '||(details->>'client_text'),'E-mail: '||(details->>'client_email'),
      'Telefon: '||(details->>'client_phone'),'',coalesce(nullif(source_data->>'body',''),source_data->>'title'));
  ELSE RAISE EXCEPTION 'Nieobsługiwane źródło zapytania'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(lock_key,18150000));
  SELECT t.* INTO existing FROM public.tasks t WHERE
    (p_kind='contact_form' AND t.inquiry_details->>'source_message_id'=p_source::text
      AND (t.inquiry_details->>'source_kind'='contact_form' OR t.inquiry_details->>'source_message_type'='contact_form'))
    OR (p_kind='webhook' AND t.inquiry_details->>'source_kind'='webhook' AND
      (t.inquiry_details->>'inbound_event_id'=p_source::text OR
        (t.inquiry_details->>'source_id'=source_data->>'source_id'
          AND t.inquiry_details->>'external_event_id'=source_data->>'external_event_id')))
    ORDER BY t.is_inquiry DESC NULLS LAST,t.created_at,t.id LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    -- Preserve existing ownership, decisions, IDs and related work. Do not
    -- reopen a completed task as a new sale or merge ambiguous historical rows.
    IF existing.is_inquiry IS DISTINCT FROM true OR existing.inquiry_stage IS NULL THEN
      UPDATE public.tasks SET is_inquiry=true,
        inquiry_details=details||coalesce(existing.inquiry_details,'{}'::jsonb),
        inquiry_stage=coalesce(existing.inquiry_stage,CASE
          WHEN existing.status::text='cancelled' THEN 'lost'
          WHEN existing.status::text='completed' OR existing.board_column='completed' THEN 'won'
          WHEN existing.board_column='review' THEN 'qualified'
          WHEN existing.status::text='in_progress' OR existing.board_column='in_progress' THEN 'contacted'
          ELSE 'new' END),
        lost_reason=CASE WHEN existing.status::text='cancelled' THEN coalesce(nullif(btrim(existing.lost_reason),''),'Zamknięte przed uporządkowaniem źródeł') ELSE existing.lost_reason END
        WHERE id=existing.id;
    END IF;
    RETURN existing.id;
  END IF;

  INSERT INTO public.tasks(title,description,priority,status,board_column,order_index,
    created_by,is_private,is_inquiry,inquiry_stage,inquiry_owner_id,inquiry_details)
    VALUES(left(inquiry_title,500),left(inquiry_body,10000),'urgent','todo','todo',0,
      NULL,false,true,'new',NULL,details||jsonb_build_object('intake_version',2)) RETURNING id INTO result;
  RETURN result;
END;
$function$
;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron niedostępny — sprzątanie szacunków kreatora pominięte.';
    RETURN;
  END IF;
  FOR v_job_id IN SELECT jobid FROM cron.job WHERE jobname = 'website-inquiry-cleanup' LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;
  PERFORM cron.schedule('website-inquiry-cleanup', '41 3 * * *',
    $job$DELETE FROM public.website_inquiry_estimates WHERE contact_message_id IS NULL AND created_at < now() - interval '30 days';
DELETE FROM public.website_inquiry_attempts WHERE created_at < now() - interval '2 days';$job$);
END $$;
