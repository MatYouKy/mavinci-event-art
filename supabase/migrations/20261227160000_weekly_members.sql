-- Weekly (u567): uczestnicy weekly. Weekly widzą tylko zarządzający (administrator / zarządzanie zadaniami) i dodani
-- uczestnicy; uczestnicy tylko oglądają — cele, kroki, notatki i decyzje zmieniają zarządzający, kierunek firmy administrator.
-- Ekran TV czyta nadal kluczem serwisowym.

CREATE TABLE IF NOT EXISTS public.weekly_members (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  added_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.can_view_weekly()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.can_manage_goals() OR EXISTS (
    SELECT 1 FROM public.weekly_members m JOIN public.employees e ON e.id = m.employee_id
    WHERE m.employee_id = public.current_employee_id() AND COALESCE(e.is_active, true)
  );
$$;
REVOKE ALL ON FUNCTION public.can_view_weekly() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_view_weekly() TO authenticated;

-- Cel zmienia tylko zarządzający (wcześniej także właściciel / autor celu).
CREATE OR REPLACE FUNCTION public.can_edit_goal(p_goal uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.can_manage_goals();
$$;

ALTER TABLE public.weekly_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS weekly_members_select ON public.weekly_members;
CREATE POLICY weekly_members_select ON public.weekly_members FOR SELECT TO authenticated USING (public.can_view_weekly());
DROP POLICY IF EXISTS weekly_members_insert ON public.weekly_members;
CREATE POLICY weekly_members_insert ON public.weekly_members FOR INSERT TO authenticated WITH CHECK (public.can_manage_goals());
DROP POLICY IF EXISTS weekly_members_delete ON public.weekly_members;
CREATE POLICY weekly_members_delete ON public.weekly_members FOR DELETE TO authenticated USING (public.can_manage_goals());
GRANT SELECT, INSERT, DELETE ON public.weekly_members TO authenticated;

DROP POLICY IF EXISTS company_direction_select ON public.company_direction;
CREATE POLICY company_direction_select ON public.company_direction FOR SELECT TO authenticated USING (public.can_view_weekly());

DROP POLICY IF EXISTS goals_select ON public.goals;
CREATE POLICY goals_select ON public.goals FOR SELECT TO authenticated USING (public.can_view_weekly());
DROP POLICY IF EXISTS goals_insert ON public.goals;
CREATE POLICY goals_insert ON public.goals FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_goals() AND created_by = public.current_employee_id());

DROP POLICY IF EXISTS goal_steps_select ON public.goal_steps;
CREATE POLICY goal_steps_select ON public.goal_steps FOR SELECT TO authenticated USING (public.can_view_weekly());

DROP POLICY IF EXISTS weekly_notes_select ON public.weekly_notes;
CREATE POLICY weekly_notes_select ON public.weekly_notes FOR SELECT TO authenticated USING (public.can_view_weekly());
DROP POLICY IF EXISTS weekly_notes_insert ON public.weekly_notes;
CREATE POLICY weekly_notes_insert ON public.weekly_notes FOR INSERT TO authenticated WITH CHECK (public.can_manage_goals());
DROP POLICY IF EXISTS weekly_notes_update ON public.weekly_notes;
CREATE POLICY weekly_notes_update ON public.weekly_notes FOR UPDATE TO authenticated USING (public.can_manage_goals()) WITH CHECK (public.can_manage_goals());

CREATE OR REPLACE FUNCTION public.weekly_goals()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Ekran TV (u564) czyta cele przez serwer kluczem serwisowym.
  IF NOT (public.can_view_weekly() OR COALESCE(auth.jwt()->>'role', '') = 'service_role') THEN
    RAISE EXCEPTION 'Brak dostępu.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(goal ORDER BY (goal->>'statusOrder')::int, (goal->>'position')::int, goal->>'createdAt')
    FROM (
      SELECT jsonb_build_object(
        'id', g.id, 'title', g.title, 'description', g.description, 'serves', g.serves,
        'ownerId', g.owner_id, 'ownerName', NULLIF(btrim(concat_ws(' ', o.name, o.surname)), ''),
        'targetDate', g.target_date, 'status', g.status, 'color', g.color, 'position', g.position, 'showOnScreen', g.show_on_screen,
        'statusOrder', CASE g.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
        'createdAt', g.created_at, 'canEdit', public.can_edit_goal(g.id),
        'steps', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'taskId', t.id, 'title', t.title, 'status', t.status, 'column', t.board_column, 'dueDate', t.due_date,
            'done', (t.board_column = 'completed' OR t.status::text = 'completed'),
            'eventId', t.event_id,
            'assignees', COALESCE((
              SELECT jsonb_agg(NULLIF(btrim(concat_ws(' ', e.name, e.surname)), '') ORDER BY e.name)
              FROM public.task_assignees a JOIN public.employees e ON e.id = a.employee_id WHERE a.task_id = t.id
            ), '[]'::jsonb)
          ) ORDER BY s.position, s.created_at)
          FROM public.goal_steps s JOIN public.tasks t ON t.id = s.task_id
          WHERE s.goal_id = g.id AND t.deleted_at IS NULL AND COALESCE(t.status::text, '') <> 'cancelled'
        ), '[]'::jsonb)
      ) AS goal
      FROM public.goals g
      LEFT JOIN public.employees o ON o.id = g.owner_id
      WHERE g.archived_at IS NULL
    ) rows
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.weekly_goals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.weekly_goals() TO authenticated;
