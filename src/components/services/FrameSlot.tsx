'use client';

import { useEffect, useRef, useState } from 'react';
import { HERO_SCALE_MAX, type HeroFrame } from '@/lib/services/serviceHero';

/*
 * Wspólne klocki kadrowania zdjęć usług na makietach strony (u556): `FrameSlot` — zdjęcie w miejscu o rozmiarze ze strony,
 * przeciąganie (zdjęcie idzie za kursorem), kółko myszy przybliża, w trakcie przeciągania przyciemniona reszta zdjęcia;
 * `Scaled` — makieta w px strony pomniejszona na ekranie. Geometria jak w przeglądarce: `object-fit: cover`
 * + `object-position` + `scale` wokół tego punktu (`heroFrameStyle`).
 */

export type Size = { w: number; h: number };

/** Położenie i rozmiar zdjęcia względem kadru (jak przeglądarka: cover, object-position, scale wokół punktu). */
export function imageRect(natural: Size | null, slot: Size, frame: HeroFrame) {
  if (!natural) return { left: 0, top: 0, width: slot.w, height: slot.h, overX: 0, overY: 0 };
  const cover = Math.max(slot.w / natural.w, slot.h / natural.h);
  const width = natural.w * cover * frame.scale;
  const height = natural.h * cover * frame.scale;
  const overX = Math.max(0, width - slot.w);
  const overY = Math.max(0, height - slot.h);
  return { left: -(frame.posX / 100) * overX, top: -(frame.posY / 100) * overY, width, height, overX, overY };
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Interaktywne zdjęcie w makiecie: przeciąganie, kółko myszy, poświata reszty zdjęcia podczas przeciągania. */
export function FrameSlot({ src, slot, frame, natural, active, zoom, onActivate, onChange, onNatural, rounded = 'rounded-2xl', children }: {
  src: string;
  slot: Size;
  frame: HeroFrame;
  natural: Size | null;
  active: boolean;
  /** Skala makiety na ekranie (px ekranu na px strony). */
  zoom: number;
  onActivate: () => void;
  onChange: (frame: HeroFrame) => void;
  onNatural: (size: Size) => void;
  /** Zaokrąglenie kadru jak na stronie. */
  rounded?: string;
  /** Nakładki strony nad zdjęciem (np. gradient i podpis karty) — nie łapią kliknięć. */
  children?: React.ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; start: HeroFrame } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const rect = imageRect(natural, slot, frame);

  const move = (event: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const start = imageRect(natural, slot, d.start);
    const dx = (event.clientX - d.x) / zoom;
    const dy = (event.clientY - d.y) / zoom;
    onChange({
      ...d.start,
      posX: start.overX ? Math.round(clamp(d.start.posX - (dx / start.overX) * 100, 0, 100)) : d.start.posX,
      posY: start.overY ? Math.round(clamp(d.start.posY - (dy / start.overY) * 100, 0, 100)) : d.start.posY,
    });
  };

  // Kółko myszy przybliża (bez przewijania okna) — nasłuch nie-pasywny.
  const frameRef = useRef(frame);
  frameRef.current = frame;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      onActivate();
      const current = frameRef.current;
      const scale = Math.round(clamp(current.scale * Math.exp(-event.deltaY * 0.0015), 1, HERO_SCALE_MAX) * 100) / 100;
      onChange({ ...current, scale });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [onActivate, onChange]);

  const img = (style: React.CSSProperties, className = '') => (
    <img src={src} alt="" draggable={false} className={`pointer-events-none absolute max-w-none select-none ${className}`}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, ...style }}
      onLoad={(e) => onNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
  );

  return (
    <div className="relative" style={{ width: slot.w, height: slot.h }}>
      {/* Reszta zdjęcia poza kadrem — tylko podczas przeciągania. */}
      {dragging && <div className="pointer-events-none absolute inset-0 z-20 overflow-visible">{img({ opacity: 0.35 })}</div>}
      <div
        ref={box}
        className={`group relative h-full w-full touch-none overflow-hidden ${rounded} ${dragging ? 'cursor-grabbing' : 'cursor-grab'} ${active ? 'ring-2 ring-[#d3bb73] ring-offset-2 ring-offset-transparent' : ''}`}
        style={{ zIndex: dragging ? 30 : undefined }}
        onPointerDown={(event) => {
          onActivate();
          drag.current = { x: event.clientX, y: event.clientY, start: frame };
          setDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null; setDragging(false); }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
      >
        {img({})}
        {children && <div className="pointer-events-none absolute inset-0">{children}</div>}
        {!dragging && (
          <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/55 px-4 py-2 text-sm text-white opacity-0 transition-opacity group-hover:opacity-100">
            Przeciągnij · kółko myszy przybliża
          </span>
        )}
      </div>
    </div>
  );
}

/** Makieta w skali: treść w px strony, na ekranie pomniejszona do szerokości `width`. */
export function Scaled({ pageWidth, pageHeight, width, children }: { pageWidth: number; pageHeight: number; width: number; children: React.ReactNode }) {
  const zoom = width / pageWidth;
  return (
    <div style={{ width, height: pageHeight * zoom }} className="relative">
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: pageWidth, height: pageHeight, transform: `scale(${zoom})` }}>{children}</div>
    </div>
  );
}

