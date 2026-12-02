import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

import EmployeeAvatar from '../../EmployeeAvatar';
import { supabase } from '../../../lib/supabase';
import { withOpacity } from '../../../lib/scheduleTimeline';
import {
  busyLabel,
  contextEventName,
  contextRange,
  laneBars,
  laneMeta,
  personIssues,
  scheduleRangeText,
  vehicleBusyLabel,
  vehicleIssues,
  type ScheduleContext,
  type ScheduleContextEvent,
  type ScheduleIssue,
} from '../../../lib/scheduleContext';
import { useContentWidth, useTabletLayout } from '../../../hooks/useTabletLayout';
import { colors, spacing } from '../../../theme';
import type { Phase, TimelineData } from './TimelineTab';

/*
 * Oś czasu harmonogramu eventu (zakładka „Timeline”, widok „Oś czasu”) — 1:1 z harmonogramem w CRM (`EventPhasesTimeline`,
 * `PhaseTimelineView`, `ResourceTimeline`) i na Macu (`EventPhasesTab`):
 * - podziałka (`getTimeMarkerInterval`), pas „Agenda” (główne godziny eventu), „Teraz”, powiększenie Całość / Godziny / 15 min;
 * - „Fazy główne”: paski faz w kolorach typu z godzinami i czasem trwania, nakładanie się faz (czerwone fragmenty, „!”),
 *   przełącznik „Pokaż załadunek i rozładunek”, Twoje fazy złotą ramką;
 * - „Zasoby eventu”: pracownicy (zdjęcie, godziny w fazach, oczekuje / odrzucone, konflikty, „Bez ustalonych godzin”),
 *   pojazdy (ciągły pasek od pierwszej do ostatniej fazy z autem albo dostępność z logistyki) i sprzęt (ilości), wysokość S / M / L;
 * - dotknięcie fazy albo zasobu — panel fazy (godziny, opis, notatki, zespół, auta, sprzęt; poprzednia / następna);
 * - osoby z edycją eventu: w panelu fazy „Osoby i auta” (zasoby fazy — `PhaseResourceSheets`), „Edytuj fazę” i „Usuń fazę” (okna z `PhaseEditSheets`); „Edytuj na osi” — przeciągnięcie fazy przesuwa ją, uchwyty na końcach zmieniają długość
 *   (przyciąganie jak w CRM: 1 h / 15 min / 5 min), zmiany robocze → „Zapisz zmiany” / „Odrzuć” (zapis `event_phases`
 *   jak w CRM, RLS). W trybie edycji oś nie przewija się palcem — powiększenie „Całość” pokazuje cały harmonogram.
 * Kolumna nazw zasobów po lewej zostaje na miejscu przy przewijaniu osi.
 * Jedna pionowa podziałka i linia „Teraz” od osi przez fazy i inne eventy po zasoby (bez przerw między sekcjami); fazy tuż pod osią.
 * Kontekst dnia (`get_event_schedule_context`, jak CRM i Mac): „Inne eventy tego dnia” — niskie tory tuż pod fazami (bez osobnego
 * nagłówka; nad osią plakietka „Pod fazami: inne eventy tego dnia (N)”): przerywane tło to cały termin innego eventu, na nim jego fazy
 * (półprzezroczyste, tylko do odczytu; dotknięcie otwiera event, gdy jest dostęp; bez dostępu — „Zajęte”). Zajęcia osób i aut poza
 * eventem — w wąskim wierszu „↳” pod osobą albo autem (wyblakłe paski, przerywane — w zespole bez godzin w fazach) z kolizjami
 * w dokładnych godzinach: czerwone „Kolizja”, pomarańczowe „Sprawdź godziny” (w zespole innego eventu bez godzin) i „N min na przejazd”;
 * w samym wierszu osoby cienka linia pod kolidującymi godzinami.
 */

type Zoom = 'all' | 'hours' | 'quarter';
const ZOOMS: ReadonlyArray<{ id: Zoom; label: string }> = [
  { id: 'all', label: 'Całość' },
  { id: 'hours', label: 'Godziny' },
  { id: 'quarter', label: '15 min' },
];
/** Przyciąganie przy przeciąganiu, najmniejszy odstęp podziałki i najkrótszy krok podziałki (`useTimelineDrag`, `getTimeMarkerInterval`). */
const ZOOM_RULES: Record<Zoom, { snap: number; spacing: number; minInterval: number }> = {
  all: { snap: 3600, spacing: 88, minInterval: 3600 },
  hours: { snap: 900, spacing: 58, minInterval: 900 },
  quarter: { snap: 300, spacing: 42, minInterval: 300 },
};
const INTERVALS = [300, 900, 1800, 3600, 7200, 10800, 14400, 21600, 43200, 86400, 172800, 604800, 1209600, 2592000];
const ROW_HEIGHTS: ReadonlyArray<{ id: 'S' | 'M' | 'L'; height: number }> = [
  { id: 'S', height: 32 },
  { id: 'M', height: 44 },
  { id: 'L', height: 60 },
];

/** Kolumna nazw zasobów: tablet / telefon. */
const LABEL_WIDTH = { tablet: 210, phone: 140 };
const AXIS = 34;
const PHASE_BAR = 60;
const PHASE_GAP = 6;
const PHASE_PAD = 4;
const SECTION = 30;
const LANE = 34;
/** Wiersz „↳” pod osobą albo autem: zajęcia poza tym eventem i kolizje. */
const SUBROW = 24;
/** Zajęcia poza eventem: inne eventy, spotkania, nieobecności (jak CRM). */
const GHOST = { event: '#94a3b8', meeting: '#a78bfa', absence: '#f59e0b' } as const;
const SEVERITY: Record<ScheduleIssue['severity'], string> = { conflict: '#ef4444', possible: '#f59e0b', travel: '#f59e0b' };
const issueBadge = (issue: ScheduleIssue) =>
  issue.severity === 'travel' ? `${issue.gapMinutes ?? 0} min na przejazd` : issue.severity === 'possible' ? 'Sprawdź godziny' : 'Kolizja';
