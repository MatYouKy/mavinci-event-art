-- Zestawy w zestawach — poprawka po etapie 1: zapytania z zestawem i jego składnikami znów działają.
--
-- Etap 1 (`20261210130000_nested_equipment_kits.sql`) dodał drugi klucz obcy z `equipment_kit_items` do `equipment_kits`
-- (`child_kit_id` obok `kit_id`). Od tej chwili każde zapytanie API z osadzeniem `equipment_kits(…, equipment_kit_items(…))`
-- (CRM, Mac, telefon) kończyło się błędem „Could not embed because more than one relationship was found for
-- 'equipment_kits' and 'equipment_kit_items'” — m.in. nie dało się dodawać sprzętu i zestawów, a karta zestawu w telefonie
-- się nie otwierała.
--
-- Klucz obcy `child_kit_id` zastępują wyzwalacze o tym samym działaniu:
--   * zestaw dodawany do zestawu musi istnieć (blokada FOR KEY SHARE jak przy kluczu obcym — równoległe usunięcie czeka);
--   * zestawu, który jest częścią innego zestawu, nie da się usunąć ani zmienić mu id (jak ON DELETE RESTRICT).
-- Relacja `kit_id` jest znów jedyna, więc wszystkie dotychczasowe zapytania działają bez zmian w aplikacjach (także starsze
-- wersje na telefonach i Macach). Zestawy w zestawie wczytujemy osobno — po `child_kit_id` albo z widoków
-- `equipment_kit_tree` / `equipment_kit_leaf_items` — nie przez osadzanie `equipment_kits` w `equipment_kit_items`.
-- Migracja nie zmienia danych (żaden zestaw nie zawiera jeszcze zestawów).

begin;

alter table public.equipment_kit_items drop constraint if exists equipment_kit_items_child_kit_id_fkey;

-- 1. Zestaw w zestawie musi istnieć.
create or replace function private.equipment_kit_items_child_kit_exists()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if new.child_kit_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.child_kit_id is not distinct from old.child_kit_id then
    return new;
  end if;
  perform 1 from public.equipment_kits where id = new.child_kit_id for key share;
  if not found then
    raise exception 'Wybrany zestaw nie istnieje — odśwież listę zestawów i spróbuj ponownie.' using errcode = '23503';
  end if;
  return new;
end;
$function$;

revoke all on function private.equipment_kit_items_child_kit_exists() from public;

drop trigger if exists equipment_kit_items_child_kit_exists on public.equipment_kit_items;
create trigger equipment_kit_items_child_kit_exists
  before insert or update of child_kit_id on public.equipment_kit_items
  for each row execute function private.equipment_kit_items_child_kit_exists();

-- 2. Zestawu będącego częścią innego zestawu nie da się usunąć (ani zmienić mu id).
create or replace function private.equipment_kits_child_restrict()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_parent text;
begin
  if tg_op = 'UPDATE' and new.id = old.id then
    return new;
  end if;
  select coalesce(p.name, 'Zestaw') into v_parent
    from public.equipment_kit_items i
    left join public.equipment_kits p on p.id = i.kit_id
   where i.child_kit_id = old.id
   order by p.name
   limit 1;
  if found then
    raise exception '„%” jest częścią zestawu „%” — najpierw usuń go z tego zestawu.', coalesce(old.name, 'Zestaw'), v_parent
      using errcode = '23503';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

revoke all on function private.equipment_kits_child_restrict() from public;

drop trigger if exists equipment_kits_child_restrict on public.equipment_kits;
create trigger equipment_kits_child_restrict
  before delete or update of id on public.equipment_kits
  for each row execute function private.equipment_kits_child_restrict();

comment on column public.equipment_kit_items.child_kit_id is
  'Zestaw w zestawie (zamiast sprzętu albo kabla). Zarezerwowanie zestawu zabiera jego zestawy i cały sprzęt w nich. '
  'Bez klucza obcego (drugi klucz do equipment_kits psuje osadzanie equipment_kit_items w API) — istnienie zestawu i zakaz '
  'usunięcia zestawu użytego w innym pilnują wyzwalacze equipment_kit_items_child_kit_exists i equipment_kits_child_restrict.';

commit;

notify pgrst, 'reload schema';
