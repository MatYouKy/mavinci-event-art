/**
 * Rozliczenia prowizji (zestawienia, migracja 20261215100000): okresy listy prowizji, sposób rozliczenia i wyliczenie kwoty
 * dla osoby — to samo w CRM (`CommissionSettlementsPanel`), na Macu (`CommissionStatement` w Swift) i w bazie
 * (`save_commission_statement`, które zapisuje wynik). Opis: docs/commission-statements.md.
 *
 *  • Z wynagrodzeniem (umowa o pracę): nasze netto = brutto pracownika. Szacunek jak premia do pensji — ulga podatkowa i koszty
 *    uzyskania są już wykorzystane w pensji: składki społeczne pracownika, zdrowotna od brutto po składkach, PIT od tej samej
 *    podstawy w pełnych złotych; koszt firmy = brutto + składki pracodawcy.
 *  • Gotówka z zysku: z naszego netto CIT, z reszty (dywidenda) podatek od dywidendy — reszta na rękę.
 *  • Faktura / rachunek, inny sposób: kwota bez potrąceń.
 * Kwoty liczone w groszach na liczbach całkowitych (zaokrąglenie połówek w górę — jak `round` w bazie dla kwot dodatnich).
 */

export type CommissionStatementMethod = 'payroll' | 'cash_dividend' | 'invoice' | 'other';

export const COMMISSION_STATEMENT_METHODS: readonly { id: CommissionStatementMethod; label: string; hint: string; employeeOnly?: boolean }[] = [
  { id: 'payroll', label: 'Z wynagrodzeniem', hint: 'Nasze netto = brutto pracownika (umowa o pracę)', employeeOnly: true },
  { id: 'cash_dividend', label: 'Gotówka z zysku', hint: 'Na rękę po CIT i podatku od dywidendy' },
  { id: 'invoice', label: 'Faktura / rachunek', hint: 'Kwota bez potrąceń' },
  { id: 'other', label: 'Inny sposób', hint: 'Kwota bez potrąceń' },
];

export const COMMISSION_STATEMENT_METHOD_LABELS: Record<CommissionStatementMethod, string> = {
  payroll: 'Z wynagrodzeniem (nasze netto = brutto)',
  cash_dividend: 'Gotówka z zysku (po CIT i dywidendzie)',
  invoice: 'Faktura / rachunek',
  other: 'Inny sposób',
};

export type CommissionStatementRates = {
  employee_social_rate: number;
  health_rate: number;
  pit_rate: number;
  employer_social_rate: number;
  cit_rate: number;
  dividend_rate: number;
};

/** Wartości z Ustawień → Wynagrodzenia, gdy baza ich nie zwróci (te same co domyślne w `commission_statement_rates`). */
export const DEFAULT_COMMISSION_STATEMENT_RATES: CommissionStatementRates = {
  employee_social_rate: 13.71,
  health_rate: 9,
  pit_rate: 12,
  employer_social_rate: 20.48,
  cit_rate: 19,
  dividend_rate: 19,
};

export type CommissionStatementItem = {
  commission_id: string;
  kind: 'paid' | 'offset';
  amount: number;
  payout_id: string | null;
  event_id: string | null;
  event_name: string | null;
  event_date: string | null;
};

export type CommissionStatement = {
  id: string;
  account_type: string;
  account_id: string;
  my_company_id: string | null;
  company_name: string | null;
  method: CommissionStatementMethod;
  period_from: string | null;
  period_to: string | null;
  payment_date: string;
  reference: string | null;
  note: string | null;
  commissions_amount: number;
  offset_amount: number;
  amount: number;
  gross_amount: number | null;
  employee_social_amount: number | null;
  health_amount: number | null;
  pit_amount: number | null;
  employer_social_amount: number | null;
  employer_cost_amount: number | null;
  cit_rate: number | null;
  cit_amount: number | null;
  dividend_rate: number | null;
  dividend_tax_amount: number | null;
  payout_amount: number;
  rates: Partial<CommissionStatementRates>;
  created_at: string | null;
  created_by_name: string | null;
  items: CommissionStatementItem[];
};

/** Rozliczenia konta i stawki do podglądu (`get_commission_statements`); `null` — baza bez rozliczeń (przed migracją). */
export type CommissionStatementsData = {
  statements: CommissionStatement[];
  rates: CommissionStatementRates;
  canManage: boolean;
};

// MARK: Wyliczenie

