'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';

/*
 * Znak wodny na wizualizacji dla klienta (u410, wygląd od u427 — jak w bankach zdjęć typu Shutterstock, od u433 bez linii):
 * adres strony marki wielkimi literami czcionką nagłówków z księgi znaku (MBF Atom; strona linku wczytuje ją jako `--heading`)
 * w rzędach przesuniętych co drugi o pół kroku, i logo na środku — od u435 oba z 8% krycia — nad sceną 3D na żywo (obrazy
 * z wizualizatora mają ten sam wzór w pliku, `watermark.py`). Napis biały z bardzo słabym ciemnym cieniem — widać go i na
 * jasnych ścianach, i na ciemnej podłodze, a scena zostaje czytelna. Warstwa nie przechwytuje myszy ani dotyku (obracanie
 * i przybliżanie działają pod nią); zrzut ekranu zawsze ją obejmuje.
 */

/** Krok wzoru [px]: napisy co `TILE_W` w rzędzie, rzędy co `TILE_H / 2`, co drugi rząd przesunięty o pół kroku. */
const TILE_W = 280;
const TILE_H = 160;
/** Krycie: napis, logo. */
const TEXT_OPACITY = 0.08;
const LOGO_OPACITY = 0.08;

export default function VisualizationWatermark({ text, logoUrl }: { text: string; logoUrl: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1600, h: 1000 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Wzór od środka warstwy (jak `watermark.py`): napisy w x = środek − W/2 + k·W, y = środek + j·H oraz w x = środek + k·W,
  // y = środek − H/2 + j·H.
  const upper = text.toLocaleUpperCase('pl-PL');
  const cx = size.w / 2;
  const cy = size.h / 2;
  const cols = Math.ceil(size.w / TILE_W / 2) + 1;
  const rows = Math.ceil(size.h / TILE_H / 2) + 1;
  const labels: { key: string; x: number; y: number }[] = [];
  for (let j = -rows; j <= rows + 1; j++) {
    for (let k = -cols; k <= cols + 1; k++) {
      labels.push({ key: `a${k}:${j}`, x: cx - TILE_W / 2 + k * TILE_W, y: cy + j * TILE_H });
      labels.push({ key: `b${k}:${j}`, x: cx + k * TILE_W, y: cy - TILE_H / 2 + j * TILE_H });
    }
  }
  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden">
      {labels.map((label) => (
        <span key={label.key} className="absolute whitespace-nowrap text-[11px] leading-none text-white"
          style={{
            left: label.x, top: label.y, transform: 'translate(-50%, -50%)', opacity: TEXT_OPACITY, letterSpacing: '1.6px',
            fontFamily: 'var(--heading, var(--font-brand-heading, sans-serif))', textShadow: '0 0 2px rgba(0, 0, 0, 0.35)',
          }}>
          {upper}
        </span>
      ))}
      {logoUrl && (
        <div className="absolute left-1/2 top-1/2 h-[30%] w-[36%] -translate-x-1/2 -translate-y-1/2" style={{ opacity: LOGO_OPACITY }}>
          <Image src={logoUrl} alt="" fill unoptimized draggable={false} className="object-contain" />
        </div>
      )}
    </div>
  );
}
