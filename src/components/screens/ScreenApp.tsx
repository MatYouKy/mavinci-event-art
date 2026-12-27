'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/browser';
import { SCREEN_STORAGE_KEY, SCREEN_TOPIC, type ScreenMode, type ScreenSettings } from '@/lib/screens/screenShared';
import type { WeeklyPayload } from '@/lib/weekly/weeklyShared';
import { BRAND_LOGO, WeeklyTvView } from './WeeklyTvView';

/*
 * Ekran TV (u564) — strona `/ekran` na telewizorze (aplikacja Android TV na Sony, przeglądarka na Samsungu).
 * 1. Bez parowania: duży kod i QR → administrator wpisuje kod w CRM (Ekrany TV); ekran odbiera swój sekret.
 * 2. Po parowaniu: co ~10 s pyta serwer o tryb (zmiana — pełny stan), na kanale `screen-live:<klucz>` odbiera
 *    przełączenia od razu, zmiany tablicy i kursory z edytorów (przekazują je osoby rysujące) i odświeżenia weekly.
 * Tryby: tablica (tylko do oglądania, sama dopasowuje widok do zawartości), weekly (widok na duży ekran), wygaszacz (zegar).
 */

const WhiteboardTv = dynamic(() => import('./WhiteboardTv'), { ssr: false });

type Pairing = { screenId: string; token: string; code: string; expiresAt: string };
type Device = { screenId: string; secret: string };
type State = {
  name: string; mode: ScreenMode; updatedAt: string; liveKey: string; settings?: ScreenSettings;
  board?: { id: string; title: string; elements: any[]; appState: Record<string, unknown>; files: string[] };
  weekly?: WeeklyPayload;
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/bridge/screen', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload?.error || 'Brak połączenia z CRM.'), { status: response.status, code: payload?.code ?? null });
  return payload as T;
}

