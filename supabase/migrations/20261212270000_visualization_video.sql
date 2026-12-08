-- Wideo na ekranach wizualizacji (u422, docs/wizualizator.md → „Wideo i jasność ekranów (u422)”).
--
-- Koszyk `visualizations` przyjmuje też pliki MP4: `<id wizualizacji>/wideo/<skrót treści>.mp4`, do 200 MB (limit koszyka bez
-- zmian). CRM i Mac wysyłają plik prosto do magazynu podpisanym adresem (`createSignedUploadUrl` na serwerze, po sprawdzeniu
-- uprawnień do wizualizacji), serwer sprawdza nagłówek MP4 (`ftyp`) i usuwa plik, który nim nie jest. Dostęp do plików — jak
-- do grafik na ekranach (te same zasady magazynu dla folderu wizualizacji).
--
-- Tylko dopisanie `video/mp4` do listy typów, gdy lista jest ustawiona (pusta lista znaczy „każdy typ” — wtedy bez zmian).
-- Ponowne uruchomienie nic nie zmienia.

update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct t order by t)
  from unnest(allowed_mime_types || array['video/mp4']::text[]) as t
)
where id = 'visualizations'
  and allowed_mime_types is not null
  and not ('video/mp4' = any (allowed_mime_types));
