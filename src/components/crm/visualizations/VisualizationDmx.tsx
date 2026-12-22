'use client';

import { useState } from 'react';
import { AlertTriangle, Copy, Lightbulb } from 'lucide-react';
import { DMX_LIMITS, type DmxPatch, type SceneCatalogEntry, type SceneItem } from '@/lib/CRM/visualizations/visualizationScene';
import {
  autoPatch, clearPatch, dmxPatchText, dmxRows, dmxText, dmxUniverses, type DmxRow,
} from '@/lib/CRM/visualizations/visualizationDmx';
import { cardClass, inputClass, secondaryButton } from '../social/socialUi';

/*
 * Adresy DMX do testu oświetlenia (u408): karta „Adresy DMX” (lista patchu, adresowanie po kolei, lista do skopiowania,
 * jak podłączyć konsolę do Capture) i pola adresu w panelu urządzenia. Mac — `VisualizationDmx.swift`.
 */

type Notify = (text: string, kind: 'success' | 'error' | 'warning' | 'info') => void;

/** Liczba z rzeczownikiem: 1 urządzenie, 2 urządzenia, 5 urządzeń. */
const plural = (n: number, one: string, few: string, many: string) =>
  `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;

const rangeText = (row: DmxRow) =>
  (row.patch ? `${dmxText(row.patch)}–${row.patch.universe}.${String(row.last).padStart(3, '0')}` : 'bez adresu');

// Ściana z paneli Matrix (u534): kanały wszystkich paneli, po kolei.
const footprintText = (row: DmxRow) =>
  (row.footprint.known ? `${row.footprint.mode}, ${row.footprint.channels} kan.` : `${row.footprint.mode}, liczba kanałów nieznana`)
  + (row.footprint.units > 1 ? ` (${plural(row.footprint.units, 'panel', 'panele', 'paneli')} po ${row.footprint.channels / row.footprint.units})` : '');

/** Opis problemu z adresem urządzenia (`null` — adres w porządku). */
function rowProblem(row: DmxRow, nameOf: (id: string) => string): string | null {
  if (row.overflow) return `Wychodzi poza kanał ${DMX_LIMITS.channels} uniwersum ${row.patch!.universe}.`;
  if (row.conflicts.length) return `Zachodzi na: ${row.conflicts.map(nameOf).join(', ')}.`;
  return null;
}

/** Karta „Adresy DMX” w edytorze: patch urządzeń oświetleniowych sceny. */
export function DmxCard({ items, entryOf, canEdit, onApply, onSelect, notify }: {
  items: SceneItem[];
  entryOf: (item: SceneItem) => SceneCatalogEntry | null;
  canEdit: boolean;
  /** Nowa lista elementów (z cofaniem Cmd/Ctrl+Z). */
  onApply: (next: SceneItem[]) => void;
  onSelect: (itemId: string) => void;
  notify: Notify;
}) {
  const rows = dmxRows(items, entryOf);
  if (!rows.length) return null;
  const names = new Map(rows.map((r) => [r.item.id, r.item.name]));
  const nameOf = (id: string) => names.get(id) ?? 'urządzenie';
  const universes = dmxUniverses(rows);
  const patched = rows.filter((r) => r.patch).length;
  const problems = rows.filter((r) => r.overflow || r.conflicts.length).length;
  const unknown = rows.filter((r) => !r.footprint.known).length;
  const used = rows.reduce((sum, r) => sum + (r.patch ? r.footprint.channels : 0), 0);

  const patch = (mode: 'all' | 'missing') => {
    const result = autoPatch(items, entryOf, mode);
    if (!result.patched && !result.left) {
      notify('Wszystkie urządzenia mają już adresy.', 'info');
      return;
    }
    onApply(result.items);
    notify(result.left ? `Zaadresowano ${result.patched}, bez miejsca: ${result.left}.` : `Zaadresowano urządzeń: ${result.patched}.`, result.left ? 'warning' : 'success');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dmxPatchText(rows));
      notify('Lista adresów DMX w schowku.', 'success');
    } catch {
      notify('Nie udało się skopiować listy.', 'error');
    }
  };

  return (
    <div className={`${cardClass} space-y-3 p-4`}>
      <div className="flex items-center gap-2">
        <Lightbulb className="h-4 w-4 text-[#d3bb73]" />
        <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Adresy DMX</h3>
      </div>
      <p className="text-xs text-[#e5e4e2]/60">
        {plural(rows.length, 'urządzenie', 'urządzenia', 'urządzeń')} · z adresem {patched}{universes.length ? ` · uniwersa: ${universes.join(', ')} · kanały: ${used}` : ''}.
        {' '}Adresy idą do pliku „Capture (MVR)” — urządzenia przychodzą do Capture zaadresowane.
      </p>
      {universes.length > 1 && (
        <p className="text-xs text-amber-300">
          Patch zajmuje {plural(universes.length, 'uniwersum', 'uniwersa', 'uniwersów')} — Capture Solo pokazuje 1 uniwersum (Duet 2, Quartet 4, Symphony bez limitu).
        </p>
      )}
      {problems > 0 && <p className="text-xs text-red-300">Adresy do poprawy: {problems} (nakładają się albo wychodzą poza {DMX_LIMITS.channels}).</p>}
      {unknown > 0 && (
        <p className="text-xs text-amber-300">
          Bez liczby kanałów w karcie sprzętu: {unknown} (karta sprzętu → Wizualizacja → tryb i kanały DMX) — liczone jako 1 kanał.
        </p>
      )}
      {canEdit && (
        <div className="flex flex-wrap gap-1">
          <button type="button" className={secondaryButton} onClick={() => patch('missing')}>Adresuj bez adresu</button>
          <button type="button" className={secondaryButton} onClick={() => patch('all')}>Adresuj wszystkie od 1.001</button>
          {patched > 0 && <button type="button" className={secondaryButton} onClick={() => onApply(clearPatch(items))}>Wyczyść adresy</button>}
        </div>
      )}
      <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
        {rows.map((row) => {
          const problem = rowProblem(row, nameOf);
          return (
            <button key={row.item.id} type="button" onClick={() => onSelect(row.item.id)}
              className="block w-full rounded-lg bg-[#0f1119]/50 p-2 text-left text-sm text-[#e5e4e2] hover:bg-[#0f1119]">
              <span className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">{row.item.name}</span>
                <span className={`shrink-0 font-mono text-xs ${row.patch ? (problem ? 'text-red-300' : 'text-[#d3bb73]') : 'text-[#e5e4e2]/40'}`}>{rangeText(row)}</span>
              </span>
              <span className={`block text-xs ${row.footprint.known ? 'text-[#e5e4e2]/50' : 'text-amber-300'}`}>{row.type} · {footprintText(row)}</span>
              {problem && <span className="block text-xs text-red-300">{problem}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className={secondaryButton} onClick={() => { void copy(); }}><Copy className="h-4 w-4" />Kopiuj listę adresów</button>
      <p className="text-[11px] text-[#e5e4e2]/50">
        Test oświetlenia: zapisz scenę — w „Pliki i widoki” plik „Capture (MVR)” ma te adresy; po imporcie w Capture typy urządzeń
        wybiera się z biblioteki Capture. Konsola wysyła Art-Net albo sACN w sieć komputera z Capture — Capture łączy uniwersa wykryte
        w sieci z uniwersami projektu. Tryb DMX w konsoli i w Capture — taki jak w karcie sprzętu.
      </p>
    </div>
  );
}

/** Adres DMX zaznaczonego urządzenia w panelu elementu. */
export function FixtureDmxFields({ item, rows, canEdit, onPatch, free }: {
  item: SceneItem;
  rows: DmxRow[];
  canEdit: boolean;
  onPatch: (patch: DmxPatch | null) => void;
  /** Pierwszy wolny adres dla tego urządzenia (`null` — brak miejsca). */
  free: () => DmxPatch | null;
}) {
  const row = rows.find((r) => r.item.id === item.id);
  const [draft, setDraft] = useState({ key: '', universe: '', address: '' });
  if (!row) return null;
  const key = `${item.id}:${row.patch ? dmxText(row.patch) : ''}`;
  const current = draft.key === key ? draft : { key, universe: row.patch ? String(row.patch.universe) : '', address: row.patch ? String(row.patch.address) : '' };
  const names = new Map(rows.map((r) => [r.item.id, r.item.name]));
  const problem = rowProblem(row, (id) => names.get(id) ?? 'urządzenie');
  const commit = (next: typeof current) => {
    if (!next.universe.trim() && !next.address.trim()) {
      if (row.patch) onPatch(null);
      return;
    }
    const universe = Number(next.universe);
    const address = Number(next.address);
    if (Number.isInteger(universe) && universe >= 1 && universe <= DMX_LIMITS.universes
      && Number.isInteger(address) && address >= 1 && address <= DMX_LIMITS.channels) {
      if (!row.patch || row.patch.universe !== universe || row.patch.address !== address) onPatch({ universe, address });
    }
  };
  const field = (name: 'universe' | 'address', text: string, max: number) => (
    <label className="block">
      <span className="text-[11px] text-[#e5e4e2]/50">{text}</span>
      <input type="number" min={1} max={max} step={1} disabled={!canEdit} className={inputClass} value={current[name]}
        onChange={(e) => setDraft({ ...current, [name]: e.target.value })}
        onBlur={() => commit(current)} onKeyDown={(e) => { if (e.key === 'Enter') commit(current); }} />
    </label>
  );
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className="text-xs text-[#e5e4e2]/70">Adres DMX (test oświetlenia w Capture)</p>
      <div className="grid grid-cols-2 gap-2">
        {field('universe', 'Uniwersum', DMX_LIMITS.universes)}
        {field('address', `Adres (1–${DMX_LIMITS.channels})`, DMX_LIMITS.channels)}
      </div>
      <p className={`text-xs ${row.footprint.known ? 'text-[#e5e4e2]/60' : 'text-amber-300'}`}>
        {row.patch ? `Kanały ${rangeText(row)}` : 'Bez adresu'} · tryb {footprintText(row)}
        {!row.footprint.known && ' — uzupełnij w karcie sprzętu (Wizualizacja), liczony 1 kanał'}
      </p>
      {problem && <p className="flex items-start gap-1 text-xs text-red-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{problem}</p>}
      {canEdit && (
        <div className="flex flex-wrap gap-1">
          <button type="button" className={secondaryButton} onClick={() => { const next = free(); if (next) onPatch(next); }}>Pierwszy wolny adres</button>
          {row.patch && <button type="button" className={secondaryButton} onClick={() => onPatch(null)}>Bez adresu</button>}
        </div>
      )}
    </div>
  );
}
