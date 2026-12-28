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
 *   i układ — z karty („Wizualizacja”, `SceneCatalogEntry.light`);
 * - od u439 lampy Portman P1 EVO i P2 EVO (marka i model z karty) — bryły z rysunków wymiarowych z instrukcji producenta;
 * - od u526 narożniki Quadro 290: Corner Box Stageworx ST34B-Box i narożnik L Alustage AL34C21 (`trussCornerMeshes`).
 * Te same reguły: Mac `Visualizations/VisualizationStructures.swift`, wizualizator `cad-service/mavinci_cad/structures.py`.
 * Bez importów w czasie działania. Siatki w układzie elementu: x — w przód, y — w lewo, z — w górę [m]; części według koloru
 * (każda — jedna siatka, wspólna dla wszystkich elementów o tych samych wymiarach, w edytorze rysowana jako instancje).
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneCatalogEntry, SceneItem } from './visualizationScene';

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

/**
 * Portman P1 EVO i P2 EVO (u439): rama (obręcze, jarzmo, szprychy, kręgosłup, podstawa), obudowy komórek i skrzynki elektroniki,
 * ramki czoła, tło plastra, soczewki plastra (świecą — 0,7 światła), pasek GLOW (świeci pełną jasnością), dźwignie i pokrętła.
 */
const PORTMAN = {
  frame: '#1c1d20', pod: '#2a2b2e', bezel: '#141518', grid: '#0c0d0f', honey: '#d8cfbe', filament: '#6e5233',
  steel: '#8d939a', knob: '#0f1012', display: '#35506d',
} as const;

/** Kolory szkła urządzeń (soczewki, diody, żarówki) — świecą, gdy w wizualizacji włączone są światła (u413). */
export const FIXTURE_GLASS: ReadonlySet<string> = new Set([FIXTURE.lens, FIXTURE.cells]);
/**
 * Części świecące przy włączonych światłach i ich jasność względem światła (u414: odbłyśnik lampy retro — połowa; u439: Portman —
 * soczewki plastra 0,7, pasek GLOW pełną).
 */
export const FIXTURE_GLOW: ReadonlyMap<string, number> = new Map([
  [FIXTURE.lens, 1], [FIXTURE.cells, 1], [RETRO.reflector, 0.5], [PORTMAN.honey, 0.7], [PORTMAN.filament, 1],
]);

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

/**
 * Mocowanie urządzenia dla bryły i światła (`fixtureMeshes`, `fixtureBeam`): wiszące, stojące, na statywie Gravity; belka LED
 * (u533) stojąca — leżąca na podłodze (`mount: standing`) albo pionowo (`upright: true`), na statywie zawsze pionowo.
 */
export type FixtureMount = 'hanging' | 'standing' | 'stand' | 'upright';
export function fixtureMount(params: Record<string, unknown>): FixtureMount {
  if (params.mount === 'hanging' || params.mount === 'stand') return params.mount;
  return fixtureKind(params.type) === 'bar' && params.upright === true ? 'upright' : 'standing';
}

/**
 * Komórki / sekcje / diody i układ z karty (`SceneCatalogEntry.light`, u414); `null` — z bryły. `portman` (u439) — lampa Portman
 * P1 / P2 EVO z marki i modelu karty (lampa retro rysowana z rysunków producenta).
 */
export interface FixtureSpec {
  cells: number | null; layout: 'hex' | 'line' | null; portman?: PortmanModel | null;
  /** Claypaky A.leda B-EYE K10 (u470) z rysunku producenta zamiast bryły z wymiarów karty. */
  beeEye?: BeeEyeModel | null;
  /** Stairville BSW-350 LED („Wulkan”, u498) z rysunku producenta zamiast bryły z wymiarów karty. */
  bsw?: BswModel | null;
  /** Głowa ruchoma z opisu (u499, `HEAD_MODELS`): SHEHDS 19x15 beam/wash, IMRELAX 300 W. */
  head?: HeadModelKey | null;
  /** Reflektor profilowy Stairville RevueLED 150 Profile (u531) z instrukcji i zdjęć producenta zamiast bryły z wymiarów karty. */
  revue?: RevueModel | null;
  /** Panel matrycowy Cameo Matrix Panel 3 WW (u532) z rysunku producenta zamiast lampy retro z wymiarów karty. */
  matrix?: MatrixModel | null;
  /** Diody głowy ruchomej typu wash (u455) z nazwy albo modelu karty „19x15”, „7x40W” (liczba × moc); brak — siedem soczewek jak dotąd. */
  leds?: number | null;
}
/** Najwięcej diod w głowicy wash z nazwy (pełne pierścienie: 1, 7, 19, 37, 61). */
export const HEAD_LEDS_MAX = 61;
/** Liczba diod z nazwy albo modelu: „19x15”, „19 x 15W”, „7×40 W” — pierwsza liczba (3–61); inne — `null`. */
export function ledCount(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): number | null {
  const text = [entry?.name, entry?.model].filter(Boolean).join(' ');
  const m = /(?:^|[^\d.,])(\d{1,2})\s*[x×]\s*\d{1,3}(?:[.,]\d+)?\s*w?(?![\d.,])/i.exec(text);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 3 && n <= HEAD_LEDS_MAX ? n : null;
}
export function fixtureSpec(entry: Pick<SceneCatalogEntry, 'light' | 'name' | 'brand' | 'model'> | null | undefined): FixtureSpec {
  const light = entry?.light ?? {};
  const cells = Number(light.cells);
  return {
    cells: Number.isInteger(cells) && cells >= 1 && cells <= 64 ? cells : null,
    layout: light.layout === 'hex' || light.layout === 'line' ? light.layout : null,
    portman: portmanModel(entry),
    beeEye: beeEyeModel(entry),
    bsw: bswModel(entry),
    head: headModel(entry),
    revue: revueModel(entry),
    matrix: matrixModel(entry),
    leds: ledCount(entry),
  };
}
/** Diody w głowicy głowy ruchomej (u455): wash z liczbą diod z nazwy inną niż 7 — tyle diod; inaczej `null` (siedem soczewek). */
const headLeds = (look: FixtureLook, spec?: FixtureSpec) => (look === 'cells' && spec?.leds && spec.leds !== 7 ? spec.leds : null);

/** Lampa Portman (u439): P1 EVO (koło w jarzmie, 7 komórek) albo P2 EVO (kręgosłup, 6 komórek w 3 ramionach). */
export type PortmanModel = 'p1' | 'p2';

/**
 * Model Portman z karty (u439): marka Portman (albo nazwa zaczynająca się od „Portman”) i P1 / P2 w modelu albo nazwie — bez P1
 * Hexaline i wersji mini (inna bryła). Jak `portman_model` w `structures.py` i `SceneStructures.portman` na Macu.
 */
export function portmanModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): PortmanModel | null {
  if (!entry) return null;
  const brand = /portman/i.test(entry.brand ?? '') || /^\s*portman\b/i.test(entry.name ?? '');
  const text = `${entry.model ?? ''} ${entry.name ?? ''}`;
  if (!brand || /hexaline|mini/i.test(text)) return null;
  const found = /\bp\s?([12])\b/i.exec(text);
  return found ? (found[1] === '1' ? 'p1' : 'p2') : null;
}

/** Głowa ruchoma Claypaky A.leda B-EYE K10 (u470). */
export type BeeEyeModel = 'k10';

/**
 * Model B-EYE z karty (u470): K10 w modelu albo nazwie i A.leda (A.LEDA, Aleda), Claypaky albo B-EYE / Bee Eye(s) w marce, modelu
 * albo nazwie — np. „A.LEDA Bee Eyes K10”. Jak `bee_eye_model` w `structures.py` i `SceneStructures.beeEyeModel` na Macu.
 */
