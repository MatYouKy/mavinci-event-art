/*
 * Wizualizacje (Strefa sprzedawcy, `visualizations`, migracja 20261212190000, docs/wizualizator.md → „Wizualizacje”):
 * scena na rzucie obiektu. Elementy stoją w układzie rzutu (metry jak w DXF rzutu, kierunek w stopniach: 0° = oś +X
 * rzutu, przeciwnie do wskazówek zegara). Scena (element `stage`) wyznacza punkt 0 i kierunek widowni — przy przeliczeniu
 * (`cadScene`) wszystko przechodzi do układu wizualizatora (cad-service: 0,0 = środek przedniej krawędzi sceny, +X do
 * widowni, jak w MAPP 3D). Ten sam moduł w CRM i na serwerze; Mac ma kopię reguł w `Visualizations/VisualizationModels.swift`.
 */

export const VISUALIZATION_SCENE_FORMAT = 'mavinci-wizualizacja';
export const VISUALIZATION_SCENE_VERSION = 1;
export const VISUALIZATION_BUCKET = 'visualizations';
export const VISUALIZATION_MAX_ITEMS = 1500;
/** Pliki wizualizacji kopiowane do plików eventu („Wyślij do magazynu”), w tej kolejności. */
export const VISUALIZATION_WAREHOUSE_FILES = [
  'capture_mvr', 'mapp3d', 'mapp3d_glosniki', 'rzut_png', 'widok_scena', 'widok_calosc', 'scena_usdz', 'web_glb',
] as const;
export const VISUALIZATION_EVENT_FOLDER = 'Wizualizacja';

export type SceneKind =
  | 'stage' | 'stairs' | 'led_wall' | 'truss' | 'lift' | 'fixture' | 'speaker' | 'dj_booth'
  | 'table_round' | 'table_rect' | 'dance_floor' | 'prop';

export type SceneParamValue = number | string | boolean;

export interface SceneItem {
  id: string;
  kind: SceneKind;
  name: string;
  /** Sprzęt z magazynu (`equipment_items.id`, klucz katalogu wizualizatora); stoły i parkiet — `null`. */
  equipmentId: string | null;
  /** Położenie w układzie rzutu [m]: scena — środek przedniej krawędzi, reszta — środek elementu. */
  x: number;
  y: number;
  /** Wysokość podstawy [m] (kratownica — środek przekroju). */
  z: number;
  /** Kierunek przodu w stopniach (0° = +X rzutu). Scena — kierunek widowni. */
  rotation: number;
  /** Pochylenie przodu w dół [°] (głośniki). */
  tilt: number;
  params: Record<string, SceneParamValue>;
}

export interface VisualizationScene {
  format: typeof VISUALIZATION_SCENE_FORMAT;
  version: number;
  items: SceneItem[];
}

export interface SceneCatalogEntry {
  /** Klucz = id sprzętu. Pola jak `CatalogEntry` w cad-service (`VisualCatalogEntry` z `visualProfile.ts`). */
  key: string;
  name: string;
  brand: string | null;
  model: string | null;
  equipment_id: string;
  size_m: { w: number; d: number; h: number } | null;
  weight_kg: number | null;
  quantity_owned: number | null;
  capture: Record<string, string | number>;
  mapp: Record<string, string>;
  note: string | null;
}

/** Pozycja katalogu w edytorze: rodzaj elementu z karty („Wizualizacja”) albo „inny element” dla sprzętu bez wpisu. */
export interface SceneCatalogItem {
  equipmentId: string;
  kind: SceneKind;
  defaults: Record<string, string>;
  catalog: SceneCatalogEntry;
  /** Model 3D z karty sprzętu (GLB w magazynie `equipment-models`). */
  hasModel: boolean;
  /** Sprzęt bez wpisu w katalogu wizualizatora — w scenie jako prostopadłościan z wymiarów karty. */
  fallback: boolean;
}

export interface SceneKindInfo {
  kind: SceneKind;
  label: string;
  /** Rodzaj sprzętu z katalogu, z którego powstaje element; `null` — element bez sprzętu (stoły, parkiet). */
  equipmentKind: SceneKind | 'any' | null;
  layer: string;
  color: string;
}

