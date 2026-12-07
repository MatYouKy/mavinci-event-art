'use client';

import { useRef } from 'react';
import { Lightbulb } from 'lucide-react';
import type { SceneCatalogEntry, SceneItem, SceneParamValue } from '@/lib/CRM/visualizations/visualizationScene';
import { AIM_LIMITS, fixtureKind } from '@/lib/CRM/visualizations/visualizationStructures';
import {
  BEAM_LIMITS, LIGHT_COLORS, fixtureLight, withFixtureLight, type FixtureLightPatch,
} from '@/lib/CRM/visualizations/visualizationLights';

/*
 * Światło urządzenia w panelu edytora (u413, `visualizationLights.ts`): świeci, kolor (gotowe barwy albo dowolny), jasność,
 * kąt świecenia, pochylenie i obrót głowicy (PAR — pochylenie na pałąku). Jedno urządzenie albo kilka zaznaczonych naraz
 * (pokazane wartości pierwszego, zmiana — wszystkim). Suwaki i próbnik koloru zmieniają scenę na żywo, krok cofania — po
 * puszczeniu suwaka. Mac — `VisualizationLightFields.swift`.
 */

const label = 'text-xs text-[#e5e4e2]/60';
type Params = Record<string, SceneParamValue>;

export default function FixtureLightFields({ fixtures, entryOf, canEdit, onChange, lightsOn, onLightsOn }: {
  fixtures: SceneItem[];
  entryOf: (item: SceneItem) => SceneCatalogEntry | null;
  canEdit: boolean;
  /** Nowe parametry urządzeń (id → parametry): `commit` — koniec zmiany (krok cofania), bez — podgląd na żywo. */
  onChange: (params: Map<string, Params>, commit: boolean) => void;
  /** Światła w widoku; `onLightsOn` — włączenie (gdy wyłączone, zmiany widać dopiero po włączeniu). */
  lightsOn: boolean;
  onLightsOn: (() => void) | null;
}) {
  const pending = useRef<Map<string, Params> | null>(null);
  if (!fixtures.length) return null;
  const first = fixtures[0];
  const light = fixtureLight(first, entryOf(first));
  const kinds = new Set(fixtures.map((f) => fixtureKind(f.params.type)));
  const heads = kinds.size === 1 && kinds.has('moving_head');
  const pars = !kinds.has('moving_head');
  const retro = kinds.size === 1 && kinds.has('retro');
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
      {slider(pars ? 'Pochylenie' : 'Pochylenie głowicy', light.aim.tilt, tiltRange, '°', (v) => ({ aim: { tilt: v } }),
        retro ? '0° — przodem przed siebie, dodatnie — front w górę (wisząca — w dół).'
          : pars ? '0° — przodem w górę (wiszący — w dół), 90° — przodem do przodu urządzenia.'
            : '0° — poziomo przed siebie, 90° — pionowo w górę (wisząca — w dół).')}
      {heads && slider('Obrót głowicy', light.aim.pan, AIM_LIMITS.moving_head.pan, '°', (v) => ({ aim: { pan: v } }),
        'Obrót jarzma wokół pionu: 0° — przód urządzenia, dodatnie — w lewo.')}
    </div>
  );
}
