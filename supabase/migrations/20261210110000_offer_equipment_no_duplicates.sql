-- Sprzęt z oferty nie dubluje sprzętu dodanego już ręcznie do eventu (CRM, Mac, telefon — ta sama baza).
--
-- Do tej pory akceptacja oferty (`reserve_selected_equipment`, okno „Zarezerwuj sprzęt”) i zapis sprzętu oferty do eventu
-- (`sync_offer_equipment_to_event`, kreator oferty i eventu) zawsze dopisywały pełne ilości z oferty, nawet gdy ten sam
-- sprzęt był już w evencie dodany ręcznie (checklista: „Dodane bezpośrednio” + „Z oferty / importu” — ta sama pozycja
-- dwa razy, podwójna rezerwacja, magazyn widzi brak). Okno rezerwacji dodatkowo liczyło ręcznie dodaną pozycję jako zajętą
-- i pokazywało „0 dostępne” dla sprzętu, który już czeka w evencie.
--
-- Teraz obowiązuje jedna reguła: sprzęt dodany ręcznie do eventu (ten sam sprzęt / zestaw / kabel, bez wynajmu
-- zewnętrznego) pokrywa tyle samo z oferty — oferta dopisuje tylko brakującą różnicę, a gdy ręczna pozycja wystarcza,
-- nie dopisuje nic. W evencie jest więc tyle, ile większa z ilości (ręczna albo z oferty), bez dubli. Kolejność pokrycia:
-- najpierw sprzęt rezerwowany, potem zaakceptowane braki. Okno rezerwacji nie liczy pokrytej części jako zajętej
-- (nowe pole `in_event_qty` — ile już jest w evencie). Sprzęt dodany ręcznie zostaje bez zmian.
--
-- Jednorazowo: w trwających i przyszłych eventach (bez wydanej checklisty) pozycje zaakceptowanych ofert, które dublują
-- ręcznie dodany sprzęt, są zmniejszane o pokrytą ilość (pozycja w całości pokryta — usuwana). Pozycji z zaznaczeniami
-- checklisty (spakowane, załadowane) migracja nie rusza. Eventy minione zostają bez zmian.
-- Stara 3-argumentowa wersja `reserve_selected_equipment` (bez sprawdzania uprawnień, nieużywana) traci dostęp z aplikacji.

begin;

