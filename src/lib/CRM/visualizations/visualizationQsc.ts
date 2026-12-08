/*
 * Głośniki QSC z magazynu (u441, `docs/wizualizator.md` → „Gotowe modele głośników”): K10.2, K12.2 i subwoofer kardioidalny
 * KS212C — bryły zbudowane z rysunków producenta zamiast prostopadłościanu z karty:
 * - K10.2 i K12.2 — rysunki wymiarowe z instrukcji K.2 Series (qsc.com; widok z góry, z przodu i z boku w skali 1:6, odczytane
 *   z wektorów PDF): obrys z góry (front lekko wklęsły, zaokrąglone narożniki frontu, zwężenie do tyłu, ścięty tylny narożnik
 *   „angled back” do pracy jako monitor), profil z boku (spadek wierzchu, zaokrąglona tylna krawędź, stopka z tyłu spodu),
 *   maskownica z narożnikami, wnęka uchwytu na wierzchu z odlewem, punkty M10 na wierzchu, M8 na bokach, nóżki, logo z diodą;
 *   tył — z rysunku cech (rys. 2) i zdjęcia tyłu K12.2 ze strony QSC: moduł wzmacniacza z panelem i wyświetlaczem, uchwyt
 *   boczny we wnęce na skosie, nóżki monitorowe na skosie;
 * - KS212C — rysunek „KS212C Dimensions” z instrukcji KS Series (TD-001536): skrzynia ze ściętymi krawędziami, płyta frontu
 *   z dwoma otworami, logo, uchwyty i gniazdo M20 na wierzchu, nóżki na spodzie i lewym boku, gniazda na nóżki i drugie gniazdo
 *   M20 na prawym boku, z tyłu moduł, listwy ochronne, otwory i cztery kółka.
 * Wymiary w mm z rysunków, skalowane do tabel producenta: K10.2 519 × 320 × 300, K12.2 602 × 356 × 350, KS212C 622 × 394 × 851
 * (H × W × D; KS212C z kółkami). Rysunek: x — w lewo od środka obrysu, y — od frontu do tyłu, z — od podłogi. Siatki jak gotowe
 * modele (`visualizationLibrary.ts`): x — w przód, y — w lewo, z — w górę [m], wysokość od środka; w poziomie (0, 0) to oś
 * gniazda sztycy (K.2 — pionowe gniazdo w spodzie, KS212C — M20 na wierzchu), więc statyw i sztyca trafiają w gniazdo.
 * KS212C na boku (u443, `QSC-KS212C-side`) — ta sama bryła położona na lewym boku (nóżki na podłodze, gniazda na nóżki i M20
 * prawego boku u góry), w poziomie (0, 0) w osi gniazda M20 na boku, wysokość od środka między nóżkami a prawym bokiem.
 * Te same dane i reguły: Mac `VisualizationStructures.swift` (`SceneStructures.qscMeshes`), wizualizator
 * `cad-service/mavinci_cad/structures.py` (`qsc_parts`).
 */

import type { MeyerMesh } from './visualizationMeyer';
import { Pieces, cached, type Piece } from './visualizationStructures';

type V3 = [number, number, number];
type Pt = readonly [number, number];
/** Prostokąt: x0, x1 i z0, z1 (na ścianie) [mm]. */
type Rect = readonly [number, number, number, number];

/** Modele QSC; `QSC-KS212C-side` — KS212C na boku (u443, nie z karty: z ułożenia elementu, `speakerLaid`). */
export type QscModel = 'QSC-K10.2' | 'QSC-K12.2' | 'QSC-KS212C' | 'QSC-KS212C-side';

/** Model QSC z karty: marka QSC i model K10.2, K12.2 albo KS212C (w marce, modelu albo nazwie). */
export function qscModel(text: string): QscModel | null {
  const t = text.toUpperCase();
  if (!/\bQSC\b/.test(t)) return null;
  if (/\bKS[\s-]*212[\s-]*C\b/.test(t)) return 'QSC-KS212C';
  if (/\bK[\s-]*12\.2\b/.test(t)) return 'QSC-K12.2';
  if (/\bK[\s-]*10\.2\b/.test(t)) return 'QSC-K10.2';
  return null;
}

/** Wymiary modeli [m] (szerokość, głębokość, wysokość) — jak tabele producenta. */
export const QSC_SIZES: Record<QscModel, { w: number; d: number; h: number }> = {
  'QSC-K10.2': { w: 0.32, d: 0.3, h: 0.519 },
  'QSC-K12.2': { w: 0.356, d: 0.35, h: 0.602 },
  'QSC-KS212C': { w: 0.394, d: 0.851, h: 0.622 },
  'QSC-KS212C-side': { w: 0.622, d: 0.851, h: 0.3943 },
};

/** Kolory: ABS i sklejka QSC w czerni RAL 9011, maskownica stalowa, odlewy, guma, moduł wzmacniacza. */
export const QSC = {
  body: '#1c1c1c', grille: '#303235', cast: '#26272a', metal: '#2e3033', rubber: '#111112', hole: '#070707',
  badge: '#0d0d0e', logo: '#7a7e83', led: '#4cc3ea', module: '#141516', panel: '#202226', heatsink: '#18191b', lcd: '#2f4c7a',
  baffle: '#232426', flange: '#151617', caster: '#3b3d41', wheel: '#121213',
} as const;

