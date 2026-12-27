import 'server-only';
import type { NativeContext } from '@/lib/native/auth';
import { createDeviceSession } from '@/lib/native/deviceSession.server';
import {
  WHITEBOARD_LIMITS, whiteboardOrder, whiteboardSanitizeElement, type WhiteboardDetail, type WhiteboardElement, type WhiteboardSummary, type WhiteboardVisibility,
} from './whiteboardShared';

/*
 * Tablice (u562) — jedno API dla CRM, Maca i aplikacji mobilnej (`/bridge/native/v1/whiteboards`). Dostęp i zapis przez RLS
 * (`can_access_whiteboard`, `whiteboard_save` — migracja 20261226220000). Zmiany na żywo idą kanałem Realtime
 * `whiteboard:<id>` prosto między urządzeniami; serwer tylko zapisuje scenę (scalanie po wersji elementu) i obrazy.
 * `session` — osobna sesja tego samego konta dla strony tablicy w WebView (tablet) i oknie Maca (`/tablica/<id>`).
 */

type Row = Record<string, any>;

export class WhiteboardError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_ID = /^[A-Za-z0-9_-]{1,100}$/;
const MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];
const BOARD_FIELDS = 'id, title, visibility, meeting_id, event_id, created_by, updated_by, updated_at, revision, element_count';

const uuid = (value: unknown, label: string) => {
  const text = String(value ?? '');
  if (!UUID.test(text)) throw new WhiteboardError(`Nieprawidłowy identyfikator: ${label}.`);
  return text;
};
const optionalUuid = (value: unknown) => (value && UUID.test(String(value)) ? String(value) : null);

function dbFail(error: { message?: string; code?: string } | null, fallback: string): void {
  if (!error) return;
  if (error.code === 'P0002') throw new WhiteboardError(error.message || 'Nie znaleziono tablicy.', 404);
  if (error.code === '42501' || /row-level security|permission denied/i.test(error.message || '')) {
    throw new WhiteboardError('Nie masz dostępu do tej tablicy.', 403);
  }
  if (error.code === '22023' || error.code === '23514') throw new WhiteboardError(error.message || fallback, 400);
  console.error('[whiteboards]', error);
  throw new WhiteboardError(fallback, 500);
}

async function names(ctx: NativeContext, ids: (string | null)[]) {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data } = await ctx.supabase.from('employees').select('id, name, surname').in('id', unique);
  for (const row of (data || []) as Row[]) map.set(String(row.id), `${row.name ?? ''} ${row.surname ?? ''}`.trim());
  return map;
}

async function summaries(ctx: NativeContext, rows: Row[]): Promise<WhiteboardSummary[]> {
  const meetingIds = Array.from(new Set(rows.map((row) => row.meeting_id).filter(Boolean)));
  const eventIds = Array.from(new Set(rows.map((row) => row.event_id).filter(Boolean)));
  const [meetings, events, people] = await Promise.all([
    meetingIds.length ? ctx.supabase.from('meetings').select('id, title, datetime_start').in('id', meetingIds) : Promise.resolve({ data: [] }),
    eventIds.length ? ctx.supabase.from('events').select('id, name, event_date').in('id', eventIds) : Promise.resolve({ data: [] }),
    names(ctx, rows.flatMap((row) => [row.updated_by, row.created_by])),
  ]);
  const meetingById = new Map(((meetings.data || []) as Row[]).map((row) => [String(row.id), row]));
  const eventById = new Map(((events.data || []) as Row[]).map((row) => [String(row.id), row]));
  return rows.map((row) => {
    const meeting = row.meeting_id ? meetingById.get(String(row.meeting_id)) : null;
    const event = row.event_id ? eventById.get(String(row.event_id)) : null;
    const elements = Number(row.element_count) || 0;
    return {
      id: String(row.id),
      title: String(row.title || 'Tablica'),
      visibility: row.visibility === 'private' ? 'private' : 'team',
      meeting: meeting ? { id: String(meeting.id), title: String(meeting.title || 'Spotkanie'), start: meeting.datetime_start ?? null } : null,
      event: event ? { id: String(event.id), name: String(event.name || 'Event'), date: event.event_date ?? null } : null,
      elements,
      updatedAt: String(row.updated_at),
      updatedBy: row.updated_by ? people.get(String(row.updated_by)) || null : null,
      createdBy: row.created_by ? people.get(String(row.created_by)) || null : null,
      mine: row.created_by === ctx.employee.id,
    };
  });
}

