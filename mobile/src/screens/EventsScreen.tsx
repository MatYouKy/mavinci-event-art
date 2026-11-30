import { canAcceptWarehouseHandoff, matchesWarehouseFilter, WarehouseFilter, WarehouseHandoff, warehouseOwnerLabel } from '../lib/warehouseHandoff';
import { useOperationalStages } from '../hooks/useOperationalStages';
import { OPERATIONAL_LABELS, usesOperationalStages } from '../lib/operationalStages';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { useForegroundEffect } from '../hooks/useForegroundEffect';
import { createRefreshQueue } from '../lib/refreshQueue';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Switch,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing } from '../theme';
import { supabase } from '../lib/supabase';
import { hasPermission, isWarehouseStaff } from '../lib/permissions';
import { useAuth } from '../contexts/AuthContext';
import {
  SALES_COLLEAGUE_BADGE_LABEL,
  fetchSalesColleagueEvents,
  salesColleagueSoldByLabel,
  seesSalesColleagueEvents,
} from '../lib/salesColleagueEvents';
import { Segmented } from '../components/Inquiries/InquiryKit';
import ScheduleTimeline, { type TimelineDetails } from '../components/Timeline/ScheduleTimeline';
import { DAY, HOUR, SCREEN_VIEWS, WEEKDAYS_SHORT, timelineRange, useScreenTimeline, type TimelineEntry, type TimelineRow } from '../lib/scheduleTimeline';
import { useTabletLayout } from '../hooks/useTabletLayout';

export interface EventListItem {
  id: string;
  name: string;
  event_date: string;
  event_end_date: string | null;
  status: string;
  category_name: string | null;
  category_color: string | null;
  location_name: string | null;
  organization_name: string | null;
  billing_arrangement: 'direct' | 'hotel' | 'agency' | 'other';
  billing_organization_name: string | null;
  has_wedding_card: boolean;
  wedding_card_progress: number | null;
  creator_name: string | null;
  created_by?: string | null;
  /** Wydarzenie innego sprzedawcy — po otwarciu tylko podgląd sprzedaży (plakietka „Inny sprzedawca”). */
  is_sales_colleague?: boolean;
}

const EVENT_LIST_SELECT = `
            id,
            name,
            event_date,
            event_end_date,
            status,
            created_by,
            billing_arrangement,
            event_categories(name, color),
            locations(name),
            client_organization:organizations!events_organization_id_fkey(name, alias),
            billing_organization:organizations!events_billing_organization_id_fkey(name, alias),
            wedding_cards(id, status, progress),
            creator:employees!created_by(name, surname)
          `;

interface Props {
  onEventPress: (event: EventListItem) => void;
}

/*
 * Zakres listy: „Utworzone przeze mnie” (domyślnie — eventy, które pracownik utworzył) albo „Wszystkie eventy” (wszystko,
 * co pracownik widzi: administrator i magazyn — wszystkie eventy, sprzedawca — także sprzedane przez innych sprzedawców).
 * Pracownik magazynu (bez roli administratora) zaczyna od „Wszystkich” — przygotowuje eventy innych osób (filtry magazynu
 * niżej). „Pokaż przeszłe eventy” działa w obu zakresach. Wybór nie znika przy powrocie z eventu; menu „Eventy” otwiera
 * listę od nowa (domyślny zakres).
 */
type EventScope = 'mine' | 'all';
const SCOPE_OPTIONS: ReadonlyArray<{ id: EventScope; label: string }> = [
  { id: 'mine', label: 'Utworzone przeze mnie' },
  { id: 'all', label: 'Wszystkie eventy' },
];

const normalizeStatus = (status: string | null | undefined) =>
  String(status || '')
    .trim()
    .toLowerCase();