interface QscBody {
  /** Obrys z góry: przód i tył (x rosnąco) [mm]. */
  front: readonly Pt[];
  rear: readonly Pt[];
  /** Profil z boku: wierzch i spód (y rosnąco) [mm]. */
  top: readonly Pt[];
  bottom: readonly Pt[];
  /** Dodatkowe przekroje (x) i głębokości (y): krawędzie maskownicy i wnęki. */
  cuts: readonly number[];
  depths: readonly number[];
  /** Wnęka uchwytu na wierzchu: x0 < x < x1, od y0 do tyłu, dno na wysokości z. */
  recess: { x0: number; x1: number; y0: number; z: number } | null;
  /** Ścięcie krawędzi wierzchu i spodu przy bokach (KS212C) [mm]. */
  chamfer: number;
  /** Maskownica na froncie i narożnikach: x0, x1, z0, z1. */
  grille: Rect | null;
}

interface QscK2 {
  body: QscBody;
  height: number;
  /** Oś pionowego gniazda sztycy w spodzie (x, y). */
  socket: Pt;
  /** Odlew uchwytu na wierzchu: końce x0–x1 × y0–y1, środek nad wnęką wx0–wx1 × wy0–wy1, od z0 do z1. */
  bar: { x0: number; x1: number; y0: number; y1: number; wx0: number; wx1: number; wy0: number; wy1: number; z0: number; z1: number };
  /** Punkty M10 na wierzchu (x, y), promień 13 mm. */
  m10: readonly Pt[];
  /** Punkty M8 na obu bokach: y, z. */
  m8: Pt;
  /** Nóżki pod frontem: x, y, promień. */
  feet: readonly (readonly [number, number, number])[];
  /** Logo na maskownicy: płytka, napis, dioda (x0, x1, z0, z1) i głębokość płytki (y0, y1). */
  badge: Rect;
  logo: Rect;
  led: Rect;
  badgeY: Pt;
  /** Tył po obrysie: moduł, panel, radiator, wyświetlacz, wnęka uchwytu bocznego (x0, x1, z0, z1). */
  module: Rect;
  panel: Rect;
  heatsink: Rect;
  lcd: Rect;
  pocket: Rect;
  /** Uchwyt boczny na skosie: x, z0, z1. */
  handle: readonly [number, number, number];
  /** Nóżki monitorowe na skosie: x, z0, z1. */
  bevelFeet: readonly (readonly [number, number, number])[];
}

/** K10.2: rysunek wymiarowy (instrukcja K.2, „K10.2 Loudspeaker”), tył i spód z rys. 2. */
const K10: QscK2 = {
  body: {
    front: [[-160, 40.8], [-158, 32.1], [-154.2, 23.2], [-147.6, 13.9], [-138.6, 6.2], [-126, 0], [-106.2, 2.1], [-85.4, 3.9], [-63.6, 5.2],
      [-41.4, 6.2], [-19, 6.8], [3.8, 6.9], [22.6, 6.8], [62.4, 5.2], [83.2, 3.9], [125.2, 0], [133.8, 4.2], [139, 7.5], [146.4, 13.6],
      [150, 17.7], [153.4, 23], [156, 28.6], [158, 35], [159, 40.3]],
    rear: [[-160, 41.2], [-149, 171.2], [-145.4, 200.3], [-143.4, 206.6], [-141.8, 208.7], [-139, 211.1], [-16.6, 297], [-12.2, 299.2],
      [-7.2, 300], [109.6, 300], [112.6, 299.7], [115, 299], [117.4, 297.7], [119.6, 295.9], [121.4, 293.7], [122.6, 291.5], [126.2, 275.5],
      [131, 267.1], [133, 262.3], [134.6, 256.7], [143, 206.4], [147.4, 171.2], [151.2, 136], [159, 43.3]],
    top: [[0, 512.8], [1.8, 516.9], [6.2, 518.6], [43, 518], [263.2, 511.4], [271.6, 510.8], [277.5, 509.5], [282.8, 507.5], [287.4, 504.9],
      [291.2, 501.7], [294, 497.9], [296, 494.7], [297.8, 489.7], [298.8, 485.9], [299.4, 482.5], [300, 474.7]],
    bottom: [[0, 8.8], [1.8, 4.6], [149.6, 6.2], [205, 7.6], [252.1, 9.2], [253.5, 4], [255, 1.3], [291.6, 1.3], [293, 2.8], [298.2, 12.8],
      [299.4, 15.9], [300, 17.3]],
    cuts: [-154.65, 153.35, -49.5, -49.49, 60.49, 60.5],
    depths: [76.99, 77],
    recess: { x0: -49.5, x1: 60.5, y0: 77, z: 455 },
    chamfer: 0,
    grille: [-154.65, 153.35, 9.7, 511.6],
  },
  height: 519,
  socket: [4, 174.1],
  bar: { x0: -78.5, x1: 87.6, y0: 130, y1: 166, wx0: -47.3, wx1: 56.7, wy0: 137.5, wy1: 158.7, z0: 499, z1: 517.2 },
  m10: [[-127.6, 64.1], [126.5, 64.5]],
  m8: [143.9, 268.5],
  feet: [[-120, 51.5, 12.5], [120, 51.5, 12.5]],
  badge: [-39.45, 39.25, 10, 45],
  logo: [-27.65, 27.65, 26.3, 36.8],
  led: [-3.55, 3.65, 22.2, 25.2],
  badgeY: [3.5, 8.5],
  module: [-36, 105, 25, 379],
  panel: [-33, 99, 31, 228],
  heatsink: [-6, 85, 236, 365],
  lcd: [31, 79, 185, 211],
  pocket: [-143, -45, 199.5, 314.6],
  handle: [-111.2, 177, 337],
  bevelFeet: [[-122.9, 454.5, 478.4], [-122.9, 14, 37.9], [-34, 358.4, 378.7], [-32.9, 28, 52]],
};