/** Lista tablic (najnowsze najpierw), opcjonalnie tylko przy spotkaniu albo evencie. */
export async function whiteboardList(ctx: NativeContext, params: URLSearchParams) {
  let query = ctx.supabase.from('whiteboards').select(BOARD_FIELDS).is('archived_at', null).order('updated_at', { ascending: false }).limit(200);
  const meetingId = optionalUuid(params.get('meetingId'));
  const eventId = optionalUuid(params.get('eventId'));
  if (meetingId) query = query.eq('meeting_id', meetingId);
  if (eventId) query = query.eq('event_id', eventId);
  const q = String(params.get('q') || '').trim().slice(0, 80).replace(/[%,()]/g, ' ');
  if (q) query = query.ilike('title', `%${q}%`);
  const { data, error } = await query;
  dbFail(error, 'Nie udało się pobrać tablic.');
  return { boards: await summaries(ctx, (data || []) as Row[]), canCreate: ctx.employee.isAdmin };
}

/** Spotkania (od 14 dni wstecz do 60 dni naprzód) i eventy (od 30 dni wstecz) do podpięcia nowej tablicy. */
export async function whiteboardLinks(ctx: NativeContext) {
  const now = Date.now();
  const [meetings, events] = await Promise.all([
    ctx.supabase.from('meetings').select('id, title, datetime_start').is('deleted_at', null)
      .gte('datetime_start', new Date(now - 14 * 864e5).toISOString()).lte('datetime_start', new Date(now + 60 * 864e5).toISOString())
      .order('datetime_start').limit(100),
    ctx.supabase.from('events').select('id, name, event_date')
      .gte('event_date', new Date(now - 30 * 864e5).toISOString()).order('event_date').limit(150),
  ]);
  return {
    meetings: ((meetings.data || []) as Row[]).map((row) => ({ id: String(row.id), title: String(row.title || 'Spotkanie'), start: row.datetime_start ?? null })),
    events: ((events.data || []) as Row[]).map((row) => ({ id: String(row.id), name: String(row.name || 'Event'), date: row.event_date ?? null })),
  };
}

/** Tablica ze sceną i listą obrazów (same identyfikatory — obraz pobiera się `file`). */
export async function whiteboardGet(ctx: NativeContext, params: URLSearchParams): Promise<{ board: WhiteboardDetail; me: { id: string; name: string } }> {
  const id = uuid(params.get('id'), 'tablica');
  const { data, error } = await ctx.supabase.from('whiteboards').select(`${BOARD_FIELDS}, elements, app_state, archived_at`).eq('id', id).maybeSingle();
  dbFail(error, 'Nie udało się otworzyć tablicy.');
  if (!data || data.archived_at) throw new WhiteboardError('Nie znaleziono tablicy albo nie masz do niej dostępu.', 404);
  const { data: files } = await ctx.supabase.from('whiteboard_files').select('file_id').eq('board_id', id);
  const [summary] = await summaries(ctx, [data as Row]);
  return {
    board: {
      ...summary,
      scene: { elements: Array.isArray(data.elements) ? whiteboardOrder((data.elements as WhiteboardElement[]).map(whiteboardSanitizeElement)) : [], appState: (data.app_state || {}) as Record<string, unknown> },
      files: ((files || []) as Row[]).map((row) => String(row.file_id)),
      revision: Number(data.revision) || 0,
      canEdit: await whiteboardCanEdit(ctx, id),
      canManage: ctx.employee.isAdmin,
      members: await whiteboardMemberList(ctx, id),
    },
    me: { id: ctx.employee.id, name: `${ctx.employee.name ?? ''} ${ctx.employee.surname ?? ''}`.trim() || 'Pracownik' },
  };
}

export async function whiteboardFile(ctx: NativeContext, params: URLSearchParams) {
  const id = uuid(params.get('id'), 'tablica');
  const fileId = String(params.get('fileId') || '');
  if (!FILE_ID.test(fileId)) throw new WhiteboardError('Nieprawidłowy obraz.');
  const { data, error } = await ctx.supabase.from('whiteboard_files').select('file_id, mime_type, data_url, created_at').eq('board_id', id).eq('file_id', fileId).maybeSingle();
  dbFail(error, 'Nie udało się pobrać obrazu.');
  if (!data) throw new WhiteboardError('Nie znaleziono obrazu tablicy.', 404);
  return { file: { id: data.file_id, mimeType: data.mime_type, dataURL: data.data_url, created: Date.parse(String(data.created_at)) || Date.now() } };
}

