/*
 * Adresy DMX urządzeń oświetleniowych (u408) — patch do testu oświetlenia w Capture: każde urządzenie ma uniwersum i adres
 * startowy (`params.dmx_universe`, `dmx_address`), zajmuje tyle kanałów, ile ma tryb z karty sprzętu (Wizualizacja → Capture:
 * tryb DMX i liczba kanałów). Lista patchu z nakładaniem się adresów i wyjściem poza 512, adresowanie po kolei (wszystkie
 * albo tylko bez adresu, typ po typie) i lista do skopiowania. Adresy idą do MVR dla Capture (`Addresses`). Mac —
 * `SceneDmx` w `VisualizationDmx.swift` (ten sam algorytm).
 */
import {
  DMX_LIMITS, itemDmx, withItemDmx, type DmxPatch, type SceneCatalogEntry, type SceneItem,
} from './visualizationScene';
import { fixtureUnits } from './visualizationStructures';

/**
 * Tryb i liczba kanałów DMX z karty sprzętu; bez liczby kanałów — liczone jako 1 kanał (`known: false`, do uzupełnienia). `units`
 * (u534) — urządzenia pod jednym adresem startowym (ściana z paneli Matrix: panele kolejno, każdy z kanałami z karty).
 */
export interface DmxFootprint { channels: number; mode: string; known: boolean; units: number }

export function dmxFootprint(entry: SceneCatalogEntry | null, units = 1): DmxFootprint {
  const raw = Number(entry?.capture?.dmx_channels);
  const known = Number.isInteger(raw) && raw >= 1 && raw <= DMX_LIMITS.channels;
  const mode = typeof entry?.capture?.dmx_mode === 'string' && entry.capture.dmx_mode.trim() ? entry.capture.dmx_mode.trim() : 'Standard';
  return { channels: (known ? raw : 1) * units, mode, known, units };
}

/** Adres jak w Capture i na konsolach: „uniwersum.adres” („1.001”). */
export const dmxText = (patch: DmxPatch) => `${patch.universe}.${String(patch.address).padStart(3, '0')}`;

/** Adres bezwzględny (MVR, konsole w trybie ciągłym): (uniwersum − 1) × 512 + adres. */
export const dmxAbsolute = (patch: DmxPatch) => (patch.universe - 1) * DMX_LIMITS.channels + patch.address;

/** Wiersz patchu: urządzenie, typ, tryb i kanały, adres i ostatni kanał, nakładanie się z innymi urządzeniami, wyjście poza 512. */
export interface DmxRow {
  item: SceneItem;
  /** Nazwa typu z karty sprzętu (albo „Urządzenie”). */
  type: string;
  footprint: DmxFootprint;
  patch: DmxPatch | null;
  /** Ostatni kanał urządzenia w uniwersum. */
  last: number | null;
  /** Urządzenie wychodzi poza kanał 512 uniwersum. */
  overflow: boolean;
  /** Id urządzeń, z którymi zachodzą na siebie kanały. */
  conflicts: string[];
}

type EntryOf = (item: SceneItem) => SceneCatalogEntry | null;

/** Patch wszystkich urządzeń oświetleniowych sceny w kolejności sceny. */
export function dmxRows(items: SceneItem[], entryOf: EntryOf): DmxRow[] {
  const rows: DmxRow[] = items.filter((item) => item.kind === 'fixture').map((item) => {
    const entry = entryOf(item);
    const footprint = dmxFootprint(entry, fixtureUnits(item, entry));
    const patch = itemDmx(item);
    const last = patch ? patch.address + footprint.channels - 1 : null;
    return {
      item, type: entry?.name.trim() || 'Urządzenie', footprint, patch, last,
      overflow: last != null && last > DMX_LIMITS.channels, conflicts: [],
    };
  });
  const patched = rows.filter((r) => r.patch);
  for (let i = 0; i < patched.length; i++) {
    for (let k = i + 1; k < patched.length; k++) {
      const a = patched[i];
      const b = patched[k];
      if (a.patch!.universe !== b.patch!.universe) continue;
      if (a.patch!.address <= b.last! && b.patch!.address <= a.last!) {
        a.conflicts.push(b.item.id);
        b.conflicts.push(a.item.id);
      }
    }
  }
  return rows;
}

/** Uniwersa użyte w patchu (rosnąco). */
export const dmxUniverses = (rows: DmxRow[]) => Array.from(new Set(rows.flatMap((r) => (r.patch ? [r.patch.universe] : [])))).sort((a, b) => a - b);

/** Zajęte zakresy kanałów: uniwersum → [pierwszy, ostatni]. */
type Taken = Map<number, [number, number][]>;