/** K12.2: rysunek wymiarowy (instrukcja K.2, „K12.2 Loudspeaker”); moduł jak w K10.2, uchwyt i nóżki tyłu ze zdjęcia QSC. */
const K12: QscK2 = {
  body: {
    front: [[-178.1, 47.8], [-175.9, 37.6], [-171.7, 27.3], [-164.3, 16.2], [-154.3, 7.3], [-140.3, 0], [-96.7, 4.5], [-51.5, 7.3],
      [-4.7, 8.3], [42.9, 7.4], [91.3, 4.7], [140.3, 0], [149.7, 4.9], [154.9, 8.3], [163.9, 15.9], [167.9, 20.7], [171.5, 26.6],
      [174.5, 33.3], [176.7, 40.4], [177.9, 47.2]],
    rear: [[-178.1, 48.1], [-165.9, 199.1], [-161.7, 234.6], [-159.5, 241.1], [-157.7, 243.6], [-154.7, 246.3], [-18.1, 346.6], [-13.1, 349.1],
      [-7.7, 350], [122.9, 350], [125.9, 349.7], [128.9, 348.7], [131.5, 347.3], [133.7, 345.5], [135.7, 343], [137.3, 339.9], [141.7, 320.2],
      [146.7, 311.4], [148.7, 306.5], [150.7, 299.2], [159.9, 241.6], [165.1, 198.2], [169.3, 157.4], [177.9, 50.1]],
    top: [[0, 596.5], [0.7, 598.1], [1.3, 599.5], [2.3, 600.6], [3.5, 601.6], [5, 602.1], [6.6, 602.3], [42.5, 601.7], [51.2, 601.5],
      [305.9, 593.3], [310.5, 593], [317, 592.3], [322.4, 591], [330.3, 588.1], [336.7, 583.8], [341.3, 579.2], [345.4, 573], [347.5, 567.5],
      [348.9, 557.9], [350, 548.7]],
    bottom: [[0, 10.7], [0.9, 8.4], [2.3, 6.5], [4.3, 5.2], [38.3, 5.4], [301.4, 13.2], [303.7, 5.5], [304.6, 3.2], [306.1, 2.8], [341.1, 2.9],
      [342.2, 3.9], [342.8, 5.3], [348.4, 16.9], [349.3, 18.9], [350, 21.4]],
    cuts: [-172.9, 172.7, -53.5, -53.49, 67.99, 68],
    depths: [88.99, 89],
    recess: { x0: -53.5, x1: 68, y0: 89, z: 538.7 },
    chamfer: 0,
    grille: [-172.9, 172.7, 11.2, 594.5],
  },
  height: 602,
  socket: [4.9, 203.1],
  bar: { x0: -77.3, x1: 89.1, y0: 153.2, y1: 189.3, wx0: -46.6, wx1: 56, wy0: 160.3, wy1: 182, z0: 581, z1: 599.8 },
  m10: [[-130.7, 66.3], [129.9, 64.8]],
  m8: [172.8, 287.5],
  feet: [[-130.2, 53, 11.5], [130.2, 53, 11.5]],
  badge: [-39.4, 39.4, 11.2, 47.1],
  logo: [-27.7, 27.7, 27.6, 39.1],
  led: [-3.6, 3.6, 24.5, 27.5],
  badgeY: [4.5, 9.5],
  module: [-17.1, 123.9, 25, 379],
  panel: [-14.1, 117.9, 31, 228],
  heatsink: [12.9, 103.9, 236, 365],
  lcd: [49.9, 97.9, 185, 211],
  pocket: [-154, -60.5, 215.5, 330.6],
  handle: [-126.5, 193, 353],
  bevelFeet: [[-138.6, 534, 558], [-138.6, 14, 38], [-35.5, 533, 557], [-35.5, 358.4, 378.7], [-35.5, 28, 52]],
};

