/*
 * Pomoce do ustawiania sceny w edytorze wizualizacji (CRM; Mac — kopia reguł w `Visualizations/VisualizationLayout.swift`):
 * - oś symetrii: położenie elementu względem osi, odbicie (powiel symetrycznie), przyciąganie do osi;
 * - pierścienie przejść wokół stołów, bufetów i bloków krzeseł (krzesła + połowa przejścia) i kolizje: pierścienie nachodzą
 *   na siebie, za mało miejsca do sceny, słupa, ściany;
 * - linia głośników: przyciąganie frontu głośnika do linii;
 * - pokrycie głośnika: oś każdej skrzyni i krawędzie pokrycia z karty producenta do wysokości uszu widowni
 *   (1,2 m, na powierzchni stojącej 1,7 m — jak powierzchnie predykcji MAPP 3D);
 * - od u451 szacunkowa predykcja ciśnienia na wysokości uszu (mapa barw jak w MAPP, ale z kątów pokrycia i odległości).
 * Układ rzutu jak w `visualizationScene.ts` (metry, Z w górę, kierunek 0° = +X, przeciwnie do wskazówek zegara).
 */

import {
  AUDIENCE_EAR_M, CHAIR_ZONE_M, PASSAGE_KINDS, audienceKind, itemPassage, normalizeDegrees, sceneItemShape, seatingChairs, speakerFamily,
  speakerIsSub, trussCornerOf, trussCornerPlane, type SceneAxis, type SceneCatalogEntry, type SceneItem, type SceneKind, type VisualizationScene,
} from './visualizationScene';
import { sceneItemSolids } from './visualizationSolids';

export type Polygon = [number, number][];
export type Point3 = [number, number, number];

const rad = (deg: number) => (deg * Math.PI) / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

// MARK: Oś symetrii

/** Oś sceny: ustawiona ręcznie (`manual`) albo przez środek przedniej krawędzi sceny w kierunku widowni; bez sceny — środek sali. */
export function sceneAxis(scene: Pick<VisualizationScene, 'items' | 'axis'>, fallback: { x: number; y: number }): SceneAxis & { manual: boolean } {
  if (scene.axis) return { ...scene.axis, manual: true };
  const stage = scene.items.find((item) => item.kind === 'stage');
  if (stage) return { x: stage.x, y: stage.y, rotation: stage.rotation, manual: false };
  return { x: r3(fallback.x), y: r3(fallback.y), rotation: 0, manual: false };
}

/** Położenie względem osi: `along` — wzdłuż osi (od punktu osi w stronę widowni), `across` — w lewo patrząc ze sceny. */
export function axisCoords(axis: SceneAxis, x: number, y: number) {
  const t = rad(axis.rotation);
  const dx = x - axis.x;
  const dy = y - axis.y;
  return { along: dx * Math.cos(t) + dy * Math.sin(t), across: -dx * Math.sin(t) + dy * Math.cos(t) };
}

export function axisPoint(axis: SceneAxis, along: number, across: number) {
  const t = rad(axis.rotation);
  return { x: r3(axis.x + along * Math.cos(t) - across * Math.sin(t)), y: r3(axis.y + along * Math.sin(t) + across * Math.cos(t)) };
}

/** Punkt na osi, gdy element jest bliżej niż `max` od osi (przyciąganie przy przesuwaniu). */
export function snapToAxis(x: number, y: number, axis: SceneAxis, max = 0.1): { x: number; y: number } | null {
  const c = axisCoords(axis, x, y);
  if (Math.abs(c.across) > max) return null;
  return axisPoint(axis, c.along, 0);
}

/** Nazwa odbitego elementu: „L” ↔ „P”, „lewy” ↔ „prawy”. */
export function mirroredName(name: string): string {
  const swaps: [RegExp, string][] = [
    [/\bL$/, 'P'], [/\bP$/, 'L'], [/\blewy\b/i, 'prawy'], [/\bprawy\b/i, 'lewy'], [/\blewa\b/i, 'prawa'], [/\bprawa\b/i, 'lewa'],
  ];
  for (const [pattern, swap] of swaps) {
    if (pattern.test(name)) {
      return name.replace(pattern, (found) => (found[0] === found[0].toUpperCase() ? swap[0].toUpperCase() + swap.slice(1) : swap));
    }
  }
  return name;
}

