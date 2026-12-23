/*
 * Kopiowanie kalkulacji do innego eventu albo zapytania (u540) — część bez zależności: tekst wyszukiwania, lista miejsc
 * docelowych, wynik kopii i komunikat błędu. Te same funkcje w CRM (`CopyCalculationModal`), na serwerze dla Maca
 * i tabletu (`src/lib/native/calculationCopy.ts`). Test: `tests/calculation-copy.test.mts`.
 */

export type CopyTargetKind = 'event' | 'inquiry';
export type CopyTargetFilter = 'all' | CopyTargetKind;

/** Event albo zapytanie, do którego można skopiować kalkulację; `detail` — data, miejsce / etap, status. */
export type CalculationCopyTarget = { kind: CopyTargetKind; id: string; name: string; detail: string };

/** Wynik kopii: nowa kalkulacja, jej właściciel i wartość (jak suma na liście kalkulacji). */
export type CopiedCalculation = {
  calculationId: string;
  name: string;
  eventId: string | null;
  inquiryId: string | null;
  itemsCount: number;
  total: number;
};

type Row = Record<string, unknown>;

/** Najwięcej pozycji każdego rodzaju na liście (najnowsze; dalsze — przez wyszukiwanie). */
export const COPY_TARGET_LIMIT = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export const isCopyTargetKind = (value: unknown): value is CopyTargetKind => value === 'event' || value === 'inquiry';
export const copyTargetFilter = (value: unknown): CopyTargetFilter => (isCopyTargetKind(value) ? value : 'all');

/**
 * Wpisany tekst do wyszukiwania: bez znaków, które w filtrze PostgREST rozdzielają warunki lub działają jak wzorzec
 * (`,` `(` `)` `"` `\` `%` `_` `*` `:`), z pojedynczymi spacjami, najwyżej 80 znaków.
 */
export function copySearchText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[,()"\\%_*:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
}

/** Warunek `ilike` do `or(...)`: wartość w cudzysłowie (spacje, kropki), tekst już po `copySearchText`. */
export const copyIlike = (column: string, search: string) => `${column}.ilike."%${search}%"`;

const dayFormat = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' });

/** „24.12.2026” z daty eventu (`timestamptz`) albo terminu zapytania (`YYYY-MM-DD`, `YYYY-MM-DDTHH:MM`); inny tekst — jak wpisany. */
export function copyDate(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|T\d{2}:\d{2}(?::\d{2})?$)/.exec(raw);
  if (day) return `${day[3]}.${day[2]}.${day[1]}`;
  const date = new Date(raw);
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw) && !Number.isNaN(date.getTime())) return dayFormat.format(date);
  return raw.slice(0, 40);
}

const one = (value: unknown): Row | null => (Array.isArray(value) ? (value[0] as Row) ?? null : (value as Row) ?? null);

/**
 * Lista miejsc docelowych: najpierw zapytania (najnowsze), potem eventy (od najpóźniejszej daty), bez bieżącego eventu /
 * zapytania i bez powtórzeń. `titleLabel` — nazwa zapytania jak w lejku, `stageLabel` — etap zapytania, `statusLabel` — status eventu.
 */
export function copyTargetList(
  events: Row[],
  inquiries: Row[],
  options: {
    excludeEventId?: string | null;
    excludeInquiryId?: string | null;
    titleLabel: (value: string) => string;
    stageLabel: (value: string) => string;
    statusLabel: (value: string) => string;
  },
): CalculationCopyTarget[] {
  const seen = new Set<string>();
  const list: CalculationCopyTarget[] = [];
  const add = (target: CalculationCopyTarget) => {
    const key = `${target.kind}:${target.id}`;
    if (seen.has(key) || !UUID.test(target.id)) return;
    seen.add(key);
    list.push(target);
  };
  for (const row of inquiries) {
    const id = text(row.id);
    if (!id || id === options.excludeInquiryId) continue;
    const organization = one(row.organization);
    const contact = one(row.contact);
    const client = text(organization?.alias) || text(organization?.name) || text(contact?.full_name);
    const stage = text(row.inquiry_stage);
    const termin = copyDate(row.termin);
    add({
      kind: 'inquiry',
      id,
      name: options.titleLabel(text(row.title)) || 'Zapytanie',
      detail: [client, termin ? `termin ${termin}` : '', stage ? options.stageLabel(stage) : ''].filter(Boolean).join(' · '),
    });
  }
  for (const row of events) {
    const id = text(row.id);
    if (!id || id === options.excludeEventId) continue;
    const status = text(row.status);
    add({
      kind: 'event',
      id,
      name: text(row.name) || 'Event',
      detail: [copyDate(row.event_date), text(row.location), status ? options.statusLabel(status) : ''].filter(Boolean).join(' · '),
    });
  }
  return list;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Odpowiedź `copy_calculation_to` ({ calculation, items }) → nowa kalkulacja z liczbą pozycji i sumą netto. */
export function copiedCalculation(reply: unknown): CopiedCalculation {
  const data = (reply && typeof reply === 'object' ? reply : {}) as Row;
  const calculation = (data.calculation && typeof data.calculation === 'object' ? data.calculation : {}) as Row;
  const items = (Array.isArray(data.items) ? data.items : []) as Row[];
  const id = text(calculation.id);
  if (!UUID.test(id)) throw new Error('Nie udało się skopiować kalkulacji.');
  return {
    calculationId: id,
    name: text(calculation.name) || 'Kalkulacja',
    eventId: text(calculation.event_id) || null,
    inquiryId: text(calculation.inquiry_id) || null,
    itemsCount: items.length,
    total: round2(items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0) * Number(item.days || 1), 0)),
  };
}

/** Komunikat dla pracownika: brak uprawnień w miejscu docelowym, nasze komunikaty z bazy, inne — ogólny. */
export function copyFailureMessage(error: unknown): string {
  const value = (error && typeof error === 'object' ? error : {}) as { code?: unknown; message?: unknown };
  const code = typeof value.code === 'string' ? value.code : '';
  const message = typeof value.message === 'string' ? value.message : '';
  if (code === '42501' || /row-level security|permission denied/i.test(message)) {
    return 'Nie masz uprawnień do dodania kalkulacji w wybranym evencie lub zapytaniu.';
  }
  if (code === '23505') return 'Ta kopia już istnieje — odśwież listę kalkulacji.';
  if ((code === 'P0002' || code === '22023') && message) return message;
  return 'Nie udało się skopiować kalkulacji.';
}

/** Komunikat po kopii — nazwa miejsca docelowego jak na liście. */
export const copySuccessMessage = (target: Pick<CalculationCopyTarget, 'kind' | 'name'>) =>
  `Skopiowano kalkulację do ${target.kind === 'event' ? 'eventu' : 'zapytania'} „${target.name}”.`;
