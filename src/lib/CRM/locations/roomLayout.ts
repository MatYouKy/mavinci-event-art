/*
 * Rzuty sal i układ sal w lokalizacji (u412, `docs/wizualizator.md` → „Rzuty i układ sal”): geometria wspólna dla edytorów
 * w CRM, serwera (paczka `uklad.json` dla wizualizatora — `POST /v1/uklad`, `cad-service/mavinci_cad/room_layout.py`) i Maca
 * (`RoomLayoutGeometry.swift` — ten sam algorytm).
 *
 * * Podział rzutu (`SplitDrawing`) — sale narysowane na rzucie obiektu albo obrys sali na jej rzucie (jedna część).
 * * Układ sal (`LayoutDrawing`) — sale (rzut sali albo prostokąt z wymiarów) ustawione na wspólnym rzucie: punkt sali `p`
 *   trafia w `R(obrót)·(p − środek) + (x, y)`, środek — środek prostokąta opisanego na obrysie sali.
 * * Styki (`contacts`) — równoległe krawędzie obrysów dwóch sal naprzeciw siebie, w odstępie do 0,6 m i na długości od 0,5 m;
 *   ściana przesuwna leży na środku styku. Para sal ze ścianą przesuwną — `sliding` (w podziale — nazwy części, w układzie —
 *   identyfikatory sal). Od u421 sala z matrycy ma przejścia (ściana przesuwna do innej sali, podział do sąsiedniej części):
 *   styk takiej sali jest tylko tam, gdzie leży jej przejście, a gdzie indziej sale stykają się ścianą stałą.
 * * Łączenie przejściem (`joinPassage`, u421) — druga sala obrócona i przesunięta tak, że jej przejście staje naprzeciw
 *   przejścia pierwszej (w odstępie grubości ściany), wyrównane do końca przy drzwiach o tym samym opisie (np. „taras”) albo do
 *   środka.
 */

export type Pt = [number, number];
export type Ring = Pt[];
export type Rect = [number, number, number, number];

export const LAYOUT_MAX_ROOMS = 30;
export const SPLIT_MAX_PARTS = 30;
export const OUTLINE_MAX_POINTS = 200;
export const SLIDING_MAX = 60;
/** Styk sal: największy odstęp obrysów (grubość ściany przesuwnej) i najmniejsza wspólna długość. */
export const CONTACT_MAX_GAP_M = 0.6;
export const CONTACT_MIN_OVERLAP_M = 0.5;
/** Obrysy mogą na siebie lekko zachodzić (niedokładny rysunek). */
const CONTACT_OVERLAP_M = 0.05;
const PARALLEL_SIN = Math.sin((2 * Math.PI) / 180);
/** Przyciąganie przy przesuwaniu sali (m) — w edytorze zależne od powiększenia. */
export const SNAP_DISTANCE_M = 0.4;
/** Najmniejsza powierzchnia obrysu sali (m²). */
export const OUTLINE_MIN_AREA_M2 = 0.25;
const COORD_MAX_M = 100000;

export interface SplitPart { name: string; outline: Ring }
export interface SplitDrawing { format: 'split'; parts: SplitPart[]; sliding: [string, string][] }
export interface LayoutRoom { roomId: string; x: number; y: number; rotation: number }
export interface LayoutDrawing { format: 'layout'; rooms: LayoutRoom[]; sliding: [string, string][]; gap: number }

/** Przejście sali (u421): odcinek obrysu (x1, y1, x2, y2) do innej sali — `to`: nazwa sali albo części z pliku. */
export interface RoomPassage { to: string; segment: Rect }
/** Drzwi z podpisem (matryca) — odcinek w ścianie. */
export interface RoomDoor { label: string; segment: Rect }

export interface Contact {
  a: string;
  b: string;
  /** Ściana przesuwna — środek styku: x1, y1, x2, y2 (m). */
  segment: Rect;
  /** Odstęp obrysów (m). */
  gap: number;
  length: number;
}

const round = (v: number, digits = 4) => Math.round(v * 10 ** digits) / 10 ** digits;

/** Pole ze znakiem (dodatnie — obrys przeciwnie do ruchu wskazówek zegara). */
export function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

export const ccwRing = (ring: Ring): Ring => (ringArea(ring) < 0 ? [...ring].reverse() : ring);

export function ringsBounds(rings: Ring[]): Rect | null {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const ring of rings) for (const [x, y] of ring) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

