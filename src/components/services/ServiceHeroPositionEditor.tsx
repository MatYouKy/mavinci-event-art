'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Crosshair, Menu, Monitor, Smartphone, Star, X, ZoomIn } from 'lucide-react';
import { HERO_FRAME_DEFAULT, HERO_SCALE_MAX, type HeroFrame, type HeroScreen, type ServiceHeroMeta } from '@/lib/services/serviceHero';
import { FrameSlot as HeroSlot, Scaled, type Size } from './FrameSlot';

/*
 * Kadr zdjęcia głównego usługi (u556) na „żywej” stronie: makieta strony usługi na komputerze (okno przeglądarki 1280 px)
 * i na telefonie (390 px) z prawdziwym rozmiarem miejsca na zdjęcie, obie naraz. Zdjęcie chwyta się i przesuwa w makiecie
 * (idzie dokładnie za kursorem/palcem), kółko myszy albo suwak przybliża; w trakcie przeciągania widać przyciemnioną resztę
 * zdjęcia poza kadrem. Geometria taka jak na stronie: `object-fit: cover` + `object-position` + `scale` wokół tego punktu.
 */

/** Miejsce na zdjęcie w układzie strony (px CSS): komputer — kolumna 2/3 przy 1280 px (16:9), telefon — 390 px bez marginesów (4:3). */
const SLOT: Record<HeroScreen, { w: number; h: number }> = {
  desktop: { w: 805, h: Math.round((805 * 9) / 16) },
  mobile: { w: 342, h: Math.round((342 * 3) / 4) },
};

/** Napisy usługi w makiecie strony. */
type PageText = { title: string; description: string; category: string; premium: boolean };

function PageHeader({ text, mobile }: { text: PageText; mobile: boolean }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-3 py-1 text-xs text-[#d3bb73]">{text.category || 'Usługa'}</span>
        {text.premium && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d3bb73] bg-[#d3bb73]/20 px-3 py-1 text-xs text-[#d3bb73]">
            <Star className="h-3 w-3 fill-[#d3bb73]" />Premium
          </span>
        )}
      </div>
      <h1 className={`mb-4 font-light uppercase text-[#e5e4e2] ${mobile ? 'text-[30px] leading-tight' : 'text-5xl'}`}>{text.title || 'Nazwa usługi'}</h1>
      {text.description && <p className={`max-w-3xl font-light text-[#e5e4e2]/80 ${mobile ? 'text-base' : 'text-xl'}`}>{text.description}</p>}
    </>
  );
}

function SideCard() {
  return (
    <div className="rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-6">
      <p className="mb-3 text-lg uppercase tracking-wide text-[#e5e4e2]">Zainteresowany?</p>
      <p className="mb-5 text-sm leading-relaxed text-[#e5e4e2]/70">Skontaktuj się z nami, aby uzyskać szczegółową wycenę i omówić szczegóły realizacji.</p>
      <div className="rounded-lg bg-[#d3bb73] py-3 text-center text-sm text-[#1c1f33]">Zapytaj o wycenę</div>
    </div>
  );
}

