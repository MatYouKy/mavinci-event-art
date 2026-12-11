import { layoutRect, screenBase, type ScreenGroup, type ScreenLayout } from '@/lib/CRM/visualizations/screenLayout';

/*
 * Rysunek makiety ekranu LED (u496, `screenLayout.ts`): ekran w dowolnej rozdzielczości (podgląd, złożenie w rozdzielczości
 * ekranu, plik dla realizatora), widok całego ekranu z kabinetami i zbliżenie piksel po pikselu. Ten sam rysunek ma Mac
 * (`ScreenMockup.swift`).
 */

/** Materiał do rysowania: obraz i jego rozmiar [px]. */
export interface MockupImage {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** Ekran w rozdzielczości `size` [px]: czarne tło i materiał według ułożenia. */
export function paintScreen(ctx: CanvasRenderingContext2D, size: [number, number], group: ScreenGroup, material: MockupImage, layout: ScreenLayout) {
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size[0], size[1]);
  const r = layoutRect(layout, [material.width, material.height], screenBase(group), size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(material.image, r.x, r.y, r.w, r.h);
  ctx.restore();
}

/** Części płótna poza ekranami (wspólny obraz ekranów różnej wysokości) — przyciemnione: tego nie pokazuje żaden ekran. */
function maskOutside(ctx: CanvasRenderingContext2D, group: ScreenGroup, x0: number, y0: number, w: number, h: number) {
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  for (const panel of group.panels) {
    const [a, b, c, d] = panel.rect;
    ctx.rect(x0 + a * w, y0 + b * h, (c - a) * w, (d - b) * h);
  }
  ctx.fillStyle = 'rgba(28, 31, 51, 0.92)';
  ctx.fill('evenodd');
}

/**
 * Cały ekran (z widowni) na płótnie `view` [px CSS]: materiał, części poza ekranami, krawędzie kabinetów i ekranów, ramka
 * zbliżenia (`focus` — część ekranu 0–1: lewo, góra, szerokość, wysokość).
 */
export function paintOverview(
  ctx: CanvasRenderingContext2D, view: [number, number], group: ScreenGroup, material: MockupImage, layout: ScreenLayout,
  focus: [number, number, number, number] | null,
) {
  const [vw, vh] = view;
  paintScreen(ctx, view, group, material, layout);
  ctx.save();
  maskOutside(ctx, group, 0, 0, vw, vh);
  ctx.lineWidth = 1;
  for (const panel of group.panels) {
    const [a, b, c, d] = panel.rect;
    const x0 = a * vw;
    const y0 = b * vh;
    const pw = (c - a) * vw;
    const ph = (d - b) * vh;
    if (panel.cabinets) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      for (let i = 1; i < panel.cabinets.cols; i += 1) {
        const x = x0 + (pw * i) / panel.cabinets.cols;
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + ph);
      }
      for (let j = 1; j < panel.cabinets.rows; j += 1) {
        const y = y0 + (ph * j) / panel.cabinets.rows;
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + pw, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(211, 187, 115, 0.9)';
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.max(0, pw - 1), Math.max(0, ph - 1));
  }
  if (focus) {
    ctx.strokeStyle = '#d3bb73';
    ctx.lineWidth = 2;
    ctx.strokeRect(focus[0] * vw, focus[1] * vh, focus[2] * vw, focus[3] * vh);
  }
  ctx.restore();
}

/**
 * Zbliżenie (wymaga rozdzielczości ekranu): wycinek ekranu wokół `center` (0–1) złożony w rozdzielczości ekranu — tak jak go
 * pokaże procesor LED — powiększony `zoom` razy bez wygładzania; każdy piksel ekranu to kwadrat z ciemną przerwą (diody),
 * krawędzie kabinetów złote. Zwraca pokazaną część ekranu (0–1: lewo, góra, szerokość, wysokość) — ramka w widoku całego ekranu.
 */
export function paintCloseup(
  ctx: CanvasRenderingContext2D, view: [number, number], group: ScreenGroup, material: MockupImage, layout: ScreenLayout,
  center: [number, number], zoom: number,
): [number, number, number, number] | null {
  if (!group.pixels) return null;
  const [pw, ph] = group.pixels;
  const cols = Math.min(pw, Math.max(1, Math.ceil(view[0] / zoom)));
  const rows = Math.min(ph, Math.max(1, Math.ceil(view[1] / zoom)));
  const x0 = Math.min(Math.max(0, pw - cols), Math.max(0, Math.round(center[0] * pw - cols / 2)));
  const y0 = Math.min(Math.max(0, ph - rows), Math.max(0, Math.round(center[1] * ph - rows / 2)));
  const off = document.createElement('canvas');
  off.width = cols;
  off.height = rows;
  const o = off.getContext('2d');
  if (!o) return null;
  o.translate(-x0, -y0);
  paintScreen(o, [pw, ph], group, material, layout);
  ctx.save();
  ctx.fillStyle = '#05060a';
  ctx.fillRect(0, 0, view[0], view[1]);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, cols * zoom, rows * zoom);
  // Poza ekranami (wspólny obraz) — przyciemnione, jak w widoku całego ekranu.
  maskOutside(ctx, group, -x0 * zoom, -y0 * zoom, pw * zoom, ph * zoom);
  if (zoom >= 4) {
    const gap = Math.max(1, Math.round(zoom * 0.22));
    ctx.fillStyle = 'rgba(5, 6, 10, 0.85)';
    for (let i = 0; i <= cols; i += 1) ctx.fillRect(i * zoom - gap / 2, 0, gap, rows * zoom);
    for (let j = 0; j <= rows; j += 1) ctx.fillRect(0, j * zoom - gap / 2, cols * zoom, gap);
  }
  ctx.strokeStyle = 'rgba(211, 187, 115, 0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const panel of group.panels) {
    if (!panel.cabinets) continue;
    const [a, b, c, d] = panel.rect;
    for (let i = 0; i <= panel.cabinets.cols; i += 1) {
      const x = (a * pw + ((c - a) * pw * i) / panel.cabinets.cols - x0) * zoom;
      if (x < -1 || x > view[0] + 1) continue;
      ctx.moveTo(x, Math.max(0, (b * ph - y0) * zoom));
      ctx.lineTo(x, Math.min(rows * zoom, (d * ph - y0) * zoom));
    }
    for (let j = 0; j <= panel.cabinets.rows; j += 1) {
      const y = (b * ph + ((d - b) * ph * j) / panel.cabinets.rows - y0) * zoom;
      if (y < -1 || y > view[1] + 1) continue;
      ctx.moveTo(Math.max(0, (a * pw - x0) * zoom), y);
      ctx.lineTo(Math.min(cols * zoom, (c * pw - x0) * zoom), y);
    }
  }
  ctx.stroke();
  ctx.restore();
  return [x0 / pw, y0 / ph, cols / pw, rows / ph];
}

/** Plik PNG ekranu w rozdzielczości `size` [px]; `null` — przeglądarka nie przygotowała obrazu (np. za duże płótno). */
export async function screenPng(size: [number, number], group: ScreenGroup, material: MockupImage, layout: ScreenLayout): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = size[0];
  canvas.height = size[1];
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  paintScreen(ctx, size, group, material, layout);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}
