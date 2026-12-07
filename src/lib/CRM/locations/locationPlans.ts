/*
 * Rzuty obiektu w lokalizacji (`location_plans`, migracja 20261212180000, `docs/wizualizator.md` → „Rzuty obiektu”):
 * plik od hotelu albo architekta (DXF, DWG, wektorowy PDF) przetworzony przez wizualizator na serwerze — części sal
 * (warstwa CZESCI_SAL) z nazwą, wysokością, polem i obrysem, ściany przesuwne między nimi, podgląd PNG. Części są
 * dopasowane do sal lokalizacji po nazwie. Ten sam moduł w CRM, na serwerze (i w telefonie — później).
 * Od u412 (migracja 20261212250000) rodzaje: rzut obiektu (`object`, w CRM można na nim narysować sale — podział), rzut
 * sali (`room`, jeden na salę, z obrysem sali) i układ sal (`layout`, sale ustawione obok siebie w CRM) — `roomLayout.ts`.
 */

import { drawingFromRow, type LayoutDrawing, type Rect, type Ring, type RoomDoor, type RoomPassage, type SplitDrawing } from './roomLayout';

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
  'DXF, DWG albo PDF z programu CAD (nie skan), do 100 MB; matryca sali od hotelu w PDF (np. z Worda) — wymiary z opisów '
  + '„…cm”; PDF bez opisanych wymiarów — podasz skalę rysunku. Sale na rzucie obiektu narysujesz w CRM („Podziel na sale”) — '
  + 'albo są w pliku na warstwie CZESCI_SAL (obrys i nazwa jak sala w CRM).';

/** Rodzaj rzutu (u412): z pliku dla obiektu, rzut jednej sali, układ sal złożony w CRM. */
export type LocationPlanKind = 'object' | 'room' | 'layout';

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
  /** Od u412; starszy serwer — zawsze `object`. */
  kind: LocationPlanKind;
  /** Rzut sali (`kind: room`) — sala lokalizacji. */
  roomId: string | null;
  /** Narysowane w CRM: podział rzutu albo obrys sali (`split`), układ sal (`layout`). */
  drawing: SplitDrawing | LayoutDrawing | null;
  name: string;
  sourceName: string;
  sourcePath: string;
  dxfPath: string | null;
  /** DXF z pliku przed podziałem w CRM (kolejny podział liczy się od niego). */
  baseDxfPath: string | null;
  previewPath: string;
  /** Linie rzutu dla edytorów (JSON z wizualizatora). */
  linesPath: string | null;
  roomIds: string[];
  parts: LocationPlanPart[];
  /** Ściana przesuwna (warstwa) → dwie części, które rozdziela. */
  partitions: Record<string, [string, string]>;
  /**
   * Części z pliku (u421): rzut sali z matrycy kilku sal (np. Nautica I–III) ma w `parts` tylko obrys swojej sali, a tu —
   * wszystkie części pliku w tym samym układzie (inne sale korzystają z nich w układzie sal).
   */
  sourceParts: LocationPlanPart[];
  /** Podziały między częściami pliku: warstwa → dwie części (rzut sali — z pliku, nie z obrysu sali). */
  filePartitions: Record<string, [string, string]>;
  /** Położenie podziałów (warstwa → odcinek x1, y1, x2, y2 w metrach). */
  partitionLines: Record<string, Rect>;
  /**
   * Przejścia do innych sal z pliku (matryca: „Ściana przesuwna Concordia”) — `null`: rzut bez tych danych (starszy rzut,
   * DXF architekta), styki w układzie bez ograniczeń.
   */
  passages: { to: string; part: string | null; segment: Rect }[] | null;
  /** Drzwi z podpisem (matryca) — do wyrównania przejść w układzie sal. */
  doors: RoomDoor[];
  /** Wymiary rysunku w metrach. */
  sizeM: [number, number] | null;
  warnings: string[];
  updatedAt: string | null;
}

const ROMAN: Record<string, string> = {
  i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12',
};

/**
 * Nazwa do porównań: bez wielkości liter, polskich znaków i podwójnych spacji („Nautica 1” = „nautica  1”); numer sali
 * zapisany rzymsko na końcu jak arabski („Nautica II” z matrycy = „Nautica 2” w CRM, u421).
 */