/** Nowa tablica; przy spotkaniu/evencie z `reuse` — istniejąca tablica tego spotkania/eventu, jeśli jest. */
export async function whiteboardCreate(ctx: NativeContext, body: Row) {
  const meetingId = optionalUuid(body.meetingId);
  const eventId = optionalUuid(body.eventId);
  if (body.reuse && (meetingId || eventId)) {
    let existing = ctx.supabase.from('whiteboards').select('id').is('archived_at', null).order('updated_at', { ascending: false }).limit(1);
    existing = meetingId ? existing.eq('meeting_id', meetingId) : existing.eq('event_id', eventId as string);
    const { data } = await existing;
    if (data?.[0]?.id) return { id: String(data[0].id), reused: true };
  }
  if (!ctx.employee.isAdmin) {
    throw new WhiteboardError(meetingId || eventId ? 'Ta pozycja nie ma jeszcze tablicy — tablice zakłada administrator.' : 'Tablice zakłada administrator.', 403);
  }
  let title = String(body.title || '').trim().slice(0, WHITEBOARD_LIMITS.title);
  if (!title && meetingId) {
    const { data } = await ctx.supabase.from('meetings').select('title').eq('id', meetingId).maybeSingle();
    title = data?.title ? `Tablica — ${String(data.title).slice(0, 140)}` : '';
  }
  if (!title && eventId) {
    const { data } = await ctx.supabase.from('events').select('name').eq('id', eventId).maybeSingle();
    title = data?.name ? `Tablica — ${String(data.name).slice(0, 140)}` : '';
  }
  const visibility: WhiteboardVisibility = body.visibility === 'private' ? 'private' : 'team';
  const { data, error } = await ctx.supabase.from('whiteboards')
    .insert({ title: title || 'Nowa tablica', visibility, meeting_id: meetingId, event_id: eventId, created_by: ctx.employee.id, updated_by: ctx.employee.id })
    .select('id').single();
  dbFail(error, 'Nie udało się utworzyć tablicy.');
  const boardId = String(data!.id);
  // Tablica spotkania (u569): uczestnicy spotkania od razu widzą tablicę (podgląd); administrator może ich usunąć.
  if (meetingId) {
    const [{ data: people }, { data: meeting }] = await Promise.all([
      ctx.supabase.from('meeting_participants').select('employee_id').eq('meeting_id', meetingId),
      ctx.supabase.from('meetings').select('created_by').eq('id', meetingId).maybeSingle(),
    ]);
    const ids = new Set(((people || []) as Row[]).map((row) => row.employee_id).filter(Boolean).map(String));
    if (meeting?.created_by) ids.add(String(meeting.created_by));
    ids.delete(ctx.employee.id);
    if (ids.size) {
      const { error: membersError } = await ctx.supabase.from('whiteboard_members')
        .insert(Array.from(ids).map((employee_id) => ({ board_id: boardId, employee_id, added_by: ctx.employee.id })));
      if (membersError) console.error('[whiteboards] members', membersError);
    }
  }
  return { id: boardId, reused: false };
}

/** Zapis sceny (scalanie po wersji elementu w bazie). `appState` — tylko tło i siatka. */
export async function whiteboardSave(ctx: NativeContext, body: Row) {
  const id = uuid(body.id, 'tablica');
  if (!Array.isArray(body.elements)) throw new WhiteboardError('Nieprawidłowa scena tablicy.');
  // Błędne klucze kolejności (u573) nie trafiają do bazy — Excalidraw nada krótkie od nowa.
  const elements = (body.elements as Row[])
    .filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && item.id.length <= 100)
    .map((item) => whiteboardSanitizeElement(item as WhiteboardElement));
  const raw = body.appState && typeof body.appState === 'object' ? body.appState as Row : null;
  const appState = raw ? {
    ...(typeof raw.viewBackgroundColor === 'string' && raw.viewBackgroundColor.length <= 40 ? { viewBackgroundColor: raw.viewBackgroundColor } : {}),
    ...(raw.gridSize === null || (Number.isFinite(Number(raw.gridSize)) && Number(raw.gridSize) <= 200) ? { gridSize: raw.gridSize === null ? null : Number(raw.gridSize) } : {}),
  } : null;
  const { data, error } = await ctx.supabase.rpc('whiteboard_save', { p_board: id, p_elements: elements, p_app_state: appState });
  dbFail(error, 'Nie udało się zapisać tablicy.');
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  return { revision: Number(row?.revision) || 0 };
}

