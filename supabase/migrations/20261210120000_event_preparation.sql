-- „Przygotowanie eventu” — kreator obok „Karty imprezy” (CRM; potem Mac i telefon z tej samej funkcji).
--
-- `get_event_preparation(p_event_id)` zbiera w jednym miejscu stan przygotowania eventu w kolejności, w jakiej warto go
-- ustalać: ramy czasowe (fazy) → sprzęt (lista, braki, magazyn) → stanowiska i kierownik (role z oferty, kierownik
-- realizacji) → ludzie (zespół, odpowiedzi, godziny w fazach) → logistyka (auta, kierowcy, auta w fazach) → kontrola
-- i wysyłka (nakładające się fazy, ostatnia wysyłka harmonogramu zespołowi, czasy ludzi i aut do sprawdzenia kolizji
-- z innymi eventami — `get_event_schedule_context`). Kreator niczego nie blokuje: tylko podpowiada, co jest gotowe,
-- a co wymaga uwagi, i prowadzi do właściwej zakładki. Wynik tylko dla osoby, która widzi event. Migracja nie zmienia danych.

begin;

create or replace function public.get_event_preparation(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_event public.events;
  v_frame jsonb;
  v_equipment jsonb;
  v_positions jsonb;
  v_people jsonb;
  v_logistics jsonb;
  v_send jsonb;
  v_spans jsonb;
  v_warehouse jsonb;
  v_manager text;
begin
  perform private.require_crm_employee();
  select * into v_event from public.events ev where ev.id = p_event_id;
  if v_event.id is null or not public.current_employee_can_view_event(p_event_id) then
    raise exception 'Brak dostępu do wydarzenia.' using errcode = '42501';
  end if;

  -- 1. Ramy czasowe: fazy eventu i ich rodzaj (z typu fazy albo nazwy, bez polskich znaków).
  with phase as (
    select ep.id, coalesce(nullif(btrim(ep.name), ''), pt.name, 'Faza') as name, ep.start_time, ep.end_time,
           translate(lower(coalesce(pt.name, ep.name, '')), 'ąćęłńóśźż', 'acelnoszz') as kind
      from public.event_phases ep
      left join public.event_phase_types pt on pt.id = ep.phase_type_id
     where ep.event_id = p_event_id
  )
  select jsonb_build_object(
           'count', count(*),
           'setup', coalesce(bool_or(kind like '%montaz%' and kind not like 'demontaz%'), false),
           'main', coalesce(bool_or(kind like '%realizac%' or kind like '%wydarzen%'), false),
           'teardown', coalesce(bool_or(kind like 'demontaz%'), false),
           'travel', coalesce(bool_or(kind like 'dojazd%' or kind like 'powrot%'), false),
           'overlaps', (select count(*) from phase a join phase b on a.id < b.id
                         where a.start_time < b.end_time and b.start_time < a.end_time),
           'phases', coalesce(jsonb_agg(jsonb_build_object('name', name, 'start', start_time, 'end', end_time)
                                        order by start_time, name), '[]'::jsonb))
    into v_frame
    from phase;

  -- 2. Sprzęt: pozycje (bez usuniętych z oferty), braki, wynajem zewnętrzny, magazyn.
  select jsonb_build_object(
           'needed', exists (select 1 from public.event_steps s where s.event_id = p_event_id
                              and s.step_key = 'warehouse_accept' and s.status not in ('archived', 'skipped')),
           'handed_over', h.handed_over_at is not null
                          or exists (select 1 from public.event_steps s where s.event_id = p_event_id
                                      and s.step_key = 'sales_handoff' and s.status in ('done', 'skipped')),
           'accepted', h.accepted_at is not null,
           'accepted_by', h.accepted_by_name,
           'caretaker', h.caretaker_name,
           'ready', h.ready_at is not null)
    into v_warehouse
    from (select 1) one
    left join public.event_warehouse_handoffs h on h.event_id = p_event_id;

  select jsonb_build_object(
           'rows', count(*),
           'manual', count(*) filter (where ee.offer_id is null),
           'from_offer', count(*) filter (where ee.offer_id is not null),
           'external', count(*) filter (where coalesce(ee.use_external_rental, false)),
           'shortages', count(*) filter (where coalesce(ee.is_optional, false) and ee.reservation_status::text = 'planned'
                                          and not coalesce(ee.use_external_rental, false)),
           'shortage_flag', coalesce(v_event.has_equipment_shortage, false),
           'accepted_offer', exists (select 1 from public.offers o where o.event_id = p_event_id and o.status::text = 'accepted'),
           'warehouse', v_warehouse)
    into v_equipment
    from public.event_equipment ee
   where ee.event_id = p_event_id
     and not coalesce(ee.removed_from_offer, false);

  -- 3. Stanowiska z zaakceptowanej oferty (obsada produktów, wariant z własną obsadą — jak kalkulacje) i kierownik.
  select coalesce(nullif(btrim(r.manager_name), ''), nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname)
    into v_manager
    from public.event_realizations r
    left join public.employees e on e.id = r.manager_id
   where r.event_id = p_event_id and r.manager_id is not null;

  with accepted as (
    select o.id, o.accepted_package_id from public.offers o
     where o.event_id = p_event_id and o.status::text = 'accepted'
  ), scope as (
    select i.product_id, i.product_variant_id from public.offer_items i
      join accepted a on a.id = i.offer_id and a.accepted_package_id is null
    union all
    select pi.product_id, pi.product_variant_id from public.offer_package_items pi
      join accepted a on a.accepted_package_id = pi.package_id
  ), staff as (
    select btrim(st.role) as role, st.quantity, coalesce(st.is_optional, false) as optional
      from public.offer_product_staff st
      join scope sc on sc.product_id = st.product_id
      left join public.offer_product_variants v on v.id = sc.product_variant_id
     where nullif(btrim(st.role), '') is not null
       and case when sc.product_variant_id is not null and coalesce(v.overrides_staff, false)
                then st.product_variant_id = sc.product_variant_id
                else st.product_variant_id is null end
  ), required as (
    select min(role) as role,
           coalesce(sum(greatest(coalesce(quantity, 1), 1)) filter (where not optional), 0)::integer as quantity,
           coalesce(sum(greatest(coalesce(quantity, 1), 1)) filter (where optional), 0)::integer as optional_quantity
      from staff group by lower(role)
  ), team as (
    select nullif(btrim(ea.role), '') as role
      from public.employee_assignments ea
     where ea.event_id = p_event_id and coalesce(ea.status, 'pending') <> 'rejected'
  )
  select jsonb_build_object(
           'manager', v_manager,
           'required', coalesce((select jsonb_agg(jsonb_build_object(
                                   'role', rq.role, 'quantity', rq.quantity, 'optional_quantity', rq.optional_quantity,
                                   'assigned', (select count(*) from team t where lower(t.role) = lower(rq.role)))
                                   order by rq.quantity = 0, rq.role) from required rq), '[]'::jsonb),
           'roles', coalesce((select jsonb_agg(jsonb_build_object('role', x.role, 'count', x.n) order by x.n desc, x.role)
                                from (select min(role) as role, count(*) as n from team where role is not null group by lower(role)) x), '[]'::jsonb),
           'without_role', (select count(*) from team where role is null))
    into v_positions;

  -- 4. Ludzie: zespół, odpowiedzi na zaproszenia, osoby bez godzin w fazach.
  with team as (
    select ea.employee_id, coalesce(ea.status, 'pending') as status,
           coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname, 'Pracownik') as name,
           exists (select 1 from public.event_phase_assignments epa
                     join public.event_phases ep on ep.id = epa.phase_id
                    where ep.event_id = p_event_id and epa.employee_id = ea.employee_id
                      and coalesce(epa.invitation_status, 'accepted') <> 'rejected') as has_hours
      from public.employee_assignments ea
      left join public.employees e on e.id = ea.employee_id
     where ea.event_id = p_event_id
  )
  select jsonb_build_object(
           'team', count(*) filter (where status <> 'rejected'),
           'accepted', count(*) filter (where status = 'accepted'),
           'pending', count(*) filter (where status = 'pending'),
           'rejected', count(*) filter (where status = 'rejected'),
           'without_hours', count(*) filter (where status <> 'rejected' and not has_hours),
           'pending_names', coalesce(jsonb_agg(name order by name) filter (where status = 'pending'), '[]'::jsonb),
           'without_hours_names', coalesce(jsonb_agg(name order by name) filter (where status <> 'rejected' and not has_hours), '[]'::jsonb))
    into v_people
    from team;

  -- 5. Logistyka: auta (bez anulowanych), kierowcy, auta w fazach.
  with car as (
    select v.id, v.vehicle_id, coalesce(v.is_external, false) as external, v.driver_id,
           coalesce(nullif(btrim(fl.name), ''), nullif(btrim(v.external_company_name), ''), fl.registration_number, 'Auto') as name,
           exists (select 1 from public.event_phase_vehicles epv
                     join public.event_phases ep on ep.id = epv.phase_id
                    where ep.event_id = p_event_id and epv.vehicle_id is not null and epv.vehicle_id = v.vehicle_id) as on_phases
      from public.event_vehicles v
      left join public.vehicles fl on fl.id = v.vehicle_id
     where v.event_id = p_event_id and coalesce(v.status, 'planned') <> 'cancelled'
  )
  select jsonb_build_object(
           'vehicles', count(*),
           'external', count(*) filter (where external),
           'without_driver', count(*) filter (where not external and driver_id is null),
           'off_phases', count(*) filter (where not external and vehicle_id is not null and not on_phases),
           'without_driver_names', coalesce(jsonb_agg(name order by name) filter (where not external and driver_id is null), '[]'::jsonb))
    into v_logistics
    from car;

  -- 6. Wysyłka harmonogramu: kto go dostanie, kiedy wysłano, kiedy zmieniono fazy albo godziny.
  select jsonb_build_object(
           'recipients', (select count(*) from public.employee_assignments ea
                           where ea.event_id = p_event_id and coalesce(ea.status, 'pending') <> 'rejected'
                             and exists (select 1 from public.event_phase_assignments epa
                                           join public.event_phases ep on ep.id = epa.phase_id
                                          where ep.event_id = p_event_id and epa.employee_id = ea.employee_id
                                            and coalesce(epa.invitation_status, 'accepted') <> 'rejected')),
           'last_sent_at', (select max(greatest(ea.timeline_update_email_sent_at,
                                                case when ea.invitation_includes_phases then ea.invitation_email_sent_at end))
                              from public.employee_assignments ea where ea.event_id = p_event_id),
           'changed_at', greatest(
             (select max(ep.updated_at) from public.event_phases ep where ep.event_id = p_event_id),
             (select max(epa.updated_at) from public.event_phase_assignments epa
                join public.event_phases ep on ep.id = epa.phase_id where ep.event_id = p_event_id)))
    into v_send;

  -- Czasy ludzi i aut w tym evencie — do sprawdzenia kolizji z innymi eventami tego dnia.
  select jsonb_build_object(
           'people', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'employee_id', epa.employee_id,
                      'name', coalesce(nullif(concat_ws(' ', e.name, e.surname), ''), e.nickname, 'Pracownik'),
                      'start', coalesce(epa.assignment_start, epa.phase_work_start, ep.start_time),
                      'end', coalesce(epa.assignment_end, epa.phase_work_end, ep.end_time)))
               from public.event_phase_assignments epa
               join public.event_phases ep on ep.id = epa.phase_id
               left join public.employees e on e.id = epa.employee_id
              where ep.event_id = p_event_id and coalesce(epa.invitation_status, 'accepted') <> 'rejected'), '[]'::jsonb),
           'vehicles', coalesce((
             select jsonb_agg(jsonb_build_object('vehicle_id', x.vehicle_id, 'start', x.s, 'end', x.e,
                                                 'name', coalesce(nullif(btrim(fl.name), ''), fl.registration_number, 'Auto')))
               from (
                 select epv.vehicle_id, min(coalesce(epv.assigned_start, ep.start_time)) as s, max(coalesce(epv.assigned_end, ep.end_time)) as e
                   from public.event_phase_vehicles epv
                   join public.event_phases ep on ep.id = epv.phase_id
                  where ep.event_id = p_event_id and epv.vehicle_id is not null
                  group by epv.vehicle_id
                 union all
                 select v.vehicle_id, v.vehicle_available_from, v.vehicle_available_until
                   from public.event_vehicles v
                  where v.event_id = p_event_id and coalesce(v.status, 'planned') <> 'cancelled' and v.vehicle_id is not null
                    and v.vehicle_available_from is not null and v.vehicle_available_until is not null
                    and not exists (select 1 from public.event_phase_vehicles epv
                                      join public.event_phases ep on ep.id = epv.phase_id
                                     where ep.event_id = p_event_id and epv.vehicle_id = v.vehicle_id)
               ) x
               left join public.vehicles fl on fl.id = x.vehicle_id), '[]'::jsonb))
    into v_spans;

  return jsonb_build_object(
    'event', jsonb_build_object('start', v_event.event_date, 'end', coalesce(v_event.event_end_date, v_event.event_date),
                                'status', v_event.status::text),
    'frame', v_frame,
    'equipment', v_equipment,
    'positions', v_positions,
    'people', v_people,
    'logistics', v_logistics,
    'send', v_send,
    'spans', v_spans);
end;
$function$;

revoke all on function public.get_event_preparation(uuid) from public, anon;
grant execute on function public.get_event_preparation(uuid) to authenticated;

comment on function public.get_event_preparation(uuid) is
  'Kreator „Przygotowanie eventu”: stan faz, sprzętu i magazynu, stanowisk i kierownika, zespołu, logistyki oraz wysyłki harmonogramu — tylko podpowiedzi, bez blokad.';

commit;
