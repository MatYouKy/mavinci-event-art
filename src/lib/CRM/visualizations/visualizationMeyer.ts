/*
 * Meyer Sound w wizualizacjach (`docs/wizualizator.md` → „Meyer Sound — bryły i olinowanie”): bryły LINA, 900-LFC i ramy
 * MG-MINA/LINA/750-LFC z rysunków wymiarowych producenta oraz olinowanie QuickFly (GuideALinks) — grono podwieszone pod ramą
 * i stos na ramie (groundstack) z kątami jak na łącznikach; 900-LFC — stos na wózku MCF-900 i grono pod ramą MG-LEOPARD/900.
 * Wspólne dla edytora CRM (`visualizationSolids.ts`) i serwera (`cadScene` w `visualizationScene.ts`); Mac — te same reguły
 * w `Visualizations/VisualizationMeyer.swift`, wizualizator (cad-service) — `mavinci_cad/meyer.py`. Bez importów w czasie
 * działania — plik działa w przeglądarce i na serwerze. Wygląd brył: modele z plików CAD Meyer Sound (GLB, „Meyer Sound —
 * modele z plików CAD”) wczytywane w przeglądarce przez `visualizationMeyerCad.ts`; do tego czasu — bryły z rysunków.
 *
 * Źródła (docs.meyersound.com): LINA — karta katalogowa (515 × 213 × 389 mm, korpus 471 mm, profil boczny zwężony o 10°,
 * tył 149 mm, środek ciężkości 193 mm za frontem), instrukcja obsługi (przedni GuideALink — oś obrotu między skrzyniami,
 * tylny — kąty 0; 0,5; 1–11°; rama „Maximum Downtilt” — górna LINA 0° i −5°, „Maximum Uptilt” — −5° i −10°; groundstack
 * na ramie — etykiety tylnego łącznika 0–11 = −5°…+6°, najwyżej 6 skrzyń) i instrukcja ramy MG-MINA/LINA/750-LFC
 * (PN 05.207.101.02: 610 × 524 × 76 mm, 15,74 kg, 11 otworów środkowych co 51 mm, do 16 LINA przy 5:1); 900-LFC — karta
 * katalogowa (698 × 621 × 632 mm, korpus 622 mm, 61,7 kg bez olinowania, gniazdo statywu Ø35/Ø38 mm). Położenia sworzni
 * i łączników zmierzone na rysunkach w skali (±1 mm); skok skrzyń 0,22 m i punkt ramy 0,04 m nad górną skrzynią —
 * z MAPP 3D 1.26.1 (`cad-service/mavinci_cad/arrays.py`).
 *
 * Układ skrzyni: środek bryły w (0, 0, 0), x — w przód, y — w lewo, z — w górę [m]. Układ elementu jak w edytorze: x — w przód
 * (kierunek elementu), z — w górę od `item.z`. Kąty skrzyń: dodatnie — przód w dół (jak pochylenie elementu); w opisach dla
 * ludzi jak u Meyer Sound: downtilt ze znakiem minus.
 */

import type { SceneCatalogEntry, SceneItem } from './visualizationScene';

export type MeyerModel = 'LINA' | '900-LFC';
export type MeyerGridOrientation = 'down' | 'up';
/** Rama grona: MG-MINA/LINA (LINA) albo MG-LEOPARD/900 (900-LFC). */
export type MeyerGridModel = 'MG-MINA/LINA' | 'MG-LEOPARD/900';
/** Siatki brył: skrzynie, rama MG-MINA/LINA (`grid`), rama MG-LEOPARD/900 (`grid-900`), wózek MCF-900 (`caster-900`)
 * i olinowanie MRK-900 900-LFC (`rig-900`: łączniki GuideALinks i sworznie, w układzie skrzyni). */
export type MeyerMeshKind = MeyerModel | 'grid' | 'grid-900' | 'caster-900' | 'rig-900';
type V3 = [number, number, number];
type P2 = [number, number];

export interface MeyerCabinet {
  model: MeyerModel;
  /** Głębokość z maskownicą, szerokość korpusu, szerokość z olinowaniem lub uchwytami, wysokość [m]. */
  depth: number;
  width: number;
  overall: number;
  height: number;
  weight: number;
}

export const MEYER_CABINETS: Record<MeyerModel, MeyerCabinet> = {
  LINA: { model: 'LINA', depth: 0.389, width: 0.471, overall: 0.515, height: 0.213, weight: 19.5 },
  '900-LFC': { model: '900-LFC', depth: 0.632, width: 0.622, overall: 0.698, height: 0.621, weight: 61.7 },
};

/** Rama MG-MINA/LINA/750-LFC (PN 40.207.101.01). */
export const MEYER_GRID = { label: 'MG-MINA/LINA', length: 0.61, width: 0.524, height: 0.076, weight: 15.74 };

/** Kąty między LINA na tylnym GuideALinku [°] (te same etykiety ma łącznik przy groundstacku na ramie). */
export const LINA_SPLAYS = [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
/** Kąt górnej LINA pod ramą [°, + w dół] dla orientacji ramy. */
export const LINA_GRID_TOP: Record<MeyerGridOrientation, number[]> = { down: [0, 5], up: [5, 10] };
/** Orientacja ramy grona podwieszonego: nazwa, nazwa krótka (wiersz ramy przy rysunku grona — „Rama: downtilt”) i opis. */
export const LINA_GRID_ORIENTATIONS: { value: MeyerGridOrientation; label: string; short: string; hint: string }[] = [
  { value: 'down', label: 'Maksymalny downtilt', short: 'downtilt', hint: 'łączniki ramy nad przodem skrzyń, rama wystaje do tyłu' },
  { value: 'up', label: 'Maksymalny uptilt', short: 'uptilt', hint: 'łączniki ramy nad tyłem skrzyń, rama wystaje do przodu' },
];
/** Najwięcej LINA: podwieszonych na ramie (5:1) i w stosie na ramie (instrukcja LINA). */
export const LINA_FLOWN_MAX = 16;
export const LINA_GROUND_MAX = 6;
/** Etykieta tylnego łącznika dolnej LINA na ramie (groundstack) dla 0° — etykieta 0 = −5°, 11 = +6°. */
export const LINA_BASE_LEVEL = 5;

// MARK: Wymiary z rysunków (m)

/** LINA: profil boczny — przód pełnej wysokości na 23 mm, dalej zwężenie o 5° z góry i z dołu; tył 149 mm. */
const L = {
  hd: 0.1945, hh: 0.1065, hw: 0.2355, taper: 0.1715, slope: 0.032 / 0.366, pitch: 0.22,
  /** Sworznie GuideALinks: przednie 27 mm za frontem, 17,5 mm od góry i dołu; tylne 52,5 mm przed tyłem, 16,5 mm od krawędzi. */
  frontX: 0.1675, frontZ: 0.089, rearX: -0.142, rearZ: 0.0626,
  /** Łączniki w kanale olinowania między korpusem a płytą boczną (plik CAD Meyer: 227–233 mm od osi skrzyni). */
  linkY: 0.23,
  /** Szczelina między skrzyniami przy 0° (skok 0,22 m − 0,213 m) — też nad ramą w groundstacku. */
  gap: 0.007,
};
/** Rama: łącznik przy końcu ramy — oś 57 mm od końca i 14,4 mm nad spodem, sworznie łącznika co 39,4 mm; łącznik środkowy
 * 309,5 mm dalej (sworznie co 67 mm). Groundstack: przedni otwór 50,7 mm od końca ramy, tylny 311,7 mm za nim. */
const G = {
  end: 0.057, back: 0.553, up: 0.0144, top: 0.0616, half: 0.262, inner: 0.2395,
  endLink: 0.0394, middle: 0.3095, stackFront: 0.0507, stackSpan: 0.3117,
};
/** 900-LFC z pliku CAD Meyer Sound (900-LFC_3D): rama MG-LEOPARD/900 nad górną skrzynią i wózek MCF-900 pod dolną — obrys w układzie
 * tej skrzyni [m] (położenie jak w złożeniu z pliku); wózek podnosi spód dolnej skrzyni o `casterLift` nad podłoże; MCF-900 przewozi
 * najwyżej dwie skrzynie. */
const LFC = {
  grid: { x0: -0.4555, x1: 0.3965, z0: 0.3144, z1: 0.3906, half: 0.3381 },
  caster: { x0: -0.3537, x1: 0.3535, z0: -0.4685, z1: -0.2763, half: 0.3781 },
  casterLift: 0.158,
  casterMax: 2,
};

const COLORS = {
  body: '#2a2c30', grille: '#141517', rig: '#4a4e55', grid: '#33363c', pin: '#a9aeb5', amp: '#3b3e44', handle: '#8c929a', hole: '#0e0f11',
};

// MARK: Model z katalogu

/** Model Meyer Sound z katalogu wizualizatora (`mapp.model`); `null` — inny głośnik. */
export function meyerModel(entry: Pick<SceneCatalogEntry, 'mapp'> | null | undefined): MeyerModel | null {
  const raw = String(entry?.mapp?.model ?? '').trim().toUpperCase().replace(/\s+/g, '-');
  if (raw === 'LINA') return 'LINA';
  if (raw === '900-LFC') return '900-LFC';
  return null;
}

/** Rama do gron z katalogu to MG-MINA/LINA (w MAPP 3D „MG-MINA forward”). */
export function meyerHasGrid(entry: Pick<SceneCatalogEntry, 'mapp'> | null | undefined): boolean {
  return /^MG-MINA/i.test(String(entry?.mapp?.array_frame ?? '').trim());
}

/** Rama MG-LEOPARD/900 w katalogu 900-LFC („Rama do gron w MAPP 3D” zaczyna się od MG-LEOPARD). */
export function meyerHasLfcGrid(entry: Pick<SceneCatalogEntry, 'mapp'> | null | undefined): boolean {
  return /^MG-LEOPARD/i.test(String(entry?.mapp?.array_frame ?? '').trim());
}

// MARK: Siatki brył

export interface MeyerMesh {
  /** Klucz siatki — ta sama siatka w wielu skrzyniach (instancje w edytorze). */
  key: string;
  color: string;
  positions: Float32Array;
  normals: Float32Array;
  min: V3;
  max: V3;
}

class Mesh {
  pos: number[] = [];
  nrm: number[] = [];

  /** Wielokąt płaski (wypukły) z normalną na zewnątrz — kierunek obiegu poprawiany według `outward`. */
  face(points: V3[], outward: V3) {
    let n: V3 = [0, 0, 0];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
    }
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-12) return;
    n = [n[0] / len, n[1] / len, n[2] / len];
    const pts = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0 ? [...points].reverse() : points;
    if (pts !== points) n = [-n[0], -n[1], -n[2]];
    for (let i = 1; i + 1 < pts.length; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) {
        this.pos.push(p[0], p[1], p[2]);
        this.nrm.push(n[0], n[1], n[2]);
      }
    }
  }

  /** Prostopadłościan [x0, x1] × [y0, y1] × [z0, z1]. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    this.prism([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0, y1);
  }

  /** Bryła z wypukłego wielokąta w płaszczyźnie x–z, wyciągnięta od y0 do y1. */
  prism(profile: P2[], y0: number, y1: number) {
    const cx = profile.reduce((s, p) => s + p[0], 0) / profile.length;
    const cz = profile.reduce((s, p) => s + p[1], 0) / profile.length;
    for (let i = 0; i < profile.length; i++) {
      const [ax, az] = profile[i];
      const [bx, bz] = profile[(i + 1) % profile.length];
      this.face([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [(ax + bx) / 2 - cx, 0, (az + bz) / 2 - cz]);
    }
    this.face(profile.map(([x, z]): V3 => [x, y0, z]), [0, -1, 0]);
    this.face(profile.map(([x, z]): V3 => [x, y1, z]), [0, 1, 0]);
  }

  /** Walec od p0 do p1 o promieniu r. */
  cylinder(p0: V3, p1: V3, r: number, segments = 12) {
    const axis: V3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < 1e-9) return;
    const w: V3 = [axis[0] / len, axis[1] / len, axis[2] / len];
    const helper: V3 = Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u0: V3 = [w[1] * helper[2] - w[2] * helper[1], w[2] * helper[0] - w[0] * helper[2], w[0] * helper[1] - w[1] * helper[0]];
    const ul = Math.hypot(u0[0], u0[1], u0[2]);
    const u: V3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul];
    const v: V3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const ring = (p: V3): V3[] => Array.from({ length: segments }, (_, k) => {
      const t = (k / segments) * Math.PI * 2;
      const c = Math.cos(t) * r;
      const s = Math.sin(t) * r;
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s];
    });
    const a = ring(p0);
    const b = ring(p1);
    for (let k = 0; k < segments; k++) {
      const k1 = (k + 1) % segments;
      const t = ((k + 0.5) / segments) * Math.PI * 2;
      this.face([a[k], a[k1], b[k1], b[k]], [u[0] * Math.cos(t) + v[0] * Math.sin(t), u[1] * Math.cos(t) + v[1] * Math.sin(t), u[2] * Math.cos(t) + v[2] * Math.sin(t)]);
    }
    this.face(a, [-w[0], -w[1], -w[2]]);
    this.face(b, w);
  }
}

