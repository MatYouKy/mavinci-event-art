'use client';

import { useRef } from 'react';
import Image from 'next/image';
import { Aperture, Lightbulb } from 'lucide-react';
import type { SceneCatalogEntry, SceneItem, SceneParamValue } from '@/lib/CRM/visualizations/visualizationScene';
import { AIM_LIMITS, fixtureKind, fixtureLook, fixtureMount, matrixWallOf, portmanModel } from '@/lib/CRM/visualizations/visualizationStructures';
import {
  BEAM_LIMITS, GOBO_PATTERNS, LIGHT_COLORS, fixtureGobo, fixtureLight, goboCapable, goboFile, withFixtureGobo, withFixtureLight,
  type FixtureGobo, type FixtureLightPatch,
} from '@/lib/CRM/visualizations/visualizationLights';
import { goboPreview } from './goboImage';

/*
 * Światło urządzenia w panelu edytora (u413, `visualizationLights.ts`): świeci, kolor (gotowe barwy albo dowolny), jasność,
 * kąt świecenia, pochylenie i obrót głowicy (PAR — pochylenie na pałąku; Portman P2 EVO — bez pochylenia, u439). Jedno
 * urządzenie albo kilka zaznaczonych naraz (pokazane wartości pierwszego, zmiana — wszystkim). Suwaki i próbnik koloru zmieniają
 * scenę na żywo, krok cofania — po puszczeniu suwaka. Mac — `VisualizationLightFields.swift`.
 */

const label = 'text-xs text-[#e5e4e2]/60';
type Params = Record<string, SceneParamValue>;

