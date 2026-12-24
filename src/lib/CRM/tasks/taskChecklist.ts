import type { SupabaseClient } from '@supabase/supabase-js';

/*
 * Lista kontrolna zadania (23.12.2026, `task_checklist_items`): punkty do odhaczenia z jednym poziomem podpunktów.
 * Wspólne dla CRM (klient Supabase w przeglądarce) i API aplikacji (`/bridge/native/v1/tasks`, telefon, tablet, Mac) —
 * zawsze klientem z tokenem pracownika, więc widoczność i zapis pilnuje RLS (jak samo zadanie).
 *  - `loadChecklist` — drzewo punktów zadania,
 *  - `saveChecklist` — formularz zadania: cała lista naraz (nowe punkty bez `id`, usunięte znikają, kolejność z tablicy),
 *  - `addChecklistItem` / `setChecklistItemDone` / `renameChecklistItem` / `deleteChecklistItem` — pojedyncze zmiany na karcie
 *    zadania (dwie osoby odhaczające naraz nie nadpisują sobie zmian),
 *  - `checklistCounts` — postęp „3/5” na kartach tablicy.
 */

export const CHECKLIST_MAX_ITEMS = 200;
export const CHECKLIST_MAX_LENGTH = 500;

export type ChecklistItem = {
  id: string;
  parentId: string | null;
  content: string;
  done: boolean;
  doneBy: string | null;
  doneByName: string;
  doneAt: string | null;
  position: number;
  children: ChecklistItem[];
};

/** Punkt z formularza: `id` — istniejący punkt, bez `id` — nowy. Podpunkty tylko na pierwszym poziomie. */
export type ChecklistDraft = { id?: string | null; content: string; done?: boolean; children?: ChecklistDraft[] };

export type ChecklistProgress = { done: number; total: number };

type Row = {
  id: string;
  parent_id: string | null;
  content: string;
  is_done: boolean;
  done_by: string | null;
  done_at: string | null;
  position: number;
  employees?: { name?: string | null; surname?: string | null } | null;
};

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, CHECKLIST_MAX_LENGTH);
const SELECT = 'id,parent_id,content,is_done,done_by,done_at,position,employees:employees!task_checklist_items_done_by_fkey(name,surname)';

function tree(rows: Row[]): ChecklistItem[] {
  const toItem = (row: Row): ChecklistItem => ({
    id: String(row.id),
    parentId: row.parent_id ? String(row.parent_id) : null,
    content: String(row.content || ''),
    done: !!row.is_done,
    doneBy: row.done_by ? String(row.done_by) : null,
    doneByName: row.employees ? `${row.employees.name ?? ''} ${row.employees.surname ?? ''}`.trim() : '',
    doneAt: row.done_at ?? null,
    position: Number(row.position || 0),
    children: [],
  });
  const order = (a: ChecklistItem, b: ChecklistItem) => a.position - b.position || a.id.localeCompare(b.id);
  const items = rows.map(toItem);
  const byId = new Map(items.map((item) => [item.id, item]));
  const roots: ChecklistItem[] = [];
  for (const item of items) {
    const parent = item.parentId ? byId.get(item.parentId) : null;
    if (parent) parent.children.push(item);
    else roots.push(item);
  }
  roots.sort(order);
  roots.forEach((root) => root.children.sort(order));
  return roots;
}

/** Wszystkie punkty (z podpunktami) w kolejności wyświetlania. */
export function flattenChecklist(items: ChecklistItem[]): ChecklistItem[] {
  return items.flatMap((item) => [item, ...item.children]);
}

export function checklistProgress(items: ChecklistItem[]): ChecklistProgress {
  const all = flattenChecklist(items);
  return { done: all.filter((item) => item.done).length, total: all.length };
}

export async function loadChecklist(s: SupabaseClient, taskId: string): Promise<ChecklistItem[]> {
  if (!uuid.test(taskId)) return [];
  const { data, error } = await s.from('task_checklist_items').select(SELECT).eq('task_id', taskId);
  if (error) {
    // Baza bez migracji 20261223130000 — lista po prostu pusta, reszta zadania działa.
    if (error.code === '42P01' || /task_checklist_items/.test(error.message || '')) return [];
    throw error;
  }
  return tree((data || []) as unknown as Row[]);
}