/** KS212C: rysunek „KS212C Dimensions” (instrukcja KS Series). Lewy bok (x > 0) — nóżki, prawy — gniazda na nóżki i M20. */
const KS = {
  body: {
    front: [[-193.1, 15], [-178.1, 0], [178.1, 0], [193.1, 15]],
    rear: [[-193.1, 726.7], [-178.1, 741.7], [178.1, 741.7], [193.1, 726.7]],
    top: [[0, 604.4], [15, 619.4], [726.7, 619.4], [741.7, 604.4]],
    bottom: [[0, 30.2], [15, 15.2], [726.7, 15.2], [741.7, 30.2]],
    cuts: [0],
    depths: [],
    recess: null,
    chamfer: 15,
    grille: null,
  } as QscBody,
  height: 622,
  socket: [0, 449.4] as Pt,
  /** Płyta frontu (owal; połowa obrysu, x ≥ 0, od góry do dołu). */
  baffle: [[0, 578.8], [33, 578.2], [57.5, 576], [79, 572.5], [93, 567], [104, 560.5], [113, 552.5], [121.5, 542], [126, 532], [129, 526],
    [131, 514], [133.5, 484], [137, 445], [140, 380], [140.5, 331], [140.5, 300], [138.5, 259], [136.7, 219], [134, 177], [131, 148],
    [128.7, 136], [123.7, 124], [116.5, 113.3], [110.5, 108], [101, 100.5], [91.5, 95], [78.7, 90.5], [58, 86.2], [33, 84.2], [0, 83.6]] as Pt[],
  /** Otwory frontu i tyłu (środki z; kołnierz i otwór — prostokąty zaokrąglone: połowa szerokości i wysokości, promień). */
  ports: [493.7, 170.4],
  flange: [101.5, 55, 40] as const,
  opening: [88, 41.2, 30] as const,
  rearPorts: [518.7, 108.8],
  rearFlange: [105, 66, 45] as const,
  rearOpening: [88, 50, 35] as const,
  badge: [-37.2, 37.2, 43.8, 74.5] as Rect,
  logo: [-22, 22, 53, 65] as Rect,
  /** Wierzch: płyta uchwytów (x, y) z dwoma otworami i płyta gniazda M20. */
  handles: [-76.9, 76.9, 169.4, 373.6] as Rect,
  grips: [[191.1, 263.1], [279.1, 352.1]] as Pt[],
  gripX: 50,
  socketPlate: [-54, 54, 395.4, 503.4] as Rect,
  plateTop: 621.1,
  /** Nóżki na spodzie (x ± 20) i na boku / gniazda na nóżki (y0, y1, z0, z1). */
  footX: [-152.7, 152.7],
  footY: [[20.1, 62.3], [679.1, 721.6]] as Pt[],
  sideZ: [[35, 76.5], [558.1, 599.7]] as Pt[],
  sideFoot: 8.1,
  /** Gniazdo M20 na prawym boku: płyta (y0, y1, z0, z1) i środek otworu (y, z). */
  sidePlate: [393.1, 500.6, 264.9, 370.6] as Rect,
  sideHole: [446.9, 317.8] as Pt,
  /** Tył: moduł, panel, wyświetlacz (x0, x1, z0, z1), listwy ochronne (x0, x1) od z0 do z1, wystają 11,1 mm. */
  module: [-139.9, 143.4, 196.4, 384.6] as Rect,
  panel: [-122, 124, 205, 376] as Rect,
  lcd: [-29, 7, 316, 339] as Rect,
  rails: [[137, 160.6], [-156.8, -133.2]] as Pt[],
  railZ: [147.8, 473.4] as Pt,
  /** Kółka: x osi, z osi, oś 814 mm od frontu, promień 37, szerokość 32; płyta mocowania 67 mm. */
  casterX: [-138.3, 138.3],
  casterZ: [[44.3, 34.7, 129.2], [505.2, 495.6, 590.1]] as const,
};

/** Wartość łamanej (pary rosnąco po pierwszej współrzędnej) w punkcie `a`; poza zakresem — wartość skrajna. */
function along(line: readonly Pt[], a: number): number {
  if (a <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [a1, b1] = line[i];
    if (a <= a1) {
      const [a0, b0] = line[i - 1];
      return a1 - a0 < 1e-9 ? b1 : b0 + ((b1 - b0) * (a - a0)) / (a1 - a0);
    }
  }
  return line[line.length - 1][1];
}

/** Wartości rosnąco, bez powtórzeń. */
function uniq(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) if (!out.length || v - out[out.length - 1] > 1e-9) out.push(v);
  return out;
}

/** Odcinek łamanej obejmujący `x` (indeks początku). */
function segmentAt(line: readonly Pt[], x: number): number {
  for (let i = 0; i + 1 < line.length; i++) if (x >= line[i][0] && x <= line[i + 1][0]) return i;
  return x < line[0][0] ? 0 : line.length - 2;
}

