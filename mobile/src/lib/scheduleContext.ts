/*
 * Kontekst dnia na harmonogramie eventu — wspólny kod CRM (`EventPhasesTimeline`) i aplikacji mobilnej (`PhaseTimelineBoard`,
 * kopia `mobile/src/lib/scheduleContext.ts`); Mac liczy to samo w `EventScheduleContext.swift`.
 * Dane: RPC `get_event_schedule_context` — inne eventy tych samych dni ze wspólnymi ludźmi, autami albo miejscem (z fazami),
 * zajęcia ludzi i aut tego eventu poza nim, spotkania i nieobecności. Szczegóły innych eventów tylko dla osób, które mogą
 * je otworzyć — pozostałe są „zajęte” (godziny bez nazwy i miejsca). Tu: odczyt wyniku, etykiety, kolizje i czas na przejazd.
 */

export type ScheduleContextPhase = { id: string; name: string | null; color: string | null; start: number; end: number };

export type SchedulePlace = { place: string | null; placeKey: string | null; lat: number | null; lng: number | null };

export type ScheduleContextEvent = SchedulePlace & {
  id: string;
  /** Osoba może otworzyć ten event — inaczej „Inny event” bez nazwy, miejsca i nazw faz. */
  visible: boolean;
  name: string | null;
  /** Zapytanie albo wysłana oferta — termin jeszcze niepotwierdzony. */
  tentative: boolean;
  samePlace: boolean;
  start: number;
  end: number;
  /** Wspólni ludzie (`employees.id`) i auta (`vehicles.id`) z tym eventem. */
  people: string[];
  vehicles: string[];
  phases: ScheduleContextPhase[];
};

/** `phase` — godziny w fazie innego eventu; `team` — w zespole innego eventu bez godzin w jego fazach (cały termin). */
export type ScheduleBusyKind = 'phase' | 'team' | 'meeting' | 'absence';

export type ScheduleBusy = {
  key: string;
  employeeId: string;
  kind: ScheduleBusyKind;
  eventId: string | null;
  phaseName: string | null;
  title: string | null;
  place: string | null;
  start: number;
  end: number;
  allDay: boolean;
  tentative: boolean;
  detailed: boolean;
};

export type ScheduleVehicleBusy = {
  key: string;
  vehicleId: string;
  kind: 'phase' | 'team';
  eventId: string;
  start: number;
  end: number;
  tentative: boolean;
  detailed: boolean;
};

export type ScheduleContext = {
  /** Dni eventu (pełne dni w czasie polskim) — kontekst jest przycięty do tego okna. */
  window: { start: number; end: number } | null;
  here: SchedulePlace;
  events: ScheduleContextEvent[];
  people: ScheduleBusy[];
  vehicles: ScheduleVehicleBusy[];
};

export type ScheduleSpan = { start: number; end: number };

export type ScheduleIssue = {
  key: string;
  kind: 'overlap' | 'travel';
  /**
   * `conflict` — pewna kolizja (godziny w fazie innego eventu, spotkanie, nieobecność, auto); `possible` — osoba jest w zespole
   * innego eventu bez godzin w jego fazach (godzin nie znamy — do sprawdzenia); `travel` — za mało czasu na przejazd.
   */
  severity: 'conflict' | 'possible' | 'travel';
  /** Osoba (`employees.id`) albo auto (`vehicles.id`). */
  resourceId: string;
  /** Kolizja: od pierwszego do ostatniego wspólnego momentu; przejazd: przerwa między zajęciami. */
  start: number;
  end: number;
  /** Dokładne odcinki: części godzin w tym evencie, które nachodzą na zajęcie (bez przerw między nimi); przejazd — przerwa. */
  ranges: ScheduleSpan[];
  /** Inny event — tylko gdy osoba może go otworzyć. */
  eventId: string | null;
  message: string;
  gapMinutes?: number;
  neededMinutes?: number;
};

export const EMPTY_SCHEDULE_CONTEXT: ScheduleContext = {
  window: null,
  here: { place: null, placeKey: null, lat: null, lng: null },
  events: [],
  people: [],
  vehicles: [],
};

const MINUTE_MS = 60_000;
const BUSY_KINDS: ScheduleBusyKind[] = ['phase', 'team', 'meeting', 'absence'];

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const time = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const number = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const ids = (value: unknown): string[] => list(value).filter((item): item is string => typeof item === 'string' && item.length > 0);

function placeOf(value: Record<string, unknown>): SchedulePlace {
  return { place: text(value.place), placeKey: text(value.place_key), lat: number(value.lat), lng: number(value.lng) };
}

