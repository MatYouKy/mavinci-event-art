'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import {
  normalizeDegrees, sceneItemShape, sceneKindInfo, type SceneCatalogItem, type SceneItem, type ScenePoint,
} from '@/lib/CRM/visualizations/visualizationScene';
import type { PlanLines, VisualizationPlan } from './visualizationsApi';

/*
 * Rzut z elementami wizualizacji (SVG): linie rzutu (ściany, ściany przesuwne, drzwi), części sal (wybrane — jaśniej),
 * elementy sceny w układzie rzutu (metry, Y w górę jak w DXF). Przesuwanie widoku — przeciągnięcie tła, przybliżanie —
 * kółko / gest; elementy: kliknięcie zaznacza, przeciągnięcie przesuwa (co 5 cm, z Alt — dowolnie), uchwyt obraca
 * (co 15°, z Shift — co 1°).
 */

export interface CanvasView { center: () => ScenePoint; fit: () => void }

interface Props {
  items: SceneItem[];
  catalog: Record<string, SceneCatalogItem>;
  plan: VisualizationPlan | null;
  lines: PlanLines | null;
  parts: string[];
  selectedId: string | null;
  readOnly: boolean;
  viewRef: MutableRefObject<CanvasView | null>;
  onSelect: (id: string | null) => void;
  /** Zmiana elementów: `commit` — koniec przeciągania (zapis i krok cofania). */
  onChange: (items: SceneItem[], commit: boolean) => void;
}

type Drag =
  | { mode: 'pan'; startX: number; startY: number; center: ScenePoint; moved: boolean }
  | { mode: 'move'; id: string; start: ScenePoint; origin: ScenePoint; moved: boolean }
  | { mode: 'rotate'; id: string; moved: boolean };

const GRID = 0.05;
const snap = (value: number, step: number) => Math.round(value / step) * step;
const linePath = (flat: number[]) => {
  let d = '';
  for (let i = 0; i + 3 < flat.length; i += 4) d += `M${flat[i]} ${flat[i + 1]}L${flat[i + 2]} ${flat[i + 3]}`;
  return d;
};

