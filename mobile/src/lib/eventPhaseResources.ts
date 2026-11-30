import { eventCardGet, eventCardPost, eventCardRpc, eventCardTab } from './eventCardApi';
import { warsawDate } from './inquiryWorkspace';

/*
 * Zasoby faz eventu w telefonie i na tablecie (zakładka „Timeline”): osoby i auta na fazach, godziny pracy, czasy przejazdu
 * z logistyki i „Przygotowanie harmonogramu” — przez to samo API serwera CRM co Mac (`/bridge/native/v1/events/card`):
 * dane zakładki `phases`, opcje okien przypisań (`phaseOptions`), kolizje auta (`vehicleConflicts`), RPC karty
 * (`get_employee_realization_conflicts`, `assign_event_employee_to_phases_with_conflict_decision`,
 * `assign_event_vehicle_to_phases`), zapisy przypisań (`mutate` — dozwolone tabele i kolumny), „Zastosuj czasy przejazdu”
 * (`applyTravel`), zespół (`team`) i wysyłka harmonogramu (`teamInvite`, `timeline_update`). Uprawnienia — RLS jak w CRM.
 */

export type PhasesPerson = { id: string; name: string; avatarUrl: string | null };

export type PhasesPhase = {
  id: string;
  name: string;
  start: string;
  end: string;
  sequenceOrder: number;
  color: string | null;
  typeId: string | null;
  typeName: string | null;
  typeColor: string | null;
  rank: number;
};

export type PhasesType = { id: string; name: string; color: string | null; durationHours: number | null; rank: number };

export type PhasesAssignment = {
  id: string;
  phaseId: string;
  employeeId: string;
  employee: PhasesPerson | null;
  start: string | null;
  end: string | null;
  workStart: string | null;
  workEnd: string | null;
  status: string;
  role: string | null;
  acceptedConflicts: Array<{ id: string; reason: string; acceptedAt: string | null; by: string | null }>;
};

export type PhasesVehicle = {
  id: string;
  phaseId: string;
  vehicleId: string | null;
  start: string | null;
  end: string | null;
  name: string;
  registration: string | null;
  driver: string | null;
  purpose: string | null;
};

export type PhasesData = {
  event: { start: string | null; end: string | null; plannedSetupAt: string | null; plannedTeardownAt: string | null };
  phases: PhasesPhase[];
  phaseTypes: PhasesType[];
  team: PhasesPerson[];
  assignments: PhasesAssignment[];
  phaseVehicles: PhasesVehicle[];
  eventVehicles: Array<{ id: string; vehicleId: string | null; name: string }>;
  eventEquipment: Array<{ id: string; name: string; category: string | null; kind: string; quantity: number }>;
};

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const person = (row: any): PhasesPerson | null => (row?.id ? { id: String(row.id), name: String(row.name || 'Pracownik'), avatarUrl: text(row.avatarUrl) } : null);