/** Rodzaje elementów w kolejności palety edytora; kolory jak warstwy rzutu z wizualizatora (`preview.py`). */
export const SCENE_KINDS: SceneKindInfo[] = [
  { kind: 'stage', label: 'Scena', equipmentKind: 'stage', layer: 'Scena', color: '#3a3a3c' },
  { kind: 'stairs', label: 'Schody', equipmentKind: 'stairs', layer: 'Scena', color: '#55555a' },
  { kind: 'led_wall', label: 'Ekran LED', equipmentKind: 'led_wall', layer: 'Ekran LED', color: '#1d3557' },
  { kind: 'truss', label: 'Kratownica', equipmentKind: 'truss', layer: 'Konstrukcje', color: '#8d99ae' },
  { kind: 'lift', label: 'Winda / wieża', equipmentKind: 'lift', layer: 'Konstrukcje', color: '#6c757d' },
  { kind: 'fixture', label: 'Oświetlenie', equipmentKind: 'fixture', layer: 'Oświetlenie', color: '#e9c46a' },
  { kind: 'speaker', label: 'Nagłośnienie', equipmentKind: 'speaker', layer: 'Nagłośnienie', color: '#d62828' },
  { kind: 'dj_booth', label: 'Stanowisko DJ', equipmentKind: 'dj_booth', layer: 'Scena', color: '#495057' },
  { kind: 'table_round', label: 'Stół okrągły', equipmentKind: null, layer: 'Meble', color: '#c9a36b' },
  { kind: 'table_rect', label: 'Stół prostokątny', equipmentKind: null, layer: 'Meble', color: '#c9a36b' },
  { kind: 'dance_floor', label: 'Parkiet', equipmentKind: null, layer: 'Parkiet', color: '#bde0fe' },
  { kind: 'prop', label: 'Inny sprzęt', equipmentKind: 'any', layer: 'Efekty i dodatki', color: '#6c757d' },
];

export const sceneKindInfo = (kind: SceneKind) => SCENE_KINDS.find((k) => k.kind === kind) ?? SCENE_KINDS[SCENE_KINDS.length - 1];
export const sceneKindLabel = (kind: SceneKind) => sceneKindInfo(kind).label;

export const FIXTURE_MOUNTS = [{ value: 'hanging', label: 'Wisząca' }, { value: 'standing', label: 'Stojąca' }];
export const SPEAKER_STACKS = [
  { value: 'ground', label: 'Na podłodze (stos)' }, { value: 'stand', label: 'Na statywie' }, { value: 'flown', label: 'Podwieszony' },
];

/** Parametry liczbowe elementu: zakres i krok w edytorze. */
export interface SceneNumberParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export const SCENE_NUMBER_PARAMS: Partial<Record<SceneKind, SceneNumberParam[]>> = {
  stage: [
    { key: 'width', label: 'Szerokość', min: 1, max: 40, step: 1, unit: 'm' },
    { key: 'depth', label: 'Głębokość', min: 1, max: 30, step: 1, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 0.1, max: 2, step: 0.1, unit: 'm' },
  ],
  stairs: [{ key: 'steps', label: 'Stopnie', min: 1, max: 6, step: 1 }],
  led_wall: [
    { key: 'cols', label: 'Kabinety w poziomie', min: 1, max: 60, step: 1 },
    { key: 'rows', label: 'Kabinety w pionie', min: 1, max: 30, step: 1 },
  ],
  truss: [{ key: 'count', label: 'Odcinki', min: 1, max: 30, step: 1 }],
  lift: [{ key: 'height', label: 'Wysokość', min: 1, max: 12, step: 0.05, unit: 'm' }],
  speaker: [{ key: 'count', label: 'Skrzynie', min: 1, max: 24, step: 1 }],
  table_round: [
    { key: 'diameter', label: 'Średnica', min: 0.6, max: 3, step: 0.1, unit: 'm' },
    { key: 'seats', label: 'Miejsca', min: 0, max: 16, step: 1 },
  ],
  table_rect: [
    { key: 'length', label: 'Długość', min: 0.6, max: 6, step: 0.1, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 0.5, max: 2, step: 0.1, unit: 'm' },
    { key: 'seats_per_side', label: 'Miejsca z boku', min: 0, max: 12, step: 1 },
    { key: 'sides', label: 'Strony z krzesłami', min: 0, max: 2, step: 1 },
  ],
  dance_floor: [
    { key: 'length', label: 'Długość', min: 1, max: 40, step: 0.5, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 1, max: 40, step: 0.5, unit: 'm' },
  ],
};

