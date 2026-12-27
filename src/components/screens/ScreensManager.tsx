'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Link2, Loader2, PenTool, Target, Trash2, Tv } from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import type { ScreenSummary } from '@/lib/screens/screenShared';
import type { WhiteboardSummary } from '@/lib/whiteboards/whiteboardShared';
import { todayWarsaw, weekStart } from '@/lib/weekly/weeklyShared';
import { listWhiteboards } from '@/components/whiteboards/whiteboardApi';
import { listScreens, screensPost, showOnScreen } from './screensApi';

/*
 * Ekrany TV (u564): parowanie (administrator wpisuje kod z telewizora — kod i QR pokazuje strona `/ekran`), nazwy,
 * odłączanie; przełączanie co pokazuje ekran — każdy pracownik (tablica, weekly bieżącego tygodnia, wygaszacz z zegarem).
 */
export default function ScreensManager() {
  const params = useSearchParams();
  const { showSnackbar } = useSnackbar();
  const [screens, setScreens] = useState<ScreenSummary[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [boards, setBoards] = useState<WhiteboardSummary[]>([]);
  const [code, setCode] = useState(params.get('code') || '');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ device: string; ip: string | null; sameNetwork: boolean } | { error: string } | null>(null);
  const [otherNetwork, setOtherNetwork] = useState(false);

  // Zanim administrator sparuje ekran: co to za urządzenie i czy stoi w tej samej sieci (chroni przed podsuniętym kodem).
  useEffect(() => {
    setOtherNetwork(false);
    if (code.length !== 6 || !canManage) { setPreview(null); return; }
    let cancelled = false;
    screensPost<{ device: string; ip: string | null; sameNetwork: boolean }>('preview', { code })
      .then((data) => { if (!cancelled) setPreview(data); })
      .catch((cause) => { if (!cancelled) setPreview({ error: (cause as Error).message }); });
    return () => { cancelled = true; };
  }, [code, canManage]);

  const load = useCallback(async () => {
    try {
      const data = await listScreens();
      setScreens(data.screens);
      setCanManage(data.canManage);
    } catch (cause) {
      showSnackbar((cause as Error).message, 'error');
      setScreens([]);
    }
  }, [showSnackbar]);

  useEffect(() => {
    void load();
    listWhiteboards().then((data) => setBoards(data.boards)).catch(() => setBoards([]));
    const timer = setInterval(() => void load(), 20_000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (key: string, action: () => Promise<unknown>, success?: string) => {
    setBusy(key);
    try {
      await action();
      if (success) showSnackbar(success, 'success');
      await load();
    } catch (cause) {
      showSnackbar((cause as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const pair = () => run('pair', async () => {
    await screensPost('pair', { code, name: name.trim() || 'Ekran', otherNetwork });
    setCode('');
    setName('');
  }, 'Ekran sparowany — za chwilę pokaże wygaszacz.');

  const field = 'rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';
  return (
    <main className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-light text-[#e5e4e2]"><Tv className="h-6 w-6 text-[#d3bb73]" />Ekrany TV</h1>
        <p className="mt-1 max-w-3xl text-sm text-[#e5e4e2]/60">
          Telewizor w sali pokazuje tablicę na żywo, weekly albo zegar. Na Sony Bravia — aplikacja „Ekran Mavinci”, na Samsungu — przeglądarka
          z adresem <span className="text-[#d3bb73]">mavinci.pl/ekran</span>. Przełączać możesz też przyciskiem „Pokaż na TV” w tablicy i w weekly.
        </p>
      </div>

      {canManage && (
        <section className="rounded-2xl border border-[#d3bb73]/15 bg-[#1c1f33] p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg text-[#e5e4e2]"><Link2 className="h-5 w-5 text-[#d3bb73]" />Sparuj nowy ekran</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-[#e5e4e2]/70">Kod z telewizora<br />
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="123456"
                className={`${field} mt-1 w-40 text-center text-lg tracking-[0.3em]`} />
            </label>
            <label className="text-sm text-[#e5e4e2]/70">Nazwa<br />
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Np. Sala spotkań" className={`${field} mt-1 w-64`} />
            </label>
            <button type="button" disabled={code.length !== 6 || busy === 'pair' || !preview || 'error' in preview || (!preview.sameNetwork && !otherNetwork)} onClick={() => void pair()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
              {busy === 'pair' && <Loader2 className="h-4 w-4 animate-spin" />}Sparuj
            </button>
          </div>
          {preview && ('error' in preview ? (
            <p className="mt-3 text-sm text-amber-300">{preview.error}</p>
          ) : (
            <div className={`mt-3 rounded-lg border p-3 text-sm ${preview.sameNetwork ? 'border-emerald-400/30 bg-emerald-400/5' : 'border-red-400/40 bg-red-400/10'}`}>
              <p className="text-[#e5e4e2]">Urządzenie: <b>{preview.device}</b>{preview.ip ? ` · adres ${preview.ip}` : ''}</p>
              {preview.sameNetwork ? (
                <p className="mt-1 flex items-center gap-1.5 text-emerald-300"><CheckCircle2 className="h-4 w-4" />Ta sama sieć co Twoja — to ekran z firmy.</p>
              ) : (
                <>
                  <p className="mt-1 flex items-start gap-1.5 text-red-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    Ten ekran jest w innej sieci niż Ty. Jeśli ktoś przesłał Ci kod (mailem, telefonem), nie paruj — taki ekran widziałby nasze tablice i weekly.
                    Najlepiej paruj na miejscu, w Wi-Fi firmy.</p>
                  <label className="mt-2 flex items-center gap-2 text-[#e5e4e2]/80">
                    <input type="checkbox" checked={otherNetwork} onChange={(e) => setOtherNetwork(e.target.checked)} />
                    Widzę ten kod na naszym telewizorze (np. telewizor w innej sieci niż mój komputer)
                  </label>
                </>
              )}
            </div>
          ))}
        </section>
      )}

      {!screens ? <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Ładowanie…</p> : !screens.length ? (
        <div className="rounded-2xl border border-dashed border-[#d3bb73]/20 p-8 text-center text-sm text-[#e5e4e2]/60">
          Brak ekranów. Otwórz na telewizorze <span className="text-[#d3bb73]">mavinci.pl/ekran</span> (albo aplikację na Sony) i wpisz tutaj pokazany kod.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {screens.map((screen) => (
            <div key={screen.id} className="space-y-4 rounded-2xl border border-[#d3bb73]/15 bg-[#1c1f33] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-base text-[#e5e4e2]">
                    <span className={`h-2.5 w-2.5 rounded-full ${screen.online ? 'bg-emerald-400' : 'bg-[#e5e4e2]/25'}`} />{screen.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#e5e4e2]/50">
                    {screen.online ? `Włączony${screen.lastIp ? ` · ${screen.lastIp}` : ''}` : screen.lastSeenAt ? `Ostatnio ${new Date(screen.lastSeenAt).toLocaleString('pl-PL')}` : 'Jeszcze się nie odezwał'}
                    {' · '}Pokazuje: {screen.mode === 'whiteboard' ? `tablicę „${screen.boardTitle || '—'}”` : screen.mode === 'weekly' ? 'weekly' : 'zegar'}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-1">
                    <button type="button" onClick={() => { const next = window.prompt('Nazwa ekranu', screen.name); if (next?.trim()) void run(`rename-${screen.id}`, () => screensPost('rename', { id: screen.id, name: next.trim() })); }}
                      className="rounded-lg px-2 py-1 text-xs text-[#e5e4e2]/60 hover:bg-white/5">Zmień nazwę</button>
                    <button type="button" onClick={() => { if (window.confirm(`Odłączyć ekran „${screen.name}”? Telewizor wróci do parowania.`)) void run(`remove-${screen.id}`, () => screensPost('remove', { id: screen.id }), 'Ekran odłączony'); }}
                      className="rounded-lg p-1.5 text-[#e5e4e2]/40 hover:bg-white/5 hover:text-red-300" aria-label="Odłącz ekran"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy !== null} onClick={() => void run(`idle-${screen.id}`, () => showOnScreen(screen.id, 'idle'))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${screen.mode === 'idle' ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/80'}`}>
                  <Clock className="h-4 w-4" />Zegar
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void run(`weekly-${screen.id}`, () => showOnScreen(screen.id, 'weekly', { week: weekStart(todayWarsaw()) }))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${screen.mode === 'weekly' ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/80'}`}>
                  <Target className="h-4 w-4" />Weekly
                </button>
                <label className="inline-flex items-center gap-1.5 text-sm text-[#e5e4e2]/80">
                  <PenTool className="h-4 w-4" />
                  <select value={screen.mode === 'whiteboard' ? screen.boardId || '' : ''} disabled={busy !== null}
                    onChange={(e) => { if (e.target.value) void run(`board-${screen.id}`, () => showOnScreen(screen.id, 'whiteboard', { boardId: e.target.value })); }}
                    className={`${field} py-1.5`}>
                    <option value="">Tablica…</option>
                    {boards.map((board) => <option key={board.id} value={board.id}>{board.title}</option>)}
                  </select>
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-[#e5e4e2]/40">Tablice: <Link href="/crm/whiteboards" className="text-[#d3bb73] hover:underline">lista tablic</Link> · <Link href="/crm/weekly" className="text-[#d3bb73] hover:underline">Weekly</Link></p>
    </main>
  );
}
