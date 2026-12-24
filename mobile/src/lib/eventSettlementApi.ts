import { supabase } from './supabase';
import {
  type EventSettlement,
  type MyCommissions,
  type SettlementCostPresets,
  type SettlementPayCost,
  type SettlementPayInput,
  type SettlementTimeEntries,
  parseEventSettlement,
  parseMyCommissions,
  parseSettlementCostPresets,
  parseSettlementPayCost,
  parseSettlementTimeEntries,
} from './eventSettlement';

/*
 * Odczyt i zapis podsumowania wydarzenia oraz „Moje prowizje” w aplikacji — te same RPC co CRM
 * (migracja 20261105130000_event_settlement_commissions.sql): get_event_settlement, zapisy pozycji, faktur kosztowych,
 * sprzedawców i obiegu (`saveEventSettlement`), get_my_commissions. Wszystko liczy baza; tu tylko wywołanie, odczyt wyniku
 * (wspólna kopia eventSettlement.ts) i rozpoznanie sytuacji: brak funkcji przed wdrożeniem migracji, brak dostępu (42501),
 * chwilowy błąd.
 */

/** Komunikat, gdy RPC nie jest jeszcze wdrożone (pokazywany tylko tam, gdzie osoba sama otworzyła funkcję). */
export const SETTLEMENT_DATABASE_UPDATE_MESSAGE = 'Wymaga aktualizacji bazy';

type RpcError = { code?: string; message?: string } | null | undefined;

/** Funkcja jeszcze niewdrożona (PGRST202 / 42883). */
export function isSettlementRpcMissing(error: RpcError): boolean {
  return ['PGRST202', '42883'].includes(error?.code ?? '');
}

/** Komunikat błędu po polsku: baza zwraca czytelne komunikaty, błąd sieci zamieniamy na „Brak połączenia”. */
export function settlementErrorMessage(error: unknown, fallback: string): string {
  const message =
    error && typeof error === 'object' && 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  if (/Failed to fetch|Network request failed|fetch failed/i.test(message)) {
    return 'Brak połączenia. Spróbuj ponownie za chwilę.';
  }
  return message || fallback;
}

export type SettlementRpcResult<T> =
  | { status: 'ready'; data: T }
  /** RPC niewdrożone — funkcja ukryta (albo „Wymaga aktualizacji bazy”, gdy osoba sama ją otworzyła). */
  | { status: 'missing' }
  /** Brak dostępu (42501) — funkcja ukryta. */
  | { status: 'denied'; message: string }
  | { status: 'error'; message: string };

/** Podsumowanie wydarzenia; wymaga obszaru „kwoty” wydarzenia (inaczej 42501). */
export async function fetchEventSettlement(eventId: string): Promise<SettlementRpcResult<EventSettlement>> {
  const fallback = 'Nie udało się pobrać podsumowania eventu.';
  try {
    const { data, error } = await supabase.rpc('get_event_settlement', { p_event_id: eventId });
    if (error) {
      if (isSettlementRpcMissing(error)) return { status: 'missing' };
      if (error.code === '42501') return { status: 'denied', message: settlementErrorMessage(error, fallback) };
      console.warn('Error loading event settlement:', error);
      return { status: 'error', message: settlementErrorMessage(error, fallback) };
    }
    const parsed = parseEventSettlement(data);
    return parsed ? { status: 'ready', data: parsed } : { status: 'error', message: fallback };
  } catch (error) {
    console.warn('Error loading event settlement:', error);
    return { status: 'error', message: settlementErrorMessage(error, fallback) };
  }
}

/**
 * „Wyślij do zatwierdzenia” — z kluczem danych, które osoba widziała (`source_key`): baza odrzuca wysłanie, gdy dane
 * zmieniły się w międzyczasie. Zwraca nowe podsumowanie (wynik RPC) albo rzuca Error z komunikatem po polsku.
 */
export async function submitEventSettlement(
  eventId: string,
  note: string | null,
  expectedSourceKey: string,
): Promise<EventSettlement | null> {
  const { data, error } = await supabase.rpc('submit_event_settlement', {
    p_event_id: eventId,
    p_note: note && note.trim() ? note.trim() : null,
    p_expected_source_key: expectedSourceKey || null,
  });
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    throw new Error(settlementErrorMessage(error, 'Nie udało się wysłać podsumowania. Spróbuj ponownie.'));
  }
  return parseEventSettlement(data);
}