/** Dane harmonogramu jak na Macu (`op=tab&tab=phases`). */
export async function loadPhasesData(eventId: string): Promise<PhasesData> {
  const data = await eventCardTab<any>(eventId, 'phases');
  return {
    event: {
      start: text(data.event?.start), end: text(data.event?.end),
      plannedSetupAt: text(data.event?.plannedSetupAt), plannedTeardownAt: text(data.event?.plannedTeardownAt),
    },
    phases: ((data.phases ?? []) as any[]).filter((row) => row?.id && row.start && row.end).map((row) => ({
      id: String(row.id), name: String(row.name || 'Faza'), start: String(row.start), end: String(row.end), sequenceOrder: num(row.sequenceOrder),
      color: text(row.color), typeId: text(row.typeId), typeName: text(row.typeName), typeColor: text(row.typeColor), rank: num(row.rank),
    })),
    phaseTypes: ((data.phaseTypes ?? []) as any[]).filter((row) => row?.id).map((row) => ({
      id: String(row.id), name: String(row.name || ''), color: text(row.color),
      durationHours: Number.isFinite(Number(row.durationHours)) && row.durationHours !== null ? Number(row.durationHours) : null, rank: num(row.rank),
    })),
    team: ((data.team ?? []) as any[]).map(person).filter((row): row is PhasesPerson => row !== null),
    assignments: ((data.assignments ?? []) as any[]).map((row) => ({
      id: String(row.id), phaseId: String(row.phaseId), employeeId: String(row.employeeId || ''), employee: person(row.employee),
      start: text(row.start), end: text(row.end), workStart: text(row.workStart), workEnd: text(row.workEnd),
      status: String(row.status || 'pending'), role: text(row.role),
      acceptedConflicts: (Array.isArray(row.acceptedConflicts) ? row.acceptedConflicts : []).map((item: any) => ({
        id: String(item.id), reason: String(item.reason || ''), acceptedAt: text(item.acceptedAt), by: text(item.by),
      })),
    })),
    phaseVehicles: ((data.phaseVehicles ?? []) as any[]).map((row) => ({
      id: String(row.id), phaseId: String(row.phaseId), vehicleId: text(row.vehicleId), start: text(row.start), end: text(row.end),
      name: String(row.name || 'Pojazd'), registration: text(row.registration), driver: text(row.driver), purpose: text(row.purpose),
    })),
    eventVehicles: ((data.eventVehicles ?? []) as any[]).map((row) => ({ id: String(row.id), vehicleId: text(row.vehicleId), name: String(row.name || 'Pojazd') })),
    eventEquipment: ((data.eventEquipment ?? []) as any[]).map((row) => ({
      id: String(row.id), name: String(row.name || 'Sprzęt'), category: text(row.category), kind: String(row.kind || 'Sprzęt'), quantity: num(row.quantity, 1),
    })),
  };
}

/** Załadunek i rozładunek (`isWarehousePhase`) — robi je magazyn. */
export const isWarehousePhase = (phase: Pick<PhasesPhase, 'name' | 'typeName'>) =>
  ['załadunek', 'rozładunek'].includes((phase.typeName || phase.name).trim().toLocaleLowerCase('pl-PL'));

/** Fazy nakładające się na inną fazę (czerwone na osi, blokują wysyłkę harmonogramu). */
export function overlappingPhaseIds(phases: Array<Pick<PhasesPhase, 'id' | 'start' | 'end'>>): Set<string> {
  const result = new Set<string>();
  const spans = phases.map((phase) => ({ id: phase.id, start: Date.parse(phase.start), end: Date.parse(phase.end) }))
    .filter((span) => Number.isFinite(span.start) && Number.isFinite(span.end));
  for (const span of spans) {
    if (spans.some((other) => other.id !== span.id && span.start < other.end && span.end > other.start)) result.add(span.id);
  }
  return result;
}

// ── Okna przypisań ─────────────────────────────────────────────────────────────────────────────────────────────────

export type PhaseEmployeeOption = { id: string; name: string; surname: string; email: string | null; avatarUrl: string | null; inTeam: boolean };
export type PhaseEmployeeOptions = { employees: PhaseEmployeeOption[]; assigned: Array<{ phaseId: string; employeeId: string }> };

export async function phaseEmployeeOptions(eventId: string): Promise<PhaseEmployeeOptions> {
  const reply = await eventCardGet<any>(eventId, 'phaseOptions', { kind: 'employees' });
  return {
    employees: ((reply.employees ?? []) as any[]).map((row) => ({
      id: String(row.id), name: String(row.name || ''), surname: String(row.surname || ''), email: text(row.email), avatarUrl: text(row.avatarUrl), inTeam: row.inTeam === true,
    })),
    assigned: ((reply.assigned ?? []) as any[]).map((row) => ({ phaseId: String(row.phaseId), employeeId: String(row.employeeId) })),
  };
}

export type PhaseVehicleOption = {
  id: string; name: string | null; brand: string | null; model: string | null; registration: string | null; status: string | null; assignedTo: string | null;
};
export type PhaseVehicleOptions = {
  vehicles: PhaseVehicleOption[];
  employees: Array<{ id: string; name: string }>;
  assigned: Array<{ phaseId: string; vehicleId: string }>;
};

