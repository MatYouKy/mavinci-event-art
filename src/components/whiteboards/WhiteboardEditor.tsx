'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, CheckSquare, Cloud, CloudOff, Loader2, Lock, Moon, PartyPopper, Sun, Users } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import '@excalidraw/excalidraw/index.css';
import { supabase } from '@/lib/supabase/browser';
import {
  WHITEBOARD_TOPIC, whiteboardMerge, whiteboardSelectionText, type WhiteboardDetail, type WhiteboardElement, WHITEBOARD_THEME_KEY, whiteboardBackground, type WhiteboardTheme } from '@/lib/whiteboards/whiteboardShared';
import { formatWhen, loadWhiteboard, whiteboardGet, whiteboardPost } from './whiteboardApi';
import { WhiteboardTaskModal } from './WhiteboardTaskModal';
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

  // Obrazy z zapisu tablicy.
  const onApi = useCallback((instance: any) => {
    api.current = instance;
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
    const selected = Object.keys(appState?.selectedElementIds || {}).filter((key) => appState.selectedElementIds[key]);
    const text = selected.length ? whiteboardSelectionText(elements, selected) : '';
    setSelectionText((current) => (current === text ? current : text));
  }, [boardId, flush, scheduleSave]);

  const onPointerUpdate = useCallback((update: { pointer: { x: number; y: number; tool?: string }; button: string }) => {
    const now = Date.now();
    if (now - lastPointer.current < 45 || !channel.current) return;
    lastPointer.current = now;
    const selected = api.current?.getAppState?.().selectedElementIds || {};
    const payload = { from: myKey, name: me?.name, x: update.pointer.x, y: update.pointer.y, tool: update.pointer.tool, button: update.button, selected };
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
        <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => void rename()} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          maxLength={160} className="min-w-[160px] flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-base text-[#e5e4e2] hover:border-[#d3bb73]/20 focus:border-[#d3bb73]/50 focus:outline-none sm:max-w-md" />
        {board.visibility === 'private' && <span title="Tablica prywatna: autor, uczestnicy spotkania i osoby z dostępem do eventu" className="text-[#e5e4e2]/50"><Lock className="h-4 w-4" /></span>}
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
          {!embedded && (
            <div onClickCapture={() => setTimeout(() => {
              void refreshScreens();
              void channel.current?.send({ type: 'broadcast', event: 'screens', payload: {} });
            }, 1500)}>
              <ShowOnScreenButton mode="whiteboard" boardId={board.id} />
            </div>
          )}
          <button type="button" onClick={toggleTheme} title={theme === 'dark' ? 'Jasna tablica' : 'Ciemna tablica'} aria-label="Zmień motyw tablicy"
            className="rounded-lg border border-[#d3bb73]/20 p-1.5 text-[#e5e4e2]/70 hover:bg-white/5 hover:text-[#d3bb73]">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button type="button" disabled={!selectionText} onClick={() => setTaskOpen(true)}
            title={selectionText ? 'Utwórz zadanie z tekstu zaznaczonych karteczek' : 'Zaznacz karteczkę albo tekst na tablicy'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-2.5 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/20 disabled:opacity-40">
            <CheckSquare className="h-4 w-4" /><span className="hidden sm:inline">Zadanie z karteczki</span>
          </button>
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
      <div className="relative min-h-0 flex-1">
        <Excalidraw
          excalidrawAPI={onApi}
          initialData={{
            elements: board.scene.elements as any,
            appState: { viewBackgroundColor: whiteboardBackground(board.scene.appState.viewBackgroundColor), gridSize: (board.scene.appState.gridSize as number | null) ?? null, theme },
            scrollToContent: true,
          }}
          onChange={onChange as any}
          onPointerUpdate={onPointerUpdate as any}
          isCollaborating
          langCode="pl-PL"
          theme={theme}
          name={board.title}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: { saveFileToDisk: true } } }}
        />
      </div>
      {taskOpen && (
        <WhiteboardTaskModal
          text={selectionText}
          boardTitle={board.title}
          eventId={board.event?.id ?? null}
          onClose={() => setTaskOpen(false)}
          onCreated={(taskId) => {
            setTaskOpen(false);
            linkSelection(`${window.location.origin}/crm/tasks/${taskId}`);
          }}
        />
      )}
    </div>
  );
}