/** Części jednej bryły według koloru (każda część — jedna siatka). */
class Parts {
  private meshes = new Map<string, Mesh>();
  constructor(private prefix: string) {}
  of(color: string): Mesh {
    const found = this.meshes.get(color);
    if (found) return found;
    const mesh = new Mesh();
    this.meshes.set(color, mesh);
    return mesh;
  }
  done(): MeyerMesh[] {
    return Array.from(this.meshes.entries()).filter(([, m]) => m.pos.length).map(([color, m], i) => {
      const min: V3 = [Infinity, Infinity, Infinity];
      const max: V3 = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < m.pos.length; k += 3) {
        for (let d = 0; d < 3; d++) {
          min[d] = Math.min(min[d], m.pos[k + d]);
          max[d] = Math.max(max[d], m.pos[k + d]);
        }
      }
      return { key: `${this.prefix}:${i}`, color, positions: new Float32Array(m.pos), normals: new Float32Array(m.nrm), min, max };
    });
  }
}

/** Górna krawędź profilu LINA w punkcie x (dolna — symetrycznie). */
const linaTop = (x: number) => (x >= L.taper ? L.hh : L.hh - (L.taper - x) * L.slope);

function linaMeshes(): MeyerMesh[] {
  const parts = new Parts('meyer:LINA');
  const front = 0.1915;
  const rear = -0.1825;
  const profile = (x0: number, x1: number, inset: number): P2[] => [
    [x1, -L.hh + inset], [x1, L.hh - inset], [L.taper, L.hh - inset], [x0, linaTop(x0) - inset], [x0, -linaTop(x0) + inset], [L.taper, -L.hh + inset],
  ];
  // Korpus (sklejka brzozowa, czarne wykończenie), maskownica stalowa z czarną siatką.
  parts.of(COLORS.body).prism(profile(rear, front, 0), -L.hw, L.hw);
  parts.of(COLORS.grille).box(front, L.hd, -0.2295, 0.2295, -0.1005, 0.1005);
  // Ramy olinowania po bokach (płyty z sworzniami przednich i tylnych GuideALinks) i wnęki uchwytów.
  for (const side of [1, -1]) {
    const y0 = side * L.hw;
    const y1 = side * 0.2435;
    parts.of(COLORS.rig).prism(profile(-0.1915, 0.1915, 0.003), Math.min(y0, y1), Math.max(y0, y1));
    const out = side * 0.2445;
    parts.of(COLORS.hole).box(-0.075, 0.095, Math.min(y1, out), Math.max(y1, out), -0.04, 0.045);
    for (const [x, z] of [[L.frontX, L.frontZ], [L.frontX, -L.frontZ], [L.rearX, L.rearZ], [L.rearX, -L.rearZ]]) {
      parts.of(COLORS.pin).cylinder([x, y1, z], [x, side * 0.2575, z], 0.0085, 10);
    }
  }
  // Tył: moduł wzmacniacza — płyta, panel użytkownika ze złączami i radiator.
  parts.of(COLORS.amp).box(-0.1885, rear, -0.19, 0.19, -0.062, 0.062);
  parts.of(COLORS.amp).box(-0.1925, -0.1885, 0.045, 0.185, -0.055, 0.055);
  for (const [y, z] of [[0.15, 0.025], [0.105, 0.025], [0.128, -0.03]]) parts.of(COLORS.pin).cylinder([-0.1925, y, z], [-0.1945, y, z], 0.011, 10);
  for (let i = 0; i < 14; i++) {
    const y = -0.185 + i * 0.016;
    parts.of(COLORS.amp).box(-L.hd, -0.1885, y, y + 0.004, -0.055, 0.055);
  }
  return parts.done();
}

function lfcMeshes(): MeyerMesh[] {
  const parts = new Parts('meyer:900-LFC');
  // Korpus, maskownica z ramką, płozy na górze i na dole (stos skrzyń).
  parts.of(COLORS.body).box(-0.31, 0.31, -0.311, 0.311, -0.3005, 0.2985);
  parts.of(COLORS.grille).box(0.31, 0.316, -0.294, 0.294, -0.2855, 0.2835);
  for (const x of [0.208, -0.208]) {
    parts.of(COLORS.rig).box(x - 0.0135, x + 0.0135, -0.278, 0.278, 0.2985, 0.3105);
    parts.of(COLORS.rig).box(x - 0.0135, x + 0.0135, -0.278, 0.278, -0.3105, -0.3005);
  }
  // Uchwyty boczne (rurka na wspornikach) — szerokość z uchwytami 698 mm.
  for (const side of [1, -1]) {
    parts.of(COLORS.handle).cylinder([0.283, side * 0.3365, 0.0035], [-0.13, side * 0.3365, 0.0035], 0.0125, 12);
    for (const x of [0.283, -0.13]) {
      const y0 = side * 0.311;
      const y1 = side * 0.349;
      parts.of(COLORS.rig).box(x - 0.015, x + 0.015, Math.min(y0, y1), Math.max(y0, y1), -0.0315, 0.0385);
    }
  }
  // Gniazdo statywu na górze (Ø35 mm w Europie).
  parts.of(COLORS.rig).cylinder([0, 0, 0.2985], [0, 0, 0.3015], 0.055, 24);
  parts.of(COLORS.hole).cylinder([0, 0, 0.2985], [0, 0, 0.302], 0.0175, 16);
  // Tył: moduł wzmacniacza (panel użytkownika i radiator) w górnej części.
  parts.of(COLORS.amp).box(-0.314, -0.31, -0.28, 0.28, 0.0985, 0.2745);
  parts.of(COLORS.amp).box(-0.316, -0.314, 0.13, 0.28, 0.11, 0.265);
  for (let i = 0; i < 24; i++) {
    const y = -0.275 + i * 0.0165;
    parts.of(COLORS.amp).box(-0.316, -0.314, y, y + 0.004, 0.105, 0.268);
  }
  return parts.done();
}