const readDevice = (): Device | null => {
  try {
    const raw = window.localStorage.getItem(SCREEN_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.screenId && parsed?.secret ? parsed : null;
  } catch { return null; }
};

function Clock({ name }: { name: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 text-center">
      <img src={BRAND_LOGO} alt="Mavinci" className="h-32 w-auto" />
      <p className="text-[12vw] font-extralight leading-none tabular-nums text-[#e5e4e2]">{now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</p>
      <p className="text-3xl font-light capitalize text-[#e5e4e2]/60">{now.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <p className="mt-8 text-lg text-[#d3bb73]/70">{name}</p>
    </div>
  );
}

export default function ScreenApp() {
  const [device, setDevice] = useState<Device | null | undefined>(undefined);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [qr, setQr] = useState('');
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [weeklyTick, setWeeklyTick] = useState(0);
  const lastUpdate = useRef('');
  const channel = useRef<RealtimeChannel | null>(null);
  const [liveChannel, setLiveChannel] = useState<RealtimeChannel | null>(null);

  useEffect(() => {
    setDevice(readDevice());
    // Sygnał dla awaryjnego skryptu strony (`/ekran`): aplikacja ruszyła w tej przeglądarce.
    (window as any).__mavinciScreenReady = true;
  }, []);

  // Ekran nie gaśnie (gdzie przeglądarka pozwala).
  useEffect(() => {
    let lock: any = null;
    const request = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* brak wsparcia */ } };
    void request();
    const again = () => { if (document.visibilityState === 'visible') void request(); };
    document.addEventListener('visibilitychange', again);
    return () => { document.removeEventListener('visibilitychange', again); try { lock?.release(); } catch { /* */ } };
  }, []);

  // Parowanie.
  useEffect(() => {
    if (device !== null) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const start = async () => {
      try {
        const next = await call<Pairing>({ op: 'pairStart' });
        if (cancelled) return;
        setPairing(next);
        setError('');
        setQr(await QRCode.toDataURL(`${window.location.origin}/crm/screens?code=${next.code}`, { margin: 1, width: 360, color: { dark: '#100207', light: '#e5e4e2' } }));
        const poll = async () => {
          try {
            const status = await call<{ paired: boolean; secret?: string; liveKey?: string }>({ op: 'pairStatus', screenId: next.screenId, token: next.token });
            if (cancelled) return;
            if (status.paired && status.secret) {
              const saved = { screenId: next.screenId, secret: status.secret };
              window.localStorage.setItem(SCREEN_STORAGE_KEY, JSON.stringify(saved));
              setPairing(null);
              setDevice(saved);
              return;
            }
            timer = setTimeout(poll, 3000);
          } catch (cause) {
            if ((cause as { status?: number }).status === 410) { void start(); return; }
            timer = setTimeout(poll, 5000);
          }
        };
        timer = setTimeout(poll, 3000);
      } catch (cause) {
        setError((cause as Error).message);
        timer = setTimeout(start, 10_000);
      }
    };
    void start();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [device]);

  const loadState = useCallback(async (current: Device) => {
    const next = await call<State>({ op: 'state', ...current });
    lastUpdate.current = next.updatedAt;
    setState(next);
  }, []);

  const unpair = useCallback(() => {
    window.localStorage.removeItem(SCREEN_STORAGE_KEY);
    setState(null);
    setDevice(null);
  }, []);

  // Stan i odpytywanie co 10 s.
  useEffect(() => {
    if (!device) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const tick = async (first = false) => {
      try {
        if (first) await loadState(device);
        else {
          const ping = await call<{ updatedAt: string }>({ op: 'ping', ...device });
          if (ping.updatedAt !== lastUpdate.current) await loadState(device);
        }
        setError('');
      } catch (cause) {
        // Do parowania wraca tylko ekran odłączony w CRM (serwer odpowiada `code: 'revoked'`) — każdy inny błąd
        // (sieć, wdrożenie, problem bazy) tylko pokazuje komunikat i ekran ponawia, zachowując parowanie.
        if ((cause as { code?: string | null }).code === 'revoked') { unpair(); return; }
        setError((cause as Error).message);
      }
      if (!cancelled) timer = setTimeout(() => void tick(), 10_000);
    };
    void tick(true);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [device, loadState, unpair]);

  // Weekly: odświeżenie co minutę i na sygnał z CRM.
  useEffect(() => {
    if (!device || state?.mode !== 'weekly') return undefined;
    const timer = setInterval(() => void loadState(device).catch(() => undefined), 60_000);
    return () => clearInterval(timer);
  }, [device, state?.mode, loadState]);
  useEffect(() => {
    if (device && weeklyTick) void loadState(device).catch(() => undefined);
  }, [weeklyTick, device, loadState]);

  // Kanał na żywo ekranu.
  const liveKey = state?.liveKey;
  // Nowy kanał przy zmianie tablicy (edytor tablicy dokłada swoje nasłuchy do kanału, a stare znikają razem z nim).
  const boardKey = state?.mode === 'whiteboard' ? state.board?.id ?? '' : '';
  useEffect(() => {
    if (!device || !liveKey) return undefined;
    const topic = supabase.channel(SCREEN_TOPIC(liveKey), { config: { private: true, broadcast: { self: false } } });
    topic
      .on('broadcast', { event: 'control' }, () => { void loadState(device).catch(() => undefined); })
      .on('broadcast', { event: 'weekly' }, () => setWeeklyTick((value) => value + 1))
      .subscribe();
    channel.current = topic;
    setLiveChannel(topic);
    return () => { channel.current = null; setLiveChannel(null); void supabase.removeChannel(topic); };
  }, [device, liveKey, boardKey, loadState]);

  if (device === undefined) return <div className="flex h-full items-center justify-center text-2xl text-[#e5e4e2]/60">Uruchamianie ekranu…</div>;

  if (!device) {
    return (
      <div className="flex h-full items-center justify-center gap-16 p-10">
        <div className="max-w-xl space-y-6">
          <img src={BRAND_LOGO} alt="Mavinci" className="h-28 w-auto" />
          <h1 className="text-5xl font-light text-[#e5e4e2]">Ekran Mavinci</h1>
          <p className="text-2xl leading-relaxed text-[#e5e4e2]/70">W CRM otwórz <span className="text-[#d3bb73]">Tablice → Ekrany TV</span> i wpisz kod albo zeskanuj QR telefonem.</p>
          <p className="text-[7rem] font-light leading-none tracking-[0.2em] tabular-nums text-[#d3bb73]">{pairing ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}` : '··· ···'}</p>
          <p className="text-lg text-[#e5e4e2]/45">{pairing ? 'Kod ważny 10 minut — potem pojawi się nowy.' : 'Łączenie z CRM…'}</p>
          {error && <p className="text-lg text-amber-300">{error}</p>}
        </div>
        {qr && <img src={qr} alt="QR do parowania" className="h-80 w-80 rounded-2xl" />}
      </div>
    );
  }

  if (!state) {
    return <div className="flex h-full items-center justify-center text-2xl text-[#e5e4e2]/60">{error || 'Łączenie z CRM…'}</div>;
  }

  return (
    <div className={`relative h-full ${state.mode !== 'whiteboard' && state.settings?.theme === 'light' ? 'screen-light' : ''}`}>
      {/* Jasny motyw (ustawienie ekranu w „Ekrany TV”): weekly i zegar odwrócone jak jasny motyw tablicy — kolory marki
          zostają (obrót barwy), zdjęcia i logo nie są odwracane. Tablica ma własny jasny motyw Excalidraw. */}
      {state.mode !== 'whiteboard' && state.settings?.theme === 'light' && (
        <style>{'.screen-light { filter: invert(0.93) hue-rotate(180deg); background: #100207; } .screen-light img { filter: invert(1) hue-rotate(180deg); }'}</style>
      )}
      {state.mode === 'whiteboard' && state.board ? (
        <WhiteboardTv key={state.board.id} board={state.board} device={device} channel={liveChannel} theme={state.settings?.theme ?? 'dark'} />
      ) : state.mode === 'weekly' && state.weekly ? (
        <WeeklyTvView data={state.weekly} settings={state.settings} />
      ) : (
        <Clock name={state.name} />
      )}
      {error && <div className="absolute bottom-4 left-4 rounded-lg bg-black/70 px-4 py-2 text-base text-amber-300">{error} — ponawiam…</div>}
    </div>
  );
}
