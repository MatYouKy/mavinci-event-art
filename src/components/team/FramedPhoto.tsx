'use client';

import Image from 'next/image';
import { useState, type CSSProperties, type SyntheticEvent } from 'react';
import { photoFrameTransform, type PhotoFrame } from './TeamCardPhoto';

/*
 * Zdjęcie w ramce z kadrem awatara (u515). Kadr: `translate(posX%, posY%)` (% rozmiaru ramki) i `scale()`. Zdjęcie wypełnia
 * ramkę jak `cover`, ale nie jest do niej przycięte, zanim zadziała przesunięcie. Przesunięcie odsłania więc także części
 * zdjęcia, które `object-fit: cover` obcina (np. czubek głowy na pionowym zdjęciu), a przycina dopiero ramka. Tak rysuje
 * Mac (`EmployeeAvatarView`), telefon (`EmployeeAvatar`) i edytor zdjęcia.
 *
 * Wcześniej przeglądarka przycinała zdjęcie do kwadratu przed przesunięciem: kadr przesunięty w dół pokazywał pusty pas
 * u góry i ucięte czoło. Kadry, w których nic się nie odsłaniało, wyglądają tak samo jak dotąd.
 */

type AvatarSide = {
  position?: { posX?: number | null; posY?: number | null; scale?: number | null } | null;
  objectFit?: string | null;
} | null | undefined;
const PHOTO_FITS = ['cover', 'contain', 'fill', 'none', 'scale-down'];
export type AvatarMetadataLike = { desktop?: AvatarSide; mobile?: AvatarSide } | null | undefined;

const num = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return value == null || value === '' || !Number.isFinite(parsed) ? fallback : parsed;
};

/** Kadr awatara z `avatar_metadata` (strona „desktop”, jak dotąd w CRM): przesunięcie, powiększenie i dopasowanie. */
export function avatarPhotoFrame(metadata: AvatarMetadataLike): { frame: PhotoFrame; fit: string } {
  const side = metadata?.desktop || null;
  const position = side?.position || null;
  const scale = num(position?.scale, 1);
  return {
    frame: { posX: num(position?.posX, 0), posY: num(position?.posY, 0), scale: scale > 0 ? Math.min(scale, 10) : 1 },
    fit: PHOTO_FITS.find((value) => value === side?.objectFit) || 'cover',
  };
}

/**
 * Pole zdjęcia o proporcjach `ratio` (szerokość ÷ wysokość), które wypełnia kwadratową ramkę jak `cover`: wyśrodkowane,
 * dłuższym bokiem wystaje poza ramkę. Bez znanych proporcji — sama ramka (jak `object-fit: cover`).
 */
export function photoCoverBox(ratio: number | null): CSSProperties {
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0 || Math.abs(ratio - 1) < 0.001) {
    return { left: 0, top: 0, width: '100%', height: '100%' };
  }
  return ratio > 1
    ? { top: 0, height: '100%', width: `${ratio * 100}%`, left: `${(1 - ratio) * 50}%` }
    : { left: 0, width: '100%', height: `${100 / ratio}%`, top: `${(1 - 1 / ratio) * 50}%` };
}

/** Proporcje wczytanego zdjęcia (dla danego `src`) — po wczytaniu pole zdjęcia wystaje poza ramkę jak na Macu. */
export function usePhotoRatio(src: string | null | undefined) {
  const [state, setState] = useState<{ src: string | null | undefined; ratio: number | null }>({ src, ratio: null });
  const measure = (image: HTMLImageElement | null) => {
    if (!image || !(image.naturalWidth > 0) || !(image.naturalHeight > 0)) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    setState((current) => (current.src === src && current.ratio === ratio ? current : { src, ratio }));
  };
  return { ratio: state.src === src ? state.ratio : null, measure };
}

interface FramedPhotoProps {
  src: string;
  alt?: string;
  frame: PhotoFrame;
  /** `object-fit` z metadanych; poza `cover` zdjęcie zostaje w ramce (jak dotąd). */
  fit?: string;
  /**
   * Bok ramki w pikselach — zmniejszona kopia zdjęcia z `next/image` (jak dotąd w `EmployeeAvatar`). Bez niego zdjęcie
   * bez optymalizacji (`unoptimized`: plik z dysku `blob:` w edytorze, adres spoza domen `next/image`).
   */
  size?: number;
  onError?: () => void;
}

/**
 * Zdjęcie z kadrem. Rodzic: `relative overflow-hidden` o stałym rozmiarze (np. `rounded-full`). Warstwa z kadrem ma
 * `data-photo-frame` — według jej rozmiaru edytor przelicza przeciąganie na % (`usePhotoFrameDrag`).
 */
export function FramedPhoto({ src, alt = '', frame, fit = 'cover', size, onError }: FramedPhotoProps) {
  const { ratio, measure } = usePhotoRatio(src);
  const box: CSSProperties = fit === 'cover'
    ? { ...photoCoverBox(ratio), objectFit: 'cover' }
    : { left: 0, top: 0, width: '100%', height: '100%', objectFit: fit as CSSProperties['objectFit'] };
  const style: CSSProperties = { ...box, position: 'absolute', maxWidth: 'none' };
  return (
    <span data-photo-frame className="pointer-events-none absolute inset-0 block" style={{ transform: photoFrameTransform(frame) }}>
      <Image
        src={src}
        alt={alt}
        width={size || 256}
        height={size || 256}
        unoptimized={!size}
        draggable={false}
        style={style}
        onLoad={(event: SyntheticEvent<HTMLImageElement>) => measure(event.currentTarget)}
        onError={onError}
      />
    </span>
  );
}

interface AvatarPhotoProps {
  src: string;
  /** `avatar_metadata` pracownika — kadr awatara (brak — zdjęcie wyśrodkowane jak `cover`). */
  metadata?: AvatarMetadataLike;
  /** Bok kółka w pikselach. */
  size: number;
  alt?: string;
  title?: string;
  className?: string;
}

/** Okrągłe zdjęcie pracownika z kadrem awatara (np. komunikator), bez obramowań `EmployeeAvatar`. */
export function AvatarPhoto({ src, metadata, size, alt = '', title, className = '' }: AvatarPhotoProps) {
  const photo = avatarPhotoFrame(metadata);
  return (
    <span title={title} className={`relative block shrink-0 overflow-hidden rounded-full ${className}`} style={{ width: size, height: size }}>
      <FramedPhoto src={src} alt={alt} frame={photo.frame} fit={photo.fit} size={size} />
    </span>
  );
}