export function beeEyeModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): BeeEyeModel | null {
  if (!entry) return null;
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`;
  const family = /\ba[.\s-]?leda\b|clay\s*-?paky|\bb-?eye\b|\bbee\s*-?eyes?\b/i.test(text);
  return family && /\bk\s?-?10\b/i.test(text) ? 'k10' : null;
}

/** Głowa ruchoma Stairville BSW-350 LED (u498). */
export type BswModel = 'bsw350';

/**
 * Model Stairville z karty (u498): BSW-350 (BSW 350, BSW350) w marce, modelu albo nazwie — np. „Stairville BSW-350 LED”.
 * Jak `bsw_model` w `structures.py` i `SceneStructures.bswModel` na Macu.
 */
export function bswModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): BswModel | null {
  if (!entry) return null;
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`;
  return /\bbsw\s*-?\s*350\b/i.test(text) ? 'bsw350' : null;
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

/** Części jednej bryły według koloru (i grupy — osobne ramki zaznaczania, np. podpory i maszt windy); też głośniki QSC (u441). */
export class Pieces {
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

// MARK: Horyzont w fałdach

/** Odcinki siatki na jedną falę horyzontu i najwięcej na całość (u468). */
export const HORIZON_MESH = { perWave: 12, max: 2400 } as const;

/**
 * Horyzont w fałdach (u468, `trussHorizon` w `visualizationScene.ts`): tkanina grubości `thickness` od podłogi (z = 0) do `top`, wzdłuż
 * osi y (±length/2), środek fal w x = 0: x = amplitude·sin(2π·waves·(y + length/2)/length) — pełne fale, na końcach w środku. Przód i
 * tył z gładkimi normalnymi, wierzch, spód i końce zamknięte; jeden kolor.
 */
export function horizonMeshes(length: number, top: number, thickness: number, waves: number, amplitude: number, color: string): MeyerMesh[] {
  const id = `horizon:${mm(length)}:${mm(top)}:${mm(thickness)}:${waves}:${mm(amplitude)}:${color}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    const cloth = parts.of(color);
    const n = Math.min(HORIZON_MESH.max, Math.max(1, waves) * HORIZON_MESH.perWave);
    const k = (2 * Math.PI * waves) / length;
    const half = thickness / 2;
    const ys = Array.from({ length: n + 1 }, (_, i) => -length / 2 + (length * i) / n);
    const cx = ys.map((y) => amplitude * Math.sin(k * (y + length / 2)));
    // Normalna przodu: (1, −x′(y), 0) — tył przeciwnie.
    const nf = ys.map((y): V3 => unit([1, -amplitude * k * Math.cos(k * (y + length / 2)), 0]));
    for (let i = 0; i < n; i++) {
      const [y0, y1] = [ys[i], ys[i + 1]];
      const f0: V3 = [cx[i] + half, y0, 0], f1: V3 = [cx[i + 1] + half, y1, 0];
      const F0: V3 = [cx[i] + half, y0, top], F1: V3 = [cx[i + 1] + half, y1, top];
      const b0: V3 = [cx[i] - half, y0, 0], b1: V3 = [cx[i + 1] - half, y1, 0];
      const B0: V3 = [cx[i] - half, y0, top], B1: V3 = [cx[i + 1] - half, y1, top];
      const [n0, n1] = [nf[i], nf[i + 1]];
      const [m0, m1] = [scale(n0, -1), scale(n1, -1)];
      cloth.tri(f0, f1, F1, n0, n1, n1);
      cloth.tri(f0, F1, F0, n0, n1, n0);
      cloth.tri(b0, B1, b1, m0, m1, m1);
      cloth.tri(b0, B0, B1, m0, m0, m1);
      cloth.flat([F0, F1, B1, B0], [0, 0, 1]);
      cloth.flat([f0, f1, b1, b0], [0, 0, -1]);
    }
    const [e0, e1] = [cx[0], cx[n]];
    cloth.flat([[e0 + half, ys[0], 0], [e0 - half, ys[0], 0], [e0 - half, ys[0], top], [e0 + half, ys[0], top]], [0, -1, 0]);
    cloth.flat([[e1 + half, ys[n], 0], [e1 - half, ys[n], 0], [e1 - half, ys[n], top], [e1 + half, ys[n], top]], [0, 1, 0]);
    return parts.done();
  });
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
 * Odcinki kratownicy Alustage System Quadro 290 [m] (karty „TRAWERS 0,75m / 1m / 1,5m / 2m System Quadro 290 Black”; od u535
 * także 0,5 m — bez karty w magazynie) — z nich składa się wieża (kratownica stojąca), od dołu najdłuższe, i od u535 kratownica
 * pozioma, od jednego końca najdłuższe.
 */
export const TRUSS_SEGMENTS = [2, 1.5, 1, 0.75, 0.5] as const;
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
/**
 * Podstawa wieży (u528): płyta Quadro przy podłodze albo `corner` — Corner Box na podłodze, z którego wychodzą trawersy
 * stabilizujące w przód i w tył (leżą na podłodze, żeby wieża się nie kołysała).
 */
export type TowerBase = TrussBase | 'corner';
/** Grubość podstawy wieży [m]: płyta — blacha, Corner Box — bok sześcianu (odcinki zaczynają się na jego wierzchu). */
export const towerBaseThickness = (base: TowerBase) => (base === 'corner' ? TRUSS_CORNER.box : TRUSS_PLATES[base].thickness);
/**
 * Ściany Corner Boksu w podstawie wieży ze sworzniami złączy (u528): tylko tam, gdzie coś jest wpięte — trawersy (−x, +x) i odcinek
 * wieży (+z); bez sworzni w dolnej ścianie i z boków nic nie wystaje pod podłogę. Bit `2k` — ściana −k, `2k + 1` — +k (k: 0 — x, 1 — y,
 * 2 — z).
 */
export const TOWER_BOX_PINS = 0b100011;

/** Wysokość wieży [m] od spodu podstawy do wierzchu (na nim stoi lampa): podstawa, odcinki, płyta na górze. */
export function towerHeight(segments: number[], base: TowerBase | null, top: boolean): number {
  const sum = segments.reduce((a, b) => a + b, 0);
  return (base ? towerBaseThickness(base) : 0) + sum + (top ? TRUSS_PLATES.top.thickness : 0);
}

/**
 * Wieża z kratownicy (u430): podstawa na podłodze (środek w (0, 0)), odcinki pionowo jeden na drugim (rury przy złączach stykają
 * się z płytą — półzłącza płyty są w rurach), na górze opcjonalnie płyta 31 × 31 cm. Od u528 podstawa `corner`: Corner Box
 * na podłodze i trawersy długości `foot` w przód i w tył (wzdłuż osi x elementu), środek przekroju na wysokości środka boksu.
 */
export function trussTowerMeshes(
  segments: number[], section: number, base: TowerBase | null, top: boolean, black = true, foot = 1,
): MeyerMesh[] {
  const S = Math.max(0.1, section);
  const list = segments.map((l) => Math.max(0.1, l));
  const F = Math.max(0.1, foot);
  const key = `${list.map(mm).join('+')}:${mm(S)}:${base ?? 'none'}${base === 'corner' ? `-${mm(F)}` : ''}:${top ? 1 : 0}:${black ? 1 : 0}`;
  return cached(`tower:${key}`, () => {
    const parts = new Pieces(`prop:tower:${key}`);
    const metal = parts.of(black ? TRUSS.black : TRUSS.silver);
    const pins = parts.of(TRUSS.steel);
    let z = 0;
    if (base === 'corner') {
      const h = TRUSS_CORNER.box / 2;
      trussBox(metal, pins, TRUSS_CORNER.section, [0, 0, h], TOWER_BOX_PINS);
      // Trawers: odcinek poziomy obrócony o 90° — wzdłuż −x, przekrój w y i z (jak `truss_foot_parts` w cad-service).
      for (const side of [-1, 1]) {
        const cx = side * (h + F / 2);
        trussSegment(metal, pins, F, S, (x, along, y) => [cx - along, x, h + y]);
      }
      z = TRUSS_CORNER.box;
    } else if (base) {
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

// MARK: Narożniki kratownicy (u526)

/**
 * Narożniki Quadro 290 z magazynu (karty producentów):
 * - Corner Box — Stageworx ST34B-Box, sześcian 29 × 29 × 29 cm: 12 rur Ø50 na krawędziach, w każdej ścianie 4 gniazda złączy
 *   stożkowych ze sworzniami (łączy się z 6 stron) i jedna diagonala Ø20 od węzła do węzła;
 * - narożnik L — Alustage AL34C21 (QUAD 290 2-way 90°, 500 × 500 × 290 mm): dwa ramiona po 50 cm od zewnętrznego narożnika, rury
 *   zewnętrzne i wewnętrzne zbiegają się pod kątem prostym (w zgięciu spaw), w węźle słupki, poprzeczki i diagonala, przy końcach
 *   ramion poprzeczki i gniazda złączy ze sworzniami, na ścianach ramion diagonale.
 * Środek elementu — węzeł (przecięcie osi ramion, w połowie wysokości przekroju); ściany złączy: Corner Box — 14,5 cm od środka,
 * L — 35,5 cm (50 cm od zewnętrznej krawędzi).
 */
export const TRUSS_CORNER = { section: 0.29, box: 0.29, leg: 0.5 } as const;
export type TrussCornerKind = 'box' | 'l';
/** Ułożenie narożnika L: poziomo (rama) albo pionowo — ramię B w dół (na wieżę) lub w górę. */
export type TrussCornerPlane = 'flat' | 'down' | 'up';

/**
 * Punkt narożnika L w ułożeniu (obrót wokół osi x): ramię A wzdłuż x zostaje, ramię B (wzdłuż y) — w dół albo w górę; zgięcie
 * zewnętrzne pionowego L jest na górze (w dół) albo na dole (w górę).
 */
export const trussCornerPoint = (plane: TrussCornerPlane, x: number, y: number, z: number): V3 =>
  (plane === 'down' ? [x, z, -y] : plane === 'up' ? [x, -z, y] : [x, y, z]);

/** Przęsła diagonali na odcinku `span` między poprzeczkami (jak `trussBays`). */
function cornerBays(span: number, section: number): number {
  const spacing = Math.max(0.05, section - 2 * TRUSS.chord);
  return span > 0.05 ? Math.max(1, Math.round(span / spacing)) : 0;
}

/**
 * Corner Box: 12 rur na krawędziach z gniazdami złączy na obu końcach i jedna diagonala na każdej ścianie; środek w `o`, sworznie
 * w ścianach z maski `faces` (u528: podstawa wieży — na podłodze, `TOWER_BOX_PINS`).
 */
function trussBox(metal: Piece, pins: Piece, S: number, o: V3 = [0, 0, 0], faces = 0b111111) {
  const c = S / 2 - TRUSS.chord;
  const h = S / 2;
  const sl = Math.min(TRUSS.sleeveLength, S / 4);
  // Punkt: `a` wzdłuż osi `k`, `u` i `v` wzdłuż dwóch kolejnych osi.
  const at = (k: number, a: number, u: number, v: number): V3 => {
    const p: V3 = [0, 0, 0];
    p[k] = a;
    p[(k + 1) % 3] = u;
    p[(k + 2) % 3] = v;
    return [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
  };
  const corners: [number, number][] = [[-c, -c], [c, -c], [c, c], [-c, c]];
  for (let k = 0; k < 3; k++) {
    for (const [u, v] of corners) {
      metal.frustum(at(k, -h + sl, u, v), at(k, h - sl, u, v), TRUSS.chord, TRUSS.chord, 12, false);
      for (const end of [-1, 1]) {
        metal.frustum(at(k, end * h, u, v), at(k, end * (h - sl), u, v), TRUSS.sleeve, TRUSS.sleeve, 12, true);
        if (!(faces & (1 << (2 * k + (end > 0 ? 1 : 0))))) continue;
        const a = end * (h - Math.min(TRUSS.pinFrom, sl / 2));
        pins.frustum(at(k, a, u - TRUSS.sleeve - 0.012, v), at(k, a, u + TRUSS.sleeve + 0.012, v), TRUSS.pin, TRUSS.pin, 6, true);
      }
    }
    // Ściany prostopadłe do osi `k`: diagonala od węzła do węzła, na przeciwległych ścianach w drugą stronę.
    for (const side of [-1, 1]) {
      metal.frustum(at(k, side * c, -c, -side * c), at(k, side * c, c, side * c), TRUSS.brace, TRUSS.brace, 6, false);
    }
  }
}

/** Narożnik L (ułożenie `plane`): ramiona A (wzdłuż x) i B (wzdłuż y) od węzła do ścian złączy w odległości `leg − S/2`. */
function trussL(metal: Piece, pins: Piece, S: number, leg: number, plane: TrussCornerPlane) {
  const c = S / 2 - TRUSS.chord;
  const f = leg - S / 2;
  const sl = TRUSS.sleeveLength;
  const p = (x: number, y: number, z: number) => trussCornerPoint(plane, x, y, z);
  // Punkt ramienia `axis` (0 — A, 1 — B): `a` wzdłuż, `u` w poprzek (minus — strona zewnętrzna), `z` w pionie przekroju.
  const arm = (axis: number, a: number, u: number, z: number) => (axis === 0 ? p(a, u, z) : p(u, a, z));
  const corners: [number, number][] = [[-c, -c], [c, -c], [c, c], [-c, c]];
  const end = f - TRUSS.endBrace;
  const bays = cornerBays(end - c, S);
  for (let axis = 0; axis < 2; axis++) {
    for (const [u, z] of corners) {
      // Rura zewnętrzna od zgięcia zewnętrznego, wewnętrzna — od wewnętrznego.
      metal.frustum(arm(axis, u < 0 ? -c : c, u, z), arm(axis, f - sl, u, z), TRUSS.chord, TRUSS.chord, 12, false);
      metal.frustum(arm(axis, f, u, z), arm(axis, f - sl, u, z), TRUSS.sleeve, TRUSS.sleeve, 12, true);
      const a = f - Math.min(TRUSS.pinFrom, sl / 2);
      pins.frustum(arm(axis, a, u - TRUSS.sleeve - 0.012, z), arm(axis, a, u + TRUSS.sleeve + 0.012, z), TRUSS.pin, TRUSS.pin, 6, true);
    }
    // Poprzeczki przy końcu ramienia, diagonale na jego ścianach — od poprzeczek węzła (`a = c`) do poprzeczek końca, w zygzak.
    for (let k = 0; k < 4; k++) {
      const [u0, z0] = corners[k];
      const [u1, z1] = corners[(k + 1) % 4];
      metal.frustum(arm(axis, end, u0, z0), arm(axis, end, u1, z1), TRUSS.brace, TRUSS.brace, 6, false);
    }
    if (bays > 0) {
      const step = (end - c) / bays;
      for (let face = 0; face < 4; face++) {
        const a = face;
        const b = (face + 1) % 4;
        for (let k = 0; k < bays; k++) {
          const [pp, qq] = (k + face) % 2 === 0 ? [a, b] : [b, a];
          metal.frustum(arm(axis, c + k * step, corners[pp][0], corners[pp][1]), arm(axis, c + (k + 1) * step, corners[qq][0], corners[qq][1]),
            TRUSS.brace, TRUSS.brace, 6, false);
        }
      }
    }
  }
  // Węzeł: słupki w czterech narożnikach przekroju, poprzeczki początku obu ramion i diagonala od zgięcia zewnętrznego
  // do wewnętrznego (góra i dół).
  for (const [x, y] of corners) metal.frustum(p(x, y, -c), p(x, y, c), TRUSS.brace, TRUSS.brace, 6, false);
  for (const z of [-c, c]) {
    metal.frustum(p(c, -c, z), p(c, c, z), TRUSS.brace, TRUSS.brace, 6, false);
    metal.frustum(p(-c, c, z), p(c, c, z), TRUSS.brace, TRUSS.brace, 6, false);
    metal.frustum(p(-c, -c, z), p(c, c, z), TRUSS.brace, TRUSS.brace, 6, false);
  }
  // Zgięcia rur (zewnętrzne i wewnętrzne, góra i dół) — spaw jak kula średnicy rury.
  const up = p(0, 0, 1);
  for (const [x, y] of [[-c, -c], [c, c]]) {
    for (const z of [-c, c]) metal.sphere(p(x, y, z), up, TRUSS.chord, 6, 12);
  }
}

/** Narożnik kratownicy (u526) w układzie elementu: środek węzła w (0, 0, 0). */
export function trussCornerMeshes(kind: TrussCornerKind, plane: TrussCornerPlane, black = true): MeyerMesh[] {
  const laid = kind === 'l' ? plane : 'flat';
  const key = `${kind}:${laid}:${black ? 1 : 0}`;
  return cached(`corner:${key}`, () => {
    const parts = new Pieces(`prop:corner:${key}`);
    const metal = parts.of(black ? TRUSS.black : TRUSS.silver);
    const pins = parts.of(TRUSS.steel);
    if (kind === 'box') trussBox(metal, pins, TRUSS_CORNER.section);
    else trussL(metal, pins, TRUSS_CORNER.section, TRUSS_CORNER.leg, laid);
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
/**
 * Stanowisko DJ „na jednej nodze” (u450, karta CUSTOM ONE-LEG — „Stanowisko na jednej Nodze”): blat-skrzynia ze sklejki (warstwy
 * na krawędzi) z czarnym wierzchem, a w nim zawsze — zagłębione, wierzchem równo z blatem — 2 × Reloop RP-8000 MK2 (458 × 354 ×
 * 144,6 mm, talerz Ø 332 mm, ramię 230 mm; dane producenta) po bokach Pioneer DJM-900NXS (331 × 409 × 108 mm z karty magazynu)
 * i Pioneer DDJ-XP2 (333 × 235 × 42 mm z karty) na skośnej podstawce z plexi z tyłu blatu (od widowni). Jedna kolumna i płyta
 * podstawy, czarne. Wymiary blatu z karty: szerokość × głębokość, wysokość — do wierzchu blatu. Grubość blatu (11 cm), kolumna
 * (24,5% szerokości blatu × 60% tego w głąb) i podstawa (60% szerokości × 80% głębokości blatu) — z proporcji na zdjęciach karty;
 * podstawka XP2 — z zdjęć (przód 10 cm, tył 19 cm nad blatem, 22 cm w głąb). Układ elementu: x — do widowni (DJ stoi od −x),
 * y — w lewo, z — w górę; gramofony ustawione klasycznie (ramię z prawej z tyłu, pady wzdłuż lewego boku), jak na zdjęciach.
 */
export const DJ_BOOTH = {
  top: 0.11,
  edge: 0.012,
  frame: 0.035,
  gap: 0.008,
  lift: 0.003,
  column: 0.245,
  columnDepth: 0.6,
  base: { w: 0.6, d: 0.8, t: 0.025 },
  rp8000: { w: 0.458, d: 0.354, body: 0.11, platter: 0.332, platterH: 0.014, mat: 0.3, platterLeft: 0.186, pivot: [0.09, -0.195], armH: 0.035, rest: [0.04, -0.19] },
  djm900: { w: 0.331, d: 0.409, h: 0.108 },
  xp2: { w: 0.333, d: 0.235, h: 0.042 },
  stand: { depth: 0.22, front: 0.1, back: 0.19, t: 0.008 },
  colors: {
    ply: '#c9a77c', top: '#151515', column: '#121212', base: '#121212', deck: '#1c1d20', platter: '#b8bbc0', mat: '#2a2a2e',
    arm: '#9a9da2', mixer: '#232427', xp2: '#19191b', plexi: '#d6e6ee',
  },
  plexiOpacity: 0.35,
} as const;

/**
 * Stanowisko DJ z gotową bryłą (u450): „na jednej nodze” — marka, model albo nazwa karty („ONE-LEG”, „na jednej nodze”); stół
 * Gravity FDJT 01 (u560, `visualizationDjDesk.ts`) — „FDJT 01” / „GFDJT01”.
 */
export function djBoothLook(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): 'one-leg' | 'gravity' | null {
  if (!entry) return null;
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`;
  if (/ONE[\s-]*LEG|JEDNEJ\s+NODZE/i.test(text)) return 'one-leg';
  return /G?FDJT[\s-]*0?1/i.test(text) ? 'gravity' : null;
}

/** Płyta z wielokąta wypukłego w płaszczyźnie x–z, od y0 do y1 (bok podstawki z plexi). */
function slabY(piece: Piece, profile: [number, number][], y0: number, y1: number) {
  const n = profile.length;
  const cx = profile.reduce((t, p) => t + p[0], 0) / n;
  const cz = profile.reduce((t, p) => t + p[1], 0) / n;
  for (let i = 0; i < n; i++) {
    const [ax, az] = profile[i];
    const [bx, bz] = profile[(i + 1) % n];
    const mx = (ax + bx) / 2 - cx;
    const mz = (az + bz) / 2 - cz;
    // Normalna boku: prostopadła do krawędzi, na zewnątrz.
    let nx = bz - az;
    let nz = -(bx - ax);
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
    piece.flat([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], unit([nx, 0, nz]));
  }
  piece.flat(profile.map(([x, z]): V3 => [x, y0, z]), [0, -1, 0]);
  piece.flat(profile.map(([x, z]): V3 => [x, y1, z]), [0, 1, 0]);
}

/**
 * Gramofon Reloop RP-8000 MK2 (u450) przodem do DJ-a (−x): korpus od `xf` w głąb, środek szerokości `yc`, wierzch korpusu na `top`;
 * talerz po lewej (od DJ-a) stronie, ramię z prawej z tyłu (oś ramienia 215 mm od osi talerza), przeciwwaga za osią. Też na stole
 * Gravity FDJT 01 (u560).
 */
export function rp8000Parts(parts: Pieces, xf: number, yc: number, top: number) {
  const C = DJ_BOOTH.colors;
  const T = DJ_BOOTH.rp8000;
  parts.of(C.deck).box(xf, xf + T.d, yc - T.w / 2, yc + T.w / 2, top - T.body, top);
  const px = xf + T.d / 2;
  const py = yc + T.w / 2 - T.platterLeft;
  parts.of(C.platter).frustum([px, py, top], [px, py, top + T.platterH], T.platter / 2, T.platter / 2, 48);
  parts.of(C.mat).frustum([px, py, top + T.platterH], [px, py, top + T.platterH + 0.003], T.mat / 2, T.mat / 2, 48);
  const arm = parts.of(C.arm);
  const ax = px + T.pivot[0];
  const ay = py + T.pivot[1];
  arm.frustum([ax, ay, top], [ax, ay, top + T.armH], 0.028, 0.024, 24);
  arm.beam([ax, ay, top + T.armH], [xf + T.rest[0], yc + T.rest[1], top + T.armH], 0.004, 0.004, [0, 1, 0]);
  arm.frustum([ax + 0.02, ay, top + T.armH], [ax + 0.07, ay, top + T.armH], 0.017, 0.017, 20);
}

/** Siatki stanowiska „na jednej nodze” (u450): blat w × d, wierzch na wysokości h nad podłogą; środek podstawy w (0, 0, 0). */
export function djBoothMeshes(w: number, d: number, h: number): MeyerMesh[] {
  return cached(`dj-one-leg:${mm(w)}:${mm(d)}:${mm(h)}`, () => {
    const B = DJ_BOOTH;
    const C = B.colors;
    const parts = new Pieces(`prop:dj-one-leg:${mm(w)}:${mm(d)}:${mm(h)}`);
    // Blat: skrzynia ze sklejki, czarny wierzch z wąskim rantem sklejki.
    parts.of(C.ply).box(-d / 2, d / 2, -w / 2, w / 2, h - B.top, h - 0.004);
    parts.of(C.top).box(-d / 2 + B.edge, d / 2 - B.edge, -w / 2 + B.edge, w / 2 - B.edge, h - 0.004, h);
    // Kolumna i płyta podstawy.
    const cw = B.column * w;
    const cd = cw * B.columnDepth;
    parts.of(C.column).box(-cd / 2, cd / 2, -cw / 2, cw / 2, B.base.t, h - B.top);
    const bw = B.base.w * w;
    const bd = Math.max(cd + 0.1, B.base.d * d);
    parts.of(C.base).box(-bd / 2, bd / 2, -bw / 2, bw / 2, 0, B.base.t);
    // Urządzenia zagłębione w blacie, przodem do DJ-a (−x), od przedniej ramki blatu; wierzch 3 mm nad blatem.
    const top = h + B.lift;
    const xf = -d / 2 + B.frame;
    const M = B.djm900;
    const T = B.rp8000;
    parts.of(C.mixer).box(xf, xf + M.d, -M.w / 2, M.w / 2, top - M.h, top);
    for (const side of [1, -1]) rp8000Parts(parts, xf, side * (M.w / 2 + B.gap + T.w / 2), top);
    // Podstawka z plexi z tyłu blatu: dwa skośne boki i płyta, na niej DDJ-XP2 pochylony do DJ-a.
    const S = B.stand;
    const X = B.xp2;
    const x1 = d / 2 - B.frame;
    const x0 = x1 - S.depth;
    const hw = X.w / 2 + 0.012;
    const plexi = parts.of(C.plexi);
    for (const side of [1, -1]) {
      slabY(plexi, [[x0, h], [x1, h], [x1, h + S.back], [x0, h + S.front]], side * hw - S.t / 2, side * hw + S.t / 2);
    }
    const len = Math.hypot(x1 - x0, S.back - S.front);
    const ux = (x1 - x0) / len;
    const uz = (S.back - S.front) / len;
    plexi.beam([x0, 0, h + S.front + S.t / 2], [x1, 0, h + S.back + S.t / 2], hw + S.t / 2, S.t / 2, [0, 1, 0]);
    const off = S.t / 2 + X.h / 2;
    const cx = (x0 + x1) / 2 - uz * off;
    const cz = h + (S.front + S.back) / 2 + S.t / 2 + ux * off;
    parts.of(C.xp2).beam([cx - (ux * X.d) / 2, 0, cz - (uz * X.d) / 2], [cx + (ux * X.d) / 2, 0, cz + (uz * X.d) / 2], X.w / 2, X.h / 2, [0, 1, 0]);
    return parts.done();
  });
}

/**
 * Kula lustrzana (u452, karty „Kula disco 15 / 20 / 40 / 50 / 75 cm”, Showgear Mirror ball): kula z płaskich lusterek w pasach
 * równoleżnikowych (lusterka w czterech odcieniach srebra, między nimi ciemna fuga), nad nią pręt i silnik obrotowy z magazynu —
 * do kul mniejszych niż 40 cm Varytec Mirror Ball Motor 20 kg (19 × 19 × 13,3 cm z karty), od 40 cm Stairville MBM40D
 * (28,5 × 23,5 × 19 cm z karty, „do dużej kuli lustrzanej”); bez silnika — ucho do zawieszenia. Punkt zawieszenia (wierzch silnika)
 * na wysokości elementu, kula pod nim. Lusterek tyle, by bok miał ok. 1/30 średnicy (najmniej 1,2 cm), najwyżej 36 pasów.
 * Łańcuch (u555): kula niżej pod silnikiem (albo pod punktem zawieszenia bez silnika) o długość łańcucha, 0–5 m — ogniwa stalowe
 * 32 × 14 mm z drutu 4 mm na przemian obrócone o 90°, krótszy niż ogniwo — dłuższy pręt.
 */
export const MIRROR_BALL = {
  rod: 0.05,
  rodRadius: 0.005,
  eye: 0.04,
  maxBands: 36,
  minTile: 0.012,
  grout: 0.985,
  gap: 0.08,
  motors: {
    small: { label: 'Varytec Mirror Ball Motor 20 kg', w: 0.19, d: 0.19, h: 0.133 },
    large: { label: 'Stairville MBM40D', w: 0.285, d: 0.235, h: 0.19 },
  },
  largeFrom: 0.4,
  chain: { max: 5, link: 0.032, width: 0.014, wire: 0.004, pitch: 0.024 },
  colors: { tiles: ['#eef1f5', '#d3d8df', '#aab1bb', '#c2c8d0'], grout: '#3a3d42', rod: '#8a8f96', motor: '#1c1c1f', chain: '#9aa0a7' },
} as const;
export type MirrorBallMotor = keyof typeof MIRROR_BALL.motors;

/** Karta kuli lustrzanej z magazynu (nazwa, marka albo model). */
export const isMirrorBallCard = (entry: Pick<SceneCatalogEntry, 'name'> & Partial<Pick<SceneCatalogEntry, 'brand' | 'model'>>) =>
  /kula\s+(disco|lustrzan)|mirror\s*ball|disco\s*ball/i.test(`${entry.name} ${entry.brand ?? ''} ${entry.model ?? ''}`)
  && !/silnik|motor/i.test(entry.name);

/** Silnik kuli o średnicy `d` (`null` — bez silnika). */
export const mirrorBallMotor = (d: number, motor: boolean): MirrorBallMotor | null => (motor ? (d >= MIRROR_BALL.largeFrom ? 'large' : 'small') : null);

/** Kula lustrzana w scenie (u452): średnica z karty (największy wymiar), bez karty — z parametru `diameter` (domyślnie 50 cm). */
export const MIRROR_BALL_LIMITS = { min: 0.1, max: 1.5 } as const;
export function mirrorBallDiameter(item: Pick<SceneItem, 'params'>, entry: Pick<SceneCatalogEntry, 'size_m'> | null): number {
  const s = entry?.size_m;
  const raw = s ? Math.max(s.w, s.d, s.h) : typeof item.params.diameter === 'number' ? item.params.diameter : Number(item.params.diameter);
  const d = Number.isFinite(raw) ? raw : 0.5;
  return Math.min(MIRROR_BALL_LIMITS.max, Math.max(MIRROR_BALL_LIMITS.min, d));
}
/** Silnik kuli (u452): z parametru `motor` (domyślnie jest), rodzaj ze średnicy (`mirrorBallMotor`). */
export const mirrorBallMotorOf = (item: Pick<SceneItem, 'params'>, d: number): MirrorBallMotor | null => mirrorBallMotor(d, item.params.motor !== false);

/** Łańcuch kuli (u555): długość z parametru `chain` [m], 0–5 m (domyślnie 0 — kula tuż pod silnikiem). */
export function mirrorBallChainOf(item: Pick<SceneItem, 'params'>): number {
  const raw = typeof item.params.chain === 'number' ? item.params.chain : Number(item.params.chain);
  return Number.isFinite(raw) ? Math.min(MIRROR_BALL.chain.max, Math.max(0, raw)) : 0;
}

/** Wysokość od spodu kuli do punktu zawieszenia (z łańcuchem — u555). */
export const mirrorBallHeight = (d: number, motor: MirrorBallMotor | null, chain = 0) =>
  d + (motor ? MIRROR_BALL.rod + MIRROR_BALL.motors[motor].h : MIRROR_BALL.eye) + chain;

/**
 * Lusterka kuli (u452/u453): normalna każdego lusterka w układzie kuli (środek w 0), pasy równoleżnikowe od bieguna do bieguna;
 * `lat`, `lon` — środek lusterka, `dLat`, `dLon` — jego kąty, `band`, `k` — pas i numer w pasie.
 */
export function mirrorBallTiles(d: number): { n: V3; lat: number; lon: number; dLat: number; dLon: number; band: number; k: number }[] {
  const tile = Math.max(MIRROR_BALL.minTile, d / 30);
  const bands = Math.max(8, Math.min(MIRROR_BALL.maxBands, Math.round((Math.PI * d) / 2 / tile)));
  const out: { n: V3; lat: number; lon: number; dLat: number; dLon: number; band: number; k: number }[] = [];
  const dLat = Math.PI / bands;
  for (let j = 0; j < bands; j++) {
    const lat = -Math.PI / 2 + (j + 0.5) * dLat;
    const count = Math.max(4, Math.round(2 * bands * Math.cos(lat)));
    const dLon = (2 * Math.PI) / count;
    // Pasy przesunięte o pół lusterka co drugi (jak na prawdziwej kuli).
    const shift = j % 2 ? dLon / 2 : 0;
    for (let k = 0; k < count; k++) {
      const lon = shift + k * dLon;
      out.push({ n: [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], lat, lon, dLat, dLon, band: j, k });
    }
  }
  return out;
}

/** Odcień lusterka (0–3) z pasa i numeru — powtarzalny skrót liczb całkowitych (32 bity), bez wzoru w pasach. */
export function mirrorTileShade(band: number, k: number): number {
  let h = (Math.imul(band, 374761393) + Math.imul(k, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % 4;
}

/** Siatki kuli lustrzanej (u452): średnica `d`, silnik, łańcuch (u555); punkt zawieszenia w (0, 0, 0), kula pod nim. */
export function mirrorBallMeshes(d: number, motor: MirrorBallMotor | null, chain = 0): MeyerMesh[] {
  const id = `mirror-ball:${mm(d)}:${motor ?? 'none'}${chain > 0 ? `:${mm(chain)}` : ''}`;
  return cached(id, () => {
    const B = MIRROR_BALL;
    const parts = new Pieces(`prop:${id}`);
    const r = d / 2;
    // Spód silnika (bez silnika — punkt zawieszenia): stąd łańcuch w dół, pod nim pręt (ucho) i kula.
    const hang = motor ? B.motors[motor].h : 0;
    const top = (motor ? B.rod + B.motors[motor].h : B.eye) + chain;
    const cz = -top - r;
    const at = (lat: number, lon: number, radius: number): V3 => [
      radius * Math.cos(lat) * Math.cos(lon), radius * Math.cos(lat) * Math.sin(lon), cz + radius * Math.sin(lat),
    ];
    const tiles = mirrorBallTiles(d);
    // Fuga: kula pod lusterkami (pierwsza — główna część do zaznaczania).
    const grout = parts.of(B.colors.grout);
    for (const t of tiles) {
      const a = t.lat - t.dLat / 2;
      const b = t.lat + t.dLat / 2;
      const quad = [at(a, t.lon - t.dLon / 2, r * B.grout), at(a, t.lon + t.dLon / 2, r * B.grout), at(b, t.lon + t.dLon / 2, r * B.grout), at(b, t.lon - t.dLon / 2, r * B.grout)];
      grout.flat(quad, t.n);
    }
    // Lusterka: płaskie, odcień z położenia (powtarzalny), odstęp `gap` od sąsiadów.
    for (const t of tiles) {
      const shade = B.colors.tiles[mirrorTileShade(t.band, t.k)];
      const g = 1 - B.gap;
      const a = t.lat - (t.dLat / 2) * g;
      const b = t.lat + (t.dLat / 2) * g;
      const w = (t.dLon / 2) * g;
      parts.of(shade).flat([at(a, t.lon - w, r), at(a, t.lon + w, r), at(b, t.lon + w, r), at(b, t.lon - w, r)], t.n);
    }
    // Pręt (albo ucho) nad kulą, silnik i łańcuch między nimi (krótszy niż ogniwo — pręt do silnika).
    const C = B.chain;
    // Liczba ogniw: połówki w górę — ten sam wzór na Macu i w plikach wizualizatora.
    const links = chain >= C.link ? Math.max(1, Math.floor((chain - 2 * C.wire) / C.pitch + 0.5)) : 0;
    parts.of(B.colors.rod).frustum([0, 0, cz + r * B.grout], [0, 0, -hang - (links ? chain : 0)], B.rodRadius, B.rodRadius, 12);
    if (motor) {
      const m = B.motors[motor];
      parts.of(B.colors.motor).box(-m.d / 2, m.d / 2, -m.w / 2, m.w / 2, -m.h, 0);
    }
    if (links) {
      // Ogniwa zachodzą na siebie o grubość drutu z każdej strony; co drugie obrócone o 90° — łańcuch kończy się równo na pręcie.
      const steel = parts.of(B.colors.chain);
      const pitch = (chain - 2 * C.wire) / links;
      const a = C.width / 2;
      const t = C.wire / 2;
      for (let i = 0; i < links; i++) {
        const z1 = -hang - i * pitch;
        const z0 = z1 - pitch - 2 * C.wire;
        const bars: [number, number, number, number][] = [
          [-a, -a + C.wire, z0, z1], [a - C.wire, a, z0, z1], [-a + C.wire, a - C.wire, z1 - C.wire, z1], [-a + C.wire, a - C.wire, z0, z0 + C.wire],
        ];
        for (const [u0, u1, b0, b1] of bars) {
          if (i % 2) steel.box(-t, t, u0, u1, b0, b1);
          else steel.box(u0, u1, -t, t, b0, b1);
        }
      }
    }
    return parts.done();
  });
}

/**
 * Schody sceniczne (u458, Alustage SM-04 — zdjęcie karty i producenta): stopnie jako moduły z ramy stalowej (profil 30 × 30 mm,
 * czarny) — nogi w narożnikach na regulowanych stopkach, rama pod stopniem i rama dolna — ze sklejką 12 mm (czarna, antypoślizgowa
 * „hexa”) i listwą aluminiową na przedniej krawędzi stopnia. Wymiary z karty (szerokość × głębokość × wysokość), stopnie równe:
 * najniższy z przodu (+x), najwyższy przy scenie. Obicie (`StairsCover`) — jak scena, przy której stoją: boki i przody stopni
 * (wysłona w fałdach, koc albo HIPS), wierzch stopni (koc albo HIPS).
 */
export const STAIRS = {
  tube: 0.03,
  foot: 0.012,
  footR: 0.012,
  tread: 0.012,
  nosing: 0.05,
  nosingT: 0.002,
  rail: 0.03,
  colors: { frame: '#1b1c1f', tread: '#2a2b2e', nosing: '#c4c8cd', foot: '#8d939a' },
  cover: { t: 0.01, hips: 0.006, pleat: 0.12, pleatW: 0.05, pleatT: 0.016, top: [0.0025, 0.006] as const },
} as const;
/** Obicie schodów (u458) — jak scena, przy której stoją (`stairsCoverOf` w `visualizationScene.ts`). */
export interface StairsCover { cover: 'none' | 'skirt' | 'molton' | 'hips'; color: string; top: 'none' | 'molton' | 'hips'; topColor: string }

/** Siatki schodów (u458): środek w (0, 0), spód na z = 0; pierwsza część — rama (zaznaczanie). */
export function stairsMeshes(w: number, d: number, h: number, steps: number, cover: StairsCover | null = null): MeyerMesh[] {
  const n = Math.max(1, Math.round(steps));
  const look = cover ? `${cover.cover}:${cover.color}:${cover.top}:${cover.topColor}` : '-';
  const id = `stairs:${mm(w)}:${mm(d)}:${mm(h)}:${n}:${look}`;
  return cached(id, () => {
    const S = STAIRS;
    const t = S.tube;
    const hw = w / 2;
    const run = d / n;
    const parts = new Pieces(`prop:${id}`);
    const frame = parts.of(S.colors.frame);
    const tread = parts.of(S.colors.tread);
    const nosing = parts.of(S.colors.nosing);
    const feet = parts.of(S.colors.foot);
    for (let k = 0; k < n; k++) {
      const xf = d / 2 - k * run;
      const xb = xf - run;
      const top = (h * (k + 1)) / n;
      const under = top - S.tread;
      const rail = under - t;
      // Stopień: sklejka i listwa aluminiowa na przedniej krawędzi.
      tread.box(xb, xf, -hw, hw, under, top);
      nosing.box(xf - S.nosing, xf, -hw, hw, top, top + S.nosingT);
      // Rama pod stopniem (przód, tył, boki) i nogi w narożnikach na stopkach.
      frame.box(xf - t, xf, -hw, hw, rail, under);
      frame.box(xb, xb + t, -hw, hw, rail, under);
      frame.box(xb + t, xf - t, hw - t, hw, rail, under);
      frame.box(xb + t, xf - t, -hw, -hw + t, rail, under);
      for (const [x0, x1] of [[xf - t, xf], [xb, xb + t]]) {
        for (const [y0, y1] of [[hw - t, hw], [-hw, -hw + t]]) {
          frame.box(x0, x1, y0, y1, S.foot, rail);
          feet.frustum([(x0 + x1) / 2, (y0 + y1) / 2, 0], [(x0 + x1) / 2, (y0 + y1) / 2, S.foot], S.footR, S.footR, 12, true);
        }
      }
      // Rama dolna nad stopkami (gdy moduł dość wysoki).
      const z0 = S.foot + S.rail;
      if (rail - (z0 + t) > 0.03) {
        frame.box(xf - t, xf, -hw + t, hw - t, z0, z0 + t);
        frame.box(xb, xb + t, -hw + t, hw - t, z0, z0 + t);
        frame.box(xb + t, xf - t, hw - t, hw, z0, z0 + t);
        frame.box(xb + t, xf - t, -hw, -hw + t, z0, z0 + t);
      }
    }
    if (cover) stairsCover(parts, w, d, h, n, cover);
    return parts.done();
  });
}

/** Obicie schodów (u458) jak scena: przody i boki stopni (wysłona — panel i fałdy co 12 cm, koc i HIPS — gładki panel), wierzch. */
function stairsCover(parts: Pieces, w: number, d: number, h: number, n: number, cover: StairsCover) {
  const C = STAIRS.cover;
  const hw = w / 2;
  const run = d / n;
  const wrap = cover.cover === 'molton' || cover.cover === 'hips';
  const th = cover.cover === 'hips' ? C.hips : C.t;
  const topped = cover.top !== 'none';
  const lift = topped ? C.top[1] : 0;
  const o = 0.001;
  for (let k = 0; k < n; k++) {
    const xf = d / 2 - k * run;
    const xb = xf - run;
    const top = (h * (k + 1)) / n;
    if (cover.cover !== 'none') {
      const fab = parts.of(cover.color);
      const z1 = wrap ? top + (topped ? C.top[1] : 0.002) : Math.max(top - 0.002, 0.012);
      const z0 = k === 0 ? 0.005 : (h * k) / n + lift;
      const y = hw + o + th;
      // Przód stopnia i boki modułu (fałdy wysłony na zewnątrz).
      fab.box(xf + o, xf + o + th, -y, y, z0, z1);
      for (const side of [-1, 1]) {
        const [y0, y1] = side > 0 ? [hw + o, hw + o + th] : [-hw - o - th, -hw - o];
        fab.box(xb, xf, y0, y1, 0.005, z1);
      }
      if (cover.cover === 'skirt') {
        for (let c = -y + C.pleat / 2; c < y - 0.02; c += C.pleat) {
          fab.box(xf + o + th, xf + o + th + C.pleatT, c - C.pleatW / 2, c + C.pleatW / 2, z0, z1);
        }
        for (let c = xb + C.pleat / 2; c < xf - 0.02; c += C.pleat) {
          fab.box(c - C.pleatW / 2, c + C.pleatW / 2, hw + o + th, hw + o + th + C.pleatT, 0.005, z1);
          fab.box(c - C.pleatW / 2, c + C.pleatW / 2, -hw - o - th - C.pleatT, -hw - o - th, 0.005, z1);
        }
      }
    }
    if (topped) {
      const e = wrap ? o + th : 0;
      parts.of(cover.topColor).box(xb, xf + e, -hw - e, hw + e, top + C.top[0], top + C.top[1]);
    }
  }
}

/**
 * Słupki z kordonem (u454, karta „Kordon Słupek Hotelowy” — 12 szt., bez wymiarów i zdjęć na karcie): słupki w rzędzie wzdłuż osi Y
 * elementu, między sąsiednimi kordon zwisający po krzywej łańcuchowej (długość kordonu 150 cm — zwis z rozstawu). Wymiary typowe dla
 * słupków hotelowych — podstawa Ø 32 cm, słupek Ø 5 cm, wysokość 95 cm z kulą Ø 7 cm, haki na 88 cm, kordon Ø 3,5 cm — do
 * poprawienia, gdy karta dostanie wymiary. Słupki złote albo srebrne (chrom), kordon czerwony albo złoty.
 */
export const STANCHION = {
  height: 0.95,
  base: 0.32,
  baseH: 0.035,
  post: 0.05,
  finial: 0.07,
  hook: 0.88,
  rope: 0.035,
  ropeLength: 1.5,
  fitting: 0.05,
  segments: 16,
  count: { min: 2, max: 12, default: 4 },
  spacing: { min: 0.5, max: 1.45, default: 1.4 },
  posts: { gold: '#b8913a', chrome: '#c4c9cf' },
  ropes: { red: '#8e1b22', gold: '#c9a54a' },
} as const;
export type StanchionPost = keyof typeof STANCHION.posts;
export type StanchionRope = keyof typeof STANCHION.ropes;
export const STANCHION_POSTS: { value: StanchionPost; label: string }[] = [{ value: 'gold', label: 'Złote' }, { value: 'chrome', label: 'Srebrne (chrom)' }];
export const STANCHION_ROPES: { value: StanchionRope; label: string }[] = [{ value: 'red', label: 'Czerwony' }, { value: 'gold', label: 'Złoty' }];
export interface StanchionSpec { count: number; spacing: number; rope: StanchionRope; post: StanchionPost }

/** Karta słupków z kordonem z magazynu (nazwa albo model). */
export const isStanchionCard = (entry: Pick<SceneCatalogEntry, 'name'> & Partial<Pick<SceneCatalogEntry, 'model'>>) =>
  /\bkordon|słup(ek|ki)\s+hotelow|stanchion/i.test(`${entry.name} ${entry.model ?? ''}`);

/** Słupki z parametrów elementu: liczba (zaokrąglona, 2–12), rozstaw osi słupków [m], kordon i słupki; brak — domyślne. */
export function stanchionOf(item: Pick<SceneItem, 'params'>): StanchionSpec {
  const S = STANCHION;
  const p = item.params;
  const n = typeof p.count === 'number' ? p.count : Number(p.count);
  const s = typeof p.spacing === 'number' ? p.spacing : Number(p.spacing);
  return {
    count: Number.isFinite(n) ? Math.min(S.count.max, Math.max(S.count.min, Math.round(n))) : S.count.default,
    spacing: Number.isFinite(s) ? Math.min(S.spacing.max, Math.max(S.spacing.min, s)) : S.spacing.default,
    rope: p.rope === 'gold' ? 'gold' : 'red',
    post: p.post === 'chrome' ? 'chrome' : 'gold',
  };
}

/** Długość rzędu (od osi pierwszego do osi ostatniego słupka). */
export const stanchionLength = (spec: Pick<StanchionSpec, 'count' | 'spacing'>) => (spec.count - 1) * spec.spacing;

/**
 * Kordon między słupkami o rozstawie `spacing` (haki przy powierzchni słupków): krzywa łańcuchowa z = a (cosh(x / a) − 1) o długości
 * kordonu `ropeLength` nad rozpiętością hak–hak — parametr `a` (sinh(u) / u = L / rozpiętość, u = rozpiętość / 2a, połowienie
 * przedziału) i zwis; napięty (krótszy niż rozpiętość) — zwis 0.
 */
export function stanchionCatenary(spacing: number): { span: number; a: number; sag: number } {
  const span = Math.max(0.01, spacing - STANCHION.post);
  const q = STANCHION.ropeLength / span;
  if (q <= 1 + 1e-9) return { span, a: 0, sag: 0 };
  let lo = 1e-6;
  let hi = 30;
  for (let i = 0; i < 100; i++) {
    const u = (lo + hi) / 2;
    if (Math.sinh(u) / u < q) lo = u;
    else hi = u;
  }
  const a = span / 2 / ((lo + hi) / 2);
  return { span, a, sag: a * (Math.cosh(span / 2 / a) - 1) };
}

/** Siatki słupków z kordonem (u454): pierwsza część — słupki (zaznaczanie), potem kordony; rząd wzdłuż osi Y, środek w (0, 0, 0). */
export function stanchionMeshes(spec: StanchionSpec): MeyerMesh[] {
  const id = `stanchion:${spec.count}:${mm(spec.spacing)}:${spec.rope}:${spec.post}`;
  return cached(id, () => {
    const S = STANCHION;
    const parts = new Pieces(`prop:${id}`);
    const metal = parts.of(S.posts[spec.post]);
    const rope = parts.of(S.ropes[spec.rope]);
    const ys = Array.from({ length: spec.count }, (_, k) => (k - (spec.count - 1) / 2) * spec.spacing);
    const fr = S.finial / 2;
    const zc = S.height - fr;
    for (const y of ys) {
      // Podstawa (talerz ze ściętym brzegiem), słupek i kula na szczycie (cztery stożki ścięte).
      metal.frustum([0, y, 0], [0, y, S.baseH], S.base / 2, 0.8 * (S.base / 2), 32, true);
      metal.frustum([0, y, S.baseH], [0, y, zc - 0.7 * fr], S.post / 2, S.post / 2, 16, false);
      const lats = [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2];
      for (let i = 0; i + 1 < lats.length; i++) {
        metal.frustum([0, y, zc + fr * Math.sin(lats[i])], [0, y, zc + fr * Math.sin(lats[i + 1])], fr * Math.cos(lats[i]), fr * Math.cos(lats[i + 1]), 16, false);
      }
    }
    // Kordony: od haka do haka (przy powierzchni słupków), krzywa łańcuchowa — punkty co tyle samo długości kordonu; okucia na końcach.
    const { a, sag } = stanchionCatenary(spec.spacing);
    for (let k = 0; k + 1 < ys.length; k++) {
      const y0 = ys[k] + S.post / 2;
      const y1 = ys[k + 1] - S.post / 2;
      const yc = (y0 + y1) / 2;
      const at = (t: number): V3 => {
        if (!sag) return [0, y0 + (y1 - y0) * t, S.hook];
        const w = ((t - 0.5) * S.ropeLength) / a;
        return [0, yc + a * Math.asinh(w), S.hook - sag + a * (Math.sqrt(1 + w * w) - 1)];
      };
      for (let i = 0; i < S.segments; i++) rope.frustum(at(i / S.segments), at((i + 1) / S.segments), S.rope / 2, S.rope / 2, 12, false);
      for (const [end, next] of [[at(0), at(1 / S.segments)], [at(1), at(1 - 1 / S.segments)]] as const) {
        const d = [next[0] - end[0], next[1] - end[1], next[2] - end[2]];
        const l = Math.hypot(d[0], d[1], d[2]);
        const tip: V3 = [end[0] + (d[0] / l) * S.fitting, end[1] + (d[1] / l) * S.fitting, end[2] + (d[2] / l) * S.fitting];
        metal.frustum(end, tip, 0.6 * S.rope, 0.6 * S.rope, 12, true);
      }
    }
    return parts.done();
  });
}

// MARK: Telewizory (u460)

/**
 * Ustawienie telewizora: na stojaku na kółkach, na nóżkach (stół, scena, podest), na ścianie (uchwyt płaski) albo na kratownicy
 * (u578: uchwyt zamontowany na telewizorze, półzłącza na dolnej rurze).
 */
export type TvMount = 'stand' | 'feet' | 'wall' | 'truss';
/** Stojaki z magazynu: North Bayou AVA1500-60-1P (FIBER) i Neomounts PLASMA-M1950E. */
export type TvStandKey = 'ava1500' | 'm1950e';

/**
 * Stojak na kółkach pod telewizor (dwie kolumny, podstawa z czterema kółkami z hamulcem, półka, belka uchwytu z szynami VESA).
 * Z kart producentów: przekątne, wysokość środka uchwytu VESA nad podłogą, podstawa (szerokość × głębokość), VESA; reszta
 * (kolumny, półka, belka) — z rysunku i zdjęć producenta, w przybliżeniu.
 */
export interface TvStand {
  label: string;
  /** Przekątne ekranu z karty producenta ["]. */
  inches: [number, number];
  /** Wysokość środka uchwytu VESA nad podłogą [m] (regulacja z karty producenta; od u467 tylko opis — `tvStandRange`). */
  height: [number, number];
  /** Podstawa: szerokość (w poprzek), głębokość [m]. */
  base: { w: number; d: number };
  /** Nogi podstawy na końcach (wzdłuż głębokości, z kółkami pod końcami): szerokość, spód, wierzch [m]. */
  foot: { w: number; z0: number; z1: number };
  /** Belka / płyta między nogami (w środku głębokości): głębokość, spód, wierzch [m]. */
  deck: { d: number; z0: number; z1: number };
  /**
   * Kolumny: rozstaw osi, okrągłe (rura — średnica) albo prostokątne (w poprzek, w głąb); dolna część do `joint`, nad nią
   * wysuwana (węższa) do wierzchu belki uchwytu [m].
   */
  pole: { spacing: number; round: boolean; lower: [number, number]; upper: [number, number]; joint: number };
  /** Półka: szerokość, głębokość, wysokość wierzchu, grubość, tylna krawędź (od osi kolumn w przód) [m]. */
  shelf: { w: number; d: number; z: number; t: number; x0: number };
  /** Belka uchwytu na kolumnach: szerokość, wysokość, grubość [m]. */
  plate: { w: number; h: number; t: number };
  /** Szyny VESA (pionowe, do telewizora): długość, rozstaw osi, szerokość, grubość [m]. */
  rails: { h: number; spacing: number; w: number; t: number };
}

/**
 * Telewizor (u460): ekran 16:9 z przekątnej w calach — z karty (nazwa albo model, np. „Telewizor TV TOSHIBA 65"”) albo
 * z parametru (`params.diagonal` — telewizor spoza magazynu, dowolna przekątna). Obudowa z wymiarów karty, gdy to korpus
 * (głębokość do 15 cm — nie karton), albo z przekątnej: ramka 12 mm po bokach i u góry, 22 mm u dołu, głębokość 7 cm (jak
 * Toshiba 65": korpus 1462 × 843 × 74 mm, ekran 1439 × 809 mm); szyba 2 mm za czołem ramki, płyta panelu 3 cm, z tyłu obudowa
 * elektroniki. Sony FW-85BZ40L — gotowy model z pliku producenta (obudowa i szyba z modelu).
 */
export const TV = {
  inches: { min: 10, max: 120, default: 65 },
  bezel: 0.012,
  chin: 0.022,
  depth: 0.07,
  panel: 0.03,
  recess: 0.002,
  glass: 0.001,
  /** Wymiary karty to korpus telewizora, gdy głębokość od 1 do 15 cm, szerokość większa od wysokości. */
  cardDepth: 0.15,
  /** Obudowa elektroniki z tyłu: część szerokości obudowy, od–do wysokości obudowy (od spodu). */
  housing: { w: 0.72, z0: 0.1, z1: 0.72 },
  /** Wysokość środka ekranu nad podstawą elementu [m] (na stojaku — w zakresie stojaka; na ścianie). */
  height: { min: 0.3, max: 5, default: 1.5 },
  /** Uchwyt ścienny płaski: tył telewizora od ściany, największa płyta uchwytu [m]. */
  wall: 0.03,
  bracket: { w: 0.6, h: 0.4 },
  /** Nóżki: wysokość spodu telewizora, stopka (głębokość, szerokość, grubość), łącznik, odsunięcie od boku (część szerokości). */
  feet: { h: 0.07, d: 0.26, w: 0.07, plate: 0.012, neck: 0.03, inset: 0.18 },
  /** Kółko stojaka: promień, szerokość, widelec, odsunięcie od przodu / tyłu nogi [m]. */
  caster: { r: 0.0375, w: 0.024, fork: 0.04, inset: 0.045 },
  /** Pochył (u578): przód w dół +, w górę − [°] — na stojaku, ścianie i kratownicy (na nóżkach — bez pochyłu). */
  tilt: { min: -10, max: 20 },
  /** Zawias pochyłu (u578): klocek od płyty uchwytu do osi pochyłu — szerokość, wysokość [m]. */
  hinge: { w: 0.03, h: 0.04 },
  /**
   * Uchwyt na kratownicę (u578) — zamontowany na telewizorze, bez karty w magazynie (typowe wymiary): dwa półzłącza 48–51 mm na
   * rurze Ø50 (pierścień 6 mm grubości, szerokość 30 mm, korpus 30 mm w przód od osi rury, wysokość 35 mm), ramiona z płaskownika
   * 40 × 8 mm od półzłączy do zawiasu w środku ekranu, szyny VESA (rozstaw 400 mm: Toshiba 65UA2063DG — VESA 400 × 200, Sony
   * FW-85BZ40L — 400 × 400). Środek ekranu pod osią rury od 0 do 3 m, domyślnie wierzch telewizora 5 cm pod rurą (co 1 cm).
   */
  truss: {
    coupler: { ring: 0.006, w: 0.03, front: 0.03, h: 0.035 },
    arm: { w: 0.04, t: 0.008 },
    rails: { h: 0.5, spacing: 0.4, w: 0.03, t: 0.012 },
    drop: { min: 0, max: 3, gap: 0.05 },
  },
  colors: { frame: '#17181b', glass: '#0a0b0d', back: '#232428', stand: '#1d1e21', wheel: '#0f1012', foot: '#2b2c30', coupler: '#b9bcc2' },
} as const;

/**
 * Stojaki z magazynu (u460): North Bayou AVA1500-60-1P — 32–65", środek uchwytu 1120–1520 mm nad podłogą, podstawa
 * 848 × 577 mm, VESA do 600 × 400, kolumny z rur wysuwane, półka AV; Neomounts PLASMA-M1950E — 60–100", środek uchwytu (VESA)
 * 134–166 cm, podstawa 122 × 71 cm (karta magazynu), VESA do 1000 × 600, kolumny prostokątne, półka na 72,5 / 77,5 / 82,5 cm.
 */
export const TV_STANDS: Record<TvStandKey, TvStand> = {
  ava1500: {
    label: 'North Bayou AVA1500-60-1P', inches: [32, 65], height: [1.12, 1.52],
    base: { w: 0.848, d: 0.577 }, foot: { w: 0.07, z0: 0.1, z1: 0.17 }, deck: { d: 0.12, z0: 0.17, z1: 0.25 },
    pole: { spacing: 0.16, round: true, lower: [0.038, 0.038], upper: [0.03, 0.03], joint: 0.96 },
    shelf: { w: 0.5, d: 0.3, z: 0.74, t: 0.006, x0: -0.08 },
    plate: { w: 0.58, h: 0.17, t: 0.02 },
    rails: { h: 0.46, spacing: 0.4, w: 0.03, t: 0.012 },
  },
  m1950e: {
    label: 'Neomounts PLASMA-M1950E', inches: [60, 100], height: [1.34, 1.66],
    base: { w: 1.22, d: 0.71 }, foot: { w: 0.08, z0: 0.1, z1: 0.135 }, deck: { d: 0.42, z0: 0.11, z1: 0.125 },
    pole: { spacing: 0.5, round: false, lower: [0.08, 0.04], upper: [0.07, 0.035], joint: 1.1 },
    shelf: { w: 0.38, d: 0.26, z: 0.775, t: 0.005, x0: -0.03 },
    plate: { w: 1.04, h: 0.12, t: 0.025 },
    rails: { h: 0.62, spacing: 0.4, w: 0.035, t: 0.012 },
  },
};
export const TV_STAND_KEYS: TvStandKey[] = ['ava1500', 'm1950e'];
export const TV_MOUNTS: { value: TvMount; label: string }[] = [
  { value: 'stand', label: 'Na stojaku' }, { value: 'feet', label: 'Na nóżkach' }, { value: 'wall', label: 'Na ścianie' },
  { value: 'truss', label: 'Na kratownicy' },
];

/** Przekątna w nazwie albo modelu karty: „65"”, „85 cali”, „75''”, „55 in”. */
const TV_INCHES = /(?:^|[^\d.,])(\d{2,3}(?:[.,]\d)?)\s*(?:["”″]|''|cal[ie]?\b|in(?:ch)?\b)/i;
/** Ekran 16:9: metry na cal przekątnej / 16 (szerokość) albo / 9 (wysokość). */
const TV_UNIT = 0.0254 / Math.sqrt(337);

/** Szerokość i wysokość ekranu 16:9 o przekątnej `inches` [m]. */
export const tvScreenSize = (inches: number) => ({ w: inches * TV_UNIT * 16, h: inches * TV_UNIT * 9 });

type TvCard = Pick<SceneCatalogEntry, 'name' | 'model' | 'size_m'> & Partial<Pick<SceneCatalogEntry, 'brand'>>;
/** Gotowy model z szybą (Sony FW-85BZ40L): obudowa (w, d, h) i szyba w układzie obudowy (czoło szyby, od lewej widza, od dołu). */
export interface TvLibrary {
  size: { w: number; d: number; h: number };
  screen: { x: number; y0: number; y1: number; z0: number; z1: number };
}

/** Karta telewizora z magazynu (nie stojak, uchwyt, pilot ani kabel). */
export function isTvCard(entry: Pick<SceneCatalogEntry, 'name'> & Partial<Pick<SceneCatalogEntry, 'brand' | 'model'>>): boolean {
  const text = `${entry.name} ${entry.brand ?? ''} ${entry.model ?? ''}`;
  return /telewizor|\btv\b|bravia/i.test(text) && !/stojak|statyw|uchwyt|wózek|wozek|trolley|wieszak|pilot|kabel|przew[óo]d/i.test(text);
}

/** Karta stojaka pod telewizor (model albo „stojak / statyw … telewizor”). */
export function isTvStandCard(entry: Pick<SceneCatalogEntry, 'name'> & Partial<Pick<SceneCatalogEntry, 'brand' | 'model'>>): boolean {
  const text = `${entry.name} ${entry.brand ?? ''} ${entry.model ?? ''}`;
  return /AVA1500|M1950E/i.test(text) || (/stojak|statyw|wózek|wozek|trolley/i.test(text) && /telewizor|\btv\b/i.test(text));
}

/** Stojak z modelu karty; `null` — inny model (bryła jak wybrany stojak). */
export function tvStandModel(entry: Pick<SceneCatalogEntry, 'name'> & Partial<Pick<SceneCatalogEntry, 'model'>>): TvStandKey | null {
  const text = `${entry.name} ${entry.model ?? ''}`;
  return /M1950E/i.test(text) ? 'm1950e' : /AVA1500/i.test(text) ? 'ava1500' : null;
}

const tvCardBody = (size: SceneCatalogEntry['size_m']): size is { w: number; d: number; h: number } =>
  !!size && size.d >= 0.01 && size.d <= TV.cardDepth && size.w > size.h && size.h >= 0.1;

/** Przekątna z karty: nazwa albo model, szyba gotowego modelu, szerokość korpusu z karty; `null` — karta jej nie podaje. */
export function tvCardInches(entry: TvCard | null, library: TvLibrary | null): number | null {
  if (entry) {
    const m = TV_INCHES.exec(`${entry.name} ${entry.model ?? ''}`);
    const v = m ? Number(m[1].replace(',', '.')) : NaN;
    if (v >= TV.inches.min && v <= TV.inches.max) return v;
  }
  if (library) return (library.screen.y1 - library.screen.y0) / (16 * TV_UNIT);
  if (entry && tvCardBody(entry.size_m)) return (entry.size_m.w - 2 * TV.bezel) / (16 * TV_UNIT);
  return null;
}

/**
 * Obudowa i szyba: przekątna ["], obudowa (szerokość, wysokość, głębokość), szyba (szerokość, wysokość, środek względem środka
 * obudowy — w lewo `sy`, w górę `dz`), czoło szyby od środka obudowy w przód (`glassX`); `model` — gotowy model z pliku.
 */
export interface TvBody {
  inches: number;
  w: number; h: number; d: number;
  sw: number; sh: number; sy: number; dz: number; glassX: number;
  model: boolean;
}
/**
 * Telewizor w elemencie: ustawienie, stojak, środek obudowy nad podstawą (`center`) i w przód od punktu elementu (`x`) — przed
 * pochyleniem; pochył (u578, `tilt` [°], przód w dół +) obraca obudowę i szyny VESA wokół osi poprzecznej w (`px`, `pz`) — tył szyn
 * (bez szyn — tył telewizora) na wysokości środka. Na kratownicy (u578) punkt elementu to spód rury, `drop` — środek ekranu pod
 * osią rury (inne ustawienia — 0).
 */
export interface TvSpec extends TvBody {
  mount: TvMount; stand: TvStandKey; center: number; x: number;
  tilt: number; px: number; pz: number; drop: number;
}

const tvNumber = (value: unknown): number => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN);

export function tvBody(params: Record<string, unknown>, entry: TvCard | null, library: TvLibrary | null): TvBody {
  const own = tvCardInches(entry, library);
  const raw = tvNumber(params.diagonal);
  const inches = own ?? (Number.isFinite(raw) ? Math.min(TV.inches.max, Math.max(TV.inches.min, raw)) : TV.inches.default);
  if (library) {
    const g = library.screen;
    return {
      inches, w: library.size.w, h: library.size.h, d: library.size.d,
      sw: g.y1 - g.y0, sh: g.z1 - g.z0, sy: (g.y0 + g.y1) / 2, dz: (g.z0 + g.z1) / 2, glassX: g.x, model: true,
    };
  }
  const screen = tvScreenSize(inches);
  const size = entry?.size_m ?? null;
  if (tvCardBody(size)) {
    let sw = Math.min(screen.w, size.w - 0.004);
    let sh = (sw * 9) / 16;
    if (sh > size.h - 0.004) {
      sh = size.h - 0.004;
      sw = (sh * 16) / 9;
    }
    const side = (size.w - sw) / 2;
    const top = Math.min(side, (size.h - sh) / 2);
    const bottom = size.h - sh - top;
    return { inches, w: size.w, h: size.h, d: size.d, sw, sh, sy: 0, dz: (bottom - top) / 2, glassX: size.d / 2 - TV.recess, model: false };
  }
  return {
    inches, w: screen.w + 2 * TV.bezel, h: screen.h + TV.bezel + TV.chin, d: TV.depth,
    sw: screen.w, sh: screen.h, sy: 0, dz: (TV.chin - TV.bezel) / 2, glassX: TV.depth / 2 - TV.recess, model: false,
  };
}

export const tvMountOf = (params: Record<string, unknown>): TvMount =>
  (params.mount === 'feet' || params.mount === 'wall' || params.mount === 'truss' ? params.mount : 'stand');
/** Stojak z parametru; bez niego — z przekątnej (do 65" North Bayou, większe — Neomounts). */
export const tvStandOf = (params: Record<string, unknown>, inches: number): TvStandKey =>
  params.stand === 'ava1500' || params.stand === 'm1950e' ? params.stand : inches > TV_STANDS.ava1500.inches[1] ? 'm1950e' : 'ava1500';

/**
 * Wysokość środka ekranu na stojaku (u467): dowolna — od najniżej opuszczonej belki uchwytu (wysuwane kolumny całe w dolnych,
 * belka 2 cm nad złączem kolumn) do 5 m; zakres z karty producenta (`TvStand.height`) zostaje tylko jako opis stojaka.
 */
export const tvStandRange = (S: TvStand): [number, number] => [Math.round((S.pole.joint + S.plate.h / 2 + 0.02) * 1000) / 1000, TV.height.max];
/** Półka stojaka (regulowana): 5 cm pod spodem telewizora, nie wyżej niż na karcie; `null` — nie mieści się nad podstawą. */
export function tvStandShelf(S: TvStand, center: number, h: number): number | null {
  const top = Math.min(S.shelf.z, center - h / 2 - 0.05);
  return top - S.shelf.t >= S.deck.z1 + 0.1 ? top : null;
}

/** Pochył z parametru (u578): przód w dół +, w zakresie `TV.tilt`; na nóżkach — bez pochyłu. */
export function tvTiltOf(params: Record<string, unknown>, mount: TvMount): number {
  const raw = tvNumber(params.tilt);
  return mount === 'feet' || !Number.isFinite(raw) ? 0 : Math.min(TV.tilt.max, Math.max(TV.tilt.min, raw));
}

/** Domyślny środek ekranu pod osią rury kratownicy (u578): wierzch telewizora `TV.truss.drop.gap` pod rurą, co 1 cm. */
export const tvTrussDrop = (h: number) => Math.round((TRUSS.chord + h / 2 + TV.truss.drop.gap) * 100) / 100;

/**
 * Płaszczyzna uchwytu (u578) w układzie elementu: przód płyty stojaka, płyty ściennej albo ramion uchwytu na kratownicę — za nią
 * telewizor nie wchodzi, gdy jest pochylony; na nóżkach — tył telewizora.
 */
function tvFace(mount: TvMount, stand: TvStandKey): number {
  if (mount === 'stand') return TV_STANDS[stand].pole.upper[1] / 2 + TV_STANDS[stand].plate.t;
  if (mount === 'truss') return TRUSS.chord + TV.truss.coupler.front + TV.truss.arm.t;
  return TV.wall;
}

/** Szyny VESA na tyle telewizora (stojak, kratownica): pół długości, rozstaw od osi (`s`), szerokość, grubość; `null` — bez szyn. */
export function tvRails(spec: Pick<TvSpec, 'mount' | 'stand' | 'w' | 'h'>): { half: number; s: number; w: number; t: number } | null {
  const r = spec.mount === 'stand' ? TV_STANDS[spec.stand].rails : spec.mount === 'truss' ? TV.truss.rails : null;
  return r ? { half: Math.min(r.h, spec.h - 0.04) / 2, s: Math.min(r.spacing, spec.w - 0.1) / 2, w: r.w, t: r.t } : null;
}

/**
 * Odsunięcie osi pochyłu od płyty uchwytu (u578): zawias na klocku, tak by pochylony telewizor (obudowa `h`) i szyny (`rails` —
 * długość, `t` — grubość) nie weszły za płytę uchwytu.
 */
export function tvTiltShift(tilt: number, h: number, rails: number, t: number): number {
  if (!tilt) return 0;
  const a = (Math.abs(tilt) * Math.PI) / 180;
  return Math.max(0, (rails / 2) * Math.sin(a), (h / 2) * Math.sin(a) - t * Math.cos(a));
}

/**
 * Wysokość środka ekranu z parametru (na stojaku — od najniższej belki uchwytu do 5 m), bez parametru — 1,5 m; na kratownicy
 * (u578) — środek ekranu `drop` pod osią rury (bez parametru — `tvTrussDrop`). Pochył (u578) — oś za szynami na wysokości środka.
 */
export function tvSpec(params: Record<string, unknown>, entry: TvCard | null, library: TvLibrary | null): TvSpec {
  const body = tvBody(params, entry, library);
  const mount = tvMountOf(params);
  const stand = tvStandOf(params, body.inches);
  const raw = tvNumber(params.height);
  const want = Number.isFinite(raw) ? raw : TV.height.default;
  if (mount === 'feet') {
    const center = TV.feet.h + body.h / 2;
    return { ...body, mount, stand, center, x: 0, tilt: 0, px: -body.d / 2, pz: center, drop: 0 };
  }
  let center: number;
  let drop = 0;
  if (mount === 'stand') {
    const [low, high] = tvStandRange(TV_STANDS[stand]);
    center = Math.min(high, Math.max(low, want));
  } else if (mount === 'wall') {
    center = Math.max(body.h / 2, Math.min(TV.height.max, Math.max(TV.height.min, want)));
  } else {
    const given = tvNumber(params.drop);
    drop = Number.isFinite(given) ? Math.min(TV.truss.drop.max, Math.max(TV.truss.drop.min, given)) : tvTrussDrop(body.h);
    center = TRUSS.chord - drop;
  }
  const face = tvFace(mount, stand);
  const rails = tvRails({ mount, stand, w: body.w, h: body.h });
  const t = rails ? rails.t : 0;
  const tilt = tvTiltOf(params, mount);
  const shift = tvTiltShift(tilt, body.h, rails ? 2 * rails.half : 0, t);
  return { ...body, mount, stand, center, x: face + shift + t + body.d / 2, tilt, px: face + shift, pz: center, drop };
}

/** Punkt telewizora (x — w przód, z — w górę, układ elementu) po pochyleniu (u578): obrót wokół osi pochyłu (`px`, `pz`). */
export function tvTilted(spec: Pick<TvSpec, 'tilt' | 'px' | 'pz'>, x: number, z: number): [number, number] {
  if (!spec.tilt) return [x, z];
  const a = (spec.tilt * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = x - spec.px;
  const dz = z - spec.pz;
  return [spec.px + dx * c + dz * s, spec.pz - dx * s + dz * c];
}

/** Obudowa po pochyleniu (u578): zakres w przód (`x0`–`x1`) i w pionie (`z0`–`z1`) w układzie elementu. */
export function tvBodyExtent(spec: TvSpec): { x0: number; x1: number; z0: number; z1: number } {
  const out = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const x of [spec.x - spec.d / 2, spec.x + spec.d / 2]) {
    for (const z of [spec.center - spec.h / 2, spec.center + spec.h / 2]) {
      const [tx, tz] = tvTilted(spec, x, z);
      out.x0 = Math.min(out.x0, tx);
      out.x1 = Math.max(out.x1, tx);
      out.z0 = Math.min(out.z0, tz);
      out.z1 = Math.max(out.z1, tz);
    }
  }
  return out;
}

/** Szyba w układzie elementu (przed pochyleniem — `tvTilted`): czoło (w przód), od lewej do prawej widza (`y0` < `y1`), spód i wierzch nad podstawą elementu. */
export const tvScreenRect = (spec: TvSpec) => ({
  x: spec.x + spec.glassX, y0: spec.sy - spec.sw / 2, y1: spec.sy + spec.sw / 2,
  z0: spec.center + spec.dz - spec.sh / 2, z1: spec.center + spec.dz + spec.sh / 2,
});

/**
 * Obrys na rzucie w układzie elementu (x — w przód, y — w lewo): telewizor (pochylony — u578) z podstawą stojaka, nóżkami,
 * uchwytem ściennym albo półzłączami na rurze kratownicy.
 */
export function tvFootprint(spec: TvSpec): { x0: number; x1: number; y0: number; y1: number } {
  const hw = spec.w / 2;
  if (spec.mount === 'feet') {
    const half = Math.max(TV.feet.d, spec.d) / 2;
    return { x0: -half, x1: half, y0: -hw, y1: hw };
  }
  const body = tvBodyExtent(spec);
  if (spec.mount === 'stand') {
    const S = TV_STANDS[spec.stand];
    const half = Math.max(hw, S.base.w / 2);
    return { x0: Math.min(-S.base.d / 2, body.x0), x1: Math.max(S.base.d / 2, body.x1), y0: -half, y1: half };
  }
  if (spec.mount === 'truss') {
    const C = TV.truss.coupler;
    const half = Math.max(hw, (tvRails(spec)?.s ?? 0) + C.w / 2);
    return { x0: -(TRUSS.chord + C.ring), x1: body.x1, y0: -half, y1: half };
  }
  return { x0: 0, x1: body.x1, y0: -hw, y1: hw };
}

/** Wierzch telewizora (pochylonego — u578), kolumn stojaka albo półzłączy na rurze kratownicy nad podstawą elementu [m]. */
export function tvTop(spec: TvSpec): number {
  const body = tvBodyExtent(spec).z1;
  if (spec.mount === 'stand') return Math.max(body, spec.center + TV_STANDS[spec.stand].plate.h / 2);
  if (spec.mount === 'truss') return Math.max(body, 2 * TRUSS.chord + TV.truss.coupler.ring);
  return Math.max(body, 0);
}

/**
 * Siatki telewizora (u460) w układzie elementu (podstawa na z = 0): obudowa z ramką, szyba i obudowa elektroniki (bez gotowego
 * modelu — ten dokłada edytor i wizualizator w środku obudowy `x`, `center`, pochylony o `tilt` wokół osi pochyłu), stojak (nogi
 * z kółkami, belka, kolumny, półka, belka uchwytu, szyny VESA), nóżki, uchwyt ścienny albo uchwyt na kratownicę (u578: półzłącza
 * na rurze, ramiona, szyny VESA). Pochył (u578): obudowa i szyny obrócone wokół osi pochyłu, zawias na klocku od płyty uchwytu.
 * Pierwsza część — ramka (bez modelu) albo uchwyt.
 */
export function tvMeshes(spec: TvSpec): MeyerMesh[] {
  const k = (v: number) => Math.round(v * 1e6);
  const id = `tv:${spec.model ? 1 : 0}:${k(spec.w)}:${k(spec.h)}:${k(spec.d)}:${k(spec.sw)}:${k(spec.sh)}:${k(spec.sy)}:${k(spec.dz)}`
    + `:${spec.mount}:${spec.mount === 'stand' ? spec.stand : ''}:${k(spec.center)}:${k(spec.x)}:${k(spec.tilt)}:${k(spec.px)}`;
  return cached(id, () => {
    const T = TV;
    const parts = new Pieces(`prop:${id}`);
    const X = spec.x;
    const Z = spec.center;
    // Kolejność części jak dotąd (obudowa, potem uchwyt); najpierw to, co się nie pochyla (stojak, płyty, ramiona, zawiasy), potem
    // obudowa i szyny VESA — obrócone razem wokół osi pochyłu.
    const frame = spec.model ? null : parts.of(T.colors.frame);
    const glass = spec.model ? null : parts.of(T.colors.glass);
    const back = spec.model ? null : parts.of(T.colors.back);
    const metal = parts.of(T.colors.stand, 'mount');
    const rails = tvRails(spec);
    // Zawias pochyłu: klocki od płyty uchwytu do osi pochyłu (w osi szyn; uchwyt ścienny — przy brzegach płyty).
    const hinge = (face: number, s: number) => {
      if (spec.px - face < 1e-6) return;
      for (const sy of [-1, 1]) metal.box(face, spec.px, sy * s - T.hinge.w / 2, sy * s + T.hinge.w / 2, Z - T.hinge.h / 2, Z + T.hinge.h / 2);
    };
    if (spec.mount === 'stand') {
      const S = TV_STANDS[spec.stand];
      const C = T.caster;
      const wheel = parts.of(T.colors.wheel, 'mount');
      const yc = S.base.w / 2 - S.foot.w / 2;
      const xc = S.base.d / 2 - C.inset;
      for (const sy of [-1, 1]) {
        // Noga podstawy, pod jej końcami kółka (koło i widelec).
        metal.box(-S.base.d / 2, S.base.d / 2, sy * yc - S.foot.w / 2, sy * yc + S.foot.w / 2, S.foot.z0, S.foot.z1);
        for (const sx of [-1, 1]) {
          wheel.frustum([sx * xc, sy * yc - C.w / 2, C.r], [sx * xc, sy * yc + C.w / 2, C.r], C.r, C.r, 16, true);
          metal.box(sx * xc - C.fork / 2, sx * xc + C.fork / 2, sy * yc - C.w / 2 - 0.004, sy * yc + C.w / 2 + 0.004, C.r, S.foot.z0);
        }
      }
      metal.box(-S.deck.d / 2, S.deck.d / 2, -yc, yc, S.deck.z0, S.deck.z1);
      // Kolumny: dolna część do złącza, wyżej wysuwana — do wierzchu belki uchwytu.
      const top = Z + S.plate.h / 2;
      const tube = (size: [number, number], y: number, z0: number, z1: number) => {
        if (S.pole.round) metal.frustum([0, y, z0], [0, y, z1], size[0] / 2, size[0] / 2, 16, true);
        else metal.box(-size[1] / 2, size[1] / 2, y - size[0] / 2, y + size[0] / 2, z0, z1);
      };
      for (const sy of [-1, 1]) {
        tube(S.pole.lower, (sy * S.pole.spacing) / 2, S.deck.z1, S.pole.joint);
        tube(S.pole.upper, (sy * S.pole.spacing) / 2, S.pole.joint, top);
      }
      // Półka pod telewizorem (u467: przy nisko opuszczonym telewizorze niżej, bez miejsca — bez półki).
      const shelf = tvStandShelf(S, Z, spec.h);
      if (shelf !== null) metal.box(S.shelf.x0, S.shelf.x0 + S.shelf.d, -S.shelf.w / 2, S.shelf.w / 2, shelf - S.shelf.t, shelf);
      // Belka uchwytu na kolumnach (szyny VESA do telewizora — z obudową, nie dłuższe niż telewizor).
      const xp = S.pole.upper[1] / 2;
      metal.box(xp, xp + S.plate.t, -S.plate.w / 2, S.plate.w / 2, Z - S.plate.h / 2, Z + S.plate.h / 2);
      if (rails) hinge(xp + S.plate.t, rails.s);
    } else if (spec.mount === 'feet') {
      // Dwie nóżki: stopka na podłożu i łącznik do spodu telewizora.
      const F = T.feet;
      const foot = parts.of(T.colors.foot, 'mount');
      const yf = spec.w * (0.5 - F.inset);
      for (const sy of [-1, 1]) {
        foot.box(X - F.d / 2, X + F.d / 2, sy * yf - F.w / 2, sy * yf + F.w / 2, 0, F.plate);
        foot.box(X - F.neck / 2, X + F.neck / 2, sy * yf - F.neck / 2, sy * yf + F.neck / 2, F.plate, F.h + 0.02);
      }
    } else if (spec.mount === 'truss' && rails) {
      // Uchwyt na kratownicę (u578): półzłącza na rurze (oś rury w x = 0, z = promień rury nad punktem elementu — spodem rury),
      // korpus półzłącza w przód, ramiona z płaskownika od półzłączy do zawiasu na wysokości środka ekranu.
      const U = T.truss;
      const C = U.coupler;
      const R = TRUSS.chord;
      const clamp = parts.of(T.colors.coupler, 'mount');
      const xa = R + C.front;
      for (const sy of [-1, 1]) {
        const y = sy * rails.s;
        clamp.frustum([0, y - C.w / 2, R], [0, y + C.w / 2, R], R + C.ring, R + C.ring, 16, true);
        clamp.box(R, xa, y - C.w / 2, y + C.w / 2, R - C.h / 2, R + C.h / 2);
        metal.box(xa, xa + U.arm.t, y - U.arm.w / 2, y + U.arm.w / 2, Math.min(Z - T.hinge.h / 2, R - C.h / 2), Math.max(Z + T.hinge.h / 2, R + C.h / 2));
      }
      hinge(xa + U.arm.t, rails.s);
    } else {
      // Uchwyt ścienny płaski: płyta od ściany do tyłu telewizora.
      const bw = Math.min(T.bracket.w, 0.5 * spec.w) / 2;
      const bh = Math.min(T.bracket.h, 0.5 * spec.h) / 2;
      metal.box(0, T.wall, -bw, bw, Z - bh, Z + bh);
      hinge(T.wall, bw - T.hinge.w / 2);
    }
    const mark = parts.mark();
    if (frame && glass && back) {
      const hw = spec.w / 2;
      const xf = X + spec.d / 2;
      const tp = Math.min(spec.d, T.panel);
      const xg = xf - T.recess;
      const xb = xg - T.glass;
      const zb = Z - spec.h / 2;
      const zt = Z + spec.h / 2;
      const ys0 = spec.sy - spec.sw / 2;
      const ys1 = spec.sy + spec.sw / 2;
      const zs0 = Z + spec.dz - spec.sh / 2;
      const zs1 = Z + spec.dz + spec.sh / 2;
      // Płyta panelu za szybą, ramka wokół szyby (od szyby do czoła), szyba 2 mm za czołem ramki.
      frame.box(xf - tp, xb, -hw, hw, zb, zt);
      frame.box(xb, xf, -hw, hw, zs1, zt);
      frame.box(xb, xf, -hw, hw, zb, zs0);
      frame.box(xb, xf, -hw, ys0, zs0, zs1);
      frame.box(xb, xf, ys1, hw, zs0, zs1);
      glass.box(xb, xg, ys0, ys1, zs0, zs1);
      // Obudowa elektroniki z tyłu (dolne dwie trzecie, środek szerokości).
      if (spec.d - tp > 0.002) {
        const bw = (T.housing.w * spec.w) / 2;
        back.box(X - spec.d / 2, xf - tp, -bw, bw, zb + T.housing.z0 * spec.h, zb + T.housing.z1 * spec.h);
      }
    }
    // Szyny VESA na tyle telewizora (nie dłuższe niż telewizor), od osi pochyłu.
    if (rails) {
      for (const sy of [-1, 1]) {
        metal.box(spec.px, spec.px + rails.t, sy * rails.s - rails.w / 2, sy * rails.s + rails.w / 2, Z - rails.half, Z + rails.half);
      }
    }
    parts.rotateSince(mark, [spec.px, 0, spec.pz], [0, 1, 0], (spec.tilt * Math.PI) / 180);
    return parts.done();
  });
}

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

/**
 * Sztyce statywu na płycie WB 431 B do wyboru (u529) [m nad gniazdem M20]: Gravity TLS P 431 i SP 2332 B (karty Adam Hall) oraz
 * Athletic SAT-3 z magazynu (karta: gwint M20, rura 35 mm, płynna regulacja 760–1160 mm, zacisk śrubą). Rura dolna SAT-3 38 mm —
 * jak w SP 2332 B (karta podaje tylko rurę 35 mm).
 */
export const STAND_POLES = {
  sat3: { label: 'Athletic SAT-3', lowerR: 0.019, upperR: 0.0175, min: 0.76, max: 1.16, reserve: 0.06 },
  sp: { label: 'Gravity SP 2332 B', ...GRAVITY.sp },
  tls: { label: 'Gravity TLS P 431', ...GRAVITY.tls },
} as const;
export type StandPole = keyof typeof STAND_POLES;
export const STAND_POLE_KINDS: StandPole[] = ['sat3', 'sp', 'tls'];
/** Gniazda płyty WB 431 B poza środkiem (u529): numer gniazda w `GRAVITY.sockets` i opis — drugie urządzenie na tej samej płycie. */
export const STAND_SOCKETS = [
  { value: 1, label: '21 cm za środkiem płyty' },
  { value: 2, label: '21 cm za środkiem i 20 cm w prawo' },
] as const;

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
 * i `structures.py` (`stand_mesh`). Od u529 sztyca do wyboru (`pole`, `null` — dobór Gravity po wysokości) i statyw bez płyty
 * (`withPlate = false` — drugie urządzenie na płycie innego: sama sztyca od gniazda).
 */
export function standMeshes(top: number, pole: StandPole | null = null, withPlate = true): MeyerMesh[] {
  const T = standTop(top);
  const key = pole === null && withPlate ? mm(T) : `${mm(T)}:${pole ?? 'auto'}:${withPlate ? 1 : 0}`;
  return cached(`stand:${key}`, () => {
    const g = GRAVITY;
    const parts = new Pieces(`prop:stand:${key}`);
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
    if (!withPlate) {
      gravityPoleParts(black, chrome, tube, z1, T, pole ?? gravityPole(T));
      return parts.done();
    }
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
    gravityPoleParts(black, chrome, tube, z1, T, pole ?? gravityPole(T));
    return parts.done();
  });
}

/**
 * Sztyca od gniazda M20 (`z1`) do wierzchu (`T`) — w statywie (u416) i w gnieździe subwoofera (u438): TLS P 431 z tuleją
 * stabilizującą albo SP 2332 B / Athletic SAT-3 (u529) z nakrętką M20, rura dolna, rura wysuwana 35 mm z zaślepką, zacisk
 * z pokrętłem (TLS — dźwignia LockPin, SP — zawleczka, SAT-3 — sama śruba).
 */
function gravityPoleParts(black: Piece, chrome: Piece, tube: Piece, z1: number, T: number, kind: StandPole) {
  const tls = kind === 'tls';
  const pole = STAND_POLES[kind];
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
  else if (kind === 'sp') chrome.frustum([0, -collarR - 0.02, lowerTop - 0.1], [0, collarR + 0.02, lowerTop - 0.1], 0.003, 0.003, 8, true);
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
 * `mount`: 'hanging', 'standing' albo 'stand' (na statywie — jak stojące; u439: Portman P2 stojąca stoi na podstawie
 * z przedłużką, na statywie — bez nich), 'upright' — belka LED stojąca pionowo (u533, `fixtureMount`; na statywie też pionowo). Portman
 * P1 / P2 EVO (u439) — z rysunków producenta, nie z wymiarów karty.
 */
export function fixtureMeshes(
  type: string, look: FixtureLook, mount: string, w: number, d: number, h: number, aim?: FixtureAim, spec?: FixtureSpec,
): MeyerMesh[] {
  const W = Math.max(0.05, w);
  const D = Math.max(0.05, d);
  const Hh = Math.max(0.05, h);
  const kind = fixtureKind(type);
  const portman = kind === 'retro' ? spec?.portman ?? null : null;
  if (portman) return portmanMeshes(portman, mount, aim);
  if (kind === 'retro' && spec?.matrix) return matrixMeshes(mount, aim);
  if (kind === 'moving_head' && spec?.beeEye) return beeEyeMeshes(mount, aim);
  if (kind === 'moving_head' && spec?.bsw) return bswMeshes(mount, aim);
  if (kind === 'moving_head' && spec?.head) return headModelMeshes(spec.head, mount, aim);
  if (kind === 'gobo' && spec?.revue) return revueMeshes(mount, aim);
  const style = kind === 'moving_head' ? look : 'cells';
  const hanging = mount === 'hanging';
  const a = clampAim(kind, aim ?? defaultAim(kind));
  // Głowa ruchoma wash (u455): liczba diod z nazwy karty („19x15” — 19 diod).
  const cells = kind === 'moving_head' ? headLeds(style, spec) : spec?.cells ?? null;
  const layout = kind === 'retro' ? spec?.layout ?? null : null;
  // Belka LED pionowo (u533): stojąca na końcu albo na statywie Gravity (górnym wspornikiem przy sztycy za belką).
  const upright = kind === 'bar' ? barUprightOf(mount) : null;
  const id = `fx:${kind}:${style}:${hanging ? 'h' : 's'}:${mm(W)}:${mm(D)}:${mm(Hh)}:${Math.round(a.tilt * 10)}:${Math.round(a.pan * 10)}:${cells ?? ''}:${layout ?? ''}`
    + (upright ? `:u${upright}` : '');
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (kind === 'par') parMesh(parts, W, D, Hh, a, cells);
    else if (kind === 'retro') retroMesh(parts, W, D, Hh, a, { cells, layout });
    else if (kind === 'bar') barMesh(parts, W, D, Hh, a, cells, upright);
    else if (kind === 'gobo') projectorMesh(parts, W, D, Hh, a);
    else movingHeadMesh(parts, style, W, D, Hh, a, cells);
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

/**
 * Soczewki głowicy (środki i promień) w układzie głowicy przed obrotem jarzma; `leds` (u455) — diody wash w plastrze (19 — środek
 * i dwa pierścienie), inaczej siedem soczewek.
 */
function headCells(look: FixtureLook, rim: V3, a: V3, rh: number, leds: number | null = null): { centers: V3[]; radius: number } {
  const u: V3 = [0, 1, 0];
  const v = cross(a, u);
  if (look !== 'cells') return { centers: [rim], radius: 0.72 * rh };
  if (leds) {
    const pts = hexPoints(leds);
    const reach = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
    const pitch = (0.9 * rh) / (reach + 0.41);
    return { centers: pts.map(([x, y]) => add(rim, add(scale(u, x * pitch), scale(v, y * pitch)))), radius: 0.41 * pitch };
  }
  const cells: [number, number][] = [[0, 0]];
  for (let i = 0; i < 6; i++) cells.push([Math.cos((i * Math.PI) / 3) * 0.58 * rh, Math.sin((i * Math.PI) / 3) * 0.58 * rh]);
  return { centers: cells.map(([cu, cv]) => add(rim, add(scale(u, cu), scale(v, cv)))), radius: 0.24 * rh };
}

function movingHeadMesh(parts: Pieces, look: FixtureLook, w: number, d: number, h: number, aim: FixtureAim, leds: number | null = null) {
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
  const { centers, radius } = headCells(look, rim, a, rh, leds);
  const cap = look === 'cells' ? (leds ? 0.92 * radius : 0.22 * rh) : 0.68 * rh;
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

/**
 * Belka LED: nóżki (podniesienie), diody wzdłuż szerokości, oś pochylenia na środku korpusu (u414). Od u469 każda dioda pod okrągłą
 * soczewką (jak w SHEHDS 18 × 18 W i innych belkach z diodami 6in1): promień 40% odstępu diod, najwyżej 35% głębokości korpusu,
 * w czarnym kołnierzu (`collar` — promień soczewki × 1,18), soczewka 3 mm nad kołnierzem.
 */
const BAR_LIFT = 0.03;
export const BAR_LENS = { pitch: 0.4, depth: 0.35, collar: 1.18, rise: 0.003, sides: 20 } as const;
function barFrame(w: number, d: number, h: number, cells: number | null) {
  const n = Math.min(64, Math.max(1, cells ?? Math.max(1, Math.round(w / 0.12))));
  const inner = Math.max(0.02, w - 0.04);
  const pitch = inner / n;
  const top = BAR_LIFT + h;
  return {
    n, pitch, top, lens: Math.min(BAR_LENS.pitch * pitch, BAR_LENS.depth * d),
    centers: Array.from({ length: n }, (_, i) => -inner / 2 + (i + 0.5) * pitch),
    pivot: [0, 0, BAR_LIFT + h / 2] as V3,
    segments: Math.min(4, Math.max(1, Math.round(w / 0.35))),
  };
}

/** Pokrętło blokady na końcu belki: od końca korpusu do końca pokrętła [m]. */
const BAR_KNOB = 0.022;

/**
 * Belka LED pionowo (u533): `floor` — stojąca na końcu (dolne pokrętło na podłodze), `stand` — na statywie Gravity: górny wspornik
 * w uchwycie na sztycy (oś sztycy `gap` za wspornikami, uchwyt `clamp` wysokości), wierzch belki i sztycy na wysokości elementu;
 * `null` — leżąca albo wisząca.
 */
export type BarUpright = 'floor' | 'stand' | null;
export const BAR_UPRIGHT = { gap: 0.03, clamp: 0.03 } as const;
export const barUprightOf = (mount: string): BarUpright => (mount === 'upright' ? 'floor' : mount === 'stand' ? 'stand' : null);
/** Wysokość belki pionowej — od pokrętła do pokrętła [m]. */
export const barUprightHeight = (w: number) => Math.max(0.05, w) + 2 * BAR_KNOB;
/** Oś sztycy statywu za belką pionową (u533) w układzie elementu: x od środka korpusu [m]. */
export const barStandOffset = (h: number) => -(BAR_LIFT + Math.max(0.05, h) / 2) - BAR_UPRIGHT.gap;
/** Obrys belki pionowej w rzucie (u533): od tyłu wsporników do soczewek (x), stopka wspornika (y) [m]. */
export function barUprightBounds(d: number, h: number): { x0: number; x1: number; y0: number; y1: number } {
  const D = Math.max(0.05, d);
  const H = Math.max(0.05, h);
  const half = Math.max(0.05, D / 2 + 0.02);
  return { x0: -(BAR_LIFT + H / 2), x1: H / 2 + 2 * BAR_LENS.rise, y0: -half, y1: half };
}

/**
 * Belka LED: korpus (prostopadłościan z karty, na nóżkach 3 cm), na wierzchu okrągłe soczewki diod w kołnierzach (u469), na końcach
 * wsporniki z oparciem na podłodze i pokrętłem na osi; pochylenie `tilt` — wierzch w przód (+x), wokół osi przez środek korpusu
 * (jak PAR na pałąku). Pionowo (u533, `upright`): ta sama belka obrócona — oś belki w pionie, soczewki w przód; z leżącej z (od
 * podłogi) → x (od środka korpusu), x → y, y → z; pochylenie obraca belkę wokół jej osi (dodatnie — soczewki w lewo); na statywie
 * uchwyt górnego wspornika na sztycy za belką.
 */
function barMesh(parts: Pieces, w: number, d: number, h: number, aim: FixtureAim, cells: number | null, upright: BarUpright = null) {
  const body = parts.of(FIXTURE.body);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.cells);
  const steel = parts.of(FIXTURE.steel);
  const f = barFrame(w, d, h, cells);
  const zp = f.pivot[2];
  const lift = (upright === 'stand' ? -1 : 1) * (w / 2 + BAR_KNOB);
  const at = (p: V3): V3 => (upright ? [p[2] - zp, p[0], p[1] + lift] : p);
  const box = (piece: Piece, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    if (upright) piece.box(z0 - zp, z1 - zp, x0, x1, y0 + lift, y1 + lift);
    else piece.box(x0, x1, y0, y1, z0, z1);
  };
  const tilted = parts.mark();
  box(body, -d / 2, d / 2, -w / 2, w / 2, BAR_LIFT, f.top - 0.003);
  box(bezel, -d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f.top - 0.003, f.top);
  const L = BAR_LENS;
  for (const y of f.centers) {
    bezel.frustum(at([0, y, f.top]), at([0, y, f.top + L.rise]), L.collar * f.lens, (L.collar - 0.06) * f.lens, L.sides, true);
    glass.frustum(at([0, y, f.top + L.rise]), at([0, y, f.top + 2 * L.rise]), f.lens, 0.85 * f.lens, L.sides, true);
  }
  parts.rotateSince(tilted, at(f.pivot), upright ? [0, 0, 1] : [0, 1, 0], (aim.tilt * Math.PI) / 180);
  for (const side of [-1, 1]) {
    const y0 = side * (w / 2 + 0.001);
    const y1 = side * (w / 2 + 0.007);
    box(steel, -0.02, 0.02, Math.min(y0, y1), Math.max(y0, y1), 0, zp + 0.015);
    box(steel, -Math.max(0.05, d / 2 + 0.02), Math.max(0.05, d / 2 + 0.02), Math.min(y0, y1), Math.max(y0, y1), 0, 0.006);
    // Pokrętło blokady pochylenia na osi.
    steel.frustum(at([0, side * (w / 2 + 0.007), zp]), at([0, side * (w / 2 + BAR_KNOB), zp]), 0.014, 0.012, 12, true);
  }
  // Na statywie: uchwyt górnego wspornika obejmujący sztycę za belką (oś sztycy — `barStandOffset`).
  if (upright === 'stand') {
    const clamp = BAR_UPRIGHT.clamp;
    steel.box(-zp - BAR_UPRIGHT.gap - 0.02, -zp, -0.015, 0.015, -BAR_KNOB + 0.004 - clamp / 2, -BAR_KNOB + 0.004 + clamp / 2);
  }
}

// MARK: Claypaky A.leda B-EYE K10 (u470; od u499 wzorem głów ruchomych z opisu)

/*
 * A.leda B-EYE K10 — wymiary z rysunku Claypaky (z głowicą w górę 479 mm, poziomo 423 mm, jarzmo 358 mm, oś pochylenia 299 mm nad
 * spodem), od u499 rysowana wzorem `HEAD_MODELS.k10` (sekcja „Głowy ruchome z opisu”): głowica — zaokrąglony kwadrat
 * z 19 komórkami sześciokątnymi, podstawa z pałąkami — jak lampa z magazynu na zdjęciu karty.
 */
export const BEE_EYE_K10 = { height: 0.479, flat: 0.423, width: 0.358, base: { d: 0.25 } } as const;

/** Wysokość K10 stojącej nad spodem (u470): ramiona albo głowica pochylona o `tilt` (0° — 423 mm, 90° — 479 mm). */
export function beeEyeHeight(tilt: number): number {
  return headModelHeight('k10', tilt);
}

/** Bryła K10; `mount` — 'hanging' (pod punktem montażu), 'standing' albo 'stand'. */
function beeEyeMeshes(mount: string, aim?: FixtureAim): MeyerMesh[] {
  return headModelMeshes('k10', mount, aim);
}

/** Światło K10 (przed obrotem wiszącej): środek czoła i 19 komórek, pochylone i obrócone z głowicą. */
function beeEyeBeam(aim: FixtureAim): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  return headModelBeam('k10', aim);
}

// MARK: Stairville BSW-350 LED (u498)

/*
 * Stairville BSW-350 LED („Wulkan”) — z rysunku wymiarowego w instrukcji Thomann (13.09.2023), niezależnie od wymiarów karty:
 * wysokość z głowicą w górę 698 mm, z głowicą poziomo 547 mm, szerokość 420 mm (jarzmo) / 422 mm (podstawa z uchwytami),
 * podstawa 265 mm głębokości i 122 mm wysokości, ramiona do 488 mm, głowica 500 mm długości (271 mm przed osią pochylenia —
 * czoło z soczewką Ø 150 mm, 229 mm za nią — tył z wentylatorem), 239 mm grubości (rzut z boku), ok. 300 mm szerokości przy osi
 * i 190 mm przy czole (rzut z przodu); oś pochylenia 427,5 mm nad spodem (547 − 239 / 2 = 698 − 271). Przekroje głowicy
 * (zaokrąglone prostokąty), grubość ramion (50 mm), głębokość jarzma (121 mm) i obrotnica — odczytane z rysunku.
 * Te same liczby: `BSW_350` w `structures.py`, `SceneStructures.Bsw350` na Macu.
 */
export const BSW_350 = {
  height: 0.698, flat: 0.547, width: 0.422,
  base: { d: 0.265, w: 0.395, h: 0.122, cut: 0.03, feet: 0.008, foot: 0.02, handle: 0.0135 },
  pivot: 0.4275,
  head: {
    front: 0.271, back: 0.229, hh: 0.1195, lens: 0.075, fan: 0.055,
    /** Przekroje głowicy wzdłuż osi świecenia: [x, pół szerokości (y), pół grubości (z), promień narożnika]. */
    sections: [
      [-0.229, 0.1, 0.085, 0.05], [-0.19, 0.13, 0.105, 0.06], [-0.08, 0.15, 0.118, 0.07], [0.06, 0.15, 0.1195, 0.07],
      [0.2, 0.12, 0.1195, 0.06], [0.25, 0.1, 0.1195, 0.05], [0.271, 0.095, 0.1195, 0.05],
    ] as readonly (readonly [number, number, number, number])[],
  },
  yoke: { turntable: 0.11, plate: [0.122, 0.135, 0.165] as const, depth: 0.121, arm: 0.05, half: 0.21 },
} as const;

/** Wysokość BSW-350 stojącej nad spodem (u498): ramiona albo głowica pochylona o `tilt` (0° — 547 mm, 90° — 698 mm). */
export function bswHeight(tilt: number): number {
  const B = BSW_350;
  const t = (Math.max(-90, Math.min(90, tilt)) * Math.PI) / 180;
  const head = B.pivot + Math.max(B.head.front * Math.sin(t), -B.head.back * Math.sin(t)) + B.head.hh * Math.cos(t);
  return Math.max(B.pivot + B.yoke.depth / 2, head);
}

/** Przekrój głowicy BSW-350 (zaokrąglony prostokąt w płaszczyźnie y–z na wysokości osi `z`): punkty i normalne. */
function bswRing(x: number, hw: number, hh: number, r: number, z: number): { pts: V3[]; ns: V3[] } {
  const pts: V3[] = [];
  const ns: V3[] = [];
  const corners: [number, number, number][] = [[hw - r, hh - r, 0], [-(hw - r), hh - r, 90], [-(hw - r), -(hh - r), 180], [hw - r, -(hh - r), 270]];
  for (const [cy, cz, a0] of corners) {
    for (let k = 0; k <= 4; k++) {
      const t = ((a0 + (k * 90) / 4) * Math.PI) / 180;
      pts.push([x, cy + r * Math.cos(t), z + cz + r * Math.sin(t)]);
      ns.push([0, Math.cos(t), Math.sin(t)]);
    }
  }
  return { pts, ns };
}

function bswMesh(parts: Pieces, aim: FixtureAim) {
  const B = BSW_350;
  const body = parts.of(FIXTURE.body);
  const yoke = parts.of(FIXTURE.yoke);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.lens);
  const display = parts.of(FIXTURE.display);
  const b = B.base;
  // Podstawa na stopkach, wyświetlacz i przyciski z przodu, uchwyty po bokach (z nimi 422 mm).
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    bezel.frustum([x * (b.d / 2 - 0.035), y * (b.w / 2 - 0.04), 0], [x * (b.d / 2 - 0.035), y * (b.w / 2 - 0.04), b.feet], b.foot, b.foot, 12, true);
  }
  body.prismZ(chamfered(b.d / 2, b.w / 2, b.cut), b.feet, b.h);
  display.box(b.d / 2, b.d / 2 + 0.002, -0.06, -0.01, 0.045, 0.095);
  for (const [y, z] of [[0.01, 0.08], [0.03, 0.08], [0.01, 0.06], [0.03, 0.06]]) bezel.box(b.d / 2, b.d / 2 + 0.003, y - 0.006, y + 0.006, z - 0.006, z + 0.006);
  for (const side of [-1, 1]) {
    const y0 = side * (b.w / 2);
    const y1 = side * (b.w / 2 + b.handle);
    body.box(-0.09, 0.09, Math.min(y0, y1), Math.max(y0, y1), 0.04, 0.09);
  }
  // Obrotnica, poprzeczka jarzma i dwa ramiona zaokrąglone wokół osi pochylenia — obracane o `pan` razem z głowicą.
  const k = B.yoke;
  const turned = parts.mark();
  yoke.frustum([0, 0, k.plate[0]], [0, 0, k.plate[1]], k.turntable, 0.95 * k.turntable, 32, true);
  yoke.box(-k.depth / 2, k.depth / 2, -k.half, k.half, k.plate[1], k.plate[2]);
  const inner = k.half - k.arm;
  for (const side of [-1, 1]) {
    const [a0, a1] = [side * inner, side * k.half];
    yoke.box(-k.depth / 2, k.depth / 2, Math.min(a0, a1), Math.max(a0, a1), k.plate[2], B.pivot);
    yoke.frustum([0, a0, B.pivot], [0, a1, B.pivot], k.depth / 2, k.depth / 2, 32, true);
    // Okno pokrywy silnika na ramieniu (sześciokąt na rysunku) i piasta głowicy na osi pochylenia.
    bezel.box(-0.025, 0.025, Math.min(a1, a1 + side * 0.003), Math.max(a1, a1 + side * 0.003), k.plate[2] + 0.06, B.pivot - 0.08);
    yoke.frustum([0, side * (B.head.sections[3][1] - 0.004), B.pivot], [0, a0, B.pivot], 0.04, 0.04, 24, true);
  }
  // Głowica wzdłuż +x (przed pochyleniem): bryła z przekrojów, z tyłu kratka wentylatora, z przodu pierścień i soczewka Ø 150 mm.
  const h = B.head;
  const z = B.pivot;
  const tilted = parts.mark();
  const rings = h.sections.map(([x, hw, hh, r]) => bswRing(x, hw, hh, r, z));
  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, c] = [rings[i], rings[i + 1]];
    const n = a.pts.length;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      body.tri(a.pts[j], a.pts[j1], c.pts[j1], a.ns[j], a.ns[j1], c.ns[j1]);
      body.tri(a.pts[j], c.pts[j1], c.pts[j], a.ns[j], c.ns[j1], c.ns[j]);
    }
  }
  body.flat(rings[0].pts, [-1, 0, 0]);
  body.flat(rings[rings.length - 1].pts, [1, 0, 0]);
  bezel.disk([-h.back - 0.002, 0, z], [-1, 0, 0], h.fan, 24);
  bezel.annulus([h.front + 0.001, 0, z], [1, 0, 0], h.lens, h.lens + 0.012, 32);
  glass.frustum([h.front, 0, z], [h.front + 0.004, 0, z], h.lens, 0.96 * h.lens, 32, true);
  parts.rotateSince(tilted, [0, 0, z], [0, 1, 0], (-aim.tilt * Math.PI) / 180);
  parts.rotateSince(turned, [0, 0, 0], [0, 0, 1], (aim.pan * Math.PI) / 180);
}

/** Bryła BSW-350 (u498, z rysunku Thomann); `mount` — 'hanging' (pod punktem montażu), 'standing' albo 'stand'. */
function bswMeshes(mount: string, aim?: FixtureAim): MeyerMesh[] {
  const hanging = mount === 'hanging';
  const a = clampAim('moving_head', aim ?? defaultAim('moving_head'));
  const id = `fx:bsw:350:${hanging ? 'h' : 's'}:${Math.round(a.tilt * 10)}:${Math.round(a.pan * 10)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    bswMesh(parts, a);
    return parts.done(hanging);
  });
}

/** Światło BSW-350 (przed obrotem wiszącej): środek soczewki w czole, pochylony i obrócony z głowicą. */
function bswBeam(aim: FixtureAim): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  const B = BSW_350;
  const t = (-aim.tilt * Math.PI) / 180;
  const pan = (aim.pan * Math.PI) / 180;
  const place = (p: V3) => rotatePoint(rotatePoint(p, [0, 0, B.pivot], [0, 1, 0], t), [0, 0, 0], [0, 0, 1], pan);
  const origin = place([B.head.front + 0.004, 0, B.pivot]);
  return {
    origins: [origin],
    dir: rotatePoint(rotatePoint([1, 0, 0], [0, 0, 0], [0, 1, 0], t), [0, 0, 0], [0, 0, 1], pan),
    cells: [origin],
    radius: B.head.lens,
    aperture: B.head.lens,
  };
}

// MARK: Stairville RevueLED 150 Profile (u531)

/*
 * Stairville RevueLED 150 Profile 3200K 26° — reflektor profilowy z instrukcji Thomann (W × H × D 360 × 465 × 643 mm, montaż
 * wiszący lub stojący) i zdjęć produktu (widok z boku z obrotu 360° w sklepie Thomann, skala z długości 643 mm), niezależnie od
 * wymiarów karty: bryła obrotowa wzdłuż osi świecenia — tylna obudowa Ø 196 mm z wentylatorem, wyświetlaczem i uchwytami u góry
 * i u dołu, szyjka Ø 51 mm, korpus Ø 203–208 mm z płaszczyzną noży (4 dźwignie — z nimi 360 mm w poprzek), tubus obiektywu
 * Ø 167 mm z pokrętłami ostrości, rozszerzający się przód Ø 205 mm i kwadratowa ramka filtra 205 × 205 mm z otworem na soczewkę
 * Ø 132 mm. Pałąk z płaskownika 40 × 6,7 mm, 246 mm szerokości, z piastami i pokrętłami blokady; oś pochylenia 266 mm przed tyłem
 * i 361 mm nad poprzeczką (465 mm bez korpusu Ø 208 mm). Oś x — w przód, y — w lewo, z — w górę; stojąca — poprzeczka na z = 0;
 * 0° — soczewką poziomo w przód, dodatnie — w górę (wisząca — w dół). Te same liczby: `REVUE_150` w `structures.py`,
 * `SceneStructures.Revue150` na Macu.
 */
export const REVUE_150 = {
  width: 0.36, height: 0.465, depth: 0.643,
  /** Oś pochylenia nad poprzeczką pałąka; tył i przód (czoło ramki filtra) od osi; promień korpusu przy osi. */
  pivot: 0.3612, rear: 0.2662, front: 0.3768, body: 0.1017,
  /** Obrys bryły obrotowej od tyłu do ramki filtra: [x od osi pochylenia, promień] [m]. */
  profile: [
    [-0.2662, 0.0892], [-0.2621, 0.0963], [-0.2579, 0.098], [-0.1641, 0.098], [-0.1616, 0.0954], [-0.1574, 0.0879],
    [-0.1532, 0.077], [-0.149, 0.0548], [-0.1465, 0.0255], [-0.1306, 0.0255], [-0.1281, 0.0607], [-0.1239, 0.0783],
    [-0.1197, 0.0829], [-0.1155, 0.0883], [-0.1114, 0.0929], [-0.1072, 0.0984], [-0.103, 0.1009], [-0.0988, 0.1017],
    [0.0477, 0.1017], [0.0561, 0.1038], [0.1147, 0.1038], [0.1189, 0.0988], [0.1482, 0.0835], [0.247, 0.0835],
    [0.2487, 0.077], [0.2528, 0.0754], [0.257, 0.0758], [0.3115, 0.1009], [0.3173, 0.1026], [0.3508, 0.1026],
  ] as readonly (readonly [number, number])[],
  /** Soczewka (promień otworu w ramce), ramka filtra (pół boku), wentylator z tyłu. */
  lens: 0.066, frame: 0.1026, fan: 0.035,
  /** Pałąk: pół szerokości z zewnątrz, grubość i pół szerokości płaskownika, piasta, koniec pokrętła blokady od osi. */
  yoke: { half: 0.123, bar: 0.0067, arm: 0.02, hub: 0.0435, knob: 0.157 },
  /** Uchwyty tylnej obudowy (góra i dół): od x0 do x1, do promienia r, pół szerokości, grubość. */
  loops: { x0: -0.2428, x1: -0.2185, r: 0.1381, half: 0.05, bar: 0.012 },
  /** Dźwignie noży (góra, dół, boki): środek płaszczyzny noży, grubość, koniec od osi, pół szerokości. */
  shutters: { x: 0.0519, t: 0.004, tip: 0.18, half: 0.015 },
  /** Pokrętła ostrości (góra i dół tubusa): położenie, promień, od promienia do promienia. */
  focus: { x: 0.1691, r: 0.0085, from: 0.0795, top: 0.1034 },
} as const;

/** Reflektor profilowy Stairville RevueLED 150 Profile (u531). */
export type RevueModel = 'revue150';

/**
 * Model Stairville z karty (u531): RevueLED 150 (Revue LED 150) i „Profile” / „Profil” w marce, modelu albo nazwie — np.
 * „Stairville RevueLED 150 Profile 3200K 26°”. Jak `revue_model` w `structures.py` i `SceneStructures.revueModel` na Macu.
 */
export function revueModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): RevueModel | null {
  if (!entry) return null;
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`;
  return /\brevue\s*-?\s*led\s*-?\s*150\b/i.test(text) && /\bprofil/i.test(text) ? 'revue150' : null;
}

/** Punkty skrajne głowicy w płaszczyźnie x–z (od osi pochylenia, przed pochyleniem): obrys, ramka, uchwyty, dźwignie, pokrętła. */
function revueReach(): [number, number][] {
  const R = REVUE_150;
  const pts: [number, number][] = [];
  const pair = (x: number, z: number) => pts.push([x, z], [x, -z]);
  for (const [x, r] of R.profile) pair(x, r);
  pair(R.profile[R.profile.length - 1][0], R.frame);
  pair(R.front, R.frame);
  pair(R.loops.x0, R.loops.r);
  pair(R.loops.x1, R.loops.r);
  pair(R.shutters.x - R.shutters.t / 2, R.shutters.tip);
  pair(R.shutters.x + R.shutters.t / 2, R.shutters.tip);
  pair(R.focus.x - R.focus.r, R.focus.top);
  pair(R.focus.x + R.focus.r, R.focus.top);
  pair(-R.rear - 0.002, R.fan);
  return pts;
}

/** Wysokość RevueLED 150 Profile stojącej na pałąku (u531): wierzch głowicy pochylonej o `tilt` (0° — 541 mm, 90° — 738 mm). */
export function revueHeight(tilt: number): number {
  const R = REVUE_150;
  const t = (Math.max(-90, Math.min(90, tilt)) * Math.PI) / 180;
  const head = Math.max(...revueReach().map(([x, z]) => x * Math.sin(t) + z * Math.cos(t)));
  return R.pivot + Math.max(R.yoke.hub, head);
}

function revueMesh(parts: Pieces, aim: FixtureAim) {
  const R = REVUE_150;
  const body = parts.of(FIXTURE.body);
  const yoke = parts.of(FIXTURE.yoke);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.lens);
  const display = parts.of(FIXTURE.display);
  const k = R.yoke;
  const z = R.pivot;
  // Pałąk: poprzeczka na z = 0, ramiona zaokrąglone przy osi, piasty przy korpusie i pokrętła blokady na zewnątrz ramion.
  yoke.box(-k.arm, k.arm, -k.half, k.half, 0, k.bar);
  const inner = k.half - k.bar;
  for (const side of [-1, 1]) {
    const [a0, a1] = [side * inner, side * k.half];
    yoke.box(-k.arm, k.arm, Math.min(a0, a1), Math.max(a0, a1), k.bar, z);
    yoke.frustum([0, a0, z], [0, a1, z], k.arm, k.arm, 24, true);
    yoke.frustum([0, side * (R.body - 0.004), z], [0, a0, z], k.hub, k.hub, 32, true);
    const stem = side * (k.half + 0.014);
    bezel.frustum([0, a1, z], [0, stem, z], 0.007, 0.007, 12, true);
    bezel.box(-0.012, 0.012, Math.min(stem, side * k.knob), Math.max(stem, side * k.knob), z - 0.032, z + 0.032);
  }
  // Głowica wzdłuż +x (przed pochyleniem): bryła obrotowa z obrysu, z tyłu wentylator, wyświetlacz (nad wentylatorem w wiszącej,
  // jak na zdjęciach) i uchwyty.
  const tilted = parts.mark();
  const P = R.profile;
  for (let i = 0; i + 1 < P.length; i++) body.frustum([P[i][0], 0, z], [P[i + 1][0], 0, z], P[i][1], P[i + 1][1], 32, false);
  body.disk([P[0][0], 0, z], [-1, 0, 0], P[0][1], 32);
  bezel.disk([-R.rear - 0.002, 0, z], [-1, 0, 0], R.fan, 24);
  display.box(-R.rear - 0.002, -R.rear, -0.025, 0.025, z - 0.065, z - 0.045);
  const L = R.loops;
  for (const s of [-1, 1]) {
    const [r0, r1] = [z + s * 0.09, z + s * L.r];
    for (const y of [-L.half, L.half - L.bar]) body.box(L.x0, L.x1, y, y + L.bar, Math.min(r0, r1), Math.max(r0, r1));
    const [b0, b1] = [z + s * (L.r - L.bar), z + s * L.r];
    body.box(L.x0, L.x1, -L.half, L.half, Math.min(b0, b1), Math.max(b0, b1));
  }
  // Dźwignie noży w płaszczyźnie noży (góra, dół, boki) i pokrętła ostrości na tubusie.
  const S = R.shutters;
  const [x0, x1] = [S.x - S.t / 2, S.x + S.t / 2];
  for (const s of [-1, 1]) {
    const [r0, r1] = [s * (R.body - 0.007), s * S.tip];
    bezel.box(x0, x1, -S.half, S.half, z + Math.min(r0, r1), z + Math.max(r0, r1));
    bezel.box(x0, x1, Math.min(r0, r1), Math.max(r0, r1), z - S.half, z + S.half);
  }
  const F = R.focus;
  for (const s of [-1, 1]) bezel.frustum([F.x, 0, z + s * F.from], [F.x, 0, z + s * F.top], F.r, F.r, 12, true);
  // Ramka filtra: kwadrat z okrągłym otworem (32 czworokąty między okręgiem soczewki a kwadratem), za otworem soczewka.
  const [f0, f1] = [P[P.length - 1][0], R.front];
  const ring = Array.from({ length: 33 }, (_, i) => {
    const t = ((i % 32) / 32) * Math.PI * 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const q = R.frame / Math.max(Math.abs(c), Math.abs(s));
    return { c: [c * R.lens, s * R.lens] as const, q: [c * q, s * q] as const };
  });
  for (let i = 0; i < 32; i++) {
    const [a, b] = [ring[i], ring[i + 1]];
    for (const [x, n] of [[f1, 1], [f0, -1]] as const) {
      bezel.flat([[x, a.c[0], z + a.c[1]], [x, a.q[0], z + a.q[1]], [x, b.q[0], z + b.q[1]], [x, b.c[0], z + b.c[1]]], [n, 0, 0]);
    }
    // Ścianka otworu — normalne do osi.
    const wall = unit([0, -(a.c[0] + b.c[0]), -(a.c[1] + b.c[1])]);
    bezel.flat([[f0, a.c[0], z + a.c[1]], [f1, a.c[0], z + a.c[1]], [f1, b.c[0], z + b.c[1]], [f0, b.c[0], z + b.c[1]]], wall);
  }
  const h = R.frame;
  bezel.flat([[f0, -h, z + h], [f1, -h, z + h], [f1, h, z + h], [f0, h, z + h]], [0, 0, 1]);
  bezel.flat([[f0, -h, z - h], [f1, -h, z - h], [f1, h, z - h], [f0, h, z - h]], [0, 0, -1]);
  bezel.flat([[f0, h, z - h], [f1, h, z - h], [f1, h, z + h], [f0, h, z + h]], [0, 1, 0]);
  bezel.flat([[f0, -h, z - h], [f1, -h, z - h], [f1, -h, z + h], [f0, -h, z + h]], [0, -1, 0]);
  glass.frustum([f0 - 0.004, 0, z], [f0, 0, z], R.lens, 0.96 * R.lens, 32, true);
  parts.rotateSince(tilted, [0, 0, z], [0, 1, 0], (-aim.tilt * Math.PI) / 180);
}

