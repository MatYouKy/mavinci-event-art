'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronDown, ChevronRight, MapPin, Route } from 'lucide-react';
import { getClippedTimelinePosition } from '@/lib/timeline';
import {
  contextEventName,
  laneBars,
  laneMeta,
  scheduleRangeText,
  type ScheduleContext,
  type ScheduleIssue,
} from '@/lib/CRM/events/scheduleContext';

/*
 * Harmonogram eventu — kontekst dnia (`get_event_schedule_context`, `src/lib/CRM/events/scheduleContext.ts`):
 * - `ScheduleContextLanes` — „Inne eventy tego dnia” pod fazami: tor na każdy inny event ze wspólnymi ludźmi, autami albo
 *   miejscem; fazy półprzezroczyste, tylko do odczytu, kliknięcie otwiera event (gdy osoba ma do niego dostęp);
 * - `ScheduleRowContext` — w wierszu osoby albo auta: zajęcia poza tym eventem (wyblakłe paski, przerywane — „w zespole,
 *   bez godzin w fazach”, w paski — event bez dostępu), kolizje na czerwono, za krótki czas na przejazd na pomarańczowo;
 * - `ScheduleIssuesPanel` — lista kolizji i przejazdów nad osią.
 */

const GHOST_COLORS = { event: '#94a3b8', meeting: '#a78bfa', absence: '#f59e0b' } as const;
const MASKED_FILL = 'repeating-linear-gradient(135deg, rgba(229,228,226,0.12) 0px, rgba(229,228,226,0.12) 5px, rgba(229,228,226,0.03) 5px, rgba(229,228,226,0.03) 10px)';

type Bounds = { start: Date; end: Date };

const position = (start: number, end: number, bounds: Bounds) => {
  const clipped = getClippedTimelinePosition(new Date(start), new Date(end), bounds, 100, 0.4);
  return clipped ? { left: `${clipped.offset}%`, width: `${clipped.size}%` } : null;
};

const eventHref = (eventId: string) => `/crm/events/${eventId}?tab=phases`;

