'use client';

import {
  useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent,
} from 'react';
import { Eye, EyeOff, Maximize2 } from 'lucide-react';
import {
  LOCKED_HEIGHT_KINDS, ROOM_MAX_VERTICES, STACKABLE_KINDS, WALL_KINDS, normalizeDegrees, roomBounds, roomEdgeMidpoint, roomOutline,
  sceneCeiling, type SceneCatalogItem, type SceneItem, type ScenePoint, type SceneRoom,
} from '@/lib/CRM/visualizations/visualizationScene';
import {
  TABLE_HEIGHT_M, sceneItemSolids, snapToWall, surfaceTop, type SceneSolid,
} from '@/lib/CRM/visualizations/visualizationSolids';
import {
  SceneRenderer, fromGl, invert, lookAt, multiply, ortho, perspective, pickItem, project, raySolid, toGl, venueMeshes,
  type Mat4, type Vec3,
} from './sceneGl';
import { PALETTE_MIME, type PaletteChoice } from './VisualizationPalette';
import type { PlanLines, VisualizationPlan } from './visualizationsApi';

/*
 * Edytor sceny w 3D (CRM; Mac — `VisualizationCanvasView.swift` w SceneKit): sala z rzutu obiektu albo z wymiarów,
 * elementy sceny jako bryły, cztery widoki tej samej sceny — 3D (perspektywa), Z góry (rzut), Przód (od widowni), Bok.
 * Element: kliknięcie zaznacza, przeciągnięcie przesuwa (co 5 cm, z Alt — dowolnie; na widoku z przodu i z boku także
 * wysokość), Cmd/Ctrl + przeciągnięcie obraca (co 15°, z Shift — co 1°). Tło: w 3D przeciągnięcie obraca widok, prawy
 * przycisk albo Shift — przesuwa; w rzutach przeciągnięcie przesuwa; kółko / gest — przybliża. Ostatni widok zostaje
 * w przeglądarce. Element z palety można upuścić na scenę. Dekoracje i inny sprzęt stają na stołach, bufetach i scenie,
 * okna i drzwi przyciągają się do ścian. Kształt sali (bez rzutu obiektu): narożniki do przeciągania, punkt na środku
 * ściany dodaje narożnik, Alt + kliknięcie narożnika go usuwa.
 */

export interface CanvasView { center: () => ScenePoint; fit: () => void }
export type SceneViewMode = 'perspective' | 'top' | 'front' | 'side';
export const SCENE_VIEW_MODES: { mode: SceneViewMode; label: string }[] = [
  { mode: 'perspective', label: '3D' }, { mode: 'top', label: 'Z góry' }, { mode: 'front', label: 'Przód' }, { mode: 'side', label: 'Bok' },
];

interface Props {
  items: SceneItem[];
  catalog: Record<string, SceneCatalogItem>;
  plan: VisualizationPlan | null;
  lines: PlanLines | null;
  parts: string[];
  /** Sala z wymiarów (bez rzutu obiektu). */
  room: SceneRoom | null;
  selectedId: string | null;
  readOnly: boolean;
  viewRef: MutableRefObject<CanvasView | null>;
  onSelect: (id: string | null) => void;
  /** Zmiana elementów: `commit` — koniec przeciągania (zapis i krok cofania). */
  onChange: (items: SceneItem[], commit: boolean) => void;
  /** Ściany sali (odcinki x1, y1, x2, y2) — przyciąganie okien i drzwi. */
  walls: number[];
  /** Edycja kształtu sali bez rzutu (narożniki i łuki). */
  shapeEdit: boolean;
  onRoomChange: (room: SceneRoom, commit: boolean) => void;
  /** Element z palety upuszczony na podłogę w punkcie rzutu. */
  onDrop: (choice: PaletteChoice, at: ScenePoint) => void;
}

interface Camera { target: Vec3; azimuth: number; elevation: number; distance: number; span: number }