export const rectRing = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Środek obrotu sali w układzie: środek prostokąta opisanego na obrysie. */
export function ringCentre(ring: Ring): Pt {
  const b = ringsBounds([ring]);
  return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : [0, 0];
}

export function insideRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Obrys wypukły (strefa widowni do predykcji w MAPP 3D musi być wypukła). */
export function isConvex(ring: Ring): boolean {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const c = ring[(i + 2) % ring.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

export function placePoint(p: Pt, rotation: number, centre: Pt, offset: Pt): Pt {
  const t = (rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const dx = p[0] - centre[0];
  const dy = p[1] - centre[1];
  return [c * dx - s * dy + offset[0], s * dx + c * dy + offset[1]];
}

/** Odwrotność `placePoint` — punkt układu w układzie rzutu sali. */
export function unplacePoint(p: Pt, rotation: number, centre: Pt, offset: Pt): Pt {
  return placePoint([p[0] - offset[0] + centre[0], p[1] - offset[1] + centre[1]], -rotation, centre, [centre[0], centre[1]]);
}

export const placeRing = (ring: Ring, rotation: number, centre: Pt, offset: Pt): Ring =>
  ring.map((p) => placePoint(p, rotation, centre, offset));

export function placeRect(r: Rect, rotation: number, centre: Pt, offset: Pt): Rect {
  const a = placePoint([r[0], r[1]], rotation, centre, offset);
  const b = placePoint([r[2], r[3]], rotation, centre, offset);
  return [a[0], a[1], b[0], b[1]];
}

/** Część wspólna list przedziałów (posortowanych lub nie). */
function intersectSpans(a: [number, number][], b: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a0, a1] of a) for (const [b0, b1] of b) {
    const lo = Math.max(a0, b0);
    const hi = Math.min(a1, b1);
    if (hi > lo) out.push([lo, hi]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

export const normalizeRotation = (deg: number) => round((((deg % 360) + 360) % 360), 3);

export const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/**
 * Styki obrysów sal: krawędzie dwóch sal równoległe (do 2°) i naprzeciw siebie, odstęp do 0,6 m (mogą zachodzić do 5 cm),
 * wspólna długość od 0,5 m. Odcinek — na środku między krawędziami, na wspólnej długości.
 */
export function contacts(outlines: { key: string; ring: Ring; passages?: Rect[] }[]): Contact[] {
  const rings = outlines.map((o) => ({ key: o.key, ring: ccwRing(o.ring), passages: o.passages }));
  const found: Contact[] = [];
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      const A = rings[i].ring;
      const B = rings[j].ring;
      for (let p = 0; p < A.length; p++) {
        const a0 = A[p];
        const a1 = A[(p + 1) % A.length];
        const el = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
        if (el < 1e-9) continue;
        const ux = (a1[0] - a0[0]) / el;
        const uy = (a1[1] - a0[1]) / el;
        // Normalna w lewo — do wnętrza sali A (obrys przeciwnie do ruchu wskazówek zegara).
        const nx = -uy;
        const ny = ux;
        for (let q = 0; q < B.length; q++) {
          const b0 = B[q];
          const b1 = B[(q + 1) % B.length];
          const fx = b1[0] - b0[0];
          const fy = b1[1] - b0[1];
          const fl = Math.hypot(fx, fy);
          if (fl < 1e-9 || Math.abs(ux * fy - uy * fx) / fl > PARALLEL_SIN || ux * fx + uy * fy > 0) continue;
          const d0 = (b0[0] - a0[0]) * nx + (b0[1] - a0[1]) * ny;
          const d1 = (b1[0] - a0[0]) * nx + (b1[1] - a0[1]) * ny;
          if (Math.max(d0, d1) > CONTACT_OVERLAP_M || Math.min(d0, d1) < -CONTACT_MAX_GAP_M) continue;
          const t0 = (b0[0] - a0[0]) * ux + (b0[1] - a0[1]) * uy;
          const t1 = (b1[0] - a0[0]) * ux + (b1[1] - a0[1]) * uy;
          const lo = Math.max(0, Math.min(t0, t1));
          const hi = Math.min(el, Math.max(t0, t1));
          if (hi - lo < CONTACT_MIN_OVERLAP_M) continue;
          // Sala z przejściami (matryca): styk tylko na jej przejściach leżących przy tej krawędzi.
          let spans: [number, number][] = [[lo, hi]];
          for (const segs of [rings[i].passages, rings[j].passages]) {
            if (!segs) continue;
            const cover: [number, number][] = [];
            for (const s of segs) {
              const q0 = (s[0] - a0[0]) * nx + (s[1] - a0[1]) * ny;
              const q1 = (s[2] - a0[0]) * nx + (s[3] - a0[1]) * ny;
              if (Math.max(q0, q1) > CONTACT_OVERLAP_M + 0.05 || Math.min(q0, q1) < -CONTACT_MAX_GAP_M - 0.05) continue;
              const p0 = (s[0] - a0[0]) * ux + (s[1] - a0[1]) * uy;
              const p1 = (s[2] - a0[0]) * ux + (s[3] - a0[1]) * uy;
              cover.push([Math.min(p0, p1), Math.max(p0, p1)]);
            }
            spans = intersectSpans(spans, cover);
          }
          const at = (t: number) => d0 + ((d1 - d0) * (t - t0)) / (t1 - t0);
          for (const [s0, s1] of spans) {
            if (s1 - s0 < CONTACT_MIN_OVERLAP_M) continue;
            const g0 = at(s0);
            const g1 = at(s1);
            found.push({
              a: rings[i].key,
              b: rings[j].key,
              segment: [round(a0[0] + ux * s0 + (nx * g0) / 2), round(a0[1] + uy * s0 + (ny * g0) / 2),
                round(a0[0] + ux * s1 + (nx * g1) / 2), round(a0[1] + uy * s1 + (ny * g1) / 2)],
              gap: round(Math.max(0, -(g0 + g1) / 2)),
              length: round(s1 - s0),
            });
          }
        }
      }
    }
  }
  return found;
}

/** Odległość punktu od odcinka. */
function segmentDistance(p: Pt, s: Rect): number {
  const dx = s[2] - s[0];
  const dy = s[3] - s[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (s[0] + t * dx), p[1] - (s[1] + t * dy));
}

const STOP_WORDS = new Set(['drzwi', 'przesuwne', 'przesuwna', 'sciana', 'mobilna', 'do', 'na', 'i', 'z', 'ze', 'wejscie']);
/** Słowa opisu drzwi do porównań („Drzwi przesuwne taras 150cm” → taras). */
export function doorWords(label: string): Set<string> {
  const words = label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l').toLowerCase()
    .split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !/\d/.test(w));
  return new Set(words);
}

/** Najbliższe drzwi (do 8 m) od punktu — słowa ich opisu. */
function wordsNear(p: Pt, doors: RoomDoor[]): Set<string> {
  let best: RoomDoor | null = null;
  let bestD = 8;
  for (const d of doors) {
    const dist = segmentDistance(p, d.segment);
    if (dist <= bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best ? doorWords(best.label) : new Set();
}

/** Normalna na zewnątrz sali przy odcinku (krawędź obrysu najbliżej środka odcinka). */
function outwardNormal(ring: Ring, s: Rect): Pt {
  const R = ccwRing(ring);
  const mid: Pt = [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2];
  let best: Pt = [0, 0];
  let bestD = Infinity;
  for (let i = 0; i < R.length; i++) {
    const a = R[i];
    const b = R[(i + 1) % R.length];
    const d = segmentDistance(mid, [a[0], a[1], b[0], b[1]]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 1e-9 && d < bestD) {
      bestD = d;
      best = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    }
  }
  return best;
}

export type PassageAlign = 'auto' | 'start' | 'centre' | 'end';

/** Wynik łączenia: obrót (°) wokół `pivot`, potem przesunięcie; wyrównanie i jego powód (słowo z opisu drzwi). */
export interface PassageJoin { rotation: number; pivot: Pt; shift: Pt; align: Exclude<PassageAlign, 'auto'>; word: string | null }

/**
 * Łączenie sal przejściem (u421): sala `moving` (jej przejście `moving.segment`, obrys, drzwi — w układzie sal) obraca się tak,
 * by jej przejście było naprzeciw przejścia sali `fixed` (normalne na zewnątrz przeciwne), i przesuwa na odstęp `gap`.
 * Wzdłuż: `start` / `end` — końce przejść po tej samej stronie, `centre` — środki; `auto` — koniec, przy którym obie sale
 * mają drzwi o tym samym słowie w opisie (np. „taras”), inaczej środek.
 */
export function joinPassage(
  fixed: { ring: Ring; segment: Rect; doors: RoomDoor[] },
  moving: { ring: Ring; segment: Rect; doors: RoomDoor[] },
  gap: number,
  align: PassageAlign = 'auto',
): PassageJoin {
  const nA = outwardNormal(fixed.ring, fixed.segment);
  const nB = outwardNormal(moving.ring, moving.segment);
  let rotation = ((Math.atan2(-nA[1], -nA[0]) - Math.atan2(nB[1], nB[0])) * 180) / Math.PI;
  const quarter = Math.round(rotation / 90) * 90;
  if (Math.abs(rotation - quarter) < 0.5) rotation = quarter;
  rotation = normalizeRotation(rotation);
  const pivot: Pt = [(moving.segment[0] + moving.segment[2]) / 2, (moving.segment[1] + moving.segment[3]) / 2];
  const turn = (p: Pt): Pt => placePoint(p, rotation, pivot, pivot);
  const b0 = turn([moving.segment[0], moving.segment[1]]);
  const b1 = turn([moving.segment[2], moving.segment[3]]);
  const a0: Pt = [fixed.segment[0], fixed.segment[1]];
  const a1: Pt = [fixed.segment[2], fixed.segment[3]];
  const la = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1;
  const u: Pt = [(a1[0] - a0[0]) / la, (a1[1] - a0[1]) / la];
  const tOf = (p: Pt) => (p[0] - a0[0]) * u[0] + (p[1] - a0[1]) * u[1];
  const tb0 = tOf(b0);
  const tb1 = tOf(b1);
  const [bLo, bHi] = tb0 <= tb1 ? [b0, b1] : [b1, b0];
  const tbLo = Math.min(tb0, tb1);
  const tbHi = Math.max(tb0, tb1);
  let chosen: Exclude<PassageAlign, 'auto'> = align === 'auto' ? 'centre' : align;
  let word: string | null = null;
  if (align === 'auto') {
    const doorsB = moving.doors.map((d) => {
      const p = turn([d.segment[0], d.segment[1]]);
      const q = turn([d.segment[2], d.segment[3]]);
      return { label: d.label, segment: [p[0], p[1], q[0], q[1]] as Rect };
    });
    const wordsA = [wordsNear(a0, fixed.doors), wordsNear(a1, fixed.doors)];
    const wordsB = [wordsNear(bLo, doorsB), wordsNear(bHi, doorsB)];
    for (const [k, side] of [[0, 'start'], [1, 'end']] as const) {
      const common = [...wordsA[k]].sort().find((w) => wordsB[k].has(w));
      if (common) {
        chosen = side;
        word = common;
        break;
      }
    }
  }
  const along = chosen === 'start' ? 0 - tbLo : chosen === 'end' ? la - tbHi : la / 2 - (tbLo + tbHi) / 2;
  const mid: Pt = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2];
  const across = gap - ((mid[0] - a0[0]) * nA[0] + (mid[1] - a0[1]) * nA[1]);
  return {
    rotation, pivot, align: chosen, word,
    shift: [round(u[0] * along + nA[0] * across), round(u[1] * along + nA[1] * across)],
  };
}

/** Położenie sali po łączeniu (obrót wokół `pivot`, potem przesunięcie) — dla każdej sali grupy. */
export function applyJoin(entry: LayoutRoom, join: PassageJoin): LayoutRoom {
  const p = placePoint([entry.x, entry.y], join.rotation, join.pivot, join.pivot);
  return { ...entry, x: round(p[0] + join.shift[0]), y: round(p[1] + join.shift[1]), rotation: normalizeRotation(entry.rotation + join.rotation) };
}

/** Pas wycinania ścian wzdłuż ściany przesuwnej (wizualizator): pół odstępu i 15 cm na grubość ścian, 0,05–0,6 m. */
export const slidingBand = (gap: number) => round(Math.min(0.6, Math.max(0.05, gap / 2 + 0.15)), 3);

/** Styki tylko par sal ze ścianą przesuwną. */
export function slidingContacts(all: Contact[], sliding: [string, string][]): Contact[] {
  const pairs = new Set(sliding.map(([a, b]) => pairKey(a, b)));
  return all.filter((c) => pairs.has(pairKey(c.a, c.b)));
}

/**
 * Przyciąganie przesuwanej sali do innych: najpierw krawędź naprzeciw krawędzi innej sali (w odstępie `gap`) albo w jednej
 * linii z nią, potem — w kierunku wzdłuż tej krawędzi — wyrównanie narożników albo drugiej pary krawędzi. Zwraca przesunięcie.
 */
export function snapRoomMove(moving: Ring, others: Ring[], gap: number, tolerance = SNAP_DISTANCE_M): Pt {
  type Candidate = { dx: number; dy: number; dist: number; nx: number; ny: number; facing: boolean };
  const M = ccwRing(moving);
  const candidates: Candidate[] = [];
  for (const other of others) {
    const O = ccwRing(other);
    for (let p = 0; p < O.length; p++) {
      const o0 = O[p];
      const o1 = O[(p + 1) % O.length];
      const el = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]);
      if (el < 1e-9) continue;
      const ux = (o1[0] - o0[0]) / el;
      const uy = (o1[1] - o0[1]) / el;
      const nx = -uy;
      const ny = ux;
      for (let q = 0; q < M.length; q++) {
        const m0 = M[q];
        const m1 = M[(q + 1) % M.length];
        const fx = m1[0] - m0[0];
        const fy = m1[1] - m0[1];
        const fl = Math.hypot(fx, fy);
        if (fl < 1e-9 || Math.abs(ux * fy - uy * fx) / fl > PARALLEL_SIN) continue;
        const facing = ux * fx + uy * fy < 0;
        const dm = (((m0[0] + m1[0]) / 2 - o0[0]) * nx + ((m0[1] + m1[1]) / 2 - o0[1]) * ny);
        const delta = (facing ? -gap : 0) - dm;
        if (Math.abs(delta) > tolerance) continue;
        const t0 = (m0[0] - o0[0]) * ux + (m0[1] - o0[1]) * uy;
        const t1 = (m1[0] - o0[0]) * ux + (m1[1] - o0[1]) * uy;
        const apart = Math.max(0, Math.min(t0, t1) - el, -Math.max(t0, t1));
        if (apart > (facing ? tolerance : 3)) continue;
        candidates.push({ dx: nx * delta, dy: ny * delta, dist: Math.abs(delta), nx, ny, facing });
      }
    }
  }
  const vertexSnap = (dirX: number | null, dirY: number | null, shift: Pt): Candidate | null => {
    let best: Candidate | null = null;
    for (const other of others) for (const o of other) for (const m of M) {
      const mx = m[0] + shift[0];
      const my = m[1] + shift[1];
      if (dirX === null || dirY === null) {
        const dist = Math.hypot(o[0] - mx, o[1] - my);
        if (dist <= tolerance && (!best || dist < best.dist)) best = { dx: o[0] - mx, dy: o[1] - my, dist, nx: 0, ny: 0, facing: false };
      } else {
        const along = (o[0] - mx) * dirX + (o[1] - my) * dirY;
        // Tylko narożniki w pobliżu (w drugim kierunku do 3 m).
        const across = Math.abs((o[0] - mx) * -dirY + (o[1] - my) * dirX);
        if (Math.abs(along) <= tolerance && across <= 3 && (!best || Math.abs(along) < best.dist)) {
          best = { dx: dirX * along, dy: dirY * along, dist: Math.abs(along), nx: dirX, ny: dirY, facing: false };
        }
      }
    }
    return best;
  };
  const first = candidates.reduce<Candidate | null>((best, c) => (
    !best || c.dist < best.dist - 1e-9 || (Math.abs(c.dist - best.dist) <= 1e-9 && c.facing && !best.facing) ? c : best), null);
  if (!first) {
    const v = vertexSnap(null, null, [0, 0]);
    return v ? [v.dx, v.dy] : [0, 0];
  }
  // Drugi kierunek: wzdłuż krawędzi pierwszego przyciągnięcia.
  const tx = -first.ny;
  const ty = first.nx;
  const across = candidates.filter((c) => Math.abs(c.nx * tx + c.ny * ty) > 0.999);
  const second = [...across, vertexSnap(tx, ty, [first.dx, first.dy])].reduce<Candidate | null>(
    (best, c) => (c && (!best || c.dist < best.dist) ? c : best), null);
  return [first.dx + (second?.dx ?? 0), first.dy + (second?.dy ?? 0)];
}

