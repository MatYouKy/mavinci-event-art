import 'server-only';
import { compareTaskOrder, taskOrderOf } from '@/lib/CRM/tasks/taskOrder';
import type { NativeContext } from '@/lib/native/auth';
import { taskDueIso } from '@/lib/CRM/tasks/taskDue';
import {
  addDays, todayWarsaw, weekLabel, weekStart, type WeeklyDirection, type WeeklyGoal, type WeeklyItem, type WeeklyPayload, type WeeklyScreenTask,
} from './weeklyShared';

/*
 * Weekly i cele firmy (u563) — API `/bridge/native/v1/weekly` (CRM; aplikacje mogą użyć tego samego).
 * Przegląd tygodnia liczy się z danych, które pracownik widzi w CRM (RLS): eventy i spotkania tygodnia, zadania z terminem
 * w tygodniu i po terminie, nowe zapytania. Cele z krokami — `weekly_goals()` (migracja 20261226230000), krok = zadanie CRM.
 */

type Row = Record<string, any>;

export class WeeklyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const uuidOrNull = (value: unknown) => (value && UUID.test(String(value)) ? String(value) : null);

function dbFail(error: { message?: string; code?: string } | null, fallback: string): void {
  if (!error) return;
  if (error.code === '42501' || /row-level security|permission denied/i.test(error.message || '')) {
    throw new WeeklyError('Nie masz uprawnień do tej zmiany.', 403);
  }
  if (error.code === '23514' || error.code === '22023') throw new WeeklyError(fallback, 400);
  console.error('[weekly]', error);
  throw new WeeklyError(fallback, 500);
}

const person = (row: Row | null | undefined) => (row ? `${row.name ?? ''} ${row.surname ?? ''}`.trim() : '');

/** `forScreen` — ekran TV (u564, klient serwisowy): bez prywatnych spotkań i bez listy pracowników. */
/** Eventy pokazywane na ekranie TV — potwierdzone i dalej (zapytania i oferty w toku to zakres sprzedaży). */
const SCREEN_EVENT_STATUSES = ['offer_accepted', 'in_preparation', 'invoiced', 'settled'];

async function screenTodo(ctx: NativeContext): Promise<WeeklyScreenTask[]> {
  const { data } = await ctx.supabase.from('tasks').select('id, title, priority, due_date, board_order, order_index')
    .eq('board_column', 'todo').eq('is_private', false).eq('is_inquiry', false).is('event_id', null)
    .is('deleted_at', null).is('archived_at', null).limit(200);
  const rows = ((data || []) as Row[]).sort((a, b) => compareTaskOrder(taskOrderOf(a), taskOrderOf(b))).slice(0, 40);
  if (!rows.length) return [];
  const { data: links } = await ctx.supabase.from('task_assignees').select('task_id, employee_id').in('task_id', rows.map((row) => row.id));
  const people = Array.from(new Set(((links || []) as Row[]).map((row) => String(row.employee_id))));
  const names = new Map<string, string>();
  if (people.length) {
    const { data: employees } = await ctx.supabase.from('employees').select('id, name, surname').in('id', people);
    for (const person of (employees || []) as Row[]) names.set(String(person.id), `${person.name ?? ''} ${String(person.surname ?? '').slice(0, 1)}${person.surname ? '.' : ''}`.trim());
  }
  // Listy do odhaczenia (punkty i podpunkty w kolejności z zadania); baza bez tabeli list — bez punktów.
  const { data: checkRows } = await ctx.supabase.from('task_checklist_items').select('id, task_id, parent_id, content, is_done, position')
    .in('task_id', rows.map((row) => row.id));
  const checklist = new Map<string, Array<{ content: string; done: boolean; depth: number }>>();
  const byTask = new Map<string, Row[]>();
  for (const item of (checkRows || []) as Row[]) byTask.set(String(item.task_id), [...(byTask.get(String(item.task_id)) || []), item]);
  for (const [taskId, list] of Array.from(byTask.entries())) {
    const order = (a: Row, b: Row) => Number(a.position || 0) - Number(b.position || 0) || String(a.id).localeCompare(String(b.id));
    const out: Array<{ content: string; done: boolean; depth: number }> = [];
    for (const root of list.filter((item) => !item.parent_id).sort(order)) {
      out.push({ content: String(root.content || ''), done: root.is_done === true, depth: 0 });
      for (const child of list.filter((item) => String(item.parent_id) === String(root.id)).sort(order)) {
        out.push({ content: String(child.content || ''), done: child.is_done === true, depth: 1 });
      }
    }
    checklist.set(taskId, out.filter((item) => item.content.trim()));
  }
  return rows.map((row) => ({
    checklist: checklist.get(String(row.id)) || [],
    id: String(row.id), title: String(row.title || 'Zadanie'), priority: String(row.priority || 'medium'), dueDate: row.due_date ?? null,
    assignees: ((links || []) as Row[]).filter((link) => String(link.task_id) === String(row.id)).map((link) => names.get(String(link.employee_id)) || '').filter(Boolean),
  }));
}

