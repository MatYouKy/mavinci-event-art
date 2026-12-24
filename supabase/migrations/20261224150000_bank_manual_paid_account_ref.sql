-- Uzgodnienie wyciągów (u545): dokumenty spoza KSeF oznaczone ręcznie jako „opłacone” można powiązać z przelewem,
-- numer konta u sprzedawcy przy dokumencie (np. Google Ads 970-187-1913) i podpowiedzi „Dlaczego bez dokumentu”.
--
-- 1. `external_invoices.seller_account_ref` — numer konta / klienta u sprzedawcy z tytułu płatności. Uzupełnia się sam przy
--    powiązaniu płatności (Google Ads: „GOOGLE *ADS 9701871913” → 970-187-1913), można go też wpisać przy dokumencie.
-- 2. `match_bank_transaction_to_document` — dla dokumentu spoza KSeF saldo do powiązania = kwota − przelewy z wyciągu;
--    ręczne „opłacony” (`manual_paid_amount`) ustępuje przelewowi (jak przy fakturach KSeF). Wcześniej dokument oznaczony
--    ręcznie jako opłacony był „już rozliczony” i nie dało się do niego dopiąć przelewu.
-- 3. `get_bank_match_candidates` — dokumenty spoza KSeF z kwotą do rozliczenia przelewami; dokument z numerem konta z tytułu
--    płatności na górze listy.
-- 4. `get_bank_unmatched_reasons` — nowe fakty: `party_manual` (dokument kontrahenta oznaczony ręcznie, bez przelewu) i
--    `account_doc` (dokument z numerem konta z tytułu płatności — także faktura zbiorcza za kilka płatności).
-- 5. Uzupełnienie numeru konta Google Ads w dokumentach już powiązanych z płatnościami „GOOGLE *ADS …”.
--
-- Opis: docs/bank-reconciliation.md → „Powiązania: rodzaj i uzasadnienie (u545)”.
-- Zabezpieczenie: funkcje są podmieniane tylko na wersjach, na których powstała ta migracja (albo już tych — ponowne uruchomienie).

DO $guard$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('match_bank_transaction_to_document', ARRAY['f088e82eb2fae695cc584c7e8d35eb5f', '0ec23a229ae68f00840e8c14f73ed455']),
    ('get_bank_match_candidates', ARRAY['8ac586cc260efa887da19af438e7cc67', '3ceb9e4d39621a2a24ba557dca81d254']),
    ('get_bank_unmatched_reasons', ARRAY['2b715755c6d034ac9a7b4f2c286c2c42', 'e5e20719fbf6a9bb5bdb128b5c3f598c'])
  ) AS t(name, allowed) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name AND md5(p.prosrc) = ANY (r.allowed)
    ) THEN
      RAISE EXCEPTION 'Funkcja public.% różni się od wersji, na której powstała ta migracja — przerwano bez zmian.', r.name;
    END IF;
  END LOOP;
END $guard$;

ALTER TABLE public.external_invoices ADD COLUMN IF NOT EXISTS seller_account_ref text;
COMMENT ON COLUMN public.external_invoices.seller_account_ref IS
  'Numer konta / klienta u sprzedawcy z tytułu płatności (np. Google Ads 970-187-1913) — podpowiedź dokumentu w uzgodnieniu wyciągów (u545).';

-- Numer konta u sprzedawcy z tytułu płatności kartą: Google Ads „GOOGLE *ADS 9701871913” → „970-187-1913”.
CREATE OR REPLACE FUNCTION private.bank_account_ref_from_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE WHEN m IS NOT NULL THEN substr(m, 1, 3) || '-' || substr(m, 4, 3) || '-' || substr(m, 7, 4) END
  FROM (SELECT substring(upper(coalesce(p_text, '')) FROM 'GOOGLE\s*\*\s*ADS\s*([0-9]{10})') AS m) x;
