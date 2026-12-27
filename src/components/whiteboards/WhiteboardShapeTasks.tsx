'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, ExternalLink, ListChecks, Loader2, Plus, Trash2, UserMinus, UserPlus, X } from 'lucide-react';
import { tasksBridge } from '@/lib/CRM/tasks/tasksBridgeClient';
import TaskFormModal, { type TaskFormValues } from '@/components/crm/tasks/TaskFormModal';
import { initials, type ShapeTask } from '@/lib/whiteboards/whiteboardShapes';
import { whiteboardGet } from './whiteboardApi';

/**
 * Lista zadań przypięta do kształtu (u565): każdy wiersz to zadanie firmowe w CRM. Nowe zadanie — ten sam formularz co
 * w Zadaniach (`TaskFormModal`), ale bez automatycznego przypisania autora: osoby wybiera się w formularzu albo każdy
 * zapisuje się sam („Biorę”). Na tablicy kształt pokazuje listę (☐/☑ i inicjały osób); stan odświeża się przy zmianach.
 */
export function WhiteboardShapeTasks({ taskIds, boardId, boardTitle, meId, embedded, onClose, onChange }: {
  taskIds: string[];
  boardId: string;
  boardTitle: string;
  meId: string;
  embedded: boolean;
  onClose: () => void;
  /** Aktualna lista (kolejność kształtu) po każdej zmianie — edytor zapisuje ją w kształcie. */
  onChange: (tasks: ShapeTask[]) => void;
}) {
  const [tasks, setTasks] = useState<ShapeTask[] | null>(taskIds.length ? null : []);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (ids: string[]) => {
    if (!ids.length) return [];
    const data = await whiteboardGet<{ tasks: ShapeTask[] }>('tasks', { ids: ids.join(',') });
    const byId = new Map(data.tasks.map((task) => [task.id, task]));
    return ids.map((id) => byId.get(id)).filter((task): task is ShapeTask => Boolean(task));
  }, []);

  useEffect(() => {
    load(taskIds).then(setTasks).catch((cause: Error) => { setError(cause.message); setTasks([]); });
  }, [load, taskIds]);

  const act = async (key: string, action: () => Promise<string[]>) => {
    setBusy(key);
    setError('');
    try {
      const ids = await action();
      const next = await load(ids);
      setTasks(next);
      onChange(next);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const ids = () => (tasks || []).map((task) => task.id);

  /** Zapis z formularza zadania: zadanie firmowe przez API zadań (działa też w aplikacjach), osoby — tylko wybrane. */
  const saveTask = async (values: TaskFormValues): Promise<string> => {
    const result = await tasksBridge<{ id: string }>('POST', '', {
      op: 'save', board: 'company',
      data: {
        title: values.title.trim().slice(0, 200), description: values.description, dueDate: values.due_date || null, dueTime: values.due_time || '',
        boardColumn: values.board_column, priority: values.priority,
      },
      assignees: values.assigned_employees,
    });
    return result.id;
  };
  const added = (taskId: string) => act('add', async () => [...ids().filter((id) => id !== taskId), taskId]);

  const toggle = (task: ShapeTask) => act(`done-${task.id}`, async () => {
    await tasksBridge('POST', '', { op: 'move', board: 'company', id: task.id, column: task.done ? 'todo' : 'completed' });
    return ids();
  });
  const assign = (task: ShapeTask, mine: boolean) => act(`who-${task.id}`, async () => {
    await tasksBridge('POST', '', { op: mine ? 'unassign' : 'assign', board: 'company', id: task.id, employeeId: meId });
    return ids();
  });
  const detach = (task: ShapeTask) => act(`detach-${task.id}`, async () => ids().filter((id) => id !== task.id));

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><ListChecks className="h-5 w-5 text-[#d3bb73]" />Lista zadań w kształcie</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {tasks === null ? <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Ładowanie zadań…</p>
            : !tasks.length ? <p className="text-sm text-[#e5e4e2]/50">Brak zadań — dodaj poniżej. Trafią do zadań firmowych; przypisz osoby w formularzu albo zostaw puste — każdy będzie mógł się zapisać.</p>
              : tasks.map((task) => {
                const mine = task.assignees.some((person) => person.id === meId);
                return (
                  <div key={task.id} className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-2">
                    <button type="button" disabled={busy !== null} onClick={() => void toggle(task)} aria-label={task.done ? 'Przywróć' : 'Zrobione'}
                      className={task.done ? 'text-emerald-400' : 'text-[#e5e4e2]/40 hover:text-[#d3bb73]'}>
                      {task.done ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                    </button>
                    <span className={`min-w-0 flex-1 truncate text-sm ${task.done ? 'text-[#e5e4e2]/40 line-through' : 'text-[#e5e4e2]'}`}>{task.title}</span>
                    <span className="flex -space-x-1.5">
                      {task.assignees.map((person) => (
                        <span key={person.id} title={person.name} className="flex h-6 w-6 items-center justify-center rounded-full border border-[#1c1f33] bg-[#d3bb73] text-[10px] font-medium text-[#1c1f33]">{initials(person.name)}</span>
                      ))}
                    </span>
                    {!task.done && (
                      <button type="button" disabled={busy !== null} onClick={() => void assign(task, mine)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d3bb73]/30 px-2 py-1 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50">
                        {busy === `who-${task.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : mine ? <UserMinus className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                        {mine ? 'Rezygnuję' : 'Biorę'}
                      </button>
                    )}
                    {!embedded && <Link href={`/crm/tasks/${task.id}`} target="_blank" className="text-[#e5e4e2]/40 hover:text-[#d3bb73]" aria-label="Otwórz zadanie"><ExternalLink className="h-4 w-4" /></Link>}
                    <button type="button" disabled={busy !== null} onClick={() => void detach(task)} title="Odepnij od kształtu (zadanie zostaje w CRM)"
                      className="text-[#e5e4e2]/30 hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
                  </div>
                );
              })}
        </div>
        <div className="mt-4 space-y-2 border-t border-[#d3bb73]/10 pt-4">
          <button type="button" disabled={busy !== null} onClick={() => setCreating(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
            {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Dodaj zadanie
          </button>
          {error && <p className="text-sm text-red-300">{error}</p>}
        </div>
      </div>
      {creating && (
        <TaskFormModal
          task={null}
          defaultAssignees={[]}
          initialDescription={`Z tablicy: ${boardTitle}\n${typeof window !== 'undefined' ? window.location.origin : ''}/crm/whiteboards/${boardId}`}
          employeeId={meId}
          overlayClassName="z-[210]"
          notify={(message, kind) => { if (kind !== 'success') setError(message); }}
          save={(values) => saveTask(values)}
          onClose={() => setCreating(false)}
          onSaved={(taskId) => void added(taskId)}
        />
      )}
    </div>
  );
}
