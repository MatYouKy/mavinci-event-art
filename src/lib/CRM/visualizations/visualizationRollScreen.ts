/**
 * Ekran projekcyjny zwijany z sufitu (u475, rodzaj `projection_screen`): ekran elektryczny zamontowany w sali — kaseta pod sufitem
 * (biała albo czarna) albo w suficie (widać tylko maskownicę ze szczeliną), płótno z czarną ramką po bokach i na dole, czarny pas
 * u góry (rozbiegowy — tyle, ile trzeba, żeby dolna krawędź zeszła tak nisko, jak w sali) i listwa obciążająca na dole. Wymiary
 * typowych ekranów elektrycznych: kaseta ok. 10 × 10 cm, dłuższa od płótna o zaślepki z silnikiem (np. Fonestar PPEL-16135: obraz
 * 3 × 1,7 m, kaseta 327 × 9,6 × 9,6 cm; czarna ramka 5–6 cm), płótno ok. 0,5 mm. Grafika i wideo jak na ekranie LED i telewizorze
 * — na białej powierzchni obrazu (także jeden obraz na kilka ekranów i powielenie ekranu głównego).
 *
 * Układ elementu: punkt montażu (x, y, z) — środek kasety na suficie (z = wysokość sufitu w tym miejscu), x — przód ekranu (do
 * widowni), y — w lewo patrząc z widowni na ekran od tyłu (jak przy ekranie LED), z = 0 na suficie, w dół ujemne.
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneItem } from './visualizationScene';
import { Pieces, cached, mm } from './visualizationStructures';

export type RollFormat = '16:9' | '16:10' | '4:3';
export type RollCasing = 'white' | 'black' | 'ceiling';

export const ROLL_FORMATS: { value: RollFormat; label: string; ratio: number }[] = [
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
  { value: '16:10', label: '16:10', ratio: 16 / 10 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
];
export const ROLL_CASINGS: { value: RollCasing; label: string }[] = [
  { value: 'white', label: 'Biała kaseta pod sufitem' },
  { value: 'black', label: 'Czarna kaseta pod sufitem' },
  { value: 'ceiling', label: 'W suficie (maskownica ze szczeliną)' },
];

/** Wymiary [m] i kolory. */
export const ROLL_SCREEN = {
  /** Szerokość obrazu (białej powierzchni). */
  width: { min: 1, max: 8, default: 3 },
  /** Dolna krawędź płótna po wysunięciu, nad podłogą. */
  bottom: { min: 0.2, max: 6, default: 1 },
  /** Czarna ramka po bokach i na dole obrazu; najkrótszy czarny pas u góry. */
  border: 0.05,
  minDrop: 0.05,
  /** Kaseta (przekrój kwadratowy) i zaślepki z silnikiem po bokach płótna. */
  casing: 0.1,
  cap: 0.08,
  /** Maskownica w suficie: szerokość, grubość, szczelina. */
  trim: { width: 0.07, thickness: 0.004, slot: 0.012, reach: 0.04 },
  /** Listwa obciążająca: wysokość, głębokość. */
  bar: { height: 0.025, depth: 0.018 },
  /** Płótno: grubość; biała powierzchnia o 0,4 mm przed płótnem. */
  fabric: 0.001,
  colors: { white: '#efefec', black: '#1c1c1e', cap: '#2b2c2f', border: '#111113', surface: '#f4f4f1', slot: '#151516' },
} as const;

export interface RollScreenSpec {
  width: number;
  format: RollFormat;
  ratio: number;
  /** Dolna krawędź płótna po wysunięciu nad podłogą [m]. */
  bottom: number;
  /** Zwinięty — widać tylko kasetę (maskownicę) i listwę. */
  rolled: boolean;
  casing: RollCasing;
}

const clamp = (v: number, r: { min: number; max: number }) => Math.min(r.max, Math.max(r.min, v));

/** Ekran z parametrów elementu (wartości spoza zakresu — do zakresu, brak — domyślne). */
export function rollScreenOf(item: Pick<SceneItem, 'params'>): RollScreenSpec {
  const p = item.params;
  const R = ROLL_SCREEN;
  const format = ROLL_FORMATS.find((f) => f.value === p.format) ?? ROLL_FORMATS[0];
  const num = (v: unknown, r: { min: number; max: number; default: number }) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, r) : r.default;
  return {
    width: num(p.width, R.width),
    format: format.value,
    ratio: format.ratio,
    bottom: num(p.bottom, R.bottom),
    rolled: p.rolled === true,
    casing: ROLL_CASINGS.some((c) => c.value === p.casing) ? (p.casing as RollCasing) : 'white',
  };
}

export interface RollScreenLayout {
  imageW: number;
  imageH: number;
  fabricW: number;
  /** Długość kasety albo maskownicy (wzdłuż y). */
  length: number;
  /** Głębokość obrysu (wzdłuż x). */
  depth: number;
  /** Wierzch płótna i dolna krawędź po wysunięciu (z względem sufitu, ujemne). */
  top: number;
  bottom: number;
  /** Biała powierzchnia obrazu (z względem sufitu). */
  image: { z0: number; z1: number };
  /** Czarny pas u góry (od obrazu do kasety). */
  drop: number;
  /** Dolna krawędź z ustawień się mieści (inaczej ekran schodzi niżej — obraz i ramki muszą zmieścić się pod kasetą). */
  fits: boolean;
  /** Dolna krawędź nad podłogą po wysunięciu (przy `fits` — jak w ustawieniach). */
  lowest: number;
}

