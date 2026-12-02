-- Zestawy w zestawach — etap 1: model i zasady dostępności w bazie (magazyn, rezerwacje, oferty).
--
-- Zestaw może teraz zawierać inne zestawy (`equipment_kit_items.child_kit_id`) obok pojedynczego sprzętu i kabli,
-- także na kilku poziomach (najwyżej 5). Zasada: zarezerwowanie zestawu zabiera jego zestawy (w ilościach z zestawu)
-- i cały sprzęt w nich — nic nie jest pomijane ani liczone dwa razy:
--   * `equipment_kit_tree` — wszystkie zestawy w zestawie (także zagnieżdżone) z łączną krotnością;
--   * `equipment_kit_leaf_items` — zestaw rozłożony do pojedynczego sprzętu i kabli (ilości przemnożone przez krotności);
--     dla zestawów bez zagnieżdżeń to dokładnie dotychczasowa lista składników.
-- Magazyn: zestaw nie może zawierać siebie ani zestawu, w którym już jest; zestaw będący częścią innych nie może mieć mniej
-- sztuk, niż wymagają zestawy nadrzędne, ani zostać wyłączony. Rezerwacje: liczba zestawów sprawdzana także dla zestawów
-- w zestawie (rezerwacje zestawów nadrzędnych zabierają ich sztuki), sprzęt — z rozłożenia do pojedynczego sprzętu.
-- Okno „Zarezerwuj sprzęt” liczy dostępność zestawu z wolnych zestawów w nim i wolnego sprzętu.
-- Kolejne etapy (kreator zestawów w magazynie, produkty, oferty, eventy, checklisty, wynajem, Mac, telefon) — osobno.
-- Migracja nie zmienia danych (żaden zestaw nie zawiera jeszcze zestawów).

begin;

-- 1. Zestaw jako składnik zestawu.
alter table public.equipment_kit_items
  add column if not exists child_kit_id uuid references public.equipment_kits(id) on delete restrict;

alter table public.equipment_kit_items drop constraint if exists equipment_kit_items_item_type_check;
alter table public.equipment_kit_items
  add constraint equipment_kit_items_item_type_check check (num_nonnulls(equipment_id, cable_id, child_kit_id) = 1);

create index if not exists equipment_kit_items_child_kit_idx on public.equipment_kit_items (child_kit_id) where child_kit_id is not null;

comment on column public.equipment_kit_items.child_kit_id is
  'Zestaw w zestawie (zamiast sprzętu albo kabla). Zarezerwowanie zestawu zabiera jego zestawy i cały sprzęt w nich.';

-- 2. Bez pętli i najwyżej 5 poziomów.
create or replace function private.equipment_kit_items_nesting_guard()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_parent text;
  v_child text;
  v_down integer;
  v_up integer;
begin
  if new.child_kit_id is null then
    return new;
  end if;
  select name into v_parent from public.equipment_kits where id = new.kit_id;
  select name into v_child from public.equipment_kits where id = new.child_kit_id;
  if new.child_kit_id = new.kit_id then
    raise exception 'Zestaw „%” nie może zawierać samego siebie.', coalesce(v_parent, 'Zestaw') using errcode = '23514';
  end if;
  -- Czy zestaw nadrzędny jest już w zestawie dodawanym (pętla)?
  if exists (
    with recursive down(kit_id, depth) as (
      select new.child_kit_id, 0
      union all
      select i.child_kit_id, d.depth + 1
        from public.equipment_kit_items i
        join down d on i.kit_id = d.kit_id
       where i.child_kit_id is not null and d.depth < 20
    )
    select 1 from down where kit_id = new.kit_id
  ) then
    raise exception '„%” zawiera już „%” — zestawy nie mogą zawierać się nawzajem.', coalesce(v_child, 'Zestaw'), coalesce(v_parent, 'zestaw')
      using errcode = '23514';
  end if;
  -- Głębokość: poziomy pod dodawanym zestawem + poziomy nad zestawem nadrzędnym + 2 nie mogą przekroczyć 5.
  with recursive down(kit_id, depth) as (
    select new.child_kit_id, 0
    union all
    select i.child_kit_id, d.depth + 1 from public.equipment_kit_items i join down d on i.kit_id = d.kit_id
     where i.child_kit_id is not null and d.depth < 20
  )
  select max(depth) into v_down from down;
  with recursive up(kit_id, depth) as (
    select new.kit_id, 0
    union all
    select i.kit_id, u.depth + 1 from public.equipment_kit_items i join up u on i.child_kit_id = u.kit_id
     where u.depth < 20
  )
  select max(depth) into v_up from up;
  if coalesce(v_down, 0) + coalesce(v_up, 0) + 2 > 5 then
    raise exception 'Zestawy można zagnieżdżać najwyżej na 5 poziomach.' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.equipment_kit_items_nesting_guard() from public;

