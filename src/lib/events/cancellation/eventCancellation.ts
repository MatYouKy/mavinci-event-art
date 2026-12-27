/*
 * Anulowanie wydarzenia (u574) — wspólne dla CRM i aplikacji (most `/bridge/native/v1/events`).
 * Baza: `get_event_cancellation`, `cancel_event`, `set_event_cancellation_fee`, `restore_cancelled_event`
 * (migracja 20261227230000_event_cancellation_site_visit.sql). Opis: docs/event-cancellation.md.
 * Kwota kosztu anulowania przychodzi tylko z obszarem „kwoty” (`values`) — bez niego pola są puste.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const EVENT_CANCEL_REASONS = ['client_resigned', 'no_deposit', 'date_change', 'force_majeure', 'internal', 'other'] as const;
export type EventCancelReason = (typeof EVENT_CANCEL_REASONS)[number];

export const EVENT_CANCEL_FEE_MODES = ['undecided', 'none', 'keep_deposit', 'fee'] as const;
export type EventCancelFeeMode = (typeof EVENT_CANCEL_FEE_MODES)[number];

export type CancellationPerson = { employee_id: string; name: string; role: string | null; status: string | null };
export type CancellationVehicle = { name: string; registration: string | null; driver: string | null; external: boolean };
export type CancellationSubcontractor = { company: string | null; contact: string | null; phone: string | null; email: string | null; task: string | null };

/** Co anulowanie zwolni (podgląd) albo zwolniło (zapis). */
export type CancellationScope = {
  team: CancellationPerson[];
  phase_assignments: number;
  vehicles: CancellationVehicle[];
  subcontractors: CancellationSubcontractor[];
  equipment_out: boolean;
  contract_signed: boolean;
  invoices: number;
  /** Suma wpłaconych zaliczek — tylko z obszarem „kwoty”. */
  deposit_paid: number | null;
  milestones_open: number;
};

export type CancellationRecord = {
  previous_status: string;
  reason_code: EventCancelReason;
  reason: string;
  fee_mode: EventCancelFeeMode | null;
  fee_net: number | null;
  fee_note: string | null;
  fee_decided: boolean;
  fee_decided_by: string | null;
  fee_decided_at: string | null;
  equipment_out: boolean;
  released: CancellationScope;
  cancelled_by: string | null;
  cancelled_at: string;
  restored_by: string | null;
  restored_at: string | null;
  restore_reason: string | null;
};

export type EventCancellationState = {
  event_id: string;
  status: string;
  cancelled: boolean;
  can_cancel: boolean;
  blocked: string | null;
  can_decide_fee: boolean;
  can_restore: boolean;
  preview: CancellationScope | null;
  record: CancellationRecord | null;
};

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const list = <T,>(value: unknown, map: (row: Record<string, unknown>) => T): T[] =>
  Array.isArray(value) ? value.filter((row) => row && typeof row === 'object').map((row) => map(row as Record<string, unknown>)) : [];

export function parseCancellationScope(raw: unknown): CancellationScope | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  return {
    team: list(row.team, (r) => ({ employee_id: String(r.employee_id ?? ''), name: str(r.name) ?? 'Pracownik', role: str(r.role), status: str(r.status) })),
    phase_assignments: num(row.phase_assignments) ?? 0,
    vehicles: list(row.vehicles, (r) => ({ name: str(r.name) ?? 'Auto', registration: str(r.registration), driver: str(r.driver), external: r.external === true })),
    subcontractors: list(row.subcontractors, (r) => ({ company: str(r.company), contact: str(r.contact), phone: str(r.phone), email: str(r.email), task: str(r.task) })),
    equipment_out: row.equipment_out === true,
    contract_signed: row.contract_signed === true,
    invoices: num(row.invoices) ?? 0,
    deposit_paid: num(row.deposit_paid),
    milestones_open: num(row.milestones_open) ?? 0,
  };
}