/** Prowizje zalogowanego pracownika (konto prowizji pracownika). */
export async function fetchMyCommissions(): Promise<SettlementRpcResult<MyCommissions>> {
  const fallback = 'Nie udało się pobrać Twoich prowizji.';
  try {
    const { data, error } = await supabase.rpc('get_my_commissions');
    if (error) {
      if (isSettlementRpcMissing(error)) return { status: 'missing' };
      if (error.code === '42501') return { status: 'denied', message: settlementErrorMessage(error, fallback) };
      console.warn('Error loading my commissions:', error);
      return { status: 'error', message: settlementErrorMessage(error, fallback) };
    }
    const parsed = parseMyCommissions(data);
    return parsed ? { status: 'ready', data: parsed } : { status: 'error', message: fallback };
  } catch (error) {
    console.warn('Error loading my commissions:', error);
    return { status: 'error', message: settlementErrorMessage(error, fallback) };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Edycja podsumowania w aplikacji (jak CRM: src/components/crm/events/settlement/*) — każdy zapis zwraca pełne podsumowanie.

/** Funkcje bazy zapisujące podsumowanie; każda zwraca pełne podsumowanie (nowy stan ekranu). */
export type SettlementRpc =
  | 'save_event_settlement_line'
  | 'delete_event_settlement_line'
  | 'link_event_cost_invoice'
  | 'submit_event_settlement'
  | 'approve_event_settlement'
  // Administrator: zatwierdzenie od razu z wersji roboczej (u499).
  | 'approve_event_settlement_directly'
  | 'return_event_settlement'
  | 'reopen_event_settlement'
  | 'set_event_settlement_seller_rate'
  | 'add_event_settlement_seller'
  // Osoba z kontaktów jako sprzedawca zewnętrzny (karta sprzedawcy i warunki marki z podaną stawką, u548).
  | 'add_event_settlement_contact_seller'
  | 'remove_event_settlement_seller'
  | 'set_event_sales_shares'
  // „Nowa pozycja” → Pracownik: powiązanie wpisu czasu pracy z eventem i zasada jako wynagrodzenie w karcie pracownika.
  | 'event_settlement_link_time_entry'
  | 'event_settlement_save_pay_profile';

/**
 * Zapis przez funkcję bazy. Zwraca nowe podsumowanie albo `null`, gdy odpowiedź jest nieczytelna (ekran odczyta je od nowa);
 * błąd bazy (np. „Podaj powód wyłączenia tej pozycji”) — Error z komunikatem po polsku.
 */
export async function saveEventSettlement(rpc: SettlementRpc, params: Record<string, unknown>): Promise<EventSettlement | null> {
  let reply: { data: unknown; error: { code?: string; message?: string } | null };
  try {
    reply = await supabase.rpc(rpc, params);
  } catch (error) {
    throw new Error(settlementErrorMessage(error, 'Nie udało się połączyć z bazą. Sprawdź połączenie i odśwież podsumowanie.'));
  }
  const { data, error } = reply;
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    if (error.code === '42501') throw new Error(error.message?.trim() || 'Brak uprawnień do tej operacji.');
    throw new Error(settlementErrorMessage(error, 'Nie udało się zapisać zmian. Odśwież podsumowanie.'));
  }
  return parseEventSettlement(data);
}

const toNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const toText = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

/** Faktura kosztowa do przypisania (list_event_cost_invoice_candidates). */
export type CostInvoiceCandidate = {
  source: 'ksef' | 'external';
  id: string;
  number: string | null;
  sellerName: string | null;
  sellerNip: string | null;
  issueDate: string | null;
  net: number | null;
  gross: number | null;
  firstItem: string | null;
  allocated: number;
  remainingGross: number;
  linkedToEvent: boolean;
};

/** Lista faktur rośnie po 30 („Pokaż więcej faktur”) — baza zwraca najwyżej 300. */
export const COST_INVOICE_PAGE = 30;
export const COST_INVOICE_MAX = 300;
/** Faktury kosztowe przypisuje osoba z dostępem do finansów eventu (event_finance_can_access w bazie). */
export const COST_INVOICE_FORBIDDEN_MESSAGE = 'Faktury kosztowe przypisuje osoba z dostępem do finansów tego eventu.';

function parseCostInvoiceCandidates(data: unknown): CostInvoiceCandidate[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row) => ({
      source: row.source === 'ksef' ? ('ksef' as const) : ('external' as const),
      id: String(row.id ?? ''),
      number: toText(row.number),
      sellerName: toText(row.seller_name),
      sellerNip: toText(row.seller_nip),
      issueDate: toText(row.issue_date),
      net: toNumber(row.net),
      gross: toNumber(row.gross),
      firstItem: toText(row.first_item),
      allocated: toNumber(row.allocated) ?? 0,
      remainingGross: toNumber(row.remaining_gross) ?? 0,
      linkedToEvent: row.linked_to_event === true,
    }))
    .filter((row) => row.id);
}

