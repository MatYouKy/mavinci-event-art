import 'server-only';
import type { NativeContext } from './auth';
import { registerEventActions, registerEventQueries, registerEventTab } from './eventTabs';
import {
  parseEventSettlement,
  parseSettlementCostPresets,
  parseSettlementPayCost,
  parseSettlementTimeEntries,
} from '@/lib/events/settlement/eventSettlement';

/**
 * Zakładka „Podsumowanie” (`EventSettlementTab`): stan z `get_event_settlement` i zapisy przez te same funkcje bazy co CRM —
 * każda zwraca pełne podsumowanie, które aplikacja podmienia bez ponownego odczytu. Kwot nie liczymy tutaj (liczy baza).
 */

const MIGRATION_NOTICE = 'Podsumowanie eventu wymaga aktualizacji bazy danych.';
const MISSING = new Set(['PGRST202', '42883']);
type DbError = { code?: string | null; message?: string | null } | null | undefined;

/** `settlementErrorMessage`. */
function message(error: DbError, fallback = 'Nie udało się zapisać zmian. Odśwież podsumowanie.') {
  if (!error) return fallback;
  if (MISSING.has(error.code ?? '')) return MIGRATION_NOTICE;
  const text = typeof error.message === 'string' ? error.message.trim() : '';
  if (error.code === '42501') return text || 'Brak uprawnień do tej operacji.';
  return text || fallback;
}

async function summaryTab(ctx: NativeContext, eventId: string) {
  const { data, error } = await ctx.supabase.rpc('get_event_settlement', { p_event_id: eventId });
  if (error) {
    if (MISSING.has(error.code ?? '')) return { state: 'missing', message: MIGRATION_NOTICE, settlement: null };
    if (error.code === '42501') return { state: 'forbidden', message: message(error), settlement: null };
    return { state: 'error', message: message(error, 'Nie udało się wczytać podsumowania eventu.'), settlement: null };
  }
  const settlement = parseEventSettlement(data);
  if (!settlement) return { state: 'error', message: 'Baza zwróciła nieczytelne podsumowanie. Odśwież stronę.', settlement: null };
  return { state: 'ready', message: null, settlement };
}

registerEventTab('summary', summaryTab);

/** Funkcje zapisu podsumowania (jak `mutate` w `useEventSettlement`) — wszystkie zwracają pełne podsumowanie. */
const WRITES = new Set([
  'submit_event_settlement', 'approve_event_settlement', 'return_event_settlement', 'reopen_event_settlement',
  // Administrator: zatwierdzenie od razu z wersji roboczej (u499).
  'approve_event_settlement_directly',
  'save_event_settlement_line', 'delete_event_settlement_line', 'link_event_cost_invoice', 'add_event_settlement_seller',
  // Osoba z kontaktów jako sprzedawca zewnętrzny (karta sprzedawcy i warunki marki z podaną stawką, u548).
  'add_event_settlement_contact_seller',
  'remove_event_settlement_seller', 'set_event_settlement_seller_rate', 'set_event_sales_shares',
  // „Nowa pozycja” → Pracownik: powiązanie wpisu czasu pracy z eventem i zapis zasady jako wynagrodzenia w karcie pracownika.
  'event_settlement_link_time_entry', 'event_settlement_save_pay_profile',
]);

async function write(ctx: NativeContext, eventId: string, body: Record<string, any>) {
  const rpc = String(body.rpc || '');
  if (!WRITES.has(rpc)) throw new Error('Niedozwolona operacja.');
  const params: Record<string, unknown> = body.params && typeof body.params === 'object' ? { ...body.params } : {};
  if (rpc === 'delete_event_settlement_line') {
    // Pozycja musi należeć do tego wydarzenia (funkcja bazy przyjmuje tylko identyfikator pozycji).
    const lineId = String(params.p_line_id || '');
    const current = await summaryTab(ctx, eventId);
    const owned = current.settlement?.lines.some((line) => line.line_id === lineId);
    if (!owned) throw new Error('Nie znaleziono pozycji w podsumowaniu tego eventu.');
    for (const key of Object.keys(params)) if (key !== 'p_line_id') delete params[key];
  } else {
    params.p_event_id = eventId;
  }
  const { data, error } = await ctx.supabase.rpc(rpc, params);
  if (error) throw new Error(message(error));
  const settlement = parseEventSettlement(data);
  return settlement ? { state: 'ready', message: null, settlement } : await summaryTab(ctx, eventId);
}

