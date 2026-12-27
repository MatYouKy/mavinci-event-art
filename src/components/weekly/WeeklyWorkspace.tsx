'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CalendarDays, Check, ChevronLeft, ChevronRight, Compass, ExternalLink, Flag, Inbox, ListChecks, Loader2, Maximize2,
  Minimize2, Pencil, Plus, Sparkles, Target, Trash2, Unlink, UserPlus, Users, X,
} from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { createCrmTask, tasksBridge } from '@/lib/CRM/tasks/tasksBridgeClient';
import { addDays, goalProgress, todayWarsaw, weekStart, type WeeklyGoal, type WeeklyItem, type WeeklyPayload } from '@/lib/weekly/weeklyShared';
import { formatDay, loadWeekly, weeklyPost } from './weeklyApi';
import { ShowOnScreenButton } from '@/components/screens/ShowOnScreenButton';
import { pingWeeklyScreens } from '@/components/screens/screensApi';

/*
 * Weekly (u563): cotygodniowe spotkanie zespołu.
 * - Kierunek: wizja, misja, wartości (zmienia administrator) — cele pokazują, jak je wspierają.
 * - Główne cele: postęp z kroków, krok = zadanie CRM (osoba, termin, powiadomienia jak zwykłe zadanie), odhaczanie kroku
 *   przenosi zadanie do „Zrobione”.
 * - Przegląd tygodnia z CRM: eventy, spotkania, zadania z terminem w tygodniu, po terminie, nowe zapytania.
 * - Notatki i decyzje tygodnia (zapis automatyczny). „Tryb spotkania” — pełny ekran (na rzutnik / tablet).
 */

const STATUS: Record<WeeklyGoal['status'], [string, string]> = {
  active: ['W realizacji', 'bg-emerald-500/15 text-emerald-300'],
  paused: ['Wstrzymany', 'bg-amber-400/15 text-amber-200'],
  done: ['Osiągnięty', 'bg-[#d3bb73]/20 text-[#d3bb73]'],
};
const COLORS = ['#d3bb73', '#4dabf7', '#69db7c', '#ff8787', '#da77f2', '#ffa94d', '#3bc9db'];
const card = 'rounded-2xl border border-[#d3bb73]/15 bg-[#1c1f33]';
const field = 'w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';