/**
 * Dostęp do weekly (u567): zarządzający (administrator / zarządzanie zadaniami) i dodani uczestnicy. Baza bez migracji
 * 20261227160000 — jak dotąd każdy aktywny pracownik.
 */
export async function weeklyCanView(ctx: NativeContext): Promise<boolean> {
  const { data, error } = await ctx.supabase.rpc('can_view_weekly');
  if (error) return error.code === 'PGRST202' || error.code === '42883' || /can_view_weekly/.test(error.message || '');
  return data === true;
}

export async function weeklyOverview(ctx: NativeContext, params: URLSearchParams, options: { forScreen?: boolean } = {}): Promise<WeeklyPayload> {
  if (!options.forScreen && !(await weeklyCanView(ctx))) {
    throw new WeeklyError('Weekly widzą osoby dodane przez administratora — poproś o dodanie do uczestników weekly.', 403);
  }
  const requested = String(params.get('week') || '');
  const start = weekStart(DAY_RE.test(requested) ? requested : todayWarsaw());
  const next = addDays(start, 7);
  const from = taskDueIso(start, '00:00') as string;
  const to = taskDueIso(next, '00:00') as string;
  const lastWeekFrom = taskDueIso(addDays(start, -7), '00:00') as string;
  const nowIso = new Date().toISOString();

  // Ekran TV: eventy od dziś na 14 dni, tylko potwierdzone (bez zapytań i ofert w toku).
  const screenFrom = todayWarsaw();
  const screenTo = addDays(screenFrom, 14);
  const screenEvents = options.forScreen
    ? await ctx.supabase.from('events').select('id, name, event_date, location, status')
      .gte('event_date', taskDueIso(screenFrom, '00:00') as string).lt('event_date', taskDueIso(screenTo, '00:00') as string)
      .in('status', SCREEN_EVENT_STATUSES).order('event_date').limit(80)
    : null;
  // Ekran TV: zadania firmowe „Do zrobienia” w kolejności tablicy (ręczna kolejność administratora, priorytet, termin).
  const screenTasks = options.forScreen ? await screenTodo(ctx) : null;

  const [direction, goals, notes, events, meetings, tasksDue, overdue, inquiries, completed, employees, manage, admin] = await Promise.all([
    ctx.supabase.from('company_direction').select('vision, mission, company_values, updated_at').eq('id', 1).maybeSingle(),
    ctx.supabase.rpc('weekly_goals'),
    ctx.supabase.from('weekly_notes').select('notes, decisions, updated_at, updated_by').eq('week_start', start).maybeSingle(),
    ctx.supabase.from('events').select('id, name, event_date, location, status').gte('event_date', from).lt('event_date', to)
      .order('event_date').limit(60),
    (options.forScreen
      ? ctx.supabase.from('meetings').select('id, title, datetime_start, location_text').is('deleted_at', null).eq('is_private', false)
      : ctx.supabase.from('meetings').select('id, title, datetime_start, location_text').is('deleted_at', null))
      .gte('datetime_start', from).lt('datetime_start', to).order('datetime_start').limit(60),
    ctx.supabase.from('tasks').select('id, title, due_date, board_column, event_id').is('deleted_at', null).eq('is_inquiry', false).eq('is_private', false)
      .is('archived_at', null).neq('board_column', 'completed').gte('due_date', from).lt('due_date', to).order('due_date').limit(80),
    ctx.supabase.from('tasks').select('id, title, due_date, board_column, event_id').is('deleted_at', null).eq('is_inquiry', false).eq('is_private', false)
      .is('archived_at', null).neq('board_column', 'completed').lt('due_date', from < nowIso ? from : nowIso).order('due_date').limit(80),
    ctx.supabase.from('tasks').select('id, title, created_at, inquiry_stage, estimated_value').is('deleted_at', null).eq('is_inquiry', true)
      .gte('created_at', from).lt('created_at', to).order('created_at', { ascending: false }).limit(60),
    ctx.supabase.from('tasks').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('is_inquiry', false)
      .eq('board_column', 'completed').gte('updated_at', lastWeekFrom).lt('updated_at', from),
    ctx.supabase.from('employees').select('id, name, surname').eq('is_active', true).order('name'),
    ctx.supabase.rpc('can_manage_goals'),
    ctx.supabase.rpc('current_employee_is_admin'),
  ]);
  dbFail(goals.error, 'Nie udało się pobrać celów — czy migracja weekly jest zastosowana?');

  let updatedBy: string | null = null;
  if (notes.data?.updated_by) {
    const { data } = await ctx.supabase.from('employees').select('name, surname').eq('id', notes.data.updated_by).maybeSingle();
    updatedBy = person(data as Row) || null;
  }

  const items = (rows: Row[] | null, map: (row: Row) => WeeklyItem) => (rows || []).map(map);
  const taskItem = (row: Row): WeeklyItem => ({
    id: String(row.id), title: String(row.title || 'Zadanie'), when: row.due_date ?? null,
    extra: row.board_column === 'in_progress' ? 'w trakcie' : row.board_column === 'review' ? 'do sprawdzenia' : null,
    href: row.event_id ? `/crm/events/${row.event_id}?tab=tasks` : `/crm/tasks/${row.id}`,
  });
  const dir = direction.data as Row | null;
  const directionOut: WeeklyDirection = {
    vision: String(dir?.vision || ''), mission: String(dir?.mission || ''), values: String(dir?.company_values || ''), updatedAt: dir?.updated_at ?? null,
  };

  return {
    week: { start, end: addDays(start, 6), label: weekLabel(start) },
    direction: directionOut,
    goals: (Array.isArray(goals.data) ? goals.data : []) as WeeklyGoal[],
    notes: { notes: String(notes.data?.notes || ''), decisions: String(notes.data?.decisions || ''), updatedAt: notes.data?.updated_at ?? null, updatedBy },
    overview: options.forScreen ? { events: [], meetings: [], tasksDue: [], overdue: [], inquiries: [], completedLastWeek: completed.count || 0 } : {
      events: items(events.data as Row[] | null, (row) => ({
        id: String(row.id), title: String(row.name || 'Event'), when: row.event_date ?? null, extra: row.location ? String(row.location) : null, href: `/crm/events/${row.id}`,
      })),
      meetings: items(meetings.data as Row[] | null, (row) => ({
        id: String(row.id), title: String(row.title || 'Spotkanie'), when: row.datetime_start ?? null, extra: row.location_text ? String(row.location_text) : null,
        href: `/crm/calendar/meeting/${row.id}`,
      })),
      tasksDue: items(tasksDue.data as Row[] | null, taskItem),
      overdue: items(overdue.data as Row[] | null, taskItem),
      inquiries: items(inquiries.data as Row[] | null, (row) => ({
        id: String(row.id), title: String(row.title || 'Zapytanie'), when: row.created_at ?? null,
        extra: row.estimated_value ? `${Number(row.estimated_value).toLocaleString('pl-PL')} zł` : null, href: `/crm/inquiries/${row.id}`,
      })),
      completedLastWeek: completed.count || 0,
    },
    canManageGoals: manage.data === true,
    canEditDirection: admin.data === true,
    employees: options.forScreen ? [] : ((employees.data || []) as Row[]).map((row) => ({ id: String(row.id), name: person(row) })),
    members: options.forScreen ? [] : await weeklyMemberList(ctx),
    ...(screenEvents ? {
      screen: {
        from: screenFrom, to: screenTo,
        tasks: screenTasks ?? [],
        events: items(screenEvents.data as Row[] | null, (row) => ({
          id: String(row.id), title: String(row.name || 'Event'), when: row.event_date ?? null, extra: row.location ? String(row.location) : null, href: `/crm/events/${row.id}`,
        })),
      },
    } : {}),
  };
}

