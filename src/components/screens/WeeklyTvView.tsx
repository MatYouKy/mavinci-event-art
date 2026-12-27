'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Compass, Flag, Inbox, Sparkles } from 'lucide-react';
import { goalProgress, todayWarsaw, type WeeklyItem, type WeeklyPayload } from '@/lib/weekly/weeklyShared';

/*
 * Weekly na ekranie TV (u564): czytelne z kilku metrów — kierunek firmy, cele z postępem i krokami, tydzień z CRM
 * (eventy, spotkania, nowe zapytania, po terminie) i decyzje. Tylko do oglądania; zmiany robi się w CRM lub na tablecie
 * (ekran odświeża się na sygnał „weekly” i co minutę).
 */

const when = (value: string | null, time = false) => (value
  ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleString('pl-PL', time
    ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { weekday: 'short', day: 'numeric', month: 'short' })
  : '');

function List({ title, icon: Icon, items, time = false, danger = false, empty }: {
  title: string; icon: typeof Inbox; items: WeeklyItem[]; time?: boolean; danger?: boolean; empty: string;
}) {
  return (
    <div className="rounded-3xl bg-[#1c1f33]/80 p-6">
      <h3 className={`mb-4 flex items-center gap-3 text-2xl ${danger && items.length ? 'text-red-300' : 'text-[#e5e4e2]'}`}>
        <Icon className="h-7 w-7" />{title}<span className="ml-auto text-xl text-[#e5e4e2]/40">{items.length}</span>
      </h3>
      {!items.length ? <p className="text-xl text-[#e5e4e2]/40">{empty}</p> : (
        <ul className="space-y-2">
          {items.slice(0, 7).map((item) => (
            <li key={item.id} className="flex items-baseline gap-3 text-xl">
              <span className="min-w-0 flex-1 truncate text-[#e5e4e2]/90">{item.title}</span>
              <span className={`shrink-0 text-lg ${danger ? 'text-red-300/80' : 'text-[#e5e4e2]/50'}`}>{when(item.when, time)}</span>
            </li>
          ))}
          {items.length > 7 && <li className="text-lg text-[#e5e4e2]/40">+ {items.length - 7} więcej</li>}
        </ul>
      )}
    </div>
  );
}

export function WeeklyTvView({ data }: { data: WeeklyPayload }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  const today = todayWarsaw();
  const goals = data.goals.filter((goal) => goal.status !== 'done');
  const decisions = data.notes.decisions.split('\n').map((line) => line.trim()).filter(Boolean);
  const direction = [['Wizja', data.direction.vision], ['Misja', data.direction.mission], ['Wartości', data.direction.values]].filter(([, value]) => value);

  return (
    <div className="h-full overflow-hidden bg-[#100207] p-10 text-[#e5e4e2]">
      <div className="mb-8 flex items-end justify-between gap-6">
        <div>
          <p className="text-2xl uppercase tracking-[0.3em] text-[#d3bb73]">Weekly</p>
          <h1 className="text-5xl font-light">{data.week.label}</h1>
        </div>
        <p className="text-5xl font-extralight tabular-nums text-[#e5e4e2]/80">{now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</p>
      </div>

      {direction.length > 0 && (
        <div className="mb-8 grid gap-6" style={{ gridTemplateColumns: `repeat(${direction.length}, minmax(0, 1fr))` }}>
          {direction.map(([label, value]) => (
            <div key={label} className="rounded-3xl border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-6">
              <p className="mb-2 flex items-center gap-2 text-lg uppercase tracking-widest text-[#d3bb73]"><Compass className="h-5 w-5" />{label}</p>
              <p className="line-clamp-3 text-2xl font-light leading-snug">{value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[3fr_2fr] gap-8">
        <div className="space-y-5">
          <h2 className="flex items-center gap-3 text-3xl"><Flag className="h-8 w-8 text-[#d3bb73]" />Główne cele</h2>
          {!goals.length && <p className="text-2xl text-[#e5e4e2]/40">Brak aktywnych celów.</p>}
          {goals.slice(0, 4).map((goal) => {
            const progress = goalProgress(goal);
            const open = goal.steps.filter((step) => !step.done);
            return (
              <div key={goal.id} className="rounded-3xl bg-[#1c1f33]/80 p-6">
                <div className="mb-3 flex items-baseline justify-between gap-4">
                  <h3 className="text-3xl font-medium" style={{ color: goal.color }}>{goal.title}</h3>
                  <span className="shrink-0 text-3xl tabular-nums">{progress}%</span>
                </div>
                <div className="mb-4 h-4 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${progress}%`, background: goal.color }} /></div>
                <ul className="space-y-1.5">
                  {open.slice(0, 4).map((step) => {
                    const due = step.dueDate ? step.dueDate.slice(0, 10) : null;
                    return (
                      <li key={step.taskId} className="flex items-baseline gap-3 text-xl">
                        <span className="h-4 w-4 shrink-0 rounded border-2 border-[#d3bb73]/50" />
                        <span className="min-w-0 flex-1 truncate">{step.title}</span>
                        {step.assignees[0] && <span className="shrink-0 text-lg text-[#e5e4e2]/50">{step.assignees.join(', ')}</span>}
                        {due && <span className={`shrink-0 text-lg ${due < today ? 'text-red-300' : 'text-[#e5e4e2]/50'}`}>{when(due)}</span>}
                      </li>
                    );
                  })}
                  {open.length > 4 && <li className="text-lg text-[#e5e4e2]/40">+ {open.length - 4} kroków</li>}
                  {!open.length && goal.steps.length > 0 && <li className="flex items-center gap-2 text-xl text-emerald-300"><Check className="h-5 w-5" />Wszystkie kroki zrobione</li>}
                </ul>
              </div>
            );
          })}
        </div>
        <div className="space-y-5">
          <List title="Eventy" icon={Sparkles} items={data.overview.events} empty="Brak eventów." />
          <List title="Spotkania" icon={CalendarDays} items={data.overview.meetings} time empty="Brak spotkań." />
          <List title="Nowe zapytania" icon={Inbox} items={data.overview.inquiries} empty="Brak nowych zapytań." />
          {data.overview.overdue.length > 0 && <List title="Po terminie" icon={AlertTriangle} items={data.overview.overdue} danger empty="" />}
          {decisions.length > 0 && (
            <div className="rounded-3xl border border-[#d3bb73]/25 p-6">
              <h3 className="mb-3 text-2xl text-[#d3bb73]">Decyzje</h3>
              <ul className="space-y-2 text-xl">{decisions.slice(0, 6).map((line, index) => <li key={index}>• {line}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
