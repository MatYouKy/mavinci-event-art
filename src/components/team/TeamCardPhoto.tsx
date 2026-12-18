'use client';

import React, { useRef } from 'react';

/**
 * Kadr zdjęcia pracownika: przesunięcie w % rozmiaru zdjęcia (CSS `translate(posX%, posY%)`) i powiększenie
 * (`scale()`). W tym formacie czytają go CRM, aplikacja na Maca, telefon i strona.
 */
export interface PhotoFrame {
  posX: number;
  posY: number;
  scale: number;
}

export const DEFAULT_PHOTO_FRAME: PhotoFrame = { posX: 0, posY: 0, scale: 1 };
export const PHOTO_FRAME_POS_LIMIT = 50;
export const PHOTO_FRAME_SCALE_MIN = 0.5;
export const PHOTO_FRAME_SCALE_MAX = 3;

export const photoFrameTransform = (frame: PhotoFrame) =>
  `translate(${frame.posX}%, ${frame.posY}%) scale(${frame.scale})`;

const clampPos = (value: number) =>
  Math.round(Math.min(PHOTO_FRAME_POS_LIMIT, Math.max(-PHOTO_FRAME_POS_LIMIT, value)) * 2) / 2;

/** Kadr spoza zakresu edytora (np. piksele zapisane przez stary edytor awatara) zastępuje domyślny. */
export function readPhotoFrame(frame?: Partial<PhotoFrame> | null): { frame: PhotoFrame; legacy: boolean } {
  if (!frame) return { frame: { ...DEFAULT_PHOTO_FRAME }, legacy: false };
  const posX = Number(frame.posX ?? 0);
  const posY = Number(frame.posY ?? 0);
  const scale = Number(frame.scale ?? 1);
  const valid =
    Number.isFinite(posX) &&
    Number.isFinite(posY) &&
    Number.isFinite(scale) &&
    Math.abs(posX) <= PHOTO_FRAME_POS_LIMIT &&
    Math.abs(posY) <= PHOTO_FRAME_POS_LIMIT &&
    scale >= PHOTO_FRAME_SCALE_MIN &&
    scale <= PHOTO_FRAME_SCALE_MAX;
  return valid ? { frame: { posX, posY, scale }, legacy: false } : { frame: { ...DEFAULT_PHOTO_FRAME }, legacy: true };
}

/**
 * Przeciąganie zdjęcia w podglądzie. `zoom` — ile razy podgląd jest mniejszy od prawdziwej karty
 * (przesunięcie liczy się w % zdjęcia w karcie, a kursor porusza się po pomniejszonym podglądzie).
 */
export function usePhotoFrameDrag() {
  const drag = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
    start: PhotoFrame;
    apply: (frame: PhotoFrame) => void;
  } | null>(null);

  const start = (
    event: React.PointerEvent<HTMLElement>,
    frame: PhotoFrame,
    apply: (frame: PhotoFrame) => void,
    zoom = 1,
  ) => {
    // Awatar (`FramedPhoto`): przesunięcie liczy się w % ramki — warstwy `data-photo-frame`, nie wystającego poza nią zdjęcia.
    const image = event.currentTarget.querySelector<HTMLElement>('[data-photo-frame]') || event.currentTarget.querySelector('img');
    if (!image) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = (image.offsetWidth || event.currentTarget.clientWidth || 1) * zoom;
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      width,
      height: (image.offsetHeight || image.offsetWidth || 1) * zoom,
      start: frame,
      apply,
    };
  };

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current) return;
    current.apply({
      ...current.start,
      posX: clampPos(current.start.posX + ((event.clientX - current.x) / current.width) * 100),
      posY: clampPos(current.start.posY + ((event.clientY - current.y) / current.height) * 100),
    });
  };

  const end = () => {
    drag.current = null;
  };

  return { start, move, end };
}

export type TeamCardLayout = 'team' | 'home';

/**
 * Karty zdjęć na stronie, wymiary jak na komputerze (kontener max-w-7xl):
 * `/zespół` — kwadrat, 1/3 szerokości (`TeamPageClient.tsx`); strona główna — 3:4, 1/4 szerokości (`Team.tsx`).
 */
export const TEAM_CARD_LAYOUTS: Record<
  TeamCardLayout,
  { label: string; width: number; height: number; card: string; overlay: string }
> = {
  team: {
    label: 'Strona /zespół',
    width: 384,
    height: 384,
    card: 'rounded-2xl border border-[#d3bb73]/10 bg-gradient-to-br from-[#1c1f33]/80 to-[#1c1f33]/40',
    overlay: 'bg-gradient-to-t from-[#1c1f33] via-[#1c1f33]/60 to-transparent opacity-80',
  },
  home: {
    label: 'Strona główna',
    width: 280,
    height: 373,
    card: 'rounded-2xl bg-[#800020]/10',
    overlay: 'bg-gradient-to-t from-[#1c1f33] via-[#1c1f33]/40 to-transparent opacity-60',
  },
};

interface TeamCardPhotoPreviewProps {
  layout: TeamCardLayout;
  src: string;
  frame: PhotoFrame;
  /** Szerokość podglądu na ekranie; karta rysuje się w prawdziwym rozmiarze i jest pomniejszana. */
  displayWidth: number;
  name?: string;
  subtitle?: string | null;
  active?: boolean;
  onFrameChange?: (frame: PhotoFrame) => void;
  onActivate?: () => void;
}

/** Podgląd karty ze strony 1:1 (zdjęcie, gradient, imię i stanowisko), pomniejszony do `displayWidth`. */
export function TeamCardPhotoPreview({
  layout,
  src,
  frame,
  displayWidth,
  name,
  subtitle,
  active = false,
  onFrameChange,
  onActivate,
}: TeamCardPhotoPreviewProps) {
  const spec = TEAM_CARD_LAYOUTS[layout];
  const zoom = displayWidth / spec.width;
  const drag = usePhotoFrameDrag();

  return (
    <div className="flex flex-col items-center gap-2">
      <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/50">{spec.label}</span>
      <div
        className={`relative touch-none select-none overflow-hidden rounded-2xl ${
          onFrameChange ? 'cursor-grab active:cursor-grabbing' : ''
        } ${active ? 'ring-2 ring-[#d3bb73]' : 'ring-1 ring-[#d3bb73]/15 hover:ring-[#d3bb73]/40'}`}
        style={{ width: displayWidth, height: Math.round(spec.height * zoom) }}
        onPointerDown={(event) => {
          onActivate?.();
          if (onFrameChange) drag.start(event, frame, onFrameChange, zoom);
        }}
        onPointerMove={drag.move}
        onPointerUp={drag.end}
        onPointerCancel={drag.end}
      >
        <div
          className={`absolute left-0 top-0 overflow-hidden ${spec.card}`}
          style={{ width: spec.width, height: spec.height, transform: `scale(${zoom})`, transformOrigin: 'top left' }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- ten sam układ co karta na stronie (szerokość karty, wysokość z proporcji, od góry) */}
          <img
            src={src}
            alt={name || 'Zdjęcie'}
            draggable={false}
            className="pointer-events-none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: 'auto',
              maxWidth: 'none',
              transform: photoFrameTransform(frame),
              transformOrigin: 'center',
            }}
          />
          <div className={`pointer-events-none absolute inset-0 ${spec.overlay}`} />
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 p-6">
            <h3 className="mb-1 text-2xl font-light text-[#e5e4e2]">{name}</h3>
            {subtitle && <p className="mb-3 text-sm font-light tracking-wide text-[#d3bb73]">{subtitle}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
