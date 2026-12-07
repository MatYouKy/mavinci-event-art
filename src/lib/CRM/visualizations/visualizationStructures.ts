/*
 * Konstrukcje i urządzenia oświetleniowe w wizualizacjach (u400, `docs/wizualizator.md` → „Kratownice, windy i oświetlenie”):
 * bryły z kart producentów zamiast prostopadłościanów —
 * - kratownica Alustage System Quadro 290 (bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe SZ02.10
 *   z gniazdami i sworzniami na końcach, poprzeczki przy końcach, diagonale w zygzak ok. 45°); długość i bok z karty segmentu;
 * - winda Work Pro LW 265 D (5 sekcji stalowych, wysokość 1,8–6,5 m, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem,
 *   gniazdo 35 mm z widłami na kratownicę);
 * - urządzenia z wymiarów karty: głowa ruchoma (podstawa z wyświetlaczem, obrotnica, jarzmo, głowica pochylona 45° do przodu —
 *   z jedną soczewką albo z 7 soczewkami LED, gdy karta to wash / B-EYE) i reflektor PAR płaski (7 diod, pałąk).
 * Te same reguły: Mac `Visualizations/VisualizationStructures.swift`, wizualizator `cad-service/mavinci_cad/structures.py`.
 * Bez importów w czasie działania. Siatki w układzie elementu: x — w przód, y — w lewo, z — w górę [m]; części według koloru
 * (każda — jedna siatka, wspólna dla wszystkich elementów o tych samych wymiarach, w edytorze rysowana jako instancje).
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneCatalogEntry } from './visualizationScene';

type V3 = [number, number, number];

/** Kratownica Alustage System Quadro 290 (karta producenta; w CRM: „TRAWERS … System Quadro 290 Black”). */
export const TRUSS = {
  /** Promień rury głównej (Ø50 × 2 mm). */
  chord: 0.025,
  /** Promień diagonali i poprzeczek (Ø20 × 2 mm). */
  brace: 0.01,
  /** Gniazdo złącza stożkowego na końcu rury: promień, długość. */
  sleeve: 0.029,
  sleeveLength: 0.05,
  /** Sworzeń złącza (Ø10 mm), odległość od końca. */
  pin: 0.005,
  pinFrom: 0.025,
  /** Poprzeczki przy końcach: oś w tej odległości od końca segmentu. */
  endBrace: 0.075,
  black: '#1e1f22',
  silver: '#c4c8cc',
  steel: '#b8bdc3',
} as const;

/** Winda Work Pro LW 265 D (karta producenta: 1,8–6,5 m, 220 kg, podpory 1,8 × 1,8 m, 5 sekcji, gniazdo 35 mm). */
export const LIFT = {
  /** Połowa boku podstawy (podpory na 1,8 × 1,8 m). */
  foot: 0.9,
  min: 1.8,
  max: 6.5,
  /** Boki sekcji od dolnej [m]. */
  sections: [0.16, 0.135, 0.11, 0.085, 0.06],
  /** Odstęp górnych krawędzi złożonych sekcji. */
  step: 0.04,
  body: '#26272a',
  section: '#2f3135',
  collar: '#3c3f44',
  steel: '#8d939a',
  knob: '#1b1c1f',
} as const;

const FIXTURE = {
  body: '#1b1c1f',
  yoke: '#25262a',
  bezel: '#0f1012',
  lens: '#a9c1d9',
  cells: '#eef3f8',
  display: '#35506d',
  steel: '#8d939a',
} as const;

export type FixtureLook = 'lens' | 'cells';

/** Wygląd głowicy z nazwy karty: 7 soczewek LED (wash, B-EYE / Bee Eye, K10/K15/K20) albo jedna soczewka (spot, beam, profil). */
export function fixtureLook(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): FixtureLook {
  const text = [entry?.name, entry?.brand, entry?.model].filter(Boolean).join(' ');
  return /b-?eye|bee\s*-?eyes?|wash|\bk\s?(10|15|20)\b/i.test(text) ? 'cells' : 'lens';
}

// MARK: Budowa siatek

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-12 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
};
/** Dwa wektory prostopadłe do osi (kolejność stała — te same siatki na każdej platformie). */
function frame(w: V3): [V3, V3] {
  const helper: V3 = Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross(w, helper));
  return [u, cross(w, u)];
}

