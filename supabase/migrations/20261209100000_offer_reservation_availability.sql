-- Akceptacja oferty → okno „Zarezerwuj sprzęt” (CRM `ReserveEquipmentModal`, Mac, serwer `offerReservation.ts`):
-- dostępność sprzętu liczona tak samo jak w magazynie, w karcie wydarzenia i w blokadzie bazy dla zestawów.
--
-- Do tej pory `get_offer_equipment_for_reservation` liczyła jako zajęte w innych wydarzeniach tylko pozycje z
-- `reservation_status` = reserved_pending / reserved_confirmed / in_use, czyli wyłącznie sprzęt zarezerwowany przy
-- akceptacji innych ofert. Sprzęt dodany ręcznie do wydarzenia (zakładka Sprzęt / checklista) ma `reservation_status`
-- = planned, więc okno go nie widziało i pokazywało ten sprzęt jako wolny — choć magazyn, karta wydarzenia
-- (`check_equipment_inventory_for_event`), konflikty w kreatorze ofert (`equipment_bookings`) i blokada zestawów
-- (`validate_event_kit_inventory`) traktują go jako zarezerwowany. Dodatkowo okno:
--   * nie liczyło sprzętu zajętego jako składnik zestawów w innych wydarzeniach (ani zestawów zajętych przez składniki),
--   * liczyło rezerwacje z wydarzeń anulowanych, pozycje usunięte z oferty i sprzęt z wynajmu zewnętrznego,
--   * dla sprzętu bez egzemplarzy (sama liczba sztuk w magazynie) pokazywało stan 0.
--
-- Teraz obowiązuje jedna reguła (jak `validate_event_kit_inventory`): zajęte są pozycje wydarzeń nieanulowanych
-- nachodzących na termin, ze statusem reserved / in_use, bez usuniętych z oferty i bez wynajmu zewnętrznego — sprzęt
-- bezpośrednio i jako składnik zestawów, kable, wypożyczenia klientom (`rental_equipment_demand`). W tym samym
-- wydarzeniu liczony jest sprzęt dodany ręcznie (zostaje po akceptacji), a nie pozycje ofert tego wydarzenia (akceptacja
-- zastępuje sprzęt tej oferty i usuwa sprzęt ofert odrzuconych). Stan: sprawne egzemplarze albo liczba sztuk
-- (`kit_component_usable_stock`); zestaw — liczba zestawów pomniejszona o zajęte i ograniczona wolnymi składnikami.
-- Wynik ma te same pola co dotąd (item_type, item_id, item_name, required_qty, total_qty, reserved_qty, available_qty,
-- has_conflict, shortage_qty) — CRM, Mac i telefon działają bez zmian. Migracja nie zmienia danych.

begin;

-- Zajętość w terminie wydarzenia (bez pozycji ofert tego wydarzenia): zestaw (`p_kit_id`) — liczba zestawów;
-- sprzęt / kabel — sztuki bezpośrednio, jako składnik zestawów i (sprzęt) wypożyczenia klientom.
create or replace function private.offer_reservation_demand(
  p_event_id uuid, p_start timestamptz, p_end timestamptz, p_equipment_id uuid, p_cable_id uuid, p_kit_id uuid
)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with active as (
    select r.equipment_id, r.cable_id, r.kit_id, r.quantity
    from public.event_equipment r
    join public.events e on e.id = r.event_id
    where not coalesce(r.use_external_rental, false)
      and not coalesce(r.removed_from_offer, false)
      and coalesce(r.status::text, 'reserved') in ('reserved', 'in_use')
      and coalesce(e.status::text, '') <> 'cancelled'
      and (
        (r.event_id <> p_event_id
          and e.event_date < p_end
          and coalesce(e.event_end_date, e.event_date + interval '1 day') > p_start)
        or (r.event_id = p_event_id and r.offer_id is null)
      )
  ), demand as (
    select r.quantity::numeric as qty from active r
    where p_kit_id is not null and r.kit_id = p_kit_id
    union all
    select r.quantity::numeric from active r
    where p_kit_id is null
      and ((p_equipment_id is not null and r.equipment_id = p_equipment_id)
        or (p_cable_id is not null and r.cable_id = p_cable_id))
    union all
    select r.quantity::numeric * i.quantity
    from active r
    join public.equipment_kit_items i on i.kit_id = r.kit_id
    where p_kit_id is null
      and i.equipment_id is not distinct from p_equipment_id
      and i.cable_id is not distinct from p_cable_id
    union all
    select public.rental_equipment_demand(p_equipment_id, p_start, p_end)::numeric
    where p_kit_id is null and p_equipment_id is not null
  )
  select coalesce(ceil(sum(qty)), 0)::integer from demand;