export default function WeeklyWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const { showSnackbar } = useSnackbar();
  const week = weekStart(params.get('week') || todayWarsaw());
  const [data, setData] = useState<WeeklyPayload | null>(null);
  const [error, setError] = useState('');
  const [meeting, setMeeting] = useState(false);
  const [editingDirection, setEditingDirection] = useState(false);
  const [goalForm, setGoalForm] = useState<Partial<WeeklyGoal> | null>(null);
  const [stepFor, setStepFor] = useState<WeeklyGoal | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadWeekly(week));
      setError('');
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [week]);

  useEffect(() => { setData(null); void reload(); }, [reload]);

  // `?goal=new` (np. z „Ekrany TV”): od razu okno nowego celu — dla zarządzających.
  const openNewGoal = params.get('goal') === 'new';
  useEffect(() => {
    if (openNewGoal && data?.canManageGoals) setGoalForm((current) => current ?? { status: 'active', color: COLORS[0] });
  }, [openNewGoal, data?.canManageGoals]);

  const saveMember = async (employeeId: string, remove: boolean) => {
    try {
      const result = await weeklyPost<{ members: Array<{ id: string; name: string }> }>('member', { employeeId, remove });
      setData((current) => (current ? { ...current, members: result.members } : current));
    } catch (cause) { fail(cause); }
  };

  /** Po zmianie: odświeżenie widoku i ekranów TV z weekly (u564). */
  const changed = useCallback(async () => { await reload(); void pingWeeklyScreens(); }, [reload]);

  const goWeek = (start: string) => router.push(`/crm/weekly?week=${start}`);
  const fail = (cause: unknown) => showSnackbar((cause as Error).message || 'Operacja nie powiodła się.', 'error');

  const toggleStep = async (step: WeeklyGoal['steps'][number]) => {
    try {
      await tasksBridge('POST', '', {
        op: 'move', id: step.taskId, column: step.done ? 'todo' : 'completed',
        board: step.eventId ? 'event' : 'company', ...(step.eventId ? { eventId: step.eventId } : {}),
      });
      await changed();
    } catch (cause) { fail(cause); }
  };

  const unlinkStep = async (goal: WeeklyGoal, taskId: string) => {
    if (!window.confirm('Odpiąć krok od celu? Zadanie zostaje w CRM.')) return;
    try { await weeklyPost('stepUnlink', { goalId: goal.id, taskId }); await changed(); } catch (cause) { fail(cause); }
  };

  const archiveGoal = async (goal: WeeklyGoal) => {
    if (!window.confirm(`Usunąć cel „${goal.title}”? Zadania kroków zostają w CRM.`)) return;
    try { await weeklyPost('goalArchive', { id: goal.id }); await changed(); } catch (cause) { fail(cause); }
  };

  if (error) return <main className="space-y-3"><h1 className="text-2xl font-light text-[#e5e4e2]">Weekly</h1><p className="text-sm text-red-300">{error}</p></main>;
  if (!data) return <main className="flex items-center gap-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Ładowanie weekly…</main>;

  const thisWeek = weekStart(todayWarsaw());
  const readOnly = !data.canManageGoals;
  const active = data.goals.filter((goal) => goal.status !== 'done');
  const done = data.goals.filter((goal) => goal.status === 'done');

  const content = (
    <div className="space-y-6">
      {/* Nagłówek z tygodniem */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-light text-[#e5e4e2]"><Target className="h-6 w-6 text-[#d3bb73]" />Weekly</h1>
        <div className="flex items-center gap-1 rounded-xl border border-[#d3bb73]/15 bg-[#0f1119] p-1">
          <button type="button" onClick={() => goWeek(addDays(week, -7))} className="rounded-lg p-1.5 text-[#e5e4e2]/70 hover:bg-white/5" aria-label="Poprzedni tydzień"><ChevronLeft className="h-4 w-4" /></button>
          <span className="px-2 text-sm text-[#e5e4e2]">{data.week.label}</span>
          <button type="button" onClick={() => goWeek(addDays(week, 7))} className="rounded-lg p-1.5 text-[#e5e4e2]/70 hover:bg-white/5" aria-label="Następny tydzień"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {week !== thisWeek && <button type="button" onClick={() => goWeek(thisWeek)} className="text-sm text-[#d3bb73] hover:underline">Ten tydzień</button>}
        <div className="ml-auto">{!readOnly && <ShowOnScreenButton mode="weekly" week={week} />}</div>
        <button type="button" onClick={() => setMeeting((value) => !value)}
          className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/20">
          {meeting ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}{meeting ? 'Zamknij tryb spotkania' : 'Tryb spotkania'}
        </button>
      </div>

      {readOnly && (
        <p className="rounded-xl border border-[#d3bb73]/20 bg-[#d3bb73]/5 px-4 py-2.5 text-sm text-[#e5e4e2]/75">
          Jesteś uczestnikiem weekly — widzisz cele, kroki i decyzje. Zmiany wprowadza administrator.
        </p>
      )}
      {!readOnly && <WeeklyMembers members={data.members ?? []} employees={data.employees} onSave={saveMember} />}

      {/* Kierunek firmy */}
      <section className={`${card} p-5`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><Compass className="h-5 w-5 text-[#d3bb73]" />Kierunek firmy</h2>
          {data.canEditDirection && !editingDirection && (
            <button type="button" onClick={() => setEditingDirection(true)} className="inline-flex items-center gap-1 text-sm text-[#d3bb73] hover:underline"><Pencil className="h-3.5 w-3.5" />Edytuj</button>
          )}
        </div>
        {editingDirection ? (
          <DirectionForm initial={data.direction} onCancel={() => setEditingDirection(false)}
            onSaved={async () => { setEditingDirection(false); await changed(); showSnackbar('Kierunek firmy zapisany', 'success'); }} onError={fail} />
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {([['Wizja', data.direction.vision, 'Dokąd zmierzamy — jak firma ma wyglądać za kilka lat.'],
              ['Misja', data.direction.mission, 'Po co jesteśmy i co codziennie robimy dla klientów.'],
              ['Wartości', data.direction.values, 'Jak pracujemy i jak podejmujemy decyzje.']] as const).map(([label, value, hint]) => (
              <div key={label} className="rounded-xl bg-[#0f1119]/60 p-4">
                <p className="mb-1 text-xs uppercase tracking-widest text-[#d3bb73]/80">{label}</p>
                {value ? <p className="whitespace-pre-line text-sm leading-relaxed text-[#e5e4e2]/90">{value}</p>
                  : <p className="text-sm italic text-[#e5e4e2]/40">{data.canEditDirection ? `Nie wpisano. ${hint}` : 'Nie wpisano.'}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Główne cele */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><Flag className="h-5 w-5 text-[#d3bb73]" />Główne cele</h2>
          {!readOnly && (
            <button type="button" onClick={() => setGoalForm({ status: 'active', color: COLORS[active.length % COLORS.length] })}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-3 py-1.5 text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90"><Plus className="h-4 w-4" />Nowy cel</button>
          )}
        </div>
        {!data.goals.length && (
          <div className={`${card} border-dashed p-8 text-center text-sm text-[#e5e4e2]/60`}>
            {readOnly ? 'Nie ma jeszcze celów.' : 'Nie ma jeszcze celów. Dodaj 3–5 głównych celów na najbliższe miesiące, a do każdego kroki — każdy krok to zadanie w CRM z osobą i terminem.'}
            {!readOnly && (
              <div className="mt-4">
                <button type="button" onClick={() => setGoalForm({ status: 'active', color: COLORS[0] })}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90"><Plus className="h-4 w-4" />Dodaj pierwszy cel</button>
              </div>
            )}
          </div>
        )}
        <div className="grid gap-4 xl:grid-cols-2">
          {active.map((goal) => (
            <GoalCard key={goal.id} goal={goal} readOnly={readOnly} onToggle={toggleStep} onUnlink={(taskId) => void unlinkStep(goal, taskId)}
              onEdit={() => setGoalForm(goal)} onArchive={() => void archiveGoal(goal)} onAddStep={() => setStepFor(goal)} />
          ))}
        </div>
        {done.length > 0 && (
          <details className={`${card} p-4`}>
            <summary className="cursor-pointer text-sm text-[#e5e4e2]/70">Osiągnięte cele ({done.length})</summary>
            <div className="mt-3 grid gap-4 xl:grid-cols-2">
              {done.map((goal) => (
                <GoalCard key={goal.id} goal={goal} readOnly={readOnly} onToggle={toggleStep} onUnlink={(taskId) => void unlinkStep(goal, taskId)}
                  onEdit={() => setGoalForm(goal)} onArchive={() => void archiveGoal(goal)} onAddStep={() => setStepFor(goal)} />
              ))}
            </div>
          </details>
        )}
      </section>

      {/* Przegląd tygodnia */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><CalendarDays className="h-5 w-5 text-[#d3bb73]" />Przegląd tygodnia</h2>
          <span className="text-sm text-[#e5e4e2]/50">Zamknięte zadania w poprzednim tygodniu: <span className="text-[#e5e4e2]">{data.overview.completedLastWeek}</span></span>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <OverviewList title="Eventy" icon={Sparkles} items={data.overview.events} empty="Brak eventów w tym tygodniu." withTime={false} />
          <OverviewList title="Spotkania" icon={CalendarDays} items={data.overview.meetings} empty="Brak spotkań." withTime />
          <OverviewList title="Nowe zapytania" icon={Inbox} items={data.overview.inquiries} empty="Brak nowych zapytań." withTime={false} />
          <OverviewList title="Zadania z terminem w tym tygodniu" icon={ListChecks} items={data.overview.tasksDue} empty="Brak zadań z terminem." withTime />
          <OverviewList title="Po terminie" icon={AlertTriangle} items={data.overview.overdue} empty="Nic po terminie." withTime={false} danger />
        </div>
      </section>

      {/* Notatki i decyzje */}
      <WeekNotes key={data.week.start} week={data.week.start} initial={data.notes} onError={fail} readOnly={readOnly} />
    </div>
  );

  return (
    <>
      {meeting ? <div className="fixed inset-0 z-[60] overflow-y-auto bg-[#100207] p-6 md:p-10">{content}</div> : <main>{content}</main>}
      {goalForm && (
        <GoalModal initial={goalForm} employees={data.employees} onClose={() => setGoalForm(null)} onError={fail}
          onSaved={async () => { setGoalForm(null); await changed(); }} />
      )}
      {stepFor && (
        <StepModal goal={stepFor} employees={data.employees} onClose={() => setStepFor(null)} onError={fail}
          onSaved={async () => { setStepFor(null); await changed(); showSnackbar('Krok dodany — zadanie jest w CRM', 'success'); }} />
      )}
    </>
  );
}

/** Uczestnicy weekly (u567): widzą weekly w swoim CRM (menu „Weekly”), bez zmian. Dodaje i usuwa zarządzający. */
function WeeklyMembers({ members, employees, onSave }: {
  members: Array<{ id: string; name: string }>; employees: WeeklyPayload['employees']; onSave: (employeeId: string, remove: boolean) => Promise<void>;
}) {
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const available = employees.filter((employee) => !members.some((member) => member.id === employee.id));
  const run = async (employeeId: string, remove: boolean) => { setBusy(true); try { await onSave(employeeId, remove); setAdding(''); } finally { setBusy(false); } };
  return (
    <section className={`${card} p-5`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg text-[#e5e4e2]"><Users className="h-5 w-5 text-[#d3bb73]" />Uczestnicy weekly</h2>
        <span className="text-xs text-[#e5e4e2]/45">Widzą weekly w swoim CRM, bez możliwości zmian. Administrator i zarządzający zadaniami widzą zawsze.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {members.map((member) => (
          <span key={member.id} className="inline-flex items-center gap-1.5 rounded-full border border-[#d3bb73]/25 bg-[#d3bb73]/10 py-1 pl-3 pr-1.5 text-sm text-[#e5e4e2]">
            {member.name}
            <button type="button" disabled={busy} onClick={() => void run(member.id, true)} className="rounded-full p-0.5 text-[#e5e4e2]/50 hover:bg-white/10 hover:text-red-300" aria-label={`Usuń ${member.name}`}><X className="h-3.5 w-3.5" /></button>
          </span>
        ))}
        {!members.length && <span className="text-sm text-[#e5e4e2]/45">Nikt poza zarządzającymi — dodaj pracowników, którzy mają widzieć weekly.</span>}
        <span className="ml-auto inline-flex items-center gap-2">
          <select value={adding} onChange={(e) => setAdding(e.target.value)} disabled={busy || !available.length} className={`${field} w-56 py-1.5`}>
            <option value="">Dodaj pracownika…</option>
            {available.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
          <button type="button" disabled={busy || !adding} onClick={() => void run(adding, false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/40 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-40">
            <UserPlus className="h-4 w-4" />Dodaj
          </button>
        </span>
      </div>
    </section>
  );
}

function GoalCard({ goal, readOnly = false, onToggle, onUnlink, onEdit, onArchive, onAddStep }: {
  goal: WeeklyGoal;
  /** Uczestnik weekly (u567): tylko podgląd. */
  readOnly?: boolean;
  onToggle: (step: WeeklyGoal['steps'][number]) => void;
  onUnlink: (taskId: string) => void;
  onEdit: () => void;
  onArchive: () => void;
  onAddStep: () => void;
}) {
  const progress = goalProgress(goal);
  const today = todayWarsaw();
  const doneSteps = goal.steps.filter((step) => step.done).length;
  return (
    <div className={`${card} overflow-hidden`}>
      <div className="h-1.5" style={{ background: goal.color }} />
      <div className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-medium text-[#e5e4e2]">{goal.title}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#e5e4e2]/55">
              <span className={`rounded-full px-2 py-0.5 ${STATUS[goal.status][1]}`}>{STATUS[goal.status][0]}</span>
              {goal.showOnScreen !== false && goal.status !== 'done' && <span className="rounded-full border border-[#d3bb73]/30 px-2 py-0.5 text-[#d3bb73]/80" title="Widoczny na ekranie TV">na TV</span>}
              {goal.ownerName && <span>Odpowiada: {goal.ownerName}</span>}
              {goal.targetDate && <span className={goal.targetDate < today && goal.status !== 'done' ? 'text-red-300' : ''}>Do {formatDay(goal.targetDate)}</span>}
            </div>
          </div>
          {goal.canEdit && (
            <div className="flex shrink-0 gap-1">
              <button type="button" onClick={onEdit} className="rounded-lg p-1.5 text-[#e5e4e2]/50 hover:bg-white/5 hover:text-[#e5e4e2]" aria-label="Edytuj cel"><Pencil className="h-4 w-4" /></button>
              <button type="button" onClick={onArchive} className="rounded-lg p-1.5 text-[#e5e4e2]/40 hover:bg-white/5 hover:text-red-300" aria-label="Usuń cel"><Trash2 className="h-4 w-4" /></button>
            </div>
          )}
        </div>
        {goal.serves && <p className="border-l-2 border-[#d3bb73]/40 pl-3 text-sm italic text-[#e5e4e2]/70">{goal.serves}</p>}
        {goal.description && <p className="whitespace-pre-line text-sm text-[#e5e4e2]/60">{goal.description}</p>}
        <div>
          <div className="mb-1 flex justify-between text-xs text-[#e5e4e2]/55"><span>Postęp</span><span>{doneSteps}/{goal.steps.length} kroków · {progress}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full transition-all" style={{ width: `${progress}%`, background: goal.color }} /></div>
        </div>
        <ul className="space-y-1.5">
          {goal.steps.map((step) => {
            const due = step.dueDate ? step.dueDate.slice(0, 10) : null;
            const late = !step.done && due && due < today;
            return (
              <li key={step.taskId} className="group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-white/[0.03]">
                <button type="button" disabled={readOnly} onClick={() => onToggle(step)} aria-label={step.done ? 'Oznacz jako niezrobione' : 'Oznacz jako zrobione'}
                  className={`flex h-5 w-5 shrink-0 disabled:cursor-default items-center justify-center rounded-md border ${step.done ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]' : 'border-[#d3bb73]/40 text-transparent hover:border-[#d3bb73]'}`}>
                  <Check className="h-3.5 w-3.5" />
                </button>
                <span className={`min-w-0 flex-1 truncate text-sm ${step.done ? 'text-[#e5e4e2]/40 line-through' : 'text-[#e5e4e2]'}`}>{step.title}</span>
                {step.assignees.length > 0 && <span className="hidden truncate text-xs text-[#e5e4e2]/45 sm:inline">{step.assignees.join(', ')}</span>}
                {due && <span className={`shrink-0 text-xs ${late ? 'text-red-300' : 'text-[#e5e4e2]/45'}`}>{formatDay(due)}</span>}
                <Link href={step.eventId ? `/crm/events/${step.eventId}?tab=tasks` : `/crm/tasks/${step.taskId}`} className="shrink-0 text-[#e5e4e2]/30 hover:text-[#d3bb73]" aria-label="Otwórz zadanie"><ExternalLink className="h-3.5 w-3.5" /></Link>
                {goal.canEdit && (
                  <button type="button" onClick={() => onUnlink(step.taskId)} className="shrink-0 text-[#e5e4e2]/20 opacity-0 hover:text-red-300 group-hover:opacity-100" aria-label="Odepnij krok"><Unlink className="h-3.5 w-3.5" /></button>
                )}
              </li>
            );
          })}
          {!goal.steps.length && <li className="text-sm italic text-[#e5e4e2]/40">Brak kroków — rozpisz cel na konkretne zadania.</li>}
        </ul>
        {goal.canEdit && (
          <button type="button" onClick={onAddStep} className="inline-flex items-center gap-1.5 text-sm text-[#d3bb73] hover:underline"><Plus className="h-4 w-4" />Dodaj krok</button>
        )}
      </div>
    </div>
  );
}

function OverviewList({ title, icon: Icon, items, empty, withTime, danger = false }: {
  title: string; icon: typeof Inbox; items: WeeklyItem[]; empty: string; withTime: boolean; danger?: boolean;
}) {
  return (
    <div className={`${card} p-4`}>
      <h3 className={`mb-2 flex items-center gap-2 text-sm font-medium ${danger && items.length ? 'text-red-300' : 'text-[#e5e4e2]'}`}>
        <Icon className="h-4 w-4" />{title}<span className="ml-auto text-xs text-[#e5e4e2]/40">{items.length}</span>
      </h3>
      {!items.length ? <p className="text-sm text-[#e5e4e2]/40">{empty}</p> : (
        <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="flex items-baseline gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-white/[0.04]">
                <span className="min-w-0 flex-1 truncate text-[#e5e4e2]/90">{item.title}</span>
                {item.extra && <span className="hidden shrink-0 truncate text-xs text-[#e5e4e2]/40 sm:inline">{item.extra}</span>}
                {item.when && <span className={`shrink-0 text-xs ${danger ? 'text-red-300/80' : 'text-[#e5e4e2]/45'}`}>{formatDay(item.when, withTime)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WeekNotes({ week, initial, onError, readOnly = false }: { week: string; initial: WeeklyPayload['notes']; onError: (cause: unknown) => void; readOnly?: boolean }) {
  const [notes, setNotes] = useState(initial.notes);
  const [decisions, setDecisions] = useState(initial.decisions);
  const [state, setState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ notes, decisions });
  latest.current = { notes, decisions };

  const save = useCallback(async () => {
    setState('saving');
    try {
      await weeklyPost('notes', { week, ...latest.current });
      setState('saved');
      void pingWeeklyScreens();
    } catch (cause) {
      setState('dirty');
      onError(cause);
    }
  }, [week, onError]);

  const change = (next: { notes?: string; decisions?: string }) => {
    if (next.notes !== undefined) setNotes(next.notes);
    if (next.decisions !== undefined) setDecisions(next.decisions);
    setState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  };
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void save(); } }, [save]);

  return (
    <section className={`${card} p-5`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg text-[#e5e4e2]">Notatki i decyzje tygodnia</h2>
        <span className="text-xs text-[#e5e4e2]/45">
          {state === 'saving' ? 'Zapisywanie…' : state === 'dirty' ? 'Zmiany…' : initial.updatedAt ? `Zapisano${initial.updatedBy ? ` · ${initial.updatedBy}` : ''}` : ''}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm text-[#e5e4e2]/70">Notatki ze spotkania
          <textarea value={notes} readOnly={readOnly} onChange={(e) => change({ notes: e.target.value })} rows={8} className={`mt-1 ${field}`} placeholder="Co omówiliśmy, co poszło dobrze, co poprawić…" />
        </label>
        <label className="block text-sm text-[#e5e4e2]/70">Decyzje i ustalenia
          <textarea value={decisions} readOnly={readOnly} onChange={(e) => change({ decisions: e.target.value })} rows={8} className={`mt-1 ${field}`} placeholder="Np. kupujemy 4 ruchome głowy do końca stycznia — odpowiada Mateusz" />
        </label>
      </div>
    </section>
  );
}

function DirectionForm({ initial, onCancel, onSaved, onError }: {
  initial: WeeklyPayload['direction']; onCancel: () => void; onSaved: () => void; onError: (cause: unknown) => void;
}) {
  const [vision, setVision] = useState(initial.vision);
  const [mission, setMission] = useState(initial.mission);
  const [values, setValues] = useState(initial.values);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await weeklyPost('direction', { vision, mission, values }); onSaved(); } catch (cause) { onError(cause); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="block text-sm text-[#e5e4e2]/70">Wizja<textarea value={vision} onChange={(e) => setVision(e.target.value)} rows={5} maxLength={2000} className={`mt-1 ${field}`} placeholder="Np. Najlepsza technika i realizacja eventów na Warmii i Mazurach, rozpoznawalna w całej Polsce." /></label>
        <label className="block text-sm text-[#e5e4e2]/70">Misja<textarea value={mission} onChange={(e) => setMission(e.target.value)} rows={5} maxLength={2000} className={`mt-1 ${field}`} placeholder="Np. Zdejmujemy z klienta całą stronę techniczną wydarzenia — od projektu po realizację." /></label>
        <label className="block text-sm text-[#e5e4e2]/70">Wartości<textarea value={values} onChange={(e) => setValues(e.target.value)} rows={5} maxLength={2000} className={`mt-1 ${field}`} placeholder="Np. Niezawodność, jakość sprzętu, odpowiedzialność, rozwój." /></label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-sm text-[#e5e4e2]">Anuluj</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">Zapisz</button>
      </div>
    </div>
  );
}

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/15 px-5 py-3">
          <h3 className="text-lg text-[#e5e4e2]">{title}</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-5">{children}</div>
        <div className="flex justify-end gap-2 border-t border-[#d3bb73]/15 px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}

function GoalModal({ initial, employees, onClose, onSaved, onError }: {
  initial: Partial<WeeklyGoal>; employees: WeeklyPayload['employees']; onClose: () => void; onSaved: () => void; onError: (cause: unknown) => void;
}) {
  const [form, setForm] = useState({
    title: initial.title || '', description: initial.description || '', serves: initial.serves || '', ownerId: initial.ownerId || '',
    targetDate: initial.targetDate || '', status: initial.status || 'active', color: initial.color || COLORS[0],
    showOnScreen: initial.showOnScreen !== false,
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  const submit = async () => {
    if (!form.title.trim()) { onError(new Error('Podaj nazwę celu.')); return; }
    setBusy(true);
    try { await weeklyPost('goalSave', { id: initial.id, ...form, ownerId: form.ownerId || null, targetDate: form.targetDate || null }); onSaved(); }
    catch (cause) { onError(cause); } finally { setBusy(false); }
  };
  return (
    <Modal title={initial.id ? 'Edytuj cel' : 'Nowy cel'} onClose={onClose} footer={<>
      <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-sm text-[#e5e4e2]">Anuluj</button>
      <button type="button" disabled={busy} onClick={() => void submit()} className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">Zapisz cel</button>
    </>}>
      <label className="block text-sm text-[#e5e4e2]/70">Cel<input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} className={`mt-1 ${field}`} placeholder="Np. 12 gal firmowych w 2027 r." autoFocus /></label>
      <label className="block text-sm text-[#e5e4e2]/70">Jak wspiera wizję i misję<textarea value={form.serves} onChange={(e) => set({ serves: e.target.value })} rows={2} maxLength={1000} className={`mt-1 ${field}`} placeholder="Np. Gale budują markę premium i stałe przychody poza sezonem weselnym." /></label>
      <label className="block text-sm text-[#e5e4e2]/70">Opis (opcjonalnie)<textarea value={form.description} onChange={(e) => set({ description: e.target.value })} rows={3} maxLength={4000} className={`mt-1 ${field}`} placeholder="Miernik, budżet, ryzyka…" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-[#e5e4e2]/70">Odpowiada
          <select value={form.ownerId} onChange={(e) => set({ ownerId: e.target.value })} className={`mt-1 ${field}`}>
            <option value="">— nikt —</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label className="block text-sm text-[#e5e4e2]/70">Termin<input type="date" value={form.targetDate} onChange={(e) => set({ targetDate: e.target.value })} className={`mt-1 ${field}`} /></label>
      </div>
      <label className="flex items-center gap-2 text-sm text-[#e5e4e2]/80">
        <input type="checkbox" checked={form.showOnScreen} onChange={(e) => set({ showOnScreen: e.target.checked })} />
        Pokazuj na ekranie TV (weekly w biurze) — gdy cel jest aktywny albo wstrzymany
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {(['active', 'paused', 'done'] as const).map((status) => (
          <button key={status} type="button" onClick={() => set({ status })}
            className={`rounded-full border px-3 py-1 text-xs ${form.status === status ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/60'}`}>{STATUS[status][0]}</button>
        ))}
        <span className="ml-auto flex gap-1.5">
          {COLORS.map((color) => (
            <button key={color} type="button" onClick={() => set({ color })} aria-label={`Kolor ${color}`}
              className={`h-6 w-6 rounded-full ${form.color === color ? 'ring-2 ring-white/70 ring-offset-2 ring-offset-[#1c1f33]' : ''}`} style={{ background: color }} />
          ))}
        </span>
      </div>
    </Modal>
  );
}

function StepModal({ goal, employees, onClose, onSaved, onError }: {
  goal: WeeklyGoal; employees: WeeklyPayload['employees']; onClose: () => void; onSaved: () => void; onError: (cause: unknown) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assignees, setAssignees] = useState<string[]>(goal.ownerId ? [goal.ownerId] : []);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!title.trim()) { onError(new Error('Podaj, co trzeba zrobić.')); return; }
    setBusy(true);
    try {
      const taskId = await createCrmTask({
        title: title.trim(), description: [description.trim(), `Krok celu: ${goal.title}`].filter(Boolean).join('\n\n'), dueDate: dueDate || null, assignees,
      });
      await weeklyPost('stepLink', { goalId: goal.id, taskId });
      onSaved();
    } catch (cause) {
      onError(cause);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Krok celu: ${goal.title}`} onClose={onClose} footer={<>
      <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-sm text-[#e5e4e2]">Anuluj</button>
      <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}Dodaj krok
      </button>
    </>}>
      <label className="block text-sm text-[#e5e4e2]/70">Co trzeba zrobić<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`mt-1 ${field}`} placeholder="Np. Przygotować ofertę pakietu gali dla hoteli" autoFocus /></label>
      <label className="block text-sm text-[#e5e4e2]/70">Szczegóły (opcjonalnie)<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={`mt-1 ${field}`} /></label>
      <label className="block text-sm text-[#e5e4e2]/70">Termin<input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`mt-1 ${field}`} /></label>
      <div>
        <p className="mb-1 text-sm text-[#e5e4e2]/70">Kto</p>
        <div className="flex flex-wrap gap-1.5">
          {employees.map((employee) => {
            const on = assignees.includes(employee.id);
            return (
              <button key={employee.id} type="button" onClick={() => setAssignees((current) => (on ? current.filter((id) => id !== employee.id) : [...current, employee.id]))}
                className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/60 hover:text-[#e5e4e2]'}`}>{employee.name}</button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-[#e5e4e2]/45">Krok trafi do zadań firmowych w CRM — z powiadomieniem dla wybranych osób. Odhaczenie kroku w weekly zamyka zadanie.</p>
    </Modal>
  );
}
