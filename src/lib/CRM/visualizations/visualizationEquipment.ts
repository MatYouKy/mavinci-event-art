/*
 * Lista sprzętu z wizualizacji (u538): zapisywana przy „Przelicz” w `visualizations.build.equipment` — sprzęt z magazynu
 * i liczba sztuk w zakresie wizualizacji (nazwa, obiekt, części sali). Z niej event pobiera sprzęt do zakładki Sprzęt
 * (checklista), a kalkulacja — pozycje z magazynu z ceną wynajmu. Bez importów serwerowych (testy, przeglądarka, serwer).
 */

export interface VisualizationEquipmentLine {
  equipmentId: string;
  name: string;
  count: number;
  /** Sztuk w magazynie w chwili przeliczenia (`null` — bez stanu). */
  owned: number | null;
}

export interface VisualizationEquipmentScope {
  name: string;
  location: string | null;
  /** Części sali z rzutu (puste — cały rzut albo sala z wymiarów). */
  parts: string[];
}

/** Zapis w `build.equipment`. */
export interface VisualizationEquipmentList {
  revision: number;
  builtAt: string;
  scope: VisualizationEquipmentScope;
  items: VisualizationEquipmentLine[];
}

/** Wizualizacja przypięta do eventu / zapytania z listą sprzętu z ostatniego przeliczenia. */
export interface VisualizationEquipmentSource {
  id: string;
  name: string;
  scope: VisualizationEquipmentScope;
  builtAt: string | null;
  /** Lista z ostatniego przeliczenia odpowiada obecnej scenie (po przeliczeniu nikt jej nie zmienił). */
  fresh: boolean;
  /** Jak przypięta: wprost do eventu / zapytania albo przez ofertę. */
  via: 'event' | 'offer' | 'inquiry';
  items: VisualizationEquipmentLine[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));

/** Lista do zapisu przy przeliczeniu (z `sceneEquipmentCounts`): tylko sprzęt z magazynu, sztuki > 0, po nazwie. */
export function visualizationEquipmentList(
  counts: { equipmentId: string; name: string; count: number; owned: number | null }[],
  scope: VisualizationEquipmentScope, revision: number, builtAt: string,
): VisualizationEquipmentList {
  const items = counts
    .filter((line) => UUID.test(line.equipmentId) && Number.isFinite(line.count) && line.count > 0)
    .map((line) => ({ equipmentId: line.equipmentId, name: line.name, count: Math.round(line.count), owned: line.owned ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return { revision, builtAt, scope, items };
}

/**
 * Lista sprzętu z zapisu przeliczenia: `build.equipment` (od u538), a w starszych przeliczeniach — tabela „Magazyn”
 * z wizualizatora (`build.summary.magazyn`: `id_sprzetu`, `uzyte`, `nazwa_w_crm`, `w_magazynie`).
 */
export function equipmentFromBuild(build: unknown): VisualizationEquipmentLine[] {
  const b = (build && typeof build === 'object' ? build : {}) as Record<string, any>;
  const saved = b.equipment && typeof b.equipment === 'object' && Array.isArray(b.equipment.items) ? b.equipment.items : null;
  const rows: VisualizationEquipmentLine[] = saved
    ? saved.map((row: Record<string, unknown>) => ({
      equipmentId: text(row.equipmentId), name: text(row.name) || 'Sprzęt', count: Number(row.count),
      owned: row.owned == null ? null : Number(row.owned),
    }))
    : (Array.isArray(b.summary?.magazyn) ? b.summary.magazyn : []).map((row: Record<string, unknown>) => ({
      equipmentId: text(row.id_sprzetu), name: text(row.nazwa_w_crm) || text(row.sprzet) || 'Sprzęt', count: Number(row.uzyte),
      owned: row.w_magazynie == null ? null : Number(row.w_magazynie),
    }));
  // Ten sam sprzęt dwa razy (starsza tabela) — razem.
  const merged = new Map<string, VisualizationEquipmentLine>();
  for (const row of rows) {
    if (!UUID.test(row.equipmentId) || !Number.isFinite(row.count) || row.count <= 0) continue;
    const known = merged.get(row.equipmentId);
    merged.set(row.equipmentId, known ? { ...known, count: known.count + Math.round(row.count) } : { ...row, count: Math.round(row.count) });
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/** Zakres z zapisu przeliczenia, a bez niego — z wiersza wizualizacji. */
export function scopeFromBuild(build: unknown, fallback: VisualizationEquipmentScope): VisualizationEquipmentScope {
  const scope = (build as Record<string, any> | null)?.equipment?.scope;
  if (!scope || typeof scope !== 'object') return fallback;
  return {
    name: text(scope.name) || fallback.name,
    location: scope.location == null ? fallback.location : text(scope.location),
    parts: Array.isArray(scope.parts) ? scope.parts.map(text).filter(Boolean) : fallback.parts,
  };
}

/** „Sala Residence · cz. 1, cz. 2” — zakres do podpisu. */
export function scopeLabel(scope: VisualizationEquipmentScope): string {
  return [scope.location, scope.parts.length ? scope.parts.join(', ') : null].filter(Boolean).join(' · ');
}

/**
 * Sprzęt z kilku wizualizacji razem (np. dwie sale tego samego eventu) — sztuki się sumują; nazwa z pierwszej listy.
 * `from` — nazwy wizualizacji, z których jest pozycja (do notatki).
 */
export function mergeVisualizationEquipment(sources: Pick<VisualizationEquipmentSource, 'name' | 'items'>[]) {
  const merged = new Map<string, VisualizationEquipmentLine & { from: string[] }>();
  for (const source of sources) {
    for (const line of source.items) {
      const known = merged.get(line.equipmentId);
      if (known) {
        known.count += line.count;
        if (!known.from.includes(source.name)) known.from.push(source.name);
      } else {
        merged.set(line.equipmentId, { ...line, from: [source.name] });
      }
    }
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/**
 * Ilość w kalkulacji po dodaniu sprzętu z wizualizacji: pozycja, która już jest, dostaje tyle sztuk, ile wymaga wizualizacja
 * (nie mniej niż już ma — ponowne „Dodaj z wizualizacji” nie dubluje), brakująca — sztuki z wizualizacji.
 */
export const calculationQuantity = (current: number | null, needed: number) => (current == null ? needed : Math.max(current, needed));
