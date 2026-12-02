-- Czat zapytania i pytanie o postęp (docs/inquiry-chat.md).
--
-- Każde zapytanie ma rozmowę grupową w Komunikatorze (jak czat spotkania): opiekun i współpracownicy, a także osoby, które
-- ją otworzyły lub zapytały o postęp (np. administrator, przełożony). Rozmowa powstaje przy pierwszym otwarciu
-- („Czat zapytania”, `inquiry_chat(id, true)`); skład za zapytaniem pilnuje baza (nowy opiekun i zaproszeni współpracownicy
-- dochodzą, wypisani — odchodzą), tytuł „Zapytanie: …” zmienia się razem z tytułem zapytania.
--
-- „Zapytaj o postęp…” (`ask_inquiry_status`): administrator, przełożony (`employees.supervisor_id`, także pośredni)
-- i kierownik zespołu sprzedaży pytają opiekuna (albo współpracownika) — pytanie trafia do czatu zapytania i czeka na
-- odpowiedź (`inquiry_status_requests`). Pierwsza wiadomość tej osoby w czacie zapytania jest odpowiedzią: pytanie się
-- zamyka, a pytanie i odpowiedź trafiają do historii zapytania. Bez odpowiedzi przez 3 godziny (dni robocze 8–18) pytany
-- dostaje jedno przypomnienie (`remind_inquiry_status_requests`, co godzinę). Pytanie zamyka też pytający albo pytany
-- („Zamknij pytanie” — np. odpowiedź padła telefonicznie).

-- 1. Rozmowa przypięta do zapytania — jedna na zapytanie.
alter table public.employee_conversations
  add column if not exists inquiry_id uuid references public.tasks(id) on delete set null;
create unique index if not exists employee_conversations_inquiry_id_key
  on public.employee_conversations (inquiry_id) where inquiry_id is not null;

-- 2. Tytuł rozmowy zapytania („Zapytanie: …” bez podwójnego przedrostka).
create or replace function public.inquiry_chat_title(p_title text)
returns text
language sql
immutable
set search_path to 'pg_catalog'
as $function$
  select left('Zapytanie: ' || coalesce(nullif(btrim(regexp_replace(coalesce(p_title, ''), '^\s*zapytanie\s*:\s*', '', 'i')), ''), 'bez tytułu'), 90)
$function$;

revoke all on function public.inquiry_chat_title(text) from public, anon;
grant execute on function public.inquiry_chat_title(text) to authenticated, service_role;

-- 3. Rozmowa spotkania albo zapytania — skład i tytuł wynikają z niej, nie zmienia się ich ręcznie w Komunikatorze.
create or replace function private.is_linked_conversation(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from public.employee_conversations c
    where c.id = target_conversation_id and (c.meeting_id is not null or c.inquiry_id is not null)
  );
$function$;

revoke all on function private.is_linked_conversation(uuid) from public, anon;
grant execute on function private.is_linked_conversation(uuid) to authenticated, service_role;

alter policy chat_insert_conversations on public.employee_conversations
  with check ((created_by = (select private.current_employee_id())) and meeting_id is null and inquiry_id is null);
alter policy chat_update_conversations on public.employee_conversations
  using ((created_by = (select private.current_employee_id())) and meeting_id is null and inquiry_id is null)
  with check ((created_by = (select private.current_employee_id())) and meeting_id is null and inquiry_id is null);
alter policy chat_delete_conversations on public.employee_conversations
  using ((created_by = (select private.current_employee_id())) and meeting_id is null and inquiry_id is null);
alter policy chat_insert_participants on public.employee_conversation_participants
  with check (
    (select private.current_employee_created_conversation(employee_conversation_participants.conversation_id))
    and not (select private.is_linked_conversation(employee_conversation_participants.conversation_id))
    and exists (select 1 from public.employees e where e.id = employee_conversation_participants.employee_id)
  );