/** Rama MG-MINA/LINA w układzie ramy: początek w osi łącznika przy końcu ramy, x — w stronę tego końca, z — w górę. */
function gridMeshes(): MeyerMesh[] {
  const parts = new Parts('meyer:grid');
  const z0 = -G.up;
  const z1 = G.top;
  const zc = (z0 + z1) / 2;
  for (const side of [1, -1]) {
    const a = side * G.inner;
    const b = side * G.half;
    parts.of(COLORS.grid).box(-G.back, G.end, Math.min(a, b), Math.max(a, b), z0, z1);
    // Boczne punkty podwieszenia (otwory na szekle) przy końcach belek.
    for (const x of [0.02, -0.516]) parts.of(COLORS.hole).cylinder([x, side * 0.2385, zc], [x, side * 0.2622, zc], 0.016, 14);
  }
  parts.of(COLORS.grid).box(G.end - 0.02, G.end, -G.inner, G.inner, z0, z1);
  parts.of(COLORS.grid).box(-G.back, -G.back + 0.02, -G.inner, G.inner, z0, z1);
  // Belka środkowa z 11 otworami co 51 mm (środkowe punkty podwieszenia).
  parts.of(COLORS.grid).box(-G.back + 0.02, G.end - 0.02, -0.0254, 0.0254, z0, z1);
  const middle = (G.end - G.back) / 2;
  for (let k = 0; k < 11; k++) {
    const x = middle + (k - 5) * 0.0508;
    parts.of(COLORS.hole).cylinder([x, -0.0264, zc], [x, 0.0264, zc], 0.012, 12);
  }
  return parts.done();
}

/** Rama MG-LEOPARD/900 i wózek MCF-900 bez modelu z pliku CAD: prostopadłościany z ich obrysu. */
function outlineMeshes(kind: 'grid-900' | 'caster-900'): MeyerMesh[] {
  const parts = new Parts(`meyer:${kind}`);
  const b = kind === 'grid-900' ? LFC.grid : LFC.caster;
  parts.of(COLORS.grid).box(b.x0, b.x1, -b.half, b.half, b.z0, b.z1);
  return parts.done();
}

/**
 * Siatki uchwytów LINA (u438): jarzmo (podwieszone i odwrócone), płytki MPA, uchwyt U i adapter na sztycę — z rysunku LINA 2D.
 * Od u444 uchwyt U w obu ustawieniach (`ubracket` — szczelina z przodu, maksymalny uptilt; `ubracket-back` — obrócony o 180°,
 * szczelina z tyłu, maksymalny downtilt) i śruby uchwytu w punktach skrzyni (`ubolt`, początek w osi śruby). Od u537 uchwyt U
 * podwieszony (`ubracket-hung`, `ubracket-hung-back`) — odbity w pionie, początek na wierzchu płyty.
 */
export type MeyerHardwareMesh = 'yoke' | 'yoke-down' | 'mpa2' | 'mpa3' | 'ubracket' | 'ubracket-back' | 'ubracket-hung' | 'ubracket-hung-back'
  | 'ubolt' | 'adapter';

/** Płyta z wielokąta w płaszczyźnie y–z (x od x0 do x1) — żebra adaptera. */
function plateYZ(mesh: Mesh, profile: P2[], x0: number, x1: number) {
  const cy = profile.reduce((s, p) => s + p[0], 0) / profile.length;
  const cz = profile.reduce((s, p) => s + p[1], 0) / profile.length;
  for (let i = 0; i < profile.length; i++) {
    const [ay, az] = profile[i];
    const [by, bz] = profile[(i + 1) % profile.length];
    mesh.face([[x0, ay, az], [x0, by, bz], [x1, by, bz], [x1, ay, az]], [0, (ay + by) / 2 - cy, (az + bz) / 2 - cz]);
  }
  mesh.face(profile.map(([y, z]): V3 => [x0, y, z]), [-1, 0, 0]);
  mesh.face(profile.map(([y, z]): V3 => [x1, y, z]), [1, 0, 0]);
}

function hardwareMeshesOf(kind: MeyerHardwareMesh): MeyerMesh[] {
  const parts = new Parts(`meyer:${kind}`);
  const steel = parts.of(COLORS.grid);
  if (kind === 'yoke' || kind === 'yoke-down') {
    // Odwrócone jarzmo (na sztycy) — lustro w z.
    const k = kind === 'yoke' ? 1 : -1;
    const zz = (a: number, b: number): [number, number] => (k > 0 ? [a, b] : [-b, -a]);
    const Y = YOKE;
    steel.box(-Y.tube, Y.tube, -Y.outer, Y.outer, ...zz(Y.barBottom, Y.barTop));
    for (const side of [1, -1]) {
      const a = side * Y.inner;
      const b = side * Y.outer;
      steel.box(-Y.tube, Y.tube, Math.min(a, b), Math.max(a, b), ...zz(Y.armEnd, Y.barBottom));
      // Płytka ramienia z dołem po łuku wokół osi (sworzeń) i pokrętło gwiazdowe na zewnątrz.
      const plate: P2[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = Math.PI + (i / 8) * Math.PI;
        plate.push([Math.cos(t) * Y.plateHalf, k * Math.sin(t) * Y.plateHalf]);
      }
      plate.push([Y.plateHalf, k * Y.plateTop], [-Y.plateHalf, k * Y.plateTop]);
      const c = side * Y.plateIn;
      steel.prism(plate, Math.min(c, a), Math.max(c, a));
      parts.of(COLORS.hole).cylinder([0, b, 0], [0, side * (Y.outer + Y.knobOut), 0], Y.knob, 12);
    }
    steel.box(-Y.topX, Y.topX, -Y.topY, Y.topY, ...zz(Y.barTop, Y.top));
    const face = k * Y.top;
    parts.of(COLORS.hole).cylinder([0, 0, face], [0, 0, face + k * 0.0005], 0.00635, 12);
  } else if (kind === 'mpa2' || kind === 'mpa3') {
    for (const side of [1, -1]) {
      const a = side * MPA_Y[0];
      const b = side * MPA_Y[1];
      parts.of(COLORS.rig).prism(MPA_OUTLINE[kind], Math.min(a, b), Math.max(a, b));
    }
    parts.of(COLORS.pin).cylinder([0, -MPA_Y[1] - 0.004, 0], [0, MPA_Y[1] + 0.004, 0], 0.006, 10);
  } else if (kind === 'ubracket' || kind === 'ubracket-back' || kind === 'ubracket-hung' || kind === 'ubracket-hung-back') {
    // Obrócony o 180° wokół osi sztycy — lustro w x (płyta symetryczna); podwieszony (u537) — dodatkowo lustro w z.
    const back = kind === 'ubracket-back' || kind === 'ubracket-hung-back';
    const hung = kind === 'ubracket-hung' || kind === 'ubracket-hung-back';
    let outline = back ? UBR_SIDE.map(([x, z]): P2 => [-x, z]).reverse() : UBR_SIDE;
    if (hung) outline = outline.map(([x, z]): P2 => [x, -z]).reverse();
    if (hung) steel.box(-UBR.half, UBR.half, -UBR.halfY, UBR.halfY, -UBR.plate, 0);
    else steel.box(-UBR.half, UBR.half, -UBR.halfY, UBR.halfY, 0, UBR.plate);
    for (const side of [1, -1]) {
      const a = side * UBR.inner;
      const b = side * UBR.halfY;
      steel.prism(outline, Math.min(a, b), Math.max(a, b));
    }
  } else if (kind === 'ubolt') {
    for (const side of [1, -1]) parts.of(COLORS.pin).cylinder([0, side * UBR.halfY, 0], [0, side * (UBR.halfY + 0.008), 0], 0.009, 10);
  } else {
    // Adapter na sztycę 35 mm: płyta pod uchwytem, gniazdo rury (Ø 45 / 35 mm), żebra i śruba z pokrętłem.
    const A = MEYER_POLE_ADAPTER;
    steel.box(-A.halfX, A.halfX, -A.halfY, A.halfY, A.height - 0.008, A.height);
    steel.cylinder([0, 0, 0], [0, 0, 0.07], 0.0225, 16);
    parts.of(COLORS.hole).cylinder([0, 0, -0.0005], [0, 0, 0], 0.0175, 14);
    for (const side of [1, -1]) {
      const y0 = side * 0.0205;
      const y1 = side * 0.0245;
      steel.prism([[-0.0225, 0.03], [0.0225, 0.03], [A.halfX, A.height - 0.008], [-A.halfX, A.height - 0.008]], Math.min(y0, y1), Math.max(y0, y1));
      const x0 = side * 0.0205;
      const x1 = side * 0.0245;
      plateYZ(steel, [[-0.0225, 0.03], [0.0225, 0.03], [A.halfY, A.height - 0.008], [-A.halfY, A.height - 0.008]], Math.min(x0, x1), Math.max(x0, x1));
    }
    parts.of(COLORS.pin).cylinder([0.0225, 0, 0.035], [0.06, 0, 0.035], 0.005, 10);
    parts.of(COLORS.hole).cylinder([0.06, -0.025, 0.035], [0.06, 0.025, 0.035], 0.007, 10);
  }
  return parts.done();
}