export async function phaseVehicleOptions(eventId: string): Promise<PhaseVehicleOptions> {
  const reply = await eventCardGet<any>(eventId, 'phaseOptions', { kind: 'vehicles' });
  return {
    vehicles: ((reply.vehicles ?? []) as any[]).map((row) => ({
      id: String(row.id), name: text(row.name), brand: text(row.brand), model: text(row.model), registration: text(row.registration),
      status: text(row.status), assignedTo: text(row.assignedTo),
    })),
    employees: ((reply.employees ?? []) as any[]).map((row) => ({ id: String(row.id), name: String(row.name || 'Pracownik') })),
    assigned: ((reply.assigned ?? []) as any[]).map((row) => ({ phaseId: String(row.phaseId), vehicleId: String(row.vehicleId) })),
  };
}

export type PhaseVehicleConflict = { id: string; label: string; start: string; end: string };

/** Kolizje auta z fazami innych eventów w zakresie rezerwacji (`AddPhaseVehicleModal`). */
export async function phaseVehicleConflicts(eventId: string, vehicleId: string, start: Date, end: Date): Promise<PhaseVehicleConflict[]> {
  const reply = await eventCardGet<{ conflicts?: any[] }>(eventId, 'vehicleConflicts', { vehicleId, start: start.toISOString(), end: end.toISOString() });
  return (reply.conflicts ?? []).map((row) => ({ id: String(row.id), label: String(row.label || 'Inna faza eventu'), start: String(row.start), end: String(row.end) }));
}

export type EmployeePhaseConflict = {
  type: 'absence' | 'phase' | string;
  id: string;
  phaseName: string | null;
  eventName: string | null;
  start: string | null;
  end: string | null;
  status: string | null;
  role: string | null;
  requestedPhase: string;
};

/** Konflikty obsady osoby w wybranych fazach (`get_employee_realization_conflicts`, po jednej fazie — jak CRM i Mac). */
export async function employeePhaseConflicts(eventId: string, employeeId: string, phases: Array<{ id: string; name: string }>): Promise<EmployeePhaseConflict[]> {
  const unique = new Map<string, EmployeePhaseConflict>();
  for (const phase of phases) {
    const rows = await eventCardRpc<any[] | null>(eventId, 'get_employee_realization_conflicts', {
      p_employee_id: employeeId, p_event_id: eventId, p_phase_id: phase.id,
    });
    for (const row of Array.isArray(rows) ? rows : []) {
      const details = row?.conflict_details && typeof row.conflict_details === 'object' ? row.conflict_details : {};
      unique.set(`${phase.id}:${row.conflict_type}:${row.conflict_id}`, {
        type: String(row.conflict_type || ''), id: String(row.conflict_id || ''), phaseName: text(row.phase_name), eventName: text(row.event_name),
        start: text(row.assignment_start), end: text(row.assignment_end), status: text(row.conflict_status),
        role: text(details.role), requestedPhase: phase.name,
      });
    }
  }
  return Array.from(unique.values());
}

/** Przypisanie osoby do faz (z decyzją o konflikcie i uzasadnieniem); zwraca liczbę przypisanych faz. */
export async function assignEmployeeToPhases(eventId: string, input: {
  employeeId: string; phaseIds: string[]; role: string; acceptConflicts: boolean; reason: string | null;
}): Promise<number> {
  const result = await eventCardRpc<number | null>(eventId, 'assign_event_employee_to_phases_with_conflict_decision', {
    p_event_id: eventId, p_employee_id: input.employeeId, p_phase_ids: input.phaseIds, p_role: input.role,
    p_accept_conflicts: input.acceptConflicts, p_conflict_reason: input.acceptConflicts ? input.reason : null,
  });
  return Number.isFinite(Number(result)) ? Number(result) : input.phaseIds.length;
}

/** Rezerwacja auta w fazach (bufor przed i po, kierowca, cel, notatki). */
export async function assignVehicleToPhases(eventId: string, input: {
  vehicleId: string; phaseIds: string[]; driverId: string | null; before: number; after: number; purpose: string | null; notes: string | null;
}): Promise<void> {
  await eventCardRpc(eventId, 'assign_event_vehicle_to_phases', {
    p_event_id: eventId, p_vehicle_id: input.vehicleId, p_phase_ids: input.phaseIds, p_driver_id: input.driverId,
    p_buffer_before_minutes: Math.max(0, input.before), p_buffer_after_minutes: Math.max(0, input.after),
    p_purpose: input.purpose || null, p_notes: input.notes || null,
  });
}

