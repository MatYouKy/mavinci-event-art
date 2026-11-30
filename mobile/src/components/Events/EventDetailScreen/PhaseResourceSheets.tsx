import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import {
  Chip, DateTimeField, Label, Segmented, SelectField, SelectList, Sheet, SheetActions, SmallButton, afterModal, kit, useNotice, type SelectOption,
} from '../../Inquiries/InquiryKit';
import {
  assignEmployeeToPhases, assignVehicleToPhases, employeePhaseConflicts, mutatePhaseRow, phaseEmployeeOptions, phaseVehicleConflicts,
  phaseVehicleOptions, resourceTimeFields, type EmployeePhaseConflict, type PhaseEmployeeOptions, type PhaseVehicleConflict,
  type PhaseVehicleOptions, type PhasesAssignment, type PhasesData, type PhasesPhase, type PhasesVehicle,
} from '../../../lib/eventPhaseResources';
import { colors, glow, spacing, tone } from '../../../theme';

/*
 * Osoby i auta na fazach w telefonie i na tablecie — 1:1 z panelem zasobów fazy i oknami przypisań w CRM
 * (`PhaseResourcesPanel`, `AddPhaseAssignmentModal`, `AddPhaseVehicleModal`) i na Macu (`PhaseResourcesPanel`,
 * `AddPhaseAssignmentSheet`, `AddPhaseVehicleSheet`):
 * - zasoby fazy: pracownicy (zespół i przypisani, status zaproszenia, przypisanie i godziny pracy, rola, zaakceptowane
 *   nakładanie pracy z uzasadnieniem), sprzęt eventu, pojazdy (zakres, kierowca); „Godziny pracy” / „Godziny auta”
 *   (w CRM i na Macu — przeciąganie paska na osi zasobów), „Wyrównaj do fazy”, „Usuń z fazy”;
 * - „Dodaj pracownika do timeline”: osoba (najpierw zespół eventu), rola, etapy albo wszystkie, sprawdzenie konfliktów obsady
 *   (nieobecność blokuje, inna realizacja — świadoma akceptacja z uzasadnieniem min. 10 znaków), osoba spoza zespołu dostaje
 *   dostęp do eventu;
 * - „Przypisz pojazd do fazy”: flota (bez przyczep, niedostępne pominięte), kolejne fazy, bufor przed i po, kierowca, cel,
 *   notatki, łączny zakres rezerwacji i kolizje z innymi eventami (blokują zapis).
 * Zapisy przez serwer CRM (`eventPhaseResources.ts`), okno ładowania i komunikat — `useNotice` zakładki.
 */

type Notice = ReturnType<typeof useNotice>;
type HoursTarget = {
  table: 'event_phase_assignments' | 'event_phase_vehicles';
  id: string;
  title: string;
  start: string | null;
  end: string | null;
  phase: PhasesPhase;
};

const ROLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'technician', label: 'Technik' }, { id: 'dj', label: 'DJ' }, { id: 'konferansjer', label: 'Konferansjer' }, { id: 'assistant', label: 'Asystent' },
  { id: 'specialist', label: 'Specjalista' }, { id: 'coordinator', label: 'Koordynator' }, { id: 'driver', label: 'Kierowca' },
];
const roleLabel = (role: string) => ROLES.find((item) => item.id === role)?.label || role;
const STATUS: Record<string, { label: string; icon: React.ComponentProps<typeof Feather>['name']; color: string }> = {
  accepted: { label: 'Zaakceptowane', icon: 'check-circle', color: '#4ade80' },
  rejected: { label: 'Odrzucone', icon: 'x-circle', color: '#f87171' },
  pending: { label: 'Oczekuje', icon: 'alert-circle', color: '#facc15' },
};
const BLOCKED_VEHICLES = ['inactive', 'in_service', 'under_repair', 'sold', 'scrapped'];
const PURPOSES = ['Transport sprzętu', 'Transport ekipy', 'Transport gości lub klienta', 'Obsługa techniczna', 'Inne'];

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hourCycle: 'h23', ...options });
const shortFormat = fmt({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fullFormat = fmt({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const valid = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? new Date(time) : null;
};
/** „14.11 18:00” (`TimelineText.short`). */
export const shortTime = (value: string | null | undefined) => {
  const date = valid(value);
  return date ? shortFormat.format(date).replace(',', '') : '—';
};
/** „14.11.2026, 18:00”. */
const fullTime = (value: string | null | undefined) => {
  const date = valid(value);
  return date ? fullFormat.format(date) : '—';
};
const hoursMinutes = (start: string | null, end: string | null) => {
  const from = valid(start);
  const to = valid(end);
  if (!from || !to) return '—';
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
};
const plural = (count: number, one: string, few: string, many: string) => {
  if (count === 1) return one;
  const last = count % 10;
  const tens = count % 100;
  return last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? few : many;
};

/**
 * Zasoby fazy z oknami przypisań i godzin (jedno okno naraz — iOS nie pokazuje dwóch okien; po przypisaniu wraca lista zasobów).
 * `phaseId` — otwarta faza (null — zamknięte).
 */
export function PhaseResources({
  eventId,
  phaseId,
  data,
  notice,
  failed = false,
  onRetry,
  onClose,
  onChanged,
}: {
  eventId: string;
  phaseId: string | null;
  /** Harmonogram z serwera CRM (null — wczytywanie). */
  data: PhasesData | null;
  /** Nie udało się wczytać harmonogramu z serwera CRM. */
  failed?: boolean;
  onRetry?: () => void;
  notice: Notice;
  onClose: () => void;
  /** Po zapisie — odświeżenie harmonogramu i zasobów. */
  onChanged: () => Promise<void> | void;
}) {
  const [view, setView] = useState<'resources' | 'employee' | 'vehicle' | 'hours' | null>(null);
  const [hours, setHours] = useState<HoursTarget | null>(null);
  useEffect(() => {
    setView(phaseId ? 'resources' : null);
    setHours(null);
  }, [phaseId]);
  const go = (next: 'resources' | 'employee' | 'vehicle' | 'hours') => {
    setView(null);
    afterModal(() => setView(next));
  };
  const phase = phaseId && data ? data.phases.find((item) => item.id === phaseId) ?? null : null;

  return (
    <>
      <ResourcesSheet
        eventId={eventId}
        visible={view === 'resources'}
        phase={phase}
        data={data}
        missing={Boolean(phaseId && data && !phase)}
        failed={failed && !data}
        onRetry={onRetry}
        notice={notice}
        onClose={onClose}
        onChanged={onChanged}
        onAssign={() => go('employee')}
        onVehicle={() => go('vehicle')}
        onHours={(target) => { setHours(target); go('hours'); }}
      />
      {phase && data ? (
        <>
          <AssignEmployeeSheet eventId={eventId} visible={view === 'employee'} phase={phase} phases={data.phases} notice={notice}
            onBack={() => go('resources')} onSaved={async () => { await onChanged(); go('resources'); }} />
          <AssignVehicleSheet eventId={eventId} visible={view === 'vehicle'} phase={phase} phases={data.phases} notice={notice}
            onBack={() => go('resources')} onSaved={async () => { await onChanged(); go('resources'); }} />
        </>
      ) : null}
      <ResourceHoursSheet eventId={eventId} target={view === 'hours' ? hours : null} notice={notice}
        onBack={() => go('resources')} onSaved={async () => { await onChanged(); go('resources'); }} />
    </>
  );
}

// ── Zasoby fazy ────────────────────────────────────────────────────────────────────────────────────────────────────

function ResourcesSheet({
  eventId, visible, phase, data, missing, failed, onRetry, notice, onClose, onChanged, onAssign, onVehicle, onHours,
}: {
  eventId: string;
  visible: boolean;
  phase: PhasesPhase | null;
  data: PhasesData | null;
  /** Fazy nie ma w harmonogramie (usunięta w międzyczasie albo jeszcze nie odświeżona). */
  missing: boolean;
  failed: boolean;
  onRetry?: () => void;
  notice: Notice;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onAssign: () => void;
  onVehicle: () => void;
  onHours: (target: HoursTarget) => void;
}) {
  const [tab, setTab] = useState<'employees' | 'equipment' | 'vehicles'>('employees');
  const assignments = useMemo(() => (data && phase ? data.assignments.filter((item) => item.phaseId === phase.id) : []), [data, phase]);
  const vehicles = useMemo(() => (data && phase ? data.phaseVehicles.filter((item) => item.phaseId === phase.id) : []), [data, phase]);
  const employees = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    return [...data.team, ...assignments.map((item) => item.employee).filter((item): item is NonNullable<typeof item> => item !== null)]
      .filter((person) => (seen.has(person.id) ? false : (seen.add(person.id), true)));
  }, [data, assignments]);

  const run = async (label: string, action: () => Promise<unknown>, success: string) => {
    const done = await notice.run(label, action, success);
    if (done !== null) await onChanged();
  };
  const remove = (id: string, table: 'event_phase_assignments' | 'event_phase_vehicles') => {
    const vehicle = table === 'event_phase_vehicles';
    Alert.alert(vehicle ? 'Usuń pojazd z fazy' : 'Usuń pracownika z fazy',
      vehicle ? 'Czy na pewno chcesz usunąć ten pojazd z fazy?' : 'Czy na pewno chcesz usunąć tego pracownika z fazy?', [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Usuń', style: 'destructive',
          onPress: () => void run('Usuwanie…', () => mutatePhaseRow(eventId, table, 'delete', id), vehicle ? 'Pojazd usunięty z fazy' : 'Pracownik usunięty z fazy'),
        },
      ]);
  };
  const align = (id: string, table: 'event_phase_assignments' | 'event_phase_vehicles') => {
    if (!phase) return;
    void run('Wyrównywanie do fazy…', () => mutatePhaseRow(eventId, table, 'update', id, resourceTimeFields(table, new Date(phase.start), new Date(phase.end))),
      'Przypisanie wyrównane do fazy');
  };

  const success = notice.scope.toast && !notice.scope.toast.error ? notice.scope.toast.text : null;

  return (
    <Sheet
      visible={visible}
      title={phase?.name || 'Faza'}
      subtitle={phase ? `${shortTime(phase.start)} – ${shortTime(phase.end)} · zasoby przypisane w czasie trwania fazy` : undefined}
      width={640}
      onClose={onClose}
      footer={<TouchableOpacity onPress={onClose} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}
    >
      {failed ? (
        <>
          <Text style={styles.errorText}>Nie udało się wczytać zasobów faz z serwera CRM.</Text>
          {onRetry ? <SmallButton label="Spróbuj ponownie" icon="refresh-cw" onPress={onRetry} /> : null}
        </>
      ) : missing ? (
        <Text style={kit.muted}>Nie ma tej fazy w harmonogramie — mogła zostać usunięta. Zamknij okno i odśwież harmonogram.</Text>
      ) : !data || !phase ? (
        <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Wczytywanie zasobów…</Text></View>
      ) : (
        <>
          <Segmented value={tab} onChange={setTab} options={[
            { id: 'employees', label: `Pracownicy (${employees.length})` },
            { id: 'equipment', label: `Sprzęt (${data.eventEquipment.length})` },
            { id: 'vehicles', label: `Pojazdy (${vehicles.length})` },
          ]} />
          {success ? (
            <View style={styles.success} accessibilityLiveRegion="polite">
              <Feather name="check-circle" size={15} color={colors.status.success} />
              <Text style={[kit.text, kit.flex]}>{success}</Text>
            </View>
          ) : null}
          {tab === 'employees' ? (
            <>
              <SmallButton label="Przypisz do fazy" icon="user-plus" primary onPress={onAssign} />
              {employees.length === 0 ? <Empty icon="user" text="Brak pracowników w evencie" /> : null}
              {employees.map((employee) => {
                const assignment = assignments.find((item) => item.employeeId === employee.id) ?? null;
                return (
                  <View key={employee.id} style={styles.row}>
                    <View style={styles.rowHead}>
                      <View style={styles.avatar}><Text style={styles.avatarText}>{initials(employee.name)}</Text></View>
                      <View style={kit.flex}>
                        <Text style={styles.name}>{employee.name}</Text>
                        {assignment ? <StatusLine status={assignment.status} /> : <Text style={kit.muted}>Nieprzypisany do tej fazy</Text>}
                      </View>
                    </View>
                    {assignment ? (
                      <>
                        <AssignmentDetails assignment={assignment} />
                        <View style={styles.actions}>
                          <SmallButton label="Godziny pracy" icon="clock" onPress={() => onHours({
                            table: 'event_phase_assignments', id: assignment.id, title: employee.name,
                            start: assignment.start ?? assignment.workStart ?? phase.start, end: assignment.end ?? assignment.workEnd ?? phase.end, phase,
                          })} />
                          <SmallButton label="Wyrównaj do fazy" icon="maximize-2" onPress={() => align(assignment.id, 'event_phase_assignments')} />
                          <SmallButton label="Usuń z fazy" icon="trash-2" danger onPress={() => remove(assignment.id, 'event_phase_assignments')} />
                        </View>
                      </>
                    ) : null}
                  </View>
                );
              })}
            </>
          ) : tab === 'equipment' ? (
            data.eventEquipment.length === 0 ? <Empty icon="box" text="Brak sprzętu w tej fazie" /> : data.eventEquipment.map((item, index) => (
              <View key={`${item.id}-${index}`} style={[styles.row, styles.rowHead]}>
                <View style={styles.iconBadge}><Feather name="box" size={15} color={colors.primary.gold} /></View>
                <View style={kit.flex}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={kit.muted}>{item.kind} · Ilość: {item.quantity}</Text>
                </View>
              </View>
            ))
          ) : (
            <>
              <SmallButton label="Przypisz do fazy" icon="truck" primary onPress={onVehicle} />
              {vehicles.length === 0 ? <Empty icon="truck" text="Brak pojazdów w tej fazie" /> : null}
              {vehicles.map((vehicle: PhasesVehicle) => (
                <View key={vehicle.id} style={styles.row}>
                  <View style={styles.rowHead}>
                    <View style={styles.iconBadge}><Feather name="truck" size={15} color={colors.primary.gold} /></View>
                    <View style={kit.flex}>
                      <Text style={styles.name}>{vehicle.name}</Text>
                      <Text style={kit.muted}>{shortTime(vehicle.start)} – {shortTime(vehicle.end)}</Text>
                      {vehicle.driver ? <Text style={kit.muted}>Kierowca: {vehicle.driver}</Text> : null}
                      {vehicle.purpose ? <Text style={kit.muted}>{vehicle.purpose}</Text> : null}
                    </View>
                  </View>
                  <View style={styles.actions}>
                    <SmallButton label="Godziny auta" icon="clock" onPress={() => onHours({
                      table: 'event_phase_vehicles', id: vehicle.id, title: vehicle.name, start: vehicle.start ?? phase.start, end: vehicle.end ?? phase.end, phase,
                    })} />
                    <SmallButton label="Wyrównaj do fazy" icon="maximize-2" onPress={() => align(vehicle.id, 'event_phase_vehicles')} />
                    <SmallButton label="Usuń z fazy" icon="trash-2" danger onPress={() => remove(vehicle.id, 'event_phase_vehicles')} />
                  </View>
                </View>
              ))}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || '?';

function Empty({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  return (
    <View style={styles.empty}>
      <Feather name={icon} size={30} color={colors.text.tertiary} />
      <Text style={kit.muted}>{text}</Text>
    </View>
  );
}

function StatusLine({ status }: { status: string }) {
  const item = STATUS[status] || STATUS.pending;
  return (
    <View style={styles.status}>
      <Feather name={item.icon} size={13} color={tone(item.color)} />
      <Text style={kit.muted}>{item.label}</Text>
    </View>
  );
}

function AssignmentDetails({ assignment }: { assignment: PhasesAssignment }) {
  return (
    <View style={styles.details}>
      <Text style={styles.detail}><Text style={styles.detailLabel}>Przypisanie: </Text>{shortTime(assignment.start)} – {shortTime(assignment.end)}</Text>
      {assignment.workStart && assignment.workEnd ? (
        <>
          <Text style={styles.detail}><Text style={styles.detailLabel}>Praca: </Text>{shortTime(assignment.workStart)} – {shortTime(assignment.workEnd)}</Text>
          <Text style={[styles.detail, { color: colors.primary.gold }]}>Czas pracy: {hoursMinutes(assignment.workStart, assignment.workEnd)}</Text>
        </>
      ) : <Text style={kit.muted}>Przypisany do całej fazy</Text>}
      {assignment.role ? <Text style={styles.role}>{roleLabel(assignment.role)}</Text> : null}
      {assignment.acceptedConflicts.map((conflict) => (
        <View key={conflict.id} style={styles.accepted}>
          <View style={styles.status}>
            <Feather name="shield" size={13} color={tone('#bfdbfe')} />
            <Text style={[styles.detail, { color: tone('#bfdbfe'), fontWeight: '600' }]}>Zaakceptowane nakładanie pracy</Text>
          </View>
          <Text style={styles.detail}>{conflict.reason}</Text>
          <Text style={kit.muted}>{[conflict.by, conflict.acceptedAt ? fullTime(conflict.acceptedAt) : null].filter(Boolean).join(' · ')}</Text>
        </View>
      ))}
    </View>
  );
}

// ── Godziny pracy osoby / godziny auta ─────────────────────────────────────────────────────────────────────────────

function ResourceHoursSheet({ eventId, target, notice, onBack, onSaved }: {
  eventId: string;
  target: HoursTarget | null;
  notice: Notice;
  onBack: () => void;
  onSaved: () => Promise<void>;
}) {
  const [start, setStart] = useState(new Date());
  const [end, setEnd] = useState(new Date());
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!target) return;
    setStart(valid(target.start) ?? new Date(target.phase.start));
    setEnd(valid(target.end) ?? new Date(target.phase.end));
  }, [target]);
  const vehicle = target?.table === 'event_phase_vehicles';
  const invalid = end.getTime() <= start.getTime();
  const outside = target ? start.getTime() < Date.parse(target.phase.start) || end.getTime() > Date.parse(target.phase.end) : false;

  const save = async () => {
    if (!target || saving) return;
    if (invalid) {
      notice.notify('Koniec musi być później niż początek.', true);
      return;
    }
    setSaving(true);
    const done = await notice.run('Zapisywanie godzin…', () => mutatePhaseRow(eventId, target.table, 'update', target.id, resourceTimeFields(target.table, start, end)),
      'Zmiany zapisane pomyślnie');
    setSaving(false);
    if (done !== null) await onSaved();
  };

  return (
    <Sheet
      visible={Boolean(target)}
      title={vehicle ? 'Godziny auta w fazie' : 'Godziny pracy w fazie'}
      subtitle={target ? `${target.title} · ${target.phase.name} (${shortTime(target.phase.start)} – ${shortTime(target.phase.end)})` : undefined}
      width={520}
      onClose={() => { if (!saving) onBack(); }}
      footer={<SheetActions onCancel={onBack} cancelLabel="Wróć" onConfirm={() => void save()} label="Zapisz" saving={saving} disabled={invalid} />}
    >
      <Label>Od</Label>
      <DateTimeField value={start} onChange={setStart} />
      <Label>Do</Label>
      <DateTimeField value={end} onChange={setEnd} minimum={start} />
      <Text style={[kit.muted, invalid && { color: colors.status.error }]}>
        {invalid ? 'Koniec musi być później niż początek.' : `${vehicle ? 'Rezerwacja' : 'Czas pracy'}: ${hoursMinutes(start.toISOString(), end.toISOString())}`}
      </Text>
      {outside && !invalid ? <Text style={styles.warning}>Godziny wychodzą poza fazę — tak jak przy przeciągnięciu paska na osi zasobów.</Text> : null}
      {target ? (
        <SmallButton label="Ustaw godziny fazy" icon="maximize-2" onPress={() => { setStart(new Date(target.phase.start)); setEnd(new Date(target.phase.end)); }} />
      ) : null}
    </Sheet>
  );
}

// ── Dodaj pracownika do timeline ───────────────────────────────────────────────────────────────────────────────────

function AssignEmployeeSheet({ eventId, visible, phase, phases, notice, onBack, onSaved }: {
  eventId: string;
  visible: boolean;
  phase: PhasesPhase;
  phases: PhasesPhase[];
  notice: Notice;
  onBack: () => void;
  onSaved: () => Promise<void>;
}) {
  const [options, setOptions] = useState<PhaseEmployeeOptions | null>(null);
  const [loadError, setLoadError] = useState('');
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [allPhases, setAllPhases] = useState(false);
  const [role, setRole] = useState('technician');
  const [conflicts, setConflicts] = useState<EmployeePhaseConflict[]>([]);
  const [checking, setChecking] = useState(false);
  const [accept, setAccept] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const check = useRef(0);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setOptions(null);
    setLoadError('');
    setEmployeeId(null);
    setSelected([]);
    setAllPhases(false);
    setRole('technician');
    setConflicts([]);
    setAccept(false);
    setReason('');
    phaseEmployeeOptions(eventId)
      .then((reply) => { if (active) setOptions(reply); })
      .catch((cause) => { if (active) setLoadError(cause?.message || 'Nie udało się pobrać listy pracowników.'); });
    return () => { active = false; };
  }, [visible, eventId]);

  const employee = options?.employees.find((item) => item.id === employeeId) ?? null;
  const existing = useMemo(() => new Set((options?.assigned ?? []).filter((item) => item.employeeId === employeeId).map((item) => item.phaseId)), [options, employeeId]);
  const toAssign = useMemo(() => phases.filter((item) => !existing.has(item.id) && (allPhases || selected.includes(item.id))), [phases, existing, allPhases, selected]);
  const absence = conflicts.filter((item) => item.type === 'absence');
  const realization = conflicts.filter((item) => item.type === 'phase');
  const conflictKey = `${employeeId || ''}|${toAssign.map((item) => item.id).sort().join(',')}`;

  useEffect(() => {
    if (!visible) return;
    const current = ++check.current;
    setAccept(false);
    setReason('');
    if (!employeeId || !toAssign.length) {
      setConflicts([]);
      setChecking(false);
      return;
    }
    setChecking(true);
    employeePhaseConflicts(eventId, employeeId, toAssign.map((item) => ({ id: item.id, name: item.name })))
      .then((rows) => { if (current === check.current) setConflicts(rows); })
      .catch(() => {
        if (current !== check.current) return;
        setConflicts([]);
        notice.notify('Nie udało się sprawdzić konfliktów obsady realizacyjnej', true);
      })
      .finally(() => { if (current === check.current) setChecking(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflictKey, visible, eventId]);

  const sorted = useMemo(() => [...(options?.employees ?? [])].sort((a, b) =>
    Number(b.inTeam) - Number(a.inTeam) || `${a.name} ${a.surname}`.localeCompare(`${b.name} ${b.surname}`, 'pl')), [options]);
  const employeeOptions: SelectOption[] = sorted.map((item) => ({
    id: item.id, label: `${item.name} ${item.surname}`.trim() || 'Pracownik', detail: [item.inTeam ? 'Zespół eventu' : null, item.email].filter(Boolean).join(' · ') || undefined,
  }));
  const phaseOptions: SelectOption[] = phases.map((item) => ({
    id: item.id, label: item.name, detail: `${fullTime(item.start)} – ${fullTime(item.end)}${existing.has(item.id) ? ' · już przypisany' : ''}`,
  }));

  const choose = (id: string) => {
    setEmployeeId(id);
    setAllPhases(false);
    const assigned = new Set((options?.assigned ?? []).filter((item) => item.employeeId === id).map((item) => item.phaseId));
    const preferred = !assigned.has(phase.id) ? phase.id : phases.find((item) => !assigned.has(item.id))?.id;
    setSelected(preferred ? [preferred] : []);
  };

  const label = saving ? 'Przypisywanie…' : checking ? 'Sprawdzanie dostępności…'
    : realization.length && accept ? 'Przypisz i zaakceptuj konflikt'
      : `Przypisz do ${toAssign.length} ${plural(toAssign.length, 'etapu', 'etapów', 'etapów')}`;

  const submit = async () => {
    if (!employee) return notice.notify('Wybierz pracownika', true);
    if (!toAssign.length) return notice.notify('Wybierz co najmniej jeden etap timeline', true);
    if (checking) return notice.notify('Poczekaj na zakończenie sprawdzania dostępności', true);
    if (absence.length) return notice.notify('Pracownik ma nieobecność w godzinach wybranego etapu. Najpierw wyjaśnij nieobecność.', true);
    if (realization.length && !accept) return notice.notify('Potwierdź świadomą akceptację konfliktu realizacyjnego', true);
    if (realization.length && reason.trim().length < 10) return notice.notify('Opisz sposób rozdzielenia pracy (minimum 10 znaków)', true);
    const accepted = realization.length > 0 && accept;
    setSaving(true);
    const count = await notice.run('Przypisywanie pracownika…', () => assignEmployeeToPhases(eventId, {
      employeeId: employee.id, phaseIds: toAssign.map((item) => item.id), role, acceptConflicts: accepted, reason: accepted ? reason.trim() : null,
    }));
    setSaving(false);
    if (count === null) return;
    notice.notify(accepted ? 'Pracownik przypisany. Konflikt zaakceptowany i zapisany z uzasadnieniem.'
      : allPhases ? `Pracownik przypisany do wszystkich etapów timeline (${count})`
        : `Pracownik przypisany do ${count} ${plural(count, 'etapu', 'etapów', 'etapów')} timeline`);
    await onSaved();
  };

  return (
    <Sheet
      visible={visible}
      title="Dodaj pracownika do timeline"
      subtitle="Wybierz osobę i etapy, w których ma pracować"
      width={640}
      onClose={() => { if (!saving) onBack(); }}
      footer={employee
        ? <SheetActions onCancel={onBack} cancelLabel="Wróć" onConfirm={() => void submit()} label={label} saving={saving} disabled={checking} />
        : <TouchableOpacity onPress={onBack} style={kit.secondary}><Text style={kit.secondaryText}>Wróć</Text></TouchableOpacity>}
    >
      {!options ? (
        loadError ? <Text style={styles.errorText}>{loadError}</Text> : <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /></View>
      ) : !employee ? (
        <>
          <Label>Wybierz pracownika · {options.employees.length} {plural(options.employees.length, 'pracownik', 'pracowników', 'pracowników')} w systemie</Label>
          <SelectList options={employeeOptions} selected={[]} onToggle={choose} searchable maxHeight={420} emptyText="Nie znaleziono pracowników pasujących do wyszukiwania" />
        </>
      ) : (
        <>
          <View style={styles.chosen}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials(`${employee.name} ${employee.surname}`)}</Text></View>
            <View style={kit.flex}>
              <Text style={kit.muted}>Wybrany pracownik</Text>
              <Text style={styles.name}>{`${employee.name} ${employee.surname}`.trim()}</Text>
            </View>
            <TouchableOpacity onPress={() => { setEmployeeId(null); setConflicts([]); }} accessibilityRole="button"><Text style={styles.link}>Zmień</Text></TouchableOpacity>
          </View>
          {!employee.inTeam ? (
            <Text style={styles.info}>Ta osoba nie jest jeszcze w zespole eventu. Przy zapisie otrzyma dostęp do eventu i zostanie dodana do wybranych etapów timeline.</Text>
          ) : null}
          {checking ? <Text style={kit.muted}>Sprawdzam faktyczną obecność pracownika w wybranych etapach…</Text> : null}
          {!checking && conflicts.length ? (
            <View style={[styles.conflictBox, absence.length ? styles.conflictBlocked : null]}>
              <View style={styles.status}>
                <Feather name="alert-triangle" size={15} color={tone(absence.length ? '#fca5a5' : '#fde68a')} />
                <Text style={[styles.name, { color: tone(absence.length ? '#fca5a5' : '#fde68a'), flex: 1 }]}>
                  {absence.length ? 'Nieobecność blokuje przypisanie do realizacji'
                    : `Nakładająca się praca na ${realization.length} ${plural(realization.length, 'etapie', 'etapach', 'etapach')}`}
                </Text>
              </View>
              <Text style={kit.muted}>Konflikt wynika wyłącznie z godzin pracy na timeline. Autor, sprzedawca i osoby mające sam dostęp do innych eventów nie są tutaj uwzględniane.</Text>
              {conflicts.map((conflict) => (
                <View key={`${conflict.requestedPhase}-${conflict.type}-${conflict.id}`} style={styles.conflictRow}>
                  <Text style={styles.detailLabel}>{conflict.type === 'absence' ? 'Nieobecność' : 'Inna realizacja'} · <Text style={kit.muted}>Dotyczy: {conflict.requestedPhase}</Text></Text>
                  {conflict.eventName || conflict.phaseName ? <Text style={styles.detail}>{[conflict.eventName, conflict.phaseName].filter(Boolean).join(' — ')}</Text> : null}
                  <Text style={kit.muted}>{fullTime(conflict.start)} – {fullTime(conflict.end)}</Text>
                  {conflict.role ? <Text style={kit.muted}>Rola na drugiej realizacji: {conflict.role}</Text> : null}
                </View>
              ))}
              {realization.length && !absence.length ? (
                <>
                  <View style={styles.switchRow}>
                    <Switch value={accept} onValueChange={setAccept} trackColor={{ true: colors.primary.gold, false: glow(0.2) }} />
                    <View style={kit.flex}>
                      <Text style={styles.name}>Akceptuję nakładanie się pracy</Text>
                      <Text style={kit.muted}>Potwierdzam, że przejazd, godziny obecności i zakres koordynacji zostały sprawdzone. Decyzja będzie widoczna w kontroli eventu.</Text>
                    </View>
                  </View>
                  {accept ? (
                    <>
                      <Label>Uzasadnienie i sposób podziału pracy</Label>
                      <TextInput value={reason} onChangeText={setReason} multiline style={[kit.input, kit.multiline]}
                        placeholder="Np. koordynuje oba eventy, a na miejscu jest w godz. 18:00–20:00; pozostały czas przejmuje lider techniczny."
                        placeholderTextColor={colors.text.tertiary} />
                      <Text style={kit.muted}>Minimum 10 znaków</Text>
                    </>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}
          <Label>Rola</Label>
          <View style={kit.wrap}>
            {ROLES.map((item) => <Chip key={item.id} label={item.label} active={role === item.id} onPress={() => setRole(item.id)} />)}
          </View>
          {phases.length ? (
            <>
              <Label>Wybierz etapy timeline</Label>
              <View style={styles.switchRow}>
                <Switch value={allPhases} onValueChange={setAllPhases} trackColor={{ true: colors.primary.gold, false: glow(0.2) }} />
                <View style={kit.flex}>
                  <Text style={styles.name}>Przypisz do wszystkich etapów timeline</Text>
                  <Text style={kit.muted}>Utworzy brakujące wpisy w {phases.filter((item) => !existing.has(item.id)).length} etapach</Text>
                </View>
              </View>
              {!allPhases ? (
                <SelectList options={phaseOptions} multiple searchable={false} maxHeight={360}
                  selected={[...selected, ...Array.from(existing)]}
                  onToggle={(id) => {
                    if (existing.has(id)) return;
                    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
                  }} />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

// ── Przypisz pojazd do fazy ────────────────────────────────────────────────────────────────────────────────────────

const vehicleTitle = (vehicle: { name: string | null; brand: string | null; model: string | null }) =>
  vehicle.name || [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || 'Pojazd';

function AssignVehicleSheet({ eventId, visible, phase, phases, notice, onBack, onSaved }: {
  eventId: string;
  visible: boolean;
  phase: PhasesPhase;
  phases: PhasesPhase[];
  notice: Notice;
  onBack: () => void;
  onSaved: () => Promise<void>;
}) {
  const [options, setOptions] = useState<PhaseVehicleOptions | null>(null);
  const [loadError, setLoadError] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [purpose, setPurpose] = useState(PURPOSES[0]);
  const [notes, setNotes] = useState('');
  const [before, setBefore] = useState(0);
  const [after, setAfter] = useState(0);
  const [conflicts, setConflicts] = useState<PhaseVehicleConflict[]>([]);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const check = useRef(0);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setOptions(null);
    setLoadError('');
    setVehicleId('');
    setDriverId('');
    setSelected([phase.id]);
    setPurpose(PURPOSES[0]);
    setNotes('');
    setBefore(0);
    setAfter(0);
    setConflicts([]);
    phaseVehicleOptions(eventId)
      .then((reply) => { if (active) setOptions(reply); })
      .catch((cause) => { if (active) setLoadError(cause?.message || 'Nie udało się pobrać floty.'); });
    return () => { active = false; };
  }, [visible, eventId, phase.id]);

  const existing = useMemo(() => new Set((options?.assigned ?? []).filter((item) => item.vehicleId === vehicleId).map((item) => item.phaseId)), [options, vehicleId]);
  const chosen = useMemo(() => phases.filter((item) => selected.includes(item.id) && !existing.has(item.id)), [phases, selected, existing]);
  const window = useMemo(() => {
    if (!chosen.length) return null;
    const from = Math.min(...chosen.map((item) => Date.parse(item.start)));
    const to = Math.max(...chosen.map((item) => Date.parse(item.end)));
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    return { start: new Date(from - Math.max(0, before) * 60000), end: new Date(to + Math.max(0, after) * 60000) };
  }, [chosen, before, after]);
  const windowKey = `${vehicleId}|${chosen.map((item) => item.id).sort().join(',')}|${before}|${after}`;

  useEffect(() => {
    if (!visible) return;
    const current = ++check.current;
    if (!vehicleId || !window) {
      setConflicts([]);
      setChecking(false);
      return;
    }
    setChecking(true);
    phaseVehicleConflicts(eventId, vehicleId, window.start, window.end)
      .then((rows) => { if (current === check.current) setConflicts(rows); })
      .catch(() => { if (current === check.current) setConflicts([]); })
      .finally(() => { if (current === check.current) setChecking(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowKey, visible, eventId]);

  const available = (options?.vehicles ?? []).filter((item) => !BLOCKED_VEHICLES.includes(item.status || ''))
    .sort((a, b) => vehicleTitle(a).localeCompare(vehicleTitle(b), 'pl'));
  const blockedCount = (options?.vehicles.length ?? 0) - available.length;
  const vehicleOptions: SelectOption[] = available.map((item) => ({
    id: item.id, label: vehicleTitle(item), detail: [item.brand, item.model, item.registration].filter(Boolean).join(' · ') || undefined,
  }));
  const driverOptions: SelectOption[] = [{ id: '', label: 'Bez przypisanego kierowcy' }, ...(options?.employees ?? []).map((item) => ({ id: item.id, label: item.name }))];
  const phaseOptions: SelectOption[] = phases.map((item) => ({
    id: item.id, label: item.name, detail: `${shortTime(item.start)} – ${shortTime(item.end)}${existing.has(item.id) ? ' · już przypisany' : ''}`,
  }));

  const choose = (id: string) => {
    const vehicle = options?.vehicles.find((item) => item.id === id);
    setVehicleId(id);
    setDriverId(vehicle?.assignedTo || '');
    setConflicts([]);
    const assigned = new Set((options?.assigned ?? []).filter((item) => item.vehicleId === id).map((item) => item.phaseId));
    const next = selected.filter((item) => !assigned.has(item));
    const first = phases.find((item) => !assigned.has(item.id));
    setSelected(next.length ? next : first ? [first.id] : []);
  };

  const save = async () => {
    if (!vehicleId) return notice.notify('Wybierz pojazd', true);
    if (!chosen.length) return notice.notify('Wybierz co najmniej jedną fazę', true);
    if (conflicts.length) return notice.notify('Pojazd jest zajęty w wybranym terminie', true);
    setSaving(true);
    const done = await notice.run('Przypisywanie pojazdu…', () => assignVehicleToPhases(eventId, {
      vehicleId, phaseIds: chosen.map((item) => item.id), driverId: driverId || null, before, after, purpose, notes: notes.trim() || null,
    }), chosen.length === 1 ? 'Pojazd przypisano do fazy' : `Pojazd przypisano do ${chosen.length} faz`);
    setSaving(false);
    if (done !== null) await onSaved();
  };

  const stepper = (value: number, set: (value: number) => void, label: string) => (
    <View style={styles.stepperRow}>
      <Text style={[kit.text, kit.flex]}>{label}: {value} min</Text>
      <TouchableOpacity onPress={() => set(Math.max(0, value - 15))} disabled={value <= 0} style={[styles.stepButton, value <= 0 && kit.disabled]} accessibilityRole="button" accessibilityLabel={`${label} — mniej`}>
        <Feather name="minus" size={16} color={colors.text.primary} />
      </TouchableOpacity>
      <TouchableOpacity onPress={() => set(Math.min(1440, value + 15))} disabled={value >= 1440} style={[styles.stepButton, value >= 1440 && kit.disabled]} accessibilityRole="button" accessibilityLabel={`${label} — więcej`}>
        <Feather name="plus" size={16} color={colors.text.primary} />
      </TouchableOpacity>
    </View>
  );

  return (
    <Sheet
      visible={visible}
      title="Przypisz pojazd do fazy"
      subtitle={`${phase.name} · możesz zaznaczyć również kolejne fazy`}
      width={680}
      onClose={() => { if (!saving) onBack(); }}
      footer={<SheetActions onCancel={onBack} cancelLabel="Wróć" onConfirm={() => void save()} saving={saving}
        label={`Przypisz do ${chosen.length} ${plural(chosen.length, 'fazy', 'faz', 'faz')}`} disabled={checking || !vehicleId || !chosen.length || conflicts.length > 0} />}
    >
      {!options ? (
        loadError ? <Text style={styles.errorText}>{loadError}</Text> : <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Ładowanie floty…</Text></View>
      ) : (
        <>
          <Label>Pojazd</Label>
          <SelectList options={vehicleOptions} selected={vehicleId ? [vehicleId] : []} onToggle={choose} searchable maxHeight={260} emptyText="Brak pasujących pojazdów" />
          {blockedCount > 0 ? <Text style={kit.muted}>{blockedCount} {plural(blockedCount, 'pojazd niedostępny', 'pojazdy niedostępne', 'pojazdów niedostępnych')} (serwis, naprawa, wycofane) — pominięte.</Text> : null}
          <Label>Fazy eventu</Label>
          <SelectList options={phaseOptions} multiple searchable={false} maxHeight={300}
            selected={[...selected.filter((id) => !existing.has(id)), ...Array.from(existing)]}
            onToggle={(id) => {
              if (existing.has(id)) return;
              setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
            }} />
          {stepper(before, setBefore, 'Bufor przed fazą')}
          {stepper(after, setAfter, 'Bufor po fazie')}
          <Label>Kierowca (opcjonalnie)</Label>
          <SelectField value={driverId} options={driverOptions} onChange={setDriverId} />
          <Label>Cel użycia</Label>
          <View style={kit.wrap}>
            {PURPOSES.map((item) => <Chip key={item} label={item} active={purpose === item} onPress={() => setPurpose(item)} />)}
          </View>
          <Label>Notatki</Label>
          <TextInput value={notes} onChangeText={setNotes} multiline style={[kit.input, kit.multiline]} placeholder="Trasa, miejsce odbioru, załadunek, dodatkowe ustalenia…"
            placeholderTextColor={colors.text.tertiary} />
          {window ? (
            <View style={styles.status}>
              <Feather name="clock" size={13} color={colors.text.tertiary} />
              <Text style={kit.muted}>Łączny zakres rezerwacji: {shortTime(window.start.toISOString())} – {shortTime(window.end.toISOString())}</Text>
            </View>
          ) : null}
          {checking || conflicts.length ? (
            <View style={[styles.conflictBox, conflicts.length ? styles.conflictBlocked : null]}>
              <View style={styles.status}>
                <Feather name="alert-triangle" size={15} color={conflicts.length ? tone('#f87171') : colors.primary.gold} />
                <Text style={[kit.text, { color: conflicts.length ? tone('#f87171') : colors.primary.gold }]}>
                  {checking ? 'Sprawdzanie dostępności…' : 'Pojazd koliduje z innym eventem'}
                </Text>
              </View>
              {conflicts.map((conflict) => (
                <Text key={conflict.id} style={[kit.muted, { color: tone('#fca5a5') }]}>{conflict.label}: {shortTime(conflict.start)} – {shortTime(conflict.end)}</Text>
              ))}
            </View>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  errorText: { color: colors.status.error, fontSize: 13 },
  success: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: 'rgba(34,197,94,0.12)' },
  row: { gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border.default },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold + '33' },
  avatarText: { color: colors.primary.gold, fontSize: 13, fontWeight: '700' },
  iconBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold + '33' },
  name: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  details: { gap: 3, paddingLeft: 46 },
  detail: { color: colors.text.secondary, fontSize: 12 },
  detailLabel: { color: colors.text.primary, fontSize: 12, fontWeight: '600' },
  role: {
    alignSelf: 'flex-start', color: colors.primary.gold, fontSize: 11, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4,
    backgroundColor: colors.primary.gold + '33', overflow: 'hidden',
  },
  accepted: { gap: 2, padding: 8, borderRadius: 6, backgroundColor: 'rgba(59,130,246,0.1)' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 46 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  warning: { color: tone('#fbbf24'), fontSize: 13 },
  chosen: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, backgroundColor: colors.primary.gold + '14' },
  link: { color: colors.primary.gold, fontSize: 14, paddingVertical: 8 },
  info: { color: tone('#60a5fa'), fontSize: 12 },
  conflictBox: { gap: 8, padding: 12, borderRadius: 10, backgroundColor: 'rgba(249,115,22,0.1)' },
  conflictBlocked: { backgroundColor: 'rgba(239,68,68,0.1)' },
  conflictRow: { gap: 2, padding: 8, borderRadius: 6, backgroundColor: glow(0.04) },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.tertiary },
});