/** Wynik RPC `get_event_schedule_context` → kontekst (błędne wiersze pomijane; brak danych — pusty kontekst). */
export function parseScheduleContext(raw: unknown): ScheduleContext {
  const data = record(raw);
  const window = record(data.window);
  const windowStart = time(window.from);
  const windowEnd = time(window.to);
  const events: ScheduleContextEvent[] = [];
  for (const item of list(data.events)) {
    const row = record(item);
    const id = text(row.id);
    const start = time(row.start);
    const end = time(row.end);
    if (!id || start == null || end == null) continue;
    const phases: ScheduleContextPhase[] = [];
    for (const value of list(row.phases)) {
      const phase = record(value);
      const phaseId = text(phase.id);
      const phaseStart = time(phase.start);
      const phaseEnd = time(phase.end);
      if (!phaseId || phaseStart == null || phaseEnd == null || phaseEnd <= phaseStart) continue;
      phases.push({ id: phaseId, name: text(phase.name), color: text(phase.color), start: phaseStart, end: phaseEnd });
    }
    events.push({
      ...placeOf(row),
      id,
      visible: row.visible === true,
      name: text(row.name),
      tentative: row.tentative === true,
      samePlace: row.same_place === true,
      start,
      end: Math.max(end, start),
      people: ids(row.people),
      vehicles: ids(row.vehicles),
      phases,
    });
  }
  const people: ScheduleBusy[] = [];
  list(data.people).forEach((item, index) => {
    const row = record(item);
    const employeeId = text(row.employee_id);
    const kind = text(row.kind) as ScheduleBusyKind | null;
    const start = time(row.start);
    const end = time(row.end);
    if (!employeeId || !kind || !BUSY_KINDS.includes(kind) || start == null || end == null || end <= start) return;
    const eventId = text(row.event_id);
    people.push({
      key: `${kind}:${employeeId}:${eventId ?? index}:${start}`,
      employeeId,
      kind,
      eventId,
      phaseName: text(row.phase_name),
      title: text(row.title),
      place: text(row.place),
      start,
      end,
      allDay: row.all_day === true,
      tentative: row.tentative === true,
      detailed: row.detailed === true,
    });
  });
  const vehicles: ScheduleVehicleBusy[] = [];
  for (const item of list(data.vehicles)) {
    const row = record(item);
    const vehicleId = text(row.vehicle_id);
    const eventId = text(row.event_id);
    const start = time(row.start);
    const end = time(row.end);
    if (!vehicleId || !eventId || start == null || end == null || end <= start) continue;
    vehicles.push({
      key: `vehicle:${vehicleId}:${eventId}:${start}`,
      vehicleId,
      kind: row.kind === 'phase' ? 'phase' : 'team',
      eventId,
      start,
      end,
      tentative: row.tentative === true,
      detailed: row.detailed === true,
    });
  }
  return {
    window: windowStart != null && windowEnd != null && windowEnd > windowStart ? { start: windowStart, end: windowEnd } : null,
    here: placeOf(record(data.here)),
    events,
    people,
    vehicles,
  };
}

export function contextEvent(context: ScheduleContext, eventId: string | null | undefined): ScheduleContextEvent | null {
  return eventId ? context.events.find((event) => event.id === eventId) ?? null : null;
}

/** Event do otwarcia z ostrzeżenia — tylko taki, do którego osoba ma dostęp. */
const openable = (context: ScheduleContext, eventId: string | null) => (contextEvent(context, eventId)?.visible ? eventId : null);

/** Nazwa innego eventu: nazwa albo „Inny event” (osoba nie może go otworzyć). */
export function contextEventName(event: ScheduleContextEvent | null | undefined): string {
  return event?.visible && event.name ? event.name : 'Inny event';
}