/** Kierunek odcinka łamanej i normalna na zewnątrz obrysu tylnego (w rzucie): t, n. */
function segmentFrame(line: readonly Pt[], i: number): [Pt, Pt] {
  const dx = line[i + 1][0] - line[i][0];
  const dy = line[i + 1][1] - line[i][1];
  const len = Math.hypot(dx, dy) || 1;
  return [[dx / len, dy / len], [-dy / len, dx / len]];
}

/** Rysunek [mm] → układ modelu [m] (oś gniazda w (0, 0), wysokość od środka). */
class Draw {
  constructor(private ox: number, private oy: number, private oz: number) {}

  p(x: number, y: number, z: number): V3 {
    return [(this.oy - y) / 1000, (x - this.ox) / 1000, (z - this.oz) / 1000];
  }

  d(x: number, y: number, z: number): V3 {
    return [-y, x, z];
  }

  /** Wielokąt płaski (punkty w kolejności przeciwnej do wskazówek zegara patrząc z zewnątrz); zdegenerowany — pominięty. */
  quad(piece: Piece, pts: V3[]) {
    const q: V3[] = [];
    const same = (a: V3, b: V3) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-9;
    for (const p of pts) if (!q.length || !same(p, q[q.length - 1])) q.push(p);
    while (q.length > 1 && same(q[0], q[q.length - 1])) q.pop();
    if (q.length < 3) return;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < q.length; i++) {
      const a = q[i];
      const b = q[(i + 1) % q.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    piece.flat(q.map((p) => this.p(p[0], p[1], p[2])), [-ny / len, nx / len, nz / len]);
  }

  box(piece: Piece, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const a = this.p(x0, y1, z0);
    const b = this.p(x1, y0, z1);
    piece.box(a[0], b[0], a[1], b[1], a[2], b[2]);
  }

  cyl(piece: Piece, a: V3, b: V3, r: number, sides: number) {
    piece.frustum(this.p(a[0], a[1], a[2]), this.p(b[0], b[1], b[2]), r / 1000, r / 1000, sides);
  }

  /** Graniastosłup z wielokąta wypukłego (x, z) od głębokości y0 do y1 (y0 < y1). */
  prismY(piece: Piece, poly: readonly Pt[], y0: number, y1: number) {
    const n = poly.length;
    const cx = poly.reduce((s, p) => s + p[0], 0) / n;
    const cz = poly.reduce((s, p) => s + p[1], 0) / n;
    const ring = (y: number) => poly.map(([x, z]) => this.p(x, y, z));
    for (let i = 0; i < n; i++) {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % n];
      const mx = (ax + bx) / 2 - cx;
      const mz = (az + bz) / 2 - cz;
      const len = Math.hypot(mx, mz) || 1;
      piece.flat([this.p(ax, y0, az), this.p(bx, y0, bz), this.p(bx, y1, bz), this.p(ax, y1, az)], this.d(mx / len, 0, mz / len));
    }
    piece.flat(ring(y0), this.d(0, -1, 0));
    piece.flat(ring(y1), this.d(0, 1, 0));
  }

  /** Nakładka na tylnym obrysie od x0 do x1, od z0 do z1, odsunięta o `off` na zewnątrz. */
  rearDecal(piece: Piece, rear: readonly Pt[], r: Rect, off: number) {
    const [x0, x1, z0, z1] = r;
    const xs = uniq([x0, x1, ...rear.map((p) => p[0]).filter((x) => x > x0 && x < x1)]);
    for (let i = 0; i + 1 < xs.length; i++) {
      const xa = xs[i];
      const xb = xs[i + 1];
      const ya = along(rear, xa);
      const yb = along(rear, xb);
      const len = Math.hypot(xb - xa, yb - ya);
      if (len < 1e-9) continue;
      const nx = -(yb - ya) / len;
      const ny = (xb - xa) / len;
      const ax = xa + nx * off;
      const ay = ya + ny * off;
      const bx = xb + nx * off;
      const by = yb + ny * off;
      this.quad(piece, [[ax, ay, z0], [ax, ay, z1], [bx, by, z1], [bx, by, z0]]);
    }
  }

  /** Belka pionowa na tylnym obrysie przy x (od z0 do z1): hw wzdłuż obrysu, hh na zewnątrz, środek odsunięty o `off`. */
  rearBeam(piece: Piece, rear: readonly Pt[], x: number, z0: number, z1: number, hw: number, hh: number, off: number) {
    const [t, n] = segmentFrame(rear, segmentAt(rear, x));
    const y = along(rear, x);
    const cx = x + n[0] * off;
    const cy = y + n[1] * off;
    piece.beam(this.p(cx, cy, z0), this.p(cx, cy, z1), hw / 1000, hh / 1000, this.d(t[0], t[1], 0));
  }
}

