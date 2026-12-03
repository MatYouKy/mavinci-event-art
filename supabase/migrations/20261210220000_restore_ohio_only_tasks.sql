-- Przywraca 3 ręczne zadania, które zostały tylko w starym projekcie Supabase w Ohio
-- (fuuljhhuhfojtmmfmskq), zanim ten projekt zostanie usunięty:
--   „Dodawanie Semantyki do strony” — 9 komentarzy, 2 osoby,
--   „Dodawanie Produktów do sklepu For DJ” — 4 komentarze,
--   „Projektor Gobo” — 1 komentarz, 1 załącznik, przypięte do eventu.
-- Wiersze są kopią 1:1 z Ohio (te same id, autorzy i daty). Załącznik wskazuje na plik,
-- który jest już w buckecie event-files we Frankfurcie.
--
-- Na czas wstawiania triggery są wyłączone (session_replication_role = replica), więc:
--   - nikt nie dostaje powiadomień o starych przypisaniach i komentarzach,
--   - autor, termin i daty zostają oryginalne (bez automatycznego autora i terminu na koniec dnia),
--   - workflow eventu nie jest przeliczany, a dziennik eventu nie dostaje wpisu.
-- W trybie replica klucze obce też nie są sprawdzane, dlatego migracja najpierw sama sprawdza
-- pracowników i event, a jeśli nie uda się wyłączyć triggerów — przerywa się bez zmian.
-- Idempotentna: ponowne uruchomienie niczego nie dubluje. W bazie bez tych pracowników
-- i eventu (np. lokalnej) tylko wypisuje komunikat i nic nie zmienia.

