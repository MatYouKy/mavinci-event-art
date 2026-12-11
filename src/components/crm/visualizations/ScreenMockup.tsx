'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { SCREEN_LAYOUT_LIMITS } from '@/lib/CRM/visualizations/visualizationScene';
import { closeupCenter, screenNumber, type ScreenGroup, type ScreenLayout } from '@/lib/CRM/visualizations/screenLayout';
import { paintCloseup, paintOverview, type MockupImage } from './screenMockupDraw';

/** Powiększenia zbliżenia: ile pikseli podglądu na jeden piksel ekranu. */
const ZOOMS = [4, 8, 16] as const;
/** Najwyższy podgląd całego ekranu [px CSS] — szeroki ekran zajmuje całą szerokość, wysoki — tyle wysokości. */
const OVERVIEW_MAX_H = 420;
const CLOSEUP_H = 200;

/**
 * Makieta ekranu LED (u496): cały ekran (z widowni) z kabinetami i zbliżenie piksel po pikselu (`screenMockupDraw.ts`).
 * `onLayout` — przeciąganie materiału na ekranie (edytor); kliknięcie w ekran wybiera miejsce zbliżenia. Bez rozdzielczości
 * ekranu — bez zbliżenia.
 */
export default function ScreenMockup({ group, material, layout, onLayout, className }: {
  group: ScreenGroup;
  material: MockupImage | null;
  layout: ScreenLayout;
  onLayout?: (next: ScreenLayout) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [center, setCenter] = useState<[number, number]>([0.5, 0.5]);
  const [zoom, setZoom] = useState<number>(8);
  const [focus, setFocus] = useState<[number, number, number, number] | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: ScreenLayout; moved: boolean } | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  const aspect = group.size[0] / group.size[1];
  const viewW = Math.max(1, Math.min(width, OVERVIEW_MAX_H * aspect));
  const viewH = Math.max(1, viewW / aspect);

  // Zbliżenie najpierw — ramka zbliżenia na widoku całego ekranu.
  useEffect(() => {
    const canvas = closeup.current;
    if (!canvas || !material || !group.pixels || width < 1) { setFocus(null); return; }
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(CLOSEUP_H * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // W przerwie między ekranami (u497) — zbliżenie najbliższego ekranu.
    setFocus(paintCloseup(ctx, [width, CLOSEUP_H], group, material, layout, closeupCenter(group, center), zoom));
  }, [group, material, layout, center, zoom, width]);

  useEffect(() => {
    const canvas = overview.current;
    if (!canvas || width < 1) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!material) {
      ctx.fillStyle = '#0f1119';
      ctx.fillRect(0, 0, viewW, viewH);
      return;
    }
    paintOverview(ctx, [viewW, viewH], group, material, layout, focus);
  }, [group, material, layout, focus, viewW, viewH, width]);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
  };
  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: layout, moved: false };
  };
  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (!onLayout) return;
    const limit = SCREEN_LAYOUT_LIMITS.shift;
    const clamp = (v: number) => Math.round(Math.min(limit, Math.max(-limit, v)) * 1e6) / 1e6;
    onLayout({ ...d.start, x: clamp(d.start.x + dx / viewW), y: clamp(d.start.y + dy / viewH) });
  };
  const onUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (!d.moved) setCenter(point(event));
  };

  return (
    <div ref={box} className={`space-y-3 ${className ?? ''}`}>
      <div className="flex justify-center">
        <canvas ref={overview} style={{ width: viewW, height: viewH }}
          className={`rounded bg-[#0f1119] ${onLayout ? 'cursor-move' : 'cursor-crosshair'} touch-none`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}
          role="img" aria-label={`Ekran ${screenNumber(group.size[0])} × ${screenNumber(group.size[1])} m z materiałem`} />
      </div>
      {group.pixels && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs text-[#e5e4e2]/70">
            <span>Zbliżenie — każdy kwadrat to piksel ekranu{group.pitch ? ` (${screenNumber(group.pitch, 1)} mm)` : ''}; kliknij ekran, aby przesunąć</span>
            <span className="flex shrink-0 overflow-hidden rounded border border-[#d3bb73]/20">
              {ZOOMS.map((z) => (
                <button key={z} type="button" onClick={() => setZoom(z)} aria-pressed={zoom === z}
                  className={`px-2 py-0.5 tabular-nums ${zoom === z ? 'bg-[#d3bb73] text-[#1c1f33]' : 'hover:bg-white/10'}`}>×{z}</button>
              ))}
            </span>
          </div>
          <canvas ref={closeup} style={{ width: '100%', height: CLOSEUP_H }} className="block rounded bg-[#05060a]"
            role="img" aria-label="Zbliżenie ekranu piksel po pikselu" />
        </div>
      )}
    </div>
  );
}
