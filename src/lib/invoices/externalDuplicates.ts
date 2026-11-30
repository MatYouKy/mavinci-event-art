import type { SupabaseClient } from '@supabase/supabase-js';
import { externalDocumentKindLabel } from './externalDocumentKinds';

/*
 * Możliwe duplikaty dokumentu spoza KSeF — wspólne dla CRM (formularz „Dodaj dokument spoza KSeF”, klient przeglądarki),
 * aplikacji na Maca (`/bridge/native/v1/finance/external`) i Dysku (koszt dodany plikiem albo skanem z telefonu). Zapytania idą
 * klientem pracownika, więc widać tylko dokumenty, do których ma dostęp (RLS). Porównanie:
 * - numer dokumentu bez spacji, ukośników i myślników, bez wielkości liter („FV 12/11/2026” = „fv12-11-2026”),
 * - wystawca po NIP (bez „PL”, myślników i spacji), a gdy któryś dokument nie ma NIP-u — po nazwie,
 * - kwota brutto (±0,01) w tej samej walucie i data dokumentu (±7 dni).
 * Poziomy: `ksef` — ta sama faktura jest już w KSeF (otrzymana), `exact` — ten sam numer i wystawca albo numer i kwota,
 * `likely` — ten sam wystawca i kwota w bliskiej dacie albo ten sam długi numer. `ksef` i `exact` wymagają świadomego
 * „Zapisz mimo to”; `likely` jest ostrzeżeniem.
 */

export type ExternalDuplicateLevel = 'ksef' | 'exact' | 'likely';

export type ExternalDuplicate = {
  source: 'external' | 'ksef';
  id: string;
  level: ExternalDuplicateLevel;
  reason: string;
  number: string;
  kindLabel: string;
  seller: string | null;
  nip: string | null;
  date: string | null;
  gross: number | null;
  currency: string;
  companyId: string | null;
  /** Nazwa działalności, gdy dokument należy do innej niż sprawdzana. */
  companyName: string | null;
  previewable: boolean;
};

export type ExternalDuplicateInput = {
  companyId?: string | null;
  sellerNip?: string | null;
  sellerName?: string | null;
  number?: string | null;
  date?: string | null;
  gross?: number | string | null;
  currency?: string | null;
  /** Dokument edytowany albo właśnie dodany — bez porównania z samym sobą. */
  excludeId?: string | null;
};

type Row = Record<string, unknown>;

const LEVEL_RANK: Record<ExternalDuplicateLevel, number> = { ksef: 0, exact: 1, likely: 2 };
const MAX_RESULTS = 10;
const QUERY_LIMIT = 200;
const NEAR_DAYS = 7;

/** Duplikat, który wymaga potwierdzenia przed zapisem (ta sama faktura w KSeF albo ten sam numer i wystawca / kwota). */
export function isBlockingDuplicate(duplicate: Pick<ExternalDuplicate, 'level'>): boolean {
  return duplicate.level !== 'likely';
}

