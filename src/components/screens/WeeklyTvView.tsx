'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Compass, Flag, ListTodo, MapPin, Sparkles } from 'lucide-react';
import { SCREEN_SETTINGS_DEFAULT, type ScreenSettings } from '@/lib/screens/screenShared';
import { addDays, goalProgress, todayWarsaw, type WeeklyItem, type WeeklyPayload, type WeeklyScreenTask } from '@/lib/weekly/weeklyShared';

/*
 * Weekly na ekranie TV (u564) — główny telewizor w biurze, widoczny dla wszystkich: logo, kierunek firmy, cele z postępem
 * i krokami, decyzje, zadania firmowe „Do zrobienia” (kolejność jak na tablicy zadań) oraz potwierdzone eventy na 14 dni (najbliższe 7 dni dużą czcionką, dalsze mniejszą). Bez spotkań,
 * zapytań i zadań po terminie — to zakres sprzedaży. Gdy eventów jest więcej, niż się mieści, lista przewija się w pętli
 * jak napisy końcowe. Ekran odświeża się na sygnał „weekly” i co minutę.
 */

const ZONE = 'Europe/Warsaw';
/** Logo pionowe z księgi znaku (brandbook firmy). */
export const BRAND_LOGO = '/bridge/brand/logo?variant=vertical';
const dayKey = (value: string) => new Date(value).toLocaleDateString('sv-SE', { timeZone: ZONE });
const hasTime = (value: string) => value.length > 10 && !/T00:00(:00)?(\.0+)?(Z|\+00:?00)?$/.test(value);

function dayLabel(value: string, today: string) {
  const key = value.length === 10 ? value : dayKey(value);
  if (key === today) return 'Dziś';
  if (key === addDays(today, 1)) return 'Jutro';
  return new Date(`${key}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' });
}
const timeLabel = (value: string) => (hasTime(value) ? new Date(value).toLocaleTimeString('pl-PL', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }) : '');
/** Miejsce: sama nazwa (bez kodu i ulicy) — „Hotel Omega, Olsztyn, 10-802” → „Hotel Omega, Olsztyn”. */
const place = (value: string | null | undefined) => (value || '').split(',').map((part) => part.trim()).filter((part) => part && !/^\d{2}-\d{3}$/.test(part)).slice(0, 2).join(', ');

/** Event: dzień i godzina w jednej linii nad tytułem, tytuł na całą szerokość kolumny, miejsce pod spodem. */
function EventRow({ item, today, big }: { item: WeeklyItem; today: string; big: boolean }) {
  const when = item.when || '';
  const day = dayLabel(when, today);
  const time = timeLabel(when);
  const soon = day === 'Dziś' || day === 'Jutro';
  return (
    <li data-step className={big ? 'border-b border-white/5 py-3.5' : 'border-b border-white/5 py-2.5'}>
      <p className={`tabular-nums ${big ? 'text-lg' : 'text-base'} ${soon ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/55'}`}>
        {day}{time && <span className="text-[#e5e4e2]/40">{` · ${time}`}</span>}
      </p>
      <p className={big ? 'text-2xl font-medium leading-snug' : 'text-lg leading-snug text-[#e5e4e2]/85'}>{item.title}</p>
      {item.extra && (
        <p className={`mt-0.5 flex items-center gap-1.5 text-[#e5e4e2]/45 ${big ? 'text-base' : 'text-sm'}`}>
          <MapPin className={big ? 'h-4 w-4 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />{place(item.extra)}
        </p>
      )}
    </li>
  );
}

/**
 * Lista przewijana jak napisy końcowe: gdy treść jest wyższa niż miejsce — przesuwa się o jedną pozycję (element
 * z `data-step`: zadanie, event, nagłówek sekcji) płynnie przez `transition` s, potem stoi `pause` s; w pętli.
 * Czasy ustawia administrator w „Ekrany TV”. Gdy treść się mieści — stoi.
 */
function Scroller({ children, watch, settings }: { children: React.ReactNode; watch: unknown; settings: ScreenSettings }) {
  const moveMs = Math.round(settings.scrollTransition * 1000);
  const stepMs = moveMs + Math.round(settings.scrollPause * 1000);
  const box = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const [steps, setSteps] = useState<{ tops: number[]; height: number } | null>(null);
  const [index, setIndex] = useState(0);
  const [smooth, setSmooth] = useState(true);

  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !list.current) return;
      const height = list.current.scrollHeight;
      if (height <= box.current.clientHeight + 4) { setSteps(null); setIndex(0); return; }
      const tops = Array.from(list.current.querySelectorAll<HTMLElement>('[data-step]')).map((element) => element.offsetTop);
      const key = `${height}:${tops.join(',')}`;
      setSteps((current) => (current && `${current.height}:${current.tops.join(',')}` === key ? current : { tops: tops.length ? tops : [0], height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    if (box.current) observer.observe(box.current);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, [watch]);

  // Co sekundę o jedną pozycję; po ostatniej — na początek kopii (wygląda jak ciągłość) i bez animacji z powrotem na 0.
  useEffect(() => {
    if (!steps) return undefined;
    const timer = setInterval(() => setIndex((current) => current + 1), Math.max(200, stepMs));
    return () => clearInterval(timer);
  }, [steps, stepMs]);
  useEffect(() => {
    if (!steps || index < steps.tops.length) return undefined;
    const reset = setTimeout(() => {
      setSmooth(false);
      setIndex(0);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => setSmooth(true)));
    }, moveMs + 50);
    return () => clearTimeout(reset);
  }, [index, steps, moveMs]);

  const offset = !steps ? 0 : index < steps.tops.length ? steps.tops[index] : steps.height;
  const fade = 'linear-gradient(transparent, #000 4%, #000 92%, transparent)';
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden" style={steps ? { maskImage: fade, WebkitMaskImage: fade } : undefined}>
      <div style={steps ? { transform: `translateY(-${offset}px)`, transition: smooth ? `transform ${moveMs}ms ease-in-out` : 'none' } : undefined}>
        <div ref={list} className="relative">{children}</div>
        {steps && <div aria-hidden>{children}</div>}
      </div>
    </div>
  );
}

