/**
 * Podsumowanie wydarzenia i ewidencja prowizji — wspólne typy, odczyt i etykiety CRM i aplikacji mobilnej.
 * Identyczna kopia: mobile/src/lib/eventSettlement.ts (pilnuje scripts/ci/check-shared-copies.mjs).
 * Źródło prawdy to baza (migracja 20261105130000_event_settlement_commissions.sql):
 *   get_event_settlement, save_event_settlement_line, delete_event_settlement_line, link_event_cost_invoice,
 *   list_event_cost_invoice_candidates, submit/return/approve/reopen_event_settlement, set_event_sales_shares,
 *   get_my_commissions, get_sales_commission_settings, set_sales_commission_defaults,
 *   set_employee_sales_commission_terms, settle_commission_deduction, add_event_partner_commission;
 *   sprzedawca zewnętrzny w podsumowaniu (20261106140000_external_seller_profit_commission.sql):
 *   list_event_seller_candidates, add_event_settlement_seller, set_event_settlement_seller_rate,
 *   remove_event_settlement_seller;
 *   „Nowa pozycja” — pracownik i pojazd (20261205120000_event_settlement_crew_cash.sql): event_settlement_cost_presets,
 *   event_settlement_pay_cost; „Gotówka z zysku” przy pozycji (`cash_payout` w save_event_settlement_line).
 * Ten plik nie liczy podsumowania — odczytuje wynik bazy i opisuje go po polsku (jedyne działanie: w „Nowa pozycja”
 * koszt firmy za godzinę / km z bazy × wpisane godziny / km). Bez importów.
 */

export type SettlementStatus = 'draft' | 'submitted' | 'approved';
export type SettlementLineKind = 'revenue' | 'cost';
export type SettlementCategory = 'revenue' | 'subcontractor' | 'direct_cost' | 'team' | 'external_commission';
export type SettlementSourceType =
  | 'manual'
  | 'invoice'
  | 'offer'
  | 'cash'
  | 'forecast'
  | 'event_cost'
  | 'subcontractor_task'
  | 'team'
  | 'markup'
  | 'commission'
  | 'vehicle'
  | 'vehicle_toll'
  | 'vehicle_rental'
  | 'cash_cost';
export type SettlementEditableField = 'included' | 'category' | 'net' | 'confirm' | 'note' | 'name' | 'delete' | 'cash';
export type CommissionStatus = 'planned' | 'approved' | 'paid' | 'cancelled';
export type CommissionEntryKind = 'accrual' | 'correction' | 'deduction';
export type CommissionPaymentMethod = 'cash_dividend' | 'invoice' | 'payroll' | 'other';

export type SettlementLine = {
  key: string;
  line_id: string | null;
  source_type: SettlementSourceType;
  source_id: string | null;
  kind: SettlementLineKind;
  category: SettlementCategory;
  name: string;
  detail: string | null;
  date: string | null;
  suggested_net: number | null;
  net_amount: number;
  gross_amount: number | null;
  auto_included: boolean;
  included: boolean;
  needs_confirmation: boolean;
  confirmed: boolean;
  /** Kwota źródła zmieniła się po korekcie — korekta przestała obowiązywać, trzeba potwierdzić ponownie. */
  source_changed: boolean;
  previous_source_net: number | null;
  auto: boolean;
  auto_note: string | null;
  note: string | null;
  updated_at: string | null;
  updated_by_name: string | null;
  editable: SettlementEditableField[];
  /**
   * Wypłata gotówką z zysku — podsumowanie dolicza pozycję „Koszt wypłaty gotówką” (CIT i podatek od dywidendy).
   * Koszt eventu bez faktury i pozycja ręczna: przełącznik (`editable` zawiera 'cash'); zlecenie — forma rozliczenia zlecenia.
   */
  cash_payout: boolean;
  /** Koszt z oferty z rozliczeniem „gotówka, finansowanie z zysku” — gotówka domyślnie włączona (wyłączenie z powodem). */
  cash_default: boolean;
};

export type SettlementTotals = {
  revenue_net: number;
  subcontractor_net: number;
  direct_cost_net: number;
  team_net: number;
  external_commission_lines: number;
  external_commission_auto: number;
  costs_net: number;
  /** Zysk przed prowizjami sprzedawców zewnętrznych (przychód − wykonawcy − koszty bezpośrednie − ekipa − narzuty). */
  profit_before_external: number;
  /** Podstawa prowizji sprzedawców zewnętrznych = zysk netto po koszcie ich prowizji. */
  partner_base: number;
  profit_net: number;
  internal_commissions: number;
  internal_commissions_cost: number;
  profit_after_commissions: number;
};

export type SettlementExternalCommission = {
  partner_id: string;
  name: string;
  source: string;
  eligible: boolean;
  skip_reason: string | null;
  rate: number | null;
  rate_reason: string | null;
  /** Prowizja już zatwierdzona — przy ponownym rozliczeniu zostaje jej stawka (zmiana warunków nie działa wstecz). */
  retained: boolean;
  base: number;
  amount: number;
  company_cost: number;
  payment_method: CommissionPaymentMethod;
  commission_id: string | null;
  /** Stawka z karty sprzedawcy dla marki wydarzenia. */
  card_rate: number | null;
  /** Stawka ustalona dla tego wydarzenia (powód w rate_reason). */
  rate_override: boolean;
};

export type SettlementInternalCommission = {
  employee_id: string;
  name: string;
  share_percent: number;
  source: string;
  client_owned: boolean;
  client_label: string | null;
  client_checked_at: string | null;
  client_check_basis: string | null;
  enabled: boolean;
  blocked_reason: string | null;
  /** Administrator (właściciel) — bez prowizji od sprzedaży i bez ostrzeżenia (u499, migracja 20261215120000). */
  is_admin: boolean;
  rate: number;
  rate_reason: string | null;
  retained: boolean;
  base: number;
  amount: number;
  company_cost: number;
  payment_method: CommissionPaymentMethod;
  employer_social_rate: number | null;
  commission_id: string | null;
};

export type SettlementVersion = {
  id: string;
  revision: number;
  action: 'submitted' | 'returned' | 'approved' | 'reopened';
  note: string | null;
  created_at: string;
  actor_name: string | null;
  totals: Partial<SettlementTotals> | null;
  internal: { name: string; amount: number; rate: number; share_percent: number }[];
  external: { name: string; amount: number; rate: number }[];
};

export type SettlementCommissionRow = {
  id: string;
  beneficiary_name: string;
  beneficiary_type: string;
  employee_id: string | null;
  sales_partner_id: string | null;
  entry_kind: CommissionEntryKind;
  corrects_commission_id: string | null;
  automatic_source: string | null;
  status: CommissionStatus;
  amount: number;
  base_amount: number | null;
  rate: number | null;
  company_cost_amount: number | null;
  payment_method: CommissionPaymentMethod;
  base_description: string | null;
  rate_reason: string | null;
  settlement_revision: number | null;
  /** Wypłacono przelewem / wypłatą. */
  paid_amount: number;
  /** Rozliczono potrąceniem (bez przelewu). */
  offset_amount: number;
  /** Powód ręcznego anulowania prowizji z podsumowania (finanse / administrator). */
  cancel_reason: string | null;
  manual: boolean;
};