/** Element odbity względem osi (położenie i kierunek), z nowym identyfikatorem. */
export function mirrorItem(item: SceneItem, axis: SceneAxis, id: string): SceneItem {
  const c = axisCoords(axis, item.x, item.y);
  const at = axisPoint(axis, c.along, -c.across);
  // Narożnik L poziomo (u526): odbite ramiona to ten sam narożnik obrócony o 90° dalej.
  const turn = trussCornerOf(item) === 'l' && trussCornerPlane(item) === 'flat' ? -90 : 0;
  return {
    ...item, id, name: mirroredName(item.name), x: at.x, y: at.y,
    rotation: normalizeDegrees(2 * axis.rotation - item.rotation + turn), params: { ...item.params },
  };
}

/** Odcinek osi w obrębie prostokąta `[x0, y0, x1, y1]` (z zapasem 1 m); pusty, gdy oś go omija. */
export function axisSegment(axis: SceneAxis, bounds: [number, number, number, number]): number[] {
  const [x0, y0, x1, y1] = [bounds[0] - 1, bounds[1] - 1, bounds[2] + 1, bounds[3] + 1];
  const dx = Math.cos(rad(axis.rotation));
  const dy = Math.sin(rad(axis.rotation));
  let lo = -1e6;
  let hi = 1e6;
  for (const [p, d, min, max] of [[axis.x, dx, x0, x1], [axis.y, dy, y0, y1]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p < min || p > max) return [];
      continue;
    }
    const a = (min - p) / d;
    const b = (max - p) / d;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  if (lo >= hi) return [];
  return [axis.x + dx * lo, axis.y + dy * lo, axis.x + dx * hi, axis.y + dy * hi];
}

// MARK: Przód sceny (u465)

/** Przed sceną mniej niż tyle metrów do ściany, a za nią więcej — przód sceny chyba w złą stronę. */
export const STAGE_FRONT_MIN_M = 2;

/** Odległość od punktu w kierunku `deg` do najbliższej ściany (płaska lista odcinków x1, y1, x2, y2); `null` — bez ściany. */
export function wallDistance(x: number, y: number, deg: number, walls: number[]): number | null {
  const dx = Math.cos(rad(deg));
  const dy = Math.sin(rad(deg));
  let best: number | null = null;
  for (let i = 0; i + 3 < walls.length; i += 4) {
    const ex = walls[i + 2] - walls[i];
    const ey = walls[i + 3] - walls[i + 1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = walls[i] - x;
    const wy = walls[i + 1] - y;
    const t = (wx * ey - wy * ex) / den;
    const u = (wx * dy - wy * dx) / den;
    if (t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best)) best = t;
  }
  return best === null ? null : r3(best);
}

/**
 * Miejsce przed sceną i za nią do ścian [m] — od przedniej i od tylnej krawędzi, w osi sceny; `null` — bez ściany w tę stronę.
 * Promień zaczyna się 0,5 m w głębi sceny (ściana równo z krawędzią albo przecięta przez scenę — 0 m).
 */
export function stageRoom(stage: Pick<SceneItem, 'x' | 'y' | 'rotation' | 'params'>, walls: number[]): { front: number | null; back: number | null } {
  const depth = num(stage.params.depth, 4);
  const inset = Math.min(depth / 2, 0.5);
  const c = Math.cos(rad(stage.rotation));
  const s = Math.sin(rad(stage.rotation));
  const reach = (along: number, deg: number) => {
    const d = wallDistance(stage.x + along * c, stage.y + along * s, deg, walls);
    return d === null ? null : r3(Math.max(0, d - inset));
  };
  return { front: reach(-inset, stage.rotation), back: reach(-depth + inset, stage.rotation + 180) };
}

/** Przód sceny chyba w złą stronę: przed sceną mniej niż `STAGE_FRONT_MIN_M` do ściany, a za sceną więcej miejsca. */
export function stageFacesWall(room: { front: number | null; back: number | null }): boolean {
  return room.front !== null && room.front < STAGE_FRONT_MIN_M && (room.back === null || room.back > room.front);
}

/** Nowa scena bliżej ściany niż tyle metrów staje tyłem przy niej (jak okna i drzwi upuszczone przy ścianie). */
export const STAGE_WALL_SNAP_M = 1.5;

