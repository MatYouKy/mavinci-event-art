BEGIN;

-- u527: pro forma jest opłacona, gdy na jej podstawie wystawiono fakturę — zaliczkową, VAT albo końcową. Bez wpłaty za
-- proformę firma takich faktur nie wystawia, więc wystawienie faktury jest potwierdzeniem zapłaty proformy.
--
-- Dotąd proformę opłacała tylko jedna, w pełni opłacona zaliczka o tej samej kwocie, powiązana linkiem
-- `proforma_to_advance` (20261023120000). Teraz wystarcza dowolna wystawiona (nie szkic, nie anulowana) faktura
-- zaliczkowa, VAT albo końcowa powiązana z proformą:
--   - linkiem konwersji (`invoice_source_links`: `proforma_to_advance`, `proforma_to_vat`),
--   - dawnym `proforma_converted_to_invoice_id` proformy,
--   - `related_invoice_id` faktury wskazującym proformę.
-- Data zapłaty: najwcześniejsza z faktur — wpłata zapisana na fakturze, nie później niż data jej wystawienia i nie
-- wcześniej niż data wystawienia proformy.
--
-- Proforma nadal nie jest należnością ani wpływem: dokument zostaje „proforma”, ręczna wpłata 0 (raporty, KSeF, bank i
-- księgowość pomijają proformy), zmienia się tylko stan płatności do wyświetlenia. Anulowanie albo usunięcie faktury
-- przywraca proformę do „nieopłaconej”.

CREATE OR REPLACE FUNCTION public.project_proforma_advance_payment_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_received_date date;
BEGIN
  IF NOT COALESCE(NEW.is_proforma, false) THEN RETURN NEW; END IF;

  IF NEW.status IN ('draft', 'proforma') THEN
    NEW.manual_paid_amount := 0;
    NEW.payment_status := 'unpaid';
    NEW.paid_amount := 0;
    NEW.paid_date := NULL;
    NEW.paid_at := NULL;

    -- Prawdziwa proforma nie jest aliasem dokumentu KSeF (blokuje też przekazanie wpłaty do KSeF jako drugiego wpływu).
    IF COALESCE(NEW.total_gross, 0) > 0 AND NULLIF(BTRIM(NEW.ksef_reference_number), '') IS NULL THEN
      SELECT MIN(LEAST(COALESCE(target.paid_date, target.paid_at::date, target.issue_date), target.issue_date))
      INTO v_received_date
      FROM public.invoices target
      WHERE NOT COALESCE(target.is_proforma, false)
        AND target.invoice_type IN ('advance', 'vat', 'final')
        AND target.status IN ('issued', 'sent', 'paid', 'overdue')
        AND target.issue_date IS NOT NULL
        AND target.my_company_id IS NOT DISTINCT FROM NEW.my_company_id
        AND (
          target.id IN (
            SELECT link.target_invoice_id FROM public.invoice_source_links link
            WHERE link.source_invoice_id = NEW.id AND link.link_type IN ('proforma_to_advance', 'proforma_to_vat')
          )
          OR target.id = NEW.proforma_converted_to_invoice_id
          OR target.related_invoice_id = NEW.id
        );

      IF v_received_date IS NOT NULL THEN
        v_received_date := GREATEST(v_received_date, COALESCE(NEW.issue_date, v_received_date));
        NEW.status := 'proforma';
        NEW.payment_status := 'paid';
        NEW.paid_amount := NEW.total_gross;
        NEW.paid_date := v_received_date;
        NEW.paid_at := v_received_date::timestamptz;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.payment_status, NEW.paid_amount, NEW.paid_date, NEW.paid_at)
       IS DISTINCT FROM ROW(OLD.payment_status, OLD.paid_amount, OLD.paid_date, OLD.paid_at) THEN
      -- Wizualizacja PDF odświeża się zamiast pokazywać zapamiętaną, nieopłaconą proformę.
      NEW.pdf_url := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.project_proforma_advance_payment_state()
  FROM PUBLIC, anon, authenticated;

