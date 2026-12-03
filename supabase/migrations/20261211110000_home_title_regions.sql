-- Strona główna: tytuł i opis z zasięgiem „Olsztyn + cała Polska” (u342, audyt SEO).
-- Lokalnie najmocniej Olsztyn (pierwsze słowa tytułu), z dojazdem — Warmia i Mazury oraz cała Polska.
-- Zmiana tylko, gdy w bazie jest dotychczasowa wersja (tekst zmieniony w „Wygląd marki” albo w edytorze strony zostaje).

UPDATE public.schema_org_page_metadata
SET title = 'Agencja eventowa Olsztyn – eventy i technika w całej Polsce | MAVINCI', updated_at = now()
WHERE page_slug = 'home'
  AND title = 'Agencja eventowa Olsztyn – eventy i technika | MAVINCI';

UPDATE public.schema_org_page_metadata
SET description = 'MAVINCI z Olsztyna: imprezy firmowe, integracje i konferencje na Warmii i Mazurach oraz w całej Polsce. Własne nagłośnienie Meyer Sound, światło i ekrany LED.',
    updated_at = now()
WHERE page_slug = 'home'
  AND description = 'MAVINCI w Olsztynie: organizacja imprez firmowych, integracji i konferencji. Własne nagłośnienie, oświetlenie i ekrany LED. Zapytaj o obsługę swojego wydarzenia.';