/** Bryła RevueLED 150 Profile (u531, z instrukcji i zdjęć Thomann); `mount` — 'hanging' (pod punktem montażu), 'standing' albo 'stand'. */
function revueMeshes(mount: string, aim?: FixtureAim): MeyerMesh[] {
  const hanging = mount === 'hanging';
  const a = clampAim('gobo', aim ?? defaultAim('gobo'));
  const id = `fx:revue:150:${hanging ? 'h' : 's'}:${Math.round(a.tilt * 10)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    revueMesh(parts, a);
    return parts.done(hanging);
  });
}

/** Światło RevueLED 150 Profile (przed obrotem wiszącej): czoło ramki filtra na osi, soczewka Ø 132 mm, pochylone z głowicą. */
function revueBeam(aim: FixtureAim): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  const R = REVUE_150;
  const t = (-aim.tilt * Math.PI) / 180;
  const origin = rotatePoint([R.front + 0.002, 0, R.pivot], [0, 0, R.pivot], [0, 1, 0], t);
  return { origins: [origin], dir: rotatePoint([1, 0, 0], [0, 0, 0], [0, 1, 0], t), cells: [origin], radius: R.lens, aperture: R.lens };
}

// MARK: Cameo Matrix Panel 3 WW (u532)

/*
 * Cameo Matrix Panel 3 WW (CLMP3WW) — panel 5 × 5 diod 3 W w odbłyśnikach z rysunku wymiarowego producenta (Adam Hall, D001819:
 * panel 580 × 580 × 65 mm, pałąk 613 mm szerokości i 631 mm z panelem, z pokrętłami 637,7 mm), niezależnie od wymiarów karty:
 * obudowa z frontem z 25 okrągłymi otworami Ø 90 mm co 116 mm (odbłyśnik w każdym — głębokość i dno ze zdjęć producenta), na
 * każdym boku dwa zatrzaski do łączenia paneli (58 × 15 mm, 174 mm od środka boku), z tyłu złącza, wyświetlacz i ucho do linki;
 * pałąk z ceownika 40 × 10 × 2,5 mm, przy panelu odgięty do płytki z hakiem na śrubę, podkładka dystansowa i pokrętło z dźwignią.
 * Oś pochylenia w środku panelu, 33,5 mm za frontem, 341 mm od zewnętrznej strony poprzeczki. Oś x — w przód, y — w lewo,
 * z — w górę; stojąca — poprzeczka na z = 0; 0° — frontem poziomo w przód, dodatnie — w górę (wisząca — w dół). Diody rzędami od
 * lewej górnej patrząc na front wiszącego (jak na zdjęciach producenta). Te same liczby: `MATRIX_3WW` w `structures.py`,
 * `SceneStructures.Matrix3ww` na Macu.
 */
export const MATRIX_3WW = {
  width: 0.6377, height: 0.6311, depth: 0.065, panel: 0.58,
  /** Oś pochylenia (środek panelu) nad poprzeczką; front i tył od osi. */
  pivot: 0.3411, front: 0.0335, rear: 0.0315,
  /** Diody: 5 × 5 co 116 mm; otwór odbłyśnika (promień), głębokość odbłyśnika, dno, dioda. */
  grid: { n: 5, pitch: 0.116, mouth: 0.045, cup: 0.04, base: 0.012, led: 0.006 },
  /** Pałąk: pół szerokości z zewnątrz, blacha, półki ceownika, pół szerokości ceownika; koniec prostego ramienia i odgięcie (od osi). */
  bracket: { half: 0.3065, sheet: 0.0025, flange: 0.01, web: 0.02, arm: 0.0417, flangeEnd: 0.0457, joggle: 0.025 },
  /**
   * Płytka z hakiem (od y0 do y1, pół szerokości, środek zaokrąglenia i górna krawędź pod osią stojącego), podkładka, śruba,
   * pokrętło z dźwignią (od osi w dół i w górę stojącego).
   */
  plate: { y0: 0.2943, y1: 0.2968, half: 0.03, round: 0.005, top: 0.0252 },
  spacer: { y0: 0.29, r: 0.0135 },
  knob: { y0: 0.30675, y1: 0.3188, hw: 0.0065, down: 0.0192, up: 0.0397, bolt: 0.006 },
  /** Zatrzaski: 2 na boku co 174 mm od środka, długość, szerokość, od frontu (x0–x1 od osi). */
  latch: { at: 0.174, length: 0.058, x0: -0.014, x1: 0.0009 },
  /**
   * Z tyłu (wiszący, patrząc na front: y — w prawo, z — w górę od środka): złącza (powerCON, XLR), wyświetlacz, ucho do linki
   * — [y0, y1, z0, z1, wysunięcie].
   */
  back: {
    sockets: [0.04, 0.149, -0.19, -0.107, 0.005],
    display: [-0.093, -0.057, -0.106, -0.094, 0.001],
    eyelet: [-0.271, -0.249, 0.257, 0.263, 0.018],
  },
} as const;

/** Panel matrycowy Cameo Matrix Panel 3 WW (u532). */
export type MatrixModel = 'matrix3ww';

/**
 * Ściana z paneli Matrix bez pałąków (u534): panele łączone zatrzaskami bokami, bez szczelin, jak moduły LED — `cols` w poziomie,
 * `rows` w pionie (instrukcja Cameo: najwyżej 5 paneli jeden nad drugim; w poziomie bez ograniczeń — w edytorze do 20).
 */
export interface MatrixWall { cols: number; rows: number }
export const MATRIX_WALL = { cols: 20, rows: 5 } as const;

/** Liczba paneli ściany Matrix w zakresie (u534): całkowita od 1 do `max`, inna — 1. */
const wallCount = (raw: unknown, max: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : 1;
};

/**
 * Ściana z paneli Matrix bez pałąków (u534, `matrix_wall`): lampa retro z kartą Matrix Panel 3 WW, panele w poziomie
 * (`matrix_cols`) i w pionie (`matrix_rows`); `null` — panel na pałąku albo inne urządzenie.
 */
export function matrixWallOf(
  item: { kind: string; params: Record<string, unknown> }, entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined,
): MatrixWall | null {
  if (item.kind !== 'fixture' || fixtureKind(item.params.type) !== 'retro' || !matrixModel(entry) || item.params.matrix_wall !== true) return null;
  return { cols: wallCount(item.params.matrix_cols, MATRIX_WALL.cols), rows: wallCount(item.params.matrix_rows, MATRIX_WALL.rows) };
}

/** Sztuki sprzętu w urządzeniu (u534): ściana Matrix — panele, inne — 1 (lista sprzętu, kanały DMX). */
export function fixtureUnits(
  item: { kind: string; params: Record<string, unknown> }, entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined,
): number {
  const wall = matrixWallOf(item, entry);
  return wall ? wall.cols * wall.rows : 1;
}

/**
 * Model z karty (u532): „Matrix Panel 3 WW” albo numer CLMP3WW w marce, modelu albo nazwie — np. „Cameo MATRIX PANEL 3 WW”.
 * Jak `matrix_model` w `structures.py` i `SceneStructures.matrixModel` na Macu.
 */
export function matrixModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): MatrixModel | null {
  if (!entry) return null;
  const text = `${entry.brand ?? ''} ${entry.model ?? ''} ${entry.name ?? ''}`;
  return /\bmatrix\s*-?\s*panel\s*-?\s*3\s*-?\s*ww\b/i.test(text) || /\bclmp\s*-?\s*3\s*-?\s*ww\b/i.test(text) ? 'matrix3ww' : null;
}

/** Z tyłu panelu (u532): [y0, y1, z0, z1, wysunięcie] wiszącego → stojący względem osi (y w lewo, z w górę; obrót o 180° wokół x). */
function matrixBack(b: readonly number[]): [number, number, number, number, number] {
  return [-b[1], -b[0], -b[3], -b[2], b[4]];
}

/** Środki diod względem osi (stojący): rzędami od lewej górnej wiszącego, patrząc na front. */
function matrixCells(): [number, number][] {
  const g = MATRIX_3WW.grid;
  const half = ((g.n - 1) / 2) * g.pitch;
  return Array.from({ length: g.n * g.n }, (_, k) => {
    const [r, c] = [Math.floor(k / g.n), k % g.n];
    return [half - c * g.pitch, -half + r * g.pitch];
  });
}

/** Punkty skrajne panelu w płaszczyźnie x–z (od osi, przed pochyleniem): obudowa, zatrzaski, złącza, wyświetlacz, ucho. */
function matrixReach(): [number, number][] {
  const M = MATRIX_3WW;
  const h = M.panel / 2;
  const pts: [number, number][] = [];
  const pair = (x: number, z: number) => pts.push([x, z], [x, -z]);
  pair(-M.rear, h);
  pair(M.front, h);
  pair(M.latch.x0, h + 0.0005);
  pair(M.latch.x1, h + 0.0005);
  for (const b of [M.back.sockets, M.back.display, M.back.eyelet]) {
    const [, , z0, z1, out] = matrixBack(b);
    pts.push([-M.rear - out, z0], [-M.rear - out, z1]);
  }
  return pts;
}

/** Wysokość stojącego na pałąku (u532): wierzch panelu pochylonego o `tilt` albo pokrętła (0° — 632 mm, 90° — 381 mm). */
export function matrixHeight(tilt: number): number {
  const M = MATRIX_3WW;
  const t = (Math.max(-90, Math.min(90, tilt)) * Math.PI) / 180;
  const head = Math.max(...matrixReach().map(([x, z]) => x * Math.sin(t) + z * Math.cos(t)));
  return M.pivot + Math.max(M.knob.up, head);
}

/** Części panelu Matrix w stałej kolejności kolorów (obudowa, pałąk, ramki, odbłyśniki, diody, wyświetlacz). */
function matrixPieces(parts: Pieces) {
  return {
    body: parts.of(FIXTURE.body), yoke: parts.of(FIXTURE.yoke), bezel: parts.of(FIXTURE.bezel), reflector: parts.of(RETRO.reflector),
    glass: parts.of(FIXTURE.cells), display: parts.of(FIXTURE.display),
  };
}

function matrixMesh(parts: Pieces, aim: FixtureAim) {
  const M = MATRIX_3WW;
  const { yoke, bezel } = matrixPieces(parts);
  const z = M.pivot;
  const B = M.bracket;
  // Pałąk (ceownik półkami do panelu): poprzeczka na z = 0, ramiona, odgięcie do płytki z hakiem, podkładka, śruba i pokrętło.
  yoke.box(-B.web, B.web, -B.half, B.half, 0, B.sheet);
  for (const x of [-B.web, B.web - B.sheet]) yoke.box(x, x + B.sheet, -B.half, B.half, B.sheet, B.flange);
  const P = M.plate;
  const K = M.knob;
  for (const side of [-1, 1]) {
    const [w0, w1] = [side * (B.half - B.sheet), side * B.half];
    yoke.box(-B.web, B.web, Math.min(w0, w1), Math.max(w0, w1), B.sheet, z - B.arm);
    const [f0, f1] = [side * (B.half - B.flange), side * (B.half - B.sheet)];
    for (const x of [-B.web, B.web - B.sheet]) yoke.box(x, x + B.sheet, Math.min(f0, f1), Math.max(f0, f1), B.flange, z - B.flangeEnd);
    const mid = B.sheet / 2;
    yoke.beam([0, side * (B.half - mid), z - B.arm], [0, side * (P.y1 - mid), z - B.joggle], B.web, mid, [1, 0, 0]);
    const [p0, p1] = [side * P.y0, side * P.y1];
    yoke.box(-P.half, P.half, Math.min(p0, p1), Math.max(p0, p1), z - P.top, z - P.round);
    yoke.frustum([0, p0, z - P.round], [0, p1, z - P.round], P.half, P.half, 24, true);
    yoke.frustum([0, side * (M.panel / 2), z], [0, p0, z], M.spacer.r, M.spacer.r, 16, true);
    bezel.frustum([0, p1, z], [0, side * K.y0, z], K.bolt, K.bolt, 12, true);
    const [k0, k1] = [side * K.y0, side * K.y1];
    bezel.box(-K.hw, K.hw, Math.min(k0, k1), Math.max(k0, k1), z - K.down, z + K.up);
  }
  // Panel wzdłuż +x (przed pochyleniem).
  const tilted = parts.mark();
  matrixPanel(parts, z);
  parts.rotateSince(tilted, [0, 0, z], [0, 1, 0], (-aim.tilt * Math.PI) / 180);
}

/**
 * Panel Matrix (stojący, środek na wysokości `z`): obudowa za odbłyśnikami, ścianki boczne do frontu, front z otworami, odbłyśniki
 * i diody, zatrzaski do łączenia paneli i tył (złącza, wyświetlacz, ucho do linki).
 */
function matrixPanel(parts: Pieces, z: number) {
  const M = MATRIX_3WW;
  const { body, yoke, bezel, reflector, glass, display } = matrixPieces(parts);
  const g = M.grid;
  const h = M.panel / 2;
  const [x0, x1] = [-M.rear, M.front];
  const deep = x1 - g.cup;
  body.box(x0, deep, -h, h, z - h, z + h);
  body.flat([[deep, -h, z + h], [x1, -h, z + h], [x1, h, z + h], [deep, h, z + h]], [0, 0, 1]);
  body.flat([[deep, -h, z - h], [x1, -h, z - h], [x1, h, z - h], [deep, h, z - h]], [0, 0, -1]);
  body.flat([[deep, h, z - h], [x1, h, z - h], [x1, h, z + h], [deep, h, z + h]], [0, 1, 0]);
  body.flat([[deep, -h, z - h], [x1, -h, z - h], [x1, -h, z + h], [deep, -h, z + h]], [0, -1, 0]);
  // Front: dla każdej diody kwadrat 116 × 116 mm z okrągłym otworem (32 czworokąty między okręgiem a kwadratem).
  const ring = Array.from({ length: 33 }, (_, i) => {
    const t = ((i % 32) / 32) * Math.PI * 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const q = g.pitch / 2 / Math.max(Math.abs(c), Math.abs(s));
    return { c: [c * g.mouth, s * g.mouth] as const, q: [c * q, s * q] as const };
  });
  const x: V3 = [1, 0, 0];
  for (const [cy, cz] of matrixCells()) {
    for (let i = 0; i < 32; i++) {
      const [a, b] = [ring[i], ring[i + 1]];
      bezel.flat([
        [x1, cy + a.c[0], z + cz + a.c[1]], [x1, cy + a.q[0], z + cz + a.q[1]],
        [x1, cy + b.q[0], z + cz + b.q[1]], [x1, cy + b.c[0], z + cz + b.c[1]],
      ], x);
    }
    reflector.frustum([deep, cy, z + cz], [x1, cy, z + cz], g.base, g.mouth, 32, false);
    reflector.disk([deep, cy, z + cz], x, g.base, 16);
    glass.frustum([deep, cy, z + cz], [deep + 0.004, cy, z + cz], g.led, 0.8 * g.led, 12, true);
  }
  // Zatrzaski do łączenia paneli: po dwa na każdym boku (góra, dół, lewy, prawy).
  const L = M.latch;
  for (const s of [-1, 1]) {
    for (const at of [-L.at, L.at]) {
      const [a0, a1] = [at - L.length / 2, at + L.length / 2];
      const [o0, o1] = [s * h, s * (h + 0.0005)];
      bezel.box(L.x0, L.x1, a0, a1, z + Math.min(o0, o1), z + Math.max(o0, o1));
      bezel.box(L.x0, L.x1, Math.min(o0, o1), Math.max(o0, o1), z + a0, z + a1);
    }
  }
  // Tył: złącza, wyświetlacz (nad złączami po prawej, patrząc na tył wiszącego) i ucho do linki zabezpieczającej.
  for (const [piece, b] of [[bezel, M.back.sockets], [display, M.back.display], [yoke, M.back.eyelet]] as const) {
    const [y0, y1, z0, z1, out] = matrixBack(b);
    piece.box(x0 - out, x0, y0, y1, z + z0, z + z1);
  }
}

/**
 * Panel Matrix bez pałąka (u534) do ściany z paneli: środek panelu w (0, 0, 0), front w +x, ułożony jak wiszący (diody rzędami od
 * lewej górnej, patrząc na front); ta sama siatka w każdym miejscu ściany (`matrixWallPanels`).
 */
export function matrixPanelMeshes(): MeyerMesh[] {
  const id = 'fx:matrix:3ww:panel';
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    matrixPanel(parts, 0);
    return parts.done(true);
  });
}

/**
 * Środki paneli ściany (u534) w układzie elementu [y, z od wysokości elementu]: rzędami od góry, w rzędzie od lewej patrząc na front
 * (kolejność diod i adresów DMX); stojąca — spód ściany na wysokości elementu, wisząca — wierzch.
 */
export function matrixWallPanels(wall: MatrixWall, mount: string): [number, number][] {
  const P = MATRIX_3WW.panel;
  const top = mount === 'hanging' ? 0 : wall.rows * P;
  return Array.from({ length: wall.cols * wall.rows }, (_, k) => {
    const [r, c] = [Math.floor(k / wall.cols), k % wall.cols];
    return [(-wall.cols * P) / 2 + (c + 0.5) * P, top - (r + 0.5) * P];
  });
}

/**
 * Światło ściany z paneli (u534): snopy z siatki najwyżej 4 × 3 na froncie (rzędami od góry, od lewej), diody paneli w kolejności
 * `matrixWallPanels` (w panelu — jak wiszący), bez pochylenia.
 */
export function matrixWallBeam(wall: MatrixWall, mount: string): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  const M = MATRIX_3WW;
  const [W, H] = [wall.cols * M.panel, wall.rows * M.panel];
  const top = mount === 'hanging' ? 0 : H;
  const [nx, ny] = [Math.min(wall.cols, 4), Math.min(wall.rows, 3)];
  const origins: V3[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) origins.push([M.front + 0.002, -W / 2 + ((i + 0.5) * W) / nx, top - ((j + 0.5) * H) / ny]);
  }
  const led = M.front - M.grid.cup + 0.004;
  const cells = matrixWallPanels(wall, mount).flatMap(([py, pz]) => matrixCells().map(([cy, cz]): V3 => [led, py - cy, pz - cz]));
  return { origins, dir: [1, 0, 0], cells, radius: M.grid.mouth, aperture: Math.min(W / nx, H / ny) / 2 };
}

/** Bryła Matrix Panel 3 WW (u532, z rysunku producenta); `mount` — 'hanging' (pod punktem montażu), 'standing' albo 'stand'. */
function matrixMeshes(mount: string, aim?: FixtureAim): MeyerMesh[] {
  const hanging = mount === 'hanging';
  const a = clampAim('retro', aim ?? defaultAim('retro'));
  const id = `fx:matrix:3ww:${hanging ? 'h' : 's'}:${Math.round(a.tilt * 10)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    matrixMesh(parts, a);
    return parts.done(hanging);
  });
}

