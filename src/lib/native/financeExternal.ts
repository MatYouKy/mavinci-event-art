import 'server-only';
import { randomUUID } from 'crypto';
import type { NativeContext } from './auth';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { scanPdf } from '@/lib/drive/drive.server';
import { canFinanceCompany, loadInvoiceFinanceAccess } from '@/lib/invoices/financeAccess';
import { financeEntities, financeEntityByNip } from '@/lib/invoices/financeEntities';
import { EXTERNAL_DOCUMENT_KINDS, isExternalDocumentKind } from '@/lib/invoices/externalDocumentKinds';
import { findExternalDuplicates, isBlockingDuplicate, type ExternalDuplicate } from '@/lib/invoices/externalDuplicates';

/*
 * „Dodaj dokument spoza KSeF” w aplikacji na Maca (`/bridge/native/v1/finance/external`) — to samo co formularz CRM
 * (`InvoiceFormModal`): plik dokumentu (PDF, zdjęcie, kilka zdjęć stron albo skan) w magazynie `external-invoices/<uuid>.<roz>`,
 * odczyt AI tą samą funkcją bazy co „Odczytaj AI” w CRM (`extract-external-invoice`, token pracownika), wpis w `external_invoices`
 * z tymi samymi regułami (rodzaj, umowa, płatność, kwota pobrana z konta) oraz sprawdzenie duplikatów
 * (`src/lib/invoices/externalDuplicates.ts` — ten sam numer i wystawca, faktura już w KSeF, ta sama kwota w bliskiej dacie).
 * Wszystko klientem pracownika (RLS: plik — `finance_can_manage`, dokument — „Zarządzanie finansami” działalności), konto
 * serwisowe tylko sprawdza, czy plik nie należy już do innego dokumentu. Nie zapisujemy w logach treści dokumentów.
 */

export class ExternalDocumentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type Row = Record<string, unknown>;
type CompanyRow = { id: string; name: string; nip: string | null; is_default: boolean | null };
type FileInput = { bytes: Uint8Array; name: string };

const BUCKET = 'external-invoices';
export const EXTERNAL_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const EXTERNAL_MAX_PAGE_BYTES = 15 * 1024 * 1024;
export const EXTERNAL_MAX_PAGES = 10;
const AI_LIMIT = 10 * 1024 * 1024;
const AI_TIMEOUT = 100_000;
const PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_METHODS = ['Przelew', 'Karta', 'Gotówka', 'BLIK', 'Polecenie zapłaty', 'Inne'];
const PAYMENT_STATUSES = ['paid', 'unpaid', 'partially_paid', 'cancelled'];
const MANAGE_REQUIRED = 'Dodawanie dokumentów spoza KSeF wymaga poziomu „Zarządzanie finansami” w działalności.';
/** Ostrzeżenie funkcji odczytu o NIP-ie nabywcy — zastępuje je rozpoznanie działalności po NIP-ie (jak w CRM). */
const BUYER_NIP_MISMATCH = 'NIP nabywcy na dokumencie różni się';
const READ_FALLBACK = 'Nie udało się odczytać dokumentu — uzupełnij dane ręcznie albo spróbuj ponownie.';

function fail(message: string, status = 400): never {
  throw new ExternalDocumentError(message, status);
}

const isObject = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const textOrNull = (value: unknown) => text(value) || null;

function uuid(value: unknown, message: string): string {
  const id = text(value);
  if (!UUID.test(id)) fail(message);
  return id.toLowerCase();
}

function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Kwota z formularza („1 234,56”, „-12.5”); puste — null; błędna — komunikat. */
function amount(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) >= 1e12) fail(`Nieprawidłowa ${label}.`);
    return Math.round(value * 100) / 100;
  }
  const raw = String(value).replace(/[\s ]/g, '').replace(',', '.');
  if (!raw) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) fail(`Nieprawidłowa ${label} — wpisz liczbę, np. 1234,56.`);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || Math.abs(parsed) >= 1e12) fail(`Nieprawidłowa ${label}.`);
  return Math.round(parsed * 100) / 100;
}

/** Typ pliku z treści (nie z nazwy ani nagłówka klienta). */
function sniff(bytes: Uint8Array): { mime: string; extension: string } | null {
  if (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: 'application/pdf', extension: 'pdf' };
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', extension: 'jpg' };
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', extension: 'png' };
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return { mime: 'image/webp', extension: 'webp' };
  }
  return null;
}

