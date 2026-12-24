/**
 * Uzgodnienie wyciągów — „dlaczego powiązane i jaki to rodzaj powiązania” (u545, docs/bank-reconciliation.md).
 *
 * Rodzaje:
 *   - `single`   — 1 do 1: jedna płatność, jeden dokument, kwoty równe;
 *   - `document` — dokument zbiorczy: jeden dokument rozliczony kilkoma płatnościami (np. miesięczna faktura Google Ads);
 *   - `payment`  — płatność zbiorcza: jedna płatność za kilka dokumentów (np. zakupy od kilku sprzedawców na Allegro);
 *   - `mixed`    — oba naraz;
 *   - `partial`  — jeden dokument i jedna płatność, ale jedno z nich rozliczone tylko w części (rata, zaliczka).
 * Wspólne dla CRM (`BankReconciliationPanel`, `BankTransactionDetailsModal`) i Maca (`financeBank.ts` → `allocations[].link`).
 */

export type BankLinkKind = 'single' | 'document' | 'payment' | 'mixed' | 'partial';

export const BANK_LINK_KIND_LABELS: Record<BankLinkKind, string> = {
  single: '1 do 1',
  document: 'dokument zbiorczy',
  payment: 'płatność zbiorcza',
  mixed: 'rozliczenie mieszane',
  partial: 'rozliczenie częściowe',
};

/** Płatność z wyciągu powiązana z dokumentem: kwota w walucie dokumentu (`document_amount`, inaczej `amount`). */
export type BankDocumentPayment = { transactionId: string; date: string | null; amount: number };

export type BankLinkInput = {
  /** Płatność, którą oglądamy. */
  transaction: { id: string; amount: number; currency?: string | null; allocated?: number | null };
  /** Wszystkie dokumenty tej płatności (pozycje „Rozliczenie”). */
  allocations: Array<{ key: string; number?: string | null; amount: number }>;
  /** Dokument, dla którego opisujemy powiązanie. */
  document: { key: string; number?: string | null; due?: number | null; manualPaid?: number | null; currency?: string | null };
  /** Wszystkie płatności z wyciągu tego dokumentu (także ta). */
  payments: BankDocumentPayment[];
  method?: string | null;
};

export type BankLinkExplanation = { kind: BankLinkKind; label: string; summary: string; lines: string[] };

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = (value: number, currency?: string | null) => {
  const code = String(currency || 'PLN').toUpperCase();
  return `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${code === 'PLN' ? 'zł' : code}`;
};

const plDate = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10).split('-').reverse().join('.') : '');

const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;