/** Krzesła wokół stołu: strefa krzeseł jak `RoundTable.chair_zone` w cad-service. */
export const CHAIR_ZONE_M = 0.55;
const DEFAULT_SIZE = { w: 0.5, d: 0.5, h: 0.5 };

const num = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
export const normalizeDegrees = (deg: number) => {
  const d = ((deg % 360) + 360) % 360;
  return round(d > 180 ? d - 360 : d, 2);
};

export function emptyScene(): VisualizationScene {
  return { format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: [] };
}

/** Nowy element w punkcie rzutu: parametry domyślne rodzaju i wpisu katalogu. */
export function newSceneItem(
  kind: SceneKind, at: { x: number; y: number; rotation?: number }, entry: SceneCatalogItem | null, id: string,
  stageHeight = 0,
): SceneItem {
  const params: Record<string, SceneParamValue> = {};
  let z = 0;
  let name = entry?.catalog.name || sceneKindLabel(kind);
  switch (kind) {
    case 'stage': {
      const deck = entry?.catalog.size_m ?? { w: 1, d: 2, h: 0.09 };
      params.width = round(Math.max(1, Math.round(6 / deck.w)) * deck.w);
      params.depth = round(Math.max(1, Math.round(4 / deck.d)) * deck.d);
      params.height = 0.4;
      params.skirt = true;
      name = 'Scena';
      break;
    }
    case 'stairs':
      params.steps = 2;
      break;
    case 'led_wall':
      params.cols = 8;
      params.rows = 5;
      z = stageHeight;
      name = 'Ekran LED';
      break;
    case 'truss':
      params.count = 4;
      z = 3.5;
      name = 'Kratownica';
      break;
    case 'lift':
      params.height = 3.35;
      break;
    case 'fixture':
      params.type = entry?.defaults.type || 'moving_head';
      params.mount = entry?.defaults.mount || 'standing';
      z = params.mount === 'hanging' ? 3.35 : stageHeight;
      break;
    case 'speaker':
      params.count = 1;
      params.stack = entry?.defaults.stack || 'ground';
      z = params.stack === 'stand' ? 1.8 : 0;
      break;
    case 'table_round':
      params.diameter = 1.8;
      params.seats = 10;
      name = 'Stół';
      break;
    case 'table_rect':
      params.length = 1.8;
      params.width = 0.8;
      params.seats_per_side = 3;
      params.sides = 2;
      name = 'Stół prostokątny';
      break;
    case 'dance_floor':
      params.length = 6;
      params.width = 6;
      name = 'Parkiet';
      break;
    default:
      break;
  }
  return {
    id, kind, name: name.slice(0, 120), equipmentId: entry?.equipmentId ?? null,
    x: round(at.x), y: round(at.y), z: round(z), rotation: normalizeDegrees(at.rotation ?? 0), tilt: 0, params,
  };
}

export interface ScenePoint { x: number; y: number }
export type SceneShape =
  | { type: 'polygon'; points: ScenePoint[] }
  | { type: 'circle'; center: ScenePoint; radius: number; inner: number };