export async function weeklyDirectionSave(ctx: NativeContext, body: Row) {
  const { data, error } = await ctx.supabase.from('company_direction').update({
    vision: text(body.vision, 2000), mission: text(body.mission, 2000), company_values: text(body.values, 2000),
    updated_by: ctx.employee.id, updated_at: new Date().toISOString(),
  }).eq('id', 1).select('id');
  dbFail(error, 'Nie udało się zapisać kierunku firmy.');
  if (!data?.length) throw new WeeklyError('Wizję i misję zmienia administrator.', 403);
  return { ok: true };
}

export async function weeklyGoalSave(ctx: NativeContext, body: Row) {
  const title = text(body.title, 200);
  if (!title) throw new WeeklyError('Podaj nazwę celu.');
  const status = ['active', 'paused', 'done'].includes(String(body.status)) ? String(body.status) : 'active';
  const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color) : '#d3bb73';
  const targetDate = DAY_RE.test(String(body.targetDate || '')) ? String(body.targetDate) : null;
  const fields = {
    title, description: text(body.description, 4000), serves: text(body.serves, 1000), owner_id: uuidOrNull(body.ownerId),
    target_date: targetDate, status, color, updated_at: new Date().toISOString(),
    ...(typeof body.showOnScreen === 'boolean' ? { show_on_screen: body.showOnScreen } : {}),
  };
  const id = uuidOrNull(body.id);
  if (id) {
    const { data, error } = await ctx.supabase.from('goals').update(fields).eq('id', id).select('id');
    dbFail(error, 'Nie udało się zapisać celu.');
    if (!data?.length) throw new WeeklyError('Cel zmienia jego właściciel, autor albo osoba zarządzająca zadaniami.', 403);
    return { id };
  }
  const { data: last } = await ctx.supabase.from('goals').select('position').is('archived_at', null).order('position', { ascending: false }).limit(1);
  const { data, error } = await ctx.supabase.from('goals')
    .insert({ ...fields, position: (Number(last?.[0]?.position) || 0) + 1, created_by: ctx.employee.id }).select('id').single();
  dbFail(error, 'Nie udało się utworzyć celu.');
  return { id: String(data!.id) };
}

