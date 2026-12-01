-- Faktura za wypożyczenie (docs/rental.md → „Faktury”).
--
-- Dotąd formularz faktury nie znał wypożyczeń: „Nowa faktura” z rozliczenia wypożyczenia otwierała pusty formularz (bez klienta
-- i pozycji), a w formularzu można było powiązać fakturę tylko z eventem. Teraz:
-- 1. `public.rental_invoice_options(nabywca, osoba, zachowaj)` — wypożyczenia do pola „Powiąż fakturę z: Wypożyczenie”
--    (zarezerwowane, wydane, zwrócone, rozliczone; najpierw wypożyczenia wybranego nabywcy).
-- 2. `public.rental_invoice_prefill(wypożyczenie, rodzaj)` — dane faktury z wypożyczenia: nabywca (organizacja albo osoba
--    prywatna z kontaktu / nazwy klienta), działalność, data sprzedaży i pozycje wg rodzaju faktury:
--      rental  — pozycje wypożyczenia po rabacie pozycji i rabacie całości (suma = „Pozycje netto − rabat” z rozliczenia),
--      charges — naliczenia (uszkodzenia, braki, opóźnienie, czyszczenie, inne),
--      deposit — kaucja (kwota kaucji jako brutto).
--    Stawka VAT — stawka wypożyczenia. Ostrzeżenia (np. faktura tego rodzaju już powiązana) wracają w polu `warnings`.
-- 3. `public.rental_link_issued_invoice(wypożyczenie, faktura, rodzaj)` — po wystawieniu faktura sama dołącza się do
--    wypożyczenia (Rozliczenie → Faktury). Może to zrobić sprzedaż wypożyczenia (jak `rental_link_invoice`) albo osoba
--    wystawiająca faktury działalności tej faktury, która widzi sprzedaż wypożyczenia (finanse).
-- Uprawnienia odczytu: podgląd sprzedaży wypożyczenia (`rental_can(…, 'sales_view')`) i wystawianie faktur
-- (`can_manage_invoices()`). Nowe funkcje — bez zmian istniejących.

