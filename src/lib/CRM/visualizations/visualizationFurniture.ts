/*
 * Meble sceniczne i parawany (u471, rodzaj `furniture`): sofa (2- albo 3-osobowa), fotel, krzesło, krzesło reżyserskie, hoker
 * barowy składany i parawan (rama z tkaniną jak Vonyx DJ Screen, pikowany albo trzcinowy) — bryły budowane w kodzie, przodem
 * w +x (siedzisko od przodu), środek w (0, 0), podłoga w z = 0.
 * - Sofa i fotel: nóżki 10 cm, cokół do 36 cm, poduszki siedziska do 45 cm (sofa — po jednej na miejsce, 65 cm na miejsce),
 *   podłokietniki 16 cm (fotel 17 cm) z wałkiem do 63 cm, oparcie 20 cm z wałkiem, poduszki oparcia pochylone o 12°.
 * - Krzesło: metalowe nogi, siedzisko na 46 cm, oparcie między tylnymi nogami.
 * - Krzesło reżyserskie (karta „Krzesło reżyserskie”, 50 × 50 × 80 cm): słupki, podłokietniki, krzyżaki z przodu i z tyłu, płótno
 *   siedziska i oparcia; siedzisko na 53% wysokości, podłokietniki na 76%.
 * - Hoker barowy składany (karta „Hoker barowy składany – czarny”, 45 × 40 × 96 cm): rurki w X z boku, podnóżek, siedzisko na 77%
 *   wysokości, poduszka oparcia u góry.
 * - Parawan: panele w zygzak (co drugi odchylony o `fold` w drugą stronę), środek obrysu w (0, 0); rama z tkaniną — Vonyx DJ
 *   Screen (4 panele 70 × 120 cm, rama stalowa z rurek 25 mm na stopkach, Lycra), pikowany — panele z guzikami pikowania w karo
 *   co 15 cm, trzcinowy — mata z pasków trzciny (co 12 mm, dwa odcienie) w zygzak co 30 cm. Wymiary z karty (szerokość
 *   całości, wysokość, grubość), bez wymiarów — z karty producenta (Vonyx) albo typowe.
 * Wymiary bez karty — typowe dla mebli (sofa 88 × 80 cm, fotel 86 × 86 × 80 cm, krzesło 46 × 52 × 88 cm). Te same liczby:
 * `mavinci_cad/furniture.py` w wizualizatorze i `VisualizationFurniture.swift` na Macu.
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneCatalogEntry, SceneItem } from './visualizationScene';
import { Pieces, cached, mm, type Piece } from './visualizationStructures';

type V3 = [number, number, number];

export type FurnitureType = 'sofa' | 'armchair' | 'chair' | 'director' | 'bar_stool' | 'screen';
export type ScreenStyle = 'frame' | 'quilted' | 'reed';

export const FURNITURE_TYPES: readonly { value: FurnitureType; label: string }[] = [
  { value: 'sofa', label: 'Sofa' },
  { value: 'armchair', label: 'Fotel' },
  { value: 'chair', label: 'Krzesło' },
  { value: 'director', label: 'Krzesło reżyserskie' },
  { value: 'bar_stool', label: 'Hoker barowy' },
  { value: 'screen', label: 'Parawan' },
];
export const SCREEN_STYLES: readonly { value: ScreenStyle; label: string }[] = [
  { value: 'frame', label: 'Rama z tkaniną (Lycra)' },
  { value: 'quilted', label: 'Pikowany' },
  { value: 'reed', label: 'Trzcinowy' },
];

/** Gotowe meble w palecie (bez karty z magazynu). */
export const FURNITURE_PRESETS: readonly { id: string; type: FurnitureType; label: string; seats?: number }[] = [
  { id: 'sofa3', type: 'sofa', seats: 3, label: 'Sofa 3-osobowa' },
  { id: 'sofa2', type: 'sofa', seats: 2, label: 'Sofa 2-osobowa' },
  { id: 'armchair', type: 'armchair', label: 'Fotel' },
  { id: 'chair', type: 'chair', label: 'Krzesło' },
  { id: 'director', type: 'director', label: 'Krzesło reżyserskie' },
  { id: 'bar_stool', type: 'bar_stool', label: 'Hoker barowy' },
  { id: 'screen', type: 'screen', label: 'Parawan' },
];