/** Korpus: przekroje x z obrysu z góry, w każdym profil z boku (wierzch, spód) między przodem a tyłem obrysu. */
function qscBody(d: Draw, body: Piece, grille: Piece | null, b: QscBody) {
  const xs = uniq([...b.front.map((p) => p[0]), ...b.rear.map((p) => p[0]), ...b.cuts]);
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const ds = uniq([...b.top.map((p) => p[0]), ...b.bottom.map((p) => p[0]), ...b.depths]);
  const edge = (x: number) => (b.chamfer > 0 ? Math.max(0, b.chamfer - Math.min(x - x0, x1 - x)) : 0);
  const zt = (x: number, y: number) => {
    let z = along(b.top, y);
    const r = b.recess;
    if (r && x > r.x0 && x < r.x1 && y >= r.y0) z = Math.min(z, r.z);
    return z - edge(x);
  };
  const zb = (x: number, y: number) => along(b.bottom, y) + edge(x);
  const slices = xs.map((x) => {
    const yf = along(b.front, x);
    const yr = Math.max(yf, along(b.rear, x));
    const ys = [yf, ...ds.map((y) => Math.min(yr, Math.max(yf, y))), yr];
    return { x, top: ys.map((y): V3 => [x, y, zt(x, y)]), bot: ys.map((y): V3 => [x, y, zb(x, y)]) };
  });
  const K = slices[0].top.length;
  const g = b.grille;
  for (let j = 0; j + 1 < slices.length; j++) {
    const a = slices[j];
    const c = slices[j + 1];
    for (let k = 0; k + 1 < K; k++) {
      d.quad(body, [a.top[k], c.top[k], c.top[k + 1], a.top[k + 1]]);
      d.quad(body, [a.bot[k], a.bot[k + 1], c.bot[k + 1], c.bot[k]]);
    }
    if (g && grille && a.x >= g[0] - 1e-9 && c.x <= g[1] + 1e-9) {
      const level = (s: typeof a, z: number): V3 => [s.bot[0][0], s.bot[0][1], Math.min(s.top[0][2], Math.max(s.bot[0][2], z))];
      const a0 = level(a, g[2]);
      const a1 = level(a, g[3]);
      const c0 = level(c, g[2]);
      const c1 = level(c, g[3]);
      d.quad(body, [a.bot[0], c.bot[0], c0, a0]);
      d.quad(grille, [a0, c0, c1, a1]);
      d.quad(body, [a1, c1, c.top[0], a.top[0]]);
    } else {
      d.quad(body, [a.bot[0], c.bot[0], c.top[0], a.top[0]]);
    }
    d.quad(body, [a.bot[K - 1], a.top[K - 1], c.top[K - 1], c.bot[K - 1]]);
  }
  const first = slices[0];
  const last = slices[slices.length - 1];
  for (let k = 0; k + 1 < K; k++) {
    d.quad(body, [first.bot[k], first.top[k], first.top[k + 1], first.bot[k + 1]]);
    d.quad(body, [last.bot[k], last.bot[k + 1], last.top[k + 1], last.top[k]]);
  }
}

/** Punkt na boku obrysu (x > 0 dla `sign` 1, x < 0 dla −1) na głębokości y i normalna na zewnątrz. */
function sideAt(rear: readonly Pt[], y: number, sign: number): [number, Pt] {
  for (let i = 0; i + 1 < rear.length; i++) {
    const [xa, ya] = rear[i];
    const [xb, yb] = rear[i + 1];
    if (sign * xa > 0 && sign * xb > 0 && (ya - y) * (yb - y) <= 0 && Math.abs(yb - ya) > 1e-9) {
      return [xa + ((xb - xa) * (y - ya)) / (yb - ya), segmentFrame(rear, i)[1]];
    }
  }
  return [sign * Math.max(...rear.map((p) => Math.abs(p[0]))), [sign, 0]];
}

