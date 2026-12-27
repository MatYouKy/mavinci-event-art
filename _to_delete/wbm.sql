-- Tablice (u569): edytuje tylko administrator; pozostali pracownicy tylko oglądają tablice, do których zostali dodani
-- (albo tablice „Wszyscy pracownicy”). Tablicę zakłada administrator; uczestnicy spotkania trafiają do osób tablicy
-- przy jej zakładaniu (serwer). Ekrany TV — bez zmian (klucz serwisowy).

CREATE TABLE IF NOT EXISTS public.whiteboard_members (
  board_id uuid NOT NULL REFERENCES public.whiteboards(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  added_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, employee_id)
);
CREATE INDEX IF NOT EXISTS whiteboard_members_employee_idx ON public.whiteboard_members (employee_id);

-- Podgląd: administrator, tablica „Wszyscy pracownicy” (visibility = team) albo osoba dodana do tablicy.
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
  IF public.current_employee_is_admin() THEN RETURN true; END IF;
  SELECT * INTO board FROM public.whiteboards WHERE id = p_board;
  IF NOT FOUND THEN RETURN false; END IF;
  IF board.visibility = 'team' THEN RETURN true; END IF;
  RETURN EXISTS (SELECT 1 FROM public.whiteboard_members m WHERE m.board_id = p_board AND m.employee_id = me);
END;
$$;

-- Edycja: tylko administrator.
CREATE OR REPLACE FUNCTION public.can_edit_whiteboard(p_board uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.current_employee_is_admin() AND EXISTS (SELECT 1 FROM public.whiteboards w WHERE w.id = p_board);
$$;
REVOKE ALL ON FUNCTION public.can_edit_whiteboard(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_whiteboard(uuid) TO authenticated;

DROP POLICY IF EXISTS whiteboards_select ON public.whiteboards;
CREATE POLICY whiteboards_select ON public.whiteboards FOR SELECT TO authenticated
  USING (archived_at IS NULL AND public.can_access_whiteboard(id) OR public.current_employee_is_admin());
DROP POLICY IF EXISTS whiteboards_insert ON public.whiteboards;
CREATE POLICY whiteboards_insert ON public.whiteboards FOR INSERT TO authenticated
  WITH CHECK (public.current_employee_is_admin() AND created_by = public.current_employee_id());
DROP POLICY IF EXISTS whiteboards_update ON public.whiteboards;
CREATE POLICY whiteboards_update ON public.whiteboards FOR UPDATE TO authenticated
  USING (public.can_edit_whiteboard(id)) WITH CHECK (public.can_edit_whiteboard(id));
DROP POLICY IF EXISTS whiteboards_delete ON public.whiteboards;
CREATE POLICY whiteboards_delete ON public.whiteboards FOR DELETE TO authenticated
  USING (public.current_employee_is_admin());

DROP POLICY IF EXISTS whiteboard_files_insert ON public.whiteboard_files;
CREATE POLICY whiteboard_files_insert ON public.whiteboard_files FOR INSERT TO authenticated WITH CHECK (public.can_edit_whiteboard(board_id));

ALTER TABLE public.whiteboard_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whiteboard_members_select ON public.whiteboard_members;
CREATE POLICY whiteboard_members_select ON public.whiteboard_members FOR SELECT TO authenticated USING (public.can_access_whiteboard(board_id));
DROP POLICY IF EXISTS whiteboard_members_insert ON public.whiteboard_members;
CREATE POLICY whiteboard_members_insert ON public.whiteboard_members FOR INSERT TO authenticated WITH CHECK (public.current_employee_is_admin());
DROP POLICY IF EXISTS whiteboard_members_delete ON public.whiteboard_members;
CREATE POLICY whiteboard_members_delete ON public.whiteboard_members FOR DELETE TO authenticated USING (public.current_employee_is_admin());
GRANT SELECT, INSERT, DELETE ON public.whiteboard_members TO authenticated;

-- Kanał na żywo: oglądający odbierają wszystko i są widoczni na liście osób (obecność); zmiany i kursory wysyła tylko
-- edytujący — oglądający nie podrzuci elementów, które ktoś z edytujących zapisałby do tablicy.
DROP POLICY IF EXISTS whiteboard_live_send ON realtime.messages;
CREATE POLICY whiteboard_live_send ON realtime.messages FOR INSERT TO authenticated
  WITH CHECK (
    realtime.topic() LIKE 'whiteboard:%'
    AND substr(realtime.topic(), 12) ~ '^[0-9a-f-]{36}$'
    AND (
      (extension = 'presence' AND public.can_access_whiteboard(substr(realtime.topic(), 12)::uuid))
      OR (extension = 'broadcast' AND public.can_edit_whiteboard(substr(realtime.topic(), 12)::uuid))
    )
  );