export default function VisualizationCanvas({ items, catalog, plan, lines, parts, selectedId, readOnly, viewRef, onSelect, onChange }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState({ cx: 0, cy: 0, zoom: 20 });
  const drag = useRef<Drag | null>(null);
  const fitted = useRef(false);
  const live = useRef(items);
  live.current = items;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: Math.max(200, entry.contentRect.width), h: Math.max(200, entry.contentRect.height) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bounds = useMemo(() => {
    if (lines) return lines.zakres;
    const pts: number[][] = [];
    for (const part of plan?.parts || []) pts.push(...part.outline);
    for (const item of items) pts.push([item.x, item.y]);
    if (!pts.length) return [-10, -10, 10, 10] as [number, number, number, number];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2] as [number, number, number, number];
  }, [lines, plan, items]);

  const fit = useCallback(() => {
    const [x0, y0, x1, y1] = bounds;
    const zoom = Math.max(2, Math.min(size.w / Math.max(1, (x1 - x0) * 1.08), size.h / Math.max(1, (y1 - y0) * 1.08)));
    setView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, zoom });
  }, [bounds, size]);

  useEffect(() => {
    if (!fitted.current && (lines || plan || items.length) && size.w > 200) {
      fitted.current = true;
      fit();
    }
  }, [fit, lines, plan, items.length, size.w]);

  useEffect(() => {
    viewRef.current = { center: () => ({ x: view.cx, y: view.cy }), fit };
  }, [view, fit, viewRef]);

  const toPlan = useCallback((clientX: number, clientY: number): ScenePoint => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: view.cx + (clientX - rect.left - size.w / 2) / view.zoom, y: view.cy - (clientY - rect.top - size.h / 2) / view.zoom };
  }, [view, size]);
  const toScreen = (p: ScenePoint) => ({ x: size.w / 2 + (p.x - view.cx) * view.zoom, y: size.h / 2 - (p.y - view.cy) * view.zoom });

  // Kółko myszy / gest: przybliżenie wokół kursora (zdarzenie nie pasywne, żeby nie przewijać strony).
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      setView((v) => {
        const zoom = Math.min(400, Math.max(1, v.zoom * Math.exp(-event.deltaY * 0.0015)));
        const px = event.clientX - rect.left - rect.width / 2;
        const py = event.clientY - rect.top - rect.height / 2;
        const at = { x: v.cx + px / v.zoom, y: v.cy - py / v.zoom };
        return { zoom, cx: at.x - px / zoom, cy: at.y + py / zoom };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const startItem = (event: ReactPointerEvent, item: SceneItem, mode: 'move' | 'rotate') => {
    event.stopPropagation();
    onSelect(item.id);
    if (readOnly) return;
    (event.target as Element).setPointerCapture?.(event.pointerId);
    drag.current = mode === 'move'
      ? { mode, id: item.id, start: toPlan(event.clientX, event.clientY), origin: { x: item.x, y: item.y }, moved: false }
      : { mode, id: item.id, moved: false };
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    (event.target as Element).setPointerCapture?.(event.pointerId);
    drag.current = { mode: 'pan', startX: event.clientX, startY: event.clientY, center: { x: view.cx, y: view.cy }, moved: false };
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') {
      const dx = event.clientX - d.startX;
      const dy = event.clientY - d.startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      setView((v) => ({ ...v, cx: d.center.x - dx / v.zoom, cy: d.center.y + dy / v.zoom }));
      return;
    }
    const at = toPlan(event.clientX, event.clientY);
    const next = live.current.map((item) => {
      if (item.id !== d.id) return item;
      if (d.mode === 'move') {
        const step = event.altKey ? 0.001 : GRID;
        return { ...item, x: Math.round(snap(d.origin.x + at.x - d.start.x, step) * 1000) / 1000, y: Math.round(snap(d.origin.y + at.y - d.start.y, step) * 1000) / 1000 };
      }
      const angle = (Math.atan2(at.y - item.y, at.x - item.x) * 180) / Math.PI;
      return { ...item, rotation: normalizeDegrees(snap(angle, event.shiftKey ? 1 : 15)) };
    });
    d.moved = true;
    onChange(next, false);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === 'pan') {
      if (!d.moved) onSelect(null);
      return;
    }
    if (d.moved) onChange(live.current, true);
  };

  const groupTransform = `matrix(${view.zoom},0,0,${-view.zoom},${size.w / 2 - view.cx * view.zoom},${size.h / 2 + view.cy * view.zoom})`;
  const paths = useMemo(() => (lines ? {
    walls: linePath(lines.linie.sciany), partitions: linePath(lines.linie.podzialy), doors: linePath(lines.linie.drzwi), other: linePath(lines.linie.inne),
  } : null), [lines]);
  const chosen = new Set(parts);
  const selected = items.find((item) => item.id === selectedId) || null;

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden rounded-lg bg-[#f4f3ee]">
      <svg
        ref={svg}
        width={size.w}
        height={size.h}
        className="block touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="application"
        aria-label="Rzut wizualizacji"
      >
        <g transform={groupTransform}>
          {(plan?.parts || []).map((part) => (
            <polygon
              key={part.name}
              points={part.outline.map((p) => `${p[0]},${p[1]}`).join(' ')}
              fill={chosen.size === 0 || chosen.has(part.name) ? '#ffffff' : '#dedcd3'}
              stroke="none"
            />
          ))}
          {paths && (
            <>
              <path d={paths.other} stroke="#b8b5aa" strokeWidth={0.6} fill="none" vectorEffect="non-scaling-stroke" />
              <path d={paths.doors} stroke="#2a9d8f" strokeWidth={1.2} fill="none" vectorEffect="non-scaling-stroke" />
              <path d={paths.partitions} stroke="#e07a1f" strokeWidth={1.6} strokeDasharray="6 4" fill="none" vectorEffect="non-scaling-stroke" />
              <path d={paths.walls} stroke="#1f2330" strokeWidth={2.2} fill="none" vectorEffect="non-scaling-stroke" />
            </>
          )}
          {!paths && (plan?.parts || []).map((part) => (
            <polygon
              key={`o-${part.name}`}
              points={part.outline.map((p) => `${p[0]},${p[1]}`).join(' ')}
              fill="none"
              stroke="#1f2330"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {items.map((item) => {
            const info = sceneKindInfo(item.kind);
            const shape = sceneItemShape(item, item.equipmentId ? catalog[item.equipmentId]?.catalog ?? null : null);
            const isSelected = item.id === selectedId;
            const stroke = isSelected ? '#d3bb73' : '#1f2330';
            const common = {
              onPointerDown: (e: ReactPointerEvent) => startItem(e, item, 'move'),
              style: { cursor: readOnly ? 'pointer' : 'move' },
            };
            if (shape.type === 'circle') {
              return (
                <g key={item.id} {...common}>
                  <circle cx={shape.center.x} cy={shape.center.y} r={shape.radius} fill={info.color} fillOpacity={0.25}
                    stroke={stroke} strokeWidth={isSelected ? 2.4 : 0.8} vectorEffect="non-scaling-stroke" />
                  <circle cx={shape.center.x} cy={shape.center.y} r={shape.inner} fill="#ffffff" stroke={stroke}
                    strokeWidth={isSelected ? 2.4 : 1} vectorEffect="non-scaling-stroke" />
                </g>
              );
            }
            const pts = shape.points;
            const front = { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 };
            return (
              <g key={item.id} {...common}>
                <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill={info.color}
                  fillOpacity={item.kind === 'dance_floor' ? 0.35 : 0.85} stroke={stroke} strokeWidth={isSelected ? 2.4 : 0.8}
                  vectorEffect="non-scaling-stroke" />
                {item.kind !== 'table_rect' && item.kind !== 'dance_floor' && (
                  <line x1={(pts[0].x + pts[2].x) / 2} y1={(pts[0].y + pts[2].y) / 2} x2={front.x} y2={front.y}
                    stroke={isSelected ? '#d3bb73' : '#ffffff'} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
                )}
              </g>
            );
          })}
        </g>
        {/* Opisy w układzie ekranu (czytelne przy każdym przybliżeniu). */}
        {(plan?.parts || []).map((part) => {
          if (!part.outline.length || view.zoom < 3) return null;
          const c = toScreen({
            x: part.outline.reduce((s, p) => s + p[0], 0) / part.outline.length,
            y: part.outline.reduce((s, p) => s + p[1], 0) / part.outline.length,
          });
          return (
            <text key={`t-${part.name}`} x={c.x} y={c.y} textAnchor="middle" className="pointer-events-none fill-[#1f2330]/35 text-[13px] font-semibold uppercase tracking-wide">
              {part.name}
            </text>
          );
        })}
        {items.map((item) => {
          if (view.zoom < 14 && item.id !== selectedId) return null;
          if (item.kind === 'table_round' || item.kind === 'table_rect') {
            const c = toScreen(item);
            const index = items.filter((i) => i.kind === 'table_round' || i.kind === 'table_rect').indexOf(item) + 1;
            return <text key={`l-${item.id}`} x={c.x} y={c.y + 4} textAnchor="middle" className="pointer-events-none fill-[#1f2330] text-[11px] font-semibold">{index}</text>;
          }
          const c = toScreen(item);
          return (
            <text key={`l-${item.id}`} x={c.x + 8} y={c.y - 8} className="pointer-events-none fill-[#1f2330] text-[11px]" paintOrder="stroke" stroke="#ffffff" strokeWidth={3}>
              {item.name}
            </text>
          );
        })}
        {selected && !readOnly && (() => {
          const t = (selected.rotation * Math.PI) / 180;
          const shape = sceneItemShape(selected, selected.equipmentId ? catalog[selected.equipmentId]?.catalog ?? null : null);
          const reach = shape.type === 'circle' ? shape.radius
            : Math.max(...shape.points.map((p) => Math.hypot(p.x - selected.x, p.y - selected.y)));
          const c = toScreen(selected);
          const handle = { x: c.x + Math.cos(t) * (reach * view.zoom + 22), y: c.y - Math.sin(t) * (reach * view.zoom + 22) };
          return (
            <g>
              <line x1={c.x} y1={c.y} x2={handle.x} y2={handle.y} stroke="#d3bb73" strokeWidth={1.5} strokeDasharray="3 3" className="pointer-events-none" />
              <circle cx={handle.x} cy={handle.y} r={8} fill="#d3bb73" stroke="#1c1f33" strokeWidth={1.5} style={{ cursor: 'grab' }}
                onPointerDown={(e) => startItem(e, selected, 'rotate')}>
                <title>Obróć (co 15°, z Shift — co 1°)</title>
              </circle>
            </g>
          );
        })()}
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-white/85 px-2 py-1 text-[11px] text-[#1f2330]">
        {(1 / view.zoom * 100).toFixed(view.zoom > 50 ? 1 : 0)} cm / px
      </div>
    </div>
  );
}
