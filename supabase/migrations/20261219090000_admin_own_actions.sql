-- Administrator (właściciel) nie akceptuje sam siebie — audyt 18.12.2026 (decyzja właściciela: „jestem autorem i adminem, nie liczę
-- sobie prowizji, więc nie mogę mieć przycisków akceptacji rabatów, prowizji i rzeczy, które wymagają mojej akceptacji”).
-- Opis: docs/admin-own-actions.md.
--
--   1. Zakupy (`purchase_submit`): rozliczenie miesiąca administratora z prawem zatwierdzania w działalności jest od razu
--      zatwierdzone (koszty zakupów zatwierdzone), bez powiadomień „do zatwierdzenia”. Pozostali — jak dotąd.
--   2. Nieobecności: wpis administratora (własny albo za pracownika) jest od razu zatwierdzony
--      (`employee_absences_admin_auto_approve`); powiadomienie o wniosku nie trafia do osoby nieobecnej ani wpisującego
--      (`notify_absence_request`).
--   3. Social media (`social_post_transition`): administrator zatwierdza własny post od razu ze szkicu (albo z „do poprawy”) —
--      bez „Wyślij do akceptacji”.
--   4. Kampanie mailingowe: `approve_mailing_campaign_directly` — osoba z prawem zatwierdzania zatwierdza szkic od razu
--      (te same sprawdzenia co przekazanie do zatwierdzenia, w jednej transakcji).
--   5. Oferty (`get_offer_guardrail_status`): znacznik `own` — oferta zalogowanej osoby; akceptujący nie dostaje przy własnej
--      ofercie „Zaakceptuj warunki”, tylko informację, że wysyła bez akceptacji.
-- Funkcje są podmieniane przez dokładne fragmenty treści (pg_get_functiondef → replace) tylko na wersji, na której powstała
-- migracja (md5); ponowne uruchomienie niczego nie zmienia.

begin;

do $mig$
declare
  patches text[] := array[
    $t$public$t$, $t$purchase_submit$t$, $t$9ec059d50be981396e10ff33b9694a89$t$, $t$9a22a9d0616166730ae0eb8abaee191c$t$,
    $t$  RETURNING * INTO s;

  SELECT nullif(btrim(concat_ws(' ', e.name, e.surname)), '') INTO v_name FROM public.employees e WHERE e.id = v_actor;$t$,
    $t$  RETURNING * INTO s;

  -- Administrator rozlicza własne zakupy na własną odpowiedzialność: od razu zatwierdzone, bez powiadomień (u519).
  IF private.employee_is_crm_admin(v_actor) AND private.purchase_can_approve(p_company) THEN
    UPDATE public.purchase_settlements SET status = 'approved', decided_at = now(), decided_by = v_actor WHERE id = s.id;
    UPDATE public.event_costs ec SET status = 'approved', updated_at = now()
      FROM public.external_invoices x
     WHERE ec.external_invoice_id = x.id AND ec.from_purchase AND x.purchased_by = v_actor AND x.my_company_id = p_company
       AND x.invoice_date >= v_from AND x.invoice_date < v_to AND coalesce(ec.status, '') NOT IN ('rejected', 'approved', 'paid');
    RETURN public.purchase_month(p_year, p_month, NULL);
  END IF;

  SELECT nullif(btrim(concat_ws(' ', e.name, e.surname)), '') INTO v_name FROM public.employees e WHERE e.id = v_actor;$t$,
    $t$public$t$, $t$notify_absence_request$t$, $t$818f62664f3f513d5be282d8bd7e25f0$t$, $t$7b6a8a318e08e278ce06b94ff3291ae2$t$,
    $t$WHERE 'employees_manage' = ANY(permissions)
OR 'admin' = ANY(permissions)
)
LOOP$t$,
    $t$WHERE ('employees_manage' = ANY(permissions)
OR 'admin' = ANY(permissions))
-- Bez powiadomienia o własnym wniosku — ani osoby nieobecnej, ani wpisującego (u519).
AND id IS DISTINCT FROM NEW.employee_id
AND id IS DISTINCT FROM NEW.created_by
)
LOOP$t$,
    $t$public$t$, $t$social_post_transition$t$, $t$d1c6b8df0b1de29d64318dd3b396be67$t$, $t$9c316cf8ce581a6164b505277ca3f8c3$t$,
    $t$    IF p_action = 'approve' AND v_post.status <> 'in_review'
      OR p_action = 'request_changes'$t$,
    $t$    -- Administrator zatwierdza własny post od razu ze szkicu — bez wysyłania do akceptacji (u519).
    IF p_action = 'approve' AND v_post.status <> 'in_review'
         AND NOT (v_admin AND v_post.author_id = v_actor AND v_post.status IN ('draft', 'changes_requested'))
      OR p_action = 'request_changes'$t$,
    $t$public$t$, $t$get_offer_guardrail_status$t$, $t$99b3fa0ab85e6f07f587967974b1c2e8$t$, $t$10809229bc28c9ca480850d37e68f213$t$,
    $t$    'can_send', (result->>'can_send')::boolean OR can_approve);$t$,
    $t$    'can_send', (result->>'can_send')::boolean OR can_approve,
    -- Oferta zalogowanej osoby — akceptujący nie akceptuje sam siebie (u519).
    'own', EXISTS (SELECT 1 FROM public.offers o WHERE o.id = p_offer_id
                    AND o.created_by IS NOT NULL AND o.created_by IN (public.current_crm_employee_id(), auth.uid())));$t$
  ];
  i integer := 1;
  def text;
  v_md5 text;
