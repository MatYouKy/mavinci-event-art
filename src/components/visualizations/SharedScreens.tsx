'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import ScreenMockup from '@/components/crm/visualizations/ScreenMockup';
import type { MockupImage } from '@/components/crm/visualizations/screenMockupDraw';
import { SCREEN_LAYOUT_DEFAULT, screenGroups, screenInfoLines, type ScreenGroup } from '@/lib/CRM/visualizations/screenLayout';
import type { SharedScene, SharedVisualization } from '@/lib/visualizations/visualizationShare.server';

const dateText = (value: string) => new Date(value).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });

/** Jeden ekran: makieta (obraz z ekranu — już ułożony) i opis skali materiału. */
function ScreenCard({ group, url }: { group: ScreenGroup; url: string | null }) {
  const [material, setMaterial] = useState<MockupImage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) { setFailed(true); return; }
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => setMaterial({ image, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => setFailed(true);
    image.src = url;
    return () => { image.onload = null; image.onerror = null; };
  }, [url]);
  // Opis: oryginał i ułożenie z edytora; bez ułożenia — obraz z ekranu wypełnia ekran.
  const info = group.source && group.layout
    ? screenInfoLines(group, group.layout, [group.source.width, group.source.height], !!group.video)
    : material ? screenInfoLines(group, SCREEN_LAYOUT_DEFAULT, [material.width, material.height], !!group.video) : [];
  const shown = info.filter((line) => line.label !== 'Rozdzielczość ekranu' || !line.tone);
  return (
    <div className="grid gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0">
        {failed ? <p className="text-sm text-white/60">Podgląd ekranu jest chwilowo niedostępny — odśwież stronę.</p>
          : !material ? <p className="flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Wczytuję ekran…</p>
            : <ScreenMockup group={group} material={material} layout={SCREEN_LAYOUT_DEFAULT} />}
      </div>
      <div className="space-y-2">
        <p className="text-sm text-white">{group.panels.map((panel) => panel.name).join(' + ')}</p>
        <dl className="space-y-1.5 text-xs">
          {shown.map((line) => (
            <div key={line.label}>
              <dt className="text-white/50">{line.label}</dt>
              <dd className={line.tone === 'warn' ? 'text-amber-300' : line.tone === 'ok' ? 'text-emerald-300' : 'text-white/85'}>{line.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/**
 * Link dla klienta → „Ekran LED — materiał i skala” (u496): makieta każdego ekranu LED z materiałem (kabinety, skala, zbliżenie
 * piksel po pikselu, opis skali) i „Akceptuję materiał i skalę” (imię i nazwisko) — zapis przez `/bridge/public/visualization-share/
 * screens`. Ekran zmieniony po akceptacji — akceptacja znika (klient akceptuje od nowa).
 */
export default function SharedScreens({ token, live, screens }: { token: string; live: SharedScene; screens: SharedVisualization['screens'] }) {
  const groups = useMemo(
    () => screenGroups(live.scene.items, (item) => (item.equipmentId ? live.catalog[item.equipmentId]?.catalog ?? null : null)),
    [live],
  );
  const [approval, setApproval] = useState(screens.approval);
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!screens.signature || !groups.length) return null;

  const accept = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const clean = name.trim();
    if (clean.length < 2) { setError('Wpisz imię i nazwisko.'); return; }
    setSending(true);
    setError(null);
    try {
      const response = await fetch('/bridge/public/visualization-share/screens', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, name: clean, signature: screens.signature }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) { setError(payload?.error || 'Nie udało się zapisać akceptacji — spróbuj ponownie.'); return; }
      setApproval(payload.approval ?? { name: clean, at: new Date().toISOString() });
    } catch {
      setError('Brak połączenia — spróbuj ponownie.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="space-y-4 print:hidden" aria-label="Ekran LED — materiał i skala" onContextMenu={(e) => e.preventDefault()}>
      <div className="space-y-1">
        <h2 className="text-xl uppercase text-white md:text-2xl" style={{ fontFamily: 'var(--heading, inherit)' }}>Ekran LED — materiał i skala</h2>
        <p className="text-sm text-white/60">Tak materiał wypełni ekran: kabinety, skala i zbliżenie piksel po pikselu. Kliknij ekran, aby obejrzeć inne miejsce z bliska.</p>
      </div>
      {groups.map((group) => <ScreenCard key={group.key} group={group} url={live.graphics[group.image] ?? null} />)}
      {approval ? (
        <p className="inline-flex items-center gap-2 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />Zaakceptowano materiał i skalę: {approval.name}, {dateText(approval.at)}
        </p>
      ) : (
        <form onSubmit={accept} className="flex flex-wrap items-center gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Imię i nazwisko" aria-label="Imię i nazwisko"
            className="min-w-[14rem] flex-1 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-[color:var(--accent)] sm:flex-none" />
          <button type="submit" disabled={sending}
            className="inline-flex items-center gap-2 rounded-full bg-[color:var(--accent)] px-5 py-2 text-sm font-medium text-black disabled:opacity-60">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Akceptuję materiał i skalę
          </button>
        </form>
      )}
      {error && <p className="text-sm text-red-300">{error}</p>}
    </section>
  );
}