export class Piece {
  pos: number[] = [];
  nrm: number[] = [];

  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3) {
    this.pos.push(...a, ...b, ...c);
    this.nrm.push(...na, ...nb, ...nc);
  }

  /** Wielokąt płaski (wypukły) z normalną `n`; kolejność wierzchołków poprawiana tak, by trójkąty patrzyły w stronę `n`. */
  flat(points: V3[], n: V3) {
    if (points.length < 3) return;
    const e = cross(sub(points[1], points[0]), sub(points[2], points[0]));
    const pts = dot(e, n) < 0 ? [...points].reverse() : points;
    for (let i = 1; i + 1 < pts.length; i++) this.tri(pts[0], pts[i], pts[i + 1], n, n, n);
  }

  /** Stożek ścięty (walec przy r0 = r1) od p0 do p1: boki z gładkimi normalnymi, dna płaskie (`caps`). */
  frustum(p0: V3, p1: V3, r0: number, r1: number, sides: number, caps = true) {
    const axis = sub(p1, p0);
    const length = Math.hypot(axis[0], axis[1], axis[2]);
    if (length < 1e-9) return;
    const w = scale(axis, 1 / length);
    const [u, v] = frame(w);
    const slope = (r0 - r1) / length;
    const dir = (k: number): V3 => {
      const t = (k / sides) * Math.PI * 2;
      return add(scale(u, Math.cos(t)), scale(v, Math.sin(t)));
    };
    const ringA: V3[] = [];
    const ringB: V3[] = [];
    const normals: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const d = dir(k);
      ringA.push(add(p0, scale(d, r0)));
      ringB.push(add(p1, scale(d, r1)));
      normals.push(unit(add(d, scale(w, slope))));
    }
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      this.tri(ringA[k], ringA[k1], ringB[k1], normals[k], normals[k1], normals[k1]);
      this.tri(ringA[k], ringB[k1], ringB[k], normals[k], normals[k1], normals[k]);
    }
    if (caps) {
      if (r0 > 1e-6) this.flat(ringA, scale(w, -1));
      if (r1 > 1e-6) this.flat(ringB, w);
    }
  }

  /** Prostopadłościan osiowy [x0, x1] × [y0, y1] × [z0, z1]. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const c: V3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const quads: [number[], V3][] = [
      [[0, 1, 2, 3], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]],
      [[3, 2, 6, 7], [0, 1, 0]], [[1, 2, 6, 5], [1, 0, 0]], [[0, 3, 7, 4], [-1, 0, 0]],
    ];
    for (const [q, n] of quads) this.flat(q.map((i) => c[i]), n);
  }

  /** Belka prostokątna od p0 do p1: przekrój 2·hw (wzdłuż `side`) × 2·hh (prostopadle), `side` — kierunek boku przekroju. */
  beam(p0: V3, p1: V3, hw: number, hh: number, side: V3) {
    const w = unit(sub(p1, p0));
    const s = unit(sub(side, scale(w, dot(side, w))));
    const t = cross(w, s);
    const corner = (p: V3, a: number, b: number): V3 => add(p, add(scale(s, a * hw), scale(t, b * hh)));
    const signs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const a = signs.map(([x, y]) => corner(p0, x, y));
    const b = signs.map(([x, y]) => corner(p1, x, y));
    const normals: V3[] = [scale(t, -1), s, t, scale(s, -1)];
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      this.flat([a[k], a[k1], b[k1], b[k]], normals[k]);
    }
    this.flat(a, scale(w, -1));
    this.flat(b, w);
  }

  /** Graniastosłup z wielokąta wypukłego w płaszczyźnie x–y, od z0 do z1. */
  prismZ(profile: [number, number][], z0: number, z1: number) {
    const n = profile.length;
    const cx = profile.reduce((s, p) => s + p[0], 0) / n;
    const cy = profile.reduce((s, p) => s + p[1], 0) / n;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = profile[i];
      const [bx, by] = profile[(i + 1) % n];
      this.flat([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]], unit([(ax + bx) / 2 - cx, (ay + by) / 2 - cy, 0]));
    }
    this.flat(profile.map(([x, y]): V3 => [x, y, z0]), [0, 0, -1]);
    this.flat(profile.map(([x, y]): V3 => [x, y, z1]), [0, 0, 1]);
  }
}

