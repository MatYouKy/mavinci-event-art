-- Magazyn dowiaduje się o nowym evencie od razu po akceptacji oferty (CRM, Mac, telefon — powiadomienie i push).
--
-- Do tej pory osoby z uprawnieniem „Przyjmowanie eventów w magazynie” dostawały powiadomienie dopiero wtedy, gdy
-- sprzedawca zamknął krok „Przekazane do magazynu” (`private.event_steps_warehouse_handover`). Event z zaakceptowaną
-- ofertą był już w statusie „Do potwierdzenia” i czekał na magazyn, ale magazyn o nim nie wiedział — a eventy
-- przekazane przed wdrożeniem tego wyzwalacza nie dostały żadnego powiadomienia.
--
-- Teraz, gdy event zaczyna potrzebować magazynu (w krokach pojawia się „Przyjmuję do przygotowania” — akceptacja oferty
-- ze sprzętem albo sprzęt dodany później), te same osoby dostają jedno powiadomienie:
--   * sprzedawca jeszcze nie przekazał eventu: „Nowy event dla magazynu” — event z datą, przyjęcie do przygotowania
--     po przekazaniu przez sprzedawcę (wtedy przyjdzie dotychczasowe „Event przekazany do magazynu” z przyciskiem przyjęcia);
--   * przekazanie nie jest potrzebne albo już było: „Event do przyjęcia w magazynie” / „Event przekazany do magazynu” —
--     ten sam klucz co powiadomienie przy przekazaniu (`warehouse-handover:<event>`), więc bez podwójnych powiadomień.
-- Każde powiadomienie najwyżej raz na event (`warehouse_notification_once`). Bez eventów minionych, anulowanych
-- i już przyjętych. Odbiorcy jak przy przekazaniu: aktywni pracownicy, którzy mogą przygotować event i mają uprawnienie
-- przyjmowania, bez osoby, która wykonała zmianę.
--
-- Jednorazowo: eventy czekające teraz na magazyn (dziś 8: 4 przekazane, 4 czekające na sprzedawcę) dostają takie samo
-- powiadomienie — magazynierzy zobaczą je po uruchomieniu migracji.

begin;

-- Powiadomienie dla magazynu o evencie czekającym na przyjęcie (wywołanie wielokrotne jest bezpieczne).
create or replace function private.notify_warehouse_event_waiting(p_event uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  ev public.events%rowtype;
  seller_step text;
  waiting_for_seller boolean;
  nid uuid;
  when_label text;
begin
  select * into ev from public.events where id = p_event;
  if ev.id is null or ev.status::text not in ('offer_accepted', 'in_preparation') or ev.event_date is null
     or coalesce(ev.event_end_date, ev.event_date) < now() then
    return;
  end if;
  -- Magazyn bierze udział w evencie (krok przyjęcia jest aktywny) i nikt go jeszcze nie przyjął.
  if not exists (select 1 from public.event_steps s where s.event_id = ev.id and s.step_key = 'warehouse_accept'
                   and s.status in ('open', 'in_progress', 'problem'))
     or exists (select 1 from public.event_warehouse_handoffs h where h.event_id = ev.id and h.accepted_at is not null) then
    return;
  end if;

  select s.status into seller_step from public.event_steps s where s.event_id = ev.id and s.step_key = 'sales_handoff';
  waiting_for_seller := coalesce(seller_step, '') in ('open', 'in_progress', 'problem');
  when_label := coalesce(' (' || to_char(ev.event_date at time zone 'Europe/Warsaw', 'DD.MM.YYYY') || ')', '');

  insert into public.notifications(category, title, message, type, related_entity_type, related_entity_id, action_url, metadata)
  values (
    'event',
    case when waiting_for_seller then 'Nowy event dla magazynu'
         when seller_step = 'done' then 'Event przekazany do magazynu'
         else 'Event do przyjęcia w magazynie' end,
    case when waiting_for_seller
      then format('Event „%s”%s ma zaakceptowaną ofertę ze sprzętem z magazynu. Przyjmiesz go do przygotowania, gdy sprzedawca przekaże go do magazynu (najpóźniej 10 dni przed eventem).', ev.name, when_label)
      else format('Event „%s”%s czeka na przyjęcie do przygotowania.', ev.name, when_label) end,
    'info', 'event', ev.id::text, '/crm/events/' || ev.id || '?tab=overview',
    jsonb_build_object(
      'warehouse_key', case when waiting_for_seller then 'warehouse-new:' else 'warehouse-handover:' end || ev.id,
      'event_id', ev.id, 'event_name', ev.name, 'initial_tab', 'overview')
  )
  on conflict do nothing
  returning id into nid;

  if nid is not null then
    insert into public.notification_recipients(notification_id, user_id)
    select nid, e.id from public.employees e
     where e.is_active and e.id is distinct from p_actor
       and public.employee_can_prepare_event(e.id, ev.id) and private.warehouse_intake_allowed(e.id)
    on conflict do nothing;
  end if;
end
$function$;

revoke all on function private.notify_warehouse_event_waiting(uuid, uuid) from public;

-- Krok „Przyjmuję do przygotowania” pojawia się (nowy albo wraca z archiwum) — sprawdzenie przy zatwierdzeniu transakcji,
-- gdy kroki eventu są już kompletne (także krok przekazania przez sprzedawcę).
create or replace function private.event_steps_warehouse_new()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if tg_op = 'UPDATE' and old.status is distinct from 'archived' then
    return null;
  end if;
  begin
    perform private.notify_warehouse_event_waiting(new.event_id, public.sales_employee_id());
  exception when others then
    -- Powiadomienie nigdy nie cofa zmiany eventu.
    raise warning 'event_steps warehouse new failed: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end
$function$;

drop trigger if exists event_steps_warehouse_new on public.event_steps;
create constraint trigger event_steps_warehouse_new
  after insert or update of status on public.event_steps
  deferrable initially deferred
  for each row
  when (new.step_key = 'warehouse_accept' and new.status = 'open')
  execute function private.event_steps_warehouse_new();

-- Eventy, które już czekają na magazyn.
do $backfill$
declare r record;
begin
  for r in
    select distinct s.event_id from public.event_steps s
    where s.step_key = 'warehouse_accept' and s.status in ('open', 'in_progress', 'problem')
  loop
    perform private.notify_warehouse_event_waiting(r.event_id, null);
  end loop;
end
$backfill$;

commit;
