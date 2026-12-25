-- u561: pliki wizualizacji w magazynie bez `storage.list`.
--
-- Serwer CRM po każdym przeliczeniu usuwa stare przeliczenia (`visualizations/<id>/<wersja>-<znacznik>/…`) i sprawdza, czy wideo
-- jest już w magazynie. `list` z magazynu sprawdza zasady dostępu (`visualization_file_access`) dla każdego pliku w zasobniku,
-- więc przy ponad 2 tys. plików przekraczał limit czasu bazy (544 po 30 s) — stare przeliczenia nigdy się nie usuwały, a każde
-- odświeżenie widoków czekało 30 s dłużej.
--
-- Funkcja: jedno sprawdzenie prawa zapisu do wizualizacji (jak zasady zapisu i usuwania plików: zarządzanie albo przypisany
-- pracownik z prawem tworzenia) i ścieżki plików z jej folderu. Usuwanie dalej przez API magazynu (zasady RLS jak dotąd).

CREATE OR REPLACE FUNCTION public.visualization_storage_files(p_visualization uuid)
 RETURNS SETOF text
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF p_visualization IS NULL OR NOT public.visualization_file_access(p_visualization::text, true) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT o.name
    FROM storage.objects o
    WHERE o.bucket_id = 'visualizations'
      AND o.name LIKE p_visualization::text || '/%'
    ORDER BY o.name;
END;
$function$;

REVOKE ALL ON FUNCTION public.visualization_storage_files(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visualization_storage_files(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.visualization_storage_files(uuid) IS
  'Ścieżki plików wizualizacji w magazynie (zasobnik visualizations, folder <id>/) — tylko z prawem zapisu do wizualizacji (u561).';