type Drag =
  | { mode: 'orbit' | 'pan'; x: number; y: number; moved: boolean }
  | {
    mode: 'move'; id: string; point: Vec3; normal: Vec3; start: Vec3; origin: Vec3; lockZ: boolean; moved: boolean;
    /** Stawiana na stołach (leżała na podłodze albo na powierzchni) / przyciągana do ścian. */
    stack: boolean; wall: boolean;
  }
  | { mode: 'rotate'; id: string; moved: boolean }
  | { mode: 'vertex'; index: number; moved: boolean };

const VIEW_KEY = 'mavinci.visualizations.view';
const FOV = (45 * Math.PI) / 180;
const FAR = 1000;
/** Elementy bez wysokości podstawy (jak pola w panelu elementu). */
const LOCKED_Z = new Set<string>(LOCKED_HEIGHT_KINDS);
const VERTEX_SIZE = 0.4;
/** Uchwyty kształtu sali: narożniki (złote) i środki ścian (białe), jako bryły do rysowania i trafiania. */
function shapeHandles(room: SceneRoom): { vertices: SceneSolid[]; edges: SceneSolid[] } {
  const { outline, arcs } = roomOutline(room);
  const solid = (x: number, y: number, shape: SceneSolid['shape'], size: number, color: string): SceneSolid => ({
    shape, center: [x, y, size / 2], size: [size, size, size], yaw: 0, pitch: 0, color, opacity: 1,
  });
  return {
    vertices: outline.map(([x, y]) => solid(x, y, 'box', VERTEX_SIZE, '#d3bb73')),
    edges: outline.map((_, i) => { const [x, y] = roomEdgeMidpoint(outline, arcs, i); return solid(x, y, 'cylinder', 0.3, '#ffffff'); }),
  };
}
const snap = (value: number, step: number) => Math.round(Math.round(value / step) * step * 1000) / 1000;
const rad = (deg: number) => (deg * Math.PI) / 180;

function readMode(): SceneViewMode {
  try {
    const value = typeof window !== 'undefined' ? window.localStorage.getItem(VIEW_KEY) : null;
    return SCENE_VIEW_MODES.some((m) => m.mode === value) ? (value as SceneViewMode) : 'perspective';
  } catch {
    return 'perspective';
  }
}

/** Kierunek, z którego patrzy kamera w rzutach z boku (stopnie w układzie rzutu): przód — od widowni, bok — z lewej sceny. */
const sideAngle = (mode: SceneViewMode, audience: number) => (mode === 'side' ? audience + 90 : audience);

function cameraMatrices(mode: SceneViewMode, cam: Camera, audience: number, width: number, height: number) {
  const aspect = Math.max(0.1, width / Math.max(1, height));
  const [tx, ty, tz] = cam.target;
  let eye: Vec3;
  let up: Vec3 = [0, 1, 0];
  let proj: Mat4;
  if (mode === 'perspective') {
    const e = rad(cam.elevation);
    const a = rad(cam.azimuth);
    eye = toGl(tx + cam.distance * Math.cos(e) * Math.cos(a), ty + cam.distance * Math.cos(e) * Math.sin(a), tz + cam.distance * Math.sin(e));
    proj = perspective(FOV, aspect, 0.1, Math.max(500, cam.distance * 20));
  } else {
    if (mode === 'top') {
      eye = toGl(tx, ty, tz + FAR);
      up = toGl(0, 1, 0);
    } else {
      const a = rad(sideAngle(mode, audience));
      eye = toGl(tx + Math.cos(a) * FAR, ty + Math.sin(a) * FAR, tz);
    }
    proj = ortho(-cam.span * aspect, cam.span * aspect, -cam.span, cam.span, 1, FAR * 3);
  }
  const view = lookAt(eye, toGl(tx, ty, tz), up);
  return { view, viewProj: multiply(proj, view) };
}