-- „1 doba”, „2 doby”, „5 dób”, „1,5 doby”.
CREATE OR REPLACE FUNCTION private.rental_days_text(p_days numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE
    WHEN p_days IS NULL THEN NULL
    WHEN p_days <> trunc(p_days) THEN replace(to_char(p_days, 'FM999990.0'), '.', ',') || ' doby'
    WHEN p_days = 1 THEN '1 doba'
    WHEN mod(p_days, 10) BETWEEN 2 AND 4 AND mod(p_days, 100) NOT BETWEEN 12 AND 14 THEN trunc(p_days)::text || ' doby'
    ELSE trunc(p_days)::text || ' dób'
  END;
$function$;

-- Stawka VAT wypożyczenia → kod stawki faktury (inna stawka — NULL).
CREATE OR REPLACE FUNCTION private.rental_vat_code(p_rate numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE p_rate WHEN 23 THEN '23' WHEN 8 THEN '8' WHEN 5 THEN '5' WHEN 0 THEN '0' END;
$function$;

CREATE OR REPLACE FUNCTION public.rental_invoice_options(p_organization uuid DEFAULT NULL, p_contact uuid DEFAULT NULL, p_keep uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM private.require_crm_employee();
  IF NOT coalesce(public.can_manage_invoices(), false) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(s.item ORDER BY s.kept DESC, s.matches DESC, s.starts_at DESC, s.number DESC)
      FROM (
        SELECT jsonb_build_object(
                 'id', o.id, 'number', o.number, 'title', o.title, 'client_name', o.client_name, 'status', o.status,
                 'starts_at', o.starts_at, 'ends_at', o.ends_at, 'organization_id', o.organization_id, 'contact_id', o.contact_id,
                 'gross', (private.rental_totals(o.id)->>'gross')::numeric,
                 'matches_buyer', m.matches,
                 'invoiced', coalesce((SELECT jsonb_agg(DISTINCT ri.kind) FROM public.rental_invoices ri
                                         JOIN public.invoices inv ON inv.id = ri.invoice_id
                                        WHERE ri.rental_id = o.id AND coalesce(inv.status, '') <> 'cancelled'), '[]'::jsonb)) AS item,
               coalesce(o.id = p_keep, false) AS kept, m.matches, o.starts_at, o.number
          FROM public.rental_orders o
          CROSS JOIN LATERAL (
            SELECT coalesce(p_organization IS NOT NULL AND o.organization_id = p_organization, false)
                OR coalesce(p_contact IS NOT NULL AND o.organization_id IS NULL AND o.contact_id = p_contact, false) AS matches
          ) m
         WHERE o.status NOT IN ('draft', 'cancelled')
           AND public.rental_can(o.id, 'sales_view')
         ORDER BY coalesce(o.id = p_keep, false) DESC, m.matches DESC, o.starts_at DESC, o.number DESC
         LIMIT 200
      ) s
  ), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.rental_invoice_prefill(p_rental uuid, p_kind text DEFAULT 'rental')
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  o public.rental_orders%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_contact public.contacts%ROWTYPE;
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'rental');
  v_code text;
  v_rate numeric;
  v_items jsonb := '[]'::jsonb;
  v_warnings text[] := ARRAY[]::text[];
  v_notes text[] := ARRAY[]::text[];
  v_buyer jsonb;
  v_sale date;
  v_free integer := 0;
  v_pos integer := 0;
  v_net numeric := 0;
  v_vat numeric := 0;
  v_name text;
  v_unit text;
  v_qty numeric;
  v_price numeric;
  v_line numeric;
  v_first text;
  v_last text;
  v_same text;
  r record;
BEGIN
  PERFORM private.require_crm_employee();
  IF v_kind NOT IN ('rental', 'deposit', 'charges') THEN
    RAISE EXCEPTION 'Nieznany rodzaj faktury wypożyczenia.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.rental_orders WHERE id = p_rental;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono wypożyczenia.' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.rental_can(p_rental, 'sales_view') OR NOT coalesce(public.can_manage_invoices(), false) THEN
    RAISE EXCEPTION 'Nie masz uprawnień do wystawienia faktury za to wypożyczenie.' USING ERRCODE = '42501';
  END IF;
  IF o.status IN ('draft', 'cancelled') THEN
    RAISE EXCEPTION 'Fakturę wystawia się do zarezerwowanego wypożyczenia (nie do szkicu ani anulowanego).' USING ERRCODE = '22023';
  END IF;

  v_code := private.rental_vat_code(o.vat_rate);
  IF v_code IS NULL THEN
    v_code := '23';
    v_warnings := v_warnings || format('Stawka VAT wypożyczenia (%s%%) nie jest stawką faktury — ustawiono 23%%. Sprawdź stawkę pozycji.',
      replace(rtrim(rtrim(o.vat_rate::text, '0'), '.'), '.', ','));
  END IF;
  v_rate := v_code::numeric;

  IF v_kind = 'rental' THEN
    -- Netto pozycji jak w `private.rental_totals`; rabat całości rozdzielony na pozycje, reszta groszy — na największą,
    -- więc suma pozycji = „Pozycje netto − rabat” z rozliczenia wypożyczenia.
    FOR r IN
      WITH base AS (
        SELECT i.id, i.position, i.created_at, i.kind, i.name, i.quantity, i.unit, i.discount_percent,
               CASE WHEN i.price_mode = 'per_day' THEN coalesce(i.days, private.rental_default_days(o.starts_at, o.ends_at)) END AS days,
               round(i.unit_price * i.quantity
                 * CASE WHEN i.price_mode = 'per_day' THEN coalesce(i.days, private.rental_default_days(o.starts_at, o.ends_at)) ELSE 1 END
                 * (1 - i.discount_percent / 100), 2) AS net
          FROM public.rental_order_items i
         WHERE i.rental_id = o.id
      ), shares AS (
        SELECT b.*, round(b.net * o.discount_percent / 100, 2) AS share,
               row_number() OVER (ORDER BY b.net DESC, b.position, b.created_at, b.id) AS rank
          FROM base b
      ), rest AS (
        SELECT coalesce(round((SELECT sum(b.net) FROM base b) * o.discount_percent / 100, 2), 0)
             - coalesce((SELECT sum(s.share) FROM shares s), 0) AS amount
      )
      SELECT s.*, s.net - s.share - CASE WHEN s.rank = 1 THEN x.amount ELSE 0 END AS final
        FROM shares s CROSS JOIN rest x
       ORDER BY s.position, s.created_at, s.id
    LOOP
      IF r.final <= 0 THEN
        v_free := v_free + 1;
        CONTINUE;
      END IF;
      v_name := CASE WHEN r.kind = 'equipment' THEN 'Wynajem: ' || btrim(r.name) ELSE btrim(r.name) END
        || CASE WHEN r.days IS NOT NULL THEN ' (' || private.rental_days_text(r.days) || ')' ELSE '' END;
      v_price := round(r.final / r.quantity, 2);
      IF v_price * r.quantity = r.final THEN
        v_qty := r.quantity;
        v_unit := r.unit;
      ELSE
        -- Kwota pozycji nie dzieli się na sztuki co do grosza — jedna pozycja na całą kwotę.
        v_qty := 1;
        v_unit := 'usł.';
        v_price := r.final;
        v_name := v_name || ' — ' || r.quantity || ' ' || r.unit;
      END IF;
      v_pos := v_pos + 1;
      v_line := round(v_qty * v_price, 2);
      v_net := v_net + v_line;
      v_vat := v_vat + round(v_line * v_rate / 100, 2);
      v_items := v_items || jsonb_build_object('position_number', v_pos, 'name', left(v_name, 1000), 'unit', left(v_unit, 30),
        'quantity', v_qty, 'price_net', v_price, 'vat_rate', v_rate, 'vat_code', v_code);
    END LOOP;
    IF v_pos = 0 THEN v_warnings := v_warnings || 'Wypożyczenie nie ma pozycji z ceną do zafakturowania.'::text; END IF;
    IF o.discount_percent > 0 OR EXISTS (SELECT 1 FROM public.rental_order_items i WHERE i.rental_id = o.id AND i.discount_percent > 0) THEN
      v_notes := v_notes || 'Ceny pozycji uwzględniają rabaty wypożyczenia — nie odejmuj ich ponownie.'::text;
    END IF;
    v_sale := (o.ends_at AT TIME ZONE 'Europe/Warsaw')::date;
  ELSIF v_kind = 'charges' THEN
    FOR r IN SELECT c.* FROM public.rental_charges c WHERE c.rental_id = o.id ORDER BY c.created_at, c.id LOOP
      IF r.amount <= 0 THEN
        v_free := v_free + 1;
        CONTINUE;
      END IF;
      v_name := CASE r.kind
          WHEN 'damage' THEN 'Uszkodzenie sprzętu: '
          WHEN 'missing' THEN 'Niezwrócony sprzęt: '
          WHEN 'late' THEN 'Opóźniony zwrot: '
          WHEN 'cleaning' THEN 'Czyszczenie: '
          ELSE '' END || btrim(r.description);
      v_pos := v_pos + 1;
      v_net := v_net + r.amount;
      v_vat := v_vat + round(r.amount * v_rate / 100, 2);
      v_items := v_items || jsonb_build_object('position_number', v_pos, 'name', left(v_name, 1000), 'unit', 'usł.',
        'quantity', 1, 'price_net', r.amount, 'vat_rate', v_rate, 'vat_code', v_code);
    END LOOP;
    IF v_pos = 0 THEN v_warnings := v_warnings || 'Wypożyczenie nie ma naliczeń do zafakturowania.'::text; END IF;
    IF EXISTS (SELECT 1 FROM public.rental_charges c WHERE c.rental_id = o.id AND c.kind IN ('damage', 'missing') AND c.amount > 0) THEN
      v_notes := v_notes || 'Odszkodowanie za uszkodzony lub niezwrócony sprzęt zwykle nie podlega VAT — sprawdź stawkę z księgowością.'::text;
    END IF;
    v_sale := (coalesce(o.returned_at, o.ends_at) AT TIME ZONE 'Europe/Warsaw')::date;
  ELSE
    IF o.deposit_amount > 0 THEN
      -- Kwota kaucji to kwota wpłacona przez klienta (brutto); netto dobrane tak, by brutto wyszło co do grosza.
      v_price := round(o.deposit_amount / (1 + v_rate / 100), 2);
      IF v_price + round(v_price * v_rate / 100, 2) <> o.deposit_amount THEN
        IF (v_price + 0.01) + round((v_price + 0.01) * v_rate / 100, 2) = o.deposit_amount THEN
          v_price := v_price + 0.01;
        ELSIF (v_price - 0.01) + round((v_price - 0.01) * v_rate / 100, 2) = o.deposit_amount THEN
          v_price := v_price - 0.01;
        END IF;
      END IF;
      IF v_price + round(v_price * v_rate / 100, 2) <> o.deposit_amount THEN
        v_warnings := v_warnings || format('Przez zaokrąglenie VAT brutto pozycji (%s zł) różni się od kwoty kaucji (%s zł) — popraw cenę, jeśli trzeba.',
          replace(to_char(v_price + round(v_price * v_rate / 100, 2), 'FM999999990.00'), '.', ','),
          replace(to_char(o.deposit_amount, 'FM999999990.00'), '.', ','));
      END IF;
      v_pos := 1;
      v_net := v_price;
      v_vat := round(v_price * v_rate / 100, 2);
      v_items := jsonb_build_array(jsonb_build_object('position_number', 1, 'name', format('Kaucja — wypożyczenie %s', o.number),
        'unit', 'usł.', 'quantity', 1, 'price_net', v_price, 'vat_rate', v_rate, 'vat_code', v_code));
      v_notes := v_notes || 'Kwotę kaucji przyjęto jako brutto. Kaucja zwrotna pobrana jako zabezpieczenie sprzętu zwykle nie podlega VAT i nie wymaga faktury (wystarczy dowód wpłaty); jeśli jest zaliczką na poczet wynajmu, rozważ fakturę zaliczkową. Sprawdź z księgowością.'::text;
    ELSE
      v_warnings := v_warnings || 'Wypożyczenie nie ma kaucji.'::text;
    END IF;
    v_sale := (o.deposit_received_at AT TIME ZONE 'Europe/Warsaw')::date;
  END IF;

  IF v_free > 0 THEN
    v_warnings := v_warnings || format('Pominięto %s %s z kwotą 0 zł.', v_free,
      CASE WHEN v_free = 1 THEN 'pozycję'
           WHEN mod(v_free, 10) BETWEEN 2 AND 4 AND mod(v_free, 100) NOT BETWEEN 12 AND 14 THEN 'pozycje'
           ELSE 'pozycji' END);
  END IF;

  -- Nabywca: organizacja klienta; bez organizacji — osoba prywatna (kontakt albo nazwa klienta z wypożyczenia).
  IF o.organization_id IS NOT NULL THEN
    SELECT * INTO v_org FROM public.organizations WHERE id = o.organization_id;
  END IF;
  IF v_org.id IS NOT NULL THEN
    v_buyer := jsonb_build_object('type', 'organization', 'private', NULL, 'organization', jsonb_build_object(
      'id', v_org.id, 'name', v_org.name, 'nip', v_org.nip, 'street', v_org.address, 'postal_code', v_org.postal_code,
      'city', v_org.city, 'country', coalesce(nullif(btrim(v_org.country), ''), 'PL'), 'email', v_org.email, 'phone', v_org.phone));
    IF nullif(btrim(coalesce(v_org.nip, '')), '') IS NULL THEN
      v_warnings := v_warnings || 'Organizacja klienta nie ma NIP — sprawdź dane nabywcy.'::text;
    END IF;
  ELSE
    IF o.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact FROM public.contacts WHERE id = o.contact_id;
    END IF;
    IF v_contact.id IS NOT NULL THEN
      v_same := btrim(coalesce(nullif(btrim(v_contact.full_name), ''), o.client_name));
      v_first := coalesce(nullif(btrim(v_contact.first_name), ''), split_part(v_same, ' ', 1));
      v_last := coalesce(nullif(btrim(v_contact.last_name), ''),
        CASE WHEN nullif(btrim(v_contact.first_name), '') IS NULL THEN btrim(substr(v_same, length(split_part(v_same, ' ', 1)) + 1)) ELSE '' END);
      v_buyer := jsonb_build_object('type', 'private', 'organization', NULL, 'private', jsonb_build_object(
        'contact_id', v_contact.id, 'first_name', v_first, 'last_name', v_last,
        'street', coalesce(nullif(btrim(v_contact.street), ''), nullif(btrim(v_contact.address), ''), ''),
        'postal_code', coalesce(v_contact.postal_code, ''), 'city', coalesce(v_contact.city, ''),
        'email', coalesce(v_contact.email, ''), 'phone', coalesce(nullif(btrim(v_contact.phone), ''), v_contact.mobile, '')));
    ELSE
      v_same := btrim(o.client_name);
      v_buyer := jsonb_build_object('type', 'private', 'organization', NULL, 'private', jsonb_build_object(
        'contact_id', NULL, 'first_name', split_part(v_same, ' ', 1),
        'last_name', btrim(substr(v_same, length(split_part(v_same, ' ', 1)) + 1)),
        'street', '', 'postal_code', '', 'city', '', 'email', '', 'phone', coalesce(o.recipient_phone, '')));
      v_warnings := v_warnings || 'Klient wypożyczenia nie jest w bazie kontaktów — uzupełnij adres nabywcy.'::text;
    END IF;
  END IF;

  SELECT string_agg(coalesce(inv.invoice_number, 'szkic'), ', ' ORDER BY ri.created_at) INTO v_same
    FROM public.rental_invoices ri JOIN public.invoices inv ON inv.id = ri.invoice_id
   WHERE ri.rental_id = o.id AND ri.kind = v_kind AND coalesce(inv.status, '') <> 'cancelled';
  IF v_same IS NOT NULL THEN
    v_warnings := v_warnings || format('Do wypożyczenia jest już dołączona faktura tego rodzaju: %s. Sprawdź, czy nie wystawiasz jej drugi raz.', v_same);
  END IF;

  RETURN jsonb_build_object(
    'rental', jsonb_build_object('id', o.id, 'number', o.number, 'title', o.title, 'status', o.status, 'client_name', o.client_name,
      'starts_at', o.starts_at, 'ends_at', o.ends_at),
    'kind', v_kind,
    'company_id', o.my_company_id,
    'buyer', v_buyer,
    'sale_date', v_sale,
    'items', v_items,
    'totals', jsonb_build_object('net', v_net, 'vat', v_vat, 'gross', v_net + v_vat),
    'invoices', (SELECT coalesce(jsonb_agg(jsonb_build_object('invoice_id', ri.invoice_id, 'kind', ri.kind, 'invoice_number', inv.invoice_number,
        'status', inv.status, 'total_gross', inv.total_gross) ORDER BY ri.created_at), '[]'::jsonb)
        FROM public.rental_invoices ri JOIN public.invoices inv ON inv.id = ri.invoice_id WHERE ri.rental_id = o.id),
    'warnings', to_jsonb(v_warnings),
    'notes', to_jsonb(v_notes));
END $function$;

CREATE OR REPLACE FUNCTION public.rental_link_issued_invoice(p_rental uuid, p_invoice uuid, p_kind text DEFAULT 'rental')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  o public.rental_orders%ROWTYPE;
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'rental');
  v_number text;
