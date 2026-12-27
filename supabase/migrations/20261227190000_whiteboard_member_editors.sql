-- Tablice (u571): administrator może pozwolić wybranym osobom tablicy edytować (wspólna praca nad tablicą).
-- Osobami tablicy i jej widocznością zarządza nadal administrator; usuwa ją też tylko administrator.
ALTER TABLE public.whiteboard_members ADD COLUMN IF NOT EXISTS can_edit boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.can_edit_whiteboard(p_board uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.whiteboards w WHERE w.id = p_board)
    AND (
      public.current_employee_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.whiteboard_members m JOIN public.employees e ON e.id = m.employee_id
        WHERE m.board_id = p_board AND m.employee_id = public.current_employee_id() AND m.can_edit AND COALESCE(e.is_active, true)
      )
    );
$$;

DROP POLICY IF EXISTS whiteboard_members_update ON public.whiteboard_members;
CREATE POLICY whiteboard_members_update ON public.whiteboard_members FOR UPDATE TO authenticated
  USING (public.current_employee_is_admin()) WITH CHECK (public.current_employee_is_admin());
GRANT UPDATE ON public.whiteboard_members TO authenticated;
