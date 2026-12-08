'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';

/*
 * Znak wodny na wizualizacji dla klienta (u410, wygląd od u427 — jak w bankach zdjęć typu Shutterstock, od u432 gęstszy
 * i delikatniejszy): siatka cienkich ukośnych linii na całej powierzchni, w każdym rombie siatki mały adres strony marki
 * czcionką nagłówków z księgi znaku (MBF Atom; strona linku wczytuje ją jako `--heading`) i logo na środku (12% krycia) —
 * nad sceną 3D na żywo (obrazy z wizualizatora mają ten sam wzór w pliku, `watermark.py`). Linie i napis białe z bardzo słabym
 * ciemnym cieniem — widać je i na jasnych ścianach, i na ciemnej podłodze, a scena zostaje czytelna. Warstwa nie przechwytuje
 * myszy ani dotyku (obracanie i przybliżanie działają pod nią); zrzut ekranu zawsze ją obejmuje.
 */

/** Kafelek siatki [px]: przekątne kafelka tworzą romby (nachylenie ok. 30°), napis na środku każdego rombu. */
const TILE_W = 280;
const TILE_H = 160;
/** Krycie: napis, linia siatki, jej cień, logo. */
const TEXT_OPACITY = 0.36;
const LINE_OPACITY = 0.24;
const SHADOW_OPACITY = 0.05;
const LOGO_OPACITY = 0.12;

/** Linie siatki (SVG w tle — bez napisów: obraz SVG nie widzi czcionek strony). */
function lines() {
  const diagonals = `M0 0L${TILE_W} ${TILE_H}M0 ${TILE_H}L${TILE_W} 0`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W}" height="${TILE_H}">`
    + `<path d="${diagonals}" fill="none" stroke="#000000" stroke-opacity="${SHADOW_OPACITY}" stroke-width="2"/>`
    + `<path d="${diagonals}" fill="none" stroke="#ffffff" stroke-opacity="${LINE_OPACITY}" stroke-width="0.7"/></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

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
  // Środki rombów (kafelek tła wyśrodkowany na warstwie): środki boków kafelków — lewego i prawego (x = środek − W/2 + k·W,
  // y = środek + j·H) oraz górnego i dolnego (x = środek + k·W, y = środek − H/2 + j·H).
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
      <div className="absolute inset-0"
        style={{ backgroundImage: lines(), backgroundRepeat: 'repeat', backgroundPosition: 'center', backgroundSize: `${TILE_W}px ${TILE_H}px` }} />
      {labels.map((label) => (
        <span key={label.key} className="absolute whitespace-nowrap text-[11px] leading-none text-white"
          style={{
            left: label.x, top: label.y, transform: 'translate(-50%, -50%)', opacity: TEXT_OPACITY, letterSpacing: '1.6px',
            fontFamily: 'var(--heading, var(--font-brand-heading, sans-serif))', textShadow: '0 0 2px rgba(0, 0, 0, 0.35)',
          }}>
          {text}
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