const getEventStartTimestamp = (event: EventListItem) => {
  const timestamp = new Date(event.event_date).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

const getEventEndTimestamp = (event: EventListItem) => {
  const source = event.event_end_date || event.event_date;
  const timestamp = new Date(source).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

const isPastEvent = (event: EventListItem) => {
  return getEventEndTimestamp(event) < Date.now();
};

export const STATUS_LABELS: Record<string, string> = {
  inquiry: 'Zapytanie',
  offer_to_send: 'Oferta do wysłania',
  offer_sent: 'Oferta wysłana',
  offer_accepted: 'Oferta zaakceptowana',
  in_preparation: 'W przygotowaniu',
  ready_for_live: 'Gotowy do realizacji',
  in_progress: 'W trakcie',
  completed: 'Zrealizowany',
  cancelled: 'Anulowany',
  invoiced: 'Zafakturowany',
  settled: 'Rozliczony',
};

/** Faza eventu na osi listy (`event_phases`, widoczność z RLS — bez dostępu event ma jeden pasek). */
type ListPhase = { id: string; eventId: string; name: string; start: number; end: number; color: string | null };
type EventTimelineEntry = TimelineEntry & { event: EventListItem; phase: ListPhase | null };

const pad2 = (value: number) => String(value).padStart(2, '0');
/** „pt. 27.11” albo „pt. 27.11 – nd. 29.11” (dni eventu w kolumnie nazw osi). */
function eventDaysLabel(start: number, end: number): string {
  const day = (value: number) => {
    const date = new Date(value);
    return `${WEEKDAYS_SHORT[date.getDay()].toLowerCase()}. ${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}`;
  };
  const last = Math.max(start, end - 1);
  return new Date(start).toDateString() === new Date(last).toDateString() ? day(start) : `${day(start)} – ${day(last)}`;
}

export const STATUS_COLORS: Record<string, string> = {
  inquiry: '#3b82f6', // blue-500
  offer_to_send: '#6366f1', // indigo-500
  offer_sent: '#a855f7', // purple-500
  offer_accepted: '#22c55e', // green-500
  in_preparation: '#eab308', // yellow-500
  ready_for_live: '#10b981', // emerald-500
  in_progress: '#a855f7', // purple-500
  completed: '#22c55e', // green-500
  cancelled: '#ef4444', // red-500
  invoiced: '#d3bb73', // custom
  settled: '#10b981', // emerald-500
};

export default function EventsScreen({ onEventPress }: Props) {
  const { employee } = useAuth();
  const focused = useIsFocused();
  const navigation = useNavigation<any>();
  // „Nowy event” — kreator jak w CRM i na Macu (szczegóły → oferta → sprzęt): tworzenie albo prowadzenie eventów.
  const canCreateEvent = hasPermission(employee, 'events_create') || hasPermission(employee, 'events_manage');
  // Filtry przyjęć magazynu i oznaczenia „do przyjęcia” — tylko magazynierzy (bez administratora).
  const isWarehouseWorker = isWarehouseStaff(employee);
  const [warehouseFilter, setWarehouseFilter] = useState<WarehouseFilter>('all');
  const [handoffs, setHandoffs] = useState<Record<string, WarehouseHandoff | null>>({});
  const [warehouseError, setWarehouseError] = useState('');
  const [events, setEvents] = useState<EventListItem[]>([]);
  const operational = usesOperationalStages(employee);
  const {states: operationalStates, stage: displayStatus} = useOperationalStages(events, operational);
  const [filtered, setFiltered] = useState<EventListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const isAdminRole = employee?.role === 'admin' || employee?.access_level === 'admin';
  const [scope, setScope] = useState<EventScope>(() => (isWarehouseWorker && !isAdminRole ? 'all' : 'mine'));
  /** „Wszystkie eventy” różnią się od „Utworzonych przeze mnie” (pełna lista albo eventy innych sprzedawców). */
  const [scopeAvailable, setScopeAvailable] = useState(false);

  const fetchEvents = useCallback(
    async (isRefresh = false) => {
      if (!employee?.id) return;

      if (isRefresh) setRefreshing(true);
      else setIsLoading(true);
      setLoadError(null);

      try {
        const isAdmin =
          employee.role === 'admin' ||
          employee.access_level === 'admin' ||
          employee.permissions?.includes('events_manage') === true ||
          employee.permissions?.includes('equipment_manage') === true || employee.has_realizations === true;
        const showColleagues = seesSalesColleagueEvents(employee);
        setScopeAvailable(isAdmin || showColleagues);

        let eventIds: string[] | null = null;

        if (!isAdmin) {
          const { data: assignments, error: assignmentsError } = await supabase
            .from('employee_assignments')
            .select('event_id')
            .eq('employee_id', employee.id)
            .in('status', ['accepted', 'pending']);

          if (assignmentsError) throw assignmentsError;

          const { data: created, error: createdError } = await supabase
            .from('events')
            .select('id')
            .eq('created_by', employee.id);

          if (createdError) throw createdError;

          const { data: driverAssignments, error: driverAssignmentsError } = await supabase
            .from('event_vehicles')
            .select('event_id')
            .eq('driver_id', employee.id);

          if (driverAssignmentsError) throw driverAssignmentsError;

          const assignedIds = (assignments ?? [])
            .map((assignment) => assignment.event_id)
            .filter(Boolean);

          const createdIds = (created ?? []).map((event) => event.id).filter(Boolean);
          const driverEventIds = (driverAssignments ?? [])
            .map((assignment) => assignment.event_id)
            .filter(Boolean);

          eventIds = [...new Set([...assignedIds, ...createdIds, ...driverEventIds])];

          if (eventIds.length === 0 && !showColleagues) {
            setEvents([]);
            setFiltered([]);
            return;
          }
        }

        const rows = new Map<string, any>();
        if (isAdmin || (eventIds && eventIds.length > 0)) {
          let query = supabase
            .from('events')
            .select(EVENT_LIST_SELECT)
            .order('event_date', { ascending: true })
            .limit(500);

          if (!isAdmin && eventIds) {
            query = query.in('id', eventIds);
          }

          const { data, error } = await query;

          if (error) throw error;
          for (const row of data || []) rows.set((row as any).id, row);
        }

        const mapped: EventListItem[] = [...rows.values()].map((event: any) => {
          const creator = event.creator;
          const clientOrganization = Array.isArray(event.client_organization)
            ? event.client_organization[0]
            : event.client_organization;
          const billingOrganization = Array.isArray(event.billing_organization)
            ? event.billing_organization[0]
            : event.billing_organization;
          const weddingCard = Array.isArray(event.wedding_cards)
            ? event.wedding_cards[0]
            : event.wedding_cards;

          const creatorName = creator
            ? [creator.name, creator.surname].filter(Boolean).join(' ')
            : null;

          return {
            id: event.id,
            name: event.name,
            event_date: event.event_date,
            event_end_date: event.event_end_date,
            status: normalizeStatus(event.status),
            category_name: event.event_categories?.name ?? null,
            category_color: event.event_categories?.color ?? null,
            location_name: event.locations?.name ?? null,
            organization_name: clientOrganization?.alias || clientOrganization?.name || null,
            billing_arrangement: event.billing_arrangement || 'direct',
            billing_organization_name:
              billingOrganization?.alias || billingOrganization?.name || null,
            has_wedding_card: Boolean(weddingCard?.id),
            wedding_card_progress:
              typeof weddingCard?.progress === 'number' ? weddingCard.progress : null,
            creator_name: creatorName,
            created_by: event.created_by ?? null,
          };
        });

        const [mine, colleagueEvents] = await Promise.all([
          supabase.rpc('get_my_realizations'),
          // Sprzedane wydarzenia innych sprzedawców (zajęte terminy) — wyłącznie z RPC, bez odczytu wiersza `events`.
          showColleagues ? fetchSalesColleagueEvents() : Promise.resolve([]),
        ]);
        const merged = new Map(mapped.map(e=>[e.id,e]));
        for(const row of mine.data||[]) if(!merged.has(row.id))merged.set(row.id,row);
        for (const colleague of colleagueEvents) {
          if (merged.has(colleague.id)) continue;
          merged.set(colleague.id, {
            id: colleague.id,
            name: colleague.name,
            event_date: colleague.event_date,
            event_end_date: colleague.event_end_date,
            status: normalizeStatus(colleague.status),
            category_name: colleague.category?.name ?? null,
            category_color: colleague.category?.color ?? null,
            location_name: colleague.location,
            organization_name: colleague.client_name,
            billing_arrangement: 'direct',
            billing_organization_name: null,
            has_wedding_card: false,
            wedding_card_progress: null,
            creator_name: salesColleagueSoldByLabel(colleague),
            created_by: null,
            is_sales_colleague: colleague.sales_colleague,
          });
        }
        const nextEvents = [...merged.values()];
        if (isWarehouseWorker && nextEvents.length) {
          const { data: records, error: handoffError } = await supabase.from('event_warehouse_handoffs')
            .select('event_id,accepted_at,accepted_by,accepted_by_name,ready_at,ready_by_name')
            .in('event_id', nextEvents.map(item => item.id));
          if (handoffError) {
            setHandoffs({});
            setWarehouseError('Nie udało się odczytać odpowiedzialności magazynu. Odśwież listę.');
          } else {
            const snapshot: Record<string, WarehouseHandoff | null> = Object.fromEntries(nextEvents.map(item => [item.id, null]));
            for (const row of records || []) snapshot[row.event_id] = row;
            setHandoffs(snapshot);
            setWarehouseError('');
          }
        } else { setHandoffs({}); setWarehouseError(''); }
        setEvents(nextEvents);
      } catch (error) {
        console.error('Error fetching events:', error);
        setLoadError('Nie udało się pobrać eventów. Odśwież listę i spróbuj ponownie.');
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [employee?.id, employee?.role, employee?.access_level, employee?.permissions, employee?.has_realizations, isWarehouseWorker],
  );

  useFocusEffect(useCallback(() => { void fetchEvents(); }, [fetchEvents]));
  useForegroundEffect(signal => {
    if (!isWarehouseWorker || !focused) return;
    const queue = createRefreshQueue(signal, () => fetchEvents(true));
    const channel = supabase.channel('mobile-warehouse-events')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, queue.schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_warehouse_handoffs' }, queue.schedule)
      .subscribe();
    const timer = setInterval(queue.schedule, 30000);
    return () => { clearInterval(timer); return supabase.removeChannel(channel); };
  }, [fetchEvents, isWarehouseWorker, focused]);

  useEffect(() => {
    let result = [...events];
    if (scopeAvailable && scope === 'mine') result = result.filter((event) => Boolean(employee?.id) && event.created_by === employee?.id);
    if (isWarehouseWorker) result = result.filter(event => matchesWarehouseFilter(warehouseFilter, event.status, handoffs[event.id], employee?.id));

    if (!showPastEvents) {
      result = result.filter((event) => operational ? !['settled','cancelled'].includes(displayStatus(event)) : !isPastEvent(event));
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();

      result = result.filter(
        (event) =>
          event.name.toLowerCase().includes(q) ||
          event.organization_name?.toLowerCase().includes(q) ||
          event.billing_organization_name?.toLowerCase().includes(q) ||
          event.location_name?.toLowerCase().includes(q),
      );
    }

    if (statusFilter) {
      result = result.filter((event) => displayStatus(event) === statusFilter);
    }

    result.sort((a, b) => {
      const aPast = isPastEvent(a);
      const bPast = isPastEvent(b);

      if (aPast !== bPast) {
        return aPast ? 1 : -1;
      }

      if (!aPast && !bPast) {
        return getEventStartTimestamp(a) - getEventStartTimestamp(b);
      }

      return getEventStartTimestamp(b) - getEventStartTimestamp(a);
    });

    setFiltered(result);
  }, [events, search, statusFilter, showPastEvents, operationalStates, operational, isWarehouseWorker, warehouseFilter, handoffs, employee?.id, scope, scopeAvailable]);

  // Oś czasu (dzień / tydzień / miesiąc): te same eventy i filtry co lista (zakres, magazyn, wyszukiwanie, status), bez filtra
  // „przeszłe” — przeszłe okresy widać po przewinięciu osi. Każdy event to osobny wiersz (nazwa, dni, klient; kropka w kolorze
  // statusu). Miesiąc — jeden pasek eventu od pierwszej do ostatniej fazy (załadunek → powrót), tydzień i dzień — fazy eventu
  // (`event_phases`: załadunek, montaż, realizacja, demontaż…) w ich kolorach; bez faz — pasek terminu eventu.
  const timeline = useScreenTimeline('events', 'month');
  const { tablet } = useTabletLayout();
  const [phaseMap, setPhaseMap] = useState<Map<string, ListPhase[]>>(() => new Map());
  const [phasesLoading, setPhasesLoading] = useState(false);
  const requestedPhases = useRef<Set<string>>(new Set());
  const phaseVersion = useRef(0);
  const range = timelineRange(timeline.zoom, timeline.anchor);
  const rangeStart = range.start.getTime();
  const rangeEnd = range.end.getTime();

  const timelineEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((event) => {
      if (scopeAvailable && scope === 'mine' && !(employee?.id && event.created_by === employee.id)) return false;
      if (isWarehouseWorker && !matchesWarehouseFilter(warehouseFilter, event.status, handoffs[event.id], employee?.id)) return false;
      if (q && !(
        event.name.toLowerCase().includes(q)
        || event.organization_name?.toLowerCase().includes(q)
        || event.billing_organization_name?.toLowerCase().includes(q)
        || event.location_name?.toLowerCase().includes(q)
      )) return false;
      return !statusFilter || displayStatus(event) === statusFilter;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, search, statusFilter, operationalStates, operational, isWarehouseWorker, warehouseFilter, handoffs, employee?.id, scope, scopeAvailable]);

  // Nowa lista eventów (odświeżenie, powrót na ekran) — fazy czytamy od nowa.
  useEffect(() => {
    phaseVersion.current += 1;
    requestedPhases.current = new Set();
    setPhaseMap(new Map());
  }, [events]);

  // Fazy eventów w pobliżu widocznego zakresu (± 14 dni od terminu), porcjami — tylko na osi czasu.
  useEffect(() => {
    if (timeline.view !== 'timeline') return;
    const margin = 14 * DAY;
    const missing = timelineEvents
      .filter((event) => {
        const start = getEventStartTimestamp(event);
        const end = Math.max(start, getEventEndTimestamp(event));
        return start > 0 && start - margin < rangeEnd && end + margin > rangeStart && !requestedPhases.current.has(event.id);
      })
      .map((event) => event.id);
    if (!missing.length) return;
    missing.forEach((id) => requestedPhases.current.add(id));
    const version = phaseVersion.current;
    let active = true;
    setPhasesLoading(true);
    (async () => {
      const found = new Map<string, ListPhase[]>();
      for (let offset = 0; offset < missing.length; offset += 60) {
        const chunk = missing.slice(offset, offset + 60);
        const { data, error } = await supabase
          .from('event_phases')
          .select('id, event_id, name, start_time, end_time, color, phase_type:event_phase_types(name, color)')
          .in('event_id', chunk);
        // Brak dostępu do faz (RLS) albo błąd — event zostaje z paskiem terminu.
        if (error) continue;
        for (const row of (data || []) as any[]) {
          const start = Date.parse(row.start_time);
          const end = Date.parse(row.end_time);
          if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
          const type = Array.isArray(row.phase_type) ? row.phase_type[0] : row.phase_type;
          const phase: ListPhase = {
            id: String(row.id),
            eventId: String(row.event_id),
            name: String(row.name || type?.name || 'Faza'),
            start,
            end,
            color: (typeof row.color === 'string' && row.color) || (typeof type?.color === 'string' && type.color) || null,
          };
          const list = found.get(phase.eventId);
          if (list) list.push(phase); else found.set(phase.eventId, [phase]);
        }
      }
      if (!active || version !== phaseVersion.current) return;
      setPhaseMap((current) => {
        const next = new Map(current);
        found.forEach((list, id) => next.set(id, list.sort((a, b) => a.start - b.start)));
        return next;
      });
    })().finally(() => {
      if (active && version === phaseVersion.current) setPhasesLoading(false);
    });
    return () => {
      active = false;
      // Przerwany odczyt (zmiana zakresu w trakcie) — te eventy zostaną odczytane przy następnej zmianie.
      if (version === phaseVersion.current) missing.forEach((id) => requestedPhases.current.delete(id));
      setPhasesLoading(false);
    };
  }, [timeline.view, timelineEvents, rangeStart, rangeEnd]);

  const { timelineEntries, timelineRows } = useMemo(() => {
    const entries: EventTimelineEntry[] = [];
    const placed: Array<{ row: TimelineRow; start: number }> = [];
    for (const event of timelineEvents) {
      const start = getEventStartTimestamp(event);
      if (!start) continue;
      const finish = event.event_end_date ? new Date(event.event_end_date).getTime() : NaN;
      const end = Number.isFinite(finish) && finish > start ? finish : start + 4 * HOUR;
      const phases = phaseMap.get(event.id) ?? [];
      // Cały event na osi: od pierwszej fazy (załadunek) do ostatniej (powrót), co najmniej termin eventu.
      const from = Math.min(start, ...phases.map((phase) => phase.start));
      const to = Math.max(end, ...phases.map((phase) => phase.end));
      if (!(from < rangeEnd && to > rangeStart)) continue;
      const status = displayStatus(event);
      const statusColor = STATUS_COLORS[status] || event.category_color || '#6b7280';
      const dimmed = status === 'cancelled';
      const place = [event.organization_name, event.location_name].filter(Boolean).join(' · ') || null;
      if (timeline.zoom === 'month' || phases.length === 0) {
        entries.push({
          id: event.id, rowId: event.id, start: from, end: to, title: event.name, subtitle: place,
          color: statusColor, dimmed, event, phase: null,
        });
      } else {
        for (const phase of phases) {
          entries.push({
            id: `${event.id}:${phase.id}`, rowId: event.id, start: phase.start, end: phase.end, title: phase.name, subtitle: null,
            color: phase.color || statusColor, dimmed, event, phase,
          });
        }
      }
      placed.push({
        start: from,
        row: {
          id: event.id,
          label: event.name,
          sublabel: [eventDaysLabel(start, end), event.organization_name || event.location_name].filter(Boolean).join(' · '),
          color: statusColor,
        },
      });
    }
    placed.sort((a, b) => a.start - b.start || a.row.label.localeCompare(b.row.label, 'pl'));
    return { timelineEntries: entries, timelineRows: placed.map((item) => item.row) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelineEvents, phaseMap, timeline.zoom, rangeStart, rangeEnd, operationalStates, operational]);

  /** Szczegóły eventu pod osią: status, klient, miejsce, rozliczenie, magazyn; „Otwórz event”. */
  const eventDetails = (event: EventListItem, phase: ListPhase | null = null): TimelineDetails => {
    const status = displayStatus(event);
    const handoff = isWarehouseWorker ? handoffs[event.id] : undefined;
    const wedding = event.has_wedding_card || event.category_name?.trim().toLocaleLowerCase('pl-PL').startsWith('wesel') === true;
    return {
      badge: { label: (operational ? OPERATIONAL_LABELS : STATUS_LABELS)[status] || 'Nowy event', color: STATUS_COLORS[status] || '#6b7280' },
      facts: [
        phase ? { icon: 'layers', text: `Faza: ${phase.name} · event ${eventDaysLabel(getEventStartTimestamp(event), getEventEndTimestamp(event) || getEventStartTimestamp(event))}` } : null,
        event.organization_name ? { icon: 'briefcase', text: event.organization_name } : null,
        event.location_name ? { icon: 'map-pin', text: event.location_name } : null,
        event.category_name ? { icon: 'tag', text: event.category_name } : null,
        event.creator_name ? { icon: 'user', text: `Opiekun: ${event.creator_name}` } : null,
        event.billing_arrangement !== 'direct' && event.billing_organization_name ? { icon: 'credit-card', text: `Rozliczenie: ${event.billing_organization_name}` } : null,
        wedding ? {
          icon: 'heart',
          text: event.has_wedding_card
            ? `Karta weselna${event.wedding_card_progress !== null ? ` · ${event.wedding_card_progress}%` : ''}`
            : 'Wesele · karta jeszcze nieutworzona',
        } : null,
        handoff !== undefined && (handoff?.accepted_at || canAcceptWarehouseHandoff(event.status, handoff)) ? {
          icon: 'package',
          text: `${handoff?.accepted_at ? warehouseOwnerLabel(handoff, employee?.id) : 'Magazyn · do przejęcia'}${handoff?.ready_at ? ' · Gotowość potwierdzona' : ''}`,
        } : null,
        event.is_sales_colleague ? { icon: 'eye', text: `${SALES_COLLEAGUE_BADGE_LABEL} — podgląd sprzedaży` } : null,
      ],
      actions: [{ label: 'Otwórz event', icon: 'arrow-right-circle', primary: true, onPress: () => onEventPress(event) }],
    };
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const renderEvent = ({ item }: { item: EventListItem }) => (
    <TouchableOpacity
      style={styles.eventCard}
      onPress={() => onEventPress(item)}
      activeOpacity={0.7}
    >
      <View style={styles.eventHeader}>
        <View style={styles.eventCategoryDot}>
          {Boolean(item.category_color) && (
            <View style={[styles.dot, { backgroundColor: item.category_color }]} />
          )}
        </View>
        <View style={styles.eventInfo}>
          <Text style={styles.eventName} numberOfLines={1}>
            {item.name}
          </Text>
          {Boolean(item.organization_name) && (
            <Text style={styles.eventOrg} numberOfLines={1}>
              {item.organization_name}
            </Text>
          )}
          {item.is_sales_colleague && (
            <View style={styles.colleagueBadge} accessibilityLabel={`${SALES_COLLEAGUE_BADGE_LABEL} — podgląd sprzedaży`}>
              <Feather name="eye" size={10} color={colors.text.tertiary} />
              <Text style={styles.colleagueBadgeText}>{SALES_COLLEAGUE_BADGE_LABEL}</Text>
            </View>
          )}
        </View>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: (STATUS_COLORS[displayStatus(item)] || '#6b7280') + '20' },
          ]}
        >
          <Text style={[styles.statusText, { color: STATUS_COLORS[displayStatus(item)] || '#6b7280' }]}>
            {(operational ? OPERATIONAL_LABELS : STATUS_LABELS)[displayStatus(item)] || 'Nowy event'}
          </Text>
        </View>
      </View>
      {isWarehouseWorker && handoffs[item.id] !== undefined && (handoffs[item.id]?.accepted_at || canAcceptWarehouseHandoff(item.status, handoffs[item.id])) && <Text style={{ color: colors.primary.gold, fontSize: 12, marginTop: 8 }}>
        {handoffs[item.id]?.accepted_at ? warehouseOwnerLabel(handoffs[item.id]!, employee?.id) : 'Magazyn · do przejęcia'}
        {handoffs[item.id]?.ready_at ? ' · Gotowość potwierdzona' : ''}
      </Text>}
      <View style={styles.eventMeta}>
        <Feather name="calendar" size={12} color={colors.text.tertiary} />
        <Text style={styles.eventDate}>{formatDate(item.event_date)}</Text>
        {Boolean(item.location_name) && (
          <>
            <Feather
              name="map-pin"
              size={12}
              color={colors.text.tertiary}
              style={{ marginLeft: 12 }}
            />
            <Text style={styles.eventLocation} numberOfLines={1}>
              {item.location_name}
            </Text>
          </>
        )}
      </View>
      {Boolean(item.creator_name) && (
        <View style={styles.eventMeta}>
          <Feather name="user" size={12} color={colors.text.tertiary} />
          <Text style={styles.eventCreator} numberOfLines={1}>
            {item.creator_name}
          </Text>
        </View>
      )}
      {item.billing_arrangement !== 'direct' && Boolean(item.billing_organization_name) && (
        <View style={styles.eventMeta}>
          <Feather name="credit-card" size={12} color={colors.primary.gold} />
          <Text style={styles.eventBilling} numberOfLines={1}>
            Rozliczenie: {item.billing_organization_name}
          </Text>
        </View>
      )}
      {(item.has_wedding_card ||
        item.category_name?.trim().toLocaleLowerCase('pl-PL').startsWith('wesel') === true) && (
        <View style={styles.eventMeta}>
          <Feather name="heart" size={12} color={colors.primary.gold} />
          <Text style={styles.eventWedding} numberOfLines={1}>
            {item.has_wedding_card
              ? `Karta weselna${item.wedding_card_progress !== null ? ` · ${item.wedding_card_progress}%` : ''}`
              : 'Wesele · karta jeszcze nieutworzona'}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );

  const statusFilters = operational ? [{key:null,label:'Wszystkie'},...Object.entries(OPERATIONAL_LABELS).map(([key,label])=>({key,label}))] : [
    { key: null, label: 'Wszystkie' },
    { key: 'inquiry', label: 'Zapytania' },
    { key: 'offer_to_send', label: 'Do wysłania' },
    { key: 'offer_sent', label: 'Wysłane' },
    { key: 'offer_accepted', label: 'Zaakceptowane' },
    { key: 'in_preparation', label: 'W przygotowaniu' },
    { key: 'ready_for_live', label: 'Gotowe' },
    { key: 'in_progress', label: 'W trakcie' },
    { key: 'completed', label: 'Zrealizowane' },
    { key: 'invoiced', label: 'Zafakturowane' },
    { key: 'settled', label: 'Rozliczone' },
    { key: 'cancelled', label: 'Anulowane' },
  ];

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Search + „Nowy event” */}
      <View style={styles.searchRow}>
        <View style={[styles.searchContainer, styles.searchInRow]}>
          <Feather name="search" size={16} color={colors.text.tertiary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Szukaj eventów..."
            placeholderTextColor={colors.text.tertiary}
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Feather name="x" size={16} color={colors.text.tertiary} />
            </TouchableOpacity>
          )}
        </View>
        {canCreateEvent && (
          <TouchableOpacity
            style={styles.newEvent}
            onPress={() => navigation.navigate('EventCreate')}
            accessibilityRole="button"
            accessibilityLabel="Nowy event"
          >
            <Feather name="plus" size={18} color={colors.background.primary} />
            <Text style={styles.newEventText}>Nowy event</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Lista | Timeline i zakres w jednym rzędzie (na telefonie zawijają się) — więcej miejsca na oś. */}
      <View style={[styles.scopeRow, styles.viewRow]}>
        <Segmented value={timeline.view} options={SCREEN_VIEWS} onChange={timeline.setView} />
        {scopeAvailable && <Segmented value={scope} options={SCOPE_OPTIONS} onChange={setScope} />}
      </View>
      {isWarehouseWorker && <View style={styles.filtersRow}>
        <FlatList horizontal showsHorizontalScrollIndicator={false}
          data={[{ key: 'all' as const, label: 'Wszystkie' }, { key: 'pending' as const, label: 'Do przejęcia' }, { key: 'mine' as const, label: 'Moje przygotowania' }]}
          keyExtractor={item => item.key}
          renderItem={({ item }) => <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: warehouseFilter === item.key }}
            style={[styles.filterChip, warehouseFilter === item.key && styles.filterChipActive]}
            onPress={() => setWarehouseFilter(item.key)}>
            <Text style={[styles.filterChipText, warehouseFilter === item.key && styles.filterChipTextActive]}>{item.label}</Text>
          </TouchableOpacity>} />
      </View>}
      {!!warehouseError && <Text accessibilityRole="alert" style={{ color: colors.status.error, paddingHorizontal: spacing.md }}>{warehouseError}</Text>}
      {/* Status filters */}
      <View style={styles.filtersRow}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={statusFilters}
          keyExtractor={(item) => item.key || 'all'}
          renderItem={({ item: f }) => (
            <TouchableOpacity
              style={[styles.filterChip, statusFilter === f.key && styles.filterChipActive]}
              onPress={() => setStatusFilter(f.key)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === f.key && styles.filterChipTextActive,
                ]}
              >
                {f.label}
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>
      {timeline.view === 'timeline' ? (
        <ScheduleTimeline
          zoom={timeline.zoom}
          onZoomChange={timeline.setZoom}
          anchor={timeline.anchor}
          onAnchorChange={timeline.setAnchor}
          scale={timeline.scale}
          onScaleChange={timeline.setScale}
          entries={timelineEntries}
          rows={timelineRows}
          labelWidth={tablet ? 280 : 150}
          onRowPress={(row) => {
            const event = timelineEvents.find((item) => item.id === row.id);
            if (event) onEventPress(event);
          }}
          rowPressHint="Otwiera event"
          loading={phasesLoading}
          details={(entry) => eventDetails(entry.event, entry.phase)}
          refreshing={refreshing}
          onRefresh={() => fetchEvents(true)}
          error={loadError}
          emptyText={scopeAvailable && scope === 'mine' ? 'Brak Twoich eventów w tym okresie — przełącz na „Wszystkie eventy”.' : 'Brak eventów w tym okresie.'}
        />
      ) : (
      <>
      <View style={styles.pastEventsToggle}>
        <View style={styles.pastEventsToggleText}>
          <Feather
            name="clock"
            size={16}
            color={showPastEvents ? colors.primary.gold : colors.text.tertiary}
          />

          <View>
            <Text style={styles.pastEventsToggleTitle}>Pokaż przeszłe eventy</Text>

            <Text style={styles.pastEventsToggleDescription}>
              {showPastEvents
                ? 'Przeszłe eventy są widoczne na końcu listy'
                : 'Lista pokazuje tylko eventy aktualne i nadchodzące'}
            </Text>
          </View>
        </View>

        <Switch
          value={showPastEvents}
          onValueChange={setShowPastEvents}
          trackColor={{
            false: colors.background.secondary,
            true: `${colors.primary.gold}55`,
          }}
          thumbColor={showPastEvents ? colors.primary.gold : colors.text.tertiary}
        />
      </View>

      {/* Events list */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchEvents(true)}
            tintColor={colors.primary.gold}
          />
        }
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather
              name={loadError ? 'alert-circle' : 'calendar'}
              size={48}
              color={loadError ? colors.status.error : colors.text.tertiary}
            />
            <Text style={styles.emptyText}>
              {loadError || (scopeAvailable && scope === 'mine' ? 'Brak eventów utworzonych przez Ciebie' : 'Brak eventów')}
            </Text>
            {!loadError && scopeAvailable && scope === 'mine' && (
              <TouchableOpacity accessibilityRole="button" onPress={() => setScope('all')}>
                <Text style={styles.scopeHint}>Pokaż wszystkie eventy</Text>
              </TouchableOpacity>
            )}
            {loadError && (
              <TouchableOpacity style={styles.retryButton} onPress={() => void fetchEvents(true)}>
                <Feather name="refresh-cw" size={14} color={colors.background.primary} />
                <Text style={styles.retryButtonText}>Spróbuj ponownie</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />
      </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background.primary,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.secondary,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 8,
  },
  viewRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.md, marginTop: spacing.sm },
  searchInRow: { flex: 1, marginHorizontal: 0, marginTop: 0 },
  newEvent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.primary.gold,
  },
  newEventText: { color: colors.background.primary, fontSize: 14, fontWeight: '600' },
  scopeRow: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  scopeHint: {
    color: colors.primary.gold,
    fontSize: 14,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text.primary,
    padding: 0,
  },
  filtersRow: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.background.secondary,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  filterChipActive: {
    backgroundColor: colors.primary.gold + '20',
    borderColor: colors.primary.gold,
  },
  filterChipText: {
    fontSize: 12,
    color: colors.text.secondary,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: colors.primary.gold,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingBottom: 20,
  },
  eventCard: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  eventHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  eventCategoryDot: {
    width: 16,
    alignItems: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  eventInfo: {
    flex: 1,
  },
  eventName: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: 14,
    fontWeight: '400',
    color: colors.text.primary,
  },
  colleagueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: colors.background.tertiary,
  },
  colleagueBadgeText: { fontSize: 10, color: colors.text.tertiary, fontWeight: '600' },
  eventOrg: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  eventMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 4,
  },
  eventDate: {
    fontSize: 11,
    color: colors.text.tertiary,
    marginLeft: 2,
  },
  eventLocation: {
    fontSize: 11,
    color: colors.text.tertiary,
    marginLeft: 2,
    flex: 1,
  },
  eventCreator: {
    fontSize: 11,
    color: colors.text.tertiary,
    marginLeft: 2,
    flex: 1,
  },
  eventBilling: {
    fontSize: 11,
    color: colors.primary.gold,
    marginLeft: 2,
    flex: 1,
  },
  eventWedding: {
    fontSize: 11,
    color: colors.primary.gold,
    marginLeft: 2,
    flex: 1,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 12,
  },
  emptyText: {
    fontSize: 14,
    color: colors.text.tertiary,
    textAlign: 'center',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.xs,
    borderRadius: 8,
    backgroundColor: colors.primary.gold,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.background.primary,
  },

  pastEventsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
    gap: 12,
  },

  pastEventsToggleText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 16,
  },

  pastEventsToggleTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: 12,
    fontWeight: '400',
    color: colors.text.primary,
  },

  pastEventsToggleDescription: {
    marginTop: 2,
    fontSize: 10,
    lineHeight: 14,
    color: colors.text.tertiary,
  },
});
