/**
 * Obszary sali (tryb „Sala” edytora, `scene.shapes`): prostokąty i owale rysowane przeciąganiem po podłodze — „Dodaj”,
 * „Odejmij” albo „Część wspólna”. Sala bazowa (sala bez rzutu: wymiary albo narożniki i łuki; z rzutem obiektu: wybrane
 * części sal albo zakres rzutu) zostaje bez zmian, a każdy obszar przesuwa się, zmienia i usuwa osobno.
 * Obszary działają po kolei, jak warstwy w programie graficznym (od u398): sala bazowa, potem każdy obszar w kolejności z listy —
 * dodany dochodzi, odjęty wycina, część wspólna przycina wszystko, co jest przed nią. Owal dodany po prostokątnej części wspólnej
 * wychodzi więc poza nią (ściany po łuku); do u398 części wspólne i odjęte działały zawsze na końcu.
 *
 * Od u411 obszar „Podłoga” (`op: 'floor'`) nie zmienia sali ani ścian — to strefa podłogi z własną nawierzchnią (`floor`: część
 * sali z dywanem, część z parkietem); w edytorze i w plikach leży na podłodze sali.
 *
 * Wynik: ściany — odcinki granicy (sala po lewej stronie odcinka; `shapeWalls` — tylko z krawędzi obszarów, do dołożenia
 * do ścian z rzutu obiektu) i pierścienie granicy (zewnętrzne przeciwnie do wskazówek zegara, otwory — zgodnie z nimi),
 * z których podłoga dzieli się na trójkąty (otwory dołączone mostkiem do obrysu, jak w earcut). Ten sam algorytm na Macu:
 * `SceneRoomRegion` w `VisualizationModels.swift`.
 */

import type { SceneFloor } from './visualizationScene';

export type RoomShapeOp = 'add' | 'cut' | 'intersect' | 'floor';
export type RoomShapeKind = 'rect' | 'ellipse';

export interface SceneRoomShape {
  id: string;
  op: RoomShapeOp;
  kind: RoomShapeKind;
  /** Środek kształtu w układzie rzutu [m]. */
  x: number;
  y: number;
  /** Wymiar wzdłuż osi X kształtu (przed obrotem) [m]. */
  length: number;
  /** Wymiar wzdłuż osi Y kształtu (przed obrotem) [m]. */
  width: number;
  /** Obrót [°], przeciwnie do wskazówek zegara. */
  rotation: number;
  /** Strefa podłogi (`op: 'floor'`, u411): nawierzchnia — wzór albo próbka ze zdjęcia; brak — dywan w kolorze domyślnym. */
  floor?: SceneFloor;
}

/** Strefa podłogi bez opisanej nawierzchni — dywan (najczęstszy przypadek: dywan w części sali). */
export const FLOOR_ZONE_DEFAULT: SceneFloor = { kind: 'carpet' };

/** Obszary zmieniające salę (bez stref podłogi). */
export const roomShapesOnly = (shapes: SceneRoomShape[]) => shapes.filter((s) => s.op !== 'floor');

export type Ring = [number, number][];

export interface RoomRegion {
  /** Ściany: odcinki granicy sali (płaska lista x1, y1, x2, y2; sala po lewej stronie odcinka). */
  walls: number[];
  /** Ściany z krawędzi obszarów (bez krawędzi sali bazowej) — z rzutem obiektu dochodzą do ścian z rzutu. */
  shapeWalls: number[];
  /** Pierścienie granicy: zewnętrzne przeciwnie do wskazówek zegara, otwory — zgodnie z nimi. */
  rings: Ring[];
}

export const ROOM_MAX_SHAPES = 30;
export const ROOM_SHAPE_LIMITS = { min: 0.1, max: 300 };
export const ROOM_SHAPE_LABELS: Record<RoomShapeKind, string> = { rect: 'prostokąt', ellipse: 'owal' };
/** Działania obszarów w kolejności przycisków, z opisem do dymków. */
export const ROOM_SHAPE_OPS: { op: RoomShapeOp; label: string; hint: string }[] = [
  { op: 'add', label: 'Dodaj', hint: 'Obszar dochodzi do sali (dobudówka, wnęka, taras).' },
  { op: 'cut', label: 'Odejmij', hint: 'Obszar wycina salę (ścięty narożnik, filar, klatka schodowa, atrium) — także z dodanych.' },
  { op: 'intersect', label: 'Część wspólna', hint: 'Zostaje tylko część sali wspólna z obszarem (np. sala przycięta do półkola).' },
  { op: 'floor', label: 'Podłoga', hint: 'Strefa podłogi z własną nawierzchnią (np. dywan w części sali, parkiet przy scenie) — sala i ściany bez zmian.' },
];
/** Kolory obszarów na widoku: dodawane — zielone, odejmowane — czerwone, części wspólne — niebieskie, strefy podłogi — złote. */
export const ROOM_SHAPE_COLORS: Record<RoomShapeOp, string> = { add: '#2f9e44', cut: '#e03131', intersect: '#1c7ed6', floor: '#d3bb73' };
/** Przyciąganie obszarów do ścian, narożników i innych obszarów [m]. */
export const ROOM_SNAP_M = 0.25;

