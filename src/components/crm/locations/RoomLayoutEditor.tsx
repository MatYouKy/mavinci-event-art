'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Link2, Maximize2, RotateCcw, RotateCw, X } from 'lucide-react';
import OverlayPortal from '@/components/UI/OverlayPortal';
import { defaultPlanName, planNameKey } from '@/lib/CRM/locations/locationPlans';
import {
  applyJoin, CONTACT_MAX_GAP_M, contacts, insideRing, joinPassage, LAYOUT_MAX_ROOMS, normalizeRotation, pairKey, placePoint, placeRect,
  placeRing, rectRing, ringCentre, ringsBounds, snapRoomMove, type LayoutDrawing, type LayoutRoom, type PassageAlign, type PlanLinesLike,
  type Pt, type Rect, type Ring, type RoomDoor, type RoomPassage,
} from '@/lib/CRM/locations/roomLayout';
import { drawPlan, fitViewport, metres, parseMetres, planPaths, toScreen, toWorld, traceRing, useCanvasSize, zoomAt, type PlanPaths, type Viewport } from './planCanvas';

/*
 * Lokalizacja → „Rzuty i układ sal” → „Nowy układ sal” / „Edytuj układ” (u412): sale lokalizacji (z rzutem sali albo prostokąt
 * z wymiarów) ustawia się obok siebie jak na planie obiektu. Przeciąganie sali przyciąga jej krawędź do krawędzi innej sali
 * (w odstępie „Grubość ściany między salami”) albo do jednej linii z nią i wyrównuje narożniki (Alt — bez przyciągania);
 * strzałki — 1 cm (z Shiftem 10 cm), R — obrót o 90°. Styki sal (krawędzie naprzeciw siebie, do 0,6 m) — ściany przesuwne
 * (domyślnie; kliknięcie styku albo pole na liście — ściana stała). Zapis: `op=layout` — wizualizator składa z układu rzut
 * obiektu z częściami sal, który wybiera się w wizualizacji jak każdy rzut. Mac — `RoomLayoutSheet.swift`.
 * Od u421: sale z jednego pliku (matryca kilku sal, np. Nautica I–III) stoją jak na matrycy i przesuwają się razem; sala
 * z matrycy styka się z inną tylko na swoim przejściu („Ściana przesuwna Concordia”); „Połącz z …” stawia salę z drugiej
 * matrycy przejściem do przejścia (wyrównanie przy drzwiach o tym samym opisie, np. „taras”, albo do środka — do zmiany).
 */

export interface LayoutRoomInfo {
  id: string;
  name: string;
  /**
   * Rzut sali (obrys w układzie rzutu i linie); bez rzutu — prostokąt z wymiarów. `group` — sale z jednego pliku (wspólny układ
   * rzutu), `passages` — przejścia z matrycy (`undefined` — rzut bez tych danych), `own` — rzut wgrany do tej sali.
   */
  plan: {
    outline: Ring; linesUrl: string | null; group?: string; passages?: RoomPassage[]; doors?: RoomDoor[]; own?: boolean;
    /** Sala, do której wgrano plik (gdy `own` = false). */
    from?: string;
  } | null;
  lengthM: number | null;
  widthM: number | null;
}

interface Props {
  layout: { id: string; name: string; drawing: LayoutDrawing | null } | null;
  rooms: LayoutRoomInfo[];
  saving: boolean;
  onClose: () => void;
  onSave: (name: string, drawing: Omit<LayoutDrawing, 'format'>) => void;
}

