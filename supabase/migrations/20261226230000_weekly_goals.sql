-- Weekly i cele firmy (u563): cotygodniowe spotkanie — kierunek firmy (wizja, misja, wartości), główne cele z krokami
-- (krok = zadanie CRM, postęp celu z zadań), notatki i decyzje tygodnia; przegląd tygodnia z CRM liczy API.
-- Odczyt: każdy aktywny pracownik. Cele i kroki: zarządzający zadaniami/administrator albo właściciel/autor celu.
-- Kierunek firmy: administrator. Notatki tygodnia: każdy aktywny pracownik.

CREATE OR REPLACE FUNCTION public.is_active_employee()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = public.current_employee_id() AND COALESCE(e.is_active, true));
$$;

CREATE OR REPLACE FUNCTION public.current_employee_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.id = public.current_employee_id() AND (e.role = 'admin' OR 'admin' = ANY(COALESCE(e.permissions, '{}'::text[])))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_goals()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.id = public.current_employee_id() AND COALESCE(e.is_active, true)
      AND (e.role = 'admin' OR COALESCE(e.permissions, '{}'::text[]) && ARRAY['admin', 'tasks_manage'])
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_employee(), public.current_employee_is_admin(), public.can_manage_goals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_active_employee(), public.current_employee_is_admin(), public.can_manage_goals() TO authenticated;

CREATE TABLE IF NOT EXISTS public.company_direction (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  vision text NOT NULL DEFAULT '' CHECK (char_length(vision) <= 2000),
  mission text NOT NULL DEFAULT '' CHECK (char_length(mission) <= 2000),
  company_values text NOT NULL DEFAULT '' CHECK (char_length(company_values) <= 2000),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.company_direction (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  -- Jak cel wspiera wizję i misję (jedno, dwa zdania na kartę celu).
  serves text NOT NULL DEFAULT '' CHECK (char_length(serves) <= 1000),
  owner_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  target_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
  color text NOT NULL DEFAULT '#d3bb73' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.goal_steps (
  goal_id uuid NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
  task_id uuid NOT NULL UNIQUE REFERENCES public.tasks(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (goal_id, task_id)
);

CREATE TABLE IF NOT EXISTS public.weekly_notes (
  week_start date PRIMARY KEY CHECK (extract(isodow FROM week_start) = 1),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 20000),
  decisions text NOT NULL DEFAULT '' CHECK (char_length(decisions) <= 20000),
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.can_edit_goal(p_goal uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.can_manage_goals() OR EXISTS (
    SELECT 1 FROM public.goals g
    WHERE g.id = p_goal AND public.is_active_employee()
      AND public.current_employee_id() IN (g.owner_id, g.created_by)
  );
$$;
REVOKE ALL ON FUNCTION public.can_edit_goal(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_goal(uuid) TO authenticated;

ALTER TABLE public.company_direction ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_direction_select ON public.company_direction;
CREATE POLICY company_direction_select ON public.company_direction FOR SELECT TO authenticated USING (public.is_active_employee());
DROP POLICY IF EXISTS company_direction_update ON public.company_direction;
CREATE POLICY company_direction_update ON public.company_direction FOR UPDATE TO authenticated
  USING (public.current_employee_is_admin()) WITH CHECK (public.current_employee_is_admin());

DROP POLICY IF EXISTS goals_select ON public.goals;
CREATE POLICY goals_select ON public.goals FOR SELECT TO authenticated USING (public.is_active_employee());
DROP POLICY IF EXISTS goals_insert ON public.goals;
CREATE POLICY goals_insert ON public.goals FOR INSERT TO authenticated
  WITH CHECK (public.is_active_employee() AND created_by = public.current_employee_id());
DROP POLICY IF EXISTS goals_update ON public.goals;
CREATE POLICY goals_update ON public.goals FOR UPDATE TO authenticated USING (public.can_edit_goal(id)) WITH CHECK (public.can_edit_goal(id));

DROP POLICY IF EXISTS goal_steps_select ON public.goal_steps;
CREATE POLICY goal_steps_select ON public.goal_steps FOR SELECT TO authenticated USING (public.is_active_employee());
DROP POLICY IF EXISTS goal_steps_insert ON public.goal_steps;
CREATE POLICY goal_steps_insert ON public.goal_steps FOR INSERT TO authenticated WITH CHECK (public.can_edit_goal(goal_id));
DROP POLICY IF EXISTS goal_steps_update ON public.goal_steps;
CREATE POLICY goal_steps_update ON public.goal_steps FOR UPDATE TO authenticated USING (public.can_edit_goal(goal_id)) WITH CHECK (public.can_edit_goal(goal_id));
DROP POLICY IF EXISTS goal_steps_delete ON public.goal_steps;
CREATE POLICY goal_steps_delete ON public.goal_steps FOR DELETE TO authenticated USING (public.can_edit_goal(goal_id));

DROP POLICY IF EXISTS weekly_notes_select ON public.weekly_notes;
CREATE POLICY weekly_notes_select ON public.weekly_notes FOR SELECT TO authenticated USING (public.is_active_employee());
DROP POLICY IF EXISTS weekly_notes_insert ON public.weekly_notes;
CREATE POLICY weekly_notes_insert ON public.weekly_notes FOR INSERT TO authenticated WITH CHECK (public.is_active_employee());
DROP POLICY IF EXISTS weekly_notes_update ON public.weekly_notes;
CREATE POLICY weekly_notes_update ON public.weekly_notes FOR UPDATE TO authenticated USING (public.is_active_employee()) WITH CHECK (public.is_active_employee());

GRANT SELECT, UPDATE ON public.company_direction TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.goals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goal_steps TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.weekly_notes TO authenticated;

-- Cele z krokami i postępem dla każdego aktywnego pracownika (kroki to zadania firmowe — tytuł, stan, termin i osoby widać
-- w celu niezależnie od zakresu zadań pracownika; samo zadanie otwiera się według uprawnień).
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
        'targetDate', g.target_date, 'status', g.status, 'color', g.color, 'position', g.position,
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