/** Owal jako wielokąt (48 boków). */
const ELLIPSE_STEPS = 48;
/** Punkty granicy na siatce 0,1 mm (te same punkty z obu przecinających się krawędzi). */
const GRID = 1e4;
const snapGrid = (v: number) => Math.round(v * GRID) / GRID;
/** Odległość punktów próbnych od krawędzi przy sprawdzaniu, po której stronie jest sala [m]. */
const SIDE_EPS = 1e-6;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Kąt w (−180°, 180°], co 0,1° (jak obrót elementów). */
const normalizeRotation = (deg: number) => {
  const d = ((deg % 360) + 360) % 360;
  return Math.round((d > 180 ? d - 360 : d) * 10) / 10;
};

/** Obrys kształtu na rzucie (przeciwnie do wskazówek zegara). */
export function roomShapeRing(shape: SceneRoomShape): Ring {
  const t = (shape.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const hx = shape.length / 2;
  const hy = shape.width / 2;
  const local: [number, number][] = shape.kind === 'ellipse'
    ? Array.from({ length: ELLIPSE_STEPS }, (_, k) => {
      const a = (2 * Math.PI * k) / ELLIPSE_STEPS;
      return [hx * Math.cos(a), hy * Math.sin(a)] as [number, number];
    })
    : [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  return local.map(([lx, ly]) => [shape.x + lx * c - ly * s, shape.y + lx * s + ly * c] as [number, number]);
}

/** Uchwyt rozmiaru kształtu: narożnik (+długość/2, +szerokość/2) po obrocie. */
export function roomShapeCorner(shape: SceneRoomShape): [number, number] {
  const t = (shape.rotation * Math.PI) / 180;
  const hx = shape.length / 2;
  const hy = shape.width / 2;
  return [shape.x + hx * Math.cos(t) - hy * Math.sin(t), shape.y + hx * Math.sin(t) + hy * Math.cos(t)];
}

/** Pole ze znakiem (dodatnie — przeciwnie do wskazówek zegara). */
export function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    area += ax * by - bx * ay;
  }
  return area / 2;
}

/** Punkt w wielokącie (parzystość przecięć). */
export function insideRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Kształt z żądania (zapis sceny): rodzaj, położenie, wymiary 0,1–300 m — inaczej błąd po polsku. */
export function checkRoomShape(value: unknown, index: number): SceneRoomShape | string {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const op: RoomShapeOp | null = raw.op === 'add' || raw.op === 'cut' || raw.op === 'intersect' || raw.op === 'floor' ? raw.op : null;
  const kind: RoomShapeKind | null = raw.kind === 'rect' ? 'rect' : raw.kind === 'ellipse' ? 'ellipse' : null;
  const label = `Kształt sali ${index + 1}`;
  if (!op || !kind) return `${label}: nieznany rodzaj.`;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const rotation = Number(raw.rotation ?? 0);
  if (![x, y, rotation].every(Number.isFinite) || Math.abs(x) > 1000 || Math.abs(y) > 1000) return `${label}: położenie poza zakresem.`;
  const length = Number(raw.length);
  const width = Number(raw.width);
  const sized = (v: number) => Number.isFinite(v) && v >= ROOM_SHAPE_LIMITS.min && v <= ROOM_SHAPE_LIMITS.max;
  if (!sized(length) || !sized(width)) return `${label}: wymiary od 0,1 do ${ROOM_SHAPE_LIMITS.max} m.`;
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(raw.id) ? raw.id : `k${index + 1}`;
  return { id, op, kind, x: r3(x), y: r3(y), length: r3(length), width: r3(width), rotation: normalizeRotation(rotation) };
}