/** Światło Matrix Panel 3 WW (przed obrotem wiszącego): środek frontu, diody w odbłyśnikach (rzędami jak `matrixCells`), z panelem. */
function matrixBeam(aim: FixtureAim): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  const M = MATRIX_3WW;
  const t = (-aim.tilt * Math.PI) / 180;
  const pivot: V3 = [0, 0, M.pivot];
  const y: V3 = [0, 1, 0];
  const led = M.front - M.grid.cup + 0.004;
  return {
    origins: [rotatePoint([M.front + 0.002, 0, M.pivot], pivot, y, t)],
    dir: rotatePoint([1, 0, 0], [0, 0, 0], y, t),
    cells: matrixCells().map(([cy, cz]) => rotatePoint([led, cy, M.pivot + cz], pivot, y, t)),
    radius: M.grid.mouth,
    aperture: M.panel / 2,
  };
}

// MARK: Głowy ruchome z opisu (u499)

/*
 * Głowy ruchome rysowane z opisu (u499): jeden wzór bryły dla kilku lamp — podstawa na stopkach z panelem (wyświetlacz i przyciski
 * z przodu), uchwytami i kratkami po bokach; obrotnica, poprzeczka i ramiona jarzma zaokrąglone wokół osi pochylenia z pokrywami
 * silników i kratkami; głowica z przekrojów (zaokrąglone prostokąty wzdłuż osi), z tyłu kratka wentylatora, z przodu pierścień
 * czoła i wgłębiona płyta: plaster okrągłych soczewek (`round`), komórki sześciokątne (`hex`) albo jedna soczewka (`lens`).
 * Wymiary z instrukcji producenta i kart, kształty ze zdjęć na kartach sprzętu (oś x — przód, y — w bok, z — w górę; głowica
 * przed pochyleniem wzdłuż +x). Te same liczby: `HEAD_MODELS` w `structures.py`, `SceneStructures.HeadModels` na Macu.
 *
 * - `k10` — A.LEDA B-EYE K10 (taki jak w magazynie): wysokość z głowicą w górę 479 mm, poziomo 423 mm, jarzmo 358 mm (rysunek
 *   Claypaky); głowica — zaokrąglony kwadrat 248 mm, 19 komórek sześciokątnych w plastrze (zdjęcie z karty), podstawa 270 × 250 mm
 *   z pałąkami po bokach.
 * - `wash1915` — SHEHDS LED Beam+Wash 19x15W RGBW Zoom: 400 × 310 × 220 mm (instrukcja SHEHDS), głowica — walec Ø 230 mm
 *   z zaokrąglonym tyłem, 19 soczewek w plastrze w pierścieniu czoła, zoom 10–60°.
 * - `imrelax300` — IMRELAX LED 300W BSW 3 w 1: 590 × 340 × 270 mm (karta), długa głowica spot z jedną soczewką w tubusie,
 *   kratki na bokach głowicy i ramion, zoom 7–21°.
 */
