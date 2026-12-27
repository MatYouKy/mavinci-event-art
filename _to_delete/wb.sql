-- Tablice (whiteboard) na spotkania (u557): tablica z rysunkiem (elementy Excalidraw), opcjonalnie przy spotkaniu albo
-- evencie, wspólna praca na żywo w CRM, aplikacji na Maca i na tablecie (kanał Realtime `whiteboard:<id>`, prywatny).
-- Scena: `elements` (tablica elementów z `id`, `version`, `versionNonce`, `isDeleted`) — zapis scala po wersji elementu
-- (`whiteboard_merge_elements`), więc równoczesne zapisy z kilku urządzeń niczego nie gubią. Obrazy wklejone na tablicę:
-- `whiteboard_files` (data URL, do 3 MB).
-- Dostęp (`can_access_whiteboard`): autor; tablica zespołu (`visibility = 'team'`) — każdy aktywny pracownik; uczestnicy
-- i autor powiązanego spotkania; osoby widzące powiązany event. Każdy z dostępem może rysować.

CREATE TABLE IF NOT EXISTS public.whiteboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT 'Tablica' CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  visibility text NOT NULL DEFAULT 'team' CHECK (visibility IN ('team', 'private')),
  meeting_id uuid REFERENCES public.meetings(id) ON DELETE SET NULL,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  elements jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(elements) = 'array'),
  app_state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(app_state) = 'object'),
  revision integer NOT NULL DEFAULT 0,
  element_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE INDEX IF NOT EXISTS whiteboards_meeting_idx ON public.whiteboards (meeting_id) WHERE meeting_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS whiteboards_event_idx ON public.whiteboards (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS whiteboards_updated_idx ON public.whiteboards (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.whiteboard_files (
  board_id uuid NOT NULL REFERENCES public.whiteboards(id) ON DELETE CASCADE,
  file_id text NOT NULL CHECK (file_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml')),
  data_url text NOT NULL CHECK (char_length(data_url) <= 4200000 AND data_url LIKE 'data:image/%'),
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, file_id)
);

CREATE OR REPLACE FUNCTION public.can_access_whiteboard(p_board uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  me uuid := public.current_employee_id();
  board public.whiteboards%ROWTYPE;
BEGIN
  IF me IS NULL OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = me AND COALESCE(e.is_active, true)) THEN
    RETURN false;
  END IF;
  SELECT * INTO board FROM public.whiteboards WHERE id = p_board;
  IF NOT FOUND THEN RETURN false; END IF;
  IF board.created_by = me OR board.visibility = 'team' THEN RETURN true; END IF;
  IF board.meeting_id IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = board.meeting_id AND m.created_by = me)
    OR EXISTS (SELECT 1 FROM public.meeting_participants p WHERE p.meeting_id = board.meeting_id AND p.employee_id = me)
  ) THEN
    RETURN true;
  END IF;
  IF board.event_id IS NOT NULL AND public.current_employee_can_view_event(board.event_id) THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.id = me AND (e.role = 'admin' OR 'admin' = ANY(COALESCE(e.permissions, '{}'::text[])))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_whiteboard(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_access_whiteboard(uuid) TO authenticated;

-- Scalanie elementów po wersji (jak Excalidraw: wyższa `version` wygrywa, przy równej — mniejszy `versionNonce`).
CREATE OR REPLACE FUNCTION public.whiteboard_merge_elements(p_stored jsonb, p_incoming jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  WITH stored AS (
    SELECT e AS el, e->>'id' AS id, ord, 0 AS src FROM jsonb_array_elements(COALESCE(p_stored, '[]'::jsonb)) WITH ORDINALITY s(e, ord)
    WHERE jsonb_typeof(e) = 'object' AND e ? 'id'
  ), incoming AS (
    SELECT e AS el, e->>'id' AS id, ord, 1 AS src FROM jsonb_array_elements(COALESCE(p_incoming, '[]'::jsonb)) WITH ORDINALITY s(e, ord)
    WHERE jsonb_typeof(e) = 'object' AND e ? 'id'
  ), candidates AS (
    SELECT * FROM stored UNION ALL SELECT * FROM incoming
  ), ranked AS (
    SELECT c.*,
      row_number() OVER (
        PARTITION BY c.id
        ORDER BY COALESCE((c.el->>'version')::numeric, 0) DESC, COALESCE((c.el->>'versionNonce')::numeric, 0) ASC, c.src DESC
      ) AS pick,
      -- Kolejność rysowania: z przychodzącej sceny (gdy element w niej jest), inaczej z zapisanej — na końcu.
      COALESCE(
        (SELECT i.ord FROM incoming i WHERE i.id = c.id LIMIT 1),
        1000000 + (SELECT s.ord FROM stored s WHERE s.id = c.id LIMIT 1)
      ) AS position
    FROM candidates c
  )
  SELECT COALESCE(jsonb_agg(el ORDER BY position), '[]'::jsonb) FROM ranked WHERE pick = 1;
$$;

ALTER TABLE public.whiteboards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whiteboard_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whiteboards_select ON public.whiteboards;
CREATE POLICY whiteboards_select ON public.whiteboards FOR SELECT TO authenticated
  USING (archived_at IS NULL AND public.can_access_whiteboard(id) OR created_by = public.current_employee_id());
DROP POLICY IF EXISTS whiteboards_insert ON public.whiteboards;
CREATE POLICY whiteboards_insert ON public.whiteboards FOR INSERT TO authenticated
  WITH CHECK (created_by = public.current_employee_id()
    AND (event_id IS NULL OR public.current_employee_can_view_event(event_id)));
DROP POLICY IF EXISTS whiteboards_update ON public.whiteboards;
CREATE POLICY whiteboards_update ON public.whiteboards FOR UPDATE TO authenticated
  USING (public.can_access_whiteboard(id)) WITH CHECK (public.can_access_whiteboard(id));
DROP POLICY IF EXISTS whiteboards_delete ON public.whiteboards;
CREATE POLICY whiteboards_delete ON public.whiteboards FOR DELETE TO authenticated
  USING (created_by = public.current_employee_id());

DROP POLICY IF EXISTS whiteboard_files_select ON public.whiteboard_files;
CREATE POLICY whiteboard_files_select ON public.whiteboard_files FOR SELECT TO authenticated USING (public.can_access_whiteboard(board_id));
DROP POLICY IF EXISTS whiteboard_files_insert ON public.whiteboard_files;
CREATE POLICY whiteboard_files_insert ON public.whiteboard_files FOR INSERT TO authenticated WITH CHECK (public.can_access_whiteboard(board_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.whiteboards TO authenticated;
GRANT SELECT, INSERT ON public.whiteboard_files TO authenticated;

-- Zapis sceny ze scalaniem (jedna transakcja, blokada wiersza): zwraca scaloną scenę i nową rewizję.
CREATE OR REPLACE FUNCTION public.whiteboard_save(p_board uuid, p_elements jsonb, p_app_state jsonb DEFAULT NULL)
RETURNS TABLE (elements jsonb, revision integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
#variable_conflict use_column
DECLARE
  merged jsonb;
  next_revision integer;
BEGIN
  IF jsonb_typeof(p_elements) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Nieprawidłowa scena tablicy.' USING ERRCODE = '22023';
  END IF;
  IF pg_column_size(p_elements) > 8000000 THEN
    RAISE EXCEPTION 'Tablica jest za duża — usuń część elementów albo obrazów.' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.whiteboards w WHERE w.id = p_board AND w.archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono tablicy albo nie masz do niej dostępu.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.whiteboards w
     SET elements = public.whiteboard_merge_elements(w.elements, p_elements),
         app_state = CASE WHEN jsonb_typeof(p_app_state) = 'object' THEN p_app_state ELSE w.app_state END,
         revision = w.revision + 1,
         element_count = (SELECT count(*) FROM jsonb_array_elements(public.whiteboard_merge_elements(w.elements, p_elements)) e
                          WHERE COALESCE((e->>'isDeleted')::boolean, false) = false),
         updated_by = public.current_employee_id(),
         updated_at = now()
   WHERE w.id = p_board
   RETURNING w.elements, w.revision INTO merged, next_revision;
  IF merged IS NULL THEN
    RAISE EXCEPTION 'Nie masz uprawnień do zmiany tej tablicy.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT merged, next_revision;
END;
$$;

REVOKE ALL ON FUNCTION public.whiteboard_save(uuid, jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.whiteboard_save(uuid, jsonb, jsonb) TO authenticated;

-- Kanał na żywo `whiteboard:<id>` (prywatny): zmiany elementów, kursory i obecność — tylko osoby z dostępem do tablicy.
DROP POLICY IF EXISTS whiteboard_live_receive ON realtime.messages;
CREATE POLICY whiteboard_live_receive ON realtime.messages FOR SELECT TO authenticated
  USING (
    realtime.topic() LIKE 'whiteboard:%'
    AND extension IN ('broadcast', 'presence')
    AND substr(realtime.topic(), 12) ~ '^[0-9a-f-]{36}$'
    AND public.can_access_whiteboard(substr(realtime.topic(), 12)::uuid)
  );
DROP POLICY IF EXISTS whiteboard_live_send ON realtime.messages;
CREATE POLICY whiteboard_live_send ON realtime.messages FOR INSERT TO authenticated
  WITH CHECK (
    realtime.topic() LIKE 'whiteboard:%'
    AND extension IN ('broadcast', 'presence')
    AND substr(realtime.topic(), 12) ~ '^[0-9a-f-]{36}$'
    AND public.can_access_whiteboard(substr(realtime.topic(), 12)::uuid)
  );