/**
 * Nowa scena (u465): punkt bliżej ściany niż `STAGE_WALL_SNAP_M` — scena staje tyłem przy tej ścianie (tylna krawędź na ścianie),
 * przodem do sali, prostopadle do ściany; dalej od ścian — 0° (widownia wzdłuż +X rzutu), w punkcie. Ściany — płaska lista
 * odcinków (x1, y1, x2, y2).
 */
export function stagePlacement(x: number, y: number, depth: number, walls: number[]): { x: number; y: number; rotation: number } {
  let best: { d: number; nx: number; ny: number; side: number } | null = null;
  for (let i = 0; i + 3 < walls.length; i += 4) {
    const [ax, ay, bx, by] = [walls[i], walls[i + 1], walls[i + 2], walls[i + 3]];
    const vx = bx - ax;
    const vy = by - ay;
    const len = Math.hypot(vx, vy);
    if (len < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (len * len)));
    const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
    // Strona ściany, po której jest punkt (normalna w stronę sali); punkt na linii ściany — strona nieznana.
    const side = ((x - ax) * -vy + (y - ay) * vx) / len;
    if (d > STAGE_WALL_SNAP_M || Math.abs(side) < 1e-6 || (best && d >= best.d)) continue;
    const sign = side > 0 ? 1 : -1;
    best = { d, nx: (-vy / len) * sign, ny: (vx / len) * sign, side: Math.abs(side) };
  }
  if (!best) return { x, y, rotation: 0 };
  const shift = depth - best.side;
  return { x: r3(x + shift * best.nx), y: r3(y + shift * best.ny), rotation: normalizeDegrees((Math.atan2(best.ny, best.nx) * 180) / Math.PI) };
}

// MARK: Pierścienie przejść

/** Elementy z pierścieniem przejścia (krzesła i obsługa dookoła). */
export const RING_KINDS: SceneKind[] = PASSAGE_KINDS;
/** Przeszkody na podłodze, do których trzeba zostawić przejście. */
const OBSTACLE_KINDS: SceneKind[] = ['stage', 'stairs', 'dj_booth', 'lift', 'column', 'speaker', 'decor'];

const transform = (item: SceneItem, points: Polygon): Polygon => {
  const t = rad(item.rotation);
  const c = Math.cos(t);
  const s = Math.sin(t);
  return points.map(([lx, ly]) => [item.x + lx * c - ly * s, item.y + lx * s + ly * c]);
};

function circle(cx: number, cy: number, r: number, n = 32): Polygon {
  return Array.from({ length: n }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)] as [number, number]);
}

/** Prostokąt (układ elementu) powiększony o `r` z zaokrąglonymi narożnikami — wielokąt wypukły. */
function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number, steps = 4): Polygon {
  if (r <= 1e-9) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const corners: [number, number, number][] = [[x1, y0, -90], [x1, y1, 0], [x0, y1, 90], [x0, y0, 180]];
  const out: Polygon = [];
  for (const [cx, cy, start] of corners) {
    for (let k = 0; k <= steps; k++) {
      const a = rad(start + (90 * k) / steps);
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return out;
}

/** Obrys z krzesłami powiększony o `extra` (połowa przejścia — pierścień; całe przejście — do ścian i przeszkód). */
export function clearanceRing(item: SceneItem, extra: number): Polygon | null {
  const p = item.params;
  switch (item.kind) {
    case 'table_round': {
      const r = num(p.diameter, 1.8) / 2 + (num(p.seats, 0) > 0 ? CHAIR_ZONE_M : 0) + extra;
      return circle(item.x, item.y, r);
    }
    case 'table_rect': {
      const chairs = num(p.seats_per_side, 0) > 0 ? Math.round(num(p.sides, 2)) : 0;
      const half = num(p.width, 0.8) / 2;
      const length = num(p.length, 1.8) / 2;
      return transform(item, roundedRect(-half - (chairs >= 2 ? CHAIR_ZONE_M : 0), -length, half + (chairs >= 1 ? CHAIR_ZONE_M : 0), length, extra));
    }
    case 'buffet':
      return transform(item, roundedRect(-num(p.width, 0.8) / 2, -num(p.length, 2.4) / 2, num(p.width, 0.8) / 2, num(p.length, 2.4) / 2, extra));
    case 'seating': {
      const chairs = seatingChairs(item);
      if (!chairs.length) return null;
      const xs = chairs.map((c) => c.lx);
      const ys = chairs.map((c) => c.ly);
      return transform(item, roundedRect(Math.min(...xs) - 0.3, Math.min(...ys) - 0.3, Math.max(...xs) + 0.3, Math.max(...ys) + 0.3, extra));
    }
    default:
      return null;
  }
}

function bbox(points: Polygon): [number, number, number, number] {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/** Czy dwa wielokąty wypukłe (także odcinek — dwa punkty) zachodzą na siebie (twierdzenie o osi rozdzielającej). */
export function convexOverlap(a: Polygon, b: Polygon, eps = 1e-3): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const nx = -(y2 - y1);
      const ny = x2 - x1;
      const len = Math.hypot(nx, ny);
      if (len < 1e-12) continue;
      let minA = Infinity; let maxA = -Infinity; let minB = Infinity; let maxB = -Infinity;
      for (const [x, y] of a) { const d = (x * nx + y * ny) / len; if (d < minA) minA = d; if (d > maxA) maxA = d; }
      for (const [x, y] of b) { const d = (x * nx + y * ny) / len; if (d < minB) minB = d; if (d > maxB) maxB = d; }
      if (maxA <= minB + eps || maxB <= minA + eps) return false;
    }
  }
  return true;
}

