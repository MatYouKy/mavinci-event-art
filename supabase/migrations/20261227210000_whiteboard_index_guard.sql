-- Tablice (u573): ochrona przed rosnącymi kluczami kolejności rysowania (`index` w elementach Excalidraw).
-- Przyczyna: dwie otwarte kopie tablicy przerzucały się elementem — scalanie nie układało elementów po `index`, Excalidraw
-- nadawał nowy, dłuższy klucz „między sąsiadami” i podbijał wersję, druga strona robiła to samo. Na tablicy PIASTPOL:
-- wersje ~2400 i klucze po 447 znaków (poprawka w aplikacji: whiteboardMerge / whiteboardOrder / bez echa w edytorze).
-- Tutaj: scalanie w bazie odrzuca błędne klucze (dłuższe niż 64 znaki albo spoza 0-9A-Za-z), układa elementy po `index`
-- i usuwa elementy skasowane ponad 30 dni temu (ślady usunięć potrzebne do synchronizacji, potem tylko zajmują miejsce).
-- Na końcu jednorazowa naprawa zapisanych tablic.

CREATE OR REPLACE FUNCTION public.whiteboard_merge_elements(p_stored jsonb, p_incoming jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  WITH raw AS (
    SELECT e AS el, ord, 0 AS src FROM jsonb_array_elements(COALESCE(p_stored, '[]'::jsonb)) WITH ORDINALITY s(e, ord)
    UNION ALL
    SELECT e AS el, ord, 1 AS src FROM jsonb_array_elements(COALESCE(p_incoming, '[]'::jsonb)) WITH ORDINALITY s(e, ord)
  ), candidates AS (
    SELECT
      CASE WHEN r.el ? 'index' AND NOT (
             jsonb_typeof(r.el->'index') = 'string' AND char_length(r.el->>'index') BETWEEN 2 AND 64 AND r.el->>'index' ~ '^[0-9A-Za-z]+$'
           ) THEN r.el - 'index' ELSE r.el END AS el,
      r.el->>'id' AS id, r.ord, r.src
    FROM raw r
    WHERE jsonb_typeof(r.el) = 'object' AND r.el ? 'id'
      -- Ślady usunięć starsze niż 30 dni (`updated` w milisekundach) nie wracają do sceny.
      AND NOT (
        COALESCE(r.el->>'isDeleted', 'false') = 'true'
        AND COALESCE(r.el->>'updated', '') ~ '^[0-9]{1,15}$'
        AND (r.el->>'updated')::bigint < (extract(epoch FROM now() - interval '30 days') * 1000)::bigint
      )
  ), ranked AS (
    SELECT c.*,
      row_number() OVER (
        PARTITION BY c.id
        ORDER BY COALESCE((c.el->>'version')::numeric, 0) DESC, COALESCE((c.el->>'versionNonce')::numeric, 0) ASC, c.src DESC
      ) AS pick,
      -- Kolejność rysowania: `index` (porównanie bajtowe), elementy bez klucza na końcu w kolejności z przychodzącej sceny.
      COALESCE(
        (SELECT i.ord FROM candidates i WHERE i.id = c.id AND i.src = 1 LIMIT 1),
        1000000 + (SELECT s.ord FROM candidates s WHERE s.id = c.id AND s.src = 0 LIMIT 1)
      ) AS position
    FROM candidates c
  )
  SELECT COALESCE(jsonb_agg(el ORDER BY (el->>'index') COLLATE "C" NULLS LAST, position), '[]'::jsonb) FROM ranked WHERE pick = 1;
$$;

-- Naprawa: błędny klucz usunięty (Excalidraw nada krótki przy otwarciu), wersja +1, żeby stara kopia go nie przywróciła.
UPDATE public.whiteboards w
   SET elements = fixed.elements,
       element_count = (SELECT count(*) FROM jsonb_array_elements(fixed.elements) e WHERE COALESCE((e->>'isDeleted')::boolean, false) = false),
       revision = w.revision + 1
  FROM (
    SELECT b.id, public.whiteboard_merge_elements(
      (SELECT jsonb_agg(
         CASE WHEN e ? 'index' AND NOT (jsonb_typeof(e->'index') = 'string' AND char_length(e->>'index') BETWEEN 2 AND 64 AND e->>'index' ~ '^[0-9A-Za-z]+$')
              THEN (e - 'index') || jsonb_build_object('version', COALESCE((e->>'version')::int, 0) + 1)
              ELSE e END ORDER BY ord)
       FROM jsonb_array_elements(b.elements) WITH ORDINALITY s(e, ord)),
      '[]'::jsonb) AS elements
    FROM public.whiteboards b
    WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(b.elements) e
      WHERE e ? 'index' AND NOT (jsonb_typeof(e->'index') = 'string' AND char_length(e->>'index') BETWEEN 2 AND 64 AND e->>'index' ~ '^[0-9A-Za-z]+$')
    )
  ) fixed
 WHERE fixed.id = w.id;