function mimeOfPath(path: string): string {
  const extension = path.split('.').pop() || '';
  return extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
}

// MARK: Działalności

/** Działalności (z NIP — bez marek) z poziomem dostępu; `manage` — „Zarządzanie finansami” (wymagane do dodania dokumentu). */
async function financeCompanies(ctx: NativeContext): Promise<Array<CompanyRow & { manage: boolean }>> {
  const [access, result] = await Promise.all([
    loadInvoiceFinanceAccess(ctx.supabase),
    ctx.supabase.from('my_companies').select('id,name,nip,is_default').eq('is_active', true)
      .order('is_default', { ascending: false }).order('name'),
  ]);
  if (result.error) fail('Nie udało się wczytać działalności.', 500);
  return financeEntities((result.data || []) as CompanyRow[])
    .map((company) => ({ ...company, manage: canFinanceCompany(access, company.id, 'finance_manage') }));
}

async function manageableCompany(ctx: NativeContext, value: unknown) {
  const id = uuid(value, 'Wybierz działalność.');
  const companies = await financeCompanies(ctx);
  const company = companies.find((entry) => entry.id === id);
  if (!company?.manage) fail('Dodawanie dokumentów wymaga poziomu „Zarządzanie finansami” w tej działalności.', 403);
  return { company, companies };
}

// MARK: Ustawienia okna

/** Działalności, kategorie kosztów, zapisani wystawcy (jak lista w CRM), rodzaje dokumentów i limity plików. */
export async function externalDocumentSetup(ctx: NativeContext) {
  const companies = (await financeCompanies(ctx)).filter((company) => company.manage);
  if (!companies.length) fail(MANAGE_REQUIRED, 403);
  const [categories, invoices, subscriptions] = await Promise.all([
    ctx.supabase.from('finance_categories').select('id,name').eq('is_active', true).in('kind', ['expense', 'both']).order('sort_order'),
    ctx.supabase.from('external_invoices').select('seller_name,seller_nip').order('invoice_date', { ascending: false }).limit(3000),
    ctx.supabase.from('subscriptions').select('seller_name,seller_nip').limit(1000),
  ]);
  const sellers = new Map<string, { name: string; nip: string; count: number }>();
  for (const row of [...((invoices.data || []) as Row[]), ...((subscriptions.data || []) as Row[])]) {
    const name = text(row.seller_name);
    if (!name || name === 'Do uzupełnienia') continue;
    const nip = text(row.seller_nip);
    const key = `${name.toLocaleLowerCase('pl-PL').replace(/\s+/g, ' ')}:${nip.replace(/\D/g, '')}`;
    const existing = sellers.get(key);
    if (existing) existing.count += 1;
    else sellers.set(key, { name, nip, count: 1 });
  }
  return {
    companies: companies.map((company) => ({ id: company.id, name: company.name, nip: company.nip || '', isDefault: company.is_default === true })),
    categories: ((categories.data || []) as Row[]).map((row) => ({ id: text(row.id), name: text(row.name) })).filter((row) => row.id && row.name),
    sellers: Array.from(sellers.values())
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, 'pl', { sensitivity: 'base' }))
      .slice(0, 1500),
    kinds: EXTERNAL_DOCUMENT_KINDS.map((kind) => ({ value: kind.value, label: kind.label })),
    paymentMethods: PAYMENT_METHODS,
    limits: { fileBytes: EXTERNAL_MAX_FILE_BYTES, pageBytes: EXTERNAL_MAX_PAGE_BYTES, pages: EXTERNAL_MAX_PAGES, aiBytes: AI_LIMIT },
  };
}

// MARK: Odczyt AI

export type ExternalReading = {
  kind: string;
  fields: {
    seller_name: string | null;
    seller_nip: string | null;
    invoice_number: string | null;
    invoice_date: string | null;
    label: string | null;
    payment_method: string | null;
    currency: string | null;
    amount_net: number | null;
    amount_gross: number | null;
  };
  amountVat: number | null;
  buyerName: string | null;
  buyerNip: string | null;
  /** Działalność nabywcy (NIP nabywcy = NIP działalności), gdy można w niej dodawać dokumenty. */
  buyerCompanyId: string | null;
  warnings: string[];
};