export default function VisualizationCanvas({
  items, catalog, plan, lines, parts, room, selectedId, readOnly, viewRef, onSelect, onChange, walls: wallLines, shapeEdit, onRoomChange, onDrop,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SceneRenderer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<SceneViewMode>(readMode);
  const [walls, setWalls] = useState(true);
  const camera = useRef<Camera>({ target: [0, 0, 0], azimuth: -35, elevation: 38, distance: 30, span: 15 });
  const drag = useRef<Drag | null>(null);
  const frame = useRef<number | null>(null);
  /** Zakres sali, do którego dopasowano widok (nowy zakres — np. wczytane linie rzutu — dopasowuje ponownie). */
  const fitted = useRef<string | null>(null);
  const live = useRef(items);
  live.current = items;
  const liveRoom = useRef(room);
  liveRoom.current = room;
  const editingShape = shapeEdit && !plan && !!room && !readOnly;

  const entryOf = useCallback((item: SceneItem) => (item.equipmentId ? catalog[item.equipmentId]?.catalog ?? null : null), [catalog]);
  const stage = items.find((item) => item.kind === 'stage');
  const audience = stage?.rotation ?? 0;
  const ceiling = sceneCeiling(plan?.parts ?? null, parts, plan ? null : room);
  const venue = useMemo(() => venueMeshes({
    lines, parts: (plan?.parts ?? []).map((p) => ({ name: p.name, outline: p.outline })), chosen: parts, room: plan ? null : room, ceiling,
  }), [lines, plan, parts, room, ceiling]);

  const state = useRef({ mode, audience, size, items, selectedId, entryOf, plan, venue });
  state.current = { mode, audience, size, items, selectedId, entryOf, plan, venue };

  // MARK: Rysowanie

  const draw = useCallback(() => {
    frame.current = null;
    const r = renderer.current;
    const canvas = glCanvas.current;
    const s = state.current;
    if (!r || !canvas || s.size.w < 10 || s.size.h < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const { viewProj } = cameraMatrices(s.mode, camera.current, s.audience, s.size.w, s.size.h);
    r.render(viewProj, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr));
    const ctx = overlay.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s.size.w, s.size.h);
    const toScreen = (x: number, y: number, z: number) => {
      const p = project(viewProj, toGl(x, y, z));
      if (!(p[3] > 0) || p[2] < -1 || p[2] > 1) return null;
      return { x: ((p[0] + 1) / 2) * s.size.w, y: ((1 - p[1]) / 2) * s.size.h };
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(31,35,48,0.35)';
    for (const part of s.plan?.parts ?? []) {
      if (!part.outline.length) continue;
      const cx = part.outline.reduce((sum, p) => sum + p[0], 0) / part.outline.length;
      const cy = part.outline.reduce((sum, p) => sum + p[1], 0) / part.outline.length;
      const at = toScreen(cx, cy, 0);
      if (at) ctx.fillText(part.name.toUpperCase(), at.x, at.y);
    }
    ctx.font = '600 11px system-ui, sans-serif';
    let table = 0;
    for (const item of s.items) {
      if (item.kind !== 'table_round' && item.kind !== 'table_rect') continue;
      table++;
      const at = toScreen(item.x, item.y, TABLE_HEIGHT_M + 0.01);
      if (!at) continue;
      ctx.fillStyle = '#1f2330';
      ctx.fillText(String(table), at.x, at.y);
    }
    const selected = s.items.find((item) => item.id === s.selectedId);
    if (selected) {
      const solids = sceneItemSolids(selected, s.entryOf(selected));
      const top = Math.max(0.2, ...solids.map((solid) => solid.center[2] + solid.size[2] / 2));
      const at = toScreen(selected.x, selected.y, top);
      if (at) {
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(selected.name, at.x + 8, at.y - 10);
        ctx.fillStyle = '#1f2330';
        ctx.fillText(selected.name, at.x + 8, at.y - 10);
      }
    }
  }, []);

  const requestDraw = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    const canvas = glCanvas.current;
    if (!canvas) return;
    try {
      renderer.current = new SceneRenderer(canvas);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Nie udało się uruchomić widoku 3D.');
    }
    const lost = (event: Event) => { event.preventDefault(); setFailed('Widok 3D przestał działać (karta graficzna) — odśwież stronę.'); };
    canvas.addEventListener('webglcontextlost', lost);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: Math.max(200, entry.contentRect.width), h: Math.max(200, entry.contentRect.height) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    for (const canvas of [glCanvas.current, overlay.current]) {
      if (!canvas) continue;
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
    }
    requestDraw();
  }, [size, requestDraw]);

  useEffect(() => {
    renderer.current?.setVenue(venue);
    requestDraw();
  }, [venue, requestDraw]);

  const handles = useMemo(() => (editingShape && room ? shapeHandles(room) : null), [editingShape, room]);

  useEffect(() => {
    const solids = items.flatMap((item) => sceneItemSolids(item, entryOf(item), ceiling).map((solid) => ({ solid, selected: !editingShape && item.id === selectedId })));
    if (handles) solids.push(...[...handles.vertices, ...handles.edges].map((solid) => ({ solid, selected: false })));
    renderer.current?.setSolids(solids);
    requestDraw();
  }, [items, selectedId, entryOf, requestDraw, ceiling, handles, editingShape]);

  useEffect(() => {
    if (renderer.current) renderer.current.showWalls = walls;
    requestDraw();
  }, [walls, requestDraw]);

  // MARK: Widok

  const bounds = useCallback((): [number, number, number, number] => {
    const s = state.current;
    if (s.venue.bounds) return s.venue.bounds;
    if (!s.plan && room) return roomBounds(room);
    if (!s.items.length) return [-10, -10, 10, 10];
    const xs = s.items.map((i) => i.x);
    const ys = s.items.map((i) => i.y);
    return [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3];
  }, [room]);

  const fit = useCallback((target: SceneViewMode = state.current.mode) => {
    const s = state.current;
    const [x0, y0, x1, y1] = bounds();
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const aspect = s.size.w / Math.max(1, s.size.h);
    const cam = camera.current;
    if (target === 'perspective') {
      cam.target = [cx, cy, 0];
      cam.distance = Math.max(x1 - x0, y1 - y0) * 1.05 + 4;
      cam.azimuth = s.audience - 35;
      cam.elevation = 38;
    } else if (target === 'top') {
      cam.target = [cx, cy, 0];
      cam.span = Math.max(y1 - y0, (x1 - x0) / aspect) / 2 * 1.08 + 0.5;
    } else {
      const a = rad(sideAngle(target, s.audience));
      const lateral = [-Math.sin(a), Math.cos(a)];
      const along = [x0, x1].flatMap((x) => [y0, y1].map((y) => x * lateral[0] + y * lateral[1]));
      const width = Math.max(...along) - Math.min(...along);
      cam.target = [cx, cy, ceiling / 2];
      cam.span = Math.max(ceiling / 2 + 0.6, (width / 2 / aspect) * 1.08);
    }
    requestDraw();
  }, [bounds, ceiling, requestDraw]);

  const boundsKey = venue.bounds ? venue.bounds.join(',') : '';
  useEffect(() => {
    if (failed || size.w <= 200 || fitted.current === boundsKey) return;
    const first = fitted.current === null;
    fitted.current = boundsKey;
    // Przy edycji kształtu sali kadr zostaje — przeciągany narożnik nie „ucieka” spod kursora.
    if (editingShape && !first) return;
    fit();
  }, [fit, failed, size.w, boundsKey, editingShape]);

  useEffect(() => {
    viewRef.current = { center: () => ({ x: camera.current.target[0], y: camera.current.target[1] }), fit: () => fit() };
  }, [fit, viewRef]);

  const switchMode = (next: SceneViewMode) => {
    setMode(next);
    try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* bez pamięci widoku */ }
    state.current = { ...state.current, mode: next };
    fit(next);
  };

  // MARK: Wskaźnik

  const ray = (clientX: number, clientY: number) => {
    const canvas = glCanvas.current!;
    const rect = canvas.getBoundingClientRect();
    const s = state.current;
    const { viewProj } = cameraMatrices(s.mode, camera.current, s.audience, s.size.w, s.size.h);
    const inv = invert(viewProj);
    if (!inv) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const near = project(inv, [nx, ny, -1]);
    const far = project(inv, [nx, ny, 1]);
    const origin: Vec3 = [near[0], near[1], near[2]];
    const d: Vec3 = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return { origin, dir: [d[0] / l, d[1] / l, d[2] / l] as Vec3 };
  };

  /** Punkt promienia na płaszczyźnie (układ rzutu). */
  const onPlane = (clientX: number, clientY: number, point: Vec3, normal: Vec3): Vec3 | null => {
    const r = ray(clientX, clientY);
    if (!r) return null;
    const o = fromGl(r.origin);
    const d = fromGl(r.dir);
    const denom = d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];
    if (Math.abs(denom) < 1e-9) return null;
    const t = ((point[0] - o[0]) * normal[0] + (point[1] - o[1]) * normal[1] + (point[2] - o[2]) * normal[2]) / denom;
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  };

  /** Edycja kształtu: narożnik (przeciąganie, Alt — usuń) albo środek ściany (nowy narożnik). */
  const shapeDown = (event: ReactPointerEvent<HTMLCanvasElement>): boolean => {
    const current = liveRoom.current;
    if (!handles || !current || event.button !== 0) return false;
    const r = ray(event.clientX, event.clientY);
    if (!r) return false;
    const nearest = (list: SceneSolid[]) => list.reduce<{ index: number; t: number } | null>((best, solid, index) => {
      const t = raySolid(r.origin, r.dir, solid);
      return t !== null && (!best || t < best.t) ? { index, t } : best;
    }, null);
    const { outline, arcs } = roomOutline(current);
    const vertex = nearest(handles.vertices);
    if (vertex) {
      if (event.altKey) {
        if (outline.length > 3) {
          onRoomChange({ ...current, outline: outline.filter((_, i) => i !== vertex.index), arcs: arcs.filter((_, i) => i !== vertex.index) }, true);
        }
        drag.current = null;
        return true;
      }
      drag.current = { mode: 'vertex', index: vertex.index, moved: false };
      return true;
    }
    const edge = nearest(handles.edges);
    if (edge && outline.length < ROOM_MAX_VERTICES) {
      const a = outline[edge.index];
      const b = outline[(edge.index + 1) % outline.length];
      const mid: [number, number] = [snap((a[0] + b[0]) / 2, 0.05), snap((a[1] + b[1]) / 2, 0.05)];
      const next = [...outline.slice(0, edge.index + 1), mid, ...outline.slice(edge.index + 1)];
      const nextArcs = [...arcs.slice(0, edge.index), 0, 0, ...arcs.slice(edge.index + 1)];
      onRoomChange({ ...current, outline: next, arcs: nextArcs }, false);
      drag.current = { mode: 'vertex', index: edge.index + 1, moved: true };
      return true;
    }
    return false;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (editingShape) {
      if (shapeDown(event)) return;
      const s0 = state.current;
      drag.current = { mode: s0.mode !== 'perspective' || event.button !== 0 || event.shiftKey ? 'pan' : 'orbit', x: event.clientX, y: event.clientY, moved: true };
      return;
    }
    const r = ray(event.clientX, event.clientY);
    const hit = r && event.button === 0 ? pickItem(r.origin, r.dir, live.current, entryOf, ceiling) : null;
    const s = state.current;
    if (hit) {
      onSelect(hit.id);
      const item = live.current.find((i) => i.id === hit.id)!;
      if (readOnly) { drag.current = null; return; }
      if (event.metaKey || event.ctrlKey) {
        drag.current = { mode: 'rotate', id: item.id, moved: false };
        return;
      }
      const at = fromGl(hit.point);
      const horizontal = s.mode === 'perspective' || s.mode === 'top';
      const a = rad(sideAngle(s.mode, s.audience));
      const normal: Vec3 = horizontal ? [0, 0, 1] : [Math.cos(a), Math.sin(a), 0];
      const stackable = horizontal && STACKABLE_KINDS.includes(item.kind)
        && Math.abs(item.z - surfaceTop(item.x, item.y, live.current, item.id)) < 0.01;
      drag.current = {
        mode: 'move', id: item.id, point: at, normal, start: at, origin: [item.x, item.y, item.z],
        lockZ: horizontal || LOCKED_Z.has(item.kind), moved: false, stack: stackable, wall: horizontal && WALL_KINDS.includes(item.kind),
      };
      return;
    }
    const pan = s.mode !== 'perspective' || event.button !== 0 || event.shiftKey;
    drag.current = { mode: pan ? 'pan' : 'orbit', x: event.clientX, y: event.clientY, moved: false };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const s = state.current;
    const cam = camera.current;
    if (d.mode === 'orbit' || d.mode === 'pan') {
      const dx = event.clientX - d.x;
      const dy = event.clientY - d.y;
      d.x = event.clientX;
      d.y = event.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 0) d.moved = true;
      if (d.mode === 'orbit') {
        cam.azimuth -= dx * 0.4;
        cam.elevation = Math.min(89, Math.max(3, cam.elevation + dy * 0.3));
      } else {
        const { view } = cameraMatrices(s.mode, cam, s.audience, s.size.w, s.size.h);
        const k = s.mode === 'perspective' ? (2 * cam.distance * Math.tan(FOV / 2)) / s.size.h : (2 * cam.span) / s.size.h;
        const right = fromGl([view[0], view[4], view[8]]);
        if (s.mode === 'perspective') {
          // Przesuwanie po podłodze: w bok i w głąb.
          const forward = [Math.cos(rad(cam.azimuth + 180)), Math.sin(rad(cam.azimuth + 180))];
          cam.target = [cam.target[0] - right[0] * dx * k + forward[0] * dy * k, cam.target[1] - right[1] * dx * k + forward[1] * dy * k, cam.target[2]];
        } else {
          const up = fromGl([view[1], view[5], view[9]]);
          cam.target = [
            cam.target[0] - right[0] * dx * k + up[0] * dy * k,
            cam.target[1] - right[1] * dx * k + up[1] * dy * k,
            cam.target[2] - right[2] * dx * k + up[2] * dy * k,
          ];
        }
      }
      requestDraw();
      return;
    }
    if (d.mode === 'vertex') {
      const current = liveRoom.current;
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      if (!current || !p) return;
      const step = event.altKey ? 0.001 : 0.05;
      const { outline, arcs } = roomOutline(current);
      outline[d.index] = [snap(p[0], step), snap(p[1], step)];
      d.moved = true;
      onRoomChange({ ...current, outline, arcs }, false);
      return;
    }
    if (d.mode === 'move') {
      const p = onPlane(event.clientX, event.clientY, d.point, d.normal);
      if (!p) return;
      const step = event.altKey ? 0.001 : 0.05;
      let x = snap(d.origin[0] + p[0] - d.start[0], step);
      let y = snap(d.origin[1] + p[1] - d.start[1], step);
      let z = d.lockZ ? d.origin[2] : Math.min(50, Math.max(-5, snap(d.origin[2] + p[2] - d.start[2], step)));
      let rotation: number | null = null;
      const id = d.id;
      if (d.stack) z = surfaceTop(x, y, live.current, id);
      if (d.wall && !event.altKey) {
        const stuck = snapToWall(x, y, wallLines);
        if (stuck) { x = stuck.x; y = stuck.y; rotation = stuck.rotation; }
      }
      d.moved = true;
      onChange(live.current.map((item) => (item.id === id ? { ...item, x, y, z, rotation: rotation ?? item.rotation } : item)), false);
      return;
    }
    if (d.mode !== 'rotate') return;
    const id = d.id;
    const item = live.current.find((i) => i.id === id);
    if (!item) return;
    const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
    if (!p) return;
    const step = event.shiftKey ? 1 : 15;
    const angle = (Math.atan2(p[1] - item.y, p[0] - item.x) * 180) / Math.PI;
    d.moved = true;
    onChange(live.current.map((i) => (i.id === id ? { ...i, rotation: normalizeDegrees(Math.round(angle / step) * step) } : i)), false);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === 'orbit' || d.mode === 'pan') {
      if (!d.moved) onSelect(null);
      return;
    }
    if (d.mode === 'vertex') {
      if (d.moved && liveRoom.current) onRoomChange(liveRoom.current, true);
      return;
    }
    if (d.moved) onChange(live.current, true);
  };

  const onDragOver = (event: ReactDragEvent<HTMLCanvasElement>) => {
    if (readOnly || !event.dataTransfer.types.includes(PALETTE_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onDropItem = (event: ReactDragEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    const raw = event.dataTransfer.getData(PALETTE_MIME);
    if (!raw) return;
    event.preventDefault();
    let choice: PaletteChoice;
    try { choice = JSON.parse(raw) as PaletteChoice; } catch { return; }
    const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
    if (p) onDrop(choice, { x: snap(p[0], 0.05), y: snap(p[1], 0.05) });
  };

  // Kółko / gest: przybliżenie (w rzutach wokół kursora).
  useEffect(() => {
    const el = glCanvas.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const s = state.current;
      const cam = camera.current;
      const factor = Math.exp(event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
      if (s.mode === 'perspective') {
        cam.distance = Math.min(2000, Math.max(1, cam.distance * factor));
      } else {
        const rect = el.getBoundingClientRect();
        const { view } = cameraMatrices(s.mode, cam, s.audience, s.size.w, s.size.h);
        const before = (2 * cam.span) / s.size.h;
        cam.span = Math.min(1000, Math.max(0.5, cam.span * factor));
        const after = (2 * cam.span) / s.size.h;
        const sx = event.clientX - rect.left - rect.width / 2;
        const sy = event.clientY - rect.top - rect.height / 2;
        const right = fromGl([view[0], view[4], view[8]]);
        const up = fromGl([view[1], view[5], view[9]]);
        const k = before - after;
        cam.target = [
          cam.target[0] + right[0] * sx * k - up[0] * sy * k,
          cam.target[1] + right[1] * sx * k - up[1] * sy * k,
          cam.target[2] + right[2] * sx * k - up[2] * sy * k,
        ];
      }
      requestDraw();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [requestDraw]);

  const hint = editingShape
    ? 'Kształt sali: przeciągnij narożnik (złoty) · kliknij punkt na środku ściany — nowy narożnik · Alt + kliknięcie — usuń narożnik. Łuki ścian — w panelu „Sala”.'
    : mode === 'perspective'
    ? 'Element: przeciągnij — przesuń · Cmd/Ctrl — obróć · Alt — bez przyciągania. Tło: obróć widok, Shift / prawy przycisk — przesuń, kółko — przybliż.'
    : mode === 'top'
      ? 'Element: przeciągnij — przesuń · Cmd/Ctrl — obróć · Alt — bez przyciągania. Tło: przesuń widok, kółko — przybliż.'
      : 'Element: przeciągnij — przesuń i zmień wysokość · Cmd/Ctrl — obróć. Tło: przesuń widok, kółko — przybliż.';

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden rounded-lg bg-[#f4f3ee]">
      <canvas
        ref={glCanvas}
        style={{ width: size.w, height: size.h }}
        className="block touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={onDragOver}
        onDrop={onDropItem}
        role="application"
        aria-label="Scena wizualizacji w 3D"
      />
      <canvas ref={overlay} style={{ width: size.w, height: size.h }} className="pointer-events-none absolute left-0 top-0" />
      <div className="absolute left-2 top-2 flex overflow-hidden rounded-lg border border-[#1f2330]/15 bg-white/90 text-xs shadow-sm">
        {SCENE_VIEW_MODES.map((m) => (
          <button key={m.mode} type="button" onClick={() => switchMode(m.mode)}
            className={`px-3 py-1.5 ${mode === m.mode ? 'bg-[#1c1f33] text-[#d3bb73]' : 'text-[#1f2330] hover:bg-[#1f2330]/5'}`}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="absolute right-2 top-2 flex gap-1">
        <button type="button" onClick={() => setWalls((w) => !w)} title={walls ? 'Ukryj ściany' : 'Pokaż ściany'}
          className="flex items-center gap-1 rounded-lg border border-[#1f2330]/15 bg-white/90 px-2 py-1.5 text-xs text-[#1f2330] shadow-sm hover:bg-white">
          {walls ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}Ściany
        </button>
        <button type="button" onClick={() => fit()} title="Cała sala"
          className="rounded-lg border border-[#1f2330]/15 bg-white/90 px-2 py-1.5 text-[#1f2330] shadow-sm hover:bg-white">
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-2 left-2 max-w-[80%] rounded bg-white/85 px-2 py-1 text-[11px] text-[#1f2330]">{hint}</div>
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f4f3ee] p-6 text-center text-sm text-[#1f2330]">{failed}</div>
      )}
    </div>
  );
}