export type ResourceTable = 'event_phase_assignments' | 'event_phase_vehicles' | 'event_phases';

/** Zapis przypisania lub fazy (`op=mutate` — dozwolone kolumny, wiersz tego eventu, RLS). */
export async function mutatePhaseRow(eventId: string, table: ResourceTable, action: 'update' | 'delete' | 'insert', id: string | null, data?: Record<string, unknown>) {
  return eventCardPost<{ ok: boolean; row?: any }>(eventId, 'mutate', { table, action, ...(id ? { id } : {}), ...(data ? { data } : {}) });
}

/** Godziny przypisania: osoba — także godziny pracy w fazie (warunek w bazie), auto — zakres rezerwacji. */
export function resourceTimeFields(table: 'event_phase_assignments' | 'event_phase_vehicles', start: Date, end: Date): Record<string, string> {
  const from = start.toISOString();
  const to = end.toISOString();
  return table === 'event_phase_assignments'
    ? { assignment_start: from, assignment_end: to, phase_work_start: from, phase_work_end: to }
    : { assigned_start: from, assigned_end: to };
}

/** „Zastosuj czasy przejazdu z logistyki”: nowe fazy przejazdu (zapisane od razu) i nowe końce istniejących — do potwierdzenia. */
export async function applyTravelTimes(eventId: string): Promise<{ drafts: Record<string, { start: string; end: string }>; message: string; ok: boolean }> {
  const reply = await eventCardPost<any>(eventId, 'applyTravel');
  const drafts: Record<string, { start: string; end: string }> = {};
  for (const [id, range] of Object.entries((reply.drafts ?? {}) as Record<string, any>)) {
    if (text(range?.start) && text(range?.end)) drafts[id] = { start: range.start, end: range.end };
  }
  return { drafts, message: String(reply.message || ''), ok: reply.ok === true };
}

// ── Zespół i wysyłka harmonogramu ──────────────────────────────────────────────────────────────────────────────────

export type TeamMemberRow = { id: string; employeeId: string; hasEmployee: boolean; name: string; status: string };

export async function loadEventTeamMembers(eventId: string): Promise<TeamMemberRow[]> {
  const reply = await eventCardGet<{ team?: { members?: any[] } }>(eventId, 'team');
  return ((reply.team?.members ?? []) as any[]).map((row) => ({
    id: String(row.id), employeeId: String(row.employeeId || ''), hasEmployee: row.hasEmployee === true, name: String(row.name || 'Pracownik'), status: String(row.status || 'pending'),
  }));
}

/** E-mail z aktualnym harmonogramem do osoby z zespołu (jak „Wyślij aktualny timeline”). */
export async function sendTimelineToMember(eventId: string, assignmentId: string) {
  return eventCardPost<{ ok: boolean; skipped?: boolean }>(eventId, 'teamInvite', { assignmentId, includePhases: true, mode: 'timeline_update' });
}

/** Godziny montażu i demontażu z ustaleń sprzedawcy (pierwsza oferta; „2026-11-13T09:00”, czas polski). */
export async function loadArrangementTimes(eventId: string): Promise<{ setupAt: Date | null; teardownAt: Date | null }> {
  try {
    const data = await eventCardTab<{ offers?: Array<{ setupAt?: string | null; teardownAt?: string | null }> }>(eventId, 'arrangements');
    const offer = data.offers?.[0];
    return { setupAt: localWarsaw(offer?.setupAt ?? null), teardownAt: localWarsaw(offer?.teardownAt ?? null) };
  } catch {
    return { setupAt: null, teardownAt: null };
  }
}

function localWarsaw(value: string | null): Date | null {
  const match = value ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value) : null;
  if (!match) return null;
  const date = warsawDate(match[1], match[2]);
  return Number.isNaN(date.getTime()) ? null : date;
}
