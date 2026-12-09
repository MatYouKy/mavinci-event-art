-- Widoki ze znakiem wodnym w magazynie wizualizacji (u462, docs/wizualizator.md → „Widoki ze znakiem wodnym — JPG w magazynie”).
--
-- Od u410 „Przelicz” zapisuje też kopie widoków ze znakiem wodnym dla linku klienta (`<nazwa>_<widok>_znak.jpg`, JPEG), a koszyk
-- `visualizations` przyjmował tylko PNG z obrazów — zapis plików kończył się błędem „mime type image/jpeg is not supported” i
-- przeliczenie się nie zapisywało. Tylko dopisanie `image/jpeg` do listy typów, gdy lista jest ustawiona (pusta lista znaczy „każdy
-- typ” — wtedy bez zmian). Ponowne uruchomienie nic nie zmienia.

update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct t order by t)
  from unnest(allowed_mime_types || array['image/jpeg']::text[]) as t
)
where id = 'visualizations'
  and allowed_mime_types is not null
  and not ('image/jpeg' = any (allowed_mime_types));
