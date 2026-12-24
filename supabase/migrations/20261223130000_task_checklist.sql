-- Lista kontrolna zadania (23.12.2026): punkty do odhaczenia z jednym poziomem podpunktów — CRM, telefon, tablet i Mac.
-- Widoczność i zapis jak samo zadanie: punkt widzi i odhacza każdy, kto widzi zadanie (podzapytanie do `tasks` działa z RLS
-- zadań — prywatne zadanie innej osoby, zapytanie bez dostępu itd. zostają ukryte także tu).

create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  -- Podpunkt: punkt nadrzędny tego samego zadania (tylko jeden poziom — pilnuje wyzwalacz).
  parent_id uuid references public.task_checklist_items(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 500),
  is_done boolean not null default false,
  done_by uuid references public.employees(id) on delete set null,
  done_at timestamptz,
  position integer not null default 0,
  created_by uuid references public.employees(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists task_checklist_items_task_idx on public.task_checklist_items (task_id, parent_id, position);

comment on table public.task_checklist_items is
  'Lista kontrolna zadania: punkty i podpunkty (jeden poziom) do odhaczenia. Widoczność jak zadanie (RLS przez tasks).';

-- Jeden poziom podpunktów, ten sam zadanie co punkt nadrzędny; kto i kiedy odhaczył; data zmiany.
create or replace function public.task_checklist_items_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  parent record;
begin
  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'Punkt nie może być swoim podpunktem.';
    end if;
    select task_id, parent_id into parent from public.task_checklist_items where id = new.parent_id;
    if not found then
      raise exception 'Nie znaleziono punktu nadrzędnego.';
    end if;
    if parent.task_id <> new.task_id then
      raise exception 'Podpunkt musi należeć do tego samego zadania.';
    end if;
    if parent.parent_id is not null then
      raise exception 'Podpunkt nie może mieć własnych podpunktów.';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from public.task_checklist_items where parent_id = new.id) then
      raise exception 'Punkt z podpunktami nie może stać się podpunktem.';
    end if;
  end if;

  if tg_op = 'INSERT' or new.is_done is distinct from old.is_done then
    if new.is_done then
      new.done_at := coalesce(new.done_at, now());
      new.done_by := coalesce(new.done_by, auth.uid());
    else
      new.done_at := null;
      new.done_by := null;
    end if;
  end if;

  new.content := btrim(new.content);
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists task_checklist_items_guard on public.task_checklist_items;
create trigger task_checklist_items_guard
  before insert or update on public.task_checklist_items
  for each row execute function public.task_checklist_items_guard();

alter table public.task_checklist_items enable row level security;

drop policy if exists task_checklist_items_select on public.task_checklist_items;
create policy task_checklist_items_select on public.task_checklist_items
  for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_checklist_items.task_id));

drop policy if exists task_checklist_items_insert on public.task_checklist_items;
create policy task_checklist_items_insert on public.task_checklist_items
  for insert to authenticated
  with check (exists (select 1 from public.tasks t where t.id = task_checklist_items.task_id));

drop policy if exists task_checklist_items_update on public.task_checklist_items;
create policy task_checklist_items_update on public.task_checklist_items
  for update to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_checklist_items.task_id))
  with check (exists (select 1 from public.tasks t where t.id = task_checklist_items.task_id));

drop policy if exists task_checklist_items_delete on public.task_checklist_items;
create policy task_checklist_items_delete on public.task_checklist_items
  for delete to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_checklist_items.task_id));

grant select, insert, update, delete on public.task_checklist_items to authenticated;

-- Zmiany na żywo w karcie zadania w CRM (odhaczenie na telefonie widać od razu w przeglądarce).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_checklist_items') then
    alter publication supabase_realtime add table public.task_checklist_items;
  end if;
end $$;