/** Zakres odcinków (płaska lista x1, y1, x2, y2): [x0, y0, x1, y1]; `null` — brak odcinków. */
export function segmentsBounds(flat: number[]): [number, number, number, number] | null {
  if (flat.length < 4) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    x0 = Math.min(x0, flat[i]);
    x1 = Math.max(x1, flat[i]);
    y0 = Math.min(y0, flat[i + 1]);
    y1 = Math.max(y1, flat[i + 1]);
  }
  return [x0, y0, x1, y1];
}

interface Edge { ax: number; ay: number; bx: number; by: number; poly: number }

/** Sala z obszarami dla jednej sali bazowej (sala bez rzutu). */
export function composeRoomRegion(base: Ring, shapes: SceneRoomShape[]): RoomRegion {
  return composeVenueRegion([base], shapes);
}

/**
 * Sala z obszarami: sale bazowe, potem obszary po kolei (dodany ∪, odjęty −, część wspólna ∩). Krawędzie wszystkich obrysów dzielą się
 * w punktach przecięć (i na końcach odcinków współliniowych); kawałek jest ścianą, gdy po jednej stronie jest sala, a po
 * drugiej nie. Bez obszarów — obrysy sal bazowych bez zmian.
 */
export function composeVenueRegion(bases: Ring[], allShapes: SceneRoomShape[]): RoomRegion {
  const usable = bases.filter((b) => b.length >= 3);
  const shapes = roomShapesOnly(allShapes);
  if (!shapes.length) {
    const walls = usable.flatMap((base) => base.flatMap((a, i) => {
      const b = base[(i + 1) % base.length];
      return [a[0], a[1], b[0], b[1]];
    }));
    return { walls, shapeWalls: [], rings: usable.map((base) => (ringArea(base) >= 0 ? base : [...base].reverse())) };
  }
  const polys = [
    ...usable.map((ring) => ({ ring, op: 'add' as RoomShapeOp })),
    ...shapes.map((s) => ({ ring: roomShapeRing(s), op: s.op })),
  ];
  const layers = polys.slice(usable.length);
  const inside = (x: number, y: number) => {
    let hit = usable.some((r) => insideRing(r, x, y));
    for (const layer of layers) {
      const within = insideRing(layer.ring, x, y);
      hit = layer.op === 'add' ? hit || within : layer.op === 'cut' ? hit && !within : hit && within;
    }
    return hit;
  };
  const fromShape = (poly: number) => poly >= usable.length;
  const edges: Edge[] = [];
  polys.forEach((p, poly) => p.ring.forEach((a, i) => {
    const b = p.ring[(i + 1) % p.ring.length];
    edges.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], poly });
  }));
  const segments: Segment[] = [];
  for (const e of edges) {
    const rx = e.bx - e.ax;
    const ry = e.by - e.ay;
    const len2 = rx * rx + ry * ry;
    if (len2 < 1e-12) continue;
    const len = Math.sqrt(len2);
    const minX = Math.min(e.ax, e.bx) - 1e-6;
    const maxX = Math.max(e.ax, e.bx) + 1e-6;
    const minY = Math.min(e.ay, e.by) - 1e-6;
    const maxY = Math.max(e.ay, e.by) + 1e-6;
    const ts = [0, 1];
    for (const f of edges) {
      if (f.poly === e.poly) continue;
      if (Math.max(f.ax, f.bx) < minX || Math.min(f.ax, f.bx) > maxX || Math.max(f.ay, f.by) < minY || Math.min(f.ay, f.by) > maxY) continue;
      const sx = f.bx - f.ax;
      const sy = f.by - f.ay;
      const slen = Math.hypot(sx, sy);
      if (slen < 1e-9) continue;
      const qx = f.ax - e.ax;
      const qy = f.ay - e.ay;
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) > 1e-10 * len * slen) {
        const t = (qx * sy - qy * sx) / denom;
        const u = (qx * ry - qy * rx) / denom;
        if (t > -1e-9 && t < 1 + 1e-9 && u > -1e-9 && u < 1 + 1e-9) ts.push(Math.min(1, Math.max(0, t)));
      } else if (Math.abs(qx * ry - qy * rx) / len < 1e-7) {
        // Współliniowe: końce drugiego odcinka dzielą ten odcinek.
        for (const [px, py] of [[f.ax, f.ay], [f.bx, f.by]]) {
          const t = ((px - e.ax) * rx + (py - e.ay) * ry) / len2;
          if (t > 0 && t < 1) ts.push(t);
        }
      }
    }
    ts.sort((a, b) => a - b);
    // Strona sali — w środku kawałka na samej krawędzi (bez zaokrąglenia), punkty próbne o 1 µm w bok.
    const nx = (-ry / len) * SIDE_EPS;
    const ny = (rx / len) * SIDE_EPS;
    let t0 = 0;
    let px0 = snapGrid(e.ax);
    let py0 = snapGrid(e.ay);
    for (let k = 1; k < ts.length; k++) {
      const t1 = ts[k];
      const px1 = snapGrid(e.ax + rx * t1);
      const py1 = snapGrid(e.ay + ry * t1);
      if (px1 === px0 && py1 === py0) continue;
      const mx = e.ax + (rx * (t0 + t1)) / 2;
      const my = e.ay + (ry * (t0 + t1)) / 2;
      const left = inside(mx + nx, my + ny);
      const right = inside(mx - nx, my - ny);
      if (left !== right) segments.push({ points: left ? [px0, py0, px1, py1] : [px1, py1, px0, py0], shape: fromShape(e.poly) });
      t0 = t1;
      px0 = px1;
      py0 = py1;
    }
  }
  const merged = mergeNearPoints(segments);
  const walls = merged.map((s) => s.points);
  return { walls: walls.flat(), shapeWalls: merged.filter((s) => s.shape).flatMap((s) => s.points), rings: chainRings(walls) };
}

