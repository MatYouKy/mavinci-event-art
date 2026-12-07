'use client';

import {
  useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AlertTriangle, Maximize2, MousePointerClick, PenLine, Square, Trash2, X } from 'lucide-react';
import OverlayPortal from '@/components/UI/OverlayPortal';
import { planNameKey } from '@/lib/CRM/locations/locationPlans';
import {
  cleanName, contacts, insideRing, isConvex, nearestPoint, OUTLINE_MAX_POINTS, OUTLINE_MIN_AREA_M2, pairKey, planEndpoints,
  rectRing, ringArea, ringsBounds, SPLIT_MAX_PARTS, wallsInnerRect, type Pt, type Ring, type SplitPart,
} from '@/lib/CRM/locations/roomLayout';
import { drawPlan, fitViewport, metres, planPaths, toScreen, toWorld, traceRing, useCanvasSize, usePlanLines, zoomAt, type Viewport } from './planCanvas';

/*
 * Lokalizacja → „Rzuty i układ sal” → „Podziel na sale” (rzut obiektu) albo „Obrys sali” (rzut sali) — u412. Sale rysuje się na
 * liniach rzutu: prostokąt (przeciągnij) albo wielokąt (kliknij kolejne narożniki; zamknij klikając pierwszy punkt, dwukrotnym
 * kliknięciem albo Enterem). Punkty przyciągają się do końców linii rzutu i narożników innych sal (Alt — bez przyciągania),
 * Shift — krawędź pozioma albo pionowa. „Zaznacz”: przesuwanie sali i jej narożników, dwuklik na krawędzi — nowy narożnik,
 * Alt + klik na narożniku — usunięcie. Styki sal (krawędzie naprzeciw siebie, do 0,6 m) to miejsca na ściany przesuwne —
 * domyślnie przesuwne, odznaczenie — ściana stała. Zapis: `op=drawing` (wizualizator składa rzut z częściami i ścianami
 * przesuwnymi). Mac — `PlanDrawingSheet.swift`.
 */