const pad = (value: number) => String(value).padStart(2, '0');
const clock = (value: number) => {
  const date = new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const dayMonth = (value: number) => {
  const date = new Date(value);
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}`;
};

/** „09:00–11:00”, przez północ „12.12 22:00 – 13.12 02:00”. */
export function scheduleRangeText(start: number, end: number): string {
  return new Date(start).toDateString() === new Date(end).toDateString()
    ? `${clock(start)}–${clock(end)}`
    : `${dayMonth(start)} ${clock(start)} – ${dayMonth(end)} ${clock(end)}`;
}

/** Pasek zajęcia w wierszu osoby: tytuł („Event · Faza”, „Zajęty — inny event”, „Spotkanie: …”, „Urlop”) i szczegóły. */
export function busyLabel(item: ScheduleBusy, context: ScheduleContext): { title: string; detail: string } {
  const event = contextEvent(context, item.eventId);
  const parts: string[] = [];
  let title: string;
  if (item.kind === 'phase' || item.kind === 'team') {
    if (item.detailed && event?.visible) {
      title = item.kind === 'phase' && item.phaseName ? `${contextEventName(event)} · ${item.phaseName}` : contextEventName(event);
      if (event.place) parts.push(event.place);
    } else {
      title = 'Zajęty — inny event';
    }
    if (item.kind === 'team') parts.push('w zespole, bez godzin w fazach');
  } else if (item.kind === 'meeting') {
    title = item.detailed && item.title ? `Spotkanie: ${item.title}` : 'Spotkanie';
    if (item.detailed && item.place) parts.push(item.place);
  } else {
    title = item.title || 'Nieobecność';
  }
  if (item.tentative || (event?.tentative ?? false)) parts.push('wstępnie');
  parts.push(item.allDay ? 'cały dzień' : scheduleRangeText(item.start, item.end));
  return { title, detail: parts.join(' · ') };
}

/** Pasek innego eventu w wierszu auta. */
export function vehicleBusyLabel(item: ScheduleVehicleBusy, context: ScheduleContext): { title: string; detail: string } {
  const event = contextEvent(context, item.eventId);
  const parts: string[] = [];
  if (item.detailed && event?.visible && event.place) parts.push(event.place);
  if (item.kind === 'team') parts.push('logistyka');
  if (item.tentative) parts.push('wstępnie');
  parts.push(scheduleRangeText(item.start, item.end));
  return { title: item.detailed && event?.visible ? contextEventName(event) : 'Auto zajęte — inny event', detail: parts.join(' · ') };
}

/** Odległość w linii prostej (km). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (value: number) => (value * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Szacowany czas przejazdu (min) między miejscami: to samo miejsce — 0; ze współrzędnych — droga ok. 1,3 × odległość
 * w linii prostej przy 60 km/h plus 15 min na wyjazd i rozładunek; różne miejsca bez współrzędnych — 60 min;
 * nieznane miejsce — null (bez ostrzeżenia).
 */
export function travelMinutes(a: SchedulePlace, b: SchedulePlace): number | null {
  if (!a.placeKey || !b.placeKey) return null;
  if (a.placeKey === b.placeKey) return 0;
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
    return 15 + Math.ceil(distanceKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) * 1.3);
  }
  return 60;
}

const placeName = (place: SchedulePlace | null, fallback: string) => place?.place || fallback;

/** Wspólne odcinki godzin (scalone, posortowane) z zajęciem. */
function intersections(spans: ScheduleSpan[], item: ScheduleSpan): ScheduleSpan[] {
  const parts = spans
    .map((span) => ({ start: Math.max(span.start, item.start), end: Math.min(span.end, item.end) }))
    .filter((part) => part.end > part.start)
    .sort((a, b) => a.start - b.start);
  const merged: ScheduleSpan[] = [];
  for (const part of parts) {
    const last = merged[merged.length - 1];
    if (last && part.start <= last.end) last.end = Math.max(last.end, part.end);
    else merged.push({ ...part });
  }
  return merged;
}

/**
 * Kolizje i za krótkie przerwy na przejazd osoby: jej godziny w tym evencie (`own`) wobec zajęć poza nim. Kolizja — każde
 * zajęcie nachodzące na godziny w tym evencie (także „w zespole” i nieobecność); przejazd — najbliższe zajęcie przed
 * i po godzinach w tym evencie (bez innych godzin tego eventu pomiędzy), w innym miejscu, z przerwą krótszą niż przejazd.
 */
export function personIssues(employeeId: string, own: ScheduleSpan[], context: ScheduleContext): ScheduleIssue[] {
  const spans = own.filter((span) => span.end > span.start);
  const busy = context.people.filter((item) => item.employeeId === employeeId);
  if (!spans.length || !busy.length) return [];
  const issues: ScheduleIssue[] = [];
  for (const item of busy) {
    const ranges = intersections(spans, item);
    if (!ranges.length) continue;
    const from = ranges[0].start;
    const to = Math.max(...ranges.map((range) => range.end));
    const label = busyLabel(item, context);
    const possible = item.kind === 'team';
    issues.push({
      key: `${employeeId}:${item.key}:overlap`,
      kind: 'overlap',
      severity: possible ? 'possible' : 'conflict',
      resourceId: employeeId,
      start: from,
      end: to,
      ranges,
      eventId: openable(context, item.eventId),
      message: possible
        ? `Możliwa kolizja ${scheduleRangeText(from, to)}: ${label.title} — w zespole bez godzin w fazach, ustal godziny${item.tentative ? ' (wstępnie)' : ''}`
        : `Kolizja ${scheduleRangeText(from, to)}: ${label.title}${item.tentative ? ' (wstępnie)' : ''}`,
    });
  }
  const timed = busy.filter((item) => item.kind !== 'absence');
  const placeOfBusy = (item: ScheduleBusy): SchedulePlace | null => {
    if (item.kind !== 'phase' && item.kind !== 'team') return null;
    return contextEvent(context, item.eventId);
  };
  const check = (item: ScheduleBusy, span: ScheduleSpan, before: boolean) => {
    const place = placeOfBusy(item);
    if (!place) return;
    const needed = travelMinutes(place, context.here);
    if (!needed) return;
    const gapStart = before ? item.end : span.end;
    const gapEnd = before ? span.start : item.start;
    const gap = Math.round((gapEnd - gapStart) / MINUTE_MS);
    if (gap >= needed) return;
    const elsewhere = placeName(place, 'inne miejsce');
    const here = placeName(context.here, 'ten event');
    issues.push({
      key: `${employeeId}:${item.key}:travel:${before ? 'in' : 'out'}`,
      kind: 'travel',
      severity: 'travel',
      resourceId: employeeId,
      start: gapStart,
      end: gapEnd,
      ranges: [{ start: gapStart, end: gapEnd }],
      eventId: openable(context, item.eventId),
      gapMinutes: gap,
      neededMinutes: needed,
      message: `Za mało czasu na przejazd ${before ? `${elsewhere} → ${here}` : `${here} → ${elsewhere}`}: ${gap} min przerwy, potrzeba ok. ${needed} min`,
    });
  };
  for (const span of spans) {
    const previous = timed.filter((item) => item.end <= span.start).sort((a, b) => b.end - a.end)[0];
    if (previous && !spans.some((other) => other !== span && other.end > previous.end && other.end <= span.start)) check(previous, span, true);
    const next = timed.filter((item) => item.start >= span.end).sort((a, b) => a.start - b.start)[0];
    if (next && !spans.some((other) => other !== span && other.start >= span.end && other.start < next.start)) check(next, span, false);
  }
  const unique = new Map<string, ScheduleIssue>();
  for (const issue of issues) if (!unique.has(issue.key)) unique.set(issue.key, issue);
  return Array.from(unique.values()).sort((a, b) => a.start - b.start);
}

/** Kolizje auta: jego czas w tym evencie (`own`) wobec użycia w innych eventach. */
export function vehicleIssues(vehicleId: string, own: ScheduleSpan[], context: ScheduleContext): ScheduleIssue[] {
  const spans = own.filter((span) => span.end > span.start);
  const issues: ScheduleIssue[] = [];
  for (const item of context.vehicles) {
    if (item.vehicleId !== vehicleId) continue;
    const ranges = intersections(spans, item);
    if (ranges.length) {
      const from = ranges[0].start;
      const to = Math.max(...ranges.map((range) => range.end));
      issues.push({
        key: `${vehicleId}:${item.key}:overlap`,
        kind: 'overlap',
        severity: 'conflict',
        resourceId: vehicleId,
        start: from,
        end: to,
        ranges,
        eventId: openable(context, item.eventId),
        message: `Kolizja auta ${scheduleRangeText(from, to)}: ${item.detailed ? contextEventName(contextEvent(context, item.eventId)) : 'Inny event'}${item.tentative ? ' (wstępnie)' : ''}`,
      });
    }
  }
  return issues.sort((a, b) => a.start - b.start);
}

/** Paski toru innego eventu: fazy w dniach eventu, a bez faz — termin eventu. */
export function laneBars(event: ScheduleContextEvent): ScheduleContextPhase[] {
  return event.phases.length ? event.phases : [{ id: `${event.id}:span`, name: null, color: null, start: event.start, end: event.end }];
}

/** Zakres osi z kontekstem (tory innych eventów, zajęcia ludzi i aut), przycięty do dni eventu; null — brak kontekstu. */
export function contextRange(context: ScheduleContext): ScheduleSpan | null {
  const window = context.window;
  if (!window) return null;
  const spans: ScheduleSpan[] = [
    ...context.events.flatMap(laneBars),
    ...context.people.filter((item) => !item.allDay),
    ...context.vehicles,
  ];
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    const from = Math.max(span.start, window.start);
    const to = Math.min(span.end, window.end);
    if (to <= from) continue;
    start = Math.min(start, from);
    end = Math.max(end, to);
  }
  return end > start ? { start, end } : null;
}

/** Opis toru: miejsce, „To samo miejsce”, wspólni ludzie i auta (nazwy z harmonogramu tego eventu). */
export function laneMeta(
  event: ScheduleContextEvent,
  personName: (id: string) => string | null | undefined,
  vehicleName: (id: string) => string | null | undefined,
): string {
  const parts: string[] = [];
  if (event.visible && event.place) parts.push(event.place);
  const people = event.people.map((id) => personName(id)).filter((name): name is string => Boolean(name));
  if (people.length) parts.push(`wspólni: ${people.join(', ')}`);
  const vehicles = event.vehicles.map((id) => vehicleName(id)).filter((name): name is string => Boolean(name));
  if (vehicles.length) parts.push(`${vehicles.length > 1 ? 'auta' : 'auto'}: ${vehicles.join(', ')}`);
  if (event.tentative) parts.push('wstępnie');
  return parts.join(' · ');
}