/** Obrys elementu na rzucie (układ rzutu) — do rysowania, zaznaczania i sprawdzania kolizji. */
export function sceneItemShape(item: SceneItem, entry: SceneCatalogEntry | null): SceneShape {
  const p = item.params;
  const size = entry?.size_m ?? DEFAULT_SIZE;
  if (item.kind === 'table_round') {
    const r = num(p.diameter, 1.8) / 2;
    return { type: 'circle', center: { x: item.x, y: item.y }, radius: r + (num(p.seats, 0) > 0 ? CHAIR_ZONE_M : 0), inner: r };
  }
  // Prostokąt w układzie elementu: x — w przód (kierunek), y — w lewo.
  let x0 = -size.d / 2;
  let x1 = size.d / 2;
  let y0 = -size.w / 2;
  let y1 = size.w / 2;
  switch (item.kind) {
    case 'stage':
      x0 = -num(p.depth, 4); x1 = 0; y0 = -num(p.width, 6) / 2; y1 = -y0;
      break;
    case 'led_wall': {
      const width = num(p.cols, 8) * size.w;
      x0 = -size.d; x1 = 0; y0 = -width / 2; y1 = width / 2;
      break;
    }
    case 'truss': {
      const length = num(p.count, 4) * size.d;
      x0 = -size.w / 2; x1 = size.w / 2; y0 = -length / 2; y1 = length / 2;
      break;
    }
    case 'table_rect': {
      const chairs = num(p.sides, 2) > 0 && num(p.seats_per_side, 0) > 0 ? CHAIR_ZONE_M : 0;
      const half = num(p.length, 1.8) / 2;
      x0 = -num(p.width, 0.8) / 2 - (num(p.sides, 2) >= 2 ? chairs : 0); x1 = num(p.width, 0.8) / 2 + chairs;
      y0 = -half; y1 = half;
      break;
    }
    case 'dance_floor':
      x0 = 0; x1 = num(p.length, 6); y0 = -num(p.width, 6) / 2; y1 = -y0;
      break;
    case 'lift':
      // Krzyżak podpór windy (`lift_mesh`: 1,6 m).
      x0 = -0.8; x1 = 0.8; y0 = -0.8; y1 = 0.8;
      break;
    default:
      break;
  }
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([lx, ly]) => ({ x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c }));
  return { type: 'polygon', points };
}

/** Wysokość elementu nad podłogą [m] (do opisu i sprawdzenia sufitu). */
export function sceneItemTop(item: SceneItem, entry: SceneCatalogEntry | null): number {
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const p = item.params;
  switch (item.kind) {
    case 'stage': return num(p.height, 0.4);
    case 'led_wall': return item.z + num(p.rows, 5) * size.h;
    case 'truss': return item.z + size.w / 2;
    case 'lift': return num(p.height, 3.35);
    case 'speaker': return p.stack === 'flown' ? item.z : item.z + num(p.count, 1) * size.h;
    case 'fixture': return p.mount === 'hanging' ? item.z : item.z + size.h;
    case 'table_round': case 'table_rect': return 0.76;
    case 'dance_floor': return 0.01;
    default: return item.z + size.h;
  }
}

// MARK: Sprawdzenie sceny z CRM / Maca

const KIND_SET = new Set<SceneKind>(SCENE_KINDS.map((k) => k.kind));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const COORD_LIMIT = 100_000;

export type SceneCheck = { scene: VisualizationScene; error: null } | { scene: null; error: string };