/** Postęp list dla kart tablicy (identyfikatory w porcjach). Bez migracji — pusta mapa. */
export async function checklistCounts(s: SupabaseClient, taskIds: string[]): Promise<Map<string, ChecklistProgress>> {
  const result = new Map<string, ChecklistProgress>();
  for (let i = 0; i < taskIds.length; i += 150) {
    const { data, error } = await s.from('task_checklist_items').select('task_id,is_done').in('task_id', taskIds.slice(i, i + 150));
    if (error) return result;
    for (const row of (data || []) as { task_id: string; is_done: boolean }[]) {
      const entry = result.get(String(row.task_id)) || { done: 0, total: 0 };
      entry.total += 1;
      if (row.is_done) entry.done += 1;
      result.set(String(row.task_id), entry);
    }
  }
  return result;
}

/** Normalizacja listy z formularza: puste punkty wypadają, podpunkty tylko jeden poziom, limit liczby punktów. */
export function normalizeChecklist(drafts: unknown): ChecklistDraft[] {
  if (!Array.isArray(drafts)) return [];
  let count = 0;
  const take = (value: any, depth: number): ChecklistDraft | null => {
    const content = clean(value?.content);
    if (!content || count >= CHECKLIST_MAX_ITEMS) return null;
    count += 1;
    const id = typeof value?.id === 'string' && uuid.test(value.id) ? value.id : null;
    const children = depth === 0 && Array.isArray(value?.children)
      ? value.children.map((child: unknown) => take(child, 1)).filter(Boolean) as ChecklistDraft[]
      : [];
    return { id, content, done: !!value?.done, children };
  };
  return drafts.map((draft) => take(draft, 0)).filter(Boolean) as ChecklistDraft[];
}

/**
 * Zapis całej listy z formularza zadania: punkty z `id` są aktualizowane (treść, stan, miejsce), nowe dodawane, a punkty
 * zadania, których nie ma w liście — usuwane. Zwraca aktualne drzewo.
 */
export async function saveChecklist(s: SupabaseClient, taskId: string, drafts: unknown): Promise<ChecklistItem[]> {
  if (!uuid.test(taskId)) throw new Error('Nieprawidłowe zadanie.');
  const list = normalizeChecklist(drafts);
  const current = flattenChecklist(await loadChecklist(s, taskId));
  const known = new Map(current.map((item) => [item.id, item]));
  const keep = new Set<string>();
  list.forEach((draft) => {
    if (draft.id && known.has(draft.id)) keep.add(draft.id);
    draft.children?.forEach((child) => { if (child.id && known.has(child.id)) keep.add(child.id); });
  });

  // Podpunkt, który zmienia punkt nadrzędny (albo staje się punktem głównym), najpierw wraca na poziom główny — inaczej
  // przeniesienie punktu z podpunktami pod inny punkt zatrzymałby wyzwalacz (tylko jeden poziom).
  const desiredParent = new Map<string, string | null>();
  list.forEach((draft) => {
    if (draft.id) desiredParent.set(draft.id, null);
    draft.children?.forEach((child) => { if (child.id) desiredParent.set(child.id, draft.id ?? '__new__'); });
  });
  const detach = [...keep].filter((id) => {
    const item = known.get(id);
    return item?.parentId && item.parentId !== desiredParent.get(id);
  });
  if (detach.length) {
    const { error } = await s.from('task_checklist_items').update({ parent_id: null }).eq('task_id', taskId).in('id', detach);
    if (error) throw error;
    detach.forEach((id) => { const item = known.get(id); if (item) known.set(id, { ...item, parentId: null }); });
  }

  // Potem usunięcia (podpunkty usuniętego punktu znikają razem z nim — te przeniesione gdzie indziej są już odłączone),
  // na końcu zapis w kolejności formularza.
  const removed = current.filter((item) => !keep.has(item.id)).map((item) => item.id);
  if (removed.length) {
    const { error } = await s.from('task_checklist_items').delete().eq('task_id', taskId).in('id', removed);
    if (error) throw error;
  }

  const write = async (draft: ChecklistDraft, parentId: string | null, position: number): Promise<string> => {
    const existing = draft.id ? known.get(draft.id) : undefined;
    if (existing) {
      if (existing.content !== draft.content || existing.done !== !!draft.done || existing.position !== position || existing.parentId !== parentId) {
        const { error } = await s.from('task_checklist_items')
          .update({ content: draft.content, is_done: !!draft.done, position, parent_id: parentId }).eq('id', existing.id).eq('task_id', taskId);
        if (error) throw error;
      }
      return existing.id;
    }
    const { data, error } = await s.from('task_checklist_items')
      .insert({ task_id: taskId, parent_id: parentId, content: draft.content, is_done: !!draft.done, position }).select('id').single();
    if (error) throw error;
    return String((data as { id: string }).id);
  };

  for (let index = 0; index < list.length; index += 1) {
    const draft = list[index];
    // Punkt, który był podpunktem, najpierw jako punkt główny — dopiero potem dostaje własne podpunkty.
    const parent = await write(draft, null, index);
    const children = draft.children || [];
    for (let childIndex = 0; childIndex < children.length; childIndex += 1) await write(children[childIndex], parent, childIndex);
  }
  return loadChecklist(s, taskId);
}