registerEventActions('summary', { write });

const toNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * „Dodaj sprzedawcę”: `list_event_seller_candidates` (podpowiedzi albo wyszukiwanie). `contacts=1` (Mac od u548) — także osoby
 * z kontaktów (`kind: contact`, `partnerId` może być pusty); bez niego lista jak dotąd — starsze wersje Maca bez zmian.
 */
async function sellers(ctx: NativeContext, eventId: string, params: URLSearchParams) {
  const search = (params.get('search') || '').trim();
  const withContacts = params.get('contacts') === '1';
  let reply = await ctx.supabase.rpc('list_event_seller_candidates',
    withContacts ? { p_event_id: eventId, p_search: search || null, p_include_contacts: true } : { p_event_id: eventId, p_search: search || null });
  // Przed migracją 20261224224500 funkcja nie ma trzeciego argumentu — lista sprzedawców jak dotąd.
  if (withContacts && reply.error && MISSING.has(reply.error.code ?? '')) {
    reply = await ctx.supabase.rpc('list_event_seller_candidates', { p_event_id: eventId, p_search: search || null });
  }
  const { data, error } = reply;
  if (error) return { error: message(error, 'Nie udało się wczytać sprzedawców.'), candidates: [] };
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  return {
    error: null,
    candidates: (Array.isArray(data) ? data : [])
      .filter((row: any) => row && (row.partner_id || (withContacts && row.kind === 'contact' && row.contact_id)))
      .map((row: any) => ({
        partnerId: row.partner_id ? String(row.partner_id) : null, name: text(row.name) ?? 'Sprzedawca',
        organization: text(row.organization), rate: toNumber(row.rate),
        paymentMethod: typeof row.payment_method === 'string' ? row.payment_method : null, ready: row.ready === true,
        suggestion: text(row.suggestion), inEvent: row.in_event === true,
        ...(withContacts ? { kind: row.kind === 'contact' ? 'contact' : 'partner', contactId: row.contact_id ? String(row.contact_id) : null, note: text(row.note) } : {}),
      })),
  };
}

/** „Dodaj fakturę kosztową”: `list_event_cost_invoice_candidates` (42501 → komunikat i ukrycie przycisku). */
async function invoices(ctx: NativeContext, eventId: string, params: URLSearchParams) {
  const search = (params.get('search') || '').trim();
  // „Pokaż więcej”: limit rośnie po 30 (baza zwraca najwyżej 300).
  const limit = Math.min(300, Math.max(1, Math.floor(Number(params.get('limit')) || 30)));
  const { data, error } = await ctx.supabase.rpc('list_event_cost_invoice_candidates', { p_event_id: eventId, p_search: search || null, p_limit: limit });
  if (error) {
    if (error.code === '42501') {
      return { forbidden: error.message?.trim() || 'Faktury kosztowe przypisuje osoba z dostępem do finansów tego eventu.', error: null, candidates: [] };
    }
    return { forbidden: null, error: message(error, 'Nie udało się wczytać faktur kosztowych.'), candidates: [] };
  }
  return {
    forbidden: null, error: null,
    candidates: (Array.isArray(data) ? data : []).filter((row: any) => row && row.id).map((row: any) => ({
      source: row.source === 'ksef' ? 'ksef' : 'external', id: String(row.id), number: typeof row.number === 'string' ? row.number : null,
      sellerName: typeof row.seller_name === 'string' ? row.seller_name : null, sellerNip: typeof row.seller_nip === 'string' ? row.seller_nip : null,
      issueDate: typeof row.issue_date === 'string' ? row.issue_date : null, net: toNumber(row.net), gross: toNumber(row.gross),
      firstItem: typeof row.first_item === 'string' ? row.first_item : null, allocated: toNumber(row.allocated) ?? 0,
      remainingGross: toNumber(row.remaining_gross) ?? 0, linkedToEvent: row.linked_to_event === true,
    })),
  };
}