/** Części jednej bryły według koloru (i grupy — osobne ramki zaznaczania, np. podpory i maszt windy). */
class Pieces {
  private map = new Map<string, { color: string; piece: Piece }>();
  constructor(private prefix: string) {}
  of(color: string, group = ''): Piece {
    const id = `${group}|${color}`;
    let found = this.map.get(id);
    if (!found) {
      found = { color, piece: new Piece() };
      this.map.set(id, found);
    }
    return found.piece;
  }
  /** Siatki; `flip` — obrót o 180° wokół osi x (urządzenie wiszące: y → −y, z → −z). */
  done(flip = false): MeyerMesh[] {
    return Array.from(this.map.values()).filter(({ piece }) => piece.pos.length).map(({ color, piece }, i) => {
      const positions = new Float32Array(piece.pos);
      const normals = new Float32Array(piece.nrm);
      if (flip) {
        for (let k = 0; k < positions.length; k += 3) {
          positions[k + 1] = -positions[k + 1];
          positions[k + 2] = -positions[k + 2];
          normals[k + 1] = -normals[k + 1];
          normals[k + 2] = -normals[k + 2];
        }
      }
      const min: V3 = [Infinity, Infinity, Infinity];
      const max: V3 = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < positions.length; k += 3) {
        for (let d = 0; d < 3; d++) {
          min[d] = Math.min(min[d], positions[k + d]);
          max[d] = Math.max(max[d], positions[k + d]);
        }
      }
      return { key: `${this.prefix}:${i}`, color, positions, normals, min, max };
    });
  }
}

const cache = new Map<string, MeyerMesh[]>();
/** Siatki pod kluczem (raz na klucz; przy 256 kluczach pamięć czyszczona) — też zastawa stołów (`visualizationTableware.ts`). */
export function cached(key: string, make: () => MeyerMesh[]): MeyerMesh[] {
  let found = cache.get(key);
  if (!found) {
    if (cache.size > 256) cache.clear();
    found = make();
    cache.set(key, found);
  }
  return found;
}

export const mm = (v: number) => Math.round(v * 1000);

/** Prostokąt ±hx × ±hy ze ściętymi narożnikami (o `cut`) — obrys korpusu urządzenia. */
function chamfered(hx: number, hy: number, cut: number): [number, number][] {
  return [[-hx + cut, -hy], [hx - cut, -hy], [hx, -hy + cut], [hx, hy - cut], [hx - cut, hy], [-hx + cut, hy], [-hx, hy - cut], [-hx, -hy + cut]];
}

// MARK: Kratownica

/** Liczba przęseł diagonali między poprzeczkami końcowymi (diagonale ok. 45° — przęsło ≈ rozstaw rur). */
export function trussBays(length: number, section: number): number {
  const span = length - 2 * TRUSS.endBrace;
  const spacing = Math.max(0.05, section - 2 * TRUSS.chord);
  return span > 0.05 ? Math.max(1, Math.round(span / spacing)) : 0;
}

/**
 * Segment kratownicy kwadratowej wzdłuż osi y (środek w (0, 0, 0)), długość i bok z karty segmentu: 4 rury główne,
 * gniazda złączy stożkowych ze sworzniami na końcach, poprzeczki przy końcach i diagonale w zygzak na każdej ścianie
 * (sąsiednie ściany spotykają się w tych samych węzłach rury).
 */
