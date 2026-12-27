-- Weekly (u566): które cele pokazuje ekran TV — przełącznik „Pokazuj na ekranie TV” w celu (domyślnie tak).
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS show_on_screen boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.weekly_goals()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Ekran TV (u564) czyta cele przez serwer kluczem serwisowym.
  IF NOT (public.is_active_employee() OR COALESCE(auth.jwt()->>'role', '') = 'service_role') THEN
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