/** Początkowe szukanie karty w magazynie dla rodzaju mebla. */
export const furnitureQuery = (type: FurnitureType): string =>
  (type === 'screen' ? 'parawan' : type === 'bar_stool' ? 'hoker' : type === 'sofa' ? 'sofa' : type === 'armchair' ? 'fotel' : 'krzesło');

/** Wymiary i kolory mebli [m] (opis na górze pliku). */
export const FURNITURE = {
  metal: '#1c1c1e',
  legs: '#2b2622',
  sofa: { seat: 0.65, arm: 0.16, d: 0.88, h: 0.8, legs: 0.1, base: 0.36, seatTop: 0.45, armTop: 0.63, back: 0.2, recline: 12, color: '#4f5560' },
  armchair: { w: 0.86, d: 0.86, h: 0.8, arm: 0.17, color: '#4f5560' },
  chair: { w: 0.46, d: 0.52, h: 0.88, seat: 0.46, color: '#2a2a2d' },
  director: { w: 0.56, d: 0.5, h: 0.86, seat: 0.53, arm: 0.76, color: '#1c1c1e' },
  barStool: { w: 0.45, d: 0.4, h: 0.96, seat: 0.77, tube: 0.011, footrest: 0.3, color: '#1c1c1e' },
  /** Wymiary krzeseł i hokera z karty — w tych granicach (szerokość, głębokość, wysokość). */
  card: { w: [0.3, 1.2], d: [0.3, 1.2], h: [0.4, 1.4] },
  screen: {
    panels: { min: 2, max: 12 }, fold: { min: 0, max: 80 }, width: { min: 0.5, max: 12 }, height: { min: 0.3, max: 3 },
    frame: { panels: 4, width: 2.8, height: 1.2, thickness: 0.03, fold: 20, tube: 0.0125, foot: 0.14, color: '#f2f1ec' },
    quilted: { panel: 0.5, width: 3.5, height: 1.2, thickness: 0.02, fold: 25, tuft: 0.15, color: '#1a1a1d' },
    reed: { segment: 0.3, width: 5, height: 1.5, thickness: 0.005, fold: 30, strip: 0.012, shade: 0.82, color: '#c9ab74' },
  },
} as const;

