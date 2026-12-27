import type { CSSProperties } from 'react';

/*
 * Zdjęcie główne usługi (/uslugi/[slug], u556): kadr osobno na komputer i na telefon. Zapis w
 * `conferences_service_items.image_metadata.hero` (bez migracji — kolumna jsonb):
 *   { mobile_src?: string | null, desktop: { position: {posX, posY, scale} }, mobile: { position: {…} } }
 * `posX`/`posY` — punkt zdjęcia (0–100 %) trzymany w kadrze (`object-position`), `scale` — przybliżenie 1–2,5 wokół niego.
 * `image_metadata.desktop` zostaje dla miniaturki (jak dotąd).
 */

export type HeroFrame = { posX: number; posY: number; scale: number };
export type HeroScreen = 'desktop' | 'mobile';
export type ServiceHeroMeta = { mobileSrc: string | null; desktop: HeroFrame; mobile: HeroFrame };

export const HERO_FRAME_DEFAULT: HeroFrame = { posX: 50, posY: 50, scale: 1 };
export const HERO_SCALE_MAX = 2.5;
/** Proporcje kadru na stronie — te same w podglądzie edytora. */
export const HERO_ASPECT: Record<HeroScreen, string> = { desktop: '16 / 9', mobile: '4 / 3' };

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function heroFrame(value: unknown): HeroFrame {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    posX: Math.round(clamp(raw.posX, 0, 100, 50)),
    posY: Math.round(clamp(raw.posY, 0, 100, 50)),
    scale: Math.round(clamp(raw.scale, 1, HERO_SCALE_MAX, 1) * 100) / 100,
  };
}

/** Kadr zdjęcia głównego z `image_metadata` usługi (brak — środek, bez przybliżenia). */
export function serviceHeroMeta(imageMetadata: unknown): ServiceHeroMeta {
  const meta = (imageMetadata && typeof imageMetadata === 'object' ? imageMetadata : {}) as Record<string, any>;
  const hero = (meta.hero && typeof meta.hero === 'object' ? meta.hero : {}) as Record<string, any>;
  const mobileSrc = typeof hero.mobile_src === 'string' && hero.mobile_src.trim() ? hero.mobile_src.trim() : null;
  return { mobileSrc, desktop: heroFrame(hero.desktop?.position), mobile: heroFrame(hero.mobile?.position) };
}

/** `image_metadata` z nowym kadrem zdjęcia głównego (reszta — miniaturka — bez zmian). */
export function withServiceHero(imageMetadata: unknown, hero: ServiceHeroMeta): Record<string, unknown> {
  const meta = (imageMetadata && typeof imageMetadata === 'object' ? imageMetadata : {}) as Record<string, unknown>;
  return {
    ...meta,
    hero: { mobile_src: hero.mobileSrc, desktop: { position: heroFrame(hero.desktop) }, mobile: { position: heroFrame(hero.mobile) } },
  };
}

/** Styl obrazu dla jednego kadru (podgląd w edytorze). */
export function heroFrameStyle(frame: HeroFrame): CSSProperties {
  const at = `${frame.posX}% ${frame.posY}%`;
  return { objectPosition: at, transform: `scale(${frame.scale})`, transformOrigin: at };
}

/** Zmienne CSS kadru na telefon i komputer — strona przełącza je przy `md` (klasy w `ServiceHeroPicture`). */
export function heroFrameVars(hero: ServiceHeroMeta): CSSProperties {
  const at = (frame: HeroFrame) => `${frame.posX}% ${frame.posY}%`;
  return {
    '--hero-at-m': at(hero.mobile), '--hero-scale-m': String(hero.mobile.scale),
    '--hero-at-d': at(hero.desktop), '--hero-scale-d': String(hero.desktop.scale),
  } as CSSProperties;
}

/**
 * Kadr miniaturki usługi (karty w katalogu /uslugi, „Podobne usługi”, listy usług) — `image_metadata.desktop.position`,
 * w tym samym znaczeniu co kadr zdjęcia głównego: punkt w kadrze (`object-position`) i przybliżenie wokół niego.
 */
export function serviceThumbFrame(imageMetadata: unknown): HeroFrame {
  const meta = (imageMetadata && typeof imageMetadata === 'object' ? imageMetadata : {}) as Record<string, any>;
  return heroFrame(meta.desktop?.position);
}

/** `image_metadata` z nowym kadrem miniaturki (kadr zdjęcia głównego bez zmian). */
export function withServiceThumb(imageMetadata: unknown, src: string, frame: HeroFrame): Record<string, unknown> {
  const meta = (imageMetadata && typeof imageMetadata === 'object' ? imageMetadata : {}) as Record<string, any>;
  return { ...meta, desktop: { ...(meta.desktop || {}), src, position: heroFrame(frame) } };
}
