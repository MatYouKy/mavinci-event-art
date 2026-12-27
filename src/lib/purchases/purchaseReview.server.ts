import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { PurchaseScanError, readPurchaseDocument } from './purchaseScan.server';
import { PurchaseError, purchaseAccess } from './purchases.server';
import type { PurchaseDocument, PurchaseKsefCandidate, PurchaseReading, PurchaseReviewInfo } from './purchaseShared';

/*
 * Weryfikacja zakupów pracowników (u570, `docs/purchases.md`): dokument zakupu trafia do faktur spoza KSeF dopiero po
 * akceptacji osoby zatwierdzającej działalność (administrator — wszędzie). Do tego czasu jest „Do weryfikacji” i nie liczy
 * się w kosztach (migracja 20261227180000 — stan „anulowany” do akceptacji). Gdy pracownik zaznaczył „faktura w KSeF”,
 * zatwierdzający wiąże zakup z fakturą z KSeF (koszt liczy się z niej) albo, gdy jej nie ma, akceptuje jako dokument spoza KSeF.
 * Odczyt plików i zapis decyzji — kontem serwisowym, zawsze po sprawdzeniu prawa zatwierdzania w działalności dokumentu.
 */

type Client = SupabaseClient;
type Row = Record<string, any>;

const BUCKET = 'external-invoices';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AI_LIMIT = 10 * 1024 * 1024;
const REVIEW_FIELDS = 'id, my_company_id, purchased_by, document_kind, seller_name, seller_nip, invoice_number, invoice_date, label, amount_net, amount_gross, currency, payment_method, file_url, purchase_review, purchase_payment_status, purchase_ksef_declared, purchase_ksef_invoice_id, purchase_review_note, purchase_reviewed_at, purchase_reviewed_by';

const fail = (message: string, status = 400): never => { throw new PurchaseError(message, status); };
const pending = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === '42703' || /purchase_review/.test(error.message || '')));
const PENDING_MIGRATION = 'Weryfikacja zakupów będzie dostępna po wdrożeniu migracji 20261227180000 (purchase_review).';

const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
const normalNumber = (value: unknown) => String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Pola weryfikacji dołożone do dokumentów miesiąca (funkcja bazy `purchase_month` ich nie zwraca). */
export async function withPurchaseReview(documents: PurchaseDocument[]): Promise<PurchaseDocument[]> {
  if (!documents.length) return documents;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('external_invoices')
    .select('id, purchase_review, purchase_payment_status, purchase_ksef_declared, purchase_ksef_invoice_id, purchase_review_note')
    .in('id', documents.map((document) => document.id));
  if (error) return documents;
  const rows = new Map(((data || []) as Row[]).map((row) => [String(row.id), row]));
  const ksefIds = Array.from(new Set(((data || []) as Row[]).map((row) => row.purchase_ksef_invoice_id).filter(Boolean)));
  const ksef = new Map<string, Row>();
  if (ksefIds.length) {
    const { data: invoices } = await admin.from('ksef_invoices').select('id, invoice_number, seller_name, gross_amount, issue_date').in('id', ksefIds);
    for (const invoice of (invoices || []) as Row[]) ksef.set(String(invoice.id), invoice);
  }
  return documents.map((document) => {
    const row = rows.get(document.id);
    if (!row) return document;
    const linked = row.purchase_ksef_invoice_id ? ksef.get(String(row.purchase_ksef_invoice_id)) : null;
    return {
      ...document,
      // Do akceptacji baza trzyma stan „anulowany” — aplikacje pokazują zamierzony stan płatności.
      payment_status: row.purchase_review && row.purchase_review !== 'accepted' ? String(row.purchase_payment_status || document.payment_status) : document.payment_status,
      review: row.purchase_review ?? 'accepted',
      ksef_declared: row.purchase_ksef_declared === true,
      review_note: row.purchase_review_note ?? null,
      ksef_invoice: linked ? {
        id: String(linked.id), number: String(linked.invoice_number || ''), seller: String(linked.seller_name || ''),
        gross: linked.gross_amount == null ? null : Number(linked.gross_amount), date: linked.issue_date ?? null,
      } : null,
    };
  });
}

/** Zapis zaznaczenia „faktura w KSeF” przez autora zakupu (po zapisie dokumentu funkcją `purchase_save`). */
export async function savePurchaseKsefFlag(client: Client, documentId: string, declared: boolean) {
  const access = await purchaseAccess(client);
  if (!access.employee_id || !UUID.test(documentId)) return;
  const { error } = await createSupabaseAdminClient().from('external_invoices')
    .update({ purchase_ksef_declared: declared }).eq('id', documentId).eq('purchased_by', access.employee_id);
  if (error && !pending(error)) console.error('[purchases] ksef flag', error.message);
}