export type EventSettlement = {
  event_id: string;
  status: SettlementStatus;
  revision: number;
  lines: SettlementLine[];
  totals: SettlementTotals;
  external: SettlementExternalCommission[];
  internal: SettlementInternalCommission[];
  shares_sum: number;
  issues: string[];
  warnings: string[];
  finished: boolean;
  forecast: boolean;
  /** Wydarzenie anulowane po zatwierdzeniu — ponowne zatwierdzenie zeruje prowizje. */
  clawback: boolean;
  /** Otwarte ponownie z przeliczeniem stawek — przy zatwierdzeniu stawki według aktualnych warunków. */
  refresh_rates: boolean;
  source_key: string;
  stale: boolean;
  submitted_stale: boolean;
  submitted: { at: string; note: string | null; by_name: string | null } | null;
  approved: { at: string; by_name: string | null } | null;
  returned: { at: string; note: string | null; by_name: string | null } | null;
  can_edit: boolean;
  can_submit: boolean;
  can_approve: boolean;
  /**
   * Administrator: zatwierdzenie od razu z wersji roboczej (`approve_event_settlement_directly`) zamiast „Wyślij do zatwierdzenia”
   * (u499); `false` — nie teraz (braki w podsumowaniu albo nie administrator). `null` — baza przed migracją 20261215120000
   * (dotychczasowy obieg: wysłanie i zatwierdzenie).
   */
  can_approve_direct: boolean | null;
  can_return: boolean;
  can_reopen: boolean;
  can_edit_shares: boolean;
  versions: SettlementVersion[];
  commissions: SettlementCommissionRow[];
};

const num = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};
const numOrNull = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const parsed = num(value, NaN);
  return Number.isFinite(parsed) ? parsed : null;
};
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const bool = (value: unknown): boolean => value === true;

/**
 * Administrator w wersji roboczej (u499): zatwierdza podsumowanie od razu, bez „Wyślij do zatwierdzenia” (`can_edit_shares` —
 * może zatwierdzać, `can_approve_direct` ≠ null — baza po migracji 20261215120000). CRM, telefon (wspólny plik) i Mac.
 */
export function settlementSelfApproval(settlement: Pick<EventSettlement, 'status' | 'can_edit' | 'can_edit_shares' | 'can_approve_direct'>): boolean {
  return settlement.can_approve_direct !== null && settlement.status === 'draft' && settlement.can_edit && settlement.can_edit_shares;
}

/**
 * Zatwierdzone od razu przez administratora (u499): wysłanie i zatwierdzenie w jednej operacji bazy (ten sam czas i osoba) —
 * nagłówek pokazuje tylko „Zatwierdzone” z notatką, bez „Wysłane do zatwierdzenia”.
 */
export function settlementApprovedDirectly(settlement: Pick<EventSettlement, 'submitted' | 'approved'>): boolean {
  const { submitted, approved } = settlement;
  return !!submitted && !!approved && submitted.at === approved.at && submitted.by_name === approved.by_name;
}
const arr = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const TOTAL_KEYS: (keyof SettlementTotals)[] = [
  'revenue_net',
  'subcontractor_net',
  'direct_cost_net',
  'team_net',
  'external_commission_lines',
  'external_commission_auto',
  'costs_net',
  'profit_before_external',
  'partner_base',
  'profit_net',
  'internal_commissions',
  'internal_commissions_cost',
  'profit_after_commissions',
];

function parseTotals(value: unknown): SettlementTotals {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const totals = {} as SettlementTotals;
  for (const key of TOTAL_KEYS) totals[key] = num(raw[key]);
  return totals;
}