const boxesTouch = (a: [number, number, number, number], b: [number, number, number, number]) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

function obstacle(item: SceneItem, entry: SceneCatalogEntry | null): Polygon | null {
  if (!OBSTACLE_KINDS.includes(item.kind)) return null;
  // Głośnik podwieszony i dekoracja na stole nie stoją na podłodze.
  if (item.kind === 'speaker' && item.params.stack === 'flown') return null;
  if (item.kind === 'decor' && item.z > 0.05) return null;
  const shape = sceneItemShape(item, entry);
  return shape.type === 'circle' ? circle(shape.center.x, shape.center.y, shape.radius, 24) : shape.points.map((pt) => [pt.x, pt.y] as [number, number]);
}

/** Ściana sali jako przeszkoda w `ClearanceRing.blockers`. */
export const CLEARANCE_WALL = 'wall';

export interface ClearanceRing {
  id: string;
  points: Polygon;
  conflict: boolean;
  /** Co zabiera przejście: id innych elementów (pierścień albo przeszkoda) i `CLEARANCE_WALL` — ściana sali. */
  blockers: string[];
  /** Przejście wokół tego elementu [m] (własne albo sali). */
  passage: number;
}
export interface ClearanceResult {
  rings: ClearanceRing[];
  /** Elementy bez wystarczającego przejścia. */
  conflicts: number;
}

/**
 * Pierścienie przejść (krzesła + połowa przejścia elementu — własnego albo sali): nachodzące na siebie pierścienie, a także
 * za mało miejsca (całe przejście) do przeszkód na podłodze (scena, schody, słupy, stanowisko DJ, głośniki) i do ścian sali.
 */
export function clearanceCheck(
  items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, passage: number, walls: number[],
): ClearanceResult {
  const list = items.filter((item) => RING_KINDS.includes(item.kind)).map((item) => {
    const own = itemPassage(item, passage);
    const half = clearanceRing(item, own / 2);
    const full = clearanceRing(item, own);
    return half && full ? { item, own, half, full, halfBox: bbox(half), fullBox: bbox(full), blockers: [] as string[] } : null;
  }).filter((v): v is NonNullable<typeof v> => !!v);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (boxesTouch(a.halfBox, b.halfBox) && convexOverlap(a.half, b.half)) { a.blockers.push(b.item.id); b.blockers.push(a.item.id); }
    }
  }
  const obstacles = items.map((item) => ({ id: item.id, poly: obstacle(item, entryOf(item)) }))
    .filter((v): v is { id: string; poly: Polygon } => !!v.poly).map((o) => ({ ...o, box: bbox(o.poly) }));
  const segments: { poly: Polygon; box: [number, number, number, number] }[] = [];
  for (let k = 0; k + 3 < walls.length; k += 4) {
    const poly: Polygon = [[walls[k], walls[k + 1]], [walls[k + 2], walls[k + 3]]];
    const box = bbox(poly);
    segments.push({ poly, box: [box[0] - 1e-6, box[1] - 1e-6, box[2] + 1e-6, box[3] + 1e-6] });
  }
  for (const ring of list) {
    for (const o of obstacles) {
      if (boxesTouch(ring.fullBox, o.box) && convexOverlap(ring.full, o.poly)) ring.blockers.push(o.id);
    }
    if (segments.some((w) => boxesTouch(ring.fullBox, w.box) && convexOverlap(ring.full, w.poly))) ring.blockers.push(CLEARANCE_WALL);
  }
  const rings = list.map((r) => ({ id: r.item.id, points: r.half, conflict: r.blockers.length > 0, blockers: r.blockers, passage: r.own }));
  return { rings, conflicts: rings.filter((r) => r.conflict).length };
}