/** Dokument do weryfikacji — tylko dla zatwierdzającego działalność dokumentu. */
async function reviewRow(client: Client, id: unknown): Promise<{ row: Row; reviewer: string }> {
  if (typeof id !== 'string' || !UUID.test(id)) fail('Nieprawidłowy identyfikator dokumentu.');
  const access = await purchaseAccess(client);
  if (!access.employee_id) fail('Zaloguj się kontem pracownika CRM.', 403);
  const { data, error } = await createSupabaseAdminClient().from('external_invoices').select(REVIEW_FIELDS).eq('id', id as string).maybeSingle();
  if (pending(error)) fail(PENDING_MIGRATION, 503);
  if (error) fail('Nie udało się wczytać dokumentu.', 500);
  const row = data as Row | null;
  if (!row || !row.purchased_by) fail('Nie znaleziono zakupu.', 404);
  if (!access.approve_companies.some((company) => company.id === row!.my_company_id)) fail('Zakupy tej działalności weryfikuje osoba z finansów tej działalności.', 403);
  return { row: row!, reviewer: access.employee_id! };
}

/** Faktury otrzymane z KSeF, które mogą być tym zakupem: ta sama działalność, ±60 dni, ten sam NIP, numer albo kwota. */
async function ksefCandidates(row: Row): Promise<PurchaseKsefCandidate[]> {
  const date = row.invoice_date ? new Date(`${row.invoice_date}T12:00:00Z`) : new Date();
  const from = new Date(date.getTime() - 60 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(date.getTime() + 60 * 86_400_000).toISOString().slice(0, 10);
  const { data } = await createSupabaseAdminClient().from('ksef_invoices')
    .select('id, invoice_number, seller_name, seller_nip, gross_amount, currency, issue_date, ksef_reference_number')
    .eq('my_company_id', row.my_company_id).eq('invoice_type', 'received').gte('issue_date', from).lte('issue_date', to).limit(500);
  const nip = digits(row.seller_nip);
  const number = normalNumber(row.invoice_number);
  const gross = row.amount_gross == null ? null : Number(row.amount_gross);
  return ((data || []) as Row[]).map((invoice) => {
    const reasons: string[] = [];
    if (nip && digits(invoice.seller_nip) === nip) reasons.push('NIP');
    if (number && normalNumber(invoice.invoice_number) === number) reasons.push('numer');
    if (gross != null && invoice.gross_amount != null && Math.abs(Number(invoice.gross_amount) - gross) < 0.02) reasons.push('kwota');
    return { invoice, reasons };
  }).filter((item) => item.reasons.length > 0)
    .sort((a, b) => b.reasons.length - a.reasons.length)
    .slice(0, 10)
    .map(({ invoice, reasons }) => ({
      id: String(invoice.id), number: String(invoice.invoice_number || ''), seller: String(invoice.seller_name || ''), nip: invoice.seller_nip ?? null,
      gross: invoice.gross_amount == null ? null : Number(invoice.gross_amount), currency: String(invoice.currency || 'PLN'),
      date: invoice.issue_date ?? null, reference: invoice.ksef_reference_number ?? null, reasons,
    }));
}

/** Okno weryfikacji: dane dokumentu, podgląd pliku (10 minut) i faktury z KSeF do powiązania. */
export async function purchaseReviewInfo(client: Client, id: unknown): Promise<PurchaseReviewInfo> {
  const { row } = await reviewRow(client, id);
  let file: PurchaseReviewInfo['file'] = null;
  if (row.file_url) {
    const extension = String(row.file_url).split('.').pop() || 'pdf';
    const { data } = await createSupabaseAdminClient().storage.from(BUCKET).createSignedUrl(String(row.file_url), 600);
    if (data?.signedUrl) file = { url: data.signedUrl, mime: extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg' };
  }
  return {
    id: String(row.id), review: row.purchase_review ?? 'accepted', ksefDeclared: row.purchase_ksef_declared === true, note: row.purchase_review_note ?? null,
    ksefInvoiceId: row.purchase_ksef_invoice_id ?? null,
    fields: {
      kind: String(row.document_kind || 'receipt'), seller_name: row.seller_name ?? '', seller_nip: row.seller_nip ?? '', invoice_number: row.invoice_number ?? '',
      invoice_date: row.invoice_date ?? '', label: row.label ?? '', amount_net: row.amount_net == null ? null : Number(row.amount_net),
      amount_gross: row.amount_gross == null ? null : Number(row.amount_gross), currency: row.currency ?? 'PLN', payment_method: row.payment_method ?? null,
    },
    file,
    ksefCandidates: await ksefCandidates(row),
  };
}

/** Analiza AI zapisanego pliku (te same zasady co przy dodawaniu zakupu). */
export async function purchaseReviewAnalyze(client: Client, id: unknown): Promise<{ reading: PurchaseReading | null; readingError: string | null }> {
  const { row } = await reviewRow(client, id);
  if (!row.file_url) return { reading: null, readingError: 'Dokument nie ma pliku.' };
  const admin = createSupabaseAdminClient();
  const { data: blob, error } = await admin.storage.from(BUCKET).download(String(row.file_url));
  if (error || !blob) return { reading: null, readingError: 'Nie udało się pobrać pliku dokumentu.' };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length > AI_LIMIT) return { reading: null, readingError: 'Plik jest za duży do odczytu AI.' };
  const extension = String(row.file_url).split('.').pop() || 'pdf';
  const mime = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
  try {
    const { data: company } = await admin.from('my_companies').select('nip').eq('id', row.my_company_id).maybeSingle();
    return { reading: await readPurchaseDocument(bytes, mime, (company as Row | null)?.nip || null), readingError: null };
  } catch (failure) {
    if (!(failure instanceof PurchaseScanError)) console.error('[purchases] review reading', failure instanceof Error ? failure.message : 'error');
    return { reading: null, readingError: failure instanceof PurchaseScanError ? failure.message : 'Nie udało się odczytać dokumentu.' };
  }
}

/**
 * Decyzja: `accept` (do faktur spoza KSeF; opcjonalnie z poprawionymi polami), `ksef` (powiązanie z fakturą z KSeF —
 * koszt liczy się z niej), `reject` (z uwagą dla pracownika), `reopen` (z powrotem do weryfikacji).
 */
export async function purchaseReviewDecide(client: Client, body: Row) {
  const { row, reviewer } = await reviewRow(client, body.id);
  const action = String(body.action || '');
  const now = new Date().toISOString();
  const patch: Row = { purchase_reviewed_by: reviewer, purchase_reviewed_at: now };
  if (action === 'accept') {
    patch.purchase_review = 'accepted';
    patch.purchase_ksef_invoice_id = null;
    patch.purchase_review_note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 2000) : null;
    const fields = body.fields && typeof body.fields === 'object' ? body.fields as Row : {};
    const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : undefined);
    const amount = (value: unknown) => (value === null || value === '' ? null : Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.round(Number(value) * 100) / 100 : undefined);
    if (text(fields.seller_name, 200)) patch.seller_name = text(fields.seller_name, 200);
    if (fields.seller_nip !== undefined) patch.seller_nip = text(fields.seller_nip, 30) || null;
    if (text(fields.invoice_number, 120)) patch.invoice_number = text(fields.invoice_number, 120);
    if (typeof fields.invoice_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fields.invoice_date)) patch.invoice_date = fields.invoice_date;
    if (fields.label !== undefined) patch.label = text(fields.label, 500) || null;
    const net = amount(fields.amount_net);
    if (net !== undefined) patch.amount_net = net;
    const gross = amount(fields.amount_gross);
    if (gross !== undefined && gross !== null && gross > 0) patch.amount_gross = gross;
  } else if (action === 'ksef') {
    const ksefId = String(body.ksefInvoiceId || '');
    const candidates = await ksefCandidates(row);
    const { data: exact } = UUID.test(ksefId)
      ? await createSupabaseAdminClient().from('ksef_invoices').select('id').eq('id', ksefId).eq('my_company_id', row.my_company_id).eq('invoice_type', 'received').maybeSingle()
      : { data: null };
    if (!exact && !candidates.some((candidate) => candidate.id === ksefId)) fail('Wybierz fakturę otrzymaną z KSeF tej działalności.');
    patch.purchase_review = 'ksef';
    patch.purchase_ksef_invoice_id = ksefId;
    patch.purchase_review_note = null;
  } else if (action === 'reject') {
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    if (!note) fail('Napisz pracownikowi, dlaczego dokument jest odrzucony.');
    patch.purchase_review = 'rejected';
    patch.purchase_ksef_invoice_id = null;
    patch.purchase_review_note = note;
  } else if (action === 'reopen') {
    patch.purchase_review = 'pending';
    patch.purchase_ksef_invoice_id = null;
    patch.purchase_review_note = null;
    patch.purchase_reviewed_by = null;
    patch.purchase_reviewed_at = null;
  } else {
    fail('Nieznana decyzja.');
  }
  const { error } = await createSupabaseAdminClient().from('external_invoices').update(patch).eq('id', row.id);
  if (pending(error)) fail(PENDING_MIGRATION, 503);
  if (error) fail('Nie udało się zapisać decyzji.', 500);
  return { ok: true };
}
