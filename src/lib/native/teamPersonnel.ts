import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { can } from './auth';
import { sniffImage } from '@/lib/images/imageConvert.server';
import {
  compensationComparison,
  emptyCompensation,
  type CompensationSettings,
  type EmployeeCompensation,
} from '@/lib/personnel/compensation';

/*
 * Karta pracownika na Macu → „Umowy i rozliczenia” (jak `PersonnelContractsPanel` i `EmployeeCompensationCard` w CRM) oraz
 * zdjęcie pracownika (jak `AvatarEditorModal` + `handleSaveAvatar`). Tokenem pracownika — RLS i funkcje bazy jak w CRM:
 * wynagrodzenie zapisuje `save_employee_compensation` (administrator, Personel — zarządzanie), umowy czyta RLS Personelu.
 */

type Row = Record<string, any>;
const fail = (message: string): never => {
  throw new Error(message);
};
const num = (value: unknown, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};
const numOrNull = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const str = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));

// MARK: Wynagrodzenie i koszt pracy (`EmployeeCompensationCard`)

/**
 * Dostęp jak w CRM (decyzja D1 — ta sama reguła co `public.compensation_can_access`): zapis — administrator albo Personel —
 * zarządzanie; podgląd — także Personel — podgląd; pracownik widzi własne warunki (bez wspólnych parametrów kosztów).
 */
function compensationAccess(ctx: NativeContext, employeeId: string) {
  const canEdit = can(ctx.employee, 'personnel_manage');
  const canViewAll = canEdit || can(ctx.employee, 'personnel_view');
  const selfOnly = !canViewAll && ctx.employee.id === employeeId;
  return { canEdit, canViewAll, selfOnly, canView: canViewAll || selfOnly };
}

const PAY_BASIS = ['hourly', 'monthly'] as const;
const RATE_BASIS = ['net', 'gross'] as const;
const CONTRACT_KIND = ['employment', 'mandate', 'other'] as const;
const PAYMENT = ['bank', 'cash'] as const;
const FUNDING = ['company', 'dividend'] as const;
const PAYOUT = ['fixed', 'hours'] as const;
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

function profileOf(row: Row | null | undefined, employeeId: string): EmployeeCompensation {
  const base = emptyCompensation(employeeId);
  if (!row) return base;
  return {
    employee_id: employeeId,
    pay_basis: pick(row.pay_basis, PAY_BASIS, base.pay_basis),
    rate_basis: pick(row.rate_basis, RATE_BASIS, base.rate_basis),
    hourly_rate: num(row.hourly_rate),
    monthly_salary: num(row.monthly_salary),
    contract_kind: pick(row.contract_kind, CONTRACT_KIND, base.contract_kind),
    payment_method: pick(row.payment_method, PAYMENT, base.payment_method),
    funding_source: pick(row.funding_source, FUNDING, base.funding_source),
    monthly_payout: pick(row.monthly_payout, PAYOUT, 'fixed'),
    ...(row.updated_at ? { updated_at: String(row.updated_at) } : {}),
  };
}

/**
 * Wymiar godzin bieżącego miesiąca (`working_time_norm`: dni robocze × 8 h bez świąt) — przy pensji rozliczanej godzinowo
 * (`monthly_payout = 'hours'`) aplikacja pokazuje stawkę miesiąca (kwota ÷ wymiar). `null` — brak danych.
 */
async function currentMonthNorm(ctx: NativeContext): Promise<{ label: string; normHours: number } | null> {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'numeric' }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  if (!year || !month) return null;
  const { data, error } = await ctx.supabase.rpc('working_time_norm', { p_year: year, p_month: month });
  const hours = num((data as Row | null)?.hours_full_time);
  return error || !(hours > 0) ? null : { label: `${MONTHS[month - 1]} ${year}`, normHours: hours };
}