/** Kwota w groszach (liczba całkowita). */
export const toCents = (value: number) => (Number.isFinite(value) ? Math.round(value * 100) : 0);
/** Stawka w punktach bazowych (12,5% → 1250). */
const basisPoints = (rate: number) => (Number.isFinite(rate) ? Math.round(rate * 100) : 0);
/** `cents × rate%` zaokrąglone do grosza (połówki w górę, kwoty nieujemne). */
const percentOfCents = (cents: number, rate: number) => Math.floor((cents * basisPoints(rate) + 5000) / 10000);
/** `cents × rate%` zaokrąglone do pełnych złotych (PIT), wynik w groszach. */
const percentOfCentsToZloty = (cents: number, rate: number) => Math.floor((cents * basisPoints(rate) + 500000) / 1000000) * 100;

export type CommissionStatementBreakdown = {
  method: CommissionStatementMethod;
  /** Kwota rozliczenia — „nasze netto” (po potrąceniach). */
  amountCents: number;
  grossCents: number | null;
  employeeSocialCents: number | null;
  healthCents: number | null;
  pitCents: number | null;
  employerSocialCents: number | null;
  employerCostCents: number | null;
  citRate: number | null;
  citCents: number | null;
  dividendRate: number | null;
  dividendTaxCents: number | null;
  /** Dla osoby: na konto (szacunek, z wynagrodzeniem), na rękę (gotówka) albo kwota (faktura, inny sposób). */
  payoutCents: number;
};

export function commissionStatementBreakdown(
  amountCents: number,
  method: CommissionStatementMethod,
  rates: CommissionStatementRates,
  cash: { citRate?: number | null; dividendRate?: number | null } = {},
): CommissionStatementBreakdown {
  const amount = Math.max(0, Math.round(amountCents));
  const empty = {
    method, amountCents: amount, grossCents: null, employeeSocialCents: null, healthCents: null, pitCents: null,
    employerSocialCents: null, employerCostCents: null, citRate: null, citCents: null, dividendRate: null, dividendTaxCents: null,
    payoutCents: amount,
  };
  if (method === 'payroll') {
    const social = percentOfCents(amount, rates.employee_social_rate);
    const health = percentOfCents(amount - social, rates.health_rate);
    const pit = Math.max(0, percentOfCentsToZloty(amount - social, rates.pit_rate));
    const employer = percentOfCents(amount, rates.employer_social_rate);
    return {
      ...empty, grossCents: amount, employeeSocialCents: social, healthCents: health, pitCents: pit,
      employerSocialCents: employer, employerCostCents: amount + employer, payoutCents: amount - social - health - pit,
    };
  }
  if (method === 'cash_dividend') {
    const citRate = Math.round((cash.citRate ?? rates.cit_rate) * 100) / 100;
    const dividendRate = Math.round((cash.dividendRate ?? rates.dividend_rate) * 100) / 100;
    const cit = percentOfCents(amount, citRate);
    const dividendTax = percentOfCents(amount - cit, dividendRate);
    return { ...empty, citRate, citCents: cit, dividendRate, dividendTaxCents: dividendTax, payoutCents: amount - cit - dividendTax };
  }
  return empty;
}

/** Stawka CIT / dywidendy z pola formularza: 0–99,99, maks. dwa miejsca po przecinku; `null` — nieprawidłowa. */
export function parseStatementRate(text: string): number | null {
  const clean = text.replace(/\s/g, '').replace(',', '.').replace(/%$/, '');
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 && value < 100 ? value : null;
}

// MARK: Okres listy

/** Okres listy prowizji: wszystkie, jeden miesiąc (RRRR-MM) albo wszystkie do dnia (RRRR-MM-DD). */
export type CommissionPeriod = { kind: 'all' } | { kind: 'month'; month: string } | { kind: 'until'; date: string };

const pad = (value: number) => String(value).padStart(2, '0');
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

/** Data w Polsce (RRRR-MM-DD) z daty albo znacznika czasu z bazy; `null` — brak lub nieczytelna. */
export function warsawDay(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(parsed);
}

/** Dzisiejsza data w Polsce (RRRR-MM-DD). */
export const warsawToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());

/** „listopad 2026” z „2026-11”. */
export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number);
  return MONTHS[index - 1] ? `${MONTHS[index - 1]} ${year}` : month;
}

/** „1 prowizja”, „3 prowizje”, „5 prowizji”, „22 prowizje”. */
export function commissionsWord(count: number): string {
  if (count === 1) return 'prowizja';
  const last = count % 10;
  const tens = count % 100;
  return last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? 'prowizje' : 'prowizji';
}

/** „15.12.2026” z „2026-12-15”. */
export const dayLabel = (day: string) => day.split('-').reverse().join('.');

/** Zakres okresu (RRRR-MM-DD, włącznie); `null` — bez ograniczenia z tej strony. */
export function commissionPeriodRange(period: CommissionPeriod): { from: string | null; to: string | null } {
  if (period.kind === 'month') {
    const [year, index] = period.month.split('-').map(Number);
    const last = new Date(Date.UTC(year, index, 0)).getUTCDate();
    return { from: `${period.month}-01`, to: `${period.month}-${pad(last)}` };
  }
  if (period.kind === 'until') return { from: null, to: period.date };
  return { from: null, to: null };
}