function qscK2(spec: QscK2, prefix: string): MeyerMesh[] {
  const parts = new Pieces(prefix);
  const body = parts.of(QSC.body);
  const grille = parts.of(QSC.grille);
  const d = new Draw(spec.socket[0], spec.socket[1], spec.height / 2);
  const b = spec.body;
  qscBody(d, body, grille, b);
  const topAt = (y: number) => along(b.top, y);

  // Odlew uchwytu na wierzchu: końce na wierzchu obok wnęki, środek nad wnęką (węższy).
  const cast = parts.of(QSC.cast);
  const bar = spec.bar;
  d.box(cast, bar.x0, bar.wx0, bar.y0, bar.y1, bar.z0, bar.z1);
  d.box(cast, bar.wx1, bar.x1, bar.y0, bar.y1, bar.z0, bar.z1);
  d.box(cast, bar.wx0, bar.wx1, bar.wy0, bar.wy1, bar.z0, bar.z1);

  // Punkty M10 na wierzchu i M8 na bokach.
  const metal = parts.of(QSC.metal);
  const hole = parts.of(QSC.hole);
  for (const [x, y] of spec.m10) d.cyl(metal, [x, y, topAt(y) - 1.5], [x, y, topAt(y) + 0.8], 13, 20);
  for (const sign of [-1, 1]) {
    const [x, n] = sideAt(b.rear, spec.m8[0], sign);
    const [y, z] = spec.m8;
    d.cyl(metal, [x - n[0] * 1.5, y - n[1] * 1.5, z], [x + n[0] * 1, y + n[1] * 1, z], 15.5, 20);
    d.cyl(hole, [x, y, z], [x + n[0] * 1.3, y + n[1] * 1.3, z], 6, 12);
  }

  // Nóżki pod frontem; płytka logo z napisem i diodą na maskownicy.
  const rubber = parts.of(QSC.rubber);
  for (const [x, y, r] of spec.feet) d.cyl(rubber, [x, y, 0], [x, y, along(b.bottom, y) + 0.5], r, 16);
  const [y0, y1] = spec.badgeY;
  d.box(parts.of(QSC.badge), spec.badge[0], spec.badge[1], y0, y1, spec.badge[2], spec.badge[3]);
  d.box(parts.of(QSC.logo), spec.logo[0], spec.logo[1], y0 - 0.3, y0 + 0.5, spec.logo[2], spec.logo[3]);
  d.box(parts.of(QSC.led), spec.led[0], spec.led[1], y0 - 0.3, y0 + 0.5, spec.led[2], spec.led[3]);

  // Tył: moduł wzmacniacza (panel, radiator, wyświetlacz), wnęka i odlew uchwytu na skosie, nóżki monitorowe.
  d.rearDecal(parts.of(QSC.module), b.rear, spec.module, 0.6);
  d.rearDecal(parts.of(QSC.panel), b.rear, spec.panel, 1);
  d.rearDecal(parts.of(QSC.heatsink), b.rear, spec.heatsink, 1);
  d.rearDecal(parts.of(QSC.lcd), b.rear, spec.lcd, 1.4);
  d.rearDecal(hole, b.rear, spec.pocket, 0.6);
  const [hx, hz0, hz1] = spec.handle;
  d.rearBeam(cast, b.rear, hx, hz0, hz1, 13.75, 8, -6);
  for (const [x, z0, z1] of spec.bevelFeet) d.rearBeam(rubber, b.rear, x, z0, z1, 15, 3, 2);
  return parts.done();
}

/** Prostokąt zaokrąglony (x, z) — środek, połowy boków, promień; łuki po 4 odcinki. */
function rounded(cx: number, cz: number, hw: number, hh: number, r: number): Pt[] {
  const out: Pt[] = [];
  const corners: [number, number, number][] = [[hw - r, hh - r, 0], [-(hw - r), hh - r, 90], [-(hw - r), -(hh - r), 180], [hw - r, -(hh - r), 270]];
  for (const [x, z, a0] of corners) {
    for (let k = 0; k <= 4; k++) {
      const a = ((a0 + (k * 90) / 4) * Math.PI) / 180;
      out.push([cx + x + r * Math.cos(a), cz + z + r * Math.sin(a)]);
    }
  }
  return out;
}

function qscKs(prefix: string): MeyerMesh[] {
  const parts = new Pieces(prefix);
  const body = parts.of(QSC.body);
  const d = new Draw(KS.socket[0], KS.socket[1], KS.height / 2);
  qscBody(d, body, null, KS.body);
  const back = 741.7;

  // Front: płyta (owal), kołnierze i otwory, logo pod płytą.
  const half = KS.baffle;
  const outline: Pt[] = [...half.map(([x, z]): Pt => [x, z]).reverse(), ...half.slice(1, -1).map(([x, z]): Pt => [-x, z])];
  d.prismY(parts.of(QSC.baffle), outline, -0.4, 0.5);
  const flange = parts.of(QSC.flange);
  const hole = parts.of(QSC.hole);
  for (const z of KS.ports) {
    d.prismY(flange, rounded(0, z, KS.flange[0], KS.flange[1], KS.flange[2]), -1.6, -0.2);
    d.prismY(hole, rounded(0, z, KS.opening[0], KS.opening[1], KS.opening[2]), -1.9, -1.4);
  }
  for (const z of KS.rearPorts) {
    d.prismY(flange, rounded(0, z, KS.rearFlange[0], KS.rearFlange[1], KS.rearFlange[2]), back - 0.5, back + 1.5);
    d.prismY(hole, rounded(0, z, KS.rearOpening[0], KS.rearOpening[1], KS.rearOpening[2]), back + 1.3, back + 1.8);
  }
  d.box(parts.of(QSC.badge), KS.badge[0], KS.badge[1], -0.8, 0.5, KS.badge[2], KS.badge[3]);
  d.box(parts.of(QSC.logo), KS.logo[0], KS.logo[1], -1.1, -0.6, KS.logo[2], KS.logo[3]);

  // Wierzch: płyta uchwytów z dwoma otworami, płyta gniazda M20 z otworem.
  const cast = parts.of(QSC.cast);
  const top = KS.plateTop;
  d.box(cast, KS.handles[0], KS.handles[1], KS.handles[2], KS.handles[3], 617, top);
  for (const [g0, g1] of KS.grips) d.box(hole, -KS.gripX, KS.gripX, g0, g1, top - 0.5, top + 0.2);
  d.box(cast, KS.socketPlate[0], KS.socketPlate[1], KS.socketPlate[2], KS.socketPlate[3], 617, top);
  d.cyl(hole, [0, KS.socket[1], top - 0.5], [0, KS.socket[1], top + 0.2], 11.8, 20);

  // Nóżki na spodzie, nóżki na lewym boku, gniazda na nóżki i M20 na prawym boku.
  const rubber = parts.of(QSC.rubber);
  const side = 193.1;
  for (const x of KS.footX) for (const [y0, y1] of KS.footY) d.box(rubber, x - 20, x + 20, y0, y1, 0, 15.7);
  for (const [y0, y1] of KS.footY) {
    for (const [z0, z1] of KS.sideZ) {
      d.box(rubber, side - 0.5, side + KS.sideFoot, y0, y1, z0, z1);
      d.box(hole, -side - 0.4, -side + 0.5, y0, y1, z0, z1);
    }
  }
  const [py0, py1, pz0, pz1] = KS.sidePlate;
  d.box(cast, -side - 1.5, -side + 2, py0, py1, pz0, pz1);
  d.cyl(hole, [-side - 1.8, KS.sideHole[0], KS.sideHole[1]], [-side - 1, KS.sideHole[0], KS.sideHole[1]], 11.8, 20);

  // Tył: moduł (panel, wyświetlacz), listwy ochronne, kółka.
  d.box(parts.of(QSC.module), KS.module[0], KS.module[1], back - 0.5, back + 1.5, KS.module[2], KS.module[3]);
  d.box(parts.of(QSC.panel), KS.panel[0], KS.panel[1], back + 1.4, back + 2, KS.panel[2], KS.panel[3]);
  d.box(parts.of(QSC.lcd), KS.lcd[0], KS.lcd[1], back + 1.9, back + 2.4, KS.lcd[2], KS.lcd[3]);
  const metal = parts.of(QSC.metal);
  for (const [x0, x1] of KS.rails) d.box(metal, x0, x1, back - 0.5, back + 11.1, KS.railZ[0], KS.railZ[1]);
  const caster = parts.of(QSC.caster);
  const wheel = parts.of(QSC.wheel);
  for (const x of KS.casterX) {
    for (const [z, z0, z1] of KS.casterZ) {
      d.box(caster, x - 33.6, x + 33.6, back - 0.5, back + 4.3, z0, z1);
      d.box(caster, x - 19, x - 16, back + 4.3, 826, z - 12, z + 40);
      d.box(caster, x + 16, x + 19, back + 4.3, 826, z - 12, z + 40);
      d.cyl(wheel, [x - 16, 814, z], [x + 16, 814, z], 37, 24);
    }
  }
  return parts.done();
}