export function trussMeshes(length: number, section: number, black = true): MeyerMesh[] {
  const L = Math.max(0.1, length);
  const S = Math.max(0.1, section);
  return cached(`truss:${mm(L)}:${mm(S)}:${black ? 1 : 0}`, () => {
    const parts = new Pieces(`prop:truss:${mm(L)}:${mm(S)}:${black ? 1 : 0}`);
    const metal = parts.of(black ? TRUSS.black : TRUSS.silver);
    const pins = parts.of(TRUSS.steel);
    const c = S / 2 - TRUSS.chord;
    const corners: [number, number][] = [[-c, -c], [c, -c], [c, c], [-c, c]];
    const at = (k: number, y: number): V3 => [corners[k][0], y, corners[k][1]];
    const h = L / 2;
    const sleeve = Math.min(TRUSS.sleeveLength, L / 4);
    for (let k = 0; k < 4; k++) {
      metal.frustum(at(k, -h + sleeve), at(k, h - sleeve), TRUSS.chord, TRUSS.chord, 12, false);
      for (const end of [-1, 1]) {
        metal.frustum(at(k, end * h), at(k, end * (h - sleeve)), TRUSS.sleeve, TRUSS.sleeve, 12, true);
        const y = end * (h - Math.min(TRUSS.pinFrom, sleeve / 2));
        const [x, z] = corners[k];
        pins.frustum([x - TRUSS.sleeve - 0.012, y, z], [x + TRUSS.sleeve + 0.012, y, z], TRUSS.pin, TRUSS.pin, 6, true);
      }
    }
    const endBrace = Math.min(TRUSS.endBrace, L / 3);
    for (const end of [-1, 1]) {
      const y = end * (h - endBrace);
      for (let f = 0; f < 4; f++) metal.frustum(at(f, y), at((f + 1) % 4, y), TRUSS.brace, TRUSS.brace, 6, false);
    }
    const bays = trussBays(L, S);
    if (bays > 0) {
      const y0 = -h + endBrace;
      const step = (L - 2 * endBrace) / bays;
      for (let f = 0; f < 4; f++) {
        const a = f;
        const b = (f + 1) % 4;
        for (let k = 0; k < bays; k++) {
          const [p, q] = (k + f) % 2 === 0 ? [a, b] : [b, a];
          metal.frustum(at(p, y0 + k * step), at(q, y0 + (k + 1) * step), TRUSS.brace, TRUSS.brace, 6, false);
        }
      }
    }
    return parts.done();
  });
}

// MARK: Winda

/** Wysokość widełek windy w zakresie edytora (poza zakresem producenta sekcje złożone albo wysunięte jak przy granicy). */
export const liftHeight = (height: number) => Math.min(12, Math.max(1, Number.isFinite(height) ? height : LIFT.min));

/**
 * Winda w punkcie (0, 0) na podłodze, widełki na wysokości `height`: 4 podpory po przekątnych do narożników 1,8 × 1,8 m
 * (belki ze stopami śrubowymi i zastrzałami), obudowa podstawy, 5 sekcji masztu wysuniętych po równo, kołnierze sekcji,
 * korba z bębnem z tyłu (−x), płyta i widły na kratownicę 290.
 */