// MARK: Linia głośników

/** Odcinek linii głośników (wzdłuż osi poprzecznej elementu). */
export function speakerLineSegment(item: SceneItem): [number, number, number, number] {
  const half = num(item.params.length, 8) / 2;
  const t = rad(item.rotation);
  const dx = -Math.sin(t) * half;
  const dy = Math.cos(t) * half;
  return [item.x - dx, item.y - dy, item.x + dx, item.y + dy];
}

/**
 * Przyciąganie głośnika do najbliższej linii głośników: front skrzyni (środek głośnika + `front`) ląduje na linii, gdy jest
 * od niej bliżej niż `max`; zwraca nowy środek głośnika.
 */
export function snapToSpeakerLine(
  x: number, y: number, items: SceneItem[], front: { dx: number; dy: number }, max = 0.4,
): { x: number; y: number } | null {
  let best: { x: number; y: number; d: number } | null = null;
  const fx = x + front.dx;
  const fy = y + front.dy;
  for (const line of items) {
    if (line.kind !== 'speaker_line') continue;
    const half = num(line.params.length, 8) / 2;
    const t = rad(line.rotation);
    const dx = fx - line.x;
    const dy = fy - line.y;
    const lx = dx * Math.cos(t) + dy * Math.sin(t);
    const ly = -dx * Math.sin(t) + dy * Math.cos(t);
    if (Math.abs(lx) > max || Math.abs(ly) > half + 0.2) continue;
    if (best && Math.abs(lx) >= best.d) continue;
    const along = Math.max(-half, Math.min(half, ly));
    best = { x: line.x - along * Math.sin(t) - front.dx, y: line.y + along * Math.cos(t) - front.dy, d: Math.abs(lx) };
  }
  return best ? { x: r3(best.x), y: r3(best.y) } : null;
}

// MARK: Pokrycie głośników

export interface CoverageRay {
  from: Point3;
  to: Point3;
  /** Oś skrzyni (inaczej krawędź pokrycia). */
  aim: boolean;
  /** Promień trafia w wysokość uszu widowni (inaczej ucięty). */
  hit: boolean;
}

export interface SpeakerCoverage {
  rays: CoverageRay[];
  /** Ślad pokrycia na wysokości uszu (narożniki), gdy znane są oba kąty i jest jedna skrzynia. */
  footprint: Point3[] | null;
  /** Odległość w poziomie od frontu skrzyni do miejsca, w które trafia jej oś [m] (osie nietrafiające — pominięte). */
  distances: number[];
}

/** Powierzchnie predykcji stojące (uszy 1,7 m) jako wielokąty. */
export function standingAreas(items: SceneItem[]): Polygon[] {
  return items.filter((item) => item.kind === 'audience' && audienceKind(item) === 'standing').map((item) => {
    const shape = sceneItemShape(item, null);
    return shape.type === 'polygon' ? shape.points.map((pt) => [pt.x, pt.y] as [number, number]) : [];
  }).filter((poly) => poly.length >= 3);
}