/**
 * „Dodaj fakturę kosztową”: faktury działalności eventu (KSeF i spoza KSeF) najbliższe dacie eventu; wyszukiwanie po numerze,
 * sprzedawcy, NIP, pozycji albo kwocie. Bez dostępu do finansów eventu — `forbidden`.
 */
export async function listCostInvoiceCandidates(
  eventId: string,
  search: string,
  limit: number,
): Promise<{ status: 'ready'; candidates: CostInvoiceCandidate[] } | { status: 'forbidden' | 'error'; message: string }> {
  try {
    const { data, error } = await supabase.rpc('list_event_cost_invoice_candidates', {
      p_event_id: eventId,
      p_search: search.trim() || null,
      p_limit: Math.min(COST_INVOICE_MAX, Math.max(1, Math.floor(limit))),
    });
    if (error) {
      if (error.code === '42501') return { status: 'forbidden', message: error.message?.trim() || COST_INVOICE_FORBIDDEN_MESSAGE };
      if (isSettlementRpcMissing(error)) return { status: 'error', message: SETTLEMENT_DATABASE_UPDATE_MESSAGE };
      return { status: 'error', message: settlementErrorMessage(error, 'Nie udało się wczytać faktur kosztowych.') };
    }
    return { status: 'ready', candidates: parseCostInvoiceCandidates(data) };
  } catch (error) {
    return { status: 'error', message: settlementErrorMessage(error, 'Nie udało się wczytać faktur kosztowych.') };
  }
}

/** Dokument spoza KSeF zapisany przed chwilą (skan z podsumowania) jako faktura do przypisania; `null` — brak dostępu. */
export async function costInvoiceCandidateFromDocument(documentId: string): Promise<CostInvoiceCandidate | null> {
  const { data, error } = await supabase
    .from('external_invoices')
    .select('id,invoice_number,seller_name,seller_nip,invoice_date,amount_net,amount_gross,label')
    .eq('id', documentId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as Record<string, unknown>;
  const gross = toNumber(row.amount_gross) ?? toNumber(row.amount_net) ?? 0;
  return {
    source: 'external',
    id: String(row.id),
    number: toText(row.invoice_number),
    sellerName: toText(row.seller_name),
    sellerNip: toText(row.seller_nip),
    issueDate: toText(row.invoice_date),
    net: toNumber(row.amount_net),
    gross,
    firstItem: toText(row.label),
    allocated: 0,
    remainingGross: gross,
    linkedToEvent: false,
  };
}

/** Sprzedawca zewnętrzny do dodania (list_event_seller_candidates). */
export type SellerCandidate = {
  /** `contact` — osoba z kontaktów (bez karty sprzedawcy albo bez warunków dla marki eventu): stawka i sposób wypłaty w oknie. */
  kind: 'partner' | 'contact';
  partnerId: string | null;
  contactId: string | null;
  key: string;
  note: string | null;
  name: string;
  organization: string | null;
  rate: number | null;
  paymentMethod: string | null;
  /** Karta sprzedawcy: aktywna marka eventu z włączoną prowizją. */
  ready: boolean;
  suggestion: string | null;
  inEvent: boolean;
};

/** „Dodaj sprzedawcę”: podpowiedzi (osoba kontaktowa, kontakt rozliczeniowy, pracownicy klienta) albo wyszukiwanie — sprzedawcy i kontakty. */
export async function listSellerCandidates(eventId: string, search: string): Promise<SellerCandidate[]> {
  const args = { p_event_id: eventId, p_search: search.trim() || null };
  let reply = await supabase.rpc('list_event_seller_candidates', { ...args, p_include_contacts: true });
  // Przed migracją z osobami z kontaktów — lista sprzedawców jak dotąd.
  if (reply.error && isSettlementRpcMissing(reply.error)) reply = await supabase.rpc('list_event_seller_candidates', args);
  const { data, error } = reply;
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    throw new Error(settlementErrorMessage(error, 'Nie udało się wczytać sprzedawców.'));
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row): SellerCandidate => {
      const kind = row.kind === 'contact' ? 'contact' : 'partner';
      const partnerId = toText(row.partner_id);
      const contactId = toText(row.contact_id);
      return {
        kind,
        partnerId,
        contactId,
        key: kind === 'contact' ? `contact:${contactId ?? ''}` : `partner:${partnerId ?? ''}`,
        note: toText(row.note),
        name: toText(row.name) ?? 'Sprzedawca',
        organization: toText(row.organization),
        rate: toNumber(row.rate),
        paymentMethod: toText(row.payment_method),
        ready: row.ready === true,
        suggestion: toText(row.suggestion),
        inEvent: row.in_event === true,
      };
    })
    .filter((row) => (row.kind === 'contact' ? row.contactId : row.partnerId));
}