/** Scena z żądania: znane rodzaje, liczby w zakresie, parametry tylko znane klucze — inaczej błąd po polsku. */
export function checkVisualizationScene(input: unknown): SceneCheck {
  if (!input || typeof input !== 'object') return { scene: null, error: 'Nieprawidłowa scena.' };
  const raw = input as Record<string, unknown>;
  if (raw.format !== undefined && raw.format !== VISUALIZATION_SCENE_FORMAT) return { scene: null, error: 'To nie jest scena wizualizacji.' };
  if (num(raw.version, VISUALIZATION_SCENE_VERSION) > VISUALIZATION_SCENE_VERSION) {
    return { scene: null, error: 'Scena pochodzi z nowszej wersji aplikacji — zaktualizuj aplikację.' };
  }
  const list = Array.isArray(raw.items) ? raw.items : null;
  if (!list) return { scene: null, error: 'Nieprawidłowa scena.' };
  if (list.length > VISUALIZATION_MAX_ITEMS) return { scene: null, error: `Scena może mieć najwyżej ${VISUALIZATION_MAX_ITEMS} elementów.` };
  const ids = new Set<string>();
  const items: SceneItem[] = [];
  for (const value of list) {
    if (!value || typeof value !== 'object') return { scene: null, error: 'Nieprawidłowy element sceny.' };
    const v = value as Record<string, unknown>;
    const kind = v.kind as SceneKind;
    if (!KIND_SET.has(kind)) return { scene: null, error: `Nieznany rodzaj elementu: ${String(v.kind)}.` };
    const id = String(v.id ?? '');
    if (!ID.test(id) || ids.has(id)) return { scene: null, error: 'Nieprawidłowy identyfikator elementu.' };
    ids.add(id);
    const equipmentId = v.equipmentId == null || v.equipmentId === '' ? null : String(v.equipmentId);
    if (equipmentId !== null && !UUID.test(equipmentId)) return { scene: null, error: 'Nieprawidłowy sprzęt w scenie.' };
    const info = sceneKindInfo(kind);
    if (info.equipmentKind !== null && equipmentId === null) return { scene: null, error: `${info.label}: wybierz sprzęt z magazynu.` };
    const coords = ['x', 'y', 'z', 'rotation', 'tilt'].map((key) => Number(v[key] ?? 0));
    if (coords.some((n) => !Number.isFinite(n) || Math.abs(n) > COORD_LIMIT)) return { scene: null, error: 'Położenie elementu poza zakresem.' };
    const [x, y, z, rotation, tilt] = coords;
    if (z < -5 || z > 50 || tilt < -90 || tilt > 90) return { scene: null, error: 'Wysokość albo pochylenie elementu poza zakresem.' };
    const params: Record<string, SceneParamValue> = {};
    const source = v.params && typeof v.params === 'object' ? (v.params as Record<string, unknown>) : {};
    for (const spec of SCENE_NUMBER_PARAMS[kind] ?? []) {
      if (source[spec.key] === undefined) continue;
      const n = Number(source[spec.key]);
      if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
        return { scene: null, error: `${info.label}: ${spec.label.toLowerCase()} od ${spec.min} do ${spec.max}.` };
      }
      params[spec.key] = n;
    }
    if (kind === 'stage' && source.skirt !== undefined) params.skirt = source.skirt === true;
    if (kind === 'fixture') {
      params.mount = source.mount === 'hanging' ? 'hanging' : 'standing';
      params.type = typeof source.type === 'string' && /^[a-z_]{1,30}$/.test(source.type) ? source.type : 'moving_head';
    }
    if (kind === 'speaker') {
      params.stack = ['ground', 'stand', 'flown'].includes(String(source.stack)) ? String(source.stack) : 'ground';
    }
    const name = String(v.name ?? '').trim().slice(0, 120) || info.label;
    items.push({ id, kind, name, equipmentId, x: round(x), y: round(y), z: round(z), rotation: normalizeDegrees(rotation), tilt: round(tilt, 2), params });
  }
  return { scene: { format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items }, error: null };
}

/** Sprzęt użyty w scenie (do katalogu przy przeliczeniu). */
export const sceneEquipmentIds = (scene: VisualizationScene) =>
  Array.from(new Set(scene.items.map((item) => item.equipmentId).filter((id): id is string => !!id)));

/** Miejsca przy stołach i liczba stołów. */
export function sceneSeats(scene: VisualizationScene) {
  let seats = 0;
  let tables = 0;
  for (const item of scene.items) {
    if (item.kind === 'table_round') { tables++; seats += num(item.params.seats, 0); }
    if (item.kind === 'table_rect') { tables++; seats += num(item.params.seats_per_side, 0) * num(item.params.sides, 2); }
  }
  return { seats, tables };
}

