'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Box, ChevronLeft, ChevronRight, Globe, Mail, Pause, Phone, Play, RefreshCw } from 'lucide-react';
import type { SharedVisualization } from '@/lib/visualizations/visualizationShare.server';

/*
 * Strona linku wizualizacji dla klienta: scena w 3D z zapisanej wersji (`SharedSceneViewer`, od u406 — obracanie, przesuwanie,
 * przybliżanie, widoki z góry, z przodu i z boku, warstwy), a gdy przeliczenie odpowiada scenie — obracany podgląd z wizualizatora
 * (8 widoków dookoła — przeciągnij albo „Obracaj”), scena z widowni, cała sala, rzut, „Zobacz u siebie” (AR Quick Look na iPhonie
 * i iPadzie — model USDZ). Barwy, logo i font nagłówków z księgi znaku firmy (jak `/pobierz/<token>`). Od u410 znak wodny: obrazy
 * z wizualizatora mają go w pliku, scena 3D — nakładkę; wydruk strony pokazuje zamiast wizualizacji informację o linku, a menu
 * „zapisz obraz” na obrazach jest wyłączone. Od u434 pierwszy ekran bez przewijania: logo, nazwa z liczbą stołów i miejsc
 * na środku, scena 3D na całą resztę wysokości okna i warstwy po jej prawej stronie; obracany podgląd i widoki — niżej.
 * Od u577 strona nie zostaje przy starej wersji: co 30 s (karta na wierzchu) sprawdza wersję linku — nowsza: pasek „Wizualizacja
 * została zaktualizowana · Pokaż”; po powrocie do karty albo okna z nowszą wersją — od razu wczytuje ją sama.
 */

const VERSION_CHECK_MS = 30_000;

/**
 * Nowsza wersja treści linku (zapis sceny albo przeliczenie): `true` — pokazać pasek. Powrót do karty lub okna przy nowszej
 * wersji — przeładowanie strony (klient nie był w trakcie oglądania, nic mu nie przeskoczy pod ręką).
 */
function useNewerVersion(token: string, version: string) {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let stopped = false;
    let away = false;
    const check = async (reload: boolean) => {
      try {
        const response = await fetch('/bridge/public/visualization-share/state', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), cache: 'no-store',
        });
        if (!response.ok) return;
        const data = (await response.json()) as { version?: unknown };
        if (stopped || typeof data.version !== 'string' || data.version === version) return;
        if (reload) window.location.reload();
        else setNewer(true);
      } catch {
        // Bez sieci — kolejna próba przy następnym sprawdzeniu.
      }
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) void check(false);
    }, VERSION_CHECK_MS);
    const leave = () => { away = true; };
    const back = () => {
      if (document.hidden || !away) return;
      away = false;
      void check(true);
    };
    const visibility = () => (document.hidden ? leave() : back());
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
    };
  }, [token, version]);
  return newer;
}

// Widok 3D tylko w przeglądarce (WebGL); do wczytania — szare pole tej samej wysokości.
const SharedSceneViewer = dynamic(() => import('./SharedSceneViewer'), {
  ssr: false,
  loading: () => <div className="h-full min-h-[300px] animate-pulse rounded-2xl bg-white/5" aria-label="Wczytywanie sceny 3D" />,
});
// „Ekran LED — materiał i skala” (u496) — makieta ekranu rysowana w przeglądarce, pod pierwszym ekranem strony.
const SharedScreens = dynamic(() => import('./SharedScreens'), { ssr: false });

