'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, Info, X } from 'lucide-react';
import { holidayDateLabel, isoWeekday, workingTimeNorm, type HolidayIndex } from '@/lib/CRM/calendar/publicHolidays';

/*
 * Czas pracy i święta pod ikoną (i) przy nazwie miesiąca w kalendarzu (zamiast paska na stałe nad siatką) — tak samo
 * w aplikacji mobilnej i na Macu: dni robocze i wymiar pełnego etatu w miesiącu (art. 130 KP), dni ustawowo wolne,
 * uwaga o święcie w sobotę; „Wszystkie dni wolne i wymiar czasu pracy” — pełny panel roku (`PublicHolidaysPanel`).
 */

const WEEKDAYS = ['', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'];

export default function WorkingTimeInfo({ date, holidays, onOpenPanel }: {
  date: Date;
  holidays: HolidayIndex;
  onOpenPanel: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Zamknięcie kliknięciem obok i klawiszem Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const norm = workingTimeNorm(date.getFullYear(), date.getMonth() + 1, holidays);
  const monthLabel = date.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
  const stats = [
    { label: 'dni roboczych', value: String(norm.workingDays) },
    { label: 'pełny etat', value: `${norm.hoursFullTime} h` },
    { label: norm.holidays.length === 1 ? 'święto' : 'święta', value: String(norm.holidays.length) },
  ];

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Dni robocze, wymiar czasu pracy i święta w tym miesiącu"
        title="Dni robocze, wymiar czasu pracy i święta"
        className={`rounded-full p-1.5 transition-colors ${open ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-[#d3bb73]/70 hover:bg-[#1c1f33] hover:text-[#d3bb73]'}`}
      >
        <Info className="h-5 w-5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Czas pracy i święta — ${monthLabel}`}
          className="absolute left-1/2 top-full z-40 mt-2 w-[min(340px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-4 text-left shadow-2xl"
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-medium text-[#e5e4e2]">Czas pracy i święta</div>
              <div className="text-xs capitalize text-[#e5e4e2]/55">{monthLabel}</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="text-[#e5e4e2]/50 hover:text-[#e5e4e2]" aria-label="Zamknij">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-lg bg-[#0f1119] px-2 py-2 text-center">
                <div className="text-lg text-[#e5e4e2]">{stat.value}</div>
                <div className="text-[10px] text-[#e5e4e2]/50">{stat.label}</div>
              </div>
            ))}
          </div>

          {norm.saturdayHolidays > 0 && (
            <div className="mt-3 flex gap-2 rounded-lg bg-amber-500/10 px-2.5 py-2 text-xs leading-5 text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>Święto w sobotę — pracownikom należy się inny dzień wolny w okresie rozliczeniowym.</span>
            </div>
          )}

          <div className="mt-3 text-xs font-medium text-[#e5e4e2]/80">Dni ustawowo wolne</div>
          {norm.holidays.length === 0 ? (
            <p className="mt-1 text-xs text-[#e5e4e2]/50">W tym miesiącu nie ma dni ustawowo wolnych.</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {norm.holidays.map((holiday) => (
                <li key={holiday.date} className="flex gap-2 text-xs">
                  <span className="w-24 flex-shrink-0 text-[#e5e4e2]">{holidayDateLabel(holiday)}</span>
                  <span className="w-10 flex-shrink-0 text-[#e5e4e2]/45">{WEEKDAYS[isoWeekday(holiday.date)]}</span>
                  <span className="min-w-0 flex-1 text-red-300/90">{holiday.name}</span>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-3 text-[11px] leading-4 text-[#e5e4e2]/45">
            Wymiar: 8 h × dni od poniedziałku do piątku, minus 8 h za każde święto w inny dzień niż niedziela (art. 130 Kodeksu pracy).
          </p>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenPanel();
            }}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d3bb73]/25 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10"
          >
            <CalendarDays className="h-3.5 w-3.5" /> Wszystkie dni wolne i wymiar czasu pracy
          </button>
        </div>
      )}
    </div>
  );
}