async function functionErrorMessage(error: unknown): Promise<string> {
  const context = isObject(error) ? error.context : null;
  if (typeof Response !== 'undefined' && context instanceof Response) {
    try {
      const body: unknown = await context.clone().json();
      if (isObject(body)) {
        const message = text(body.error) || text(body.message);
        if (message) return message;
      }
    } catch {
      // Odpowiedź bramki bez JSON — komunikat po statusie.
    }
    if (context.status === 401) return 'Sesja wygasła. Zaloguj się ponownie, aby odczytać dokument.';
    if (context.status === 403) return 'Nie masz uprawnień do odczytu dokumentów tej działalności.';
    if (context.status === 429) return 'Osiągnięto limit odczytów. Spróbuj ponownie za chwilę.';
  }
  return READ_FALLBACK;
}

const readNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(parsed) && Math.abs(parsed) < 1e12 ? Math.round(parsed * 100) / 100 : null;
};

function readingOf(data: Row, company: CompanyRow, companies: Array<CompanyRow & { manage: boolean }>): ExternalReading {
  const fields = isObject(data.fields) ? data.fields : {};
  const kind = isExternalDocumentKind(data.document_kind) ? data.document_kind : 'invoice';
  const buyerNip = textOrNull(data.buyer_nip);
  const buyer = financeEntityByNip(companies, buyerNip);
  let warnings = (Array.isArray(data.warnings) ? data.warnings : [])
    .filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).slice(0, 20);
  let buyerCompanyId: string | null = null;
  if (buyer) {
    warnings = warnings.filter((warning) => !warning.startsWith(BUYER_NIP_MISMATCH));
    if (buyer.id !== company.id) {
      if (buyer.manage) {
        buyerCompanyId = buyer.id;
        warnings.unshift(`Dokument wystawiono na ${buyer.name} (NIP nabywcy) — działalność zmieniona na ${buyer.name}.`);
      } else {
        warnings.unshift(`Dokument wystawiono na ${buyer.name} (NIP nabywcy), a nie masz poziomu „Zarządzanie finansami” w tej działalności.`);
      }
    }
  }
  const currency = text(fields.currency).toUpperCase();
  return {
    kind,
    fields: {
      seller_name: textOrNull(fields.seller_name),
      seller_nip: textOrNull(fields.seller_nip),
      invoice_number: textOrNull(fields.invoice_number),
      invoice_date: isDay(text(fields.invoice_date)) ? text(fields.invoice_date) : null,
      label: textOrNull(fields.label),
      payment_method: PAYMENT_METHODS.includes(text(fields.payment_method)) ? text(fields.payment_method) : null,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
      amount_net: readNumber(fields.amount_net),
      amount_gross: readNumber(fields.amount_gross),
    },
    amountVat: readNumber(data.amount_vat),
    buyerName: textOrNull(data.buyer_name),
    buyerNip,
    buyerCompanyId,
    warnings,
  };
}