function EventList({ events, today, settings }: { events: WeeklyItem[]; today: string; settings: ScreenSettings }) {
  const weekEnd = addDays(today, 7);
  const soon = events.filter((item) => item.when && dayKey(item.when) < weekEnd);
  const later = events.filter((item) => item.when && dayKey(item.when) >= weekEnd);
  return (
    <Scroller watch={events} settings={settings}>
      <p data-step className="mb-1 text-lg uppercase tracking-[0.25em] text-[#d3bb73]/80">Najbliższe 7 dni</p>
      {soon.length ? <ul className="mb-8">{soon.map((item) => <EventRow key={item.id} item={item} today={today} big />)}</ul>
        : <p className="mb-8 py-3 text-2xl text-[#e5e4e2]/40">Brak eventów w tym tygodniu.</p>}
      {later.length > 0 && (
        <>
          <p data-step className="mb-1 text-base uppercase tracking-[0.25em] text-[#e5e4e2]/40">Kolejny tydzień</p>
          <ul className="mb-10">{later.map((item) => <EventRow key={item.id} item={item} today={today} big={false} />)}</ul>
        </>
      )}
    </Scroller>
  );
}

const PRIORITY: Record<string, { label: string; color: string }> = {
  urgent: { label: 'Pilne', color: '#f87171' }, high: { label: 'Wysoki', color: '#fb923c' },
  medium: { label: 'Średni', color: '#60a5fa' }, low: { label: 'Niski', color: '#9ca3af' },
};

