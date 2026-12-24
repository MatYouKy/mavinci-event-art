'use client';

import { ArrowRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState, useEffect, type CSSProperties } from 'react';
import type { SiteImage } from '../lib/siteImages';
import { useEditMode } from '../contexts/EditModeContext';
import { ImageEditorField } from './ImageEditorField';
import { Formik, Form } from 'formik';
import { IImage, IScreenMetadata, IUploadImage } from '../types/image';
import { uploadImage } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { useSnackbar } from '../contexts/SnackbarContext';
import { publicStorageUrl } from '../lib/supabase/projectUrl';
import { errorMessage, portfolioPost, type PortfolioPhotoOption, type PortfolioPhotoSource } from './crm/portfolio/portfolioApi';

/** Wybór zdjęcia z Materiałów albo biblioteki social media (jak w Realizacjach) — wczytywany dopiero w trybie edycji. */
const PortfolioPhotoPicker = dynamic(() => import('./crm/portfolio/PortfolioPhotoPicker'), { ssr: false });

/*
 * Hero strony głównej jak okładka magazynu (u547): zdjęcie, jeden nagłówek, jedno zdanie i dwie czynności. Opis agencji
 * i linki do podstron (treść ważna dla wyszukiwarek) są tuż pod spodem — `HomeIntro`.
 */

/** Kolor marki (`--brand-burgundy-*` z `src/index.css`), opcjonalnie z przezroczystością. */
const burgundy = (shade: number, percent = 100) =>
  percent === 100 ? `var(--brand-burgundy-${shade})` : `color-mix(in srgb, var(--brand-burgundy-${shade}) ${percent}%, transparent)`;

/**
 * Przyciemnienie zdjęcia: lekko całe, góra pod nawigację, lewa strona pod tekst, dół — przejście w tło sekcji pod hero
 * (`HomeIntro`: w motywie marki `--brand-burgundy-800`; ta warstwa na wierzchu, żeby na krawędzi nie było progu).
 * Kolory w stylach, nie w klasach `bg-[#…]/…`: motyw marki zamienia takie klasy na pełny kolor bez przezroczystości
 * i zasłaniał całe zdjęcie (u550).
 */
