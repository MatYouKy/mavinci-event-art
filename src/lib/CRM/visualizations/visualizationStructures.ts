/*
 * Konstrukcje i urządzenia oświetleniowe w wizualizacjach (u400, `docs/wizualizator.md` → „Kratownice, windy i oświetlenie”):
 * bryły z kart producentów zamiast prostopadłościanów —
 * - kratownica Alustage System Quadro 290 (bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe SZ02.10
 *   z gniazdami i sworzniami na końcach, poprzeczki przy końcach, diagonale w zygzak ok. 45°); długość i bok z karty segmentu;
 * - winda Work Pro LW 265 D (5 sekcji stalowych, wysokość 1,8–6,5 m, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem,
 *   gniazdo 35 mm z widłami na kratownicę);
 * - urządzenia z wymiarów karty: głowa ruchoma (podstawa z wyświetlaczem, obrotnica, jarzmo, głowica pochylona 45° do przodu —
 *   z jedną soczewką albo z 7 soczewkami LED, gdy karta to wash / B-EYE) i reflektor PAR płaski (7 diod, pałąk); od u413 głowica
 *   ustawiana pochyleniem i obrotem (`aim_tilt`, `aim_pan`), PAR — pochyleniem na pałąku, a `fixtureBeam` podaje soczewki
 *   i kierunek świecenia do świateł w wizualizacji (`visualizationLights.ts`);
 * - od u414 lampa retro (np. Portman: okrągłe komórki z odbłyśnikiem i żarówką, w plastrze albo w rzędzie, przodem do przodu)
 *   i belka LED (sekcje diod w rzędzie na wierzchu, na nóżkach, pochylana jak PAR); liczba komórek / sekcji / diod (także PAR)
 *   i układ — z karty („Wizualizacja”, `SceneCatalogEntry.light`).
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

/** Lampa retro (u414): obudowy komórek, odbłyśniki (chrom młotkowany), pierścień frontu. */
const RETRO = { pod: '#2a2b2e', reflector: '#c8c1b2', rim: '#141518' } as const;

/** Kolory szkła urządzeń (soczewki, diody, żarówki) — świecą, gdy w wizualizacji włączone są światła (u413). */
export const FIXTURE_GLASS: ReadonlySet<string> = new Set([FIXTURE.lens, FIXTURE.cells]);
/** Części świecące przy włączonych światłach i ich jasność względem światła (u414: odbłyśnik lampy retro — połowa). */
export const FIXTURE_GLOW: ReadonlyMap<string, number> = new Map([[FIXTURE.lens, 1], [FIXTURE.cells, 1], [RETRO.reflector, 0.5]]);

/** Bryła urządzenia z typu elementu (`params.type`): głowa ruchoma, PAR, lampa retro, belka LED (u414), projektor gobo (u424). */
export type FixtureKind = 'moving_head' | 'par' | 'retro' | 'bar' | 'gobo';
export const fixtureKind = (type: unknown): FixtureKind =>
  (type === 'par' || type === 'retro' || type === 'bar' || type === 'gobo' ? type : 'moving_head');

/**
 * Ustawienie głowicy (u413): pochylenie [°] — głowa ruchoma: nad poziom w przód (stojąca; wisząca — pod), PAR i belka LED: od pionu
 * w przód, lampa retro: front nad poziom (u414); obrót [°] — tylko głowa ruchoma.
 */
export interface FixtureAim { tilt: number; pan: number }
export const AIM_LIMITS = {
  moving_head: { tilt: [-45, 90], pan: [-180, 180] }, par: { tilt: [-90, 90], pan: [0, 0] },
  retro: { tilt: [-90, 90], pan: [0, 0] }, bar: { tilt: [-90, 90], pan: [0, 0] }, gobo: { tilt: [-90, 90], pan: [0, 0] },
} as const;
/** Domyślnie jak przed u413: głowica 45° w przód, PAR (i belka LED) przodem w górę, lampa retro przodem do przodu. */
export const defaultAim = (type: string): FixtureAim => (fixtureKind(type) === 'moving_head' ? { tilt: 45, pan: 0 } : { tilt: 0, pan: 0 });