export default function FixtureLightFields({ fixtures, entryOf, canEdit, onChange, lightsOn, onLightsOn, gobo }: {
  fixtures: SceneItem[];
  entryOf: (item: SceneItem) => SceneCatalogEntry | null;
  canEdit: boolean;
  /** Gobo (u423): adres własnego gobo (ścieżka → podgląd) i wgranie obrazu (ścieżka w magazynie wizualizacji albo `null`). */
  gobo: { url: (path: string) => string | null; upload: (file: File) => Promise<string | null> };
  /** Nowe parametry urządzeń (id → parametry): `commit` — koniec zmiany (krok cofania), bez — podgląd na żywo. */
  onChange: (params: Map<string, Params>, commit: boolean) => void;
  /** Światła w widoku; `onLightsOn` — włączenie (gdy wyłączone, zmiany widać dopiero po włączeniu). */
  lightsOn: boolean;
  onLightsOn: (() => void) | null;
}) {
  const pending = useRef<Map<string, Params> | null>(null);
  const goboInput = useRef<HTMLInputElement>(null);
  if (!fixtures.length) return null;
  const first = fixtures[0];
  const light = fixtureLight(first, entryOf(first));
  const kinds = new Set(fixtures.map((f) => fixtureKind(f.params.type)));
  const heads = kinds.size === 1 && kinds.has('moving_head');
  const pars = !kinds.has('moving_head');
  const retro = kinds.size === 1 && kinds.has('retro');
  const projector = kinds.size === 1 && kinds.has('gobo');
  // Belka LED pionowo (u533): pochylenie obraca belkę wokół jej osi (w pionie).
  const upright = fixtures.every((f) => fixtureKind(f.params.type) === 'bar' && ['upright', 'stand'].includes(fixtureMount(f.params)));
  // Portman P2 EVO (u439) się nie pochyla (kręgosłup na podstawie albo w uchwycie) — bez suwaka, gdy jest wśród zaznaczonych.
  const fixedTilt = fixtures.some((f) => fixtureKind(f.params.type) === 'retro' && portmanModel(entryOf(f)) === 'p2');
  // Panele Matrix bez pałąka (u534) — bez pochylenia.
  const wallTilt = fixtures.some((f) => matrixWallOf(f, entryOf(f)) !== null);
  // Pochylenie: zakres wspólny dla zaznaczonych brył (głowa ruchoma −45…90°, PAR, lampa retro i belka LED −90…90°).
  const tiltRange: readonly [number, number] = pars ? AIM_LIMITS.par.tilt : AIM_LIMITS.moving_head.tilt;

  const make = (patch: FixtureLightPatch) => new Map(fixtures.map((f) => [f.id, withFixtureLight(f.params, entryOf(f), patch)]));
  const preview = (patch: FixtureLightPatch) => {
    const next = make(patch);
    pending.current = next;
    onChange(next, false);
  };
  const commit = () => {
    const next = pending.current;
    pending.current = null;
    if (next) onChange(next, true);
  };
  const apply = (patch: FixtureLightPatch) => {
    pending.current = null;
    onChange(make(patch), true);
  };

  // Gobo (u423): tylko gdy wszystkie zaznaczone to głowy spot / beam (jedna soczewka).
  const gobos = fixtures.every((f) => goboCapable(f.params.type, fixtureLook(entryOf(f))));
  const currentGobo = gobos ? fixtureGobo(first, entryOf(first)) : null;
  const ownGobo = currentGobo ? goboFile(currentGobo.key) : null;
  const makeGobo = (next: FixtureGobo | null) => new Map(fixtures.map((f) => [f.id, withFixtureGobo(f.params, next)]));
  const setGobo = (next: FixtureGobo | null) => {
    pending.current = null;
    onChange(makeGobo(next), true);
  };
  const previewGobo = (next: FixtureGobo) => {
    const map = makeGobo(next);
    pending.current = map;
    onChange(map, false);
  };
  const uploadGobo = async (file: File) => {
    const path = await gobo.upload(file);
    if (path) setGobo({ key: path, angle: currentGobo?.angle ?? 0, invert: currentGobo?.invert ?? false });
  };
  const goboButton = (key: string | null, title: string, image: string | null) => {
    const on = (currentGobo?.key ?? null) === key;
    return (
      <button key={key ?? 'none'} type="button" disabled={!canEdit} title={title} aria-label={title} aria-pressed={on}
        onClick={() => setGobo(key ? { key, angle: currentGobo?.angle ?? 0, invert: currentGobo?.invert ?? false } : null)}
        className={`flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border bg-black text-[10px] text-[#e5e4e2]/70 disabled:opacity-40 ${on ? 'border-white ring-2 ring-[#d3bb73]' : 'border-white/20'}`}>
        {image ? <Image src={image} alt="" width={32} height={32} unoptimized className="h-full w-full object-cover" /> : 'Bez'}
      </button>
    );
  };

  const slider = (text: string, value: number, [min, max]: readonly [number, number], unit: string, patch: (v: number) => FixtureLightPatch, title?: string) => (
    <label className="block" title={title}>
      <span className="flex items-baseline justify-between">
        <span className={label}>{text}</span>
        <span className="text-xs tabular-nums text-[#e5e4e2]/80">{Math.round(value)}{unit}</span>
      </span>
      <input type="range" min={min} max={max} step={1} value={value} disabled={!canEdit} aria-label={text}
        className="w-full accent-[#d3bb73] disabled:opacity-40"
        onChange={(e) => preview(patch(Number(e.target.value)))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </label>
  );

  return (
    <div className="space-y-2 rounded-lg border border-[#d3bb73]/15 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-[#d3bb73]">
          <Lightbulb className="h-3.5 w-3.5" />Światło{fixtures.length > 1 ? ` · ${fixtures.length} urządzeń` : ''}
        </span>
        <label className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/80">
          <input type="checkbox" disabled={!canEdit} checked={light.on} onChange={(e) => apply({ on: e.target.checked })} className="accent-[#d3bb73]" />
          Świeci
        </label>
      </div>
      {!lightsOn && onLightsOn && (
        <p className="text-[11px] text-[#e5e4e2]/50">
          Światła w widoku są wyłączone.{' '}
          <button type="button" className="text-[#d3bb73] hover:underline" onClick={onLightsOn}>Włącz światła</button>
        </p>
      )}
      <div>
        <span className={label}>Kolor</span>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {LIGHT_COLORS.map((c) => (
            <button key={c.color} type="button" disabled={!canEdit} title={c.label} aria-label={c.label} aria-pressed={light.color === c.color}
              onClick={() => apply({ color: c.color })}
              className={`h-5 w-5 rounded-full border disabled:opacity-40 ${light.color === c.color ? 'border-white ring-2 ring-[#d3bb73]' : 'border-white/20'}`}
              style={{ background: c.color }} />
          ))}
          <input type="color" disabled={!canEdit} value={light.color} title="Dowolny kolor" aria-label="Dowolny kolor"
            className="h-6 w-8 cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent disabled:opacity-40"
            onChange={(e) => preview({ color: e.target.value })} onBlur={commit} />
        </div>
      </div>
      {slider('Jasność', light.level, [0, 100], '%', (v) => ({ level: v }))}
      {slider('Kąt świecenia', light.beam, [BEAM_LIMITS.min, BEAM_LIMITS.max], '°', (v) => ({ beam: v }),
        'Pełny kąt stożka światła — wąski snop (spot) albo szeroka plama (wash).')}
      {!fixedTilt && !wallTilt && slider(upright ? 'Obrót belki' : pars ? 'Pochylenie' : 'Pochylenie głowicy', light.aim.tilt, tiltRange, '°', (v) => ({ aim: { tilt: v } }),
        upright ? '0° — soczewkami przed siebie, dodatnie — w lewo (wokół osi belki).'
          : retro ? '0° — przodem przed siebie, dodatnie — front w górę (wisząca — w dół).'
          : projector ? '0° — obiektywem poziomo przed siebie, dodatnie — w górę (wiszący — w dół).'
          : pars ? '0° — przodem w górę (wiszący — w dół), 90° — przodem do przodu urządzenia.'
            : '0° — poziomo przed siebie, 90° — pionowo w górę (wisząca — w dół).')}
      {fixedTilt && (
        <p className="text-[11px] text-[#e5e4e2]/50">
          Portman P2 EVO się nie pochyla — świeci przodem do przodu; kierunek ustawisz obrotem elementu.
        </p>
      )}
      {wallTilt && !fixedTilt && (
        <p className="text-[11px] text-[#e5e4e2]/50">Panele bez pałąka się nie pochylają — kierunek ustawisz obrotem elementu.</p>
      )}
      {heads && slider('Obrót głowicy', light.aim.pan, AIM_LIMITS.moving_head.pan, '°', (v) => ({ aim: { pan: v } }),
        'Obrót jarzma wokół pionu: 0° — przód urządzenia, dodatnie — w lewo.')}
      {gobos && (
        <div className="space-y-1.5 border-t border-[#d3bb73]/10 pt-2">
          <span className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/60"><Aperture className="h-3.5 w-3.5" />Gobo</span>
          <div className="flex flex-wrap items-center gap-1">
            {goboButton(null, 'Bez gobo', null)}
            {GOBO_PATTERNS.map((g) => goboButton(g.id, g.label, goboPreview(g.id, currentGobo?.invert ?? false)))}
            {ownGobo && goboButton(ownGobo, 'Własne gobo', gobo.url(ownGobo))}
            {canEdit && (
              <button type="button" className="rounded border border-[#d3bb73]/30 px-2 py-1 text-[11px] text-[#d3bb73] hover:bg-[#d3bb73]/10"
                onClick={() => goboInput.current?.click()}>
                Własne…
              </button>
            )}
            <input ref={goboInput} type="file" accept="image/*" className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void uploadGobo(file);
              }} />
          </div>
          {currentGobo && (
            <>
              <label className="block">
                <span className="flex items-baseline justify-between">
                  <span className={label}>Obrót gobo</span>
                  <span className="text-xs tabular-nums text-[#e5e4e2]/80">{Math.round(currentGobo.angle)}°</span>
                </span>
                <input type="range" min={-180} max={180} step={1} value={currentGobo.angle} disabled={!canEdit} aria-label="Obrót gobo"
                  className="w-full accent-[#d3bb73] disabled:opacity-40"
                  onChange={(e) => previewGobo({ ...currentGobo, angle: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[#e5e4e2]/80"
                title="Negatyw: światło przechodzi tam, gdzie tarcza jest ciemna (np. logo czarne na białym tle → jasne logo).">
                <input type="checkbox" disabled={!canEdit} checked={currentGobo.invert} className="accent-[#d3bb73]"
                  onChange={(e) => setGobo({ ...currentGobo, invert: e.target.checked })} />
                Negatyw
              </label>
            </>
          )}
          <p className="text-[11px] text-[#e5e4e2]/50">
            Wzory są poglądowe. Tarczę urządzenia albo logo wgraj jako własne gobo (obraz: jasne przepuszcza światło, ciemne zatrzymuje).
            Gobo widać przy włączonych światłach — na podłodze, ścianach i bryłach.
          </p>
        </div>
      )}
    </div>
  );
}