/** Linie rzutu (`linie.json` z wizualizatora): płaskie listy x1, y1, x2, y2 na grupę. */
export interface PlanLinesLike {
  zakres?: number[];
  linie: Partial<Record<'sciany' | 'podzialy' | 'drzwi' | 'inne', number[]>>;
}

/** Końce odcinków rzutu (bez powtórzeń, co 1 mm) — do przyciągania punktów obrysu. */
export function planEndpoints(lines: PlanLinesLike | null, limit = 200000): number[] {
  if (!lines) return [];
  const seen = new Set<string>();
  const out: number[] = [];
  for (const key of ['sciany', 'podzialy', 'drzwi', 'inne'] as const) {
    const flat = lines.linie[key] ?? [];
    for (let i = 0; i + 1 < flat.length && out.length < limit; i += 2) {
      const id = `${Math.round(flat[i] * 1000)},${Math.round(flat[i + 1] * 1000)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(flat[i], flat[i + 1]);
    }
  }
  return out;
}

/** Najbliższy punkt z płaskiej listy x, y w odległości do `max`. */
export function nearestPoint(points: number[], x: number, y: number, max: number): Pt | null {
  let best: Pt | null = null;
  let bestD = max * max;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const dx = points[i] - x;
    const dy = points[i + 1] - y;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = [points[i], points[i + 1]];
    }
  }
  return best;
}

/**
 * Wnętrze sali z rzutu: prostokąt opisany na ścianach, a gdy ściana jest narysowana podwójną linią (lico wewnętrzne do 0,6 m
 * od zewnętrznego, linia na co najmniej 30% boku) — po licach wewnętrznych. Domyślny obrys rzutu sali (CRM, serwer, Mac).
 */
export function wallsInnerRect(lines: PlanLinesLike | null): Rect | null {
  const outer = wallsRect(lines);
  const walls = lines?.linie.sciany ?? [];
  if (!outer || !walls.length) return outer;
  const [x0, y0, x1, y1] = outer;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 3 < walls.length; i += 4) {
    const [ax, ay, bx, by] = [walls[i], walls[i + 1], walls[i + 2], walls[i + 3]];
    if (Math.abs(ax - bx) < 1e-3 && Math.abs(by - ay) >= 0.3 * (y1 - y0)) xs.push((ax + bx) / 2);
    if (Math.abs(ay - by) < 1e-3 && Math.abs(bx - ax) >= 0.3 * (x1 - x0)) ys.push((ay + by) / 2);
  }
  const inner = (values: number[], from: number, dir: 1 | -1) => {
    const next = values.filter((v) => (v - from) * dir > 0.02 && (v - from) * dir <= 0.6).sort((a, b) => (a - b) * dir)[0];
    return next ?? from;
  };
  const rect: Rect = [inner(xs, x0, 1), inner(ys, y0, 1), inner(xs, x1, -1), inner(ys, y1, -1)];
  return rect[2] - rect[0] > 0.5 && rect[3] - rect[1] > 0.5 ? rect : outer;
}

/** Prostokąt opisany na ścianach rzutu (bez ścian — na całym rysunku). */
export function wallsRect(lines: PlanLinesLike | null): Rect | null {
  if (!lines) return null;
  const walls = lines.linie.sciany ?? [];
  const flat = walls.length ? walls : (['podzialy', 'drzwi', 'inne'] as const).flatMap((k) => lines.linie[k] ?? []);
  if (!flat.length) return lines.zakres && lines.zakres.length === 4 ? (lines.zakres as Rect) : null;
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    x0 = Math.min(x0, flat[i]); x1 = Math.max(x1, flat[i]);
    y0 = Math.min(y0, flat[i + 1]); y1 = Math.max(y1, flat[i + 1]);
  }
  return x1 - x0 > 0.1 && y1 - y0 > 0.1 ? [x0, y0, x1, y1] : null;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= COORD_MAX_M;
export const cleanName = (value: unknown) => String(value ?? '').replace(/;/g, ',').replace(/\s+/g, ' ').trim().slice(0, 150);

function checkOutline(value: unknown, label: string): Ring | string {
  if (!Array.isArray(value) || value.length < 3 || value.length > OUTLINE_MAX_POINTS) {
    return `${label}: obrys musi mieć od 3 do ${OUTLINE_MAX_POINTS} punktów.`;
  }
  const ring: Ring = [];
  for (const p of value) {
    if (!Array.isArray(p) || p.length !== 2 || !finite(p[0]) || !finite(p[1])) return `${label}: nieprawidłowy punkt obrysu.`;
    ring.push([round(p[0]), round(p[1])]);
  }
  if (Math.abs(ringArea(ring)) < OUTLINE_MIN_AREA_M2) return `${label}: obrys ma mniej niż 0,25 m².`;
  return ring;
}

function checkPairs(value: unknown, known: Set<string>): [string, string][] | string {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > SLIDING_MAX) return `Ściany przesuwne: najwyżej ${SLIDING_MAX}.`;
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) return 'Ściana przesuwna: podaj dwie sale.';
    const a = String(pair[0]);
    const b = String(pair[1]);
    if (a === b || !known.has(a) || !known.has(b)) continue;
    const key = pairKey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([a, b]);
  }
  return out;
}

/** Podział rzutu z CRM / Maca (serwer sprawdza przed wysłaniem do wizualizatora). */
export function checkSplitDrawing(value: unknown): { drawing: SplitDrawing } | { error: string } {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const parts = raw.parts;
  if (!Array.isArray(parts) || parts.length > SPLIT_MAX_PARTS) return { error: `Sale na rzucie: najwyżej ${SPLIT_MAX_PARTS}.` };
  const out: SplitPart[] = [];
  const names = new Set<string>();
  for (const [index, part] of parts.entries()) {
    const p = (part && typeof part === 'object' ? part : {}) as Record<string, unknown>;
    const name = cleanName(p.name);
    if (!name) return { error: `Sala ${index + 1} na rzucie nie ma nazwy.` };
    if (names.has(name.toLocaleLowerCase('pl-PL'))) return { error: `Nazwa sali „${name}” powtarza się na rzucie.` };
    names.add(name.toLocaleLowerCase('pl-PL'));
    const outline = checkOutline(p.outline, name);
    if (typeof outline === 'string') return { error: outline };
    out.push({ name, outline });
  }
  const sliding = checkPairs(raw.sliding, new Set(out.map((p) => p.name)));
  if (typeof sliding === 'string') return { error: sliding };
  return { drawing: { format: 'split', parts: out, sliding } };
}

const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

/** Układ sal z CRM / Maca. */
export function checkLayoutDrawing(value: unknown): { drawing: LayoutDrawing } | { error: string } {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const rooms = raw.rooms;
  if (!Array.isArray(rooms) || !rooms.length) return { error: 'Dodaj do układu co najmniej jedną salę.' };
  if (rooms.length > LAYOUT_MAX_ROOMS) return { error: `Układ sal: najwyżej ${LAYOUT_MAX_ROOMS} sal.` };
  const out: LayoutRoom[] = [];
  const ids = new Set<string>();
  for (const room of rooms) {
    const r = (room && typeof room === 'object' ? room : {}) as Record<string, unknown>;
    const roomId = String(r.roomId ?? '');
    if (!UUID.test(roomId)) return { error: 'Układ sal: nieprawidłowa sala.' };
    if (ids.has(roomId)) return { error: 'Układ sal: sala powtarza się.' };
    ids.add(roomId);
    if (!finite(r.x) || !finite(r.y) || !finite(r.rotation)) return { error: 'Układ sal: nieprawidłowe położenie sali.' };
    out.push({ roomId, x: round(r.x), y: round(r.y), rotation: normalizeRotation(r.rotation) });
  }
  const sliding = checkPairs(raw.sliding, ids);
  if (typeof sliding === 'string') return { error: sliding };
  const gap = typeof raw.gap === 'number' && Number.isFinite(raw.gap) ? Math.min(CONTACT_MAX_GAP_M, Math.max(0, round(raw.gap, 3))) : 0;
  return { drawing: { format: 'layout', rooms: out, sliding, gap } };
}

/** Rysunek z wiersza (`location_plans.drawing`) — bez sprawdzania nazw sal; nieznany format — `null`. */
export function drawingFromRow(value: unknown): SplitDrawing | LayoutDrawing | null {
  const raw = (value && typeof value === 'object' ? value : null) as Record<string, unknown> | null;
  if (raw?.format === 'split') {
    const result = checkSplitDrawing(raw);
    return 'drawing' in result ? result.drawing : null;
  }
  if (raw?.format === 'layout') {
    const result = checkLayoutDrawing(raw);
    return 'drawing' in result ? result.drawing : null;
  }
  return null;
}
