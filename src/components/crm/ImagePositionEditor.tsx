'use client';

import { useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { IImageMetadata } from '@/types/image';
import { useSnackbar } from '@/contexts/SnackbarContext';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import {
  DEFAULT_PHOTO_FRAME,
  PHOTO_FRAME_POS_LIMIT,
  PHOTO_FRAME_SCALE_MAX,
  PHOTO_FRAME_SCALE_MIN,
  PhotoFrame,
  TeamCardPhotoPreview,
  readPhotoFrame,
} from '@/components/team/TeamCardPhoto';

interface ImagePositionEditorProps {
  imageUrl: string;
  currentMetadata: IImageMetadata | null;
  /** Zapis kadru; błąd (wyjątek) zostawia okno otwarte i pokazuje komunikat. */
  onSave: (metadata: IImageMetadata) => Promise<void>;
  onClose: () => void;
  title?: string;
  /** Imię i stanowisko w podglądzie — jak na karcie strony. */
  name?: string;
  subtitle?: string | null;
}

const RANGE_CLASS =
  'w-full h-3 bg-[#0f1119] rounded-lg appearance-none cursor-pointer border border-[#d3bb73]/20 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#d3bb73] [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#1c1f33] [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#d3bb73] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[#1c1f33] [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:shadow-lg';

/**
 * Kadr zdjęcia pracownika na stronie (`team_page_metadata`). Podglądy to karty ze strony w prawdziwych proporcjach:
 * `/zespół` (kwadrat) i strona główna (3:4) — ten sam kadr obowiązuje w obu miejscach.
 */
export default function ImagePositionEditor({
  imageUrl,
  currentMetadata,
  onSave,
  onClose,
  title = 'Edytuj pozycję zdjęcia',
  name,
  subtitle,
}: ImagePositionEditorProps) {
  const { showSnackbar } = useSnackbar();
  const [initial] = useState(() => readPhotoFrame(currentMetadata?.desktop?.position));
  const [frame, setFrame] = useState<PhotoFrame>(initial.frame);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // Bez `src` — karta bierze aktualne zdjęcie pracownika, więc nowe zdjęcie z CRM od razu jest na stronie.
      await onSave({ desktop: { position: frame, objectFit: 'cover' } });
      onClose();
    } catch (error: unknown) {
      console.error('Error saving position:', error);
      showSnackbar(
        error instanceof Error && error.message ? error.message : 'Błąd podczas zapisywania pozycji zdjęcia',
        'error',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const slider = (
    label: string,
    value: number,
    key: keyof PhotoFrame,
    min: number,
    max: number,
    step: number,
    ends: [string, string],
    format: (value: number) => string,
  ) => (
    <div>
      <label className="mb-2 block text-sm text-[#e5e4e2]/60">
        {label}: {format(value)}
      </label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => setFrame({ ...frame, [key]: parseFloat(event.target.value) })}
        className={RANGE_CLASS}
      />
      <div className="mt-1 flex justify-between text-xs text-[#e5e4e2]/40">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={isSaving ? undefined : onClose} />

      <div className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-xl font-light text-[#e5e4e2]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg p-2 transition-colors hover:bg-[#252842] disabled:opacity-40"
            aria-label="Zamknij"
          >
            <X className="h-5 w-5 text-[#e5e4e2]" />
          </button>
        </div>

        <p className="mb-4 text-sm text-[#e5e4e2]/60">
          Podgląd pokazuje karty tak, jak wyglądają na stronie. Przeciągnij zdjęcie albo użyj suwaków — kadr obowiązuje
          na /zespół i na stronie głównej.
        </p>
        {initial.legacy && (
          <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
            Poprzedni kadr był zapisany w starym formacie i wypychał zdjęcie poza kartę — ustaw go ponownie i zapisz.
          </p>
        )}

        <div className="flex flex-wrap items-end justify-center gap-6">
          <TeamCardPhotoPreview
            layout="team"
            src={imageUrl}
            frame={frame}
            displayWidth={288}
            name={name}
            subtitle={subtitle}
            onFrameChange={setFrame}
          />
          <TeamCardPhotoPreview
            layout="home"
            src={imageUrl}
            frame={frame}
            displayWidth={216}
            name={name}
            subtitle={subtitle}
            onFrameChange={setFrame}
          />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {slider('Pozycja pozioma (X)', frame.posX, 'posX', -PHOTO_FRAME_POS_LIMIT, PHOTO_FRAME_POS_LIMIT, 0.5, ['Lewo', 'Prawo'], (v) => `${v.toFixed(1)}%`)}
          {slider('Pozycja pionowa (Y)', frame.posY, 'posY', -PHOTO_FRAME_POS_LIMIT, PHOTO_FRAME_POS_LIMIT, 0.5, ['Góra', 'Dół'], (v) => `${v.toFixed(1)}%`)}
          {slider('Skala', frame.scale, 'scale', PHOTO_FRAME_SCALE_MIN, PHOTO_FRAME_SCALE_MAX, 0.05, ['Mniejsze', 'Większe'], (v) => `${v.toFixed(2)}×`)}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#d3bb73]/10 pt-6">
          <button
            type="button"
            onClick={() => setFrame({ ...DEFAULT_PHOTO_FRAME })}
            disabled={isSaving}
            className="flex items-center gap-2 rounded-lg bg-[#252842] px-4 py-2 text-[#e5e4e2] transition-colors hover:bg-[#2a2f4a] disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            Resetuj do domyślnych
          </button>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg bg-[#252842] px-6 py-2 text-[#e5e4e2] transition-colors hover:bg-[#2a2f4a] disabled:opacity-50"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="rounded-lg bg-[#d3bb73] px-6 py-2 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-50"
            >
              Zapisz
            </button>
          </div>
        </div>
      </div>

      <FullScreenLoader show={isSaving} title="Zapisywanie kadru" description="Zapisuję pozycję zdjęcia na stronie…" />
    </div>
  );
}