/** Odcinek granicy; `shape` — z krawędzi obszaru (nie sali bazowej). */
interface Segment { points: [number, number, number, number]; shape: boolean }

/**
 * Końce odcinków bliższe niż 0,2 mm — jeden punkt (ten sam punkt policzony z dwóch krawędzi może wypaść w sąsiednich
 * oczkach siatki); odcinki zerowe i powtórzone (wspólne krawędzie kształtów) — bez powtórzeń.
 */
function mergeNearPoints(segments: Segment[]): Segment[] {
  const cells = new Map<string, [number, number]>();
  const point = (x: number, y: number): [number, number] => {
    const ix = Math.round(x * GRID);
    const iy = Math.round(y * GRID);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const found = cells.get(`${ix + dx},${iy + dy}`);
        if (found) return found;
      }
    }
    const p: [number, number] = [x, y];
    cells.set(`${ix},${iy}`, p);
    return p;
  };
  const seen = new Set<string>();
  const out: Segment[] = [];
  for (const s of segments) {
    const a = point(s.points[0], s.points[1]);
    const b = point(s.points[2], s.points[3]);
    if (a === b) continue;
    const points: [number, number, number, number] = [a[0], a[1], b[0], b[1]];
    const key = points.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ points, shape: s.shape });
  }
  return out;
}

/**
 * Odcinki granicy (sala po lewej) w pierścienie: w punkcie z kilkoma wyjściami — najostrzejszy skręt w lewo (dwie części
 * stykające się narożnikiem zostają osobnymi pierścieniami).
 */
function chainRings(segments: [number, number, number, number][]): Ring[] {
  const keyOf = (x: number, y: number) => `${x},${y}`;
  const outgoing = new Map<string, number[]>();
  segments.forEach((s, i) => {
    const key = keyOf(s[0], s[1]);
    const list = outgoing.get(key);
    if (list) list.push(i); else outgoing.set(key, [i]);
  });
  const used = segments.map(() => false);
  const rings: Ring[] = [];
  for (let first = 0; first < segments.length; first++) {
    if (used[first]) continue;
    used[first] = true;
    const start = keyOf(segments[first][0], segments[first][1]);
    const ring: Ring = [[segments[first][0], segments[first][1]]];
    let current = segments[first];
    let closed = false;
    for (let guard = 0; guard <= segments.length; guard++) {
      const end = keyOf(current[2], current[3]);
      if (end === start) { closed = true; break; }
      const options = (outgoing.get(end) ?? []).filter((j) => !used[j]);
      if (!options.length) break;
      const inX = current[2] - current[0];
      const inY = current[3] - current[1];
      let best = options[0];
      let bestTurn = -Infinity;
      for (const j of options) {
        const s = segments[j];
        const outX = s[2] - s[0];
        const outY = s[3] - s[1];
        let turn = Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY);
        if (Math.abs(turn) >= Math.PI - 1e-12) turn = -Math.PI;
        if (turn > bestTurn) { bestTurn = turn; best = j; }
      }
      used[best] = true;
      ring.push([segments[best][0], segments[best][1]]);
      current = segments[best];
    }
    if (closed && ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** Pierścień bez punktów leżących na prostej między sąsiadami. */
function simplifyRing(ring: Ring): Ring {
  const out: Ring = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const bcx = c[0] - b[0];
    const bcy = c[1] - b[1];
    const cross = abx * bcy - aby * bcx;
    const dot = abx * bcx + aby * bcy;
    if (Math.abs(cross) <= 1e-9 * Math.hypot(abx, aby) * Math.hypot(bcx, bcy) && dot > 0) continue;
    out.push(b);
  }
  return out.length >= 3 ? out : ring;
}

const same = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1];