/** Mebel do bryły: rodzaj, wymiary (szerokość w poprzek, głębokość w przód, wysokość), miejsca sofy, kolor, parawan. */
export interface FurnitureSpec {
  type: FurnitureType;
  w: number; d: number; h: number;
  seats: number;
  color: string;
  style: ScreenStyle;
  /** Panele parawanu (trzcinowy — odcinki maty co 30 cm). */
  panels: number;
  /** Odchylenie paneli od linii parawanu [°] (zygzak). */
  fold: number;
  thickness: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isType = (v: unknown): v is FurnitureType => FURNITURE_TYPES.some((t) => t.value === v);
const isStyle = (v: unknown): v is ScreenStyle => SCREEN_STYLES.some((t) => t.value === v);

/** Rodzaj mebla z karty magazynu (nazwa, marka, model); `null` — karta nie jest meblem ani parawanem. */
export function furnitureCardType(card: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): FurnitureType | null {
  if (!card) return null;
  const text = `${card.name ?? ''} ${card.brand ?? ''} ${card.model ?? ''}`;
  if (/parawan|dj\s*-?screen|fasad|facade/i.test(text)) return 'screen';
  if (/hoker|krzes\w*\s+barow|stołek\s+barow/i.test(text)) return 'bar_stool';
  if (/re[żz]yser|director/i.test(text)) return 'director';
  if (/fotel/i.test(text)) return 'armchair';
  if (/\bsofa|kanap/i.test(text)) return 'sofa';
  if (/krzes/i.test(text)) return 'chair';
  return null;
}

/** Wygląd parawanu z karty: trzcina, pikowany materiał albo rama z tkaniną (Vonyx DJ Screen); `null` — inna karta. */
export function screenCardStyle(card: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined): ScreenStyle | null {
  if (!card || furnitureCardType(card) !== 'screen') return null;
  const text = `${card.name ?? ''} ${card.brand ?? ''} ${card.model ?? ''}`;
  if (/trzcin|bambus|reed/i.test(text)) return 'reed';
  if (/pikow|materia[łl]|quilt/i.test(text)) return 'quilted';
  return 'frame';
}

/** Domyślny kolor mebla albo parawanu. */
export function furnitureColor(type: FurnitureType, style: ScreenStyle): string {
  if (type === 'screen') return FURNITURE.screen[style].color;
  return type === 'sofa' ? FURNITURE.sofa.color : type === 'armchair' ? FURNITURE.armchair.color : type === 'chair' ? FURNITURE.chair.color
    : type === 'director' ? FURNITURE.director.color : FURNITURE.barStool.color;
}

/** Mebel z parametrów elementu i karty (rodzaj z parametru albo karty; wymiary z karty albo typowe; wartości w granicach). */
export function furnitureOf(item: Pick<SceneItem, 'params'>, card?: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'size_m'> | null): FurnitureSpec {
  const p = item.params;
  const type: FurnitureType = isType(p.type) ? p.type : furnitureCardType(card) ?? 'chair';
  const style: ScreenStyle = isStyle(p.style) ? p.style : screenCardStyle(card) ?? 'frame';
  const color = typeof p.color === 'string' && HEX.test(p.color) ? p.color.toLowerCase() : furnitureColor(type, style);
  const size = card?.size_m ?? null;
  const base = { type, color, style, seats: 1, panels: 1, fold: 0, thickness: 0 };
  if (type === 'screen') {
    const S = FURNITURE.screen;
    const look = S[style];
    const w = clamp(num(p.width) ?? size?.w ?? look.width, S.width.min, S.width.max);
    const h = clamp(num(p.height) ?? size?.h ?? look.height, S.height.min, S.height.max);
    const thickness = clamp(size?.d ?? look.thickness, 0.003, 0.06);
    const fold = clamp(num(p.fold) ?? look.fold, S.fold.min, S.fold.max);
    const auto = style === 'frame' ? S.frame.panels : Math.round(w / (style === 'quilted' ? S.quilted.panel : S.reed.segment));
    const panels = style === 'reed' ? clamp(auto, 2, 60) : clamp(Math.round(num(p.panels) ?? auto), S.panels.min, S.panels.max);
    const spec = { ...base, w, d: 0, h, panels, fold, thickness };
    const box = screenBounds(spec);
    return { ...spec, d: box.x1 - box.x0 };
  }
  if (type === 'sofa') {
    const seats = num(p.seats) === 2 ? 2 : 3;
    const S = FURNITURE.sofa;
    return { ...base, seats, w: seats * S.seat + 2 * S.arm, d: S.d, h: S.h };
  }
  if (type === 'armchair') return { ...base, w: FURNITURE.armchair.w, d: FURNITURE.armchair.d, h: FURNITURE.armchair.h };
  const typical = type === 'chair' ? FURNITURE.chair : type === 'director' ? FURNITURE.director : FURNITURE.barStool;
  const C = FURNITURE.card;
  return {
    ...base,
    w: clamp(size?.w ?? typical.w, C.w[0], C.w[1]), d: clamp(size?.d ?? typical.d, C.d[0], C.d[1]), h: clamp(size?.h ?? typical.h, C.h[0], C.h[1]),
  };
}

/** Zawiasy parawanu (x, y) od lewej do prawej, środek obrysu w (0, 0); panel `k` od zawiasu `k` do `k + 1`. */
export function screenHinges(spec: Pick<FurnitureSpec, 'w' | 'panels' | 'fold'>): [number, number][] {
  const pw = spec.w / spec.panels;
  const a = (spec.fold * Math.PI) / 180;
  const pts: [number, number][] = [[0, 0]];
  for (let k = 0; k < spec.panels; k++) {
    const s = k % 2 === 0 ? 1 : -1;
    const [x, y] = pts[k];
    pts.push([x + s * Math.sin(a) * pw, y + Math.cos(a) * pw]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return pts.map(([x, y]) => [x - cx, y - cy]);
}

/** Obrys parawanu w układzie elementu: zawiasy, grubość i stopki ramy (rama z tkaniną). */
function screenBounds(spec: Pick<FurnitureSpec, 'w' | 'panels' | 'fold' | 'style' | 'thickness'>) {
  const pts = screenHinges(spec);
  const pad = spec.style === 'frame' ? FURNITURE.screen.frame.foot + 0.012 : spec.thickness / 2;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
}

/** Obrys mebla w układzie elementu (prostokąt). */
export function furnitureFootprint(spec: FurnitureSpec): { x0: number; x1: number; y0: number; y1: number } {
  if (spec.type === 'screen') return screenBounds(spec);
  return { x0: -spec.d / 2, x1: spec.d / 2, y0: -spec.w / 2, y1: spec.w / 2 };
}

// MARK: Bryły

/** Prostokąt x0…x1 × y0…y1 ze ściętymi narożnikami (o `cut`). */
function rect(x0: number, x1: number, y0: number, y1: number, cut: number): [number, number][] {
  const c = Math.min(cut, (x1 - x0) / 3, (y1 - y0) / 3);
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
}

/** Kolor przyciemniony (kanały × `k`, zaokrąglone). */
export function shade(hex: string, k: number): string {
  const c = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k));
  return `#${c.map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, '0')).join('')}`;
}

function sofaMesh(parts: Pieces, spec: FurnitureSpec) {
  const S = FURNITURE.sofa;
  const arm = spec.type === 'armchair' ? FURNITURE.armchair.arm : S.arm;
  const fabric = parts.of(spec.color);
  const legs = parts.of(FURNITURE.legs);
  const hw = spec.w / 2;
  const hd = spec.d / 2;
  const inner = hw - arm;
  // Nóżki w narożnikach.
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    legs.frustum([sx * (hd - 0.06), sy * (hw - 0.06), 0], [sx * (hd - 0.06), sy * (hw - 0.06), S.legs], 0.022, 0.018, 12, true);
  }
  // Cokół siedziska, podłokietniki z wałkiem, oparcie z wałkiem.
  fabric.prismZ(rect(-hd, hd, -inner, inner, 0.02), S.legs, S.base);
  for (const side of [-1, 1]) {
    const [y0, y1] = side < 0 ? [-hw, -inner] : [inner, hw];
    fabric.box(-hd, hd, y0, y1, S.legs, S.armTop - arm / 2);
    fabric.frustum([-hd, (y0 + y1) / 2, S.armTop - arm / 2], [hd, (y0 + y1) / 2, S.armTop - arm / 2], arm / 2, arm / 2, 16, true);
  }
  fabric.box(-hd, -hd + S.back, -inner, inner, S.legs, spec.h - S.back / 2);
  fabric.frustum([-hd + S.back / 2, -inner, spec.h - S.back / 2], [-hd + S.back / 2, inner, spec.h - S.back / 2], S.back / 2, S.back / 2, 16, true);
  // Poduszki siedziska i oparcia (oparcia pochylone w tył o `recline`).
  const n = spec.type === 'armchair' ? 1 : spec.seats;
  const cw = (2 * inner) / n;
  for (let k = 0; k < n; k++) {
    const y0 = -inner + k * cw + 0.006;
    const y1 = y0 + cw - 0.012;
    fabric.prismZ(rect(-hd + S.back, hd - 0.01, y0, y1, 0.04), S.base, S.seatTop);
    const mark = parts.mark();
    fabric.prismZ(rect(-hd + S.back, -hd + S.back + 0.15, y0, y1, 0.04), S.seatTop, spec.h - 0.04);
    parts.rotateSince(mark, [-hd + S.back + 0.15, 0, S.seatTop], [0, 1, 0], (-S.recline * Math.PI) / 180);
  }
}