export async function weeklyGoalArchive(ctx: NativeContext, body: Row) {
  const id = uuidOrNull(body.id);
  if (!id) throw new WeeklyError('Nieprawidłowy cel.');
  const { data, error } = await ctx.supabase.from('goals').update({ archived_at: new Date().toISOString() }).eq('id', id).select('id');
  dbFail(error, 'Nie udało się usunąć celu.');
  if (!data?.length) throw new WeeklyError('Cel usuwa jego właściciel, autor albo osoba zarządzająca zadaniami.', 403);
  return { ok: true };
}

/** Kolejność celów (przeciąganie na liście). */
export async function weeklyGoalOrder(ctx: NativeContext, body: Row) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter((id: string) => UUID.test(id)).slice(0, 200);
  for (const [position, id] of ids.entries()) {
    const { error } = await ctx.supabase.from('goals').update({ position }).eq('id', id);
    dbFail(error, 'Nie udało się zmienić kolejności celów.');
  }
  return { ok: true };
}

/** Krok celu = istniejące zadanie CRM (utworzone przez API zadań w CRM — z przypisaniami i powiadomieniami). */
export async function weeklyStepLink(ctx: NativeContext, body: Row) {
  const goalId = uuidOrNull(body.goalId);
  const taskId = uuidOrNull(body.taskId);
  if (!goalId || !taskId) throw new WeeklyError('Nieprawidłowy krok.');
  const { data: last } = await ctx.supabase.from('goal_steps').select('position').eq('goal_id', goalId).order('position', { ascending: false }).limit(1);
  const { error } = await ctx.supabase.from('goal_steps')
    .upsert({ goal_id: goalId, task_id: taskId, position: (Number(last?.[0]?.position) || 0) + 1, created_by: ctx.employee.id }, { onConflict: 'goal_id,task_id', ignoreDuplicates: true });
  if (error?.code === '23505') throw new WeeklyError('To zadanie jest już krokiem innego celu.', 409);
  dbFail(error, 'Nie udało się dodać kroku do celu.');
  return { ok: true };
}