async function loadSettings(ctx: NativeContext): Promise<CompensationSettings | null> {
  const { data, error } = await ctx.supabase.from('compensation_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) return null;
  const row = data as Row;
  return {
    id: 1,
    cit_rate: num(row.cit_rate), dividend_rate: num(row.dividend_rate), employer_social_rate: num(row.employer_social_rate),
    employee_social_rate: num(row.employee_social_rate), mandate_social_rate: num(row.mandate_social_rate), health_rate: num(row.health_rate),
    pit_rate: num(row.pit_rate), monthly_tax_credit: num(row.monthly_tax_credit), employment_deduction: num(row.employment_deduction),
    mandate_deduction_rate: num(row.mandate_deduction_rate), reference_hours: num(row.reference_hours, 160),
  };
}

/** „Porównanie dla tej samej kwoty netto” (`compensationComparison`) — `null`, gdy brak danych do porównania. */
function comparisonOf(profile: EmployeeCompensation, settings: CompensationSettings | null, hours: number) {
  if (!settings || !(hours > 0) || hours > 744) return null;
  try {
    const result = compensationComparison(profile, settings, hours);
    if (!result) return null;
    return {
      net: result.net, hours: result.hours, dividend: result.dividend,
      employment: { gross: result.employment.gross, companyCost: result.employment.companyCost },
      mandate: { gross: result.mandate.gross, companyCost: result.mandate.companyCost },
    };
  } catch {
    return null;
  }
}

const settingsView = (settings: CompensationSettings | null) =>
  settings
    ? {
      citRate: settings.cit_rate, dividendRate: settings.dividend_rate, pitRate: settings.pit_rate,
      monthlyTaxCredit: settings.monthly_tax_credit, mandateSocialRate: settings.mandate_social_rate, referenceHours: settings.reference_hours,
    }
    : null;

export async function employeeCompensation(ctx: NativeContext, employeeId: string, hoursParam: string | null) {
  const access = compensationAccess(ctx, employeeId);
  if (!access.canView) return { visible: false };
  const [settingsResult, profileResult, month] = await Promise.all([
    loadSettings(ctx),
    ctx.supabase.from('employee_compensation').select('*').eq('employee_id', employeeId).maybeSingle(),
    currentMonthNorm(ctx).catch(() => null),
  ]);
  if (profileResult.error) fail('Nie udało się pobrać ustawień wynagrodzeń.');
  // Własny podgląd bez zapisanych warunków — karty nie ma (jak w CRM).
  if (access.selfOnly && !profileResult.data) return { visible: false };
  if (!access.selfOnly && !settingsResult) fail('Nie udało się pobrać ustawień wynagrodzeń.');
  const settings = settingsResult;
  const profile = profileOf(profileResult.data as Row | null, employeeId);
  const hours = numOrNull(hoursParam) ?? settings?.reference_hours ?? 160;
  return {
    visible: true,
    canEdit: access.canEdit,
    selfOnly: access.selfOnly,
    exists: Boolean(profileResult.data),
    profile,
    updatedAt: profile.updated_at ?? null,
    settings: settingsView(settings),
    hours,
    comparison: comparisonOf(profile, settings, hours),
    month,
  };
}

function profileFromBody(body: Row, employeeId: string): EmployeeCompensation {
  const raw = body.profile && typeof body.profile === 'object' ? (body.profile as Row) : {};
  const base = emptyCompensation(employeeId);
  return {
    employee_id: employeeId,
    pay_basis: pick(raw.pay_basis, PAY_BASIS, base.pay_basis),
    rate_basis: pick(raw.rate_basis, RATE_BASIS, base.rate_basis),
    hourly_rate: Math.max(0, num(raw.hourly_rate)),
    monthly_salary: Math.max(0, num(raw.monthly_salary)),
    contract_kind: pick(raw.contract_kind, CONTRACT_KIND, base.contract_kind),
    payment_method: pick(raw.payment_method, PAYMENT, base.payment_method),
    funding_source: pick(raw.funding_source, FUNDING, base.funding_source),
    // Brak w danych (starsza aplikacja) — baza zostawia dotychczasowy sposób wypłaty pensji.
    ...(PAYOUT.includes(raw.monthly_payout as (typeof PAYOUT)[number]) ? { monthly_payout: raw.monthly_payout as (typeof PAYOUT)[number] } : {}),
  };
}

/** Porównanie dla niezapisanego formularza (jak w CRM — „uwzględnia także niezapisane zmiany formularza”). */
export async function compensationCompare(ctx: NativeContext, employeeId: string, body: Row) {
  const access = compensationAccess(ctx, employeeId);
  if (!access.canViewAll) return { comparison: null };
  const settings = await loadSettings(ctx);
  return { comparison: comparisonOf(profileFromBody(body, employeeId), settings, num(body.hours, settings?.reference_hours ?? 160)) };
}

export async function saveCompensation(ctx: NativeContext, employeeId: string, body: Row) {
  const access = compensationAccess(ctx, employeeId);
  if (!access.canEdit) fail('Warunki wynagrodzenia zapisuje administrator albo osoba z uprawnieniem do zarządzania Personelem.');
  const profile = profileFromBody(body, employeeId);
  const amount = profile.pay_basis === 'hourly' ? profile.hourly_rate : profile.monthly_salary;
  if (!(amount >= 0) || amount > 10_000_000) fail('Podaj kwotę od 0 do 10 000 000 zł.');
  const expected = typeof body.expectedUpdatedAt === 'string' && body.expectedUpdatedAt ? body.expectedUpdatedAt : null;
  const { data, error } = await ctx.supabase.rpc('save_employee_compensation', {
    p_employee_id: employeeId,
    p_profile: profile,
    p_expected_updated_at: expected,
  });
  if (error) fail(error.message || 'Nie udało się zapisać.');
  return employeeCompensation(ctx, employeeId, body.hours == null ? null : String(body.hours)).then((reply) => ({
    ...reply,
    savedAt: (data as Row | null)?.updated_at ?? null,
  }));
}

// MARK: Umowy (`PersonnelContractsRegistry` z filtrem pracownika)

// Wszystkie kolumny jak w CRM — starsza baza może nie mieć `contract_term` (wtedy pole jest puste, odczyt działa).
const CONTRACT_FIELDS = '*';
/** `netBasisLabels` — podstawa planu netto umowy (`net_cost_settings.basis`, domyślnie za miesiąc). */
const NET_BASIS: Record<string, string> = {
  monthly: 'Za miesiąc', fixed: 'Za realizację / jedną wypłatę', hourly: 'Za godzinę', piecework: 'Za jednostkę akordu',
};
const planBasis = (row: Row) => NET_BASIS[str(row.net_cost_settings?.basis)] ?? NET_BASIS.monthly;

async function personnelAccess(ctx: NativeContext) {
  const [view, manage] = await Promise.all([
    ctx.supabase.rpc('personnel_can_access'),
    ctx.supabase.rpc('personnel_can_access', { p_manage: true }),
  ]);
  return { view: view.data === true, manage: manage.data === true, error: Boolean(view.error || manage.error) };
}

export async function employeeContracts(ctx: NativeContext, employeeId: string) {
  const access = await personnelAccess(ctx);
  const own = ctx.employee.id === employeeId;
  if (!access.view && !own) {
    return {
      visible: false,
      message: access.error
        ? 'Moduł zespołu jest niedostępny. Sprawdź, czy aktualizacja bazy została wdrożona.'
        : 'Nie masz uprawnień do umów i wynagrodzeń tej osoby.',
      canManage: false, contracts: [], settlements: [],
    };
  }
  const identity = await ctx.supabase.from('personnel_people').select('id').eq('employee_id', employeeId).maybeSingle();
  if (identity.error) fail('Nie udało się pobrać umów.');
  const contracts: Row[] = [];
  for (let from = 0; from < 5000; from += 200) {
    let query = ctx.supabase.from('personnel_contracts').select(CONTRACT_FIELDS).order('id').range(from, from + 199);
    query = identity.data ? query.or(`employee_id.eq.${employeeId},person_id.eq.${(identity.data as Row).id}`) : query.eq('employee_id', employeeId);
    const { data, error } = await query;
    if (error) fail('Nie udało się pobrać umów.');
    contracts.push(...((data || []) as Row[]));
    if (!data || data.length < 200) break;
  }
  const ids = contracts.map((contract) => String(contract.id));
  const payments = new Map<string, { count: number; byCurrency: Record<string, number> }>();
  const settlements: Row[] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const chunk = ids.slice(offset, offset + 100);
    const [paymentRows, balanceRows] = await Promise.all([
      ctx.supabase.from('personnel_contract_payments').select('personnel_contract_id,amount,currency').in('personnel_contract_id', chunk).limit(5000),
      ctx.supabase.from('personnel_settlement_balances').select('*').in('contract_id', chunk).order('period', { ascending: false }).limit(2000),
    ]);
    if (paymentRows.error || balanceRows.error) fail('Nie udało się pobrać wypłat i rozliczeń umów.');
    for (const payment of (paymentRows.data || []) as Row[]) {
      const key = String(payment.personnel_contract_id);
      const current = payments.get(key) || { count: 0, byCurrency: {} };
      const currency = str(payment.currency) || 'PLN';
      current.count += 1;
      current.byCurrency[currency] = (current.byCurrency[currency] || 0) + num(payment.amount);
      payments.set(key, current);
    }
    settlements.push(...((balanceRows.data || []) as Row[]));
  }
  return {
    visible: true,
    message: null,
    canManage: access.manage,
    contracts: contracts
      .map((row) => ({
        id: String(row.id), number: str(row.contract_number), title: str(row.title), kind: str(row.contract_kind),
        agreementForm: str(row.agreement_form), term: row.contract_term ? str(row.contract_term) : null, partyName: str(row.party_name),
        signedDate: row.signed_date ? str(row.signed_date) : null, startDate: row.start_date ? str(row.start_date) : null,
        endDate: row.end_date ? str(row.end_date) : null, grossValue: numOrNull(row.gross_value), plannedNet: numOrNull(row.planned_net_amount),
        planBasis: planBasis(row),
        currency: str(row.currency) || 'PLN', status: str(row.status) || 'draft', linkedToCrm: Boolean(row.employee_id || row.person_id),
        paymentCount: payments.get(String(row.id))?.count ?? 0, payments: payments.get(String(row.id))?.byCurrency ?? {},
      }))
      .sort((left, right) => (right.startDate || '').localeCompare(left.startDate || '') || left.id.localeCompare(right.id)),
    settlements: settlements.map(settlementView),
  };
}

