'use client';

import { Dialog } from '@mui/material';
import { ImagePlus, RotateCcw, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import {
  DEFAULT_PHOTO_FRAME,
  PHOTO_FRAME_POS_LIMIT,
  PHOTO_FRAME_SCALE_MAX,
  PHOTO_FRAME_SCALE_MIN,
  PhotoFrame,
  TeamCardPhotoPreview,
  photoFrameTransform,
  readPhotoFrame,
  usePhotoFrameDrag,
} from '@/components/team/TeamCardPhoto';

/**
 * Kadr zdjęcia pracownika w tych samych jednostkach, w których rysują go CRM (`EmployeeAvatar`), aplikacja na Maca,
 * aplikacja mobilna i strona: przesunięcie w % rozmiaru zdjęcia i skala względem dopasowania.
 * Stary edytor zapisywał tu piksele zdjęcia w pełnej rozdzielczości — zdjęcie lądowało poza ramką.
 */
export type AvatarFrame = PhotoFrame;

export interface AvatarEditorResult {
  /** Nowe zdjęcie; brak — zostaje obecne, zmienia się tylko kadr. */
  file?: File;
  /** Kadr awatara (kółko w CRM, Mac, aplikacja mobilna) → `avatar_metadata`. */
  avatar: AvatarFrame;
  /** Kadr kart na stronie /zespół i na stronie głównej → `team_page_metadata`. */
  site: AvatarFrame;
}

interface AvatarEditorModalProps {
  open: boolean;
  onClose: () => void;
  imageUrl?: string | null;
  avatarFrame?: Partial<AvatarFrame> | null;
  /** Osobny kadr strony; brak — strona używa dziś kadru awatara. */
  siteFrame?: Partial<AvatarFrame> | null;
  onSave: (result: AvatarEditorResult) => Promise<void>;
  employeeName?: string;
  occupation?: string | null;
  showOnWebsite?: boolean;
}

type FrameTarget = 'avatar' | 'site';

const MAX_FILE_BYTES = 25 * 1024 * 1024;

const RANGE_CLASS =
  'h-2 w-full cursor-pointer appearance-none rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[#1c1f33] [&::-moz-range-thumb]:bg-[#d3bb73] [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#1c1f33] [&::-webkit-slider-thumb]:bg-[#d3bb73]';

export const AvatarEditorModal: React.FC<AvatarEditorModalProps> = ({
  open,
  onClose,
  imageUrl,
  avatarFrame,
  siteFrame,
  onSave,
  employeeName = 'Pracownik',
  occupation,
  showOnWebsite = false,
}) => {
  const { showSnackbar } = useSnackbar();
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<AvatarFrame>(DEFAULT_PHOTO_FRAME);
  const [site, setSite] = useState<AvatarFrame>(DEFAULT_PHOTO_FRAME);
  const [target, setTarget] = useState<FrameTarget>('avatar');
  const [legacy, setLegacy] = useState(false);
  const [saving, setSaving] = useState(false);
  // Plik przeciągany z dysku nad okno (podświetlenie „Upuść zdjęcie”); licznik — wejścia/wyjścia z elementów potomnych.
  const [dropActive, setDropActive] = useState(false);
  const dropDepth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const drag = usePhotoFrameDrag();

  // Każde otwarcie zaczyna od zapisanego zdjęcia i kadrów (bez zmian z poprzedniego, niezapisanego otwarcia).
  useEffect(() => {
    if (!open) return;
    const avatarRead = readPhotoFrame(avatarFrame);
    const siteRead = siteFrame ? readPhotoFrame(siteFrame) : avatarRead;
    setFile(null);
    setAvatar(avatarRead.frame);
    setSite(siteRead.frame);
    setLegacy(avatarRead.legacy || siteRead.legacy);
    setTarget('avatar');
    setDropActive(false);
    dropDepth.current = 0;
    // Tylko przy otwarciu — kolejne odświeżenia danych pracownika nie kasują ustawianego kadru.
  }, [open]);

  useEffect(() => {
    if (!file) {
      setFileUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const src = fileUrl || imageUrl || '';
  const frame = target === 'avatar' ? avatar : site;
  const setFrame = target === 'avatar' ? setAvatar : setSite;

  // Plik upuszczony poza oknem nie może otworzyć się w karcie przeglądarki (wyjście z CRM bez zapisu).
  useEffect(() => {
    if (!open) return;
    const keepPage = (event: DragEvent) => {
      // Okno zdjęcia obsłużyło już zdarzenie (preventDefault) — poza nim upuszczenie jest zablokowane.
      if (event.defaultPrevented || !Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', keepPage);
    window.addEventListener('drop', keepPage);
    return () => {
      window.removeEventListener('dragover', keepPage);
      window.removeEventListener('drop', keepPage);
    };
  }, [open]);

  /** Wspólne dla „Wybierz zdjęcie…” i przeciągnięcia pliku na okno. */
  const acceptFile = (picked: File | null | undefined) => {
    if (!picked || saving) return;
    if (!picked.type.startsWith('image/')) {
      showSnackbar('Wybierz plik ze zdjęciem (JPG, PNG, WebP).', 'error');
      return;
    }
    if (picked.size > MAX_FILE_BYTES) {
      showSnackbar('Zdjęcie jest większe niż 25 MB.', 'error');
      return;
    }
    // Nowe zdjęcie — stare kadry go nie dotyczą.
    setFile(picked);
    setAvatar({ ...DEFAULT_PHOTO_FRAME });
    setSite({ ...DEFAULT_PHOTO_FRAME });
    setLegacy(false);
    setTarget('avatar');
  };

  const pickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    acceptFile(picked);
  };

  // Przeciąganie pliku z dysku (Finder, Eksplorator, pulpit) na okno — tylko pliki; przesuwanie kadru w podglądzie to zdarzenia wskaźnika.
  const draggingFiles = (event: React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const onFileDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    dropDepth.current += 1;
    if (!saving) setDropActive(true);
  };
  const onFileDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = saving ? 'none' : 'copy';
  };
  const onFileDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    dropDepth.current = Math.max(0, dropDepth.current - 1);
    if (dropDepth.current === 0) setDropActive(false);
  };
  const onFileDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    dropDepth.current = 0;
    setDropActive(false);
    const files = Array.from(event.dataTransfer.files);
    // Kilka plików naraz — bierzemy pierwsze zdjęcie.
    acceptFile(files.find((item) => item.type.startsWith('image/')) ?? files[0]);
  };

  const startAvatarDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    setTarget('avatar');
    if (!saving) drag.start(event, avatar, setAvatar);
  };

  const save = async () => {
    if (!src) {
      showSnackbar('Najpierw wybierz zdjęcie.', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({ file: file ?? undefined, avatar, site });
      showSnackbar(file ? 'Zapisano nowe zdjęcie pracownika.' : 'Zapisano kadr zdjęcia.', 'success');
      onClose();
    } catch (error) {
      console.error('Error saving avatar:', error);
      showSnackbar(error instanceof Error && error.message ? error.message : 'Nie udało się zapisać zdjęcia.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const previewClass = (current: FrameTarget) =>
    `relative cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing ${
      target === current ? 'ring-2 ring-[#d3bb73]' : 'ring-1 ring-[#d3bb73]/15 hover:ring-[#d3bb73]/40'
    }`;

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      maxWidth="md"
      fullWidth
      disableEnforceFocus={saving}
      PaperProps={{
        sx: {
          backgroundColor: '#1c1f33',
          borderRadius: '12px',
          border: '1px solid rgba(211, 187, 115, 0.1)',
        },
      }}
    >
      <div
        className="relative p-6"
        onDragEnter={onFileDragEnter}
        onDragOver={onFileDragOver}
        onDragLeave={onFileDragLeave}
        onDrop={onFileDrop}
      >
        {dropActive && (
          <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#d3bb73] bg-[#1c1f33]/95 text-center">
            <ImagePlus className="h-10 w-10 text-[#d3bb73]" />
            <span className="text-base text-[#e5e4e2]">Upuść zdjęcie, aby je wczytać</span>
            <span className="text-xs text-[#e5e4e2]/50">JPG, PNG albo WebP, do 25 MB</span>
          </div>
        )}
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-xl font-light text-[#e5e4e2]">Zdjęcie pracownika</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-[#e5e4e2] transition-colors hover:text-[#d3bb73] disabled:opacity-40"
            aria-label="Zamknij"
          >
            <X size={24} />
          </button>
        </div>

        {src ? (
          <>
            <p className="mb-4 text-sm text-[#e5e4e2]/60">
              Przeciągnij zdjęcie w podglądzie albo użyj suwaków. Kadr awatara i kadr strony ustawiasz osobno —
              kliknij podgląd, który chcesz zmienić. Nowe zdjęcie możesz też upuścić na to okno.
            </p>
            {legacy && (
              <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                Poprzedni kadr był zapisany w starym formacie i wypychał zdjęcie poza ramkę — ustaw go ponownie i zapisz.
              </p>
            )}

            <div className="flex flex-wrap items-end justify-center gap-6">
              <div className="flex flex-col items-center gap-2">
                <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/50">Awatar w CRM</span>
                <div
                  className={`${previewClass('avatar')} h-48 w-48 rounded-full border-4 border-[#1c1f33] bg-[#0f1119]`}
                  onPointerDown={startAvatarDrag}
                  onPointerMove={drag.move}
                  onPointerUp={drag.end}
                  onPointerCancel={drag.end}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- podgląd także pliku z dysku (blob:); jak EmployeeAvatar: „cover”, przesunięcie w %, skala */}
                  <img
                    src={src}
                    alt={employeeName}
                    draggable={false}
                    className="pointer-events-none h-full w-full"
                    style={{ objectFit: 'cover', transform: photoFrameTransform(avatar) }}
                  />
                </div>
              </div>

              {/* Karty ze strony w prawdziwych proporcjach — jeden kadr strony dla /zespół i strony głównej. */}
              <TeamCardPhotoPreview
                layout="team"
                src={src}
                frame={site}
                displayWidth={192}
                name={employeeName}
                subtitle={occupation}
                active={target === 'site'}
                onActivate={() => setTarget('site')}
                onFrameChange={saving ? undefined : setSite}
              />
              <TeamCardPhotoPreview
                layout="home"
                src={src}
                frame={site}
                displayWidth={144}
                name={employeeName}
                subtitle={occupation}
                active={target === 'site'}
                onActivate={() => setTarget('site')}
                onFrameChange={saving ? undefined : setSite}
              />
            </div>
            <p className="mt-3 text-center text-xs text-[#e5e4e2]/40">
              Awatar: CRM, aplikacja na Maca i telefon. Karty: strona /zespół i strona główna
              {showOnWebsite ? '.' : ' — pracownik jest teraz ukryty na stronie.'}
            </p>

            <div className="mt-6 rounded-lg bg-[#252842] p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[#e5e4e2]">
                  {target === 'avatar' ? 'Kadr awatara' : 'Kadr na stronie'}
                </span>
                <button
                  type="button"
                  onClick={() => setFrame({ ...DEFAULT_PHOTO_FRAME })}
                  disabled={saving}
                  className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/60 transition-colors hover:text-[#d3bb73] disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Resetuj kadr
                </button>
              </div>
              <div className="space-y-3">
                <label className="block text-xs text-[#e5e4e2]/60">
                  W poziomie: {frame.posX.toFixed(1)}%
                  <input
                    type="range"
                    min={-PHOTO_FRAME_POS_LIMIT}
                    max={PHOTO_FRAME_POS_LIMIT}
                    step={0.5}
                    value={frame.posX}
                    onChange={(event) => setFrame({ ...frame, posX: parseFloat(event.target.value) })}
                    className={`mt-1.5 ${RANGE_CLASS}`}
                  />
                </label>
                <label className="block text-xs text-[#e5e4e2]/60">
                  W pionie: {frame.posY.toFixed(1)}%
                  <input
                    type="range"
                    min={-PHOTO_FRAME_POS_LIMIT}
                    max={PHOTO_FRAME_POS_LIMIT}
                    step={0.5}
                    value={frame.posY}
                    onChange={(event) => setFrame({ ...frame, posY: parseFloat(event.target.value) })}
                    className={`mt-1.5 ${RANGE_CLASS}`}
                  />
                </label>
                <label className="block text-xs text-[#e5e4e2]/60">
                  Powiększenie: {frame.scale.toFixed(2)}×
                  <input
                    type="range"
                    min={PHOTO_FRAME_SCALE_MIN}
                    max={PHOTO_FRAME_SCALE_MAX}
                    step={0.05}
                    value={frame.scale}
                    onChange={(event) => setFrame({ ...frame, scale: parseFloat(event.target.value) })}
                    className={`mt-1.5 ${RANGE_CLASS}`}
                  />
                </label>
              </div>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={saving}
            className="flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed border-[#d3bb73]/25 py-10 text-center text-sm text-[#e5e4e2]/60 transition-colors hover:border-[#d3bb73]/50 hover:bg-[#d3bb73]/5 disabled:opacity-40"
          >
            <ImagePlus className="h-10 w-10 text-[#d3bb73]/60" />
            Pracownik nie ma jeszcze zdjęcia.
            <span className="text-xs text-[#e5e4e2]/40">Przeciągnij tu plik ze zdjęciem albo kliknij, aby wybrać z dysku.</span>
          </button>
        )}

        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={pickFile} />

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 px-4 py-2.5 text-sm text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10 disabled:opacity-40"
          >
            <ImagePlus className="h-4 w-4" />
            {src ? 'Zmień zdjęcie…' : 'Wybierz zdjęcie…'}
          </button>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg bg-[#e5e4e2]/10 px-6 py-2.5 text-[#e5e4e2] transition-colors hover:bg-[#e5e4e2]/20 disabled:opacity-40"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || !src}
              className="rounded-lg bg-[#d3bb73] px-6 py-2.5 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-40"
            >
              Zapisz
            </button>
          </div>
        </div>
      </div>

      <FullScreenLoader
        show={saving}
        title="Zapisywanie zdjęcia"
        description={file ? 'Wgrywam zdjęcie i zapisuję kadr…' : 'Zapisuję kadr zdjęcia…'}
      />
    </Dialog>
  );
};