/**
 * KS212C na boku (u443, instrukcja QSC KS Series): leży na lewym boku — na nóżkach (8,1 mm), prawy bok z gniazdami na nóżki
 * i gniazdem M20 u góry; w stosie (najwyżej 2) nóżki skrzyni wyżej wchodzą w gniazda skrzyni niżej, więc skok stosu to szerokość
 * skrzyni bez nóżek (386,2 mm; głębokości gniazd rysunek nie podaje — przyjęte na całe nóżki). Wysokość na boku 394,3 mm.
 */
export const QSC_KS_SIDE = {
  height: (2 * -KS.body.front[0][0] + KS.sideFoot) / 1000,
  pitch: (2 * -KS.body.front[0][0]) / 1000,
  max: 2,
} as const;

/**
 * Bryła KS212C położona na lewym boku: obrót wokół osi x (lewy bok w dół: y → −z, z → y), w poziomie (0, 0) w osi gniazda M20
 * prawego boku, wysokość od środka między spodem nóżek a prawym bokiem.
 */
function laid(meshes: MeyerMesh[]): MeyerMesh[] {
  const sx = (KS.socket[1] - KS.sideHole[0]) / 1000;
  const sy = (KS.sideHole[1] - KS.height / 2) / 1000;
  const sz = -KS.sideFoot / 2000;
  return meshes.map((mesh) => {
    const positions = new Float32Array(mesh.positions.length);
    const normals = new Float32Array(mesh.normals.length);
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < positions.length; k += 3) {
      const [x, y, z] = [mesh.positions[k], mesh.positions[k + 1], mesh.positions[k + 2]];
      positions[k] = x - sx;
      positions[k + 1] = z - sy;
      positions[k + 2] = -y - sz;
      normals[k] = mesh.normals[k];
      normals[k + 1] = mesh.normals[k + 2];
      normals[k + 2] = -mesh.normals[k + 1];
      for (let d = 0; d < 3; d++) {
        min[d] = Math.min(min[d], positions[k + d]);
        max[d] = Math.max(max[d], positions[k + d]);
      }
    }
    return { ...mesh, positions, normals, min, max };
  });
}

/** Siatki modelu QSC (pierwsza — korpus), w układzie gotowych modeli głośników. */
export function qscMeshes(model: QscModel): MeyerMesh[] {
  return cached(`qsc:${model}`, () => {
    const prefix = `library:${model}`;
    if (model === 'QSC-KS212C-side') return laid(qscKs(prefix));
    if (model === 'QSC-KS212C') return qscKs(prefix);
    return qscK2(model === 'QSC-K10.2' ? K10 : K12, prefix);
  });
}