export function liftMeshes(height: number): MeyerMesh[] {
  const H = liftHeight(height);
  return cached(`lift:${mm(H)}`, () => {
    const parts = new Pieces(`prop:lift:${mm(H)}`);
    const legs = parts.of(LIFT.body, 'legs');
    const feet = parts.of(LIFT.steel, 'legs');
    const mast = parts.of(LIFT.section, 'mast');
    const collars = parts.of(LIFT.collar, 'mast');
    const base = parts.of(LIFT.body, 'mast');
    const steel = parts.of(LIFT.steel, 'mast');
    const knob = parts.of(LIFT.knob, 'mast');
    // Podpory po przekątnych.
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const d: V3 = [Math.cos(a), Math.sin(a), 0];
      const reach = LIFT.foot * Math.SQRT2 - 0.05;
      const inner = add(scale(d, 0.12), [0, 0, 0.24]);
      const outer = add(scale(d, reach - 0.02), [0, 0, 0.1]);
      legs.beam(inner, outer, 0.025, 0.035, [-d[1], d[0], 0]);
      const jack = scale(d, reach);
      feet.frustum([jack[0], jack[1], 0.03], [jack[0], jack[1], 0.24], 0.012, 0.012, 8, true);
      feet.frustum([jack[0], jack[1], 0], [jack[0], jack[1], 0.03], 0.055, 0.04, 12, true);
      const leg = 0.62;
      const t = (leg - 0.12) / (reach - 0.02 - 0.12);
      legs.frustum(add(scale(d, 0.07), [0, 0, 0.85]), add(scale(d, leg), [0, 0, 0.24 + (0.1 - 0.24) * t + 0.03]), 0.013, 0.013, 8, true);
    }
    // Obudowa podstawy i sekcje masztu.
    base.box(-0.13, 0.13, -0.13, 0.13, 0.06, 0.3);
    const baseTop = Math.min(1.62, Math.max(0.6, H - 0.18));
    const s0 = LIFT.sections[0];
    mast.box(-s0 / 2, s0 / 2, -s0 / 2, s0 / 2, 0.3, baseTop);
    const n = LIFT.sections.length - 1;
    const extra = Math.max(0, (H - 0.02 - baseTop) / n - LIFT.step);
    let below = baseTop;
    for (let k = 0; k <= n; k++) {
      const s = LIFT.sections[k];
      const top = baseTop + k * (LIFT.step + extra);
      if (k > 0) mast.box(-s / 2, s / 2, -s / 2, s / 2, Math.max(0.3, Math.min(below, top - 1.45)), top);
      const r = s / 2 + 0.008;
      collars.box(-r, r, -r, r, top - 0.03, top);
      below = top;
    }
    // Płyta, gniazdo 35 mm i widły na kratownicę 290.
    const top = baseTop + n * (LIFT.step + extra);
    steel.frustum([0, 0, top], [0, 0, H - 0.02], 0.0175, 0.0175, 12, false);
    base.box(-0.06, 0.06, -0.175, 0.175, H - 0.02, H);
    for (const side of [-1, 1]) base.box(-0.06, 0.06, side * 0.165 - 0.006, side * 0.165 + 0.006, H, H + 0.14);
    // Korba z bębnem na podstawie (z tyłu).
    const wz = Math.min(1.05, baseTop - 0.2);
    base.box(-s0 / 2 - 0.12, -s0 / 2, -0.07, 0.07, wz - 0.11, wz + 0.11);
    steel.frustum([-s0 / 2 - 0.06, -0.09, wz], [-s0 / 2 - 0.06, 0.09, wz], 0.045, 0.045, 16, true);
    steel.frustum([-s0 / 2 - 0.06, 0.09, wz], [-s0 / 2 - 0.06, 0.15, wz], 0.008, 0.008, 8, true);
    steel.beam([-s0 / 2 - 0.06, 0.15, wz], [-s0 / 2 - 0.06, 0.15, wz - 0.15], 0.012, 0.006, [1, 0, 0]);
    knob.frustum([-s0 / 2 - 0.06, 0.15, wz - 0.15], [-s0 / 2 - 0.06, 0.23, wz - 0.15], 0.015, 0.015, 10, true);
    return parts.done();
  });
}

// MARK: Oświetlenie

/**
 * Urządzenie z wymiarów karty (w — szerokość, d — głębokość, h — wysokość [m]): stojące — podstawa na z = 0, korpus do z = h;
 * wiszące — punkt montażu w z = 0, korpus pod nim (obrót o 180° wokół osi x). Głowa ruchoma świeci 45° w przód (stojąca — w górę,
 * wisząca — w dół), PAR — przodem w górę (wiszący — w dół).
 */
