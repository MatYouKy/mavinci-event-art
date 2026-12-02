-- Harmonogram eventu (CRM `EventPhasesTimeline`, Mac `EventPhasesTab`, telefon `PhaseTimelineBoard`) — kontekst dnia:
-- co jeszcze dzieje się w tych samych dniach z ludźmi, autami i miejscem tego eventu.
--
-- `get_event_schedule_context(p_event_id)` zwraca dla dni eventu (pełne dni w czasie polskim od najwcześniejszej fazy
-- / początku eventu do najpóźniejszej fazy / końca eventu, najwyżej 31 dni):
--   * `events` — inne nieanulowane eventy w tych dniach, które dzielą z tym eventem ludzi (zespół albo obsada faz),
--     auta (logistyka albo auta faz) albo miejsce (ta sama lokalizacja z bazy albo ten sam adres) — z fazami w tych dniach,
--     wspólnymi osobami i autami; dla harmonogramu „Inne eventy tego dnia” (półprzezroczyste, tylko do odczytu);
--   * `people` — zajęcia ludzi tego eventu poza nim: godziny w fazach innych eventów (godziny pracy osoby albo faza),
--     a gdy osoba jest w zespole innego eventu bez godzin w jego fazach — cały termin tamtego eventu (`team`);
--     do tego spotkania i nieobecności (`get_team_availability`, z jej zasadami widoczności);
--   * `vehicles` — użycie aut tego eventu w innych eventach: od pierwszej do ostatniej fazy z autem albo dostępność
--     z logistyki (jak pasek auta na harmonogramie);
--   * `here` — miejsce tego eventu (nazwa, klucz miejsca, współrzędne) do liczenia czasu przejazdu.
-- Kto co widzi: wynik tylko dla osoby, która widzi ten event. Nazwę, miejsce i fazy innego eventu widać, gdy osoba może
-- otworzyć tamten event (`current_employee_can_view_event`); inaczej event jest „zajęty” — bez nazwy, miejsca i nazw faz
-- (godziny zostają, żeby było widać kolizje). Eventy bez wspólnych ludzi i aut, tylko w tym samym miejscu — wyłącznie
-- widoczne. `place_key` to skrót miejsca (porównanie „to samo miejsce” bez ujawniania adresu). Migracja nie zmienia danych.

begin;

-- Klucz miejsca: lokalizacja z bazy albo adres wpisany ręcznie (bez wielkości liter i spacji na końcach).
create or replace function private.schedule_place_key(p_location_id uuid, p_location text)
returns text
language sql
immutable
set search_path to 'pg_catalog'
as $function$
  select case
    when p_location_id is not null then left(md5('l:' || p_location_id::text), 16)
    when nullif(btrim(coalesce(p_location, '')), '') is not null then left(md5('t:' || lower(btrim(p_location))), 16)
  end
$function$;

revoke all on function private.schedule_place_key(uuid, text) from public;

