import { goboPattern, type GoboShape } from '@/lib/CRM/visualizations/visualizationLights';

/*
 * Tarcza gobo (u423, `visualizationLights.ts` → „Gobo”) jako obraz: czarne tło, kształty przepuszczające światło białe, poza
 * kołem tarczy czarno. Wzór — z kształtów `GOBO_PATTERNS`, własne gobo — obraz w odcieniach szarości (jasne przepuszcza),
 * przycięty do kwadratu. Ten sam rysunek na Macu (`SceneGobos` w `VisualizationLights.swift`).
 */

/** Bok obrazu tarczy [px] (warstwa tekstury w `sceneGl.ts`). */
export const GOBO_PX = 256;
/** Promień tarczy w obrazie (ułamek połowy boku) — brzeg bez ucięcia przy wygładzaniu. */
const DISC = 0.98;

function disc(ctx: CanvasRenderingContext2D, size: number) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, (size / 2) * DISC, 0, Math.PI * 2);
  ctx.clip();
}

/** Wzór gobo na płótnie (x w prawo, y w górę — na płótnie y w dół). */
export function drawGoboShapes(ctx: CanvasRenderingContext2D, shapes: GoboShape[], size: number) {
  ctx.save();
  disc(ctx, size);
  const r = (size / 2) * DISC;
  const at = (x: number, y: number): [number, number] => [size / 2 + x * r, size / 2 - y * r];
  ctx.fillStyle = '#fff';
  for (const shape of shapes) {
    ctx.beginPath();
    if ('c' in shape) {
      const [x, y] = at(shape.c[0], shape.c[1]);
      ctx.arc(x, y, shape.c[2] * r, 0, Math.PI * 2);
      ctx.fill();
    } else if ('r' in shape) {
      const [x, y] = at(shape.r[0], shape.r[1]);
      ctx.arc(x, y, shape.r[3] * r, 0, Math.PI * 2);
      ctx.arc(x, y, shape.r[2] * r, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    } else {
      shape.p.forEach(([px, py], k) => {
        const [x, y] = at(px, py);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Własne gobo: obraz przycięty do kwadratu (środek), w odcieniach szarości, w kole tarczy. */
export function drawGoboImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement, size: number) {
  ctx.save();
  disc(ctx, size);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (side > 0) {
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  }
  ctx.restore();
  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const y = Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
    px[i] = y;
    px[i + 1] = y;
    px[i + 2] = y;
    px[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
}

/** Część tarczy, która przepuszcza światło (0–1) — jasność snopa w dymie. */
export function goboOpen(pixels: Uint8ClampedArray, size: number): number {
  const c = size / 2;
  const r2 = (c * DISC) ** 2;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x + 0.5 - c) ** 2 + (y + 0.5 - c) ** 2 > r2) continue;
      sum += pixels[(y * size + x) * 4];
      n++;
    }
  }
  return n ? sum / (255 * n) : 0;
}

const previews = new Map<string, string>();

/** Podgląd wzoru gobo (adres obrazu PNG) do przycisków w panelu; negatyw — odwrócony. */
export function goboPreview(id: string, invert = false, size = 48): string | null {
  const key = `${id}|${invert ? 1 : 0}|${size}`;
  const cached = previews.get(key);
  if (cached) return cached;
  const pattern = goboPattern(id);
  if (!pattern || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawGoboShapes(ctx, pattern.shapes, size);
  if (invert) {
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, (size / 2) * DISC, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  const url = canvas.toDataURL('image/png');
  previews.set(key, url);
  return url;
}
