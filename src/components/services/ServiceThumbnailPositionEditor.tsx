'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Crosshair, Monitor, Package, Smartphone, Star, X, ZoomIn } from 'lucide-react';
import { HERO_FRAME_DEFAULT, HERO_SCALE_MAX, type HeroFrame } from '@/lib/services/serviceHero';
import { FrameSlot, Scaled, type Size } from './FrameSlot';

/*
 * Kadr miniaturki usługi (u556) na makietach miejsc, w których naprawdę się pokazuje: karta kategorii na stronie głównej
 * („Nasze usługi” — miniaturka pierwszej usługi premium kategorii, 16:9), karta w katalogu /uslugi (16:9)
 * i karta „Podobne usługi” na stronach innych usług (pionowa: 8:9 na komputerze, 4:5 na telefonie) — na komputerze
 * i telefonie naraz. Jeden kadr dla wszystkich kart: przeciągnięcie albo przybliżenie w dowolnej makiecie zmienia wszystkie.
 */

type CardText = { title: string; description: string; premium: boolean; category: string; categoryDescription?: string };
type SlotKey = 'homeDesktop' | 'catalogDesktop' | 'relatedDesktop' | 'homeMobile' | 'catalogMobile' | 'relatedMobile';

/** Rozmiary zdjęcia w kartach (px strony): katalog — 3 kolumny przy 1280 px / 1 kolumna 390 px; podobne — karuzela 3 / 1. */
const SLOTS: Record<SlotKey, Size> = {
  homeDesktop: { w: 384, h: 216 },
  homeMobile: { w: 358, h: 201 },
  catalogDesktop: { w: 395, h: 222 },
  relatedDesktop: { w: 384, h: 432 },
  catalogMobile: { w: 342, h: 192 },
  relatedMobile: { w: 310, h: 388 },
};

function Placeholder({ w, h }: { w: number; h: number }) {
  return <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]/60" style={{ width: w, height: h }} />;
}

