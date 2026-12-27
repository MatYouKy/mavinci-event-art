-- Zakupy (u570): dokument zakupu pracownika trafia do faktur spoza KSeF dopiero po akceptacji administratora / finansów.
-- Do tego czasu (i po odrzuceniu albo powiązaniu z fakturą z KSeF) wiersz `external_invoices` ma stan „anulowany”, więc nie
-- liczy się w kosztach, raportach, uzgodnieniu wyciągów ani w kandydatach kosztów eventów (wszystkie te miejsca pomijają
-- anulowane), a zwykły odczyt tabeli go nie pokazuje (polityka niżej). Zamierzony stan płatności (karta — opłacony,
-- przelew — nieopłacony) trzyma `purchase_payment_status` i wraca przy akceptacji.
-- Pracownik zaznacza, czy dokument jest fakturą w KSeF (`purchase_ksef_declared`); administrator potwierdza ją w KSeF
-- i wiąże (`purchase_ksef_invoice_id`) — wtedy koszt liczy się z faktury KSeF, a zakup zostaje w rozliczeniu z plikiem.

ALTER TABLE public.external_invoices
  ADD COLUMN IF NOT EXISTS purchase_review text CHECK (purchase_review IN ('pending', 'accepted', 'rejected', 'ksef')),
  ADD COLUMN IF NOT EXISTS purchase_payment_status text CHECK (purchase_payment_status IN ('unpaid', 'partially_paid', 'paid')),
  ADD COLUMN IF NOT EXISTS purchase_ksef_declared boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS purchase_ksef_invoice_id uuid REFERENCES public.ksef_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purchase_review_note text CHECK (char_length(purchase_review_note) <= 2000),
  ADD COLUMN IF NOT EXISTS purchase_reviewed_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purchase_reviewed_at timestamptz;

-- Zakupy sprzed zmiany są już w kosztach — traktujemy je jak zaakceptowane.
UPDATE public.external_invoices SET purchase_review = 'accepted' WHERE purchased_by IS NOT NULL AND purchase_review IS NULL;

CREATE INDEX IF NOT EXISTS external_invoices_purchase_review_idx ON public.external_invoices (purchase_review) WHERE purchased_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.external_invoice_purchase_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_admin boolean;
BEGIN
  IF NEW.purchased_by IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.purchase_review IS NULL THEN
    -- Zakup administratora nie czeka na samego siebie.
    SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = NEW.purchased_by
      AND (e.role = 'admin' OR e.access_level = 'admin' OR 'admin' = ANY(COALESCE(e.permissions, '{}'::text[])))) INTO v_admin;
    NEW.purchase_review := CASE WHEN v_admin THEN 'accepted' ELSE 'pending' END;
  END IF;
  -- Poprawka dokumentu przez pracownika po akceptacji (kwota, plik, sprzedawca, numer) — znowu do weryfikacji.
  IF TG_OP = 'UPDATE' AND OLD.purchase_review = 'accepted' AND NEW.purchase_review = 'accepted'
     AND public.current_employee_id() = NEW.purchased_by
     AND NOT public.current_employee_is_admin()
     AND (NEW.amount_gross IS DISTINCT FROM OLD.amount_gross OR NEW.file_url IS DISTINCT FROM OLD.file_url
          OR NEW.seller_nip IS DISTINCT FROM OLD.seller_nip OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number) THEN
    NEW.purchase_review := 'pending';
    NEW.purchase_reviewed_by := NULL;
    NEW.purchase_reviewed_at := NULL;
  END IF;
  IF NEW.purchase_review IN ('pending', 'rejected', 'ksef') THEN
    IF NEW.payment_status IS DISTINCT FROM 'cancelled' THEN
      NEW.purchase_payment_status := NEW.payment_status;
      NEW.payment_status := 'cancelled';
    END IF;
  ELSIF NEW.purchase_review = 'accepted' AND NEW.payment_status = 'cancelled'
        AND (TG_OP = 'INSERT' OR OLD.purchase_review IS DISTINCT FROM 'accepted') THEN
    NEW.payment_status := COALESCE(NEW.purchase_payment_status, 'unpaid');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS external_invoice_purchase_review ON public.external_invoices;
CREATE TRIGGER external_invoice_purchase_review BEFORE INSERT OR UPDATE ON public.external_invoices
  FOR EACH ROW EXECUTE FUNCTION public.external_invoice_purchase_review();

-- Zwykły odczyt tabeli (Finanse, Faktury spoza KSeF, aplikacje) — bez zakupów czekających, odrzuconych i powiązanych
-- z KSeF. Zakupy i ich weryfikacja idą przez funkcje `purchase_*` i serwer CRM.
DROP POLICY IF EXISTS external_invoices_purchase_review ON public.external_invoices;
CREATE POLICY external_invoices_purchase_review ON public.external_invoices AS RESTRICTIVE FOR SELECT TO authenticated
  USING (purchased_by IS NULL OR purchase_review IS NULL OR purchase_review = 'accepted');