alter policy chat_delete_participants on public.employee_conversation_participants
  using (
    (employee_id = (select private.current_employee_id()))
    or ((select private.current_employee_created_conversation(employee_conversation_participants.conversation_id))
        and not (select private.is_linked_conversation(employee_conversation_participants.conversation_id)))
  );

-- 4. Kto może pytać o postęp: administrator, przełożony (także pośredni) i kierownik zespołu sprzedaży pytanej osoby.
create or replace function private.is_supervisor_of(p_supervisor uuid, p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  with recursive up(id, depth) as (
    select e.supervisor_id, 1 from public.employees e where e.id = p_employee and e.supervisor_id is not null
    union all
    select e.supervisor_id, u.depth + 1
      from public.employees e join up u on e.id = u.id
     where e.supervisor_id is not null and u.depth < 64
  )
  select p_supervisor is not null and exists (select 1 from up where up.id = p_supervisor);
$function$;

revoke all on function private.is_supervisor_of(uuid, uuid) from public, anon;
grant execute on function private.is_supervisor_of(uuid, uuid) to authenticated, service_role;

create or replace function private.can_ask_inquiry_status(p_asker uuid, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_asker is not null and p_target is not null and p_asker <> p_target
    and exists (select 1 from public.employees a where a.id = p_asker and a.is_active)
    and (
      exists (
        select 1 from public.employees a
        where a.id = p_asker
          and (a.role = 'admin' or a.access_level = 'admin' or 'admin' = any(coalesce(a.permissions, '{}'::text[])))
      )
      or private.is_supervisor_of(p_asker, p_target)
      or exists (
        select 1 from public.employees a join public.employees t on t.id = p_target
        where a.id = p_asker and a.is_sales_team_manager and a.sales_team_id is not null and a.sales_team_id = t.sales_team_id
      )
    );
$function$;

revoke all on function private.can_ask_inquiry_status(uuid, uuid) from public, anon;
grant execute on function private.can_ask_inquiry_status(uuid, uuid) to authenticated, service_role;

-- 5. Pytania o postęp. Bez bezpośredniego dostępu — odczyt i zapis przez funkcje niżej.
create table if not exists public.inquiry_status_requests (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.tasks(id) on delete cascade,
  asked_by uuid not null references public.employees(id) on delete cascade,
  asked_to uuid not null references public.employees(id) on delete cascade,
  question text not null check (char_length(question) between 3 and 1000),
  conversation_id uuid references public.employee_conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  answer_message_id uuid references public.employee_messages(id) on delete set null,
  answer_preview text,
  reminded_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.employees(id) on delete set null
);
create index if not exists inquiry_status_requests_open_inquiry_idx
  on public.inquiry_status_requests (inquiry_id) where answered_at is null and closed_at is null;
create index if not exists inquiry_status_requests_open_target_idx
  on public.inquiry_status_requests (asked_to) where answered_at is null and closed_at is null;
create index if not exists inquiry_status_requests_inquiry_created_idx
  on public.inquiry_status_requests (inquiry_id, created_at desc);
alter table public.inquiry_status_requests enable row level security;
revoke all on table public.inquiry_status_requests from public, anon, authenticated;
grant all on table public.inquiry_status_requests to service_role;

-- 6. Skład czatu zapytania: opiekun i aktywni współpracownicy (aktywni pracownicy).
create or replace function private.sync_inquiry_chat_members(p_inquiry uuid, p_conversation uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  insert into public.employee_conversation_participants(conversation_id, employee_id)
  select distinct p_conversation, e.id
    from (
      select t.inquiry_owner_id as employee_id from public.tasks t where t.id = p_inquiry
      union
      select m.employee_id from public.inquiry_team_members m where m.inquiry_id = p_inquiry and m.is_active
    ) p
    join public.employees e on e.id = p.employee_id and e.is_active
  on conflict (conversation_id, employee_id) do nothing;
$function$;

revoke all on function private.sync_inquiry_chat_members(uuid, uuid) from public, anon, authenticated;

-- Osoba (opiekun albo aktywny współpracownik) prowadząca zapytanie razem z opiekunem.
create or replace function private.works_on_inquiry(p_inquiry uuid, p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.tasks t where t.id = p_inquiry and t.inquiry_owner_id = p_employee)
      or exists (select 1 from public.inquiry_team_members m where m.inquiry_id = p_inquiry and m.employee_id = p_employee and m.is_active);
$function$;

revoke all on function private.works_on_inquiry(uuid, uuid) from public, anon, authenticated;

-- 7. Otwarte pytania o postęp (JSON dla aplikacji).
create or replace function private.inquiry_status_request_json(r public.inquiry_status_requests)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'id', r.id, 'inquiry_id', r.inquiry_id, 'conversation_id', r.conversation_id,
    'asked_by', r.asked_by,
    'asked_by_name', coalesce((select nullif(pg_catalog.btrim(concat_ws(' ', e.name, e.surname)), '') from public.employees e where e.id = r.asked_by), 'Pracownik'),
    'asked_to', r.asked_to,
    'asked_to_name', coalesce((select nullif(pg_catalog.btrim(concat_ws(' ', e.name, e.surname)), '') from public.employees e where e.id = r.asked_to), 'Pracownik'),
    'question', r.question, 'created_at', r.created_at, 'answered_at', r.answered_at, 'answer_preview', r.answer_preview,
    'closed_at', r.closed_at
  );
$function$;

revoke all on function private.inquiry_status_request_json(public.inquiry_status_requests) from public, anon, authenticated;

-- 8. Czat zapytania: rozmowa, liczniki, osoby, o których postęp można zapytać, otwarte i ostatnie odpowiedziane pytania.
--    `p_create` — utworzenie rozmowy przy pierwszym otwarciu, uzupełnienie składu i dołączenie otwierającego.
create or replace function public.inquiry_chat(p_inquiry_id uuid, p_create boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  me uuid := public.sales_employee_id();
  t public.tasks;
  cid uuid;
  v_member boolean := false;
  v_messages integer := 0;
  v_unread integer := 0;
  v_targets jsonb;
begin
  if me is null or public.current_session_is_seller_portal() then
    raise exception 'Brak dostępu do zapytań.' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_inquiry_id and is_inquiry;
  if t.id is null or not public.can_view_inquiry(t.inquiry_owner_id, t.id) then
    raise exception 'Brak dostępu do zapytania.' using errcode = '42501';
  end if;

  select c.id into cid from public.employee_conversations c where c.inquiry_id = t.id;
  if p_create then
    if cid is null then
      perform pg_advisory_xact_lock(hashtextextended('inquiry_chat:' || t.id::text, 0));
      select c.id into cid from public.employee_conversations c where c.inquiry_id = t.id;
    end if;
    if cid is null then
      insert into public.employee_conversations(title, is_group, created_by, inquiry_id, last_message_at)
      values (public.inquiry_chat_title(t.title), true, me, t.id, now())
      returning id into cid;
    end if;
    perform private.sync_inquiry_chat_members(t.id, cid);
    insert into public.employee_conversation_participants(conversation_id, employee_id)
    values (cid, me)
    on conflict (conversation_id, employee_id) do nothing;
  end if;

  if cid is not null then
    select exists (
      select 1 from public.employee_conversation_participants p where p.conversation_id = cid and p.employee_id = me
    ) into v_member;
  end if;
  if v_member then
    select count(*) into v_messages from public.employee_messages em where em.conversation_id = cid;
    select count(*) into v_unread
      from public.employee_messages em
      join public.employee_conversation_participants p on p.conversation_id = em.conversation_id and p.employee_id = me
     where em.conversation_id = cid and em.sender_id <> me
       and em.created_at > coalesce(p.last_read_at, '-infinity'::timestamptz);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id,
           'name', coalesce(nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'Pracownik'),
           'owner', e.id = t.inquiry_owner_id,
           'can_ask', private.can_ask_inquiry_status(me, e.id)
         ) order by (e.id = t.inquiry_owner_id) desc, e.surname, e.name, e.id), '[]'::jsonb)
    into v_targets
    from public.employees e
   where e.is_active and e.id <> me and private.works_on_inquiry(t.id, e.id);

  return jsonb_build_object(
    'conversation_id', cid,
    'member', v_member,
    'messages', v_messages,
    'unread', v_unread,
    'me', me,
    'can_ask', t.archived_at is null and exists (
      select 1 from jsonb_array_elements(v_targets) x where (x ->> 'can_ask')::boolean
    ),
    'targets', v_targets,
    'requests', coalesce((
      select jsonb_agg(private.inquiry_status_request_json(r) order by r.created_at)
        from public.inquiry_status_requests r
       where r.inquiry_id = t.id and r.answered_at is null and r.closed_at is null
    ), '[]'::jsonb),
    'answered', coalesce((
      select jsonb_agg(private.inquiry_status_request_json(x.req) order by x.answered_at desc)
        from (
          select r as req, r.answered_at from public.inquiry_status_requests r
           where r.inquiry_id = t.id and r.answered_at is not null and r.answered_at > now() - interval '30 days'
           order by r.answered_at desc
           limit 3
        ) x
    ), '[]'::jsonb)
  );
