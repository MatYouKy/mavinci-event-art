-- Adres klienta zapytania bez nagłówka nadawcy (docs/inquiry-mail.md).
--
-- Zapytania z poczty dostawały w `inquiry_details.client_email` (i `client_text`) cały nagłówek nadawcy, np.
-- „"Róża Derbash" <r.derbash@omegahotel.pl>”: lejek na Macu i w telefonie pokazywał go jako klienta i adres, „Napisz” dostawało
-- taki adres, a dopasowanie do karty klienta 360° (`link_inquiry_to_customer360`) go nie rozpoznawało. Teraz przy zapisie
-- zapytania zostaje sam adres, a jako klient — nazwa z nagłówka (gdy klient nie był wpisany osobno). Istniejące zapytania
-- poprawia jednorazowa aktualizacja niżej (bez zakładania kontaktów wstecz).

-- 1. Nazwa i adres z nagłówka „Nazwa <adres@domena>” (bez nagłówka — puste).
create or replace function private.mail_header_parts(p_raw text, out display_name text, out address text)
language plpgsql
immutable
set search_path to ''
as $function$
declare
  m text[];
begin
  m := pg_catalog.regexp_match(coalesce(p_raw, ''), '^\s*"?\s*([^"<]*?)\s*"?\s*<\s*([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)\s*>\s*$');
  if m is null then
    return;
  end if;
  display_name := nullif(pg_catalog.btrim(m[1], E' \t"\''), '');
  address := pg_catalog.lower(m[2]);
end
$function$;

revoke all on function private.mail_header_parts(text) from public, anon;
grant execute on function private.mail_header_parts(text) to authenticated, service_role;

-- 2. Dane klienta zapytania bez nagłówka (przed dopasowaniem do karty klienta 360° — kolejność wyzwalaczy: „a0_” < „tasks_”).
create or replace function private.normalize_inquiry_client_address()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_email text;
  v_text text;
  v_parts record;
begin
  if new.is_inquiry is not true or new.inquiry_details is null or jsonb_typeof(new.inquiry_details) <> 'object' then
    return new;
  end if;
  v_email := new.inquiry_details ->> 'client_email';
  v_text := new.inquiry_details ->> 'client_text';
  if v_email like '%<%@%>%' then
    select * into v_parts from private.mail_header_parts(v_email);
    if v_parts.address is not null then
      new.inquiry_details := jsonb_set(new.inquiry_details, '{client_email}', to_jsonb(v_parts.address));
      -- Klient wpisany jako ten sam nagłówek (albo pusty) — nazwa z nagłówka, a bez niej — adres.
      if v_text is null or btrim(v_text) = '' or btrim(v_text) = btrim(v_email) then
        new.inquiry_details := jsonb_set(new.inquiry_details, '{client_text}', to_jsonb(coalesce(v_parts.display_name, v_parts.address)));
        v_text := null;
      end if;
    end if;
  end if;
  if v_text like '%<%@%>%' then
    select * into v_parts from private.mail_header_parts(v_text);
    if v_parts.address is not null then
      new.inquiry_details := jsonb_set(new.inquiry_details, '{client_text}', to_jsonb(coalesce(v_parts.display_name, v_parts.address)));
    end if;
  end if;
  return new;
end
$function$;

revoke all on function private.normalize_inquiry_client_address() from public, anon;

drop trigger if exists a0_normalize_inquiry_client_address on public.tasks;
create trigger a0_normalize_inquiry_client_address
  before insert or update of inquiry_details, is_inquiry on public.tasks
  for each row execute function private.normalize_inquiry_client_address();

-- 3. Istniejące zapytania. Bez dopasowania do karty klienta 360° w tej aktualizacji — nie zakładamy kontaktów ze starych
--    zapytań (wyzwalacz wyłączony tylko na czas tej transakcji).
alter table public.tasks disable trigger tasks_link_inquiry_to_customer360;
update public.tasks t
   set inquiry_details = t.inquiry_details
 where t.is_inquiry
   and (t.inquiry_details ->> 'client_email' like '%<%@%>%' or t.inquiry_details ->> 'client_text' like '%<%@%>%');
alter table public.tasks enable trigger tasks_link_inquiry_to_customer360;
