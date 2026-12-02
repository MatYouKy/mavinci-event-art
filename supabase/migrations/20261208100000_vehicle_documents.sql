-- Dokumenty pojazdu: karta pojazdu → „Dokumenty” (CRM, Mac, telefon) — skany dowodu rejestracyjnego, polis, przeglądów,
-- umów leasingu, faktur, gwarancji i innych dokumentów pojazdu.
--
-- Tabela `vehicle_documents` i prywatny magazyn `vehicle-documents` istniały od początku floty, ale bez żadnego ekranu, i były
-- niespójne:
--   * wyzwalacz `update_vehicle_documents_updated_at_trigger` ustawiał `updated_at`, którego tabela nie miała — każda edycja
--     kończyłaby się błędem;
--   * część zasad RLS wymagała uprawnienia `fleet_documents`, którego nie ma w katalogu uprawnień, a zasady magazynu
--     wpuszczały tylko zarządzających (podgląd floty widział wpis, ale nie mógł otworzyć pliku);
--   * w rodzajach brakowało polisy ubezpieczeniowej i dokumentów serwisowych.
--
-- Teraz:
--   * podgląd (wpisy i pliki): administrator, „Zarządzanie flotą”, „Podgląd floty” oraz kierowca, który ma ten pojazd
--     (przypisanie, wydarzenie albo wyjazd doraźny — `can_record_vehicle_operation`, jak paragony tankowań);
--   * dodawanie, edycja i usuwanie: administrator i „Zarządzanie flotą”;
--   * plik: `vehicle-documents/<id pojazdu>/<znacznik>-<nazwa>`, w `file_url` zapisana jest ta ścieżka (magazyn prywatny —
--     plik otwiera się adresem podpisanym), PDF, zdjęcia i dokumenty biurowe do 25 MB.
-- Tabela jest dziś pusta (0 wpisów, 0 plików) — migracja nie zmienia danych.

begin;

alter table public.vehicle_documents
  add column if not exists updated_at timestamptz not null default now();

alter table public.vehicle_documents drop constraint if exists valid_document_type;
alter table public.vehicle_documents add constraint valid_document_type check (type = any (array[
  'registration', 'insurance', 'technical_inspection', 'lease_agreement', 'purchase_invoice', 'warranty', 'service', 'other'
]::text[]));

comment on column public.vehicle_documents.file_url is
  'Ścieżka pliku w prywatnym magazynie vehicle-documents (<id pojazdu>/<plik>) — otwierany adresem podpisanym.';

create index if not exists vehicle_documents_vehicle_idx on public.vehicle_documents (vehicle_id, type, expiry_date);

-- Uprawnienia (SECURITY DEFINER — zasady RLS nie zależą od zasad tabeli pracowników).
create or replace function public.fleet_documents_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.employees employee
    where employee.id = auth.uid()
      and employee.is_active = true
      and (
        employee.role = 'admin'
        or employee.access_level = 'admin'
        or 'admin' = any(coalesce(employee.permissions, '{}'::text[]))
        or 'fleet_manage' = any(coalesce(employee.permissions, '{}'::text[]))
      )
  );
$$;

create or replace function public.fleet_documents_can_view(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and (
    public.fleet_documents_can_manage()
    or exists (
      select 1
      from public.employees employee
      where employee.id = auth.uid()
        and employee.is_active = true
        and 'fleet_view' = any(coalesce(employee.permissions, '{}'::text[]))
    )
    or (p_vehicle_id is not null and public.can_record_vehicle_operation(p_vehicle_id, null::uuid))
  );
$$;

-- Pojazd z pierwszego folderu ścieżki pliku (`<id pojazdu>/<plik>`); inna ścieżka — brak pojazdu.
create or replace function public.fleet_documents_path_vehicle(p_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when split_part(coalesce(p_name, ''), '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(p_name, '/', 1)::uuid
  end;
$$;

revoke all on function public.fleet_documents_can_manage() from public, anon;
revoke all on function public.fleet_documents_can_view(uuid) from public, anon;
revoke all on function public.fleet_documents_path_vehicle(text) from public, anon;
grant execute on function public.fleet_documents_can_manage() to authenticated, service_role;
grant execute on function public.fleet_documents_can_view(uuid) to authenticated, service_role;
grant execute on function public.fleet_documents_path_vehicle(text) to authenticated, service_role;

-- Zasady tabeli: wszystkie dotychczasowe zastąpione czterema spójnymi (plus pełny dostęp roli serwisowej).
do $$
declare
  policy record;
begin
  for policy in
    select polname from pg_policy where polrelid = 'public.vehicle_documents'::regclass
  loop
    execute format('drop policy %I on public.vehicle_documents', policy.polname);
  end loop;
end;
$$;

alter table public.vehicle_documents enable row level security;
revoke all on public.vehicle_documents from anon;
grant select, insert, update, delete on public.vehicle_documents to authenticated;
grant all on public.vehicle_documents to service_role;

create policy "Dokumenty pojazdu — podgląd" on public.vehicle_documents
  for select to authenticated
  using (public.fleet_documents_can_view(vehicle_id));

create policy "Dokumenty pojazdu — dodawanie" on public.vehicle_documents
  for insert to authenticated
  with check (public.fleet_documents_can_manage());

create policy "Dokumenty pojazdu — edycja" on public.vehicle_documents
  for update to authenticated
  using (public.fleet_documents_can_manage())
  with check (public.fleet_documents_can_manage());

create policy "Dokumenty pojazdu — usuwanie" on public.vehicle_documents
  for delete to authenticated
  using (public.fleet_documents_can_manage());

create policy "Dokumenty pojazdu — rola serwisowa" on public.vehicle_documents
  for all to service_role
  using (true)
  with check (true);

-- Magazyn plików: prywatny, do 25 MB, PDF, zdjęcia i dokumenty biurowe.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vehicle-documents', 'vehicle-documents', false, 26214400,
  array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/tiff', 'image/gif',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain'
  ]::text[]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Dotychczasowe zasady magazynu (tylko zarządzający) i — przy ponownym uruchomieniu — nowe.
drop policy if exists "Fleet managers can read vehicle documents" on storage.objects;
drop policy if exists "Fleet managers can upload vehicle documents" on storage.objects;
drop policy if exists "Fleet managers can delete vehicle documents" on storage.objects;
drop policy if exists "Dokumenty pojazdu — odczyt pliku" on storage.objects;
drop policy if exists "Dokumenty pojazdu — wgranie pliku" on storage.objects;
drop policy if exists "Dokumenty pojazdu — zmiana pliku" on storage.objects;
drop policy if exists "Dokumenty pojazdu — usunięcie pliku" on storage.objects;

create policy "Dokumenty pojazdu — odczyt pliku" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vehicle-documents'
    and public.fleet_documents_can_view(public.fleet_documents_path_vehicle(name))
  );

create policy "Dokumenty pojazdu — wgranie pliku" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'vehicle-documents'
    and public.fleet_documents_path_vehicle(name) is not null
    and public.fleet_documents_can_manage()
  );

create policy "Dokumenty pojazdu — zmiana pliku" on storage.objects
  for update to authenticated
  using (bucket_id = 'vehicle-documents' and public.fleet_documents_can_manage())
  with check (
    bucket_id = 'vehicle-documents'
    and public.fleet_documents_path_vehicle(name) is not null
    and public.fleet_documents_can_manage()
  );

create policy "Dokumenty pojazdu — usunięcie pliku" on storage.objects
  for delete to authenticated
  using (bucket_id = 'vehicle-documents' and public.fleet_documents_can_manage());

commit;
