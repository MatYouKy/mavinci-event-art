'use client';

import Image from 'next/image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Feather } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import {
  DECOR_LIMITS, DECOR_NAME_MAX, decorBom, decorDimensionsText, decorFeatherCount, decorInfo, decorKey, decorTemplateInfo, feathersLabel, mouthOf,
  newDecorConfig, tablesLabel, type DecorConfig, type DecorShape,
} from '@/lib/CRM/visualizations/visualizationDecor';
import { newCompositionItem, newSceneItem, type SceneItem } from '@/lib/CRM/visualizations/visualizationScene';
import { TABLE_HEIGHT_M, sceneItemSolids } from '@/lib/CRM/visualizations/visualizationSolids';
import { inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import VisualizationHint from './VisualizationHint';
import { SceneRenderer, lookAt, multiply, perspective, toGl, venueMeshes } from './sceneGl';

/*
 * Konfigurator kompozycji dekoracji (CRM; Mac — `VisualizationDecorViews.swift`): podstawa (wazon, świecznik) i pióra
 * z magazynu, liczba piór każdego rodzaju, warstwy, średnica parasola i wysokość od blatu. Podgląd 3D na stole Ø 1,8 m
 * z krzesłami (przeciąganie obraca, kółko przybliża), wymiary, które faktycznie wychodzą z piór, i sprzęt z magazynu
 * (na ile stołów starczy). Kompozycje liczy `visualizationDecor.ts`.
 */

const label = 'text-xs text-[#e5e4e2]/60';
const centimetres = (v: number) => `${Math.round(v * 100)} cm`;

/** Wynik konfiguratora: ustawienia, nazwa i czy zapisać w bibliotece. */
export interface DecorComposerResult { config: DecorConfig; name: string; toLibrary: boolean }

export default function DecorComposer({
  title, shapes, initial, initialName, mode, canSaveLibrary, onClose, onSave,
}: {
  title: string;
  shapes: DecorShape[];
  initial: DecorConfig | null;
  initialName: string;
  /** `library` — kompozycja w bibliotece (zawsze z nazwą), `item` — kompozycja w wizualizacji (opcjonalnie też w bibliotece). */
  mode: 'library' | 'item';
  canSaveLibrary: boolean;
  onClose: () => void;
  onSave: (result: DecorComposerResult) => void;
}) {
  const bases = useMemo(() => shapes.filter((s) => s.template !== 'feather' && s.height), [shapes]);
  const feathers = useMemo(() => shapes.filter((s) => s.template === 'feather' && s.length), [shapes]);
  const [config, setConfig] = useState<DecorConfig | null>(() => initial ?? (bases[0] ? newDecorConfig(bases[0], feathers) : null));
  const [name, setName] = useState(initialName);
  const [toLibrary, setToLibrary] = useState(mode === 'library');
  const owned = useMemo(() => new Map(shapes.map((s) => [s.equipmentId, s.owned])), [shapes]);

  const chooseBase = (equipmentId: string) => {
    const base = bases.find((b) => b.equipmentId === equipmentId);
    if (!base) return;
    const next = newDecorConfig(base, feathers);
    if (!next) return;
    // Pióra zostają, jeśli nowa podstawa ma wylot; wysokość parasola przesuwa się o różnicę wysokości wylotów.
    if (config?.plume && next.plume) {
      const before = mouthOf(config.base)?.z ?? 0;
      const after = mouthOf(next.base)?.z ?? 0;
      const height = Math.round((config.plume.height + after - before) * 100) / 100;
      next.plume = { ...config.plume, height: Math.min(DECOR_LIMITS.plumeHeight.max, Math.max(DECOR_LIMITS.plumeHeight.min, height)) };
    }
    setConfig(next);
    if (!name.trim() || name === config?.base.name) setName(base.name);
  };

  const mouth = config ? mouthOf(config.base) : null;
  const plume = config?.plume ?? null;
  const total = config ? decorFeatherCount(config) : 0;
  const info = config ? decorInfo(config) : null;

  const featherCount = (equipmentId: string) => plume?.items.find((f) => f.equipmentId === equipmentId)?.count ?? 0;
  const setFeatherCount = (shape: DecorShape, count: number) => {
    if (!config || !mouth) return;
    const n = Math.max(0, Math.min(DECOR_LIMITS.feathers.max, Math.round(count)));
    const current = plume ?? { items: [], layers: 3, diameter: 1.1, height: Math.round((mouth.z + 0.32) * 20) / 20 };
    const others = current.items.filter((f) => f.equipmentId !== shape.equipmentId);
    const items = n ? [...others, { equipmentId: shape.equipmentId, name: shape.name, length: shape.length!, color: shape.color ?? '#f6f3ec', count: n }]
      .sort((a, b) => feathers.findIndex((f) => f.equipmentId === a.equipmentId) - feathers.findIndex((f) => f.equipmentId === b.equipmentId))
      : others;
    const sum = items.reduce((s, f) => s + f.count, 0);
    if (sum > DECOR_LIMITS.feathers.max) return;
    setConfig({ ...config, plume: items.length ? { ...current, items } : null });
  };
  const setPlume = (patch: Partial<NonNullable<DecorConfig['plume']>>) => {
    if (!config?.plume) return;
    setConfig({ ...config, plume: { ...config.plume, ...patch } });
  };

  const bom = config ? decorBom(config) : [];
  const tables = bom.length ? Math.min(...bom.map((line) => {
    const have = owned.get(line.equipmentId);
    return typeof have === 'number' ? Math.floor(have / line.count) : Infinity;
  })) : 0;
  const cleanName = name.trim().slice(0, DECOR_NAME_MAX);
  const valid = !!config && (!toLibrary || !!cleanName);
  const heightRange = mouth ? { min: Math.max(DECOR_LIMITS.plumeHeight.min, Math.ceil((mouth.z + 0.05) * 20) / 20), max: Math.min(DECOR_LIMITS.plumeHeight.max, Math.floor((mouth.z + 0.7) * 20) / 20) } : null;

  return (
    <Modal open onClose={onClose} title={title} scrollBody>
      {!config ? (
        <p className="text-sm text-[#e5e4e2]/70">
          W magazynie nie ma jeszcze sprzętu z kształtem do kompozycji. Kształty ustawia się w Wizualizacje → Kompozycje → „Sprzęt do kompozycji”.
        </p>
      ) : (
        <div className="space-y-4">
          <DecorPreview config={config} />
          <p className="text-sm text-[#e5e4e2]">{decorDimensionsText(config)}</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={label}>Podstawa</span>
              <select className={inputClass} value={config.base.equipmentId} onChange={(e) => chooseBase(e.target.value)}>
                {bases.map((b) => (
                  <option key={b.equipmentId} value={b.equipmentId}>{b.name} — {centimetres(b.height!)}</option>
                ))}
                {!bases.some((b) => b.equipmentId === config.base.equipmentId) && <option value={config.base.equipmentId}>{config.base.name}</option>}
              </select>
              <span className="mt-1 block text-[11px] text-[#e5e4e2]/50">{decorTemplateInfo(config.base.template).label} · Ø {centimetres(config.base.diameter)}</span>
            </label>
            <label className="block">
              <span className={label}>Nazwa{mode === 'item' ? ' w wizualizacji' : ''}</span>
              <input className={inputClass} value={name} maxLength={DECOR_NAME_MAX} placeholder="Gatsby — białe pióra" onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          {mouth ? (
            <div className="space-y-3 rounded-lg bg-[#0f1119]/50 p-3">
              <div className="flex items-center gap-2">
                <Feather className="h-4 w-4 text-[#d3bb73]" />
                <span className="text-sm text-[#e5e4e2]">Pióra</span>
                <span className="ml-auto text-xs text-[#e5e4e2]/60">{total ? feathersLabel(total) : 'bez piór'}</span>
              </div>
              {feathers.length ? (
                <div className="grid grid-cols-2 gap-2">
                  {feathers.map((f) => (
                    <label key={f.equipmentId} className="block space-y-1 rounded-md bg-[#1c1f33]/60 p-2 text-sm text-[#e5e4e2]">
                      <span className="flex items-center gap-2">
                        {/* Pióro w kolorze piór z kształtu sprzętu (jasny obrys — widać też czarne pióra). */}
                        <Feather className="h-5 w-5 shrink-0" style={{ color: '#e5e4e2' }} fill={f.color ?? '#f6f3ec'} strokeWidth={1.25} aria-hidden />
                        <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <input type="number" min={0} max={DECOR_LIMITS.feathers.max} aria-label={`Liczba: ${f.name}`} className={`${inputClass} py-1`}
                          value={featherCount(f.equipmentId)} onChange={(e) => setFeatherCount(f, Number(e.target.value) || 0)} />
                        <span className="shrink-0 text-xs text-[#e5e4e2]/50">{typeof f.owned === 'number' ? `z ${f.owned}` : ''}</span>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#e5e4e2]/60">Brak piór z kształtem „Pióro strusie” w magazynie.</p>
              )}
              {plume && (
                <div className="grid grid-cols-3 gap-3">
                  <RangeField text="Warstwy" value={plume.layers} min={DECOR_LIMITS.layers.min} max={DECOR_LIMITS.layers.max} step={1}
                    show={String(plume.layers)} hint="Zewnętrzna warstwa ma najwięcej piór i opada najniżej, wewnętrzna stoi najbardziej pionowo."
                    onChange={(v) => setPlume({ layers: v })} />
                  <RangeField text="Średnica parasola" value={plume.diameter} min={0.6} max={1.6} step={0.05} show={centimetres(plume.diameter)}
                    hint="Średnica pióropusza z góry. Wygięcie piór dobiera się samo; pod podglądem — co faktycznie wychodzi z piór tej długości."
                    onChange={(v) => setPlume({ diameter: v })} />
                  {heightRange && (
                    <RangeField text="Wysokość od blatu" value={plume.height} min={heightRange.min} max={Math.max(heightRange.min, heightRange.max)} step={0.05}
                      show={centimetres(plume.height)} hint="Wierzch pióropusza nad blatem stołu (razem z wazonem)."
                      onChange={(v) => setPlume({ height: v })} />
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#e5e4e2]/60">Ta podstawa nie ma wylotu na pióra.</p>
          )}
          <div className="space-y-1 rounded-lg bg-[#0f1119]/50 p-3 text-sm">
            <p className={label}>Sprzęt z magazynu na jedną kompozycję</p>
            {bom.map((line) => {
              const have = owned.get(line.equipmentId);
              return (
                <p key={line.equipmentId} className="text-[#e5e4e2]">
                  {line.count} × {line.name}
                  <span className="text-[#e5e4e2]/50">{typeof have === 'number' ? ` — w magazynie ${have}` : ''}</span>
                </p>
              );
            })}
            {Number.isFinite(tables) && <p className="text-xs text-[#d3bb73]">Starczy na {tablesLabel(tables)}.</p>}
            {info?.plume && <p className="text-xs text-[#e5e4e2]/50">Pióra w warstwach (od zewnętrznej): {info.plume.counts.join(' + ')}.</p>}
          </div>
          {mode === 'item' && canSaveLibrary && (
            <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
              <input type="checkbox" checked={toLibrary} onChange={(e) => setToLibrary(e.target.checked)} />
              Zapisz też w bibliotece kompozycji (pod tą nazwą)
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
            <button type="button" className={primaryButton} disabled={!valid}
              onClick={() => { if (config) onSave({ config, name: cleanName || config.base.name, toLibrary }); }}>
              {mode === 'library' ? <BookmarkPlus className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              {mode === 'library' ? 'Zapisz w bibliotece' : 'Zastosuj'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function RangeField({ text, value, min, max, step, show, hint, onChange }: {
  text: string; value: number; min: number; max: number; step: number; show: string; hint: string; onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-1">
        <VisualizationHint title={text} text={hint}><span className={label}>{text}</span></VisualizationHint>
        <span className="text-xs text-[#e5e4e2]">{show}</span>
      </span>
      <input type="range" className="w-full accent-[#d3bb73]" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.round(v * 100) / 100); }} />
    </label>
  );
}

/** Podgląd 3D kompozycji na okrągłym stole z krzesłami: przeciąganie obraca, kółko przybliża. */
export function DecorPreview({ config, height = 300 }: { config: DecorConfig; height?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SceneRenderer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [width, setWidth] = useState(600);
  const [cam, setCam] = useState({ azimuth: 35, elevation: 18, distance: 3.6 });
  const drag = useRef<{ x: number; y: number; azimuth: number; elevation: number } | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    try {
      const r = new SceneRenderer(el);
      r.showWalls = false;
      r.setVenue(venueMeshes({ lines: null, parts: [], chosen: [], room: { length: 4, width: 4, height: 3, rooms: [] }, shapes: [], ceiling: 3 }));
      renderer.current = r;
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Nie udało się uruchomić podglądu 3D.');
    }
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)));
    observer.observe(el);
    // Kółko przybliża podgląd (bez przewijania okna pod spodem).
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setCam((c) => ({ ...c, distance: Math.max(1.2, Math.min(9, c.distance * (event.deltaY > 0 ? 1.1 : 0.9))) }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  const scene = useMemo<SceneItem[]>(() => {
    const table = newSceneItem('table_round', { x: 0, y: 0 }, null, 'stol');
    return [table, newCompositionItem(config, 'Kompozycja', { x: 0, y: 0 }, 'kompozycja', TABLE_HEIGHT_M)];
  }, [config]);

  useEffect(() => {
    const r = renderer.current;
    const el = canvas.current;
    if (!r || !el) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    r.setSolids(scene.flatMap((item) => sceneItemSolids(item, null).map((solid) => ({ solid, selected: false }))));
    const info = decorInfo(config);
    const tz = TABLE_HEIGHT_M + info.height / 2;
    const a = (cam.azimuth * Math.PI) / 180;
    const e = (cam.elevation * Math.PI) / 180;
    const eye = toGl(cam.distance * Math.cos(e) * Math.cos(a), cam.distance * Math.cos(e) * Math.sin(a), tz + cam.distance * Math.sin(e));
    const view = lookAt(eye, toGl(0, 0, tz), [0, 1, 0]);
    const proj = perspective((38 * Math.PI) / 180, width / height, 0.05, 50);
    const frame = requestAnimationFrame(() => r.render(multiply(proj, view), el.width, el.height));
    return () => cancelAnimationFrame(frame);
  }, [scene, config, cam, width, height]);

  if (failed) return <p className="rounded-lg bg-[#0f1119]/50 p-4 text-sm text-red-300">{failed}</p>;
  return (
    <div ref={wrap} className="overflow-hidden rounded-lg" style={{ height }}>
      <canvas ref={canvas} className="h-full w-full cursor-grab touch-none" style={{ width, height }}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, azimuth: cam.azimuth, elevation: cam.elevation }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setCam((c) => ({ ...c, azimuth: d.azimuth - (e.clientX - d.x) * 0.4, elevation: Math.max(-5, Math.min(80, d.elevation + (e.clientY - d.y) * 0.3)) }));
        }}
        onPointerUp={() => { drag.current = null; }} />
    </div>
  );
}

// MARK: Szkic kompozycji (siatka „Kompozycje”)

const THUMB = { width: 480, height: 360 };
/** Szkice wg klucza kompozycji (`decorKey`) — liczone raz na sesję strony. */
const thumbnails = new Map<string, string>();
/** Jeden ukryty renderer na wszystkie szkice (przeglądarka ma limit kontekstów WebGL); `null` — WebGL niedostępny. */
let thumbnailRenderer: { canvas: HTMLCanvasElement; renderer: SceneRenderer } | null | undefined;

/** Szkic kompozycji na stole (obraz PNG jako data URL) albo `null`, gdy WebGL jest niedostępny. */
function decorThumbnail(config: DecorConfig): string | null {
  const key = decorKey(config);
  const cached = thumbnails.get(key);
  if (cached) return cached;
  if (thumbnailRenderer === undefined) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = THUMB.width;
      canvas.height = THUMB.height;
      const renderer = new SceneRenderer(canvas);
      renderer.showWalls = false;
      renderer.setVenue(venueMeshes({ lines: null, parts: [], chosen: [], room: { length: 4, width: 4, height: 3, rooms: [] }, shapes: [], ceiling: 3 }));
      thumbnailRenderer = { canvas, renderer };
    } catch {
      thumbnailRenderer = null;
    }
  }
  if (!thumbnailRenderer) return null;
  const { canvas, renderer } = thumbnailRenderer;
  const scene = [newSceneItem('table_round', { x: 0, y: 0 }, null, 'stol'), newCompositionItem(config, 'Kompozycja', { x: 0, y: 0 }, 'kompozycja', TABLE_HEIGHT_M)];
  renderer.setSolids(scene.flatMap((item) => sceneItemSolids(item, null).map((solid) => ({ solid, selected: false }))));
  const info = decorInfo(config);
  const size = Math.max(info.height, info.radius * 2, 0.4);
  const distance = size * 1.9 + 0.5;
  const tz = TABLE_HEIGHT_M + info.height * 0.55;
  const a = (35 * Math.PI) / 180;
  const e = (14 * Math.PI) / 180;
  const eye = toGl(distance * Math.cos(e) * Math.cos(a), distance * Math.cos(e) * Math.sin(a), tz + distance * Math.sin(e));
  const view = lookAt(eye, toGl(0, 0, tz), [0, 1, 0]);
  const proj = perspective((38 * Math.PI) / 180, THUMB.width / THUMB.height, 0.05, 50);
  renderer.render(multiply(proj, view), THUMB.width, THUMB.height);
  // Odczyt w tym samym zadaniu co rysowanie — bufor WebGL jest jeszcze pełny.
  const url = canvas.toDataURL('image/png');
  thumbnails.set(key, url);
  return url;
}

/** Szkic 3D kompozycji (wazon / świecznik z piórami na stole) — siatka „Kompozycje”. */
export function DecorThumbnail({ config, alt, className = '' }: { config: DecorConfig; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // Kolejne szkice w kolejnych klatkach — siatka nie zamraża strony.
    const frame = requestAnimationFrame(() => { if (alive) setUrl(decorThumbnail(config)); });
    return () => { alive = false; cancelAnimationFrame(frame); };
  }, [config]);
  return (
    <span className={`block overflow-hidden bg-[#f4f3ee] ${className}`}>
      {url
        ? <Image src={url} alt={alt} width={THUMB.width} height={THUMB.height} unoptimized className="h-full w-full object-cover" />
        : <span className="flex h-full w-full items-center justify-center text-xs text-[#1c1f33]/50">Szkic…</span>}
    </span>
  );
}
