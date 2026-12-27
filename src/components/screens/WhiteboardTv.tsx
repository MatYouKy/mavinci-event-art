'use client';


import { useCallback, useEffect, useRef } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { whiteboardBackground, whiteboardMerge, type WhiteboardElement } from '@/lib/whiteboards/whiteboardShared';

/*
 * Tablica na ekranie TV (u564): Excalidraw tylko do oglądania (bez narzędzi), na żywo — zmiany i kursory przychodzą kanałem
 * ekranu od osób rysujących (edytor tablicy przekazuje je ekranom pokazującym tę tablicę). Po wejściu ekran prosi o bieżącą
 * scenę („hello”). Widok: taki sam obszar płótna jak u osoby, która ostatnio przybliżyła lub przesunęła tablicę („view”);
 * dopóki nikt nie ruszył widokiem — sam dopasowuje się do zawartości po każdej zmianie.
 */
type View = { x: number; y: number; w: number; h: number };
export default function WhiteboardTv({ board, device, channel, theme = 'dark' }: {
  board: { id: string; title: string; elements: any[]; appState: Record<string, unknown>; files: string[] };
  device: { screenId: string; secret: string };
  channel: RealtimeChannel | null;
  /** Motyw ekranu z ustawień w „Ekrany TV”. */
  theme?: 'dark' | 'light';
}) {
  const api = useRef<any>(null);
  const lib = useRef<any>(null);
  const fitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collaborators = useRef(new Map<string, any>());
  const loaded = useRef(new Set<string>());
  const view = useRef<View | null>(null);
  const frame = useRef<number | null>(null);

  /** Ten sam obszar sceny co u piszącego, dopasowany do proporcji telewizora (cały widoczny, wyśrodkowany). */
  const applyView = useCallback(() => {
    frame.current = null;
    const target = view.current;
    if (!api.current || !target) return;
    const state = api.current.getAppState();
    const width = Number(state.width) || window.innerWidth;
    const height = Number(state.height) || window.innerHeight;
    const zoom = Math.min(30, Math.max(0.1, Math.min(width / target.w, height / target.h)));
    const centerX = target.x + target.w / 2;
    const centerY = target.y + target.h / 2;
    api.current.updateScene({ appState: { zoom: { value: zoom }, scrollX: width / (2 * zoom) - centerX, scrollY: height / (2 * zoom) - centerY } });
  }, []);
  const scheduleView = useCallback(() => {
    if (frame.current == null) frame.current = window.requestAnimationFrame(applyView);
  }, [applyView]);

  useEffect(() => {
    window.addEventListener('resize', scheduleView);
    return () => { window.removeEventListener('resize', scheduleView); if (frame.current != null) window.cancelAnimationFrame(frame.current); };
  }, [scheduleView]);

  useEffect(() => { void import('@excalidraw/excalidraw').then((mod) => { lib.current = mod; }); }, []);

  const fit = useCallback(() => {
    if (view.current) return;
    if (fitTimer.current) clearTimeout(fitTimer.current);
    fitTimer.current = setTimeout(() => {
      try { api.current?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true }); } catch { /* */ }
    }, 700);
  }, []);

  const loadFile = useCallback(async (fileId: string) => {
    if (!api.current || loaded.current.has(fileId)) return;
    loaded.current.add(fileId);
    try {
      const response = await fetch('/bridge/screen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'file', fileId, ...device }) });
      const payload = await response.json();
      if (response.ok && payload.file) api.current?.addFiles([payload.file]);
      else loaded.current.delete(fileId);
    } catch { loaded.current.delete(fileId); }
  }, [device]);

  useEffect(() => {
    if (!channel) return undefined;
    const quiet = () => (lib.current?.CaptureUpdateAction ? { captureUpdate: lib.current.CaptureUpdateAction.NEVER } : { commitToHistory: false });
    channel
      .on('broadcast', { event: 'elements' }, ({ payload }) => {
        if (!api.current || !Array.isArray(payload?.elements)) return;
        const merged = whiteboardMerge(api.current.getSceneElementsIncludingDeleted() as WhiteboardElement[], payload.elements);
        if (merged.changed) { api.current.updateScene({ elements: merged.elements, ...quiet() }); fit(); }
      })
      .on('broadcast', { event: 'view' }, ({ payload }) => {
        const next = { x: Number(payload?.x), y: Number(payload?.y), w: Number(payload?.w), h: Number(payload?.h) };
        if (![next.x, next.y, next.w, next.h].every(Number.isFinite) || next.w <= 0 || next.h <= 0) return;
        if (fitTimer.current) clearTimeout(fitTimer.current);
        view.current = next;
        scheduleView();
      })
      .on('broadcast', { event: 'file' }, ({ payload }) => { if (typeof payload?.fileId === 'string') void loadFile(payload.fileId); })
      .on('broadcast', { event: 'pointer' }, ({ payload }) => {
        if (!api.current || !payload?.from) return;
        const color = typeof payload.color === 'string' ? payload.color : '#d3bb73';
        collaborators.current.set(payload.from, {
          username: payload.name || '', pointer: { x: Number(payload.x) || 0, y: Number(payload.y) || 0, tool: 'pointer' },
          button: payload.button === 'down' ? 'down' : 'up', color: { background: color, stroke: color }, id: payload.from,
        });
        api.current.updateScene({ collaborators: new Map(collaborators.current) });
      });
    // Prośba o bieżącą scenę do osób rysujących (zapis w bazie może być o kilka sekund starszy).
    const hello = setTimeout(() => { void channel.send({ type: 'broadcast', event: 'hello', payload: { from: `tv-${device.screenId}`, boardId: board.id } }); }, 1500);
    return () => clearTimeout(hello);
  }, [channel, device.screenId, board.id, fit, loadFile, scheduleView]);

  return (
    <div className="relative h-full w-full">
      {/* Nazwa tablicy w lewym górnym rogu ekranu. */}
      <div className={`pointer-events-none absolute left-6 top-5 z-10 max-w-[45vw] truncate rounded-2xl px-5 py-2.5 text-3xl font-light shadow-lg backdrop-blur ${theme === 'light' ? 'bg-white/85 text-[#1c1f33]' : 'bg-[#1c1f33]/85 text-[#e5e4e2]'}`}>
        {board.title}
      </div>
      <style>{'.excalidraw .App-menu, .excalidraw .layer-ui__wrapper__footer, .excalidraw .welcome-screen-center { display: none !important; }'}</style>
      <Excalidraw
        excalidrawAPI={(instance: any) => {
          api.current = instance;
          for (const fileId of board.files) void loadFile(fileId);
          fit();
        }}
        initialData={{ elements: board.elements as any, appState: { viewBackgroundColor: whiteboardBackground(board.appState.viewBackgroundColor), theme }, scrollToContent: true }}
        viewModeEnabled
        zenModeEnabled
        theme={theme}
        langCode="pl-PL"
        UIOptions={{ canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, export: false, loadScene: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: false } }}
      />
    </div>
  );
}