function settlementView(row: Row) {
  return {
    id: str(row.id), contractId: str(row.contract_id), period: str(row.period), currency: str(row.currency) || 'PLN',
    nominal: num(row.nominal_amount), rateBasis: str(row.rate_basis), net: num(row.net_amount), companyCost: num(row.company_cost),
    paid: num(row.paid_amount), remaining: num(row.remaining_amount), gross: numOrNull(row.gross_amount),
  };
}

/** Szczegóły umowy (podgląd jak „Otwórz” w rejestrze): dane, stawki, wersje dokumentu, wypłaty i rozliczenia. */
export async function employeeContract(ctx: NativeContext, contractId: string) {
  const [contract, rates, documents, payments, balances] = await Promise.all([
    ctx.supabase.from('personnel_contracts').select(CONTRACT_FIELDS).eq('id', contractId).maybeSingle(),
    ctx.supabase.from('personnel_contract_rates').select('*').eq('contract_id', contractId).order('valid_from'),
    ctx.supabase.from('personnel_contract_documents').select('id,version,created_at').eq('contract_id', contractId).order('version', { ascending: false }),
    ctx.supabase.from('personnel_contract_payments')
      .select('id,payment_date,amount,currency,payment_type,payment_method,recipient_name,title,notes,receipt_reference,bank_transaction_id')
      .eq('personnel_contract_id', contractId).order('payment_date', { ascending: false }).limit(500),
    ctx.supabase.from('personnel_settlement_balances').select('*').eq('contract_id', contractId).order('period', { ascending: false }).limit(240),
  ]);
  if (contract.error || !contract.data) fail('Nie znaleziono umowy albo nie masz do niej dostępu.');
  const row = contract.data as Row;
  return {
    contract: {
      id: str(row.id), number: str(row.contract_number), title: str(row.title), kind: str(row.contract_kind), agreementForm: str(row.agreement_form),
      term: row.contract_term ? str(row.contract_term) : null, partyName: str(row.party_name), partyKind: str(row.party_kind),
      signedDate: row.signed_date ? str(row.signed_date) : null, startDate: row.start_date ? str(row.start_date) : null,
      endDate: row.end_date ? str(row.end_date) : null, grossValue: numOrNull(row.gross_value), plannedNet: numOrNull(row.planned_net_amount),
      planBasis: planBasis(row),
      currency: str(row.currency) || 'PLN', status: str(row.status) || 'draft', workScope: str(row.work_scope), paymentTerms: str(row.payment_terms),
      paymentMethod: str(row.payment_method), settlementCycle: str(row.settlement_cycle), notes: str(row.notes),
    },
    rates: ((rates.data || []) as Row[]).map((rate) => ({
      id: str(rate.id), validFrom: str(rate.valid_from), validTo: rate.valid_to ? str(rate.valid_to) : null, payBasis: str(rate.pay_basis),
      rateBasis: str(rate.rate_basis), rate: num(rate.rate), companyCost: numOrNull(rate.company_cost_rate), unit: rate.unit_label ? str(rate.unit_label) : null,
    })),
    documents: ((documents.data || []) as Row[]).map((document) => ({ id: str(document.id), version: num(document.version), createdAt: str(document.created_at) })),
    payments: ((payments.data || []) as Row[]).map((payment) => ({
      id: str(payment.id), date: str(payment.payment_date), amount: num(payment.amount), currency: str(payment.currency) || 'PLN',
      type: str(payment.payment_type), method: str(payment.payment_method), recipient: str(payment.recipient_name), title: str(payment.title),
      notes: str(payment.notes), receipt: str(payment.receipt_reference), reconciled: Boolean(payment.bank_transaction_id),
    })),
    settlements: ((balances.data || []) as Row[]).map(settlementView),
  };
}

