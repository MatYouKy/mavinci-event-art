-- „Zarezerwuj sprzęt” (CRM i Mac): zaakceptowany brak zestawu i „Rozwiąż konflikt” przy zestawie.
-- Opis: docs/offer-reservation.md.
--
-- 1. Zaakceptowany brak (`event_equipment.is_optional` i `reservation_status = 'planned'`, zapis `reserve_selected_equipment`)
--    nie zabiera sprzętu: blokada zestawów `validate_event_kit_inventory` go nie sprawdza i nie liczy, a zajętość w oknie
--    rezerwacji (`private.offer_reservation_demand`) go pomija. Wcześniej brak zestawu kończył zapis błędem
--    „…: rezerwacje wymagają 2, sprawnych 1, brakuje 1” i oferty nie dało się zaakceptować. Zmiana braku w zwykłą
--    rezerwację (bez `is_optional` albo z innym statusem) jest sprawdzana jak dotąd.
-- 2. Zamiennik sprzętu z zestawu oferty: `get_offer_selected_equipment` rozkłada tyle zestawów, ile trzeba, na cały ich sprzęt
--    (także z zestawów w nim) i dopiero wtedy wymienia sprzęt — np. zestaw „2 × lampa” z jedną niesprawną daje
--    „1 × lampa + 1 × zamiennik”. Zestawów z kablami się nie rozkłada (rezerwacja obejmuje sprzęt i zestawy).
--    Zamienniki sprzętu wybranego wprost w ofercie — bez zmian.
-- 3. `get_offer_reservation_substitutes(oferta, 'item'|'kit', id, pakiet)` — zamienniki do okna „Rozwiąż konflikt”:
--    brakujący sprzęt (przy zestawie: jego brakujący sprzęt) i aktywny sprzęt z tej samej kategorii magazynu z liczbą sztuk
--    dostępnych w terminie eventu (ta sama reguła co okno rezerwacji). Wcześniej przy zestawie lista była zawsze pusta,
--    a przy sprzęcie liczyła tylko egzemplarze o statusie „dostępny”, bez terminu.
--
-- Zabezpieczenie: funkcje są podmieniane tylko na wersjach z 20261210130000 / 20261006160000 (albo już tych z tej migracji).

begin;

do $guard$
declare r record; v_md5 text;
begin
  for r in select * from (values
    ('public', 'validate_event_kit_inventory', '51ae6851054579883426fee4f29920a8', 'f60ebf6ef4413ee80230953ca9411a42'),
    ('private', 'offer_reservation_demand', '30211be4b4babea6ef0f2ad7fc2ada98', 'd7ccde11f11266ad57c12a1d81dfa438'),
    ('public', 'get_offer_selected_equipment', '15add80bda2a0930e25fd07803a31204', '5dc17ae4f86112054117882a13adfcb1')
  ) as x(schema_name, fn, before_md5, after_md5) loop
    select md5(p.prosrc) into v_md5 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = r.schema_name and p.proname = r.fn;
    if v_md5 is null or v_md5 not in (r.before_md5, r.after_md5) then
      raise exception 'Funkcja %.% różni się od wersji, na której powstała ta migracja (md5 %) — przerwano bez zmian.',
        r.schema_name, r.fn, coalesce(v_md5, 'brak');
    end if;
  end loop;
end $guard$;

-- 1. Blokada zestawów: zaakceptowany brak nie jest sprawdzany ani liczony.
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
     or coalesce(v_row.status::text, 'reserved') not in ('reserved', 'in_use')
     -- Zaakceptowany brak (okno „Zarezerwuj sprzęt”): pozycja nie zabiera sprzętu, więc nie jest sprawdzana.
     or (coalesce(v_row.is_optional, false) and v_row.reservation_status::text = 'planned') then
    return null;
  end if;
  -- Permit reducing an existing shortage and editing notes after a breakdown.
  if tg_op = 'UPDATE' then
    if old.kit_id is not distinct from v_row.kit_id and old.event_id = v_row.event_id and old.quantity >= v_row.quantity
       and not coalesce(old.use_external_rental, false) and not coalesce(old.removed_from_offer, false)
       and coalesce(old.status::text, 'reserved') in ('reserved', 'in_use')
       and not (coalesce(old.is_optional, false) and old.reservation_status::text = 'planned') then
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
         and not (coalesce(r.is_optional, false) and r.reservation_status::text = 'planned')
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
         and not (coalesce(r.is_optional, false) and r.reservation_status::text = 'planned')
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

