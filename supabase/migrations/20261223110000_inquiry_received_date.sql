-- „Wpłynęło” w lejku zapytań (u536): data wiadomości klienta w `tasks.inquiry_details.source_message_date`.
-- Formularze i webhooki już ją zapisują. Zapytania z poczty (AI i „utwórz z wiadomości”) dostają ją z `received_emails`:
-- wyzwalacz uzupełnia nowe zapytania, a jednorazowa aktualizacja — istniejące.
-- Odczyt: `src/lib/CRM/inquiries/inquiryIntake.ts` (strona, Mac przez `native/inquiries.ts`, mobile).

CREATE OR REPLACE FUNCTION private.inquiry_fill_source_message_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE received timestamptz;
BEGIN
  IF NEW.is_inquiry IS NOT TRUE OR NEW.inquiry_details IS NULL
     OR NEW.inquiry_details ? 'source_message_date'
     OR coalesce(NEW.inquiry_details->>'received_email_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN NEW;
  END IF;
  SELECT e.received_date INTO received FROM public.received_emails e
   WHERE e.id = (NEW.inquiry_details->>'received_email_id')::uuid;
  IF received IS NOT NULL THEN
    NEW.inquiry_details := NEW.inquiry_details || jsonb_build_object('source_message_date', received);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.inquiry_fill_source_message_date() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS inquiry_fill_source_message_date ON public.tasks;
CREATE TRIGGER inquiry_fill_source_message_date
  BEFORE INSERT OR UPDATE OF inquiry_details ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.inquiry_fill_source_message_date();

-- Istniejące zapytania z poczty bez daty wiadomości. Wyzwalacze tabeli wyłączone na czas tej jednej aktualizacji:
-- uzupełnienie daty nie jest zmianą sprzedażową (bez `updated_at`, rewizji briefu, strażników zespołu).
ALTER TABLE public.tasks DISABLE TRIGGER USER;
UPDATE public.tasks t
   SET inquiry_details = t.inquiry_details || jsonb_build_object('source_message_date', e.received_date)
  FROM public.received_emails e
 WHERE t.is_inquiry
   AND NOT (t.inquiry_details ? 'source_message_date')
   AND coalesce(t.inquiry_details->>'received_email_id', '') ~ '^[0-9a-fA-F-]{36}$'
   AND e.id = (t.inquiry_details->>'received_email_id')::uuid
   AND e.received_date IS NOT NULL;

ALTER TABLE public.tasks ENABLE TRIGGER USER;