/** Pierwsze wolne miejsce na `channels` kanałów od uniwersum `from` (adres 1) — bez dzielenia urządzenia między uniwersa. */
function firstFree(taken: Taken, channels: number, from: number): DmxPatch | null {
  for (let universe = from; universe <= DMX_LIMITS.universes; universe++) {
    const ranges = (taken.get(universe) ?? []).slice().sort((a, b) => a[0] - b[0]);
    let address = 1;
    for (const [first, last] of ranges) {
      if (address + channels - 1 < first) break;
      address = Math.max(address, last + 1);
    }
    if (address + channels - 1 <= DMX_LIMITS.channels) return { universe, address };
  }
  return null;
}

const clashes = (taken: Taken, patch: DmxPatch, channels: number) =>
  (taken.get(patch.universe) ?? []).some(([first, last]) => patch.address <= last && first <= patch.address + channels - 1);

function take(taken: Taken, patch: DmxPatch, channels: number) {
  const list = taken.get(patch.universe) ?? [];
  list.push([patch.address, patch.address + channels - 1]);
  taken.set(patch.universe, list);
}

/**
 * Adresowanie po kolei: `all` — wszystkie urządzenia od 1.001, `missing` — tylko urządzenia bez adresu (i z adresem nakładającym
 * się na inne albo wychodzącym poza 512) w wolne miejsca. Typ po typie (w kolejności pierwszego urządzenia typu w scenie), w typie —
 * w kolejności sceny; urządzenie, które nie mieści się do końca uniwersum, zaczyna następne. Zwraca nową listę elementów i liczbę
 * zaadresowanych (`left` — bez miejsca do uniwersum 256).
 */
export function autoPatch(items: SceneItem[], entryOf: EntryOf, mode: 'all' | 'missing'): { items: SceneItem[]; patched: number; left: number } {
  const rows = dmxRows(items, entryOf);
  const taken: Taken = new Map();
  const todo: DmxRow[] = [];
  // „missing”: adres zostaje, gdy mieści się w uniwersum i nie zachodzi na adres wcześniejszego urządzenia (w kolejności sceny).
  for (const row of rows) {
    if (mode === 'missing' && row.patch && !row.overflow && !clashes(taken, row.patch, row.footprint.channels)) take(taken, row.patch, row.footprint.channels);
    else todo.push(row);
  }
  const order = new Map<string, number>();
  for (const row of rows) {
    const key = row.item.equipmentId ?? `#${row.type}`;
    if (!order.has(key)) order.set(key, order.size);
  }
  const typeOf = (row: DmxRow) => order.get(row.item.equipmentId ?? `#${row.type}`) ?? 0;
  const queue = todo.map((row, index) => ({ row, index })).sort((a, b) => typeOf(a.row) - typeOf(b.row) || a.index - b.index);
  const next = new Map<string, DmxPatch | null>();
  let from = 1;
  let left = 0;
  for (const { row } of queue) {
    const patch = firstFree(taken, row.footprint.channels, mode === 'all' ? from : 1);
    if (!patch) {
      next.set(row.item.id, null);
      left++;
      continue;
    }
    take(taken, patch, row.footprint.channels);
    from = patch.universe;
    next.set(row.item.id, patch);
  }
  const out = items.map((item) => (next.has(item.id) ? { ...item, params: withItemDmx(item.params, next.get(item.id) ?? null) } : item));
  return { items: out, patched: queue.length - left, left };
}

/** Pierwszy wolny adres dla urządzenia `itemId` (od 1.001, z pominięciem adresów pozostałych urządzeń); `null` — brak miejsca. */
export function freePatch(items: SceneItem[], entryOf: EntryOf, itemId: string): DmxPatch | null {
  const rows = dmxRows(items, entryOf);
  const row = rows.find((r) => r.item.id === itemId);
  if (!row) return null;
  const taken: Taken = new Map();
  for (const other of rows) if (other !== row && other.patch) take(taken, other.patch, other.footprint.channels);
  return firstFree(taken, row.footprint.channels, 1);
}

/** Wszystkie urządzenia bez adresów DMX. */
export const clearPatch = (items: SceneItem[]) =>
  items.map((item) => (item.kind === 'fixture' && itemDmx(item) ? { ...item, params: withItemDmx(item.params, null) } : item));

/** Lista patchu do skopiowania (np. do konsoli albo arkusza): kolumny rozdzielone tabulatorem. */
export function dmxPatchText(rows: DmxRow[]): string {
  const lines = ['Urządzenie\tTyp\tTryb\tKanały\tAdres\tDo kanału\tAdres bezwzględny'];
  for (const row of rows) {
    lines.push([
      row.item.name, row.type, row.footprint.mode, row.footprint.known ? String(row.footprint.channels) : '?',
      row.patch ? dmxText(row.patch) : '—', row.patch ? `${row.patch.universe}.${String(row.last).padStart(3, '0')}` : '—',
      row.patch ? String(dmxAbsolute(row.patch)) : '—',
    ].join('\t'));
  }
  return lines.join('\n');
}