export async function whiteboardUpdate(ctx: NativeContext, body: Row) {
  const id = uuid(body.id, 'tablica');
  const patch: Row = { updated_by: ctx.employee.id, updated_at: new Date().toISOString() };
  if (body.title !== undefined) {
    const title = String(body.title || '').trim().slice(0, WHITEBOARD_LIMITS.title);
    if (!title) throw new WhiteboardError('Podaj nazwę tablicy.');
    patch.title = title;
  }
  if (body.visibility !== undefined) {
    if (!ctx.employee.isAdmin) throw new WhiteboardError('Widoczność tablicy zmienia administrator.', 403);
    patch.visibility = body.visibility === 'private' ? 'private' : 'team';
  }
  if (body.meetingId !== undefined) patch.meeting_id = optionalUuid(body.meetingId);
  if (body.eventId !== undefined) patch.event_id = optionalUuid(body.eventId);
  const { data, error } = await ctx.supabase.from('whiteboards').update(patch).eq('id', id).select('id');
  dbFail(error, 'Nie udało się zmienić tablicy.');
  if (!data?.length) throw new WhiteboardError('Nie masz dostępu do tej tablicy.', 403);
  return { ok: true };
}

/** Archiwizacja (tablica znika z list; autor może ją przywrócić w bazie). Usuwa tylko autor. */
export async function whiteboardArchive(ctx: NativeContext, body: Row) {
  if (!ctx.employee.isAdmin) throw new WhiteboardError('Tablicę usuwa administrator.', 403);
  const id = uuid(body.id, 'tablica');
  const { data, error } = await ctx.supabase.from('whiteboards').update({ archived_at: new Date().toISOString(), updated_by: ctx.employee.id })
    .eq('id', id).select('id');
  dbFail(error, 'Nie udało się usunąć tablicy.');
  if (!data?.length) throw new WhiteboardError('Tablicę usuwa administrator.', 403);
  return { ok: true };
}

/** Obraz wklejony na tablicę (data URL z Excalidraw) — raz na identyfikator pliku. */
export async function whiteboardAddFile(ctx: NativeContext, body: Row) {
  const id = uuid(body.id, 'tablica');
  const fileId = String(body.fileId || '');
  const mimeType = String(body.mimeType || '');
  const dataURL = String(body.dataURL || '');
  if (!FILE_ID.test(fileId)) throw new WhiteboardError('Nieprawidłowy obraz.');
  if (!MIME.includes(mimeType) || !dataURL.startsWith(`data:${mimeType}`)) throw new WhiteboardError('Na tablicę można wkleić obraz PNG, JPG, WEBP, GIF albo SVG.');
  if (dataURL.length > Math.ceil(WHITEBOARD_LIMITS.fileBytes * 1.37)) throw new WhiteboardError('Obraz jest za duży (najwyżej 3 MB).', 413);
  const { error } = await ctx.supabase.from('whiteboard_files')
    .upsert({ board_id: id, file_id: fileId, mime_type: mimeType, data_url: dataURL, created_by: ctx.employee.id }, { onConflict: 'board_id,file_id', ignoreDuplicates: true });
  dbFail(error, 'Nie udało się zapisać obrazu tablicy.');
  return { ok: true };
}

/** Osobna sesja dla strony tablicy w aplikacji (WebView na tablecie, okno Maca) — tokeny aplikacji zostają nietknięte. */
export async function whiteboardSession(ctx: NativeContext) {
  if (ctx.client === 'web') throw new WhiteboardError('W przeglądarce tablica działa w zalogowanym CRM.');
  return createDeviceSession(ctx, { purpose: 'whiteboard' });
}

/**
 * Zadania przypięte do kształtów tablicy (u565): stan, tytuły i osoby (odczyt jak w zadaniach — zgodnie z dostępem pracownika).
 * Zadania usunięte albo niewidoczne nie wracają — edytor zdejmuje je z listy w kształcie.
 */
