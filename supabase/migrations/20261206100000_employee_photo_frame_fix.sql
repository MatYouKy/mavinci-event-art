-- Zdjęcie pracownika (Dyrektor Sprzedaży, 5e1a3293-…) nie było widać na stronie /zespół ani w awatarze CRM.
-- Przyczyna: stary edytor awatara zapisywał kadr w pikselach zdjęcia w pełnej rozdzielczości (Y 119, skala 0,27),
-- a CRM, aplikacja na Maca, telefon i strona czytają kadr jako % rozmiaru zdjęcia — zdjęcie lądowało pod ramką.
-- Nowy edytor (AvatarEditorModal) zapisuje już % i osobny kadr strony. Ta migracja naprawia zapisany kadr:
--   • awatar (kółko): powiększenie 1,7×, zdjęcie 30% w dół — twarz na środku kółka,
--   • strona /zespół i strona główna: szerokość karty, 9% w górę — twarz nad podpisem z imieniem,
-- oraz uzupełnia bio na stronę, jeśli jest puste.
-- Kadr zmienia się tylko, gdy to wciąż ten sam plik zapisany po staremu (nowy kadr z nowego edytora zostaje).

update public.employees
set avatar_metadata = jsonb_build_object(
      'desktop', jsonb_build_object(
        'src', avatar_url,
        'position', jsonb_build_object('posX', 0, 'posY', 30, 'scale', 1.7),
        'objectFit', 'cover'),
      'mobile', jsonb_build_object(
        'src', avatar_url,
        'position', jsonb_build_object('posX', 0, 'posY', 30, 'scale', 1.7),
        'objectFit', 'cover')),
    team_page_metadata = jsonb_build_object(
      'desktop', jsonb_build_object(
        'position', jsonb_build_object('posX', 0, 'posY', -9, 'scale', 1),
        'objectFit', 'cover'))
where id = '5e1a3293-fda2-438c-963a-92f6116df82b'
  and avatar_url like '%/employee-avatars/1796125164607-2t50f.jpg'
  and abs(coalesce((avatar_metadata #>> '{desktop,position,posY}')::numeric, 0)) > 50;

update public.employees
set website_bio = E'Zna hotelarstwo od kuchni, a wydarzenia MICE od strony klienta.\nŁączy obie perspektywy, by konferencje, gale i wyjazdy incentive były dopięte na ostatni guzik.'
where id = '5e1a3293-fda2-438c-963a-92f6116df82b'
  and coalesce(btrim(website_bio), '') = '';
