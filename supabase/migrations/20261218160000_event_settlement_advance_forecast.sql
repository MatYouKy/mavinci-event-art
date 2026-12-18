-- Podsumowanie eventu: faktura zaliczkowa nie liczy się obok „Przychód planowany” (prognoza z kalkulacji lub budżetu eventu).
-- Opis: docs/event-settlement-costs.md → „Zaliczka a prognoza przychodu”.
--
-- Do czasu faktury VAT / końcowej (albo przychodu gotówkowego) przychód eventu prognozujemy z zaakceptowanej oferty, a bez
-- oferty — z kalkulacji lub budżetu (`event_financials.expected_revenue`). Prognoza obejmuje całe zamówienie, więc zaliczka
-- jest jej częścią: dotąd była pomijana tylko przy prognozie z oferty, a przy prognozie z kalkulacji liczyła się drugi raz
-- (np. zaliczka 16 260,16 netto + plan 40 459,14 = 56 719,30 przychodu netto). Teraz zaliczka jest widoczna, ale niewliczona,
-- z notatką o źródle prognozy — jak przy ofercie. Po fakturze końcowej bez zmian: liczy się faktura końcowa (pełna wartość),
-- a rozliczona w niej zaliczka nie liczy się drugi raz.
--
-- Zabezpieczenie: funkcja jest podmieniana tylko na wersji z 20261205120000 (albo już tej z tej migracji — ponowne uruchomienie).