/** Odcinki p–q i c–d przecinają się wewnątrz obu (bez dotykania końcami). */
function crosses(p: [number, number], q: [number, number], c: [number, number], d: [number, number]): boolean {
  const orient = (a: [number, number], b: [number, number], x: [number, number]) => (b[0] - a[0]) * (x[1] - a[1]) - (b[1] - a[1]) * (x[0] - a[0]);
  const o1 = orient(p, q, c);
  const o2 = orient(p, q, d);
  const o3 = orient(c, d, p);
  const o4 = orient(c, d, q);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** Otwór dołączony do obrysu mostkiem od najdalej wysuniętego w +X punktu otworu do widocznego narożnika obrysu. */
function bridgeHole(poly: Ring, hole: Ring, pending: Ring[]): Ring {
  let hi = 0;
  for (let i = 1; i < hole.length; i++) if (hole[i][0] > hole[hi][0]) hi = i;
  const h = hole[hi];
  const order = poly.map((p, j) => ({ j, d: (p[0] - h[0]) ** 2 + (p[1] - h[1]) ** 2, right: p[0] > h[0] + 1e-9 }))
    .sort((a, b) => (a.right === b.right ? a.d - b.d : a.right ? -1 : 1));
  const blockers = [poly, hole, ...pending];
  let chosen = order[0]?.j ?? 0;
  for (const { j } of order) {
    const v = poly[j];
    const blocked = blockers.some((ring) => ring.some((c, k) => {
      const d = ring[(k + 1) % ring.length];
      if (same(c, h) || same(d, h) || same(c, v) || same(d, v)) return false;
      return crosses(h, v, c, d);
    }));
    if (!blocked) { chosen = j; break; }
  }
  const rotated = [...hole.slice(hi), ...hole.slice(0, hi)];
  return [...poly.slice(0, chosen + 1), ...rotated, h, poly[chosen], ...poly.slice(chosen + 1)];
}

/** Ucho trójkątów (obrys przeciwnie do wskazówek zegara); punkty równe narożnikom ucha (mostki otworów) go nie blokują. */
function earClip(points: Ring): number[] {
  const n = points.length;
  if (n < 3) return [];
  const idx = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  const cross = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]) =>
    cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length];
      const ib = idx[i];
      const ic = idx[(i + 1) % idx.length];
      const a = points[ia];
      const b = points[ib];
      const c = points[ic];
      if (cross(a, b, c) <= 0) continue;
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && !same(points[j], a) && !same(points[j], b) && !same(points[j], c)
        && inside(points[j], a, b, c))) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** Podłoga z pierścieni granicy: trójkąty (kolejne trójki punktów), otwory wycięte. */
export function regionTriangles(rings: Ring[]): [number, number][] {
  const outers = rings.filter((r) => ringArea(r) > 1e-9).map(simplifyRing);
  const holes = rings.filter((r) => ringArea(r) < -1e-9).map(simplifyRing);
  const holesOf = outers.map(() => [] as Ring[]);
  for (const hole of holes) {
    // Punkt tuż po lewej stronie pierwszej krawędzi otworu — w sali wokół otworu.
    const [ax, ay] = hole[0];
    const [bx, by] = hole[1 % hole.length];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const px = (ax + bx) / 2 - ((by - ay) / len) * 1e-3;
    const py = (ay + by) / 2 + ((bx - ax) / len) * 1e-3;
    let parent = -1;
    outers.forEach((outer, k) => {
      if (insideRing(outer, px, py) && (parent < 0 || ringArea(outer) < ringArea(outers[parent]))) parent = k;
    });
    if (parent >= 0) holesOf[parent].push(hole);
  }
  const out: [number, number][] = [];
  outers.forEach((outer, k) => {
    let poly = outer;
    const pending = [...holesOf[k]].sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
    while (pending.length) {
      const hole = pending.shift()!;
      poly = bridgeHole(poly, hole, pending);
    }
    for (const i of earClip(poly)) out.push(poly[i]);
  });
  return out;
}