-- Ile tego samego sprzętu jest w evencie dodane ręcznie (bez oferty, bez wynajmu zewnętrznego).
create or replace function private.event_manual_equipment_qty(p_event_id uuid, p_equipment_id uuid, p_kit_id uuid, p_cable_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(sum(greatest(coalesce(ee.quantity, 0), 0)), 0)::integer
    from public.event_equipment ee
   where ee.event_id = p_event_id
     and ee.offer_id is null
     and not coalesce(ee.removed_from_offer, false)
     and not coalesce(ee.use_external_rental, false)
     and ee.equipment_id is not distinct from p_equipment_id
     and ee.kit_id is not distinct from p_kit_id
     and ee.cable_id is not distinct from p_cable_id
$function$;

revoke all on function private.event_manual_equipment_qty(uuid, uuid, uuid, uuid) from public;

-- Akceptacja oferty z rezerwacją — bez zmian poza dopisywaniem tylko różnicy ponad sprzęt dodany ręcznie.
create or replace function public.reserve_selected_equipment(p_offer_id uuid, p_items jsonb, p_accepted_shortages jsonb, p_package_id uuid default null::uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event_id uuid;
  v_item jsonb;
  v_shortage jsonb;
  v_inserted_count integer := 0;
  v_shortage_count integer := 0;
  v_rejected_count integer := 0;
  v_covered_count integer := 0;
  v_snapshot jsonb;
  inquiry_uuid uuid; selected_uuid uuid; amendment_source uuid; source_offer public.offers;
  -- Pozostała ilość pokryta sprzętem dodanym ręcznie, po kluczu „item:<id>” / „kit:<id>”.
  v_cover jsonb := '{}'::jsonb;
  v_key text;
  v_requested integer;
  v_left integer;
  v_qty integer;
begin
  perform private.require_crm_employee();  -- P0: tylko pracownik CRM (bez anon i konta portalu)
  if not public.sales_can_manage_offer(p_offer_id) then raise exception 'Brak uprawnień do akceptacji oferty'; end if;
  select inquiry_id into inquiry_uuid from public.offers where id=p_offer_id;
  if inquiry_uuid is not null then
    select accepted_offer_id into selected_uuid from public.tasks where id=inquiry_uuid for update;
    select source_offer_id into amendment_source from public.offer_amendments where offer_id=p_offer_id;
    if amendment_source is not null and selected_uuid=amendment_source then
      -- The pointer and reservations switch in this same transaction; any error rolls both back.
      update public.tasks set accepted_offer_id=p_offer_id where id=inquiry_uuid;
      selected_uuid:=p_offer_id;
    end if;
    if selected_uuid is not null and selected_uuid<>p_offer_id then raise exception 'Wybrano inny wariant. Otwórz negocjacje ponownie przed zmianą.'; end if;
  end if;
  select source_offer_id into amendment_source from public.offer_amendments where offer_id=p_offer_id;
  if amendment_source is not null then
    select * into strict source_offer from public.offers where id=amendment_source for update;
    if not public.sales_can_manage_offer(amendment_source) then raise exception 'Brak uprawnień do zmiany oferty'; end if;
    if not exists(select 1 from public.offers where id=p_offer_id and status='accepted') then
      if source_offer.status<>'accepted' or not exists(
        select 1 from public.offers where id=p_offer_id and event_id=source_offer.event_id
        and inquiry_id is not distinct from source_offer.inquiry_id
      ) then raise exception 'Poprzednia oferta lub jej powiązanie uległy zmianie. Odśwież ofertę.'; end if;
      if exists(select 1 from public.event_equipment where offer_id=amendment_source and reservation_status::text not in ('planned','reserved_pending')) then
        raise exception 'Sprzęt został już przyjęty do przygotowania lub wydany. Uzgodnij zmianę rezerwacji z magazynem.';
      end if;
    end if;
  end if;
  perform 1 from public.offers where id=p_offer_id for update;
  perform set_config('mavinci.sales_decision','yes',true);
  select event_id
  into v_event_id
  from public.offers
  where id = p_offer_id;

  if v_event_id is null then
    raise exception 'Nie znaleziono eventu oferty';
  end if;

  if p_package_id is not null and not exists (
    select 1
    from public.offer_packages
    where id = p_package_id and offer_id = p_offer_id
  ) then
    raise exception 'Wybrany pakiet nie należy do oferty';
  end if;

  if p_package_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'package_id', package.id,
      'package_name', package.name,
      'product_id', item.product_id,
      'product_variant_id', item.product_variant_id,
      'variant_name', variant.name,
      'quantity', item.quantity
    ) order by item.display_order), '[]'::jsonb)
    into v_snapshot
    from public.offer_packages package
    join public.offer_package_items item on item.package_id = package.id
    left join public.offer_product_variants variant on variant.id = item.product_variant_id
    where package.id = p_package_id;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
      'offer_item_id', item.id,
      'product_id', item.product_id,
      'product_variant_id', item.product_variant_id,
      'variant_name', variant.name,
      'quantity', item.quantity
    ) order by item.display_order), '[]'::jsonb)
    into v_snapshot
    from public.offer_items item
    left join public.offer_product_variants variant on variant.id = item.product_variant_id
    where item.offer_id = p_offer_id;
  end if;

  delete from public.event_equipment
  where event_id = v_event_id and offer_id = p_offer_id;

  for v_item in
    select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_key := case when v_item->>'item_type' = 'item' then 'item:' else 'kit:' end || (v_item->>'item_id');
    if not v_cover ? v_key then
      v_cover := v_cover || jsonb_build_object(v_key, case when v_item->>'item_type' = 'item'
        then private.event_manual_equipment_qty(v_event_id, (v_item->>'item_id')::uuid, null, null)
        else private.event_manual_equipment_qty(v_event_id, null, (v_item->>'item_id')::uuid, null) end);
    end if;
    v_requested := greatest(coalesce((v_item->>'qty')::integer, 0), 0);
    v_left := (v_cover->>v_key)::integer;
    v_qty := v_requested - least(v_left, v_requested);
    v_cover := jsonb_set(v_cover, array[v_key], to_jsonb(v_left - least(v_left, v_requested)));
    if v_qty < v_requested then v_covered_count := v_covered_count + 1; end if;
    if v_qty > 0 then
      if v_item->>'item_type' = 'item' then
        insert into public.event_equipment(
          event_id, offer_id, equipment_id, quantity, reservation_status, auto_added
        )
        values (
          v_event_id,
          p_offer_id,
          (v_item->>'item_id')::uuid,
          v_qty,
          'reserved_pending',
          true
        );
      else
        insert into public.event_equipment(
          event_id, offer_id, kit_id, quantity, reservation_status, auto_added
        )
        values (
          v_event_id,
          p_offer_id,
          (v_item->>'item_id')::uuid,
          v_qty,
          'reserved_pending',
          true
        );
      end if;
      v_inserted_count := v_inserted_count + 1;
    end if;
  end loop;

  for v_shortage in
    select * from jsonb_array_elements(coalesce(p_accepted_shortages, '[]'::jsonb))
  loop
    v_key := case when v_shortage->>'item_type' = 'item' then 'item:' else 'kit:' end || (v_shortage->>'item_id');
    if not v_cover ? v_key then
      v_cover := v_cover || jsonb_build_object(v_key, case when v_shortage->>'item_type' = 'item'
        then private.event_manual_equipment_qty(v_event_id, (v_shortage->>'item_id')::uuid, null, null)
        else private.event_manual_equipment_qty(v_event_id, null, (v_shortage->>'item_id')::uuid, null) end);
    end if;
    v_requested := greatest(coalesce((v_shortage->>'shortage_qty')::integer, 0), 0);
    v_left := (v_cover->>v_key)::integer;
    v_qty := v_requested - least(v_left, v_requested);
    v_cover := jsonb_set(v_cover, array[v_key], to_jsonb(v_left - least(v_left, v_requested)));
    if v_qty < v_requested then v_covered_count := v_covered_count + 1; end if;
    if v_qty > 0 then
      if v_shortage->>'item_type' = 'item' then
        insert into public.event_equipment(
          event_id, offer_id, equipment_id, quantity, reservation_status, is_optional, auto_added
        )
        values (
          v_event_id,
          p_offer_id,
          (v_shortage->>'item_id')::uuid,
          v_qty,
          'planned',
          true,
          true
        );
      else
        insert into public.event_equipment(
          event_id, offer_id, kit_id, quantity, reservation_status, is_optional, auto_added
        )
        values (
          v_event_id,
          p_offer_id,
          (v_shortage->>'item_id')::uuid,
          v_qty,
          'planned',
          true,
          true
        );
      end if;
      v_shortage_count := v_shortage_count + 1;
    end if;
  end loop;

  update public.offers
  set status = 'accepted',
      accepted_at = now(),
      accepted_package_id = p_package_id,
      accepted_variant_selections = v_snapshot
  where id = p_offer_id;

  update public.offers
  set status = 'rejected'
  where event_id = v_event_id
    and id <> p_offer_id
    and status = 'accepted';
  get diagnostics v_rejected_count = row_count;

  delete from public.event_equipment
  where event_id = v_event_id
    and offer_id in (
      select id
      from public.offers
      where event_id = v_event_id and status = 'rejected'
    );

  update public.events
  set has_equipment_shortage = (v_shortage_count > 0)
  where id = v_event_id;

  if inquiry_uuid is not null then
    update public.tasks set accepted_offer_id=p_offer_id,inquiry_stage='won',next_action_at=null where id=inquiry_uuid;
    perform public.sales_log(inquiry_uuid,'acceptance','Zaakceptowano ofertę i zapisano rezerwacje',jsonb_build_object('offer_id',p_offer_id));
  end if;
  return jsonb_build_object(
    'success', true,
    'reserved_count', v_inserted_count,
    'shortage_count', v_shortage_count,
    'covered_count', v_covered_count,
    'rejected_offers_count', v_rejected_count,
    'accepted_package_id', p_package_id,
    'variant_selections', v_snapshot
  );