export type HeadModelKey = 'k10' | 'wash1915' | 'imrelax300';
/** Przekrój głowicy: x względem osi pochylenia, pół szerokości, pół wysokości, promień narożnika. */
type HeadSection = readonly [number, number, number, number];
export interface HeadModel {
  base: { d: number; w: number; h: number; cut: number; feet: number; foot: number; handle: 'loop' | 'grip'; reach: number; vents: number };
  pivot: number;
  yoke: { turntable: number; plate: readonly [number, number, number]; depth: number; inner: number; arm: number; cover: number; vents: number };
  /** Przekroje od tyłu do czoła; `vents` — kratka na bokach głowicy: x od, x do, liczba listew (0 — brak). */
  head: { sections: readonly HeadSection[]; vents: readonly [number, number, number] };
  /** Czoło: rodzaj, liczba soczewek, promień płyty, wgłębienie, wypełnienie (promień soczewki / odstęp), wypukłość soczewki. */
  face: {
    kind: 'round' | 'hex' | 'lens'; count: number; plate: number; recess: number; fill: number; dome: number;
    /** Soczewki w koncentrycznych pierścieniach (liczba, promień) zamiast plastra, ich promień i ringi między pierścieniami. */
    rings?: readonly (readonly [number, number])[]; lensR?: number; dividers?: readonly number[];
  };
  /** Kąt wiązki [°] od–do (zoom). */
  beam: readonly [number, number];
}