drop trigger if exists equipment_kit_items_nesting_guard on public.equipment_kit_items;
create trigger equipment_kit_items_nesting_guard
  before insert or update of kit_id, child_kit_id on public.equipment_kit_items
  for each row execute function private.equipment_kit_items_nesting_guard();

-- 3. Rozłożenie zestawów.
create or replace view public.equipment_kit_tree with (security_invoker = true) as
with recursive tree(kit_id, child_kit_id, quantity, depth) as (
  select i.kit_id, i.child_kit_id, i.quantity::numeric, 1
    from public.equipment_kit_items i
   where i.child_kit_id is not null
  union all
  select t.kit_id, i.child_kit_id, t.quantity * i.quantity, t.depth + 1
    from tree t
    join public.equipment_kit_items i on i.kit_id = t.child_kit_id
   where i.child_kit_id is not null and t.depth < 10
)
select kit_id, child_kit_id, sum(quantity) as quantity
  from tree
 group by kit_id, child_kit_id;

comment on view public.equipment_kit_tree is
  'Zestawy w zestawie (także zagnieżdżone) z łączną krotnością na jeden zestaw nadrzędny.';

create or replace view public.equipment_kit_leaf_items with (security_invoker = true) as
with expanded(kit_id, equipment_id, cable_id, quantity) as (
  select i.kit_id, i.equipment_id, i.cable_id, i.quantity::numeric
    from public.equipment_kit_items i
   where i.child_kit_id is null
  union all
  select t.kit_id, i.equipment_id, i.cable_id, t.quantity * i.quantity
    from public.equipment_kit_tree t
    join public.equipment_kit_items i on i.kit_id = t.child_kit_id
   where i.child_kit_id is null
)
select kit_id, equipment_id, cable_id, sum(quantity) as quantity
  from expanded
 group by kit_id, equipment_id, cable_id;

comment on view public.equipment_kit_leaf_items is
  'Zestaw rozłożony do pojedynczego sprzętu i kabli (z zestawów w zestawie, ilości przemnożone); bez zagnieżdżeń = lista składników.';

grant select on public.equipment_kit_tree, public.equipment_kit_leaf_items to authenticated, service_role;

-- 4. Magazyn: sprzęt w zestawach i zestawy w zestawach.
create or replace function public.validate_physical_kit_inventory()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_component record;
  v_child record;
  v_need numeric;
  v_stock numeric;
  v_name text;
  v_active boolean;