export async function whiteboardTasks(ctx: NativeContext, params: URLSearchParams) {
  const ids = Array.from(new Set(String(params.get('ids') || '').split(',').map((id) => id.trim())
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))).slice(0, 200);
  if (!ids.length) return { tasks: [] };
  const { data: tasks, error } = await ctx.supabase.from('tasks').select('id, title, status, board_column').in('id', ids);
  dbFail(error, 'Nie udało się pobrać zadań tablicy.');
  const { data: links } = await ctx.supabase.from('task_assignees').select('task_id, employee_id').in('task_id', ids);
  const people = Array.from(new Set(((links || []) as Row[]).map((row) => String(row.employee_id))));
  const names = new Map<string, string>();
  if (people.length) {
    const { data: employees } = await ctx.supabase.from('employees').select('id, name, surname').in('id', people);
    for (const person of (employees || []) as Row[]) names.set(String(person.id), `${person.name ?? ''} ${person.surname ?? ''}`.trim() || 'Pracownik');
  }
  return {
    tasks: ((tasks || []) as Row[]).map((task) => ({
      id: String(task.id),
      title: String(task.title || 'Zadanie'),
      done: task.board_column === 'completed' || task.status === 'completed',
      assignees: ((links || []) as Row[]).filter((row) => String(row.task_id) === String(task.id))
        .map((row) => ({ id: String(row.employee_id), name: names.get(String(row.employee_id)) || 'Pracownik' })),
    })),
  };
}

// ─── Osoby tablicy (u569): podgląd dla dodanych pracowników, zmienia administrator ─────────────────────────────────────

/** Edycja tablicy (u571): administrator albo osoba tablicy z prawem edycji; baza bez migracji — administrator. */
async function whiteboardCanEdit(ctx: NativeContext, boardId: string): Promise<boolean> {
  if (ctx.employee.isAdmin) return true;
  const { data, error } = await ctx.supabase.rpc('can_edit_whiteboard', { p_board: boardId });
  return !error && data === true;
}

async function whiteboardMemberList(ctx: NativeContext, boardId: string): Promise<Array<{ id: string; name: string; canEdit: boolean }>> {
  let result = await ctx.supabase.from('whiteboard_members').select('employee_id, created_at, can_edit').eq('board_id', boardId).order('created_at');
  if (result.error?.code === '42703') result = await ctx.supabase.from('whiteboard_members').select('employee_id, created_at').eq('board_id', boardId).order('created_at') as typeof result;
  const data = result.data as Row[] | null;
  if (result.error || !data?.length) return [];
  const ids = data.map((row) => String(row.employee_id));
  const { data: people } = await ctx.supabase.from('employees').select('id, name, surname').in('id', ids);
  const label = new Map(((people || []) as Row[]).map((row) => [String(row.id), `${row.name ?? ''} ${row.surname ?? ''}`.trim() || 'Pracownik']));
  return data.map((row) => ({ id: String(row.employee_id), name: label.get(String(row.employee_id)) || 'Pracownik', canEdit: row.can_edit === true }));
}

export async function whiteboardMember(ctx: NativeContext, body: Row) {
  if (!ctx.employee.isAdmin) throw new WhiteboardError('Osoby tablicy zmienia administrator.', 403);
  const id = uuid(body.id, 'tablica');
  const employeeId = uuid(body.employeeId, 'pracownik');
  const canEdit = body.canEdit === true;
  if (body.remove === true) {
    const { error } = await ctx.supabase.from('whiteboard_members').delete().eq('board_id', id).eq('employee_id', employeeId);
    dbFail(error, 'Nie udało się usunąć osoby z tablicy.');
  } else {
    // Dodanie albo zmiana prawa (podgląd / edycja) — jeden zapis.
    const { error } = await ctx.supabase.from('whiteboard_members')
      .upsert({ board_id: id, employee_id: employeeId, added_by: ctx.employee.id, can_edit: canEdit }, { onConflict: 'board_id,employee_id' });
    dbFail(error, error?.code === '42703' ? 'Prawo edycji będzie dostępne po migracji 20261227190000.' : 'Nie udało się zapisać osoby — czy migracja osób tablicy jest wgrana?');
  }
  return { ok: true, members: await whiteboardMemberList(ctx, id) };
}
