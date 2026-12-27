'use client';

import { useEffect, useState } from 'react';
import { CheckSquare, Loader2, X } from 'lucide-react';
import { createCrmTask, tasksBridge } from '@/lib/CRM/tasks/tasksBridgeClient';

/**
 * Zadanie z karteczki (u562): tekst zaznaczonych elementów tablicy → zadanie w CRM (API zadań, jak w aplikacjach).
 * Tablica przy evencie — zadanie eventu (osoby trafiają do zespołu eventu), inaczej — zadanie firmowe.
 */
export function WhiteboardTaskModal({ text, boardTitle, eventId, onClose, onCreated }: {
  text: string;
  boardTitle: string;
  eventId: string | null;
  onClose: () => void;
  onCreated: (taskId: string) => void;
}) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const [title, setTitle] = useState((lines[0] || '').slice(0, 200));
  const [description, setDescription] = useState([...lines.slice(1), '', `Z tablicy: ${boardTitle}`].join('\n').trim());
  const [dueDate, setDueDate] = useState('');
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    tasksBridge<{ employees: Array<{ id: string; name: string }> }>('GET', '?op=employees')
      .then((data) => setEmployees(data.employees || []))
      .catch(() => setEmployees([]));
  }, []);

  const submit = async () => {
    if (!title.trim()) { setError('Podaj tytuł zadania.'); return; }
    setBusy(true);
    setError('');
    try {
      const taskId = await createCrmTask({ title: title.trim(), description, dueDate: dueDate || null, assignees, eventId });
      onCreated(taskId);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = 'w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><CheckSquare className="h-5 w-5 text-[#d3bb73]" />Zadanie z karteczki</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-3">
          <label className="block text-sm text-[#e5e4e2]/70">Tytuł
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`mt-1 ${field}`} autoFocus />
          </label>
          <label className="block text-sm text-[#e5e4e2]/70">Opis
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} className={`mt-1 ${field}`} />
          </label>
          <label className="block text-sm text-[#e5e4e2]/70">Termin (opcjonalnie)
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`mt-1 ${field}`} />
          </label>
          <div>
            <p className="mb-1 text-sm text-[#e5e4e2]/70">Osoby</p>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {employees.map((employee) => {
                const on = assignees.includes(employee.id);
                return (
                  <button key={employee.id} type="button"
                    onClick={() => setAssignees((current) => (on ? current.filter((id) => id !== employee.id) : [...current, employee.id]))}
                    className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/60 hover:text-[#e5e4e2]'}`}>
                    {employee.name}
                  </button>
                );
              })}
              {!employees.length && <span className="text-xs text-[#e5e4e2]/40">Ładowanie listy pracowników…</span>}
            </div>
          </div>
          <p className="text-xs text-[#e5e4e2]/45">{eventId ? 'Zadanie trafi do zadań eventu tej tablicy.' : 'Zadanie trafi do zadań firmowych.'} Karteczka dostanie link do zadania.</p>
          {error && <p className="text-sm text-red-300">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-sm text-[#e5e4e2]">Anuluj</button>
          <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}Utwórz zadanie
          </button>
        </div>
      </div>
    </div>
  );
}