begin
  if tg_table_name = 'equipment_kits' then
    v_id := new.id;
    -- Zestaw będący częścią innych zestawów: nie może zniknąć ani mieć mniej sztuk, niż wymagają zestawy nadrzędne.
    select coalesce(sum(p.quantity::numeric * i.quantity), 0) into v_need
      from equipment_kit_items i
      join equipment_kits p on p.id = i.kit_id
     where i.child_kit_id = v_id and p.is_active and p.deleted_at is null;
    if v_need > 0 then
      if not (new.is_active and new.deleted_at is null) then
        raise exception '„%” jest częścią innych zestawów — najpierw usuń go z tych zestawów.', new.name using errcode = '23514';
      end if;
      if v_need > greatest(coalesce(new.quantity, 0), 0) then
        raise exception '„%”: zestawy nadrzędne wymagają % szt., zestawów jest %.', new.name, v_need, coalesce(new.quantity, 0)
          using errcode = '23514';
      end if;
    end if;
  else
    v_id := case when tg_op = 'DELETE' then old.kit_id else new.kit_id end;
  end if;

  if not exists (select 1 from equipment_kits k where k.id = v_id and k.is_active and k.deleted_at is null) then
    return null;
  end if;

  if not exists (select 1 from equipment_kit_items i where i.kit_id = v_id) then
    raise exception 'Zestaw musi zawierać przynajmniej jeden składnik.' using errcode = '23514';
  end if;

  -- Pojedynczy sprzęt i kable w zestawie (każdy zestaw liczy swój sprzęt; zestawy w zestawie — swój, osobno).
  for v_component in
    select distinct equipment_id, cable_id from equipment_kit_items where kit_id = v_id and child_kit_id is null
  loop
    select coalesce(sum(k.quantity::numeric * i.quantity), 0) into v_need
      from equipment_kit_items i
      join equipment_kits k on k.id = i.kit_id
     where k.is_active and k.deleted_at is null
       and i.child_kit_id is null
       and i.equipment_id is not distinct from v_component.equipment_id
       and i.cable_id is not distinct from v_component.cable_id;
    v_stock := public.kit_component_usable_stock(v_component.equipment_id, v_component.cable_id);
    select coalesce((select name from equipment_items where id = v_component.equipment_id),
                    (select name from cables where id = v_component.cable_id), 'Składnik')
      into v_name;
    if v_need > v_stock then
      raise exception '%: wszystkie zestawy wymagają %, sprawnych w magazynie %, brakuje %.', v_name, v_need, v_stock, v_need - v_stock
        using errcode = '23514';
    end if;
  end loop;

  -- Zestawy w zestawie: wszystkie zestawy nadrzędne razem nie mogą wymagać więcej sztuk, niż jest.
  for v_child in
    select distinct child_kit_id from equipment_kit_items where kit_id = v_id and child_kit_id is not null
  loop
    select k.name, coalesce(k.quantity, 0), k.is_active and k.deleted_at is null
      into v_name, v_stock, v_active
      from equipment_kits k where k.id = v_child.child_kit_id;
    if not coalesce(v_active, false) then
      raise exception 'Zestaw „%” jest nieaktywny — nie może być częścią innego zestawu.', coalesce(v_name, 'Zestaw')
        using errcode = '23514';
    end if;
    select coalesce(sum(p.quantity::numeric * i.quantity), 0) into v_need
      from equipment_kit_items i
      join equipment_kits p on p.id = i.kit_id
     where i.child_kit_id = v_child.child_kit_id and p.is_active and p.deleted_at is null;
    if v_need > v_stock then
      raise exception '„%”: zestawy nadrzędne wymagają % szt., zestawów jest %.', v_name, v_need, v_stock using errcode = '23514';
    end if;
  end loop;

  return null;
end;
$function$;

-- 5. Rezerwacje w eventach: zestaw, zestawy w nim i cały ich sprzęt.
create or replace function public.validate_event_kit_inventory()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_row event_equipment%rowtype;
  v_event events%rowtype;
  v_total numeric;
  v_stock numeric;
  v_kit record;
  v_component record;
  v_name text;
  v_from timestamptz;
  v_to timestamptz;