type Drag =
  | { mode: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { mode: 'room'; roomId: string; start: Pt; x: number; y: number; origins: Map<string, Pt> };

/** Ostatnie łączenie przejściem — do zmiany wyrównania. */
type JoinState = { fixed: string; fixedPassage: number; moving: string; movingPassage: number; align: Exclude<PassageAlign, 'auto'>; word: string | null };

const JOIN_ALIGN: { value: Exclude<PassageAlign, 'auto'>; label: string }[] = [
  { value: 'start', label: 'Jeden koniec' }, { value: 'centre', label: 'Środek' }, { value: 'end', label: 'Drugi koniec' },
];

const SNAP_PX = 14;
const COLORS = ['#d3bb73', '#4dabf7', '#69db7c', '#f783ac', '#ffa94d', '#9775fa', '#3bc9db', '#e599f7'];
const BUTTON = 'flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-2.5 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10 disabled:opacity-40';
const INPUT = 'w-full rounded-md border border-[#d3bb73]/20 bg-[#0f1119] px-2 py-1 text-sm focus:border-[#d3bb73] focus:outline-none';

/** Obrys sali w układzie jej rzutu: z rzutu sali albo prostokąt z wymiarów (długość wzdłuż X). */
export function layoutRoomOutline(room: LayoutRoomInfo): Ring | null {
  if (room.plan) return room.plan.outline;
  return room.lengthM && room.widthM ? rectRing(0, 0, room.lengthM, room.widthM) : null;
}

/** Linie rzutów sal z podpisanych adresów. */
function useLinesMap(urls: string[]) {
  const [map, setMap] = useState<Record<string, PlanLinesLike>>({});
  const key = urls.join('\n');
  useEffect(() => {
    let alive = true;
    for (const url of key ? key.split('\n') : []) {
      fetch(url).then((r) => (r.ok ? r.json() : null)).then((json) => {
        if (alive && json?.linie) setMap((m) => (m[url] ? m : { ...m, [url]: json as PlanLinesLike }));
      }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [key]);
  return map;
}

/**
 * Okno nad stroną (`OverlayPortal`). Zawartość jest osobnym komponentem: portal pokazuje dzieci dopiero w drugim renderze, a efekty
 * edytora (rozmiar płótna, kółko myszy, fokus) muszą ruszyć, gdy płótno już jest — inaczej płótno zostaje 1 × 1 px i rzut jest
 * pusty (u418).
 */
export default function RoomLayoutEditor(props: Props) {
  return <OverlayPortal><LayoutEditor {...props} /></OverlayPortal>;
}

function LayoutEditor({ layout, rooms, saving, onClose, onSave }: Props) {
  const outlines = useMemo(() => new Map(rooms.map((room) => [room.id, layoutRoomOutline(room)])), [rooms]);
  const [placed, setPlaced] = useState<LayoutRoom[]>(() => (layout?.drawing?.rooms ?? []).filter((r) => outlines.get(r.roomId)));
  const [gap, setGap] = useState(layout?.drawing?.gap ?? 0);
  const [gapText, setGapText] = useState(metres(layout?.drawing?.gap ?? 0));
  const [name, setName] = useState(layout?.name ?? '');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<Viewport | null>(null);
  const drag = useRef<Drag | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const { box, w, h, dpr } = useCanvasSize();
  useEffect(() => { root.current?.focus(); }, []);

  const lineUrls = useMemo(() => rooms.flatMap((r) => (r.plan?.linesUrl ? [r.plan.linesUrl] : [])), [rooms]);
  const linesMap = useLinesMap(lineUrls);
  const pathsByRoom = useMemo(() => {
    const out = new Map<string, PlanPaths>();
    for (const room of rooms) {
      const lines = room.plan?.linesUrl ? linesMap[room.plan.linesUrl] : null;
      const paths = lines ? planPaths(lines) : null;
      if (paths) out.set(room.id, paths);
    }
    return out;
  }, [rooms, linesMap]);

  const ringOf = useCallback((entry: LayoutRoom, x = entry.x, y = entry.y, rotation = entry.rotation): Ring | null => {
    const outline = outlines.get(entry.roomId);
    return outline ? placeRing(outline, rotation, ringCentre(outline), [x, y]) : null;
  }, [outlines]);
  const info = useCallback((id: string) => rooms.find((r) => r.id === id), [rooms]);
  const groupOf = useCallback((id: string) => info(id)?.plan?.group ?? id, [info]);
  /** Przejścia sali w układzie (`undefined` — sala bez danych o przejściach). */
  const passagesOf = useCallback((entry: LayoutRoom, x = entry.x, y = entry.y, rotation = entry.rotation): Rect[] | undefined => {
    const room = info(entry.roomId);
    const outline = outlines.get(entry.roomId);
    if (!room?.plan?.passages || !outline) return undefined;
    return room.plan.passages.map((p) => placeRect(p.segment, rotation, ringCentre(outline), [x, y]));
  }, [info, outlines]);
  const rings = useMemo(() => placed.flatMap((entry) => {
    const ring = ringOf(entry);
    return ring ? [{ key: entry.roomId, ring, passages: passagesOf(entry) }] : [];
  }), [placed, ringOf, passagesOf]);

  // Pary sal ze ścianą stałą (styk bez ściany przesuwnej).
  const [fixed, setFixed] = useState<Set<string>>(() => {
    const sliding = new Set((layout?.drawing?.sliding ?? []).map(([a, b]) => pairKey(a, b)));
    return new Set(contacts(rings).map((c) => pairKey(c.a, c.b)).filter((k) => !sliding.has(k)));
  });
  const allContacts = useMemo(() => contacts(rings), [rings]);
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
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? 'Sala';

  const fit = useCallback(() => setView(fitViewport(ringsBounds(rings.map((r) => r.ring)), w, h, 60)), [rings, w, h]);
  const fitted = useRef(false);
  useEffect(() => {
    if (!w || !h || fitted.current) return;
    fitted.current = true;
    fit();
  }, [w, h, fit]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !view) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fbfbf8';
    ctx.fillRect(0, 0, el.width, el.height);
    // Siatka co 1 m (co 5 m przy małym powiększeniu).
    const step = view.scale < 8 ? 5 : 1;
    const [wx0, wy1] = toWorld(view, 0, 0);
    const [wx1, wy0] = toWorld(view, w, h);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#ecebe4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) { const [sx] = toScreen(view, x, 0); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
    for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) { const [, sy] = toScreen(view, 0, y); ctx.moveTo(0, sy); ctx.lineTo(w, sy); }
    ctx.stroke();
    const drawn = new Set<string>();
    placed.forEach((entry, i) => {
      const ring = ringOf(entry);
      const outline = outlines.get(entry.roomId);
      if (!ring || !outline) return;
      const color = COLORS[i % COLORS.length];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      traceRing(ctx, view, ring);
      ctx.fillStyle = `${color}2e`;
      ctx.fill();
      const paths = pathsByRoom.get(entry.roomId);
      // Linie pliku raz na grupę (sale z jednej matrycy mają wspólny rysunek).
      if (paths && !drawn.has(groupOf(entry.roomId))) {
        drawn.add(groupOf(entry.roomId));
        drawPlan(ctx, view, dpr, paths, { rotation: entry.rotation, centre: ringCentre(outline), offset: [entry.x, entry.y] }, 0.9);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      traceRing(ctx, view, ring);
      ctx.lineWidth = entry.roomId === selected ? 3 : 1.8;
      ctx.strokeStyle = entry.roomId === selected ? '#1c1f33' : color;
      ctx.stroke();
      const [sx, sy] = toScreen(view, entry.x, entry.y);
      const b = ringsBounds([outline])!;
      ctx.textAlign = 'center';
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#1c1f33';
      ctx.fillText(roomName(entry.roomId), sx, sy - 2);
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#495057';
      ctx.fillText(`${metres(b[2] - b[0])} × ${metres(b[3] - b[1])} m${entry.rotation ? ` · ${metres(entry.rotation, 1)}°` : ''}`, sx, sy + 14);
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const c of allContacts) {
      const [x1, y1, x2, y2] = c.segment;
      const [a, b] = [toScreen(view, x1, y1), toScreen(view, x2, y2)];
      const slides = !fixed.has(pairKey(c.a, c.b));
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.setLineDash(slides ? [8, 5] : []);
      ctx.lineWidth = 4;
      ctx.strokeStyle = slides ? '#e07b00' : '#495057';
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  const point = (event: ReactPointerEvent<HTMLCanvasElement>): Pt => {
    const r = event.currentTarget.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  };

  const toggleContact = (key: string) => setFixed((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!view) return;
    const [sx, sy] = point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button === 1 || event.button === 2) {
      drag.current = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy };
      return;
    }
    // Kliknięcie styku — ściana przesuwna / stała.
    const contact = allContacts.find((c) => {
      const [a, b] = [toScreen(view, c.segment[0], c.segment[1]), toScreen(view, c.segment[2], c.segment[3])];
      const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = len2 ? Math.max(0, Math.min(1, ((sx - a[0]) * (b[0] - a[0]) + (sy - a[1]) * (b[1] - a[1])) / len2)) : 0;
      return Math.hypot(sx - (a[0] + t * (b[0] - a[0])), sy - (a[1] + t * (b[1] - a[1]))) <= 6;
    });
    if (contact) {
      toggleContact(pairKey(contact.a, contact.b));
      return;
    }
    const world = toWorld(view, sx, sy);
    const hit = [...rings].reverse().find((r) => insideRing(r.ring, world[0], world[1]));
    if (hit) {
      const entry = placed.find((p) => p.roomId === hit.key)!;
      setSelected(hit.key);
      const group = groupOf(hit.key);
      const origins = new Map<string, Pt>(placed.filter((p) => groupOf(p.roomId) === group).map((p) => [p.roomId, [p.x, p.y]]));
      drag.current = { mode: 'room', roomId: hit.key, start: world, x: entry.x, y: entry.y, origins };
      return;
    }
    setSelected(null);
    drag.current = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy };
  };

  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !view) return;
    const [sx, sy] = point(event);
    if (d.mode === 'pan') {
      setView({ ...view, ox: d.ox + sx - d.sx, oy: d.oy + sy - d.sy });
      return;
    }
    const world = toWorld(view, sx, sy);
    const entry = placed.find((p) => p.roomId === d.roomId);
    if (!entry) return;
    let x = d.x + world[0] - d.start[0];
    let y = d.y + world[1] - d.start[1];
    const ring = ringOf(entry, x, y);
    if (ring && !event.altKey) {
      const group = groupOf(d.roomId);
      const others = rings.filter((r) => groupOf(r.key) !== group).map((r) => r.ring);
      const [dx, dy] = snapRoomMove(ring, others, gap, SNAP_PX / view.scale);
      x += dx;
      y += dy;
    }
    // Sale z tego samego pliku przesuwają się razem.
    const dx = x - d.x;
    const dy = y - d.y;
    setPlaced(placed.map((p) => {
      const o = d.origins.get(p.roomId);
      return o ? { ...p, x: Math.round((o[0] + dx) * 1e4) / 1e4, y: Math.round((o[1] + dy) * 1e4) / 1e4 } : p;
    }));
  };

  const onUp = () => { drag.current = null; };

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

  /** Położenie albo obrót sali; sale z tego samego pliku — razem (przesunięcie, obrót wokół środka tej sali). */
  const update = (roomId: string, patch: Partial<LayoutRoom>) => setPlaced((list) => {
    const entry = list.find((p) => p.roomId === roomId);
    if (!entry) return list;
    const group = groupOf(roomId);
    const dx = (patch.x ?? entry.x) - entry.x;
    const dy = (patch.y ?? entry.y) - entry.y;
    const turn = patch.rotation === undefined ? 0 : patch.rotation - entry.rotation;
    return list.map((p) => {
      if (groupOf(p.roomId) !== group) return p;
      const at = turn ? placePoint([p.x, p.y], turn, [entry.x, entry.y], [entry.x, entry.y]) : [p.x, p.y];
      return { ...p, x: Math.round((at[0] + dx) * 1e4) / 1e4, y: Math.round((at[1] + dy) * 1e4) / 1e4, rotation: normalizeRotation(p.rotation + turn) };
    });
  });

  const [join, setJoin] = useState<JoinState | null>(null);
  const nameMatches = (name: string, target: string) => {
    const a = planNameKey(name);
    const b = planNameKey(target);
    return !!b && (a === b || a.startsWith(`${b} `));
  };
  /** Przejście sali `partner` prowadzące z powrotem do sali `roomId` (indeks; −1 — brak). */
  const passageBack = (partner: LayoutRoomInfo, roomId: string) =>
    (partner.plan?.passages ?? []).findIndex((p) => nameMatches(info(roomId)?.name ?? '', p.to));
  /** Sale, do których prowadzi przejście (nazwa sali albo jej początek: „Nautica” → Nautica 3 z przejściem z powrotem). */
  const partnersOf = (roomId: string, passage: RoomPassage): LayoutRoomInfo[] => {
    const named = rooms.filter((r) => r.id !== roomId && groupOf(r.id) !== groupOf(roomId) && outlines.get(r.id) && nameMatches(r.name, passage.to));
    const back = named.filter((r) => passageBack(r, roomId) >= 0);
    return back.length ? back : named;
  };
  /** Druga sala (z grupą) obrócona i przesunięta: przejście naprzeciw przejścia wybranej sali (`joinPassage`). */
  const runJoin = (state: Omit<JoinState, 'align' | 'word'>, align: PassageAlign) => {
    let list = placed;
    if (!list.some((p) => p.roomId === state.moving)) {
      const room = info(state.moving);
      const entry = room ? newEntry(room, list) : null;
      if (!entry || list.length >= LAYOUT_MAX_ROOMS) return;
      list = [...list, entry];
      // Pozostałe sale z tego samego pliku zostają poza układem (można je zaznaczyć — staną jak na matrycy).
    }
    const fixedEntry = list.find((p) => p.roomId === state.fixed);
    const movingEntry = list.find((p) => p.roomId === state.moving);
    const fixedRoom = info(state.fixed);
    const movingRoom = info(state.moving);
    const fo = outlines.get(state.fixed);
    const mo = outlines.get(state.moving);
    const fp = fixedRoom?.plan?.passages?.[state.fixedPassage];
    const mp = movingRoom?.plan?.passages?.[state.movingPassage];
    if (!fixedEntry || !movingEntry || !fo || !mo || !fp || !mp) return;
    const fRing = ringOf(fixedEntry);
    const mRing = ringOf(movingEntry);
    if (!fRing || !mRing) return;
    const placeIn = (e: LayoutRoom, o: Ring) => (r: Rect) => placeRect(r, e.rotation, ringCentre(o), [e.x, e.y]);
    const fPlace = placeIn(fixedEntry, fo);
    const mPlace = placeIn(movingEntry, mo);
    const result = joinPassage(
      { ring: fRing, segment: fPlace(fp.segment), doors: (fixedRoom?.plan?.doors ?? []).map((d) => ({ label: d.label, segment: fPlace(d.segment) })) },
      { ring: mRing, segment: mPlace(mp.segment), doors: (movingRoom?.plan?.doors ?? []).map((d) => ({ label: d.label, segment: mPlace(d.segment) })) },
      gap, align,
    );
    const group = groupOf(state.moving);
    const next = list.map((p) => (groupOf(p.roomId) === group ? applyJoin(p, result) : p));
    setPlaced(next);
    setSelected(state.fixed);
    setJoin({ ...state, align: result.align, word: result.word });
    const nextRings = next.flatMap((entry) => { const r = ringOf(entry); return r ? [r] : []; });
    setView(fitViewport(ringsBounds(nextRings), w, h, 60));
  };

  /** Położenie nowej sali: jak na wspólnym pliku z salą już w układzie, inaczej po prawej stronie dotychczasowych. */
  const newEntry = (room: LayoutRoomInfo, list: LayoutRoom[]): LayoutRoom | null => {
    const outline = outlines.get(room.id);
    if (!outline) return null;
    const mate = list.find((p) => p.roomId !== room.id && groupOf(p.roomId) === groupOf(room.id));
    const mateOutline = mate ? outlines.get(mate.roomId) : null;
    if (mate && mateOutline) {
      const at = placePoint(ringCentre(outline), mate.rotation, ringCentre(mateOutline), [mate.x, mate.y]);
      return { roomId: room.id, x: Math.round(at[0] * 1e4) / 1e4, y: Math.round(at[1] * 1e4) / 1e4, rotation: mate.rotation };
    }
    const b = ringsBounds([outline])!;
    const all = ringsBounds(list.flatMap((entry) => { const r = ringOf(entry); return r ? [r] : []; }));
    const x = all ? all[2] + 1 + (b[2] - b[0]) / 2 : 0;
    const y = all ? (all[1] + all[3]) / 2 : 0;
    return { roomId: room.id, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, rotation: 0 };
  };

  const addRoom = (room: LayoutRoomInfo) => {
    if (placed.length >= LAYOUT_MAX_ROOMS) return;
    const entry = newEntry(room, placed);
    if (!entry) return;
    const next = [...placed, entry];
    setPlaced(next);
    setSelected(room.id);
    const nextRings = next.flatMap((entry) => { const r = ringOf(entry); return r ? [r] : []; });
    setView(fitViewport(ringsBounds(nextRings), w, h, 60));
  };

  const removeRoom = (roomId: string) => {
    setPlaced(placed.filter((p) => p.roomId !== roomId));
    if (selected === roomId) setSelected(null);
    if (join && (join.fixed === roomId || join.moving === roomId)) setJoin(null);
  };

  const onKey = (event: ReactKeyboardEvent) => {
    if ((event.target as HTMLElement).tagName === 'INPUT' || !selected) return;
    const entry = placed.find((p) => p.roomId === selected);
    if (!entry) return;
    const step = event.shiftKey ? 0.1 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[event.key]) {
      const [dx, dy] = moves[event.key];
      update(selected, { x: Math.round((entry.x + dx) * 1e4) / 1e4, y: Math.round((entry.y + dy) * 1e4) / 1e4 });
    } else if (event.key === 'r' || event.key === 'R') {
      update(selected, { rotation: entry.rotation + (event.shiftKey ? -90 : 90) });
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeRoom(selected);
    } else {
      return;
    }
    event.preventDefault();
  };

  const selectedEntry = placed.find((p) => p.roomId === selected) ?? null;
  const fallbackName = defaultPlanName(placed.map((p) => roomName(p.roomId)), 'Układ sal');
  const save = () => {
    if (!placed.length) return;
    const sliding = pairs.filter(([key]) => !fixed.has(key)).map(([, p]) => [p.a, p.b] as [string, string]);
    onSave(name.trim() || fallbackName, { rooms: placed, sliding, gap });
  };

  return (
    <div ref={root} data-app-overlay="true" tabIndex={-1} onKeyDown={onKey} className="fixed inset-0 z-50 flex flex-col bg-[#0f1119] text-[#e5e4e2] outline-none">
      <div className="flex flex-wrap items-center gap-3 border-b border-[#d3bb73]/20 px-5 py-3">
        <h2 className="text-xl font-light">{layout ? `Układ sal — ${layout.name}` : 'Nowy układ sal'}</h2>
        <div className="flex-1" />
        <button type="button" className={BUTTON} onClick={onClose} disabled={saving}><X className="h-4 w-4" />Anuluj</button>
        <button type="button" className="rounded-lg bg-[#d3bb73] px-4 py-1.5 text-sm font-medium text-[#1c1f33] disabled:opacity-40"
          onClick={save} disabled={saving || !placed.length}>{saving ? 'Zapisywanie…' : 'Zapisz układ'}</button>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="w-[280px] shrink-0 space-y-3 overflow-y-auto border-r border-[#d3bb73]/20 bg-[#1c1f33] p-4">
          <h3 className="text-sm uppercase tracking-wide text-[#d3bb73]">Sale lokalizacji</h3>
          <p className="text-xs text-[#e5e4e2]/55">Zaznacz sale do układu. Sala z rzutem sali ma jego linie i obrys; bez rzutu — prostokąt z długości i szerokości z danych sali. Sale z jednej matrycy stają jak na matrycy.</p>
          {rooms.map((room) => {
            const outline = outlines.get(room.id);
            const on = placed.some((p) => p.roomId === room.id);
            const b = outline ? ringsBounds([outline]) : null;
            return (
              <label key={room.id} className={`flex items-start gap-2 rounded-lg border p-2 text-sm ${on ? 'border-[#d3bb73]/50' : 'border-[#d3bb73]/10'} ${outline ? '' : 'opacity-50'}`}>
                <input type="checkbox" className="mt-0.5 accent-[#d3bb73]" checked={on} disabled={!outline || (!on && placed.length >= LAYOUT_MAX_ROOMS)}
                  onChange={(e) => (e.target.checked ? addRoom(room) : removeRoom(room.id))} />
                <span className="min-w-0">
                  <span className="block">{room.name}</span>
                  <span className="block text-xs text-[#e5e4e2]/50">
                    {room.plan ? (room.plan.own === false ? `z rzutu sali ${room.plan.from ?? ''}`.trim() : 'rzut sali') : outline ? 'z wymiarów' : 'brak rzutu i wymiarów'}
                    {b ? ` · ${metres(b[2] - b[0])} × ${metres(b[3] - b[1])} m` : ''}
                  </span>
                </span>
              </label>
            );
          })}
        </aside>
        <div ref={box} className="relative min-w-0 flex-1">
          <canvas ref={canvas} width={Math.max(1, w * dpr)} height={Math.max(1, h * dpr)} style={{ width: w, height: h }} className="absolute inset-0 touch-none"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={(e) => e.preventDefault()} aria-label="Układ sal" />
          {!placed.length && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[#495057]">Zaznacz sale po lewej — pojawią się tutaj.</div>
          )}
          <button type="button" className={`${BUTTON} absolute bottom-4 left-4 bg-[#1c1f33]/90`} onClick={fit} disabled={!placed.length}><Maximize2 className="h-4 w-4" />Dopasuj widok</button>
        </div>
        <aside className="w-[320px] shrink-0 space-y-5 overflow-y-auto border-l border-[#d3bb73]/20 bg-[#1c1f33] p-4">
          <label className="block space-y-1 text-sm">
            <span className="text-[#e5e4e2]/70">Nazwa układu</span>
            <input className={INPUT} value={name} maxLength={200} placeholder={fallbackName} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-[#e5e4e2]/70">Grubość ściany między salami [m] (przyciąganie)</span>
            <input className={INPUT} value={gapText} inputMode="decimal" onChange={(e) => setGapText(e.target.value)}
              onBlur={() => { const v = parseMetres(gapText); const next = v === null ? gap : Math.min(CONTACT_MAX_GAP_M, Math.max(0, v)); setGap(next); setGapText(metres(next)); }} />
          </label>
          <p className="text-xs leading-relaxed text-[#e5e4e2]/55">
            Przeciągnij salę — przyciąga się krawędzią do innej sali (z odstępem jak grubość ściany) i wyrównuje narożniki; Alt — bez przyciągania.
            Strzałki — 1 cm (Shift — 10 cm), R — obrót o 90°. Kółko — powiększenie, puste miejsce — przesuwanie widoku.
          </p>
          {selectedEntry && (
            <section className="space-y-2 rounded-lg border border-[#d3bb73]/30 p-3">
              <h3 className="text-sm text-[#d3bb73]">{roomName(selectedEntry.roomId)}</h3>
              <div className="grid grid-cols-3 gap-2">
                {(['x', 'y', 'rotation'] as const).map((key) => (
                  <label key={`${selectedEntry.roomId}-${key}`} className="space-y-1 text-xs">
                    <span className="text-[#e5e4e2]/60">{key === 'rotation' ? 'Obrót [°]' : `Środek ${key.toUpperCase()} [m]`}</span>
                    <input className={INPUT} defaultValue={metres(selectedEntry[key], key === 'rotation' ? 1 : 2)} inputMode="decimal"
                      key={`${selectedEntry[key]}`}
                      onBlur={(e) => { const v = parseMetres(e.target.value); if (v !== null) update(selectedEntry.roomId, { [key]: v }); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button type="button" className={BUTTON} onClick={() => update(selectedEntry.roomId, { rotation: selectedEntry.rotation + 90 })}><RotateCcw className="h-4 w-4" />90°</button>
                <button type="button" className={BUTTON} onClick={() => update(selectedEntry.roomId, { rotation: selectedEntry.rotation - 90 })}><RotateCw className="h-4 w-4" />90°</button>
                <button type="button" className={`${BUTTON} text-red-300`} onClick={() => removeRoom(selectedEntry.roomId)}>Usuń z układu</button>
              </div>
              {placed.some((p) => p.roomId !== selectedEntry.roomId && groupOf(p.roomId) === groupOf(selectedEntry.roomId)) && (
                <p className="text-xs text-[#e5e4e2]/55">Sale z tej samej matrycy przesuwają się i obracają razem.</p>
              )}
              {(info(selectedEntry.roomId)?.plan?.passages ?? []).map((p, index) => {
                // Podział do sali z tej samej matrycy — nie do łączenia.
                if (!planNameKey(p.to) || rooms.some((r) => groupOf(r.id) === groupOf(selectedEntry.roomId) && nameMatches(r.name, p.to))) return null;
                const partners = partnersOf(selectedEntry.roomId, p);
                const length = Math.hypot(p.segment[2] - p.segment[0], p.segment[3] - p.segment[1]);
                return (
                  <div key={`${index}-${p.to}`} className="space-y-1 border-t border-[#d3bb73]/15 pt-2 text-sm">
                    <p>Przejście do „{p.to}” · {metres(length)} m</p>
                    {!partners.length && <p className="text-xs text-[#e5e4e2]/50">W lokalizacji nie ma sali „{p.to}” z rzutem albo wymiarami.</p>}
                    {partners.map((r) => {
                      const back = passageBack(r, selectedEntry.roomId);
                      return (
                        <button key={r.id} type="button" className={BUTTON} disabled={back < 0 || (!placed.some((q) => q.roomId === r.id) && placed.length >= LAYOUT_MAX_ROOMS)}
                          title={back < 0 ? `Rzut sali ${r.name} nie ma przejścia do tej sali.` : undefined}
                          onClick={() => runJoin({ fixed: selectedEntry.roomId, fixedPassage: index, moving: r.id, movingPassage: back }, 'auto')}>
                          <Link2 className="h-4 w-4" />{placed.some((q) => q.roomId === r.id) ? `Połącz z ${r.name}` : `Dodaj i połącz z ${r.name}`}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              {join && (join.fixed === selectedEntry.roomId || join.moving === selectedEntry.roomId) && (
                <div className="space-y-1 border-t border-[#d3bb73]/15 pt-2">
                  <p className="text-xs text-[#e5e4e2]/60">
                    {roomName(join.moving)} ↔ {roomName(join.fixed)}: {join.word ? `przejścia wyrównane do końca przy drzwiach „${join.word}”` : join.align === 'centre' ? 'przejścia wyrównane do środka' : 'przejścia wyrównane do końca'}.
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {JOIN_ALIGN.map((a) => (
                      <button key={a.value} type="button" className={`${BUTTON} ${join.align === a.value ? 'border-[#d3bb73] text-[#d3bb73]' : ''}`}
                        onClick={() => runJoin(join, a.value)}>{a.label}</button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
          <section className="space-y-2">
            <h3 className="text-sm uppercase tracking-wide text-[#d3bb73]">Styki sal</h3>
            {!pairs.length && <p className="text-sm text-[#e5e4e2]/50">Ustaw sale ścianą do ściany — styk (do 0,6 m) pojawi się tu i na rzucie.</p>}
            {pairs.map(([key, p]) => (
              <label key={key} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 accent-[#d3bb73]" checked={!fixed.has(key)} onChange={() => toggleContact(key)} />
                <span>{roomName(p.a)} | {roomName(p.b)}<span className="block text-xs text-[#e5e4e2]/50">{metres(p.length)} m, odstęp {metres(p.gap)} m — {fixed.has(key) ? 'ściana stała' : 'ściana przesuwna'}</span></span>
              </label>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