function chairMesh(parts: Pieces, spec: FurnitureSpec) {
  const frame = parts.of(FURNITURE.metal);
  const pad = parts.of(spec.color);
  const hw = spec.w / 2;
  const hd = spec.d / 2;
  const seat = Math.min(FURNITURE.chair.seat, 0.52 * spec.h);
  const t = 0.0125;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = sx * (hd - 0.03);
    const y = sy * (hw - 0.03);
    frame.box(x - t, x + t, y - t, y + t, 0, sx < 0 ? spec.h : seat - 0.04);
  }
  pad.prismZ(rect(-hd, hd, -hw, hw, 0.03), seat - 0.04, seat);
  pad.box(-hd + 0.03 - t, -hd + 0.03 + t, -hw + 0.03, hw - 0.03, seat + 0.2, spec.h - 0.01);
}

function directorMesh(parts: Pieces, spec: FurnitureSpec) {
  const D = FURNITURE.director;
  const frame = parts.of(FURNITURE.metal);
  const canvas = parts.of(spec.color);
  const hw = spec.w / 2;
  const hd = spec.d / 2;
  const seat = D.seat * spec.h;
  const armH = D.arm * spec.h;
  const t = 0.015;
  for (const sy of [-1, 1]) {
    const y = sy * (hw - 0.02);
    frame.box(hd - 0.03 - t, hd - 0.03 + t, y - t, y + t, 0, armH);
    frame.box(-hd + 0.03 - t, -hd + 0.03 + t, y - t, y + t, 0, spec.h);
    frame.box(-hd + 0.03, hd - 0.03, y - t, y + t, seat - 0.03, seat);
    frame.box(-hd + 0.01, hd + 0.02, y - 0.025, y + 0.025, armH, armH + 0.02);
  }
  // Krzyżaki z przodu i z tyłu pod siedziskiem.
  for (const x of [hd - 0.03, -hd + 0.03]) {
    frame.beam([x, -(hw - 0.04), 0.04], [x, hw - 0.04, seat - 0.04], 0.012, 0.012, [1, 0, 0]);
    frame.beam([x, hw - 0.04, 0.04], [x, -(hw - 0.04), seat - 0.04], 0.012, 0.012, [1, 0, 0]);
  }
  canvas.box(-hd + 0.03, hd - 0.03, -(hw - 0.035), hw - 0.035, seat - 0.012, seat - 0.004);
  canvas.box(-hd + 0.03 + t, -hd + 0.03 + t + 0.008, -(hw - 0.02), hw - 0.02, 0.7 * spec.h, spec.h - 0.03);
}