/** Komórki / sekcje / diody i układ z karty (`SceneCatalogEntry.light`, u414); `null` — z bryły. */
export interface FixtureSpec { cells: number | null; layout: 'hex' | 'line' | null }
export function fixtureSpec(entry: Pick<SceneCatalogEntry, 'light'> | null | undefined): FixtureSpec {
  const light = entry?.light ?? {};
  const cells = Number(light.cells);
  return {
    cells: Number.isInteger(cells) && cells >= 1 && cells <= 64 ? cells : null,
    layout: light.layout === 'hex' || light.layout === 'line' ? light.layout : null,
  };
}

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

  /**
   * Obrót wierzchołków od `start` (indeks w `pos`) wokół osi `axis` (jednostkowej) przez `pivot` o kąt `angle` [rad] —
   * głowica i jarzmo ustawione po zbudowaniu (u413).
   */
  rotateFrom(start: number, pivot: V3, axis: V3, angle: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const turn = (v: V3): V3 => {
      const k = axis;
      const kv = dot(k, v);
      const kxv = cross(k, v);
      return [v[0] * c + kxv[0] * s + k[0] * kv * (1 - c), v[1] * c + kxv[1] * s + k[1] * kv * (1 - c), v[2] * c + kxv[2] * s + k[2] * kv * (1 - c)];
    };
    for (let i = start; i + 2 < this.pos.length; i += 3) {
      const p = turn([this.pos[i] - pivot[0], this.pos[i + 1] - pivot[1], this.pos[i + 2] - pivot[2]]);
      this.pos[i] = p[0] + pivot[0];
      this.pos[i + 1] = p[1] + pivot[1];
      this.pos[i + 2] = p[2] + pivot[2];
      const n = turn([this.nrm[i], this.nrm[i + 1], this.nrm[i + 2]]);
      this.nrm[i] = n[0];
      this.nrm[i + 1] = n[1];
      this.nrm[i + 2] = n[2];
    }
  }

  /** Koło płaskie (środek `c`, normalna `n`) — dno odbłyśnika, tył obudowy (u414). */
  disk(c: V3, n: V3, r: number, sides: number) {
    const [u, v] = frame(unit(n));
    const ring: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      ring.push(add(c, add(scale(u, Math.cos(t) * r), scale(v, Math.sin(t) * r))));
    }
    this.flat(ring, unit(n));
  }

  /** Pierścień płaski od `r0` do `r1` (środek `c`, normalna `n`) — front obudowy wokół odbłyśnika (u414). */
  annulus(c: V3, n: V3, r0: number, r1: number, sides: number) {
    const w = unit(n);
    const [u, v] = frame(w);
    for (let k = 0; k < sides; k++) {
      const d0 = add(scale(u, Math.cos((k / sides) * Math.PI * 2)), scale(v, Math.sin((k / sides) * Math.PI * 2)));
      const d1 = add(scale(u, Math.cos(((k + 1) / sides) * Math.PI * 2)), scale(v, Math.sin(((k + 1) / sides) * Math.PI * 2)));
      this.flat([add(c, scale(d0, r0)), add(c, scale(d0, r1)), add(c, scale(d1, r1)), add(c, scale(d1, r0))], w);
    }
  }

  /** Kula z pasów (stożki ścięte wzdłuż `axis`) — żarówka lampy retro (u414). */
  sphere(c: V3, axis: V3, r: number, rings: number, sides: number) {
    const a = unit(axis);
    for (let i = 0; i < rings; i++) {
      const t0 = (Math.PI * i) / rings;
      const t1 = (Math.PI * (i + 1)) / rings;
      this.frustum(add(c, scale(a, -r * Math.cos(t0))), add(c, scale(a, -r * Math.cos(t1))), r * Math.sin(t0), r * Math.sin(t1), sides, false);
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
  /** Stan części (długości) — `rotateSince` obraca to, co dodano później. */
  mark(): Map<Piece, number> {
    return new Map(Array.from(this.map.values()).map(({ piece }) => [piece, piece.pos.length]));
  }
  /** Obrót wszystkiego, co dodano do części po `mark` (części nowe — w całości). */
  rotateSince(mark: Map<Piece, number>, pivot: V3, axis: V3, angle: number) {
    if (Math.abs(angle) < 1e-9) return;
    for (const { piece } of this.map.values()) piece.rotateFrom(mark.get(piece) ?? 0, pivot, axis, angle);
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
/**
 * Jeden segment kratownicy (rury, gniazda złączy, sworznie, poprzeczki, diagonale) — `at(x, along, y)` zamienia punkt przekroju
 * (x, y) i położenie wzdłuż segmentu (od −L/2 do L/2) na punkt bryły: poziomo wzdłuż osi Y albo pionowo w wieży (u430).
 */
function trussSegment(metal: Piece, pins: Piece, L: number, S: number, at3: (x: number, along: number, y: number) => V3) {
  const c = S / 2 - TRUSS.chord;
  const corners: [number, number][] = [[-c, -c], [c, -c], [c, c], [-c, c]];
  const at = (k: number, y: number): V3 => at3(corners[k][0], y, corners[k][1]);
  const h = L / 2;
  const sleeve = Math.min(TRUSS.sleeveLength, L / 4);
  for (let k = 0; k < 4; k++) {
    metal.frustum(at(k, -h + sleeve), at(k, h - sleeve), TRUSS.chord, TRUSS.chord, 12, false);
    for (const end of [-1, 1]) {
      metal.frustum(at(k, end * h), at(k, end * (h - sleeve)), TRUSS.sleeve, TRUSS.sleeve, 12, true);
      const y = end * (h - Math.min(TRUSS.pinFrom, sleeve / 2));
      const [x, z] = corners[k];
      pins.frustum(at3(x - TRUSS.sleeve - 0.012, y, z), at3(x + TRUSS.sleeve + 0.012, y, z), TRUSS.pin, TRUSS.pin, 6, true);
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
}

export function trussMeshes(length: number, section: number, black = true): MeyerMesh[] {
  const L = Math.max(0.1, length);
  const S = Math.max(0.1, section);
  return cached(`truss:${mm(L)}:${mm(S)}:${black ? 1 : 0}`, () => {
    const parts = new Pieces(`prop:truss:${mm(L)}:${mm(S)}:${black ? 1 : 0}`);
    trussSegment(parts.of(black ? TRUSS.black : TRUSS.silver), parts.of(TRUSS.steel), L, S, (x, along, y) => [x, along, y]);
    return parts.done();
  });
}

// MARK: Wieża z kratownicy (u430)

/**
 * Odcinki kratownicy Alustage System Quadro 290 z magazynu [m] (karty „TRAWERS 0,75m / 1m / 1,5m / 2m System Quadro 290 Black”)
 * — z nich składa się wieża (kratownica stojąca), od dołu najdłuższe.
 */
export const TRUSS_SEGMENTS = [2, 1.5, 1, 0.75] as const;
/** Parametr liczby odcinków danej długości w wieży (`seg_2000` …) i karty magazynu (`seg_2000_id` …). */
export const towerSegmentKey = (length: number) => `seg_${Math.round(length * 1000)}`;

/**
 * Płyty wieży: podstawy przy podłodze (karty „Podstawa … System Quadro 60cm x 60cm / 80cm x 80cm”, grubość blachy z karty;
 * aluminiowa — karta bez wymiarów, 5 mm jak Alustage W.PDS98.00) i płyta na górze pod lampę — typowa płyta Quadro 290
 * 31 × 31 cm (grubość przyjęta 8 mm; takiej karty nie ma w magazynie).
 */
export const TRUSS_PLATES = {
  alu60: { label: 'Aluminiowa Quadro 60 × 60 cm', side: 0.6, thickness: 0.005, color: TRUSS.silver },
  steel60: { label: 'Stalowa Quadro 60 × 60 cm', side: 0.6, thickness: 0.005, color: TRUSS.steel },
  heavy60: { label: 'Ciężka stalowa Quadro 60 × 60 cm', side: 0.6, thickness: 0.01, color: TRUSS.steel },
  steel80: { label: 'Stalowa Quadro 80 × 80 cm', side: 0.8, thickness: 0.005, color: TRUSS.steel },
  top: { label: 'Płyta Quadro 290 31 × 31 cm', side: 0.31, thickness: 0.008, color: TRUSS.black },
} as const;
export type TrussBase = 'alu60' | 'steel60' | 'heavy60' | 'steel80';
export const TRUSS_BASES: TrussBase[] = ['alu60', 'steel60', 'heavy60', 'steel80'];

/** Wysokość wieży [m] od spodu podstawy do wierzchu (na nim stoi lampa): podstawa, odcinki, płyta na górze. */
export function towerHeight(segments: number[], base: TrussBase | null, top: boolean): number {
  const sum = segments.reduce((a, b) => a + b, 0);
  return (base ? TRUSS_PLATES[base].thickness : 0) + sum + (top ? TRUSS_PLATES.top.thickness : 0);
}

/**
 * Wieża z kratownicy (u430): podstawa na podłodze (środek w (0, 0)), odcinki pionowo jeden na drugim (rury przy złączach stykają
 * się z płytą — półzłącza płyty są w rurach), na górze opcjonalnie płyta 31 × 31 cm.
 */
export function trussTowerMeshes(segments: number[], section: number, base: TrussBase | null, top: boolean, black = true): MeyerMesh[] {
  const S = Math.max(0.1, section);
  const list = segments.map((l) => Math.max(0.1, l));
  const key = `${list.map(mm).join('+')}:${mm(S)}:${base ?? 'none'}:${top ? 1 : 0}:${black ? 1 : 0}`;
  return cached(`tower:${key}`, () => {
    const parts = new Pieces(`prop:tower:${key}`);
    const metal = parts.of(black ? TRUSS.black : TRUSS.silver);
    const pins = parts.of(TRUSS.steel);
    let z = 0;
    if (base) {
      const plate = TRUSS_PLATES[base];
      parts.of(plate.color).box(-plate.side / 2, plate.side / 2, -plate.side / 2, plate.side / 2, 0, plate.thickness);
      z = plate.thickness;
    }
    for (const L of list) {
      const mid = z + L / 2;
      trussSegment(metal, pins, L, S, (x, along, y) => [x, y, mid + along]);
      z += L;
    }
    if (top) {
      const plate = TRUSS_PLATES.top;
      parts.of(plate.color).box(-plate.side / 2, plate.side / 2, -plate.side / 2, plate.side / 2, z, z + plate.thickness);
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

// MARK: Statywy Gravity (u416)

/**
 * Statywy Gravity z dokumentów producenta (Adam Hall: karty, instrukcje i listy części — `Pobrane/Mavinci-pliki-producentow/Gravity`)
 * [m]. Podstawa WB 431 B: płyta stalowa 563 × 563 mm, z nóżkami 15 mm, 13,8 kg — blacha 6 mm (z masy), nóżki z filcem 9 mm; trzy
 * gniazda M20: na środku, 210 mm w bok i drugie jeszcze 200 mm w tył (zdjęcie płyty z góry w instrukcji); dwa uchwyty — wycięcia
 * 168 × 48 mm 35 mm od krawędzi, mostek pod gumową nakładką. Sztyce: TLS P 431 (1430–2400 mm, LockPin, tuleja stabilizująca przy
 * płycie) i SP 2332 B (M20 → 35 mm, 820–1400 mm, zacisk z zawleczką); rura wysuwana 35 mm z karty, rura dolna 40 i 38 mm — z proporcji
 * zdjęć producenta (rura 35 mm jako miara).
 */
export const GRAVITY = {
  plate: 0.563,
  plateT: 0.006,
  feetH: 0.009,
  corner: 0.012,
  footR: 0.018,
  footInset: 0.028,
  slotW: 0.168,
  slotD: 0.048,
  slotEdge: 0.035,
  sockets: [[0, 0], [-0.21, 0], [-0.21, -0.2]] as [number, number][],
  socketR: 0.022,
  threadR: 0.01,
  tls: { lowerR: 0.02, upperR: 0.0175, min: 1.43, max: 2.4, reserve: 0.1 },
  sp: { lowerR: 0.019, upperR: 0.0175, min: 0.82, max: 1.4, reserve: 0.06 },
  plateColor: '#2a2b2f',
  tube: '#18191c',
  plastic: '#101113',
  chrome: '#b9bcc2',
  feet: '#0e0e0f',
} as const;

export type GravityPole = 'tls' | 'sp';
/** Wierzch płyty podstawy nad podłogą. */
export const GRAVITY_PLATE_TOP = GRAVITY.feetH + GRAVITY.plateT;
/** Zakres wysokości statywu (wierzch sztycy nad podłogą): SP 2332 B od dołu, TLS P 431 od góry. */
export const GRAVITY_RANGE = { min: GRAVITY_PLATE_TOP + GRAVITY.sp.min, max: GRAVITY_PLATE_TOP + GRAVITY.tls.max };
/** Sztyca pod wysokość wierzchu: do 1,415 m SP 2332 B (głośnik na subwooferze albo niżej), wyżej TLS P 431. */
export const gravityPole = (top: number): GravityPole => gravityPoleFor(top - GRAVITY_PLATE_TOP);
/** Sztyca pod długość nad gniazdem M20 [m] (u438 — też sztyca w gnieździe subwoofera): do 1,40 m SP 2332 B, dłuższa — TLS P 431. */
export const gravityPoleFor = (length: number): GravityPole => (length <= GRAVITY.sp.max + 1e-9 ? 'sp' : 'tls');
/** Długość sztycy nad gniazdem [m]: od najkrótszej SP 2332 B do najdłuższej TLS P 431 (między 1,40 a 1,43 m — luka). */
export const GRAVITY_POLE_RANGE = { min: GRAVITY.sp.min, max: GRAVITY.tls.max, gap: [GRAVITY.sp.max, GRAVITY.tls.min] as const };
/** Wysokość wierzchu sztycy po ograniczeniu do bryły (od płyty + 10 cm do 4 m). */
export const standTop = (top: number) => Math.min(4, Math.max(GRAVITY_PLATE_TOP + 0.1, Number.isFinite(top) ? top : 1.8));

/** Łuk narożnika płyty (środek, kąty od–do [rad], 4 odcinki — 5 punktów). */
function cornerArc(cx: number, cy: number, r: number, a0: number, a1: number): [number, number][] {
  return Array.from({ length: 5 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / 4;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
}

/**
 * Statyw Gravity od podłogi do `top` (wierzch sztycy) w układzie elementu: podstawa WB 431 B, sztyca według wysokości
 * (`gravityPole`); gniazda M20 po stronie −x, uchwyty na krawędziach ±y. To samo w `VisualizationStructures.swift`
 * i `structures.py` (`stand_mesh`).
 */
export function standMeshes(top: number): MeyerMesh[] {
  const T = standTop(top);
  return cached(`stand:${mm(T)}`, () => {
    const g = GRAVITY;
    const parts = new Pieces(`prop:stand:${mm(T)}`);
    const plate = parts.of(g.plateColor, 'stand');
    const black = parts.of(g.plastic, 'stand');
    const chrome = parts.of(g.chrome, 'stand');
    const feet = parts.of(g.feet, 'stand');
    const tube = parts.of(g.tube, 'stand');
    const h = g.plate / 2;
    const r = g.corner;
    const sw = g.slotW / 2;
    const inner = h - g.slotEdge - g.slotD;
    const outer = h - g.slotEdge;
    const z0 = g.feetH;
    const z1 = GRAVITY_PLATE_TOP;
    // Płyta: boki z zaokrąglonymi narożnikami, środek między uchwytami i mostki nad wycięciami.
    for (const side of [-1, 1]) {
      const half: [number, number][] = [
        [side * sw, -h],
        ...cornerArc(side * (h - r), -h + r, r, -Math.PI / 2, side < 0 ? -Math.PI : 0),
        ...cornerArc(side * (h - r), h - r, r, side < 0 ? Math.PI : 0, Math.PI / 2),
        [side * sw, h],
      ];
      plate.prismZ(half, z0, z1);
    }
    plate.prismZ([[-sw, -inner], [sw, -inner], [sw, inner], [-sw, inner]], z0, z1);
    for (const side of [-1, 1]) {
      const y0 = side * outer;
      const y1 = side * h;
      plate.prismZ([[-sw, Math.min(y0, y1)], [sw, Math.min(y0, y1)], [sw, Math.max(y0, y1)], [-sw, Math.max(y0, y1)]], z0, z1);
      // Gumowa nakładka uchwytu na mostku.
      black.box(-sw - 0.006, sw + 0.006, Math.min(y0, y1) - 0.002, Math.max(y0, y1) + 0.002, z1, z1 + 0.004);
    }
    // Nóżki z filcem w narożnikach.
    const f = h - g.footInset;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) feet.frustum([sx * f, sy * f, 0], [sx * f, sy * f, z0], g.footR, g.footR, 12, true);
    // Gniazda M20 (chromowane tuleje z otworem).
    for (const [sx, sy] of g.sockets) {
      chrome.frustum([sx, sy, z1], [sx, sy, z1 + 0.003], g.socketR, g.socketR, 16, false);
      chrome.annulus([sx, sy, z1 + 0.003], [0, 0, 1], g.threadR, g.socketR, 16);
      black.disk([sx, sy, z1 + 0.0005], [0, 0, 1], g.threadR, 16);
    }
    // Sztyca w środkowym gnieździe.
    gravityPoleParts(black, chrome, tube, z1, T, gravityPole(T));
    return parts.done();
  });
}

/**
 * Sztyca Gravity od gniazda M20 (`z1`) do wierzchu (`T`) — w statywie (u416) i w gnieździe subwoofera (u438): TLS P 431 z tuleją
 * stabilizującą albo SP 2332 B z nakrętką M20, rura dolna, rura wysuwana 35 mm z zaślepką, zacisk z pokrętłem (TLS — dźwignia
 * LockPin, SP — zawleczka).
 */
function gravityPoleParts(black: Piece, chrome: Piece, tube: Piece, z1: number, T: number, kind: GravityPole) {
  const g = GRAVITY;
  const tls = kind === 'tls';
  const pole = tls ? g.tls : g.sp;
  const lowerTop = Math.min(z1 + pole.min - pole.reserve, T - 0.03);
  if (tls) {
    // Tuleja stabilizująca z kołnierzem.
    black.frustum([0, 0, z1], [0, 0, z1 + 0.004], 0.028, 0.028, 20, true);
    black.frustum([0, 0, z1 + 0.004], [0, 0, z1 + 0.06], 0.024, 0.024, 20, true);
  } else {
    // Nakrętka gwintu M20 na płycie (w subwooferze — na wierzchu skrzyni).
    black.frustum([0, 0, z1], [0, 0, z1 + 0.015], 0.022, 0.022, 6, true);
  }
  tube.frustum([0, 0, z1], [0, 0, lowerTop], pole.lowerR, pole.lowerR, 20, false);
  // Rura wysuwana 35 mm z zaślepką (gwint M10 / gniazdo głośnika).
  tube.frustum([0, 0, lowerTop - 0.06], [0, 0, T - 0.02], pole.upperR, pole.upperR, 20, false);
  tube.frustum([0, 0, T - 0.02], [0, 0, T], pole.upperR, pole.upperR - 0.003, 20, true);
  // Zacisk z pokrętłem; TLS — dźwignia LockPin pod pokrętłem, SP — zawleczka.
  const collarR = pole.lowerR + 0.008;
  black.frustum([0, 0, lowerTop - 0.07], [0, 0, lowerTop], collarR, collarR, 20, true);
  const knob = tls ? 0.022 : 0.016;
  black.frustum([collarR - 0.002, 0, lowerTop - 0.035], [collarR + 0.024, 0, lowerTop - 0.035], knob, knob, 20, true);
  if (tls) black.box(collarR - 0.004, collarR + 0.018, -0.012, 0.012, lowerTop - 0.115, lowerTop - 0.07);
  else chrome.frustum([0, -collarR - 0.02, lowerTop - 0.1], [0, collarR + 0.02, lowerTop - 0.1], 0.003, 0.003, 8, true);
}

/**
 * Sztyca w gnieździe na wierzchu subwoofera (u438, `params.pole` głośnika na podłodze): od wierzchu stosu `z1` do `T` [m od
 * `item.z`], dobór sztycy po długości (`gravityPoleFor`) — jak `pole_parts` w `structures.py` i `SceneStructures.pole` na Macu.
 */
export function poleMeshes(z1: number, T: number): MeyerMesh[] {
  const base = Math.max(0, Number.isFinite(z1) ? z1 : 0);
  const top = Math.max(base + 0.1, Math.min(base + 4, Number.isFinite(T) ? T : base + 1));
  return cached(`subpole:${mm(base)}:${mm(top)}`, () => {
    const g = GRAVITY;
    const parts = new Pieces(`prop:subpole:${mm(base)}:${mm(top)}`);
    gravityPoleParts(parts.of(g.plastic, 'pole'), parts.of(g.chrome, 'pole'), parts.of(g.tube, 'pole'), base, top, gravityPoleFor(top - base));
    return parts.done();
  });
}

// MARK: Oświetlenie

/**
 * Urządzenie z wymiarów karty (w — szerokość, d — głębokość, h — wysokość [m]): stojące — podstawa na z = 0, korpus do z = h;
 * wiszące — punkt montażu w z = 0, korpus pod nim (obrót o 180° wokół osi x). Głowa ruchoma świeci domyślnie 45° w przód
 * (stojąca — w górę, wisząca — w dół), PAR — przodem w górę (wiszący — w dół); `aim` (u413) — pochylenie i obrót głowicy.
 */
export function fixtureMeshes(
  type: string, look: FixtureLook, mount: string, w: number, d: number, h: number, aim?: FixtureAim, spec?: FixtureSpec,
): MeyerMesh[] {
  const W = Math.max(0.05, w);
  const D = Math.max(0.05, d);
  const Hh = Math.max(0.05, h);
  const kind = fixtureKind(type);
  const style = kind === 'moving_head' ? look : 'cells';
  const hanging = mount === 'hanging';
  const a = clampAim(kind, aim ?? defaultAim(kind));
  const cells = kind === 'moving_head' ? null : spec?.cells ?? null;
  const layout = kind === 'retro' ? spec?.layout ?? null : null;
  const id = `fx:${kind}:${style}:${hanging ? 'h' : 's'}:${mm(W)}:${mm(D)}:${mm(Hh)}:${Math.round(a.tilt * 10)}:${Math.round(a.pan * 10)}:${cells ?? ''}:${layout ?? ''}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (kind === 'par') parMesh(parts, W, D, Hh, a, cells);
    else if (kind === 'retro') retroMesh(parts, W, D, Hh, a, { cells, layout });
    else if (kind === 'bar') barMesh(parts, W, D, Hh, a, cells);
    else if (kind === 'gobo') projectorMesh(parts, W, D, Hh, a);
    else movingHeadMesh(parts, style, W, D, Hh, a);
    return parts.done(hanging);
  });
}

/** Pochylenie i obrót w zakresie dla rodzaju urządzenia (zaokrąglone do 0,1°). */
export function clampAim(type: string, aim: FixtureAim): FixtureAim {
  const limits = AIM_LIMITS[fixtureKind(type)];
  const fit = (v: number, [lo, hi]: readonly [number, number]) => Math.round(Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0)) * 10) / 10;
  return { tilt: fit(aim.tilt, limits.tilt), pan: fit(aim.pan, limits.pan) };
}

/** Wymiary głowicy głowy ruchomej (wspólne dla siatki i świateł): promień, długość, wysokość osi pochylenia, ramiona. */
function movingHeadFrame(look: FixtureLook, w: number, d: number, h: number) {
  const hb = 0.3 * h;
  const arm = 0.11 * w;
  const half = 0.18 * d;
  // Głowica mieści się między ramionami i pod górą urządzenia przy 45° (najdalej sięga) — przy innym pochyleniu też.
  let rh = Math.max(0.01, Math.min(w / 2 - arm - 0.006, 0.475 * d));
  let lh = (look === 'cells' ? 1.2 : 1.9) * rh;
  const reach = (r: number, l: number) => Math.SQRT1_2 * (l / 2 + r);
  const room = (h - hb - 0.06) / 2;
  const k = Math.min(1, room / Math.max(1e-6, reach(rh, lh)));
  rh *= k;
  lh *= k;
  return { hb, arm, half, rh, lh, zt: h - reach(rh, lh) };
}

/** Kierunek głowicy przed obrotem jarzma: pochylenie nad poziom w przód. */
const headAxis = (tilt: number): V3 => [Math.cos((tilt * Math.PI) / 180), 0, Math.sin((tilt * Math.PI) / 180)];

/** Soczewki głowicy (środki i promień) w układzie głowicy przed obrotem jarzma. */
function headCells(look: FixtureLook, rim: V3, a: V3, rh: number): { centers: V3[]; radius: number } {
  const u: V3 = [0, 1, 0];
  const v = cross(a, u);
  if (look !== 'cells') return { centers: [rim], radius: 0.72 * rh };
  const cells: [number, number][] = [[0, 0]];
  for (let i = 0; i < 6; i++) cells.push([Math.cos((i * Math.PI) / 3) * 0.58 * rh, Math.sin((i * Math.PI) / 3) * 0.58 * rh]);
  return { centers: cells.map(([cu, cv]) => add(rim, add(scale(u, cu), scale(v, cv)))), radius: 0.24 * rh };
}

function movingHeadMesh(parts: Pieces, look: FixtureLook, w: number, d: number, h: number, aim: FixtureAim) {
  const body = parts.of(FIXTURE.body);
  const yoke = parts.of(FIXTURE.yoke);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(look === 'cells' ? FIXTURE.cells : FIXTURE.lens);
  const display = parts.of(FIXTURE.display);
  const { hb, arm, half, rh, lh, zt } = movingHeadFrame(look, w, d, h);
  // Podstawa ze ściętymi narożnikami, z wyświetlaczem z przodu.
  body.prismZ(chamfered(d / 2, 0.43 * w, 0.12 * Math.min(d, 0.86 * w)), 0, hb);
  display.box(d / 2, d / 2 + 0.002, -0.15 * w, 0.15 * w, 0.35 * hb, 0.75 * hb);
  // Obrotnica, jarzmo i głowica — obracane razem o `pan` wokół pionu (podstawa zostaje).
  const turned = parts.mark();
  yoke.frustum([0, 0, hb], [0, 0, hb + 0.025], 0.36 * Math.min(w, d), 0.33 * Math.min(w, d), 20, true);
  yoke.box(-half, half, -w / 2, w / 2, hb + 0.025, hb + 0.055);
  for (const side of [-1, 1]) yoke.box(-half, half, side * (w / 2 - arm / 2) - arm / 2, side * (w / 2 - arm / 2) + arm / 2, hb + 0.055, zt + 0.3 * rh);
  // Głowica: walec wzdłuż kierunku świecenia (pochylenie `tilt` nad poziom w przód).
  const a = headAxis(aim.tilt);
  const p: V3 = [0, 0, zt];
  const back = add(p, scale(a, -lh / 2));
  const front = add(p, scale(a, lh / 2));
  body.frustum(back, front, 0.82 * rh, rh, 20, true);
  const rim = add(front, scale(a, 0.006));
  bezel.frustum(front, rim, rh, 0.96 * rh, 20, true);
  const { centers, radius } = headCells(look, rim, a, rh);
  const cap = look === 'cells' ? 0.22 * rh : 0.68 * rh;
  for (const c of centers) glass.frustum(c, add(c, scale(a, 0.004)), radius, cap, look === 'cells' ? 12 : 20, true);
  parts.rotateSince(turned, [0, 0, 0], [0, 0, 1], (aim.pan * Math.PI) / 180);
}

/**
 * Punkty siatki heksagonalnej (rzędy co √3/2, co drugi przesunięty o ½; odstęp 1) najbliżej środka — `n` punktów od środka
 * (`center`) albo od pierwszego pierścienia, po odległości i kącie (u414: komórki lampy retro w plastrze, diody PAR).
 */
export function hexPoints(n: number, center = true): [number, number][] {
  const reach = Math.ceil(Math.sqrt(n)) + 2;
  const all: { p: [number, number]; d: number; a: number }[] = [];
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const x = i + (Math.abs(j) % 2 === 1 ? 0.5 : 0);
      const y = (j * Math.sqrt(3)) / 2;
      const dist = Math.hypot(x, y);
      if (!center && dist < 1e-9) continue;
      let angle = Math.atan2(y, x);
      if (angle < -1e-9) angle += Math.PI * 2;
      all.push({ p: [x, y], d: Math.round(dist * 1000), a: Math.round(angle * 1000) });
    }
  }
  all.sort((a, b) => a.d - b.d || a.a - b.a);
  return all.slice(0, n).map(({ p }) => p);
}

/** Liczby komórek z pełnymi pierścieniami wokół środka (1, 7, 19, 37, 61) — diody PAR ze środkową. */
const centered = (n: number) => [1, 7, 19, 37, 61].includes(n);

/** Wymiary PAR (wspólne dla siatki i świateł); `cells` (u414) — liczba diod z karty, brak albo 7 — jak dotąd. */
function parFrame(w: number, d: number, h: number, cells: number | null = null) {
  const cx = d / 2;
  const cy = w / 2 - 0.016;
  const m = Math.min(d, 2 * cy);
  let r = 0.13 * m;
  const ring = 0.3 * m;
  let leds: [number, number][] = [[0, 0]];
  if (cells == null || cells === 7) {
    for (let i = 0; i < 6; i++) leds.push([Math.cos((i * Math.PI) / 3 + Math.PI / 6) * ring, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * ring]);
  } else {
    // Diody w siatce heksagonalnej (pełne pierścienie ze środkową, inaczej od pierwszego pierścienia), w obrysie przodu.
    const pts = hexPoints(cells, centered(cells));
    const far = Math.max(0, ...pts.map(([x, y]) => Math.hypot(x, y)));
    const s = (0.43 * m) / (far + 0.42);
    r = 0.42 * s;
    leds = pts.map(([x, y]) => [x * s, y * s]);
  }
  return { hb: 0.18 * h, cx, cy, r, ring: leds.length > 1 ? Math.max(...leds.map(([x, y]) => Math.hypot(x, y))) : 0, leds, pivot: [0, 0, 0.55 * h] as V3 };
}

function parMesh(parts: Pieces, w: number, d: number, h: number, aim: FixtureAim, cells: number | null = null) {
  const body = parts.of(FIXTURE.body);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.cells);
  const steel = parts.of(FIXTURE.steel);
  const { hb, cx, cy, r, leds, pivot } = parFrame(w, d, h, cells);
  // Korpus ze ściętymi narożnikami, przód (diody) u góry — pochylany na pałąku o `tilt` w przód (oś pokręteł).
  const tilted = parts.mark();
  const profile = chamfered(cx, cy, 0.12 * Math.min(d, 2 * cy));
  body.prismZ(profile, hb, h - 0.004);
  bezel.prismZ(profile.map(([x, y]) => [x * 0.96, y * 0.96]), h - 0.004, h);
  for (const [x, y] of leds) glass.frustum([x, y, h], [x, y, h + 0.004], r, 0.9 * r, 12, true);
  parts.rotateSince(tilted, pivot, [0, 1, 0], (aim.tilt * Math.PI) / 180);
  // Pałąk: płaskowniki po bokach, poprzeczka pod korpusem (stopka), pokrętła.
  for (const side of [-1, 1]) {
    const y = side * (cy + 0.008);
    steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0, 0.62 * h);
    steel.frustum([0, side * (cy + 0.012), 0.55 * h], [0, side * (cy + 0.026), 0.55 * h], 0.012, 0.012, 10, true);
  }
  steel.box(-0.04, 0.04, -cy - 0.012, cy + 0.012, 0, 0.008);
}

// MARK: Projektor gobo (u424)

/**
 * Projektor gobo z wymiarów karty (bryła poglądowa, np. ADJ Ikon): korpus prostopadłościenny, z przodu tuba obiektywu (30% długości)
 * z soczewką, pałąk jak PAR; 0° — obiektywem poziomo w przód, dodatnie — w górę (wiszący — w dół); oś pałąka na 0,55 wysokości.
 */
function projectorFrame(w: number, d: number, h: number) {
  const hb = 0.18 * h;
  const cy = w / 2 - 0.016;
  return { hb, cy, zc: (hb + h) / 2, x1: d / 2 - 0.3 * d, r: 0.3 * Math.min(2 * cy, h - hb), pivot: [0, 0, 0.55 * h] as V3 };
}

function projectorMesh(parts: Pieces, w: number, d: number, h: number, aim: FixtureAim) {
  const body = parts.of(FIXTURE.body);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.lens);
  const steel = parts.of(FIXTURE.steel);
  const f = projectorFrame(w, d, h);
  const tilted = parts.mark();
  body.box(-d / 2, f.x1, -f.cy, f.cy, f.hb, h);
  body.frustum([f.x1, 0, f.zc], [d / 2 - 0.006, 0, f.zc], f.r, 0.92 * f.r, 20, true);
  bezel.frustum([d / 2 - 0.006, 0, f.zc], [d / 2, 0, f.zc], 0.92 * f.r, 0.86 * f.r, 20, true);
  glass.frustum([d / 2, 0, f.zc], [d / 2 + 0.003, 0, f.zc], 0.78 * f.r, 0.74 * f.r, 20, true);
  parts.rotateSince(tilted, f.pivot, [0, 1, 0], (-aim.tilt * Math.PI) / 180);
  for (const side of [-1, 1]) {
    const y = side * (f.cy + 0.008);
    steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0, 0.62 * h);
    steel.frustum([0, side * (f.cy + 0.012), 0.55 * h], [0, side * (f.cy + 0.026), 0.55 * h], 0.012, 0.012, 10, true);
  }
  steel.box(-0.04, 0.04, -f.cy - 0.012, f.cy + 0.012, 0, 0.008);
}

// MARK: Lampa retro i belka LED (u414)

/**
 * Komórki lampy retro (np. Portman) w wymiarach karty: w plastrze (rzędy przesunięte — P1: 2 + 3 + 2) albo w jednym rzędzie wzdłuż
 * dłuższego boku (P2); bez układu z karty — prawie kwadrat (do 1,6 : 1) w plastrze, wydłużona w rzędzie; bez liczby — w plastrze 7,
 * w rzędzie tyle, ile mieści się kwadratów. Środki komórek (y — w lewo, z — w górę; stojąca od z = 0) i promień obudowy komórki.
 */
function retroFrame(w: number, h: number, spec: FixtureSpec) {
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const layout = spec.layout ?? (long / short < 1.6 ? 'hex' : 'line');
  const n = Math.min(64, Math.max(1, spec.cells ?? (layout === 'hex' ? 7 : Math.max(1, Math.round(long / short)))));
  const vertical = h >= w;
  const pts: [number, number][] = layout === 'hex'
    ? hexPoints(n)
    : Array.from({ length: n }, (_, i): [number, number] => (vertical ? [0, i - (n - 1) / 2] : [i - (n - 1) / 2, 0]));
  const ys = pts.map(([y]) => y);
  const zs = pts.map(([, z]) => z);
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const midZ = (Math.min(...zs) + Math.max(...zs)) / 2;
  const spacing = Math.min(w / (Math.max(...ys) - Math.min(...ys) + 1), h / (Math.max(...zs) - Math.min(...zs) + 1));
  return {
    centers: pts.map(([y, z]): [number, number] => [(y - midY) * spacing, h / 2 + (z - midZ) * spacing]),
    pod: 0.49 * spacing,
  };
}

/** Odbłyśnik i żarówka komórki: dno odbłyśnika, promień dna, środek i promień żarówki (x — od tyłu do przodu). */
function retroCup(d: number, pod: number) {
  const bottom = -d / 2 + 0.25 * d;
  const bulb = Math.min(0.22 * pod, 0.3 * d);
  return { bottom, base: 0.3 * pod, front: d / 2 - 0.004, mouth: 0.86 * pod, bulbX: bottom + bulb * 1.1, bulb };
}

/**
 * Lampa retro: obudowy komórek (walce od tyłu do przodu, stykające się — w plastrze jak kwiat), w każdej odbłyśnik (stożek
 * w chromie młotkowanym), żarówka i pierścień frontu; przód w stronę +x. Pochylenie `tilt` — front nad poziom, wokół osi
 * przez środek lampy.
 */
function retroMesh(parts: Pieces, w: number, d: number, h: number, aim: FixtureAim, spec: FixtureSpec) {
  const pod = parts.of(RETRO.pod);
  const rim = parts.of(RETRO.rim);
  const reflector = parts.of(RETRO.reflector);
  const glass = parts.of(FIXTURE.cells);
  const frame = retroFrame(w, h, spec);
  const cup = retroCup(d, frame.pod);
  const x: V3 = [1, 0, 0];
  const tilted = parts.mark();
  for (const [y, z] of frame.centers) {
    pod.frustum([-d / 2, y, z], [cup.front, y, z], frame.pod, frame.pod, 24, false);
    pod.disk([-d / 2, y, z], [-1, 0, 0], frame.pod, 24);
    rim.annulus([cup.front, y, z], x, cup.mouth, frame.pod, 24);
    reflector.frustum([cup.bottom, y, z], [cup.front, y, z], cup.base, cup.mouth, 24, false);
    reflector.disk([cup.bottom, y, z], x, cup.base, 24);
    glass.sphere([cup.bulbX, y, z], x, cup.bulb, 6, 12);
  }
  parts.rotateSince(tilted, [0, 0, h / 2], [0, 1, 0], (-aim.tilt * Math.PI) / 180);
}

/** Belka LED: nóżki (podniesienie), sekcje wzdłuż szerokości, oś pochylenia na środku korpusu (u414). */
const BAR_LIFT = 0.03;
function barFrame(w: number, d: number, h: number, cells: number | null) {
  const n = Math.min(64, Math.max(1, cells ?? Math.max(1, Math.round(w / 0.12))));
  const inner = Math.max(0.02, w - 0.04);
  const pitch = inner / n;
  const top = BAR_LIFT + h;
  return {
    n, pitch, top, half: 0.28 * d,
    centers: Array.from({ length: n }, (_, i) => -inner / 2 + (i + 0.5) * pitch),
    pivot: [0, 0, BAR_LIFT + h / 2] as V3,
    segments: Math.min(4, Math.max(1, Math.round(w / 0.35))),
  };
}

/**
 * Belka LED: korpus (prostopadłościan z karty, na nóżkach 3 cm), na wierzchu sekcje diod (szkło), na końcach wsporniki z oparciem
 * na podłodze; pochylenie `tilt` — wierzch w przód (+x), wokół osi przez środek korpusu (jak PAR na pałąku).
 */
function barMesh(parts: Pieces, w: number, d: number, h: number, aim: FixtureAim, cells: number | null) {
  const body = parts.of(FIXTURE.body);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.cells);
  const steel = parts.of(FIXTURE.steel);
  const f = barFrame(w, d, h, cells);
  const tilted = parts.mark();
  body.box(-d / 2, d / 2, -w / 2, w / 2, BAR_LIFT, f.top - 0.003);
  bezel.box(-d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f.top - 0.003, f.top);
  for (const y of f.centers) glass.box(-f.half, f.half, y - 0.42 * f.pitch, y + 0.42 * f.pitch, f.top, f.top + 0.003);
  parts.rotateSince(tilted, f.pivot, [0, 1, 0], (aim.tilt * Math.PI) / 180);
  for (const side of [-1, 1]) {
    const y0 = side * (w / 2 + 0.001);
    const y1 = side * (w / 2 + 0.007);
    steel.box(-0.02, 0.02, Math.min(y0, y1), Math.max(y0, y1), 0, f.pivot[2] + 0.015);
    steel.box(-Math.max(0.05, d / 2 + 0.02), Math.max(0.05, d / 2 + 0.02), Math.min(y0, y1), Math.max(y0, y1), 0, 0.006);
  }
}

/** Obrót punktu wokół osi przez `pivot` (jak `Piece.rotateFrom`). */
function rotatePoint(p: V3, pivot: V3, axis: V3, angle: number): V3 {
  const piece = new Piece();
  piece.pos.push(...p);
  piece.nrm.push(0, 0, 0);
  piece.rotateFrom(0, pivot, axis, angle);
  return [piece.pos[0], piece.pos[1], piece.pos[2]];
}

/**
 * Światło urządzenia (u413) w układzie elementu (jak siatka: x — w przód, y — w lewo, z — w górę; wiszące — po obrocie o 180°
 * wokół osi x): punkty świecenia (`origins` — środek przodu; belka LED dłuższa niż ok. 0,5 m — kilka odcinków wzdłuż belki, u414),
 * kierunek świecenia, promień przodu (początek snopa), środki soczewek / komórek (poświata) i ich promień.
 */
export function fixtureBeam(
  type: string, look: FixtureLook, mount: string, w: number, d: number, h: number, aim?: FixtureAim, spec?: FixtureSpec,
) {
  const W = Math.max(0.05, w);
  const D = Math.max(0.05, d);
  const Hh = Math.max(0.05, h);
  const kind = fixtureKind(type);
  const a = clampAim(kind, aim ?? defaultAim(kind));
  const cellsSpec = kind === 'moving_head' ? null : spec?.cells ?? null;
  let origins: V3[];
  let dir: V3;
  let cells: V3[];
  let radius: number;
  let aperture: number;
  if (kind === 'par') {
    const { r, ring, leds, pivot } = parFrame(W, D, Hh, cellsSpec);
    const t = (a.tilt * Math.PI) / 180;
    origins = [rotatePoint([0, 0, Hh + 0.004], pivot, [0, 1, 0], t)];
    dir = [Math.sin(t), 0, Math.cos(t)];
    cells = leds.map(([x, y]) => rotatePoint([x, y, Hh + 0.004], pivot, [0, 1, 0], t));
    radius = r;
    aperture = ring + r;
  } else if (kind === 'retro') {
    const frame = retroFrame(W, Hh, { cells: cellsSpec, layout: spec?.layout ?? null });
    const cup = retroCup(D, frame.pod);
    const t = (-a.tilt * Math.PI) / 180;
    const pivot: V3 = [0, 0, Hh / 2];
    origins = [rotatePoint([D / 2, 0, Hh / 2], pivot, [0, 1, 0], t)];
    dir = rotatePoint([1, 0, 0], [0, 0, 0], [0, 1, 0], t);
    cells = frame.centers.map(([y, z]) => rotatePoint([cup.bulbX, y, z], pivot, [0, 1, 0], t));
    radius = 0.6 * frame.pod;
    aperture = 0.5 * Math.min(W, Hh);
  } else if (kind === 'gobo') {
    const f = projectorFrame(W, D, Hh);
    const t = (-a.tilt * Math.PI) / 180;
    origins = [rotatePoint([D / 2 + 0.004, 0, f.zc], f.pivot, [0, 1, 0], t)];
    dir = rotatePoint([1, 0, 0], [0, 0, 0], [0, 1, 0], t);
    cells = [origins[0]];
    radius = 0.76 * f.r;
    aperture = 0.76 * f.r;
  } else if (kind === 'bar') {
    const f = barFrame(W, D, Hh, cellsSpec);
    const t = (a.tilt * Math.PI) / 180;
    const length = W / f.segments;
    origins = Array.from({ length: f.segments }, (_, k) => rotatePoint([0, -W / 2 + (k + 0.5) * length, f.top + 0.003], f.pivot, [0, 1, 0], t));
    dir = [Math.sin(t), 0, Math.cos(t)];
    cells = f.centers.map((y) => rotatePoint([0, y, f.top + 0.003], f.pivot, [0, 1, 0], t));
    radius = Math.min(0.45 * f.pitch, f.half);
    aperture = Math.min(length / 2, 0.2);
  } else {
    const style = look;
    const { rh, lh, zt } = movingHeadFrame(style, W, D, Hh);
    const axis = headAxis(a.tilt);
    const rim = add(add([0, 0, zt], scale(axis, lh / 2)), scale(axis, 0.01));
    const head = headCells(style, rim, axis, rh);
    const pan = (a.pan * Math.PI) / 180;
    origins = [rotatePoint(rim, [0, 0, 0], [0, 0, 1], pan)];
    dir = rotatePoint(axis, [0, 0, 0], [0, 0, 1], pan);
    cells = head.centers.map((c) => rotatePoint(add(c, scale(axis, 0.004)), [0, 0, 0], [0, 0, 1], pan));
    radius = head.radius;
    aperture = style === 'cells' ? 0.82 * rh : 0.72 * rh;
  }
  if (mount === 'hanging') {
    const flip = (v: V3): V3 => [v[0], -v[1], -v[2]];
    origins = origins.map(flip);
    dir = flip(dir);
    cells = cells.map(flip);
  }
  return { origins, origin: origins[0], dir: unit(dir), cells, radius, aperture };
}