begin
  select * into v_row from event_equipment where id = new.id;
  if not found or v_row.kit_id is null or coalesce(v_row.use_external_rental, false) or coalesce(v_row.removed_from_offer, false)
     or coalesce(v_row.status::text, 'reserved') not in ('reserved', 'in_use') then
    return null;
  end if;
  -- Permit reducing an existing shortage and editing notes after a breakdown.
  if tg_op = 'UPDATE' then
    if old.kit_id is not distinct from v_row.kit_id and old.event_id = v_row.event_id and old.quantity >= v_row.quantity
       and not coalesce(old.use_external_rental, false) and not coalesce(old.removed_from_offer, false)
       and coalesce(old.status::text, 'reserved') in ('reserved', 'in_use') then
      return null;
    end if;
  end if;
  select * into v_event from events where id = v_row.event_id;
  if v_event.status::text = 'cancelled' then
    return null;
  end if;
  v_from := v_event.event_date;
  v_to := coalesce(v_event.event_end_date, v_event.event_date + interval '1 day');

  -- Ten zestaw i zestawy w nim: rezerwacje (także zestawów nadrzędnych) nie mogą przekroczyć liczby zestawów.
  for v_kit in
    select x.kit_id from (
      select v_row.kit_id as kit_id, 0 as ord
      union all
      select t.child_kit_id, 1 from equipment_kit_tree t where t.kit_id = v_row.kit_id
    ) x order by x.ord
  loop
    select k.quantity, k.name into v_stock, v_name
      from equipment_kits k where k.id = v_kit.kit_id and k.is_active and k.deleted_at is null;
    if not found then
      select k.name into v_name from equipment_kits k where k.id = v_kit.kit_id;
      raise exception 'Zestaw „%” jest nieaktywny.', coalesce(v_name, 'Zestaw') using errcode = '23514';
    end if;
    with active as (
      select r.* from event_equipment r join events e on e.id = r.event_id
       where not coalesce(r.use_external_rental, false) and not coalesce(r.removed_from_offer, false)
         and coalesce(r.status::text, 'reserved') in ('reserved', 'in_use') and coalesce(e.status::text, '') <> 'cancelled'
         and (e.id = v_event.id or (e.event_date < v_to and coalesce(e.event_end_date, e.event_date + interval '1 day') > v_from))
    )
    select coalesce(sum(qty), 0) into v_total from (
      select r.quantity::numeric as qty from active r where r.kit_id = v_kit.kit_id
      union all
      select r.quantity::numeric * t.quantity from active r join equipment_kit_tree t on t.kit_id = r.kit_id
       where t.child_kit_id = v_kit.kit_id
    ) d;
    if v_total > v_stock then
      raise exception '%: rezerwacje wymagają % zestawów, posiadasz %.', v_name, v_total, v_stock using errcode = '23514';
    end if;
  end loop;

  -- Cały sprzęt zestawu (także z zestawów w nim) wobec wszystkich rezerwacji w terminie.
  for v_component in
    select distinct equipment_id, cable_id from equipment_kit_leaf_items where kit_id = v_row.kit_id
  loop
    with active as (
      select r.* from event_equipment r join events e on e.id = r.event_id
       where not coalesce(r.use_external_rental, false) and not coalesce(r.removed_from_offer, false)
         and coalesce(r.status::text, 'reserved') in ('reserved', 'in_use') and coalesce(e.status::text, '') <> 'cancelled'
         and (e.id = v_event.id or (e.event_date < v_to and coalesce(e.event_end_date, e.event_date + interval '1 day') > v_from))
    ), demand as (
      select r.quantity::numeric as qty from active r
       where (v_component.equipment_id is not null and r.equipment_id = v_component.equipment_id)
          or (v_component.cable_id is not null and r.cable_id = v_component.cable_id)
      union all
      select r.quantity::numeric * i.quantity from active r join equipment_kit_leaf_items i on i.kit_id = r.kit_id
       where i.equipment_id is not distinct from v_component.equipment_id and i.cable_id is not distinct from v_component.cable_id
      union all
      -- Rental: składnik wypożyczony klientowi w terminie eventu.
      select public.rental_equipment_demand(v_component.equipment_id, v_from, v_to)::numeric
       where v_component.equipment_id is not null
    )
    select coalesce(sum(qty), 0) into v_total from demand;
    v_stock := public.kit_component_usable_stock(v_component.equipment_id, v_component.cable_id);
    if v_total > v_stock then
      select coalesce((select name from equipment_items where id = v_component.equipment_id),
                      (select name from cables where id = v_component.cable_id), 'Składnik')
        into v_name;
      raise exception '%: rezerwacje wymagają %, sprawnych %, brakuje %.', v_name, v_total, v_stock, v_total - v_stock
        using errcode = '23514';
    end if;
  end loop;
  return null;
end;
$function$;