/**
 * „Nowa pozycja” → Pracownik / Pojazd (event_settlement_cost_presets): pracownicy z zasadą wynagrodzenia i kosztem firmy
 * za godzinę w miesiącu eventu, pojazdy z kosztem paliwa za km.
 */
export async function fetchSettlementCostPresets(eventId: string): Promise<SettlementCostPresets> {
  const { data, error } = await supabase.rpc('event_settlement_cost_presets', { p_event_id: eventId });
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    throw new Error(settlementErrorMessage(error, 'Nie udało się wczytać pracowników i pojazdów.'));
  }
  const presets = parseSettlementCostPresets(data);
  if (!presets) throw new Error('Nie udało się wczytać pracowników i pojazdów.');
  return presets;
}

/** Czas pracy osoby od dnia przed eventem do dnia po nim (event_settlement_time_entries) — jak `SettlementTimeEntries` w CRM. */
export async function fetchSettlementTimeEntries(eventId: string, employeeId: string): Promise<SettlementTimeEntries> {
  const { data, error } = await supabase.rpc('event_settlement_time_entries', { p_event_id: eventId, p_employee_id: employeeId });
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    throw new Error(settlementErrorMessage(error, 'Nie udało się wczytać czasu pracy.'));
  }
  const times = parseSettlementTimeEntries(data);
  if (!times) throw new Error('Nie udało się wczytać czasu pracy.');
  return times;
}

/** Koszt firmy dla wpisanej zasady wynagrodzenia (event_settlement_pay_cost) — liczy baza, jak w Personelu. */
export async function fetchSettlementPayCost(eventId: string, pay: SettlementPayInput): Promise<SettlementPayCost> {
  const { data, error } = await supabase.rpc('event_settlement_pay_cost', { p_event_id: eventId, p_pay: pay });
  if (error) {
    if (isSettlementRpcMissing(error)) throw new Error(SETTLEMENT_DATABASE_UPDATE_MESSAGE);
    throw new Error(settlementErrorMessage(error, 'Nie udało się policzyć kosztu firmy.'));
  }
  const cost = parseSettlementPayCost(data);
  if (!cost) throw new Error('Nie udało się policzyć kosztu firmy.');
  return cost;
}

/** Aktywni pracownicy (wybór sprzedawcy eventu — udziały). */
export async function activeSettlementEmployees(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('employees').select('id,name,surname').eq('is_active', true).order('surname').limit(500);
  if (error) throw new Error('Nie udało się wczytać listy pracowników.');
  return (data ?? []).map((row: { id: unknown; name?: unknown; surname?: unknown }) => ({
    id: String(row.id),
    name: [row.name, row.surname].filter((part) => typeof part === 'string' && part.trim()).join(' ') || 'Pracownik',
  }));
}

/** Wpisana kwota („1234,56” albo „1 234.56”) z dokładnością do grosza, nie ujemna; `null` — wpis niepoprawny. */
export function parseSettlementMoney(value: string): number | null {
  const text = value.replace(/[\s\u00a0]/g, '').replace(',', '.');
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}

/** Wpisany procent 0–100 z dokładnością do 0,01; `null` — wpis niepoprawny. */
export function parseSettlementPercent(value: string): number | null {
  const text = value.replace(/[\s%]/g, '').replace(',', '.');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return null;
  return Math.round(parsed * 100) / 100;
}

/** Kwota do pola edycji: „1250,00”. */
export function settlementMoneyInput(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  return Math.max(0, value).toFixed(2).replace('.', ',');
}