export function planNameKey(name: string): string {
  const key = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l')
    .toLowerCase().replace(/\s+/g, ' ').trim();
  const words = key.split(' ');
  const last = words[words.length - 1];
  if (words.length > 1 && ROMAN[last]) words[words.length - 1] = ROMAN[last];
  return words.join(' ');
}

/** Części rzutu → sale lokalizacji po nazwie. */
export function matchPlanRooms(partNames: string[], rooms: { id: string; name: string }[]): Record<string, string | null> {
  const byName = new Map(rooms.map((room) => [planNameKey(room.name || ''), room.id]));
  return Object.fromEntries(partNames.map((name) => [name, byName.get(planNameKey(name)) ?? null]));
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const rectOf = (value: unknown): Rect | null => (Array.isArray(value) && value.length === 4 && value.every((v) => num(v) != null)
  ? [value[0], value[1], value[2], value[3]] as Rect : null);

function partsOf(raw: unknown, rooms: { id: string; name: string }[]): LocationPlanPart[] {
  const rawParts = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  const names = rawParts.map((part) => text(part.nazwa)).filter(Boolean);
  const matched = matchPlanRooms(names, rooms);
  return rawParts.flatMap((part) => {
    const name = text(part.nazwa);
    if (!name) return [];
    const outline = Array.isArray(part.obrys)
      ? (part.obrys as unknown[]).flatMap((p) => (Array.isArray(p) && p.length >= 2 && num(p[0]) != null && num(p[1]) != null
        ? [[p[0] as number, p[1] as number] as [number, number]] : []))
      : [];
    return [{ name, heightM: num(part.wysokosc_m), areaM2: num(part.pole_m2) ?? 0, outline, roomId: matched[name] ?? null }];
  });
}

function pairsOf(raw: unknown): Record<string, [string, string]> {
  const out: Record<string, [string, string]> = {};
  for (const [layer, pair] of Object.entries((raw || {}) as Record<string, unknown>)) {
    if (Array.isArray(pair) && pair.length === 2) out[layer] = [String(pair[0]), String(pair[1])];
  }
  return out;
}

/** Rzut z wiersza `location_plans` (raport w kluczach wizualizatora: `czesci`, `sciany_przesuwne`, `sala`). */
export function locationPlanFromRow(row: Record<string, unknown> | null | undefined, rooms: { id: string; name: string }[] = []): LocationPlan | null {
  if (!row || typeof row.id !== 'string') return null;
  const report = (row.report && typeof row.report === 'object' ? row.report : {}) as Record<string, unknown>;
  const parts = partsOf(report.czesci, rooms);
  const partitions = pairsOf(report.sciany_przesuwne);
  const sourceParts = Array.isArray(report.czesci_pliku) ? partsOf(report.czesci_pliku, rooms) : parts;
  const filePartitions = report.sciany_przesuwne_pliku ? pairsOf(report.sciany_przesuwne_pliku) : partitions;
  const partitionLines: Record<string, Rect> = {};
  for (const [layer, seg] of Object.entries((report.podzialy_odcinki || {}) as Record<string, unknown>)) {
    const r = rectOf(seg);
    if (r) partitionLines[layer] = r;
  }
  const passages = Array.isArray(report.przejscia)
    ? (report.przejscia as Record<string, unknown>[]).flatMap((p) => {
      const segment = rectOf(p?.odcinek);
      return segment ? [{ to: text(p.do), part: text(p.czesc) || null, segment }] : [];
    })
    : null;
  const doors: RoomDoor[] = Array.isArray(report.drzwi)
    ? (report.drzwi as Record<string, unknown>[]).flatMap((d) => {
      const segment = rectOf(d?.odcinek);
      return segment ? [{ label: text(d.opis), segment }] : [];
    })
    : [];
  const sala = (report.sala && typeof report.sala === 'object' ? report.sala : {}) as Record<string, unknown>;
  const size = Array.isArray(sala.zakres_m) && sala.zakres_m.length === 2 ? (sala.zakres_m as number[]) : null;
  const kind: LocationPlanKind = row.kind === 'room' || row.kind === 'layout' ? row.kind : 'object';
  return {
    id: row.id,
    locationId: text(row.location_id),
    kind,
    roomId: kind === 'room' ? text(row.room_id) || null : null,
    drawing: drawingFromRow(row.drawing),
    name: text(row.name),
    sourceName: text(row.source_name),
    sourcePath: text(row.source_path),
    dxfPath: text(row.dxf_path) || null,
    baseDxfPath: text(row.base_dxf_path) || null,
    previewPath: text(row.preview_path),
    linesPath: text(row.lines_path) || null,
    roomIds: Array.isArray(row.room_ids) ? (row.room_ids as unknown[]).filter((id): id is string => typeof id === 'string') : [],
    parts,
    partitions,
    sourceParts,
    filePartitions,
    partitionLines,
    passages,
    doors,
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

/** Odległość punktu od obrysu (m). */
function ringDistance(ring: Ring, x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

/** Sala w układzie sal (u421): z którego rzutu bierze obrys, przejścia i drzwi. */
export interface LayoutRoomSource {
  planId: string;
  /** Sale z jednego pliku (np. matryca Nautica I–III wgrana do kilku sal) — wspólny układ rzutu: w układzie sal razem. */
  group: string;
  /** Część pliku tej sali (nazwa jak w pliku, np. „Nautica II”). */
  partName: string;
  outline: Ring;
  /** Przejścia z obrysu tej części (do innych sal i podziały do sąsiednich części); `undefined` — rzut bez tych danych. */
  passages: RoomPassage[] | undefined;
  doors: RoomDoor[];
  /** Rzut wgrany do tej sali (`false` — z rzutu innej sali z tego samego pliku). */
  own: boolean;
}

/**
 * Rzut sali w układzie sal (CRM, serwer; Mac — `LocationPlansSection.swift`): własny rzut sali, a bez niego — rzut innej sali
 * z tego samego pliku, w którym jest część o nazwie tej sali (matryca Nautica I–III wgrana do Nautica 1 daje też Nautica 2 i 3).
 * Przejścia — tylko leżące na obrysie tej części (do 0,3 m).
 */
export function layoutRoomSource(room: { id: string; name: string }, plans: LocationPlan[]): LayoutRoomSource | null {
  const key = planNameKey(room.name);
  const roomPlans = plans.filter((p) => p.kind === 'room');
  const own = roomPlans.find((p) => p.roomId === room.id);
  const candidates = own ? [own] : roomPlans.filter((p) => p.sourceParts.some((part) => planNameKey(part.name) === key));
  for (const plan of candidates) {
    const part = plan.sourceParts.find((p) => planNameKey(p.name) === key)
      ?? plan.parts.find((p) => planNameKey(p.name) === key) ?? (own ? plan.parts[0] : undefined);
    if (!part || part.outline.length < 3) continue;
    const outline = (own && plan.parts.length === 1 && plan.parts[0].outline.length >= 3 ? plan.parts[0] : part).outline;
    let passages: RoomPassage[] | undefined;
    if (plan.passages) {
      const partKey = planNameKey(part.name);
      passages = plan.passages
        .filter((p) => (p.part ? planNameKey(p.part) === partKey : ringDistance(outline, (p.segment[0] + p.segment[2]) / 2, (p.segment[1] + p.segment[3]) / 2) <= 0.3))
        .map((p) => ({ to: p.to, segment: p.segment }));
      for (const [layer, pair] of Object.entries(plan.filePartitions)) {
        const segment = plan.partitionLines[layer];
        const index = pair.findIndex((name) => planNameKey(name) === partKey);
        if (segment && index >= 0) passages.push({ to: pair[1 - index], segment });
      }
    }
    const group = plan.sourceParts.length > 1
      ? `plik:${plan.sourceParts.map((p) => `${p.name}:${p.outline.map((q) => q.map((v) => v.toFixed(3)).join(',')).join(';')}`).join('|')}`
      : plan.id;
    return { planId: plan.id, group, partName: part.name, outline, passages, doors: plan.doors, own: plan === own };
  }
  return null;
}