end
$function$;

revoke all on function public.inquiry_chat(uuid, boolean) from public, anon;
grant execute on function public.inquiry_chat(uuid, boolean) to authenticated, service_role;

-- 9. „Zapytaj o postęp…”: pytanie do czatu zapytania, czeka na odpowiedź. Domyślnie do opiekuna; `p_to` — opiekun albo
--    aktywny współpracownik. Kolejne pytanie do tej samej osoby, zanim odpowie, dopisuje się do otwartego.
create or replace function public.ask_inquiry_status(p_inquiry_id uuid, p_question text, p_to uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  me uuid := public.sales_employee_id();
  t public.tasks;
  v_target uuid;
  v_question text;
  cid uuid;
  rid uuid;
  v_asker text;
  v_target_name text;
begin
  if me is null or public.current_session_is_seller_portal() then
    raise exception 'Brak dostępu do zapytań.' using errcode = '42501';
  end if;
  v_question := btrim(regexp_replace(coalesce(p_question, ''), '[ \t]+', ' ', 'g'));
  if char_length(v_question) < 3 then
    raise exception 'Napisz pytanie (co najmniej 3 znaki).' using errcode = '22023';
  end if;
  if char_length(v_question) > 1000 then
    raise exception 'Pytanie może mieć najwyżej 1000 znaków.' using errcode = '22023';
  end if;
  select * into t from public.tasks where id = p_inquiry_id and is_inquiry;
  if t.id is null or not public.can_view_inquiry(t.inquiry_owner_id, t.id) then
    raise exception 'Brak dostępu do zapytania.' using errcode = '42501';
  end if;
  if t.archived_at is not null then
    raise exception 'Zapytanie jest zarchiwizowane.' using errcode = '22023';
  end if;
  v_target := coalesce(p_to, t.inquiry_owner_id);
  if v_target is null then
    raise exception 'Zapytanie nie ma opiekuna — najpierw je przypisz.' using errcode = '22023';
  end if;
  if v_target = me then
    raise exception 'Nie możesz zapytać o postęp samego siebie.' using errcode = '22023';
  end if;
  if not private.works_on_inquiry(t.id, v_target)
     or not exists (select 1 from public.employees e where e.id = v_target and e.is_active) then
    raise exception 'Ta osoba nie prowadzi tego zapytania.' using errcode = '22023';
  end if;
  if not private.can_ask_inquiry_status(me, v_target) then
    raise exception 'O postęp pytają administrator, przełożony i kierownik zespołu tej osoby.' using errcode = '42501';
  end if;

  perform public.inquiry_chat(t.id, true);
  select c.id into cid from public.employee_conversations c where c.inquiry_id = t.id;
  insert into public.employee_conversation_participants(conversation_id, employee_id)
  values (cid, me), (cid, v_target)
  on conflict (conversation_id, employee_id) do nothing;

  -- Wiadomość z pytaniem nie jest odpowiedzią na inne pytania (`answer_inquiry_status_requests`).
  perform set_config('mavinci.status_question', 'on', true);
  insert into public.employee_messages(conversation_id, sender_id, content, message_type)
  values (cid, me, 'Pytanie o postęp: ' || v_question, 'text');
  perform set_config('mavinci.status_question', '', true);

  select r.id into rid
    from public.inquiry_status_requests r
   where r.inquiry_id = t.id and r.asked_by = me and r.asked_to = v_target and r.answered_at is null and r.closed_at is null
   order by r.created_at
   limit 1;
  if rid is null then
    insert into public.inquiry_status_requests(inquiry_id, asked_by, asked_to, question, conversation_id)
    values (t.id, me, v_target, v_question, cid)
    returning id into rid;
  else
    update public.inquiry_status_requests set question = v_question, conversation_id = cid where id = rid;
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'Pracownik') into v_asker from public.employees e where e.id = me;
  select coalesce(nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'Pracownik') into v_target_name from public.employees e where e.id = v_target;
  insert into public.inquiry_activity(inquiry_id, kind, body, actor_id, metadata)
  values (t.id, 'status', format('Pytanie o postęp (%s → %s): %s', v_asker, v_target_name, v_question), me,
          jsonb_build_object('request_id', rid, 'asked_to', v_target, 'conversation_id', cid, 'status', 'question'));

  return jsonb_build_object('request_id', rid, 'conversation_id', cid, 'asked_to_name', v_target_name);
