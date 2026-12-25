/*
 * Scenografia (u523, rodzaj `scenery`): płyty wycinane według projektu 2D — na razie scenografia Gatsby (Art Deco) wokół ekranu:
 * - bok B1 — prostokąt 110 × 300 cm (plik GATSBY-DEKOR-BACKDROP-1.dxf),
 * - bok B2 — 110 × 300 cm z łukiem w górnym narożniku (…-2.dxf),
 * - bok B3 — 110 × 215,18 cm z tym samym łukiem (…-3.dxf),
 * - góra nad ekranem — 280 cm: 139,46 cm o wysokości 70 cm, dalej 50,27 cm (…-GÓRA-NAD-EKRANEM.dxf),
 * - dekor stojący „wnęka” (u524, plik STOJĄCY DEKOR - WNĘKA-1.ai, rysunek 1:1) — trzy warstwy płyt: z tyłu czarne skrzydła,
 *   przed nimi złote pasy, z przodu czarny środek 100 cm w barkach (200 cm), szczyt 220 cm, dół 59,6 cm; całość 211,24 × 220 cm.
 * Łuk (B2, B3): krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm (z pliku DXF), `SCENERY.corner.segments` odcinków.
 * Każdy element jest lewy albo prawy (patrząc na scenę): łuk B2 i B3 — w zewnętrznym narożniku, wyższa część góry — od środka,
 * jak w projekcie SCENA-BACKDROP-1.ai. Nadruk (białe pasy Art Deco, na B3 też złote) — z tego projektu, osobno dla lewego
 * i prawego elementu: trójkąty w `sceneryPrints.json` [mm], u — od lewej krawędzi patrząc na front, v — od dołu.
 * Bryła: płyta grubości `thickness` (domyślnie 2 cm — do potwierdzenia), przodem w +x, środek obrysu w (0, 0), spód w z = 0;
 * nadruk 2 mm przed frontem. Kolor płyty z ustawień (domyślnie jak w projekcie). Dekor stojący — płyty warstw jedna za drugą
 * (każda grubości `thickness`), kolor płyt czarnych i złotych (`accent`) z ustawień; środek dekoru w osi y = 0.
 * Komplet „Backdrop Gatsby” (`scenerySet`): 8 elementów w grupach (bok lewy, bok prawy, góra nad ekranem) wokół miejsca na ekran
 * 3,40 m (w projekcie ekran 3,5 m zachodzi po 5 cm za boki B1), góra na wierzchu boków B1 (3 m).
 * Łączenie (szybkie łączenie dwóch zaznaczonych elementów): element dosuwa się krawędzią do drugiego (fronty w jednej linii,
 * ta sama wysokość podstawy), góra staje na wierzchu boku; rozłączenie — „Rozgrupuj”.
 * Spadająca gwiazda (u558, `falling-star`): gwiazda na ogonie z dwiema podstawami — kształty i liczby w `visualizationFallingStar.ts`;
 * dwie warstwy płyt (ogon z tyłu, gwiazda przed nim), rowki na froncie gwiazdy, podstawy prostopadle do ogona; strona — ogon w lewo
 * albo w prawo.
 * Te same liczby: `mavinci_cad/scenery.py` w wizualizatorze i `VisualizationScenery.swift` na Macu (nadruk — kopie
 * `mavinci_cad/data/scenery_prints.json` i `VisualizationSceneryPrints.swift`, zgodność: `scripts/ci/check-scenery-prints.mjs`).
 */

import {
  FALLING_STAR, FALLING_STAR_PIECE, fallingStarBase, fallingStarGrooveColor, fallingStarGrooves, fallingStarStar, fallingStarTail, fallingStarY,
} from './visualizationFallingStar';
import type { MeyerMesh } from './visualizationMeyer';
import type { SceneItem } from './visualizationScene';
import { Pieces, cached, mm, type Piece } from './visualizationStructures';
import PRINTS from './sceneryPrints.json';

type V3 = [number, number, number];
type P2 = [number, number];

export type SceneryPiece = 'gatsby-b1' | 'gatsby-b2' | 'gatsby-b3' | 'gatsby-top' | 'gatsby-stand' | 'falling-star';
export type ScenerySide = 'left' | 'right';