export default function SharedVisualizationView({ view, token }: { view: SharedVisualization; token: string }) {
  const { brand } = view;
  const [frame, setFrame] = useState(0);
  const [spinning, setSpinning] = useState(true);
  const [ar, setAr] = useState(false);
  const drag = useRef<{ x: number; frame: number } | null>(null);
  const count = view.turntable.length;
  const newer = useNewerVersion(token, view.version);

  useEffect(() => {
    const link = document.createElement('a');
    setAr(!!link.relList?.supports?.('ar'));
  }, []);

  useEffect(() => {
    if (!spinning || count < 2) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % count), 1400);
    return () => clearInterval(timer);
  }, [spinning, count]);

  const onDown = (event: PointerEvent) => {
    setSpinning(false);
    (event.target as Element).setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, frame };
  };
  const onMove = (event: PointerEvent) => {
    if (!drag.current || count < 2) return;
    const step = Math.round((event.clientX - drag.current.x) / 60);
    setFrame(((drag.current.frame - step) % count + count) % count);
  };
  const style = {
    '--accent': brand.accent,
    ...(brand.headingFontFamily ? { '--heading': `'${brand.headingFontFamily}', 'Atom', sans-serif` } : {}),
  } as CSSProperties;
  const site = brand.website ? brand.website.replace(/^https?:\/\//i, '').replace(/\/$/, '') : null;
  // Pod sceną są jeszcze obracany podgląd i widoki z wizualizatora — inaczej stopka mieści się na pierwszym ekranie (bez przewijania).
  // Od u496 także „Ekran LED — materiał i skala” (makieta ekranu i akceptacja klienta).
  const below = count > 0 || view.views.length > 0 || !!view.screens.signature;
  const footer = (compact: boolean) => (
    <footer className={`border-t border-white/10 text-center ${compact ? 'shrink-0 space-y-1 pt-3' : 'space-y-3 pt-6'}`}>
      <p className="text-xs text-white/40">Wizualizacja poglądowa — ostateczne ustawienie potwierdzamy po wizji lokalnej.</p>
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-white/60">
        {brand.email && <a href={`mailto:${brand.email}`} className="inline-flex items-center gap-1.5 hover:text-white"><Mail className="h-4 w-4" />{brand.email}</a>}
        {brand.phone && <a href={`tel:${brand.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-white"><Phone className="h-4 w-4" />{brand.phone}</a>}
        {site && <a href={/^https?:\/\//i.test(brand.website || '') ? brand.website! : `https://${site}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-white"><Globe className="h-4 w-4" />{site}</a>}
      </div>
    </footer>
  );

  return (
    <main className="mx-auto max-w-[1600px] px-4 md:px-8" style={style}>
      {newer && (
        <div className="fixed inset-x-0 top-3 z-50 flex justify-center px-4 print:hidden" role="status">
          <div className="flex items-center gap-3 rounded-full border border-[color:var(--accent)] bg-black/85 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg backdrop-blur">
            <RefreshCw className="h-4 w-4 shrink-0 text-[color:var(--accent)]" aria-hidden />
            <span>Wizualizacja została zaktualizowana</span>
            <button type="button" onClick={() => window.location.reload()}
              className="rounded-full bg-[color:var(--accent)] px-3 py-1 text-sm font-medium text-black hover:opacity-90">Pokaż</button>
          </div>
        </div>
      )}
      {brand.headingFontFamily && brand.headingFontUrl && (
        <style>{`@font-face{font-family:'${brand.headingFontFamily}';src:url('${brand.headingFontUrl.replace(/['"\\)]/g, '')}');font-display:swap;}`}</style>
      )}
      {/* Pierwszy ekran (u434): nagłówek i scena na wysokość okna — sterowanie sceną bez przewijania strony. */}
      <div className="flex h-[100dvh] min-h-[480px] flex-col gap-3 py-4 md:gap-4 md:py-5 print:h-auto print:min-h-0">
        {/* Logo z lewej, nazwa i liczba stołów na środku strony, „Wizualizacja” z prawej. */}
        <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-4">
          {brand.logoUrl
            ? <Image src={brand.logoUrl} alt={brand.name} width={220} height={56} unoptimized
              className="h-10 w-auto max-w-[160px] justify-self-start object-contain md:h-12" />
            : <span className="justify-self-start text-lg text-[color:var(--accent)]">{brand.name}</span>}
          <div className="min-w-0 max-w-[60vw] text-center">
            <h1 className="truncate text-2xl uppercase leading-tight text-white md:text-3xl" style={{ fontFamily: 'var(--heading, inherit)' }}>{view.name}</h1>
            <p className="truncate text-sm text-white/60">
              {[view.locationName, view.tables ? `${view.tables} stołów · ${view.seats} miejsc` : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          <span className="hidden justify-self-end text-xs uppercase tracking-[0.2em] text-white/50 sm:block">Wizualizacja</span>
        </header>

        <p className="hidden rounded-2xl border border-black/20 p-6 text-center text-black print:block">
          Wizualizacja jest chroniona i dostępna tylko online{view.watermark.text ? ` — ${view.watermark.text}` : ''}. Prosimy o kontakt, jeśli potrzebują
          Państwo materiałów do druku.
        </p>

        <section aria-label="Scena w 3D" className="min-h-0 flex-1 print:hidden">
          <SharedSceneViewer live={view.live} watermark={view.watermark} />
        </section>
        {!below && footer(true)}
      </div>

      {below && (
        <div className="space-y-8 pb-8 pt-4 md:pb-12">
          {count > 0 && (
            <section className="space-y-3 print:hidden" onContextMenu={(e) => e.preventDefault()}>
              <div
                className="relative cursor-grab overflow-hidden rounded-2xl bg-[#eceef2] active:cursor-grabbing"
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={() => { drag.current = null; }}
                onPointerCancel={() => { drag.current = null; }}
                role="img"
                aria-label={`Widok sceny, ujęcie ${frame + 1} z ${count} — przeciągnij, żeby obrócić`}
              >
                {view.turntable.map((url, index) => (
                  <Image key={url} src={url} alt="" width={1200} height={720} unoptimized draggable={false} priority={index === 0}
                    className={`h-auto w-full select-none ${index === frame ? 'relative' : 'absolute inset-0 opacity-0'}`} />
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
                <button type="button" className="rounded-full border border-white/15 p-2 text-white/80 hover:bg-white/10" aria-label="Poprzedni widok"
                  onClick={() => { setSpinning(false); setFrame((f) => (f - 1 + count) % count); }}><ChevronLeft className="h-4 w-4" /></button>
                <button type="button" className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-white/80 hover:bg-white/10"
                  onClick={() => setSpinning((s) => !s)}>
                  {spinning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{spinning ? 'Zatrzymaj' : 'Obracaj'}
                </button>
                <button type="button" className="rounded-full border border-white/15 p-2 text-white/80 hover:bg-white/10" aria-label="Następny widok"
                  onClick={() => { setSpinning(false); setFrame((f) => (f + 1) % count); }}><ChevronRight className="h-4 w-4" /></button>
              </div>
            </section>
          )}

          {view.usdz && ar && count > 0 && (
            <section className="mx-auto max-w-md space-y-2 text-center print:hidden">
              {/* AR Quick Look: link z jednym obrazkiem w środku — Safari dokłada znak AR i otwiera model w przestrzeni. */}
              <a rel="ar" href={view.usdz} className="block overflow-hidden rounded-2xl border border-[color:var(--accent)]">
                <Image src={view.turntable[0]} alt="Model 3D sceny — zobacz w rozszerzonej rzeczywistości" width={1200} height={720} unoptimized className="h-auto w-full" />
              </a>
              <p className="inline-flex items-center gap-2 text-sm text-white/70"><Box className="h-4 w-4 text-[color:var(--accent)]" />Dotknij, żeby postawić scenę w swoim otoczeniu (AR)</p>
            </section>
          )}

          <SharedScreens token={token} live={view.live} screens={view.screens} />

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 print:hidden" onContextMenu={(e) => e.preventDefault()}>
            {view.views.map((v) => (
              <figure key={v.key} className={`space-y-2 ${v.key === 'rzut_png' ? 'md:col-span-2' : ''}`}>
                <a href={v.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl bg-[#eceef2]">
                  <Image src={v.url} alt={v.label} width={1500} height={900} unoptimized draggable={false} className="h-auto w-full select-none" />
                </a>
                <figcaption className="text-xs uppercase tracking-wide text-white/50">{v.label}</figcaption>
              </figure>
            ))}
          </section>
          {footer(false)}
        </div>
      )}
    </main>
  );
}