export function parseEventCancellation(raw: unknown): EventCancellationState {
  const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rec = row.record && typeof row.record === 'object' ? (row.record as Record<string, unknown>) : null;
  const reason = String(rec?.reason_code ?? 'other');
  const fee = rec?.fee_mode == null ? null : String(rec.fee_mode);
  return {
    event_id: String(row.event_id ?? ''),
    status: String(row.status ?? ''),
    cancelled: row.cancelled === true,
    can_cancel: row.can_cancel === true,
    blocked: str(row.blocked),
    can_decide_fee: row.can_decide_fee === true,
    can_restore: row.can_restore === true,
    preview: parseCancellationScope(row.preview),
    record: rec ? {
      previous_status: String(rec.previous_status ?? ''),
      reason_code: (EVENT_CANCEL_REASONS as readonly string[]).includes(reason) ? reason as EventCancelReason : 'other',
      reason: String(rec.reason ?? ''),
      fee_mode: fee && (EVENT_CANCEL_FEE_MODES as readonly string[]).includes(fee) ? fee as EventCancelFeeMode : null,
      fee_net: num(rec.fee_net),
      fee_note: str(rec.fee_note),
      fee_decided: rec.fee_decided === true,
      fee_decided_by: str(rec.fee_decided_by),
      fee_decided_at: str(rec.fee_decided_at),
      equipment_out: rec.equipment_out === true,
      released: parseCancellationScope(rec.released) ?? parseCancellationScope({})!,
      cancelled_by: str(rec.cancelled_by),
      cancelled_at: String(rec.cancelled_at ?? ''),
      restored_by: str(rec.restored_by),
      restored_at: str(rec.restored_at),
      restore_reason: str(rec.restore_reason),
    } : null,
  };
}

/** Kwota netto z pola „1 500,50” → 1500.5 (null, gdy puste albo błędne). */
export function parseCancellationFee(text: string): number | null {
  const cleaned = text.replace(/\s|\u00a0/g, '').replace(',', '.');
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

/** Walidacja formularza „Anuluj wydarzenie” — komunikat albo null. */
export function cancellationFormError(input: { reasonCode: string; reason: string; feeMode: string; feeNet: string; canDecideFee: boolean }): string | null {
  if (!(EVENT_CANCEL_REASONS as readonly string[]).includes(input.reasonCode)) return 'Wybierz powód anulowania.';
  if (input.reason.trim().length < 5) return 'Opisz powód anulowania (co najmniej 5 znaków).';
  if (input.canDecideFee && input.feeMode === 'fee' && parseCancellationFee(input.feeNet) === null) return 'Podaj koszt anulowania netto (większy od zera).';
  return null;
}

export const cancellationErrorMessage = (error: unknown, fallback: string): string => {
  const message = (error as { message?: string })?.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
};

export async function fetchEventCancellation(client: SupabaseClient, eventId: string): Promise<EventCancellationState> {
  const { data, error } = await client.rpc('get_event_cancellation', { p_event: eventId });
  if (error) throw error;
  return parseEventCancellation(data);
}

export async function cancelEvent(client: SupabaseClient, input: {
  eventId: string; reasonCode: EventCancelReason; reason: string; feeMode: EventCancelFeeMode; feeNet: number | null; feeNote: string;
}): Promise<EventCancellationState> {
  const { data, error } = await client.rpc('cancel_event', {
    p_event: input.eventId, p_reason_code: input.reasonCode, p_reason: input.reason.trim(),
    p_fee_mode: input.feeMode, p_fee_net: input.feeMode === 'fee' ? input.feeNet : null, p_fee_note: input.feeNote.trim() || null,
  });
  if (error) throw error;
  return parseEventCancellation(data);
}

export async function setEventCancellationFee(client: SupabaseClient, input: {
  eventId: string; feeMode: Exclude<EventCancelFeeMode, 'undecided'>; feeNet: number | null; feeNote: string;
}): Promise<EventCancellationState> {
  const { data, error } = await client.rpc('set_event_cancellation_fee', {
    p_event: input.eventId, p_fee_mode: input.feeMode, p_fee_net: input.feeMode === 'fee' ? input.feeNet : null, p_fee_note: input.feeNote.trim() || null,
  });
  if (error) throw error;
  return parseEventCancellation(data);
}

export async function restoreCancelledEvent(client: SupabaseClient, eventId: string, reason: string): Promise<EventCancellationState> {
  const { data, error } = await client.rpc('restore_cancelled_event', { p_event: eventId, p_reason: reason.trim() });
  if (error) throw error;
  return parseEventCancellation(data);
}
