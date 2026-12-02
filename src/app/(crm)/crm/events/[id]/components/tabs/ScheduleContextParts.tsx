'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, MapPin, Route } from 'lucide-react';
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
 * - `ScheduleContextLanes` — „Inne eventy tego dnia” tuż pod fazami: niski tor na każdy inny event ze wspólnymi ludźmi,
 *   autami albo miejscem (tło — cały termin eventu, na nim jego fazy z nazwą eventu); półprzezroczyste, tylko do odczytu,
 *   kliknięcie otwiera event (gdy osoba ma do niego dostęp), pinezka — to samo miejsce;
 * - `ScheduleRowContext` — wąski wiersz „↳” pod osobą albo autem: zajęcia poza tym eventem (wyblakłe paski, przerywane —
 *   „w zespole, bez godzin w fazach”, w paski — event bez dostępu) i w dokładnych godzinach: kolizje (czerwone), możliwe
 *   kolizje przy zespole bez godzin i za mało czasu na przejazd (pomarańczowe); `ScheduleConflictMarks` — cienka linia pod
 *   kolidującymi godzinami w wierszu osoby;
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
  if (!context.events.length) return null;
  return (
    <div className="relative z-10 space-y-0.5 pb-1" aria-label="Inne eventy tego dnia">
      {context.events.map((event) => {
        const name = contextEventName(event);
        const meta = laneMeta(event, personName, vehicleName);
        const band = position(event.start, event.end, timelineBounds);
        const about = [
          meta,
          event.samePlace ? 'To samo miejsce' : null,
          event.tentative ? 'Wstępnie (zapytanie lub oferta)' : null,
          event.visible ? 'Kliknij, aby otworzyć event' : 'Nie masz dostępu do tego eventu',
        ]
          .filter(Boolean)
          .join('\n');
        return (
          <div key={event.id} className="relative h-7">
            {/* Cały termin innego eventu — tło toru, na nim jego fazy. */}
            {band && (
              <div
                className="absolute inset-y-0 rounded-md border border-dashed border-[#e5e4e2]/10 bg-[#e5e4e2]/[0.02]"
                style={{ left: band.left, width: band.width }}
              />
            )}
            {laneBars(event).map((phase) => {
              const place = position(phase.start, phase.end, timelineBounds);
              if (!place) return null;
              const color = event.visible ? phase.color || GHOST_COLORS.event : GHOST_COLORS.event;
              const phaseName = event.visible ? phase.name || 'Termin eventu' : 'Zajęte';
              const range = scheduleRangeText(phase.start, phase.end);
              const bar = (
                <div
                  className="flex h-full items-center gap-1.5 overflow-hidden whitespace-nowrap rounded border border-l-[3px] px-1.5 text-[11px] leading-none text-[#e5e4e2]/80"
                  style={{
                    background: event.visible ? `${color}2e` : MASKED_FILL,
                    borderColor: `${color}55`,
                    borderLeftColor: color,
                    borderStyle: event.phases.length ? 'solid' : 'dashed',
                  }}
                >
                  {event.samePlace && <MapPin className="h-3 w-3 shrink-0 text-[#d3bb73]" />}
                  <span className="truncate">
                    <span className="font-semibold">{name}</span>
                    <span className="text-[#e5e4e2]/60"> · {phaseName}</span>
                    <span className="text-[#e5e4e2]/45"> · {range}</span>
                  </span>
                </div>
              );
              return (
                <div
                  key={phase.id}
                  className="absolute inset-y-0.5 opacity-60 transition-opacity hover:z-20 hover:opacity-100"
                  style={{ left: place.left, width: place.width }}
                  title={`${name} · ${phaseName}\n${range}${about ? `\n${about}` : ''}`}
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

const ISSUE_COLORS = {
  conflict: { fill: 'rgba(239,68,68,0.32)', line: '#ef4444', badge: 'bg-red-500' },
  possible: { fill: 'rgba(245,158,11,0.22)', line: '#f59e0b', badge: 'bg-amber-500' },
  travel: { fill: 'rgba(245,158,11,0.22)', line: '#f59e0b', badge: 'bg-amber-500' },
} as const;

const issueBadge = (issue: ScheduleIssue) =>
  issue.severity === 'travel' ? `${issue.gapMinutes} min na przejazd` : issue.severity === 'possible' ? 'Sprawdź godziny' : 'Kolizja';

/**
 * Wąski wiersz pod osobą albo autem: jej zajęcia poza tym eventem (wyblakłe paski z nazwą eventu i godzinami) i — dokładnie
 * w tych godzinach — kolizje (czerwone), możliwe kolizje przy zespole bez godzin i za mało czasu na przejazd (pomarańczowe).
 */
export function ScheduleRowContext({
  items,
  issues,
  timelineBounds,
}: {
  items: ScheduleRowItem[];
  issues: ScheduleIssue[];
  timelineBounds: Bounds;
}) {
  return (
    <div className="relative h-[22px] border-t border-dashed border-[#e5e4e2]/[0.06] bg-[#e5e4e2]/[0.015]">
      {items.map((item) => {
        const place = position(item.start, item.end, timelineBounds);
        if (!place) return null;
        const color = GHOST_COLORS[item.kind];
        const content = (
          <div
            className="flex h-full items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-sm border px-1.5 text-[10px] leading-none text-[#e5e4e2]/70"
            style={{
              background: item.masked ? MASKED_FILL : `${color}22`,
              borderColor: `${color}66`,
              borderStyle: item.loose ? 'dashed' : 'solid',
            }}
          >
            <span className="text-[#e5e4e2]/40">↳</span>
            <span className="truncate font-medium">{item.title}</span>
            <span className="shrink-0 text-[#e5e4e2]/40">{item.detail}</span>
          </div>
        );
        return (
          <div
            key={item.key}
            className="absolute inset-y-[3px] opacity-75 transition-opacity hover:z-20 hover:opacity-100"
            style={{ left: place.left, width: place.width }}
            title={`Poza tym eventem: ${item.title}\n${item.detail}${item.eventId && !item.masked ? '\nKliknij, aby otworzyć event' : ''}`}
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
      {issues.flatMap((issue) =>
        issue.ranges.map((range, index) => {
          const place = position(range.start, range.end, timelineBounds);
          if (!place) return null;
          const colors = ISSUE_COLORS[issue.severity];
          return (
            <div
              key={`${issue.key}:${index}`}
              className="absolute inset-y-[1px] z-10 flex items-center overflow-hidden rounded-sm"
              style={{ left: place.left, width: place.width, background: colors.fill, boxShadow: `inset 0 0 0 1px ${colors.line}` }}
              title={issue.message}
            >
              {index === 0 && (
                <span className={`ml-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap rounded-sm px-1 text-[10px] font-semibold leading-4 text-white ${colors.badge}`}>
                  {issue.severity === 'travel' ? <Route className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                  {issueBadge(issue)}
                </span>
              )}
            </div>
          );
        }),
      )}
    </div>
  );
}

/** W wierszu osoby albo auta: cienka linia pod godzinami, które kolidują (dokładne odcinki, bez zasłaniania pasków). */
export function ScheduleConflictMarks({ issues, timelineBounds }: { issues: ScheduleIssue[]; timelineBounds: Bounds }) {
  return (
    <>
      {issues.flatMap((issue) =>
        issue.ranges.map((range, index) => {
          const place = position(range.start, range.end, timelineBounds);
          if (!place) return null;
          return (
            <div
              key={`${issue.key}:mark:${index}`}
              className="pointer-events-none absolute bottom-0 z-40 h-[3px] rounded-full"
              style={{ left: place.left, width: place.width, background: ISSUE_COLORS[issue.severity].line }}
              aria-hidden="true"
            />
          );
        }),
      )}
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
  const overlaps = lines.filter((line) => line.severity === 'conflict').length;
  const possible = lines.filter((line) => line.severity === 'possible').length;
  const travel = lines.filter((line) => line.severity === 'travel').length;
  return (
    <div className={`border-b px-4 py-3 ${overlaps ? 'border-red-500/20 bg-red-500/[0.06]' : 'border-amber-500/20 bg-amber-500/[0.05]'}`}>
      <p className="flex items-center gap-2 text-sm font-medium text-[#e5e4e2]">
        <AlertTriangle className={`h-4 w-4 ${overlaps ? 'text-red-400' : 'text-amber-400'}`} />
        Ten sam dzień w innych eventach
        <span className="text-xs font-normal text-[#e5e4e2]/60">
          {[overlaps ? `kolizje: ${overlaps}` : null, possible ? `do sprawdzenia: ${possible}` : null, travel ? `za mało czasu na przejazd: ${travel}` : null].filter(Boolean).join(' · ')}
        </span>
      </p>
      <ul className="mt-2 space-y-1">
        {shown.map((line) => (
          <li key={line.key} className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className={`font-semibold ${line.severity === 'conflict' ? 'text-red-400' : 'text-amber-400'}`}>{line.name}</span>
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