// MARK: Sala bazowa, nowe obszary, przyciąganie, wyrównanie

/**
 * Sale bazowe z rzutem obiektu: wybrane części sal (bez wyboru — wszystkie), bez części — prostokąt zakresu rzutu.
 */
export function venueBases(
  parts: { name: string; outline: [number, number][] }[], chosen: string[], zakres: [number, number, number, number] | null,
): Ring[] {
  const picked = parts.filter((p) => p.outline.length >= 3 && (!chosen.length || chosen.includes(p.name))).map((p) => p.outline);
  if (picked.length) return picked;
  if (!zakres) return [];
  const [x0, y0, x1, y1] = zakres;
  return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
}

/** Zakres pierścieni [x0, y0, x1, y1] (lista punktów jak odcinki — para po parze); `null` — brak punktów. */
export function ringsBounds(rings: Ring[]): [number, number, number, number] | null {
  return segmentsBounds(rings.flatMap((ring) => ring.flatMap((p) => [p[0], p[1]])));
}

/** Zakres obszaru (obrys po obrocie). */
export function roomShapeBounds(shape: SceneRoomShape): [number, number, number, number] {
  const ring = roomShapeRing(shape);
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Nowy obszar z przycisku (bez rysowania) w zakresie sali bazowej [x0, y0, x1, y1] — od razu widoczny: dodany prostokąt
 * wystaje za krawędź +Y (dobudówka, wnęka), dodany owal — półkole za krawędzią +X, odjęty prostokąt — ścięty narożnik +X +Y,
 * odjęty owal — otwór w środku (słup, atrium), część wspólna — owal na całą salę (sala przycięta do owalu).
 */
export function newRoomShape(bounds: [number, number, number, number], op: RoomShapeOp, kind: RoomShapeKind, id: string): SceneRoomShape {
  const [x0, y0, x1, y1] = bounds;
  const length = x1 - x0;
  const width = y1 - y0;
  const cx = r2((x0 + x1) / 2);
  const cy = r2((y0 + y1) / 2);
  const size = (v: number) => Math.max(1, Math.round(v * 10) / 10);
  if (op === 'intersect') return { id, op, kind, x: cx, y: cy, length: size(length), width: size(width), rotation: 0 };
  // Strefa podłogi — prostokąt w połowie sali od strony −X (np. dywan pod stołami), owal na środku.
  if (op === 'floor') {
    if (kind === 'rect') return { id, op, kind, x: r2(x0 + length / 4), y: cy, length: size(length / 2), width: size(width), rotation: 0, floor: { ...FLOOR_ZONE_DEFAULT } };
    const d = size(Math.min(length, width) / 2);
    return { id, op, kind, x: cx, y: cy, length: d, width: d, rotation: 0, floor: { ...FLOOR_ZONE_DEFAULT } };
  }
  if (op === 'add' && kind === 'rect') {
    const w = size(width / 4);
    return { id, op, kind, x: cx, y: r2(y1 + w / 4), length: size(length / 3), width: w, rotation: 0 };
  }
  if (op === 'add') {
    const d = size(width / 2);
    return { id, op, kind, x: r2(x1), y: cy, length: d, width: d, rotation: 0 };
  }
  if (kind === 'rect') return { id, op, kind, x: r2(x1), y: r2(y1), length: size(length / 3), width: size(width / 3), rotation: 0 };
  const d = size(Math.min(length, width) / 4);
  return { id, op, kind, x: cx, y: cy, length: d, width: d, rotation: 0 };
}

/**
 * Obszar rysowany przeciąganiem od punktu `start` do `end` (bez obrotu): `square` — kwadrat / koło (Shift), `fromCenter` —
 * od środka (Alt / Option). `null` — za mały (krótsze niż 0,1 m).
 */
export function roomShapeFromDrag(
  start: [number, number], end: [number, number], kind: RoomShapeKind, op: RoomShapeOp, id: string, square: boolean, fromCenter: boolean,
): SceneRoomShape | null {
  let dx = end[0] - start[0];
  let dy = end[1] - start[1];
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  const length = fromCenter ? 2 * Math.abs(dx) : Math.abs(dx);
  const width = fromCenter ? 2 * Math.abs(dy) : Math.abs(dy);
  if (length < ROOM_SHAPE_LIMITS.min || width < ROOM_SHAPE_LIMITS.min) return null;
  const x = fromCenter ? start[0] : start[0] + dx / 2;
  const y = fromCenter ? start[1] : start[1] + dy / 2;
  return {
    id, op, kind, x: r3(x), y: r3(y), length: r3(Math.min(ROOM_SHAPE_LIMITS.max, length)), width: r3(Math.min(ROOM_SHAPE_LIMITS.max, width)), rotation: 0,
    ...(op === 'floor' ? { floor: { ...FLOOR_ZONE_DEFAULT } } : {}),
  };
}

/** Punkty i linie do przyciągania obszarów: narożniki sal bazowych i ścian, krawędzie i środki innych obszarów. */
export interface SnapTargets { points: [number, number][]; xs: number[]; ys: number[] }

export function roomSnapTargets(bases: Ring[], walls: number[], shapes: SceneRoomShape[], except: string | null): SnapTargets {
  const points: [number, number][] = [];
  for (const base of bases) for (const p of base) points.push([p[0], p[1]]);
  for (let i = 0; i + 3 < walls.length; i += 4) points.push([walls[i], walls[i + 1]], [walls[i + 2], walls[i + 3]]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  for (const shape of shapes) {
    if (shape.id === except) continue;
    const [x0, y0, x1, y1] = roomShapeBounds(shape);
    xs.push(x0, x1, shape.x);
    ys.push(y0, y1, shape.y);
    points.push([shape.x, shape.y]);
    for (const p of roomShapeRing(shape)) if (shape.kind === 'rect') points.push([p[0], p[1]]);
  }
  return { points, xs, ys };
}

/**
 * Punkt obszaru z przyciąganiem: najbliższy narożnik w zasięgu `tolerance` (oba wymiary), inaczej osobno X i Y do najbliższej
 * krawędzi; bez przyciągania — siatka `step`. Wynik z informacją, czy coś przyciągnęło (linie pomocnicze na widoku).
 */
export function snapRoomPoint(
  x: number, y: number, targets: SnapTargets, step: number, tolerance = ROOM_SNAP_M,
): { x: number; y: number; snapX: number | null; snapY: number | null } {
  const grid = (v: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
  let best: [number, number] | null = null;
  let bestD = tolerance;
  for (const p of targets.points) {
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d <= bestD) { bestD = d; best = p; }
  }
  if (best) return { x: r3(best[0]), y: r3(best[1]), snapX: best[0], snapY: best[1] };
  const nearest = (value: number, list: number[]) => {
    let found: number | null = null;
    let distance = tolerance;
    for (const v of list) {
      const d = Math.abs(v - value);
      if (d <= distance) { distance = d; found = v; }
    }
    return found;
  };
  const sx = nearest(x, targets.xs);
  const sy = nearest(y, targets.ys);
  return { x: sx !== null ? r3(sx) : grid(x), y: sy !== null ? r3(sy) : grid(y), snapX: sx, snapY: sy };
}

/**
 * Obszar przesuwany za środek: krawędzie i środek obszaru przyciągają się (osobno w X i Y) do krawędzi sali i innych
 * obszarów; bez przyciągania — środek na siatce `step`.
 */
export function snapRoomShapeMove(shape: SceneRoomShape, x: number, y: number, targets: SnapTargets, step: number, tolerance = ROOM_SNAP_M): { x: number; y: number } {
  const [bx0, by0, bx1, by1] = roomShapeBounds({ ...shape, x, y });
  const pick = (values: number[], list: number[]) => {
    let shift: number | null = null;
    let distance = tolerance;
    for (const value of values) {
      for (const v of list) {
        const d = Math.abs(v - value);
        if (d <= distance) { distance = d; shift = v - value; }
      }
    }
    return shift;
  };
  const grid = (v: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
  const dx = pick([bx0, bx1, x], targets.xs);
  const dy = pick([by0, by1, y], targets.ys);
  return { x: dx !== null ? r3(x + dx) : grid(x), y: dy !== null ? r3(y + dy) : grid(y) };
}

export type RoomShapeAlign = 'left' | 'right' | 'bottom' | 'top' | 'centerX' | 'centerY';
export const ROOM_SHAPE_ALIGNS: { mode: RoomShapeAlign; label: string }[] = [
  { mode: 'left', label: 'Do lewej krawędzi sali' }, { mode: 'centerX', label: 'Na środek sali (w poziomie)' },
  { mode: 'right', label: 'Do prawej krawędzi sali' }, { mode: 'top', label: 'Do górnej krawędzi sali' },
  { mode: 'centerY', label: 'Na środek sali (w pionie)' }, { mode: 'bottom', label: 'Do dolnej krawędzi sali' },
];

/** Wyrównanie obszaru do krawędzi albo środka sali bazowej [x0, y0, x1, y1] (jak na widoku „Z góry”: X w prawo, Y w górę). */
export function alignRoomShape(shape: SceneRoomShape, bounds: [number, number, number, number], mode: RoomShapeAlign): SceneRoomShape {
  const [sx0, sy0, sx1, sy1] = roomShapeBounds(shape);
  const [x0, y0, x1, y1] = bounds;
  let dx = 0;
  let dy = 0;
  if (mode === 'left') dx = x0 - sx0;
  else if (mode === 'right') dx = x1 - sx1;
  else if (mode === 'centerX') dx = (x0 + x1) / 2 - (sx0 + sx1) / 2;
  else if (mode === 'bottom') dy = y0 - sy0;
  else if (mode === 'top') dy = y1 - sy1;
  else dy = (y0 + y1) / 2 - (sy0 + sy1) / 2;
  return { ...shape, x: r3(shape.x + dx), y: r3(shape.y + dy) };
}

/** Przyciąganie kątów ścian przy przesuwaniu narożnika sali: co 15° (0°, 30°, 45°, 90°…), z Shift — co 45°. */
export const CORNER_ANGLE_STEP = 15;
export const CORNER_ANGLE_STEP_SHIFT = 45;
/** Kąt ściany różny od „równego” o mniej niż tyle stopni — przyciągany. */
export const CORNER_ANGLE_TOLERANCE = 4;

/**
 * Narożnik obrysu sali przyciągnięty jak w programach graficznych: ściany do sąsiednich narożników (`prev`, `next`) dostają kąt
 * co `step` stopni (względem osi X rzutu), gdy różnią się od niego o mniej niż `tolerance` (z `force` — zawsze). Obie ściany
 * naraz — punkt przecięcia obu prostych (gdy blisko kursora), jedna — rzut kursora na prostą. Zwraca też przyciągnięte kąty.
 */
export function snapCornerAngles(
  p: [number, number], prev: [number, number] | null, next: [number, number] | null,
  step = CORNER_ANGLE_STEP, tolerance = CORNER_ANGLE_TOLERANCE, force = false,
): { point: [number, number]; angles: number[] } {
  const lines: { from: [number, number]; dir: [number, number]; angle: number; miss: number }[] = [];
  for (const n of [prev, next]) {
    if (!n) continue;
    const vx = p[0] - n[0];
    const vy = p[1] - n[1];
    if (Math.hypot(vx, vy) < 0.05) continue;
    const angle = (Math.atan2(vy, vx) * 180) / Math.PI;
    const snapped = Math.round(angle / step) * step;
    const miss = Math.abs(angle - snapped);
    if (!force && miss > tolerance) continue;
    const t = (snapped * Math.PI) / 180;
    lines.push({ from: n, dir: [Math.cos(t), Math.sin(t)], angle: ((snapped % 360) + 360) % 360, miss });
  }
  const onLine = (l: (typeof lines)[number]): [number, number] => {
    const k = (p[0] - l.from[0]) * l.dir[0] + (p[1] - l.from[1]) * l.dir[1];
    return [l.from[0] + l.dir[0] * k, l.from[1] + l.dir[1] * k];
  };
  const r = (v: number) => Math.round(v * 1000) / 1000;
  if (lines.length === 2) {
    const [a, b] = lines;
    const denom = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
    if (Math.abs(denom) > 1e-6) {
      const qx = b.from[0] - a.from[0];
      const qy = b.from[1] - a.from[1];
      const k = (qx * b.dir[1] - qy * b.dir[0]) / denom;
      const x = a.from[0] + a.dir[0] * k;
      const y = a.from[1] + a.dir[1] * k;
      // Przecięcie daleko od kursora (prawie równoległe ściany) — tylko lepiej pasująca ściana.
      if (Math.hypot(x - p[0], y - p[1]) <= Math.max(0.5, 0.25 * Math.hypot(p[0] - a.from[0], p[1] - a.from[1]))) {
        return { point: [r(x), r(y)], angles: [a.angle, b.angle] };
      }
    }
    const best = a.miss <= b.miss ? a : b;
    const q = onLine(best);
    return { point: [r(q[0]), r(q[1])], angles: [best.angle] };
  }
  if (lines.length === 1) {
    const q = onLine(lines[0]);
    return { point: [r(q[0]), r(q[1])], angles: [lines[0].angle] };
  }
  return { point: p, angles: [] };
}

