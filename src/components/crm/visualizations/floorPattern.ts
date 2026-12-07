/*
 * Wzór podłogi sali w edytorze (u399; Mac — `SceneFloorPattern` w `VisualizationGraphics.swift`, ten sam rysunek): obraz
 * powtarzany co `period` metrów na podłodze — deski 15 × 120 cm przesunięte w rzędach, płytki 60 × 60 cm z fugą 3 mm,
 * wykładzina, beton / żywica — w kolorze podłogi (`floorColor`). W plikach wizualizatora wzór kolorów ścian
 * (`geometry.floor_pattern_mesh`, te same wymiary desek i płytek). Podłoga ze zdjęcia (u407) — próbka z magazynu wizualizacji,
 * nie wzór (`VisualizationCanvas`); `floorPatternUrl` — wzór jako obraz na nawierzchnię parkietu.
 */

import { floorColor, type SceneFloor } from '@/lib/CRM/visualizations/visualizationScene';

/** Bok obrazu wzoru [px]. */
export const FLOOR_PATTERN_PX = 1024;
/** Wymiary jak w wizualizatorze: płytka i fuga, deska (szerokość, długość) [m]. */
const TILE = 0.6;
const GROUT = 0.003;
const PLANK_W = 0.15;
const PLANK_L = 1.2;

/** Okres wzoru [m] (obraz `FLOOR_PATTERN_PX` × `FLOOR_PATTERN_PX` na tyle metrów). */
export function floorPeriod(kind: SceneFloor['kind']): number {
  return kind === 'carpet' ? 1 : kind === 'concrete' ? 4 : 2.4;
}

/** Liczby pseudolosowe (mulberry32) — ten sam wzór przy każdym rysowaniu i na Macu. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const css = ([r, g, b]: [number, number, number], factor = 1, alpha = 1) =>
  `rgba(${Math.round(Math.min(255, r * factor))},${Math.round(Math.min(255, g * factor))},${Math.round(Math.min(255, b * factor))},${alpha})`;
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t];

/** Obraz wzoru podłogi (kwadrat `FLOOR_PATTERN_PX`, powtarzalny na brzegach) i jego okres [m]. */
export function floorPattern(floor: SceneFloor): { image: HTMLCanvasElement; period: number } {
  const size = FLOOR_PATTERN_PX;
  const period = floorPeriod(floor.kind);
  const px = size / period;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const base = rgb(floorColor(floor));
  const rand = random(0x5eed + floor.kind.length);
  /** Drobne ziarno: kropki jaśniejsze i ciemniejsze. */
  const grain = (count: number, spread: number) => {
    for (let k = 0; k < count; k++) {
      ctx.fillStyle = css(base, 1 + (rand() - 0.5) * 2 * spread);
      ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
    }
  };
  if (floor.kind === 'tile') {
    const grout = Math.max(2, GROUT * px);
    ctx.fillStyle = css(mix(base, [125, 122, 116], 0.55));
    ctx.fillRect(0, 0, size, size);
    const n = Math.round(period / TILE);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = css(base, 0.965 + rand() * 0.07);
        ctx.fillRect(i * TILE * px, j * TILE * px, TILE * px - grout, TILE * px - grout);
      }
    }
    // Ziarno tylko na płytkach (fugi zostają gładkie).
    for (let k = 0; k < 9000; k++) {
      const x = Math.floor(rand() * size);
      const y = Math.floor(rand() * size);
      if (x % (TILE * px) > TILE * px - grout - 1 || y % (TILE * px) > TILE * px - grout - 1) continue;
      ctx.fillStyle = css(base, 1 + (rand() - 0.5) * 0.08, 0.6);
      ctx.fillRect(x, y, 1, 1);
    }
  } else if (floor.kind === 'wood') {
    const rows = Math.round(period / PLANK_W);
    const row = size / rows;
    const seam = Math.max(1.5, 0.0015 * px);
    const plank = PLANK_L * px;
    const perRow = Math.round(size / plank);
    for (let r = 0; r < rows; r++) {
      const y = r * row;
      const offset = ((r * 0.37) % 1) * plank;
      for (let k = -1; k <= perRow; k++) {
        const x = offset + k * plank;
        if (x >= size || x + plank <= 0) continue;
        // Ta sama deska po obu stronach brzegu obrazu (wzór bez szwów): odcień i słoje z numeru deski w rzędzie.
        const own = random(1000 + r * 31 + (((k % perRow) + perRow) % perRow));
        const tone = 0.86 + own() * 0.21;
        ctx.fillStyle = css(base, tone);
        ctx.fillRect(x, y, plank, row);
        // Słoje: kilka cienkich, lekko falujących linii wzdłuż deski.
        const lines = 3 + Math.floor(own() * 4);
        for (let g = 0; g < lines; g++) {
          const gy = y + 3 + own() * (row - 6);
          const wave = 1 + own() * 2;
          const phase = own() * Math.PI * 2;
          ctx.strokeStyle = css(base, tone * (0.78 + own() * 0.1), 0.35);
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let s = 0; s <= 24; s++) {
            const sx = x + (plank * s) / 24;
            const sy = gy + Math.sin(phase + s * 0.5) * wave;
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
        ctx.fillStyle = css(base, 0.6);
        ctx.fillRect(x, y, seam, row);
      }
      ctx.fillStyle = css(base, 0.6);
      ctx.fillRect(0, y + row - seam, size, seam);
    }
  } else if (floor.kind === 'carpet') {
    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, size, size);
    grain(60000, 0.07);
  } else {
    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, size, size);
    // Beton / żywica: miękkie plamy jaśniejsze i ciemniejsze, potem drobne ziarno.
    for (let k = 0; k < 70; k++) {
      const x = rand() * size;
      const y = rand() * size;
      const radius = (0.2 + rand() * 0.6) * px;
      const light = rand() < 0.5;
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, radius);
          g.addColorStop(0, light ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x + dx - radius, y + dy - radius, radius * 2, radius * 2);
        }
      }
    }
    grain(30000, 0.05);
  }
  return { image: canvas, period };
}

const patternUrls = new Map<string, string>();
/** Wzór podłogi jako adres obrazu (nawierzchnia parkietu, u407 — obraz w teksturach grafik); liczony raz na rodzaj i kolor. */
export function floorPatternUrl(floor: SceneFloor): string | null {
  if (floor.kind === 'photo') return null;
  const key = `${floor.kind}:${floorColor(floor)}`;
  let url = patternUrls.get(key);
  if (!url) {
    url = floorPattern(floor).image.toDataURL('image/png');
    patternUrls.set(key, url);
  }
  return url;
}