$function$;

revoke all on function private.offer_reservation_demand(uuid, timestamptz, timestamptz, uuid, uuid, uuid) from public;

create or replace function public.get_offer_equipment_for_reservation(p_offer_id uuid, p_package_id uuid default null::uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event_id uuid;
  v_start_date timestamptz;
  v_end_date timestamptz;
  v_result jsonb := '[]'::jsonb;
  v_scope record;
  v_component record;
  v_item_name text;
  v_total_qty integer;
  v_reserved_qty integer;
  v_available_qty integer;
  v_free numeric;
begin
  perform private.require_crm_employee();  -- tylko pracownik CRM (bez anon i konta portalu)

  select evt.id, evt.event_date, coalesce(evt.event_end_date, evt.event_date + interval '1 day')
  into v_event_id, v_start_date, v_end_date
  from public.offers offer_row
  join public.events evt on evt.id = offer_row.event_id
  where offer_row.id = p_offer_id;

  if v_event_id is null then
    return '[]'::jsonb;
  end if;

  for v_scope in
    select * from public.get_offer_selected_equipment(p_offer_id, p_package_id)
  loop
    if v_scope.item_type = 'item' then
      select item.name into v_item_name from public.equipment_items item where item.id = v_scope.item_id;
      v_total_qty := floor(public.kit_component_usable_stock(v_scope.item_id, null))::integer;
      v_reserved_qty := private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, v_scope.item_id, null, null);
      v_available_qty := greatest(0, v_total_qty - v_reserved_qty);
    else
      select kit.name, case when kit.is_active and kit.deleted_at is null then greatest(coalesce(kit.quantity, 0), 0) else 0 end
      into v_item_name, v_total_qty
      from public.equipment_kits kit
      where kit.id = v_scope.item_id;
      v_total_qty := coalesce(v_total_qty, 0);
      v_available_qty := greatest(0, v_total_qty
        - private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, null, null, v_scope.item_id));
      -- Zestaw jest dostępny tylko wtedy, gdy są wolne jego składniki.
      for v_component in
        select kit_item.equipment_id, kit_item.cable_id, sum(kit_item.quantity)::numeric as per_kit
        from public.equipment_kit_items kit_item
        where kit_item.kit_id = v_scope.item_id
          and (kit_item.equipment_id is not null or kit_item.cable_id is not null)
        group by kit_item.equipment_id, kit_item.cable_id
        having sum(kit_item.quantity) > 0
      loop
        v_free := public.kit_component_usable_stock(v_component.equipment_id, v_component.cable_id)
          - private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, v_component.equipment_id, v_component.cable_id, null);
        v_available_qty := least(v_available_qty, greatest(0, floor(v_free / v_component.per_kit))::integer);
      end loop;
      v_reserved_qty := greatest(0, v_total_qty - v_available_qty);
    end if;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'item_type', v_scope.item_type,
      'item_id', v_scope.item_id,
      'item_name', coalesce(v_item_name, 'Sprzęt'),
      'required_qty', v_scope.qty,
      'total_qty', coalesce(v_total_qty, 0),
      'reserved_qty', coalesce(v_reserved_qty, 0),
      'available_qty', v_available_qty,
      'has_conflict', v_available_qty < v_scope.qty,
      'shortage_qty', greatest(0, v_scope.qty - v_available_qty)
    ));
  end loop;

  return v_result;
end;
$function$;

comment on function public.get_offer_equipment_for_reservation(uuid, uuid) is
  'Sprzęt akceptowanej oferty z dostępnością w terminie wydarzenia — ta sama reguła zajętości co magazyn, karta wydarzenia i validate_event_kit_inventory (także sprzęt dodany ręcznie do wydarzeń).';

commit;
