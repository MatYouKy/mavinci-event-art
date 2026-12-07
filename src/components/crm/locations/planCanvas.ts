'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanLinesLike, Pt, Rect, Ring } from '@/lib/CRM/locations/roomLayout';

/*
 * Widok rzutu w edytorach „Rzuty i układ sal” (u412): współrzędne w metrach (oś Y w górę, jak w rzucie), powiększanie kółkiem
 * wokół kursora, przesuwanie, dopasowanie do zakresu i linie rzutu (`linie.json` z wizualizatora) rysowane raz jako ścieżka.
 */

export interface Viewport { scale: number; ox: number; oy: number }

export const toScreen = (v: Viewport, x: number, y: number): Pt => [v.ox + x * v.scale, v.oy - y * v.scale];
export const toWorld = (v: Viewport, sx: number, sy: number): Pt => [(sx - v.ox) / v.scale, (v.oy - sy) / v.scale];

/** Widok z zakresem `rect` na środku płótna `w × h` z marginesem. */
export function fitViewport(rect: Rect | null, w: number, h: number, margin = 40): Viewport {
  if (!rect || w <= 0 || h <= 0) return { scale: 20, ox: w / 2, oy: h / 2 };
  const spanX = Math.max(rect[2] - rect[0], 1);
  const spanY = Math.max(rect[3] - rect[1], 1);
  const scale = Math.max(0.5, Math.min((w - 2 * margin) / spanX, (h - 2 * margin) / spanY, 400));
  const cx = (rect[0] + rect[2]) / 2;
  const cy = (rect[1] + rect[3]) / 2;
  return { scale, ox: w / 2 - cx * scale, oy: h / 2 + cy * scale };
}

/** Powiększenie o `factor` wokół punktu ekranu. */
export function zoomAt(v: Viewport, sx: number, sy: number, factor: number): Viewport {
  const scale = Math.max(0.5, Math.min(v.scale * factor, 2000));
  const k = scale / v.scale;
  return { scale, ox: sx - (sx - v.ox) * k, oy: sy - (sy - v.oy) * k };
}

/** Ścieżki linii rzutu w metrach: ściany grubiej, ściany przesuwne z pliku, reszta. */
export interface PlanPaths { walls: Path2D; partitions: Path2D; other: Path2D }

export function planPaths(lines: PlanLinesLike | null): PlanPaths | null {
  if (!lines || typeof Path2D === 'undefined') return null;
  const make = (keys: ('sciany' | 'podzialy' | 'drzwi' | 'inne')[]) => {
    const path = new Path2D();
    for (const key of keys) {
      const flat = lines.linie[key] ?? [];
      for (let i = 0; i + 3 < flat.length; i += 4) {
        path.moveTo(flat[i], flat[i + 1]);
        path.lineTo(flat[i + 2], flat[i + 3]);
      }
    }
    return path;
  };
  return { walls: make(['sciany']), partitions: make(['podzialy']), other: make(['drzwi', 'inne']) };
}

/**
 * Linie rzutu na płótnie: `place` — opcjonalne ustawienie rzutu w układzie (obrót wokół środka i przesunięcie, jak
 * `placePoint`). Grubości w pikselach niezależnie od powiększenia.
 */
export function drawPlan(
  ctx: CanvasRenderingContext2D, v: Viewport, dpr: number, paths: PlanPaths,
  place?: { rotation: number; centre: Pt; offset: Pt }, alpha = 1,
) {
  ctx.save();
  ctx.setTransform(dpr * v.scale, 0, 0, -dpr * v.scale, dpr * v.ox, dpr * v.oy);
  if (place) {
    const t = (place.rotation * Math.PI) / 180;
    ctx.translate(place.offset[0], place.offset[1]);
    ctx.rotate(t);
    ctx.translate(-place.centre[0], -place.centre[1]);
  }
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#9a9a9a';
  ctx.lineWidth = 0.7 / v.scale;
  ctx.stroke(paths.other);
  ctx.strokeStyle = '#c98a3a';
  ctx.lineWidth = 1.2 / v.scale;
  ctx.stroke(paths.partitions);
  ctx.strokeStyle = '#2b2d42';
  ctx.lineWidth = 1.8 / v.scale;
  ctx.stroke(paths.walls);
  ctx.restore();
}

/** Obrys na płótnie (współrzędne świata → ekran). */
export function traceRing(ctx: CanvasRenderingContext2D, v: Viewport, ring: Ring, close = true) {
  ctx.beginPath();
  ring.forEach(([x, y], i) => {
    const [sx, sy] = toScreen(v, x, y);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  if (close) ctx.closePath();
}

/** Linie rzutu z podpisanego adresu (`linie.json`); `null` — brak albo błąd. */
export function usePlanLines(url: string | null | undefined): PlanLinesLike | null {
  const [lines, setLines] = useState<PlanLinesLike | null>(null);
  useEffect(() => {
    setLines(null);
    if (!url) return undefined;
    let alive = true;
    fetch(url).then((r) => (r.ok ? r.json() : null)).then((json) => {
      if (alive && json && typeof json === 'object' && json.linie) setLines(json as PlanLinesLike);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [url]);
  return lines;
}

/** Płótno dopasowane do pojemnika (z gęstością pikseli ekranu). */
export function useCanvasSize() {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setSize({ w: Math.round(r.width), h: Math.round(r.height), dpr: Math.min(window.devicePixelRatio || 1, 2) });
  }, []);
  useEffect(() => {
    measure();
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  return { box, ...size };
}

export const metres = (value: number, digits = 2) => value.toFixed(digits).replace('.', ',');
export const parseMetres = (text: string): number | null => {
  const value = Number(text.replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
};