/** Czy dzień (RRRR-MM-DD) mieści się w okresie; bez daty — tylko w „Wszystkie”. */
export function inCommissionPeriod(day: string | null, period: CommissionPeriod): boolean {
  if (period.kind === 'all') return true;
  if (!day) return false;
  const { from, to } = commissionPeriodRange(period);
  return (!from || day >= from) && (!to || day <= to);
}

/** „listopad 2026”, „do 15.12.2026”, „wszystkie”. */
export function commissionPeriodLabel(period: CommissionPeriod): string {
  if (period.kind === 'month') return monthLabel(period.month);
  if (period.kind === 'until') return `do ${dayLabel(period.date)}`;
  return 'wszystkie';
}

/** Domyślny opis rozliczenia: „Prowizje 11/2026”, „Prowizje do 15.12.2026”, „Prowizje — rozliczenie 15.12.2026”. */
export function defaultStatementReference(period: CommissionPeriod, today: string): string {
  if (period.kind === 'month') {
    const [year, month] = period.month.split('-');
    return `Prowizje ${month}/${year}`;
  }
  if (period.kind === 'until') return `Prowizje do ${dayLabel(period.date)}`;
  return `Prowizje — rozliczenie ${dayLabel(today)}`;
}

/** Okres zapisany w rozliczeniu: „listopad 2026”, „do 15.12.2026”, „1.11–15.12.2026”; `null` — bez okresu. */
export function statementPeriodLabel(from: string | null, to: string | null): string | null {
  if (from && to) {
    const month = from.slice(0, 7);
    const range = commissionPeriodRange({ kind: 'month', month });
    if (range.from === from && range.to === to) return monthLabel(month);
    return `${dayLabel(from)} – ${dayLabel(to)}`;
  }
  if (to) return `do ${dayLabel(to)}`;
  if (from) return `od ${dayLabel(from)}`;
  return null;
}

// MARK: Odczyt z bazy

const num = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const numOrNull = (value: unknown) => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const METHOD_IDS: readonly string[] = ['payroll', 'cash_dividend', 'invoice', 'other'];

export function parseCommissionStatementRates(value: unknown): CommissionStatementRates {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const pick = (key: keyof CommissionStatementRates) => numOrNull(raw[key]) ?? DEFAULT_COMMISSION_STATEMENT_RATES[key];
  return {
    employee_social_rate: pick('employee_social_rate'),
    health_rate: pick('health_rate'),
    pit_rate: pick('pit_rate'),
    employer_social_rate: pick('employer_social_rate'),
    cit_rate: pick('cit_rate'),
    dividend_rate: pick('dividend_rate'),
  };
}

export function parseCommissionStatement(value: unknown): CommissionStatement | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.payment_date !== 'string') return null;
  const rates = (raw.rates && typeof raw.rates === 'object' ? raw.rates : {}) as Record<string, unknown>;
  return {
    id: raw.id,
    account_type: String(raw.account_type ?? ''),
    account_id: String(raw.account_id ?? ''),
    my_company_id: text(raw.my_company_id),
    company_name: text(raw.company_name),
    method: (METHOD_IDS.includes(String(raw.method)) ? raw.method : 'other') as CommissionStatementMethod,
    period_from: text(raw.period_from),
    period_to: text(raw.period_to),
    payment_date: raw.payment_date,
    reference: text(raw.reference),
    note: text(raw.note),
    commissions_amount: num(raw.commissions_amount),
    offset_amount: num(raw.offset_amount),
    amount: num(raw.amount),
    gross_amount: numOrNull(raw.gross_amount),
    employee_social_amount: numOrNull(raw.employee_social_amount),
    health_amount: numOrNull(raw.health_amount),
    pit_amount: numOrNull(raw.pit_amount),
    employer_social_amount: numOrNull(raw.employer_social_amount),
    employer_cost_amount: numOrNull(raw.employer_cost_amount),
    cit_rate: numOrNull(raw.cit_rate),
    cit_amount: numOrNull(raw.cit_amount),
    dividend_rate: numOrNull(raw.dividend_rate),
    dividend_tax_amount: numOrNull(raw.dividend_tax_amount),
    payout_amount: num(raw.payout_amount),
    rates: Object.fromEntries(Object.entries(rates).map(([key, rate]) => [key, num(rate)])) as Partial<CommissionStatementRates>,
    created_at: text(raw.created_at),
    created_by_name: text(raw.created_by_name),
    items: (Array.isArray(raw.items) ? raw.items : []).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        commission_id: String(item.commission_id ?? ''),
        kind: item.kind === 'offset' ? 'offset' : 'paid',
        amount: num(item.amount),
        payout_id: text(item.payout_id),
        event_id: text(item.event_id),
        event_name: text(item.event_name),
        event_date: text(item.event_date),
      })),
  };
}