const circle = (x: number, r: number): HeadSection => [x, r, r, r];
export const HEAD_MODELS: Record<HeadModelKey, HeadModel> = {
  k10: {
    base: { d: 0.25, w: 0.27, h: 0.115, cut: 0.03, feet: 0.01, foot: 0.018, handle: 'loop', reach: 0.03, vents: 4 },
    pivot: 0.299,
    yoke: { turntable: 0.06, plate: [0.115, 0.135, 0.165], depth: 0.12, inner: 0.143, arm: 0.036, cover: 0.05, vents: 5 },
    head: {
      sections: [[-0.11, 0.095, 0.095, 0.03], [-0.095, 0.115, 0.115, 0.035], [-0.06, 0.124, 0.124, 0.04], [0.15, 0.124, 0.124, 0.04], [0.172, 0.121, 0.121, 0.039], [0.18, 0.118, 0.118, 0.037]],
      vents: [0, 0, 0],
    },
    face: { kind: 'hex', count: 19, plate: 0.106, recess: 0.008, fill: 1 / Math.sqrt(3), dome: 0.007 },
    beam: [4, 60],
  },
  wash1915: {
    base: { d: 0.22, w: 0.29, h: 0.105, cut: 0.02, feet: 0.012, foot: 0.016, handle: 'grip', reach: 0.012, vents: 4 },
    pivot: 0.29,
    yoke: { turntable: 0.05, plate: [0.105, 0.115, 0.135], depth: 0.13, inner: 0.123, arm: 0.03, cover: 0.042, vents: 5 },
    head: {
      sections: [circle(-0.105, 0.07), circle(-0.095, 0.095), circle(-0.075, 0.11), circle(-0.04, 0.115), circle(0.07, 0.115), circle(0.095, 0.115), circle(0.1, 0.112)],
      vents: [0, 0, 0],
    },
    // Soczewki w trzech pierścieniach (1 + 6 + 12, sterowane osobno — segmenty 1–3) z ringami między nimi, jak na lampie.
    face: {
      kind: 'round', count: 19, plate: 0.098, recess: 0.006, fill: 0.47, dome: 0.009,
      rings: [[1, 0], [6, 0.036], [12, 0.076]], lensR: 0.016, dividers: [0.018, 0.056, 0.094],
    },
    beam: [10, 60],
  },
  imrelax300: {
    base: { d: 0.27, w: 0.31, h: 0.11, cut: 0.055, feet: 0.012, foot: 0.02, handle: 'grip', reach: 0.015, vents: 3 },
    pivot: 0.37,
    yoke: { turntable: 0.07, plate: [0.11, 0.113, 0.13], depth: 0.15, inner: 0.128, arm: 0.04, cover: 0.048, vents: 6 },
    head: {
      sections: [[-0.17, 0.075, 0.07, 0.05], [-0.15, 0.1, 0.095, 0.05], [-0.1, 0.118, 0.112, 0.05], [0.05, 0.12, 0.115, 0.05], [0.15, 0.105, 0.1, 0.05], [0.2, 0.09, 0.088, 0.045], [0.22, 0.088, 0.086, 0.045]],
      vents: [-0.09, 0.0, 5],
    },
    face: { kind: 'lens', count: 1, plate: 0.068, recess: 0.028, fill: 0.85, dome: 0.006 },
    beam: [7, 21],
  },
};