-- 1. Zajętość w oknie „Zarezerwuj sprzęt”: bez zaakceptowanych braków.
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
      -- Zaakceptowany brak nie zabiera sprzętu (jak w `validate_event_kit_inventory`).
      and not (coalesce(r.is_optional, false) and r.reservation_status::text = 'planned')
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

-- 2. Sprzęt oferty: zamiennik sprzętu z zestawu rozkłada potrzebne zestawy.
CREATE OR REPLACE FUNCTION public.get_offer_selected_equipment(p_offer_id uuid, p_package_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(item_type text, item_id uuid, qty bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH source_lines AS (
  SELECT
    item.product_id,
    item.product_variant_id,
    item.quantity::numeric AS quantity,
    item.pricing_configuration
  FROM public.offer_items item
  WHERE item.offer_id = p_offer_id
    AND p_package_id IS NULL

  UNION ALL

  SELECT
    item.product_id,
    item.product_variant_id,
    item.quantity,
    CASE WHEN source.product_variant_id IS NOT DISTINCT FROM item.product_variant_id THEN source.pricing_configuration ELSE NULL::jsonb END AS pricing_configuration
  FROM public.offer_package_items item
  JOIN public.offer_packages package ON package.id = item.package_id
  LEFT JOIN public.offer_items source ON source.id=item.offer_item_id AND source.offer_id=package.offer_id
  WHERE package.offer_id = p_offer_id
    AND package.id = p_package_id
), selected_equipment AS (
  SELECT
    source.quantity AS source_quantity,
    equipment.quantity AS equipment_quantity,
    equipment.equipment_item_id,
    equipment.equipment_kit_id
  FROM source_lines source
  CROSS JOIN LATERAL public.resolve_offer_line_equipment(source.product_id, source.product_variant_id, source.pricing_configuration) equipment
  WHERE equipment.is_optional = false
), base_equipment AS (
  SELECT 'item'::text AS item_type, equipment_item_id AS item_id,
    SUM(source_quantity * COALESCE(equipment_quantity, 1))::bigint AS qty
  FROM selected_equipment
  WHERE equipment_item_id IS NOT NULL
  GROUP BY equipment_item_id

  UNION ALL

  SELECT 'kit'::text AS item_type, equipment_kit_id AS item_id,
    SUM(source_quantity * COALESCE(equipment_quantity, 1))::bigint AS qty
  FROM selected_equipment
  WHERE equipment_kit_id IS NOT NULL
  GROUP BY equipment_kit_id
), substitution_sources AS (
  SELECT substitution.from_item_id, SUM(substitution.qty)::numeric AS qty
  FROM public.offer_equipment_substitutions substitution
  WHERE substitution.offer_id = p_offer_id
  GROUP BY substitution.from_item_id
), kit_sources AS (
  -- Zamiennik sprzętu, którego nie ma osobno w ofercie, ale jest w jej zestawie („Rozwiąż konflikt” przy zestawie).
  SELECT source.from_item_id, source.qty - COALESCE(direct.qty, 0) AS rest
  FROM substitution_sources source
  LEFT JOIN base_equipment direct ON direct.item_type = 'item' AND direct.item_id = source.from_item_id
  WHERE source.qty > COALESCE(direct.qty, 0)
), kit_allocation AS (
  SELECT kit.item_id AS kit_id, kit.qty AS kits, leaf.quantity AS per_kit, source.rest,
    COALESCE(SUM(kit.qty * leaf.quantity) OVER (
      PARTITION BY source.from_item_id ORDER BY kit.item_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ), 0) AS covered_before
  FROM kit_sources source
  JOIN public.equipment_kit_leaf_items leaf ON leaf.equipment_id = source.from_item_id AND leaf.quantity > 0
  JOIN base_equipment kit ON kit.item_type = 'kit' AND kit.item_id = leaf.kit_id
  -- Zestawu z kablami nie da się rozłożyć (rezerwacja obejmuje sprzęt i zestawy).
  WHERE NOT EXISTS (
    SELECT 1 FROM public.equipment_kit_leaf_items cable WHERE cable.kit_id = leaf.kit_id AND cable.cable_id IS NOT NULL
  )
), unpacked_kits AS (
  -- Tyle zestawów, ile trzeba, by wymienić sprzęt; zestaw rozkładany jest na cały swój sprzęt (także z zestawów w nim).
  SELECT allocation.kit_id,
    MAX(LEAST(allocation.kits, CEIL(GREATEST(allocation.rest - allocation.covered_before, 0) / allocation.per_kit)))::bigint AS kits
  FROM kit_allocation allocation
  GROUP BY allocation.kit_id
), adjusted_equipment AS (
  SELECT item_type, item_id, qty FROM base_equipment
  UNION ALL
  SELECT 'kit'::text, unpacked.kit_id, -unpacked.kits
  FROM unpacked_kits unpacked
  WHERE unpacked.kits > 0
  UNION ALL
  SELECT 'item'::text, leaf.equipment_id, CEIL(unpacked.kits * leaf.quantity)::bigint
  FROM unpacked_kits unpacked
  JOIN public.equipment_kit_leaf_items leaf ON leaf.kit_id = unpacked.kit_id AND leaf.equipment_id IS NOT NULL
  WHERE unpacked.kits > 0
  UNION ALL
  SELECT 'item'::text, substitution.from_item_id, -substitution.qty::bigint
  FROM public.offer_equipment_substitutions substitution
  WHERE substitution.offer_id = p_offer_id
  UNION ALL
  SELECT 'item'::text, substitution.to_item_id, substitution.qty::bigint
  FROM public.offer_equipment_substitutions substitution
  WHERE substitution.offer_id = p_offer_id
)
SELECT adjusted_equipment.item_type, adjusted_equipment.item_id, SUM(adjusted_equipment.qty)::bigint
FROM adjusted_equipment
GROUP BY adjusted_equipment.item_type, adjusted_equipment.item_id
HAVING SUM(adjusted_equipment.qty) > 0;
$function$
;

-- 3. Zamienniki do „Rozwiąż konflikt”.
create or replace function public.get_offer_reservation_substitutes(
  p_offer_id uuid, p_item_type text, p_item_id uuid, p_package_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_event_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_selection jsonb;
  v_required numeric;
  v_in_event numeric;
  v_kit_name text;
  v_message text;
  v_sources jsonb := '[]'::jsonb;
  v_substitutes jsonb := '[]'::jsonb;
begin
  perform private.require_crm_employee();  -- tylko pracownik CRM (jak „Zarezerwuj sprzęt”)
  if p_item_type is null or p_item_type not in ('item', 'kit') or p_item_id is null then
    raise exception 'Nieprawidłowy sprzęt.' using errcode = '22023';
  end if;

  select evt.id, evt.event_date, coalesce(evt.event_end_date, evt.event_date + interval '1 day')
    into v_event_id, v_start, v_end
    from public.offers offer_row
    join public.events evt on evt.id = offer_row.event_id
   where offer_row.id = p_offer_id;
  if v_event_id is null then
    raise exception 'Nie znaleziono eventu oferty.' using errcode = 'P0002';
  end if;

  -- Sprzęt oferty tak jak w oknie „Zarezerwuj sprzęt” (po zamiennikach i rozłożonych zestawach).
  select coalesce(jsonb_agg(jsonb_build_object('t', s.item_type, 'id', s.item_id, 'q', s.qty)), '[]'::jsonb)
    into v_selection
    from public.get_offer_selected_equipment(p_offer_id, p_package_id) s;

  select coalesce(sum(s.q), 0) into v_required
    from jsonb_to_recordset(v_selection) s(t text, id uuid, q numeric)
   where s.t = p_item_type and s.id = p_item_id;

  if v_required <= 0 then
    v_message := 'Tego sprzętu nie ma już w ofercie — odśwież listę sprzętu.';
  elsif p_item_type = 'item' then
    -- Brak sprzętu: ta sama reguła co w `get_offer_equipment_for_reservation`.
    v_in_event := least(private.event_manual_equipment_qty(v_event_id, p_item_id, null, null), v_required);
    select coalesce(jsonb_agg(source), '[]'::jsonb) into v_sources
      from (
        select e.id, e.name, e.warehouse_category_id as category, 1::numeric as per_kit, v_required as required,
               greatest(0, v_required - (public.kit_component_usable_stock(e.id, null)
                 - greatest(0, private.offer_reservation_demand(v_event_id, v_start, v_end, e.id, null, null) - v_in_event))) as missing
          from public.equipment_items e
         where e.id = p_item_id
      ) source;
  else
    select kit.name into v_kit_name from public.equipment_kits kit where kit.id = p_item_id;
    if exists (select 1 from public.equipment_kit_leaf_items leaf where leaf.kit_id = p_item_id and leaf.cable_id is not null) then
      v_message := 'Zestaw „' || coalesce(v_kit_name, 'Zestaw') || '” zawiera kable — nie można go rozłożyć na pojedynczy sprzęt. '
        || 'Zaakceptuj brak albo zmień sprzęt w produkcie oferty.';
    else
      -- Brakujący sprzęt zestawu (także z zestawów w nim): ta sama reguła co dostępność zestawu w oknie rezerwacji.
      -- Sprzęt, który jest też osobno w ofercie, zamienia się w jego wierszu — tu go nie pokazujemy.
      v_in_event := least(private.event_manual_equipment_qty(v_event_id, null, p_item_id, null), v_required);
      select coalesce(jsonb_agg(source order by source.name), '[]'::jsonb) into v_sources
        from (
          select e.id, e.name, e.warehouse_category_id as category, leaf.quantity as per_kit, v_required * leaf.quantity as required,
                 greatest(0, (v_required - v_in_event) * leaf.quantity
                   - (public.kit_component_usable_stock(e.id, null)
                      - private.offer_reservation_demand(v_event_id, v_start, v_end, e.id, null, null))) as missing
            from public.equipment_kit_leaf_items leaf
            join public.equipment_items e on e.id = leaf.equipment_id
           where leaf.kit_id = p_item_id and leaf.quantity > 0
             and not exists (
               select 1 from jsonb_to_recordset(v_selection) s(t text, id uuid, q numeric) where s.t = 'item' and s.id = e.id
             )
        ) source
       where source.missing > 0;
      if jsonb_array_length(v_sources) = 0 then
        v_message := 'W zestawie „' || coalesce(v_kit_name, 'Zestaw') || '” nie brakuje sprzętu, który można tu zamienić — '
          || 'brakuje samych zestawów albo brakujący sprzęt jest też osobno w ofercie (zamień go w jego wierszu). '
          || 'Zaakceptuj brak albo zmień sprzęt w produkcie oferty.';
      end if;
    end if;
  end if;

  -- Zamienniki: aktywny sprzęt z tej samej kategorii magazynu, dostępny w terminie eventu (bez sprzętu, który już
  -- zabiera ta oferta; zamiennik zapisany wcześniej dla tego samego sprzętu wraca do puli, bo nowy go zastąpi).
  select coalesce(jsonb_agg(candidate order by candidate.replaces_name, candidate.name), '[]'::jsonb) into v_substitutes
    from (
      select source.id::text || ':' || e.id::text as key, e.id, e.name, e.brand, e.model, e.thumbnail_url,
             source.id as replaces_id, source.name as replaces_name, ceil(source.missing) as suggested,
             case when stock.usable < stock.demand then 0
                  else floor(stock.usable - stock.demand + stock.manual - (stock.direct - stock.existing) - stock.in_kits) end as available
        from jsonb_to_recordset(v_sources) source(id uuid, name text, category uuid, missing numeric)
        join public.equipment_items e
          on e.warehouse_category_id = source.category and e.is_active and e.deleted_at is null
        cross join lateral (
          select public.kit_component_usable_stock(e.id, null) as usable,
                 private.offer_reservation_demand(v_event_id, v_start, v_end, e.id, null, null)::numeric as demand,
                 private.event_manual_equipment_qty(v_event_id, e.id, null, null)::numeric as manual,
                 coalesce((select sum(s.q) from jsonb_to_recordset(v_selection) s(t text, id uuid, q numeric)
                            where s.t = 'item' and s.id = e.id), 0) as direct,
                 coalesce((select sum(s.q * leaf.quantity) from jsonb_to_recordset(v_selection) s(t text, id uuid, q numeric)
                             join public.equipment_kit_leaf_items leaf on leaf.kit_id = s.id and leaf.equipment_id = e.id
                            where s.t = 'kit'), 0) as in_kits,
                 coalesce((select sum(substitution.qty) from public.offer_equipment_substitutions substitution
                            where substitution.offer_id = p_offer_id and substitution.from_item_id = source.id
                              and substitution.to_item_id = e.id), 0) as existing
        ) stock
       where not exists (select 1 from jsonb_to_recordset(v_sources) other(id uuid) where other.id = e.id)
    ) candidate
   where candidate.available > 0;

  return jsonb_build_object(
    'item_type', p_item_type,
    'message', v_message,
    'sources', coalesce((select jsonb_agg(source - 'category') from jsonb_array_elements(v_sources) source), '[]'::jsonb),
    'substitutes', v_substitutes
  );
end;
$function$;

revoke all on function public.get_offer_reservation_substitutes(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.get_offer_reservation_substitutes(uuid, text, uuid, uuid) to authenticated, service_role;

comment on function public.get_offer_reservation_substitutes(uuid, text, uuid, uuid) is
  'Okno „Rozwiąż konflikt” (Zarezerwuj sprzęt): brakujący sprzęt pozycji (przy zestawie — jego sprzęt) i zamienniki z tej samej kategorii magazynu z liczbą sztuk dostępnych w terminie eventu. Opis: docs/offer-reservation.md.';

commit;