end;
$function$;

comment on function public.reserve_selected_equipment(uuid, jsonb, jsonb, uuid) is
  'Akceptacja oferty z rezerwacją sprzętu. Sprzęt dodany już ręcznie do eventu pokrywa tyle samo z oferty — oferta dopisuje tylko różnicę (bez dubli).';

-- Stara wersja bez pakietu i bez sprawdzania uprawnień — aplikacje używają wersji z `p_package_id`.
revoke execute on function public.reserve_selected_equipment(uuid, jsonb, jsonb) from public, anon, authenticated;

-- Sprzęt oferty w evencie (kreator oferty i eventu) — tylko różnica ponad sprzęt dodany ręcznie.
create or replace function public.sync_offer_equipment_to_event(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event_id uuid;
begin
  perform private.require_crm_employee();  -- P0: tylko pracownik CRM (bez anon i konta portalu)
  select event_id into v_event_id
  from public.offers
  where id = p_offer_id;

  if v_event_id is null then
    return;
  end if;

  delete from public.event_equipment
  where event_id = v_event_id
    and offer_id = p_offer_id;

  insert into public.event_equipment (
    event_id, equipment_id, quantity, status, offer_id, auto_added, auto_quantity, removed_from_offer, offer_quantity
  )
  select v_event_id, x.item_id, x.qty, 'reserved', p_offer_id, true, x.qty, false, x.qty
  from (
    select f.equipment_item_id as item_id,
           (sum(f.qty) - private.event_manual_equipment_qty(v_event_id, f.equipment_item_id, null, null))::integer as qty
    from public.get_offer_equipment_final(p_offer_id) f
    where f.equipment_item_id is not null
    group by f.equipment_item_id
  ) x
  where x.qty > 0;

  insert into public.event_equipment (
    event_id, kit_id, quantity, status, offer_id, auto_added, auto_quantity, removed_from_offer, offer_quantity
  )
  select v_event_id, x.kit_id, x.qty, 'reserved', p_offer_id, true, x.qty, false, x.qty
  from (
    select f.equipment_kit_id as kit_id,
           (sum(f.qty) - private.event_manual_equipment_qty(v_event_id, null, f.equipment_kit_id, null))::integer as qty
    from public.get_offer_equipment_final(p_offer_id) f
    where f.equipment_kit_id is not null
    group by f.equipment_kit_id
  ) x
  where x.qty > 0;
end;
$function$;

comment on function public.sync_offer_equipment_to_event(uuid) is
  'Sprzęt oferty w evencie — tylko różnica ponad ten sam sprzęt dodany ręcznie (bez dubli).';

-- Okno „Zarezerwuj sprzęt”: sprzęt dodany ręcznie, który pokrywa ofertę, nie jest liczony jako zajęty (`in_event_qty`).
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
      -- Zestaw jest dostępny tylko wtedy, gdy są wolne jego składniki (składniki zestawów już w evencie — jak wyżej).
      for v_component in
        select kit_item.equipment_id, kit_item.cable_id, sum(kit_item.quantity)::numeric as per_kit
        from public.equipment_kit_items kit_item
        where kit_item.kit_id = v_scope.item_id
          and (kit_item.equipment_id is not null or kit_item.cable_id is not null)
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
  'Sprzęt akceptowanej oferty z dostępnością w terminie wydarzenia (reguła zajętości jak magazyn i validate_event_kit_inventory); sprzęt dodany już ręcznie do eventu pokrywa ofertę (in_event_qty) i nie jest liczony jako zajęty.';

-- Jednorazowo: duble w trwających i przyszłych eventach (pozycje zaakceptowanych ofert ponad sprzęt dodany ręcznie).
do $cleanup$
declare
  v_group record;
  v_row record;
  v_left integer;
  v_cut integer;
  v_updated integer := 0;
  v_deleted integer := 0;
begin
  for v_group in
    select ee.event_id, ee.equipment_id, ee.kit_id, ee.cable_id,
           private.event_manual_equipment_qty(ee.event_id, ee.equipment_id, ee.kit_id, ee.cable_id) as manual_qty
      from public.event_equipment ee
      join public.offers o on o.id = ee.offer_id and o.status = 'accepted'
      join public.events e on e.id = ee.event_id
     where e.status::text not in ('cancelled', 'completed', 'invoiced', 'settled')
       and coalesce(e.event_end_date, e.event_date) >= now() - interval '1 day'
       and not exists (select 1 from public.event_equipment_checklists cl
                        where cl.event_id = ee.event_id and cl.dispatch_confirmed_at is not null)
       and not coalesce(ee.removed_from_offer, false)
       and not coalesce(ee.use_external_rental, false)
     group by ee.event_id, ee.equipment_id, ee.kit_id, ee.cable_id
  loop
    continue when v_group.manual_qty <= 0;
    v_left := v_group.manual_qty;
    for v_row in
      select ee.*
        from public.event_equipment ee
        join public.offers o on o.id = ee.offer_id and o.status = 'accepted'
       where ee.event_id = v_group.event_id
         and ee.equipment_id is not distinct from v_group.equipment_id
         and ee.kit_id is not distinct from v_group.kit_id
         and ee.cable_id is not distinct from v_group.cable_id
         and not coalesce(ee.removed_from_offer, false)
         and not coalesce(ee.use_external_rental, false)
         and not coalesce(ee.is_loaded, false)
         and not exists (select 1 from public.event_equipment_checks c where c.event_equipment_id = ee.id)
       order by coalesce(ee.is_optional, false), ee.created_at, ee.id
    loop
      exit when v_left <= 0;
      v_cut := least(v_left, greatest(coalesce(v_row.quantity, 0), 0));
      continue when v_cut <= 0;
      if v_cut >= v_row.quantity then
        delete from public.event_equipment where id = v_row.id;
        v_deleted := v_deleted + 1;
      else
        update public.event_equipment
           set quantity = v_row.quantity - v_cut,
               auto_quantity = case when auto_quantity is null then null else least(auto_quantity, v_row.quantity - v_cut) end,
               offer_quantity = case when offer_quantity is null then null else least(offer_quantity, v_row.quantity - v_cut) end
         where id = v_row.id;
        v_updated := v_updated + 1;
      end if;
      v_left := v_left - v_cut;
    end loop;
  end loop;
  raise notice 'Duble sprzętu z ofert: usunięto % pozycji, zmniejszono %', v_deleted, v_updated;
end
$cleanup$;

commit;