const HANDLE = 22;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const WEEKDAYS = ['nd.', 'pn.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];
const STATUS_LABELS: Record<string, string> = { pending: 'Oczekuje', accepted: 'Potwierdzone', rejected: 'Odrzucone' };

const pad = (value: number) => String(value).padStart(2, '0');
const parse = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};
const clock = (time: number) => {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const dayLabel = (time: number) => {
  const date = new Date(time);
  return `${WEEKDAYS[date.getDay()]} ${pad(date.getDate())}.${pad(date.getMonth() + 1)}`;
};
/** „pt. 27.11, 09:00 – 15:00”, „pt. 27.11, 19:00 – sob. 28.11, 03:00”. */
const rangeLabel = (start: number, end: number) =>
  new Date(start).toDateString() === new Date(end).toDateString()
    ? `${dayLabel(start)}, ${clock(start)} – ${clock(end)}`
    : `${dayLabel(start)}, ${clock(start)} – ${dayLabel(end)}, ${clock(end)}`;
/** Godziny na pasku fazy zależnie od powiększenia (`formatTimeLabel`). */
const barTime = (time: number, zoom: Zoom) => {
  const date = new Date(time);
  if (zoom === 'all') return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
  if (zoom === 'quarter' && date.getMinutes() !== 0) return `:${pad(date.getMinutes())}`;
  return clock(time);
};
/** „2 d 4 h”, „4 h”, „3 h 15 min”, „45 min” (`getPhaseDuration`). */
const duration = (start: number, end: number) => {
  const minutes = Math.round(Math.max(0, end - start) / MINUTE_MS);
  if (minutes > 24 * 60) return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
};
/** Kolor fazy (fazy albo jej typu, domyślnie niebieski — jak CRM). */
const phaseColor = (phase: Pick<Phase, 'color'>) => phase.color || '#3b82f6';

type Scale = { start: number; end: number; width: number };
const xOf = (scale: Scale, time: number) => ((time - scale.start) / Math.max(1, scale.end - scale.start)) * scale.width;

/** Krok podziałki: najmniejszy, przy którym znaczniki nie są gęstsze niż odstęp dla powiększenia (jak w CRM). */
function markerInterval(scale: Scale, zoom: Zoom): number {
  const rules = ZOOM_RULES[zoom];
  const seconds = (scale.end - scale.start) / 1000;
  const maximum = Math.max(2, Math.floor(scale.width / rules.spacing));
  return (INTERVALS.find((step) => step >= rules.minInterval && seconds / step <= maximum) ?? INTERVALS[INTERVALS.length - 1]) * 1000;
}
function markers(scale: Scale, zoom: Zoom): number[] {
  const step = markerInterval(scale, zoom);
  const first = new Date(scale.start);
  const dayStart = new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime();
  let current = dayStart + Math.ceil((scale.start - dayStart) / step) * step;
  const result: number[] = [];
  while (current <= scale.end && result.length < 2000) {
    result.push(current);
    current += step;
  }
  return result;
}
function markerLabel(time: number, scale: Scale, zoom: Zoom): string {
  const step = markerInterval(scale, zoom);
  const date = new Date(time);
  const dayMonth = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}`;
  if (step >= DAY_MS) return dayMonth;
  if (scale.end - scale.start > DAY_MS && date.getHours() === 0 && date.getMinutes() === 0) return dayMonth;
  if (step < HOUR_MS && date.getMinutes() !== 0) return `:${pad(date.getMinutes())}`;
  return clock(time);
}

type DragMode = 'move' | 'start' | 'end';
/** Nowy zakres po przeciągnięciu (`useTimelineDrag`): od zakresu sprzed przeciągnięcia, przyciąganie, granice osi, najkrótszy czas. */
function dragged(mode: DragMode, start: number, end: number, dx: number, scale: Scale, zoom: Zoom): { start: number; end: number } {
  const delta = (dx / Math.max(1, scale.width)) * (scale.end - scale.start);
  const snap = ZOOM_RULES[zoom].snap * 1000;
  const snapped = (time: number) => Math.round(time / snap) * snap;
  const clamp = (time: number) => Math.min(Math.max(time, scale.start), scale.end);
  if (mode === 'move') {
    const length = end - start;
    let next = snapped(clamp(start + delta));
    if (next + length > scale.end) next = scale.end - length;
    return { start: next, end: next + length };
  }
  if (mode === 'start') return { start: Math.min(snapped(clamp(start + delta)), end - snap), end };
  return { start, end: Math.max(snapped(clamp(end + delta)), start + snap) };
}

/** Obszar przeciągania (tryb edycji): przesunięcie w poziomie; krótkie dotknięcie bez ruchu — wybór. */
function DragArea({
  enabled,
  onDrag,
  onEnd,
  onTap,
  style,
  children,
  accessibilityLabel,
}: {
  enabled: boolean;
  onDrag: (dx: number) => void;
  onEnd: (dx: number, cancelled: boolean) => void;
  onTap?: () => void;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  const latest = useRef({ enabled, onDrag, onEnd, onTap });
  latest.current = { enabled, onDrag, onEnd, onTap };
  const moved = useRef(false);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.enabled,
      onMoveShouldSetPanResponder: (_, gesture) => latest.current.enabled && Math.abs(gesture.dx) > 2,
      onPanResponderGrant: () => {
        moved.current = false;
      },
      onPanResponderMove: (_, gesture) => {
        if (Math.abs(gesture.dx) > 3 || Math.abs(gesture.dy) > 3) moved.current = true;
        if (moved.current) latest.current.onDrag(gesture.dx);
      },
      onPanResponderRelease: (_, gesture) => {
        if (!moved.current) {
          latest.current.onEnd(0, true);
          latest.current.onTap?.();
          return;
        }
        latest.current.onEnd(gesture.dx, false);
      },
      onPanResponderTerminate: (_, gesture) => latest.current.onEnd(gesture.dx, true),
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;
  return (
    <View {...(enabled ? responder.panHandlers : {})} style={style} accessibilityLabel={accessibilityLabel}>
      {children}
    </View>
  );
}

type ResourceBar = { id: string; phase: Phase | null; start: number; end: number; status?: string; quantity?: number; note?: string | null };
type ResourceRow = {
  id: string;
  /** Pracownik (`employees.id`) albo auto z floty (`vehicles.id`) — do kontekstu dnia. */
  refId: string | null;
  kind: 'employee' | 'vehicle' | 'equipment';
  name: string;
  sublabel: string | null;
  avatarUrl?: string | null;
  avatarMetadata?: unknown;
  mine: boolean;
  bars: ResourceBar[];
};

export default function PhaseTimelineBoard({
  data,
  phases: visiblePhases,
  myPhaseIds,
  currentEmployeeId,
  canEdit,
  onSaved,
  onEditPhase,
  onDeletePhase,
  onPhaseResources,
  context = null,
  onOpenEvent,
}: {
  data: TimelineData;
  /** Fazy po filtrze „Moje fazy”. */
  phases: Phase[];
  myPhaseIds: Set<string>;
  currentEmployeeId: string | null;
  canEdit: boolean;
  /** Po zapisie zmian — odświeżenie harmonogramu. */
  onSaved: () => void;
  /** „Edytuj fazę” w panelu fazy (osoby z edycją eventu). */
  onEditPhase?: (phase: Phase) => void;
  /** „Usuń fazę” w panelu fazy (z potwierdzeniem w zakładce). */
  onDeletePhase?: (phase: Phase) => void;
  /** „Osoby i auta” w panelu fazy — przypisania osób i aut, godziny pracy (osoby z edycją eventu). */
  onPhaseResources?: (phase: Phase) => void;
  /** Kontekst dnia (inne eventy tego dnia, zajęcia ludzi i aut poza eventem); null — wyłączony. */
  context?: ScheduleContext | null;
  /** Otwarcie innego eventu (tor albo pasek zajęcia). */
  onOpenEvent?: (eventId: string) => void;
}) {
  const contentWidth = useContentWidth();
  const { tablet } = useTabletLayout();
  const labelWidth = tablet ? LABEL_WIDTH.tablet : LABEL_WIDTH.phone;
  const [zoom, setZoom] = useState<Zoom>('hours');
  const [showWarehouse, setShowWarehouse] = useState(true);
  const [rowHeight, setRowHeight] = useState(44);
  const [viewport, setViewport] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedBar, setSelectedBar] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { start: number; end: number }>>({});
  const [preview, setPreview] = useState<{ id: string; start: number; end: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sidePanel = contentWidth >= 1000;

  useEffect(() => () => {
    if (messageTimer.current) clearTimeout(messageTimer.current);
  }, []);

  // Faza usunięta (tu albo w CRM) — jej niezapisana zmiana na osi przepada.
  useEffect(() => {
    const ids = new Set(data.phases.map((phase) => phase.id));
    setDrafts((current) => {
      const stale = Object.keys(current).filter((id) => !ids.has(id));
      if (!stale.length) return current;
      const next = { ...current };
      stale.forEach((id) => delete next[id]);
      return next;
    });
  }, [data.phases]);

  const notify = (text: string, error = false) => {
    if (messageTimer.current) clearTimeout(messageTimer.current);
    setMessage({ text, error });
    messageTimer.current = setTimeout(() => setMessage(null), error ? 6000 : 3000);
  };

  // Fazy z godzinami (zmiany robocze nałożone), po przełączniku załadunku i rozładunku.
  const phases = useMemo(
    () =>
      visiblePhases
        .map((phase) => {
          const draft = drafts[phase.id];
          return draft ? { ...phase, start: new Date(draft.start).toISOString(), end: new Date(draft.end).toISOString() } : phase;
        })
        .filter((phase) => parse(phase.start) != null && parse(phase.end) != null),
    [visiblePhases, drafts],
  );
  const shownPhases = phases.filter((phase) => showWarehouse || !phase.warehouse);
  const phaseById = useMemo(() => new Map(phases.map((phase) => [phase.id, phase])), [phases]);
  const agenda = data.agenda ? { start: parse(data.agenda.start), end: parse(data.agenda.end) } : null;

  // Granice osi: fazy, auta w fazach, dostępność aut z logistyki i termin eventu ± 15 min (jak CRM).
  const bounds = useMemo(() => {
    const times: number[] = [];
    for (const phase of phases) times.push(parse(phase.start)!, parse(phase.end)!);
    for (const vehicle of data.vehicles) for (const value of [vehicle.start, vehicle.end]) { const time = parse(value); if (time != null) times.push(time); }
    for (const vehicle of data.eventVehicles) for (const value of [vehicle.availableFrom, vehicle.availableUntil]) { const time = parse(value); if (time != null) times.push(time); }
    if (agenda?.start != null) times.push(agenda.start);
    if (agenda?.end != null) times.push(agenda.end);
    const extra = context ? contextRange(context) : null;
    if (times.length && extra) times.push(extra.start, extra.end);
    if (!times.length) return { start: Date.now(), end: Date.now() + HOUR_MS };
    return { start: Math.min(...times) - 15 * MINUTE_MS, end: Math.max(...times) + 15 * MINUTE_MS };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phases, data.vehicles, data.eventVehicles, data.agenda, context]);

  const available = Math.max(240, (viewport || contentWidth - labelWidth - spacing.md * 2) - 16);
  const hours = Math.max(1, (bounds.end - bounds.start) / HOUR_MS);
  const width = zoom === 'all' ? Math.max(600, available) : Math.max(1200, Math.ceil(hours * (zoom === 'hours' ? 72 : 192)));
  const scale: Scale = { start: bounds.start, end: bounds.end, width };
  const ticks = markers(scale, zoom);
  const now = Date.now();
  const nowX = now >= scale.start && now <= scale.end ? xOf(scale, now) : null;

  const rangeOf = (phase: Phase) =>
    preview?.id === phase.id ? { start: preview.start, end: preview.end } : { start: parse(phase.start)!, end: parse(phase.end)! };

  // Nakładające się fazy (ostrzeżenie i czerwone fragmenty) i tory, żeby nakładające się fazy dało się dotknąć.
  const conflicts = useMemo(() => {
    const result = new Set<string>();
    for (const phase of phases) {
      const start = parse(phase.start)!;
      const end = parse(phase.end)!;
      if (phases.some((other) => other.id !== phase.id && start < parse(other.end)! && end > parse(other.start)!)) result.add(phase.id);
    }
    return result;
  }, [phases]);
  const lanes = useMemo(() => {
    const sorted = [...shownPhases].sort((a, b) => parse(a.start)! - parse(b.start)! || parse(b.end)! - parse(a.end)!);
    const ends: number[] = [];
    const lane = new Map<string, number>();
    for (const phase of sorted) {
      const start = parse(phase.start)!;
      let index = ends.findIndex((end) => end <= start);
      if (index < 0) { index = ends.length; ends.push(parse(phase.end)!); } else ends[index] = parse(phase.end)!;
      lane.set(phase.id, index);
    }
    return { lane, count: Math.max(1, ends.length) };
  }, [shownPhases]);
  const phaseLaneHeight = PHASE_PAD * 2 + lanes.count * PHASE_BAR + (lanes.count - 1) * PHASE_GAP;

  // Zasoby (`ResourceTimeline`): pracownicy z zespołu i z przypisań, pojazdy, sprzęt — paski w kolorze fazy.
  const resources = useMemo<ResourceRow[]>(() => {
    const visible = new Set(shownPhases.map((phase) => phase.id));
    const barTimes = (phase: Phase, start: string | null, end: string | null) => ({
      start: parse(start) ?? parse(phase.start)!,
      end: parse(end) ?? parse(phase.end)!,
    });
    const people = new Map<string, ResourceRow>();
    for (const member of data.team) {
      people.set(member.employeeId, {
        id: `employee:${member.employeeId}`, refId: member.employeeId, kind: 'employee', name: member.name, sublabel: null,
        avatarUrl: member.avatarUrl, avatarMetadata: member.avatarMetadata, mine: member.employeeId === currentEmployeeId, bars: [],
      });
    }
    for (const person of data.people) {
      const phase = phaseById.get(person.phaseId);
      let row = people.get(person.employeeId);
      if (!row) {
        row = {
          id: `employee:${person.employeeId}`, refId: person.employeeId, kind: 'employee', name: person.name, sublabel: null,
          avatarUrl: person.avatarUrl, avatarMetadata: person.avatarMetadata, mine: person.employeeId === currentEmployeeId, bars: [],
        };
        people.set(person.employeeId, row);
      }
      if (person.role && !row.sublabel) row.sublabel = person.role;
      if (!phase || !visible.has(phase.id)) continue;
      row.bars.push({ id: person.id, phase, ...barTimes(phase, person.assignmentStart, person.assignmentEnd), status: person.status });
    }
    const vehicles = new Map<string, ResourceRow>();
    for (const vehicle of data.vehicles) {
      const key = vehicle.vehicleId ?? `phase-vehicle:${vehicle.id}`;
      const phase = phaseById.get(vehicle.phaseId);
      let row = vehicles.get(key);
      if (!row) {
        row = { id: `vehicle:${key}`, refId: vehicle.vehicleId, kind: 'vehicle', name: vehicle.name, sublabel: null, mine: false, bars: [] };
        vehicles.set(key, row);
      }
      if (vehicle.driver && !(row.sublabel || '').includes(vehicle.driver)) row.sublabel = row.sublabel ? `${row.sublabel}, ${vehicle.driver}` : `Kierowca: ${vehicle.driver}`;
      if (vehicle.driverId && vehicle.driverId === currentEmployeeId) row.mine = true;
      if (!phase || !visible.has(phase.id)) continue;
      row.bars.push({ id: vehicle.id, phase, ...barTimes(phase, vehicle.start, vehicle.end), note: vehicle.purpose });
    }
    // Auto w kilku fazach — jeden ciągły pasek od pierwszej do ostatniej (jak CRM); bez faz — dostępność z logistyki.
    const vehicleRows: ResourceRow[] = [];
    vehicles.forEach((row) => {
      if (row.bars.length > 1) {
        const first = [...row.bars].sort((a, b) => a.start - b.start)[0];
        row.bars = [{ id: `${row.id}:continuous`, phase: first.phase, start: Math.min(...row.bars.map((bar) => bar.start)), end: Math.max(...row.bars.map((bar) => bar.end)) }];
      }
      vehicleRows.push(row);
    });
    for (const vehicle of data.eventVehicles) {
      if (vehicle.vehicleId && vehicles.has(vehicle.vehicleId)) continue;
      const start = parse(vehicle.availableFrom);
      const end = parse(vehicle.availableUntil);
      if (start == null || end == null || end <= start) continue;
      vehicleRows.push({
        id: `event-vehicle:${vehicle.id}`, refId: vehicle.vehicleId, kind: 'vehicle', name: vehicle.name, sublabel: 'Dostępność z logistyki', mine: false,
        bars: [{ id: `event-vehicle:${vehicle.id}`, phase: null, start, end }],
      });
    }
    const equipment = new Map<string, ResourceRow>();
    for (const item of data.equipment) {
      const phase = phaseById.get(item.phaseId);
      if (!phase || !visible.has(phase.id)) continue;
      let row = equipment.get(item.itemKey);
      if (!row) {
        row = { id: `equipment:${item.itemKey}`, refId: null, kind: 'equipment', name: item.name, sublabel: null, mine: false, bars: [] };
        equipment.set(item.itemKey, row);
      }
      row.bars.push({ id: item.id, phase, ...barTimes(phase, item.start, item.end), quantity: item.quantity });
    }
    const byStart = (bars: ResourceBar[]) => bars.sort((a, b) => a.start - b.start);
    return [
      ...Array.from(people.values()).map((row) => ({ ...row, bars: byStart(row.bars) })),
      ...vehicleRows,
      ...Array.from(equipment.values())
        .map((row) => ({ ...row, bars: byStart(row.bars) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    ];
  }, [data, shownPhases, phaseById, currentEmployeeId]);

  const ordered = [...shownPhases].sort((a, b) => parse(a.start)! - parse(b.start)!);
  const selected = selectedId ? phaseById.get(selectedId) ?? null : null;
  const selectedIndex = selected ? ordered.findIndex((phase) => phase.id === selected.id) : -1;
  const draftCount = Object.keys(drafts).length;

  const select = (phaseId: string | null, barId: string | null = null) => {
    setSelectedId(phaseId);
    setSelectedBar(barId);
  };

  const changeZoom = (direction: -1 | 1) => {
    const index = ZOOMS.findIndex((item) => item.id === zoom);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index + direction))];
    if (next.id !== zoom) setZoom(next.id);
  };

  const dragFor = (phase: Phase, mode: DragMode) => ({
    onDrag: (dx: number) => {
      const base = { start: parse(phase.start)!, end: parse(phase.end)! };
      setPreview({ id: phase.id, ...dragged(mode, base.start, base.end, dx, scale, zoom) });
    },
    onEnd: (dx: number, cancelled: boolean) => {
      const base = { start: parse(phase.start)!, end: parse(phase.end)! };
      setPreview(null);
      if (cancelled) return;
      const next = dragged(mode, base.start, base.end, dx, scale, zoom);
      if (next.start === base.start && next.end === base.end) return;
      const original = data.phases.find((item) => item.id === phase.id);
      const unchanged = original && parse(original.start) === next.start && parse(original.end) === next.end;
      setDrafts((current) => {
        const copy = { ...current };
        if (unchanged) delete copy[phase.id];
        else copy[phase.id] = next;
        return copy;
      });
    },
  });

  const save = async () => {
    if (saving || !draftCount) return;
    setSaving(true);
    try {
      for (const [id, range] of Object.entries(drafts)) {
        const { data: updated, error } = await supabase
          .from('event_phases')
          .update({ start_time: new Date(range.start).toISOString(), end_time: new Date(range.end).toISOString() })
          .eq('id', id)
          .select('id');
        if (error) throw error;
        if (!updated?.length) throw new Error('Nie masz uprawnień do zmiany tej fazy.');
      }
      setDrafts({});
      setEditing(false);
      notify('Zmiany zapisane pomyślnie');
      onSaved();
    } catch (error: any) {
      notify(error?.message || 'Błąd podczas zapisywania zmian', true);
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDrafts({});
    setPreview(null);
    notify('Zmiany odrzucone');
  };

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && Math.abs(next - viewport) > 1) setViewport(next);
  };

  // ── Oś: podziałka, agenda, „Teraz” ──────────────────────────────────────────────────────────────────────────────
  // Jedna podziałka pod całą osią (od osi do zasobów) i linia „Teraz” nad paskami — jak `TimelineGridLayer` w CRM.
  const gridLayer = (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {ticks.map((tick) => (
        <View key={tick} style={[styles.gridLine, { left: xOf(scale, tick) }]} />
      ))}
    </View>
  );
  const nowLayer = nowX != null ? (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.nowLine, { left: nowX }]} />
    </View>
  ) : null;

  const axis = (
    <View style={[styles.axis, { width }]}>
      {agenda?.start != null && agenda.end != null && agenda.end > agenda.start ? (
        <View style={[styles.agenda, { left: xOf(scale, agenda.start), width: Math.max(2, xOf(scale, agenda.end) - xOf(scale, agenda.start)) }]}
          accessibilityLabel={`Agenda eventu: ${rangeLabel(agenda.start, agenda.end)}`}>
          <Text style={styles.agendaText} numberOfLines={1}>Agenda</Text>
        </View>
      ) : null}
      {ticks.map((tick) => (
        <View key={tick} style={[styles.tick, { left: xOf(scale, tick) }]}>
          <Text style={styles.tickText} numberOfLines={1}>{markerLabel(tick, scale, zoom)}</Text>
        </View>
      ))}
      {nowX != null ? (
        <View style={[styles.nowBadge, { left: Math.max(0, nowX - 18) }]}>
          <Text style={styles.nowText}>Teraz</Text>
        </View>
      ) : null}
    </View>
  );

  // ── Fazy ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const phaseBar = (phase: Phase) => {
    const { start, end } = rangeOf(phase);
    const x = Math.max(0, xOf(scale, Math.max(start, scale.start)));
    const barWidth = Math.max(12, Math.min(width - x, xOf(scale, Math.min(end, scale.end)) - x));
    const color = phaseColor(phase);
    const active = selected?.id === phase.id;
    const mine = myPhaseIds.has(phase.id);
    const conflict = conflicts.has(phase.id);
    const top = PHASE_PAD + (lanes.lane.get(phase.id) ?? 0) * (PHASE_BAR + PHASE_GAP);
    const total = Math.max(1, end - start);
    const overlaps = shownPhases.filter((other) => other.id !== phase.id && start < parse(other.end)! && end > parse(other.start)!);
    const drafted = Boolean(drafts[phase.id]);
    const content = (
      <>
        <View style={[styles.phaseFill, { backgroundColor: withOpacity(color, active ? 0.32 : 0.16) }]} />
        <View style={[styles.phaseStripe, { backgroundColor: color }]} />
        {overlaps.map((other) => {
          const from = Math.max(start, parse(other.start)!);
          const to = Math.min(end, parse(other.end)!);
          if (to <= from) return null;
          return (
            <View key={other.id} pointerEvents="none"
              style={[styles.overlap, { left: (barWidth * (from - start)) / total, width: (barWidth * (to - from)) / total }]} />
          );
        })}
        <View style={styles.phaseText} pointerEvents="none">
          <View style={styles.phaseTitleRow}>
            <Text style={styles.phaseName} numberOfLines={1}>{phase.name}</Text>
            {conflict ? <Feather name="alert-triangle" size={13} color="#f87171" /> : null}
            {drafted ? <Feather name="edit-2" size={12} color={colors.primary.gold} /> : null}
          </View>
          <Text style={styles.phaseTime} numberOfLines={1}>
            {barTime(start, zoom)} - {barTime(end, zoom)}
            <Text style={styles.phaseDuration}>  ({duration(start, end)})</Text>
          </Text>
        </View>
      </>
    );
    const frame: StyleProp<ViewStyle> = [
      styles.phaseBar,
      { left: x, top, width: barWidth },
      mine && styles.phaseMine,
      active && styles.phaseActive,
    ];
    const label = `${phase.name}, ${rangeLabel(start, end)}, ${duration(start, end)}${conflict ? ', nakłada się z inną fazą' : ''}`;
    if (editing && canEdit) {
      return (
        <DragArea key={phase.id} enabled {...dragFor(phase, 'move')} onTap={() => select(phase.id)} style={frame} accessibilityLabel={label}>
          {content}
          <DragArea enabled {...dragFor(phase, 'start')} style={[styles.handle, styles.handleStart, { backgroundColor: withOpacity(color, 0.5) }]}
            accessibilityLabel={`Początek fazy ${phase.name}`}>
            <View style={styles.handleGrip} />
          </DragArea>
          <DragArea enabled {...dragFor(phase, 'end')} style={[styles.handle, styles.handleEnd, { backgroundColor: withOpacity(color, 0.5) }]}
            accessibilityLabel={`Koniec fazy ${phase.name}`}>
            <View style={styles.handleGrip} />
          </DragArea>
        </DragArea>
      );
    }
    return (
      <TouchableOpacity key={phase.id} activeOpacity={0.85} onPress={() => select(active ? null : phase.id)} style={frame}
        accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={label}>
        {content}
      </TouchableOpacity>
    );
  };

  // ── Zasoby ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const overlapsOf = (row: ResourceRow) => {
    const result: Array<{ from: number; to: number }> = [];
    for (let i = 0; i < row.bars.length; i += 1) {
      for (let j = i + 1; j < row.bars.length; j += 1) {
        const from = Math.max(row.bars[i].start, row.bars[j].start);
        const to = Math.min(row.bars[i].end, row.bars[j].end);
        if (to > from) result.push({ from, to });
      }
    }
    return result;
  };

  // ── Kontekst dnia ───────────────────────────────────────────────────────────────────────────────────────────────
  const contextLanes = context?.events ?? [];
  const personName = (id: string) =>
    data.team.find((member) => member.employeeId === id)?.name ?? data.people.find((person) => person.employeeId === id)?.name;
  const vehicleName = (id: string) =>
    data.eventVehicles.find((vehicle) => vehicle.vehicleId === id)?.name ?? data.vehicles.find((vehicle) => vehicle.vehicleId === id)?.name;
  const spanX = (start: number, end: number) => {
    if (end <= scale.start || start >= scale.end) return null;
    const x = Math.max(0, xOf(scale, Math.max(start, scale.start)));
    return { x, width: Math.max(6, Math.min(width - x, xOf(scale, Math.min(end, scale.end)) - x)) };
  };

  const laneLabel = (event: ScheduleContextEvent) => {
    const meta = [event.samePlace ? 'To samo miejsce' : null, laneMeta(event, personName, vehicleName) || null].filter(Boolean).join(' · ');
    return (
      <TouchableOpacity key={event.id} disabled={!event.visible || !onOpenEvent} onPress={() => onOpenEvent?.(event.id)}
        style={[styles.labelCell, styles.laneCell, { height: LANE }]} accessibilityRole={event.visible && onOpenEvent ? 'button' : 'text'}
        accessibilityLabel={`Inny event tego dnia: ${contextEventName(event)}${meta ? `, ${meta}` : ''}`}
        accessibilityHint={event.visible && onOpenEvent ? 'Otwiera ten event' : undefined}>
        <View style={[styles.laneDot, event.samePlace && styles.laneDotPlace]}>
          <Feather name={event.samePlace ? 'map-pin' : 'layers'} size={11} color={event.samePlace ? colors.primary.gold : colors.text.tertiary} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.laneName, !event.visible && styles.laneMuted]} numberOfLines={1}>{contextEventName(event)}</Text>
          {meta ? <Text style={styles.labelSub} numberOfLines={1}>{meta}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  };

  const laneRow = (event: ScheduleContextEvent) => {
    // Przerywane tło — cały termin innego eventu; na nim jego fazy.
    const span = spanX(event.start, event.end);
    return (
    <View key={event.id} style={[styles.contextLane, { width, height: LANE }]}>
      {span ? <View pointerEvents="none" style={[styles.laneSpan, { left: span.x, width: span.width, height: LANE - 4 }]} /> : null}
      {laneBars(event).map((bar) => {
        const place = spanX(bar.start, bar.end);
        if (!place) return null;
        const color = event.visible ? bar.color || GHOST.event : GHOST.event;
        const label = `${event.visible ? bar.name || 'Termin eventu' : 'Zajęte'} · ${scheduleRangeText(bar.start, bar.end)}`;
        return (
          <TouchableOpacity key={bar.id} disabled={!event.visible || !onOpenEvent} onPress={() => onOpenEvent?.(event.id)}
            style={[styles.ghostBar, {
              left: place.x, width: place.width, top: 4, height: LANE - 8,
              backgroundColor: event.visible ? withOpacity(color, 0.22) : 'rgba(255,255,255,0.07)',
              borderColor: withOpacity(color, 0.6), borderStyle: event.phases.length ? 'solid' : 'dashed',
            }]}
            accessibilityRole={event.visible && onOpenEvent ? 'button' : 'text'}
            accessibilityLabel={`${contextEventName(event)}: ${label}`}>
            {place.width >= 40 ? <Text style={styles.ghostText} numberOfLines={1}>{label}</Text> : null}
          </TouchableOpacity>
        );
      })}
    </View>
    );
  };

  type RowGhost = {
    key: string; start: number; end: number; title: string; detail: string; color: string; loose: boolean; masked: boolean; eventId: string | null;
  };
  const rowContext = (row: ResourceRow): { ghosts: RowGhost[]; issues: ScheduleIssue[] } => {
    if (!context || !row.refId || row.kind === 'equipment') return { ghosts: [], issues: [] };
    const refId = row.refId;
    const own = row.bars.map((bar) => ({ start: bar.start, end: bar.end }));
    if (row.kind === 'vehicle') {
      return {
        ghosts: context.vehicles.filter((item) => item.vehicleId === refId).map((item) => {
          const label = vehicleBusyLabel(item, context);
          return {
            key: item.key, start: item.start, end: item.end, title: label.title, detail: label.detail, color: GHOST.event,
            loose: item.kind === 'team', masked: !item.detailed, eventId: item.detailed ? item.eventId : null,
          };
        }),
        issues: vehicleIssues(refId, own, context),
      };
    }
    return {
      ghosts: context.people.filter((item) => item.employeeId === refId).map((item) => {
        const isEvent = item.kind === 'phase' || item.kind === 'team';
        const label = busyLabel(item, context);
        return {
          key: item.key, start: item.start, end: item.end, title: label.title, detail: label.detail,
          color: item.kind === 'meeting' ? GHOST.meeting : item.kind === 'absence' ? GHOST.absence : GHOST.event,
          loose: item.kind === 'team', masked: isEvent && !item.detailed, eventId: isEvent && item.detailed ? item.eventId : null,
        };
      }),
      issues: personIssues(refId, own, context),
    };
  };

  const extras = new Map<string, { ghosts: RowGhost[]; issues: ScheduleIssue[] }>(resources.map((row) => [row.id, rowContext(row)] as const));

  // Wiersz „↳”: zajęcia osoby albo auta poza tym eventem i kolizje w dokładnych godzinach (jak `ScheduleRowContext` w CRM).
  const subRow = (row: ResourceRow, extra: { ghosts: RowGhost[]; issues: ScheduleIssue[] }) => (
    <View style={[styles.subRow, { width, height: SUBROW }]}>
      {extra.ghosts.map((ghost) => {
        const place = spanX(ghost.start, ghost.end);
        if (!place) return null;
        const open = Boolean(ghost.eventId && !ghost.masked && onOpenEvent);
        return (
          <TouchableOpacity key={ghost.key} disabled={!open} onPress={() => ghost.eventId && onOpenEvent?.(ghost.eventId)}
            style={[styles.subGhost, {
              left: place.x, width: place.width,
              backgroundColor: ghost.masked ? 'rgba(255,255,255,0.07)' : withOpacity(ghost.color, 0.16),
              borderColor: withOpacity(ghost.color, 0.55), borderStyle: ghost.loose ? 'dashed' : 'solid',
            }]}
            accessibilityRole={open ? 'button' : 'text'}
            accessibilityLabel={`${row.name}, poza tym eventem: ${ghost.title}, ${ghost.detail}`}
            accessibilityHint={open ? 'Otwiera ten event' : undefined}>
            {place.width >= 28 ? (
              <Text style={styles.subGhostText} numberOfLines={1}>
                <Text style={styles.subArrow}>↳ </Text>
                {ghost.title}
                <Text style={styles.subDetail}>{`  ${ghost.detail}`}</Text>
              </Text>
            ) : null}
          </TouchableOpacity>
        );
      })}
      {extra.issues.flatMap((issue) =>
        issue.ranges.map((range, index) => {
          const place = spanX(range.start, range.end);
          if (!place) return null;
          const color = SEVERITY[issue.severity];
          return (
            <View key={`${issue.key}:${index}`} pointerEvents="none" accessibilityLabel={index === 0 ? issue.message : undefined}
              style={[styles.subIssue, { left: place.x, width: Math.max(3, place.width), borderColor: color, backgroundColor: withOpacity(color, 0.28) }]} />
          );
        }),
      )}
      {extra.issues.map((issue) => {
        const first = issue.ranges[0];
        const place = first ? spanX(first.start, first.end) : null;
        if (!place) return null;
        return (
          <View key={`${issue.key}:badge`} pointerEvents="none" style={[styles.subBadge, { left: place.x + 2, backgroundColor: SEVERITY[issue.severity] }]}>
            <Feather name={issue.severity === 'travel' ? 'navigation' : 'alert-triangle'} size={9} color="#ffffff" />
            <Text style={styles.subBadgeText} numberOfLines={1}>{issueBadge(issue)}</Text>
          </View>
        );
      })}
    </View>
  );

  const resourceLane = (row: ResourceRow) => {
    const extra = extras.get(row.id) ?? { ghosts: [], issues: [] };
    return (
    <React.Fragment key={row.id}>
    <View style={[styles.resourceLane, { width, height: rowHeight }, row.mine && styles.resourceMine]}>
      {row.kind === 'employee' && !row.bars.length ? (
        <View style={styles.noHours} pointerEvents="none">
          <Text style={styles.noHoursText}>Bez ustalonych godzin</Text>
        </View>
      ) : null}
      {row.kind === 'employee'
        ? overlapsOf(row).map((overlap, index) => (
            <View key={`overlap-${index}`} pointerEvents="none"
              style={[styles.resourceOverlap, { left: xOf(scale, overlap.from), width: Math.max(2, xOf(scale, overlap.to) - xOf(scale, overlap.from)), height: rowHeight }]} />
          ))
        : null}
      {row.bars.map((bar) => {
        const x = Math.max(0, xOf(scale, Math.max(bar.start, scale.start)));
        const barWidth = Math.max(8, Math.min(width - x, xOf(scale, Math.min(bar.end, scale.end)) - x));
        const color = bar.phase ? phaseColor(bar.phase) : '#3b82f6';
        const active = selectedBar === bar.id;
        const text = [
          bar.phase?.name,
          bar.quantity ? `× ${bar.quantity}` : null,
          `${clock(bar.start)}–${clock(bar.end)}`,
        ].filter(Boolean).join(' · ');
        return (
          <TouchableOpacity key={bar.id} activeOpacity={0.8} disabled={!bar.phase}
            onPress={() => (active ? select(null) : select(bar.phase?.id ?? null, bar.id))}
            style={[styles.resourceBar, { left: x, width: barWidth, height: rowHeight - 6, backgroundColor: withOpacity(color, 0.28), borderColor: withOpacity(color, active ? 1 : 0.55) },
              active && styles.resourceBarActive]}
            accessibilityRole="button"
            accessibilityLabel={`${row.name}: ${text}${bar.status && bar.status !== 'accepted' ? `, ${STATUS_LABELS[bar.status] || bar.status}` : ''}`}>
            {row.kind === 'employee' && rowHeight >= 44 && barWidth >= 60 ? (
              <EmployeeAvatar avatarUrl={row.avatarUrl ?? null} avatarMetadata={(row.avatarMetadata as any) ?? null} employeeName={row.name} size={Math.min(26, rowHeight - 14)} />
            ) : null}
            {barWidth >= 34 ? <Text style={styles.resourceText} numberOfLines={1}>{text}</Text> : null}
            {bar.status === 'pending' ? <Feather name="clock" size={11} color="#facc15" /> : null}
            {bar.status === 'rejected' ? <Feather name="x-circle" size={11} color="#f87171" /> : null}
          </TouchableOpacity>
        );
      })}
      {/* Cienka linia pod godzinami, które kolidują z zajęciami poza eventem (szczegóły w wierszu „↳”). */}
      {extra.issues.flatMap((issue) =>
        issue.ranges.map((range, index) => {
          const place = spanX(range.start, range.end);
          if (!place) return null;
          return (
            <View key={`${issue.key}:mark:${index}`} pointerEvents="none"
              style={[styles.issueLine, { left: place.x, width: Math.max(3, place.width), top: rowHeight - 4, backgroundColor: SEVERITY[issue.severity] }]} />
          );
        }),
      )}
    </View>
    {extra.ghosts.length ? subRow(row, extra) : null}
    </React.Fragment>
    );
  };

  const resourceLabel = (row: ResourceRow) => (
    <React.Fragment key={row.id}>
    <View style={[styles.labelCell, { height: rowHeight }, row.mine && styles.resourceMine]}>
      {row.kind === 'employee' ? (
        <EmployeeAvatar avatarUrl={row.avatarUrl ?? null} avatarMetadata={(row.avatarMetadata as any) ?? null} employeeName={row.name} size={Math.min(28, rowHeight - 8)} />
      ) : (
        <View style={[styles.iconCircle, { width: Math.min(28, rowHeight - 8), height: Math.min(28, rowHeight - 8) }]}>
          <Feather name={row.kind === 'vehicle' ? 'truck' : 'package'} size={13} color={colors.primary.gold} />
        </View>
      )}
      <View style={styles.flex}>
        <Text style={[styles.labelText, row.mine && styles.mineText]} numberOfLines={1}>{row.name}{row.mine ? ' (Ty)' : ''}</Text>
        {row.sublabel && rowHeight >= 40 ? <Text style={styles.labelSub} numberOfLines={1}>{row.sublabel}</Text> : null}
      </View>
    </View>
    {(extras.get(row.id)?.ghosts.length ?? 0) > 0 ? (
      <View style={[styles.labelCell, styles.subLabel, { height: SUBROW }]}>
        <Text style={styles.subLabelText} numberOfLines={1}>↳ poza tym eventem</Text>
      </View>
    ) : null}
    </React.Fragment>
  );

  // ── Panel fazy ──────────────────────────────────────────────────────────────────────────────────────────────────
  const panel = selected ? (() => {
    const { start, end } = rangeOf(selected);
    const people = data.people.filter((person) => person.phaseId === selected.id);
    const vehicles = data.vehicles.filter((vehicle) => vehicle.phaseId === selected.id);
    const equipment = data.equipment.filter((item) => item.phaseId === selected.id);
    return (
      <View style={[styles.panel, sidePanel && styles.panelSide]} accessibilityLiveRegion="polite">
        <View style={[styles.panelStripe, { backgroundColor: phaseColor(selected) }]} />
        <ScrollView style={[styles.flex, { maxHeight: sidePanel ? 640 : 460 }]} contentContainerStyle={styles.panelBody} nestedScrollEnabled>
          <View style={styles.panelHead}>
            <View style={styles.flex}>
              <Text style={styles.panelTitle}>{selected.name}</Text>
              {selected.typeName ? <Text style={styles.labelSub}>{selected.typeName}</Text> : null}
            </View>
            <TouchableOpacity onPress={() => select(ordered[selectedIndex - 1]?.id ?? null)} disabled={selectedIndex <= 0}
              style={[styles.panelIcon, selectedIndex <= 0 && styles.disabled]} accessibilityRole="button" accessibilityLabel="Poprzednia faza">
              <Feather name="chevron-left" size={18} color={colors.text.primary} />
            </TouchableOpacity>
            <Text style={styles.panelCount}>{selectedIndex + 1}/{ordered.length}</Text>
            <TouchableOpacity onPress={() => select(ordered[selectedIndex + 1]?.id ?? null)} disabled={selectedIndex < 0 || selectedIndex >= ordered.length - 1}
              style={[styles.panelIcon, (selectedIndex < 0 || selectedIndex >= ordered.length - 1) && styles.disabled]} accessibilityRole="button" accessibilityLabel="Następna faza">
              <Feather name="chevron-right" size={18} color={colors.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => select(null)} style={styles.panelIcon} accessibilityRole="button" accessibilityLabel="Zamknij panel fazy">
              <Feather name="x" size={18} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          {myPhaseIds.has(selected.id) ? <View style={styles.mineBadge}><Text style={styles.mineBadgeText}>Twoja faza</Text></View> : null}
          <View style={styles.fact}>
            <Feather name="clock" size={14} color={colors.primary.gold} />
            <Text style={styles.factText}>{rangeLabel(start, end)} · {duration(start, end)}</Text>
          </View>
          {conflicts.has(selected.id) ? (
            <View style={styles.fact}>
              <Feather name="alert-triangle" size={14} color="#f87171" />
              <Text style={[styles.factText, { color: '#f87171' }]}>Faza nakłada się z inną fazą.</Text>
            </View>
          ) : null}
          {drafts[selected.id] ? (
            <View style={styles.fact}>
              <Feather name="edit-2" size={14} color={colors.primary.gold} />
              <Text style={styles.factText}>Zmieniony czas — niezapisany.</Text>
            </View>
          ) : null}
          {canEdit && (onEditPhase || onDeletePhase || onPhaseResources) ? (
            <View style={styles.panelActions}>
              {onPhaseResources ? (
                <TouchableOpacity onPress={() => { const original = data.phases.find((item) => item.id === selected.id); if (original) onPhaseResources(original); }}
                  style={styles.toolButton} accessibilityRole="button">
                  <Feather name="users" size={14} color={colors.primary.gold} />
                  <Text style={styles.toolButtonText}>Osoby i auta</Text>
                </TouchableOpacity>
              ) : null}
              {onEditPhase ? (
                <TouchableOpacity onPress={() => { const original = data.phases.find((item) => item.id === selected.id); if (original) onEditPhase(original); }}
                  disabled={Boolean(drafts[selected.id])} style={[styles.toolButton, drafts[selected.id] && styles.disabled]} accessibilityRole="button"
                  accessibilityHint={drafts[selected.id] ? 'Najpierw zapisz albo odrzuć zmiany na osi' : undefined}>
                  <Feather name="edit-2" size={14} color={colors.primary.gold} />
                  <Text style={styles.toolButtonText}>Edytuj fazę</Text>
                </TouchableOpacity>
              ) : null}
              {onDeletePhase ? (
                <TouchableOpacity onPress={() => { const original = data.phases.find((item) => item.id === selected.id); if (original) onDeletePhase(original); }}
                  style={[styles.toolButton, styles.deleteButton]} accessibilityRole="button">
                  <Feather name="trash-2" size={14} color={colors.status.error} />
                  <Text style={[styles.toolButtonText, { color: colors.status.error }]}>Usuń fazę</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          {canEdit && drafts[selected.id] ? <Text style={styles.labelSub}>Edycja okna fazy — po zapisaniu albo odrzuceniu zmian na osi.</Text> : null}
          {selected.description ? <Text style={styles.panelText}>{selected.description}</Text> : null}
          {selected.notes ? <Text style={[styles.panelText, styles.notes]}>{selected.notes}</Text> : null}

          <Text style={styles.panelSection}>Zespół ({people.length})</Text>
          {people.length ? people.map((person) => {
            const isMe = person.employeeId === currentEmployeeId;
            const own = parse(person.workStart);
            const ownEnd = parse(person.workEnd);
            const differs = own != null && ownEnd != null && (own !== start || ownEnd !== end);
            return (
              <View key={person.id} style={[styles.panelLine, selectedBar === person.id && styles.panelLineActive]}>
                <EmployeeAvatar avatarUrl={person.avatarUrl} avatarMetadata={(person.avatarMetadata as any) ?? null} employeeName={person.name} size={26} />
                <View style={styles.flex}>
                  <Text style={[styles.lineText, isMe && styles.mineText]}>{person.name}{isMe ? ' (Ty)' : ''}{person.role ? <Text style={styles.labelSub}>{` · ${person.role}`}</Text> : null}</Text>
                  {differs ? <Text style={styles.labelSub}>Praca: {rangeLabel(own!, ownEnd!)}</Text> : null}
                </View>
                {person.status !== 'accepted' ? (
                  <Text style={[styles.status, person.status === 'rejected' && { color: colors.status.error }]}>{STATUS_LABELS[person.status] || person.status}</Text>
                ) : null}
              </View>
            );
          }) : <Text style={styles.labelSub}>Nikt nie jest przypisany do tej fazy.</Text>}

          {vehicles.length ? <Text style={styles.panelSection}>Auta ({vehicles.length})</Text> : null}
          {vehicles.map((vehicle) => (
            <View key={vehicle.id} style={[styles.panelLine, selectedBar === vehicle.id && styles.panelLineActive]}>
              <Feather name="truck" size={14} color={vehicle.driverId === currentEmployeeId ? colors.primary.gold : colors.text.tertiary} />
              <View style={styles.flex}>
                <Text style={styles.lineText}>{vehicle.name}</Text>
                <Text style={[styles.labelSub, vehicle.driverId === currentEmployeeId && styles.mineText]}>
                  Kierowca: {vehicle.driver || 'nieprzypisany'}{vehicle.driverId === currentEmployeeId ? ' (Ty)' : ''}{vehicle.purpose ? ` · ${vehicle.purpose}` : ''}
                </Text>
              </View>
            </View>
          ))}

          {equipment.length ? <Text style={styles.panelSection}>Sprzęt ({equipment.length})</Text> : null}
          {equipment.map((item) => (
            <View key={item.id} style={[styles.panelLine, selectedBar === item.id && styles.panelLineActive]}>
              <Feather name="package" size={14} color={colors.text.tertiary} />
              <Text style={[styles.lineText, styles.flex]}>{item.name}</Text>
              <Text style={styles.labelSub}>× {item.quantity}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  })() : null;

  const conflictCount = conflicts.size;

  return (
    <View style={styles.board}>
      {/* Pasek narzędzi */}
      <View style={styles.toolbar}>
        <View style={styles.toolGroup}>
          <Feather name="clock" size={16} color={colors.primary.gold} />
          <Text style={styles.toolTitle}>Fazy eventu</Text>
          <View style={styles.countBadge}><Text style={styles.countText}>{visiblePhases.length}</Text></View>
          {conflictCount > 0 ? (
            <View style={styles.conflictBadge}>
              <Feather name="alert-circle" size={13} color="#f87171" />
              <Text style={styles.conflictText}>Nakładające się fazy!</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.toolGroup}>
          <Switch value={showWarehouse} onValueChange={setShowWarehouse} accessibilityLabel="Pokaż załadunek i rozładunek"
            trackColor={{ true: colors.primary.gold, false: colors.background.tertiary }} thumbColor={colors.text.primary} />
          <Text style={styles.toolText}>Załadunek i rozładunek</Text>
        </View>
        <View style={styles.toolGroup}>
          <TouchableOpacity onPress={() => changeZoom(-1)} disabled={zoom === 'all'} style={[styles.iconButton, zoom === 'all' && styles.disabled]}
            accessibilityRole="button" accessibilityLabel="Oddal widok">
            <Feather name="zoom-out" size={17} color={colors.text.primary} />
          </TouchableOpacity>
          <View style={styles.segment}>
            {ZOOMS.map((item) => (
              <TouchableOpacity key={item.id} onPress={() => setZoom(item.id)} style={[styles.segmentItem, zoom === item.id && styles.segmentActive]}
                accessibilityRole="tab" accessibilityState={{ selected: zoom === item.id }}>
                <Text style={[styles.segmentText, zoom === item.id && styles.segmentTextActive]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity onPress={() => changeZoom(1)} disabled={zoom === 'quarter'} style={[styles.iconButton, zoom === 'quarter' && styles.disabled]}
            accessibilityRole="button" accessibilityLabel="Zbliż widok">
            <Feather name="zoom-in" size={17} color={colors.text.primary} />
          </TouchableOpacity>
        </View>
        <View style={styles.toolGroup}>
          <Text style={styles.toolText}>Wysokość:</Text>
          <View style={styles.segment}>
            {ROW_HEIGHTS.map((item) => (
              <TouchableOpacity key={item.id} onPress={() => setRowHeight(item.height)} style={[styles.segmentItem, rowHeight === item.height && styles.segmentActive]}
                accessibilityRole="tab" accessibilityState={{ selected: rowHeight === item.height }} accessibilityLabel={`Wysokość wierszy ${item.id}`}>
                <Text style={[styles.segmentText, rowHeight === item.height && styles.segmentTextActive]}>{item.id}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        {canEdit ? (
          <View style={styles.toolGroup}>
            <TouchableOpacity onPress={() => { setEditing((value) => !value); setPreview(null); }}
              style={[styles.toolButton, editing && styles.toolButtonActive]} accessibilityRole="button" accessibilityState={{ selected: editing }}>
              <Feather name="move" size={15} color={editing ? colors.background.primary : colors.primary.gold} />
              <Text style={[styles.toolButtonText, editing && styles.toolButtonTextActive]}>{editing ? 'Zakończ edycję' : 'Edytuj na osi'}</Text>
            </TouchableOpacity>
            {draftCount > 0 ? (
              <>
                <TouchableOpacity onPress={() => void save()} disabled={saving} style={[styles.toolButton, styles.saveButton]} accessibilityRole="button">
                  <Feather name="save" size={15} color={colors.background.primary} />
                  <Text style={[styles.toolButtonText, styles.toolButtonTextActive]}>Zapisz zmiany ({draftCount})</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={discard} disabled={saving} style={styles.toolButton} accessibilityRole="button">
                  <Feather name="rotate-ccw" size={15} color={colors.text.secondary} />
                  <Text style={[styles.toolButtonText, { color: colors.text.secondary }]}>Odrzuć</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        ) : null}
      </View>
      {editing && canEdit ? (
        <Text style={styles.editHint}>
          Przeciągnij fazę, aby zmienić jej czas; uchwyty na końcach zmieniają długość. W trybie edycji oś się nie przewija — wybierz „Całość”, żeby widzieć cały harmonogram.
        </Text>
      ) : null}
      {message ? (
        <View style={[styles.message, message.error && styles.messageError]} accessibilityLiveRegion="polite">
          <Feather name={message.error ? 'alert-circle' : 'check-circle'} size={16} color={message.error ? colors.status.error : colors.status.success} />
          <Text style={styles.messageText}>{message.text}</Text>
        </View>
      ) : null}

      {contextLanes.length ? (
        <View style={styles.contextChip} accessibilityLabel={`Pod fazami: inne eventy tego dnia, ${contextLanes.length}, tylko do odczytu`}>
          <Feather name="layers" size={12} color={colors.text.tertiary} />
          <Text style={styles.contextChipText} numberOfLines={2}>
            Pod fazami: inne eventy tego dnia ({contextLanes.length}) · wspólni ludzie, auta albo to samo miejsce · tylko do odczytu
          </Text>
        </View>
      ) : null}
      {/* Tylko w rzędzie (panel z boku) oś ma flex: 1 — w kolumnie wewnątrz przewijanej karty flex zwinąłby ją do zera. */}
      <View style={[styles.body, sidePanel && selected && styles.bodyRow]}>
        <View style={[sidePanel && selected ? styles.flex : null, styles.timeline]}>
          <View style={styles.row}>
            {/* Kolumna nazw */}
            <View style={[styles.labels, { width: labelWidth }]}>
              <View style={[styles.labelHeader, { height: AXIS }]} />
              <View style={[styles.sectionLabel, { height: phaseLaneHeight }]}>
                <Text style={styles.sectionTitle}>FAZY GŁÓWNE</Text>
                <Text style={styles.labelSub}>Dotknij fazy — szczegóły i zasoby</Text>
              </View>
              {contextLanes.map(laneLabel)}
              <View style={[styles.sectionHeader, { height: SECTION }]}>
                <Text style={styles.sectionTitle}>ZASOBY EVENTU</Text>
              </View>
              {resources.map(resourceLabel)}
            </View>
            {/* Oś */}
            <ScrollView horizontal scrollEnabled={!editing} showsHorizontalScrollIndicator style={styles.flex} onLayout={onLayout}
              nestedScrollEnabled>
              <View style={{ width }}>
                {gridLayer}
                {axis}
                <View style={[styles.phaseLane, { width, height: phaseLaneHeight }]}>
                  {shownPhases.map(phaseBar)}
                </View>
                {contextLanes.map(laneRow)}
                <View style={[styles.sectionDivider, { width, height: SECTION }]}>
                  <View style={styles.dividerLine} />
                </View>
                {resources.map(resourceLane)}
                {nowLayer}
              </View>
            </ScrollView>
          </View>
          {!resources.length ? <Text style={styles.empty}>Brak przypisanych osób, aut i sprzętu w fazach.</Text> : null}
          {!selected ? <Text style={styles.hint}>Dotknij fazy albo paska zasobu, żeby zobaczyć szczegóły fazy.</Text> : null}
        </View>
        {panel}
      </View>

      <Modal visible={saving} transparent animationType="fade" onRequestClose={() => undefined}>
        <View style={styles.busy}>
          <View style={styles.busyCard}>
            <ActivityIndicator color={colors.primary.gold} />
            <Text style={styles.busyText}>Zapisywanie zmian…</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row' },
  disabled: { opacity: 0.35 },
  board: { gap: spacing.sm },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: spacing.sm },
  toolGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '600' },
  toolText: { color: colors.text.secondary, fontSize: 12 },
  countBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: colors.primary.gold + '33' },
  countText: { color: colors.primary.gold, fontSize: 12, fontWeight: '600' },
  conflictBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(239,68,68,0.12)' },
  conflictText: { color: '#f87171', fontSize: 12 },
  iconButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary },
  segment: { flexDirection: 'row', padding: 3, borderRadius: 18, borderWidth: 1, borderColor: colors.border.default },
  segmentItem: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 15 },
  segmentActive: { backgroundColor: colors.primary.gold },
  segmentText: { color: colors.text.secondary, fontSize: 12 },
  segmentTextActive: { color: colors.background.primary, fontWeight: '600' },
  toolButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18,
    borderWidth: 1, borderColor: colors.border.hover, backgroundColor: colors.background.secondary,
  },
  toolButtonActive: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  saveButton: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  deleteButton: { borderColor: colors.status.error },
  panelActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  toolButtonText: { color: colors.primary.gold, fontSize: 13, fontWeight: '600' },
  toolButtonTextActive: { color: colors.background.primary },
  editHint: { color: colors.text.tertiary, fontSize: 12, lineHeight: 17 },
  message: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10,
    backgroundColor: colors.background.elevated, borderWidth: 1, borderColor: colors.border.hover,
  },
  messageError: { borderColor: colors.status.error },
  messageText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  body: { gap: spacing.sm },
  bodyRow: { flexDirection: 'row', alignItems: 'flex-start' },
  timeline: { borderWidth: 1, borderColor: colors.border.default, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.background.primary },
  labels: { borderRightWidth: 1, borderRightColor: colors.border.default, backgroundColor: colors.background.secondary },
  labelHeader: { borderBottomWidth: 1, borderBottomColor: colors.border.default },
  sectionLabel: { justifyContent: 'center', paddingHorizontal: 10, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border.default },
  sectionHeader: { justifyContent: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.border.default },
  sectionTitle: { color: colors.text.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  labelCell: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.border.default },
  labelText: { color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  labelSub: { color: colors.text.tertiary, fontSize: 11 },
  mineText: { color: colors.primary.gold },
  iconCircle: { borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold + '1f' },
  axis: { height: AXIS, backgroundColor: 'rgba(255,255,255,0.04)', borderBottomWidth: 1, borderBottomColor: colors.border.default },
  agenda: { position: 'absolute', top: 0, height: AXIS, backgroundColor: colors.primary.gold + '1f', paddingLeft: 6 },
  agendaText: { color: colors.primary.gold, fontSize: 10, fontWeight: '700', marginTop: 1 },
  tick: { position: 'absolute', top: 0, height: AXIS, borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.15)', paddingLeft: 4, justifyContent: 'flex-end', paddingBottom: 5 },
  tickText: { color: colors.text.secondary, fontSize: 11, fontWeight: '500' },
  nowBadge: { position: 'absolute', top: 0, paddingHorizontal: 4, borderRadius: 3, backgroundColor: colors.status.error },
  nowText: { color: '#ffffff', fontSize: 10, fontWeight: '700' },
  gridLine: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.08)' },
  nowLine: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: 'rgba(239,68,68,0.75)' },
  phaseLane: { borderBottomWidth: 1, borderBottomColor: colors.border.default },
  phaseBar: {
    position: 'absolute', height: PHASE_BAR, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: 'transparent',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  phaseActive: { borderColor: colors.text.primary, shadowOpacity: 0.45, shadowRadius: 6, elevation: 4, zIndex: 3 },
  phaseMine: { borderColor: colors.primary.gold },
  phaseFill: { ...StyleSheet.absoluteFillObject },
  phaseStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  overlap: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(239,68,68,0.2)' },
  phaseText: { flex: 1, justifyContent: 'center', paddingLeft: 12, paddingRight: 8, gap: 2 },
  phaseTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  phaseName: { flexShrink: 1, color: colors.text.primary, fontSize: 14, fontWeight: '700' },
  phaseTime: { color: colors.text.primary, fontSize: 12 },
  phaseDuration: { color: colors.text.secondary },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, alignItems: 'center', justifyContent: 'center' },
  handleStart: { left: 0 },
  handleEnd: { right: 0 },
  handleGrip: { width: 3, height: 22, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.8)' },
  sectionDivider: { justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.border.default },
  dividerLine: { height: 2, backgroundColor: colors.primary.gold + '4d' },
  resourceLane: { borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: 'rgba(255,255,255,0.02)' },
  resourceMine: { backgroundColor: colors.primary.gold + '10' },
  resourceOverlap: { position: 'absolute', top: 0, backgroundColor: 'rgba(239,68,68,0.25)' },
  resourceBar: { position: 'absolute', top: 3, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, overflow: 'hidden' },
  resourceBarActive: { borderWidth: 2, zIndex: 2 },
  resourceText: { flexShrink: 1, color: colors.text.primary, fontSize: 11 },
  contextLane: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border.default, backgroundColor: 'rgba(255,255,255,0.015)' },
  laneCell: { borderBottomWidth: StyleSheet.hairlineWidth, gap: 6 },
  laneSpan: {
    position: 'absolute', top: 2, borderRadius: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.02)',
  },
  laneDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  contextChip: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border.hover,
  },
  contextChipText: { flexShrink: 1, color: colors.text.tertiary, fontSize: 11 },
  laneDotPlace: { backgroundColor: colors.primary.gold + '1f' },
  laneName: { color: colors.text.secondary, fontSize: 12, fontWeight: '600' },
  laneMuted: { color: colors.text.tertiary },
  ghostBar: { position: 'absolute', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, opacity: 0.7, overflow: 'hidden' },
  ghostText: { color: colors.text.secondary, fontSize: 11 },
  issueLine: { position: 'absolute', height: 3, borderRadius: 2 },
  subRow: { borderBottomWidth: 1, borderBottomColor: colors.border.default, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.06)', backgroundColor: 'rgba(255,255,255,0.015)' },
  subGhost: { position: 'absolute', top: 3, bottom: 3, justifyContent: 'center', paddingHorizontal: 5, borderRadius: 4, borderWidth: 1, opacity: 0.8, overflow: 'hidden' },
  subGhostText: { color: colors.text.secondary, fontSize: 10, fontWeight: '500' },
  subArrow: { color: colors.text.tertiary },
  subDetail: { color: colors.text.tertiary, fontWeight: '400' },
  subIssue: { position: 'absolute', top: 1, bottom: 1, borderRadius: 4, borderWidth: 1 },
  subBadge: { position: 'absolute', top: 5, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 4, height: 14, borderRadius: 3 },
  subBadgeText: { color: '#ffffff', fontSize: 9, fontWeight: '700' },
  subLabel: { borderBottomWidth: 1, paddingLeft: 18 },
  subLabelText: { color: colors.text.tertiary, fontSize: 10 },
  noHours: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', paddingLeft: 12 },
  noHoursText: { alignSelf: 'flex-start', color: colors.text.tertiary, fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  empty: { color: colors.text.tertiary, fontSize: 12, padding: spacing.md },
  hint: { color: colors.text.tertiary, fontSize: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  panel: { flexDirection: 'row', borderRadius: 12, overflow: 'hidden', backgroundColor: colors.background.secondary, borderWidth: 1, borderColor: colors.border.hover },
  panelSide: { width: 340 },
  panelStripe: { width: 5 },
  panelBody: { padding: spacing.md, gap: 8 },
  panelHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 2 },
  panelTitle: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 15, fontWeight: '400', color: colors.text.primary },
  panelIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  panelCount: { color: colors.text.tertiary, fontSize: 12, alignSelf: 'center', minWidth: 28, textAlign: 'center' },
  mineBadge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.primary.gold + '22' },
  mineBadgeText: { fontSize: 10, fontWeight: '700', color: colors.primary.gold },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  factText: { flex: 1, color: colors.text.secondary, fontSize: 13, lineHeight: 18 },
  panelText: { color: colors.text.secondary, fontSize: 13, lineHeight: 19 },
  notes: { color: colors.text.tertiary, fontStyle: 'italic' },
  panelSection: { marginTop: 6, color: colors.text.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  panelLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 8 },
  panelLineActive: { backgroundColor: colors.primary.gold + '1a' },
  lineText: { color: colors.text.primary, fontSize: 13 },
  status: { fontSize: 10, fontWeight: '700', color: colors.status.warning },
  busy: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  busyCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderRadius: 16, backgroundColor: colors.background.elevated, borderWidth: 1, borderColor: colors.border.hover,
  },
  busyText: { color: colors.text.primary, fontSize: 14 },
});
