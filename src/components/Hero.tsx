'use client';

import { ArrowRight } from 'lucide-react';
import { useState, useEffect, type CSSProperties } from 'react';
import { getSiteImage, SiteImage } from '../lib/siteImages';
import { useEditMode } from '../contexts/EditModeContext';
import { ImageEditorField } from './ImageEditorField';
import { Formik, Form } from 'formik';
import { IImage, IScreenMetadata, IUploadImage } from '../types/image';
import { uploadImage } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { useSnackbar } from '../contexts/SnackbarContext';
import { publicStorageUrl } from '../lib/supabase/projectUrl';

/*
 * Hero strony głównej jak okładka magazynu (u547): zdjęcie, jeden nagłówek, jedno zdanie i dwie czynności. Opis agencji
 * i linki do podstron (treść ważna dla wyszukiwarek) są tuż pod spodem — `HomeIntro`.
 */

/** Przyciemnienie zdjęcia: góra pod nawigację, dół i lewa strona pod tekst; u dołu przejście w tło kolejnej sekcji. */
function HeroShade({ style }: { style?: CSSProperties }) {
  return (
    <div className="pointer-events-none absolute inset-0" style={style} aria-hidden="true">
      <div className="absolute inset-0 bg-[#0f1119]/30" />
      <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-[#0f1119]/70 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#1c1f33] via-[#1c1f33]/70 via-30% to-transparent to-75%" />
      <div className="absolute inset-0 hidden bg-gradient-to-r from-[#1c1f33]/60 to-transparent to-60% md:block" />
    </div>
  );
}

export default function Hero({ initialHeroImage = null }: { initialHeroImage?: SiteImage | null }) {
  const [heroImage, setHeroImage] = useState<SiteImage | null>(initialHeroImage);
  const { isEditMode } = useEditMode();
  const { showSnackbar } = useSnackbar();

  const loadImage = async () => {
    const image = await getSiteImage('hero');
    setHeroImage(image);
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

  const handleSave = async (payload: { file?: File; image: IUploadImage | IImage }) => {
    try {
      let desktopUrl = '';

      // Jeśli jest nowy plik, wgraj go
      if (payload.file) {
        desktopUrl = await uploadImage(payload.file, 'hero');
      }
      // Jeśli nie ma pliku, użyj istniejącego URL
      else if ((payload.image?.image_metadata?.desktop as IScreenMetadata)?.src) {
        desktopUrl = (payload.image.image_metadata.desktop as IScreenMetadata).src;
      }

      if (!desktopUrl) {
        throw new Error('Brak URL obrazu');
      }

      if (heroImage && heroImage.id) {
        const { error } = await supabase
          .from('site_images')
          .update({
            desktop_url: desktopUrl,
            alt_text: payload.image.alt || '',
          })
          .eq('id', heroImage.id);

        if (error) throw error;
      } else {
        const { error } = await supabase.from('site_images').insert({
          section: 'hero',
          name: 'Hero image',
          description: '',
          desktop_url: desktopUrl,
          alt_text: payload.image.alt || '',
          position: 'center',
          order_index: 1,
          is_active: true,
        });

        if (error) throw error;
      }

      await loadImage();
      showSnackbar('Obraz zapisany pomyślnie', 'success');
    } catch (error) {
      showSnackbar('Błąd podczas zapisywania obrazu', 'error');
    }
  };

  return (
    <header className="relative min-h-screen min-h-svh" role="banner">
      {isEditMode ? (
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
                  onSave={handleSave}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                />
                {/* Przyciemnienie nad zdjęciem, ale pod menu edycji (warstwa 100 w ImageEditorField) — menu widoczne i klikalne. */}
                <HeroShade style={{ zIndex: 50 }} />
              </div>
            </Form>
          )}
        </Formik>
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

          {/* Telefon: trzy wiersze na całą szerokość; od tabletu dwa — rozmiar policzony dla szerokiego kroju nagłówków. */}
          <h1 className="text-[length:min(13.5vw,4rem)] font-light leading-[1.02] text-white md:text-[length:min(8.2vw,6.5rem)]">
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
