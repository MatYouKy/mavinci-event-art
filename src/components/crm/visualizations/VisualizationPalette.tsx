'use client';

import { useMemo, useState } from 'react';
import { ChevronRight, LayoutGrid, Search } from 'lucide-react';
import {
  DECOR_PRESETS, SCENE_GROUPS, SCENE_KINDS, type SceneCatalogItem, type SceneGroup, type SceneKind,
} from '@/lib/CRM/visualizations/visualizationScene';
import { inputClass } from '../social/socialUi';

/*
 * Paleta edytora wizualizacji jako drzewo (CRM; Mac — `VisualizationPaletteView`): grupy (Scena i parkiet, Multimedia,
 * Konstrukcje, Oświetlenie, Nagłośnienie, Stoły i krzesła, Dekoracje i dodatki, Sala), w nich rodzaje elementów i sprzęt
 * z katalogu wizualizatora. Kliknięcie dodaje element w środku widoku, przeciągnięcie na scenę — w miejscu upuszczenia.
 * Szukanie filtruje liście drzewa.
 */

export interface PaletteChoice { kind: SceneKind; equipmentId?: string | null; preset?: string | null }
export const PALETTE_MIME = 'application/x-mavinci-scene';

interface Leaf { id: string; label: string; choice?: PaletteChoice; action?: 'tables' | 'other'; disabled?: boolean; color: string }
interface Branch { id: string; label: string; leaves: Leaf[] }
interface Group { id: SceneGroup; label: string; branches: Branch[] }

function buildTree(catalog: SceneCatalogItem[]): Group[] {
  return SCENE_GROUPS.map((group) => {
    const kinds = SCENE_KINDS.filter((k) => k.group === group.id);
    const branches: Branch[] = [];
    const loose: Leaf[] = [];
    for (const info of kinds) {
      if (info.equipmentKind && info.equipmentKind !== 'any') {
        const entries = catalog.filter((c) => c.kind === info.kind);
        const leaves: Leaf[] = entries.length
          ? entries.map((entry) => ({ id: `${info.kind}:${entry.equipmentId}`, label: entry.catalog.name, color: info.color, choice: { kind: info.kind, equipmentId: entry.equipmentId } }))
          : [{ id: `${info.kind}:none`, label: 'Brak w katalogu — wpis „Wizualizacja” na karcie sprzętu', color: info.color, disabled: true }];
        branches.push({ id: info.kind, label: info.label, leaves });
      } else if (info.kind === 'prop') {
        loose.push({ id: 'prop', label: 'Inny sprzęt z magazynu…', color: info.color, action: 'other' });
      } else if (info.kind === 'decor') {
        for (const preset of DECOR_PRESETS) {
          loose.push({ id: `decor:${preset.id}`, label: preset.label, color: preset.color, choice: { kind: 'decor', preset: preset.id } });
        }
      } else {
        loose.push({ id: info.kind, label: info.label, color: info.color, choice: { kind: info.kind } });
      }
    }
    if (group.id === 'meble') loose.push({ id: 'tables', label: 'Rozstaw stoły…', color: '#d3bb73', action: 'tables' });
    // Grupa z jednym rodzajem sprzętu (np. Oświetlenie) — sprzęt od razu pod grupą.
    if (branches.length === 1 && !loose.length) return { id: group.id, label: group.label, branches: [{ ...branches[0], id: `${group.id}-all`, label: '' }] };
    if (loose.length) branches.push({ id: `${group.id}-loose`, label: '', leaves: loose });
    return { id: group.id, label: group.label, branches };
  });
}

export default function VisualizationPalette({ catalog, disabled, onPick, onTables, onOther }: {
  catalog: SceneCatalogItem[];
  disabled: boolean;
  onPick: (choice: PaletteChoice) => void;
  onTables: () => void;
  onOther: () => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ scena: true, meble: true });
  const tree = useMemo(() => buildTree(catalog), [catalog]);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (q
    ? tree.map((g) => ({
      ...g,
      branches: g.branches.map((b) => ({ ...b, leaves: b.leaves.filter((l) => !l.disabled && `${b.label} ${l.label}`.toLowerCase().includes(q)) }))
        .filter((b) => b.leaves.length),
    })).filter((g) => g.branches.length)
    : tree), [tree, q]);

  const run = (leaf: Leaf) => {
    if (disabled || leaf.disabled) return;
    if (leaf.action === 'tables') onTables();
    else if (leaf.action === 'other') onOther();
    else if (leaf.choice) onPick(leaf.choice);
  };

  const leafButton = (leaf: Leaf, indent: string) => (
    <button key={leaf.id} type="button" disabled={disabled || leaf.disabled}
      draggable={!disabled && !leaf.disabled && !!leaf.choice}
      onDragStart={(e) => {
        if (!leaf.choice) return;
        e.dataTransfer.setData(PALETTE_MIME, JSON.stringify(leaf.choice));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => run(leaf)}
      title={leaf.choice ? 'Kliknij — w środku widoku; przeciągnij na scenę — w wybranym miejscu' : undefined}
      className={`flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-sm ${indent} ${leaf.disabled ? 'text-[#e5e4e2]/35' : 'text-[#e5e4e2] hover:bg-[#d3bb73]/10'} ${leaf.action ? 'text-[#d3bb73]' : ''} disabled:cursor-default`}>
      {leaf.action === 'tables' ? <LayoutGrid className="h-3.5 w-3.5 shrink-0" /> : <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: leaf.color }} />}
      <span className="truncate">{leaf.label}</span>
    </button>
  );

  return (
    <div className="flex h-full flex-col gap-2">
      <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Dodaj</h3>
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#e5e4e2]/40" />
        <input className={`${inputClass} py-1.5 pl-8 text-xs`} placeholder="Szukaj elementu…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {filtered.map((group) => {
          const expanded = !!q || !!open[group.id];
          return (
            <div key={group.id}>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [group.id]: !o[group.id] }))}
                className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-left text-xs font-medium uppercase tracking-wide text-[#e5e4e2]/70 hover:text-[#e5e4e2]">
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} />{group.label}
              </button>
              {expanded && group.branches.map((branch) => (branch.label ? (
                <details key={branch.id} open={!!q || branch.leaves.length <= 6} className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md py-1 pl-5 text-sm text-[#e5e4e2]/90 hover:bg-[#d3bb73]/5">
                    <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90" />{branch.label}
                    <span className="ml-auto pr-2 text-xs text-[#e5e4e2]/40">{branch.leaves.filter((l) => !l.disabled).length}</span>
                  </summary>
                  {branch.leaves.map((leaf) => leafButton(leaf, 'pl-9'))}
                </details>
              ) : (
                <div key={branch.id}>{branch.leaves.map((leaf) => leafButton(leaf, 'pl-5'))}</div>
              )))}
            </div>
          );
        })}
        {!filtered.length && <p className="px-2 py-4 text-center text-xs text-[#e5e4e2]/50">Nic nie pasuje do „{query}”.</p>}
      </div>
    </div>
  );
}