end
$function$;

revoke all on function public.ask_inquiry_status(uuid, text, uuid) from public, anon;
grant execute on function public.ask_inquiry_status(uuid, text, uuid) to authenticated, service_role;

-- 10. Odpowiedź: pierwsza wiadomość pytanej osoby w czacie zapytania zamyka jej otwarte pytania o postęp.
create or replace function private.answer_inquiry_status_requests()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_inquiry uuid;
  v_preview text;
begin
  if coalesce(current_setting('mavinci.status_question', true), '') = 'on' then
    return null;
  end if;
  select c.inquiry_id into v_inquiry from public.employee_conversations c where c.id = new.conversation_id;
  if v_inquiry is null then
    return null;
  end if;
  v_preview := left(coalesce(
    nullif(btrim(new.content), ''),
    case when nullif(new.attachment_url, '') is not null then 'Plik: ' || coalesce(nullif(btrim(new.attachment_filename), ''), 'załącznik') end,
    ''), 300);
  with done as (
    update public.inquiry_status_requests r
       set answered_at = new.created_at, answer_message_id = new.id, answer_preview = v_preview
     where r.inquiry_id = v_inquiry and r.asked_to = new.sender_id and r.answered_at is null and r.closed_at is null
     returning r.id, r.asked_by, r.asked_to
  )
  insert into public.inquiry_activity(inquiry_id, kind, body, actor_id, metadata)
  select v_inquiry, 'status',
         format('Odpowiedź na pytanie o postęp (%s → %s): %s',
                coalesce((select nullif(btrim(concat_ws(' ', e.name, e.surname)), '') from public.employees e where e.id = d.asked_to), 'Pracownik'),
                coalesce((select nullif(btrim(concat_ws(' ', e.name, e.surname)), '') from public.employees e where e.id = d.asked_by), 'Pracownik'),
                v_preview),
         new.sender_id,
         jsonb_build_object('request_id', d.id, 'message_id', new.id, 'status', 'answer')
    from done d;
  return null;