export function ScheduleContextLanes({
  context,
  timelineBounds,
  personName,
  vehicleName,
}: {
  context: ScheduleContext;
  timelineBounds: Bounds;
  personName: (id: string) => string | null | undefined;
  vehicleName: (id: string) => string | null | undefined;
}) {
  const [open, setOpen] = useState(true);
  if (!context.events.length) return null;
  return (
    <div className="mb-2">
      <div className="sticky left-0 z-20 flex w-fit items-center gap-2 px-6 py-1">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
          aria-expanded={open}
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          Inne eventy tego dnia
          <span className="rounded-full bg-[#e5e4e2]/10 px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal">
            {context.events.length}
          </span>
        </button>
        <span className="text-[11px] text-[#e5e4e2]/35">Wspólni ludzie, auta albo to samo miejsce · tylko do odczytu</span>
      </div>
      {open &&
        context.events.map((event) => {
          const name = contextEventName(event);
          const meta = laneMeta(event, personName, vehicleName);
          return (
            <div key={event.id} className="relative border-t border-white/5" style={{ height: 58 }}>
              <div className="sticky left-0 z-20 flex w-fit max-w-[640px] items-center gap-2 px-6 pt-1 text-[11px]">
                {event.visible ? (
                  <Link
                    href={eventHref(event.id)}
                    className="truncate font-semibold text-[#e5e4e2]/80 hover:text-[#d3bb73] hover:underline"
                    title="Otwórz event"
                  >
                    {name}
                  </Link>
                ) : (
                  <span className="truncate font-semibold text-[#e5e4e2]/55" title="Nie masz dostępu do tego eventu">
                    {name}
                  </span>
                )}
                {event.samePlace && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-1.5 py-px text-[10px] text-[#d3bb73]">
                    <MapPin className="h-3 w-3" />
                    To samo miejsce
                  </span>
                )}
                {meta && <span className="truncate text-[#e5e4e2]/40">{meta}</span>}
              </div>
              {laneBars(event).map((phase) => {
                const place = position(phase.start, phase.end, timelineBounds);
                if (!place) return null;
                const color = event.visible ? phase.color || GHOST_COLORS.event : GHOST_COLORS.event;
                const label = event.visible ? phase.name || 'Termin eventu' : 'Zajęte';
                const range = scheduleRangeText(phase.start, phase.end);
                const bar = (
                  <div
                    className="flex h-full items-center gap-1.5 overflow-hidden rounded-md border px-2 text-[11px] text-[#e5e4e2]/75"
                    style={{
                      background: event.visible ? `${color}2e` : MASKED_FILL,
                      borderColor: `${color}66`,
                      borderStyle: event.phases.length ? 'solid' : 'dashed',
                    }}
                  >
                    <span className="truncate font-medium">{label}</span>
                    <span className="shrink-0 text-[#e5e4e2]/45">{range}</span>
                  </div>
                );
                return (
                  <div
                    key={phase.id}
                    className="absolute opacity-60 transition-opacity hover:opacity-100"
                    style={{ left: place.left, width: place.width, top: 22, height: 30 }}
                    title={`${name}${event.visible && phase.name ? ` · ${phase.name}` : ''}\n${range}${event.tentative ? '\nWstępnie (zapytanie lub oferta)' : ''}`}
                  >
                    {event.visible ? (
                      <Link href={eventHref(event.id)} data-timeline-interactive="true" className="block h-full">
                        {bar}
                      </Link>
                    ) : (
                      bar
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
    </div>
  );
}

export type ScheduleRowItem = {
  key: string;
  start: number;
  end: number;
  title: string;
  detail: string;
  kind: 'event' | 'meeting' | 'absence';
  /** „W zespole, bez godzin w fazach” / dostępność auta z logistyki — przerywana ramka. */
  loose: boolean;
  /** Event bez dostępu — paski zamiast koloru. */
  masked: boolean;
  eventId: string | null;
};

export function ScheduleRowContext({
  items,
  issues,
  timelineBounds,
  heightPx,
}: {
  items: ScheduleRowItem[];
  issues: ScheduleIssue[];
  timelineBounds: Bounds;
  heightPx: number;
}) {
  return (
    <>
      {items.map((item) => {
        const place = position(item.start, item.end, timelineBounds);
        if (!place) return null;
        const color = GHOST_COLORS[item.kind];
        const content = (
          <div
            className="flex h-full items-center gap-1.5 overflow-hidden rounded border px-2 text-[11px] text-[#e5e4e2]/70"
            style={{
              background: item.masked ? MASKED_FILL : `${color}24`,
              borderColor: `${color}70`,
              borderStyle: item.loose ? 'dashed' : 'solid',
            }}
          >
            <span className="truncate font-medium">{item.title}</span>
            <span className="shrink-0 text-[#e5e4e2]/40">{item.detail.split(' · ').pop()}</span>
          </div>
        );
        return (
          <div
            key={item.key}
            className="absolute opacity-55 transition-opacity hover:opacity-100"
            style={{ left: place.left, width: place.width, top: 4, height: heightPx - 8 }}
            title={`${item.title}\n${item.detail}${item.eventId && !item.masked ? '\nKliknij, aby otworzyć event' : ''}`}
          >
            {item.eventId && !item.masked ? (
              <Link href={eventHref(item.eventId)} data-timeline-interactive="true" className="block h-full">
                {content}
              </Link>
            ) : (
              content
            )}
          </div>
        );
      })}
      {issues.map((issue) => {
        const place = position(issue.start, issue.end, timelineBounds);
        if (!place) return null;
        const travel = issue.kind === 'travel';
        return (
          <div
            key={issue.key}
            className="pointer-events-none absolute z-40"
            style={{
              left: place.left,
              width: place.width,
              top: 0,
              height: '100%',
              background: travel
                ? 'repeating-linear-gradient(45deg, rgba(245,158,11,0.45) 0px, rgba(245,158,11,0.45) 4px, transparent 4px, transparent 8px)'
                : 'repeating-linear-gradient(45deg, rgba(239,68,68,0.55) 0px, rgba(239,68,68,0.55) 4px, transparent 4px, transparent 8px)',
              borderLeft: `2px solid ${travel ? '#f59e0b' : '#ef4444'}`,
              borderRight: `2px solid ${travel ? '#f59e0b' : '#ef4444'}`,
            }}
          >
            <span
              className={`pointer-events-auto absolute left-1/2 top-0.5 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded px-1 text-[10px] font-semibold text-white ${travel ? 'bg-amber-500' : 'bg-red-500'}`}
              title={issue.message}
            >
              {travel ? <Route className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {travel ? `${issue.gapMinutes} min` : 'Kolizja'}
            </span>
          </div>
        );
      })}
    </>
  );
}

export function ScheduleIssuesPanel({
  groups,
}: {
  groups: Array<{ id: string; name: string; issues: ScheduleIssue[] }>;
}) {
  const [expanded, setExpanded] = useState(false);
  const lines = groups.flatMap((group) => group.issues.map((issue) => ({ ...issue, name: group.name })));
  if (!lines.length) return null;
  const shown = expanded ? lines : lines.slice(0, 4);
  const overlaps = lines.filter((line) => line.kind === 'overlap').length;
  const travel = lines.length - overlaps;
  return (
    <div className="border-b border-red-500/20 bg-red-500/[0.06] px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-medium text-[#e5e4e2]">
        <AlertTriangle className="h-4 w-4 text-red-400" />
        Ten sam dzień w innych eventach
        <span className="text-xs font-normal text-[#e5e4e2]/60">
          {[overlaps ? `kolizje: ${overlaps}` : null, travel ? `za mało czasu na przejazd: ${travel}` : null].filter(Boolean).join(' · ')}
        </span>
      </p>
      <ul className="mt-2 space-y-1">
        {shown.map((line) => (
          <li key={line.key} className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className={`font-semibold ${line.kind === 'travel' ? 'text-amber-400' : 'text-red-400'}`}>{line.name}</span>
            <span className="text-[#e5e4e2]/75">{line.message}</span>
            {line.eventId && (
              <Link href={eventHref(line.eventId)} className="text-[#d3bb73]/80 hover:text-[#d3bb73] hover:underline">
                otwórz
              </Link>
            )}
          </li>
        ))}
      </ul>
      {lines.length > 4 && (
        <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-1 text-xs text-[#d3bb73]">
          {expanded ? 'Pokaż mniej' : `Pokaż wszystkie (${lines.length})`}
        </button>
      )}
    </div>
  );
}