/** Model z karty (marka, model, nazwa): SHEHDS 19x15 beam/wash, IMRELAX 300 W; `null` — inna lampa (K10 — `beeEyeModel`). */
export function headModel(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): HeadModelKey | null {
  if (!entry) return null;
  const text = [entry.brand, entry.model, entry.name].filter(Boolean).join(' ');
  if (/\bshehds\b/i.test(text) && /\b19\s*[x×]\s*15\b/i.test(text)) return 'wash1915';
  if (/\bimrelax\b/i.test(text) && /\b300\s*w?\b/i.test(text)) return 'imrelax300';
  return null;
}

/** Wysokość lampy stojącej nad spodem przy pochyleniu `tilt` (ramiona albo najwyższy punkt głowicy). */
export function headModelHeight(key: HeadModelKey, tilt: number): number {
  const M = HEAD_MODELS[key];
  const t = (Math.max(-90, Math.min(90, tilt)) * Math.PI) / 180;
  const head = Math.max(...M.head.sections.map(([x, , hh]) => x * Math.sin(t) + hh * Math.cos(t)));
  return M.pivot + Math.max(M.yoke.depth / 2, head);
}

/** Obrys lampy (do rzutu i ramki): szerokość przez jarzmo albo podstawę z uchwytami, głębokość, wysokość z głowicą w górę. */
export function headModelSize(key: HeadModelKey): { w: number; d: number; h: number } {
  const M = HEAD_MODELS[key];
  const outer = M.yoke.inner + M.yoke.arm;
  return { w: 2 * Math.max(outer, M.base.w / 2 + M.base.reach), d: Math.max(M.base.d, M.yoke.depth), h: headModelHeight(key, 90) };
}

/** Środki soczewek w płycie czoła (y, z względem osi) i promień soczewki. */
function headLenses(M: HeadModel): { pts: [number, number][]; r: number; pitch: number } {
  const F = M.face;
  if (F.rings && F.lensR) {
    const pts: [number, number][] = [];
    for (const [n, R] of F.rings) {
      for (let j = 0; j < n; j++) {
        const a = Math.PI / 2 + (j * 2 * Math.PI) / n;
        pts.push(R > 0 ? [R * Math.cos(a), R * Math.sin(a)] : [0, 0]);
      }
    }
    return { pts, r: F.lensR, pitch: 0 };
  }
  if (F.count <= 1) return { pts: [[0, 0]], r: F.plate * F.fill, pitch: 0 };
  const pts = hexPoints(F.count);
  const reach = Math.max(...pts.map(([a, b]) => Math.hypot(a, b)));
  const pitch = F.plate / (reach + F.fill);
  return { pts: pts.map(([a, b]): [number, number] => [a * pitch, b * pitch]), r: F.fill * pitch, pitch };
}

/** Sześciokąt (wierzchołki co 60° od 30° — ostrym końcem w górę) w płaszczyźnie x, środek (y, z). */
function hexUp(x: number, y: number, z: number, R: number): V3[] {
  return Array.from({ length: 6 }, (_, k): V3 => {
    const a = ((30 + 60 * k) * Math.PI) / 180;
    return [x, y + R * Math.cos(a), z + R * Math.sin(a)];
  });
}

/** Przekrój głowicy (zaokrąglony prostokąt w płaszczyźnie y–z na wysokości osi `z`): 4 × 9 punktów i normalne. */
function headRing(x: number, hw: number, hh: number, r: number, z: number): { pts: V3[]; ns: V3[] } {
  const pts: V3[] = [];
  const ns: V3[] = [];
  const corners: [number, number, number][] = [[hw - r, hh - r, 0], [-(hw - r), hh - r, 90], [-(hw - r), -(hh - r), 180], [hw - r, -(hh - r), 270]];
  for (const [cy, cz, a0] of corners) {
    for (let k = 0; k < 9; k++) {
      const t = ((a0 + (k * 90) / 8) * Math.PI) / 180;
      pts.push([x, cy + r * Math.cos(t), z + cz + r * Math.sin(t)]);
      ns.push([0, Math.cos(t), Math.sin(t)]);
    }
  }
  return { pts, ns };
}

/** Ramię jarzma w rzucie bocznym (x, z): prostokąt od poprzeczki do osi, góra zaokrąglona wokół osi pochylenia. */
function armProfile(M: HeadModel): [number, number][] {
  const r = M.yoke.depth / 2;
  const pts: [number, number][] = [[-r, M.yoke.plate[2]], [r, M.yoke.plate[2]]];
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI;
    pts.push([r * Math.cos(a), M.pivot + r * Math.sin(a)]);
  }
  return pts;
}

function headModelMesh(parts: Pieces, M: HeadModel, aim: FixtureAim) {
  const body = parts.of(FIXTURE.body);
  const yoke = parts.of(FIXTURE.yoke);
  const bezel = parts.of(FIXTURE.bezel);
  const glass = parts.of(FIXTURE.cells);
  const display = parts.of(FIXTURE.display);
  const steel = parts.of(FIXTURE.steel);
  const b = M.base;
  // Podstawa na stopkach; z przodu panel z wyświetlaczem i krzyżem przycisków, po bokach kratki i uchwyty.
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const at: V3 = [x * (b.d / 2 - b.cut - 0.012), y * (b.w / 2 - b.cut - 0.012), 0];
    bezel.frustum(at, [at[0], at[1], b.feet], b.foot, b.foot, 12, true);
  }
  body.prismZ(chamfered(b.d / 2, b.w / 2, b.cut), b.feet, b.h);
  yoke.prismZ(chamfered(b.d / 2 - 0.005, b.w / 2 - 0.005, b.cut), b.h, b.h + 0.004);
  const fx = b.d / 2;
  bezel.box(fx, fx + 0.002, -0.08, 0.065, b.feet + 0.2 * (b.h - b.feet), b.feet + 0.9 * (b.h - b.feet));
  const zMid = b.feet + 0.55 * (b.h - b.feet);
  display.box(fx + 0.002, fx + 0.0035, -0.065, -0.015, zMid - 0.022, zMid + 0.022);
  for (const [y, z] of [[0.03, zMid], [0.03, zMid + 0.016], [0.03, zMid - 0.016], [0.014, zMid], [0.046, zMid]]) {
    steel.box(fx + 0.002, fx + 0.005, y - 0.005, y + 0.005, z - 0.005, z + 0.005);
  }
  for (const side of [-1, 1]) {
    const ys = side * (b.w / 2);
    for (let i = 0; i < b.vents; i++) {
      const z = b.feet + 0.25 * (b.h - b.feet) + i * 0.012;
      bezel.box(-b.d / 2 + b.cut + 0.01, -0.03, Math.min(ys, ys + side * 0.002), Math.max(ys, ys + side * 0.002), z - 0.003, z + 0.003);
    }
    const zh = b.feet + 0.6 * (b.h - b.feet);
    const yo = side * (b.w / 2 + b.reach);
    if (b.handle === 'loop') {
      for (const x of [-0.075, 0.075]) bezel.beam([x, ys, zh], [x, yo, zh], 0.008, 0.01, [1, 0, 0]);
      bezel.beam([-0.083, yo, zh], [0.083, yo, zh], 0.008, 0.01, [0, 1, 0]);
    } else {
      bezel.box(-0.07, 0.03, Math.min(ys, yo), Math.max(ys, yo), zh - 0.012, zh + 0.012);
    }
  }
  // Obrotnica, poprzeczka i ramiona jarzma z pokrywami silników i kratkami — obracane o `pan` razem z głowicą.
  const k = M.yoke;
  const outer = k.inner + k.arm;
  const turned = parts.mark();
  steel.frustum([0, 0, k.plate[0]], [0, 0, k.plate[1]], k.turntable, k.turntable, 32, true);
  yoke.box(-k.depth / 2, k.depth / 2, -outer, outer, k.plate[1], k.plate[2]);
  const hubR = Math.max(...M.head.sections.map(([, hw]) => hw));
  for (const side of [-1, 1]) {
    const [a0, a1] = [side * k.inner, side * outer];
    slabY(yoke, armProfile(M), Math.min(a0, a1), Math.max(a0, a1));
    bezel.frustum([0, a1, M.pivot], [0, a1 + side * 0.003, M.pivot], k.cover, 0.92 * k.cover, 32, true);
    steel.disk([0, a1 + side * 0.0035, M.pivot], [0, side, 0], 0.012, 16);
    for (let i = 0; i < k.vents; i++) {
      const z = k.plate[2] + 0.025 + i * 0.012;
      if (z > M.pivot - k.cover - 0.01) break;
      bezel.box(-k.depth / 2 + 0.02, k.depth / 2 - 0.02, Math.min(a1, a1 + side * 0.002), Math.max(a1, a1 + side * 0.002), z - 0.003, z + 0.003);
    }
    yoke.frustum([0, side * (hubR - 0.004), M.pivot], [0, a0, M.pivot], 0.04, 0.04, 24, true);
  }
  // Głowica wzdłuż +x (przed pochyleniem): bryła z przekrojów, kratka wentylatora z tyłu, kratki na bokach, czoło.
  const z = M.pivot;
  const tilted = parts.mark();
  const S = M.head.sections;
  const rings = S.map(([x, hw, hh, r]) => headRing(x, hw, hh, r, z));
  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, c] = [rings[i], rings[i + 1]];
    for (let j = 0; j < a.pts.length; j++) {
      const j1 = (j + 1) % a.pts.length;
      body.tri(a.pts[j], a.pts[j1], c.pts[j1], a.ns[j], a.ns[j1], c.ns[j1]);
      body.tri(a.pts[j], c.pts[j1], c.pts[j], a.ns[j], c.ns[j1], c.ns[j]);
    }
  }
  const [x0, hw0, hh0] = S[0];
  body.flat(rings[0].pts, [-1, 0, 0]);
  const fan = 0.75 * Math.min(hw0, hh0);
  bezel.disk([x0 - 0.001, 0, z], [-1, 0, 0], fan, 32);
  for (const f of [0.35, 0.65]) yoke.annulus([x0 - 0.0015, 0, z], [-1, 0, 0], f * fan, f * fan + 0.004, 32);
  const [vx0, vx1, vn] = M.head.vents;
  for (let i = 0; i < vn; i++) {
    const dz = (i - (vn - 1) / 2) * 0.014;
    for (const side of [-1, 1]) {
      const y = side * hubR;
      bezel.box(vx0, vx1, Math.min(y - side * 0.001, y + side * 0.002), Math.max(y - side * 0.001, y + side * 0.002), z + dz - 0.0035, z + dz + 0.0035);
    }
  }
  // Czoło: pierścień od obrysu głowicy do płyty, wgłębienie, płyta z soczewkami.
  const F = M.face;
  const front = rings[rings.length - 1];
  const xf = S[S.length - 1][0];
  const rim = F.plate + 0.004;
  for (let j = 0; j < front.pts.length; j++) {
    const j1 = (j + 1) % front.pts.length;
    const at = (p: V3): V3 => {
      const a = Math.atan2(p[2] - z, p[1]);
      return [xf, rim * Math.cos(a), z + rim * Math.sin(a)];
    };
    bezel.flat([front.pts[j], front.pts[j1], at(front.pts[j1]), at(front.pts[j])], [1, 0, 0]);
  }
  const xp = xf - F.recess;
  bezel.frustum([xp, 0, z], [xf, 0, z], rim, rim, 48, false);
  bezel.disk([xp, 0, z], [1, 0, 0], rim, 48);
  const lens = headLenses(M);
  if (F.kind === 'hex') {
    const R = lens.pitch / Math.sqrt(3);
    const cell = 0.006;
    for (const [ly, lz] of lens.pts) {
      const outerHex = hexUp(xp + cell, ly, z + lz, 0.97 * R);
      const innerHex = hexUp(xp + cell, ly, z + lz, 0.8 * R);
      for (let q = 0; q < 6; q++) {
        const q1 = (q + 1) % 6;
        yoke.flat([innerHex[q], outerHex[q], outerHex[q1], innerHex[q1]], [1, 0, 0]);
        const t = ((60 + 60 * q) * Math.PI) / 180;
        const base0 = hexUp(xp, ly, z + lz, 0.8 * R);
        steel.flat([base0[q], base0[q1], innerHex[q1], innerHex[q]], [0, -Math.cos(t), -Math.sin(t)]);
      }
      glass.frustum([xp + 0.001, ly, z + lz], [xp + 0.001 + F.dome, ly, z + lz], 0.62 * R, 0.35 * R, 16, true);
    }
  } else {
    // Ringi między pierścieniami soczewek: wystające o 4 mm, 2,5 mm szerokości.
    for (const R of F.dividers ?? []) {
      const [r0, r1, t] = [R - 0.00125, R + 0.00125, 0.004];
      yoke.frustum([xp, 0, z], [xp + t, 0, z], r1, r1, 64, false);
      yoke.frustum([xp + t, 0, z], [xp, 0, z], r0, r0, 64, false);
      yoke.annulus([xp + t, 0, z], [1, 0, 0], r0, r1, 64);
    }
    for (const [ly, lz] of lens.pts) {
      yoke.annulus([xp + 0.0005, ly, z + lz], [1, 0, 0], lens.r, Math.min(lens.r * 1.12, lens.r + 0.006), 24);
      glass.frustum([xp, ly, z + lz], [xp + F.dome, ly, z + lz], lens.r, 0.55 * lens.r, F.kind === 'lens' ? 40 : 18, true);
    }
  }
  parts.rotateSince(tilted, [0, 0, z], [0, 1, 0], (-aim.tilt * Math.PI) / 180);
  parts.rotateSince(turned, [0, 0, 0], [0, 0, 1], (aim.pan * Math.PI) / 180);
}