begin
  while i <= array_length(patches, 1) loop
    select pg_get_functiondef(p.oid), md5(p.prosrc) into def, v_md5
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = patches[i] and p.proname = patches[i + 1];
    if def is null then
      raise exception 'Brak funkcji %.% — przerwano bez zmian.', patches[i], patches[i + 1];
    end if;
    if v_md5 = patches[i + 2] then
      if (length(def) - length(replace(def, patches[i + 4], ''))) / length(patches[i + 4]) <> 1 then
        raise exception 'Funkcja %.% — fragment do zmiany nie występuje dokładnie raz. Przerwano bez zmian.', patches[i], patches[i + 1];
      end if;
      execute replace(def, patches[i + 4], patches[i + 5]);
    elsif v_md5 <> patches[i + 3] then
      raise exception 'Funkcja %.% różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
        patches[i], patches[i + 1], v_md5;
    end if;
    i := i + 6;
  end loop;
end $mig$;

-- 2. Nieobecność wpisana przez administratora — od razu zatwierdzona (zatwierdza ją wpisujący administrator).
create or replace function private.employee_absence_admin_auto_approve()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor uuid := public.current_crm_employee_id();
begin
  if new.approval_status = 'pending' and v_actor is not null and private.employee_is_crm_admin(v_actor) then
    new.approval_status := 'approved';
    new.approved_by := v_actor;
    new.approved_at := now();
  end if;
  return new;
end;
$function$;

revoke all on function private.employee_absence_admin_auto_approve() from public, anon, authenticated;

drop trigger if exists employee_absences_admin_auto_approve on public.employee_absences;
create trigger employee_absences_admin_auto_approve
  before insert on public.employee_absences
  for each row execute function private.employee_absence_admin_auto_approve();

-- 4. Kampania: zatwierdzenie od razu ze szkicu (przekazanie i zatwierdzenie w jednej transakcji, te same sprawdzenia).
create or replace function public.approve_mailing_campaign_directly(p_campaign_id uuid, p_note text default null)
returns public.mailing_campaigns
language plpgsql
security invoker
set search_path to 'public'
as $function$
begin
  if not public.can_approve_marketing_campaigns() then
    raise exception 'Kampanię od razu zatwierdza osoba z uprawnieniem do zatwierdzania — przekaż ją do zatwierdzenia.'
      using errcode = '42501';
  end if;
  perform public.submit_mailing_campaign_for_approval(p_campaign_id);
  return public.approve_mailing_campaign(p_campaign_id, p_note);
end;
$function$;

revoke all on function public.approve_mailing_campaign_directly(uuid, text) from public, anon;
grant execute on function public.approve_mailing_campaign_directly(uuid, text) to authenticated, service_role;

comment on function public.approve_mailing_campaign_directly(uuid, text) is
  'Kampania: zatwierdzenie szkicu od razu przez osobę z prawem zatwierdzania (przekazanie + zatwierdzenie w jednej transakcji). Opis: docs/admin-own-actions.md.';

commit;