$function$;
REVOKE ALL ON FUNCTION private.bank_account_ref_from_text(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.match_bank_transaction_to_document(p_transaction_id uuid, p_document_source text, p_document_id uuid, p_amount numeric DEFAULT NULL::numeric, p_confidence numeric DEFAULT NULL::numeric, p_match_method text DEFAULT 'manual'::text, p_match_reasons text[] DEFAULT ARRAY[]::text[])
 RETURNS bank_transaction_invoice_matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_bt public.bank_transactions%ROWTYPE;
  v_company_id uuid;
  v_available numeric(14,2);
  v_due numeric(14,2);
  v_paid numeric(14,2);
  v_outstanding numeric(14,2);
  v_allocate numeric(14,2);
  v_target_company uuid;
  v_target_currency text;
  v_expected_direction text;
  v_document_active boolean := true;
  v_raw_amount numeric(14,2);
  v_existing_match_id uuid;
  v_ksef_status text;
  v_ksef_payment_date date;
  v_ledger numeric(14,2);
  v_manual numeric(14,2) := 0;
  v_account_ref text;
  v_excess numeric(14,2);
  v_remaining numeric(14,2);
  v_payment record;
  v_reasons text[] := COALESCE(p_match_reasons, ARRAY[]::text[]);
  v_result public.bank_transaction_invoice_matches%ROWTYPE;
BEGIN
  IF p_document_source NOT IN ('invoice', 'ksef', 'external') THEN
    RAISE EXCEPTION 'Nieobslugiwane zrodlo dokumentu';
  END IF;
  IF p_match_method NOT IN ('automatic', 'manual', 'legacy') THEN
    RAISE EXCEPTION 'Nieobslugiwany sposob dopasowania';
  END IF;
  IF p_match_method = 'automatic' AND COALESCE(p_confidence, 0) < 0.90 THEN
    RAISE EXCEPTION 'Automatyczne dopasowanie ma zbyt niska pewnosc';
  END IF;

  SELECT bt.*
  INTO v_bt
  FROM public.bank_transactions bt
  WHERE bt.id = p_transaction_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono transakcji'; END IF;

  SELECT bs.my_company_id INTO v_company_id
  FROM public.bank_statements bs WHERE bs.id = v_bt.statement_id;

  IF auth.role() <> 'service_role' AND NOT (
    public.finance_company_manageable(v_company_id)
  ) THEN
    RAISE EXCEPTION 'Brak uprawnien do dopasowania platnosci' USING ERRCODE = '42501';
  END IF;

  SELECT ABS(v_bt.amount) - COALESCE(SUM(m.amount), 0)
  INTO v_available
  FROM public.bank_transaction_invoice_matches m
  WHERE m.bank_transaction_id = p_transaction_id;
  v_available := ROUND(COALESCE(v_available, ABS(v_bt.amount)), 2);
  IF v_available <= 0.009 THEN RAISE EXCEPTION 'Transakcja jest juz w calosci rozliczona'; END IF;

  IF p_document_source = 'invoice' THEN
    SELECT i.my_company_id, UPPER(COALESCE(i.currency_code, 'PLN')), i.total_gross,
           CASE WHEN i.invoice_type = 'corrective' AND i.total_gross < 0 THEN 'debit' ELSE 'credit' END,
           i.status NOT IN ('draft', 'cancelled', 'proforma') AND i.invoice_type <> 'proforma',
           COALESCE(i.paid_amount, 0)
    INTO v_target_company, v_target_currency, v_raw_amount, v_expected_direction, v_document_active, v_paid
    FROM public.invoices i WHERE i.id = p_document_id FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM public.ksef_invoices ki
      WHERE ki.invoice_id = p_document_id AND NULLIF(ki.ksef_reference_number, '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Dokument ma reprezentacje KSeF; wybierz dokument KSeF';
    END IF;
    v_due := public.bank_document_due_amount(p_document_id, NULL, NULL);
  ELSIF p_document_source = 'ksef' THEN
    SELECT ki.my_company_id, UPPER(COALESCE(ki.currency, 'PLN')),
           COALESCE(ki.amount_to_pay_gross, ki.gross_amount, 0),
           CASE
             WHEN ki.invoice_type::text = 'issued' AND COALESCE(ki.amount_to_pay_gross, ki.gross_amount, 0) >= 0 THEN 'credit'
             WHEN ki.invoice_type::text = 'issued' THEN 'debit'
             WHEN COALESCE(ki.amount_to_pay_gross, ki.gross_amount, 0) >= 0 THEN 'debit'
             ELSE 'credit'
           END,
           ki.sync_status::text <> 'error'
             AND NOT (
               ki.payment_status = 'partially_paid'
               AND COALESCE((SELECT SUM(kp.amount) FROM public.ksef_invoice_payments kp WHERE kp.ksef_invoice_id = ki.id), 0) <= 0
             ),
           ki.payment_status,
           ki.payment_date
    INTO v_target_company, v_target_currency, v_raw_amount, v_expected_direction, v_document_active, v_ksef_status, v_ksef_payment_date
    FROM public.ksef_invoices ki WHERE ki.id = p_document_id FOR UPDATE;
    v_due := public.bank_document_due_amount(NULL, p_document_id, NULL);
    -- Saldo do powiązania: kwota do zapłaty minus to, co już potwierdzają przelewy z wyciągu (wpisy historii wpłat z
    -- powiązaniem bankowym — także przelewy faktury CRM tej sprzedaży). Ręczne oznaczenie zapłaty nie blokuje przelewu.
    SELECT COALESCE(SUM(kp.amount), 0),
           COALESCE(SUM(kp.amount) FILTER (WHERE kp.bank_match_id IS NOT NULL), 0)
    INTO v_ledger, v_paid
    FROM public.ksef_invoice_payments kp
    WHERE kp.ksef_invoice_id = p_document_id;
  ELSE
    SELECT ei.my_company_id, UPPER(COALESCE(ei.currency, 'PLN')), COALESCE(ei.amount_gross, 0),
           CASE WHEN COALESCE(ei.amount_gross, 0) >= 0 THEN 'debit' ELSE 'credit' END,
           ei.payment_status <> 'cancelled' AND NOT ei.payment_amount_needs_review,
           COALESCE(ei.manual_paid_amount, 0), ei.seller_account_ref
    INTO v_target_company, v_target_currency, v_raw_amount, v_expected_direction, v_document_active, v_manual, v_account_ref
    FROM public.external_invoices ei WHERE ei.id = p_document_id FOR UPDATE;
    v_due := public.bank_document_due_amount(NULL, NULL, p_document_id);
    -- Saldo do powiązania (u545): kwota dokumentu minus przelewy z wyciągu. Ręczne oznaczenie „opłacony” nie blokuje
    -- przelewu — ustępuje mu niżej (jak przy fakturach KSeF).
    SELECT COALESCE(SUM(COALESCE(m.document_amount, m.amount)), 0) INTO v_paid
    FROM public.bank_transaction_invoice_matches m WHERE m.external_invoice_id = p_document_id;
  END IF;

  IF v_target_company IS NULL THEN RAISE EXCEPTION 'Dokument nie ma przypisanej dzialalnosci'; END IF;
  IF v_target_company IS DISTINCT FROM v_company_id THEN RAISE EXCEPTION 'Transakcja i dokument naleza do roznych dzialalnosci'; END IF;
  IF NOT v_document_active THEN RAISE EXCEPTION 'Dokument nie moze zostac rozliczony'; END IF;
  IF UPPER(COALESCE(v_bt.currency, 'PLN')) <> v_target_currency THEN RAISE EXCEPTION 'Waluta transakcji i dokumentu jest rozna'; END IF;
  IF v_bt.transaction_type <> v_expected_direction THEN RAISE EXCEPTION 'Kierunek transakcji nie odpowiada rodzajowi dokumentu'; END IF;
  IF v_due <= 0.009 THEN RAISE EXCEPTION 'Dokument nie ma kwoty do rozliczenia'; END IF;

  v_outstanding := ROUND(GREATEST(v_due - COALESCE(v_paid, 0), 0), 2);
  IF v_outstanding <= 0.009 THEN RAISE EXCEPTION 'Dokument jest juz rozliczony'; END IF;
  v_allocate := ROUND(COALESCE(p_amount, LEAST(v_available, v_outstanding)), 2);
  IF v_allocate <= 0 THEN RAISE EXCEPTION 'Kwota alokacji musi byc dodatnia'; END IF;
  IF v_allocate > v_available + 0.01 THEN RAISE EXCEPTION 'Kwota przekracza pozostala wartosc transakcji'; END IF;
  IF v_allocate > v_outstanding + 0.01 THEN RAISE EXCEPTION 'Kwota przekracza saldo dokumentu'; END IF;

  IF p_document_source = 'ksef' THEN
    -- Starsze rekordy ze statusem „opłacona” bez pozycji w historii wpłat: brakująca część jako wpłata ręczna (jak przy
    -- zamianie ręcznego oznaczenia), żeby zostało zachowane to, co oznaczono — ustąpi przelewom poniżej.
    IF v_ksef_status = 'paid' AND v_ledger < v_due - 0.01 THEN
      INSERT INTO public.ksef_invoice_payments (ksef_invoice_id, amount, payment_date, notes, created_by, payment_source)
      VALUES (p_document_id, ROUND(v_due - v_ledger, 2), COALESCE(v_ksef_payment_date, v_bt.transaction_date),
        'Zachowane historyczne oznaczenie platnosci przed powiazaniem z wyciagiem', public.current_invoice_employee_id(), 'manual');
      v_ledger := v_due;
    END IF;
    -- Ręczne oznaczenie zapłaty ustępuje przelewowi: nadwyżka ponad kwotę faktury zdejmowana z najnowszych ręcznych wpisów.
    v_excess := ROUND(v_ledger + v_allocate - v_due, 2);
    IF v_excess > 0.009 THEN
      v_remaining := v_excess;
      FOR v_payment IN
        SELECT kp.id, kp.amount
        FROM public.ksef_invoice_payments kp
        WHERE kp.ksef_invoice_id = p_document_id
          AND COALESCE(kp.payment_source, 'manual') = 'manual'
          AND kp.bank_match_id IS NULL
        ORDER BY kp.payment_date DESC, kp.created_at DESC, kp.id
        FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0.009;
        IF v_payment.amount <= v_remaining + 0.009 THEN
          DELETE FROM public.ksef_invoice_payments WHERE id = v_payment.id;
          v_remaining := ROUND(GREATEST(v_remaining - v_payment.amount, 0), 2);
        ELSE
          UPDATE public.ksef_invoice_payments
          SET amount = ROUND(amount - v_remaining, 2),
              notes = CONCAT_WS(' | ', NULLIF(notes, ''), 'Czesc zastapiona powiazaniem bankowym')
          WHERE id = v_payment.id;
          v_remaining := 0;
        END IF;
      END LOOP;
      IF v_remaining > 0.01 THEN
        RAISE EXCEPTION 'Suma platnosci przekroczylaby kwote dokumentu KSeF';
      END IF;
      v_reasons := v_reasons || ARRAY['Zastapiono reczne oznaczenie platnosci powiazaniem z wyciagiem'];
    END IF;
  END IF;

  IF p_document_source = 'external' THEN
    -- Ręczne „opłacony” ustępuje przelewowi (u545): nadwyżka ponad kwotę dokumentu zdejmowana z kwoty oznaczonej ręcznie.
    v_excess := ROUND(v_manual + v_paid + v_allocate - v_due, 2);
    IF v_excess > 0.009 AND v_manual > 0.009 THEN
      UPDATE public.external_invoices
      SET manual_paid_amount = ROUND(GREATEST(v_manual - v_excess, 0), 2)
      WHERE id = p_document_id;
      v_reasons := v_reasons || ARRAY['Zastąpiono ręczne oznaczenie „opłacony” powiązaniem z wyciągiem'];
    END IF;
    -- Numer konta u sprzedawcy z tytułu płatności (np. „GOOGLE *ADS 9701871913”) — kolejne płatności tego konta podpowiedzą
    -- ten dokument i następne dokumenty z tym numerem.
    IF NULLIF(btrim(v_account_ref), '') IS NULL THEN
      v_account_ref := private.bank_account_ref_from_text(concat_ws(' ', v_bt.title, v_bt.raw_description));
      IF v_account_ref IS NOT NULL THEN
        UPDATE public.external_invoices SET seller_account_ref = v_account_ref WHERE id = p_document_id;
      END IF;
    END IF;
  END IF;

  SELECT m.id INTO v_existing_match_id
  FROM public.bank_transaction_invoice_matches m
  WHERE m.bank_transaction_id = p_transaction_id
    AND (
      (p_document_source = 'invoice' AND m.invoice_id = p_document_id)
      OR (p_document_source = 'ksef' AND m.ksef_invoice_id = p_document_id)
      OR (p_document_source = 'external' AND m.external_invoice_id = p_document_id)
    )
  FOR UPDATE;

  IF v_existing_match_id IS NOT NULL THEN
    UPDATE public.bank_transaction_invoice_matches
    SET amount = amount + v_allocate,
        confidence = GREATEST(confidence, p_confidence),
        match_method = CASE WHEN p_match_method = 'manual' THEN 'manual' ELSE match_method END,
        match_reasons = match_reasons || v_reasons
    WHERE id = v_existing_match_id
    RETURNING * INTO v_result;
    RETURN v_result;
  END IF;

  INSERT INTO public.bank_transaction_invoice_matches (
    bank_transaction_id, document_source, invoice_id, ksef_invoice_id, external_invoice_id,
    amount, currency, confidence, match_method, match_reasons, created_by
  ) VALUES (
    p_transaction_id, p_document_source,
    CASE WHEN p_document_source = 'invoice' THEN p_document_id END,
    CASE WHEN p_document_source = 'ksef' THEN p_document_id END,
    CASE WHEN p_document_source = 'external' THEN p_document_id END,
    v_allocate, v_target_currency, p_confidence, p_match_method,
    v_reasons, public.current_invoice_employee_id()
  ) RETURNING * INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_bank_match_candidates(p_transaction_id uuid)
 RETURNS TABLE(document_source text, document_id uuid, document_number text, ksef_reference_number text, gross_amount numeric, outstanding_amount numeric, issue_date date, due_date date, counterparty_name text, counterparty_nip text, currency text, expected_direction text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company_id uuid;
  v_currency text;
  v_direction text;
  v_text text;
BEGIN
  SELECT bs.my_company_id, UPPER(COALESCE(bt.currency, 'PLN')), bt.transaction_type,
         replace(COALESCE(private.bank_norm(concat_ws(' ', bt.title, bt.raw_description, bt.counterparty_name, bt.reference_number)), ''), ' ', '')
  INTO v_company_id, v_currency, v_direction, v_text
  FROM public.bank_transactions bt
  JOIN public.bank_statements bs ON bs.id = bt.statement_id
  WHERE bt.id = p_transaction_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF auth.role() <> 'service_role' AND NOT (
    public.finance_can_view() AND public.finance_company_visible(v_company_id)
  ) THEN RETURN; END IF;

  RETURN QUERY
  WITH documents AS (
    SELECT
      'invoice'::text AS source,
      i.id,
      i.invoice_number,
      NULL::text AS ksef_number,
      public.bank_document_due_amount(i.id, NULL, NULL) AS gross,
      GREATEST(public.bank_document_due_amount(i.id, NULL, NULL) - COALESCE(i.paid_amount, 0), 0) AS outstanding,
      i.issue_date,
      i.payment_due_date,
      i.buyer_name,
      i.buyer_nip,
      UPPER(COALESCE(i.currency_code, 'PLN')) AS doc_currency,
      CASE WHEN i.invoice_type = 'corrective' AND i.total_gross < 0 THEN 'debit' ELSE 'credit' END AS direction,
      false AS account_hit
    FROM public.invoices i
    WHERE i.my_company_id = v_company_id
      AND i.status NOT IN ('draft', 'cancelled', 'proforma')
      AND i.invoice_type <> 'proforma'
      AND NOT EXISTS (
        SELECT 1 FROM public.ksef_invoices ki
        WHERE ki.invoice_id = i.id AND NULLIF(ki.ksef_reference_number, '') IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_transaction_invoice_matches m
        WHERE m.bank_transaction_id = p_transaction_id AND m.invoice_id = i.id
      )

    UNION ALL

    SELECT
      'ksef'::text,
      ki.id,
      COALESCE(ki.invoice_number, ki.ksef_reference_number),
      ki.ksef_reference_number,
      public.bank_document_due_amount(NULL, ki.id, NULL),
      GREATEST(
        public.bank_document_due_amount(NULL, ki.id, NULL)
        - COALESCE((SELECT SUM(kp.amount) FROM public.ksef_invoice_payments kp WHERE kp.ksef_invoice_id = ki.id), 0),
        0
      ),
      ki.issue_date,
      ki.payment_due_date,
      CASE WHEN ki.invoice_type::text = 'issued' THEN ki.buyer_name ELSE ki.seller_name END,
      CASE WHEN ki.invoice_type::text = 'issued' THEN ki.buyer_nip ELSE ki.seller_nip END,
      UPPER(COALESCE(ki.currency, 'PLN')),
      CASE
        WHEN ki.invoice_type::text = 'issued' AND COALESCE(ki.amount_to_pay_gross, ki.gross_amount, 0) >= 0 THEN 'credit'
        WHEN ki.invoice_type::text = 'issued' THEN 'debit'
        WHEN COALESCE(ki.amount_to_pay_gross, ki.gross_amount, 0) >= 0 THEN 'debit'
        ELSE 'credit'
      END,
      false
    FROM public.ksef_invoices ki
    WHERE ki.my_company_id = v_company_id
      AND ki.sync_status::text <> 'error'
      AND ki.payment_status <> 'paid'
      AND NOT (
        ki.payment_status = 'partially_paid'
        AND COALESCE((SELECT SUM(kp.amount) FROM public.ksef_invoice_payments kp WHERE kp.ksef_invoice_id = ki.id), 0) <= 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_transaction_invoice_matches m
        WHERE m.bank_transaction_id = p_transaction_id AND m.ksef_invoice_id = ki.id
      )

    UNION ALL

    SELECT
      'external'::text,
      ei.id,
      ei.invoice_number,
      NULL::text,
      public.bank_document_due_amount(NULL, NULL, ei.id),
      -- Do rozliczenia przelewami (u545): ręczne „opłacony” nie zamyka dokumentu dla wyciągu.
      GREATEST(public.bank_document_due_amount(NULL, NULL, ei.id)
        - COALESCE((SELECT SUM(COALESCE(m.document_amount, m.amount)) FROM public.bank_transaction_invoice_matches m
                    WHERE m.external_invoice_id = ei.id), 0), 0),
      ei.invoice_date,
      NULL::date,
      ei.seller_name,
      ei.seller_nip,
      UPPER(COALESCE(ei.currency, 'PLN')),
      CASE WHEN COALESCE(ei.amount_gross, 0) >= 0 THEN 'debit' ELSE 'credit' END,
      -- Numer konta u sprzedawcy w tytule płatności (np. Google Ads 970-187-1913) — taki dokument na górze listy.
      (length(replace(COALESCE(private.bank_norm(ei.seller_account_ref), ''), ' ', '')) >= 6
        AND position(replace(private.bank_norm(ei.seller_account_ref), ' ', '') IN v_text) > 0)
    FROM public.external_invoices ei
    WHERE ei.my_company_id = v_company_id
      AND ei.payment_status <> 'cancelled'
      AND NOT ei.payment_amount_needs_review
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_transaction_invoice_matches m
        WHERE m.bank_transaction_id = p_transaction_id AND m.external_invoice_id = ei.id
      )
  )
  SELECT d.source, d.id, d.invoice_number, d.ksef_number, d.gross, d.outstanding,
         d.issue_date, d.payment_due_date, d.buyer_name, d.buyer_nip,
         d.doc_currency, d.direction
  FROM documents d
  WHERE d.outstanding > 0.009
    AND d.doc_currency = v_currency
    AND d.direction = v_direction
  ORDER BY d.account_hit DESC, d.issue_date DESC NULLS LAST;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_bank_unmatched_reasons(p_company_id uuid, p_year integer, p_month integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND NOT (public.finance_can_view() AND public.finance_company_visible(p_company_id)) THEN
    RAISE EXCEPTION 'Brak uprawnień do podglądu wyciągów.' USING ERRCODE = '42501';
  END IF;

  WITH tx AS (
    -- Te same operacje co w uzgodnieniu miesiąca (`get_bank_reconciliation_month`), bez przeniesień i wyjaśnionych.
    SELECT t.id, t.transaction_date, t.transaction_type AS dir, upper(coalesce(t.currency, 'PLN')) AS currency,
           abs(t.amount) AS amount, private.bank_transaction_allocated(t.id) AS alloc,
           t.accounting_category, t.accounting_subtype, t.accounting_note,
           private.bank_norm(concat_ws(' ', t.title, t.raw_description, t.counterparty_name, t.raw_counterparty, t.reference_number,
             (SELECT string_agg(concat_ws(' ', c.title, c.raw_description, c.counterparty_name, c.raw_counterparty), ' ')
              FROM public.bank_transactions c WHERE c.canonical_transaction_id = t.id))) AS text_norm
    FROM public.bank_transactions t
    JOIN public.bank_statements s ON s.id = t.statement_id
    WHERE s.my_company_id = p_company_id AND s.statement_year = p_year AND s.statement_month = p_month
      AND s.processed AND s.validation_status = 'valid'
      AND t.canonical_transaction_id IS NULL AND t.paired_bank_transaction_id IS NULL
      AND NOT coalesce(t.private_transfer_detected, false)
      AND t.accounting_review_status IS DISTINCT FROM 'explained'
  ), keyed AS (
    SELECT tx.*, round(greatest(tx.amount - tx.alloc, 0), 2) AS remaining,
           private.bank_transaction_party_label(tx.id) AS party,
           coalesce(private.bank_party_token(private.bank_transaction_party_label(tx.id)), '') AS token,
           ' ' || coalesce(tx.text_norm, '') || ' ' AS padded,
           replace(coalesce(tx.text_norm, ''), ' ', '') AS compact
    FROM tx
    WHERE tx.alloc < tx.amount - 0.01
  ), docs AS (
    SELECT d.source, d.document_id, d.number, d.party, d.nip, d.dir, d.currency, d.issue_date, d.due,
           d.bank_paid, d.manual_paid, coalesce(d.party_token, '') AS party_token, d.pln_amount, d.twin_key,
           round(greatest(d.due - d.bank_paid - d.manual_paid, 0), 2) AS open_amount
    FROM private.bank_reconciliation_documents(p_company_id) d
    WHERE NOT d.is_shadow
  ), party_docs AS (
    SELECT k.id AS tx_id, k.currency AS tx_currency, k.remaining, k.amount AS tx_amount, k.transaction_date AS tx_date,
           d.*,
           CASE WHEN d.currency = k.currency THEN d.due WHEN k.currency = 'PLN' THEN d.pln_amount END AS cmp_due
    FROM keyed k
    JOIN docs d ON d.dir = k.dir
     AND ((d.party_token <> '' AND position(' ' || d.party_token || ' ' IN k.padded) > 0)
          OR (k.token <> '' AND d.party_token = k.token)
          OR (length(d.nip) = 10 AND position(d.nip IN k.compact) > 0))
  ), party_stats AS (
    SELECT p.tx_id, count(DISTINCT p.twin_key) AS total,
           count(DISTINCT p.twin_key) FILTER (WHERE p.open_amount > 0.009) AS open_count,
           (array_agg(p.party ORDER BY p.issue_date DESC NULLS LAST, p.number))[1] AS doc_party
    FROM party_docs p
    GROUP BY p.tx_id
  ), party_exact AS (
    -- Dokument tego kontrahenta na kwotę płatności (całą albo brakującą część; otwarta reszta dokumentu = brakująca część).
    SELECT DISTINCT ON (p.tx_id) p.tx_id, jsonb_strip_nulls(jsonb_build_object(
             'source', p.source, 'id', p.document_id, 'number', p.number, 'party', p.party, 'currency', p.currency,
             'due', round(p.due, 2), 'open', p.open_amount, 'issue_date', p.issue_date,
             'settled', p.bank_paid >= p.due - 0.01,
             'manual', CASE WHEN p.manual_paid > 0.009 AND p.bank_paid < p.due - 0.01 THEN true END)) AS doc
    FROM party_docs p
    WHERE (p.cmp_due IS NOT NULL AND (abs(p.cmp_due - p.remaining) <= 0.01 OR abs(p.cmp_due - p.tx_amount) <= 0.01))
       OR (p.currency = p.tx_currency AND p.open_amount > 0.009 AND abs(p.open_amount - p.remaining) <= 0.01)
    ORDER BY p.tx_id, (p.bank_paid < p.due - 0.01) DESC, abs(coalesce(p.issue_date, p.tx_date) - p.tx_date), p.number
  ), party_nearest AS (
    SELECT DISTINCT ON (p.tx_id) p.tx_id, jsonb_strip_nulls(jsonb_build_object(
             'source', p.source, 'id', p.document_id, 'number', p.number, 'party', p.party, 'currency', p.currency,
             'due', round(p.due, 2), 'open', p.open_amount, 'issue_date', p.issue_date)) AS doc
    FROM party_docs p
    WHERE p.open_amount > 0.009
    ORDER BY p.tx_id,
             abs(coalesce(CASE WHEN p.currency = p.tx_currency THEN p.open_amount END, p.cmp_due, p.due) - p.remaining),
             p.issue_date DESC NULLS LAST, p.number
  ), same_amount AS (
    -- Otwarty dokument na brakującą kwotę od innego kontrahenta, z datą w okolicy płatności.
    SELECT k.id AS tx_id, count(DISTINCT d.twin_key) AS total,
           (array_agg(jsonb_strip_nulls(jsonb_build_object(
              'source', d.source, 'id', d.document_id, 'number', d.number, 'party', d.party, 'currency', d.currency,
              'due', round(d.due, 2), 'open', d.open_amount, 'issue_date', d.issue_date))
            ORDER BY abs(coalesce(d.issue_date, k.transaction_date) - k.transaction_date), d.number))[1] AS doc
    FROM keyed k
    JOIN docs d ON d.dir = k.dir AND d.open_amount > 0.009
     AND ((d.currency = k.currency AND abs(d.open_amount - k.remaining) <= 0.01)
          OR (d.currency <> k.currency AND k.currency = 'PLN' AND d.pln_amount IS NOT NULL AND abs(d.pln_amount - k.remaining) <= 0.01))
     AND coalesce(d.issue_date, k.transaction_date) BETWEEN k.transaction_date - 180 AND k.transaction_date + 45
    WHERE NOT EXISTS (SELECT 1 FROM party_docs p WHERE p.tx_id = k.id AND p.source = d.source AND p.document_id = d.document_id)
    GROUP BY k.id
  ), party_manual AS (
    -- Dokument tego kontrahenta oznaczony ręcznie jako opłacony, bez (pełnego) przelewu z wyciągu (u545) — pewnie ta płatność.
    SELECT DISTINCT ON (p.tx_id) p.tx_id, jsonb_strip_nulls(jsonb_build_object(
             'source', p.source, 'id', p.document_id, 'number', p.number, 'party', p.party, 'currency', p.currency,
             'due', round(p.due, 2), 'open', round(greatest(p.due - p.bank_paid, 0), 2), 'issue_date', p.issue_date,
             'manual', true, 'manual_paid', round(p.manual_paid, 2), 'bank_paid', round(p.bank_paid, 2))) AS doc
    FROM party_docs p
    WHERE p.manual_paid > 0.009 AND p.bank_paid < p.due - 0.01
    ORDER BY p.tx_id, abs(coalesce(p.issue_date, p.tx_date) - p.tx_date), p.number
  ), account_doc AS (
    -- Dokument spoza KSeF z numerem konta u sprzedawcy z tytułu płatności (np. „GOOGLE *ADS 9701871913”), z kwotą do
    -- rozliczenia przelewami — faktura zbiorcza za miesiąc może się składać z kilku płatności.
    SELECT DISTINCT ON (k.id) k.id AS tx_id, jsonb_strip_nulls(jsonb_build_object(
             'source', 'external', 'id', e.id, 'number', e.invoice_number, 'party', e.seller_name,
             'currency', upper(coalesce(e.currency, 'PLN')), 'due', round(abs(coalesce(e.amount_gross, 0)), 2),
             'open', round(greatest(abs(coalesce(e.amount_gross, 0)) - b.paid, 0), 2), 'bank_paid', round(b.paid, 2),
             'issue_date', e.invoice_date, 'ref', e.seller_account_ref,
             'manual', CASE WHEN coalesce(e.manual_paid_amount, 0) > 0.009 THEN true END)) AS doc
    FROM keyed k
    JOIN public.external_invoices e
      ON e.my_company_id = p_company_id AND e.payment_status <> 'cancelled' AND NOT e.payment_amount_needs_review
     AND upper(coalesce(e.currency, 'PLN')) = k.currency
     AND CASE WHEN coalesce(e.amount_gross, 0) >= 0 THEN 'debit' ELSE 'credit' END = k.dir
     AND length(replace(coalesce(private.bank_norm(e.seller_account_ref), ''), ' ', '')) >= 6
     AND position(replace(private.bank_norm(e.seller_account_ref), ' ', '') IN k.compact) > 0
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(coalesce(m.document_amount, m.amount)), 0) AS paid
      FROM public.bank_transaction_invoice_matches m WHERE m.external_invoice_id = e.id
    ) b
    WHERE abs(coalesce(e.amount_gross, 0)) - b.paid > 0.009
      AND coalesce(e.invoice_date, k.transaction_date) BETWEEN k.transaction_date - 62 AND k.transaction_date + 62
    ORDER BY k.id, abs(coalesce(e.invoice_date, k.transaction_date) - k.transaction_date), e.invoice_number
  ), review AS (
    -- Dokument spoza KSeF tego kontrahenta pomijany przez uzgodnienie: „częściowo opłacony” bez kwoty zapłaty.
    SELECT DISTINCT ON (k.id) k.id AS tx_id, jsonb_strip_nulls(jsonb_build_object(
             'source', 'external', 'id', e.id, 'number', e.invoice_number, 'party', e.seller_name,
             'currency', upper(coalesce(e.currency, 'PLN')), 'due', round(abs(coalesce(e.amount_gross, 0)), 2),
             'issue_date', e.invoice_date)) AS doc
    FROM keyed k
    JOIN public.external_invoices e
      ON e.my_company_id = p_company_id AND e.payment_amount_needs_review AND e.payment_status <> 'cancelled'
     AND CASE WHEN coalesce(e.amount_gross, 0) >= 0 THEN 'debit' ELSE 'credit' END = k.dir
    CROSS JOIN LATERAL (
      SELECT coalesce(private.bank_party_token(e.seller_name), '') AS token,
             regexp_replace(coalesce(e.seller_nip, ''), '\D', '', 'g') AS nip
    ) x
    WHERE (x.token <> '' AND position(' ' || x.token || ' ' IN k.padded) > 0)
       OR (k.token <> '' AND x.token = k.token)
       OR (length(x.nip) = 10 AND position(x.nip IN k.compact) > 0)
    ORDER BY k.id, abs(abs(coalesce(e.amount_gross, 0)) - k.remaining), e.invoice_date DESC NULLS LAST, e.id
  )
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', k.id,
    'party', nullif(btrim(k.party), ''),
    'token', nullif(k.token, ''),
    'pending_note', CASE WHEN k.accounting_subtype IS NOT NULL AND nullif(btrim(k.accounting_note), '') IS NOT NULL
      THEN jsonb_build_object('category', k.accounting_category, 'subtype', k.accounting_subtype, 'note', btrim(k.accounting_note)) END,
    'followup', CASE WHEN EXISTS (SELECT 1 FROM public.accounting_document_followups f
                                  WHERE f.bank_transaction_id = k.id AND f.active) THEN true END,
    'party_documents', coalesce(ps.total, 0),
    'party_open', coalesce(ps.open_count, 0),
    'party_name', nullif(btrim(ps.doc_party), ''),
    'party_exact', pe.doc,
    'party_nearest', CASE WHEN pe.doc IS NULL THEN pn.doc END,
    'same_amount', sa.doc,
    'same_amount_count', sa.total,
    'needs_review', rv.doc,
    'party_manual', CASE WHEN pe.doc IS NULL THEN pm.doc END,
    'account_doc', ad.doc
  )) ORDER BY k.transaction_date, k.id), '[]'::jsonb)
  INTO v_result
  FROM keyed k
  LEFT JOIN party_stats ps ON ps.tx_id = k.id
  LEFT JOIN party_exact pe ON pe.tx_id = k.id
  LEFT JOIN party_nearest pn ON pn.tx_id = k.id
  LEFT JOIN same_amount sa ON sa.tx_id = k.id
  LEFT JOIN review rv ON rv.tx_id = k.id
  LEFT JOIN party_manual pm ON pm.tx_id = k.id
  LEFT JOIN account_doc ad ON ad.tx_id = k.id;

  RETURN v_result;
END;
$function$;

-- Dokumenty już powiązane z płatnościami Google Ads: numer konta z tytułu płatności.
UPDATE public.external_invoices e
SET seller_account_ref = x.ref
FROM (
  SELECT DISTINCT ON (m.external_invoice_id) m.external_invoice_id AS id,
         private.bank_account_ref_from_text(concat_ws(' ', bt.title, bt.raw_description)) AS ref
  FROM public.bank_transaction_invoice_matches m
  JOIN public.bank_transactions bt ON bt.id = m.bank_transaction_id
  WHERE m.external_invoice_id IS NOT NULL
    AND private.bank_account_ref_from_text(concat_ws(' ', bt.title, bt.raw_description)) IS NOT NULL
  ORDER BY m.external_invoice_id, bt.transaction_date DESC
) x
WHERE e.id = x.id AND NULLIF(btrim(e.seller_account_ref), '') IS NULL;