type Tool = 'select' | 'rect' | 'poly';
type Drag =
  | { mode: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { mode: 'rect'; start: Pt; end: Pt }
  | { mode: 'part'; index: number; start: Pt; outline: Ring }
  | { mode: 'vertex'; index: number; vertex: number };

export interface DrawingPlan {
  id: string;
  kind: 'object' | 'room' | 'layout';
  name: string;
  parts: { name: string; outline: [number, number][] }[];
  partitions: Record<string, [string, string]>;
  drawing: { format: string; parts?: SplitPart[]; sliding?: [string, string][] } | null;
  links: { lines: string | null };
}

interface Props {
  plan: DrawingPlan;
  /** Sale lokalizacji (podpowiedzi nazw, dopasowanie; wymiary — nazwa nowej sali o pasujących wymiarach). */
  rooms: { name: string; lengthM: number | null; widthM: number | null }[];
  /** Rzut sali: nazwa sali — jeden obrys o tej nazwie. */
  roomName?: string | null;
  saving: boolean;
  onClose: () => void;
  onSave: (drawing: { parts: SplitPart[]; sliding: [string, string][] }) => void;
}

const SNAP_PX = 10;
const HANDLE_PX = 7;
const GOLD = '#d3bb73';
const PART_COLORS = ['#d3bb73', '#4dabf7', '#69db7c', '#f783ac', '#ffa94d', '#9775fa', '#3bc9db', '#e599f7'];

const BUTTON = 'flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-2.5 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10 disabled:opacity-40';
const TOOL = (on: boolean) => `flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm ${on
  ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2] hover:bg-[#d3bb73]/10'}`;

/**
 * Okno nad stroną (`OverlayPortal`). Zawartość jest osobnym komponentem: portal pokazuje dzieci dopiero w drugim renderze, a efekty
 * edytora (rozmiar płótna, kółko myszy, fokus) muszą ruszyć, gdy płótno już jest — inaczej płótno zostaje 1 × 1 px i rzut jest
 * pusty (u418).
 */
export default function PlanDrawingEditor(props: Props) {
  return <OverlayPortal><DrawingEditor {...props} /></OverlayPortal>;
}

function DrawingEditor({ plan, rooms, roomName = null, saving, onClose, onSave }: Props) {
  const roomMode = !!roomName;
  const roomNames = useMemo(() => rooms.map((r) => r.name), [rooms]);
  const lines = usePlanLines(plan.links.lines);
  const paths = useMemo(() => planPaths(lines), [lines]);
  const endpoints = useMemo(() => planEndpoints(lines), [lines]);
  const [parts, setParts] = useState<SplitPart[]>(() => {
    const source = plan.drawing?.format === 'split' && plan.drawing.parts ? plan.drawing.parts : plan.parts;
    const list = source.map((p) => ({ name: p.name, outline: p.outline.map(([x, y]) => [x, y] as Pt) }));
    return roomMode ? list.slice(0, 1).map((p) => ({ ...p, name: roomName! })) : list;
  });
  // Pary sal ze ścianą stałą (styk bez ściany przesuwnej); reszta styków — przesuwne.
  const [fixed, setFixed] = useState<Set<string>>(() => {
    const sliding = plan.drawing?.format === 'split' ? plan.drawing.sliding ?? [] : Object.values(plan.partitions);
    const known = new Set(sliding.map(([a, b]) => pairKey(a, b)));
    const initial = (plan.drawing?.format === 'split' && plan.drawing.parts ? plan.drawing.parts : plan.parts);
    const pairs = contacts(initial.map((p) => ({ key: p.name, ring: p.outline as Ring }))).map((c) => pairKey(c.a, c.b));
    return new Set(pairs.filter((k) => !known.has(k)));
  });
  const [tool, setTool] = useState<Tool>(() => (parts.length ? 'select' : 'rect'));
  const [selected, setSelected] = useState<number | null>(parts.length ? 0 : null);
  const [poly, setPoly] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  const [view, setView] = useState<Viewport | null>(null);
  const drag = useRef<Drag | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  const { box, w, h, dpr } = useCanvasSize();

  const extent = useCallback(() => ringsBounds([...parts.map((p) => p.outline),
    ...(lines?.zakres?.length === 4 ? [rectRing(lines.zakres[0], lines.zakres[1], lines.zakres[2], lines.zakres[3])] : [])]), [parts, lines]);
  const fit = useCallback(() => setView(fitViewport(extent(), w, h)), [extent, w, h]);
  // Pierwsze dopasowanie po wczytaniu linii (albo od razu, gdy rzut nie ma linii).
  const fitted = useRef(false);
  useEffect(() => {
    if (!w || !h || fitted.current || (plan.links.lines && !lines)) return;
    fitted.current = true;
    fit();
  }, [w, h, lines, plan.links.lines, fit]);

  const allContacts = useMemo(() => contacts(parts.map((p) => ({ key: p.name, ring: p.outline }))), [parts]);
  const pairs = useMemo(() => {
    const map = new Map<string, { a: string; b: string; length: number; gap: number }>();
    for (const c of allContacts) {
      const key = pairKey(c.a, c.b);
      const entry = map.get(key);
      if (entry) entry.length += c.length;
      else map.set(key, { a: c.a, b: c.b, length: c.length, gap: c.gap });
    }
    return Array.from(map.entries());
  }, [allContacts]);

  const snap = useCallback((world: Pt, event: { altKey: boolean; shiftKey: boolean }, from?: Pt | null, skipPart?: number): Pt => {
    if (!view) return world;
    let p: Pt = world;
    if (event.shiftKey && from) {
      p = Math.abs(world[0] - from[0]) >= Math.abs(world[1] - from[1]) ? [world[0], from[1]] : [from[0], world[1]];
    }
    if (event.altKey) return p;
    const max = SNAP_PX / view.scale;
    const own = parts.flatMap((part, i) => (i === skipPart ? [] : part.outline.flat()));
    const found = nearestPoint(own, p[0], p[1], max) ?? nearestPoint(endpoints, p[0], p[1], max);
    if (found && event.shiftKey && from) {
      // Z Shiftem — tylko w linii poziomej / pionowej od poprzedniego punktu.
      return p[0] === from[0] ? [from[0], found[1]] : [found[0], from[1]];
    }
    return found ?? p;
  }, [view, parts, endpoints]);

  // Rysowanie.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !view) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fbfbf8';
    ctx.fillRect(0, 0, el.width, el.height);
    if (paths) drawPlan(ctx, view, dpr, paths);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    parts.forEach((part, i) => {
      const color = PART_COLORS[i % PART_COLORS.length];
      traceRing(ctx, view, part.outline);
      ctx.fillStyle = `${color}33`;
      ctx.fill();
      ctx.lineWidth = i === selected ? 2.5 : 1.5;
      ctx.strokeStyle = color;
      ctx.stroke();
      const b = ringsBounds([part.outline]);
      if (b) {
        const [sx, sy] = toScreen(view, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
        ctx.font = '600 13px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1c1f33';
        ctx.fillText(part.name, sx, sy - 2);
        ctx.font = '12px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = '#495057';
        ctx.fillText(`${metres(Math.abs(ringArea(part.outline)), 1)} m²`, sx, sy + 14);
      }
      if (i === selected && tool === 'select') {
        for (const [x, y] of part.outline) {
          const [sx, sy] = toScreen(view, x, y);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#1c1f33';
          ctx.lineWidth = 1.5;
          ctx.fillRect(sx - 4, sy - 4, 8, 8);
          ctx.strokeRect(sx - 4, sy - 4, 8, 8);
        }
      }
    });
    // Styki: ściana przesuwna — pomarańczowa kreskowana, stała — szara.
    for (const c of allContacts) {
      const [x1, y1, x2, y2] = c.segment;
      const [a, b] = [toScreen(view, x1, y1), toScreen(view, x2, y2)];
      const slides = !fixed.has(pairKey(c.a, c.b));
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.setLineDash(slides ? [8, 5] : []);
      ctx.lineWidth = 3;
      ctx.strokeStyle = slides ? '#e07b00' : '#495057';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const d = drag.current;
    if (d?.mode === 'rect') {
      traceRing(ctx, view, rectRing(Math.min(d.start[0], d.end[0]), Math.min(d.start[1], d.end[1]), Math.max(d.start[0], d.end[0]), Math.max(d.start[1], d.end[1])));
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#1c1f33';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#1c1f33';
      ctx.textAlign = 'left';
      const [sx, sy] = toScreen(view, Math.max(d.start[0], d.end[0]), Math.max(d.start[1], d.end[1]));
      ctx.fillText(`${metres(Math.abs(d.end[0] - d.start[0]))} × ${metres(Math.abs(d.end[1] - d.start[1]))} m`, sx + 6, sy - 6);
    }
    if (poly.length) {
      traceRing(ctx, view, hover ? [...poly, hover] : poly, false);
      ctx.strokeStyle = '#1c1f33';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      for (const [x, y] of poly) {
        const [sx, sy] = toScreen(view, x, y);
        ctx.fillStyle = GOLD;
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      }
    }
    if (hover && tool !== 'select') {
      const [sx, sy] = toScreen(view, hover[0], hover[1]);
      ctx.strokeStyle = '#e03131';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  const point = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = event.currentTarget.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  };

  const addPart = (outline: Ring) => {
    if (Math.abs(ringArea(outline)) < OUTLINE_MIN_AREA_M2) return;
    if (roomMode) {
      setParts([{ name: roomName!, outline }]);
      setSelected(0);
      setTool('select');
      return;
    }
    if (parts.length >= SPLIT_MAX_PARTS) return;
    const used = new Set(parts.map((p) => planNameKey(p.name)));
    // Nazwa: wolna sala o wymiarach jak narysowany obrys (do 3%), inaczej pierwsza wolna sala.
    const b = ringsBounds([outline])!;
    const drawn = [b[2] - b[0], b[3] - b[1]].sort((x, y) => x - y);
    const close = (a: number, c: number) => Math.abs(a - c) <= 0.03 * Math.max(a, c);
    const sized = rooms.find((r) => !used.has(planNameKey(r.name)) && r.lengthM && r.widthM
      && (([r.lengthM, r.widthM].sort((x, y) => x - y)) as number[]).every((v, k) => close(v, drawn[k])));
    const name = sized?.name ?? roomNames.find((n) => !used.has(planNameKey(n))) ?? `Sala ${parts.length + 1}`;
    setParts([...parts, { name, outline }]);
    setSelected(parts.length);
    setTool('select');
  };

  const closePoly = () => {
    if (poly.length >= 3) addPart(poly.slice(0, OUTLINE_MAX_POINTS));
    setPoly([]);
  };

  const hitVertex = (sx: number, sy: number): number | null => {
    if (selected === null || !view || !parts[selected]) return null;
    const index = parts[selected].outline.findIndex(([x, y]) => {
      const [px, py] = toScreen(view, x, y);
      return Math.abs(px - sx) <= HANDLE_PX && Math.abs(py - sy) <= HANDLE_PX;
    });
    return index >= 0 ? index : null;
  };

  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!view) return;
    const [sx, sy] = point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    const world = toWorld(view, sx, sy);
    if (event.button === 1 || event.button === 2) {
      drag.current = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy };
      return;
    }
    if (tool === 'rect') {
      const p = snap(world, event);
      drag.current = { mode: 'rect', start: p, end: p };
      return;
    }
    if (tool === 'poly') {
      const p = snap(world, event, poly[poly.length - 1] ?? null);
      if (poly.length >= 3) {
        const [fx, fy] = toScreen(view, poly[0][0], poly[0][1]);
        if (Math.hypot(fx - sx, fy - sy) <= SNAP_PX) {
          closePoly();
          return;
        }
      }
      if (poly.length < OUTLINE_MAX_POINTS) setPoly([...poly, p]);
      return;
    }
    const vertex = hitVertex(sx, sy);
    if (vertex !== null && selected !== null) {
      if (event.altKey) {
        if (parts[selected].outline.length > 3) {
          setParts(parts.map((part, i) => (i === selected ? { ...part, outline: part.outline.filter((_, k) => k !== vertex) } : part)));
        }
        return;
      }
      drag.current = { mode: 'vertex', index: selected, vertex };
      return;
    }
    const hit = [...parts.keys()].reverse().find((i) => insideRing(parts[i].outline, world[0], world[1]));
    if (hit !== undefined) {
      setSelected(hit);
      drag.current = { mode: 'part', index: hit, start: world, outline: parts[hit].outline };
      return;
    }
    setSelected(null);
    drag.current = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy };
  };

  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!view) return;
    const [sx, sy] = point(event);
    const world = toWorld(view, sx, sy);
    const d = drag.current;
    if (!d) {
      if (tool !== 'select') setHover(snap(world, event, tool === 'poly' ? poly[poly.length - 1] ?? null : null));
      return;
    }
    if (d.mode === 'pan') {
      setView({ ...view, ox: d.ox + sx - d.sx, oy: d.oy + sy - d.sy });
    } else if (d.mode === 'rect') {
      d.end = snap(world, event);
      setHover(d.end);
    } else if (d.mode === 'part') {
      const dx = world[0] - d.start[0];
      const dy = world[1] - d.start[1];
      setParts(parts.map((part, i) => (i === d.index ? { ...part, outline: d.outline.map(([x, y]) => [x + dx, y + dy] as Pt) } : part)));
    } else if (d.mode === 'vertex') {
      const outline = parts[d.index].outline;
      const prev = outline[(d.vertex - 1 + outline.length) % outline.length];
      const p = snap(world, event, prev, d.index);
      setParts(parts.map((part, i) => (i === d.index ? { ...part, outline: part.outline.map((q, k) => (k === d.vertex ? p : q)) } : part)));
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === 'rect') {
      const [x0, y0] = [Math.min(d.start[0], d.end[0]), Math.min(d.start[1], d.end[1])];
      const [x1, y1] = [Math.max(d.start[0], d.end[0]), Math.max(d.start[1], d.end[1])];
      if (x1 - x0 >= 0.3 && y1 - y0 >= 0.3) addPart(rectRing(x0, y0, x1, y1));
      setHover(null);
    }
  };

  const onDouble = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    if (!view) return;
    if (tool === 'poly') {
      closePoly();
      return;
    }
    if (tool !== 'select' || selected === null) return;
    // Nowy narożnik na krawędzi zaznaczonej sali.
    const r = event.currentTarget.getBoundingClientRect();
    const [wx, wy] = toWorld(view, event.clientX - r.left, event.clientY - r.top);
    const outline = parts[selected].outline;
    if (outline.length >= OUTLINE_MAX_POINTS) return;
    let best = -1;
    let bestD = SNAP_PX / view.scale;
    outline.forEach(([ax, ay], k) => {
      const [bx, by] = outline[(k + 1) % outline.length];
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = len2 ? Math.max(0, Math.min(1, ((wx - ax) * (bx - ax) + (wy - ay) * (by - ay)) / len2)) : 0;
      const d = Math.hypot(wx - (ax + t * (bx - ax)), wy - (ay + t * (by - ay)));
      if (d < bestD) { bestD = d; best = k; }
    });
    if (best >= 0) {
      const next = [...outline];
      next.splice(best + 1, 0, [wx, wy]);
      setParts(parts.map((part, i) => (i === selected ? { ...part, outline: next } : part)));
    }
  };

  // Kółko — powiększenie wokół kursora (bez przewijania strony).
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => (v ? zoomAt(v, event.clientX - r.left, event.clientY - r.top, Math.exp(-event.deltaY * 0.0015)) : v));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const onKey = (event: ReactKeyboardEvent) => {
    if ((event.target as HTMLElement).tagName === 'INPUT') return;
    if (event.key === 'Escape') {
      if (poly.length) setPoly([]);
      else setTool('select');
    } else if (event.key === 'Enter' && tool === 'poly') {
      closePoly();
    } else if (event.key === 'Backspace' && tool === 'poly' && poly.length) {
      setPoly(poly.slice(0, -1));
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && tool === 'select' && selected !== null && !roomMode) {
      removePart(selected);
    } else {
      return;
    }
    event.preventDefault();
  };

  const removePart = (index: number) => {
    setParts(parts.filter((_, i) => i !== index));
    setSelected(null);
  };

  const rename = (index: number, name: string) => setParts(parts.map((p, i) => (i === index ? { ...p, name } : p)));

  const problems = useMemo(() => {
    const list: string[] = [];
    const names = parts.map((p) => planNameKey(cleanName(p.name)));
    if (names.some((n) => !n)) list.push('Każda sala musi mieć nazwę.');
    if (new Set(names).size !== names.length) list.push('Nazwy sal na rzucie nie mogą się powtarzać.');
    if (roomMode && !parts.length) list.push('Narysuj obrys sali.');
    return list;
  }, [parts, roomMode]);

  const save = () => {
    if (problems.length) return;
    const cleaned = parts.map((p) => ({ name: cleanName(p.name), outline: p.outline.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4] as Pt) }));
    const sliding = pairs.filter(([key]) => !fixed.has(key)).map(([, p]) => [p.a, p.b] as [string, string]).filter(([a, b]) => cleaned.some((p) => p.name === cleanName(a)) && cleaned.some((p) => p.name === cleanName(b)));
    onSave({ parts: cleaned, sliding: sliding.map(([a, b]) => [cleanName(a), cleanName(b)]) });
  };

  const known = new Set(roomNames.map(planNameKey));
  const outlineFromPlan = () => {
    const rect = wallsInnerRect(lines);
    if (rect) addPart(rectRing(rect[0], rect[1], rect[2], rect[3]));
  };

  return (
    <div ref={root} data-app-overlay="true" className="fixed inset-0 z-50 flex flex-col bg-[#0f1119] text-[#e5e4e2] outline-none" onKeyDown={onKey} tabIndex={-1}>
      <div className="flex flex-wrap items-center gap-3 border-b border-[#d3bb73]/20 px-5 py-3">
        <h2 className="text-xl font-light">{roomMode ? `Obrys sali — ${roomName}` : `Podziel na sale — ${plan.name}`}</h2>
        <div className="flex-1" />
        <button type="button" className={BUTTON} onClick={onClose} disabled={saving}><X className="h-4 w-4" />Anuluj</button>
        <button type="button" className="rounded-lg bg-[#d3bb73] px-4 py-1.5 text-sm font-medium text-[#1c1f33] disabled:opacity-40"
          onClick={save} disabled={saving || problems.length > 0}>{saving ? 'Zapisywanie…' : roomMode ? 'Zapisz obrys' : 'Zapisz podział'}</button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div ref={box} className="relative min-w-0 flex-1">
          <canvas ref={canvas} width={Math.max(1, w * dpr)} height={Math.max(1, h * dpr)} style={{ width: w, height: h }}
            className={`absolute inset-0 touch-none ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDouble}
            onPointerLeave={() => setHover(null)} onContextMenu={(e) => e.preventDefault()} aria-label="Rzut — rysowanie sal" />
          {plan.links.lines && !lines && (
            <div className="absolute left-4 top-4 rounded-lg bg-[#1c1f33]/90 px-3 py-2 text-sm">Wczytuję linie rzutu…</div>
          )}
          <button type="button" className={`${BUTTON} absolute bottom-4 left-4 bg-[#1c1f33]/90`} onClick={fit}><Maximize2 className="h-4 w-4" />Dopasuj widok</button>
        </div>
        <aside className="w-[340px] shrink-0 space-y-5 overflow-y-auto border-l border-[#d3bb73]/20 bg-[#1c1f33] p-4">
          <div className="flex gap-1 rounded-xl bg-[#0f1119] p-1">
            <button type="button" className={TOOL(tool === 'select')} onClick={() => { setTool('select'); setPoly([]); }}><MousePointerClick className="h-4 w-4" />Zaznacz</button>
            <button type="button" className={TOOL(tool === 'rect')} onClick={() => { setTool('rect'); setPoly([]); }}><Square className="h-4 w-4" />Prostokąt</button>
            <button type="button" className={TOOL(tool === 'poly')} onClick={() => { setTool('poly'); setPoly([]); }}><PenLine className="h-4 w-4" />Wielokąt</button>
          </div>
          <p className="text-xs leading-relaxed text-[#e5e4e2]/60">
            {tool === 'rect' && 'Przeciągnij po rzucie od narożnika do narożnika sali (wnętrze, od ściany do ściany).'}
            {tool === 'poly' && 'Klikaj kolejne narożniki sali. Zamknij obrys klikając pierwszy punkt, dwukrotnym kliknięciem albo Enterem; Backspace — cofnij punkt, Esc — przerwij.'}
            {tool === 'select' && 'Przeciągnij salę albo jej narożnik. Dwuklik na krawędzi — nowy narożnik, Alt + klik na narożniku — usuń go.'}
            {' '}Punkty przyciągają się do końców linii rzutu (Alt — bez przyciągania), Shift — krawędź pozioma albo pionowa. Kółko — powiększenie, prawy przycisk albo puste miejsce — przesuwanie.
          </p>
          {roomMode && (
            <button type="button" className={BUTTON} onClick={outlineFromPlan} disabled={!lines}><Square className="h-4 w-4" />Obrys z rzutu (wnętrze ścian)</button>
          )}
          <section className="space-y-2">
            <h3 className="text-sm uppercase tracking-wide text-[#d3bb73]">{roomMode ? 'Obrys sali' : `Sale na rzucie (${parts.length})`}</h3>
            {!parts.length && <p className="text-sm text-[#e5e4e2]/50">{roomMode ? 'Narysuj obrys sali na rzucie.' : 'Narysuj sale na rzucie — prostokątem albo wielokątem.'}</p>}
            {parts.map((part, i) => {
              const area = Math.abs(ringArea(part.outline));
              const match = known.has(planNameKey(cleanName(part.name)));
              return (
                <div key={i} className={`space-y-1.5 rounded-lg border p-2.5 ${i === selected ? 'border-[#d3bb73]/60' : 'border-[#d3bb73]/10'}`}
                  onClick={() => { setSelected(i); setTool('select'); }}>
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: PART_COLORS[i % PART_COLORS.length] }} />
                    {roomMode ? <span className="flex-1 text-sm">{part.name}</span> : (
                      <input value={part.name} maxLength={150} list="plan-drawing-rooms" onChange={(e) => rename(i, e.target.value)}
                        className="min-w-0 flex-1 rounded-md border border-[#d3bb73]/20 bg-[#0f1119] px-2 py-1 text-sm focus:border-[#d3bb73] focus:outline-none" />
                    )}
                    {!roomMode && <button type="button" className="text-red-300 hover:text-red-200" aria-label={`Usuń salę ${part.name}`} onClick={(e) => { e.stopPropagation(); removePart(i); }}><Trash2 className="h-4 w-4" /></button>}
                  </div>
                  <div className="text-xs text-[#e5e4e2]/60">{metres(area, 1)} m² · {part.outline.length} narożniki</div>
                  {!roomMode && !match && <div className="text-xs text-amber-300">Brak sali o tej nazwie w lokalizacji — dopasowanie po nazwie.</div>}
                  {!isConvex(part.outline) && <div className="text-xs text-amber-300">Obrys niewypukły — w MAPP 3D strefa predykcji ma być wypukła.</div>}
                </div>
              );
            })}
            <datalist id="plan-drawing-rooms">{roomNames.map((n) => <option key={n} value={n} />)}</datalist>
          </section>
          {!roomMode && (
            <section className="space-y-2">
              <h3 className="text-sm uppercase tracking-wide text-[#d3bb73]">Styki sal</h3>
              {!pairs.length && <p className="text-sm text-[#e5e4e2]/50">Sale, które stykają się krawędziami (do 0,6 m), pojawią się tu — zaznacz ścianę przesuwną, jeśli da się je połączyć.</p>}
              {pairs.map(([key, p]) => (
                <label key={key} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-[#d3bb73]" checked={!fixed.has(key)}
                    onChange={(e) => { const next = new Set(fixed); if (e.target.checked) next.delete(key); else next.add(key); setFixed(next); }} />
                  <span>{p.a} | {p.b}<span className="block text-xs text-[#e5e4e2]/50">{metres(p.length)} m, odstęp {metres(p.gap)} m — {fixed.has(key) ? 'ściana stała' : 'ściana przesuwna'}</span></span>
                </label>
              ))}
            </section>
          )}
          {problems.map((p) => (
            <div key={p} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2 text-xs text-amber-200"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{p}</div>
          ))}
        </aside>
      </div>
    </div>
  );
}