const hardwareCache = new Map<MeyerHardwareMesh, MeyerMesh[]>();
/** Siatki uchwytu (jarzmo — w osi obrotu, płytka MPA — w osi obrotu w układzie skrzyni, uchwyt U i adapter — na spodzie w osi sztycy). */
export function meyerHardwareMeshes(kind: MeyerHardwareMesh): MeyerMesh[] {
  let found = hardwareCache.get(kind);
  if (!found) {
    found = hardwareMeshesOf(kind);
    hardwareCache.set(kind, found);
  }
  return found;
}

/** Obrys siatki uchwytu (do ramki zaznaczania): x0, x1, połowa szerokości, z0, z1 w układzie siatki. */
export function meyerHardwareBox(kind: MeyerHardwareMesh): { x0: number; x1: number; half: number; z0: number; z1: number } {
  const meshes = meyerHardwareMeshes(kind);
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    for (let d = 0; d < 3; d++) {
      min[d] = Math.min(min[d], m.min[d]);
      max[d] = Math.max(max[d], m.max[d]);
    }
  }
  return { x0: min[0], x1: max[0], half: Math.max(-min[1], max[1]), z0: min[2], z1: max[2] };
}

// MARK: Modele z plików CAD

/** Pliki GLB w `public/models/meyer/` (te same w aplikacji na Maca i w `cad-service/mavinci_cad/data/meyer/`). */
export const MEYER_CAD_FILES: Record<MeyerMeshKind, string> = {
  LINA: 'LINA.glb', '900-LFC': '900-LFC.glb', grid: 'MG-MINA-LINA.glb', 'grid-900': 'MG-LEOPARD-900.glb', 'caster-900': 'MCF-900.glb',
  'rig-900': 'MRK-900.glb',
};

const cadMeshes = new Map<MeyerMeshKind, MeyerMesh[]>();
let cadVersion = 0;
const cadListeners = new Set<() => void>();

/** Model z pliku CAD (wczytany przez `visualizationMeyerCad.ts`) zastępuje bryłę z rysunków; edytor rysuje scenę od nowa. */
export function setMeyerCadMeshes(kind: MeyerMeshKind, meshes: MeyerMesh[]) {
  if (!meshes.length) return;
  cadMeshes.set(kind, meshes);
  notifyCadMeshes();
}

/** Wczytany model z pliku CAD (Meyer Sound albo gotowy model głośnika z `visualizationLibrary.ts`) — edytor rysuje scenę od nowa. */
export function notifyCadMeshes() {
  cadVersion += 1;
  cadListeners.forEach((listener) => listener());
}

/** Numer zmiany modeli z plików CAD (do zależności rysowania sceny). */
export const meyerCadVersion = () => cadVersion;

export function subscribeMeyerCad(listener: () => void): () => void {
  cadListeners.add(listener);
  return () => {
    cadListeners.delete(listener);
  };
}

const meshCache = new Map<string, MeyerMesh[]>();
/** Siatki skrzyni modelu (w układzie skrzyni), ramy MG-MINA/LINA (`grid`, w układzie ramy), ramy MG-LEOPARD/900 i wózka MCF-900
 * (w układzie skrzyni 900-LFC, do której są przypięte) — model z pliku CAD, gdy wczytany. */
export function meyerMeshes(kind: MeyerMeshKind): MeyerMesh[] {
  const cad = cadMeshes.get(kind);
  if (cad) return cad;
  let found = meshCache.get(kind);
  if (!found) {
    // Olinowanie MRK-900 jest tylko w pliku CAD (bryła z rysunków ma same uchwyty) — do jego wczytania bez łączników.
    found = kind === 'LINA' ? linaMeshes() : kind === '900-LFC' ? lfcMeshes() : kind === 'grid' ? gridMeshes()
      : kind === 'rig-900' ? [] : outlineMeshes(kind);
    meshCache.set(kind, found);
  }
  return found;
}

/** Siatki potrzebne olinowaniu (do wczytania modeli z plików CAD). */
export function meyerMeshKinds(rig: MeyerRig): MeyerMeshKind[] {
  const kinds: MeyerMeshKind[] = [rig.model];
  if (rig.grid) kinds.push(rig.grid.model === 'MG-LEOPARD/900' ? 'grid-900' : 'grid');
  if (rig.caster) kinds.push('caster-900');
  if (rig.rigging) kinds.push('rig-900');
  return kinds;
}

// MARK: Olinowanie

export interface MeyerPose {
  /** Środek skrzyni w układzie elementu (x — w przód, z — w górę od `item.z`) [m]. */
  x: number;
  z: number;
  /** Kąt skrzyni [°] (+ przód w dół), z pochyleniem elementu. */
  a: number;
}

export interface MeyerLink {
  from: P2;
  to: P2;
  /** Skrzynia (od góry, od 0), której kąt ustawia ten łącznik — wiersz w olinowaniu: w gronie podwieszonym łączniki nad skrzynią
   * (górna — łączniki ramy), w stosie łączniki pod skrzynią (dolna — łączniki ramy). */
  row?: number;
}

export interface MeyerRigParams {
  grid: MeyerGridOrientation;
  /** Grono podwieszone: kąt górnej LINA pod ramą [°, + w dół]. */
  top: number;
  /** Groundstack na ramie: etykieta tylnego łącznika dolnej LINA (5 = 0°). */
  base: number;
  /** Groundstack: na ramie MG-MINA/LINA (`false` — skrzynie wprost na podłożu). */
  groundFrame: boolean;
  /** Kąty między kolejnymi skrzyniami od góry [°] (n − 1). */
  splays: number[];
  /** 900-LFC na podłożu: stos na wózku MCF-900. */
  caster: boolean;
  /** 900-LFC na podłożu: z olinowaniem MRK-900 (łączniki GuideALinks i sworznie; bez — same uchwyty, jak w magazynie). */
  rigging: boolean;
}

export interface MeyerRig {
  model: MeyerModel;
  cabinet: MeyerCabinet;
  /** Grono LINA na ramie (podwieszone albo stos z GuideALinks); `false` — skrzynie jedna na drugiej. */
  array: boolean;
  flown: boolean;
  params: MeyerRigParams;
  /** Skrzynie od góry. */
  cabinets: MeyerPose[];
  /** Rama: początek jej układu (MG-MINA/LINA — oś łącznika przy końcu ramy; MG-LEOPARD/900 — środek górnej 900-LFC), odwrócona
   * (koniec z łącznikami do tyłu), kąt [°] i model. */
  grid: { x: number; z: number; reversed: boolean; a: number; model: MeyerGridModel } | null;
  /** Wózek MCF-900 pod dolną 900-LFC (w układzie tej skrzyni). */
  caster: MeyerPose | null;
  /** 900-LFC z olinowaniem MRK-900 na każdej skrzyni: podwieszone zawsze, w stosie — `params.rigging`. */
  rigging: boolean;
  /** Łączniki (po obu stronach skrzyń) w płaszczyźnie x–z elementu. */
  links: MeyerLink[];
  /** Zakres w układzie elementu [m]: x (wzdłuż kierunku), y (pół szerokości), z (od `item.z`). */
  bounds: { x0: number; x1: number; half: number; z0: number; z1: number };
  /** Ostrzeżenia (limity producenta). */
  warnings: string[];
  /** Jarzmo MYA-MINA/LINA albo uchwyt MUB-MINA/LINA (u438); `null` — bez uchwytu. */
  hardware: MeyerHardwareRig | null;
}

const snap = (value: number, allowed: number[]) =>
  allowed.reduce((best, v) => (Math.abs(v - value) < Math.abs(best - value) ? v : best), allowed[0]);

const numOf = (value: unknown, fallback: number) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};

/** Kąty z parametru `splays` (liczby rozdzielone spacjami, od góry). */
export function parseSplays(value: unknown): number[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  return value.trim().split(/[\s;]+/).map((t) => Number(t.replace(',', '.'))).map((n) => (Number.isFinite(n) ? n : 0));
}

/** Parametr `splays` z listy kątów (bez zbędnych zer na końcu liczb). */
export const formatSplays = (splays: number[]) => splays.map((a) => String(Math.round(a * 10) / 10)).join(' ');

/** Parametry olinowania elementu: dopasowane do łączników LINA (kąty z dozwolonych, n − 1 kątów między skrzyniami). */
export function meyerRigParams(item: Pick<SceneItem, 'params'>, count: number): MeyerRigParams {
  const p = item.params;
  const grid: MeyerGridOrientation = p.grid === 'up' ? 'up' : 'down';
  const raw = parseSplays(p.splays);
  const splays = Array.from({ length: Math.max(0, count - 1) }, (_, k) => snap(raw[k] ?? 0, LINA_SPLAYS));
  return {
    grid,
    top: snap(numOf(p.top, LINA_GRID_TOP[grid][0]), LINA_GRID_TOP[grid]),
    base: snap(numOf(p.base, LINA_BASE_LEVEL), LINA_SPLAYS),
    groundFrame: p.ground_frame !== false,
    splays,
    caster: p.caster === true,
    rigging: p.rigging === true,
  };
}

