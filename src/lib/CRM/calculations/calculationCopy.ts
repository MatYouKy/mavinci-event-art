import type { SupabaseClient } from '@supabase/supabase-js';
import { inquiryTitleLabel, systemLabel } from '@/lib/ui/systemLabels';
import { STAGES } from '@/lib/CRM/inquiries/pipeline';
import {
  COPY_TARGET_LIMIT,
  copiedCalculation,
  copyIlike,
  copySearchText,
  copyTargetList,
  type CalculationCopyTarget,
  type CopiedCalculation,
  type CopyTargetFilter,
  type CopyTargetKind,
} from './calculationCopyTargets';

export type { CalculationCopyTarget, CopiedCalculation, CopyTargetFilter, CopyTargetKind } from './calculationCopyTargets';
export { copyFailureMessage, copySuccessMessage, copyTargetFilter, isCopyTargetKind } from './calculationCopyTargets';

/*
 * Kopiowanie kalkulacji do innego eventu albo zapytania (u540): wyszukiwanie miejsca docelowego i kopia
 * (`copy_calculation_to` — nazwa, notatki i wszystkie pozycje, bez PDF i akceptacji). Klient z sesją pracownika:
 * przeglądarka w CRM albo `ctx.supabase` serwera dla Maca i tabletu — RLS decyduje, co widać i gdzie wolno dodać kalkulację.
 */

type Row = Record<string, unknown>;

/** Klienci i firmy pasujące do tekstu — zapytania i eventy także po kliencie (bez dostępu do kontaktów — tylko po nazwie). */
async function clientIds(supabase: SupabaseClient, search: string) {
  const [contacts, organizations] = await Promise.all([
    supabase.from('contacts').select('id').ilike('full_name', `%${search}%`).limit(50),
    supabase.from('organizations').select('id').or([copyIlike('name', search), copyIlike('alias', search)].join(',')).limit(50),
  ]);
  const ids = (result: { data: unknown; error: unknown }) =>
    (result.error ? [] : ((result.data || []) as Row[])).map((row) => String(row.id)).filter(Boolean);
  return { contacts: ids(contacts), organizations: ids(organizations) };
}

/**
 * Eventy i zapytania (niezarchiwizowane), do których można skopiować kalkulację: bez tekstu — najnowsze, z tekstem —
 * po nazwie / tytule, miejscu eventu albo kliencie. Bieżący event / zapytanie pominięte.
 */
export async function searchCalculationCopyTargets(
  supabase: SupabaseClient,
  options: { search?: string; filter?: CopyTargetFilter; excludeEventId?: string | null; excludeInquiryId?: string | null },
): Promise<CalculationCopyTarget[]> {
  const search = copySearchText(options.search);
  const filter = options.filter ?? 'all';
  const clients = search ? await clientIds(supabase, search) : { contacts: [], organizations: [] };
  const inList = (column: string, ids: string[]) => (ids.length ? [`${column}.in.(${ids.join(',')})`] : []);

  const loadEvents = async () => {
    if (filter === 'inquiry') return [] as Row[];
    let query = supabase.from('events').select('id,name,event_date,location,status')
      .order('event_date', { ascending: false, nullsFirst: false }).limit(COPY_TARGET_LIMIT + 1);
    if (search) query = query.or([copyIlike('name', search), copyIlike('location', search), ...inList('organization_id', clients.organizations)].join(','));
    const { data, error } = await query;
    if (error) throw error;
    return (data || []) as Row[];
  };
  const loadInquiries = async () => {
    if (filter === 'event') return [] as Row[];
    let query = supabase.from('tasks')
      .select('id,title,inquiry_stage,created_at,termin:inquiry_details->>termin,contact:contacts(full_name),organization:organizations(name,alias)')
      .eq('is_inquiry', true).is('archived_at', null)
      .order('created_at', { ascending: false }).limit(COPY_TARGET_LIMIT + 1);
    if (search) {
      query = query.or([
        copyIlike('title', search), ...inList('contact_id', clients.contacts), ...inList('organization_id', clients.organizations),
      ].join(','));
    }
    const { data, error } = await query;
    if (error) throw error;
    return (data || []) as Row[];
  };

  const [events, inquiries] = await Promise.all([loadEvents(), loadInquiries()]);
  const list = copyTargetList(events, inquiries, {
    excludeEventId: options.excludeEventId,
    excludeInquiryId: options.excludeInquiryId,
    titleLabel: (value) => inquiryTitleLabel(value),
    stageLabel: (value) => STAGES.find((stage) => stage.id === value)?.label ?? systemLabel(value, 'status'),
    statusLabel: (value) => systemLabel(value, 'status'),
  });
  // Jeden nadmiarowy wiersz na wypadek pominięcia bieżącego eventu / zapytania.
  const kinds: CopyTargetKind[] = ['inquiry', 'event'];
  return kinds.flatMap((kind) => list.filter((target) => target.kind === kind).slice(0, COPY_TARGET_LIMIT));
}

/** Kopia kalkulacji do eventu albo zapytania; `requestId` — identyfikator nowej kalkulacji (ponowienie nie dubluje kopii). */
export async function copyCalculationTo(
  supabase: SupabaseClient,
  calculationId: string,
  target: { kind: CopyTargetKind; id: string },
  requestId: string,
): Promise<CopiedCalculation> {
  const { data, error } = await supabase.rpc('copy_calculation_to', {
    p_calculation: calculationId,
    p_event: target.kind === 'event' ? target.id : null,
    p_inquiry: target.kind === 'inquiry' ? target.id : null,
    p_request_id: requestId,
  });
  if (error) throw error;
  return copiedCalculation(data);
}