/** „Sprzedawca wydarzenia”: aktywni pracownicy (jak `SalesSharesEditor`). */
async function employees(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.from('employees').select('id,name,surname').eq('is_active', true).order('surname').limit(500);
  if (error) return { error: 'Nie udało się wczytać listy pracowników.', employees: [] };
  return { error: null, employees: (data || []).map((row: any) => ({ id: String(row.id), name: [row.name, row.surname].filter(Boolean).join(' ') || 'Pracownik' })) };
}

/** „Nowa pozycja” → Pracownik / Pojazd: `event_settlement_cost_presets` (jak `ManualLineForm`). */
async function costPresets(ctx: NativeContext, eventId: string) {
  const { data, error } = await ctx.supabase.rpc('event_settlement_cost_presets', { p_event_id: eventId });
  if (error) {
    return {
      error: MISSING.has(error.code ?? '')
        ? 'Wyliczanie kosztu pracownika i pojazdu wymaga aktualizacji bazy danych.'
        : message(error, 'Nie udało się wczytać pracowników i pojazdów.'),
      presets: null,
    };
  }
  const presets = parseSettlementCostPresets(data);
  return presets ? { error: null, presets } : { error: 'Nie udało się wczytać pracowników i pojazdów.', presets: null };
}

/** „Nowa pozycja” → Pracownik → inna zasada: `event_settlement_pay_cost` (koszt firmy liczy baza, jak w Personelu). */
async function payCost(ctx: NativeContext, eventId: string, params: URLSearchParams) {
  const amount = Number((params.get('amount') || '').replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Podaj kwotę wynagrodzenia.', cost: null };
  const pick = (key: string, allowed: string[], fallback: string) => {
    const value = params.get(key) || '';
    return allowed.includes(value) ? value : fallback;
  };
  const { data, error } = await ctx.supabase.rpc('event_settlement_pay_cost', {
    p_event_id: eventId,
    p_pay: {
      pay_basis: pick('basis', ['hourly', 'monthly', 'fixed'], 'hourly'),
      amount,
      rate_basis: pick('rate', ['net', 'gross'], 'net'),
      contract_kind: pick('contract', ['employment', 'mandate', 'other'], 'other'),
      funding_source: pick('funding', ['company', 'dividend'], 'company'),
    },
  });
  if (error) return { error: message(error, 'Nie udało się policzyć kosztu firmy.'), cost: null };
  const cost = parseSettlementPayCost(data);
  return cost ? { error: null, cost } : { error: 'Nie udało się policzyć kosztu firmy.', cost: null };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** „Nowa pozycja” → Pracownik: czas pracy osoby od dnia przed eventem do dnia po nim (`event_settlement_time_entries`). */
async function timeEntries(ctx: NativeContext, eventId: string, params: URLSearchParams) {
  const employeeId = params.get('employee') || '';
  if (!UUID.test(employeeId)) return { error: 'Wybierz pracownika.', data: null };
  const { data, error } = await ctx.supabase.rpc('event_settlement_time_entries', { p_event_id: eventId, p_employee_id: employeeId });
  if (error) {
    return {
      error: MISSING.has(error.code ?? '') ? 'Czas pracy wokół eventu wymaga aktualizacji bazy danych.' : message(error, 'Nie udało się wczytać czasu pracy.'),
      data: null,
    };
  }
  const parsed = parseSettlementTimeEntries(data);
  return parsed ? { error: null, data: parsed } : { error: 'Nie udało się wczytać czasu pracy.', data: null };
}

registerEventQueries('summary', { sellers, invoices, employees: (ctx) => employees(ctx), costPresets, payCost, timeEntries });