/** Numer dokumentu do porównania: same litery i cyfry, wielkie litery. */
export function documentNumberKey(value: unknown): string {
  return String(value ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** NIP / VAT ID do porównania: bez spacji i myślników, polski NIP bez prefiksu „PL”. */
export function taxIdKey(value: unknown): string {
  const key = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^PL\d{10}$/.test(key) ? key.slice(2) : key;
}

function nameKey(value: unknown): string {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('pl-PL').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function sameName(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = shorter === left ? right : left;
  return shorter.length >= 5 && longer.startsWith(`${shorter} `);
}

function amountOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const amount = typeof value === 'number' ? value : Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(amount) && Math.abs(amount) < 1e12 ? Math.round(amount * 100) / 100 : null;
}

function dayOf(value: unknown): string | null {
  const text = String(value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
}

function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysApart(left: string | null, right: string | null): number | null {
  if (!left || !right) return null;
  return Math.round(Math.abs(Date.parse(`${left}T12:00:00Z`) - Date.parse(`${right}T12:00:00Z`)) / 86_400_000);
}

/** Wzorzec `ilike` z kluczem numeru: każdy znak klucza, a między nimi dowolne separatory. */
function numberPattern(key: string): string {
  return `%${Array.from(key).join('%')}%`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function textOrNull(value: unknown): string | null {
  return text(value) || null;
}

function dayWord(days: number): string {
  return days === 1 ? 'dzień' : 'dni';
}

type Probe = {
  numberKey: string;
  nipKey: string;
  nameKey: string;
  gross: number | null;
  currency: string;
  day: string | null;
};

type Candidate = {
  source: 'external' | 'ksef';
  id: string;
  number: string;
  kindLabel: string;
  seller: string | null;
  nip: string | null;
  date: string | null;
  gross: number | null;
  /** Kwota do zapłaty faktury KSeF (np. po korekcie) — porównywana obok kwoty brutto. */
  altGross: number | null;
  currency: string;
  companyId: string | null;
  previewable: boolean;
};

function classify(probe: Probe, candidate: Candidate): { level: ExternalDuplicateLevel; reason: string } | null {
  const candidateNumber = documentNumberKey(candidate.number);
  const sameNumber = probe.numberKey.length > 0 && candidateNumber === probe.numberKey;
  const candidateNip = taxIdKey(candidate.nip);
  const nipSame = Boolean(probe.nipKey && candidateNip && probe.nipKey === candidateNip);
  const nipDifferent = Boolean(probe.nipKey && candidateNip && probe.nipKey !== candidateNip);
  const sameSeller = nipSame || (!nipDifferent && sameName(probe.nameKey, nameKey(candidate.seller)));
  const sameCurrency = probe.currency === (candidate.currency || 'PLN').toUpperCase();
  const sameAmount = probe.gross !== null && sameCurrency && [candidate.gross, candidate.altGross]
    .some((amount) => amount !== null && Math.abs(amount - probe.gross!) <= 0.01);
  const apart = daysApart(probe.day, candidate.date);
  const near = apart !== null && apart <= NEAR_DAYS;
  const nearText = apart === null ? '' : apart === 0 ? ', ta sama data' : `, data różni się o ${apart} ${dayWord(apart)}`;

  if (candidate.source === 'ksef') {
    if (sameNumber && (sameSeller || (sameAmount && !nipDifferent))) {
      return { level: 'ksef', reason: 'Ta faktura jest już w KSeF (otrzymana) — nie dodawaj jej jako dokumentu spoza KSeF.' };
    }
    if (sameSeller && sameAmount && near) return { level: 'likely', reason: `W KSeF jest faktura tego wystawcy na tę samą kwotę${nearText}.` };
    if (sameNumber && !nipDifferent && probe.numberKey.length >= 6) return { level: 'likely', reason: 'Ten sam numer co faktura w KSeF — sprawdź wystawcę.' };
    return null;
  }
  if (sameNumber && sameSeller) return { level: 'exact', reason: 'Ten sam numer dokumentu i ten sam wystawca.' };
  if (sameNumber && sameAmount && !nipDifferent) return { level: 'exact', reason: 'Ten sam numer dokumentu i ta sama kwota.' };
  if (sameSeller && sameAmount && near) return { level: 'likely', reason: `Ten sam wystawca i ta sama kwota${nearText}.` };
  if (sameNumber && !nipDifferent && probe.numberKey.length >= 6) return { level: 'likely', reason: 'Ten sam numer dokumentu — sprawdź wystawcę.' };
  return null;
}

const EXTERNAL_COLUMNS = 'id,document_kind,invoice_number,invoice_date,seller_name,seller_nip,amount_gross,currency,file_url,my_company_id';
const KSEF_COLUMNS = 'id,invoice_number,ksef_reference_number,issue_date,seller_name,seller_nip,gross_amount,amount_to_pay_gross,currency,my_company_id';

function externalCandidate(row: Row): Candidate {
  return {
    source: 'external',
    id: text(row.id),
    number: text(row.invoice_number),
    kindLabel: externalDocumentKindLabel(text(row.document_kind) || null),
    seller: textOrNull(row.seller_name),
    nip: textOrNull(row.seller_nip),
    date: dayOf(row.invoice_date),
    gross: amountOf(row.amount_gross),
    altGross: null,
    currency: (text(row.currency) || 'PLN').toUpperCase(),
    companyId: textOrNull(row.my_company_id),
    previewable: Boolean(text(row.file_url)),
  };
}

function ksefCandidate(row: Row): Candidate {
  return {
    source: 'ksef',
    id: text(row.id),
    number: text(row.invoice_number) || text(row.ksef_reference_number),
    kindLabel: 'Faktura zakupowa (KSeF)',
    seller: textOrNull(row.seller_name),
    nip: textOrNull(row.seller_nip),
    date: dayOf(row.issue_date),
    gross: amountOf(row.gross_amount),
    altGross: amountOf(row.amount_to_pay_gross),
    currency: (text(row.currency) || 'PLN').toUpperCase(),
    companyId: textOrNull(row.my_company_id),
    previewable: true,
  };
}

/**
 * Możliwe duplikaty (najwyżej 10, najpierw KSeF i pewne). Błąd zapytania (np. brak dostępu do KSeF) pomija tylko tę część —
 * sprawdzenie nigdy nie blokuje pracy z powodu awarii.
 */
export async function findExternalDuplicates(client: SupabaseClient, input: ExternalDuplicateInput): Promise<ExternalDuplicate[]> {
  const probe: Probe = {
    numberKey: documentNumberKey(input.number),
    nipKey: taxIdKey(input.sellerNip),
    nameKey: nameKey(input.sellerName),
    gross: amountOf(input.gross),
    currency: (text(input.currency) || 'PLN').toUpperCase(),
    day: dayOf(input.date),
  };
  const byNumber = probe.numberKey.length >= 3;
  const byAmount = probe.gross !== null && probe.day !== null && (probe.nipKey.length > 0 || probe.nameKey.length > 0);
  if (!byNumber && !byAmount) return [];

  const queries: Array<PromiseLike<{ data: unknown; error: unknown }>> = [];
  const kinds: Array<'external' | 'ksef'> = [];
  if (byNumber) {
    const pattern = numberPattern(probe.numberKey);
    queries.push(client.from('external_invoices').select(EXTERNAL_COLUMNS).ilike('invoice_number', pattern)
      .order('invoice_date', { ascending: false }).limit(QUERY_LIMIT));
    kinds.push('external');
    queries.push(client.from('ksef_invoices').select(KSEF_COLUMNS).eq('invoice_type', 'received').ilike('invoice_number', pattern)
      .order('issue_date', { ascending: false }).limit(QUERY_LIMIT));
    kinds.push('ksef');
  }
  if (byAmount) {
    const from = shiftDay(probe.day!, -NEAR_DAYS);
    const to = shiftDay(probe.day!, NEAR_DAYS);
    const low = Math.round((probe.gross! - 0.01) * 100) / 100;
    const high = Math.round((probe.gross! + 0.01) * 100) / 100;
    queries.push(client.from('external_invoices').select(EXTERNAL_COLUMNS).gte('amount_gross', low).lte('amount_gross', high)
      .gte('invoice_date', from).lte('invoice_date', to).limit(QUERY_LIMIT));
    kinds.push('external');
    queries.push(client.from('ksef_invoices').select(KSEF_COLUMNS).eq('invoice_type', 'received')
      .or(`and(gross_amount.gte.${low},gross_amount.lte.${high}),and(amount_to_pay_gross.gte.${low},amount_to_pay_gross.lte.${high})`)
      .gte('issue_date', from).lte('issue_date', to).limit(QUERY_LIMIT));
    kinds.push('ksef');
  }

  const results = await Promise.all(queries.map((query) => Promise.resolve(query).then(
    (result) => result,
    () => ({ data: null, error: true }),
  )));
  const seen = new Set<string>();
  const found: Array<{ item: ExternalDuplicate; distance: number }> = [];
  results.forEach((result, index) => {
    if (result.error || !Array.isArray(result.data)) return;
    for (const row of result.data as Row[]) {
      const candidate = kinds[index] === 'ksef' ? ksefCandidate(row) : externalCandidate(row);
      const key = `${candidate.source}:${candidate.id}`;
      if (!candidate.id || seen.has(key)) continue;
      seen.add(key);
      if (candidate.source === 'external' && input.excludeId && candidate.id === input.excludeId) continue;
      const verdict = classify(probe, candidate);
      if (!verdict) continue;
      found.push({ distance: daysApart(probe.day, candidate.date) ?? 9999, item: {
        source: candidate.source,
        id: candidate.id,
        level: verdict.level,
        reason: verdict.reason,
        number: candidate.number || 'bez numeru',
        kindLabel: candidate.kindLabel,
        seller: candidate.seller,
        nip: candidate.nip,
        date: candidate.date,
        gross: candidate.gross,
        currency: candidate.currency,
        companyId: candidate.companyId,
        companyName: null,
        previewable: candidate.previewable,
      } });
    }
  });
  found.sort((left, right) => LEVEL_RANK[left.item.level] - LEVEL_RANK[right.item.level] || left.distance - right.distance);
  const list = found.slice(0, MAX_RESULTS).map((entry) => entry.item);

  // Dokument w innej działalności — nazwa firmy (często znak, że wybrano złą działalność).
  const others = Array.from(new Set(list.map((item) => item.companyId).filter((id): id is string => Boolean(id) && id !== input.companyId)));
  if (input.companyId && others.length) {
    try {
      const { data } = await client.from('my_companies').select('id,name').in('id', others);
      const names = new Map(((data || []) as Row[]).map((row) => [text(row.id), text(row.name)]));
      for (const item of list) {
        if (item.companyId && item.companyId !== input.companyId) item.companyName = names.get(item.companyId) || 'inna działalność';
      }
    } catch {
      // Nazwa firmy jest tylko podpowiedzią.
    }
  }
  return list;
}

/** Krótki opis duplikatów do komunikatu (np. po dodaniu kosztu z Dysku). */
export function duplicateSummary(list: ExternalDuplicate[]): string {
  const items = list.slice(0, 2).map((item) => {
    const parts = [item.kindLabel.toLowerCase(), item.number, item.seller ? `(${item.seller})` : ''].filter(Boolean);
    return parts.join(' ');
  });
  const more = list.length > 2 ? ` i ${list.length - 2} inne` : '';
  return items.join('; ') + more;
}
