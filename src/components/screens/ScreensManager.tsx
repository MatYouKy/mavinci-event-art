'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, Clock, Link2, Loader2, Moon, PenTool, Sun, Target, Trash2, Tv } from 'lucide-react';
import EventStepDialog from '@/components/crm/events/steps/EventStepDialog';
import { SCREENS_HELP } from '@/lib/screens/screensHelp';
import { useSnackbar } from '@/contexts/SnackbarContext';
import type { ScreenSettings, ScreenSummary } from '@/lib/screens/screenShared';
import type { WhiteboardSummary } from '@/lib/whiteboards/whiteboardShared';
import { todayWarsaw, weekStart } from '@/lib/weekly/weeklyShared';
import { listWhiteboards } from '@/components/whiteboards/whiteboardApi';
import { listScreens, pingScreen, screensPost, showOnScreen } from './screensApi';

/*
 * Ekrany TV (u564): parowanie (administrator wpisuje kod z telewizora — kod i QR pokazuje strona `/ekran`), nazwy,
 * odłączanie; przełączanie co pokazuje ekran — każdy pracownik (tablica, weekly bieżącego tygodnia, wygaszacz z zegarem).
 */
/** Ustawienia przewijania list na weekly (administrator): czas płynnego przesunięcia i postoju między pozycjami. */
function ScreenScrollSettings({ screen, onSaved }: { screen: ScreenSummary; onSaved: () => void }) {
  const { showSnackbar } = useSnackbar();
  const [transition, setTransition] = useState(String(screen.settings?.scrollTransition ?? 0.6));
  const [pause, setPause] = useState(String(screen.settings?.scrollPause ?? 1.5));
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<ScreenSettings['theme']>(screen.settings?.theme ?? 'dark');
  const changed = Number(transition) !== (screen.settings?.scrollTransition ?? 0.6) || Number(pause) !== (screen.settings?.scrollPause ?? 1.5);
  const save = async (nextTheme: ScreenSettings['theme'] = theme) => {
    setBusy(true);
    try {
      const result = await screensPost<{ ok: true; settings: ScreenSettings; liveKey: string | null }>('settings', {
        id: screen.id, settings: { scrollTransition: Number(transition.replace(',', '.')), scrollPause: Number(pause.replace(',', '.')), theme: nextTheme },
      });
      setTheme(result.settings.theme);
      setTransition(String(result.settings.scrollTransition));
      setPause(String(result.settings.scrollPause));
      if (result.liveKey) await pingScreen(result.liveKey, 'control').catch(() => undefined);
      showSnackbar('Zapisano — ekran od razu przełącza się na nowe ustawienia.', 'success');
      onSaved();
    } catch (cause) {
      showSnackbar((cause as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const input = 'w-20 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-2 py-1.5 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';
  return (
    <div className="space-y-4 border-t border-[#d3bb73]/10 pt-3">
      <div>
        <p className="mb-2 text-xs uppercase tracking-wider text-[#e5e4e2]/45">Motyw ekranu</p>
        <div className="inline-flex overflow-hidden rounded-lg border border-[#d3bb73]/25">
          {([['dark', 'Ciemny', Moon], ['light', 'Jasny', Sun]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" disabled={busy} onClick={() => { setTheme(value); void save(value); }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm ${theme === value ? 'bg-[#d3bb73]/20 text-[#d3bb73]' : 'text-[#e5e4e2]/70 hover:bg-white/5'}`}>
              <Icon className="h-4 w-4" />{label}
            </button>
          ))}
        </div>
        <span className="ml-3 text-xs text-[#e5e4e2]/40">Tablica, weekly i zegar na tym ekranie</span>
      </div>
      <div>
      <p className="mb-2 text-xs uppercase tracking-wider text-[#e5e4e2]/45">Przewijanie list na weekly</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-[#e5e4e2]/60">Przejście (s)<br />
          <input value={transition} onChange={(e) => setTransition(e.target.value)} inputMode="decimal" className={`mt-1 ${input}`} title="Jak długo trwa płynne przesunięcie o jedną pozycję (0,1–5 s)" />
        </label>
        <label className="text-xs text-[#e5e4e2]/60">Postój (s)<br />
          <input value={pause} onChange={(e) => setPause(e.target.value)} inputMode="decimal" className={`mt-1 ${input}`} title="Jak długo pozycja stoi przed kolejnym przesunięciem (0–60 s)" />
        </label>
        <button type="button" disabled={busy || !changed} onClick={() => void save()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/40 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-40">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Zapisz
        </button>
        <span className="text-xs text-[#e5e4e2]/40">Jedna pozycja co {(Number(transition.replace(',', '.')) + Number(pause.replace(',', '.')) || 0).toLocaleString('pl-PL')} s</span>
      </div>
      </div>
    </div>
  );
}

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
  const [helpOpen, setHelpOpen] = useState(false);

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
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-light text-[#e5e4e2]"><Tv className="h-6 w-6 text-[#d3bb73]" />Ekrany TV</h1>
          <button type="button" onClick={() => setHelpOpen(true)} aria-label="Instrukcja: jak podłączyć ekran (Sony Bravia, Samsung, inne)"
            title="Jak podłączyć ekran" className="rounded-full p-1 text-[#e5e4e2]/35 transition-colors hover:bg-white/5 hover:text-[#d3bb73]">
            <CircleHelp className="h-4 w-4" />
          </button>
          <Link href="/crm/weekly?goal=new" className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90">
            <Target className="h-4 w-4" />Dodaj cel na weekly
          </Link>
          <Link href="/crm/weekly" className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 px-4 py-2 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10">
            Cele i uczestnicy weekly
          </Link>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-[#e5e4e2]/60">
          Telewizor w sali pokazuje tablicę na żywo, weekly albo zegar. Na Sony Bravia — aplikacja „Ekran Mavinci”, na Samsungu — przeglądarka
          z adresem <span className="text-[#d3bb73]">mavinci.pl/ekran</span>. Przełączać możesz też przyciskiem „Pokaż na TV” w tablicy i w weekly. Cele, kierunek firmy i decyzje na ekranie weekly
          ustawiasz w <Link href="/crm/weekly" className="text-[#d3bb73] hover:underline">Weekly</Link> (przy celu: „Pokazuj na ekranie TV”).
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
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy !== null} onClick={() => void run(`idle-${screen.id}`, () => showOnScreen(screen.id, 'idle'))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm ${screen.mode === 'idle' ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/80'}`}>
                  <Clock className="h-4 w-4" />Zegar
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void run(`weekly-${screen.id}`, () => showOnScreen(screen.id, 'weekly', { week: weekStart(todayWarsaw()) }))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm ${screen.mode === 'weekly' ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/80'}`}>
                  <Target className="h-4 w-4" />Weekly
                </button>
                <label className={`flex min-w-[16rem] max-w-[26rem] flex-1 items-center gap-2 rounded-lg border px-3 py-1 text-sm ${screen.mode === 'whiteboard' ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/80'}`}>
                  <PenTool className="h-4 w-4 shrink-0" />
                  <select value={screen.mode === 'whiteboard' ? screen.boardId || '' : ''} disabled={busy !== null}
                    onChange={(e) => { if (e.target.value) void run(`board-${screen.id}`, () => showOnScreen(screen.id, 'whiteboard', { boardId: e.target.value })); }}
                    title={screen.mode === 'whiteboard' ? screen.boardTitle || undefined : undefined}
                    className="min-w-0 flex-1 truncate bg-transparent py-1 text-sm text-inherit focus:outline-none">
                    <option value="">Wybierz tablicę…</option>
                    {boards.map((board) => <option key={board.id} value={board.id}>{board.title}</option>)}
                  </select>
                </label>
              </div>
              {canManage && <ScreenScrollSettings key={`${screen.id}-${screen.settings?.scrollTransition}-${screen.settings?.scrollPause}-${screen.settings?.theme}`} screen={screen} onSaved={() => void load()} />}
            </div>
          ))}
        </div>
      )}
      <EventStepDialog open={helpOpen} wide title="Jak podłączyć ekran" description="Sony Bravia, Samsung, LG i inne ekrany — parowanie, instalacja i rozwiązywanie problemów." onClose={() => setHelpOpen(false)}>
        <div className="space-y-5">
          {SCREENS_HELP.map((section) => (
            <section key={section.title}>
              <h3 className="mb-1.5 text-sm font-medium text-[#d3bb73]">{section.title}</h3>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-[#e5e4e2]/80 marker:text-[#e5e4e2]/35">
                {section.items.map((item) => <li key={item}>{item}</li>)}
              </ol>
            </section>
          ))}
        </div>
      </EventStepDialog>
      <p className="text-xs text-[#e5e4e2]/40">Tablice: <Link href="/crm/whiteboards" className="text-[#d3bb73] hover:underline">lista tablic</Link> · <Link href="/crm/weekly" className="text-[#d3bb73] hover:underline">Weekly</Link></p>
    </main>
  );
}
