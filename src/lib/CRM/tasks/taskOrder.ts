/*
 * Kolejność kart na tablicy zadań (u566) — CRM, ekran TV i serwer aplikacji; Mac i aplikacja mobilna mają tę samą regułę
 * (`sortBoardTasks`). Najpierw ręczna kolejność ustawiona przez administratora (`board_order`; nieustawione = 0, czyli na
 * górze — nowe zadania), potem priorytet (od pilnych), termin (najbliższy, bez terminu na końcu), `order_index`.
 */

export type TaskOrderFields = { boardOrder?: number | null; priority: string; dueDate: string | null; orderIndex?: number | null };

const RANK: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };

export function compareTaskOrder(a: TaskOrderFields, b: TaskOrderFields): number {
  const manual = (a.boardOrder ?? 0) - (b.boardOrder ?? 0);
  if (manual) return manual;
  const priority = (RANK[b.priority] ?? 2) - (RANK[a.priority] ?? 2);
  if (priority) return priority;
  const x = a.dueDate ? Date.parse(a.dueDate) : NaN;
  const y = b.dueDate ? Date.parse(b.dueDate) : NaN;
  if (!Number.isNaN(x) && !Number.isNaN(y) && x !== y) return x - y;
  if (!Number.isNaN(x) && Number.isNaN(y)) return -1;
  if (Number.isNaN(x) && !Number.isNaN(y)) return 1;
  return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
}

/** Wiersz bazy (`tasks`) → pola kolejności. */
export const taskOrderOf = (row: { board_order?: number | null; priority?: string | null; due_date?: string | null; order_index?: number | null }): TaskOrderFields => ({
  boardOrder: row.board_order ?? null, priority: row.priority || 'medium', dueDate: row.due_date ?? null, orderIndex: row.order_index ?? 0,
});

/** Nowa kolejność kolumny po upuszczeniu karty `moved` na pozycji `index` (wśród pozostałych kart kolumny). */
export function reorderedIds(columnIds: string[], moved: string, index: number): string[] {
  const rest = columnIds.filter((id) => id !== moved);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}