export function ServiceThumbnailPositionEditor({ src, frame: initial, card, onApply, onClose }: {
  src: string;
  frame: HeroFrame;
  card: CardText;
  onApply: (frame: HeroFrame) => void;
  onClose: () => void;
}) {
  const [frame, setFrame] = useState<HeroFrame>(initial);
  const [natural, setNatural] = useState<Size | null>(null);
  const [active, setActive] = useState<SlotKey>(card.premium ? 'homeDesktop' : 'catalogDesktop');
  const area = useRef<HTMLDivElement>(null);
  const [areaWidth, setAreaWidth] = useState(1100);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAreaWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const stacked = areaWidth < 820;
  const desktopWidth = stacked ? areaWidth : Math.round(areaWidth * 0.62);
  const phonesWidth = stacked ? areaWidth : areaWidth - desktopWidth - 24;
  const phoneWidth = Math.min(260, Math.floor((phonesWidth - 16) / 2));
  const desktopZoom = desktopWidth / 1232;
  const phoneZoom = (phoneWidth - 16) / 390;
  const onNatural = useCallback((size: Size) => setNatural((current) => current || size), []);
  const change = useCallback((next: HeroFrame) => setFrame(next), []);

  const slot = (key: SlotKey, zoom: number, rounded: string, overlay?: React.ReactNode) => (
    <FrameSlot src={src} slot={SLOTS[key]} frame={frame} natural={natural} active={active === key} zoom={zoom} rounded={rounded}
      onActivate={() => setActive(key)} onChange={change} onNatural={onNatural}>{overlay}</FrameSlot>
  );

  const catalogBody = (
    <div className="p-6">
      <div className="mb-3 flex items-start justify-between gap-2">
        <h3 className={`text-lg font-medium ${card.premium ? 'text-[#d3bb73]' : 'text-[#e5e4e2]'}`}>{card.title || 'Nazwa usługi'}</h3>
        {card.premium && <span className="flex shrink-0 items-center gap-1 rounded-full bg-[#d3bb73]/10 px-2 py-1 text-xs text-[#d3bb73]"><Star className="h-3 w-3 fill-[#d3bb73]" />Premium</span>}
      </div>
      {card.description && <p className="line-clamp-2 text-sm leading-relaxed text-[#e5e4e2]/60">{card.description}</p>}
    </div>
  );
  /** Strona główna („Nasze usługi”): karta kategorii z miniaturką jej pierwszej usługi premium. */
  const homeCard = (key: 'homeDesktop' | 'homeMobile', zoom: number) => (
    <div className="overflow-hidden rounded-2xl border border-[#d3bb73]/15 bg-gradient-to-br from-[#3a0c20]/90 to-[#18040c]/95" style={{ width: SLOTS[key].w }}>
      {slot(key, zoom, 'rounded-none')}
      <div className="p-6">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br from-[#d3bb73]/20 to-[#800020]/20"><Package className="h-7 w-7 text-[#d3bb73]" /></div>
        <h3 className="mb-3 text-lg font-light uppercase text-[#e5e4e2]">{card.category || 'Kategoria'}</h3>
        {card.categoryDescription && <p className="text-sm font-light leading-relaxed text-[#e5e4e2]/60">{card.categoryDescription}</p>}
      </div>
    </div>
  );
  const relatedOverlay = (
    <>
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
      <div className="absolute bottom-2 left-6 mb-4 flex flex-col gap-2 pr-6">
        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#d3bb73]/10"><Package className="h-6 w-6 text-[#d3bb73]" /></div>
        <h3 className="text-lg font-medium text-[#e5e4e2]">{card.title || 'Nazwa usługi'}</h3>
        {card.description && <p className="line-clamp-2 text-sm text-[#e5e4e2]/60">{card.description}</p>}
      </div>
    </>
  );
  const label = (key: SlotKey, text: string, Icon: typeof Monitor) => (
    <p className={`mb-2 flex items-center gap-2 text-sm ${active === key ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/60'}`}><Icon className="h-4 w-4" />{text}</p>
  );
  const phone = (key: SlotKey, title: string, content: React.ReactNode) => (
    <div>
      {label(key, title, Smartphone)}
      <div className={`rounded-[1.6rem] border-8 border-[#2b2b2f] bg-black ${active === key ? 'ring-2 ring-[#d3bb73]/60' : ''}`} style={{ width: phoneWidth }}>
        <div className="overflow-hidden rounded-[1.1rem]">
          <Scaled pageWidth={390} pageHeight={700} width={phoneWidth - 16}>
            <div className="h-full overflow-hidden bg-[#140a10] px-6 pt-10">{content}</div>
          </Scaled>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm md:p-6">
      <div className="flex max-h-full w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between gap-3 border-b border-[#d3bb73]/20 px-5 py-3">
          <div>
            <h3 className="text-xl font-medium text-[#e5e4e2]">Kadr miniaturki — karty usługi na stronie</h3>
            <p className="text-xs text-[#e5e4e2]/50">Chwyć zdjęcie w dowolnej karcie i przesuń; kółko myszy przybliża. Jeden kadr dla strony głównej, katalogu i „Podobnych usług”.</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-6 w-6" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div ref={area} className={`flex gap-6 ${stacked ? 'flex-col' : 'items-start'}`}>
            <div className="shrink-0 space-y-5" style={{ width: desktopWidth }}>
              <div>
                {label('homeDesktop', 'Komputer — strona główna („Nasze usługi”)', Monitor)}
                <div className="overflow-hidden rounded-xl border border-[#d3bb73]/15 bg-[#140a10]">
                  <Scaled pageWidth={1232} pageHeight={500} width={desktopWidth - 2}>
                    <div className="h-full px-2 py-6">
                      <p className="mb-6 text-center text-sm uppercase tracking-widest text-[#d3bb73]">Nasze usługi</p>
                      <div className="flex justify-center gap-8">
                        <Placeholder w={SLOTS.homeDesktop.w} h={400} />
                        {homeCard('homeDesktop', desktopZoom)}
                        <Placeholder w={SLOTS.homeDesktop.w} h={400} />
                      </div>
                    </div>
                  </Scaled>
                </div>
                {!card.premium && <p className="mt-1 text-xs text-amber-300/80">Na stronie głównej kategorię ilustruje pierwsza usługa premium — ta usługa nie jest premium.</p>}
              </div>
              <div>
                {label('catalogDesktop', 'Komputer — katalog usług (/uslugi)', Monitor)}
                <div className="overflow-hidden rounded-xl border border-[#d3bb73]/15 bg-[#140a10]">
                  <Scaled pageWidth={1232} pageHeight={420} width={desktopWidth - 2}>
                    <div className="h-full p-6">
                      <p className="mb-5 text-xl font-light uppercase tracking-wide text-[#e5e4e2]">{card.category || 'Kategoria'}</p>
                      <div className="flex gap-6">
                        <div className="overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]" style={{ width: SLOTS.catalogDesktop.w }}>
                          {slot('catalogDesktop', desktopZoom, 'rounded-none')}
                          {catalogBody}
                        </div>
                        <Placeholder w={SLOTS.catalogDesktop.w} h={330} />
                        <Placeholder w={SLOTS.catalogDesktop.w} h={330} />
                      </div>
                    </div>
                  </Scaled>
                </div>
              </div>
              <div>
                {label('relatedDesktop', 'Komputer — „Podobne usługi” na innych stronach usług', Monitor)}
                <div className="overflow-hidden rounded-xl border border-[#d3bb73]/15 bg-[#1c1f33]">
                  <Scaled pageWidth={1232} pageHeight={560} width={desktopWidth - 2}>
                    <div className="h-full p-4">
                      <p className="mb-6 text-center text-3xl font-light text-[#e5e4e2]">Podobne usługi</p>
                      <div className="flex justify-center gap-6">
                        <Placeholder w={SLOTS.relatedDesktop.w} h={SLOTS.relatedDesktop.h} />
                        <div className="overflow-hidden rounded-xl">{slot('relatedDesktop', desktopZoom, 'rounded-lg', relatedOverlay)}</div>
                        <Placeholder w={SLOTS.relatedDesktop.w} h={SLOTS.relatedDesktop.h} />
                      </div>
                    </div>
                  </Scaled>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4">
              {phone('homeMobile', 'Telefon — strona główna', (
                <div className="-mx-2">
                  <p className="mb-5 text-center text-xs uppercase tracking-widest text-[#d3bb73]">Nasze usługi</p>
                  {homeCard('homeMobile', phoneZoom)}
                </div>
              ))}
              {phone('catalogMobile', 'Telefon — katalog', (
                <>
                  <p className="mb-4 text-lg font-light uppercase text-[#e5e4e2]">{card.category || 'Kategoria'}</p>
                  <div className="overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
                    {slot('catalogMobile', phoneZoom, 'rounded-none')}
                    {catalogBody}
                    <div className="mx-6 mb-5 flex items-center gap-2 border-t border-[#d3bb73]/10 pt-4 text-sm text-[#d3bb73]">Zobacz szczegóły <ArrowRight className="h-4 w-4" /></div>
                  </div>
                </>
              ))}
              {phone('relatedMobile', 'Telefon — podobne usługi', (
                <div className="-mx-2">
                  <p className="mb-5 text-center text-2xl font-light text-[#e5e4e2]">Podobne usługi</p>
                  <div className="mx-auto overflow-hidden rounded-xl" style={{ width: SLOTS.relatedMobile.w }}>{slot('relatedMobile', phoneZoom, 'rounded-lg', relatedOverlay)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[#d3bb73]/20 px-5 py-3">
          <label className="flex min-w-[240px] flex-1 items-center gap-3 text-sm text-[#e5e4e2]/70">
            <ZoomIn className="h-4 w-4 shrink-0" />
            <input type="range" min={1} max={HERO_SCALE_MAX} step={0.01} value={frame.scale} onChange={(e) => setFrame({ ...frame, scale: Number(e.target.value) })} className="w-full" />
            <span className="w-12 text-right tabular-nums">{frame.scale.toFixed(2)}×</span>
          </label>
          <button type="button" onClick={() => setFrame(HERO_FRAME_DEFAULT)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:border-[#d3bb73]/40">
            <Crosshair className="h-4 w-4" />Środek
          </button>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-[#e5e4e2] hover:border-[#d3bb73]/40">Anuluj</button>
            <button type="button" onClick={() => onApply(frame)} className="rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] hover:bg-[#d3bb73]/90">Zastosuj</button>
          </div>
        </div>
      </div>
    </div>
  );
}