BEGIN
  PERFORM private.require_crm_employee();
  IF v_kind NOT IN ('rental', 'deposit', 'charges') THEN
    RAISE EXCEPTION 'Nieznany rodzaj faktury wypożyczenia.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.rental_orders WHERE id = p_rental FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono wypożyczenia.' USING ERRCODE = 'P0002'; END IF;
  SELECT i.invoice_number INTO v_number FROM public.invoices i WHERE i.id = p_invoice;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nie znaleziono faktury.' USING ERRCODE = '22023'; END IF;
  IF NOT (public.rental_can(p_rental, 'sales_manage')
          OR (public.rental_can(p_rental, 'sales_view') AND coalesce(public.can_manage_invoice(p_invoice), false))) THEN
    RAISE EXCEPTION 'Nie masz uprawnień do powiązania tej faktury z wypożyczeniem.' USING ERRCODE = '42501';
  END IF;
  IF o.status IN ('draft', 'cancelled') THEN
    RAISE EXCEPTION 'Fakturę dołącza się do zarezerwowanego wypożyczenia.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.rental_invoices(rental_id, invoice_id, kind, created_by)
  VALUES (p_rental, p_invoice, v_kind, public.sales_employee_id())
  ON CONFLICT (rental_id, invoice_id) DO UPDATE SET kind = EXCLUDED.kind;
  PERFORM private.rental_log(p_rental, 'sales', 'invoice_linked',
    jsonb_build_object('invoice_id', p_invoice, 'number', v_number, 'kind', v_kind));
  RETURN jsonb_build_object('rental_id', o.id, 'rental_number', o.number, 'invoice_id', p_invoice, 'invoice_number', v_number, 'kind', v_kind);