export async function weeklyStepUnlink(ctx: NativeContext, body: Row) {
  const goalId = uuidOrNull(body.goalId);
  const taskId = uuidOrNull(body.taskId);
  if (!goalId || !taskId) throw new WeeklyError('Nieprawidłowy krok.');
  const { data, error } = await ctx.supabase.from('goal_steps').delete().eq('goal_id', goalId).eq('task_id', taskId).select('task_id');
  dbFail(error, 'Nie udało się odpiąć kroku.');
  if (!data?.length) throw new WeeklyError('Nie masz uprawnień do zmiany kroków tego celu.', 403);
  return { ok: true };
}

export async function weeklyNotesSave(ctx: NativeContext, body: Row) {
  const start = String(body.week || '');
  if (!DAY_RE.test(start) || weekStart(start) !== start) throw new WeeklyError('Nieprawidłowy tydzień.');
  const { error } = await ctx.supabase.from('weekly_notes').upsert({
    week_start: start, notes: text(body.notes, 20000), decisions: text(body.decisions, 20000), updated_by: ctx.employee.id, updated_at: new Date().toISOString(),
  }, { onConflict: 'week_start' });
  dbFail(error, 'Nie udało się zapisać notatek tygodnia.');
  return { ok: true };
}

// ─── Uczestnicy weekly (u567) ─────────────────────────────────────────────────────────────────────────────────────────

async function weeklyMemberList(ctx: NativeContext): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await ctx.supabase.from('weekly_members').select('employee_id, created_at').order('created_at');
  if (error || !data?.length) return [];
  const ids = (data as Row[]).map((row) => String(row.employee_id));
  const { data: people } = await ctx.supabase.from('employees').select('id, name, surname').in('id', ids);
  const names = new Map(((people || []) as Row[]).map((row) => [String(row.id), person(row)]));
  return ids.map((id) => ({ id, name: names.get(id) || 'Pracownik' }));
}

/** Dodanie / usunięcie uczestnika weekly — zarządzający (baza pilnuje uprawnień). */
export async function weeklyMemberSave(ctx: NativeContext, body: Row) {
  const employeeId = uuidOrNull(body.employeeId);
  if (!employeeId) throw new WeeklyError('Wybierz pracownika.');
  if (body.remove === true) {
    const { error } = await ctx.supabase.from('weekly_members').delete().eq('employee_id', employeeId);
    dbFail(error, 'Nie udało się usunąć uczestnika.');
  } else {
    const { error } = await ctx.supabase.from('weekly_members').insert({ employee_id: employeeId, added_by: ctx.employee.id });
    if (error?.code !== '23505') dbFail(error, 'Nie udało się dodać uczestnika — czy migracja uczestników weekly jest wgrana?');
  }
  return { ok: true, members: await weeklyMemberList(ctx) };
}
