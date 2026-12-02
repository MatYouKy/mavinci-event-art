import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '../../../lib/supabase';
import { createRefreshQueue } from '../../../lib/refreshQueue';
import { useForegroundEffect } from '../../../hooks/useForegroundEffect';
import { useContentWidth, useTabletLayout } from '../../../hooks/useTabletLayout';
import { navigateToEvent, openInCrmWeb } from '../../../navigation/navigationRef';
import { colors, spacing } from '../../../theme';
import { NoticeScope, Segmented, SmallButton, useNotice } from '../../Inquiries/InquiryKit';
import { applyTravelTimes, loadPhasesData, mutatePhaseRow, type PhasesData } from '../../../lib/eventPhaseResources';
import PhaseTimelineBoard from './PhaseTimelineBoard';
import { AddPhaseSheet, EditPhaseSheet } from './PhaseEditSheets';
import { PhaseResources, shortTime } from './PhaseResourceSheets';
import { PhasesPreparation } from './PhasesPreparation';
import { DayContextCard } from './DayContextCard';
import { EMPTY_SCHEDULE_CONTEXT, parseScheduleContext, type ScheduleContext } from '../../../lib/scheduleContext';

/*
 * „Timeline” eventu (CRM: zakładka Harmonogram) — fazy z godzinami, kto w nich pracuje (godziny pracy osoby) i które auta
 * z kierowcami są w fazie. Dane z tych samych tabel co CRM i Mac (`event_phases`, `event_phase_assignments`,
 * `event_phase_vehicles`, `event_phase_equipment`, zespół i auta eventu), widoczność wynika z RLS.
 * Dwa widoki: „Oś czasu” (domyślnie na tablecie — pełny harmonogram jak w CRM i na Macu: podziałka, agenda, „Teraz”, fazy,
 * zasoby, powiększenie, przesuwanie faz na osi dla osób z edycją eventu — `PhaseTimelineBoard`) i „Fazy” (karty faz,
 * domyślnie na telefonie). Wybór widoku zapamiętany na urządzeniu.
 * Osoby z edycją eventu ustalają fazy w aplikacji: „Dodaj fazę”, „Edytuj fazę” i „Usuń fazę” (w obu widokach — `PhaseEditSheets`),
 * przesuwanie i zmiana długości na osi, „Osoby i auta” fazy (przypisania z konfliktami obsady, godziny pracy, auta z buforem
 * i kolizjami — `PhaseResourceSheets`), „Przygotowanie harmonogramu” krok po kroku z „Czasami przejazdu z logistyki”
 * i wysyłką harmonogramu zespołowi (`PhasesPreparation`) — przez serwer CRM jak na Macu (`eventPhaseResources.ts`).
 * Kontekst dnia (RPC `get_event_schedule_context`, jak CRM i Mac): „Inne eventy tego dnia” (wspólni ludzie, auta albo to samo
 * miejsce) — tory na osi czasu albo lista w widoku „Fazy”, zajęcia ludzi i aut poza eventem, kolizje i za mało czasu na przejazd
 * (`DayContextCard`); przełącznik „Inne eventy” zapamiętany na urządzeniu.
 */

export type Phase = {
  id: string;
  name: string;
  description: string | null;
  notes: string | null;
  start: string | null;
  end: string | null;
  color: string | null;
  typeName: string | null;
  /** Załadunek i rozładunek (przełącznik na osi, jak `isWarehousePhase`). */
  warehouse: boolean;
};

export type PhasePerson = {
  id: string;
  phaseId: string;
  employeeId: string;
  name: string;
  role: string | null;
  workStart: string | null;
  workEnd: string | null;
  /** Czas przypisania na osi zasobów (jak CRM: `assignment_start` → `phase_work_start` → faza). */
  assignmentStart: string | null;
  assignmentEnd: string | null;
  status: string;
  avatarUrl: string | null;
  avatarMetadata: unknown;
};

export type PhaseVehicle = {
  id: string;
  phaseId: string;
  vehicleId: string | null;
  name: string;
  driverId: string | null;
  driver: string | null;
  start: string | null;
  end: string | null;
  purpose: string | null;
};

export type PhaseEquipment = {
  id: string;
  phaseId: string;
  /** Sprzęt, zestaw albo kabel — jeden wiersz zasobu na osi. */
  itemKey: string;
  name: string;
  quantity: number;
  start: string | null;
  end: string | null;
};