/** Odczyt AI pliku (jak „Odczytaj AI” w CRM); błąd odczytu nie przerywa — pola uzupełnia się ręcznie. */
async function readDocument(ctx: NativeContext, company: CompanyRow, companies: Array<CompanyRow & { manage: boolean }>,
  bytes: Uint8Array, mime: string): Promise<{ reading: ExternalReading | null; readingError: string | null }> {
  if (bytes.length > AI_LIMIT) {
    return { reading: null, readingError: 'Plik ma ponad 10 MB — za dużo do odczytu AI. Uzupełnij dane ręcznie albo zeskanuj dokument w niższej jakości.' };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const copy = new Uint8Array(bytes);
    const form = new FormData();
    form.append('file', new Blob([copy.buffer as ArrayBuffer], { type: mime }), `dokument.${mime === 'application/pdf' ? 'pdf' : mime.split('/')[1] || 'jpg'}`);
    form.append('company_id', company.id);
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), AI_TIMEOUT); });
    const reply = await Promise.race([ctx.supabase.functions.invoke('extract-external-invoice', { body: form }), timeout]);
    if (!reply) return { reading: null, readingError: 'Odczyt AI trwał zbyt długo. Spróbuj ponownie albo uzupełnij dane ręcznie.' };
    if (reply.error) return { reading: null, readingError: await functionErrorMessage(reply.error) };
    const payload: unknown = reply.data;
    if (!isObject(payload) || payload.success !== true || !isObject(payload.data)) {
      return { reading: null, readingError: (isObject(payload) && text(payload.error)) || READ_FALLBACK };
    }
    return { reading: readingOf(payload.data, company, companies), readingError: null };
  } catch (error) {
    console.error('[native finance external] reading', error instanceof Error ? error.message : 'error');
    return { reading: null, readingError: READ_FALLBACK };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function readingDuplicates(ctx: NativeContext, companyId: string, reading: ExternalReading | null) {
  if (!reading) return Promise.resolve([] as ExternalDuplicate[]);
  return findExternalDuplicates(ctx.supabase, {
    companyId: reading.buyerCompanyId || companyId,
    sellerNip: reading.fields.seller_nip,
    sellerName: reading.fields.seller_name,
    number: reading.fields.invoice_number,
    date: reading.fields.invoice_date,
    gross: reading.fields.amount_gross,
    currency: reading.fields.currency,
  });
}

// MARK: Plik

/**
 * Plik dokumentu: jeden PDF albo zdjęcie (do 20 MB) albo kilka zdjęć stron JPG / PNG (do 10, każde do 15 MB) — z nich PDF.
 * Zapis w magazynie, odczyt AI i duplikaty odczytanego dokumentu.
 */
export async function externalDocumentUpload(ctx: NativeContext, companyValue: unknown, files: FileInput[]) {
  const { company, companies } = await manageableCompany(ctx, companyValue);
  if (!files.length) fail('Dodaj plik, skan albo zdjęcie dokumentu.');
  if (files.length > EXTERNAL_MAX_PAGES) fail(`Dokument może mieć najwyżej ${EXTERNAL_MAX_PAGES} stron (zdjęć).`);
  const kinds = files.map((file) => sniff(file.bytes));
  let content: Uint8Array;
  let type: { mime: string; extension: string };
  if (files.length === 1) {
    const kind = kinds[0];
    if (!kind) fail('Obsługiwane są pliki PDF i zdjęcia JPG, PNG albo WebP.', 415);
    if (files[0].bytes.length > EXTERNAL_MAX_FILE_BYTES) fail('Plik jest za duży — najwyżej 20 MB.', 413);
    content = files[0].bytes;
    type = kind;
  } else {
    if (kinds.some((kind) => !kind || (kind.mime !== 'image/jpeg' && kind.mime !== 'image/png'))) {
      fail('Kilka stron dodaje się jako zdjęcia JPG albo PNG (PDF — jako jeden plik).', 415);
    }
    if (files.some((file) => !file.bytes.length || file.bytes.length > EXTERNAL_MAX_PAGE_BYTES)) fail('Zdjęcie strony jest puste albo za duże (do 15 MB).', 413);
    content = await scanPdf(files.map((file) => file.bytes));
    type = { mime: 'application/pdf', extension: 'pdf' };
    if (content.length > EXTERNAL_MAX_FILE_BYTES) fail('Połączony plik ma ponad 20 MB — dodaj mniej stron albo mniejsze zdjęcia.', 413);
  }
  const path = `${randomUUID()}.${type.extension}`;
  const { error } = await ctx.supabase.storage.from(BUCKET).upload(path, Buffer.from(content), { contentType: type.mime, upsert: false, cacheControl: '3600' });
  if (error) fail('Nie udało się zapisać pliku dokumentu. Sprawdź uprawnienia „Zarządzanie finansami” i spróbuj ponownie.', 500);
  const { reading, readingError } = await readDocument(ctx, company, companies, content, type.mime);
  const duplicates = await readingDuplicates(ctx, company.id, reading);
  return { file: { path, mime: type.mime, size: content.length, pages: files.length }, reading, readingError, duplicates };
}

/** Ponowny odczyt wysłanego pliku (np. po zmianie działalności albo błędzie usługi). */
export async function externalDocumentRead(ctx: NativeContext, body: Row) {
  const { company, companies } = await manageableCompany(ctx, body.companyId);
  const path = text(body.path);
  if (!PATH.test(path)) fail('Nieprawidłowy plik dokumentu.');
  const { data, error } = await ctx.supabase.storage.from(BUCKET).download(path);
  if (error || !data) fail('Nie udało się pobrać pliku dokumentu. Dodaj go ponownie.', 404);
  const bytes = new Uint8Array(await data.arrayBuffer());
  const { reading, readingError } = await readDocument(ctx, company, companies, bytes, mimeOfPath(path));
  const duplicates = await readingDuplicates(ctx, company.id, reading);
  return { reading, readingError, duplicates };
}

/** Plik wysłany, ale dokument niezapisany (okno zamknięte albo plik zamieniony) — usunięcie, jeśli nie należy do dokumentu. */
export async function externalDocumentDiscard(ctx: NativeContext, body: Row) {
  const path = text(body.path);
  if (!PATH.test(path)) return { ok: true };
  const { count } = await createSupabaseAdminClient().from('external_invoices').select('id', { count: 'exact', head: true }).eq('file_url', path);
  // Polityka magazynu pozwala usunąć tylko własny plik bez dokumentu.
  if ((count ?? 0) === 0) await ctx.supabase.storage.from(BUCKET).remove([path]);
  return { ok: true };
}

// MARK: Duplikaty i zapis

export async function externalDocumentDuplicates(ctx: NativeContext, body: Row) {
  return {
    duplicates: await findExternalDuplicates(ctx.supabase, {
      companyId: textOrNull(body.companyId),
      sellerNip: textOrNull(body.sellerNip),
      sellerName: textOrNull(body.sellerName),
      number: textOrNull(body.number),
      date: textOrNull(body.date),
      gross: typeof body.gross === 'number' || typeof body.gross === 'string' ? body.gross : null,
      currency: textOrNull(body.currency),
      excludeId: textOrNull(body.excludeId),
    }),
  };
}

// MARK: Edycja, kopia i usunięcie (jak menu „…” w CRM)

const DOCUMENT_FIELDS = 'id,document_kind,my_company_id,category_id,seller_name,seller_nip,invoice_number,label,invoice_date,payment_method,'
  + 'payment_status,payment_date,paid_amount,amount_net,amount_gross,currency,bank_debit_amount_pln,notes,file_url,'
  + 'contract_term,contract_start_date,contract_end_date';

/** Dokument spoza KSeF do edycji albo jako wzór kopii — tylko w działalności z „Zarządzaniem finansami”. */
async function manageableDocument(ctx: NativeContext, idValue: unknown) {
  const id = uuid(idValue, 'Nieprawidłowy dokument.');
  const { data, error } = await ctx.supabase.from('external_invoices').select('*').eq('id', id).maybeSingle();
  if (error) fail('Nie udało się odczytać dokumentu.', 500);
  if (!data) fail('Nie znaleziono dokumentu — mógł zostać usunięty.', 404);
  const row = data as Row;
  if (!row.my_company_id) fail('Dokument nie ma przypisanej działalności — edytuj go w CRM.', 409);
  await manageableCompany(ctx, row.my_company_id);
  return row;
}

/** GET op=document&id — pola formularza (jak `editInvoice` / `addSimilarInvoice` w CRM) i nazwa wgranego pliku. */
export async function externalDocumentGet(ctx: NativeContext, idValue: unknown) {
  const row = await manageableDocument(ctx, idValue);
  const pick: Row = {};
  for (const key of DOCUMENT_FIELDS.split(',')) pick[key] = row[key] ?? null;
  pick.seller_account_ref = row.seller_account_ref ?? null;
  const { count } = await ctx.supabase.from('bank_transaction_invoice_matches').select('id', { count: 'exact', head: true }).eq('external_invoice_id', pick.id as string);
  return { document: pick, fileName: textOrNull(row.file_url), bankLinks: count ?? 0 };
}

/** POST op=delete {id} — usunięcie dokumentu (powiązania z wyciągiem znikają razem z nim) i jego pliku. */
export async function externalDocumentDelete(ctx: NativeContext, body: Row) {
  const row = await manageableDocument(ctx, body.id);
  const { error } = await ctx.supabase.from('external_invoices').delete().eq('id', row.id as string);
  if (error) {
    const message = String(error.message || '');
    if (String(error.code || '') === '42501' && /zamknięty/i.test(message)) fail(message, 409);
    if (String(error.code || '') === '42501') fail('Brak uprawnień do usunięcia dokumentu.', 403);
    fail('Nie udało się usunąć dokumentu.', 500);
  }
  const file = text(row.file_url);
  if (file) await createSupabaseAdminClient().storage.from(BUCKET).remove([file]).catch(() => undefined);
  return { ok: true, message: `Dokument ${text(row.invoice_number) || ''} został usunięty.`.replace('  ', ' ') };
}

/**
 * Zapis dokumentu — reguły formularza CRM. Bez `allowDuplicate` ta sama faktura w KSeF albo dokument z tym samym numerem
 * i wystawcą zatrzymuje zapis (`saved: false` i lista duplikatów — okno pyta „Zapisz mimo to”).
 */
export async function externalDocumentSave(ctx: NativeContext, body: Row) {
  const data = isObject(body.data) ? body.data : fail('Brak danych dokumentu.');
  // Edycja (u546): istniejący dokument w działalności z „Zarządzaniem finansami”; bez `id` — nowy dokument (także kopia).
  const existing = body.id ? await manageableDocument(ctx, body.id) : null;
  const { company } = await manageableCompany(ctx, data.my_company_id);
  const kind = text(data.document_kind);
  if (!isExternalDocumentKind(kind)) fail('Wybierz rodzaj dokumentu.');
  const sellerName = text(data.seller_name).slice(0, 300);
  const number = text(data.invoice_number).slice(0, 200);
  const day = text(data.invoice_date);
  if (!sellerName || !number || !day) fail('Uzupełnij działalność, wystawcę, numer lub oznaczenie oraz datę dokumentu.');
  if (!isDay(day)) fail('Podaj poprawną datę dokumentu.');
  const sellerNip = text(data.seller_nip).slice(0, 50) || null;
  const method = text(data.payment_method);
  if (method && !PAYMENT_METHODS.includes(method)) fail('Wybierz sposób płatności z listy.');
  const currency = (text(data.currency) || 'PLN').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) fail('Waluta to trzyliterowy kod, np. PLN, EUR.');
  const net = amount(data.amount_net, 'kwota netto');
  const gross = amount(data.amount_gross, 'kwota brutto');
  const status = text(data.payment_status) || 'paid';
  if (!PAYMENT_STATUSES.includes(status)) fail('Wybierz status płatności.');
  const paidDay = text(data.payment_date) || day;
  if ((status === 'paid' || status === 'partially_paid') && !isDay(paidDay)) fail('Podaj poprawną datę zapłaty.');
  let paid = 0;
  if (status === 'paid') paid = Math.abs(gross ?? 0);
  if (status === 'partially_paid') {
    const partial = amount(data.paid_amount, 'zapłacona kwota') ?? 0;
    const total = Math.abs(gross ?? 0);
    if (partial <= 0 || total <= 0 || partial >= total) {
      fail('Dla płatności częściowej podaj kwotę większą od zera i mniejszą od całkowitej kwoty dokumentu.');
    }
    paid = partial;
  }
  const debitText = text(data.bank_debit_amount_pln).replace(/\s/g, '');
  let bankDebit: number | null = null;
  if (debitText) {
    bankDebit = Number(debitText.replace(',', '.'));
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(debitText) || !Number.isFinite(bankDebit) || bankDebit <= 0 || bankDebit >= 10_000_000_000_000) {
      fail('Podaj dodatnią kwotę pobraną z konta w PLN, maksymalnie z dwoma miejscami po przecinku, albo pozostaw pole puste.');
    }
  }
  const categoryId = text(data.category_id);
  if (categoryId && !UUID.test(categoryId)) fail('Nieprawidłowa kategoria kosztu.');

  const payload: Row = {
    document_kind: kind,
    seller_name: sellerName,
    seller_nip: sellerNip,
    invoice_number: number,
    label: text(data.label).slice(0, 300) || null,
    // Numer konta u sprzedawcy (u545; kolumna z migracji 20261224150000) — tylko z wartością.
    ...(text(data.seller_account_ref) ? { seller_account_ref: text(data.seller_account_ref).slice(0, 60) } : {}),
    invoice_date: day,
    payment_method: method || null,
    amount_net: net,
    amount_gross: gross,
    currency,
    notes: text(data.notes).slice(0, 5000) || null,
    my_company_id: company.id,
    category_id: categoryId || null,
    payment_status: status,
    paid_amount: paid,
    payment_date: status === 'paid' || status === 'partially_paid' ? paidDay : null,
  };
  if (bankDebit !== null) payload.bank_debit_amount_pln = bankDebit;
  if (kind === 'contract') {
    const term = text(data.contract_term);
    if (term !== 'fixed' && term !== 'indefinite') fail('Wybierz zakres umowy: czas określony albo nieokreślony.');
    const start = text(data.contract_start_date);
    const end = text(data.contract_end_date);
    const ending = term === 'fixed' || data.contract_ending === true;
    if (!isDay(start) || (ending && (!isDay(end) || end < start))) {
      fail('Podaj poprawną datę początku oraz datę zakończenia nie wcześniejszą od początku. Umowa terminowa i zakończenie bezterminowej wymagają daty końca.');
    }
    payload.contract_term = term;
    payload.contract_start_date = start;
    payload.contract_end_date = ending ? end : null;
  }

  const path = text(body.path);
  if (path) {
    if (!PATH.test(path)) fail('Nieprawidłowy plik dokumentu. Dodaj go ponownie.');
    // Tylko świeżo wysłany plik: plik innego dokumentu nie może zostać podpięty drugi raz.
    const { count } = await createSupabaseAdminClient().from('external_invoices').select('id', { count: 'exact', head: true }).eq('file_url', path);
    if ((count ?? 0) > 0) fail('Ten plik należy już do innego dokumentu. Dodaj plik ponownie.');
    payload.file_url = path;
  } else if (existing && body.removeFile === true) {
    payload.file_url = null;
  }
  if (existing && !text(data.seller_account_ref) && existing.seller_account_ref) payload.seller_account_ref = null;

  const duplicates = await findExternalDuplicates(ctx.supabase, {
    companyId: company.id, sellerNip, sellerName, number, date: day, gross, currency, excludeId: existing ? text(existing.id) : null,
  });
  if (body.allowDuplicate !== true && duplicates.some(isBlockingDuplicate)) {
    return { saved: false, duplicates };
  }

  const { data: row, error } = existing
    ? await ctx.supabase.from('external_invoices').update(payload).eq('id', text(existing.id)).select('id').single()
    : await ctx.supabase.from('external_invoices').insert(payload).select('id').single();
  if (error || !row) {
    const code = String(error?.code || '');
    const message = String(error?.message || '');
    if (code === '42501' && /zamknięty/i.test(message)) fail(message, 409);
    if (['PGRST204', '42703'].includes(code) && /bank_debit_amount_pln/i.test(message)) {
      fail('Kwota pobrana z konta wymaga aktualizacji bazy. Dokument nie został zapisany — usuń kwotę albo poproś o wdrożenie migracji.', 503);
    }
    if (['PGRST204', '42703'].includes(code) && /contract_(term|start_date|end_date)/i.test(message)) {
      fail('Zakres umów wymaga wdrożenia aktualizacji bazy. Dokument nie został zapisany.', 503);
    }
    if (code === '42501') fail(existing ? 'Brak uprawnień do zmiany dokumentu w tej działalności.' : 'Brak uprawnień do dodania dokumentu w tej działalności.', 403);
    console.error('[native finance external] save', code || 'error');
    fail('Nie udało się zapisać dokumentu.', 500);
  }
  // Zastąpiony albo usunięty plik edytowanego dokumentu.
  const oldFile = existing ? text(existing.file_url) : '';
  if (oldFile && 'file_url' in payload && payload.file_url !== oldFile) {
    await createSupabaseAdminClient().storage.from(BUCKET).remove([oldFile]).catch(() => undefined);
  }
  if (existing) {
    return { saved: true, id: text((row as Row).id), companyId: company.id, invoiceDate: day, message: 'Zmiany w dokumencie zapisane.', duplicates };
  }
  return {
    saved: true,
    id: text((row as Row).id),
    companyId: company.id,
    invoiceDate: day,
    message: duplicates.length ? 'Dokument dodany mimo możliwego duplikatu — sprawdź listę dokumentów.' : 'Dokument został dodany.',
    duplicates,
  };
}
