import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { registerEventActions, registerEventQueries } from './eventTabs';
import { inquiryCalculationContext } from './inquiryWorkspace';
import { invalidateInquiries } from './inquiries';
import { invalidateEvents } from './events';
import {
  copyCalculationTo,
  copyFailureMessage,
  copyTargetFilter,
  isCopyTargetKind,
  searchCalculationCopyTargets,
} from '@/lib/CRM/calculations/calculationCopy';

/*
 * „Kopiuj do…” kalkulacji (u540) — jak `CopyCalculationModal` w CRM: lista eventów i zapytań (wyszukiwanie po nazwie,
 * miejscu i kliencie) i kopia `copy_calculation_to` tokenem pracownika (RLS jak w przeglądarce).
 * Event (Mac): `/bridge/native/v1/events/card` — GET op=tabQuery&tab=calculations&query=copyTargets&search=&filter=all|event|inquiry,
 * POST op=tabAction tab=calculations action=copyTo {id: kalkulacja, to: event|inquiry, toId, requestId}.
 * Zapytanie (Mac, tablet): `/bridge/native/v1/inquiries` — GET op=calcQuery&query=copyTargets, POST op=calcAction action=copyTo
 * (kalkulacja w `targetId`) — `inquiryCalculationCopyQuery` / `inquiryCalculationCopyAction`.
 */

type Row = Record<string, any>;
type Scope = { eventId: string | null; inquiryId: string | null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message: string): never {
  throw new Error(message);
}

/** Kalkulacja z karty: zapytania (`inquiry_id`) albo eventu (`event_id`) — jak `ownCalculation` w `eventCalculations.ts`. */
async function ownCalculation(ctx: NativeContext, scope: Scope, id: string) {
  if (!UUID.test(id)) fail('Nieprawidłowa kalkulacja.');
  const base = ctx.supabase.from('event_calculations').select('id').eq('id', id);
  const { data } = await (scope.inquiryId ? base.eq('inquiry_id', scope.inquiryId) : base.eq('event_id', scope.eventId || '')).maybeSingle();
  if (!data) fail('Nie znaleziono kalkulacji.');
  return String((data as Row).id);
}

async function copyTargets(ctx: NativeContext, scope: Scope, params: URLSearchParams) {
  const targets = await searchCalculationCopyTargets(ctx.supabase, {
    search: params.get('search') || '',
    filter: copyTargetFilter(params.get('filter')),
    excludeEventId: scope.inquiryId ? null : scope.eventId,
    excludeInquiryId: scope.inquiryId,
  }).catch((error: unknown) => {
    console.error('[native-calculation-copy] targets', error);
    return fail('Nie udało się wyszukać eventów i zapytań.');
  });
  return { targets };
}

async function copyTo(ctx: NativeContext, scope: Scope, body: Row) {
  const calculationId = await ownCalculation(ctx, scope, String(body.id || ''));
  const kind: unknown = body.to;
  const id = String(body.toId || '');
  if (!isCopyTargetKind(kind) || !UUID.test(id)) fail('Wybierz event albo zapytanie.');
  // Ten sam identyfikator przy ponowieniu (np. po zerwanym połączeniu) — bez drugiej kopii.
  const requestId = UUID.test(String(body.requestId || '')) ? String(body.requestId) : randomUUID();
  const copied = await copyCalculationTo(ctx.supabase, calculationId, { kind, id }, requestId).catch((error: unknown) => {
    console.error('[native-calculation-copy] copy', error);
    return fail(copyFailureMessage(error));
  });
  invalidateEvents();
  invalidateInquiries();
  return { ok: true, ...copied };
}

registerEventQueries('calculations', {
  copyTargets: (ctx: NativeContext, eventId: string, params: URLSearchParams) => copyTargets(ctx, { eventId, inquiryId: null }, params),
});
registerEventActions('calculations', {
  copyTo: (ctx: NativeContext, eventId: string, body: Row) => copyTo(ctx, { eventId, inquiryId: null }, body),
});

/** Kalkulacje zapytania: zapytanie widoczne dla pracownika (RLS) — jak `inquiryScope` w `eventCalculations.ts`. */
async function inquiryScope(ctx: NativeContext, inquiryId: string): Promise<Scope> {
  const context = await inquiryCalculationContext(ctx, inquiryId);
  return { eventId: context.eventId, inquiryId: context.id };
}

export const isInquiryCalculationCopyQuery = (query: string) => query === 'copyTargets';
export const isInquiryCalculationCopyAction = (action: string) => action === 'copyTo';

export async function inquiryCalculationCopyQuery(ctx: NativeContext, inquiryId: string, params: URLSearchParams) {
  return copyTargets(ctx, await inquiryScope(ctx, inquiryId), params);
}

export async function inquiryCalculationCopyAction(ctx: NativeContext, inquiryId: string, body: Row) {
  return copyTo(ctx, await inquiryScope(ctx, inquiryId), body);
}
