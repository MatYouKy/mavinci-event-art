'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowLeft, ArrowLeftRight, ArrowRight, BookOpen, Crosshair, GitFork, Ungroup, CalendarDays, CheckSquare, Cloud, CloudOff, ListChecks, Loader2, Lock, Magnet, Moon, PartyPopper, Sun, Users } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import '@excalidraw/excalidraw/index.css';
import { supabase } from '@/lib/supabase/browser';
import {
  WHITEBOARD_TOPIC, whiteboardMerge, whiteboardOrder, whiteboardSanitizeElement, whiteboardSelectionText, type WhiteboardDetail, type WhiteboardElement, WHITEBOARD_THEME_KEY, whiteboardBackground, type WhiteboardTheme } from '@/lib/whiteboards/whiteboardShared';
import { formatWhen, loadWhiteboard, whiteboardGet, whiteboardPost } from './whiteboardApi';
import TaskFormModal, { type TaskFormValues } from '@/components/crm/tasks/TaskFormModal';
import { tasksBridge } from '@/lib/CRM/tasks/tasksBridgeClient';
import { WhiteboardShapeTasks } from './WhiteboardShapeTasks';
import { WhiteboardMembers } from './WhiteboardMembers';
import { BINDABLE_SHAPES, DECISION_PAIRS, cursorLabel, alignInGroup, orderDecisionArrows, arrowBetween, commonGroup, orderShapes, shapeTaskIds, taskListText, type ArrowMode, type GroupAlign, type ShapeTask } from '@/lib/whiteboards/whiteboardShapes';
import { SCREEN_TOPIC } from '@/lib/screens/screenShared';
import { screensForBoard } from '@/components/screens/screensApi';
import { ShowOnScreenButton } from '@/components/screens/ShowOnScreenButton';

/*
 * Edytor tablicy (u562): Excalidraw + praca na żywo przez prywatny kanał Realtime `whiteboard:<id>`.
 * - zmiany elementów: każde urządzenie wysyła elementy o zmienionej wersji (paczki ~60 ms), odbiorca scala po wersji
 *   (`whiteboardMerge`) — rysowanie z kilku komputerów i tabletu naraz bez nadpisywania;
 * - nowa osoba na tablicy: wczytuje zapis z bazy i prosi o bieżącą scenę („hello”) — odpowiada jedna osoba (najmniejszy klucz);
 * - kursory i obecność: `onPointerUpdate` → „pointer”, obecność kanału → lista osób w nagłówku;
 * - obrazy: wklejony obraz trafia do bazy (`file`), pozostali pobierają go po komunikacie „file”;
 * - zapis: co ok. 1,5 s po zmianie (najdalej 8 s) całej sceny — serwer scala po wersji, więc kolejność zapisów nie ma znaczenia.
 * Zadanie z karteczki: tekst zaznaczonych elementów → zadanie w CRM (przy tablicy eventu — zadanie eventu), link na elemencie.
 */

const Excalidraw = dynamic(async () => (await import('@excalidraw/excalidraw')).Excalidraw, {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-[#e5e4e2]/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Ładowanie tablicy…</div>,
});

const COLORS = ['#d3bb73', '#4dabf7', '#ff8787', '#69db7c', '#da77f2', '#ffa94d', '#3bc9db', '#f783ac'];
const colorFor = (key: string) => COLORS[Math.abs([...key].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) | 0, 7)) % COLORS.length];
const MAX_MESSAGE_CHARS = 180_000;

/** Spotkanie/event tablicy w nagłówku — w CRM link (nowa karta), w aplikacji sam napis. */
function Chip({ href, children }: { href: string | null; children: React.ReactNode }) {
  const className = 'hidden items-center gap-1.5 rounded-full border border-[#d3bb73]/20 px-2.5 py-1 text-xs text-[#e5e4e2]/70 md:inline-flex';
  return href
    ? <Link href={href} target="_blank" className={`${className} hover:text-[#d3bb73]`}>{children}</Link>
    : <span className={className}>{children}</span>;
}

type Peer = { key: string; employeeId: string; name: string; client: string; color: string };
type SaveState = 'saved' | 'saving' | 'dirty' | 'error' | 'offline';

/** Elementy w paczkach do ~180 kB JSON (limit wiadomości kanału). */
function chunks(elements: WhiteboardElement[]): WhiteboardElement[][] {
  const out: WhiteboardElement[][] = [];
  let current: WhiteboardElement[] = [];
  let size = 0;
  for (const element of elements) {
    const length = JSON.stringify(element).length;
    if (current.length && size + length > MAX_MESSAGE_CHARS) { out.push(current); current = []; size = 0; }
    current.push(element);
    size += length;
  }
  if (current.length) out.push(current);
  return out;
}