DO $guard$
DECLARE v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'private' AND p.proname = 'event_settlement_auto_lines';
  IF v_md5 IS NULL OR v_md5 NOT IN ('4968343ba91c97064774821a8fbc56a2', 'e50ae19fe4bf90441abc56363197f961') THEN
    RAISE EXCEPTION 'Funkcja private.event_settlement_auto_lines różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
      coalesce(v_md5, 'brak');
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.event_settlement_auto_lines(p_event_id uuid)
 RETURNS TABLE(source_type text, source_id uuid, kind text, category text, name text, detail text, line_date date, suggested_net numeric, gross_amount numeric, auto_included boolean, needs_confirmation boolean, auto_note text, sort_order integer, group_id uuid, ref_partner uuid, ref_contact uuid, ref_employee uuid, precedes boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH ev AS (SELECT * FROM public.events WHERE id = p_event_id),
  inv AS (
    SELECT i.*, CASE WHEN a.total_weight > 0 THEN coalesce(a.my_weight, 0) / a.total_weight ELSE 1 END AS share
      FROM public.invoices i
      LEFT JOIN LATERAL (
        SELECT sum(x.allocation_weight) AS total_weight,
               sum(x.allocation_weight) FILTER (WHERE x.event_id = p_event_id) AS my_weight
          FROM public.invoice_event_allocations x WHERE x.invoice_id = i.id) a ON true
     WHERE (i.event_id = p_event_id OR EXISTS (SELECT 1 FROM public.invoice_event_allocations x
                                                WHERE x.invoice_id = i.id AND x.event_id = p_event_id))
       AND NOT coalesce(i.is_proforma, false) AND coalesce(i.invoice_type, 'vat') <> 'proforma'
       AND coalesce(i.status, '') NOT IN ('draft', 'cancelled', 'proforma')
  ),
  full_invoice AS (SELECT EXISTS (SELECT 1 FROM inv WHERE inv.invoice_type IN ('vat', 'final') AND inv.share > 0)
                       OR EXISTS (SELECT 1 FROM public.event_financials f WHERE f.event_id = p_event_id AND coalesce(f.actual_cash_revenue, 0) > 0)
                       AS present),
  off AS (
    SELECT o.*, private.offer_net_amount(o) AS net FROM public.offers o
     WHERE o.event_id = p_event_id AND o.status::text = 'accepted'
  ),
  -- Prognoza przychodu do czasu faktury VAT / końcowej: z zaakceptowanej oferty albo (bez oferty) z kalkulacji lub budżetu.
  revenue_plan AS (SELECT EXISTS (SELECT 1 FROM off) AS from_offer,
                  EXISTS (SELECT 1 FROM off)
                    OR EXISTS (SELECT 1 FROM public.event_financials f WHERE f.event_id = p_event_id AND coalesce(f.expected_revenue, 0) > 0)
                    AS present),
  lines AS (
    -- Faktury sprzedaży. Zaliczka rozliczona w fakturze końcowej nie liczy się drugi raz (jak w raporcie finansowym),
    -- a do czasu faktury końcowej nie liczy się obok prognozy (oferta, kalkulacja, budżet) — ta obejmuje już całe zamówienie.
    SELECT 'invoice'::text AS source_type, i.id AS source_id, 'revenue'::text AS kind, 'revenue'::text AS category,
           coalesce(nullif(btrim(i.invoice_number), ''), 'Faktura bez numeru') AS name,
           concat_ws(' · ',
             CASE i.invoice_type WHEN 'advance' THEN 'Faktura zaliczkowa' WHEN 'final' THEN 'Faktura końcowa (pełna wartość)'
               WHEN 'corrective' THEN 'Faktura korygująca' ELSE 'Faktura VAT' END,
             nullif(btrim(i.buyer_name), ''),
             CASE WHEN i.share < 1 THEN 'udział ' || replace(round(i.share * 100, 1)::text, '.', ',') || '%' END) AS detail,
           i.issue_date AS line_date,
           round(coalesce(i.total_net, 0) * i.share, 2) AS suggested_net,
           round(coalesce(i.total_gross, 0) * i.share, 2) AS gross_amount,
           CASE WHEN fin.number IS NOT NULL THEN false
                WHEN i.invoice_type = 'advance' AND NOT (SELECT present FROM full_invoice) AND (SELECT present FROM revenue_plan) THEN false
                ELSE true END AS auto_included,
           false AS needs_confirmation,
           CASE WHEN fin.number IS NOT NULL THEN 'Rozliczona w fakturze końcowej ' || fin.number || ' — nie liczymy jej drugi raz.'
                WHEN i.invoice_type = 'advance' AND NOT (SELECT present FROM full_invoice) AND (SELECT present FROM revenue_plan)
                  THEN CASE WHEN (SELECT from_offer FROM revenue_plan)
                         THEN 'Zaliczka — do czasu faktury końcowej przychód prognozujemy z oferty.'
                         ELSE 'Zaliczka — do czasu faktury końcowej przychód prognozujemy z kalkulacji lub budżetu eventu.' END END AS auto_note,
           10 AS sort_order, NULL::uuid AS group_id, NULL::uuid AS ref_partner, NULL::uuid AS ref_contact,
           NULL::uuid AS ref_employee, NULL::boolean AS precedes
      FROM inv i
      LEFT JOIN LATERAL (
        SELECT coalesce(nullif(btrim(f.invoice_number), ''), 'bez numeru') AS number
          FROM public.invoices f
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.settled_invoices) = 'array' THEN f.settled_invoices ELSE '[]'::jsonb END) s
         WHERE i.invoice_type = 'advance' AND f.invoice_type = 'final' AND coalesce(f.status, '') NOT IN ('draft', 'cancelled', 'proforma')
           AND s->>'id' = i.id::text
         LIMIT 1) fin ON true
     WHERE i.share > 0
    UNION ALL
    -- Prognoza z zaakceptowanej oferty (do czasu faktury VAT / końcowej albo gotówki).
    SELECT 'offer', o.id, 'revenue', 'revenue',
           'Oferta ' || coalesce(nullif(btrim(o.offer_number), ''), 'bez numeru'),
           CASE WHEN o.commercial_model = 'markup' THEN 'Prognoza z zaakceptowanej oferty (z narzutem sprzedawcy)'
                ELSE 'Prognoza z zaakceptowanej oferty' END,
           o.accepted_at::date, o.net, NULL::numeric,
           NOT (SELECT present FROM full_invoice), false,
           CASE WHEN (SELECT present FROM full_invoice) THEN 'Zastąpiona fakturami sprzedaży lub przychodem gotówkowym.'
                ELSE 'Prognoza — do rozliczenia potrzebna jest faktura sprzedaży.' END,
           20, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM off o
    UNION ALL
    -- Przychód gotówkowy z rozliczenia wydarzenia.
    SELECT 'cash', f.event_id, 'revenue', 'revenue', 'Przychód gotówkowy', 'Z rozliczenia gotówki eventu',
           NULL::date, f.actual_cash_revenue, f.actual_cash_revenue,
           true, true, 'Potwierdź kwotę netto przychodu gotówkowego.', 30,
           NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_financials f
     WHERE f.event_id = p_event_id AND coalesce(f.actual_cash_revenue, 0) > 0
    UNION ALL
    -- Prognoza z kalkulacji / budżetu, gdy nie ma zaakceptowanej oferty.
    SELECT 'forecast', f.event_id, 'revenue', 'revenue', 'Przychód planowany', 'Prognoza z kalkulacji lub budżetu eventu',
           NULL::date, f.expected_revenue, NULL::numeric,
           NOT (SELECT present FROM full_invoice), false,
           'Prognoza — do rozliczenia potrzebna jest faktura sprzedaży.', 40,
           NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_financials f
     WHERE f.event_id = p_event_id AND coalesce(f.expected_revenue, 0) > 0 AND NOT EXISTS (SELECT 1 FROM off)
    UNION ALL
    -- Koszty wydarzenia (także faktury kosztowe KSeF i spoza KSeF przypisane do wydarzenia).
    SELECT 'event_cost', ec.id, 'cost',
           CASE WHEN ec.subcontractor_id IS NOT NULL THEN 'subcontractor' ELSE 'direct_cost' END,
           coalesce(nullif(btrim(ec.name), ''), 'Koszt'),
           concat_ws(' · ', cat.name, coalesce(k.seller_name, x.seller_name, s.company_name),
             CASE WHEN k.id IS NOT NULL THEN 'KSeF ' || coalesce(k.invoice_number, '') WHEN x.id IS NOT NULL THEN 'faktura ' || x.invoice_number END),
           ec.cost_date,
           CASE WHEN k.id IS NOT NULL AND coalesce(k.gross_amount, 0) <> 0 AND k.net_amount IS NOT NULL
                  THEN round(ec.amount * k.net_amount / k.gross_amount, 2)
                WHEN x.id IS NOT NULL AND coalesce(x.amount_gross, 0) <> 0 AND x.amount_net IS NOT NULL
                  THEN round(ec.amount * x.amount_net / x.amount_gross, 2)
                ELSE ec.amount END,
           ec.amount,
           true,
           NOT ((k.id IS NOT NULL AND coalesce(k.gross_amount, 0) <> 0 AND k.net_amount IS NOT NULL)
             OR (x.id IS NOT NULL AND coalesce(x.amount_gross, 0) <> 0 AND x.amount_net IS NOT NULL)),
           CASE WHEN k.id IS NULL AND x.id IS NULL THEN 'Koszt wpisany ręcznie — potwierdź, ile wynosi netto.'
                ELSE 'Netto z faktury kosztowej.' END,
           50, ec.subcontractor_id, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_costs ec
      LEFT JOIN public.event_cost_categories cat ON cat.id = ec.category_id
      LEFT JOIN public.ksef_invoices k ON k.id = ec.ksef_invoice_id
      LEFT JOIN public.external_invoices x ON x.id = ec.external_invoice_id
      LEFT JOIN public.subcontractors s ON s.id = ec.subcontractor_id
     WHERE ec.event_id = p_event_id AND coalesce(ec.status, '') <> 'rejected'
    UNION ALL
    -- Wypłata gotówką z zysku (koszt eventu bez faktury, np. operator z planu oferty, albo pozycja ręczna — przełącznik
    -- „Gotówka z zysku”): koszt CIT i podatku od dywidendy w osobnej pozycji. Kwotę od wypłaty po korekcie i wliczenie razem
    -- z pozycją wypłaty liczy event_settlement_compute (jak przy zleceniach podwykonawców płaconych gotówką).
    SELECT 'cash_cost', ec.id, 'cost', CASE WHEN ec.subcontractor_id IS NOT NULL THEN 'subcontractor' ELSE 'direct_cost' END,
           'Koszt wypłaty gotówką: ' || coalesce(nullif(btrim(ec.name), ''), 'koszt'),
           'wypłata ' || private.pl_money(ec.amount) || ' zł',
           ec.cost_date,
           greatest(0, public.calculate_non_deductible_cash_economic_cost(ec.amount, cs.cit, cs.div) - ec.amount),
           NULL::numeric, true, false,
           format('Gotówka bez faktury nie jest kosztem podatkowym — firma wypłaca ją z zysku po CIT (%s%%) i podatku od dywidendy (%s%%).',
                  private.pl_number(cs.cit), private.pl_number(cs.div)),
           51, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_costs ec
      CROSS JOIN (SELECT coalesce(max(s.cit_rate), 19) AS cit, coalesce(max(s.dividend_rate), 19) AS div
                    FROM public.compensation_settings s WHERE s.id = 1) cs
      LEFT JOIN public.event_settlement_lines ov
        ON ov.event_id = p_event_id AND ov.source_type = 'event_cost' AND ov.source_id = ec.id
     WHERE ec.event_id = p_event_id AND coalesce(ec.status, '') <> 'rejected'
       AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL
       AND coalesce(ov.cash_payout, private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description))
    UNION ALL
    SELECT 'cash_cost', l.id, 'cost', l.category, 'Koszt wypłaty gotówką: ' || l.name,
           'wypłata ' || private.pl_money(l.net_amount) || ' zł',
           l.created_at::date,
           greatest(0, public.calculate_non_deductible_cash_economic_cost(l.net_amount, cs.cit, cs.div) - l.net_amount),
           NULL::numeric, true, false,
           format('Gotówka bez faktury nie jest kosztem podatkowym — firma wypłaca ją z zysku po CIT (%s%%) i podatku od dywidendy (%s%%).',
                  private.pl_number(cs.cit), private.pl_number(cs.div)),
           96, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid, NULL::boolean
      FROM public.event_settlement_lines l
      CROSS JOIN (SELECT coalesce(max(s.cit_rate), 19) AS cit, coalesce(max(s.dividend_rate), 19) AS div
                    FROM public.compensation_settings s WHERE s.id = 1) cs
     WHERE l.event_id = p_event_id AND l.source_type = 'manual' AND l.kind = 'cost' AND coalesce(l.cash_payout, false)
    UNION ALL
    -- Logistyka: paliwo (szacunek z trasy przeliczony na przejechane km, minus paragony za paliwo), opłaty drogowe,
    -- wynajem pojazdów zewnętrznych.
    SELECT * FROM private.event_settlement_logistics_lines(p_event_id)
    UNION ALL
    -- Zlecenia podwykonawców według formy rozliczenia (faktura, gotówka + koszt CIT i dywidendy, umowa cywilnoprawna).
    -- Kwotę pomniejszają koszty tego podwykonawcy już wpisane (np. jego faktura) — liczy event_settlement_compute.
    SELECT * FROM private.event_settlement_subcontractor_lines(p_event_id)
    UNION ALL
    -- Ekipa: osoba po osobie — czas pracy × stawka kosztu firmy, akord i ryczałt z umów w Personelu, plan z etapów.
    SELECT * FROM private.event_settlement_crew_lines(p_event_id)
    UNION ALL
    -- Narzut sprzedawcy zewnętrznego (oferta z narzutem): narzut nie jest naszym przychodem.
    SELECT 'markup', o.id, 'cost', 'external_commission', 'Narzut sprzedawcy zewnętrznego',
           'Oferta ' || coalesce(nullif(btrim(o.offer_number), ''), 'bez numeru') || ' rozliczana narzutem',
           o.accepted_at::date, round(o.net - o.partner_base_net, 2), NULL::numeric,
           coalesce(ev.billing_arrangement, 'direct') = 'direct', false,
           CASE WHEN coalesce(ev.billing_arrangement, 'direct') <> 'direct'
                THEN 'Rozliczenie przez hotel / agencję — narzut jest poza naszą fakturą.'
                ELSE 'Narzut jest w naszej fakturze, ale należy się sprzedawcy.' END,
           80, NULL::uuid, o.sales_partner_id, NULL::uuid, NULL::uuid, NULL::boolean
      FROM off o CROSS JOIN ev
     WHERE o.commercial_model = 'markup' AND o.partner_base_net IS NOT NULL AND o.net > o.partner_base_net
    UNION ALL
    -- Prowizje wpisane ręcznie (koszt firmy). Prowizje liczone przez podsumowanie dochodzą osobno.
    SELECT 'commission', c.id, 'cost', 'external_commission',
           'Prowizja: ' || coalesce(nullif(btrim(c.beneficiary_name), ''), 'odbiorca'),
           'Wpis ręczny' || CASE WHEN c.status = 'paid' THEN ' · wypłacona' WHEN c.status = 'approved' THEN ' · zatwierdzona' ELSE ' · czeka na zatwierdzenie' END,
           c.created_at::date, coalesce(c.company_cost_amount, c.amount), c.amount,
           NOT own.present, false,
           CASE WHEN own.present THEN 'Ręczna prowizja sprzedawcy eventu — prowizje pracowników nie pomniejszają zysku.' END,
           90, NULL::uuid, c.sales_partner_id, c.contact_id, c.employee_id, private.commission_manual_precedes(c)
      FROM public.event_commissions c
      CROSS JOIN LATERAL (SELECT c.employee_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.event_sales_shares sh
         WHERE sh.event_id = p_event_id AND sh.employee_id = c.employee_id) AS present) own
     WHERE c.event_id = p_event_id AND c.status <> 'cancelled' AND c.entry_kind = 'accrual'
       AND c.owner_profit_review_id IS NULL
       AND (c.automatic_source IS NULL OR NOT (c.automatic_source = ANY (private.commission_auto_sources())))
  ),
  -- Koszty zapisane przy akceptacji oferty (`import_costs_from_accepted_offer`) to plan: obsada produktów (ekipa),
  -- transport i logistyka, koszt produktów — netto z oferty. Gdy są dane rzeczywiste — koszt ekipy z czasu pracy / umów
  -- w Personelu albo koszty z zakładki Logistyka (paliwo, opłaty, wynajem) — plan obsady / transportu wyłącza się sam
  -- (można go włączyć z powodem, np. gdy obsadę realizuje zewnętrzny wykonawca bez zlecenia).
  planned AS (
    SELECT ec.id,
           CASE WHEN ec.notes LIKE '% — obsada produktu%' OR cat.name ILIKE '%personel%' OR cat.name ILIKE '%pracown%' THEN 'crew'
                WHEN ec.notes LIKE '% — logistyka wspólna%' OR cat.name ILIKE '%transport%' OR cat.name ILIKE '%logistyk%'
                  OR ec.name LIKE '% (transport)' OR ec.name LIKE '% (logistyka)' THEN 'transport'
                ELSE 'product' END AS plan_kind,
           nullif(btrim(o.offer_number), '') AS offer_number,
           -- Wypłata gotówką w ofercie bez włączonej „Gotówki z zysku” — podpowiedź przy pozycji.
           (ec.payment_method = 'cash'
            AND NOT coalesce(ov.cash_payout, private.event_cost_cash_default(ec.notes, ec.payment_method, ec.description))) AS cash_hint
      FROM public.event_costs ec
      LEFT JOIN public.event_settlement_lines ov
        ON ov.event_id = p_event_id AND ov.source_type = 'event_cost' AND ov.source_id = ec.id
      LEFT JOIN public.event_cost_categories cat ON cat.id = ec.category_id
      LEFT JOIN public.offers o ON o.id::text = substring(ec.notes FROM 'Automatycznie z oferty ([0-9a-f-]{36})')
     WHERE ec.event_id = p_event_id AND ec.notes LIKE 'Automatycznie z oferty %'
       AND ec.ksef_invoice_id IS NULL AND ec.external_invoice_id IS NULL AND ec.subcontractor_id IS NULL
  ),
  actual AS (
    SELECT coalesce(bool_or(l.source_type = 'team' AND l.suggested_net > 0), false) AS crew_known,
           coalesce(bool_or(l.source_type = 'team' AND l.detail LIKE '%z czasu pracy%'), false) AS crew_time,
           coalesce(bool_or(l.source_type IN ('vehicle', 'vehicle_toll', 'vehicle_rental') AND l.suggested_net > 0), false) AS transport_known
      FROM lines l
  )
  SELECT l.source_type, l.source_id, l.kind,
         CASE WHEN p.plan_kind = 'crew' THEN 'team' ELSE l.category END,
         l.name,
         CASE WHEN p.id IS NOT NULL THEN concat_ws(' · ', 'Plan z oferty' || coalesce(' ' || p.offer_number, ''), l.detail) ELSE l.detail END,
         l.line_date, l.suggested_net, l.gross_amount,
         CASE WHEN p.plan_kind = 'crew' THEN NOT a.crew_known
              WHEN p.plan_kind = 'transport' THEN NOT a.transport_known
              ELSE l.auto_included END,
         CASE WHEN p.id IS NOT NULL THEN false ELSE l.needs_confirmation END,
         nullif(concat_ws(' ', CASE WHEN p.plan_kind = 'crew' AND a.crew_known
                THEN 'Zastąpiony kosztem ekipy z czasu pracy i umów w Personelu (pozycje „Ekipa”). Włącz z powodem, jeśli to osobny koszt, np. zewnętrzny wykonawca.'
              WHEN p.plan_kind = 'crew' AND a.crew_time
                THEN 'Plan z oferty. Czas pracy ekipy jest wpisany, ale bez stawki — po uzupełnieniu wynagrodzenia w Personelu koszt policzy się z czasu pracy, a plan wyłączy się sam.'
              WHEN p.plan_kind = 'crew'
                THEN 'Plan z oferty — gdy ekipa wpisze czas pracy (ze stawką w Personelu), koszt policzy się z czasu pracy, a plan wyłączy się sam.'
              WHEN p.plan_kind = 'transport' AND a.transport_known
                THEN 'Zastąpiony kosztami z logistyki (paliwo, opłaty drogowe, wynajem pojazdów). Włącz z powodem, jeśli to osobny koszt.'
              WHEN p.plan_kind = 'transport'
                THEN 'Plan z oferty — gdy w zakładce Logistyka będą pojazdy z trasą, koszt policzy się z logistyki, a plan wyłączy się sam.'
              WHEN p.id IS NOT NULL
                THEN 'Koszt z zaakceptowanej oferty (netto). Gdy przypiszesz fakturę za ten koszt, wyłącz tę pozycję.'
              ELSE l.auto_note END,
           CASE WHEN p.cash_hint
                THEN 'W ofercie: wypłata gotówką — jeśli bez dokumentu (z zysku), włącz „Gotówka z zysku”, aby doliczyć CIT i podatek od dywidendy.' END), ''),
         CASE WHEN p.plan_kind = 'crew' THEN 69 ELSE l.sort_order END,
         l.group_id, l.ref_partner, l.ref_contact, l.ref_employee, l.precedes
    FROM lines l
    CROSS JOIN actual a
    LEFT JOIN planned p ON l.source_type = 'event_cost' AND p.id = l.source_id;
$function$;
