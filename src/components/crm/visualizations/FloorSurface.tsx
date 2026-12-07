'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ImagePlus, RotateCw } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import {
  FLOOR_KINDS, FLOOR_SAMPLE_MAX_PX, FLOOR_TILE_LIMITS, floorColor, floorSample, type SceneFloor,
} from '@/lib/CRM/visualizations/visualizationScene';
import { inputClass, primaryButton, secondaryButton } from '../social/socialUi';

/*
 * Podłoga ze zdjęcia (u407) i wybór podłogi: podłoga sali (panel „Sala”) i nawierzchnia parkietu (panel parkietu) — rodzaj
 * (deski, płytki, wykładzina, beton albo „Ze zdjęcia”), kolor wzoru, a ze zdjęcia: próbka i jej wymiar na podłodze. Próbkę
 * wycina się ze zdjęcia w oknie „Próbka podłogi”: zaznaczenie na zdjęciu (przeciągnij — nowe, w środku — przesuń, złoty
 * narożnik — rozmiar, „Kwadrat”), obrót o 90°, szerokość próbki na podłodze w metrach (długość z proporcji zaznaczenia — bez
 * rozciągania) i podgląd 3 × 3, jak próbka powtórzy się na podłodze. Próbka idzie do magazynu wizualizacji jak grafiki ekranów
 * (PNG do 1024 px). Od u411: zdjęcie upuszcza się na okno (albo wybiera), a po wczytaniu jest kwadrat 1 × 1 m — ustawia się go na
 * fragmencie zdjęcia, który na podłodze ma metr kwadratowy (inny wymiar — w polu boku). Mac — `FloorSampleSheet`
 * w `VisualizationFloorSample.swift`.
 */

export interface FloorSampleResult { blob: Blob; tile: { x: number; y: number }; color: string }

const VIEW_W = 624;
const VIEW_H = 380;
const PREVIEW = 156;
const HANDLE = 10;
type Rect = { x: number; y: number; w: number; h: number };
type Drag = { mode: 'new' | 'move' | 'size'; x: number; y: number; start: Rect };

const metres = (v: number) => (Math.round(v * 1000) / 1000).toLocaleString('pl-PL');
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Średni kolor próbki (`#rrggbb`) — podłoga na czas wczytywania obrazu i kolor płyty parkietu. */
function averageColor(canvas: HTMLCanvasElement): string {
  const small = document.createElement('canvas');
  small.width = 16;
  small.height = 16;
  const ctx = small.getContext('2d');
  if (!ctx) return '#b9b4ab';
  ctx.drawImage(canvas, 0, 0, 16, 16);
  const data = ctx.getImageData(0, 0, 16, 16).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += data[i + k];
  return `#${sum.map((v) => Math.round(v / (data.length / 4)).toString(16).padStart(2, '0')).join('')}`;
}