-- 6. Zajętość do okna rezerwacji: zestaw — także rezerwacje zestawów nadrzędnych; sprzęt — z rozłożenia zestawów.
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
    select r.quantity::numeric * t.quantity
    from active r
    join public.equipment_kit_tree t on t.kit_id = r.kit_id
    where p_kit_id is not null and t.child_kit_id = p_kit_id
    union all
    select r.quantity::numeric from active r
    where p_kit_id is null
      and ((p_equipment_id is not null and r.equipment_id = p_equipment_id)
        or (p_cable_id is not null and r.cable_id = p_cable_id))
    union all
    select r.quantity::numeric * i.quantity
    from active r
    join public.equipment_kit_leaf_items i on i.kit_id = r.kit_id
    where p_kit_id is null
      and i.equipment_id is not distinct from p_equipment_id
      and i.cable_id is not distinct from p_cable_id
    union all
    select public.rental_equipment_demand(p_equipment_id, p_start, p_end)::numeric
    where p_kit_id is null and p_equipment_id is not null
  )
  select coalesce(ceil(sum(qty)), 0)::integer from demand;
$function$;

-- 7. Okno „Zarezerwuj sprzęt”: zestaw dostępny, gdy są wolne zestawy w nim i cały jego sprzęt.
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
  v_child record;
  v_item_name text;
  v_total_qty integer;
  v_reserved_qty integer;
  v_available_qty integer;
  v_free numeric;
  v_in_event integer;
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
      v_in_event := least(private.event_manual_equipment_qty(v_event_id, v_scope.item_id, null, null), greatest(v_scope.qty, 0)::integer);
      v_total_qty := floor(public.kit_component_usable_stock(v_scope.item_id, null))::integer;
      v_reserved_qty := greatest(0, private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, v_scope.item_id, null, null) - v_in_event);
      v_available_qty := greatest(0, v_total_qty - v_reserved_qty);
    else
      select kit.name, case when kit.is_active and kit.deleted_at is null then greatest(coalesce(kit.quantity, 0), 0) else 0 end
      into v_item_name, v_total_qty
      from public.equipment_kits kit
      where kit.id = v_scope.item_id;
      v_in_event := least(private.event_manual_equipment_qty(v_event_id, null, v_scope.item_id, null), greatest(v_scope.qty, 0)::integer);
      v_total_qty := coalesce(v_total_qty, 0);
      v_available_qty := greatest(0, v_total_qty
        - greatest(0, private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, null, null, v_scope.item_id) - v_in_event));
      -- Zestaw jest dostępny tylko wtedy, gdy są wolne zestawy w nim (także zagnieżdżone) i wszystkie jego składniki
      -- (składniki i zestawy już w evencie — jak wyżej).
      for v_child in
        select tree.child_kit_id, tree.quantity as per_kit,
               case when kit.is_active and kit.deleted_at is null then greatest(coalesce(kit.quantity, 0), 0) else 0 end as stock
        from public.equipment_kit_tree tree
        join public.equipment_kits kit on kit.id = tree.child_kit_id
        where tree.kit_id = v_scope.item_id and tree.quantity > 0
      loop
        v_free := v_child.stock
          - private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, null, null, v_child.child_kit_id)
          + v_in_event * v_child.per_kit;
        v_available_qty := least(v_available_qty, greatest(0, floor(v_free / v_child.per_kit))::integer);
      end loop;
      for v_component in
        select kit_item.equipment_id, kit_item.cable_id, sum(kit_item.quantity)::numeric as per_kit
        from public.equipment_kit_leaf_items kit_item
        where kit_item.kit_id = v_scope.item_id
        group by kit_item.equipment_id, kit_item.cable_id
        having sum(kit_item.quantity) > 0
      loop
        v_free := public.kit_component_usable_stock(v_component.equipment_id, v_component.cable_id)
          - private.offer_reservation_demand(v_event_id, v_start_date, v_end_date, v_component.equipment_id, v_component.cable_id, null)
          + v_in_event * v_component.per_kit;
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
      'in_event_qty', v_in_event,
      'has_conflict', v_available_qty < v_scope.qty,
      'shortage_qty', greatest(0, v_scope.qty - v_available_qty)
    ));
  end loop;

  return v_result;
end;
$function$;

comment on function public.get_offer_equipment_for_reservation(uuid, uuid) is
  'Sprzęt akceptowanej oferty z dostępnością w terminie wydarzenia (zestawy: wolne zestawy w nim i cały sprzęt, także zagnieżdżony); sprzęt dodany już ręcznie do eventu pokrywa ofertę (in_event_qty).';

commit;