export type TeamMember = { employeeId: string; name: string; avatarUrl: string | null; avatarMetadata: unknown };
export type EventVehicle = { id: string; vehicleId: string | null; name: string; availableFrom: string | null; availableUntil: string | null };

export type TimelineData = {
  phases: Phase[];
  people: PhasePerson[];
  vehicles: PhaseVehicle[];
  equipment: PhaseEquipment[];
  team: TeamMember[];
  eventVehicles: EventVehicle[];
  /** Główne godziny eventu (pas „Agenda” na osi). */
  agenda: { start: string; end: string } | null;
  /** Kontekst dnia (pusty bez funkcji w bazie albo bez dostępu). */
  context: ScheduleContext;
};

type TimelineView = 'axis' | 'cards';
const VIEW_OPTIONS: ReadonlyArray<{ id: TimelineView; label: string }> = [
  { id: 'axis', label: 'Oś czasu' },
  { id: 'cards', label: 'Fazy' },
];
const VIEW_KEY = 'mavinci.eventTimeline.view';
let rememberedView: TimelineView | null = null;
const CONTEXT_KEY = 'mavinci.eventTimeline.dayContext';
let rememberedContext: boolean | null = null;

const STATUS_LABELS: Record<string, string> = { pending: 'Oczekuje', accepted: 'Potwierdzone', rejected: 'Odrzucone' };

const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);
const fullName = (row: any) => [row?.name, row?.surname].filter(Boolean).join(' ').trim();

const dayFormatter = (value: Date) =>
  value.toLocaleDateString('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit' });
const timeFormatter = (value: Date) => value.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', hour12: false });

/** „pt. 14.11, 08:00 – 12:30”, „pt. 14.11, 22:00 – sob. 15.11, 02:00”. */
export function phaseRange(start: string | null, end: string | null): string {
  const from = start ? new Date(start) : null;
  const to = end ? new Date(end) : null;
  if (!from || Number.isNaN(from.getTime())) return 'Bez godzin';
  const head = `${dayFormatter(from)}, ${timeFormatter(from)}`;
  if (!to || Number.isNaN(to.getTime())) return head;
  const sameDay = from.toDateString() === to.toDateString();
  return `${head} – ${sameDay ? timeFormatter(to) : `${dayFormatter(to)}, ${timeFormatter(to)}`}`;
}

function durationLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const minutes = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ''}` : `${rest} min`;
}

const WAREHOUSE_PHASES = ['załadunek', 'rozładunek'];

async function fetchTimeline(eventId: string): Promise<TimelineData> {
  const [phases, event, team, eventVehicles, dayContext] = await Promise.all([
    supabase
      .from('event_phases')
      .select('id, name, description, notes, start_time, end_time, sequence_order, color, phase_type:event_phase_types(name, color)')
      .eq('event_id', eventId)
      .order('start_time', { ascending: true }),
    supabase.from('events').select('event_date, event_end_date').eq('id', eventId).maybeSingle(),
    supabase
      .from('employee_assignments')
      .select('employee_id, status, employee:employees!employee_assignments_employee_id_fkey(id, name, surname, nickname, avatar_url, avatar_metadata)')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true }),
    supabase
      .from('event_vehicles')
      .select('id, vehicle_id, status, vehicle_available_from, vehicle_available_until, vehicle:vehicles!event_vehicles_vehicle_id_fkey(name, registration_number, brand, model)')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true }),
    supabase.rpc('get_event_schedule_context', { p_event_id: eventId }),
  ]);
  if (phases.error) throw phases.error;
  const rows = (phases.data ?? []) as any[];
  const ids = rows.map((row) => row.id);
  const empty = { data: [], error: null };
  const [people, vehicles, equipment] = ids.length
    ? await Promise.all([
        supabase
          .from('event_phase_assignments')
          .select(
            'id, phase_id, employee_id, role, phase_work_start, phase_work_end, assignment_start, assignment_end, invitation_status, employee:employees!event_phase_assignments_employee_id_fkey(id, name, surname, nickname, avatar_url, avatar_metadata)',
          )
          .in('phase_id', ids),
        supabase
          .from('event_phase_vehicles')
          .select(
            'id, phase_id, vehicle_id, driver_id, assigned_start, assigned_end, purpose, vehicle:vehicles!event_phase_vehicles_vehicle_id_fkey(name, registration_number, brand, model), driver:employees!event_phase_vehicles_driver_id_fkey(id, name, surname)',
          )
          .in('phase_id', ids),
        supabase
          .from('event_phase_equipment')
          .select('id, phase_id, equipment_item_id, equipment_kit_id, cable_id, quantity, assigned_start, assigned_end, item:equipment_items(name), kit:equipment_kits(name), cable:cables(name)')
          .in('phase_id', ids),
      ])
    : [empty, empty, empty];
  const vehicleLabel = (vehicle: any) => {
    const label = vehicle?.name || [vehicle?.brand, vehicle?.model].filter(Boolean).join(' ') || 'Pojazd';
    return vehicle?.registration_number ? `${label} · ${vehicle.registration_number}` : label;
  };
  const eventRow = event.error ? null : (event.data as { event_date?: string | null; event_end_date?: string | null } | null);
  return {
    phases: rows.map((row) => {
      const type = one<any>(row.phase_type);
      return {
        id: String(row.id),
        name: row.name || type?.name || 'Faza',
        description: row.description ?? null,
        notes: row.notes ?? null,
        start: row.start_time ?? null,
        end: row.end_time ?? null,
        color: row.color || type?.color || null,
        typeName: type?.name && type.name !== row.name ? type.name : null,
        warehouse: WAREHOUSE_PHASES.includes(String(type?.name || row.name || '').trim().toLowerCase()),
      };
    }),
    // Brak dostępu do obsady, aut lub sprzętu faz (RLS) — fazy pokazujemy bez tych sekcji.
    people: people.error
      ? []
      : ((people.data ?? []) as any[]).map((row) => {
          const employee = one<any>(row.employee);
          return {
            id: String(row.id),
            phaseId: String(row.phase_id),
            employeeId: String(row.employee_id || ''),
            name: employee?.nickname || fullName(employee) || 'Pracownik',
            role: row.role ?? null,
            workStart: row.phase_work_start ?? row.assignment_start ?? null,
            workEnd: row.phase_work_end ?? row.assignment_end ?? null,
            assignmentStart: row.assignment_start ?? row.phase_work_start ?? null,
            assignmentEnd: row.assignment_end ?? row.phase_work_end ?? null,
            status: row.invitation_status || 'pending',
            avatarUrl: employee?.avatar_url ?? null,
            avatarMetadata: employee?.avatar_metadata ?? null,
          };
        }),
    vehicles: vehicles.error
      ? []
      : ((vehicles.data ?? []) as any[]).map((row) => {
          const driver = one<any>(row.driver);
          return {
            id: String(row.id),
            phaseId: String(row.phase_id),
            vehicleId: row.vehicle_id ? String(row.vehicle_id) : null,
            name: vehicleLabel(one<any>(row.vehicle)),
            driverId: row.driver_id ? String(row.driver_id) : null,
            driver: driver ? fullName(driver) || null : null,
            start: row.assigned_start ?? null,
            end: row.assigned_end ?? null,
            purpose: row.purpose ?? null,
          };
        }),
    equipment: equipment.error
      ? []
      : ((equipment.data ?? []) as any[]).map((row) => ({
          id: String(row.id),
          phaseId: String(row.phase_id),
          itemKey: String(row.equipment_item_id || row.equipment_kit_id || row.cable_id || row.id),
          name: one<any>(row.item)?.name || one<any>(row.kit)?.name || one<any>(row.cable)?.name || 'Sprzęt',
          quantity: Number(row.quantity) || 1,
          start: row.assigned_start ?? null,
          end: row.assigned_end ?? null,
        })),
    team: team.error
      ? []
      : ((team.data ?? []) as any[]).flatMap((row) => {
          const employee = one<any>(row.employee);
          if (!row.employee_id || row.status === 'rejected') return [];
          return [{
            employeeId: String(row.employee_id),
            name: employee?.nickname || fullName(employee) || 'Pracownik',
            avatarUrl: employee?.avatar_url ?? null,
            avatarMetadata: employee?.avatar_metadata ?? null,
          }];
        }),
    eventVehicles: eventVehicles.error
      ? []
      : ((eventVehicles.data ?? []) as any[])
          .filter((row) => (row.status ?? 'planned') !== 'cancelled')
          .map((row) => ({
            id: String(row.id),
            vehicleId: row.vehicle_id ? String(row.vehicle_id) : null,
            name: vehicleLabel(one<any>(row.vehicle)),
            availableFrom: row.vehicle_available_from ?? null,
            availableUntil: row.vehicle_available_until ?? null,
          })),
    agenda: eventRow?.event_date ? { start: eventRow.event_date, end: eventRow.event_end_date || eventRow.event_date } : null,
    context: dayContext.error ? EMPTY_SCHEDULE_CONTEXT : parseScheduleContext(dayContext.data),
  };
}

export function TimelineTab({
  eventId,
  currentEmployeeId,
  canEdit,
  refreshKey,
  onOpenLogistics,
  onChanged,
}: {
  eventId: string;
  currentEmployeeId: string | null;
  /** Osoba może edytować harmonogram (fazy, osoby i auta na fazach, przygotowanie harmonogramu). */
  canEdit?: boolean;
  /** Zmiana wartości wymusza odświeżenie (pociągnięcie ekranu). */
  refreshKey?: number;
  /** „Logistyka” w przygotowaniu harmonogramu — zakładka aplikacji (bez niej — CRM). */
  onOpenLogistics?: () => void;
  /** Po zmianie obsady faz (np. osoba spoza zespołu dołączona do eventu) — odświeżenie karty eventu. */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<{ eventId: string; data: TimelineData } | null>(null);
  const [error, setError] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const width = useContentWidth();
  const { tablet } = useTabletLayout();
  const twoColumns = width >= 720;
  // Widok: zapamiętany wybór albo — domyślnie — oś czasu na tablecie i karty faz na telefonie.
  const [view, setView] = useState<TimelineView>(() => rememberedView ?? (tablet ? 'axis' : 'cards'));
  useEffect(() => {
    if (rememberedView) return;
    let active = true;
    AsyncStorage.getItem(VIEW_KEY)
      .then((saved) => {
        if (!active || (saved !== 'axis' && saved !== 'cards')) return;
        rememberedView = saved;
        setView(saved);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const changeView = (next: TimelineView) => {
    rememberedView = next;
    setView(next);
    void AsyncStorage.setItem(VIEW_KEY, next).catch(() => undefined);
  };
  // „Inne eventy tego dnia” — domyślnie widoczne, wybór zapamiętany na urządzeniu.
  const [showContext, setShowContext] = useState(() => rememberedContext ?? true);
  useEffect(() => {
    if (rememberedContext != null) return;
    let active = true;
    AsyncStorage.getItem(CONTEXT_KEY)
      .then((saved) => {
        if (!active || (saved !== 'on' && saved !== 'off')) return;
        rememberedContext = saved === 'on';
        setShowContext(rememberedContext);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const toggleContext = () => {
    const next = !showContext;
    rememberedContext = next;
    setShowContext(next);
    void AsyncStorage.setItem(CONTEXT_KEY, next ? 'on' : 'off').catch(() => undefined);
  };
  const openEvent = useCallback((id: string) => navigateToEvent(id, 'timeline'), []);
  const readVersion = useRef(0);
  const phaseIds = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    const version = ++readVersion.current;
    try {
      const data = await fetchTimeline(eventId);
      if (version !== readVersion.current) return;
      phaseIds.current = new Set(data.phases.map((phase) => phase.id));
      setState({ eventId, data });
      setError('');
    } catch {
      if (version === readVersion.current) setError('Nie udało się pobrać harmonogramu. Spróbuj ponownie.');
    }
  }, [eventId]);

  useEffect(() => {
    setMineOnly(false);
  }, [eventId]);

  // Zasoby faz i przygotowanie harmonogramu (osoby z edycją eventu) — dane harmonogramu z serwera CRM, jak na Macu.
  const [resources, setResources] = useState<{ eventId: string; data: PhasesData } | null>(null);
  const [resourcesFailed, setResourcesFailed] = useState(false);
  const resourcesVersion = useRef(0);
  const loadResources = useCallback(async () => {
    if (!canEdit) return;
    const version = ++resourcesVersion.current;
    try {
      const next = await loadPhasesData(eventId);
      if (version !== resourcesVersion.current) return;
      setResources({ eventId, data: next });
      setResourcesFailed(false);
    } catch {
      // Bez serwera CRM — harmonogram bez zasobów i przygotowania (fazy działają dalej).
      if (version === resourcesVersion.current) setResourcesFailed(true);
    }
  }, [canEdit, eventId]);
  const refreshAll = useCallback(async () => {
    await Promise.all([load(), loadResources()]);
  }, [load, loadResources]);

  useForegroundEffect(
    (signal) => {
      const queue = createRefreshQueue(signal, () => refreshAll());
      void queue.refresh();
      const inPhases = (payload: { new?: any; old?: any }) => {
        const row = (payload.new && Object.keys(payload.new).length ? payload.new : payload.old) as { phase_id?: string } | undefined;
        if (!row?.phase_id || phaseIds.current.has(row.phase_id)) queue.schedule();
      };
      const channel = supabase
        .channel(`mobile-event-timeline-${eventId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'event_phases', filter: `event_id=eq.${eventId}` }, queue.schedule)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'event_phase_assignments' }, inPhases)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'event_phase_vehicles' }, inPhases)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'event_phase_equipment' }, inPhases)
        .subscribe();
      return () => {
        readVersion.current++;
        resourcesVersion.current++;
        return supabase.removeChannel(channel);
      };
    },
    [eventId, refreshAll],
  );

  const lastRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefreshKey.current) return;
    lastRefreshKey.current = refreshKey;
    void refreshAll();
  }, [refreshKey, refreshAll]);

  // Ustalanie faz (osoby z edycją eventu): nowa faza, edycja, usunięcie — okno ładowania i komunikat jak w innych oknach aplikacji.
  const notice = useNotice();
  const [adding, setAdding] = useState(false);
  const [editingPhase, setEditingPhase] = useState<Phase | null>(null);
  const [resourcesPhaseId, setResourcesPhaseId] = useState<string | null>(null);
  useEffect(() => {
    setAdding(false);
    setEditingPhase(null);
    setResourcesPhaseId(null);
  }, [eventId]);
  const sheetOpen = adding || Boolean(editingPhase) || Boolean(resourcesPhaseId);
  const closeResources = useCallback(() => setResourcesPhaseId(null), []);
  const resourcesChanged = useCallback(async () => {
    await refreshAll();
    onChanged?.();
  }, [refreshAll, onChanged]);

  // „Zastosuj czasy przejazdu z logistyki”: brakujące fazy przejazdu serwer tworzy od razu, nowe końce istniejących faz
  // przejazdu — do potwierdzenia (na Macu i w CRM jako zmiany na osi do zapisania).
  const applyTravel = async () => {
    const reply = await notice.run('Pobieranie czasów z logistyki…', () => applyTravelTimes(eventId));
    if (!reply) return;
    const phaseList = state?.data.phases ?? [];
    const changes = Object.entries(reply.drafts)
      .map(([id, range]) => ({ id, range, phase: phaseList.find((item) => item.id === id) }))
      .filter((item) => item.phase
        && (Date.parse(item.phase.start || '') !== Date.parse(item.range.start) || Date.parse(item.phase.end || '') !== Date.parse(item.range.end)));
    await refreshAll();
    if (!changes.length) {
      // Bez zmian do zatwierdzenia: fazy przejazdu utworzone przez serwer albo czasy już zgodne; bez trasy — wskazówka z serwera.
      notice.notify(reply.ok ? 'Czasy przejazdu z logistyki są w harmonogramie — sprawdź godziny faz przejazdu.' : reply.message || 'Brak czasów przejazdu w logistyce.', !reply.ok);
      return;
    }
    Alert.alert('Zastosować czasy przejazdu?',
      `${changes.map((item) => `${item.phase?.name}: ${shortTime(item.range.start)} – ${shortTime(item.range.end)} (było do ${shortTime(item.phase?.end)})`).join('\n')}\n\nCzasy z estymacji trasy w Logistyce.`,
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Zapisz',
          onPress: () => {
            void notice.run('Zapisywanie czasów przejazdu…', async () => {
              for (const item of changes) {
                await mutatePhaseRow(eventId, 'event_phases', 'update', item.id, { start_time: item.range.start, end_time: item.range.end });
              }
              return true;
            }, 'Czasy przejazdu z logistyki zapisane').then(() => void refreshAll());
          },
        },
      ]);
  };

  const removePhase = (phase: Phase) => {
    Alert.alert('Usuń fazę', `Czy na pewno chcesz usunąć fazę „${phase.name}”? Wszystkie przypisania zostaną utracone.`, [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń',
        style: 'destructive',
        onPress: () => {
          void notice
            .run('Usuwanie fazy…', async () => {
              const { data: removed, error: removeError } = await supabase.from('event_phases').delete().eq('id', phase.id).select('id');
              if (removeError) throw new Error(removeError.message || 'Błąd podczas usuwania fazy');
              if (!removed?.length) throw new Error('Nie masz uprawnień do usunięcia tej fazy.');
              return true;
            }, 'Faza usunięta')
            .then((done) => {
              if (done) void refreshAll();
            });
        },
      },
    ]);
  };

  const data = state?.eventId === eventId ? state.data : null;

  if (!data) {
    return (
      <View style={styles.centered}>
        {error ? (
          <>
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => void refreshAll()}>
              <Text style={styles.link}>Odśwież</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator color={colors.primary.gold} />
        )}
      </View>
    );
  }

  const myPhaseIds = new Set(
    [
      ...data.people.filter((person) => person.employeeId === currentEmployeeId),
      ...data.vehicles.filter((vehicle) => vehicle.driverId === currentEmployeeId),
    ].map((row) => row.phaseId),
  );
  const phases = mineOnly ? data.phases.filter((phase) => myPhaseIds.has(phase.id)) : data.phases;
  const hasContext = data.context.events.length > 0 || data.context.people.length > 0 || data.context.vehicles.length > 0;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.heading}>Timeline</Text>
          <Text style={styles.description}>Fazy eventu, kto w nich pracuje i którymi autami.</Text>
        </View>
        {canEdit && (
          <TouchableOpacity accessibilityRole="button" style={[styles.crmButton, styles.addButton]} onPress={() => setAdding(true)}>
            <Feather name="plus" size={14} color={colors.background.primary} />
            <Text style={[styles.crmText, styles.addText]}>Dodaj fazę</Text>
          </TouchableOpacity>
        )}
        {canEdit && (
          <TouchableOpacity
            accessibilityRole="link"
            style={styles.crmButton}
            onPress={() => openInCrmWeb(`/crm/events/${eventId}?tab=phases`)}
          >
            <Feather name="external-link" size={14} color={colors.primary.gold} />
            <Text style={styles.crmText}>Edytuj w CRM</Text>
          </TouchableOpacity>
        )}
      </View>

      {canEdit && resources?.eventId === eventId ? (
        <PhasesPreparation
          eventId={eventId}
          data={resources.data}
          notice={notice}
          onAddPhase={() => setAdding(true)}
          onApplyTravel={() => void applyTravel()}
          onOpenLogistics={onOpenLogistics}
          onChanged={resourcesChanged}
        />
      ) : null}

      {(data.phases.length > 0 || hasContext) && (
        <View style={[styles.viewRow, styles.viewRowWrap]}>
          {data.phases.length > 0 ? <Segmented value={view} options={VIEW_OPTIONS} onChange={changeView} /> : null}
          {hasContext ? (
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityState={{ checked: showContext }}
              accessibilityLabel="Inne eventy tego dnia"
              onPress={toggleContext}
              style={[styles.chip, styles.contextChip, showContext && styles.chipActive]}
            >
              <Feather name="layers" size={13} color={showContext ? colors.primary.gold : colors.text.secondary} />
              <Text style={[styles.chipText, showContext && styles.chipTextActive]}>
                Inne eventy{data.context.events.length ? ` (${data.context.events.length})` : ''}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {myPhaseIds.size > 0 && (
        <View style={styles.filters}>
          {[
            { key: false, label: `Wszystkie (${data.phases.length})` },
            { key: true, label: `Moje fazy (${myPhaseIds.size})` },
          ].map((option) => (
            <TouchableOpacity
              key={String(option.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: mineOnly === option.key }}
              onPress={() => setMineOnly(option.key)}
              style={[styles.chip, mineOnly === option.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, mineOnly === option.key && styles.chipTextActive]}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}

      {notice.scope.toast && !sheetOpen ? (
        <View style={[styles.notice, notice.scope.toast.error && styles.noticeError]} accessibilityLiveRegion="polite">
          <Feather
            name={notice.scope.toast.error ? 'alert-circle' : 'check-circle'}
            size={16}
            color={notice.scope.toast.error ? colors.status.error : colors.status.success}
          />
          <Text style={styles.noticeText}>{notice.scope.toast.text}</Text>
        </View>
      ) : null}

      {showContext && hasContext ? (
        <DayContextCard data={data} context={data.context} showEvents={view === 'cards' || phases.length === 0} onOpenEvent={openEvent} />
      ) : null}

      {phases.length === 0 ? (
        <View style={styles.empty}>
          <Feather name="clock" size={36} color={colors.text.tertiary} />
          <Text style={styles.emptyText}>Nie dodano jeszcze faz w harmonogramie.</Text>
          {canEdit && !mineOnly ? <SmallButton label="Dodaj fazę" icon="plus" primary onPress={() => setAdding(true)} /> : null}
        </View>
      ) : view === 'axis' ? (
        <PhaseTimelineBoard
          data={data}
          phases={phases}
          myPhaseIds={myPhaseIds}
          currentEmployeeId={currentEmployeeId}
          canEdit={Boolean(canEdit)}
          onSaved={() => void refreshAll()}
          onEditPhase={setEditingPhase}
          onDeletePhase={removePhase}
          onPhaseResources={canEdit ? (phase) => setResourcesPhaseId(phase.id) : undefined}
          context={showContext ? data.context : null}
          onOpenEvent={openEvent}
        />
      ) : (
        <View style={[styles.grid, twoColumns && styles.gridTwo]}>
          {phases.map((phase) => {
            const people = data.people.filter((person) => person.phaseId === phase.id);
            const vehicles = data.vehicles.filter((vehicle) => vehicle.phaseId === phase.id);
            const duration = durationLabel(phase.start, phase.end);
            const mine = myPhaseIds.has(phase.id);
            return (
              <View
                key={phase.id}
                style={[styles.card, twoColumns && styles.cardHalf, mine && styles.cardMine, { borderLeftColor: phase.color || colors.primary.gold }]}
              >
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.phaseName}>{phase.name}</Text>
                    {!!phase.typeName && <Text style={styles.meta}>{phase.typeName}</Text>}
                  </View>
                  {mine && (
                    <View style={styles.mineBadge}>
                      <Text style={styles.mineText}>Twoja faza</Text>
                    </View>
                  )}
                  {canEdit && (
                    <>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Osoby i auta w fazie ${phase.name}`} hitSlop={8}
                        onPress={() => setResourcesPhaseId(phase.id)} style={styles.cardIcon}>
                        <Feather name="users" size={15} color={colors.primary.gold} />
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edytuj fazę ${phase.name}`} hitSlop={8}
                        onPress={() => setEditingPhase(phase)} style={styles.cardIcon}>
                        <Feather name="edit-2" size={15} color={colors.primary.gold} />
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Usuń fazę ${phase.name}`} hitSlop={8}
                        onPress={() => removePhase(phase)} style={styles.cardIcon}>
                        <Feather name="trash-2" size={15} color={colors.status.error} />
                      </TouchableOpacity>
                    </>
                  )}
                </View>
                <View style={styles.timeRow}>
                  <Feather name="clock" size={13} color={colors.primary.gold} />
                  <Text style={styles.timeText}>{phaseRange(phase.start, phase.end)}</Text>
                  {!!duration && <Text style={styles.meta}>{duration}</Text>}
                </View>
                {!!phase.description && <Text style={styles.body}>{phase.description}</Text>}
                {!!phase.notes && <Text style={styles.notes}>{phase.notes}</Text>}

                {people.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Zespół ({people.length})</Text>
                    {people.map((person) => {
                      const isMe = person.employeeId === currentEmployeeId;
                      const ownHours =
                        person.workStart && (person.workStart !== phase.start || person.workEnd !== phase.end)
                          ? phaseRange(person.workStart, person.workEnd)
                          : null;
                      return (
                        <View key={person.id} style={styles.line}>
                          <Feather name="user" size={12} color={isMe ? colors.primary.gold : colors.text.tertiary} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.lineText, isMe && styles.lineMine]}>
                              {person.name}
                              {isMe ? ' (Ty)' : ''}
                              {person.role ? <Text style={styles.meta}>{` · ${person.role}`}</Text> : null}
                            </Text>
                            {!!ownHours && <Text style={styles.meta}>Praca: {ownHours}</Text>}
                          </View>
                          {person.status !== 'accepted' && (
                            <Text style={[styles.status, person.status === 'rejected' && { color: colors.status.error }]}>
                              {STATUS_LABELS[person.status] || person.status}
                            </Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}

                {vehicles.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Auta ({vehicles.length})</Text>
                    {vehicles.map((vehicle) => {
                      const isMe = vehicle.driverId === currentEmployeeId;
                      return (
                        <View key={vehicle.id} style={styles.line}>
                          <Feather name="truck" size={12} color={isMe ? colors.primary.gold : colors.text.tertiary} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.lineText}>{vehicle.name}</Text>
                            <Text style={[styles.meta, isMe && styles.lineMine]}>
                              Kierowca: {vehicle.driver || 'nieprzypisany'}
                              {isMe ? ' (Ty)' : ''}
                              {vehicle.purpose ? ` · ${vehicle.purpose}` : ''}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <NoticeScope value={notice.scope}>
        <AddPhaseSheet eventId={eventId} visible={adding} phases={data.phases} notice={notice} onClose={() => setAdding(false)} onSaved={() => void refreshAll()} />
        <EditPhaseSheet phase={editingPhase} phases={data.phases} notice={notice} onClose={() => setEditingPhase(null)} onSaved={() => void refreshAll()} />
        <PhaseResources
          eventId={eventId}
          phaseId={resourcesPhaseId}
          data={resources?.eventId === eventId ? resources.data : null}
          failed={resourcesFailed}
          onRetry={() => void loadResources()}
          notice={notice}
          onClose={closeResources}
          onChanged={resourcesChanged}
        />
      </NoticeScope>
      <Modal visible={Boolean(notice.busy) && !sheetOpen} transparent animationType="fade" onRequestClose={() => undefined}>
        <View style={styles.busy}>
          <View style={styles.busyCard}>
            <ActivityIndicator color={colors.primary.gold} />
            <Text style={styles.noticeText}>{notice.busy}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.md, gap: 12 },
  centered: { padding: 40, alignItems: 'center', gap: 10 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 },
  headerText: { flex: 1, minWidth: 200 },
  heading: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 16, fontWeight: '400', color: colors.text.primary },
  description: { marginTop: 4, fontSize: 12, lineHeight: 18, color: colors.text.tertiary },
  crmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.border.hover,
  },
  crmText: { fontSize: 12, fontWeight: '600', color: colors.primary.gold },
  addButton: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  addText: { color: colors.background.primary },
  cardIcon: { padding: 4 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.background.elevated,
    borderWidth: 1,
    borderColor: colors.border.hover,
  },
  noticeError: { borderColor: colors.status.error },
  noticeText: { flex: 1, color: colors.text.primary, fontSize: 13 },
  busy: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  busyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: 16,
    backgroundColor: colors.background.elevated,
    borderWidth: 1,
    borderColor: colors.border.hover,
  },
  filters: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  viewRow: { flexDirection: 'row' },
  viewRowWrap: { flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  contextChip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  chipActive: { borderColor: colors.primary.gold, backgroundColor: colors.primary.gold + '1f' },
  chipText: { fontSize: 12, color: colors.text.secondary },
  chipTextActive: { color: colors.primary.gold, fontWeight: '600' },
  error: { color: colors.status.error, fontSize: 13 },
  link: { color: colors.primary.gold, paddingVertical: 8 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 50 },
  emptyText: { fontSize: 13, color: colors.text.tertiary, textAlign: 'center' },
  grid: { gap: 10 },
  gridTwo: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: {
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderLeftWidth: 4,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  cardHalf: { width: '49%' },
  cardMine: { borderColor: colors.primary.gold + '66' },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  phaseName: { fontFamily: 'MBFAtom', textTransform: 'uppercase', fontSize: 14, fontWeight: '400', color: colors.text.primary },
  meta: { fontSize: 11, color: colors.text.tertiary },
  mineBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.primary.gold + '22' },
  mineText: { fontSize: 10, fontWeight: '700', color: colors.primary.gold },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  timeText: { fontSize: 13, color: colors.text.primary },
  body: { fontSize: 12, lineHeight: 17, color: colors.text.secondary },
  notes: { fontSize: 12, lineHeight: 17, color: colors.text.tertiary, fontStyle: 'italic' },
  section: { gap: 6, borderTopWidth: 1, borderTopColor: colors.border.default, paddingTop: 8 },
  sectionTitle: { fontSize: 11, fontWeight: '600', color: colors.text.secondary },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  lineText: { fontSize: 13, color: colors.text.primary },
  lineMine: { color: colors.primary.gold, fontWeight: '600' },
  status: { fontSize: 10, fontWeight: '700', color: colors.status.warning },
});