/** Okno „Próbka podłogi”: zdjęcie, zaznaczenie próbki, obrót, wymiar na podłodze i podgląd powtórzenia. */
export function FloorSampleDialog({ onClose, onDone }: { onClose: () => void; onDone: (result: FloorSampleResult) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  /** Zdjęcie (po obrocie) w pamięci i zaznaczenie w jego pikselach. */
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [square, setSquare] = useState(true);
  const [width, setWidth] = useState(1);
  /** Plik przeciągany nad oknem (podświetlenie strefy upuszczania). */
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<Drag | null>(null);

  // Skala i przesunięcie zdjęcia w oknie (zdjęcie wpasowane, wyśrodkowane).
  const fit = photo ? Math.min(VIEW_W / photo.width, VIEW_H / photo.height) : 1;
  const ox = photo ? (VIEW_W - photo.width * fit) / 2 : 0;
  const oy = photo ? (VIEW_H - photo.height * fit) / 2 : 0;
  const length = rect && rect.w > 0 ? (width * rect.h) / rect.w : 0;

  const load = async (file: File) => {
    setError(null);
    if (!/^image\//.test(file.type)) { setError('To nie jest zdjęcie (JPG, PNG, WebP, HEIC w Safari).'); return; }
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      setPhoto(canvas);
      const side = Math.round(Math.min(canvas.width, canvas.height) * 0.4);
      setRect({ x: Math.round((canvas.width - side) / 2), y: Math.round((canvas.height - side) / 2), w: side, h: side });
    } catch {
      setError('Nie udało się odczytać zdjęcia.');
    }
  };

  const rotate = () => {
    if (!photo) return;
    const canvas = document.createElement('canvas');
    canvas.width = photo.height;
    canvas.height = photo.width;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.translate(canvas.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(photo, 0, 0);
    setPhoto(canvas);
    // Zaznaczenie obraca się razem ze zdjęciem (o 90° w prawo).
    setRect((r) => (r ? { x: photo.height - r.y - r.h, y: r.x, w: r.h, h: r.w } : r));
  };

  // Zdjęcie z zaznaczeniem i podgląd 3 × 3.
  useEffect(() => {
    const ctx = view.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    if (!photo) return;
    ctx.drawImage(photo, ox, oy, photo.width * fit, photo.height * fit);
    if (rect) {
      const [x, y, w, h] = [ox + rect.x * fit, oy + rect.y * fit, rect.w * fit, rect.h * fit];
      ctx.fillStyle = 'rgba(15,17,25,0.55)';
      ctx.fillRect(0, 0, VIEW_W, y);
      ctx.fillRect(0, y + h, VIEW_W, VIEW_H - y - h);
      ctx.fillRect(0, y, x, h);
      ctx.fillRect(x + w, y, VIEW_W - x - w, h);
      ctx.strokeStyle = '#d3bb73';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#d3bb73';
      ctx.fillRect(x + w - HANDLE / 2, y + h - HANDLE / 2, HANDLE, HANDLE);
      // Wymiar zaznaczenia na podłodze: „1 m²” (kwadrat 1 × 1 m) albo „0,6 × 0,6 m”.
      const label = square && Math.abs(width - 1) < 1e-9 ? '1 m²' : `${metres(width)} × ${metres(length)} m`;
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(label).width;
      const lx = x + w / 2 - tw / 2 - 6;
      const ly = y + h / 2 - 11;
      ctx.fillStyle = 'rgba(15,17,25,0.75)';
      ctx.fillRect(lx, ly, tw + 12, 22);
      ctx.fillStyle = '#d3bb73';
      ctx.fillText(label, lx + 6, ly + 16);
    }
    const pv = preview.current?.getContext('2d');
    if (!pv) return;
    pv.clearRect(0, 0, PREVIEW, PREVIEW);
    if (!rect || rect.w < 2 || rect.h < 2) return;
    const cell = PREVIEW / 3;
    const ch = (cell * rect.h) / rect.w;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j * ch < PREVIEW; j++) pv.drawImage(photo, rect.x, rect.y, rect.w, rect.h, i * cell, j * ch, cell, ch);
    }
  }, [photo, rect, fit, ox, oy, square, width, length]);

  const toPhoto = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const sx = VIEW_W / box.width;
    return { x: ((event.clientX - box.left) * sx - ox) / fit, y: ((event.clientY - box.top) * sx - oy) / fit };
  };
  const limit = (r: Rect): Rect => {
    if (!photo) return r;
    let { x, y, w, h } = r;
    w = clamp(w, 8, photo.width);
    h = clamp(square ? w : h, 8, photo.height);
    if (square) w = h;
    x = clamp(x, 0, photo.width - w);
    y = clamp(y, 0, photo.height - h);
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  };
  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!photo) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = toPhoto(event);
    const r = rect ?? { x: p.x, y: p.y, w: 0, h: 0 };
    const near = HANDLE / fit;
    const mode: Drag['mode'] = rect && Math.abs(p.x - (r.x + r.w)) < near && Math.abs(p.y - (r.y + r.h)) < near ? 'size'
      : rect && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h ? 'move' : 'new';
    drag.current = { mode, x: p.x, y: p.y, start: mode === 'new' ? { x: p.x, y: p.y, w: 0, h: 0 } : r };
  };
  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !photo) return;
    const p = toPhoto(event);
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    if (d.mode === 'move') setRect(limit({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }));
    else if (d.mode === 'size') setRect(limit({ ...d.start, w: d.start.w + dx, h: d.start.h + dy }));
    else {
      const x = Math.min(d.x, p.x);
      const y = Math.min(d.y, p.y);
      setRect(limit({ x, y, w: Math.abs(dx), h: Math.abs(dy) }));
    }
  };

  // Zdjęcie upuszczone na okno (strefa przed wczytaniem albo zdjęcie — podmiana).
  const dropProps = {
    onDragOver: (event: ReactDragEvent) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (event: ReactDragEvent) => {
      event.preventDefault();
      setOver(false);
      const file = Array.from(event.dataTransfer.files).find((f) => /^image\//.test(f.type)) ?? event.dataTransfer.files[0];
      if (file) void load(file);
    },
  };

  const done = async () => {
    if (!photo || !rect) return;
    if (!(width >= FLOOR_TILE_LIMITS.min && width <= FLOOR_TILE_LIMITS.max && length >= FLOOR_TILE_LIMITS.min && length <= FLOOR_TILE_LIMITS.max)) {
      setError(`Wymiar próbki na podłodze od ${FLOOR_TILE_LIMITS.min} do ${FLOOR_TILE_LIMITS.max} m.`);
      return;
    }
    setBusy(true);
    const scale = Math.min(1, FLOOR_SAMPLE_MAX_PX / Math.max(rect.w, rect.h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rect.w * scale));
    canvas.height = Math.max(1, Math.round(rect.h * scale));
    canvas.getContext('2d')?.drawImage(photo, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    setBusy(false);
    if (!blob) { setError('Przeglądarka nie przygotowała próbki.'); return; }
    onDone({ blob, tile: { x: Math.round(width * 1000) / 1000, y: Math.round(length * 1000) / 1000 }, color: averageColor(canvas) });
  };

  return (
    <Modal open onClose={onClose} title="Próbka podłogi">
      <div className="space-y-3">
        <input ref={fileInput} type="file" accept="image/*" className="hidden"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file); }} />
        {!photo ? (
          <button type="button" onClick={() => fileInput.current?.click()} {...dropProps}
            className={`flex h-48 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-[#e5e4e2]/70 ${over
              ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/30 hover:bg-[#d3bb73]/5'}`}>
            <ImagePlus className="h-6 w-6 text-[#d3bb73]" />Przeciągnij tu zdjęcie podłogi
            <span className="text-xs text-[#e5e4e2]/40">lub kliknij · JPG, PNG, WebP, HEIC</span>
          </button>
        ) : (
          <div className={`rounded-lg ${over ? 'ring-2 ring-[#d3bb73]' : ''}`} {...dropProps}>
            <canvas ref={view} width={VIEW_W} height={VIEW_H} className="w-full touch-none cursor-crosshair rounded-lg bg-[#0f1119]"
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
              aria-label="Zdjęcie podłogi — ustaw kwadrat 1 m² na podłodze" />
          </div>
        )}
        <p className="text-xs text-[#e5e4e2]/60">
          Ustaw złoty kwadrat na fragmencie zdjęcia, który na podłodze ma 1 × 1 m (np. metr kwadratowy wykładziny, panel parkietu
          modułowego) — wizualizator powieli go na całym obszarze podłogi. Zdjęcie najlepiej z góry. W środku — przesuń, złoty narożnik
          — rozmiar, przeciągnij obok — nowe zaznaczenie. Inny wymiar (np. płytka 60 cm) — wpisz bok poniżej. Inne zdjęcie — upuść je na okno.
        </p>
        {photo && (
          <div className="flex gap-4">
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={secondaryButton} onClick={rotate}><RotateCw className="h-4 w-4" />Obróć o 90°</button>
                <button type="button" className={secondaryButton} onClick={() => fileInput.current?.click()}><ImagePlus className="h-4 w-4" />Inne zdjęcie…</button>
                <label className="flex items-center gap-2 text-sm text-[#e5e4e2]/80">
                  <input type="checkbox" checked={square} onChange={(e) => { setSquare(e.target.checked); if (e.target.checked && rect) setRect(limit({ ...rect, h: rect.w })); }} />
                  Kwadrat
                </label>
              </div>
              <label className="block">
                <span className="text-xs text-[#e5e4e2]/60">{square ? 'Bok kwadratu na podłodze [m] (1 — metr kwadratowy)' : 'Szerokość zaznaczenia na podłodze [m]'}</span>
                <input type="number" className={inputClass} min={FLOOR_TILE_LIMITS.min} max={FLOOR_TILE_LIMITS.max} step={0.01} value={width}
                  onChange={(e) => setWidth(Number(e.target.value))} />
              </label>
              <p className="text-xs text-[#e5e4e2]/60">
                Próbka na podłodze: {metres(width)} × {metres(length)} m (długość z proporcji zaznaczenia{rect ? `, ${rect.w} × ${rect.h} px` : ''}).
              </p>
            </div>
            <figure className="shrink-0 space-y-1">
              <canvas ref={preview} width={PREVIEW} height={PREVIEW} className="rounded-lg bg-[#0f1119]" aria-label="Podgląd powtórzenia próbki" />
              <figcaption className="text-center text-[11px] text-[#e5e4e2]/50">Powtórzenie 3 × 3</figcaption>
            </figure>
          </div>
        )}
        {error && <p className="text-sm text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={!photo || !rect || busy} onClick={() => { void done(); }}>Użyj próbki</button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Wybór podłogi (sala albo nawierzchnia parkietu): rodzaj, kolor wzoru, a ze zdjęcia — miniatura próbki, jej wymiar na podłodze
 * (do poprawienia bez wycinania od nowa) i „Zmień próbkę…”. `upload` — zapis próbki w magazynie wizualizacji (ścieżka i adres).
 */
export function FloorSurfaceEditor({ title, none, value, onChange, canEdit, sampleUrl, upload, hint }: {
  title: string;
  /** Opis braku podłogi („Nieopisana (jasna)”, „Bez nawierzchni — strefa na rzucie”). */
  none: string;
  value: SceneFloor | null;
  onChange: (floor: SceneFloor | null) => void;
  canEdit: boolean;
  /** Adres próbki do miniatury (`null` — jeszcze bez adresu). */
  sampleUrl: string | null;
  upload: (blob: Blob) => Promise<string | null>;
  hint: string;
}) {
  const [dialog, setDialog] = useState(false);
  const sample = floorSample(value);
  const label = 'text-xs text-[#e5e4e2]/60';
  const setTile = (key: 'x' | 'y', v: number) => {
    if (!sample || !Number.isFinite(v) || v < FLOOR_TILE_LIMITS.min || v > FLOOR_TILE_LIMITS.max) return;
    onChange({ ...value!, tile: { ...sample.tile, [key]: Math.round(v * 1000) / 1000 } });
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <label className="block">
          <span className={label}>{title}</span>
          <select className={inputClass} disabled={!canEdit} value={value?.kind ?? ''}
            onChange={(e) => {
              const kind = e.target.value as SceneFloor['kind'] | '';
              if (kind === 'photo') setDialog(true);
              else onChange(kind ? { kind } : null);
            }}>
            <option value="">{none}</option>
            {FLOOR_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        {value && value.kind !== 'photo' && (
          <input type="color" aria-label={`${title} — kolor`} disabled={!canEdit}
            className="h-9 w-12 cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
            value={floorColor(value)} onChange={(e) => onChange({ ...value, color: e.target.value })} />
        )}
      </div>
      {sample && (
        <div className="flex items-start gap-3">
          {sampleUrl
            ? <Image src={sampleUrl} alt="Próbka podłogi" width={56} height={56} unoptimized className="h-14 w-14 shrink-0 rounded object-cover" />
            : <span className="h-14 w-14 shrink-0 rounded" style={{ background: floorColor(value!) }} />}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="grid grid-cols-2 gap-2">
              {(['x', 'y'] as const).map((key) => (
                <label key={key} className="block">
                  <span className="text-[11px] text-[#e5e4e2]/50">{key === 'x' ? 'Wzdłuż [m]' : 'W poprzek [m]'}</span>
                  <input type="number" className={inputClass} disabled={!canEdit} min={FLOOR_TILE_LIMITS.min} max={FLOOR_TILE_LIMITS.max} step={0.01}
                    defaultValue={sample.tile[key]} key={`${sample.image}:${sample.tile[key]}`}
                    onBlur={(e) => setTile(key, Number(e.target.value))} />
                </label>
              ))}
            </div>
            {canEdit && <button type="button" className="text-xs text-[#d3bb73] hover:underline" onClick={() => setDialog(true)}>Zmień próbkę…</button>}
          </div>
        </div>
      )}
      <p className="text-[11px] text-[#e5e4e2]/50">{hint}</p>
      {dialog && (
        <FloorSampleDialog onClose={() => setDialog(false)} onDone={(result) => {
          setDialog(false);
          void upload(result.blob).then((image) => {
            if (image) onChange({ kind: 'photo', color: result.color, image, tile: result.tile });
          });
        }} />
      )}
    </div>
  );
}