export function fixtureMeshes(type: string, look: FixtureLook, mount: string, w: number, d: number, h: number): MeyerMesh[] {
  const W = Math.max(0.05, w);
  const D = Math.max(0.05, d);
  const Hh = Math.max(0.05, h);
  const kind = type === 'par' ? 'par' : 'moving_head';
  const style = kind === 'par' ? 'cells' : look;
  const hanging = mount === 'hanging';
  const id = `fx:${kind}:${style}:${hanging ? 'h' : 's'}:${mm(W)}:${mm(D)}:${mm(Hh)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (kind === 'par') parMesh(parts, W, D, Hh);
    else movingHeadMesh(parts, style, W, D, Hh);
    return parts.done(hanging);
  });
}

function movingHeadMesh(parts: Pieces, look: FixtureLook, w: number, d: number, h: number) {
  const body = parts.of(FIXTURE.body);
  const yoke = parts.of(FIXTURE.yoke);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(look === 'cells' ? FIXTURE.cells : FIXTURE.lens);
  const display = parts.of(FIXTURE.display);
  const hb = 0.3 * h;
  // Podstawa ze ściętymi narożnikami, z wyświetlaczem z przodu.
  body.prismZ(chamfered(d / 2, 0.43 * w, 0.12 * Math.min(d, 0.86 * w)), 0, hb);
  display.box(d / 2, d / 2 + 0.002, -0.15 * w, 0.15 * w, 0.35 * hb, 0.75 * hb);
  // Obrotnica i jarzmo.
  yoke.frustum([0, 0, hb], [0, 0, hb + 0.025], 0.36 * Math.min(w, d), 0.33 * Math.min(w, d), 20, true);
  const arm = 0.11 * w;
  const half = 0.18 * d;
  yoke.box(-half, half, -w / 2, w / 2, hb + 0.025, hb + 0.055);
  // Głowica: walec wzdłuż kierunku świecenia (45° w przód i w górę), mieści się między ramionami i pod górą urządzenia.
  let rh = Math.max(0.01, Math.min(w / 2 - arm - 0.006, 0.475 * d));
  let lh = (look === 'cells' ? 1.2 : 1.9) * rh;
  const reach = (r: number, l: number) => Math.SQRT1_2 * (l / 2 + r);
  const room = (h - hb - 0.06) / 2;
  const k = Math.min(1, room / Math.max(1e-6, reach(rh, lh)));
  rh *= k;
  lh *= k;
  const zt = h - reach(rh, lh);
  for (const side of [-1, 1]) yoke.box(-half, half, side * (w / 2 - arm / 2) - arm / 2, side * (w / 2 - arm / 2) + arm / 2, hb + 0.055, zt + 0.3 * rh);
  const a: V3 = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const p: V3 = [0, 0, zt];
  const back = add(p, scale(a, -lh / 2));
  const front = add(p, scale(a, lh / 2));
  body.frustum(back, front, 0.82 * rh, rh, 20, true);
  const rim = add(front, scale(a, 0.006));
  bezel.frustum(front, rim, rh, 0.96 * rh, 20, true);
  const u: V3 = [0, 1, 0];
  const v = cross(a, u);
  if (look === 'cells') {
    const cells: [number, number][] = [[0, 0]];
    for (let i = 0; i < 6; i++) cells.push([Math.cos((i * Math.PI) / 3) * 0.58 * rh, Math.sin((i * Math.PI) / 3) * 0.58 * rh]);
    for (const [cu, cv] of cells) {
      const c = add(rim, add(scale(u, cu), scale(v, cv)));
      glass.frustum(c, add(c, scale(a, 0.004)), 0.24 * rh, 0.22 * rh, 12, true);
    }
  } else {
    glass.frustum(rim, add(rim, scale(a, 0.004)), 0.72 * rh, 0.68 * rh, 20, true);
  }
}

function parMesh(parts: Pieces, w: number, d: number, h: number) {
  const body = parts.of(FIXTURE.body);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.cells);
  const steel = parts.of(FIXTURE.steel);
  const hb = 0.18 * h;
  // Korpus ze ściętymi narożnikami, przód (diody) u góry.
  const cx = d / 2;
  const cy = w / 2 - 0.016;
  const profile = chamfered(cx, cy, 0.12 * Math.min(d, 2 * cy));
  body.prismZ(profile, hb, h - 0.004);
  bezel.prismZ(profile.map(([x, y]) => [x * 0.96, y * 0.96]), h - 0.004, h);
  const r = 0.13 * Math.min(d, 2 * cy);
  const ring = 0.3 * Math.min(d, 2 * cy);
  const leds: [number, number][] = [[0, 0]];
  for (let i = 0; i < 6; i++) leds.push([Math.cos((i * Math.PI) / 3 + Math.PI / 6) * ring, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * ring]);
  for (const [x, y] of leds) glass.frustum([x, y, h], [x, y, h + 0.004], r, 0.9 * r, 12, true);
  // Pałąk: płaskowniki po bokach, poprzeczka pod korpusem (stopka), pokrętła.
  for (const side of [-1, 1]) {
    const y = side * (cy + 0.008);
    steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0, 0.62 * h);
    steel.frustum([0, side * (cy + 0.012), 0.55 * h], [0, side * (cy + 0.026), 0.55 * h], 0.012, 0.012, 10, true);
  }
  steel.box(-0.04, 0.04, -cy - 0.012, cy + 0.012, 0, 0.008);
}