END $function$;

REVOKE ALL ON FUNCTION private.rental_days_text(numeric), private.rental_vat_code(numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  public.rental_invoice_options(uuid, uuid, uuid), public.rental_invoice_prefill(uuid, text), public.rental_link_issued_invoice(uuid, uuid, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.rental_invoice_options(uuid, uuid, uuid), public.rental_invoice_prefill(uuid, text), public.rental_link_issued_invoice(uuid, uuid, text)
TO authenticated, service_role;

COMMENT ON FUNCTION public.rental_invoice_options(uuid, uuid, uuid) IS
  'Formularz faktury → „Powiąż fakturę z: Wypożyczenie”: wypożyczenia (bez szkiców i anulowanych), najpierw wybranego nabywcy. docs/rental.md.';
COMMENT ON FUNCTION public.rental_invoice_prefill(uuid, text) IS
  'Faktura za wypożyczenie: nabywca, działalność, data sprzedaży i pozycje (rental — po rabatach, charges — naliczenia, deposit — kaucja brutto). docs/rental.md.';
COMMENT ON FUNCTION public.rental_link_issued_invoice(uuid, uuid, text) IS
  'Dołączenie wystawionej faktury do wypożyczenia — sprzedaż wypożyczenia albo wystawiający faktury działalności faktury. docs/rental.md.';