export function insidePolygon(poly: Polygon, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Oś i krawędzie pokrycia głośnika: z frontu każdej skrzyni do wysokości uszu (1,2 m; na powierzchni stojącej 1,7 m),
 * najdalej `maxLength`. Krawędzie poziome (± połowa kąta poziomego) — dla górnej i dolnej skrzyni, pionowe i ślad pokrycia —
 * dla pojedynczej skrzyni ze znanym kątem pionowym (w gronie pionowe pokrycie zależy od kątów między skrzyniami).
 */
export function speakerCoverage(item: SceneItem, entry: SceneCatalogEntry | null, standing: Polygon[], maxLength = 60): SpeakerCoverage | null {
  if (item.kind !== 'speaker') return null;
  // Skrzynie: bryły głośnika bez części dodatkowych (dalsze siatki skrzyni Meyer Sound, rama, łączniki).
  const cabinets = sceneItemSolids(item, entry).filter((s) => s.shape === 'box' && !s.detail);
  if (!cabinets.length) return null;
  const h = entry?.coverage?.h ?? null;
  const v = entry?.coverage?.v ?? null;
  const rays: CoverageRay[] = [];
  const distances: number[] = [];

  const cast = (from: Point3, dir: Point3, aim: boolean): CoverageRay => {
    const at = (t: number): Point3 => [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
    const plane = (ear: number) => (Math.abs(dir[2]) > 1e-6 ? (ear - from[2]) / dir[2] : -1);
    let t = plane(AUDIENCE_EAR_M.seated);
    if (t > 0) {
      const p = at(t);
      if (standing.some((poly) => insidePolygon(poly, p[0], p[1]))) {
        const t2 = plane(AUDIENCE_EAR_M.standing);
        if (t2 > 0) t = t2;
      }
    }
    const hit = t > 0 && t <= maxLength;
    return { from, to: at(hit ? t : maxLength), aim, hit };
  };

  const frame = (index: number) => {
    const s = cabinets[index];
    const yaw = rad(s.yaw);
    const pitch = rad(s.pitch);
    const f: Point3 = [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch)];
    const l: Point3 = [-Math.sin(yaw), Math.cos(yaw), 0];
    const u: Point3 = [Math.sin(pitch) * Math.cos(yaw), Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
    const front: Point3 = [s.center[0] + f[0] * s.size[0] / 2, s.center[1] + f[1] * s.size[0] / 2, s.center[2] + f[2] * s.size[0] / 2];
    /** Kierunek: `a` — w lewo od osi, `b` — w dół od osi [°]. */
    const dir = (a: number, b: number): Point3 => {
      const ca = Math.cos(rad(a)); const sa = Math.sin(rad(a)); const cb = Math.cos(rad(b)); const sb = Math.sin(rad(b));
      const d: Point3 = [f[0] * ca * cb + l[0] * sa * cb - u[0] * sb, f[1] * ca * cb + l[1] * sa * cb - u[1] * sb, f[2] * ca * cb + l[2] * sa * cb - u[2] * sb];
      const len = Math.hypot(d[0], d[1], d[2]);
      return [d[0] / len, d[1] / len, d[2] / len];
    };
    return { front, dir };
  };

  cabinets.forEach((_, k) => {
    const { front, dir } = frame(k);
    const ray = cast(front, dir(0, 0), true);
    rays.push(ray);
    if (ray.hit) distances.push(Math.round(Math.hypot(ray.to[0] - front[0], ray.to[1] - front[1]) * 10) / 10);
  });
  if (h) {
    for (const k of Array.from(new Set([0, cabinets.length - 1]))) {
      const { front, dir } = frame(k);
      rays.push(cast(front, dir(h / 2, 0), false), cast(front, dir(-h / 2, 0), false));
    }
  }
  let footprint: Point3[] | null = null;
  if (v && cabinets.length === 1) {
    const { front, dir } = frame(0);
    rays.push(cast(front, dir(0, v / 2), false), cast(front, dir(0, -v / 2), false));
    if (h) footprint = [[h / 2, -v / 2], [-h / 2, -v / 2], [-h / 2, v / 2], [h / 2, v / 2]].map(([a, b]) => cast(front, dir(a, b), false).to);
  }
  return { rays, footprint, distances };
}

// MARK: Predykcja ciśnienia (u451)

/**
 * Mapa predykcji: zakres barw od najgłośniejszego miejsca [dB] (niżej — bez barwy) i krycie warstwy w widoku. Barwy jak w MAPP 3D:
 * czerwień (najgłośniej) → pomarańcz → żółć → zieleń → błękit → granat.
 */
export const SPL_MAP = { floor: -24, opacity: 0.6, cells: 160, minStep: 0.2, maxStep: 1, nearM: 1, maxCut: -40, top: 0.95 } as const;
const SPL_STOPS: [number, [number, number, number]][] = [
  [0, [224, 49, 49]], [-3, [247, 103, 7]], [-6, [252, 196, 25]], [-9, [148, 216, 45]], [-12, [64, 192, 87]],
  [-15, [32, 201, 151]], [-18, [34, 184, 207]], [-21, [51, 154, 240]], [-24, [54, 79, 199]],
];

export interface SplMap {
  /** Punkty siatki: x0 + i · step, y0 + j · step (i < cols, j < rows). */
  x0: number; y0: number; step: number; cols: number; rows: number;
  /**
   * Poziom [dB] względem poziomu, od którego głośniej jest w 5% punktów (`SPL_MAP.top` — tuż przy głośnikach poziom rośnie bez
   * końca, więc odniesieniem nie jest najgłośniejszy punkt), wiersz po wierszu (j · cols + i); NaN — poza powierzchnią predykcji.
   */
  values: Float32Array;
  /** Skrzynie liczone w predykcji. */
  sources: number;
}

interface SplSource { front: Point3; f: Point3; l: Point3; u: Point3; h: number | null; v: number | null }

/**
 * Skrzynie do predykcji: głośniki bez subwooferów (pokrycie z kart dotyczy głośników szerokopasmowych); każda skrzynia ze swoim
 * frontem i kierunkiem (pochylenie w gronie). Kąt pionowy skrzyni systemu liniowego bez kąta z karty — rozwarcie do sąsiadów
 * w gronie (najmniej 4°; w gronie pionowe pokrycie daje układ skrzyń, nie jedna skrzynia).
 */
function splSources(items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null): SplSource[] {
  const out: SplSource[] = [];
  for (const item of items) {
    if (item.kind !== 'speaker') continue;
    const entry = entryOf(item);
    if (speakerIsSub(entry)) continue;
    const cabinets = sceneItemSolids(item, entry).filter((s) => s.shape === 'box' && !s.detail);
    const h = entry?.coverage?.h ?? null;
    const v = entry?.coverage?.v ?? null;
    const line = !v && cabinets.length > 1 && entry !== null && speakerFamily(entry) === 'line';
    cabinets.forEach((s, k) => {
      const yaw = rad(s.yaw);
      const pitch = rad(s.pitch);
      const f: Point3 = [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch)];
      const l: Point3 = [-Math.sin(yaw), Math.cos(yaw), 0];
      const u: Point3 = [Math.sin(pitch) * Math.cos(yaw), Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
      const front: Point3 = [s.center[0] + f[0] * s.size[0] / 2, s.center[1] + f[1] * s.size[0] / 2, s.center[2] + f[2] * s.size[0] / 2];
      let vk = v;
      if (line) {
        const near = [cabinets[k - 1], cabinets[k + 1]].filter(Boolean).map((n) => Math.abs(n.pitch - s.pitch));
        vk = Math.max(4, near.reduce((a, b) => a + b, 0) / near.length);
      }
      out.push({ front, f, l, u, h, v: vk });
    });
  }
  return out;
}

/** Tłumienie poza osią [dB]: −6 dB na krawędzi kąta pokrycia (jak w kartach producentów), dalej szybciej; kąt nieznany — bez tłumienia. */
const lobe = (angle: number, cover: number | null) => (cover && cover > 0 && cover < 360 ? -6 * (angle / (cover / 2)) ** 2 : 0);

/**
 * Szacunkowa predykcja ciśnienia (u451, nie MAPP): na wysokości uszu (1,2 m, na powierzchni stojącej 1,7 m) w siatce nad
 * `bounds`, a gdy w scenie są powierzchnie predykcji — tylko na nich. Każda skrzynia tak samo głośna; poziom maleje z odległością
 * (−6 dB na podwojenie, od 1 m) i z kątem od osi (−6 dB na krawędzi kąta pokrycia z karty, w poziomie i w pionie osobno, najwyżej
 * −40 dB); skrzynie sumowane energetycznie. Wynik względem poziomu przekraczanego w 5% punktów. `null` — brak głośników do predykcji.
 */
export function splPrediction(
  items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, bounds: [number, number, number, number],
): SplMap | null {
  const sources = splSources(items, entryOf);
  if (!sources.length) return null;
  const areas = items.filter((i) => i.kind === 'audience').map((item) => {
    const shape = sceneItemShape(item, null);
    return { poly: shape.type === 'polygon' ? shape.points.map((pt) => [pt.x, pt.y] as [number, number]) : [], ear: AUDIENCE_EAR_M[audienceKind(item)] };
  }).filter((a) => a.poly.length >= 3);
  let [x0, y0, x1, y1] = bounds;
  if (areas.length) {
    const xs = areas.flatMap((a) => a.poly.map((p) => p[0]));
    const ys = areas.flatMap((a) => a.poly.map((p) => p[1]));
    [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const step = Math.min(SPL_MAP.maxStep, Math.max(SPL_MAP.minStep, Math.max(x1 - x0, y1 - y0) / SPL_MAP.cells));
  const cols = Math.max(2, Math.ceil((x1 - x0) / step) + 1);
  const rows = Math.max(2, Math.ceil((y1 - y0) / step) + 1);
  const values = new Float32Array(cols * rows).fill(Number.NaN);
  const levels: number[] = [];
  for (let j = 0; j < rows; j++) {
    const y = y0 + j * step;
    for (let i = 0; i < cols; i++) {
      const x = x0 + i * step;
      let ear: number = AUDIENCE_EAR_M.seated;
      if (areas.length) {
        const area = areas.find((a) => insidePolygon(a.poly, x, y));
        if (!area) continue;
        ear = area.ear;
      }
      let energy = 0;
      for (const s of sources) {
        const d: Point3 = [x - s.front[0], y - s.front[1], ear - s.front[2]];
        const df = d[0] * s.f[0] + d[1] * s.f[1] + d[2] * s.f[2];
        const dl = d[0] * s.l[0] + d[1] * s.l[1] + d[2] * s.l[2];
        const du = d[0] * s.u[0] + d[1] * s.u[1] + d[2] * s.u[2];
        const r = Math.max(SPL_MAP.nearM, Math.hypot(df, dl, du));
        const ah = (Math.atan2(dl, df) * 180) / Math.PI;
        const av = (Math.atan2(du, Math.hypot(df, dl)) * 180) / Math.PI;
        const level = Math.max(SPL_MAP.maxCut, lobe(ah, s.h) + lobe(av, s.v)) - 20 * Math.log10(r);
        energy += 10 ** (level / 10);
      }
      const db = 10 * Math.log10(energy);
      values[j * cols + i] = db;
      levels.push(db);
    }
  }
  if (!levels.length) return null;
  levels.sort((a, b) => a - b);
  const ref = levels[Math.min(levels.length - 1, Math.floor(levels.length * SPL_MAP.top))];
  for (let k = 0; k < values.length; k++) values[k] -= ref;
  return { x0, y0, step, cols, rows, values, sources: sources.length };
}

/**
 * Barwa poziomu [dB względem odniesienia mapy] z mapy MAPP (gradient między stopniami co 3 dB; głośniej niż 0 dB — czerwień);
 * poniżej `SPL_MAP.floor` i NaN — `null`.
 */
export function splColor(db: number): [number, number, number] | null {
  if (!Number.isFinite(db) || db < SPL_MAP.floor) return null;
  if (db >= 0) return SPL_STOPS[0][1];
  for (let k = 1; k < SPL_STOPS.length; k++) {
    const [a, ca] = SPL_STOPS[k - 1];
    const [b, cb] = SPL_STOPS[k];
    if (db >= b) {
      const t = (a - db) / (a - b);
      return [0, 1, 2].map((c) => Math.round(ca[c] + (cb[c] - ca[c]) * Math.max(0, Math.min(1, t)))) as [number, number, number];
    }
  }
  return SPL_STOPS[SPL_STOPS.length - 1][1];
}

/** Obraz mapy (RGBA, wiersz 0 — y0): barwy poziomów, poza powierzchnią i poniżej zakresu — przezroczyste. */
export function splPixels(map: SplMap): Uint8ClampedArray {
  const out = new Uint8ClampedArray(map.cols * map.rows * 4);
  for (let k = 0; k < map.values.length; k++) {
    const c = splColor(map.values[k]);
    if (!c) continue;
    out.set([c[0], c[1], c[2], 255], k * 4);
  }
  return out;
}

/** Barwy legendy od 0 dB do `SPL_MAP.floor` co 3 dB. */
export const SPL_LEGEND = SPL_STOPS.map(([db, c]) => ({ db, color: `rgb(${c[0]}, ${c[1]}, ${c[2]})` }));