do $migration$
declare
  src jsonb := $ohio$
{
  "tasks": [
    {"id":"0a8616a4-56ad-4052-9d36-27b732798d89","title":"Dodawanie Semantyki do strony","status":"todo","priority":"medium","board_column":"todo","order_index":0,"is_private":false,"is_inquiry":false,"brief_revision":1,"created_by":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","created_at":"2026-02-20T13:18:01.780439+00:00","updated_at":"2026-02-25T13:46:22.798653+00:00"},
    {"id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","title":"Dodawanie Produktów do sklepu For DJ","description":"Zadanie polega na dodaniu produktów ze sklepu https://profistage.pl/\ndo naszego sklepu fordj.pl proszę zwrócić uwagę na cenę, kolejność dodawania zdjęć ma znaczenie więc proszę aby zdjęcia ze szkicem instrukcjami były na końcu.\n\nCena taka sama jak w sklepie, istotne są wymiary i waga, wraz z oceną przesyłkową. W razie problemów z systemem proszę o komentarz.","status":"todo","priority":"medium","board_column":"todo","order_index":0,"due_date":"2026-02-25T00:00:00+00:00","is_private":false,"is_inquiry":false,"brief_revision":1,"created_by":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","created_at":"2026-02-18T08:05:34.22091+00:00","updated_at":"2026-05-02T10:09:12.417618+00:00"},
    {"id":"b55ed3e5-1623-4c4e-ba4e-561ab415cb59","title":"Projektor Gobo","status":"todo","priority":"urgent","board_column":"todo","order_index":0,"event_id":"43bc8eda-eb61-41b4-b964-48713c6b03b6","is_private":false,"is_inquiry":false,"brief_revision":1,"created_by":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","created_at":"2026-01-05T09:10:49.115503+00:00","updated_at":"2026-01-05T09:10:49.115503+00:00"}
  ],
  "comments": [
    {"id":"7654469b-77c9-4874-9d2b-e75e3e437c86","task_id":"b55ed3e5-1623-4c4e-ba4e-561ab415cb59","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"Ma Być wyświetlany na wejściu przy wejściu głównym","created_at":"2026-01-05T09:20:21.202039+00:00","updated_at":"2026-01-05T09:20:21.202039+00:00"},
    {"id":"2eda2c25-bf7f-4cdc-85e6-081e8208a635","task_id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"19.02.2026 - dodano 24 pozycje","created_at":"2026-02-19T15:16:36.531455+00:00","updated_at":"2026-02-19T15:16:36.531455+00:00"},
    {"id":"8fb3a14d-533d-4bad-acc3-198564fa4fff","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"Sprawdz, czy miasta dobrze się wyświetlają","created_at":"2026-02-20T13:19:05.23247+00:00","updated_at":"2026-02-20T13:19:05.23247+00:00"},
    {"id":"7c77533f-fdbb-4002-8a0c-7feb74bf07da","task_id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"20.02.2026- dodano 29 pozycji","created_at":"2026-02-20T15:01:12.133659+00:00","updated_at":"2026-02-20T15:01:12.133659+00:00"},
    {"id":"eadb0719-af1a-4bd4-937c-2d1d78923249","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"podczas wprowadzania metadanych dla Białegostoku wyskakuje komunikat o błędzie podczas zapisu","created_at":"2026-02-20T15:19:21.64916+00:00","updated_at":"2026-02-20T15:19:21.64916+00:00"},
    {"id":"0076fce7-435f-435e-ab07-8c394699419c","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"Proszę w komentarzach dodawaj linki, w których jest błąd nazwy, proszę nie dodawaj indexów do Google Search Console, gdy są błędy.","created_at":"2026-02-23T13:05:36.502645+00:00","updated_at":"2026-02-23T13:05:36.502645+00:00"},
    {"id":"a8807dfe-d8be-4fd2-bab1-f257a7c6af8e","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"https://mavinci.pl/oferta/konferencje/nidzica","created_at":"2026-02-23T13:56:49.787831+00:00","updated_at":"2026-02-23T13:56:49.787831+00:00"},
    {"id":"4b64af92-0885-4ab5-905c-21e9b16b6857","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"https://mavinci.pl/oferta/konferencje/bytow","created_at":"2026-02-23T13:57:10.651032+00:00","updated_at":"2026-02-23T13:57:10.651032+00:00"},
    {"id":"ab28d04d-c34b-4b58-ba64-017779aa9aa9","task_id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"23.02.2026- dodano 26 pozycji","created_at":"2026-02-23T15:16:25.311483+00:00","updated_at":"2026-02-23T15:16:25.311483+00:00"},
    {"id":"69aca5a2-fd38-4f96-a533-8a29185f3a07","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"https://mavinci.pl/oferta/konferencje/lomza","created_at":"2026-02-24T12:34:39.615442+00:00","updated_at":"2026-02-24T12:34:39.615442+00:00"},
    {"id":"777f5cae-92a0-4902-a35c-e281c41f7a3c","task_id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","content":"24.02.2026 - Dodano politykę prywatności i politykę cookies.","created_at":"2026-02-24T15:27:37.611055+00:00","updated_at":"2026-02-24T15:27:37.611055+00:00"},
    {"id":"6ec05209-9789-482c-8654-47b0cee68773","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"dla miasta Ciechanów strona nie istnieje","created_at":"2026-02-25T13:12:59.27426+00:00","updated_at":"2026-02-25T13:12:59.27426+00:00"},
    {"id":"038db1cb-447d-4a9c-a12b-a34a6e6fe302","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"https://mavinci.pl/oferta/konferencje/opole","created_at":"2026-02-25T13:27:54.551567+00:00","updated_at":"2026-02-25T13:27:54.551567+00:00"},
    {"id":"26d1a385-e112-4554-a517-1d301fe89a98","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","content":"dodane miasta na stronie skończone","created_at":"2026-02-25T13:46:10.34101+00:00","updated_at":"2026-02-25T13:46:10.34101+00:00"}
  ],
  "assignees": [
    {"id":"f1e561bd-e092-4fe2-b2a7-d591936dc56b","task_id":"b55ed3e5-1623-4c4e-ba4e-561ab415cb59","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","assigned_at":"2026-01-05T09:10:49.115503+00:00"},
    {"id":"4eaa55ad-909e-4451-a908-cddbf285f1ca","task_id":"41636a8b-2b50-492d-a23c-8fde49cd5c4d","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","assigned_at":"2026-02-18T08:05:34.22091+00:00"},
    {"id":"af3f94c7-4945-44c5-b883-92485d2840a1","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","assigned_at":"2026-02-20T13:18:01.780439+00:00"},
    {"id":"8417c10b-0e7b-4c56-b12d-746794b0feee","task_id":"0a8616a4-56ad-4052-9d36-27b732798d89","employee_id":"2835a711-1091-441f-bcf4-02af9e94e836","assigned_by":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","assigned_at":"2026-02-20T13:18:02.103895+00:00"}
  ],
  "attachments": [
    {"id":"bcc9d2bb-364c-4ba7-81a4-bc04daa8d423","task_id":"b55ed3e5-1623-4c4e-ba4e-561ab415cb59","uploaded_by":"8f2b21d2-13c1-4d87-a783-95f524c6a01a","file_name":"II LO - logo szkoły.png","file_url":"https://wjxnyvcxhhxjytfwpwvu.supabase.co/storage/v1/object/public/event-files/task-attachments/b55ed3e5-1623-4c4e-ba4e-561ab415cb59/0.2595408876073466.png","file_size":2034534,"file_type":"image/png","is_linked":false,"created_at":"2026-01-05T09:11:49.440152+00:00"}
  ]
}
$ohio$::jsonb;
  employee_ids uuid[] := array[
    '8f2b21d2-13c1-4d87-a783-95f524c6a01a',
    '2835a711-1091-441f-bcf4-02af9e94e836'
  ]::uuid[];
  missing text;
begin
  if (select count(*) from public.employees where id = any(employee_ids)) <> cardinality(employee_ids)
     or not exists (select 1 from public.events where id = '43bc8eda-eb61-41b4-b964-48713c6b03b6') then
    raise notice 'Pomijam przywracanie zadań z Ohio: w tej bazie nie ma ich pracowników albo eventu.';
    return;
  end if;

  set local session_replication_role = replica;
  if current_setting('session_replication_role') <> 'replica' then
    raise exception 'Nie udało się wyłączyć triggerów (session_replication_role) — przerywam, żeby nie wysłać starych powiadomień.';
  end if;

  insert into public.tasks
  select r.* from jsonb_populate_recordset(null::public.tasks, src->'tasks') r
  on conflict do nothing;

  insert into public.task_assignees
  select r.* from jsonb_populate_recordset(null::public.task_assignees, src->'assignees') r
  on conflict do nothing;

  insert into public.task_comments
  select r.* from jsonb_populate_recordset(null::public.task_comments, src->'comments') r
  on conflict do nothing;

  insert into public.task_attachments
  select r.* from jsonb_populate_recordset(null::public.task_attachments, src->'attachments') r
  on conflict do nothing;

  set local session_replication_role = origin;

  select string_agg(s.label, ', ') into missing
  from (
    select 'zadania' as label, src->'tasks' as expected, (select count(*) from public.tasks t where t.id in (select (x->>'id')::uuid from jsonb_array_elements(src->'tasks') x)) as found
    union all
    select 'przypisania', src->'assignees', (select count(*) from public.task_assignees a where a.id in (select (x->>'id')::uuid from jsonb_array_elements(src->'assignees') x))
    union all
    select 'komentarze', src->'comments', (select count(*) from public.task_comments c where c.id in (select (x->>'id')::uuid from jsonb_array_elements(src->'comments') x))
    union all
    select 'załączniki', src->'attachments', (select count(*) from public.task_attachments f where f.id in (select (x->>'id')::uuid from jsonb_array_elements(src->'attachments') x))
  ) s
  where s.found <> jsonb_array_length(s.expected);

  if missing is not null then
    raise exception 'Nie wszystko zostało przywrócone (%). Zmiany wycofane.', missing;
  end if;

  raise notice 'Przywrócono zadania z Ohio: 3 zadania, 4 przypisania, 14 komentarzy, 1 załącznik.';
end
$migration$;
