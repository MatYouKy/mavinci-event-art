/**
 * Kształty sali bez rzutu obiektu: dodawane i odejmowane prostokąty i owale (panel „Sala” → „Kształty sali”: „Dodaj” /
 * „Odejmij”). Sala bazowa (wymiary albo narożniki i łuki) zostaje bez zmian, a każdy kształt przesuwa się, zmienia i usuwa
 * osobno. Sala = (sala bazowa ∪ dodane) − odejmowane: odejmowane wycinają zawsze, także z dodanych.
 *
 * Wynik: ściany — odcinki granicy (sala po lewej stronie odcinka) i pierścienie granicy (zewnętrzne przeciwnie do
 * wskazówek zegara, otwory — zgodnie z nimi), z których podłoga dzieli się na trójkąty (otwory dołączone mostkiem do obrysu,
 * jak w earcut). Ten sam algorytm na Macu: `SceneRoomRegion` w `VisualizationModels.swift`.
 */

export type RoomShapeOp = 'add' | 'cut';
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
}

export type Ring = [number, number][];

export interface RoomRegion {
  /** Ściany: odcinki granicy sali (płaska lista x1, y1, x2, y2; sala po lewej stronie odcinka). */
  walls: number[];
  /** Pierścienie granicy: zewnętrzne przeciwnie do wskazówek zegara, otwory — zgodnie z nimi. */
  rings: Ring[];
}

export const ROOM_MAX_SHAPES = 30;
export const ROOM_SHAPE_LIMITS = { min: 0.1, max: 300 };
export const ROOM_SHAPE_LABELS: Record<RoomShapeKind, string> = { rect: 'prostokąt', ellipse: 'owal' };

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
  const op: RoomShapeOp | null = raw.op === 'add' ? 'add' : raw.op === 'cut' ? 'cut' : null;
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

/**
 * Sala z kształtami: granica (sala bazowa ∪ dodane) − odejmowane. Krawędzie wszystkich obrysów dzielą się w punktach
 * przecięć (i na końcach odcinków współliniowych); kawałek jest ścianą, gdy po jednej stronie jest sala, a po drugiej nie.
 * Bez kształtów — obrys sali bazowej bez zmian.
 */
export function composeRoomRegion(base: Ring, shapes: SceneRoomShape[]): RoomRegion {
  if (!shapes.length) {
    const walls = base.flatMap((a, i) => {
      const b = base[(i + 1) % base.length];
      return [a[0], a[1], b[0], b[1]];
    });
    return { walls, rings: [ringArea(base) >= 0 ? base : [...base].reverse()] };
  }
  const polys = [{ ring: base, add: true }, ...shapes.map((s) => ({ ring: roomShapeRing(s), add: s.op === 'add' }))];
  const adds = polys.filter((p) => p.add).map((p) => p.ring);
  const cuts = polys.filter((p) => !p.add).map((p) => p.ring);
  const inside = (x: number, y: number) => adds.some((r) => insideRing(r, x, y)) && !cuts.some((r) => insideRing(r, x, y));
  const edges: Edge[] = [];
  polys.forEach((p, poly) => p.ring.forEach((a, i) => {
    const b = p.ring[(i + 1) % p.ring.length];
    edges.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], poly });
  }));
  const segments: [number, number, number, number][] = [];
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
      if (left !== right) segments.push(left ? [px0, py0, px1, py1] : [px1, py1, px0, py0]);
      t0 = t1;
      px0 = px1;
      py0 = py1;
    }
  }
  const walls = mergeNearPoints(segments);
  return { walls: walls.flat(), rings: chainRings(walls) };
}

/**
 * Końce odcinków bliższe niż 0,2 mm — jeden punkt (ten sam punkt policzony z dwóch krawędzi może wypaść w sąsiednich
 * oczkach siatki); odcinki zerowe i powtórzone (wspólne krawędzie kształtów) — bez powtórzeń.
 */
function mergeNearPoints(segments: [number, number, number, number][]): [number, number, number, number][] {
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
  const out: [number, number, number, number][] = [];
  for (const s of segments) {
    const a = point(s[0], s[1]);
    const b = point(s[2], s[3]);
    if (a === b) continue;
    const segment: [number, number, number, number] = [a[0], a[1], b[0], b[1]];
    const key = segment.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(segment);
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
