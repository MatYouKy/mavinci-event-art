/*
 * Źródła prądu w wizualizacji (u384, docs/wizualizator.md → „Źródła prądu (u384)”): gniazda 230 V i przyłącza 400 V z karty
 * lokalizacji (`locations.rooms[].technical` — „Prąd i przyłącza”), z położeniem na planie zapisanym w lokalizacji
 * (`placement.room` — układ sali z wymiarów, `placement.plans[id rzutu]` — układ rzutu obiektu). Obciążenie: pobór sprzętu
 * z karty (moc w W albo prąd × napięcie) przypisany do najbliższego źródła. Ten sam moduł w CRM i na serwerze; Mac ma kopię
 * reguł w `Visualizations/VisualizationPower.swift`.
 */

import type { LocationRoomSize, SceneCatalogEntry, SceneItem } from './visualizationScene';
import { fixtureUnits } from './visualizationStructures';

export type PowerVoltage = 230 | 400;
export interface PowerSpot { x: number; y: number; rotation: number }

export interface VisualizationPowerPoint {
  /** `${roomId}:${napięcie}:${id punktu}` — jednoznaczny w lokalizacji. */
  key: string;
  roomId: string;
  roomName: string;
  voltage: PowerVoltage;
  /** 400 V: 16 / 32 / 63 A albo inne złącze; 230 V: 16 A (gniazdo). */
  rating: number | 'other' | null;
  quantity: number | null;
  /** Złącze (400 V) albo obwód / faza (230 V). */
  detail: string;
  position: string;
  /** Położenie w układzie tej wizualizacji; `null` — jeszcze nie ustawione na planie. */
  at: PowerSpot | null;
}

export interface VisualizationPower {
  points: VisualizationPowerPoint[];
  /** Czy pracownik może zmieniać źródła w lokalizacji (`locations_manage` albo administrator). */
  editable: boolean;
  /** Układ położeń: rzut obiektu albo sala z wymiarów; `null` — bez lokalizacji albo bez sal z wymiarami. */
  frame: 'plan' | 'room' | null;
  /** Wyjaśnienie, gdy nie da się ustawiać źródeł. */
  note: string | null;
}

export const POWER_RATINGS_400 = [16, 32, 63] as const;
export const POWER_POINT_LIMITS = { v230: 40, v400: 20 };
const SQRT3 = Math.sqrt(3);

/** Moc dostępna z punktu [W]: 230 V — jeden obwód 16 A (3,68 kW, liczba gniazd go nie zwiększa); 400 V — 3 fazy × liczba złączy. */
export function powerCapacityW(point: Pick<VisualizationPowerPoint, 'voltage' | 'rating' | 'quantity'>): number | null {
  if (point.voltage === 230) return 230 * 16;
  if (typeof point.rating !== 'number') return null;
  return Math.round(SQRT3 * 400 * point.rating * Math.max(1, point.quantity ?? 1));
}

export function powerPointLabel(point: VisualizationPowerPoint): string {
  const kind = point.voltage === 230 ? '230 V' : `400 V${typeof point.rating === 'number' ? ` ${point.rating} A` : point.rating === 'other' ? ' (inne złącze)' : ''}`;
  return `${kind}${point.quantity && point.quantity > 1 ? ` × ${point.quantity}` : ''}${point.detail ? ` · ${point.detail}` : ''}`;
}

/** Sztuki sprzętu w elemencie (skrzynie, kabinety LED, panele ściany Matrix — u534…) — jak `sceneEquipmentCounts`. */
export function itemUnits(item: SceneItem, entry: SceneCatalogEntry | null = null): number {
  const n = (key: string, fallback: number) => {
    const v = Number(item.params[key]);
    return Number.isFinite(v) ? v : fallback;
  };
  if (item.kind === 'speaker') return Math.max(1, Math.round(n('count', 1)));
  if (item.kind === 'led_wall') return Math.max(1, Math.round(n('cols', 8)) * Math.round(n('rows', 5)));
  return fixtureUnits(item, entry);
}

export interface PowerLoad {
  /** Obciążenie każdego ustawionego punktu: moc [W], elementy, najdalszy element [m]. */
  perPoint: Record<string, { watts: number; items: number; farthest: number }>;
  /** Linie element → źródło (x1, y1, x2, y2). */
  links: number[];
  /** Łączny pobór sprzętu z danymi [W]. */
  total: number;
  /** Elementy sprzętu bez poboru mocy na karcie. */
  unknown: number;
}

/** Pobór sprzętu przypisany do najbliższego ustawionego źródła (w linii prostej). */
export function powerLoad(items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, points: VisualizationPowerPoint[]): PowerLoad {
  const placed = points.filter((p) => p.at);
  const perPoint: PowerLoad['perPoint'] = Object.fromEntries(placed.map((p) => [p.key, { watts: 0, items: 0, farthest: 0 }]));
  const links: number[] = [];
  let total = 0;
  let unknown = 0;
  for (const item of items) {
    if (!item.equipmentId) continue;
    const entry = entryOf(item);
    const watts = entry?.power_w;
    if (watts == null) { unknown++; continue; }
    const load = watts * itemUnits(item, entry);
    total += load;
    let best: { point: VisualizationPowerPoint; d: number } | null = null;
    for (const point of placed) {
      const d = Math.hypot(point.at!.x - item.x, point.at!.y - item.y);
      if (!best || d < best.d) best = { point, d };
    }
    if (!best) continue;
    const slot = perPoint[best.point.key];
    slot.watts += load;
    slot.items += 1;
    slot.farthest = Math.max(slot.farthest, Math.round(best.d * 10) / 10);
    links.push(item.x, item.y, best.point.at!.x, best.point.at!.y);
  }
  return { perPoint, links, total, unknown };
}

// MARK: Układy położeń (serwer)

const num = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Środki sal w sali z wymiarów (sale stoją obok siebie wzdłuż Y, jak `roomFromLocationRooms`): nazwa → środek (x = 0).
 * Sale bez wymiarów pomija.
 */
export function roomCentres(rooms: LocationRoomSize[], names: string[]): Map<string, { x: number; y: number; width: number }> {
  const chosen = names.map((name) => rooms.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase()))
    .filter((r): r is LocationRoomSize => !!r && !!r.length && !!r.width);
  const total = chosen.reduce((sum, r) => sum + r.width!, 0);
  const out = new Map<string, { x: number; y: number; width: number }>();
  let y = -total / 2;
  for (const room of chosen) {
    out.set(room.id, { x: 0, y: y + room.width! / 2, width: room.width! });
    y += room.width!;
  }
  return out;
}

export function spotOf(value: unknown): PowerSpot | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const x = num(v.x);
  const y = num(v.y);
  const rotation = num(v.rotation);
  return x === null || y === null || rotation === null ? null : { x, y, rotation };
}

export const cleanSpot = (spot: PowerSpot): PowerSpot => ({
  x: Math.round(spot.x * 1000) / 1000, y: Math.round(spot.y * 1000) / 1000, rotation: Math.round(spot.rotation * 100) / 100,
});