export function WhiteboardEditor({ boardId, embedded = false, client = 'web' }: {
  boardId: string;
  /** W aplikacji (WebView/okno Maca) — bez linku powrotu do listy CRM. */
  embedded?: boolean;
  client?: 'web' | 'tablet' | 'mac';
}) {
  const [theme, setTheme] = useState<WhiteboardTheme>(() => {
    try { return typeof window !== 'undefined' && window.localStorage.getItem(WHITEBOARD_THEME_KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  });
  const toggleTheme = () => setTheme((current) => {
    const next: WhiteboardTheme = current === 'dark' ? 'light' : 'dark';
    try { window.localStorage.setItem(WHITEBOARD_THEME_KEY, next); } catch { /* bez zapamiętania */ }
    return next;
  });
  const [board, setBoard] = useState<WhiteboardDetail | null>(null);
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [peers, setPeers] = useState<Peer[]>([]);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [live, setLive] = useState(false);
  const [selectionText, setSelectionText] = useState('');
  const [taskOpen, setTaskOpen] = useState(false);
  // Zaznaczone kształty (u565): lista zadań w kształcie (1 kształt) i strzałki między nimi (2+).
  const [selectedShapes, setSelectedShapes] = useState<string[]>([]);
  const [shapeTasksFor, setShapeTasksFor] = useState<{ shapeId: string; taskIds: string[] } | null>(null);
  const [snapping, setSnapping] = useState(true);
  // Podgląd (u569): edytuje tylko administrator; dodani pracownicy oglądają tablicę na żywo, bez zmian.
  const readOnly = board?.canEdit === false;
  const readOnlyRef = useRef(false);
  readOnlyRef.current = readOnly;
  const [membersOpen, setMembersOpen] = useState(false);
  // Pasek przy zaznaczeniu (nad uchwytem obrotu): lista zadań / strzałki — pozycja w pikselach płótna.
  const [floating, setFloating] = useState<{ left: number; top: number } | null>(null);
  // Przycisk „Lista zadań” w lewym panelu właściwości Excalidraw (pod przezroczystością); gdy panelu nie ma
  // (np. układ tabletu) — w pasku przy zaznaczeniu.
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [panelHost, setPanelHost] = useState<HTMLElement | null>(null);
  // Zaznaczona grupa (wspólna grupa wszystkich zaznaczonych elementów): rozgrupowanie i wyrównanie elementów w grupie.
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const refreshScreensRef = useRef<() => Promise<void>>(async () => undefined);

  const api = useRef<any>(null);
  const excalidrawLib = useRef<any>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const myKey = useMemo(() => `${client}-${Math.random().toString(36).slice(2, 10)}`, [client]);
  const sentVersions = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, WhiteboardElement>());
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstDirtyAt = useRef(0);
  const knownFiles = useRef(new Set<string>());
  const collaborators = useRef(new Map<string, any>());
  const lastPointer = useRef(0);
  const peersRef = useRef<Peer[]>([]);
  // Ekrany TV pokazujące tę tablicę (u564): zmiany i kursory idą też na ich kanały.
  const screenChannels = useRef(new Map<string, RealtimeChannel>());

  useEffect(() => {
    void import('@excalidraw/excalidraw').then((mod) => { excalidrawLib.current = mod; });
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadWhiteboard(boardId).then(({ board: loaded, me: who }) => {
      if (cancelled) return;
      loaded.scene.elements = whiteboardOrder(loaded.scene.elements.map(whiteboardSanitizeElement));
      for (const element of loaded.scene.elements) sentVersions.current.set(element.id, Number(element.version) || 0);
      for (const fileId of loaded.files) knownFiles.current.add(fileId);
      setBoard(loaded);
      setTitle(loaded.title);
      setMe(who);
    }).catch((cause: Error) => { if (!cancelled) setError(cause.message); });
    return () => { cancelled = true; };
  }, [boardId]);

  const scene = (): WhiteboardElement[] => (api.current ? api.current.getSceneElementsIncludingDeleted() as WhiteboardElement[] : []);
  const quiet = () => {
    const action = excalidrawLib.current?.CaptureUpdateAction;
    return action ? { captureUpdate: action.NEVER } : { commitToHistory: false };
  };

  /** Nowa wersja elementu (scalanie po wersji u innych osób i w bazie). */
  const bump = (element: any, patch: Record<string, unknown>) => ({
    ...element, ...patch, version: (Number(element.version) || 0) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now(),
  });

  /*
   * Lista zadań w kształcie (u565): kształt trzyma identyfikatory zadań (`customData.mavinciTasks`) i element tekstu listy
   * (`mavinciTaskText`) — tekst jest w grupie z kształtem (przesuwają się razem), wewnątrz kształtu albo pod nim, gdy kształt
   * ma już swój podpis. Kształt rośnie, gdy lista się nie mieści.
   */
  const writeShapeTasks = (shapeId: string, tasks: ShapeTask[], silent = false) => {
    const lib = excalidrawLib.current;
    if (!api.current || !lib?.convertToExcalidrawElements) return;
    const elements = scene() as any[];
    const shape = elements.find((element) => element.id === shapeId && !element.isDeleted);
    if (!shape) return;
    const textId = typeof shape.customData?.mavinciTaskText === 'string' ? shape.customData.mavinciTaskText : null;
    const current = textId ? elements.find((element) => element.id === textId && !element.isDeleted) : null;
    const text = taskListText(tasks);
    const changes = new Map<string, any>();
    let added: any = null;
    let groups: string[] = Array.isArray(shape.groupIds) ? shape.groupIds : [];
    const customData = { ...(shape.customData || {}), mavinciTasks: tasks.map((task) => task.id) };
    if (!text) {
      if (current) changes.set(current.id, bump(current, { isDeleted: true }));
      delete customData.mavinciTaskText;
      changes.set(shape.id, bump(shape, { customData }));
    } else {
      if (!current) groups = [`tasks-${Math.random().toString(36).slice(2, 10)}`, ...groups];
      const labelled = Array.isArray(shape.boundElements) && shape.boundElements.some((bound: any) => bound?.type === 'text');
      const [fresh] = lib.convertToExcalidrawElements([{
        type: 'text', text, x: 0, y: 0, fontSize: 16, fontFamily: lib.FONT_FAMILY?.Nunito ?? 2,
        strokeColor: shape.strokeColor || '#1e1e1e', textAlign: 'left', verticalAlign: 'top',
      }]);
      const x = current ? current.x : labelled ? shape.x : shape.x + 14;
      const y = current ? current.y : labelled ? shape.y + shape.height + 12 : shape.y + 14;
      const textElement = {
        ...fresh, id: current?.id ?? fresh.id, x, y, groupIds: current?.groupIds ?? groups,
        version: current ? (Number(current.version) || 0) + 1 : fresh.version, customData: { mavinciTaskListFor: shape.id },
      };
      customData.mavinciTaskText = textElement.id;
      const patch: Record<string, unknown> = { customData, groupIds: current ? shape.groupIds : groups };
      if (!labelled) {
        patch.width = Math.max(shape.width, textElement.x - shape.x + textElement.width + 14);
        patch.height = Math.max(shape.height, textElement.y - shape.y + textElement.height + 14);
      }
      changes.set(shape.id, bump(shape, patch));
      if (current) changes.set(current.id, textElement); else added = textElement;
    }
    const next = elements.map((element) => changes.get(element.id) ?? element);
    if (added) next.push(added);
    api.current.updateScene({ elements: next, ...(silent ? quiet() : {}) });
  };

  /*
   * Decyzja (u568): podpisy wyjść z rombu — „Tak / Nie”, „Prawda / Fałsz”… Istniejące wyjścia (strzałki zaczynające się
   * w rombie) dostają podpisy (pierwszy: strzałka najbardziej w prawo); brakujące tworzymy: w prawo i w dół.
   */
  const labelDecision = (diamondId: string, [yes, no]: [string, string]) => {
    const lib = excalidrawLib.current;
    if (!api.current || !lib?.convertToExcalidrawElements) return;
    const elements = scene() as any[];
    const diamond = elements.find((element) => element.id === diamondId && !element.isDeleted);
    if (!diamond) return;
    const appState = api.current.getAppState();
    const font = lib.FONT_FAMILY?.Nunito ?? 2;
    const changes = new Map<string, any>();
    const added: any[] = [];
    const outgoing = orderDecisionArrows(elements.filter((element) => element.type === 'arrow' && !element.isDeleted && element.startBinding?.elementId === diamond.id));
    // Brakujące wyjścia: „tak” w prawo z prawego wierzchołka, „nie” w dół z dolnego.
    const make = (kind: 'yes' | 'no') => {
      const start = kind === 'yes' ? { x: diamond.x + diamond.width + 8, y: diamond.y + diamond.height / 2 } : { x: diamond.x + diamond.width / 2, y: diamond.y + diamond.height + 8 };
      const [dx, dy] = kind === 'yes' ? [150, 0] : [0, 120];
      const [fresh] = lib.convertToExcalidrawElements([{ type: 'arrow', x: start.x, y: start.y, width: Math.abs(dx), height: Math.abs(dy),
        strokeColor: appState.currentItemStrokeColor, strokeWidth: appState.currentItemStrokeWidth, roughness: appState.currentItemRoughness }]);
      const arrow = { ...fresh, points: [[0, 0], [dx, dy]], width: Math.abs(dx), height: Math.abs(dy), startArrowhead: null, endArrowhead: 'arrow',
        startBinding: { elementId: diamond.id, focus: 0, gap: 8 }, endBinding: null };
      added.push(arrow);
      return arrow;
    };
    const arrows = [outgoing[0] ?? make('yes'), outgoing[1] ?? make('no')];
    if (added.length) {
      changes.set(diamond.id, bump(diamond, { boundElements: [...(Array.isArray(diamond.boundElements) ? diamond.boundElements : []), ...added.map((arrow) => ({ id: arrow.id, type: 'arrow' }))] }));
    }
    arrows.forEach((arrow, index) => {
      const text = index === 0 ? yes : no;
      const points = arrow.points?.length ? arrow.points : [[0, 0], [0, 0]];
      const last = points[points.length - 1];
      const mid = { x: arrow.x + (points[0][0] + last[0]) / 2, y: arrow.y + (points[0][1] + last[1]) / 2 };
      const boundTextId = (Array.isArray(arrow.boundElements) ? arrow.boundElements : []).find((bound: any) => bound?.type === 'text')?.id;
      const current = boundTextId ? elements.find((element) => element.id === boundTextId && !element.isDeleted) : null;
      const [fresh] = lib.convertToExcalidrawElements([{ type: 'text', text, x: 0, y: 0, fontSize: 16, fontFamily: font,
        strokeColor: arrow.strokeColor || '#1e1e1e', textAlign: 'center', verticalAlign: 'middle' }]);
      const label = {
        ...fresh, id: current?.id ?? fresh.id, containerId: arrow.id, x: mid.x - fresh.width / 2, y: mid.y - fresh.height / 2,
        version: current ? (Number(current.version) || 0) + 1 : fresh.version, originalText: text,
      };
      if (current) changes.set(current.id, label); else {
        added.push(label);
        const base = changes.get(arrow.id) ?? added.find((item) => item.id === arrow.id) ?? arrow;
        const withLabel = { ...base, boundElements: [...(Array.isArray(base.boundElements) ? base.boundElements : []), { id: label.id, type: 'text' }] };
        const addedIndex = added.findIndex((item) => item.id === arrow.id);
        if (addedIndex >= 0) added[addedIndex] = withLabel; else changes.set(arrow.id, bump(arrow, { boundElements: withLabel.boundElements }));
      }
    });
    api.current.updateScene({ elements: [...elements.map((element) => changes.get(element.id) ?? element), ...added] });
  };

  /** Wyjścia rombu: strzałki zaczynające się w rombie i ich podpisy (do przestawiania kierunku). */
  const decisionExits = (diamondId: string) => {
    const elements = scene() as any[];
    return elements.filter((element) => element.type === 'arrow' && !element.isDeleted && element.startBinding?.elementId === diamondId).map((arrow) => {
      const textId = (Array.isArray(arrow.boundElements) ? arrow.boundElements : []).find((bound: any) => bound?.type === 'text')?.id;
      const text = textId ? elements.find((element) => element.id === textId && !element.isDeleted) : null;
      return { id: String(arrow.id), label: text?.text ? String(text.text) : 'Wyjście' };
    });
  };

  /**
   * Przestawienie wyjścia rombu (u568): strzałka zaczyna się w wybranym wierzchołku (góra, lewo, prawo, dół). Gdy jej koniec
   * jest przyklejony do kształtu, koniec zostaje; inaczej strzałka idzie 150 px w tę stronę. Podpis — na środku strzałki.
   */
  const moveDecisionExit = (diamondId: string, arrowId: string, direction: 'up' | 'down' | 'left' | 'right') => {
    if (!api.current) return;
    const elements = scene() as any[];
    const diamond = elements.find((element) => element.id === diamondId && !element.isDeleted);
    const arrow = elements.find((element) => element.id === arrowId && !element.isDeleted);
    if (!diamond || !arrow) return;
    const cx = diamond.x + diamond.width / 2;
    const cy = diamond.y + diamond.height / 2;
    const start = direction === 'up' ? { x: cx, y: diamond.y - 8 } : direction === 'down' ? { x: cx, y: diamond.y + diamond.height + 8 }
      : direction === 'left' ? { x: diamond.x - 8, y: cy } : { x: diamond.x + diamond.width + 8, y: cy };
    const points = arrow.points?.length ? arrow.points : [[0, 0], [0, 0]];
    const last = points[points.length - 1];
    const step = { up: [0, -150], down: [0, 150], left: [-150, 0], right: [150, 0] }[direction];
    const end = arrow.endBinding ? { x: arrow.x + last[0], y: arrow.y + last[1] } : { x: start.x + step[0], y: start.y + step[1] };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const changes = new Map<string, any>();
    changes.set(arrow.id, bump(arrow, {
      x: start.x, y: start.y, points: [[0, 0], [dx, dy]], width: Math.abs(dx), height: Math.abs(dy),
      startBinding: { elementId: diamond.id, focus: 0, gap: 8 },
    }));
    const textId = (Array.isArray(arrow.boundElements) ? arrow.boundElements : []).find((bound: any) => bound?.type === 'text')?.id;
    const text = textId ? elements.find((element) => element.id === textId && !element.isDeleted) : null;
    if (text) changes.set(text.id, bump(text, { x: start.x + dx / 2 - text.width / 2, y: start.y + dy / 2 - text.height / 2 }));
    api.current.updateScene({ elements: elements.map((element) => changes.get(element.id) ?? element) });
  };

  /**
   * Legenda Mavinci (u568): ramka w lewym górnym rogu widoku — znaczenie kształtów, linii i kolorów (zasady schematów
   * w firmie). Elementy w jednej grupie; gdy legenda już jest na tablicy — widok przesuwa się do niej.
   */
  const insertLegend = () => {
    const lib = excalidrawLib.current;
    if (!api.current || !lib?.convertToExcalidrawElements) return;
    const elements = scene() as any[];
    const existing = elements.filter((element) => !element.isDeleted && element.customData?.mavinciLegend);
    if (existing.length) {
      api.current.scrollToContent(existing, { fitToViewport: true, viewportZoomFactor: 0.6, animate: true });
      return;
    }
    const appState = api.current.getAppState();
    const zoom = Number(appState.zoom?.value) || 1;
    const x0 = -Number(appState.scrollX || 0) + 40 / zoom;
    const y0 = -Number(appState.scrollY || 0) + 40 / zoom;
    const font = lib.FONT_FAMILY?.Nunito ?? 2;
    const ink = '#1e1e1e';
    const text = (value: string, x: number, y: number, size = 16) => ({ type: 'text', text: value, x, y, fontSize: size, fontFamily: font, strokeColor: ink });
    const rows: any[] = [
      { type: 'rectangle', x: x0, y: y0, width: 460, height: 520, strokeColor: '#868e96', backgroundColor: 'transparent', strokeStyle: 'dashed', roundness: { type: 3 } },
      text('Legenda Mavinci', x0 + 20, y0 + 16, 24),
      { type: 'ellipse', x: x0 + 20, y: y0 + 66, width: 80, height: 44, strokeColor: ink },
      text('Start / koniec procesu', x0 + 120, y0 + 78),
      { type: 'rectangle', x: x0 + 20, y: y0 + 126, width: 80, height: 44, strokeColor: ink, roundness: { type: 3 } },
      text('Krok — czasownik: „Wyślij ofertę”', x0 + 120, y0 + 138),
      { type: 'diamond', x: x0 + 20, y: y0 + 184, width: 80, height: 60, strokeColor: ink },
      text('Decyzja — pytanie? Wyjścia: Tak / Nie', x0 + 120, y0 + 204),
      { type: 'arrow', x: x0 + 20, y: y0 + 280, width: 80, height: 0, points: [[0, 0], [80, 0]], strokeColor: ink, endArrowhead: 'arrow' },
      text('Kolejność kroków', x0 + 120, y0 + 270),
      { type: 'arrow', x: x0 + 20, y: y0 + 322, width: 80, height: 0, points: [[0, 0], [80, 0]], strokeColor: ink, strokeStyle: 'dashed', endArrowhead: 'arrow' },
      text('Informacja / zależność (nie krok)', x0 + 120, y0 + 312),
      text('Kolory', x0 + 20, y0 + 358, 18),
      ...([['#d3bb73', 'Klient'], ['#868e96', 'Nasze kroki'], ['#ff8787', 'Ryzyko / problem'], ['#69db7c', 'Zrobione']] as const).flatMap(([color, label], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const x = x0 + 20 + col * 210;
        const y = y0 + 392 + row * 44;
        return [
          { type: 'rectangle', x, y, width: 34, height: 26, strokeColor: color, backgroundColor: color, fillStyle: 'solid', roundness: { type: 3 } },
          text(label, x + 46, y + 2),
        ];
      }),
      text('Kierunek: od lewej do prawej · tory = role', x0 + 20, y0 + 484, 14),
    ];
    const group = `legend-${Math.random().toString(36).slice(2, 10)}`;
    const created = (lib.convertToExcalidrawElements(rows) as any[]).map((element) => ({
      ...element, groupIds: [group], customData: { ...(element.customData || {}), mavinciLegend: true },
    }));
    api.current.updateScene({ elements: [...elements, ...created] });
  };

  /** Strzałki między zaznaczonymi kształtami (od lewej do prawej albo z góry na dół), przyklejone do kształtów. */
  const connectShapes = (mode: ArrowMode) => {
    const lib = excalidrawLib.current;
    if (!api.current || !lib?.convertToExcalidrawElements) return;
    const elements = scene() as any[];
    const appState = api.current.getAppState();
    const chosen = orderShapes(elements.filter((element) => selectedShapes.includes(element.id) && !element.isDeleted));
    if (chosen.length < 2) return;
    const changes = new Map<string, any>();
    const arrows: any[] = [];
    for (let index = 0; index < chosen.length - 1; index += 1) {
      const from = changes.get(chosen[index].id) ?? chosen[index];
      const to = changes.get(chosen[index + 1].id) ?? chosen[index + 1];
      const line = arrowBetween(from, to, mode);
      const [fresh] = lib.convertToExcalidrawElements([{
        type: 'arrow', x: line.x, y: line.y, width: Math.abs(line.dx), height: Math.abs(line.dy),
        strokeColor: appState.currentItemStrokeColor, strokeWidth: appState.currentItemStrokeWidth, roughness: appState.currentItemRoughness,
      }]);
      const arrow = {
        ...fresh, points: [[0, 0], [line.dx, line.dy]], width: Math.abs(line.dx), height: Math.abs(line.dy),
        startArrowhead: line.startArrowhead, endArrowhead: line.endArrowhead,
        startBinding: { elementId: from.id, focus: 0, gap: 8 }, endBinding: { elementId: to.id, focus: 0, gap: 8 },
      };
      arrows.push(arrow);
      for (const shape of [from, to]) {
        changes.set(shape.id, bump(shape, { boundElements: [...(Array.isArray(shape.boundElements) ? shape.boundElements : []), { id: arrow.id, type: 'arrow' }] }));
      }
    }
    api.current.updateScene({ elements: [...elements.map((element) => changes.get(element.id) ?? element), ...arrows] });
  };

  /** Elementy zaznaczonej grupy (bez usuniętych). */
  const groupMembers = (groupId: string) => (scene() as any[]).filter((element) => !element.isDeleted && Array.isArray(element.groupIds) && element.groupIds.includes(groupId));

  /** Wyrównanie elementów w grupie do największego kształtu (napis do karo itd.); tekst w kształcie idzie za kształtem. */
  const alignGroup = (mode: GroupAlign) => {
    if (!api.current || !selectedGroup) return;
    const members = groupMembers(selectedGroup);
    const moves = alignInGroup(members, mode);
    if (!moves.size) return;
    const elements = scene() as any[];
    const shift = (element: any) => moves.get(element.id) ?? (element.containerId ? moves.get(element.containerId) : undefined);
    api.current.updateScene({
      elements: elements.map((element) => {
        const move = shift(element);
        return move ? bump(element, { x: element.x + move.dx, y: element.y + move.dy }) : element;
      }),
    });
  };

  /** Rozgrupowanie (jak Ctrl/Cmd+Shift+G): zdejmuje zaznaczoną grupę z elementów, zaznaczenie zostaje na elementach. */
  const ungroupSelection = () => {
    if (!api.current || !selectedGroup) return;
    const groupId = selectedGroup;
    const elements = scene() as any[];
    const members = new Set(groupMembers(groupId).map((element) => element.id));
    api.current.updateScene({
      elements: elements.map((element) => (members.has(element.id)
        ? bump(element, { groupIds: element.groupIds.filter((id: string) => id !== groupId) })
        : element)),
      appState: { selectedGroupIds: {}, selectedElementIds: Object.fromEntries(Array.from(members).map((id) => [id, true])) },
    });
  };

  /** Zadania na tablicy (stan, osoby) → teksty list w kształtach; zapisuje jedna osoba (prowadząca), reszta tylko widzi. */
  const syncShapeTasks = async () => {
    if (!api.current || !channel.current || readOnlyRef.current) return;
    const keys = Object.keys(channel.current.presenceState() || {});
    if ([myKey, ...keys].sort()[0] !== myKey) return;
    const shapes = (scene() as any[]).filter((element) => !element.isDeleted && shapeTaskIds(element).length);
    if (!shapes.length) return;
    const ids = Array.from(new Set(shapes.flatMap((shape) => shapeTaskIds(shape))));
    try {
      const { tasks } = await whiteboardGet<{ tasks: ShapeTask[] }>('tasks', { ids: ids.join(',') });
      const byId = new Map(tasks.map((task) => [task.id, task]));
      for (const shape of shapes) {
        const list = shapeTaskIds(shape).map((id) => byId.get(id)).filter((task): task is ShapeTask => Boolean(task));
        const latest = (scene() as any[]).find((element) => element.id === shape.id);
        const textEl = (scene() as any[]).find((element) => element.id === latest?.customData?.mavinciTaskText && !element.isDeleted);
        const text = taskListText(list);
        if ((textEl?.text ?? '') !== text || list.length !== shapeTaskIds(latest).length) writeShapeTasks(shape.id, list, true);
      }
    } catch { /* następna próba za chwilę */ }
  };
  const syncRef = useRef(syncShapeTasks);
  syncRef.current = syncShapeTasks;

  /** Zdalne elementy → scena (bez historii cofania i bez odsyłania z powrotem). */
  const applyRemote = useCallback((remote: WhiteboardElement[]) => {
    if (!api.current || !remote.length) return;
    const merged = whiteboardMerge(scene(), remote);
    if (!merged.changed) return;
    for (const element of remote) {
      const version = Number(element.version) || 0;
      if (version >= (sentVersions.current.get(element.id) || 0)) sentVersions.current.set(element.id, version);
    }
    api.current.updateScene({ elements: merged.elements, ...quiet() });
    // Bez echa (u573): co Excalidraw poprawił sam w odpowiedzi na zdalną zmianę (np. klucz kolejności, wersja +1),
    // nie wraca do nadawcy jako „nowa” zmiana — inaczej dwie kopie tablicy przerzucają się elementem bez końca.
    const touched = new Set(remote.map((element) => element.id));
    for (const element of scene()) {
      if (!touched.has(element.id)) continue;
      const version = Number(element.version) || 0;
      sentVersions.current.set(element.id, version);
      if ((Number(pending.current.get(element.id)?.version) || 0) <= version) pending.current.delete(element.id);
    }
  }, []);

  const loadFile = useCallback(async (fileId: string) => {
    if (!api.current || knownFiles.current.has(`loaded:${fileId}`)) return;
    knownFiles.current.add(`loaded:${fileId}`);
    knownFiles.current.add(fileId);
    try {
      const { file } = await whiteboardGet<{ file: { id: string; mimeType: string; dataURL: string; created: number } }>('file', { id: boardId, fileId });
      api.current?.addFiles([{ id: file.id, mimeType: file.mimeType, dataURL: file.dataURL, created: file.created }]);
    } catch {
      knownFiles.current.delete(`loaded:${fileId}`);
    }
  }, [boardId]);

  const save = useCallback(async () => {
    if (!api.current) return;
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    firstDirtyAt.current = 0;
    setSaveState('saving');
    try {
      const appState = api.current.getAppState();
      await whiteboardPost('save', { id: boardId, elements: scene(), appState: { viewBackgroundColor: appState.viewBackgroundColor, gridSize: appState.gridSize ?? null } });
      setSaveState((current) => (current === 'saving' ? 'saved' : current));
    } catch {
      setSaveState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      saveTimer.current = setTimeout(() => void save(), 5000);
    }
  }, [boardId]);

  const scheduleSave = useCallback(() => {
    setSaveState('dirty');
    const now = Date.now();
    if (!firstDirtyAt.current) firstDirtyAt.current = now;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const wait = now - firstDirtyAt.current > 8000 ? 0 : 1500;
    saveTimer.current = setTimeout(() => void save(), wait);
  }, [save]);

  const toScreens = (event: string, payload: Record<string, unknown>) => {
    for (const screenChannel of screenChannels.current.values()) void screenChannel.send({ type: 'broadcast', event, payload });
  };

  /*
   * Widok dla ekranów TV: obszar płótna widoczny u tej osoby (współrzędne sceny). Ekran pokazuje ten sam obszar —
   * przybliżenie i przesunięcie u piszącego przenosi się na telewizor; prowadzi osoba, która ostatnio ruszyła widokiem.
   */
  const lastView = useRef('');
  const viewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentView = (appState: any) => {
    const zoom = Number(appState?.zoom?.value) || 1;
    const width = Number(appState?.width) || 0;
    const height = Number(appState?.height) || 0;
    if (!width || !height) return null;
    return { x: -Number(appState.scrollX || 0), y: -Number(appState.scrollY || 0), w: width / zoom, h: height / zoom };
  };
  const sendView = (force = false) => {
    if (!api.current || !screenChannels.current.size) return;
    const view = currentView(api.current.getAppState());
    if (!view) return;
    const key = [view.x, view.y, view.w, view.h].map((value) => Math.round(value)).join(':');
    if (!force && key === lastView.current) return;
    lastView.current = key;
    toScreens('view', { from: myKey, ...view });
  };

  /** Czy ta osoba odpowiada na prośbę o scenę (najmniejszy klucz obecności na tablicy). */
  const leader = () => {
    const keys = Object.keys(channel.current?.presenceState() || {});
    return [myKey, ...keys].sort()[0] === myKey;
  };

  const flush = useCallback(() => {
    sendTimer.current = null;
    const elements = Array.from(pending.current.values());
    pending.current.clear();
    if (!elements.length || !channel.current) return;
    for (const part of chunks(elements)) {
      void channel.current.send({ type: 'broadcast', event: 'elements', payload: { from: myKey, elements: part } });
      toScreens('elements', { from: myKey, elements: part });
    }
  }, [myKey]);

  // Kanał na żywo (raz na tablicę — zmiana nazwy nie łączy kanału od nowa).
  const loadedId = board?.id ?? null;
  const meId = me?.id ?? null;
  const meName = me?.name ?? '';
  useEffect(() => {
    if (!loadedId || !meId) return undefined;
    const topic = supabase.channel(WHITEBOARD_TOPIC(loadedId), { config: { private: true, broadcast: { self: false }, presence: { key: myKey } } });
    channel.current = topic;
    const otherKeys = () => Object.keys(topic.presenceState()).filter((key) => key !== myKey);
    topic
      .on('broadcast', { event: 'elements' }, ({ payload }) => applyRemote(Array.isArray(payload?.elements) ? payload.elements : []))
      .on('broadcast', { event: 'hello' }, ({ payload }) => {
        // Odpowiada jedna osoba: najmniejszy klucz obecności poza nowym gościem.
        const candidates = [myKey, ...otherKeys()].filter((key) => key !== payload?.from).sort();
        if (candidates[0] !== myKey || !api.current) return;
        for (const part of chunks(scene())) void topic.send({ type: 'broadcast', event: 'elements', payload: { from: myKey, elements: part } });
        const files = api.current.getFiles() as Record<string, unknown>;
        for (const fileId of Object.keys(files || {})) void topic.send({ type: 'broadcast', event: 'file', payload: { fileId } });
      })
      .on('broadcast', { event: 'file' }, ({ payload }) => { if (typeof payload?.fileId === 'string') void loadFile(payload.fileId); })
      .on('broadcast', { event: 'pointer' }, ({ payload }) => {
        if (!payload?.from || !api.current) return;
        const peer = peersRef.current.find((item) => item.key === payload.from);
        const color = peer?.color || colorFor(String(payload.from));
        collaborators.current.set(payload.from, {
          username: peer?.name || payload.name || 'Gość',
          pointer: { x: Number(payload.x) || 0, y: Number(payload.y) || 0, tool: payload.tool === 'laser' ? 'laser' : 'pointer' },
          button: payload.button === 'down' ? 'down' : 'up',
          selectedElementIds: payload.selected && typeof payload.selected === 'object' ? payload.selected : {},
          color: { background: color, stroke: color },
          id: payload.from,
        });
        api.current.updateScene({ collaborators: new Map(collaborators.current) });
      })
      .on('broadcast', { event: 'title' }, ({ payload }) => { if (typeof payload?.title === 'string') setTitle(payload.title); })
      .on('broadcast', { event: 'screens' }, () => { void refreshScreensRef.current(); })
      .on('presence', { event: 'sync' }, () => {
        const state = topic.presenceState() as Record<string, Array<Record<string, unknown>>>;
        const list: Peer[] = Object.entries(state).filter(([key]) => key !== myKey).map(([key, metas]) => {
          const meta = metas[0] || {};
          return { key, employeeId: String(meta.employeeId || ''), name: String(meta.name || 'Gość'), client: String(meta.client || 'web'), color: colorFor(key) };
        });
        peersRef.current = list;
        setPeers(list);
        let removed = false;
        for (const key of Array.from(collaborators.current.keys())) {
          if (!state[key]) { collaborators.current.delete(key); removed = true; }
        }
        if (removed) api.current?.updateScene({ collaborators: new Map(collaborators.current) });
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setLive(true);
          await topic.track({ employeeId: meId, name: meName, client });
          void topic.send({ type: 'broadcast', event: 'hello', payload: { from: myKey } });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setLive(false);
        }
      });
    return () => {
      channel.current = null;
      void supabase.removeChannel(topic);
    };
  }, [loadedId, meId, meName, myKey, client, applyRemote, loadFile]);

  // Ekrany TV pokazujące tablicę: lista co 30 s i na sygnał „screens” (ktoś przełączył ekran na tę tablicę).
  const refreshScreens = useCallback(async () => {
    if (!loadedId) return;
    let list: Array<{ liveKey: string }> = [];
    try { list = (await screensForBoard(loadedId)).screens; } catch { return; }
    const wanted = new Set(list.map((screen) => screen.liveKey));
    for (const [key, screenChannel] of Array.from(screenChannels.current.entries())) {
      if (!wanted.has(key)) { void supabase.removeChannel(screenChannel); screenChannels.current.delete(key); }
    }
    for (const key of wanted) {
      if (screenChannels.current.has(key)) continue;
      const screenChannel = supabase.channel(SCREEN_TOPIC(key), { config: { private: true, broadcast: { self: false } } });
      screenChannel.on('broadcast', { event: 'hello' }, () => {
        if (!api.current || !leader()) return;
        for (const part of chunks(scene())) void screenChannel.send({ type: 'broadcast', event: 'elements', payload: { from: myKey, elements: part } });
        const view = currentView(api.current.getAppState());
        if (view) void screenChannel.send({ type: 'broadcast', event: 'view', payload: { from: myKey, ...view } });
      }).subscribe();
      screenChannels.current.set(key, screenChannel);
    }
  }, [loadedId, myKey]);

  refreshScreensRef.current = refreshScreens;

  useEffect(() => {
    if (!loadedId) return undefined;
    void refreshScreens();
    const timer = setInterval(() => void refreshScreens(), 30_000);
    const channels = screenChannels.current;
    return () => {
      clearInterval(timer);
      for (const screenChannel of channels.values()) void supabase.removeChannel(screenChannel);
      channels.clear();
    };
  }, [loadedId, refreshScreens]);

  // Listy zadań w kształtach: odświeżenie stanu zadań (ktoś się zapisał, odhaczył w CRM) — po wejściu i co 45 s.
  useEffect(() => {
    if (!loadedId) return undefined;
    const first = setTimeout(() => void syncRef.current(), 4000);
    const timer = setInterval(() => void syncRef.current(), 45_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [loadedId]);

  // Miejsce na przycisk w panelu właściwości: Excalidraw tworzy panel przy zaznaczeniu i usuwa po odznaczeniu.
  useEffect(() => {
    const root = canvasRef.current;
    if (!root || typeof MutationObserver === 'undefined') return undefined;
    let frame: number | null = null;
    const locate = () => {
      frame = null;
      const island = root.querySelector('.selected-shape-actions .Island') as HTMLElement | null;
      if (!island) { setPanelHost((current) => (current ? null : current)); return; }
      let host = island.querySelector(':scope > .mavinci-shape-panel') as HTMLElement | null;
      if (!host) {
        host = document.createElement('div');
        host.className = 'mavinci-shape-panel';
        island.appendChild(host);
      }
      setPanelHost((current) => (current === host ? current : host));
    };
    const observer = new MutationObserver(() => { if (frame == null) frame = window.requestAnimationFrame(locate); });
    observer.observe(root, { childList: true, subtree: true });
    locate();
    return () => { observer.disconnect(); if (frame != null) window.cancelAnimationFrame(frame); };
  }, [board?.id]);

  /*
   * Tablet (u572): jeden palec — zaznaczanie (strzałka, skrót 1), dwa palce — łapka: przesuwanie i powiększanie widoku
   * (pinch obsługuje Excalidraw). Na czas gestu dwoma palcami pasek narzędzi pokazuje łapkę, po puszczeniu wraca
   * narzędzie sprzed gestu. Po wejściu na tablicę — zaznaczanie.
   */
  const touchDevice = client === 'tablet' || (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);
  useEffect(() => {
    const root = canvasRef.current;
    if (!root || !touchDevice) return undefined;
    let previous: string | null = null;
    const tool = () => String(api.current?.getAppState?.().activeTool?.type || 'selection');
    const start = (event: TouchEvent) => {
      if (!api.current || readOnlyRef.current) return;
      if (event.touches.length >= 2 && previous === null) {
        previous = tool();
        if (previous !== 'hand') api.current.setActiveTool({ type: 'hand' });
      }
    };
    const end = (event: TouchEvent) => {
      if (!api.current || event.touches.length > 0 || previous === null) return;
      const back = previous === 'hand' ? 'selection' : previous;
      previous = null;
      window.setTimeout(() => api.current?.setActiveTool({ type: back }), 0);
    };
    root.addEventListener('touchstart', start, { capture: true, passive: true });
    root.addEventListener('touchend', end, { capture: true, passive: true });
    root.addEventListener('touchcancel', end, { capture: true, passive: true });
    return () => {
      root.removeEventListener('touchstart', start, { capture: true } as EventListenerOptions);
      root.removeEventListener('touchend', end, { capture: true } as EventListenerOptions);
      root.removeEventListener('touchcancel', end, { capture: true } as EventListenerOptions);
    };
  }, [board?.id, touchDevice]);

  // Obrazy z zapisu tablicy.
  const onApi = useCallback((instance: any) => {
    api.current = instance;
    // Tablet: jeden palec od razu zaznacza (nie łapka ani rysowanie).
    if (client === 'tablet' || window.matchMedia?.('(pointer: coarse)').matches) window.setTimeout(() => instance?.setActiveTool?.({ type: 'selection' }), 0);
    if (board) for (const fileId of board.files) void loadFile(fileId);
  }, [board, loadFile]);

  // Zapis przy zamknięciu karty / aplikacji.
  useEffect(() => {
    const leave = () => {
      if (!api.current || !firstDirtyAt.current) return;
      void whiteboardPost('save', { id: boardId, elements: scene() }, true).catch(() => undefined);
    };
    const hidden = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
      if (saveTimer.current) { clearTimeout(saveTimer.current); leave(); }
    };
  }, [boardId]);

  const onChange = useCallback((elements: readonly WhiteboardElement[], appState: any, files: Record<string, any>) => {
    if (readOnlyRef.current) return;
    let changed = false;
    for (const element of elements) {
      const version = Number(element.version) || 0;
      if (sentVersions.current.get(element.id) !== version) {
        sentVersions.current.set(element.id, version);
        pending.current.set(element.id, element);
        changed = true;
      }
    }
    if (changed) {
      if (!sendTimer.current) sendTimer.current = setTimeout(flush, 60);
      scheduleSave();
    }
    // Nowe obrazy (wklejone tutaj) → baza + komunikat dla pozostałych.
    for (const [fileId, file] of Object.entries(files || {})) {
      if (knownFiles.current.has(fileId) || !file?.dataURL) continue;
      knownFiles.current.add(fileId);
      knownFiles.current.add(`loaded:${fileId}`);
      void whiteboardPost('file', { id: boardId, fileId, mimeType: file.mimeType, dataURL: file.dataURL })
        .then(() => { void channel.current?.send({ type: 'broadcast', event: 'file', payload: { fileId } }); toScreens('file', { fileId }); })
        .catch((cause: Error) => { knownFiles.current.delete(fileId); window.alert(cause.message); });
    }
    // Zmiana widoku (przybliżenie, przesunięcie) → ekrany TV, najwyżej ~8 razy na sekundę.
    if (screenChannels.current.size && !viewTimer.current) {
      viewTimer.current = setTimeout(() => { viewTimer.current = null; sendView(); }, 120);
    }
    const selected = Object.keys(appState?.selectedElementIds || {}).filter((key) => appState.selectedElementIds[key]);
    const text = selected.length ? whiteboardSelectionText(elements, selected) : '';
    setSelectionText((current) => (current === text ? current : text));
    const picked = new Set(selected);
    const shapes = (elements as any[]).filter((element) => picked.has(element.id) && !element.isDeleted && BINDABLE_SHAPES.has(element.type)).map((element) => element.id);
    setSelectedShapes((current) => (current.join(',') === shapes.join(',') ? current : shapes));
    const group = commonGroup((elements as any[]).filter((element) => picked.has(element.id) && !element.isDeleted));
    setSelectedGroup((current) => (current === group ? current : group));
    // Pasek przy zaznaczeniu: nad ramką zaznaczenia (powyżej kropki obrotu), a gdy brak miejsca u góry — pod ramką.
    // Znika przy przeciąganiu, zmianie rozmiaru, obracaniu i pisaniu tekstu.
    const busy = appState?.selectedElementsAreBeingDragged || appState?.isResizing || appState?.isRotating || appState?.editingTextElement || appState?.newElement;
    let place: { left: number; top: number } | null = null;
    if (shapes.length && !busy) {
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const element of elements as any[]) {
        if (!picked.has(element.id) || element.isDeleted) continue;
        const xs = Array.isArray(element.points) && element.points.length ? element.points.map((point: number[]) => element.x + point[0]) : [element.x, element.x + element.width];
        const ys = Array.isArray(element.points) && element.points.length ? element.points.map((point: number[]) => element.y + point[1]) : [element.y, element.y + element.height];
        minX = Math.min(minX, ...xs); maxX = Math.max(maxX, ...xs); minY = Math.min(minY, ...ys); maxY = Math.max(maxY, ...ys);
      }
      if (Number.isFinite(minX)) {
        const zoom = Number(appState?.zoom?.value) || 1;
        const sx = Number(appState?.scrollX) || 0;
        const sy = Number(appState?.scrollY) || 0;
        const left = ((minX + maxX) / 2 + sx) * zoom;
        const above = (minY + sy) * zoom - 78;
        const top = above > 8 ? above : (maxY + sy) * zoom + 20;
        place = { left: Math.round(left), top: Math.round(top) };
      }
    }
    setFloating((current) => (current?.left === place?.left && current?.top === place?.top ? current : place));
    if (typeof appState?.objectsSnapModeEnabled === 'boolean') setSnapping((current) => (current === appState.objectsSnapModeEnabled ? current : appState.objectsSnapModeEnabled));
  }, [boardId, flush, scheduleSave]);

  const onPointerUpdate = useCallback((update: { pointer: { x: number; y: number; tool?: string }; button: string }) => {
    const now = Date.now();
    if (now - lastPointer.current < 45 || !channel.current || readOnlyRef.current) return;
    lastPointer.current = now;
    const selected = api.current?.getAppState?.().selectedElementIds || {};
    const payload = { from: myKey, name: cursorLabel(me?.name || '', client), x: update.pointer.x, y: update.pointer.y, tool: update.pointer.tool, button: update.button, selected };
    void channel.current.send({ type: 'broadcast', event: 'pointer', payload });
    if (screenChannels.current.size) toScreens('pointer', { ...payload, selected: undefined, color: colorFor(myKey) });
  }, [myKey, me]);

  const rename = async () => {
    const next = title.trim();
    if (!board || !next || next === board.title) { setTitle(board?.title || ''); return; }
    try {
      await whiteboardPost('update', { id: board.id, title: next });
      setBoard({ ...board, title: next });
      void channel.current?.send({ type: 'broadcast', event: 'title', payload: { title: next } });
    } catch (cause) {
      window.alert((cause as Error).message);
      setTitle(board.title);
    }
  };

  /** Po utworzeniu zadania: link na zaznaczonych elementach (ikona linku w rogu karteczki). */
  const linkSelection = (url: string) => {
    if (!api.current) return;
    const ids = api.current.getAppState().selectedElementIds || {};
    const elements = scene().map((element) => (ids[element.id] && !element.isDeleted
      ? { ...element, link: url, version: (Number(element.version) || 0) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() }
      : element));
    const action = excalidrawLib.current?.CaptureUpdateAction;
    api.current.updateScene({ elements, ...(action ? { captureUpdate: action.IMMEDIATELY } : { commitToHistory: true }) });
  };

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[#e5e4e2]">
        <p>{error}</p>
        {!embedded && <Link href="/crm/whiteboards" className="text-sm text-[#d3bb73] underline">Wróć do listy tablic</Link>}
      </div>
    );
  }
  if (!board || !me) {
    return <div className="flex h-full items-center justify-center text-sm text-[#e5e4e2]/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Otwieram tablicę…</div>;
  }

  const status: Record<SaveState, [string, string]> = {
    saved: ['Zapisano', 'text-[#e5e4e2]/50'], saving: ['Zapisywanie…', 'text-[#e5e4e2]/60'], dirty: ['Zmiany…', 'text-[#e5e4e2]/60'],
    error: ['Nie zapisano — ponawiam', 'text-amber-300'], offline: ['Brak internetu — zapiszę po połączeniu', 'text-amber-300'],
  };

  return (
    <div className={`mavinci-board flex h-full min-h-0 flex-col ${theme === 'dark' ? 'bg-[#121212]' : 'bg-white'}`}>
      <style>{`.mavinci-board .excalidraw { --color-primary: #d3bb73; --color-primary-darker: #b89f55; --color-primary-darkest: #9c8442; --color-primary-light: #4a4230; }`}</style>
      <div className="flex flex-wrap items-center gap-2 border-b border-[#d3bb73]/15 bg-[#1c1f33] px-3 py-2">
        {!embedded && (
          <Link href="/crm/whiteboards" className="rounded-lg p-1.5 text-[#e5e4e2]/70 hover:bg-white/5 hover:text-[#e5e4e2]" aria-label="Lista tablic"><ArrowLeft className="h-5 w-5" /></Link>
        )}
        <input value={title} readOnly={readOnly} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (!readOnly) void rename(); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          maxLength={160} className="min-w-[160px] flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-base text-[#e5e4e2] hover:border-[#d3bb73]/20 focus:border-[#d3bb73]/50 focus:outline-none sm:max-w-md" />
        {board.visibility === 'private' && <span title="Tablica dla wybranych osób (podgląd); edytuje administrator" className="text-[#e5e4e2]/50"><Lock className="h-4 w-4" /></span>}
        {board.meeting && (
          <Chip href={embedded ? null : `/crm/calendar/meeting/${board.meeting.id}`}>
            <CalendarDays className="h-3.5 w-3.5" />{board.meeting.title}{board.meeting.start ? ` · ${formatWhen(board.meeting.start)}` : ''}
          </Chip>
        )}
        {board.event && (
          <Chip href={embedded ? null : `/crm/events/${board.event.id}`}>
            <PartyPopper className="h-3.5 w-3.5" />{board.event.name}
          </Chip>
        )}
        <div className="ml-auto flex items-center gap-3">
          {readOnly && <span className="rounded-full border border-[#d3bb73]/30 px-2.5 py-1 text-xs text-[#d3bb73]" title="Tablicę edytuje administrator — Ty widzisz zmiany na żywo">Podgląd</span>}
          {board.canManage !== false && !readOnly && (
            <button type="button" onClick={() => setMembersOpen(true)} title="Kto widzi i kto edytuje tę tablicę"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-2.5 py-1.5 text-sm text-[#e5e4e2]/80 hover:bg-white/5 hover:text-[#d3bb73]">
              <Users className="h-4 w-4" /><span className="hidden lg:inline">Osoby</span>{board.visibility === 'team' ? <span className="text-xs text-[#e5e4e2]/45">wszyscy</span> : <span className="text-xs text-[#e5e4e2]/45">{board.members?.length ?? 0}</span>}
            </button>
          )}
          {!embedded && !readOnly && (
            <div onClickCapture={() => setTimeout(() => {
              void refreshScreens();
              void channel.current?.send({ type: 'broadcast', event: 'screens', payload: {} });
            }, 1500)}>
              <ShowOnScreenButton mode="whiteboard" boardId={board.id} />
            </div>
          )}
          {!readOnly && <button type="button" onClick={() => {
            const next = !snapping;
            setSnapping(next);
            api.current?.updateScene({ appState: { objectsSnapModeEnabled: next } });
          }} title={snapping ? 'Linie wyrównania włączone (Alt+S) — kliknij, aby wyłączyć' : 'Włącz linie wyrównania i przyciąganie (Alt+S)'}
            aria-label="Linie wyrównania"
            className={`rounded-lg border p-1.5 ${snapping ? 'border-[#d3bb73]/50 bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/50 hover:bg-white/5'}`}>
            <Magnet className="h-4 w-4" />
          </button>}
          {!readOnly && <button type="button" onClick={insertLegend} title="Wstaw legendę Mavinci — znaczenie kształtów, linii i kolorów"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-2.5 py-1.5 text-sm text-[#e5e4e2]/80 hover:bg-white/5 hover:text-[#d3bb73]">
            <BookOpen className="h-4 w-4" /><span className="hidden lg:inline">Legenda</span>
          </button>}
          <button type="button" onClick={toggleTheme} title={theme === 'dark' ? 'Jasna tablica' : 'Ciemna tablica'} aria-label="Zmień motyw tablicy"
            className="rounded-lg border border-[#d3bb73]/20 p-1.5 text-[#e5e4e2]/70 hover:bg-white/5 hover:text-[#d3bb73]">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          {!readOnly && <button type="button" disabled={!selectionText} onClick={() => setTaskOpen(true)}
            title={selectionText ? 'Utwórz zadanie z tekstu zaznaczonych karteczek' : 'Zaznacz karteczkę albo tekst na tablicy'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-2.5 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/20 disabled:opacity-40">
            <CheckSquare className="h-4 w-4" /><span className="hidden sm:inline">Zadanie z karteczki</span>
          </button>}
          <div className="flex items-center -space-x-2" title={peers.length ? peers.map((peer) => `${peer.name} (${peer.client === 'tablet' ? 'tablet' : peer.client === 'mac' ? 'Mac' : 'przeglądarka'})`).join(', ') : 'Nikogo poza Tobą'}>
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#1c1f33] text-[11px] font-medium text-[#1c1f33]" style={{ background: colorFor(myKey) }}>
              {me.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
            </span>
            {peers.slice(0, 6).map((peer) => (
              <span key={peer.key} className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#1c1f33] text-[11px] font-medium text-[#1c1f33]" style={{ background: peer.color }}>
                {peer.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
              </span>
            ))}
            {peers.length > 6 && <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#1c1f33] bg-[#2a2d45] text-[11px] text-[#e5e4e2]">+{peers.length - 6}</span>}
          </div>
          <span className={`hidden items-center gap-1 text-xs md:inline-flex ${live ? status[saveState][1] : 'text-amber-300'}`}>
            {live ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {live ? status[saveState][0] : 'Łączenie na żywo…'}
            {peers.length > 0 && <><Users className="ml-2 h-3.5 w-3.5" />{peers.length + 1}</>}
          </span>
        </div>
      </div>
      <div ref={canvasRef} className="relative min-h-0 flex-1">
        {!readOnly && panelHost && (selectedShapes.length === 1 || selectedGroup) && createPortal(
          <>
            {selectedShapes.length === 1 && (scene() as any[]).find((element) => element.id === selectedShapes[0])?.type === 'diamond' && (
              <fieldset className="mt-2 border-t border-white/10 px-1 pt-2">
                <legend className="mb-1 flex items-center gap-1 text-[0.75rem] text-[var(--color-on-surface,#e5e4e2)] opacity-80"><GitFork className="h-3.5 w-3.5" />Decyzja — podpisz wyjścia</legend>
                {decisionExits(selectedShapes[0]).length > 0 && (
                  <div className="mb-2 space-y-1">
                    {decisionExits(selectedShapes[0]).map((exit) => (
                      <div key={exit.id} className="flex items-center gap-1">
                        <span className="min-w-0 flex-1 truncate text-xs text-[#e5e4e2]/75" title={exit.label}>{exit.label}</span>
                        {([['up', '↑', 'w górę'], ['left', '←', 'w lewo'], ['right', '→', 'w prawo'], ['down', '↓', 'w dół']] as const).map(([direction, icon, label]) => (
                          <button key={direction} type="button" onClick={() => moveDecisionExit(selectedShapes[0], exit.id, direction)}
                            title={`„${exit.label}” wychodzi ${label}`} aria-label={`${exit.label} ${label}`}
                            className="flex h-6 w-6 items-center justify-center rounded-md bg-white/5 text-xs text-[#e5e4e2]/80 hover:bg-[#d3bb73]/20 hover:text-[#d3bb73]">{icon}</button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {DECISION_PAIRS.map((pair) => (
                    <button key={pair.join('/')} type="button" onClick={() => labelDecision(selectedShapes[0], pair)}
                      title={`Wyjścia z rombu: „${pair[0]}” (w prawo) i „${pair[1]}” (w dół) — dorysuje brakujące strzałki`}
                      className="rounded-lg bg-white/5 px-2 py-1 text-xs text-[#e5e4e2]/85 hover:bg-[#d3bb73]/20 hover:text-[#d3bb73]">
                      {pair[0]} / {pair[1]}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {selectedGroup && (
              <fieldset className="mt-2 border-t border-white/10 px-1 pt-2">
                <legend className="mb-1 text-[0.75rem] text-[var(--color-on-surface,#e5e4e2)] opacity-80">Grupa — wyrównaj do kształtu</legend>
                <div className="flex flex-wrap gap-1">
                  {([
                    ['left', AlignStartVertical, 'Do lewej krawędzi kształtu'], ['centerX', AlignCenterVertical, 'Wyśrodkuj w poziomie'], ['right', AlignEndVertical, 'Do prawej krawędzi kształtu'],
                    ['top', AlignStartHorizontal, 'Do górnej krawędzi kształtu'], ['centerY', AlignCenterHorizontal, 'Wyśrodkuj w pionie'], ['bottom', AlignEndHorizontal, 'Do dolnej krawędzi kształtu'],
                    ['center', Crosshair, 'Wyśrodkuj w kształcie (pion i poziom)'],
                  ] as Array<[GroupAlign, typeof Crosshair, string]>).map(([mode, Icon, label]) => (
                    <button key={mode} type="button" onClick={() => alignGroup(mode)} title={label} aria-label={label}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-[#e5e4e2]/80 hover:bg-[#d3bb73]/20 hover:text-[#d3bb73]">
                      <Icon className="h-4 w-4" />
                    </button>
                  ))}
                </div>
                <button type="button" onClick={ungroupSelection} title="Rozgrupuj (Ctrl/Cmd+Shift+G)"
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-sm text-[#e5e4e2]/80 hover:bg-white/5">
                  <Ungroup className="h-4 w-4" />Rozgrupuj
                </button>
              </fieldset>
            )}
            {selectedShapes.length === 1 && (() => {
          const shape = (scene() as any[]).find((element) => element.id === selectedShapes[0]);
          const count = shapeTaskIds(shape).length;
          return (
            <fieldset className="mt-2 border-t border-white/10 px-1 pt-2">
              <legend className="mb-1 text-[0.75rem] text-[var(--color-on-surface,#e5e4e2)] opacity-80">Zadania</legend>
              <button type="button" onClick={() => setShapeTasksFor({ shapeId: selectedShapes[0], taskIds: shapeTaskIds(shape) })}
                title="Lista zadań w kształcie — trafia do zadań firmowych"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d3bb73]/40 bg-[#d3bb73]/10 px-2.5 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/20">
                <ListChecks className="h-4 w-4" />{count ? `Zadania (${count})` : 'Lista zadań'}
              </button>
            </fieldset>
          );
            })()}
          </>,
          panelHost,
        )}
        {!readOnly && floating && !panelHost && selectedGroup && selectedShapes.length <= 1 && (
          <div className="pointer-events-auto absolute z-[20] flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-[#d3bb73]/30 bg-[#1c1f33]/95 p-1 shadow-lg backdrop-blur"
            style={{ left: floating.left, top: floating.top - 44 }}>
            <button type="button" onClick={() => alignGroup('center')} title="Wyśrodkuj w kształcie" className="rounded-md p-1.5 text-[#d3bb73] hover:bg-[#d3bb73]/15"><Crosshair className="h-4 w-4" /></button>
            <button type="button" onClick={ungroupSelection} title="Rozgrupuj" className="rounded-md p-1.5 text-[#d3bb73] hover:bg-[#d3bb73]/15"><Ungroup className="h-4 w-4" /></button>
          </div>
        )}
        {!readOnly && floating && (selectedShapes.length > 1 || (selectedShapes.length === 1 && !panelHost)) && (
          <div className="pointer-events-auto absolute z-[20] flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-[#d3bb73]/30 bg-[#1c1f33]/95 p-1 shadow-lg backdrop-blur"
            style={{ left: floating.left, top: floating.top }}>
            {selectedShapes.length === 1 ? (() => {
              const shape = (scene() as any[]).find((element) => element.id === selectedShapes[0]);
              const count = shapeTaskIds(shape).length;
              return (
                <>
                {shape?.type === 'diamond' && DECISION_PAIRS.slice(0, 3).map((pair) => (
                  <button key={pair.join('/')} type="button" onClick={() => labelDecision(selectedShapes[0], pair)} title="Podpisz wyjścia decyzji"
                    className="rounded-md px-2 py-1 text-xs text-[#e5e4e2]/85 hover:bg-[#d3bb73]/15 hover:text-[#d3bb73]">{pair[0]} / {pair[1]}</button>
                ))}
                <button type="button" onClick={() => setShapeTasksFor({ shapeId: selectedShapes[0], taskIds: shapeTaskIds(shape) })}
                  title="Lista zadań w kształcie — trafia do zadań firmowych, każdy może się zapisać"
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/15">
                  <ListChecks className="h-4 w-4" />{count ? `Zadania (${count})` : 'Lista zadań'}
                </button>
                </>
              );
            })() : (
              <>
                <span className="px-1.5 text-xs text-[#e5e4e2]/50">Połącz</span>
                <button type="button" onClick={() => connectShapes('forward')} title="Strzałki w prawo (w dół)" className="rounded-md p-1.5 text-[#d3bb73] hover:bg-[#d3bb73]/15"><ArrowRight className="h-4 w-4" /></button>
                <button type="button" onClick={() => connectShapes('backward')} title="Strzałki w lewo (w górę)" className="rounded-md p-1.5 text-[#d3bb73] hover:bg-[#d3bb73]/15"><ArrowRight className="h-4 w-4 rotate-180" /></button>
                <button type="button" onClick={() => connectShapes('both')} title="Strzałki w obie strony" className="rounded-md p-1.5 text-[#d3bb73] hover:bg-[#d3bb73]/15"><ArrowLeftRight className="h-4 w-4" /></button>
              </>
            )}
          </div>
        )}
        <Excalidraw
          excalidrawAPI={onApi}
          initialData={{
            elements: board.scene.elements as any,
            appState: { viewBackgroundColor: whiteboardBackground(board.scene.appState.viewBackgroundColor), gridSize: (board.scene.appState.gridSize as number | null) ?? null, theme, objectsSnapModeEnabled: true },
            scrollToContent: true,
          }}
          onChange={onChange as any}
          onPointerUpdate={onPointerUpdate as any}
          isCollaborating
          viewModeEnabled={readOnly}
          langCode="pl-PL"
          theme={theme}
          name={board.title}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: { saveFileToDisk: true } } }}
        />
      </div>
      {membersOpen && (
        <WhiteboardMembers boardId={board.id} visibility={board.visibility} members={board.members ?? []} onClose={() => setMembersOpen(false)}
          onChanged={(patch) => setBoard((current) => (current ? { ...current, ...patch } : current))} />
      )}
      {shapeTasksFor && (
        <WhiteboardShapeTasks
          taskIds={shapeTasksFor.taskIds}
          boardId={board.id}
          boardTitle={board.title}
          meId={me.id}
          embedded={embedded}
          onClose={() => setShapeTasksFor(null)}
          onChange={(tasks) => writeShapeTasks(shapeTasksFor.shapeId, tasks)}
        />
      )}
      {taskOpen && (() => {
        // Zadanie z karteczki: ten sam formularz co w Zadaniach, tytuł i opis z zaznaczonego tekstu, bez automatycznego
        // przypisania. Tablica eventu — zadanie eventu (osoby trafiają do zespołu), inaczej — firmowe.
        const lines = selectionText.split('\n').map((line) => line.trim()).filter(Boolean);
        const eventId = board.event?.id ?? null;
        const saveNoteTask = async (values: TaskFormValues) => (await tasksBridge<{ id: string }>('POST', '', {
          op: 'save', board: eventId ? 'event' : 'company', ...(eventId ? { eventId } : {}),
          data: {
            title: values.title.trim().slice(0, 200), description: values.description, dueDate: values.due_date || null, dueTime: values.due_time || '',
            boardColumn: values.board_column, priority: values.priority,
          },
          assignees: values.assigned_employees,
        })).id;
        return (
          <TaskFormModal
            task={null}
            defaultAssignees={[]}
            initialTitle={(lines[0] || '').slice(0, 200)}
            initialDescription={[...lines.slice(1), '', `Z tablicy: ${board.title}`].join('\n').trim()}
            employeeId={me.id}
            overlayClassName="z-[200]"
            notify={(message, kind) => { if (kind !== 'success') window.alert(message); }}
            save={(values) => saveNoteTask(values)}
            onClose={() => setTaskOpen(false)}
            onSaved={(taskId) => linkSelection(`${window.location.origin}/crm/tasks/${taskId}`)}
          />
        );
      })()}
    </div>
  );
}