export interface SceneryPieceInfo {
  value: SceneryPiece;
  label: string;
  /** Szerokość × wysokość [m] (góra — długość × wysokość wyższej części). */
  w: number;
  h: number;
  /** Kolor płyty w projekcie. */
  color: string;
  /** Góra nad ekranem (staje na wierzchu boku). */
  top: boolean;
  /** Element lewy i prawy (łuk, nadruk); `false` — jeden element. */
  sided: boolean;
  /** Nadruk z projektu. */
  printed: boolean;
}

export const SCENERY_PIECES: readonly SceneryPieceInfo[] = [
  { value: 'gatsby-b1', label: 'Bok B1 (110 × 300 cm)', w: 1.1, h: 3.0, color: '#c9b375', top: false, sided: true, printed: true },
  { value: 'gatsby-b2', label: 'Bok B2 z łukiem (110 × 300 cm)', w: 1.1, h: 3.0, color: '#c9b375', top: false, sided: true, printed: true },
  { value: 'gatsby-b3', label: 'Bok B3 z łukiem (110 × 215 cm)', w: 1.1, h: 2.1518, color: '#404041', top: false, sided: true, printed: true },
  { value: 'gatsby-top', label: 'Góra nad ekranem (280 × 70 cm)', w: 2.8, h: 0.7, color: '#58595b', top: true, sided: true, printed: true },
  { value: 'gatsby-stand', label: 'Dekor stojący — wnęka (211 × 220 cm)', w: 2.1124, h: 2.2, color: '#1d1d1b', top: false, sided: false, printed: false },
  // Spadająca gwiazda (u558): strona — ogon w lewo albo w prawo.
  {
    value: 'falling-star', label: 'Spadająca gwiazda (gwiazda, ogon, 2 podstawy)', w: FALLING_STAR.w, h: FALLING_STAR.h, color: FALLING_STAR.color,
    top: false, sided: true, printed: false,
  },
];
export const SCENERY_SIDES: readonly { value: ScenerySide; label: string }[] = [
  { value: 'left', label: 'Lewy' },
  { value: 'right', label: 'Prawy' },
];

/** Wymiary [m] (opis na górze pliku). */
export const SCENERY = {
  /** Łuk B2 i B3: szerokość, wysokość, ramię krzywej Béziera, odcinki. */
  corner: { w: 1.0984, h: 0.8472, handle: 0.6066, segments: 24 },
  /** Góra nad ekranem: długość części o pełnej wysokości (70 cm) i wysokość reszty. */
  top: { full: 1.3946, low: 0.5027 },
  thickness: { min: 0.003, max: 0.3, default: 0.02 },
  /** Nadruk przed frontem płyty. */
  printGap: 0.002,
  /** Komplet: miejsce na ekran między bokami B1 i wysokość spodu góry nad ekranem. */
  set: { gap: 3.4, topZ: 3.0 },
  /**
   * Dekor stojący „wnęka” (u524): płyty patrząc na front — y od osi środka (w prawo), z od podłogi [m], przeciwnie do ruchu
   * wskazówek zegara; warstwa 0 — z tyłu. Z rysunku 1:1 (1 pt = 0,3528 mm), podłoga pod środkiem; dolne narożniki skrzydeł, na
   * rysunku 8–9 mm niżej, na podłodze. Prawe skrzydło jest na rysunku 2,5 cm wyżej niż lewe — tak zostało.
   */
  stand: {
    accent: '#d3bb73',
    layers: 3,
    panels: [
      { layer: 0, accent: false, points: [[-0.7323, 0], [-0.3181, 0], [-0.42, 1.253], [-1.0551, 1.0548]] },
      { layer: 0, accent: false, points: [[0.3181, 0], [0.7324, 0], [1.0573, 1.0799], [0.4225, 1.2813]] },
      { layer: 1, accent: true, points: [[-0.5266, 0], [-0.2286, 0], [-0.2286, 1.786], [-0.7714, 1.6017]] },
      { layer: 1, accent: true, points: [[0.2286, 0], [0.5266, 0], [0.7714, 1.6004], [0.2286, 1.7846]] },
      { layer: 2, accent: false, points: [[-0.298, 0], [0.298, 0], [0.5, 2.0], [0, 2.2], [-0.5, 2.0]] },
    ],
  },
} as const;