function HeroShade({ style }: { style?: CSSProperties }) {
  return (
    <div className="pointer-events-none absolute inset-0" style={style} aria-hidden="true">
      <div className="absolute inset-0" style={{ background: burgundy(950, 25) }} />
      <div className="absolute inset-x-0 top-0 h-48" style={{ background: `linear-gradient(to bottom, ${burgundy(950, 70)}, transparent)` }} />
      <div className="absolute inset-0 hidden md:block" style={{ background: `linear-gradient(to right, ${burgundy(900, 60)}, transparent 60%)` }} />
      <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${burgundy(800)}, ${burgundy(800, 70)} 30%, transparent 75%)` }} />
    </div>
  );
}

export default function Hero({ initialHeroImage = null }: { initialHeroImage?: SiteImage | null }) {
  const [heroImage, setHeroImage] = useState<SiteImage | null>(initialHeroImage);
  const [saving, setSaving] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const { isEditMode } = useEditMode();
  const { showSnackbar } = useSnackbar();

  /** Ten sam wiersz co strona główna na serwerze (`page.tsx`): pierwszy aktywny `site_images` hero — przy kilku najstarszy. */
  const loadImage = async () => {
    const { data, error } = await supabase.from('site_images').select('*').eq('section', 'hero').eq('is_active', true)
      .order('order_index').order('created_at').limit(1).maybeSingle();
    if (!error) setHeroImage(data);
  };

  useEffect(() => {
    if (!initialHeroImage) loadImage();
  }, [initialHeroImage]);

  const initialImage: IImage | null = heroImage
    ? {
        id: heroImage.id,
        alt: heroImage.alt_text || '',
        image_metadata: {
          desktop: {
            src: heroImage.desktop_url,
            position: { posX: 0, posY: 0, scale: 1 },
          },
          mobile: heroImage.mobile_url
            ? {
                src: heroImage.mobile_url,
                position: { posX: 0, posY: 0, scale: 1 },
              }
            : undefined,
        },
      }
    : null;

  /** Zapis wiersza hero w `site_images` (bez wiersza — nowy) i odświeżenie zdjęcia. */
  const saveHero = async (fields: { desktop_url: string; mobile_url?: string | null; alt_text: string }) => {
    if (heroImage?.id) {
      const { error } = await supabase.from('site_images').update(fields).eq('id', heroImage.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('site_images').insert({
        section: 'hero', name: 'Hero image', description: '', position: 'center', order_index: 1, is_active: true, ...fields,
      });
      if (error) throw error;
    }
    await loadImage();
  };

  const handleSave = async (payload: { file?: File; image: IUploadImage | IImage }) => {
    setSaving(true);
    try {
      const alt = payload.image.alt || '';
      if (payload.file) {
        // Nowe zdjęcie z dysku zastępuje też wersję na telefon — inaczej telefony pokazywałyby poprzednie zdjęcie.
        await saveHero({ desktop_url: await uploadImage(payload.file, 'hero'), mobile_url: null, alt_text: alt });
      } else {
        const desktopUrl = (payload.image?.image_metadata?.desktop as IScreenMetadata)?.src;
        if (!desktopUrl) throw new Error('Brak URL obrazu');
        await saveHero({ desktop_url: desktopUrl, alt_text: alt });
      }
      showSnackbar('Obraz zapisany pomyślnie', 'success');
    } catch {
      showSnackbar('Błąd podczas zapisywania obrazu', 'error');
    } finally {
      setSaving(false);
    }
  };

  /** Zdjęcie z Materiałów albo biblioteki social media: serwer robi wersje WebP (komputer, telefon), zapis jak z dysku. */
  const pickFromLibrary = async (source: PortfolioPhotoSource, photos: PortfolioPhotoOption[]) => {
    setLibraryOpen(false);
    const photo = photos[0];
    if (!photo) return;
    setSaving(true);
    try {
      const { image } = await portfolioPost<{ image: { src: string; mobile: string } }>('siteImage', { folder: 'hero', source, fileId: photo.id });
      await saveHero({ desktop_url: image.src, mobile_url: image.mobile, alt_text: heroImage?.alt_text || '' });
      showSnackbar('Zdjęcie hero zmienione', 'success');
    } catch (error) {
      showSnackbar(errorMessage(error, 'Nie udało się ustawić zdjęcia z biblioteki.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <header className="relative min-h-screen min-h-svh" role="banner">
      {isEditMode ? (
        <>
          <Formik
            initialValues={{
              heroImage: initialImage || {
                alt: '',
                image_metadata: {
                  desktop: {
                    position: { posX: 0, posY: 0, scale: 1 },
                  },
                },
              },
            }}
            onSubmit={() => {}}
            enableReinitialize
          >
            {() => (
              <Form className="absolute inset-0">
                <div className="absolute inset-0" style={{ zIndex: 1 }}>
                  {/* Menu „⋮” w lewym dolnym rogu — w prawym zasłaniają je stałe przyciski strony (edycja, „Zapytaj o termin”). */}
                  <ImageEditorField
                    fieldName="heroImage"
                    image={initialImage}
                    isAdmin={true}
                    withMenu={true}
                    mode="horizontal"
                    menuPosition="left-bottom"
                    isLoading={saving}
                    onSave={handleSave}
                    onPickFromLibrary={() => setLibraryOpen(true)}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                  />
                  {/* Przyciemnienie nad zdjęciem, ale pod menu edycji (warstwa 100 w ImageEditorField) — menu widoczne i klikalne. */}
                  <HeroShade style={{ zIndex: 50 }} />
                </div>
              </Form>
            )}
          </Formik>
          {libraryOpen && (
            <PortfolioPhotoPicker
              eventId={null}
              eventName={null}
              initialSource="material"
              sources={['material', 'social']}
              single
              title="Zdjęcie hero z biblioteki"
              pickLabel="Ustaw zdjęcie"
              note="Na stronę trafi wersja na komputer i na telefon (WebP). Oryginał zostaje w bibliotece."
              onClose={() => setLibraryOpen(false)}
              onPick={(source, photos) => void pickFromLibrary(source, photos)}
            />
          )}
        </>
      ) : (
        <>
          <picture>
            {heroImage?.mobile_url && <source media="(max-width: 767px)" srcSet={heroImage.mobile_url} />}
            <img
              src={heroImage?.desktop_url || publicStorageUrl('site-images', 'hero/1760341625716-d0b65e.jpg')}
              alt={heroImage?.alt_text || 'Realizacja eventu MAVINCI Event & ART'}
              className="absolute inset-0 h-full w-full object-cover object-center"
              loading="eager" fetchPriority="high" width={1920} height={1080}
            />
          </picture>
          <HeroShade />
        </>
      )}

      {/* Tekst u dołu, jak tytuł na okładce; odstęp od dołu — miejsce na pasek „Zapytaj o termin” (telefon) i przyciski w rogu.
          `svh` — wysokość widocznej części ekranu telefonu (bez paska przeglądarki); starsze przeglądarki — `min-h-screen`. */}
      <div className="pointer-events-none relative z-10 mx-auto flex min-h-screen min-h-svh w-full max-w-7xl flex-col justify-end px-4 pb-28 pt-36 sm:px-6 md:pb-24 lg:px-8">
        <div className="pointer-events-auto max-w-6xl">
          <p className="brand-heading mb-5 text-[11px] tracking-[0.22em] text-[#d3bb73] sm:text-xs md:mb-7 md:text-sm md:tracking-[0.3em]">
            Gale · Konferencje · Integracje
          </p>

          {/* Widoczny, ale spokojny (u552): dwa wiersze, do 56 px — rozmiar policzony dla szerokiego kroju nagłówków
              („Agencja eventowa” ≈ 10 × rozmiar czcionki), na telefonie 320 px też w jednym wierszu. */}
          <h1 className="text-[length:min(7.6vw,2.25rem)] font-light leading-[1.1] text-white md:text-[length:min(5vw,3.5rem)]">
            <span className="block">Agencja eventowa</span> <span className="block">w Olsztynie</span>
          </h1>

          <div className="my-6 h-px w-20 bg-[#d3bb73] md:my-8" aria-hidden="true" />

          <p className="max-w-xl text-base font-light leading-relaxed text-white/80 md:text-xl">
            <span className="block sm:inline">Własna technika sceniczna.</span>{' '}
            <span className="block sm:inline">Eventy w całej Polsce.</span>
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4 md:mt-10" role="group" aria-label="Akcje główne">
            <a
              href="#portfolio"
              className="rounded-full bg-[#d3bb73] px-8 py-3 text-center text-sm font-medium text-[#1c1f33] shadow-lg transition-colors duration-200 hover:bg-[#e2cd8d] md:py-4"
              aria-label="Zobacz nasze realizacje eventowe"
            >
              Zobacz realizacje
            </a>
            <a
              href="#kontakt"
              className="brand-heading group inline-flex items-center gap-2 text-sm text-white/85 transition-colors duration-200 hover:text-[#d3bb73]"
              aria-label="Bezpłatna wycena eventu"
            >
              Bezpłatna wycena
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