function barStoolMesh(parts: Pieces, spec: FurnitureSpec) {
  const B = FURNITURE.barStool;
  const metal = parts.of(FURNITURE.metal);
  const pad = parts.of(spec.color);
  const hw = spec.w / 2;
  const hd = spec.d / 2;
  const seat = B.seat * spec.h;
  const r = B.tube;
  // Z boku rurki w X: przednia noga przechodzi w słupek oparcia, tylna — pod przód siedziska.
  const a0: [number, number] = [hd - 0.02, r];
  const a1: [number, number] = [-hd + 0.05, spec.h - 0.02];
  const b0: [number, number] = [-hd + 0.02, r];
  const b1: [number, number] = [hd - 0.04, seat - 0.03];
  const ax = (z: number) => a0[0] + ((z - a0[1]) / (a1[1] - a0[1])) * (a1[0] - a0[0]);
  const ys = [-(hw - 0.03), hw - 0.03];
  for (const y of ys) {
    metal.frustum([a0[0], y, a0[1]], [a1[0], y, a1[1]], r, r, 10, true);
    metal.frustum([b0[0], y, b0[1]], [b1[0], y, b1[1]], r, r, 10, true);
  }
  // Poprzeczki: przy stopach, podnóżek i pod siedziskiem.
  metal.frustum([a0[0], ys[0], 0.02], [a0[0], ys[1], 0.02], r, r, 10, true);
  metal.frustum([b0[0], ys[0], 0.02], [b0[0], ys[1], 0.02], r, r, 10, true);
  metal.frustum([ax(B.footrest), ys[0], B.footrest], [ax(B.footrest), ys[1], B.footrest], r, r, 10, true);
  metal.frustum([b1[0], ys[0], b1[1]], [b1[0], ys[1], b1[1]], r, r, 10, true);
  pad.prismZ(rect(-hd + 0.02, hd - 0.02, -(hw - 0.01), hw - 0.01, 0.03), seat - 0.03, seat + 0.02);
  const xb = ax(0.9 * spec.h);
  pad.box(xb + 0.012, xb + 0.052, -(hw - 0.03), hw - 0.03, 0.8 * spec.h, spec.h - 0.005);
}