export function ServiceHeroPositionEditor({ src, hero, page, onApply, onClose }: {
  src: string;
  hero: ServiceHeroMeta;
  page: PageText;
  onApply: (hero: ServiceHeroMeta) => void;
  onClose: () => void;
}) {
  const [screen, setScreen] = useState<HeroScreen>('desktop');
  const [frames, setFrames] = useState<Record<HeroScreen, HeroFrame>>({ desktop: hero.desktop, mobile: hero.mobile });
  const [natural, setNatural] = useState<Record<HeroScreen, Size | null>>({ desktop: null, mobile: null });
  const area = useRef<HTMLDivElement>(null);
  const [areaWidth, setAreaWidth] = useState(1000);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAreaWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Komputer ~72% szerokości, telefon reszta (na wąskim ekranie — jeden pod drugim).
  const stacked = areaWidth < 760;
  const desktopWidth = stacked ? areaWidth : Math.round(areaWidth * 0.7);
  const phoneWidth = stacked ? Math.min(300, areaWidth) : Math.min(300, areaWidth - desktopWidth - 24);
  const desktopZoom = desktopWidth / 1280;
  const phoneZoom = (phoneWidth - 20) / 390;

  const setFrame = useCallback((target: HeroScreen) => (next: HeroFrame) => setFrames((current) => ({ ...current, [target]: next })), []);
  const setDesktop = useCallback((next: HeroFrame) => setFrame('desktop')(next), [setFrame]);
  const setMobile = useCallback((next: HeroFrame) => setFrame('mobile')(next), [setFrame]);
  const activateDesktop = useCallback(() => setScreen('desktop'), []);
  const activateMobile = useCallback(() => setScreen('mobile'), []);
  const frame = frames[screen];
  const set = (next: Partial<HeroFrame>) => setFrames((current) => ({ ...current, [screen]: { ...current[screen], ...next } }));
  const mobileSrc = hero.mobileSrc || src;

  const phoneHeight = 760;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm md:p-6">
      <div className="flex max-h-full w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between gap-3 border-b border-[#d3bb73]/20 px-5 py-3">
          <div>
            <h3 className="text-xl font-medium text-[#e5e4e2]">Kadr zdjęcia głównego — podgląd strony</h3>
            <p className="text-xs text-[#e5e4e2]/50">Chwyć zdjęcie na makiecie i przesuń; kółko myszy przybliża. Komputer i telefon mają osobne kadry.</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-6 w-6" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div ref={area} className={`flex gap-6 ${stacked ? 'flex-col items-center' : 'items-start'}`}>
            {/* Komputer: okno przeglądarki 1280 px. */}
            <div className="shrink-0" onPointerDown={activateDesktop}>
              <p className={`mb-2 flex items-center gap-2 text-sm ${screen === 'desktop' ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/60'}`}><Monitor className="h-4 w-4" />Komputer</p>
              <div className={`overflow-hidden rounded-xl border bg-[#0f1119] ${screen === 'desktop' ? 'border-[#d3bb73]/60' : 'border-[#d3bb73]/15'}`}>
                <div className="flex items-center gap-1.5 border-b border-white/5 bg-black/40 px-3 py-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" /><span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" /><span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
                  <span className="ml-3 truncate rounded bg-white/5 px-3 py-0.5 text-[10px] text-[#e5e4e2]/50">mavinci.pl/uslugi/…</span>
                </div>
                <Scaled pageWidth={1280} pageHeight={860} width={desktopWidth - 2}>
                  <div className="h-full overflow-hidden bg-[#140a10]">
                    <div className="mx-6 mt-4 flex h-14 items-center justify-between rounded-full border border-[#d3bb73]/15 bg-[#2a0f1a]/80 px-8 text-xs uppercase tracking-widest text-[#e5e4e2]/70">
                      <img src="/logo-white.png" alt="" className="h-7 w-auto opacity-90" />
                      <span className="flex gap-8"><span>Portfolio</span><span>Zespół</span><span className="text-[#d3bb73]">Usługi</span><span>Oferta</span><span>Kontakt</span></span>
                    </div>
                    <div className="mx-auto max-w-7xl px-6 pb-4 pt-8"><PageHeader text={page} mobile={false} /></div>
                    <div className="mx-auto grid max-w-7xl grid-cols-3 gap-12 px-6">
                      <div className="col-span-2">
                        <HeroSlot src={src} slot={SLOT.desktop} frame={frames.desktop} natural={natural.desktop} active={screen === 'desktop'}
                          zoom={desktopZoom} onActivate={activateDesktop} onChange={setDesktop}
                          onNatural={(size) => setNatural((current) => (current.desktop ? current : { ...current, desktop: size }))} />
                        <p className="mt-6 text-xs uppercase tracking-widest text-[#e5e4e2]/50">Start › Usługi › <span className="text-[#d3bb73]">{page.title}</span></p>
                      </div>
                      <div><SideCard /></div>
                    </div>
                  </div>
                </Scaled>
              </div>
            </div>

            {/* Telefon: 390 px. */}
            <div className="shrink-0" onPointerDown={activateMobile}>
              <p className={`mb-2 flex items-center gap-2 text-sm ${screen === 'mobile' ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/60'}`}><Smartphone className="h-4 w-4" />Telefon</p>
              <div className={`rounded-[2rem] border-[10px] bg-black ${screen === 'mobile' ? 'border-[#2b2b2f] ring-2 ring-[#d3bb73]/60' : 'border-[#2b2b2f]'}`} style={{ width: phoneWidth }}>
                <div className="overflow-hidden rounded-[1.4rem]">
                  <Scaled pageWidth={390} pageHeight={phoneHeight} width={phoneWidth - 20}>
                    <div className="relative h-full overflow-hidden bg-[#140a10]">
                      <div className="flex h-6 items-center justify-between px-6 text-[11px] text-white/80"><span>12:30</span><span>●●● 5G</span></div>
                      <div className="mx-3 mt-1 flex h-12 items-center justify-between rounded-full border border-[#d3bb73]/15 bg-[#2a0f1a]/80 px-4">
                        <img src="/logo-white.png" alt="" className="h-5 w-auto opacity-90" />
                        <Menu className="h-5 w-5 text-[#e5e4e2]/80" />
                      </div>
                      <div className="px-6 pb-4 pt-6"><PageHeader text={page} mobile /></div>
                      <div className="px-6">
                        <HeroSlot src={mobileSrc} slot={SLOT.mobile} frame={frames.mobile} natural={natural.mobile} active={screen === 'mobile'}
                          zoom={phoneZoom} onActivate={activateMobile} onChange={setMobile}
                          onNatural={(size) => setNatural((current) => (current.mobile ? current : { ...current, mobile: size }))} />
                        <p className="mt-5 text-[11px] uppercase tracking-widest text-[#e5e4e2]/50">Start › Usługi › …</p>
                      </div>
                      <div className="absolute inset-x-3 bottom-3 flex gap-2">
                        <span className="flex-1 rounded-full border border-[#d3bb73]/30 bg-[#1c1f33] py-2.5 text-center text-xs text-[#d3bb73]">+48 698 212 279</span>
                        <span className="flex-1 rounded-full bg-[#d3bb73] py-2.5 text-center text-xs uppercase text-[#1c1f33]">Zapytaj o termin</span>
                      </div>
                    </div>
                  </Scaled>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[#d3bb73]/20 px-5 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] p-1">
              {(['desktop', 'mobile'] as HeroScreen[]).map((value) => (
                <button key={value} type="button" onClick={() => setScreen(value)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm ${screen === value ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70 hover:text-[#e5e4e2]'}`}>
                  {value === 'desktop' ? <Monitor className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}{value === 'desktop' ? 'Komputer' : 'Telefon'}
                </button>
              ))}
            </div>
            <label className="flex min-w-[220px] flex-1 items-center gap-3 text-sm text-[#e5e4e2]/70">
              <ZoomIn className="h-4 w-4 shrink-0" />
              <input type="range" min={1} max={HERO_SCALE_MAX} step={0.01} value={frame.scale} onChange={(e) => set({ scale: Number(e.target.value) })} className="w-full" />
              <span className="w-12 text-right tabular-nums">{frame.scale.toFixed(2)}×</span>
            </label>
            <button type="button" onClick={() => set(HERO_FRAME_DEFAULT)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:border-[#d3bb73]/40">
              <Crosshair className="h-4 w-4" />Środek
            </button>
            <button type="button" onClick={() => set(frames[screen === 'mobile' ? 'desktop' : 'mobile'])}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:border-[#d3bb73]/40">
              <Copy className="h-4 w-4" />{screen === 'mobile' ? 'Jak na komputerze' : 'Jak na telefonie'}
            </button>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-[#e5e4e2] hover:border-[#d3bb73]/40">Anuluj</button>
              <button type="button" onClick={() => onApply({ ...hero, desktop: frames.desktop, mobile: frames.mobile })}
                className="rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] hover:bg-[#d3bb73]/90">Zastosuj</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