exception when others then
  raise warning 'Odpowiedź na pytanie o postęp nie została zapisana: %', sqlerrm;
  return null;
end
$function$;

revoke all on function private.answer_inquiry_status_requests() from public, anon, authenticated;

drop trigger if exists zz_answer_inquiry_status_requests on public.employee_messages;
create trigger zz_answer_inquiry_status_requests
  after insert on public.employee_messages
  for each row execute function private.answer_inquiry_status_requests();

-- 11. „Zamknij pytanie” — pytający, pytany albo administrator (np. odpowiedź padła telefonicznie).
create or replace function public.close_inquiry_status_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  me uuid := public.sales_employee_id();
  r public.inquiry_status_requests;
  v_name text;
begin
  if me is null or public.current_session_is_seller_portal() then
    raise exception 'Brak dostępu do zapytań.' using errcode = '42501';
  end if;
  select * into r from public.inquiry_status_requests where id = p_request_id for update;
  if r.id is null then
    raise exception 'Nie ma takiego pytania.' using errcode = '22023';
  end if;
  if r.asked_by is distinct from me and r.asked_to is distinct from me and not public.is_inquiry_admin() then
    raise exception 'Pytanie zamyka pytający albo pytany.' using errcode = '42501';
  end if;
  if r.answered_at is not null or r.closed_at is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  update public.inquiry_status_requests set closed_at = now(), closed_by = me where id = r.id;
  select coalesce(nullif(btrim(concat_ws(' ', e.name, e.surname)), ''), 'Pracownik') into v_name from public.employees e where e.id = me;
  insert into public.inquiry_activity(inquiry_id, kind, body, actor_id, metadata)
  values (r.inquiry_id, 'status', format('%s zamknął(a) pytanie o postęp: %s', v_name, r.question), me,
          jsonb_build_object('request_id', r.id, 'status', 'closed'));
  return jsonb_build_object('ok', true, 'already', false);