/** Zadania firmowe „Do zrobienia” w kolejności tablicy zadań — wszystkie tej samej wielkości. */
function TodoList({ tasks, today, settings }: { tasks: WeeklyScreenTask[]; today: string; settings: ScreenSettings }) {
  return (
    <Scroller watch={tasks} settings={settings}>
      {!tasks.length ? <p className="py-3 text-2xl text-[#e5e4e2]/40">Brak zadań do zrobienia.</p> : (
        <ol className="mb-10">
          {tasks.map((task, index) => {
            const big = true;
            const priority = PRIORITY[task.priority] || PRIORITY.medium;
            const due = task.dueDate ? (task.dueDate.length === 10 ? task.dueDate : dayKey(task.dueDate)) : null;
            return (
              <li key={task.id} data-step className={`flex items-start gap-3 border-b border-white/5 ${big ? 'py-3' : 'py-2'}`}>
                <span className={`shrink-0 tabular-nums text-[#e5e4e2]/35 ${big ? 'w-9 text-xl' : 'w-9 text-lg'}`}>{index + 1}.</span>
                <span className={`mt-2 h-3 w-3 shrink-0 rounded-full ${big ? '' : 'mt-1.5 h-2.5 w-2.5'}`} style={{ background: priority.color }} title={priority.label} />
                <div className="min-w-0 flex-1">
                  <p className={big ? 'text-xl font-medium leading-snug' : 'truncate text-lg text-[#e5e4e2]/80'}>{task.title}</p>
                  {(task.assignees.length > 0 || due) && (
                    <p className={`text-[#e5e4e2]/45 ${big ? 'mt-0.5 text-base' : 'text-sm'}`}>
                      {task.assignees.length ? task.assignees.join(', ') : 'wolne'}
                      {due && <span className={due < today ? 'text-red-300' : ''}>{` · ${dayLabel(due, today)}`}</span>}
                    </p>
                  )}
                  {task.checklist && task.checklist.length > 0 && (
                    <ul className={big ? 'mt-2 space-y-1' : 'mt-1 space-y-0.5'}>
                      {task.checklist.map((item, itemIndex) => (
                        <li key={itemIndex} className={`flex items-start gap-2 ${big ? 'text-lg' : 'text-base'} ${item.done ? 'text-[#e5e4e2]/35' : 'text-[#e5e4e2]/75'}`}
                          style={{ paddingLeft: item.depth ? (big ? 26 : 22) : 0 }}>
                          <span className={`mt-1 flex shrink-0 items-center justify-center rounded border-2 ${big ? 'h-4 w-4' : 'h-3.5 w-3.5'} ${item.done ? 'border-emerald-400/60 bg-emerald-400/20 text-emerald-300' : 'border-[#d3bb73]/50'}`}>
                            {item.done && <Check className="h-3 w-3" />}
                          </span>
                          <span className={item.done ? 'line-through' : ''}>{item.content}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Scroller>
  );
}

export function WeeklyTvView({ data, settings = SCREEN_SETTINGS_DEFAULT }: { data: WeeklyPayload; settings?: ScreenSettings }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  const today = todayWarsaw();
  const goals = data.goals.filter((goal) => goal.status !== 'done' && goal.showOnScreen !== false);
  const decisions = data.notes.decisions.split('\n').map((line) => line.trim()).filter(Boolean);
  const direction = [['Wizja', data.direction.vision], ['Misja', data.direction.mission], ['Wartości', data.direction.values]].filter(([, value]) => value);
  const events = data.screen?.events ?? data.overview.events;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#100207] p-10 text-[#e5e4e2]">
      <div className="mb-8 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
        <div>
          <p className="text-2xl uppercase tracking-[0.3em] text-[#d3bb73]">Weekly</p>
          <h1 className="text-4xl font-light">{data.week.label}</h1>
        </div>
        <img src={BRAND_LOGO} alt="Mavinci" className="h-28 w-auto" />
        <div className="text-right">
          <p className="text-5xl font-extralight tabular-nums text-[#e5e4e2]/80">{now.toLocaleTimeString('pl-PL', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' })}</p>
          <p className="text-xl capitalize text-[#e5e4e2]/45">{now.toLocaleDateString('pl-PL', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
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

      <div className="grid min-h-0 flex-1 grid-cols-3 gap-8">
        <div className="flex min-h-0 flex-col">
          <h2 className="mb-5 flex items-center gap-3 text-3xl"><Flag className="h-8 w-8 text-[#d3bb73]" />Główne cele</h2>
          <Scroller watch={data.goals} settings={settings}>
          {!goals.length && <p className="text-2xl text-[#e5e4e2]/40">Brak celów na ekranie — dodaj je w CRM: Weekly → Nowy cel.</p>}
          {goals.map((goal) => {
            const progress = goalProgress(goal);
            const open = goal.steps.filter((step) => !step.done);
            return (
              <div key={goal.id} data-step className="mb-5 rounded-3xl bg-[#1c1f33]/80 p-6">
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
                        {due && <span className={`shrink-0 text-lg ${due < today ? 'text-red-300' : 'text-[#e5e4e2]/50'}`}>{dayLabel(due, today)}</span>}
                      </li>
                    );
                  })}
                  {open.length > 4 && <li className="text-lg text-[#e5e4e2]/40">+ {open.length - 4} kroków</li>}
                  {!open.length && goal.steps.length > 0 && <li className="flex items-center gap-2 text-xl text-emerald-300"><Check className="h-5 w-5" />Wszystkie kroki zrobione</li>}
                </ul>
              </div>
            );
          })}
          {decisions.length > 0 && (
            <div data-step className="mb-5 rounded-3xl border border-[#d3bb73]/25 p-6">
              <h3 className="mb-3 text-2xl text-[#d3bb73]">Decyzje</h3>
              <ul className="space-y-2 text-xl">{decisions.slice(0, 6).map((line, index) => <li key={index}>• {line}</li>)}</ul>
            </div>
          )}
          </Scroller>
        </div>
        <div className="flex min-h-0 flex-col rounded-3xl bg-[#1c1f33]/60 p-7">
          <h2 className="mb-4 flex items-center gap-3 text-3xl"><ListTodo className="h-8 w-8 text-[#d3bb73]" />Do zrobienia<span className="ml-auto text-xl text-[#e5e4e2]/40">{data.screen?.tasks?.length ?? 0}</span></h2>
          <TodoList tasks={data.screen?.tasks ?? []} today={today} settings={settings} />
        </div>
        <div className="flex min-h-0 flex-col rounded-3xl bg-[#1c1f33]/60 p-7">
          <h2 className="mb-4 flex items-center gap-3 text-3xl"><Sparkles className="h-8 w-8 text-[#d3bb73]" />Eventy<span className="ml-auto text-xl text-[#e5e4e2]/40">14 dni</span></h2>
          <EventList events={events} today={today} settings={settings} />
        </div>
      </div>
    </div>
  );
}