-- Przeliczenie proform po zmianie powiązań albo faktur wystawionych na ich podstawie.
CREATE OR REPLACE FUNCTION public.refresh_proforma_advance_payment_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_source_ids uuid[] := ARRAY[]::uuid[];
  v_source_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'invoice_source_links' THEN
    IF TG_OP <> 'INSERT' THEN v_source_ids := array_append(v_source_ids, OLD.source_invoice_id); END IF;
    IF TG_OP <> 'DELETE' THEN v_source_ids := array_append(v_source_ids, NEW.source_invoice_id); END IF;
  ELSE
    -- Zmianę samej proformy liczy jej wyzwalacz BEFORE.
    IF TG_OP = 'INSERT' THEN
      IF COALESCE(NEW.is_proforma, false) THEN RETURN NULL; END IF;
    ELSIF TG_OP = 'DELETE' THEN
      IF COALESCE(OLD.is_proforma, false) THEN RETURN NULL; END IF;
    ELSE
      IF COALESCE(NEW.is_proforma, false) AND COALESCE(OLD.is_proforma, false) THEN RETURN NULL; END IF;
      IF ROW(NEW.status, NEW.invoice_type, NEW.is_proforma, NEW.issue_date, NEW.paid_date, NEW.paid_at,
             NEW.my_company_id, NEW.related_invoice_id)
         IS NOT DISTINCT FROM ROW(OLD.status, OLD.invoice_type, OLD.is_proforma, OLD.issue_date, OLD.paid_date, OLD.paid_at,
             OLD.my_company_id, OLD.related_invoice_id) THEN RETURN NULL; END IF;
    END IF;
    IF TG_OP <> 'INSERT' THEN
      v_source_ids := v_source_ids
        || ARRAY(SELECT link.source_invoice_id FROM public.invoice_source_links link WHERE link.target_invoice_id = OLD.id)
        || ARRAY(SELECT source.id FROM public.invoices source WHERE source.proforma_converted_to_invoice_id = OLD.id)
        || ARRAY[OLD.related_invoice_id];
    END IF;
    IF TG_OP <> 'DELETE' THEN
      v_source_ids := v_source_ids
        || ARRAY(SELECT link.source_invoice_id FROM public.invoice_source_links link WHERE link.target_invoice_id = NEW.id)
        || ARRAY(SELECT source.id FROM public.invoices source WHERE source.proforma_converted_to_invoice_id = NEW.id)
        || ARRAY[NEW.related_invoice_id];
    END IF;
  END IF;

  FOR v_source_id IN SELECT DISTINCT source_id FROM unnest(v_source_ids) AS ids(source_id) WHERE source_id IS NOT NULL
  LOOP
    -- Tylko stan wyświetlania proformy: brak uprawnień do niej nie może zablokować zmiany samej faktury.
    BEGIN
      UPDATE public.invoices
      SET payment_status = payment_status, updated_at = now()
      WHERE id = v_source_id AND is_proforma AND status IN ('draft', 'proforma');
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.refresh_proforma_advance_payment_state()
  FROM PUBLIC, anon, authenticated;

-- Faktura z proformy może być zaliczkowa, VAT albo końcowa; powiązanie także przez `related_invoice_id`, nowa faktura
-- i usunięcie też przeliczają proformę.
DROP TRIGGER IF EXISTS zz_refresh_proforma_payment_from_advance ON public.invoices;
CREATE TRIGGER zz_refresh_proforma_payment_from_advance
AFTER INSERT OR DELETE OR UPDATE OF status, invoice_type, is_proforma, issue_date, paid_date, paid_at, my_company_id,
  related_invoice_id
ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.refresh_proforma_advance_payment_state();

-- Jednorazowo: proformy, na podstawie których już wystawiono faktury (także sprzed 20261023120000). Proforma, której
-- nie da się zapisać (np. usunięta organizacja nabywcy), zostaje bez zmian — tylko komunikat.
DO $backfill$
DECLARE
  v_id uuid;
  v_number text;
BEGIN
  FOR v_id, v_number IN
    SELECT id, invoice_number FROM public.invoices
    WHERE is_proforma AND status IN ('draft', 'proforma')
  LOOP
    BEGIN
      UPDATE public.invoices SET payment_status = payment_status WHERE id = v_id;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Proforma % bez zmian: %', COALESCE(v_number, v_id::text), SQLERRM;
    END;
  END LOOP;
END;
$backfill$;

COMMIT;