create or replace function public.get_event_schedule_context(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_event public.events;
  v_from timestamptz;
  v_to timestamptz;
  v_people uuid[];
  v_vehicles uuid[];
  v_here_key text;
  v_here jsonb;
  v_avail jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  perform private.require_crm_employee();
  select * into v_event from public.events ev where ev.id = p_event_id;
  if v_event.id is null or not public.current_employee_can_view_event(p_event_id) then
    raise exception 'Brak dostępu do wydarzenia.' using errcode = '42501';
  end if;

  -- Dni eventu: od najwcześniejszej fazy / początku do najpóźniejszej fazy / końca, pełne dni w czasie polskim.
  select min(t), max(t) into v_from, v_to
    from (select v_event.event_date as t
          union all select coalesce(v_event.event_end_date, v_event.event_date)
          union all select ep.start_time from public.event_phases ep where ep.event_id = p_event_id
          union all select ep.end_time from public.event_phases ep where ep.event_id = p_event_id) x
   where t is not null;
  if v_from is null then
    return jsonb_build_object('window', null, 'here', null, 'events', '[]'::jsonb, 'people', '[]'::jsonb, 'vehicles', '[]'::jsonb);
  end if;
  v_from := date_trunc('day', v_from at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
  v_to := (date_trunc('day', (v_to at time zone 'Europe/Warsaw') - interval '1 second') + interval '1 day') at time zone 'Europe/Warsaw';
  if v_to <= v_from then v_to := v_from + interval '1 day'; end if;
  if v_to - v_from > interval '31 days' then v_to := v_from + interval '31 days'; end if;

  -- Ludzie tego eventu: zespół i obsada faz (bez odrzuconych).
  select coalesce(array_agg(distinct x.emp), '{}'::uuid[]) into v_people
    from (select ea.employee_id as emp
            from public.employee_assignments ea
           where ea.event_id = p_event_id and coalesce(ea.status, 'accepted') <> 'rejected'
          union
          select epa.employee_id
            from public.event_phase_assignments epa
            join public.event_phases ep on ep.id = epa.phase_id
           where ep.event_id = p_event_id and coalesce(epa.invitation_status, 'accepted') <> 'rejected') x
   where x.emp is not null;

  -- Auta tego eventu: logistyka (bez anulowanych) i auta faz.
  select coalesce(array_agg(distinct x.veh), '{}'::uuid[]) into v_vehicles
    from (select evv.vehicle_id as veh
            from public.event_vehicles evv
           where evv.event_id = p_event_id and coalesce(evv.status, 'planned') <> 'cancelled'
          union
          select epv.vehicle_id
            from public.event_phase_vehicles epv
            join public.event_phases ep on ep.id = epv.phase_id
           where ep.event_id = p_event_id) x
   where x.veh is not null;

  v_here_key := private.schedule_place_key(v_event.location_id, v_event.location);
  select jsonb_build_object(
           'place', coalesce(nullif(btrim(l.name), ''), nullif(btrim(v_event.location), '')),
           'place_key', v_here_key,
           'lat', l.latitude,
           'lng', l.longitude)
    into v_here
    from (select 1) one
    left join public.locations l on l.id = v_event.location_id;

  -- Spotkania i nieobecności ludzi tego eventu (szczegóły według zasad planu pracowników).
  if cardinality(v_people) > 0 then
    begin
      select coalesce(jsonb_agg(jsonb_build_object(
               'employee_id', t.employee_id,
               'kind', t.kind,
               'event_id', null,
               'phase_name', null,
               'title', t.title,
               'place', t.subtitle,
               'start', t.starts_at,
               'end', t.ends_at,
               'all_day', t.all_day,
               'tentative', t.tentative,
               'detailed', t.detailed) order by t.employee_id, t.starts_at), '[]'::jsonb)
        into v_avail
        from public.get_team_availability(v_people[1:60], v_from, v_to, null) t
       where t.kind in ('meeting', 'absence');
    exception when insufficient_privilege or raise_exception then
      v_avail := '[]'::jsonb;
    end;
  end if;

  with cand as (
    select ev.id, ev.name, ev.status::text as status, ev.location_id, ev.location, ev.event_date, ev.event_end_date
      from public.events ev
     where ev.id <> p_event_id
       and ev.status::text <> 'cancelled'
       and ((ev.event_date < v_to
             and greatest(coalesce(ev.event_end_date, ev.event_date), ev.event_date + interval '30 minutes') > v_from)
            or exists (select 1 from public.event_phases ep
                        where ep.event_id = ev.id and ep.start_time < v_to and ep.end_time > v_from))
  ),
  span as (
    select c.id,
           least(c.event_date, min(ep.start_time)) as s,
           greatest(coalesce(c.event_end_date, c.event_date + interval '4 hours'), c.event_date + interval '30 minutes',
                    max(ep.end_time)) as e
      from cand c
      left join public.event_phases ep on ep.event_id = c.id
     group by c.id, c.event_date, c.event_end_date
  ),
  person_phase as (
    select epa.employee_id, 'phase'::text as kind, c.id as event_id,
           coalesce(nullif(btrim(ep.name), ''), pt.name, 'Faza') as phase_name,
           coalesce(epa.assignment_start, epa.phase_work_start, ep.start_time) as s,
           coalesce(epa.assignment_end, epa.phase_work_end, ep.end_time) as e,
           coalesce(epa.invitation_status, 'accepted') = 'pending' as pending
      from cand c
      join public.event_phases ep on ep.event_id = c.id
      left join public.event_phase_types pt on pt.id = ep.phase_type_id
      join public.event_phase_assignments epa on epa.phase_id = ep.id
     where epa.employee_id = any (v_people)
       and coalesce(epa.invitation_status, 'accepted') <> 'rejected'
  ),
  person_team as (
    select ea.employee_id, 'team'::text as kind, c.id as event_id, null::text as phase_name, sp.s, sp.e,
           coalesce(ea.status, 'accepted') = 'pending' as pending
      from cand c
      join span sp on sp.id = c.id
      join public.employee_assignments ea on ea.event_id = c.id
     where ea.employee_id = any (v_people)
       and coalesce(ea.status, 'accepted') <> 'rejected'
       and not exists (select 1
                         from public.event_phase_assignments epa2
                         join public.event_phases ep2 on ep2.id = epa2.phase_id
                        where ep2.event_id = c.id and epa2.employee_id = ea.employee_id
                          and coalesce(epa2.invitation_status, 'accepted') <> 'rejected')
  ),
  person_win as (
    select * from (select * from person_phase union all select * from person_team) p
     where p.s < v_to and p.e > v_from and p.e > p.s
  ),
  vehicle_phase as (
    select epv.vehicle_id, 'phase'::text as kind, c.id as event_id,
           min(coalesce(epv.assigned_start, ep.start_time)) as s,
           max(coalesce(epv.assigned_end, ep.end_time)) as e
      from cand c
      join public.event_phases ep on ep.event_id = c.id
      join public.event_phase_vehicles epv on epv.phase_id = ep.id
     where epv.vehicle_id = any (v_vehicles)
     group by epv.vehicle_id, c.id
  ),
  vehicle_team as (
    select evv.vehicle_id, 'team'::text as kind, c.id as event_id,
           coalesce(evv.vehicle_available_from, sp.s) as s,
           coalesce(evv.vehicle_available_until, sp.e) as e
      from cand c
      join span sp on sp.id = c.id
      join public.event_vehicles evv on evv.event_id = c.id
     where evv.vehicle_id = any (v_vehicles)
       and coalesce(evv.status, 'planned') <> 'cancelled'
       and not exists (select 1
                         from public.event_phase_vehicles epv2
                         join public.event_phases ep2 on ep2.id = epv2.phase_id
                        where ep2.event_id = c.id and epv2.vehicle_id = evv.vehicle_id)
  ),
  vehicle_win as (
    select * from (select * from vehicle_phase union all select * from vehicle_team) v
     where v.s < v_to and v.e > v_from and v.e > v.s
  ),
  shared as (
    select pw.event_id from person_win pw
    union
    select vw.event_id from vehicle_win vw
  ),
  rel as (
    select c.*, sp.s, sp.e,
           private.schedule_place_key(c.location_id, c.location) as place_key,
           exists (select 1 from shared sh where sh.event_id = c.id) as is_shared
      from cand c
      join span sp on sp.id = c.id
  ),
  rel_view as (
    select r.*,
           (r.place_key is not null and r.place_key = v_here_key) as same_place,
           public.current_employee_can_view_event(r.id) as can_view
      from rel r
     where r.is_shared
        or (r.place_key is not null and r.place_key = v_here_key and r.s < v_to and r.e > v_from)
  ),
  rel_out as (
    select * from rel_view rv where rv.is_shared or rv.can_view
  )
  select jsonb_build_object(
    'window', jsonb_build_object('from', v_from, 'to', v_to),
    'here', v_here,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id,
               'visible', r.can_view,
               'name', case when r.can_view then coalesce(nullif(btrim(r.name), ''), 'Event') end,
               'tentative', public.event_visibility_stage(r.status) in ('sales', 'planning'),
               'place', case when r.can_view then coalesce(nullif(btrim(l.name), ''), nullif(btrim(r.location), '')) end,
               'place_key', r.place_key,
               'lat', case when r.can_view then l.latitude end,
               'lng', case when r.can_view then l.longitude end,
               'same_place', r.same_place,
               'start', r.s,
               'end', r.e,
               'people', coalesce((select jsonb_agg(distinct pw.employee_id) from person_win pw where pw.event_id = r.id), '[]'::jsonb),
               'vehicles', coalesce((select jsonb_agg(distinct vw.vehicle_id) from vehicle_win vw where vw.event_id = r.id), '[]'::jsonb),
               'phases', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', ep.id,
                          'name', case when r.can_view then coalesce(nullif(btrim(ep.name), ''), pt.name, 'Faza') end,
                          'color', case when r.can_view then coalesce(nullif(btrim(ep.color), ''), pt.color) end,
                          'start', ep.start_time,
                          'end', ep.end_time) order by ep.start_time, ep.id)
                   from public.event_phases ep
                   left join public.event_phase_types pt on pt.id = ep.phase_type_id
                  where ep.event_id = r.id and ep.start_time < v_to and ep.end_time > v_from and ep.end_time > ep.start_time), '[]'::jsonb))
             order by r.s, r.id)
        from rel_out r
        left join public.locations l on l.id = r.location_id), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'employee_id', pw.employee_id,
               'kind', pw.kind,
               'event_id', pw.event_id,
               'phase_name', case when r.can_view then pw.phase_name end,
               'title', null,
               'place', null,
               'start', pw.s,
               'end', pw.e,
               'all_day', false,
               'tentative', pw.pending or public.event_visibility_stage(r.status) in ('sales', 'planning'),
               'detailed', r.can_view)
             order by pw.employee_id, pw.s)
        from person_win pw
        join rel_out r on r.id = pw.event_id), '[]'::jsonb) || v_avail,
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
               'vehicle_id', vw.vehicle_id,
               'kind', vw.kind,
               'event_id', vw.event_id,
               'start', vw.s,
               'end', vw.e,
               'tentative', public.event_visibility_stage(r.status) in ('sales', 'planning'),
               'detailed', r.can_view)
             order by vw.vehicle_id, vw.s)
        from vehicle_win vw
        join rel_out r on r.id = vw.event_id), '[]'::jsonb))
    into v_result;

  return v_result;
end;
$function$;

revoke all on function public.get_event_schedule_context(uuid) from public, anon;
grant execute on function public.get_event_schedule_context(uuid) to authenticated;

comment on function public.get_event_schedule_context(uuid) is
  'Harmonogram eventu — kontekst dni eventu: inne eventy ze wspólnymi ludźmi, autami albo miejscem (z fazami), zajęcia ludzi i aut tego eventu poza nim, spotkania i nieobecności. Szczegóły innych eventów tylko dla osób, które mogą je otworzyć.';

commit;