// MARK: Zdjęcie pracownika (`AvatarEditorModal`)

const FRAME_LIMIT = 50;
const UPLOAD_MAX = 10 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Kadr w % zdjęcia i powiększenie jak `readPhotoFrame` (poza zakresem — błąd zamiast cichej zmiany). */
function frameOf(value: unknown) {
  const raw = value && typeof value === 'object' ? (value as Row) : {};
  const posX = num(raw.posX), posY = num(raw.posY), scale = num(raw.scale, 1);
  if (Math.abs(posX) > FRAME_LIMIT || Math.abs(posY) > FRAME_LIMIT || scale < 0.5 || scale > 3) fail('Nieprawidłowy kadr zdjęcia.');
  return { posX: Math.round(posX * 2) / 2, posY: Math.round(posY * 2) / 2, scale: Math.round(scale * 100) / 100 };
}

/**
 * Nowe zdjęcie (base64 JPG/PNG/WebP, do 10 MB po zmniejszeniu na Macu) albo sam kadr: awatar (CRM, Mac, telefon) i karta na stronie
 * (/zespół i główna). Kadr strony bez `src` — strona bierze aktualne `avatar_url` (jak `handleSaveAvatar` w CRM).
 */
export async function saveEmployeePhoto(ctx: NativeContext, employeeId: string, body: Row) {
  const avatar = frameOf(body.avatar);
  const site = frameOf(body.site);
  let avatarUrl = '';
  if (typeof body.image === 'string' && body.image) {
    const bytes = Buffer.from(body.image, 'base64');
    if (!bytes.length) fail('Nie wybrano zdjęcia.');
    if (bytes.length > UPLOAD_MAX) fail('Zdjęcie jest za duże (ponad 10 MB).');
    const mime = sniffImage(bytes);
    const extension = mime ? IMAGE_TYPES[mime] : undefined;
    if (!mime || !extension) return fail('Wybierz zdjęcie JPG, PNG lub WebP.');
    const path = `employee-avatars/${Date.now()}-${randomUUID().slice(0, 8)}.${extension}`;
    const { error } = await ctx.supabase.storage.from('site-images').upload(path, bytes, { contentType: mime, cacheControl: '3600', upsert: false });
    if (error) fail(`Nie udało się wysłać zdjęcia: ${error.message}`);
    avatarUrl = ctx.supabase.storage.from('site-images').getPublicUrl(path).data.publicUrl;
  } else {
    const current = await ctx.supabase.from('employees').select('avatar_url').eq('id', employeeId).maybeSingle();
    avatarUrl = str((current.data as Row | null)?.avatar_url);
    if (!avatarUrl) fail('Najpierw wybierz zdjęcie.');
  }
  const changes = {
    avatar_url: avatarUrl,
    avatar_metadata: {
      desktop: { src: avatarUrl, position: avatar, objectFit: 'cover' },
      mobile: { src: avatarUrl, position: avatar, objectFit: 'cover' },
    },
    team_page_metadata: { desktop: { position: site, objectFit: 'cover' } },
  };
  const { data, error } = await ctx.supabase.from('employees').update(changes).eq('id', employeeId).eq('is_active', true).select('id');
  if (error) fail(error.message || 'Nie udało się zapisać zdjęcia.');
  if (!data?.length) fail('Zdjęcie tego pracownika zmienia administrator albo sam pracownik na swoim profilu.');
  return { avatarUrl, avatar: { x: avatar.posX, y: avatar.posY, scale: avatar.scale, fit: 'cover' }, site: { x: site.posX, y: site.posY, scale: site.scale, fit: 'cover' } };
}