function screenMesh(parts: Pieces, spec: FurnitureSpec) {
  const S = FURNITURE.screen;
  const pts = screenHinges(spec);
  const pw = spec.w / spec.panels;
  const H = spec.h;
  const T = spec.thickness;
  const panel = (k: number) => {
    const [x0, y0] = pts[k];
    const [x1, y1] = pts[k + 1];
    const u: V3 = [(x1 - x0) / pw, (y1 - y0) / pw, 0];
    const n: V3 = [u[1], -u[0], 0];
    const at = (s: number, z: number, off = 0): V3 => [x0 + u[0] * s + n[0] * off, y0 + u[1] * s + n[1] * off, z];
    return { u, n, at };
  };
  if (spec.style === 'frame') {
    const F = S.frame;
    const fabric = parts.of(spec.color);
    const metal = parts.of(FURNITURE.metal);
    const r = F.tube;
    for (let k = 0; k < spec.panels; k++) {
      const { u, at } = panel(k);
      for (const s of [r, pw - r]) {
        metal.frustum(at(s, 0.024), at(s, H), r, r, 10, true);
        metal.beam(at(s, 0.012, -F.foot), at(s, 0.012, F.foot), 0.012, 0.012, [0, 0, 1]);
      }
      metal.frustum(at(r, H - r), at(pw - r, H - r), r, r, 10, true);
      metal.frustum(at(r, 0.024 + r), at(pw - r, 0.024 + r), r, r, 10, true);
      fabric.beam(at(pw / 2, 0.024 + 2 * r), at(pw / 2, H - 2 * r), pw / 2 - 2 * r, 0.002, u);
    }
    return;
  }
  if (spec.style === 'quilted') {
    const Q = S.quilted;
    const fabric = parts.of(spec.color);
    const tufts = parts.of(shade(spec.color, 0.8));
    for (let k = 0; k < spec.panels; k++) {
      const { u, at } = panel(k);
      fabric.beam(at(pw / 2, 0), at(pw / 2, H), pw / 2 - 0.003, T / 2, u);
      const rows = Math.max(1, Math.floor((H - 0.1) / Q.tuft));
      const cols = Math.max(1, Math.floor(pw / Q.tuft));
      for (let i = 0; i < rows; i++) {
        const z = 0.05 + (i + 0.5) * ((H - 0.1) / rows);
        const shift = i % 2 === 0 ? 0 : 0.5;
        for (let j = 0; j < cols; j++) {
          const s = ((j + 0.5 + shift) * pw) / (cols + 0.5);
          for (const side of [1, -1]) tufts.frustum(at(s, z, side * (T / 2 - 0.002)), at(s, z, side * (T / 2 + 0.005)), 0.011, 0.008, 8, true);
        }
      }
    }
    return;
  }
  // Trzcina: paski na obu stronach maty w dwóch odcieniach, wierzch maty jaśniejszy.
  const R = S.reed;
  const light = parts.of(spec.color);
  const dark = parts.of(shade(spec.color, R.shade));
  for (let k = 0; k < spec.panels; k++) {
    const { n, at } = panel(k);
    const strips = Math.max(1, Math.round(pw / R.strip));
    for (let j = 0; j < strips; j++) {
      const s0 = (j * pw) / strips;
      const s1 = ((j + 1) * pw) / strips;
      const piece: Piece = j % 2 === 0 ? light : dark;
      for (const side of [1, -1]) {
        const off = (side * T) / 2;
        piece.flat([at(s0, 0, off), at(s1, 0, off), at(s1, H, off), at(s0, H, off)], [n[0] * side, n[1] * side, 0]);
      }
    }
    light.flat([at(0, H, T / 2), at(pw, H, T / 2), at(pw, H, -T / 2), at(0, H, -T / 2)], [0, 0, 1]);
  }
}

/** Bryła mebla (u471): części według koloru, klucz z wymiarów i ustawień. */
export function furnitureMeshes(spec: FurnitureSpec): MeyerMesh[] {
  const id = `furniture:${spec.type}:${mm(spec.w)}:${mm(spec.d)}:${mm(spec.h)}:${spec.seats}:${spec.color}:${spec.style}:${spec.panels}`
    + `:${Math.round(spec.fold * 10)}:${mm(spec.thickness)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (spec.type === 'sofa' || spec.type === 'armchair') sofaMesh(parts, spec);
    else if (spec.type === 'chair') chairMesh(parts, spec);
    else if (spec.type === 'director') directorMesh(parts, spec);
    else if (spec.type === 'bar_stool') barStoolMesh(parts, spec);
    else screenMesh(parts, spec);
    return parts.done();
  });
}
