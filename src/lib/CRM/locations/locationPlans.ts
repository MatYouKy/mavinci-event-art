/*
 * Rzuty obiektu w lokalizacji (`location_plans`, migracja 20261212180000, `docs/wizualizator.md` → „Rzuty obiektu”):
 * plik od hotelu albo architekta (DXF, DWG, wektorowy PDF) przetworzony przez wizualizator na serwerze — części sal
 * (warstwa CZESCI_SAL) z nazwą, wysokością, polem i obrysem, ściany przesuwne między nimi, podgląd PNG. Części są
 * dopasowane do sal lokalizacji po nazwie. Ten sam moduł w CRM, na serwerze (i w telefonie — później).
 */

export const LOCATION_PLAN_BUCKET = 'location-plans';
export const LOCATION_PLAN_EXTENSIONS = ['.dxf', '.dwg', '.pdf'];
export const LOCATION_PLAN_MAX_MB = 100;
/** PDF bez opisanych wymiarów: skala rysunku N (dla 1:N) podana przy wgrywaniu. */
export const LOCATION_PLAN_SCALE_MIN = 5;
export const LOCATION_PLAN_SCALE_MAX = 5000;

/** Skala z pola „1:…” — liczba N albo zapis „1:N”; `null`, gdy nie da się odczytać albo poza zakresem. */
export function locationPlanScale(value: unknown): number | null {
  const text = String(value ?? '').replace(/\s+/g, '').replace(',', '.');
  const match = /^(?:1:)?(\d+(?:\.\d+)?)$/.exec(text);
  if (!match) return null;
  const scale = Number(match[1]);
  return scale >= LOCATION_PLAN_SCALE_MIN && scale <= LOCATION_PLAN_SCALE_MAX ? scale : null;
}

export const LOCATION_PLAN_HINT =
  'DXF, DWG albo PDF z programu CAD (nie skan), do 100 MB; PDF bez opisanych wymiarów — podasz skalę rysunku. Części sal '
  + 'na warstwie CZESCI_SAL (obrys i nazwa jak sala w CRM) pozwalają łączyć sale w wizualizacji.';

export interface LocationPlanPart {
  name: string;
  heightM: number | null;
  areaM2: number;
  outline: [number, number][];
  /** Sala lokalizacji o tej samej nazwie (`locations.rooms[].id`), `null` — brak dopasowania. */
  roomId: string | null;
}

export interface LocationPlan {
  id: string;
  locationId: string;
  name: string;
  sourceName: string;
  sourcePath: string;
  dxfPath: string | null;
  previewPath: string;
  roomIds: string[];
  parts: LocationPlanPart[];
  /** Ściana przesuwna (warstwa) → dwie części, które rozdziela. */
  partitions: Record<string, [string, string]>;
  /** Wymiary rysunku w metrach. */
  sizeM: [number, number] | null;
  warnings: string[];
  updatedAt: string | null;
}

/** Nazwa do porównań: bez wielkości liter, polskich znaków i podwójnych spacji („Nautica 1” = „nautica  1”). */
export function planNameKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Części rzutu → sale lokalizacji po nazwie. */
export function matchPlanRooms(partNames: string[], rooms: { id: string; name: string }[]): Record<string, string | null> {
  const byName = new Map(rooms.map((room) => [planNameKey(room.name || ''), room.id]));
  return Object.fromEntries(partNames.map((name) => [name, byName.get(planNameKey(name)) ?? null]));
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Rzut z wiersza `location_plans` (raport w kluczach wizualizatora: `czesci`, `sciany_przesuwne`, `sala`). */
export function locationPlanFromRow(row: Record<string, unknown> | null | undefined, rooms: { id: string; name: string }[] = []): LocationPlan | null {
  if (!row || typeof row.id !== 'string') return null;
  const report = (row.report && typeof row.report === 'object' ? row.report : {}) as Record<string, unknown>;
  const rawParts = Array.isArray(report.czesci) ? (report.czesci as Record<string, unknown>[]) : [];
  const names = rawParts.map((part) => text(part.nazwa)).filter(Boolean);
  const matched = matchPlanRooms(names, rooms);
  const parts: LocationPlanPart[] = rawParts.flatMap((part) => {
    const name = text(part.nazwa);
    if (!name) return [];
    const outline = Array.isArray(part.obrys)
      ? (part.obrys as unknown[]).flatMap((p) => (Array.isArray(p) && p.length >= 2 && num(p[0]) != null && num(p[1]) != null
        ? [[p[0] as number, p[1] as number] as [number, number]] : []))
      : [];
    return [{ name, heightM: num(part.wysokosc_m), areaM2: num(part.pole_m2) ?? 0, outline, roomId: matched[name] ?? null }];
  });
  const partitions: Record<string, [string, string]> = {};
  for (const [layer, pair] of Object.entries((report.sciany_przesuwne || {}) as Record<string, unknown>)) {
    if (Array.isArray(pair) && pair.length === 2) partitions[layer] = [String(pair[0]), String(pair[1])];
  }
  const sala = (report.sala && typeof report.sala === 'object' ? report.sala : {}) as Record<string, unknown>;
  const size = Array.isArray(sala.zakres_m) && sala.zakres_m.length === 2 ? (sala.zakres_m as number[]) : null;
  return {
    id: row.id,
    locationId: text(row.location_id),
    name: text(row.name),
    sourceName: text(row.source_name),
    sourcePath: text(row.source_path),
    dxfPath: text(row.dxf_path) || null,
    previewPath: text(row.preview_path),
    roomIds: Array.isArray(row.room_ids) ? (row.room_ids as unknown[]).filter((id): id is string => typeof id === 'string') : [],
    parts,
    partitions,
    sizeM: size && num(size[0]) != null && num(size[1]) != null ? [size[0], size[1]] : null,
    warnings: Array.isArray(report.ostrzezenia) ? (report.ostrzezenia as unknown[]).filter((w): w is string => typeof w === 'string') : [],
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export function locationPlanExtensionOk(name: string): boolean {
  const lower = name.toLowerCase();
  return LOCATION_PLAN_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Nazwa rzutu z części („Nautica 1, Nautica 2, Nautica 3 i Concordia”) albo z nazwy pliku. */
export function defaultPlanName(partNames: string[], sourceName: string): string {
  if (partNames.length === 1) return partNames[0];
  if (partNames.length > 1) return `${partNames.slice(0, -1).join(', ')} i ${partNames[partNames.length - 1]}`.slice(0, 200);
  return sourceName.replace(/\.[^.]+$/, '').slice(0, 200) || 'Rzut';
}

const metres = (value: number) => value.toFixed(2).replace('.', ',');
/** Opis rzutu jednym wierszem: wymiary rysunku i części. */
export function locationPlanSummary(plan: LocationPlan): string {
  const size = plan.sizeM ? `${metres(plan.sizeM[0])} × ${metres(plan.sizeM[1])} m` : '';
  const parts = plan.parts.length ? `części sal: ${plan.parts.map((p) => p.name).join(', ')}` : 'bez części sal';
  return [size, parts].filter(Boolean).join(' · ');
}