/** Układ ekranu zamontowanego na wysokości `mount` [m] (wysokość sufitu w miejscu montażu). */
export function rollScreenLayout(spec: RollScreenSpec, mount: number): RollScreenLayout {
  const R = ROLL_SCREEN;
  const imageW = spec.width;
  const imageH = spec.width / spec.ratio;
  const fabricW = imageW + 2 * R.border;
  const top = spec.casing === 'ceiling' ? -R.trim.thickness : -R.casing;
  const highest = top - R.minDrop - imageH - R.border;
  const wanted = spec.bottom - mount;
  const bottom = Math.min(wanted, highest);
  const z0 = bottom + R.border;
  return {
    imageW, imageH, fabricW,
    length: spec.casing === 'ceiling' ? fabricW + 2 * R.trim.reach : fabricW + 2 * R.cap,
    depth: spec.casing === 'ceiling' ? R.trim.width : R.casing,
    top, bottom,
    image: { z0, z1: z0 + imageH },
    drop: top - (z0 + imageH),
    fits: wanted <= highest + 1e-9,
    lowest: bottom + mount,
  };
}

/** Obrys ekranu na rzucie (kaseta albo maskownica) w układzie elementu. */
export function rollScreenFootprint(spec: RollScreenSpec, mount: number): { x0: number; x1: number; y0: number; y1: number } {
  const L = rollScreenLayout(spec, mount);
  return { x0: -L.depth / 2, x1: L.depth / 2, y0: -L.length / 2, y1: L.length / 2 };
}

/**
 * Biała powierzchnia obrazu w układzie elementu (z względem sufitu): x frontu, y0, y1 (od lewej widza — prawa strona elementu),
 * z0, z1. `null` — ekran zwinięty.
 */
export function rollScreenImage(spec: RollScreenSpec, mount: number): { x: number; y0: number; y1: number; z0: number; z1: number } | null {
  if (spec.rolled) return null;
  const L = rollScreenLayout(spec, mount);
  return { x: ROLL_SCREEN.fabric / 2 + 0.0004, y0: -L.imageW / 2, y1: L.imageW / 2, z0: L.image.z0, z1: L.image.z1 };
}

/** Bryła ekranu (punkt montażu w (0, 0, 0), w dół ujemne): kaseta albo maskownica, płótno z obrazem, listwa. */
export function rollScreenMeshes(spec: RollScreenSpec, mount: number): MeyerMesh[] {
  const L = rollScreenLayout(spec, mount);
  const id = `rollscreen:${mm(spec.width)}:${spec.format}:${spec.casing}:${spec.rolled ? 'up' : mm(L.bottom)}`;
  return cached(id, () => {
    const R = ROLL_SCREEN;
    const C = R.colors;
    const parts = new Pieces(`prop:${id}`);
    const shell = spec.casing === 'black' ? C.black : C.white;
    if (spec.casing === 'ceiling') {
      // Maskownica w suficie ze szczeliną, przez którą wychodzi płótno; kaseta nad sufitem (niewidoczna).
      const hy = L.length / 2;
      const hx = R.trim.width / 2;
      const s = R.trim.slot / 2;
      const t = R.trim.thickness;
      const trim = parts.of(C.white);
      trim.box(-hx, -s, -hy, hy, -t, 0);
      trim.box(s, hx, -hy, hy, -t, 0);
      trim.box(-s, s, -hy, -L.fabricW / 2 - 0.005, -t, 0);
      trim.box(-s, s, L.fabricW / 2 + 0.005, hy, -t, 0);
      parts.of(C.slot).box(-s, s, -L.fabricW / 2 - 0.005, L.fabricW / 2 + 0.005, -t, -t + 0.0005);
    } else {
      // Kaseta pod sufitem z zaślepkami (silnik po jednej stronie).
      const hy = L.length / 2;
      const h = R.casing / 2;
      parts.of(shell).box(-h, h, -hy + R.cap / 4, hy - R.cap / 4, -R.casing, 0);
      const cap = parts.of(C.cap);
      cap.box(-h - 0.002, h + 0.002, -hy, -hy + R.cap / 4, -R.casing - 0.002, 0);
      cap.box(-h - 0.002, h + 0.002, hy - R.cap / 4, hy, -R.casing - 0.002, 0);
    }
    const f = R.fabric / 2;
    const half = L.fabricW / 2;
    const bar = parts.of(shell);
    const b = R.bar;
    if (spec.rolled) {
      // Zwinięty: listwa pod kasetą (w szczelinie maskownicy).
      bar.box(-b.depth / 2, b.depth / 2, -half - 0.005, half + 0.005, L.top - b.height, L.top);
    } else {
      // Płótno: czarne (ramki, pas u góry, tył), na froncie biała powierzchnia obrazu; listwa na dolnej krawędzi.
      parts.of(C.border).box(-f, f, -half, half, L.bottom, L.top);
      parts.of(C.surface).box(f, f + 0.0004, -L.imageW / 2, L.imageW / 2, L.image.z0, L.image.z1);
      bar.box(-b.depth / 2, b.depth / 2, -half - 0.005, half + 0.005, L.bottom, L.bottom + b.height);
    }
    return parts.done();
  });
}