/** Punkt skrzyni (px, pz) w układzie elementu dla położenia skrzyni. */
export function meyerPoint(pose: MeyerPose, px: number, pz: number): P2 {
  const t = (pose.a * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [pose.x + px * c + pz * s, pose.z - px * s + pz * c];
}

/** Skrzynia pod kątem `a`, której punkt (px, pz) leży w `at`. */
function through(at: P2, px: number, pz: number, a: number): MeyerPose {
  const t = (a * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: at[0] - (px * c + pz * s), z: at[1] - (-px * s + pz * c), a };
}

const add2 = (p: P2, dx: number, dz: number): P2 => [p[0] + dx, p[1] + dz];

/** Punkt ramy (px, pz w układzie ramy) w układzie elementu — rama odwrócona ma oś x ramy w stronę tyłu skrzyń. */
export function meyerGridPoint(grid: { x: number; z: number; reversed: boolean; a: number }, px: number, pz: number): P2 {
  return meyerPoint({ x: grid.x, z: grid.z, a: grid.a }, grid.reversed ? -px : px, pz);
}

/** Zakres ramy w jej układzie [m]: MG-MINA/LINA — x od końca bez łączników do końca z łącznikami, z od spodu do góry;
 * MG-LEOPARD/900 — w układzie górnej 900-LFC. */
export const MEYER_GRID_BOXES: Record<MeyerGridModel, { x0: number; x1: number; z0: number; z1: number; half: number }> = {
  'MG-MINA/LINA': { x0: -G.back, x1: G.end, z0: -G.up, z1: G.top, half: G.half },
  'MG-LEOPARD/900': LFC.grid,
};

/** Obrys skrzyni z boku w układzie skrzyni [m] (x — w przód, z — w górę): LINA — przód pełnej wysokości (213 mm), dalej zwężenie
 * do tyłu (149 mm, głębokość z maskownicą i radiatorem 389 mm); 900-LFC — prostokąt. Rysunek grona z boku w olinowaniu; pierwsze
 * dwa punkty — front (dół, góra). */
export function meyerSideOutline(model: MeyerModel): P2[] {
  if (model === 'LINA') {
    const rear = linaTop(-L.hd);
    return [[L.hd, -L.hh], [L.hd, L.hh], [L.taper, L.hh], [-L.hd, rear], [-L.hd, -rear], [L.taper, -L.hh]];
  }
  const c = MEYER_CABINETS[model];
  return [[c.depth / 2, -c.height / 2], [c.depth / 2, c.height / 2], [-c.depth / 2, c.height / 2], [-c.depth / 2, -c.height / 2]];
}

/** Wózek MCF-900: obrys w układzie dolnej 900-LFC, podniesienie stosu (spód skrzyni nad podłożem) i najwięcej skrzyń. */
export const MEYER_CASTER = { label: 'MCF-900', box: LFC.caster, lift: LFC.casterLift, max: LFC.casterMax };

/**
 * 900-LFC w stosie i w kardioidzie (u437, instrukcja Meyer Sound „QuickFly Rigging”): na podłożu najwyżej trzy skrzynie (ryzyko
 * przewrócenia), kardioida — trzy skrzynie obok siebie w jednej płaszczyźnie, jedna tyłem; skrzynia tyłem — odwrócona polaryzacja
 * względem skrzyń przodem i +3,8 ms. Proporcję skrzyń przodem i tyłem liczy się w MAPP 3D.
 */
export const LFC_STACK = { groundMax: 3, rearDelayMs: 3.8, rearInvert: true };

/** Łączniki: szerokość pręta w płaszczyźnie x–z, grubość i odległość od osi skrzyń [m]. */
export const MEYER_LINK = { width: 0.025, thickness: 0.006, offset: L.linkY, color: COLORS.rig };

// MARK: Jarzmo MYA-MINA/LINA i uchwyt MUB-MINA/LINA (u438)

/**
 * Uchwyty LINA bez ramy (u438, `params.hardware`): jarzmo MYA-MINA/LINA (PN 40.207.104.01, 5,85 kg) — podwieszone do trzech LINA
 * z jednego punktu (uptilt do 30°, downtilt do 90°) albo na sztycy do dwóch (downtilt do 30°, uptilt do 90°); płytka MPA-2 przy
 * dwóch skrzyniach (na dolnej), MPA-3 przy jednej i trzech (na środkowej). Uchwyt U MUB-MINA/LINA (PN 40.207.030.01, 2,63 kg) —
 * na podłożu albo na sztycy do dwóch LINA; jedna skrzynia w ustawieniu maksymalnego uptiltu (szczelina z przodu) płynnie od 0°
 * do +20°, w ustawieniu maksymalnego downtiltu (uchwyt obrócony o 180°, szczelina z tyłu) od +10° do −10°; dwie — tylko 0°, +5°
 * albo +10° w obu ustawieniach. Na sztycę — adapter 35 mm. Od u537 uchwyt U także podwieszony (do sufitu albo konstrukcji, odwrócony
 * — płyta na górze, skrzynie pod nią): do pięciu LINA (z kratownicy na obejmie — dwie); jedna skrzynia w ustawieniu maksymalnego
 * downtiltu (szczelina z przodu) płynnie od 0° do −20°, maksymalnego uptiltu (szczelina z tyłu) od +10° do −10°; kilka — tylko +10°,
 * 0°, −5°, −10° i −20°. Źródła: Meyer Sound „QuickFly Rigging” (docs.meyersound.com) i rysunek „LINA 2D” (lina_2d.dwg, cale):
 * wymiary jarzma, płytek, uchwytu U i adaptera, położenie osi obrotu względem skrzyń.
 */
export type MeyerHardware = 'mya' | 'mub';
export const MEYER_HARDWARE = {
  mya: { label: 'Jarzmo MYA-MINA/LINA', weight: 5.85, flownMax: 3, poleMax: 2, flownTilt: [-30, 90] as const, poleTilt: [-90, 30] as const },
  mub: {
    label: 'Uchwyt MUB-MINA/LINA', weight: 2.63, max: 2, singleTilt: [-20, 10] as const, multiTilt: [0, -5, -10] as const,
    // Podwieszony (u537): do 5 LINA, z kratownicy na obejmie do 2; kąty [°, + przód w dół].
    flownMax: 5, trussMax: 2, flownSingleTilt: [-10, 20] as const, flownMultiTilt: [-10, 0, 5, 10, 20] as const,
  },
} as const;
/** Adapter na sztycę 35 mm pod jarzmem albo uchwytem U (rysunek LINA 2D: 179 × 110 × 92,8 mm). */
export const MEYER_POLE_ADAPTER = { label: 'Adapter na sztycę 35 mm', height: 0.0928, halfX: 0.055, halfY: 0.0895 };
/**
 * Jarzmo w swoim układzie (początek w osi obrotu, z w górę — podwieszone): rura 25,4 × 50,8 mm (ramiona na zewnątrz 572 mm),
 * płytka górna 158,75 × 101,6 × 4,75 mm z otworem ½″ (wierzch — punkt zawieszenia, 412,4 mm nad osią), płytki ramion 63,5 mm
 * z dołem po łuku wokół osi; oś 10,6 mm przed środkiem LINA, przy dwóch skrzyniach 107,7 mm nad środkiem dolnej. Na sztycy
 * jarzmo odwrócone na adapterze: oś 505,2 mm nad wierzchem sztycy (adapter 92,8 mm + jarzmo 412,4 mm).
 */
const YOKE = {
  top: 0.4124, barTop: 0.4077, barBottom: 0.3823, outer: 0.2861, inner: 0.2607, tube: 0.0254, armEnd: 0.0203,
  plateIn: 0.256, plateHalf: 0.03175, plateTop: 0.0635, topX: 0.0508, topY: 0.079375, knob: 0.0155, knobOut: 0.025,
  pivotX: 0.0106, pivotTwo: 0.1077,
};
/**
 * Uchwyt U w swoim układzie (początek pod osią sztycy na spodzie płyty, z w górę): płyta 152,4 × 480,5 × 3,8 mm, boki 3 mm
 * (wewnątrz 474,5 mm) do 108,7 mm nad spodem, tylna śruba (oś pochylenia) 63,5 mm za osią sztycy i 63,5 mm nad spodem;
 * spód LINA 18,5 mm nad spodem płyty, oś sztycy 14,2 mm przed środkiem LINA. Szczelina z przodu — łuk wokół tylnej śruby
 * (125,5 mm), przy 0° śruba skrzyni na jej dole: 61,5 mm przed osią sztycy, 52,6 mm nad spodem (`slotX`, `slotZ`; u444 —
 * rysunek LINA 2D, „MUB-MINA_SIDE-ASSY_POLE_x2-MINA_A/B”: oba ustawienia, uchwyt obrócony o 180° wokół osi sztycy).
 */
const UBR = {
  half: 0.0762, halfY: 0.24025, inner: 0.2373, plate: 0.0038, lift: 0.0185, axisX: 0.0142, boltX: -0.0635, boltZ: 0.0635, slotX: 0.06149,
  slotZ: 0.05257,
};
/** Obrys boku uchwytu U (x — w przód od osi sztycy, z — od spodu płyty) i płytek MPA (x, z od osi obrotu jarzma) [m]. */
const UBR_SIDE: P2[] = [
  [-0.0762, 0], [0.0762, 0], [0.0762, 0.0572], [0.0705, 0.0978], [0.068, 0.1036], [0.0568, 0.1087], [-0.0668, 0.0758], [-0.0725, 0.0725],
  [-0.0762, 0.0635],
];
const MPA_OUTLINE: Record<'mpa2' | 'mpa3', P2[]> = {
  mpa2: [[-0.073, -0.044], [-0.067, -0.051], [0.067, -0.051], [0.073, -0.044], [0.073, -0.028], [0.022, 0.023], [0, 0.032], [-0.022, 0.023], [-0.073, -0.028]],
  mpa3: [[-0.064, -0.062], [-0.052, -0.074], [0.073, -0.086], [0.086, -0.072], [0.086, 0.072], [0.073, 0.086], [0.066, 0.084], [-0.016, 0.027], [-0.029, 0.014]],
};
/** Płytki MPA po bokach skrzyń: od płyty bocznej LINA (515 mm) na zewnątrz, 3 mm. */
const MPA_Y = [0.2575, 0.2605] as const;

/** Uchwyt LINA z parametrów (`hardware`): jarzmo MYA albo uchwyt U MUB (od u537 też podwieszony); inne modele — `null`. */
export function meyerHardware(item: Pick<SceneItem, 'params'>, model: MeyerModel | null): MeyerHardware | null {
  if (model !== 'LINA') return null;
  const value = item.params.hardware;
  return value === 'mya' || value === 'mub' ? value : null;
}

/** Uchwyt w olinowaniu: oś obrotu, jarzmo podwieszone albo odwrócone (na sztycy), płytka MPA, adapter i wysokość spodu uchwytu U. */
export interface MeyerHardwareRig {
  kind: MeyerHardware;
  label: string;
  /** Oś obrotu skrzyń w układzie elementu: MYA — sworzeń jarzma, MUB — tylna śruba uchwytu. */
  pivot: P2;
  /** Jarzmo odwrócone (na sztycy, pod skrzyniami). */
  inverted: boolean;
  /** Spód płyty uchwytu U nad `item.z` (na adapterze — 92,8 mm). */
  base: number;
  /** Płytka MPA w położeniu skrzyń (środek w osi obrotu, kąt skrzyń). */
  plate: { kind: 'mpa2' | 'mpa3'; pose: MeyerPose } | null;
  /** Adapter na sztycę 35 mm pod uchwytem (wierzch sztycy w `item.z`). */
  adapter: boolean;
  /** Uchwyt U obrócony o 180° (u444, szczelina z tyłu): na podłożu przy pochyleniu w dół, podwieszony — w górę. */
  reversed: boolean;
  /** Uchwyt U podwieszony (u537): płyta na górze w `item.z`, boki w dół, skrzynie pod nim — rysunek z podłoża odbity w pionie. */
  hung: boolean;
  /** Śruby uchwytu U w punktach dolnej skrzyni (tylna i przednia, układ elementu); jarzmo — bez. */
  bolts: P2[];
}

/**
 * Olinowanie elementu `speaker` z modelem Meyer Sound (`null` — inny głośnik). Grono LINA (rama MG-MINA w katalogu, co najmniej
 * dwie skrzynie, podwieszone albo na podłodze): skrzynie na GuideALinks — każda kolejna obraca się wokół przedniego sworznia
 * o kąt z tylnego łącznika; podwieszone wiszą pod ramą (orientacja i kąt górnej LINA), stojące stoją na ramie (kąt dolnej LINA
 * z etykiety łącznika) albo wprost na podłożu. Inne ustawienia — skrzynie jedna na drugiej (stos) albo jedna pod drugą;
 * 900-LFC na podłożu może stać na wózku MCF-900 (`caster`, najwyżej dwie), podwieszone — wisi pod ramą MG-LEOPARD/900, gdy jest
 * w katalogu (położenie ramy i wózka względem skrzyni — z pliku CAD Meyer Sound).
 * Pochylenie elementu obraca całość wokół punktu elementu (jak w wizualizatorze i w MAPP 3D).
 */
export function meyerRig(item: Pick<SceneItem, 'kind' | 'params' | 'tilt'>, entry: Pick<SceneCatalogEntry, 'mapp'> | null | undefined): MeyerRig | null {
  if (item.kind !== 'speaker') return null;
  const model = meyerModel(entry);
  if (!model) return null;
  const cabinet = MEYER_CABINETS[model];
  const count = Math.max(1, Math.round(numOf(item.params.count, 1)));
  const stack = String(item.params.stack || 'ground');
  const params = meyerRigParams(item, count);
  const hardware = meyerHardware(item, model);
  if (hardware) return hardwareRig(item, cabinet, params, count, stack, hardware);
  const array = model === 'LINA' && meyerHasGrid(entry) && count >= 2 && (stack === 'flown' || stack === 'ground')
    && item.params.array !== false;
  const flown = stack === 'flown';
  const cabinets: MeyerPose[] = [];
  const links: MeyerLink[] = [];
  const warnings: string[] = [];
  let grid: MeyerRig['grid'] = null;
  let onCaster = false;
  const front = (pose: MeyerPose, top: boolean) => meyerPoint(pose, L.frontX, top ? L.frontZ : -L.frontZ);
  const rear = (pose: MeyerPose, top: boolean) => meyerPoint(pose, L.rearX, top ? L.rearZ : -L.rearZ);

  if (array && flown) {
    // Górna LINA na łącznikach ramy; rama nad nią (orientacja: łączniki nad przodem albo nad tyłem skrzyń).
    let first: MeyerPose;
    if (params.grid === 'down') {
      const pin: P2 = [L.frontX, -L.hh + L.frontZ];
      first = through(pin, L.frontX, L.frontZ, params.top);
      const g = add2(pin, 0, G.endLink);
      grid = { x: g[0], z: g[1], reversed: false, a: 0, model: 'MG-MINA/LINA' };
      links.push({ from: g, to: pin, row: 0 }, { from: add2(g, -G.middle, 0), to: rear(first, true), row: 0 });
    } else {
      const pin: P2 = [L.rearX, -L.hh + L.rearZ];
      first = through(pin, L.rearX, L.rearZ, params.top);
      const g = add2(pin, 0, G.endLink);
      grid = { x: g[0], z: g[1], reversed: true, a: 0, model: 'MG-MINA/LINA' };
      links.push({ from: g, to: pin, row: 0 }, { from: add2(g, G.middle, 0), to: front(first, true), row: 0 });
    }
    cabinets.push(first);
    for (let k = 1; k < count; k++) {
      const upper = cabinets[k - 1];
      const hinge = meyerPoint(upper, L.frontX, L.frontZ - L.pitch);
      const lower = through(hinge, L.frontX, L.frontZ, upper.a + params.splays[k - 1]);
      links.push({ from: front(upper, false), to: hinge, row: k }, { from: rear(upper, false), to: rear(lower, true), row: k });
      cabinets.push(lower);
    }
    if (count > LINA_FLOWN_MAX) warnings.push(`Rama MG-MINA/LINA unosi najwyżej ${LINA_FLOWN_MAX} LINA (współczynnik 5:1).`);
  } else if (array) {
    // Groundstack: dolna LINA na ramie (albo wprost na podłożu), kolejne wyżej na GuideALinks.
    const fromBottom: MeyerPose[] = [];
    if (params.groundFrame) {
      // Przedni otwór ramy: tam, gdzie przy 0° wypada dolny sworzeń przedniego łącznika dolnej LINA (7 mm nad ramą).
      const hole: P2 = [L.frontX, MEYER_GRID.height + L.gap + L.hh + L.frontZ - L.pitch];
      fromBottom.push(through(hole, L.frontX, L.frontZ - L.pitch, LINA_BASE_LEVEL - params.base));
      const gridFront = hole[0] + G.stackFront;
      grid = { x: gridFront - G.end, z: G.up, reversed: false, a: 0, model: 'MG-MINA/LINA' };
      links.push(
        { from: front(fromBottom[0], false), to: hole, row: count - 1 },
        { from: rear(fromBottom[0], false), to: add2(hole, -G.stackSpan, 0), row: count - 1 },
      );
      if (count > LINA_GROUND_MAX) warnings.push(`Na ramie MG-MINA/LINA stoi najwyżej ${LINA_GROUND_MAX} LINA (więcej — tylko ze środkiem ciężkości nad środkiem ramy, sprawdź w MAPP 3D).`);
    } else {
      fromBottom.push({ x: 0, z: L.gap + L.hh, a: 0 });
    }
    for (let j = 1; j < count; j++) {
      const lower = fromBottom[j - 1];
      // Kąt między skrzyniami od góry: para (górna k − 1, dolna k) ma kąt splays[k − 1].
      const splay = params.splays[count - 1 - j];
      const hinge = meyerPoint(lower, L.frontX, L.frontZ);
      const upper = through(hinge, L.frontX, L.frontZ - L.pitch, lower.a - splay);
      const row = count - 1 - j;
      links.push({ from: front(upper, false), to: hinge, row }, { from: rear(upper, false), to: rear(lower, true), row });
      fromBottom.push(upper);
    }
    cabinets.push(...fromBottom.reverse());
  } else {
    const h = cabinet.height;
    // 900-LFC: stos na wózku MCF-900 (spód dolnej skrzyni nad podłożem) albo grono pod ramą MG-LEOPARD/900 nad górną skrzynią.
    onCaster = model === '900-LFC' && stack === 'ground' && params.caster;
    const lift = onCaster ? LFC.casterLift : 0;
    for (let k = 0; k < count; k++) cabinets.push({ x: 0, z: flown ? -(k + 0.5) * h : lift + (count - k - 0.5) * h, a: 0 });
    if (model === '900-LFC' && flown && meyerHasLfcGrid(entry)) grid = { x: 0, z: cabinets[0].z, reversed: false, a: 0, model: 'MG-LEOPARD/900' };
    if (onCaster && count > LFC.casterMax) warnings.push(`Wózek MCF-900 przewozi najwyżej ${LFC.casterMax} skrzynie 900-LFC (Meyer Sound).`);
    if (model === '900-LFC' && stack === 'ground' && !onCaster && count > LFC_STACK.groundMax) {
      warnings.push(`Na podłożu najwyżej ${LFC_STACK.groundMax} skrzynie 900-LFC w stosie — wyżej grozi przewróceniem (Meyer Sound).`);
    }
  }

  // Pochylenie elementu: obrót całości wokół punktu elementu.
  const t = numOf(item.tilt, 0);
  const tr = (t * Math.PI) / 180;
  const ct = Math.cos(tr);
  const st = Math.sin(tr);
  const turn = (p: P2): P2 => [p[0] * ct + p[1] * st, -p[0] * st + p[1] * ct];
  const tilted = cabinets.map((pose) => {
    const [x, z] = turn([pose.x, pose.z]);
    return { x, z, a: pose.a + t };
  });
  const tiltedLinks = links.map((link) => ({ ...link, from: turn(link.from), to: turn(link.to) }));
  if (grid) {
    const [x, z] = turn([grid.x, grid.z]);
    grid = { x, z, reversed: grid.reversed, a: t, model: grid.model };
  }
  const caster = onCaster ? tilted[tilted.length - 1] : null;

  // Zakres: narożniki skrzyń i ramy po obrocie.
  const xs: number[] = [];
  const zs: number[] = [];
  const corner = (pose: MeyerPose, px: number, pz: number) => {
    const [x, z] = meyerPoint(pose, px, pz);
    xs.push(x);
    zs.push(z);
  };
  for (const pose of tilted) {
    for (const px of [-cabinet.depth / 2, cabinet.depth / 2]) for (const pz of [-cabinet.height / 2, cabinet.height / 2]) corner(pose, px, pz);
  }
  if (grid) {
    const box = MEYER_GRID_BOXES[grid.model];
    for (const px of [box.x1, box.x0]) {
      for (const pz of [box.z0, box.z1]) {
        const [x, z] = meyerGridPoint(grid, px, pz);
        xs.push(x);
        zs.push(z);
      }
    }
  }
  if (caster) {
    for (const px of [LFC.caster.x0, LFC.caster.x1]) for (const pz of [LFC.caster.z0, LFC.caster.z1]) corner(caster, px, pz);
  }
  return {
    model, cabinet, array, flown, params, cabinets: tilted, grid, caster, links: tiltedLinks, warnings, hardware: null,
    rigging: model === '900-LFC' && !array && (flown || params.rigging),
    bounds: {
      x0: Math.min(...xs), x1: Math.max(...xs),
      half: Math.max(cabinet.overall / 2, grid ? MEYER_GRID_BOXES[grid.model].half : 0, caster ? LFC.caster.half : 0),
      z0: Math.min(...zs), z1: Math.max(...zs),
    },
  };
}

/** Obrót punktu (x, z) wokół `c` o kąt `a` [°, + przód w dół] (jak `meyerPoint`). */
function rotateAround(p: P2, c: P2, a: number): P2 {
  const t = (a * Math.PI) / 180;
  const dx = p[0] - c[0];
  const dz = p[1] - c[1];
  return [c[0] + dx * Math.cos(t) + dz * Math.sin(t), c[1] - dx * Math.sin(t) + dz * Math.cos(t)];
}

/**
 * LINA na jarzmie MYA-MINA/LINA albo na uchwycie MUB-MINA/LINA (u438): skrzynie jedna pod drugą na GuideALinks (od u444 z kątami
 * między skrzyniami z tylnych łączników; skrzynia na uchwycie przy 0°), oś obrotu (sworzeń jarzma albo śruba uchwytu U) w osi
 * elementu; pochylenie elementu obraca skrzynie wokół tej osi — jarzmo wisi (stoi) pionowo, uchwyt U leży poziomo (przy pochyleniu
 * w dół obrócony o 180°). Podwieszone: `item.z` — punkt zawieszenia (wierzch płytki jarzma); na podłożu, sztycy
 * i statywie: `item.z` — spód uchwytu (na sztycy — wierzch sztycy, adapter 35 mm pod uchwytem).
 */
function hardwareRig(
  item: Pick<SceneItem, 'params' | 'tilt'>, cabinet: MeyerCabinet, params: MeyerRigParams, count: number, stack: string, kind: MeyerHardware,
): MeyerRig {
  const flown = stack === 'flown';
  const t = numOf(item.tilt, 0);
  const warnings: string[] = [];
  // Skrzynia na uchwycie: MUB — dolna (podwieszony — górna), MYA — z płytką MPA (przy dwóch dolna, przy jednej i trzech środkowa).
  const hung = kind === 'mub' && flown;
  const ref = meyerHardwareRef(kind, count, flown);
  // Kolumna od góry na GuideALinks z kątami między skrzyniami (u444, tylny łącznik, jak w gronie); kąt ustawia wiersz skrzyni
  // dalszej od uchwytu. Potem obrót całej kolumny tak, żeby skrzynia na uchwycie stała przy 0°.
  const raw: MeyerPose[] = [{ x: 0, z: 0, a: 0 }];
  const rawLinks: MeyerLink[] = [];
  for (let k = 1; k < count; k++) {
    const upper = raw[k - 1];
    const hinge = meyerPoint(upper, L.frontX, L.frontZ - L.pitch);
    const lower = through(hinge, L.frontX, L.frontZ, upper.a + params.splays[k - 1]);
    const row = k - 1 < ref ? k - 1 : k;
    rawLinks.push(
      { from: meyerPoint(upper, L.frontX, -L.frontZ), to: hinge, row },
      { from: meyerPoint(upper, L.rearX, -L.rearZ), to: meyerPoint(lower, L.rearX, L.rearZ), row },
    );
    raw.push(lower);
  }
  const level = (p: P2): P2 => rotateAround(p, [raw[ref].x, raw[ref].z], -raw[ref].a);
  const column = raw.map((pose): MeyerPose => {
    const [x, z] = level([pose.x, pose.z]);
    return { x, z, a: pose.a - raw[ref].a };
  });
  const links = rawLinks.map((link) => ({ ...link, from: level(link.from), to: level(link.to) }));
  const adapter = stack === 'stand' || (stack !== 'flown' && (kind === 'mya' || item.params.pole_mount !== false));
  const lift = adapter ? MEYER_POLE_ADAPTER.height : 0;
  let pivot: P2;
  let shift: P2;
  let base = 0;
  let plate: MeyerHardwareRig['plate'] = null;
  let reversed = false;
  let inserts: P2[] = [];
  if (kind === 'mya') {
    // Sworzeń jarzma: przy jednej skrzyni w jej środku, przy dwóch — 107,7 mm nad środkiem dolnej (MPA-2), przy trzech — w środkowej.
    const local: P2 = [column[ref].x + YOKE.pivotX, column[ref].z + (count === 2 ? YOKE.pivotTwo : 0)];
    pivot = flown ? [0, -YOKE.top] : [0, lift + YOKE.top];
    shift = [pivot[0] - local[0], pivot[1] - local[1]];
    plate = { kind: count === 2 ? 'mpa2' : 'mpa3', pose: { x: pivot[0], z: pivot[1], a: t } };
    const max = flown ? MEYER_HARDWARE.mya.flownMax : MEYER_HARDWARE.mya.poleMax;
    if (count > max) warnings.push(`Jarzmo MYA-MINA/LINA ${flown ? 'unosi' : 'utrzyma na sztycy'} najwyżej ${max} LINA (Meyer Sound).`);
    const [lo, hi] = flown ? MEYER_HARDWARE.mya.flownTilt : MEYER_HARDWARE.mya.poleTilt;
    if (t < lo - 1e-9 || t > hi + 1e-9) {
      warnings.push(flown
        ? 'Jarzmo podwieszone: uptilt najwyżej 30°, downtilt najwyżej 90° (Meyer Sound).'
        : 'Jarzmo na sztycy: downtilt najwyżej 30°, uptilt najwyżej 90° (Meyer Sound).');
    }
  } else {
    // Uchwyt U pod dolną LINA: śruby skrzyni w tylnym otworze (oś szczeliny) i na dole szczeliny (u444). Pochylenie w górę albo 0° —
    // szczelina z przodu: jedna LINA obraca się wokół tylnej śruby (szczelina), dwie — wokół przedniej (otwory tylne 0°, +5°, +10°).
    // W dół — uchwyt obrócony o 180° (szczelina z tyłu): przednia śruba skrzyni w przednim otworze osi szczeliny, obrót wokół niej.
    // Podwieszony (u537): ten sam układ odbity w pionie (z → −z, pochylenie → −pochylenie) — płyta na górze w `item.z`, śruby
    // w punktach górnej skrzyni (od jej wierzchu), szczelina z przodu przy pochyleniu w dół (maksymalny downtilt), z tyłu — w górę.
    // Odbicie wraca przez `mirror` (obrót wokół odbitej osi o −kąt = obrót o kąt).
    const m = hung ? -1 : 1;
    const mirror = ([x, z]: P2): P2 => [x, m * z];
    const tm = m * t;
    base = lift;
    const held0 = column[ref];
    const bottom = { x: held0.x, z: m * held0.z };
    const rear: P2 = [UBR.boltX + UBR.axisX, UBR.boltZ - UBR.lift];
    const fore: P2 = [UBR.slotX + UBR.axisX, UBR.slotZ - UBR.lift];
    reversed = tm > 1e-9;
    let zero: P2;
    if (reversed) {
      pivot = [-UBR.boltX, base + UBR.boltZ];
      zero = [pivot[0] - fore[0], pivot[1] - fore[1]];
    } else {
      zero = [-UBR.axisX, base + UBR.lift];
      const held = count > 1 ? fore : rear;
      pivot = [zero[0] + held[0], zero[1] + held[1]];
    }
    shift = [zero[0] - bottom.x, zero[1] + L.hh - bottom.z];
    inserts = [rear, fore].map(([x, z]): P2 => [bottom.x + x, bottom.z - L.hh + z]);
    pivot = mirror(pivot);
    shift = mirror(shift);
    inserts = inserts.map(mirror);
    if (hung) {
      const H = MEYER_HARDWARE.mub;
      if (count > H.flownMax) warnings.push(`Podwieszony uchwyt MUB-MINA/LINA unosi najwyżej ${H.flownMax} LINA (Meyer Sound).`);
      else if (count > H.trussMax) warnings.push(`Z kratownicy na obejmie uchwyt MUB-MINA/LINA unosi najwyżej ${H.trussMax} LINA — więcej tylko przy mocowaniu do konstrukcji (Meyer Sound).`);
      if (count > 1 && !H.flownMultiTilt.some((a) => Math.abs(a - t) < 1e-6)) {
        warnings.push('Kilka LINA na podwieszonym uchwycie MUB-MINA/LINA: Meyer Sound podaje tylko +10°, 0°, −5°, −10° i −20°.');
      } else if (count === 1 && (t < H.flownSingleTilt[0] - 1e-9 || t > H.flownSingleTilt[1] + 1e-9)) {
        warnings.push('Jedna LINA na podwieszonym uchwycie MUB-MINA/LINA: od +10° do −20° (Meyer Sound).');
      }
    } else {
      if (count > MEYER_HARDWARE.mub.max) warnings.push(`Na uchwycie MUB-MINA/LINA stoją najwyżej ${MEYER_HARDWARE.mub.max} LINA (Meyer Sound).`);
      if (count > 1 && !MEYER_HARDWARE.mub.multiTilt.some((a) => Math.abs(a - t) < 1e-6)) {
        warnings.push('Dwie LINA na uchwycie MUB-MINA/LINA: Meyer Sound podaje tylko 0°, +5° i +10° (w obu ustawieniach uchwytu).');
      } else if (count === 1 && (t < MEYER_HARDWARE.mub.singleTilt[0] - 1e-9 || t > MEYER_HARDWARE.mub.singleTilt[1] + 1e-9)) {
        warnings.push('Jedna LINA na uchwycie MUB-MINA/LINA: od −10° do +20° (Meyer Sound).');
      }
    }
  }
  const move = (p: P2): P2 => rotateAround([p[0] + shift[0], p[1] + shift[1]], pivot, t);
  const cabinets = column.map((pose) => {
    const [x, z] = move([pose.x, pose.z]);
    return { x, z, a: pose.a + t };
  });
  const moved = links.map((link) => ({ ...link, from: move(link.from), to: move(link.to) }));
  // Zakres: skrzynie, jarzmo (pionowo) albo uchwyt U i adapter.
  const xs: number[] = [];
  const zs: number[] = [];
  for (const pose of cabinets) {
    for (const px of [-cabinet.depth / 2, cabinet.depth / 2]) {
      for (const pz of [-cabinet.height / 2, cabinet.height / 2]) {
        const [x, z] = meyerPoint(pose, px, pz);
        xs.push(x);
        zs.push(z);
      }
    }
  }
  if (kind === 'mya') {
    xs.push(-YOKE.topX, YOKE.topX);
    zs.push(flown ? pivot[1] + YOKE.top : pivot[1] - YOKE.top, flown ? pivot[1] - YOKE.plateHalf : pivot[1] + YOKE.plateHalf);
  } else {
    xs.push(-UBR.half, UBR.half);
    zs.push(base);
  }
  if (adapter) zs.push(0);
  return {
    model: cabinet.model, cabinet, array: false, flown, params, cabinets, grid: null, caster: null, links: moved, warnings, rigging: false,
    hardware: {
      kind, label: MEYER_HARDWARE[kind].label, pivot, inverted: kind === 'mya' && !flown, base, plate, adapter, reversed, hung, bolts: inserts.map(move),
    },
    bounds: {
      x0: Math.min(...xs), x1: Math.max(...xs),
      half: Math.max(cabinet.overall / 2, kind === 'mya' ? YOKE.outer + YOKE.knobOut : UBR.halfY),
      z0: Math.min(...zs), z1: Math.max(...zs),
    },
  };
}

/**
 * Skrzynia na uchwycie (u444): MUB — dolna (podwieszony, u537 — górna), MYA — z płytką MPA (przy dwóch dolna, przy jednej i trzech
 * środkowa); od góry.
 */
export function meyerHardwareRef(kind: MeyerHardware, count: number, flown = false): number {
  if (kind === 'mub') return flown ? 0 : count - 1;
  return count === 2 ? 1 : Math.floor((count - 1) / 2);
}

/**
 * Pochylenia do wyboru przy skrzyni na uchwycie (u444) [°, + przód w dół], od uptiltu do downtiltu: MUB — dwie LINA 0°, +5°, +10°
 * (otwory), jedna od +20° do −10° co 1° (podwieszony — kilka +10°, 0°, −5°, −10°, −20°, jedna od +10° do −20°); MYA podwieszone od +30° do −90°, na sztycy od +90° do −30° — co 5°.
 */
export function meyerHardwareTilts(rig: MeyerRig): number[] {
  const hw = rig.hardware;
  if (!hw) return [];
  const range = (lo: number, hi: number, step: number) => Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  if (hw.kind === 'mub') {
    const H = MEYER_HARDWARE.mub;
    if (rig.cabinets.length > 1) return [...(hw.hung ? H.flownMultiTilt : H.multiTilt)].sort((a, b) => a - b);
    return range(...(hw.hung ? H.flownSingleTilt : H.singleTilt), 1);
  }
  const [lo, hi] = rig.flown ? MEYER_HARDWARE.mya.flownTilt : MEYER_HARDWARE.mya.poleTilt;
  return range(lo, hi, 5);
}

/**
 * Uchwyt z boku do rysunku olinowania (u444, `MeyerArrayView`) — wielokąty w układzie elementu [m]: MUB — bok uchwytu U (obrócony
 * o 180° przy pochyleniu w dół), śruby, adapter; MYA — rura i płytka górna jarzma (pionowo), płytka MPA z kątem skrzyń, adapter.
 * Pierwszy — sam uchwyt (do linii od wiersza).
 */
export function meyerHardwareSide(rig: MeyerRig): P2[][] {
  const hw = rig.hardware;
  if (!hw) return [];
  const out: P2[][] = [];
  const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [[x0, Math.min(z0, z1)], [x1, Math.min(z0, z1)], [x1, Math.max(z0, z1)], [x0, Math.max(z0, z1)]];
  if (hw.kind === 'mub') {
    const outline = hw.reversed ? UBR_SIDE.map(([x, z]): P2 => [-x, z]).reverse() : UBR_SIDE;
    // Podwieszony (u537) — odbity w pionie: płyta na górze w zerze.
    out.push(outline.map(([x, z]): P2 => [x, hw.hung ? -z : hw.base + z]));
    for (const [bx, bz] of hw.bolts) {
      out.push(Array.from({ length: 8 }, (_, i): P2 => [bx + 0.009 * Math.cos((i * Math.PI) / 4), bz + 0.009 * Math.sin((i * Math.PI) / 4)]));
    }
  } else {
    const k = hw.inverted ? -1 : 1;
    const [px, pz] = hw.pivot;
    out.push(rect(px - YOKE.topX, px + YOKE.topX, pz + k * YOKE.barTop, pz + k * YOKE.top));
    out.push(rect(px - YOKE.tube, px + YOKE.tube, pz, pz + k * YOKE.barTop));
    if (hw.plate) {
      const pose = hw.plate.pose;
      out.push(MPA_OUTLINE[hw.plate.kind].map(([x, z]) => meyerPoint(pose, x, z)));
    }
  }
  if (hw.adapter) out.push(rect(-MEYER_POLE_ADAPTER.halfX, MEYER_POLE_ADAPTER.halfX, 0, MEYER_POLE_ADAPTER.height));
  return out;
}

// MARK: Opis

/** Kąt dla ludzi jak u Meyer Sound: downtilt ze znakiem minus („−5°”, „+6°”, „0°”). */
export function meyerAngleText(down: number): string {
  const v = Math.round(-down * 10) / 10;
  const text = String(Math.abs(v)).replace('.', ',');
  return v === 0 ? '0°' : `${v < 0 ? '−' : '+'}${text}°`;
}

/** Kąt między skrzyniami („0,5°”). */
export const meyerSplayText = (splay: number) => `${String(Math.round(splay * 10) / 10).replace('.', ',')}°`;

/** Etykieta tylnego łącznika dolnej LINA na ramie i kąt („5 — 0°”). */
export const linaBaseText = (label: number) => `${String(label).replace('.', ',')} — ${meyerAngleText(LINA_BASE_LEVEL - label)}`;