end
$function$;

revoke all on function public.close_inquiry_status_request(uuid) from public, anon;
grant execute on function public.close_inquiry_status_request(uuid) to authenticated, service_role;

-- 12. Otwarte pytania o postęp widoczne dla pracownika (lejek): zadane przez niego, do niego i przy zapytaniach, które widzi.
create or replace function public.get_inquiry_status_requests()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(private.inquiry_status_request_json(x.req) order by x.created_at), '[]'::jsonb)
    from (
      select r as req, r.created_at
        from public.inquiry_status_requests r
        join public.tasks t on t.id = r.inquiry_id
       where r.answered_at is null and r.closed_at is null and t.archived_at is null
         and not public.current_session_is_seller_portal()
         and (r.asked_by = public.sales_employee_id() or r.asked_to = public.sales_employee_id()
              or public.can_view_inquiry(t.inquiry_owner_id, t.id))
       order by r.created_at
       limit 300
    ) x;
$function$;

revoke all on function public.get_inquiry_status_requests() from public, anon;
grant execute on function public.get_inquiry_status_requests() to authenticated, service_role;

-- 13. Skład i tytuł rozmowy za zapytaniem: nowy opiekun dochodzi, zaproszony współpracownik dochodzi, wypisany — odchodzi
--     (opiekun zostaje); tytuł za tytułem zapytania.
create or replace function private.sync_inquiry_chat_on_inquiry()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  cid uuid;
begin
  select c.id into cid from public.employee_conversations c where c.inquiry_id = new.id;
  if cid is null then
    return null;
  end if;
  if new.inquiry_owner_id is distinct from old.inquiry_owner_id and new.inquiry_owner_id is not null then
    insert into public.employee_conversation_participants(conversation_id, employee_id)
    select cid, e.id from public.employees e where e.id = new.inquiry_owner_id and e.is_active
    on conflict (conversation_id, employee_id) do nothing;
  end if;
  if new.title is distinct from old.title then
    update public.employee_conversations
       set title = public.inquiry_chat_title(new.title)
     where id = cid and title is distinct from public.inquiry_chat_title(new.title);
  end if;
  return null;
