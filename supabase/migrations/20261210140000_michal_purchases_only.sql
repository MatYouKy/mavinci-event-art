-- Michał (technik sceniczny, dział magazynu): tylko Zakupy → „Moje wydatki” (`finances_purchases`), bez budżetów, przychodów,
-- kosztów, prowizji, rozliczenia, ofert i podsumowań eventów.
--
-- Dotąd miał też „Wartości finansowe eventów (budżet, koszty)” (`finances_view`). To uprawnienie z założenia odsłania w każdym
-- widocznym evencie obszary „Kwoty”, „Rozliczenie” i „Dokumenty handlowe” (`get_event_access`, `can_view_event_commercials`)
-- oraz zakładkę „Podsumowanie” — w CRM, na Macu i w telefonie. Zakupy go nie potrzebują: wprowadzanie wydatków i przypinanie
-- ich do eventów sprawdza `finances_purchases` i dostęp do eventu (`current_employee_can_view_event`).
--
-- Migracja zdejmuje z jego konta uprawnienia finansowe i handlowe (poza zakupami) oraz poziomy „Finanse według działalności”;
-- dopisuje `finances_purchases`, gdyby go brakowało. Eventy, kalendarz, magazyn, flota, zespół i reszta — bez zmian.
-- Jak przy zmianie w CRM: Michał dostaje powiadomienie „Zmiana uprawnień” (`notify_permission_changes`), a `updated_at`
-- pozwala otwartemu oknu uprawnień w CRM wykryć zmianę. Powtórne uruchomienie niczego nie zmienia.

DO $$
DECLARE
  v_id constant uuid := 'c8fcc7c1-b395-45ee-9445-dcf40fa48fcd';
  v_remove constant text[] := ARRAY[
    'finances_view', 'finances_manage',
    'offers_view', 'offers_manage', 'offers_create',
    'contracts_view', 'contracts_manage', 'contracts_create',
    'invoices_view', 'invoices_manage'
  ];
  v_row public.employees%ROWTYPE;
  v_permissions text[];
BEGIN
  SELECT * INTO v_row FROM public.employees WHERE id = v_id;
  IF NOT FOUND THEN
    RAISE NOTICE 'Michał (%) — brak konta, nic do zmiany.', v_id;
    RETURN;
  END IF;
  IF v_row.role::text = 'admin' OR v_row.access_level::text = 'admin' OR 'admin' = ANY(coalesce(v_row.permissions, '{}'::text[])) THEN
    RAISE NOTICE 'Michał (%) — konto administratora, uprawnień nie zmieniam.', v_id;
    RETURN;
  END IF;

  -- Kolejność pozostałych uprawnień bez zmian; zakupy na końcu, gdyby ich brakowało.
  v_permissions := ARRAY(
    SELECT x.p FROM unnest(coalesce(v_row.permissions, '{}'::text[])) WITH ORDINALITY AS x(p, n)
    WHERE x.p <> ALL (v_remove) ORDER BY x.n
  );
  IF NOT 'finances_purchases' = ANY(v_permissions) THEN
    v_permissions := v_permissions || 'finances_purchases'::text;
  END IF;

  IF v_permissions IS NOT DISTINCT FROM v_row.permissions
     AND coalesce(v_row.finance_company_access, '{}'::jsonb) = '{}'::jsonb THEN
    RAISE NOTICE 'Michał (%) — ma już tylko zakupy, nic do zmiany.', v_id;
    RETURN;
  END IF;

  UPDATE public.employees
     SET permissions = v_permissions,
         finance_company_access = '{}'::jsonb,
         updated_at = now()
   WHERE id = v_id;
END $$;
