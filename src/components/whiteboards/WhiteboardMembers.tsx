'use client';

import { useEffect, useState } from 'react';
import { Eye, Loader2, Pencil, UserPlus, Users, X } from 'lucide-react';
import { tasksBridge } from '@/lib/CRM/tasks/tasksBridgeClient';
import type { WhiteboardVisibility } from '@/lib/whiteboards/whiteboardShared';
import { whiteboardPost } from './whiteboardApi';

/**
 * Kto widzi i kto edytuje tablicę (u569/u571, administrator): „Wszyscy pracownicy” albo wybrane osoby (podgląd), a przy
 * każdej osobie z listy — „Edycja”, żeby kilka osób mogło razem rozwijać tablicę. Uczestnicy spotkania trafiają tu sami
 * (podgląd) przy zakładaniu tablicy spotkania.
 */
type Member = { id: string; name: string; canEdit?: boolean };
export function WhiteboardMembers({ boardId, visibility, members, onClose, onChanged }: {
  boardId: string;
  visibility: WhiteboardVisibility;
  members: Member[];
  onClose: () => void;
  onChanged: (patch: { visibility?: WhiteboardVisibility; members?: Member[] }) => void;
}) {
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [adding, setAdding] = useState('');
  const [addEditor, setAddEditor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    tasksBridge<{ employees: Array<{ id: string; name: string }> }>('GET', '?op=employees')
      .then((data) => setEmployees(data.employees || [])).catch(() => setEmployees([]));
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  const setVisibility = (next: WhiteboardVisibility) => run(async () => {
    await whiteboardPost('update', { id: boardId, visibility: next });
    onChanged({ visibility: next });
  });
  const member = (employeeId: string, remove: boolean, canEdit = false) => run(async () => {
    const result = await whiteboardPost<{ members: Member[] }>('member', { id: boardId, employeeId, remove, canEdit });
    onChanged({ members: result.members });
    setAdding('');
    setAddEditor(false);
  });

  const available = employees.filter((employee) => !members.some((item) => item.id === employee.id));
  const field = 'rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><Users className="h-5 w-5 text-[#d3bb73]" />Kto widzi tablicę</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-5 w-5" /></button>
        </div>
        <p className="mb-4 text-sm text-[#e5e4e2]/60">Administrator zawsze edytuje. Osobie z listy możesz dać „Edycję” — wtedy rysuje razem z Tobą; pozostali oglądają na żywo.</p>
        <div className="mb-4 inline-flex overflow-hidden rounded-lg border border-[#d3bb73]/25">
          {([['private', 'Wybrane osoby'], ['team', 'Wszyscy pracownicy']] as const).map(([value, label]) => (
            <button key={value} type="button" disabled={busy} onClick={() => void setVisibility(value)}
              className={`px-4 py-2 text-sm ${visibility === value ? 'bg-[#d3bb73]/20 text-[#d3bb73]' : 'text-[#e5e4e2]/70 hover:bg-white/5'}`}>{label}</button>
          ))}
        </div>
        {visibility === 'team' && <p className="mb-3 text-sm text-[#e5e4e2]/60">Tablicę ogląda każdy aktywny pracownik. Dodaj poniżej osoby, które mają ją też edytować.</p>}
        {(
          <>
            <div className="mb-3 flex flex-wrap gap-2">
              {members.map((item) => (
                <span key={item.id} className="inline-flex items-center gap-1.5 rounded-full border border-[#d3bb73]/25 bg-[#d3bb73]/10 py-1 pl-3 pr-1.5 text-sm text-[#e5e4e2]">
                  {item.name}
                  <button type="button" disabled={busy} onClick={() => void member(item.id, false, !item.canEdit)}
                    title={item.canEdit ? 'Edytuje — kliknij, aby zostawić tylko podgląd' : 'Ogląda — kliknij, aby pozwolić edytować'}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${item.canEdit ? 'bg-[#d3bb73]/25 text-[#d3bb73]' : 'bg-white/5 text-[#e5e4e2]/60 hover:text-[#e5e4e2]'}`}>
                    {item.canEdit ? <Pencil className="h-3 w-3" /> : <Eye className="h-3 w-3" />}{item.canEdit ? 'Edycja' : 'Podgląd'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void member(item.id, true)} className="rounded-full p-0.5 text-[#e5e4e2]/50 hover:bg-white/10 hover:text-red-300" aria-label={`Usuń ${item.name}`}><X className="h-3.5 w-3.5" /></button>
                </span>
              ))}
              {!members.length && <span className="text-sm text-[#e5e4e2]/45">{visibility === 'team' ? 'Nikt poza administratorem nie edytuje.' : 'Nikt poza administratorem — dodaj osoby, które mają widzieć tablicę.'}</span>}
            </div>
            <div className="flex items-center gap-2">
              <select value={adding} onChange={(e) => setAdding(e.target.value)} disabled={busy || !available.length} className={`${field} min-w-0 flex-1`}>
                <option value="">Dodaj pracownika…</option>
                {available.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </select>
              <label className="flex shrink-0 items-center gap-1.5 text-sm text-[#e5e4e2]/75">
                <input type="checkbox" checked={addEditor} onChange={(event) => setAddEditor(event.target.checked)} />może edytować
              </label>
              <button type="button" disabled={busy || !adding} onClick={() => void member(adding, false, addEditor)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}Dodaj
              </button>
            </div>
          </>
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      </div>
    </div>
  );
}