/** Element scenografii: kształt, strona, wymiary, grubość, kolor płyty i nadruk. */
export interface ScenerySpec {
  piece: SceneryPiece;
  side: ScenerySide;
  w: number;
  h: number;
  thickness: number;
  color: string;
  /** Kolor płyt złotych dekoru stojącego. */
  accent: string;
  print: boolean;
  top: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits;

export const sceneryInfo = (piece: SceneryPiece): SceneryPieceInfo => SCENERY_PIECES.find((p) => p.value === piece) ?? SCENERY_PIECES[0];
export const isSceneryPiece = (v: unknown): v is SceneryPiece => SCENERY_PIECES.some((p) => p.value === v);
export const isScenerySide = (v: unknown): v is ScenerySide => v === 'left' || v === 'right';

/** Strona w panelu elementu: lewy / prawy, spadająca gwiazda (u558) — ogon w lewo / w prawo. */
export const scenerySideLabel = (piece: SceneryPiece, side: ScenerySide) => (piece === FALLING_STAR_PIECE
  ? `Ogon w ${side === 'left' ? 'lewo' : 'prawo'}` : SCENERY_SIDES.find((s) => s.value === side)?.label ?? side);

/** Grubość płyty nowego elementu: 2 cm, spadająca gwiazda (u558) — 1 cm z kart. */
export const sceneryThicknessDefault = (piece: SceneryPiece) => (piece === FALLING_STAR_PIECE ? FALLING_STAR.thickness : SCENERY.thickness.default);

/** Nazwa elementu: „Gatsby — bok B1 lewy”, „Gatsby — góra nad ekranem prawa”, „Spadająca gwiazda — ogon w lewo”. */
export function sceneryLabel(piece: SceneryPiece, side: ScenerySide): string {
  if (piece === FALLING_STAR_PIECE) return `Spadająca gwiazda — ogon w ${side === 'left' ? 'lewo' : 'prawo'}`;
  if (piece === 'gatsby-stand') return 'Gatsby — dekor stojący (wnęka)';
  if (piece === 'gatsby-top') return `Gatsby — góra nad ekranem ${side === 'left' ? 'lewa' : 'prawa'}`;
  return `Gatsby — bok ${piece.slice(-2).toUpperCase()} ${side === 'left' ? 'lewy' : 'prawy'}`;
}

/** Wpis palety `kształt:strona` (np. `gatsby-b2:left`) albo `set:gatsby` (komplet). */
export function sceneryPreset(preset: string | null | undefined): { piece: SceneryPiece; side: ScenerySide } | null {
  const [piece, side] = String(preset ?? '').split(':');
  return isSceneryPiece(piece) && isScenerySide(side) ? { piece, side } : null;
}

/** Element scenografii z parametrów (kształt i strona, grubość w granicach, kolor płyty, kolor płyt złotych, nadruk). */
export function sceneryOf(item: Pick<SceneItem, 'params'>): ScenerySpec {
  const p = item.params;
  const info = sceneryInfo(isSceneryPiece(p.piece) ? p.piece : 'gatsby-b1');
  const T = SCENERY.thickness;
  const thickness = typeof p.thickness === 'number' && Number.isFinite(p.thickness) ? clamp(p.thickness, T.min, T.max) : sceneryThicknessDefault(info.value);
  const hex = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
  return {
    piece: info.value, side: info.sided && p.side === 'right' ? 'right' : 'left', w: info.w, h: info.h, thickness,
    color: hex(p.color, info.color), accent: info.value === 'gatsby-stand' ? hex(p.accent, SCENERY.stand.accent) : SCENERY.stand.accent,
    print: info.printed && p.print !== false, top: info.top,
  };
}

/** Liczba warstw płyt (dekor stojący — trzy, jedna za drugą; spadająca gwiazda — ogon i gwiazda przed nim). */
export const sceneryLayers = (piece: SceneryPiece): number => (piece === 'gatsby-stand' ? SCENERY.stand.layers : piece === FALLING_STAR_PIECE ? 2 : 1);

/** Punkty krzywej Béziera od `p0` do `p3` (bez `p0`). */
function bezier(p0: P2, p1: P2, p2: P2, p3: P2, n: number): P2[] {
  const out: P2[] = [];
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const s = 1 - t;
    const a = s * s * s;
    const b = 3 * s * s * t;
    const c = 3 * s * t * t;
    const d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}

/**
 * Obrys elementu patrząc na front [m]: u od lewej krawędzi, v od dołu, przeciwnie do ruchu wskazówek zegara. Rysunki DXF:
 * B2 — łuk w prawym górnym narożniku, B3 — w lewym, góra — wyższa część z prawej; lewy B2, prawy B3 i prawa góra — odbite.
 */
export function sceneryOutline(piece: SceneryPiece, side: ScenerySide): P2[] {
  const C = SCENERY.corner;
  const info = sceneryInfo(piece);
  const W = info.w;
  const H = info.h;
  let ring: P2[];
  if (piece === 'gatsby-b2') {
    const p0: P2 = [W, H - C.h];
    const p3: P2 = [W - C.w, H];
    ring = [[0, 0], [W, 0], p0, ...bezier(p0, [W, H - C.h + C.handle], [W - C.w + C.handle, H], p3, C.segments), [0, H]];
  } else if (piece === 'gatsby-b3') {
    const p0: P2 = [C.w, H];
    const p3: P2 = [0, H - C.h];
    ring = [[0, 0], [W, 0], [W, H], p0, ...bezier(p0, [C.w - C.handle, H], [0, H - C.h + C.handle], p3, C.segments)];
  } else if (piece === 'gatsby-top') {
    const T = SCENERY.top;
    ring = [[0, 0], [W, 0], [W, H], [W - T.full, H], [W - T.full, T.low], [0, T.low]];
  } else {
    ring = [[0, 0], [W, 0], [W, H], [0, H]];
  }
  const mirrored = (piece === 'gatsby-b2' && side === 'left') || (piece !== 'gatsby-b2' && piece !== 'gatsby-b1' && side === 'right');
  return mirrored ? ring.map(([u, v]): P2 => [W - u, v]).reverse() : ring;
}

/** Obrys jako wielokąty wypukłe (przód i tył płyty): góra — dwa prostokąty, reszta — cały obrys. */
export function sceneryConvexParts(piece: SceneryPiece, side: ScenerySide): P2[][] {
  if (piece !== 'gatsby-top') return [sceneryOutline(piece, side)];
  const W = sceneryInfo(piece).w;
  const T = SCENERY.top;
  const H = sceneryInfo(piece).h;
  const low: [number, number] = side === 'left' ? [0, W - T.full] : [T.full, W];
  const full: [number, number] = side === 'left' ? [W - T.full, W] : [0, T.full];
  return [
    [[low[0], 0], [low[1], 0], [low[1], T.low], [low[0], T.low]],
    [[full[0], 0], [full[1], 0], [full[1], H], [full[0], H]],
  ];
}

/** Nadruk elementu: warstwy (kolor, trójkąty u, v w mm przeciwnie do ruchu wskazówek zegara patrząc na front). */
export function sceneryPrint(piece: SceneryPiece, side: ScenerySide): readonly { color: string; tris: readonly number[] }[] {
  const all = PRINTS as Record<string, Record<string, { color: string; tris: number[] }[]>>;
  return all[piece]?.[side] ?? [];
}

/** Płyta elementu w układzie elementu: y w poprzek (w prawo patrząc na front), z od spodu; kolor płyty albo złoty, warstwa od tyłu. */
export interface SceneryPanel { accent: boolean; layer: number; parts: P2[][]; ring: P2[] }

/** Płyty elementu (boki i góra — jedna płyta z obrysu, dekor stojący — płyty warstw, spadająca gwiazda — ogon i gwiazda). */
export function sceneryPanels(piece: SceneryPiece, side: ScenerySide): SceneryPanel[] {
  if (piece === FALLING_STAR_PIECE) {
    const tail = fallingStarTail(side);
    const star = fallingStarStar(side);
    const cy = fallingStarY(side, FALLING_STAR.star.center[0]);
    const cz = FALLING_STAR.star.center[1];
    return [
      { accent: false, layer: 0, parts: tail.tris, ring: tail.ring },
      { accent: false, layer: 1, parts: star.map((p, i): P2[] => [[cy, cz], p, star[(i + 1) % star.length]]), ring: star },
    ];
  }
  if (piece === 'gatsby-stand') {
    return SCENERY.stand.panels.map((p) => {
      const ring = p.points.map(([y, z]): P2 => [y, z]);
      return { accent: p.accent, layer: p.layer, parts: [ring], ring };
    });
  }
  const hw = sceneryInfo(piece).w / 2;
  const shift = (poly: P2[]) => poly.map(([u, v]): P2 => [u - hw, v]);
  return [{ accent: false, layer: 0, parts: sceneryConvexParts(piece, side).map(shift), ring: shift(sceneryOutline(piece, side)) }];
}

/** Front elementu (przód płyty najbliżej widowni, bez nadruku) w układzie elementu [m]. */
export const sceneryFront = (spec: ScenerySpec) => (sceneryLayers(spec.piece) * spec.thickness) / 2;

/** Obrys na rzucie w układzie elementu (płyty z nadrukiem). */
export function sceneryFootprint(spec: ScenerySpec): { x0: number; x1: number; y0: number; y1: number } {
  const ys = sceneryPanels(spec.piece, spec.side).flatMap((p) => p.ring.map(([y]) => y));
  const front = sceneryFront(spec);
  // Spadająca gwiazda (u558): podstawy po 30 cm przed i za osią ogona.
  const reach = spec.piece === FALLING_STAR_PIECE ? FALLING_STAR.base.length / 2 : 0;
  const axis = -spec.thickness / 2;
  return {
    x0: Math.min(-front, axis - reach), x1: Math.max(front + (spec.print ? SCENERY.printGap : 0), axis + reach), y0: Math.min(...ys), y1: Math.max(...ys),
  };
}

/** Wierzch elementu nad spodem [m]. */
export const sceneryTop = (spec: ScenerySpec) => spec.h;

/**
 * Bryła (u523, dekor stojący — u524): płyty z obrysów (przód, tył, boki; kolejne warstwy jedna przed drugą) i nadruk przed
 * frontem; części według koloru.
 */
export function sceneryMeshes(spec: ScenerySpec): MeyerMesh[] {
  const id = `scenery:${spec.piece}:${spec.side}:${mm(spec.thickness)}:${spec.color}:${spec.accent}:${spec.print ? 1 : 0}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    const t = spec.thickness;
    const layers = sceneryLayers(spec.piece);
    const at = (y: number, z: number, x: number): V3 => [x, y, z];
    let front = 0;
    for (const panel of sceneryPanels(spec.piece, spec.side)) {
      const body = parts.of(panel.accent ? spec.accent : spec.color);
      const x0 = (-layers * t) / 2 + panel.layer * t;
      const x1 = x0 + t;
      front = Math.max(front, x1);
      for (const poly of panel.parts) {
        body.flat(poly.map(([y, z]) => at(y, z, x1)), [1, 0, 0]);
        body.flat(poly.map(([y, z]) => at(y, z, x0)), [-1, 0, 0]);
      }
      const ring = panel.ring;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const dy = b[0] - a[0];
        const dz = b[1] - a[1];
        const l = Math.hypot(dy, dz);
        if (l < 1e-9) continue;
        body.flat([at(a[0], a[1], x0), at(b[0], b[1], x0), at(b[0], b[1], x1), at(a[0], a[1], x1)], [0, dz / l, -dy / l]);
      }
    }
    if (spec.piece === FALLING_STAR_PIECE) fallingStarExtras(parts, spec, front);
    if (spec.print) {
      const x = front + SCENERY.printGap;
      const hw = spec.w / 2;
      const n: V3 = [1, 0, 0];
      for (const layer of sceneryPrint(spec.piece, spec.side)) {
        const piece: Piece = parts.of(layer.color, 'print');
        const tr = layer.tris;
        for (let k = 0; k + 5 < tr.length; k += 6) {
          piece.tri(
            at(tr[k] / 1000 - hw, tr[k + 1] / 1000, x), at(tr[k + 2] / 1000 - hw, tr[k + 3] / 1000, x), at(tr[k + 4] / 1000 - hw, tr[k + 5] / 1000, x),
            n, n, n,
          );
        }
      }
    }
    return parts.done();
  });
}

/**
 * Spadająca gwiazda (u558): rowki przed frontem gwiazdy (kolor płyty przyciemniony) i podstawy prostopadle do ogona — płyty
 * w płaszczyźnie (x, z) w osi ogona, grubości płyty, w osiach nacięć.
 */
function fallingStarExtras(parts: Pieces, spec: ScenerySpec, front: number) {
  const grooves = parts.of(fallingStarGrooveColor(spec.color));
  const x = front + FALLING_STAR.star.gap;
  for (const quad of fallingStarGrooves(spec.side)) grooves.flat(quad.map(([y, z]): V3 => [x, y, z]), [1, 0, 0]);
  const body = parts.of(spec.color);
  const t = spec.thickness;
  const axis = -t / 2;
  const ring = fallingStarBase();
  for (const u of FALLING_STAR.base.at) {
    const y = fallingStarY(spec.side, u);
    const y0 = y - t / 2;
    const y1 = y + t / 2;
    body.flat(ring.map(([bx, z]): V3 => [axis + bx, y1, z]), [0, 1, 0]);
    body.flat(ring.map(([bx, z]): V3 => [axis + bx, y0, z]), [0, -1, 0]);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      if (l < 1e-9) continue;
      body.flat([[axis + a[0], y0, a[1]], [axis + b[0], y0, b[1]], [axis + b[0], y1, b[1]], [axis + a[0], y1, a[1]]], [dz / l, 0, -dx / l]);
    }
  }
}

// MARK: Łączenie

/** Kierunki elementów zgodne (±0,5°). */
function sameDirection(a: number, b: number): boolean {
  const d = (((a - b) % 360) + 360) % 360;
  return Math.min(d, 360 - d) <= 0.5;
}

/**
 * Dosunięcie przy łączeniu dwóch elementów scenografii o tym samym kierunku: góra nad ekranem staje na wierzchu boku (lewa —
 * lewym końcem równo z lewą krawędzią boku, prawa — prawym), inaczej drugi element dosuwa się krawędzią z tej strony, po której
 * leży (fronty w jednej linii, ta sama wysokość podstawy). `null` — to nie para scenografii albo już na miejscu.
 */
export function sceneryAnchor(a: SceneItem, b: SceneItem): { id: string; dx: number; dy: number; dz: number; text: string } | null {
  if (a.kind !== 'scenery' || b.kind !== 'scenery' || !sameDirection(a.rotation, b.rotation)) return null;
  const sa = sceneryOf(a);
  const sb = sceneryOf(b);
  const [fixed, moved, F, M] = sa.top && !sb.top ? [b, a, sb, sa] as const : [a, b, sa, sb] as const;
  const r = (fixed.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const across = -(moved.x - fixed.x) * s + (moved.y - fixed.y) * c;
  const along = sceneryFront(F) - sceneryFront(M);
  const ff = sceneryFootprint(F);
  const fm = sceneryFootprint(M);
  let ty: number;
  let tz: number;
  let text: string;
  if (M.top && !F.top) {
    ty = M.side === 'left' ? ff.y0 - fm.y0 : ff.y1 - fm.y1;
    tz = fixed.z + F.h;
    text = `na wierzchu „${fixed.name}” (${round(tz, 2).toLocaleString('pl-PL')} m)`;
  } else {
    ty = across >= 0 ? ff.y1 - fm.y0 : ff.y0 - fm.y1;
    tz = fixed.z;
    text = `obok „${fixed.name}”`;
  }
  const dx = round(fixed.x + along * c - ty * s - moved.x);
  const dy = round(fixed.y + along * s + ty * c - moved.y);
  const dz = round(tz - moved.z);
  return dx || dy || dz ? { id: moved.id, dx, dy, dz, text } : null;
}

/** Narożniki obrysu elementu scenografii na rzucie. */
function corners(item: SceneItem): P2[] {
  const f = sceneryFootprint(sceneryOf(item));
  const r = (item.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return ([[f.x0, f.y0], [f.x1, f.y0], [f.x1, f.y1], [f.x0, f.y1]] as P2[]).map(([x, y]): P2 => [item.x + x * c - y * s, item.y + x * s + y * c]);
}

function segmentGap(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Najmniejsza odległość obrysów dwóch elementów na rzucie (narożnik do krawędzi) — z wysokością (góra nad bokiem). */
function gap(a: SceneItem, b: SceneItem): number {
  const ca = corners(a);
  const cb = corners(b);
  let best = Infinity;
  for (const [p, ring] of [...ca.map((p) => [p, cb] as const), ...cb.map((p) => [p, ca] as const)]) {
    for (let i = 0; i < 4; i++) best = Math.min(best, segmentGap(p, ring[i], ring[(i + 1) % 4]));
  }
  const za = [a.z, a.z + sceneryOf(a).h];
  const zb = [b.z, b.z + sceneryOf(b).h];
  const vertical = Math.max(0, zb[0] - za[1], za[0] - zb[1]);
  return Math.hypot(best, vertical);
}

/** Środek bryły elementu (do rozstrzygania remisów odległości). */
function middle(item: SceneItem): V3 {
  return [item.x, item.y, item.z + sceneryOf(item).h / 2];
}

/**
 * Para do łączenia z dwóch jednostek zaznaczenia (elementy albo grupy): najbliższe sobie elementy scenografii (przy równej
 * odległości obrysów — bliższe środkami: góra łączy się z bokiem B1 pod nią, nie z B2 obok), żeby boki i góra łączyły się
 * przy właściwych krawędziach, nie przy pierwszych elementach grup; `null` — w którejś jednostce nie ma scenografii.
 */
export function sceneryClosest(first: SceneItem[], second: SceneItem[]): [SceneItem, SceneItem] | null {
  let best: [SceneItem, SceneItem] | null = null;
  let distance = Infinity;
  let spread = Infinity;
  for (const a of first) {
    if (a.kind !== 'scenery') continue;
    for (const b of second) {
      if (b.kind !== 'scenery') continue;
      const d = gap(a, b);
      const ma = middle(a);
      const mb = middle(b);
      const m = Math.hypot(ma[0] - mb[0], ma[1] - mb[1], ma[2] - mb[2]);
      if (d < distance - 1e-6 || (Math.abs(d - distance) <= 1e-6 && m < spread - 1e-9)) {
        distance = d;
        spread = m;
        best = [a, b];
      }
    }
  }
  return best;
}

// MARK: Komplet

/** Elementy kompletu w układzie grupy (x — w głąb od sceny, y — w poprzek, w lewo patrząc ze sceny) i nazwy grup. */
export interface ScenerySet { items: SceneItem[]; groupNames: Record<string, string> }

export const SCENERY_SETS: readonly { value: 'gatsby'; label: string }[] = [{ value: 'gatsby', label: 'Backdrop Gatsby — komplet (8 elementów)' }];

/**
 * Komplet „Backdrop Gatsby” jak w projekcie (patrząc na scenę): B3, B2, B1, miejsce na ekran 3,40 m, B1, B2, B3 — boki na podłodze;
 * góra nad ekranem (dwie części) na wierzchu B1. Grupy: „Backdrop Gatsby” → „Bok lewy”, „Bok prawy”, „Góra nad ekranem”.
 */
export function scenerySet(): ScenerySet {
  const S = SCENERY.set;
  const b1 = sceneryInfo('gatsby-b1').w;
  const b2 = sceneryInfo('gatsby-b2').w;
  const b3 = sceneryInfo('gatsby-b3').w;
  const top = sceneryInfo('gatsby-top').w;
  // Patrząc na scenę lewa strona to −y (y w układzie grupy rośnie w lewo patrząc ze sceny).
  const at = (side: ScenerySide, offset: number) => round((side === 'left' ? -1 : 1) * offset, 4);
  const item = (piece: SceneryPiece, side: ScenerySide, across: number, z: number, groups: string[]): SceneItem => ({
    id: `${piece}-${side}`, kind: 'scenery', name: sceneryLabel(piece, side), equipmentId: null, x: 0, y: at(side, across), z, rotation: 0, tilt: 0,
    params: { piece, side }, groups,
  });
  const items: SceneItem[] = [];
  for (const side of ['left', 'right'] as const) {
    const g = ['gatsby', `gatsby-${side}`];
    items.push(item('gatsby-b3', side, S.gap / 2 + b1 + b2 + b3 / 2, 0, g));
    items.push(item('gatsby-b2', side, S.gap / 2 + b1 + b2 / 2, 0, g));
    items.push(item('gatsby-b1', side, S.gap / 2 + b1 / 2, 0, g));
  }
  for (const side of ['left', 'right'] as const) items.push(item('gatsby-top', side, top / 2, S.topZ, ['gatsby', 'gatsby-top']));
  return { items, groupNames: { gatsby: 'Backdrop Gatsby', 'gatsby-left': 'Bok lewy', 'gatsby-right': 'Bok prawy', 'gatsby-top': 'Góra nad ekranem' } };
}
