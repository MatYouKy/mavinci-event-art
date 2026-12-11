'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlignCenter, Check, Download, Loader2, Maximize, Minimize, Scan } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { GRAPHIC_MAX_BYTES, SCREEN_LAYOUT_LIMITS, VIDEO_MAX_BYTES, type ScreenFit } from '@/lib/CRM/visualizations/visualizationScene';
import {
  SCREEN_BAKE, SCREEN_LAYOUT_DEFAULT, alignedShift, bakeSize, isDefaultLayout, layoutFactor, layoutRect, screenBase, screenInfoLines,
  screenNumber, withFit, type ScreenGroup, type ScreenLayout, type ScreenSource,
} from '@/lib/CRM/visualizations/screenLayout';
import { inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import ScreenMockup from './ScreenMockup';
import { screenPng, type MockupImage } from './screenMockupDraw';
import { errorText, uploadLaidOutVideo, uploadVisualizationGraphic, type ScreenApproval } from './visualizationsApi';

/** Wynik „Zapisz ułożenie”: grafika (i wideo) na ekranie, oryginał i ułożenie (`null` — oryginał bez ułożenia). */
export interface ScreenLayoutResult {
  image: string;
  video: string | null;
  source: ScreenSource;
  layout: ScreenLayout | null;
  /** Przerwy między ekranami wspólnego obrazu (u497). */
  gaps: boolean;
  /** Nowe podpisane adresy (ścieżka → adres). */
  urls: Record<string, string>;
}

const FITS: { fit: ScreenFit | 'pixel'; label: string; title: string; Icon: typeof Maximize }[] = [
  { fit: 'fill', label: 'Wypełnij', title: 'Materiał wypełnia cały ekran — brzegi poza proporcjami ekranu są przycięte', Icon: Maximize },
  { fit: 'fit', label: 'Dopasuj', title: 'Cały materiał na ekranie — czarne pola po bokach albo u góry i u dołu', Icon: Minimize },
  { fit: 'pixel', label: '1:1 px', title: 'Piksel materiału na piksel ekranu — tak, jak materiał przygotowano', Icon: Scan },
  { fit: 'scale', label: 'Skala', title: 'Własna skala: 100% — piksel materiału na piksel ekranu', Icon: AlignCenter },
];

const ALIGN: { h: -1 | 0 | 1; v: -1 | 0 | 1; label: string }[] = [
  { h: -1, v: -1, label: 'Lewy górny róg' }, { h: 0, v: -1, label: 'Do góry' }, { h: 1, v: -1, label: 'Prawy górny róg' },
  { h: -1, v: 0, label: 'Do lewej' }, { h: 0, v: 0, label: 'Środek' }, { h: 1, v: 0, label: 'Do prawej' },
  { h: -1, v: 1, label: 'Lewy dolny róg' }, { h: 0, v: 1, label: 'Do dołu' }, { h: 1, v: 1, label: 'Prawy dolny róg' },
];

const dateText = (value: string) => new Date(value).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });

/** Plik z adresu do pobrania (podpisany adres magazynu — bez ciasteczek). */
async function fetchBlob(url: string, what: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Nie udało się pobrać ${what} — odśwież wizualizację i spróbuj ponownie.`);
  return response.blob();
}

function saveFile(blob: Blob, name: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * „Makieta ekranu” (u496, CRM; na Macu `ScreenLayoutSheet`): ekran LED (albo wspólny obraz kilku ekranów) z kabinetami,
 * materiał w skali ekranu, zbliżenie piksel po pikselu, opis skali, ułożenie (wypełnij / dopasuj / 1:1 px / własna skala,
 * położenie — przeciąganie, wyrównanie, przesunięcie w pikselach). „Zapisz ułożenie” składa materiał w rozdzielczości ekranu
 * (grafika do 4096 px, wideo do 3840 px) i daje go na ekran — widok, link dla klienta i pliki wizualizatora pokazują to samo.
 * „Pobierz w rozdzielczości ekranu” — plik dla realizatora.
 */
export default function ScreenLayoutDialog({ visualizationId, group: initial, regroup, graphicUrls, canEdit, approval, shared, onClose, onApply }: {
  visualizationId: string;
  group: ScreenGroup;
  /** Ten sam ekran z przerwami między ekranami włączonymi albo wyłączonymi (u497). */
  regroup: (gaps: boolean) => ScreenGroup | null;
  graphicUrls: Record<string, string>;
  canEdit: boolean;
  approval: ScreenApproval | null;
  shared: boolean;
  onClose: () => void;
  onApply: (result: ScreenLayoutResult) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  // Przerwy między ekranami wspólnego obrazu (u497): płótno z przerwami albo ekrany obok siebie.
  const [gaps, setGaps] = useState(initial.gaps);
  const group = useMemo(() => (gaps === initial.gaps ? initial : regroup(gaps) ?? initial), [gaps, initial, regroup]);
  const canGap = initial.panels.length > 1 && initial.gap > 0.01;
  const sourceImage = group.source?.image ?? group.image;
  const sourceVideo = group.source ? group.source.video : group.video;
  const [blob, setBlob] = useState<Blob | null>(null);
  const [material, setMaterial] = useState<MockupImage | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [layout, setLayout] = useState<ScreenLayout>(initial.layout ?? SCREEN_LAYOUT_DEFAULT);
  const [busy, setBusy] = useState(false);

  // Oryginał materiału z magazynu (obraz w pamięci — składanie i podgląd bez ograniczeń adresów z innej domeny).
  useEffect(() => {
    const url = graphicUrls[sourceImage];
    if (!url) { setFailed('Brak podglądu materiału — odśwież wizualizację.'); return; }
    let cancelled = false;
    let bitmap: ImageBitmap | null = null;
    (async () => {
      try {
        const file = await fetchBlob(url, 'materiału');
        bitmap = await createImageBitmap(file);
        if (cancelled) { bitmap.close(); return; }
        setBlob(file);
        setMaterial({ image: bitmap, width: bitmap.width, height: bitmap.height });
      } catch (error) {
        if (!cancelled) setFailed(errorText(error, 'Nie udało się wczytać materiału.'));
      }
    })();
    return () => {
      cancelled = true;
      bitmap?.close();
    };
  }, [graphicUrls, sourceImage]);

  const size: [number, number] | null = useMemo(() => {
    if (group.source) return [group.source.width, group.source.height];
    return material ? [material.width, material.height] : null;
  }, [group.source, material]);
  const base = screenBase(group);
  const lines = size ? screenInfoLines(group, layout, size, !!sourceVideo) : [];
  const pixelMode = layout.fit === 'scale' && Math.abs(layout.scale - 100) < 0.05;
  const activeFit = pixelMode ? 'pixel' : layout.fit;
  const k = size ? layoutFactor(layout, size, base) : 1;
  const shiftPx = (v: number, axis: 0 | 1) => Math.round(v * base[axis]);

  const chooseFit = (fit: ScreenFit | 'pixel') => {
    if (!size) return;
    if (fit === 'pixel') setLayout({ ...layout, fit: 'scale', scale: 100 });
    else setLayout(withFit(layout, fit, size, base));
  };
  const setShift = (axis: 'x' | 'y', px: number) => {
    if (!Number.isFinite(px)) return;
    const limit = SCREEN_LAYOUT_LIMITS.shift;
    const value = px / base[axis === 'x' ? 0 : 1];
    setLayout({ ...layout, [axis]: Math.round(Math.min(limit, Math.max(-limit, value)) * 1e6) / 1e6 });
  };
  const setScale = (value: number) => {
    if (!Number.isFinite(value)) return;
    setLayout({ ...layout, fit: 'scale', scale: Math.min(SCREEN_LAYOUT_LIMITS.scaleMax, Math.max(SCREEN_LAYOUT_LIMITS.scaleMin, value)) });
  };

  /** Plik dla realizatora: grafika w pełnej rozdzielczości ekranu; wideo — złożone wideo z ekranu (po zapisie ułożenia). */
  const download = async () => {
    if (!material || !group.pixels) return;
    const name = `ekran-${group.pixels[0]}x${group.pixels[1]}`;
    if (sourceVideo) {
      const saved = initial.video && graphicUrls[initial.video];
      const sameLayout = JSON.stringify(initial.layout ?? SCREEN_LAYOUT_DEFAULT) === JSON.stringify(layout) && gaps === initial.gaps;
      if (!saved || !sameLayout) { showSnackbar('Najpierw zapisz ułożenie — plik wideo powstaje przy zapisie.', 'info'); return; }
      showLoader('Pobieram wideo', 'Proszę chwilę poczekać...');
      try {
        saveFile(await fetchBlob(saved, 'wideo'), `${name}.mp4`);
      } catch (error) {
        showSnackbar(errorText(error, 'Nie udało się pobrać wideo.'), 'error');
      } finally {
        hideLoader();
      }
      return;
    }
    showLoader('Przygotowuję plik', 'Składam obraz w rozdzielczości ekranu...');
    try {
      const png = await screenPng(group.pixels, group, material, layout);
      if (!png) throw new Error('Przeglądarka nie przygotowała tak dużego obrazu — użyj aplikacji Mavinci na Maca.');
      saveFile(png, `${name}.png`);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się przygotować pliku.'), 'error');
    } finally {
      hideLoader();
    }
  };

  /** „Zapisz ułożenie”: złożenie w rozdzielczości ekranu i grafika (i wideo) na ekranie; wypełnienie bez przesunięcia — oryginał. */
  const save = async () => {
    if (!material || !size || !blob || busy) return;
    const source: ScreenSource = { image: sourceImage, video: sourceVideo, width: size[0], height: size[1] };
    if (isDefaultLayout(layout)) {
      if (!initial.layout && gaps === initial.gaps) { onClose(); return; }
      onApply({ image: source.image, video: source.video, source, layout: null, gaps, urls: {} });
      return;
    }
    setBusy(true);
    showLoader('Układam materiał na ekranie', 'Składam obraz w rozdzielczości ekranu...');
    try {
      const urls: Record<string, string> = {};
      // Grafika: rozdzielczość ekranu do 4096 px, PNG do 12 MB (większy — mniejszy o 20%).
      let out = bakeSize(base, SCREEN_BAKE.imageMax);
      let png = await screenPng(out, group, material, layout);
      for (let attempt = 0; png && png.size > GRAPHIC_MAX_BYTES && attempt < 6; attempt += 1) {
        out = [Math.max(1, Math.round(out[0] * 0.8)), Math.max(1, Math.round(out[1] * 0.8))];
        png = await screenPng(out, group, material, layout);
      }
      if (!png) throw new Error('Przeglądarka nie przygotowała obrazu ekranu.');
      const image = await uploadVisualizationGraphic(visualizationId, png, Math.max(out[0], out[1]));
      if (image.url) urls[image.path] = image.url;
      let video: string | null = null;
      if (source.video) {
        const address = graphicUrls[source.video];
        if (!address) throw new Error('Brak adresu wideo — odśwież wizualizację i spróbuj ponownie.');
        showLoader('Układam wideo na ekranie', 'Pobieram film…');
        const file = new File([await fetchBlob(address, 'wideo')], 'wideo.mp4', { type: 'video/mp4' });
        const frame = bakeSize(base, SCREEN_BAKE.videoMax, true);
        const done = await uploadLaidOutVideo(visualizationId, file, {
          width: frame[0], height: frame[1], rect: (vw, vh) => layoutRect(layout, [vw, vh], base, frame),
        }, VIDEO_MAX_BYTES, showLoader);
        video = done.path;
        if (done.url) urls[done.path] = done.url;
      }
      onApply({ image: image.path, video, source, layout, gaps, urls });
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się ułożyć materiału na ekranie.'), 'error');
    } finally {
      hideLoader();
      setBusy(false);
    }
  };

  const approvalText = approval
    ? approval.current
      ? { tone: 'text-emerald-300', text: `Klient zaakceptował materiał i skalę: ${approval.name}, ${dateText(approval.at)}.` }
      : { tone: 'text-amber-300', text: `Klient zaakceptował wcześniejszą wersję (${approval.name}, ${dateText(approval.at)}) — po zmianach akceptuje od nowa w linku.` }
    : { tone: 'text-[#e5e4e2]/60', text: shared ? 'Klient zaakceptuje materiał i skalę w linku dla klienta (po zapisaniu wizualizacji).' : 'Udostępnij link dla klienta — klient zaakceptuje w nim materiał i skalę.' };

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Makieta ekranu" scrollBody widthClassName="max-w-6xl">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          {failed ? <p className="text-sm text-red-300">{failed}</p>
            : !material ? <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/70"><Loader2 className="h-4 w-4 animate-spin" />Wczytuję materiał…</p>
              : <ScreenMockup group={group} material={material} layout={layout} onLayout={canEdit ? setLayout : undefined} />}
        </div>
        <div className="space-y-4">
          {canEdit && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-[#d3bb73]/20 text-xs">
                {FITS.map(({ fit, label, title, Icon }) => (
                  <button key={fit} type="button" title={title} disabled={!size || (fit === 'pixel' && !group.pixels)} onClick={() => chooseFit(fit)}
                    aria-pressed={activeFit === fit}
                    className={`flex flex-col items-center gap-1 px-1 py-2 disabled:opacity-40 ${activeFit === fit ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/80 hover:bg-white/10'}`}>
                    <Icon className="h-4 w-4" />{label}
                  </button>
                ))}
              </div>
              {canGap && (
                <label className="flex items-start gap-2 text-sm text-[#e5e4e2]">
                  <input type="checkbox" checked={gaps} onChange={(e) => setGaps(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#d3bb73]" />
                  <span>Uwzględnij przerwy między ekranami ({screenNumber(initial.gap)} m)</span>
                </label>
              )}
              {layout.fit === 'scale' && (
                <div>
                  <span className="mb-1 block text-xs text-[#e5e4e2]/60">Skala [%]</span>
                  <div className="flex items-center gap-2">
                    <input type="range" min={SCREEN_LAYOUT_LIMITS.scaleMin} max={400} step={1} aria-label="Skala [%] — suwak"
                      value={Math.min(400, layout.scale)} onChange={(e) => setScale(Number(e.target.value))} className="min-w-0 flex-1 accent-[#d3bb73]" />
                    <div className="w-24 shrink-0">
                      <input type="number" aria-label="Skala [%]" className={inputClass} min={SCREEN_LAYOUT_LIMITS.scaleMin} max={SCREEN_LAYOUT_LIMITS.scaleMax} step={1}
                        value={Math.round(layout.scale * 10) / 10} onChange={(e) => setScale(Number(e.target.value))} />
                    </div>
                  </div>
                </div>
              )}
              <div className="flex items-start gap-3">
                <div className="grid shrink-0 grid-cols-3 gap-1" role="group" aria-label="Wyrównanie materiału">
                  {ALIGN.map(({ h, v, label }) => (
                    <button key={label} type="button" title={label} aria-label={label} disabled={!size}
                      onClick={() => size && setLayout(alignedShift(layout, size, base, h, v))}
                      className="flex h-6 w-6 items-center justify-center rounded border border-[#d3bb73]/20 hover:bg-[#d3bb73]/15 disabled:opacity-40">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#d3bb73]" />
                    </button>
                  ))}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  {(['x', 'y'] as const).map((axis) => {
                    const span = base[axis === 'x' ? 0 : 1];
                    return (
                      <div key={axis}>
                        <span className="mb-1 block text-xs text-[#e5e4e2]/60">{axis === 'x' ? 'W prawo [px]' : 'W dół [px]'}</span>
                        <div className="flex items-center gap-2">
                          <input type="range" min={-span} max={span} step={1} aria-label={axis === 'x' ? 'W prawo [px] — suwak' : 'W dół [px] — suwak'}
                            value={shiftPx(layout[axis], axis === 'x' ? 0 : 1)} onChange={(e) => setShift(axis, Number(e.target.value))}
                            className="min-w-0 flex-1 accent-[#d3bb73]" />
                          <div className="w-24 shrink-0">
                            <input type="number" aria-label={axis === 'x' ? 'W prawo [px]' : 'W dół [px]'} className={inputClass} step={1}
                              value={shiftPx(layout[axis], axis === 'x' ? 0 : 1)}
                              onChange={(e) => setShift(axis, Number(e.target.value))} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {size && <p className="text-xs text-[#e5e4e2]/50">Przeciągnij materiał na ekranie, aby go przesunąć · skala ×{screenNumber(k)}</p>}
            </div>
          )}
          <dl className="space-y-1.5 rounded-lg bg-[#0f1119]/60 p-3 text-xs">
            {lines.map((line) => (
              <div key={line.label}>
                <dt className="text-[#e5e4e2]/50">{line.label}</dt>
                <dd className={line.tone === 'warn' ? 'text-amber-300' : line.tone === 'ok' ? 'text-emerald-300' : 'text-[#e5e4e2]'}>{line.value}</dd>
              </div>
            ))}
          </dl>
          <p className={`text-xs ${approvalText.tone}`}>{approvalText.text}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryButton} disabled={!material || !group.pixels || busy} onClick={download}
              title={group.pixels ? `Plik dla realizatora: ${group.pixels[0]} × ${group.pixels[1]} px` : 'Uzupełnij rozdzielczość kabinetu na karcie sprzętu'}>
              <Download className="h-4 w-4" />Pobierz w rozdzielczości ekranu
            </button>
            {canEdit && (
              <button type="button" className={primaryButton} disabled={!material || busy} onClick={save}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Zapisz ułożenie
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