export function parseCommissionStatements(value: unknown): CommissionStatementsData | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.statements)) return null;
  return {
    statements: raw.statements.map(parseCommissionStatement).filter((item): item is CommissionStatement => item !== null),
    rates: parseCommissionStatementRates(raw.rates),
    canManage: raw.canManage === true,
  };
}

// MARK: Zapis (wspólna walidacja dla `/bridge/commissions/statements` i aplikacji na Maca)

export type CommissionStatementRequest = {
  /** Identyfikator rozliczenia z formularza — ponowienie z tym samym nie zapisze drugi raz. */
  statementId: string;
  accountType: 'employee' | 'contact' | 'partner' | 'organization';
  accountId: string;
  commissionIds: string[];
  method: CommissionStatementMethod;
  paymentDate: string;
  periodFrom: string | null;
  periodTo: string | null;
  reference: string | null;
  note: string | null;
  citRate: number | null;
  dividendRate: number | null;
  applyDeductions: boolean;
  /** Suma kwot do wypłaty zaznaczonych prowizji z podglądu. */
  expectedAmount: number;
};

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isRate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 100
  && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/** Parametry `save_commission_statement` z treści żądania albo komunikat błędu. */
export function commissionStatementParams(body: Record<string, unknown>, account?: { type: CommissionStatementRequest['accountType']; id: string }):
  { ok: true; params: Record<string, unknown> } | { ok: false; error: string } {
  const accountType = account?.type ?? body.accountType;
  const accountId = account?.id ?? body.accountId;
  if (typeof body.statementId !== 'string' || !UUID_PATTERN.test(body.statementId)) {
    return { ok: false, error: 'Brak identyfikatora rozliczenia. Otwórz formularz ponownie.' };
  }
  if (!['employee', 'contact', 'partner', 'organization'].includes(String(accountType)) || typeof accountId !== 'string' || !UUID_PATTERN.test(accountId)) {
    return { ok: false, error: 'Wybierz prawidłowe konto prowizji.' };
  }
  const ids = Array.isArray(body.commissionIds) ? [...new Set(body.commissionIds.map(String))] : [];
  if (!ids.length || ids.length > 200 || ids.some((id) => !UUID_PATTERN.test(id))) return { ok: false, error: 'Zaznacz od 1 do 200 prowizji do rozliczenia.' };
  if (!METHOD_IDS.includes(String(body.method))) return { ok: false, error: 'Wybierz sposób rozliczenia.' };
  if (body.method === 'payroll' && accountType !== 'employee') return { ok: false, error: 'Rozliczenie z wynagrodzeniem dotyczy pracownika.' };
  if (!isDay(body.paymentDate) || body.paymentDate > warsawToday()) return { ok: false, error: 'Wpisz prawidłową datę rozliczenia, nie późniejszą niż dzisiaj.' };
  for (const day of [body.periodFrom, body.periodTo]) {
    if (day != null && !isDay(day)) return { ok: false, error: 'Nieprawidłowy okres rozliczenia.' };
  }
  if (typeof body.periodFrom === 'string' && typeof body.periodTo === 'string' && body.periodFrom > body.periodTo) {
    return { ok: false, error: 'Początek okresu jest późniejszy niż jego koniec.' };
  }
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (reference.length > 200 || note.length > 2000) return { ok: false, error: 'Numer lub opis jest zbyt długi (maksymalnie 200 / 2000 znaków).' };
  for (const rate of [body.citRate, body.dividendRate]) {
    if (rate != null && !isRate(rate)) return { ok: false, error: 'Stawki CIT i podatku od dywidendy muszą mieścić się w zakresie 0–99,99%.' };
  }
  const expected = body.expectedAmount;
  if (typeof expected !== 'number' || !Number.isFinite(expected) || expected <= 0 || expected >= 1e12
      || Math.abs(expected * 100 - Math.round(expected * 100)) > 1e-6) {
    return { ok: false, error: 'Odśwież kwoty prowizji przed rozliczeniem.' };
  }
  const cash = body.method === 'cash_dividend';
  return { ok: true, params: {
    p_id: body.statementId,
    p_account_type: accountType,
    p_account_id: accountId,
    p_commission_ids: ids,
    p_method: body.method,
    p_payment_date: body.paymentDate,
    p_period_from: body.periodFrom ?? null,
    p_period_to: body.periodTo ?? null,
    p_reference: reference || null,
    p_note: note || null,
    p_cit_rate: cash ? body.citRate ?? null : null,
    p_dividend_rate: cash ? body.dividendRate ?? null : null,
    p_apply_deductions: body.applyDeductions !== false,
    p_expected_amount: Math.round(expected * 100) / 100,
  } };
}
