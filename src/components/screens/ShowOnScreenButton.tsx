'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Settings, Tv } from 'lucide-react';
import type { ScreenMode, ScreenSummary } from '@/lib/screens/screenShared';
import { listScreens, showOnScreen } from './screensApi';

/**
 * „Pokaż na TV” (u564): lista sparowanych ekranów — kliknięcie przełącza ekran na tę tablicę albo weekly tygodnia.
 * Ekrany paruje administrator w „Ekrany TV” (`/crm/screens`).
 */
export function ShowOnScreenButton({ mode, boardId, week, compact = false }: { mode: Exclude<ScreenMode, 'idle'>; boardId?: string; week?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [screens, setScreens] = useState<ScreenSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    listScreens().then((data) => setScreens(data.screens)).catch((cause: Error) => setError(cause.message));
    const close = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const showing = (screen: ScreenSummary) => screen.mode === mode && (mode === 'whiteboard' ? screen.boardId === boardId : true);

  const pick = async (screen: ScreenSummary) => {
    setBusy(screen.id);
    setError('');
    try {
      await showOnScreen(screen.id, mode, mode === 'whiteboard' ? { boardId } : { week });
      setScreens((current) => (current || []).map((item) => (item.id === screen.id ? { ...item, mode, boardId: boardId ?? null, week: week ?? null } : item)));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((value) => !value)} title="Pokaż na ekranie TV"
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-2.5 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/20">
        <Tv className="h-4 w-4" />{!compact && <span className="hidden sm:inline">Pokaż na TV</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-[130] mt-2 w-72 rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-2 shadow-2xl">
          {!screens && !error && <p className="flex items-center gap-2 p-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Ładowanie ekranów…</p>}
          {screens && !screens.length && <p className="p-2 text-sm text-[#e5e4e2]/60">Brak sparowanych ekranów.</p>}
          {(screens || []).map((screen) => (
            <button key={screen.id} type="button" disabled={busy !== null} onClick={() => void pick(screen)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-[#e5e4e2] hover:bg-white/5 disabled:opacity-60">
              <span className={`h-2 w-2 shrink-0 rounded-full ${screen.online ? 'bg-emerald-400' : 'bg-[#e5e4e2]/25'}`} title={screen.online ? 'Włączony' : 'Wyłączony'} />
              <span className="min-w-0 flex-1 truncate">{screen.name}</span>
              {busy === screen.id ? <Loader2 className="h-4 w-4 animate-spin" /> : showing(screen) ? <Check className="h-4 w-4 text-[#d3bb73]" /> : null}
            </button>
          ))}
          {error && <p className="p-2 text-xs text-red-300">{error}</p>}
          <Link href="/crm/screens" className="mt-1 flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-[#e5e4e2]/60 hover:bg-white/5"><Settings className="h-3.5 w-3.5" />Ekrany TV — parowanie i ustawienia</Link>
        </div>
      )}
    </div>
  );
}