end
$function$;

revoke all on function private.sync_inquiry_chat_on_inquiry() from public, anon, authenticated;

drop trigger if exists sync_inquiry_chat_after_update on public.tasks;
create trigger sync_inquiry_chat_after_update
  after update of inquiry_owner_id, title on public.tasks
  for each row
  when (new.is_inquiry and (old.inquiry_owner_id is distinct from new.inquiry_owner_id or old.title is distinct from new.title))
  execute function private.sync_inquiry_chat_on_inquiry();

create or replace function private.sync_inquiry_chat_on_team()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  cid uuid;
begin
  select c.id into cid from public.employee_conversations c where c.inquiry_id = new.inquiry_id;
  if cid is null then
    return null;
  end if;
  if new.is_active then
    insert into public.employee_conversation_participants(conversation_id, employee_id)
    select cid, e.id from public.employees e where e.id = new.employee_id and e.is_active
    on conflict (conversation_id, employee_id) do nothing;
  elsif tg_op = 'UPDATE' and old.is_active and not exists (
    select 1 from public.tasks t where t.id = new.inquiry_id and t.inquiry_owner_id = new.employee_id
  ) then
    delete from public.employee_conversation_participants where conversation_id = cid and employee_id = new.employee_id;
  end if;
  return null;
end
$function$;

revoke all on function private.sync_inquiry_chat_on_team() from public, anon, authenticated;

drop trigger if exists sync_inquiry_chat_after_team_change on public.inquiry_team_members;
create trigger sync_inquiry_chat_after_team_change
  after insert or update of is_active on public.inquiry_team_members
  for each row execute function private.sync_inquiry_chat_on_team();

-- 14. Przypomnienie: pytanie bez odpowiedzi przez 3 godziny — jedno powiadomienie dla pytanego (dni robocze, 8–18).
create or replace function private.remind_inquiry_status_requests()
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_local timestamp := now() at time zone 'Europe/Warsaw';
  v_count integer := 0;
  r record;
begin
  if extract(isodow from v_local) > 5 or extract(hour from v_local) < 8 or extract(hour from v_local) >= 18 then
    return 0;
  end if;
  for r in
    select q.id, q.inquiry_id, q.asked_to, q.asked_by, q.question, t.title,
           coalesce(nullif(btrim(concat_ws(' ', a.name, a.surname)), ''), 'Przełożony') as asker
      from public.inquiry_status_requests q
      join public.tasks t on t.id = q.inquiry_id
      join public.employees a on a.id = q.asked_by
     where q.answered_at is null and q.closed_at is null and q.reminded_at is null
       and q.created_at < now() - interval '3 hours' and t.archived_at is null
     order by q.created_at
     limit 200
  loop
    perform private.notify_inquiry_collaboration(
      r.inquiry_id, r.asked_to, 'status_question_reminder', 'Czeka na Twoją odpowiedź',
      format('%s pyta o postęp zapytania „%s”: %s', r.asker,
             coalesce(nullif(btrim(regexp_replace(coalesce(r.title, ''), '^\s*zapytanie\s*:\s*', '', 'i')), ''), 'bez tytułu'),
             left(r.question, 300)),
      r.asked_by);
    update public.inquiry_status_requests set reminded_at = now() where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$function$;

revoke all on function private.remind_inquiry_status_requests() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'remind-inquiry-status-requests') then
    perform cron.unschedule('remind-inquiry-status-requests');
  end if;
  perform cron.schedule('remind-inquiry-status-requests', '17 * * * *', 'select private.remind_inquiry_status_requests()');
end $$;
