-- Podsumowanie eventu → „Nowa pozycja” → Pracownik → zasada wpisana w formularzu: opis kosztu według formy wypłaty
-- (gotówka z zysku / umowa o pracę / umowa zlecenie / faktura lub rachunek), np. „Ryczałt 500,00 zł gotówką z zysku → koszt
-- firmy 762,08 zł (z CIT 19% i podatkiem od dywidendy 19%)”. Liczenie bez zmian (`compensation_hour_cost`, jak w Personelu).
-- Opis: docs/event-settlement-costs.md → „Ekipa z wynagrodzenia, gotówka z zysku, nowa pozycja”.
--
-- Zabezpieczenie: funkcja jest podmieniana tylko na wersji z 20261205120000 (albo już tej — ponowne uruchomienie).

DO $guard$
DECLARE v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'private' AND p.proname = 'settlement_pay_cost';
  IF v_md5 IS NULL OR v_md5 NOT IN ('d457d43dfb4cbe4da8db0bf83328ae81', 'a3af6a61984780c80aabde438bcc63a4') THEN
    RAISE EXCEPTION 'Funkcja private.settlement_pay_cost różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
      coalesce(v_md5, 'brak');
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.settlement_pay_cost(p_pay jsonb, p_day date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_settings jsonb; v_ref numeric; v_norm numeric; v_basis text := p_pay->>'pay_basis'; v_amount numeric;
  v_profile jsonb; v_hour numeric; v_month numeric; v_fixed numeric;
BEGIN
  SELECT to_jsonb(s) INTO v_settings FROM public.compensation_settings s WHERE s.id = 1;
  v_ref := (v_settings->>'reference_hours')::numeric;
  v_norm := private.month_norm_hours(p_day);
  BEGIN v_amount := (p_pay->>'amount')::numeric; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Nieprawidłowa kwota wynagrodzenia.'; END;
  IF v_amount IS NULL OR v_amount < 0 OR v_amount >= 10000000 THEN RAISE EXCEPTION 'Podaj kwotę wynagrodzenia.'; END IF;
  IF v_basis NOT IN ('hourly', 'monthly', 'fixed') THEN RAISE EXCEPTION 'Wybierz: stawka godzinowa, pensja miesięczna albo ryczałt.'; END IF;
  v_profile := jsonb_build_object(
    'pay_basis', CASE WHEN v_basis = 'hourly' THEN 'hourly' ELSE 'monthly' END,
    'rate_basis', CASE WHEN p_pay->>'rate_basis' = 'gross' THEN 'gross' ELSE 'net' END,
    'contract_kind', CASE WHEN p_pay->>'contract_kind' IN ('employment', 'mandate') THEN p_pay->>'contract_kind' ELSE 'other' END,
    'funding_source', CASE WHEN p_pay->>'funding_source' = 'dividend' THEN 'dividend' ELSE 'company' END,
    'hourly_rate', CASE WHEN v_basis = 'hourly' THEN v_amount ELSE 0 END,
    'monthly_salary', CASE WHEN v_basis = 'hourly' THEN 0 ELSE v_amount END);
  v_hour := private.compensation_hour_cost(v_profile, v_settings, NULL);
  IF v_hour IS NULL THEN RAISE EXCEPTION 'Nie udało się policzyć kosztu — sprawdź Ustawienia → Wynagrodzenia.'; END IF;
  IF v_basis = 'monthly' THEN
    v_month := round(v_hour * v_ref, 2);
    v_hour := round(v_month / v_norm, 2);
  ELSIF v_basis = 'fixed' THEN
    v_fixed := round(v_hour * v_ref, 2);
    v_hour := NULL;
  ELSE
    v_hour := round(v_hour, 2);
  END IF;
  RETURN jsonb_build_object('pay_basis', v_basis, 'hourly_cost', v_hour, 'monthly_cost', v_month, 'fixed_cost', v_fixed,
    'norm_hours', v_norm, 'month', private.pl_month_label(p_day),
    'summary',
      CASE v_basis WHEN 'monthly' THEN 'Pensja ' || private.pl_money(v_amount) || ' zł / mies.'
                   WHEN 'fixed' THEN 'Ryczałt ' || private.pl_money(v_amount) || ' zł'
                   ELSE 'Stawka ' || private.pl_money(v_amount) || ' zł/h' END
      || CASE WHEN v_profile->>'funding_source' = 'dividend' THEN ' gotówką z zysku'
              WHEN v_profile->>'contract_kind' IN ('employment', 'mandate')
                THEN CASE WHEN v_profile->>'rate_basis' = 'gross' THEN ' brutto' ELSE ' netto' END
                     || CASE WHEN v_profile->>'contract_kind' = 'employment' THEN ' · umowa o pracę' ELSE ' · umowa zlecenie' END
              ELSE CASE WHEN v_profile->>'rate_basis' = 'gross' THEN ' brutto' ELSE ' netto' END || ' z faktury / rachunku' END
      || ' → koszt firmy '
      || CASE v_basis
           WHEN 'monthly' THEN format('%s zł / mies. ÷ %s h (%s) = %s zł/h', private.pl_money(v_month), private.pl_number(v_norm),
                                      private.pl_month_label(p_day), private.pl_money(v_hour))
           WHEN 'fixed' THEN private.pl_money(v_fixed) || ' zł'
           ELSE private.pl_money(v_hour) || ' zł/h' END
      || CASE WHEN v_profile->>'funding_source' = 'dividend'
                THEN format(' (z CIT %s%% i podatkiem od dywidendy %s%%)', private.pl_number(coalesce((v_settings->>'cit_rate')::numeric, 0)),
                            private.pl_number(coalesce((v_settings->>'dividend_rate')::numeric, 0)))
              WHEN v_profile->>'contract_kind' IN ('employment', 'mandate') THEN ' (z ZUS i podatkami)'
              ELSE '' END);
END $function$;

REVOKE ALL ON FUNCTION private.settlement_pay_cost(jsonb, date) FROM PUBLIC, anon, authenticated;