/** Bryła lampy z opisu (u499); `mount` — 'hanging' (pod punktem montażu), 'standing' albo 'stand'. */
function headModelMeshes(key: HeadModelKey, mount: string, aim?: FixtureAim): MeyerMesh[] {
  const hanging = mount === 'hanging';
  const a = clampAim('moving_head', aim ?? defaultAim('moving_head'));
  const id = `fx:head:${key}:${hanging ? 'h' : 's'}:${Math.round(a.tilt * 10)}:${Math.round(a.pan * 10)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    headModelMesh(parts, HEAD_MODELS[key], a);
    return parts.done(hanging);
  });
}

/** Światło lampy z opisu (przed obrotem wiszącej): środek czoła i soczewki, pochylone i obrócone z głowicą. */
function headModelBeam(key: HeadModelKey, aim: FixtureAim): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  const M = HEAD_MODELS[key];
  const t = (-aim.tilt * Math.PI) / 180;
  const pan = (aim.pan * Math.PI) / 180;
  const pivot: V3 = [0, 0, M.pivot];
  const S = M.head.sections;
  const face = S[S.length - 1][0] - M.face.recess + M.face.dome;
  const place = (p: V3) => rotatePoint(rotatePoint(p, pivot, [0, 1, 0], t), [0, 0, 0], [0, 0, 1], pan);
  const lens = headLenses(M);
  return {
    origins: [place([face, 0, M.pivot])],
    dir: rotatePoint(rotatePoint([1, 0, 0], [0, 0, 0], [0, 1, 0], t), [0, 0, 0], [0, 0, 1], pan),
    cells: lens.pts.map(([ly, lz]) => place([face, ly, M.pivot + lz])),
    radius: lens.r,
    aperture: M.face.plate,
  };
}

// MARK: Portman P1 EVO i P2 EVO (u439)

/*
 * Lampy Portman — bryły z rysunków wymiarowych z instrukcji producenta (P1 EVO: 1002 × 842 × 168 mm, P2 EVO: 1687 × 189 mm,
 * podstawa 324 × 286 mm, przedłużka 181 mm, wierzch na podstawie 1894 mm), niezależnie od wymiarów karty:
 * - komórka (P1 i P2): obudowa sześciokątna wierzchołkami w bok (202 mm między wierzchołkami), ramka czoła, okno plastra
 *   (166 mm) cofnięte o 4 mm, soczewki plastra (kolumny co 23 mm), pośrodku pasek GLOW 108 × 18 mm, z tyłu radiator;
 * - P1: dwie obręcze z rury Ø 23 mm (oś obręczy r = 383,5 mm, przód i tył ±72 mm od osi obrotu) spięte 8 łącznikami (przy
 *   szprychach i przy osiach), 7 komórek (środkowa i 6 wokół co 235 mm) na 6 szprychach, z tyłu sześciokątna skrzynka
 *   elektroniki (314 mm) z wyświetlaczem OLED i przyciskami; jarzmo — dwa łuki z rury Ø 24 mm (r = 434,5 mm, ±59,5 mm) pod osią
 *   obrotu, piasty ze śrubą poprzeczną, tuleje i dźwignie zacisku, poprzeczki 42,4° od spodu i stopka z otworem 13 mm; oś obrotu
 *   446,5 mm nad spodem jarzma; pochylenie (`tilt`) obraca głowicę (obręcze, komórki, szprychy, skrzynkę) w jarzmie;
 * - P2: kręgosłup 52 × 52 mm, 6 komórek co 274,3 mm (pierwsza 178 mm od górnego końca) w 3 ramionach, z tyłu skrzynka
 *   elektroniki (185 × 305 mm) z przełącznikiem i przyciskami, 2 uchwyty montażowe (otwór 13 mm), zawiasy ramion z pokrętłami;
 *   stojąca — na podstawie z zestawu (płyta 7 mm, gniazdo do 49 mm) i przedłużce do 207 mm; bez pochylenia.
 * Te same liczby: `_portman_*` w `structures.py`, `SceneStructures.portman*` na Macu.
 */

/** Komórka Portman: promień obudowy, okno plastra, wnęka okna, bok siatki plastra, soczewka plastra, pasek GLOW (długość, szerokość). */
const PORTMAN_CELL = { R: 0.101, window: 0.083, recess: 0.004, pitch: 0.0153, hole: 0.0115, glow: [0.108, 0.018] } as const;

/** Portman P1 EVO (rysunek wymiarowy z instrukcji; y — od osi lampy, z — od osi obrotu, x — od środka głębokości 168 mm). */
const P1 = {
  pivot: 0.4465,
  ring: { r: 0.3835, tube: 0.0115, x: 0.072 },
  link: 0.009,
  linkAngles: [0, 60, 90, 120, 180, 240, 270, 300],
  yoke: { r: 0.4345, tube: 0.012, x: 0.0595 },
  hub: { r0: 0.403, r1: 0.446, half: 0.019, x: 0.0755 },
  bolt: 0.011,
  axle: 0.01,
  collar: { r1: 0.456, radius: 0.012 },
  lever: { r1: 0.491, end: 0.497, drop: 0.08 },
  brace: { angle: 42.4, tube: 0.0105 },
  foot: { half: 0.04, t: 0.006 },
  cells: { pitch: 0.235, x0: 0.019, x1: 0.066 },
  sink: { x0: -0.011, x1: 0.019, length: 0.131, width: 0.059 },
  box: { R: 0.157, x0: -0.06, x1: -0.013 },
  spoke: { r0: 0.1, half: 0.014, x0: -0.013, x1: 0.006 },
} as const;

/** Portman P2 EVO (rysunek wymiarowy z instrukcji; z — wzdłuż kręgosłupa od dolnego końca, x — od środka głębokości 189 mm). */
const P2 = {
  length: 1.687,
  lift: 0.207,
  spine: { half: 0.026, x0: -0.0225, x1: 0.0295 },
  cells: { first: 0.178, pitch: 0.2743, x0: 0.0255, x1: 0.0945 },
  sink: { x0: 0.0015, x1: 0.0255, half: 0.045, length: 0.113 },
  box: { half: 0.0925, length: 0.305, x0: -0.0875, x1: -0.0185 },
  bracket: { at: 0.453, half: 0.026, length: 0.068, x0: -0.0945, x1: -0.0225, hole: 0.0065 },
  hinge: { r: 0.04, x: -0.0025, y0: 0.026, y1: 0.034, rod: 0.005, reach: 0.095, ball: 0.011 },
  base: { t: 0.007, socket: 0.016, socketTop: 0.049, tube: 0.026 },
} as const;

/** Wysokość lampy Portman nad punktem montażu stojącej (u439): P2 na podstawie — 1894 mm, P1 — 842 mm; `null` — inna lampa. */
export function portmanHeight(model: PortmanModel | null | undefined, mount: string): number | null {
  if (model === 'p1') return P1.pivot + P1.ring.r + P1.ring.tube;
  if (model === 'p2') return P2.length + (mount === 'standing' ? P2.lift : 0);
  return null;
}

/** Wierzchołki sześciokąta (wierzchołki na ±y) o środku (y, z) i promieniu `R` w płaszczyźnie x. */
function hexAt(x: number, y: number, z: number, R: number): V3[] {
  return Array.from({ length: 6 }, (_, k): V3 => [x, y + R * Math.cos((k * Math.PI) / 3), z + R * Math.sin((k * Math.PI) / 3)]);
}

/** Graniastosłup sześciokątny wzdłuż x od `x0` do `x1`: ściany boczne na zewnątrz (albo do środka — wnęka okna), dno i czoło. */
function hexPrismX(piece: Piece, y: number, z: number, R: number, x0: number, x1: number, back: boolean, front: boolean, inward = false) {
  const a = hexAt(x0, y, z, R);
  const b = hexAt(x1, y, z, R);
  const sign = inward ? -1 : 1;
  for (let k = 0; k < 6; k++) {
    const k1 = (k + 1) % 6;
    const t = ((k + 0.5) * Math.PI) / 3;
    piece.flat([a[k], a[k1], b[k1], b[k]], [0, sign * Math.cos(t), sign * Math.sin(t)]);
  }
  if (back) piece.flat(a, [-1, 0, 0]);
  if (front) piece.flat(b, [1, 0, 0]);
}

/** Pierścień sześciokątny od `r0` do `r1` w płaszczyźnie x, przodem do +x — ramka czoła komórki. */
function hexRingX(piece: Piece, x: number, y: number, z: number, r0: number, r1: number) {
  const inner = hexAt(x, y, z, r0);
  const outer = hexAt(x, y, z, r1);
  for (let k = 0; k < 6; k++) {
    const k1 = (k + 1) % 6;
    piece.flat([inner[k], outer[k], outer[k1], inner[k1]], [1, 0, 0]);
  }
}

/**
 * Rura wygięta w łuk (obręcze i jarzmo P1): oś rury po okręgu `c` + R·(cos a·u + sin a·v) od `a0` do `a1` [rad], przekrój —
 * okrąg o promieniu `r`; gładkie normalne, bez den.
 */
function arcTube(piece: Piece, c: V3, u: V3, v: V3, R: number, r: number, a0: number, a1: number, segments: number, sides: number) {
  const w = cross(u, v);
  const rings: { p: V3[]; n: V3[] }[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = a0 + ((a1 - a0) * i) / segments;
    const e = add(scale(u, Math.cos(a)), scale(v, Math.sin(a)));
    const center = add(c, scale(e, R));
    const p: V3[] = [];
    const n: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      const d = sub(scale(e, Math.cos(t)), scale(w, Math.sin(t)));
      p.push(add(center, scale(d, r)));
      n.push(d);
    }
    rings.push({ p, n });
  }
  for (let i = 0; i < segments; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      piece.tri(A.p[k], A.p[k1], B.p[k1], A.n[k], A.n[k1], B.n[k1]);
      piece.tri(A.p[k], B.p[k1], B.p[k], A.n[k], B.n[k1], B.n[k]);
    }
  }
}

/**
 * Środki soczewek plastra względem środka komórki: kolumny co 1,5 boku siatki, co druga przesunięta o pół rzędu; soczewki co najmniej
 * w połowie w oknie (resztę chowa ramka czoła) — 31 w komórce.
 */
const PORTMAN_HONEY: [number, number][] = (() => {
  const c = PORTMAN_CELL;
  const s = Math.sqrt(3) / 2;
  const limit = (c.window - c.hole / 2) * s;
  const out: [number, number][] = [];
  for (let i = -6; i <= 6; i++) {
    for (let j = -6; j <= 6; j++) {
      const y = 1.5 * c.pitch * i;
      const z = Math.sqrt(3) * c.pitch * (j + (Math.abs(i) % 2) / 2);
      if (Math.abs(z) <= limit + 1e-9 && Math.abs(s * y + z / 2) <= limit + 1e-9 && Math.abs(s * y - z / 2) <= limit + 1e-9) out.push([y, z]);
    }
  }
  return out;
})();

/** Komórka Portman w (y, z): obudowa od `x0` do czoła `x1`, ramka, wnęka okna, tło i soczewki plastra, pasek GLOW wzdłuż `axis` (y, z). */
function portmanCell(parts: Pieces, y: number, z: number, x0: number, x1: number, axis: readonly [number, number]) {
  const c = PORTMAN_CELL;
  const bezel = parts.of(PORTMAN.bezel);
  const xw = x1 - c.recess;
  hexPrismX(parts.of(PORTMAN.pod), y, z, c.R, x0, x1, true, false);
  hexRingX(bezel, x1, y, z, c.window, c.R);
  hexPrismX(bezel, y, z, c.window, xw, x1, false, false, true);
  parts.of(PORTMAN.grid).flat(hexAt(xw, y, z, c.window), [1, 0, 0]);
  const honey = parts.of(PORTMAN.honey);
  for (const [dy, dz] of PORTMAN_HONEY) honey.flat(hexAt(xw + 0.0005, y + dy, z + dz, c.hole), [1, 0, 0]);
  const [ay, az] = axis;
  const half = c.glow[0] / 2;
  const xg = xw + 0.0025;
  parts.of(PORTMAN.filament).beam([xg, y - ay * half, z - az * half], [xg, y + ay * half, z + az * half], 0.0015, c.glow[1] / 2, [1, 0, 0]);
}

/** Komórki P1 EVO względem osi obrotu: (y, z) środka i kierunek paska GLOW — środkowa pionowo, 6 wokół co 60° promieniście. */
function portmanP1Cells(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [[0, 0, 0, 1]];
  for (let k = 0; k < 6; k++) {
    const t = (k * Math.PI) / 3;
    out.push([P1.cells.pitch * Math.sin(t), P1.cells.pitch * Math.cos(t), Math.sin(t), Math.cos(t)]);
  }
  return out;
}

/** Portman P1 EVO stojąca (spód jarzma w z = 0): jarzmo nieruchome, głowica pochylona o `tilt` (front nad poziom) wokół osi piast. */
function portmanP1(parts: Pieces, tilt: number) {
  const p = P1;
  const zp = p.pivot;
  const frame = parts.of(PORTMAN.frame);
  const knob = parts.of(PORTMAN.knob);
  const steel = parts.of(PORTMAN.steel);
  const x: V3 = [1, 0, 0];
  // Jarzmo: dwa łuki pod osią obrotu, piasty ze śrubą poprzeczną, tuleje i dźwignie zacisku.
  for (const xl of [-p.yoke.x, p.yoke.x]) arcTube(frame, [xl, 0, zp], [0, 1, 0], [0, 0, 1], p.yoke.r, p.yoke.tube, Math.PI, 2 * Math.PI, 24, 12);
  for (const side of [-1, 1]) {
    const y0 = side * p.hub.r0;
    const y1 = side * p.hub.r1;
    frame.box(-p.hub.x, p.hub.x, Math.min(y0, y1), Math.max(y0, y1), zp - p.hub.half, zp + p.hub.half);
    const yb = (side * (p.hub.r0 + p.hub.r1)) / 2;
    steel.frustum([-p.hub.x - 0.003, yb, zp], [p.hub.x + 0.003, yb, zp], p.bolt, p.bolt, 16, true);
    knob.frustum([0, y1, zp], [0, side * p.collar.r1, zp], p.collar.radius, p.collar.radius, 16, true);
    const l0 = side * p.collar.r1;
    const l1 = side * p.lever.r1;
    knob.box(-0.01, 0.01, Math.min(l0, l1), Math.max(l0, l1), zp - 0.01, zp + 0.01);
    knob.beam([0, side * (p.lever.r1 - 0.002), zp], [0, side * p.lever.end, zp - p.lever.drop], 0.008, 0.005, x);
  }
  // Poprzeczki jarzma i stopka z otworem 13 mm na spodzie (sworzeń statywu, obejma albo śruba).
  const b = (p.brace.angle * Math.PI) / 180;
  for (const side of [-1, 1]) {
    const yb = side * p.yoke.r * Math.sin(b);
    const zb = zp - p.yoke.r * Math.cos(b);
    frame.frustum([-p.yoke.x, yb, zb], [p.yoke.x, yb, zb], p.brace.tube, p.brace.tube, 12, false);
  }
  const bottom = zp - p.yoke.r - p.yoke.tube;
  frame.box(-p.yoke.x, p.yoke.x, -p.foot.half, p.foot.half, bottom, bottom + p.foot.t);
  // Głowica: obręcze z łącznikami i osiami, szprychy, skrzynka elektroniki, 7 komórek z radiatorami.
  const head = parts.mark();
  for (const xr of [-p.ring.x, p.ring.x]) arcTube(frame, [xr, 0, zp], [0, 1, 0], [0, 0, 1], p.ring.r, p.ring.tube, 0, 2 * Math.PI, 48, 12);
  for (const deg of p.linkAngles) {
    const t = (deg * Math.PI) / 180;
    const yl = p.ring.r * Math.sin(t);
    const zl = zp + p.ring.r * Math.cos(t);
    frame.frustum([-p.ring.x, yl, zl], [p.ring.x, yl, zl], p.link, p.link, 12, false);
  }
  for (const side of [-1, 1]) frame.frustum([0, side * p.ring.r, zp], [0, side * p.hub.r0, zp], p.axle, p.axle, 12, true);
  const xs = (p.spoke.x0 + p.spoke.x1) / 2;
  for (let k = 0; k < 6; k++) {
    const t = (k * Math.PI) / 3;
    const dy = Math.sin(t);
    const dz = Math.cos(t);
    const r0 = p.spoke.r0;
    frame.beam([xs, dy * r0, zp + dz * r0], [xs, dy * p.ring.r, zp + dz * p.ring.r], (p.spoke.x1 - p.spoke.x0) / 2, p.spoke.half, x);
  }
  const pod = parts.of(PORTMAN.pod);
  hexPrismX(pod, 0, zp, p.box.R, p.box.x0, p.box.x1, true, true);
  parts.of(PORTMAN.display).box(p.box.x0 - 0.0015, p.box.x0, -0.03, 0.03, zp + 0.0245, zp + 0.0535);
  for (const yb of [-0.027, -0.009, 0.009, 0.027]) steel.box(p.box.x0 - 0.002, p.box.x0, yb - 0.006, yb + 0.006, zp + 0.004, zp + 0.016);
  const xk = (p.sink.x0 + p.sink.x1) / 2;
  for (const [cy, cz, ay, az] of portmanP1Cells()) {
    const half = p.sink.length / 2;
    const zc = zp + cz;
    pod.beam([xk, cy - ay * half, zc - az * half], [xk, cy + ay * half, zc + az * half], (p.sink.x1 - p.sink.x0) / 2, p.sink.width / 2, x);
    portmanCell(parts, cy, zp + cz, p.cells.x0, p.cells.x1, [ay, az]);
  }
  parts.rotateSince(head, [0, 0, zp], [0, 1, 0], (-tilt * Math.PI) / 180);
}

/** Środki komórek P2 EVO (z) przy dolnym końcu kręgosłupa w `z0`: od górnej, co 274,3 mm. */
const portmanP2Cell = (z0: number, k: number) => z0 + P2.length - P2.cells.first - k * P2.cells.pitch;

/** Portman P2 EVO pionowo, dolny koniec kręgosłupa w z = 0 albo (`base`) na podstawie z przedłużką. */
function portmanP2(parts: Pieces, base: boolean) {
  const p = P2;
  const z0 = base ? p.lift : 0;
  const frame = parts.of(PORTMAN.frame);
  const pod = parts.of(PORTMAN.pod);
  const steel = parts.of(PORTMAN.steel);
  const knob = parts.of(PORTMAN.knob);
  frame.box(p.spine.x0, p.spine.x1, -p.spine.half, p.spine.half, z0, z0 + p.length);
  for (let k = 0; k < 6; k++) {
    const z = portmanP2Cell(z0, k);
    pod.box(p.sink.x0, p.sink.x1, -p.sink.half, p.sink.half, z - p.sink.length / 2, z + p.sink.length / 2);
    portmanCell(parts, 0, z, p.cells.x0, p.cells.x1, [0, 1]);
  }
  // Środkowe ramię: skrzynka elektroniki z przełącznikiem i 4 przyciskami.
  const mid = portmanP2Cell(z0, 2.5);
  pod.box(p.box.x0, p.box.x1, -p.box.half, p.box.half, mid - p.box.length / 2, mid + p.box.length / 2);
  for (const yb of [-0.0315, -0.0105, 0.0105, 0.0315]) {
    steel.box(p.box.x0 - 0.002, p.box.x0, yb - 0.0055, yb + 0.0055, mid - 0.0105, mid + 0.0005);
  }
  knob.box(p.box.x0 - 0.003, p.box.x0, 0.056, 0.068, mid - 0.01, mid + 0.01);
  // Uchwyty montażowe na tyle (otwór 13 mm).
  const grid = parts.of(PORTMAN.grid);
  for (const s of [-1, 1]) {
    const z = mid + s * p.bracket.at;
    frame.box(p.bracket.x0, p.bracket.x1, -p.bracket.half, p.bracket.half, z - p.bracket.length / 2, z + p.bracket.length / 2);
    grid.disk([p.bracket.x0 - 0.0005, 0, z], [-1, 0, 0], p.bracket.hole, 16);
  }
  // Zawiasy ramion (tarcze po obu stronach kręgosłupa) z pokrętłem blokady: górny — w prawo patrząc od tyłu, dolny — w lewo.
  for (const s of [1, -1]) {
    const z = mid + s * p.cells.pitch;
    for (const side of [-1, 1]) {
      frame.frustum([p.hinge.x, side * p.hinge.y0, z], [p.hinge.x, side * p.hinge.y1, z], p.hinge.r, p.hinge.r, 24, true);
    }
    const side = s > 0 ? -1 : 1;
    knob.frustum([p.hinge.x, side * p.hinge.y1, z], [p.hinge.x, side * p.hinge.reach, z], p.hinge.rod, p.hinge.rod, 10, true);
    knob.sphere([p.hinge.x, side * (p.hinge.reach + p.hinge.ball / 2), z], [0, 1, 0], p.hinge.ball, 6, 12);
  }
  if (!base) return;
  // Podstawa z zestawu (324 × 286 mm, płyta 7 mm: belka z zaokrąglonymi końcami z tyłu, szyjka, trapez z przodu), gniazdo
  // do 49 mm i przedłużka do dolnego końca kręgosłupa; gniazdo w osi kręgosłupa.
  const b = p.base;
  const xs = (p.spine.x0 + p.spine.x1) / 2;
  const pill: [number, number][] = [];
  for (let k = 0; k <= 8; k++) {
    const t = (k / 8) * Math.PI;
    pill.push([xs - 0.12 + 0.023 * Math.cos(t), 0.139 + 0.023 * Math.sin(t)]);
  }
  for (let k = 0; k <= 8; k++) {
    const t = Math.PI + (k / 8) * Math.PI;
    pill.push([xs - 0.12 + 0.023 * Math.cos(t), -0.139 + 0.023 * Math.sin(t)]);
  }
  frame.prismZ(pill, 0, b.t);
  frame.prismZ([[xs - 0.1, -0.057], [xs - 0.08, -0.057], [xs - 0.08, 0.057], [xs - 0.1, 0.057]], 0, b.t);
  frame.prismZ([
    [xs - 0.083, -0.062], [xs + 0.125, -0.162], [xs + 0.143, -0.144], [xs + 0.143, 0.144], [xs + 0.125, 0.162], [xs - 0.083, 0.062],
  ], 0, b.t);
  frame.frustum([xs, 0, b.t], [xs, 0, b.socketTop], b.socket, b.socket, 16, true);
  frame.box(xs - b.tube, xs + b.tube, -b.tube, b.tube, b.socketTop, z0);
}

/** Bryła lampy Portman (u439, z rysunków producenta); `mount` — 'hanging', 'standing' (P2 — na podstawie) albo 'stand' (statyw). */
function portmanMeshes(model: PortmanModel, mount: string, aim?: FixtureAim): MeyerMesh[] {
  const hanging = mount === 'hanging';
  const base = model === 'p2' && mount === 'standing';
  const tilt = model === 'p1' ? clampAim('retro', aim ?? defaultAim('retro')).tilt : 0;
  const id = `fx:portman:${model}:${hanging ? 'h' : base ? 'b' : 's'}:${Math.round(tilt * 10)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (model === 'p1') portmanP1(parts, tilt);
    else portmanP2(parts, base);
    return parts.done(hanging);
  });
}

/**
 * Światło lampy Portman (przed obrotem wiszącej): P1 — środek czoła i 7 komórek pochylonych z głowicą; P2 — 3 punkty świecenia
 * (środki ramion) i 6 komórek, przodem do przodu.
 */
function portmanBeam(
  model: PortmanModel, mount: string, tilt: number,
): { origins: V3[]; dir: V3; cells: V3[]; radius: number; aperture: number } {
  if (model === 'p1') {
    const zp = P1.pivot;
    const t = (-tilt * Math.PI) / 180;
    const pivot: V3 = [0, 0, zp];
    const y: V3 = [0, 1, 0];
    return {
      origins: [rotatePoint([P1.cells.x1 + 0.004, 0, zp], pivot, y, t)],
      dir: rotatePoint([1, 0, 0], [0, 0, 0], y, t),
      cells: portmanP1Cells().map(([cy, cz]) => rotatePoint([P1.cells.x1, cy, zp + cz], pivot, y, t)),
      radius: 0.07,
      aperture: 0.3,
    };
  }
  const z0 = mount === 'standing' ? P2.lift : 0;
  return {
    origins: [0, 1, 2].map((j): V3 => [P2.cells.x1 + 0.004, 0, portmanP2Cell(z0, 2 * j + 0.5)]),
    dir: [1, 0, 0],
    cells: [0, 1, 2, 3, 4, 5].map((k): V3 => [P2.cells.x1, 0, portmanP2Cell(z0, k)]),
    radius: 0.07,
    aperture: 0.2,
  };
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
 * wokół osi x): punkty świecenia (`origins` — środek przodu; belka LED dłuższa niż ok. 0,5 m — kilka odcinków wzdłuż belki, u414;
 * Portman P2 — środki 3 ramion, u439), kierunek świecenia, promień przodu (początek snopa), środki soczewek / komórek (poświata)
 * i ich promień. `mount` jak w `fixtureMeshes`; `wall` (u534) — ściana z paneli Matrix bez pałąków (`matrixWallBeam`).
 */
export function fixtureBeam(
  type: string, look: FixtureLook, mount: string, w: number, d: number, h: number, aim?: FixtureAim, spec?: FixtureSpec,
  wall: MatrixWall | null = null,
) {
  // Ściana z paneli Matrix bez pałąków (u534): od razu w układzie elementu (wisząca — wierzch na wysokości elementu).
  if (fixtureKind(type) === 'retro' && spec?.matrix && wall) {
    const b = matrixWallBeam(wall, mount);
    return { ...b, origin: b.origins[0] };
  }
  const W = Math.max(0.05, w);
  const D = Math.max(0.05, d);
  const Hh = Math.max(0.05, h);
  const kind = fixtureKind(type);
  const a = clampAim(kind, aim ?? defaultAim(kind));
  const cellsSpec = kind === 'moving_head' ? null : spec?.cells ?? null;
  const portman = kind === 'retro' ? spec?.portman ?? null : null;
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
  } else if (kind === 'moving_head' && spec?.bsw) {
    // Stairville BSW-350 LED (u498): soczewka Ø 150 mm w czole głowicy z rysunku producenta.
    const b = bswBeam(a);
    origins = b.origins;
    dir = b.dir;
    cells = b.cells;
    radius = b.radius;
    aperture = b.aperture;
  } else if (kind === 'moving_head' && (spec?.beeEye || spec?.head)) {
    // Claypaky A.leda B-EYE K10 (u470) i głowy ruchome z opisu (u499): czoło i soczewki z bryły.
    const b = spec.head ? headModelBeam(spec.head, a) : beeEyeBeam(a);
    origins = b.origins;
    dir = b.dir;
    cells = b.cells;
    radius = b.radius;
    aperture = b.aperture;
  } else if (portman) {
    // Portman P1 / P2 EVO (u439): czoła komórek z rysunków producenta.
    const b = portmanBeam(portman, mount, a.tilt);
    origins = b.origins;
    dir = b.dir;
    cells = b.cells;
    radius = b.radius;
    aperture = b.aperture;
  } else if (kind === 'retro' && spec?.matrix) {
    // Cameo Matrix Panel 3 WW (u532): diody w odbłyśnikach Ø 90 mm z rysunku producenta.
    const b = matrixBeam(a);
    origins = b.origins;
    dir = b.dir;
    cells = b.cells;
    radius = b.radius;
    aperture = b.aperture;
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
  } else if (kind === 'gobo' && spec?.revue) {
    // Stairville RevueLED 150 Profile (u531): soczewka Ø 132 mm w otworze ramki filtra z instrukcji i zdjęć producenta.
    const b = revueBeam(a);
    origins = b.origins;
    dir = b.dir;
    cells = b.cells;
    radius = b.radius;
    aperture = b.aperture;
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
    const face = f.top + 2 * BAR_LENS.rise;
    // Belka pionowo (u533): układ jak w `barMesh` — z leżącej z → x, x → y, y → z.
    const upright = barUprightOf(mount);
    const lift = (upright === 'stand' ? -1 : 1) * (W / 2 + BAR_KNOB);
    const at = (p: V3): V3 => (upright ? [p[2] - f.pivot[2], p[0], p[1] + lift] : p);
    const pivot = at(f.pivot);
    const axis: V3 = upright ? [0, 0, 1] : [0, 1, 0];
    origins = Array.from({ length: f.segments }, (_, k) => rotatePoint(at([0, -W / 2 + (k + 0.5) * length, face]), pivot, axis, t));
    dir = upright ? [Math.cos(t), Math.sin(t), 0] : [Math.sin(t), 0, Math.cos(t)];
    cells = f.centers.map((y) => rotatePoint(at([0, y, face]), pivot, axis, t));
    radius = f.lens;
    aperture = Math.min(length / 2, 0.2);
  } else {
    const style = look;
    const { rh, lh, zt } = movingHeadFrame(style, W, D, Hh);
    const axis = headAxis(a.tilt);
    const rim = add(add([0, 0, zt], scale(axis, lh / 2)), scale(axis, 0.01));
    const head = headCells(style, rim, axis, rh, headLeds(style, spec));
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
