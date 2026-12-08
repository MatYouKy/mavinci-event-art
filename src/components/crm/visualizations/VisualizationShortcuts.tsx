'use client';

import { useState } from 'react';
import { Keyboard, X } from 'lucide-react';
import VisualizationHint from './VisualizationHint';
import type { ShortcutGroup } from './sceneShortcuts';

/*
 * Skróty widoku wizualizacji pod jedną ikoną (u440): zamiast stałego paska podpowiedzi na dole widoku — przycisk z klawiaturą,
 * który rozwija listę skrótów myszy i klawiatury dla bieżącego widoku (3D, rzuty, „Gość”, tryb „Sala”, link dla klienta). Na
 * widoku zostają tylko podpowiedzi chwilowe (blokada, kąty ścian, wskazywanie punktu, rysowanie obszaru). Listy — `sceneShortcuts.ts`;
 * Mac — przycisk z dymkiem w `VisualizationCanvasView.swift`.
 */

/** Przycisk „Skróty” z listą rozwijaną nad nim (lewy dolny róg widoku). */
export default function VisualizationShortcuts({ groups }: { groups: ShortcutGroup[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pointer-events-auto relative">
      <VisualizationHint title="Skróty" text="Mysz i klawiatura w tym widoku — lista rozwija się nad przyciskiem.">
        <button type="button" aria-label="Skróty" aria-expanded={open} onClick={() => setOpen((v) => !v)}
          className={`flex h-7 w-7 items-center justify-center rounded-full border shadow-sm ${open
            ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]'
            : 'border-[#d3bb73] bg-[#1c1f33] text-[#d3bb73] hover:bg-[#d3bb73] hover:text-[#1c1f33]'}`}>
          <Keyboard className="h-4 w-4" />
        </button>
      </VisualizationHint>
      {open && (
        <div role="region" aria-label="Skróty"
          className="absolute bottom-9 left-0 z-20 max-h-[60vh] w-[360px] max-w-[80vw] overflow-y-auto rounded-lg border border-[#d3bb73]/30 bg-[#1c1f33]/95 p-3 text-[11px] text-[#e5e4e2] shadow-lg">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#d3bb73]"><Keyboard className="h-3.5 w-3.5" />Skróty</span>
            <button type="button" aria-label="Zamknij skróty" onClick={() => setOpen(false)} className="rounded p-0.5 text-[#e5e4e2]/60 hover:text-[#e5e4e2]">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {groups.map((group) => (
            <div key={group.title} className="mt-2 first:mt-0">
              <p className="mb-1 text-[10px] uppercase tracking-wide text-[#e5e4e2]/50">{group.title}</p>
              <dl className="grid grid-cols-[minmax(0,45%)_1fr] gap-x-3 gap-y-1">
                {group.rows.map((r) => (
                  <div key={`${r.keys}|${r.text}`} className="contents">
                    <dt className="text-[#d3bb73]">{r.keys}</dt>
                    <dd className="text-[#e5e4e2]/85">{r.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