export async function addChecklistItem(s: SupabaseClient, taskId: string, content: unknown, parentId?: string | null): Promise<ChecklistItem[]> {
  const text = clean(content);
  if (!uuid.test(taskId) || !text) throw new Error('Wpisz treść punktu.');
  const parent = parentId && uuid.test(parentId) ? parentId : null;
  let query = s.from('task_checklist_items').select('position').eq('task_id', taskId);
  query = parent ? query.eq('parent_id', parent) : query.is('parent_id', null);
  const { data: last } = await query.order('position', { ascending: false }).limit(1);
  const position = last && last.length ? Number((last[0] as { position: number }).position || 0) + 1 : 0;
  const { error } = await s.from('task_checklist_items').insert({ task_id: taskId, parent_id: parent, content: text, position });
  if (error) throw error;
  return loadChecklist(s, taskId);
}

/** Odhaczenie punktu. Punkt z podpunktami odhacza (albo odznacza) też wszystkie podpunkty. */
export async function setChecklistItemDone(s: SupabaseClient, taskId: string, itemId: string, done: boolean): Promise<ChecklistItem[]> {
  if (!uuid.test(taskId) || !uuid.test(itemId)) throw new Error('Nieprawidłowy punkt.');
  const { data, error } = await s.from('task_checklist_items').update({ is_done: done }).eq('task_id', taskId).eq('id', itemId).select('id,parent_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Nie znaleziono punktu — mógł zostać usunięty.');
  const row = data[0] as { id: string; parent_id: string | null };
  if (!row.parent_id) {
    const { error: childError } = await s.from('task_checklist_items').update({ is_done: done }).eq('task_id', taskId).eq('parent_id', itemId).neq('is_done', done);
    if (childError) throw childError;
  } else if (done) {
    // Ostatni odhaczony podpunkt odhacza punkt nadrzędny; odznaczenie podpunktu odznacza nadrzędny.
    const { data: siblings } = await s.from('task_checklist_items').select('is_done').eq('task_id', taskId).eq('parent_id', row.parent_id);
    if ((siblings || []).every((sibling: { is_done: boolean }) => sibling.is_done)) {
      await s.from('task_checklist_items').update({ is_done: true }).eq('task_id', taskId).eq('id', row.parent_id);
    }
  } else {
    await s.from('task_checklist_items').update({ is_done: false }).eq('task_id', taskId).eq('id', row.parent_id);
  }
  return loadChecklist(s, taskId);
}

export async function renameChecklistItem(s: SupabaseClient, taskId: string, itemId: string, content: unknown): Promise<ChecklistItem[]> {
  const text = clean(content);
  if (!uuid.test(taskId) || !uuid.test(itemId) || !text) throw new Error('Wpisz treść punktu.');
  const { error } = await s.from('task_checklist_items').update({ content: text }).eq('task_id', taskId).eq('id', itemId);
  if (error) throw error;
  return loadChecklist(s, taskId);
}

export async function deleteChecklistItem(s: SupabaseClient, taskId: string, itemId: string): Promise<ChecklistItem[]> {
  if (!uuid.test(taskId) || !uuid.test(itemId)) throw new Error('Nieprawidłowy punkt.');
  const { error } = await s.from('task_checklist_items').delete().eq('task_id', taskId).eq('id', itemId);
  if (error) throw error;
  return loadChecklist(s, taskId);
}