/** Bezpieczny odczyt wyniku RPC get_event_settlement (i każdej funkcji, która go zwraca po zapisie). */
export function parseEventSettlement(data: unknown): EventSettlement | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  if (typeof raw.event_id !== 'string') return null;
  const status = raw.status === 'submitted' || raw.status === 'approved' ? raw.status : 'draft';
  return {
    event_id: raw.event_id,
    status,
    revision: num(raw.revision),
    lines: arr<Record<string, unknown>>(raw.lines).map(line => ({
      key: String(line.key ?? ''),
      line_id: text(line.line_id),
      source_type: String(line.source_type ?? 'manual') as SettlementSourceType,
      source_id: text(line.source_id),
      kind: line.kind === 'revenue' ? 'revenue' : 'cost',
      category: String(line.category ?? 'direct_cost') as SettlementCategory,
      name: text(line.name) ?? 'Pozycja',
      detail: text(line.detail),
      date: text(line.date),
      suggested_net: numOrNull(line.suggested_net),
      net_amount: num(line.net_amount),
      gross_amount: numOrNull(line.gross_amount),
      auto_included: bool(line.auto_included),
      included: bool(line.included),
      needs_confirmation: bool(line.needs_confirmation),
      confirmed: bool(line.confirmed),
      source_changed: bool(line.source_changed),
      previous_source_net: numOrNull(line.previous_source_net),
      auto: bool(line.auto),
      auto_note: text(line.auto_note),
      note: text(line.note),
      updated_at: text(line.updated_at),
      updated_by_name: text(line.updated_by_name),
      editable: arr<string>(line.editable).filter(Boolean) as SettlementEditableField[],
      cash_payout: bool(line.cash_payout),
      cash_default: bool(line.cash_default),
    })),
    totals: parseTotals(raw.totals),
    external: arr<Record<string, unknown>>(raw.external).map(item => ({
      partner_id: String(item.partner_id ?? ''),
      name: text(item.name) ?? 'Sprzedawca',
      source: String(item.source ?? ''),
      eligible: bool(item.eligible),
      skip_reason: text(item.skip_reason),
      rate: numOrNull(item.rate),
      rate_reason: text(item.rate_reason),
      retained: bool(item.retained),
      base: num(item.base),
      amount: num(item.amount),
      company_cost: num(item.company_cost),
      payment_method: String(item.payment_method ?? 'other') as CommissionPaymentMethod,
      commission_id: text(item.commission_id),
      card_rate: numOrNull(item.card_rate),
      rate_override: bool(item.rate_override),
    })),
    internal: arr<Record<string, unknown>>(raw.internal).map(item => ({
      employee_id: String(item.employee_id ?? ''),
      name: text(item.name) ?? 'Pracownik',
      share_percent: num(item.share_percent),
      source: String(item.source ?? ''),
      client_owned: bool(item.client_owned),
      client_label: text(item.client_label),
      client_checked_at: text(item.client_checked_at),
      client_check_basis: text(item.client_check_basis),
      enabled: bool(item.enabled),
      blocked_reason: text(item.blocked_reason),
      is_admin: bool(item.is_admin),
      rate: num(item.rate),
      rate_reason: text(item.rate_reason),
      retained: bool(item.retained),
      base: num(item.base),
      amount: num(item.amount),
      company_cost: num(item.company_cost),
      payment_method: String(item.payment_method ?? 'payroll') as CommissionPaymentMethod,
      employer_social_rate: numOrNull(item.employer_social_rate),
      commission_id: text(item.commission_id),
    })),
    shares_sum: num(raw.shares_sum),
    issues: arr<string>(raw.issues).filter(item => typeof item === 'string'),
    warnings: arr<string>(raw.warnings).filter(item => typeof item === 'string'),
    finished: bool(raw.finished),
    forecast: bool(raw.forecast),
    clawback: bool(raw.clawback),
    refresh_rates: bool(raw.refresh_rates),
    source_key: String(raw.source_key ?? ''),
    stale: bool(raw.stale),
    submitted_stale: bool(raw.submitted_stale),
    submitted: raw.submitted && typeof raw.submitted === 'object'
      ? {
          at: String((raw.submitted as Record<string, unknown>).at ?? ''),
          note: text((raw.submitted as Record<string, unknown>).note),
          by_name: text((raw.submitted as Record<string, unknown>).by_name),
        }
      : null,
    approved: raw.approved && typeof raw.approved === 'object'
      ? {
          at: String((raw.approved as Record<string, unknown>).at ?? ''),
          by_name: text((raw.approved as Record<string, unknown>).by_name),
        }
      : null,
    returned: raw.returned && typeof raw.returned === 'object'
      ? {
          at: String((raw.returned as Record<string, unknown>).at ?? ''),
          note: text((raw.returned as Record<string, unknown>).note),
          by_name: text((raw.returned as Record<string, unknown>).by_name),
        }
      : null,
    can_edit: bool(raw.can_edit),
    can_submit: bool(raw.can_submit),
    can_approve: bool(raw.can_approve),
    can_approve_direct: typeof raw.can_approve_direct === 'boolean' ? raw.can_approve_direct : null,
    can_return: bool(raw.can_return),
    can_reopen: bool(raw.can_reopen),
    can_edit_shares: bool(raw.can_edit_shares),
    versions: arr<Record<string, unknown>>(raw.versions).map(version => ({
      id: String(version.id ?? ''),
      revision: num(version.revision),
      action: String(version.action ?? 'submitted') as SettlementVersion['action'],
      note: text(version.note),
      created_at: String(version.created_at ?? ''),
      actor_name: text(version.actor_name),
      totals: version.totals && typeof version.totals === 'object' ? parseTotals(version.totals) : null,
      internal: arr<Record<string, unknown>>(version.internal).map(item => ({
        name: text(item.name) ?? 'Pracownik',
        amount: num(item.amount),
        rate: num(item.rate),
        share_percent: num(item.share_percent),
      })),
      external: arr<Record<string, unknown>>(version.external).map(item => ({
        name: text(item.name) ?? 'Sprzedawca',
        amount: num(item.amount),
        rate: num(item.rate),
      })),
    })),
    commissions: arr<Record<string, unknown>>(raw.commissions).map(row => ({
      id: String(row.id ?? ''),
      beneficiary_name: text(row.beneficiary_name) ?? 'Odbiorca',
      beneficiary_type: String(row.beneficiary_type ?? ''),
      employee_id: text(row.employee_id),
      sales_partner_id: text(row.sales_partner_id),
      entry_kind: (row.entry_kind === 'correction' || row.entry_kind === 'deduction' ? row.entry_kind : 'accrual') as CommissionEntryKind,
      corrects_commission_id: text(row.corrects_commission_id),
      automatic_source: text(row.automatic_source),
      status: String(row.status ?? 'planned') as CommissionStatus,
      amount: num(row.amount),
      base_amount: numOrNull(row.base_amount),
      rate: numOrNull(row.rate),
      company_cost_amount: numOrNull(row.company_cost_amount),
      payment_method: String(row.payment_method ?? 'other') as CommissionPaymentMethod,
      base_description: text(row.base_description),
      rate_reason: text(row.rate_reason),
      settlement_revision: numOrNull(row.settlement_revision),
      paid_amount: num(row.paid_amount),
      offset_amount: num(row.offset_amount),
      cancel_reason: text(row.cancel_reason),
      manual: bool(row.manual),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Moje prowizje (RPC get_my_commissions) — CRM i aplikacja.
// ---------------------------------------------------------------------------------------------------------------

export type MyCommissionRow = {
  id: string;
  event_id: string;
  event_name: string;
  event_date: string | null;
  event_status: string | null;
  entry_kind: CommissionEntryKind;
  corrects_commission_id: string | null;
  status: CommissionStatus;
  amount: number;
  base_amount: number | null;
  rate: number | null;
  rate_reason: string | null;
  share_percent: number | null;
  client_owned: boolean | null;
  base_description: string | null;
  payment_method: CommissionPaymentMethod;
  automatic: boolean;
  /** Wypłacono przelewem / wypłatą (bez potrąceń). */
  paid_amount: number;
  /** Rozliczono potrąceniem. */
  offset_amount: number;
  /** Przy naliczeniu i dopłacie — do wypłaty; przy potrąceniu — jeszcze do potrącenia. */
  remaining_amount: number;
  settlement_status: SettlementStatus;
  settlement_revision: number | null;
  created_at: string | null;
  updated_at: string | null;
  payments: { amount: number; payment_date: string | null; reference: string | null; is_offset: boolean }[];
};

export type MyCommissions = {
  employee_id: string;
  enabled: boolean;
  standard_rate: number;
  own_client_rate: number;
  payment_method: CommissionPaymentMethod;
  totals: { forecast: number; to_pay: number; paid: number; to_offset: number };
  commissions: MyCommissionRow[];
};

export function parseMyCommissions(data: unknown): MyCommissions | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  const totals = (raw.totals && typeof raw.totals === 'object' ? raw.totals : {}) as Record<string, unknown>;
  return {
    employee_id: String(raw.employee_id ?? ''),
    enabled: bool(raw.enabled),
    standard_rate: num(raw.standard_rate, 5),
    own_client_rate: num(raw.own_client_rate, 10),
    payment_method: String(raw.payment_method ?? 'payroll') as CommissionPaymentMethod,
    totals: {
      forecast: num(totals.forecast),
      to_pay: num(totals.to_pay),
      paid: num(totals.paid),
      to_offset: num(totals.to_offset),
    },
    commissions: arr<Record<string, unknown>>(raw.commissions).map(row => ({
      id: String(row.id ?? ''),
      event_id: String(row.event_id ?? ''),
      event_name: text(row.event_name) ?? 'Event',
      event_date: text(row.event_date),
      event_status: text(row.event_status),
      entry_kind: (row.entry_kind === 'correction' || row.entry_kind === 'deduction' ? row.entry_kind : 'accrual') as CommissionEntryKind,
      corrects_commission_id: text(row.corrects_commission_id),
      status: String(row.status ?? 'planned') as CommissionStatus,
      amount: num(row.amount),
      base_amount: numOrNull(row.base_amount),
      rate: numOrNull(row.rate),
      rate_reason: text(row.rate_reason),
      share_percent: numOrNull(row.share_percent),
      client_owned: typeof row.client_owned === 'boolean' ? row.client_owned : null,
      base_description: text(row.base_description),
      payment_method: String(row.payment_method ?? 'payroll') as CommissionPaymentMethod,
      automatic: bool(row.automatic),
      paid_amount: num(row.paid_amount),
      offset_amount: num(row.offset_amount),
      remaining_amount: num(row.remaining_amount),
      settlement_status: (row.settlement_status === 'submitted' || row.settlement_status === 'approved'
        ? row.settlement_status
        : 'draft') as SettlementStatus,
      settlement_revision: numOrNull(row.settlement_revision),
      created_at: text(row.created_at),
      updated_at: text(row.updated_at),
      payments: arr<Record<string, unknown>>(row.payments).map(payment => ({
        amount: num(payment.amount),
        payment_date: text(payment.payment_date),
        reference: text(payment.reference),
        is_offset: bool(payment.is_offset),
      })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Etykiety i formatowanie
// ---------------------------------------------------------------------------------------------------------------

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  draft: 'Wersja robocza',
  submitted: 'Czeka na zatwierdzenie',
  approved: 'Zatwierdzone',
};

export const SETTLEMENT_CATEGORY_LABELS: Record<SettlementCategory, string> = {
  revenue: 'Przychód',
  subcontractor: 'Wykonawca zewnętrzny',
  direct_cost: 'Koszt bezpośredni',
  team: 'Ekipa',
  external_commission: 'Prowizja / narzut sprzedawcy',
};

/** Krótki opis wpływu kategorii na prowizje (podpowiedź przy wyborze). */
export const SETTLEMENT_CATEGORY_HINTS: Record<SettlementCategory, string> = {
  revenue: 'Liczy się do przychodu netto.',
  subcontractor: 'Zespoły, atrakcje, podwykonawcy, na których nie mamy marży — pomniejsza podstawę prowizji sprzedawców zewnętrznych i zysk.',
  direct_cost: 'Wynajem, zakupy, transport, materiały — pomniejsza zysk (prowizja pracownika).',
  team: 'Koszt firmy za ekipę tego eventu (czas pracy × stawka z ZUS / podatkami, akord, umowy) — pomniejsza zysk.',
  external_commission: 'Prowizja lub narzut sprzedawcy zewnętrznego — pomniejsza zysk.',
};

export const SETTLEMENT_SOURCE_LABELS: Record<SettlementSourceType, string> = {
  manual: 'Dopisane ręcznie',
  invoice: 'Faktura sprzedaży',
  offer: 'Oferta (prognoza)',
  cash: 'Gotówka',
  forecast: 'Prognoza',
  event_cost: 'Koszt eventu',
  subcontractor_task: 'Zlecenie podwykonawcy',
  team: 'Czas pracy i umowy',
  markup: 'Narzut sprzedawcy',
  commission: 'Prowizja wpisana ręcznie',
  vehicle: 'Logistyka — paliwo',
  vehicle_toll: 'Logistyka — opłaty drogowe',
  vehicle_rental: 'Logistyka — wynajem',
  cash_cost: 'Wypłata gotówką — CIT i dywidenda',
};

export const SETTLEMENT_VERSION_ACTION_LABELS: Record<SettlementVersion['action'], string> = {
  submitted: 'Wysłane do zatwierdzenia',
  returned: 'Zwrócone do poprawy',
  approved: 'Zatwierdzone',
  reopened: 'Otwarte ponownie',
};

export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  planned: 'Prognoza',
  approved: 'Do wypłaty',
  paid: 'Wypłacona',
  cancelled: 'Anulowana',
};

export const COMMISSION_ENTRY_KIND_LABELS: Record<CommissionEntryKind, string> = {
  accrual: 'Naliczenie',
  correction: 'Dopłata',
  deduction: 'Do potrącenia',
};

export const COMMISSION_PAYMENT_LABELS: Record<CommissionPaymentMethod, string> = {
  cash_dividend: 'Gotówka z zysku spółki',
  invoice: 'Faktura / rachunek',
  payroll: 'Wynagrodzenie pracownicze',
  other: 'Inny sposób',
};

export const COMMISSION_SOURCE_LABELS: Record<string, string> = {
  sales_share: 'Sprzedawca eventu',
  seller_portal: 'Oferta z portalu sprzedawcy',
  event_referral: 'Polecenie',
  billing_contact: 'Kontakt rozliczeniowy (hotel / agencja)',
  partner_arrangement: 'Pośrednik (Ustalenia ze sprzedawcą)',
  manual_partner: 'Wskazany w podsumowaniu',
  seller_markup: 'Narzut sprzedawcy (oferta z narzutem)',
};

export const SALES_SHARE_SOURCE_LABELS: Record<string, string> = {
  offer_author: 'Autor zaakceptowanej oferty',
  seller_portal_owner: 'Opiekun sprzedawcy z portalu',
  inquiry_owner: 'Prowadzący zapytanie',
  event_creator: 'Twórca eventu',
  manual: 'Ustawione przez administratora',
};

/** „12 345,60 zł” (z minusem typograficznym dla wartości ujemnych). */
export function formatPln(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  const abs = Math.abs(rounded);
  const [whole, fraction] = abs.toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${rounded < 0 ? '−' : ''}${grouped},${fraction} zł`;
}

/** „5%”, „12,5%”. */
export function formatPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace('.', ',')}%`;
}

export function settlementLineCanEdit(line: SettlementLine, field: SettlementEditableField): boolean {
  return line.editable.includes(field);
}

/** Pozycje według sekcji tabeli: przychody, wykonawcy zewnętrzni, koszty bezpośrednie, ekipa, prowizje. */
export const SETTLEMENT_SECTIONS: { id: SettlementCategory; label: string }[] = [
  { id: 'revenue', label: 'Przychody netto' },
  { id: 'subcontractor', label: 'Wykonawcy zewnętrzni' },
  { id: 'direct_cost', label: 'Koszty bezpośrednie' },
  { id: 'team', label: 'Ekipa' },
  { id: 'external_commission', label: 'Prowizje i narzuty sprzedawców zewnętrznych' },
];

export function settlementLinesBySection(lines: SettlementLine[]): { id: SettlementCategory; label: string; lines: SettlementLine[] }[] {
  return SETTLEMENT_SECTIONS.map(section => ({
    ...section,
    lines: lines.filter(line => (section.id === 'revenue' ? line.kind === 'revenue' : line.kind === 'cost' && line.category === section.id)),
  }));
}

/**
 * Pozycje, których dotyczy komunikat podsumowania („Do uzupełnienia”, „Uwagi”) — przycisk „Pokaż pozycje” otwiera okno tylko
 * z nimi (u520). Rozpoznanie po początku tekstu z bazy, pozycje — tymi samymi warunkami co `event_settlement_compute`.
 * CRM, telefon (wspólny plik) i Mac (`SettlementFix`).
 */
export type SettlementFixKind = 'confirm_net' | 'missing_rate' | 'missing_fuel' | 'source_changed';

export const SETTLEMENT_FIX_TITLES: Record<SettlementFixKind, string> = {
  confirm_net: 'Potwierdź kwotę netto',
  missing_rate: 'Ekipa bez stawki',
  missing_fuel: 'Pojazdy bez kosztu paliwa',
  source_changed: 'Zmieniona kwota źródłowa',
};

export const SETTLEMENT_FIX_HINTS: Record<SettlementFixKind, string> = {
  confirm_net: 'Sprawdź kwotę i kliknij „Potwierdź netto” albo wpisz właściwą kwotę („Zmień netto”).',
  missing_rate: 'Wpisz koszt ekipy w pozycji („Zmień netto”) albo uzupełnij wynagrodzenie osoby w Personelu.',
  missing_fuel: 'Wpisz koszt paliwa w pozycji („Zmień netto”) albo uzupełnij trasę i spalanie auta w Logistyce.',
  source_changed: 'Kwota z dokumentu zmieniła się po Twojej korekcie — potwierdź nową kwotę albo wpisz właściwą.',
};

const SETTLEMENT_FIX_PREFIXES: [string, SettlementFixKind][] = [
  ['Potwierdź kwotę netto', 'confirm_net'],
  ['Ekipa bez stawki', 'missing_rate'],
  ['Pojazdy bez kosztu paliwa', 'missing_fuel'],
  ['Kwota źródłowa części pozycji', 'source_changed'],
];

export function settlementMessageFix(message: string): SettlementFixKind | null {
  return SETTLEMENT_FIX_PREFIXES.find(([prefix]) => message.startsWith(prefix))?.[1] ?? null;
}

export function settlementFixLines(lines: SettlementLine[], kind: SettlementFixKind): SettlementLine[] {
  const unchanged = (line: SettlementLine) => line.included && line.net_amount === (line.suggested_net ?? 0);
  switch (kind) {
    case 'confirm_net':
      return lines.filter(line => line.needs_confirmation);
    case 'missing_rate':
      return lines.filter(line => line.source_type === 'team' && unchanged(line)
        && /^(Brak stawki|Część czasu bez stawki)/.test(line.auto_note ?? ''));
    case 'missing_fuel':
      return lines.filter(line => line.source_type === 'vehicle' && unchanged(line)
        && (line.auto_note ?? '').startsWith('Brak danych do wyliczenia paliwa'));
    case 'source_changed':
      return lines.filter(line => line.source_changed);
  }
}

/** Komunikaty bez pozycji do pokazania — przejście do części podsumowania (przychody, sprzedawca eventu). */
export type SettlementMessageTarget = 'revenue' | 'shares';

export function settlementMessageTarget(message: string): SettlementMessageTarget | null {
  if (message.startsWith('Brak przychodu netto') || message.startsWith('Przychód pochodzi z prognozy')) return 'revenue';
  if (message.startsWith('Udziały sprzedawców')) return 'shares';
  return null;
}

/**
 * Dlaczego pozycji nie da się zmienić: podsumowanie czeka na zatwierdzenie (`return` — osoba może je zwrócić do poprawy,
 * `waiting` — czeka na administratora) albo jest zatwierdzone (`reopen` — osoba może je otworzyć ponownie).
 */
export type SettlementLock = 'return' | 'reopen' | 'waiting';

/**
 * Blokada pozycji — okno „Pokaż pozycje” (u520), pasek nad listą pozycji i pozycje do potwierdzenia (u521); `null` — pozycje
 * można zmieniać albo osoba ich nie zmienia.
 */
export function settlementFixBlocker(settlement: Pick<EventSettlement, 'status' | 'can_edit' | 'can_return' | 'can_reopen'>): SettlementLock | null {
  if (settlement.can_edit) return null;
  if (settlement.status === 'submitted') return settlement.can_return ? 'return' : 'waiting';
  if (settlement.status === 'approved' && settlement.can_reopen) return 'reopen';
  return null;
}

/** Pasek nad listą pozycji i okno „Pokaż pozycje” (Mac: `SettlementLock.text`). */
export const SETTLEMENT_LOCK_TEXT: Record<SettlementLock, string> = {
  return: 'Podsumowanie czeka na zatwierdzenie — pozycje zmienisz po zwrocie do poprawy.',
  reopen: 'Podsumowanie jest zatwierdzone — pozycje zmienisz po ponownym otwarciu.',
  waiting: 'Podsumowanie czeka na zatwierdzenie — pozycje zmienisz, gdy administrator zwróci je do poprawy.',
};

/** Przy pozycji, która czeka na potwierdzenie, gdy podsumowania nie da się zmienić (Mac: `SettlementLock.lineText`). */
export const SETTLEMENT_LINE_LOCK_TEXT: Record<SettlementLock, string> = {
  return: 'Potwierdzisz po zwrocie podsumowania do poprawy.',
  reopen: 'Zmienisz po ponownym otwarciu podsumowania.',
  waiting: 'Potwierdzisz, gdy administrator zwróci podsumowanie do poprawy.',
};

/** Pozycja czeka na potwierdzenie netto albo jej kwota źródłowa się zmieniła — przy blokadzie dostaje przycisk odblokowania. */
export function settlementLineNeedsAction(line: Pick<SettlementLine, 'needs_confirmation' | 'source_changed'>): boolean {
  return line.needs_confirmation || line.source_changed;
}

/** Podpowiedź uwagi przy zwrocie do poprawy z pozycji (osoba, która wysłała podsumowanie, dostaje ją w powiadomieniu). */
export function settlementLineReturnNote(line: Pick<SettlementLine, 'name' | 'needs_confirmation'>): string {
  return `${line.needs_confirmation ? 'Do potwierdzenia netto' : 'Zmieniona kwota źródłowa'}: ${line.name}`;
}

/**
 * Wiersze wyniku podsumowania — ta sama kolejność i nazwy w CRM i w aplikacji (docs/event-commissions.md).
 * Kilka pól w `keys` = suma pól zwróconych przez bazę (prowizje zewnętrzne: pozycje + naliczone).
 */
export const SETTLEMENT_TOTAL_ROWS: { label: string; keys: (keyof SettlementTotals)[]; strong?: boolean }[] = [
  { label: 'Przychód netto', keys: ['revenue_net'] },
  { label: 'Wykonawcy zewnętrzni', keys: ['subcontractor_net'] },
  { label: 'Koszty bezpośrednie', keys: ['direct_cost_net'] },
  { label: 'Ekipa', keys: ['team_net'] },
  { label: 'Narzuty i ręczne wpisy prowizji', keys: ['external_commission_lines'] },
  { label: 'Zysk przed prowizjami sprzedawców', keys: ['profit_before_external'] },
  { label: 'Prowizje sprzedawców zewnętrznych (koszt firmy)', keys: ['external_commission_auto'] },
  { label: 'Zysk netto', keys: ['profit_net'], strong: true },
  { label: 'Prowizje pracowników (koszt firmy)', keys: ['internal_commissions_cost'] },
  { label: 'Zysk po prowizjach', keys: ['profit_after_commissions'], strong: true },
];

export function settlementTotalValue(totals: SettlementTotals, keys: (keyof SettlementTotals)[]): number {
  return Math.round(keys.reduce((sum, key) => sum + (totals[key] ?? 0), 0) * 100) / 100;
}

/** Opis prowizji sprzedawcy zewnętrznego: „10% od 3 026,37 zł zysku netto”. */
export function externalCommissionLabel(item: SettlementExternalCommission): string {
  return `${formatPercent(item.rate ?? 0)} od ${formatPln(item.base)} zysku netto`;
}

/** Opis prowizji pracownika: „10% od 9 648,15 zł (klient własny: Firma X)”. */
export function internalCommissionLabel(item: SettlementInternalCommission): string {
  const share = item.share_percent !== 100 ? ` · udział ${formatPercent(item.share_percent)}` : '';
  return `${formatPercent(item.rate)} od ${formatPln(item.base)}${share}`;
}

// MARK: „Gotówka z zysku” przy pozycji kosztu

export const SETTLEMENT_CASH_LABEL = 'Gotówka z zysku';
export const SETTLEMENT_CASH_HINT =
  'Wypłata gotówką bez faktury ani rachunku — firma płaci ją z zysku po CIT i podatku od dywidendy. Podsumowanie doliczy pozycję „Koszt wypłaty gotówką”.';

// MARK: „Nowa pozycja” — pracownik (koszt firmy z wynagrodzenia) i pojazd (koszt paliwa za km)

export type SettlementPayBasis = 'hourly' | 'monthly' | 'fixed';
export type SettlementContractKind = 'employment' | 'mandate' | 'other';
export type SettlementRateBasis = 'net' | 'gross';
export type SettlementFundingSource = 'company' | 'dividend';

export type SettlementPresetEmployee = {
  employee_id: string;
  name: string;
  /** Osoba jest już w ekipie eventu (pozycja „Ekipa” z czasu pracy, planu etapów albo umowy). */
  in_crew: boolean;
  /** Zasada z Personelu: umowa albo profil wynagrodzenia; null — brak (albo kwoty widzi tylko dostęp do wynagrodzeń). */
  source: 'contract' | 'profile' | null;
  pay_basis: SettlementPayBasis | null;
  /** Koszt firmy za godzinę w miesiącu eventu (pensja — według wymiaru czasu pracy w miesiącu). */
  hourly_cost: number | null;
  monthly_cost: number | null;
  /** Umowa z ryczałtem — koszt firmy za event. */
  fixed_cost: number | null;
  summary: string;
};

export type SettlementPresetVehicle = {
  vehicle_id: string;
  name: string;
  /** Pojazd jest w logistyce eventu — koszt paliwa, opłat i wynajmu liczy się już w pozycjach „Logistyka”. */
  in_logistics: boolean;
  logistics_net: number | null;
  /** Paliwo netto za km (spalanie z karty auta × cena z tankowań, po odliczeniu VAT 100% albo 50%). */
  cost_per_km_net: number | null;
  summary: string;
};

export type SettlementCostPresets = {
  /** „listopad 2026” — miesiąc eventu. */
  month: string;
  /** Wymiar czasu pracy w miesiącu eventu (godziny). */
  norm_hours: number;
  employees: SettlementPresetEmployee[];
  vehicles: SettlementPresetVehicle[];
};

/** Zasada wynagrodzenia wpisana w formularzu (event_settlement_pay_cost). */
export type SettlementPayInput = {
  pay_basis: SettlementPayBasis;
  amount: number;
  rate_basis: SettlementRateBasis;
  contract_kind: SettlementContractKind;
  funding_source: SettlementFundingSource;
};

export type SettlementPayCost = {
  pay_basis: SettlementPayBasis;
  hourly_cost: number | null;
  monthly_cost: number | null;
  fixed_cost: number | null;
  norm_hours: number;
  month: string;
  summary: string;
};

export const SETTLEMENT_PAY_BASIS_LABELS: Record<SettlementPayBasis, string> = {
  hourly: 'Stawka godzinowa',
  monthly: 'Pensja miesięczna',
  fixed: 'Ryczałt za event',
};

/** Forma wypłaty w „Nowa pozycja” → Pracownik → inna zasada (od niej zależy, ile kosztuje firmę wpisana kwota). */
export type SettlementPayForm = 'cash' | 'employment' | 'mandate' | 'invoice';

export const SETTLEMENT_PAY_FORMS: { id: SettlementPayForm; label: string; hint: string }[] = [
  {
    id: 'cash',
    label: 'Gotówka z zysku',
    hint: 'Wypłata gotówką bez umowy i dokumentu — firma płaci ją z zysku po CIT i podatku od dywidendy, więc koszt firmy jest wyższy niż wypłata.',
  },
  { id: 'employment', label: 'Umowa o pracę', hint: 'Koszt firmy z ZUS pracodawcy i podatkami.' },
  { id: 'mandate', label: 'Umowa zlecenie', hint: 'Koszt firmy z ZUS pracodawcy i podatkami.' },
  { id: 'invoice', label: 'Faktura / rachunek', hint: 'B2B albo umowa o dzieło — kosztem jest kwota netto z faktury (rachunku).' },
];

/** Pole kwoty: „Kwota za event — wypłata na rękę (zł)”. */
export function settlementPayAmountLabel(form: SettlementPayForm, basis: SettlementPayBasis): string {
  const base = basis === 'hourly' ? 'Stawka' : basis === 'monthly' ? 'Pensja miesięczna' : 'Kwota za event';
  const unit = basis === 'hourly' ? 'zł/h' : basis === 'monthly' ? 'zł / mies.' : 'zł';
  if (form === 'cash') return `${base} — wypłata gotówką na rękę (${unit})`;
  if (form === 'invoice') return `${base} — netto z faktury / rachunku (${unit})`;
  return `${base} (${unit})`;
}

/** Zasada do event_settlement_pay_cost: gotówka — z zysku (na rękę), umowy — netto albo brutto, faktura — netto. */
export function settlementPayInput(
  form: SettlementPayForm,
  basis: SettlementPayBasis,
  amount: number,
  rateBasis: SettlementRateBasis,
): SettlementPayInput {
  const contract = form === 'employment' || form === 'mandate';
  return {
    pay_basis: basis,
    amount,
    rate_basis: contract ? rateBasis : 'net',
    contract_kind: contract ? form : 'other',
    funding_source: form === 'cash' ? 'dividend' : 'company',
  };
}

const payBasis = (value: unknown): SettlementPayBasis | null =>
  value === 'hourly' || value === 'monthly' || value === 'fixed' ? value : null;

/** Odczyt event_settlement_cost_presets. */
export function parseSettlementCostPresets(data: unknown): SettlementCostPresets | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  return {
    month: text(raw.month) ?? '',
    norm_hours: num(raw.norm_hours, 160),
    employees: arr<Record<string, unknown>>(raw.employees)
      .filter(item => item && typeof item.employee_id === 'string')
      .map(item => ({
        employee_id: String(item.employee_id),
        name: text(item.name) ?? 'Pracownik',
        in_crew: bool(item.in_crew),
        source: item.source === 'contract' || item.source === 'profile' ? item.source : null,
        pay_basis: payBasis(item.pay_basis),
        hourly_cost: numOrNull(item.hourly_cost),
        monthly_cost: numOrNull(item.monthly_cost),
        fixed_cost: numOrNull(item.fixed_cost),
        summary: text(item.summary) ?? '',
      })),
    vehicles: arr<Record<string, unknown>>(raw.vehicles)
      .filter(item => item && typeof item.vehicle_id === 'string')
      .map(item => ({
        vehicle_id: String(item.vehicle_id),
        name: text(item.name) ?? 'Pojazd',
        in_logistics: bool(item.in_logistics),
        logistics_net: numOrNull(item.logistics_net),
        cost_per_km_net: numOrNull(item.cost_per_km_net),
        summary: text(item.summary) ?? '',
      })),
  };
}

/** Odczyt event_settlement_pay_cost. */
export function parseSettlementPayCost(data: unknown): SettlementPayCost | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  const basis = payBasis(raw.pay_basis);
  if (!basis) return null;
  return {
    pay_basis: basis,
    hourly_cost: numOrNull(raw.hourly_cost),
    monthly_cost: numOrNull(raw.monthly_cost),
    fixed_cost: numOrNull(raw.fixed_cost),
    norm_hours: num(raw.norm_hours, 160),
    month: text(raw.month) ?? '',
    summary: text(raw.summary) ?? '',
  };
}

/** Wpisane godziny („7,5”): więcej niż 0, do 744 (miesiąc), do 0,01 h; `null` — wpis niepoprawny. */
export function parseSettlementHours(value: string): number | null {
  const clean = value.replace(/[\s\u00a0h]/g, '').replace(',', '.');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(clean)) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 744 ? parsed : null;
}

/** Wpisane kilometry („120”, „85,5”): więcej niż 0, do 100 000, do 0,1 km; `null` — wpis niepoprawny. */
export function parseSettlementKm(value: string): number | null {
  const clean = value.replace(/[\s\u00a0]|km/g, '').replace(',', '.');
  if (!/^\d{1,6}(?:\.\d)?$/.test(clean)) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 100000 ? parsed : null;
}

/** „7,5” (bez zbędnych zer). */
export function formatSettlementQuantity(value: number): string {
  return String(Math.round(value * 100) / 100).replace('.', ',');
}

/** Koszt firmy za pracę w evencie: ryczałt albo koszt za godzinę × godziny, do grosza; `null` — brak danych. */
export function settlementCrewCost(cost: { hourly_cost: number | null; fixed_cost: number | null }, hours: number | null): number | null {
  if (cost.fixed_cost != null) return Math.round(cost.fixed_cost * 100) / 100;
  if (cost.hourly_cost == null || hours == null) return null;
  return Math.round(cost.hourly_cost * hours * 100) / 100;
}

/** Nazwa pozycji: „Ekipa: Jan Kowalski — 8 h” albo „Ekipa: Jan Kowalski — ryczałt”. */
export function settlementCrewLineName(person: string, hours: number | null, fixed: boolean): string {
  return `Ekipa: ${person} — ${fixed || hours == null ? 'ryczałt' : `${formatSettlementQuantity(hours)} h`}`;
}

/** Notatka pozycji z wyliczeniem: zasada wynagrodzenia i „8 h × 47,63 zł/h = 381,04 zł”. */
export function settlementCrewLineNote(
  summary: string,
  cost: { hourly_cost: number | null; fixed_cost: number | null },
  hours: number | null,
): string {
  const total = settlementCrewCost(cost, hours);
  const math =
    cost.fixed_cost != null
      ? `ryczałt za event = ${formatPln(total)}`
      : hours != null && cost.hourly_cost != null
        ? `${formatSettlementQuantity(hours)} h × ${formatPln(cost.hourly_cost)}/h = ${formatPln(total)}`
        : '';
  const note = [summary, math].filter(Boolean).join(' · ');
  // Gotówka z zysku (u543): ile osoba dostaje na rękę za ten event — koszt firmy powyżej zawiera już CIT i podatek od dywidendy.
  const payout = settlementCrewCashPayout(note);
  return payout ? `${note} · na rękę gotówką: ${payout.math}` : note;
}

export type SettlementCrewCashPayout = {
  /** Wypłata na rękę za event [zł]. */
  total: number;
  /** „20 h × 37,50 zł/h = 750,00 zł” / „ryczałt = 500,00 zł”. */
  math: string;
};

const notePln = (value: string): number | null => {
  const parsed = Number(value.replace(/[\s\u00a0]/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Wypłata gotówką na rękę z notatki pozycji „Ekipa” wyliczonej z wynagrodzenia „gotówka z zysku” (u543): zapisane
 * „na rękę gotówką: … = 750,00 zł” albo (starsze pozycje) z zasady „Pensja 6 000,00 zł / mies. gotówką z zysku … ÷ 160 h …
 * · 20 h × 57,16 zł/h …” — pensja ÷ wymiar godzin × godziny, stawka × godziny albo ryczałt. `null` — to nie gotówka z zysku.
 */
export function settlementCrewCashPayout(note: string | null | undefined): SettlementCrewCashPayout | null {
  if (!note) return null;
  const saved = /na rękę gotówką: ([^\n]*?=\s*([\d\s\u00a0]+,\d{2}) zł)/.exec(note);
  if (saved) {
    const total = notePln(saved[2]);
    return total == null ? null : { total, math: saved[1].trim() };
  }
  if (!/gotówką z zysku|wypłata z zysku/.test(note)) return null;
  const rule = /(Pensja|Stawka|Ryczałt) ([\d\s\u00a0]+,\d{2}) zł/.exec(note);
  const amount = rule ? notePln(rule[2]) : null;
  if (!rule || amount == null) return null;
  if (rule[1] === 'Ryczałt') return { total: round2(amount), math: `ryczałt = ${formatPln(amount)}` };
  const hoursMatch = /([\d]+(?:,\d+)?) h × /.exec(note);
  const hours = hoursMatch ? notePln(hoursMatch[1]) : null;
  if (hours == null) return null;
  let perHour = amount;
  if (rule[1] === 'Pensja') {
    const normMatch = /÷ ([\d\s\u00a0]+(?:,\d+)?) h/.exec(note);
    const norm = normMatch ? notePln(normMatch[1]) : null;
    if (!norm) return null;
    perHour = round2(amount / norm);
  }
  const total = round2(perHour * hours);
  return { total, math: `${formatSettlementQuantity(hours)} h × ${formatPln(perHour)}/h = ${formatPln(total)}` };
}

/**
 * Gotówka na rękę z pozycji (u543): „Ekipa” wyliczona z wynagrodzenia „gotówka z zysku” — wypłata z notatki; inna pozycja
 * kosztu z przełącznikiem „Gotówka z zysku” — jej kwota netto (to wypłata, podatek dolicza osobna pozycja). `null` — nie gotówka.
 */
export function settlementCashInHand(line: Pick<SettlementLine, 'kind' | 'note' | 'cash_payout' | 'net_amount'>): number | null {
  if (line.kind !== 'cost') return null;
  const crew = settlementCrewCashPayout(line.note);
  if (crew) return crew.total;
  return line.cash_payout ? line.net_amount : null;
}

/**
 * Pozycja „Ekipa” z kosztem firmy już z CIT i dywidendą (gotówka z zysku), a do tego włączony przełącznik „Gotówka z zysku” —
 * podatek liczy się drugi raz (osobna pozycja „Koszt wypłaty gotówką” od całej kwoty).
 */
export const settlementCashTwice = (line: Pick<SettlementLine, 'kind' | 'note' | 'cash_payout'>): boolean =>
  line.kind === 'cost' && line.cash_payout && settlementCrewCashPayout(line.note) != null;

/** Suma gotówki do wypłaty na rękę z pozycji wliczonych do podsumowania i liczba takich pozycji. */
export function settlementCashInHandTotal(lines: SettlementLine[]): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const line of lines) {
    if (!line.included) continue;
    const value = settlementCashInHand(line);
    if (value == null || value <= 0) continue;
    total += value;
    count += 1;
  }
  return { total: Math.round(total * 100) / 100, count };
}

/** Paliwo za przejazd: koszt netto za km × km, do grosza; `null` — brak danych. */
export function settlementVehicleCost(costPerKm: number | null, km: number | null): number | null {
  if (costPerKm == null || km == null) return null;
  return Math.round(costPerKm * km * 100) / 100;
}

/** Nazwa pozycji: „Transport: Bus (WX 1) — 120 km”. */
export function settlementVehicleLineName(vehicle: string, km: number): string {
  return `Transport: ${vehicle} — ${formatSettlementQuantity(km)} km`;
}

/** Notatka pozycji z wyliczeniem: „9 l/100 km × 6,50 zł · VAT odliczony w 100% · 120 km × 0,4756 zł/km = 57,07 zł”. */
export function settlementVehicleLineNote(vehicle: SettlementPresetVehicle, km: number): string {
  const total = settlementVehicleCost(vehicle.cost_per_km_net, km);
  const perKm = vehicle.cost_per_km_net == null ? '' : `${String(vehicle.cost_per_km_net).replace('.', ',')} zł/km`;
  return [vehicle.summary, perKm ? `${formatSettlementQuantity(km)} km × ${perKm} = ${formatPln(total)} netto` : ''].filter(Boolean).join(' · ');
}

// MARK: Czas pracy wokół eventu („Nowa pozycja” → Pracownik)

/** Wpis czasu pracy osoby z dnia przed eventem, dni eventu albo dnia po nim (event_settlement_time_entries). */
export type SettlementTimeEntry = {
  id: string;
  start_time: string;
  end_time: string;
  /** Dzień rozpoczęcia wpisu (czas polski), „2026-11-10”. */
  day: string;
  minutes: number;
  /** Tytuł i opis — tylko dla osoby z dostępem do ewidencji czasu (sprzedawca widzi same godziny). */
  title: string | null;
  description: string | null;
  /** Wpis powiązany z tym eventem — liczy się cały. */
  linked: boolean;
  other_event: boolean;
  other_event_name: string | null;
  /** Minuty na ten event: cały powiązany wpis albo część wpisu bez eventu w godzinach eventu (jak pozycja „Ekipa”). */
  event_minutes: number;
  window_minutes: number;
  /** Rozliczony okres czasu pracy albo wpis z umowy na konkretną realizację — bez zmiany powiązania. */
  locked: boolean;
  locked_reason: string | null;
};

export type SettlementTimeEntries = {
  first_day: string;
  last_day: string;
  event_first: string;
  event_last: string;
  in_crew: boolean;
  details: boolean;
  /** Powiązanie wpisów — w szkicu podsumowania. */
  can_link: boolean;
  total_minutes: number;
  event_minutes: number;
  entries: SettlementTimeEntry[];
  /** Zapis zasady jako wynagrodzenia w karcie pracownika (administrator, Personel — zarządzanie). */
  can_save_profile: boolean;
  /** Obecne wynagrodzenie z karty pracownika (tylko z uprawnieniem do zapisu); `updated_at` — kontrola zmian przy zapisie. */
  profile: { pay_basis: SettlementPayBasis | null; updated_at: string | null } | null;
};

/** Odczyt event_settlement_time_entries. */
export function parseSettlementTimeEntries(data: unknown): SettlementTimeEntries | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  if (typeof raw.first_day !== 'string' || typeof raw.last_day !== 'string') return null;
  const profile = raw.profile && typeof raw.profile === 'object' ? (raw.profile as Record<string, unknown>) : null;
  return {
    first_day: raw.first_day,
    last_day: raw.last_day,
    event_first: text(raw.event_first) ?? raw.first_day,
    event_last: text(raw.event_last) ?? raw.last_day,
    in_crew: bool(raw.in_crew),
    details: bool(raw.details),
    can_link: bool(raw.can_link),
    total_minutes: num(raw.total_minutes),
    event_minutes: num(raw.event_minutes),
    entries: arr<Record<string, unknown>>(raw.entries)
      .filter(item => item && typeof item.id === 'string' && typeof item.start_time === 'string' && typeof item.end_time === 'string')
      .map(item => ({
        id: String(item.id),
        start_time: String(item.start_time),
        end_time: String(item.end_time),
        day: text(item.day) ?? String(item.start_time).slice(0, 10),
        minutes: num(item.minutes),
        title: text(item.title),
        description: text(item.description),
        linked: bool(item.linked),
        other_event: bool(item.other_event),
        other_event_name: text(item.other_event_name),
        event_minutes: num(item.event_minutes),
        window_minutes: num(item.window_minutes),
        locked: bool(item.locked),
        locked_reason: text(item.locked_reason),
      })),
    can_save_profile: bool(raw.can_save_profile),
    profile: profile ? { pay_basis: payBasis(profile.pay_basis), updated_at: text(profile.updated_at) } : null,
  };
}

const WEEKDAYS = ['niedz.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];

/** „pon. 9.11 · dzień przed eventem” (dzień z bazy, „2026-11-09”). */
export function settlementTimeDayLabel(day: string, range: { event_first: string; event_last: string }): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  const date = `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}.${String(m).padStart(2, '0')}`;
  const role = day < range.event_first ? 'dzień przed eventem' : day > range.event_last ? 'dzień po evencie' : 'dzień eventu';
  return `${date} · ${role}`;
}

const warsawTime = (iso: string): string => {
  const time = Date.parse(iso);
  return Number.isNaN(time)
    ? ''
    : new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
};

/** „08:00–16:00”. */
export function settlementTimeRange(entry: Pick<SettlementTimeEntry, 'start_time' | 'end_time'>): string {
  return `${warsawTime(entry.start_time)}–${warsawTime(entry.end_time)}`;
}

/** „7,5 h” z minut (do 0,01 h). */
export function settlementMinutesLabel(minutes: number): string {
  return `${formatSettlementQuantity(Math.round((minutes / 60) * 100) / 100)} h`;
}

/** Godziny do pola „Godziny pracy w evencie” z minut („7,5”); pusto przy 0. */
export function settlementHoursInput(minutes: number): string {
  return minutes > 0 ? formatSettlementQuantity(Math.round((minutes / 60) * 100) / 100) : '';
}

/** Zasada z formularza zapisana jako wynagrodzenie w karcie pracownika (event_settlement_save_pay_profile). */
export function settlementPayProfileInput(
  form: SettlementPayForm,
  basis: SettlementPayBasis,
  amount: number,
  rateBasis: SettlementRateBasis,
): SettlementPayInput & { payment_method: 'cash' | 'bank' } {
  return { ...settlementPayInput(form, basis, amount, rateBasis), payment_method: form === 'cash' ? 'cash' : 'bank' };
}