/** Rodzaj powiązania i zdania „dlaczego powiązane”. */
export function bankLinkExplanation(input: BankLinkInput): BankLinkExplanation {
  const currency = input.transaction.currency || 'PLN';
  const docCurrency = input.document.currency || currency;
  const txAmount = Math.abs(num(input.transaction.amount));
  const allocated = input.transaction.allocated != null ? num(input.transaction.allocated) : sum(input.allocations.map((a) => num(a.amount)));
  const txLeft = Math.max(Math.round((txAmount - allocated) * 100) / 100, 0);
  const payments = [...input.payments].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const bankPaid = sum(payments.map((p) => num(p.amount)));
  const due = Math.abs(num(input.document.due));
  const manual = num(input.document.manualPaid);
  const docLeft = due > 0 ? Math.max(Math.round((due - bankPaid - manual) * 100) / 100, 0) : 0;
  const manyPayments = payments.length > 1;
  const manyDocs = input.allocations.length > 1;
  const kind: BankLinkKind = manyPayments && manyDocs ? 'mixed' : manyPayments ? 'document' : manyDocs ? 'payment'
    : txLeft > 0.009 || docLeft > 0.009 ? 'partial' : 'single';
  const lines: string[] = [];
  const number = input.document.number?.trim() || 'bez numeru';

  if (manyPayments) {
    const parts = payments.map((p) => `${money(num(p.amount), docCurrency)}${p.date ? ` (${plDate(p.date)})` : ''}`);
    const share = due > 0 ? Math.min(Math.round((bankPaid / due) * 100), 100) : null;
    lines.push(`Dokument ${number}${due > 0 ? ` na ${money(due, docCurrency)}` : ''} rozliczony ${payments.length} płatnościami: ${parts.join(' + ')} = ${money(bankPaid, docCurrency)}${share != null ? ` (${share}%)` : ''}.`);
  }
  if (manyDocs) {
    const parts = input.allocations.map((a) => `${a.number?.trim() || 'bez numeru'} ${money(num(a.amount), currency)}`);
    lines.push(`Płatność ${money(txAmount, currency)} rozlicza ${input.allocations.length} dokumenty: ${parts.join(' + ')} = ${money(allocated, currency)}.`);
  }
  if (kind === 'single') lines.push(`Płatność ${money(txAmount, currency)} = dokument ${number} ${money(due || txAmount, docCurrency)}.`);
  if (kind === 'partial' && !manyPayments && !manyDocs) {
    lines.push(`Płatność ${money(txAmount, currency)} przypisana do dokumentu ${number}${due > 0 ? ` na ${money(due, docCurrency)}` : ''}.`);
  }
  if (docLeft > 0.009) lines.push(`Do dokumentu brakuje jeszcze ${money(docLeft, docCurrency)} — czeka na kolejną płatność.`);
  if (txLeft > 0.009) lines.push(`Z płatności zostało ${money(txLeft, currency)} bez dokumentu.`);
  if (manual > 0.009) lines.push(`Dodatkowo oznaczone ręcznie jako zapłacone: ${money(manual, docCurrency)} (bez przelewu z wyciągu).`);
  if (input.method) lines.push(`Powiązanie: ${input.method}.`);

  const label = BANK_LINK_KIND_LABELS[kind];
  const summary = manyPayments
    ? `${label}: ${payments.length} płatności = ${money(bankPaid, docCurrency)}${due > 0 ? ` z ${money(due, docCurrency)}` : ''}`
    : manyDocs
      ? `${label}: ${input.allocations.length} dokumenty${txLeft > 0.009 ? `, zostało ${money(txLeft, currency)}` : ''}`
      : kind === 'partial'
        ? `${label}${docLeft > 0.009 ? `: brakuje ${money(docLeft, docCurrency)}` : txLeft > 0.009 ? `: zostało ${money(txLeft, currency)}` : ''}`
        : label;
  return { kind, label, summary, lines };
}

type MatchRow = {
  bank_transaction_id: string;
  invoice_id: string | null;
  ksef_invoice_id: string | null;
  external_invoice_id: string | null;
  document_source: string;
  amount: number | string;
  document_amount: number | string | null;
  bank_transactions?: { transaction_date: string | null } | Array<{ transaction_date: string | null }> | null;
};

// Klient Supabase (przeglądarka albo serwer z tokenem użytkownika) — typ minimalny, bez importu pakietu.
type Client = { from: (table: string) => any };

/** Płatności z wyciągu dokumentów (klucz `source:id`) — do opisu dokumentu zbiorczego. Błąd → pusta mapa. */
export async function loadBankDocumentPayments(client: Client, documents: Array<{ source: string; id: string | null | undefined }>) {
  const result = new Map<string, BankDocumentPayment[]>();
  const columns: Record<string, string> = { invoice: 'invoice_id', ksef: 'ksef_invoice_id', external: 'external_invoice_id' };
  await Promise.all(Object.entries(columns).map(async ([source, column]) => {
    const ids = [...new Set(documents.filter((d) => d.source === source && d.id).map((d) => String(d.id)))];
    for (let start = 0; start < ids.length; start += 100) {
      const { data, error } = await client.from('bank_transaction_invoice_matches')
        .select('bank_transaction_id,invoice_id,ksef_invoice_id,external_invoice_id,document_source,amount,document_amount,bank_transactions(transaction_date)')
        .in(column, ids.slice(start, start + 100));
      if (error) continue;
      for (const row of (data || []) as MatchRow[]) {
        const id = row.invoice_id || row.ksef_invoice_id || row.external_invoice_id;
        const tx = Array.isArray(row.bank_transactions) ? row.bank_transactions[0] : row.bank_transactions;
        const key = `${source}:${id}`;
        const list = result.get(key) || [];
        list.push({ transactionId: row.bank_transaction_id, date: tx?.transaction_date ?? null, amount: num(row.document_amount ?? row.amount) });
        result.set(key, list);
      }
    }
  }));
  return result;
}