/** Sprzęt z magazynu w scenie: ile sztuk (skrzynie, kabinety LED, odcinki kratownicy, podesty) — do opisu i oferty. */
export function sceneEquipmentCounts(scene: VisualizationScene, catalog: Record<string, SceneCatalogEntry>) {
  const counts = new Map<string, number>();
  for (const item of scene.items) {
    if (!item.equipmentId) continue;
    const p = item.params;
    let n = 1;
    if (item.kind === 'speaker') n = num(p.count, 1);
    if (item.kind === 'led_wall') n = num(p.cols, 8) * num(p.rows, 5);
    if (item.kind === 'truss') n = num(p.count, 4);
    if (item.kind === 'stage') {
      const deck = catalog[item.equipmentId]?.size_m ?? { w: 1, d: 2, h: 0.09 };
      n = Math.round(num(p.width, 6) / deck.w) * Math.round(num(p.depth, 4) / deck.d);
    }
    counts.set(item.equipmentId, (counts.get(item.equipmentId) ?? 0) + n);
  }
  return Array.from(counts, ([equipmentId, count]) => ({
    equipmentId, count, name: catalog[equipmentId]?.name ?? 'Sprzęt', owned: catalog[equipmentId]?.quantity_owned ?? null,
  })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

// MARK: Scena dla wizualizatora (cad-service, format `mavinci-wizualizator`)

export interface CadSceneResult {
  scene: Record<string, unknown>;
  problems: string[];
}

/**
 * Scena w układzie wizualizatora: punkt 0 i kierunek widowni z pierwszej sceny (`stage`), elementy obrócone i przesunięte,
 * parametry jak w `geometry.py` (scena z podestów z katalogu, kratownica z odcinków, stoły numerowane po kolei).
 * Bez sceny — punkt 0 w środku zakresu elementów, widownia wzdłuż +X rzutu.
 */
export function cadScene(
  name: string, scene: VisualizationScene, catalog: Record<string, SceneCatalogEntry>,
  venue: { parts: string[] } | null, models: Record<string, string> = {},
): CadSceneResult {
  const problems: string[] = [];
  const stage = scene.items.find((item) => item.kind === 'stage');
  let origin = { x: 0, y: 0 };
  let audience = 0;
  if (stage) {
    origin = { x: stage.x, y: stage.y };
    audience = stage.rotation;
  } else if (scene.items.length) {
    const xs = scene.items.map((i) => i.x);
    const ys = scene.items.map((i) => i.y);
    origin = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    problems.push('W scenie nie ma sceny — punkt 0 w środku elementów, widownia wzdłuż osi X rzutu.');
  }
  const t = (-audience * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const local = (x: number, y: number) => ({ x: round((x - origin.x) * c - (y - origin.y) * s), y: round((x - origin.x) * s + (y - origin.y) * c) });
  const usedCatalog: Record<string, Record<string, unknown>> = {};
  const items: Record<string, unknown>[] = [];
  let tableNumber = 0;
  const stageHeight = stage ? num(stage.params.height, 0.4) : 0;
  for (const item of scene.items) {
    const entry = item.equipmentId ? catalog[item.equipmentId] ?? null : null;
    if (item.equipmentId && !entry) {
      problems.push(`${item.name}: sprzętu nie ma już w magazynie — pominięty.`);
      continue;
    }
    if (entry && !entry.size_m) {
      problems.push(`${item.name}: na karcie sprzętu brakuje wymiarów — pominięty.`);
      continue;
    }
    if (entry) {
      const { key, ...rest } = entry;
      usedCatalog[key] = { key, ...rest, ...(models[key] ? { model_glb: models[key] } : {}) };
    }
    const at = local(item.x, item.y);
    const p = item.params;
    const out: Record<string, unknown> = {
      kind: item.kind, name: item.name, x: at.x, y: at.y, z: item.z, rz: normalizeDegrees(item.rotation - audience),
      tilt: item.tilt, catalog: entry?.key ?? null, params: {}, id: item.id,
    };
    const params: Record<string, unknown> = {};
    switch (item.kind) {
      case 'stage': {
        const deck = entry!.size_m!;
        const width = num(p.width, 6);
        const depth = num(p.depth, 4);
        if (Math.abs(Math.round(width / deck.w) * deck.w - width) > 1e-6 || Math.abs(Math.round(depth / deck.d) * deck.d - depth) > 1e-6) {
          problems.push(`${item.name}: ${width} × ${depth} m nie składa się z podestów ${deck.w} × ${deck.d} m — pominięta.`);
          continue;
        }
        Object.assign(params, { width, depth, height: num(p.height, 0.4), deck: { w: deck.w, d: deck.d, t: deck.h }, skirt: p.skirt !== false });
        out.z = 0;
        break;
      }
      case 'stairs':
        params.steps = num(p.steps, 2);
        break;
      case 'led_wall':
        Object.assign(params, { cols: num(p.cols, 8), rows: num(p.rows, 5) });
        break;
      case 'truss':
        Object.assign(params, { segments: Array(num(p.count, 4)).fill(entry!.key), section: entry!.size_m!.w, black: true });
        break;
      case 'lift':
        params.height = num(p.height, 3.35);
        break;
      case 'fixture':
        Object.assign(params, { type: p.type || 'moving_head', mount: p.mount === 'hanging' ? 'hanging' : 'standing' });
        break;
      case 'speaker':
        Object.assign(params, { count: num(p.count, 1), stack: p.stack || 'ground', mapp_name: item.name.slice(0, 30) });
        break;
      case 'table_round':
        tableNumber++;
        Object.assign(params, { diameter: num(p.diameter, 1.8), seats: num(p.seats, 10), number: tableNumber });
        break;
      case 'table_rect':
        tableNumber++;
        Object.assign(params, {
          length: num(p.length, 1.8), width: num(p.width, 0.8), seats_per_side: num(p.seats_per_side, 3), sides: num(p.sides, 2),
          number: tableNumber,
        });
        break;
      case 'dance_floor':
        Object.assign(params, { length: num(p.length, 6), width: num(p.width, 6) });
        break;
      default:
        break;
    }
    out.params = params;
    items.push(out);
  }
  const transform = { origin: [round(origin.x), round(origin.y)], audience_deg: normalizeDegrees(audience), floor_z: 0 };
  return {
    scene: {
      format: 'mavinci-wizualizator', version: 1, coordinates: 'MAPP 3D: X do widowni, Y w lewo, Z w górę, metry',
      name: name.slice(0, 200),
      venue: { transform, ...(venue && venue.parts.length ? { parts: venue.parts } : {}) },
      catalog: usedCatalog, items,
      notes: [`Scena ${stageHeight ? `${stageHeight} m` : 'bez sceny'}; elementy z edytora wizualizacji Mavinci.`],
    },
    problems,
  };
}

// MARK: Pliki z wizualizatora

export const VISUALIZATION_FILE_LABELS: Record<string, string> = {
  capture_mvr: 'Capture (MVR)',
  capture_mvr_glb: 'Capture (MVR, bryły GLB)',
  mapp3d: 'MAPP 3D (projekt)',
  mapp3d_dxf: 'MAPP 3D (rysunek DXF)',
  mapp3d_glosniki: 'Głośniki (CSV)',
  web_glb: 'Model 3D (GLB)',
  scena_usdz: 'Model 3D (USDZ — Quick Look, AR)',
  rzut_png: 'Rzut z góry (PNG)',
  widok_scena: 'Widok sceny (PNG)',
  widok_calosc: 'Widok całości (PNG)',
  scena: 'Scena (JSON)',
};

/** Nazwa pliku w plikach eventu / do pobrania: „Omega — Capture.mvr”. */
export function visualizationFileName(name: string, key: string, path: string): string {
  const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : 'bin';
  const base = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Wizualizacja';
  const label: Record<string, string> = {
    capture_mvr: 'Capture', capture_mvr_glb: 'Capture GLB', mapp3d: 'MAPP 3D', mapp3d_dxf: 'MAPP 3D rysunek', mapp3d_glosniki: 'głośniki',
    web_glb: 'model 3D', scena_usdz: 'model 3D', rzut_png: 'rzut', widok_scena: 'widok sceny', widok_calosc: 'widok całości', scena: 'scena',
  };
  return `${base} — ${label[key] ?? key}.${ext}`;
}

/** Krótki opis wizualizacji do listy. */
export function visualizationSummary(scene: VisualizationScene): string {
  const { seats, tables } = sceneSeats(scene);
  const stage = scene.items.find((i) => i.kind === 'stage');
  const parts = [`${scene.items.length} el.`];
  if (stage) parts.push(`scena ${num(stage.params.width, 6)} × ${num(stage.params.depth, 4)} m`);
  if (tables) parts.push(`${tables} stołów, ${seats} miejsc`);
  return parts.join(' · ');
}
