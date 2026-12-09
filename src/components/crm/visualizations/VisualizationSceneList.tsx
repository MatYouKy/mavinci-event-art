'use client';

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { ChevronRight, Crosshair, Link2, Lock } from 'lucide-react';
import { ROOM_KINDS, SCENE_GROUPS, sceneKindInfo, type SceneGroup, type SceneItem } from '@/lib/CRM/visualizations/visualizationScene';
import { clickSelection, groupPath } from '@/lib/CRM/visualizations/visualizationGroups';

/*
 * Lista „W scenie” nad paletą „Dodaj” (u431; Mac — `VisualizationSceneListView`): elementy już dodane, w tych samych działach
 * co paleta (Scena i parkiet, Konstrukcje, Oświetlenie…), w trybie „Sala” — słupy, okna i drzwi. Kliknięcie zaznacza jak
 * na scenie (całą najwyższą grupę; w trybie „Sala” — sam element), Cmd / Ctrl / Shift — dodaje albo odejmuje, dwuklik albo
 * celownik — sam element i kadr na nim. Zaznaczenie ze sceny podświetla wiersz i przewija listę do niego.
 */

const collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });

export default function VisualizationSceneList({ items, mode, selection, groupNames, onSelect, onFocus }: {
  items: SceneItem[];
  mode: 'room' | 'arrange';
  selection: string[];
  /** Nazwy grup sceny (podpowiedź „W grupie …”). */
  groupNames: Record<string, string>;
  onSelect: (ids: string[]) => void;
  /** Kadr na elementach (widok sceny). */
  onFocus: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const room = mode === 'room';
  const sections = useMemo(() => {
    const visible = items.filter((item) => ROOM_KINDS.includes(item.kind) === room);
    const out: { id: SceneGroup; label: string; items: SceneItem[] }[] = [];
    for (const group of SCENE_GROUPS) {
      const list = visible.filter((item) => sceneKindInfo(item.kind).group === group.id)
        .sort((a, b) => collator.compare(a.name, b.name));
      if (list.length) out.push({ id: group.id, label: group.label, items: list });
    }
    return out;
  }, [items, room]);
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  const chosen = useMemo(() => new Set(selection), [selection]);

  // Zaznaczenie ze sceny: wiersz pierwszego zaznaczonego elementu w polu widzenia listy.
  const first = selection[0] ?? null;
  useEffect(() => {
    if (!first || !open) return;
    rows.current.get(first)?.scrollIntoView({ block: 'nearest' });
  }, [first, open]);

  const unit = (id: string) => (room ? [id] : clickSelection(items, id));
  const click = (event: ReactMouseEvent, id: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      const ids = unit(id);
      if (ids.every((u) => chosen.has(u))) onSelect(selection.filter((u) => !ids.includes(u)));
      else onSelect([...selection, ...ids.filter((u) => !chosen.has(u))]);
      return;
    }
    onSelect(unit(id));
  };
  const only = (id: string) => {
    onSelect([id]);
    onFocus([id]);
  };

  return (
    <div className="flex max-h-[38vh] min-h-0 shrink-0 flex-col gap-1">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-left">
        <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-[#d3bb73] transition-transform ${open ? 'rotate-90' : ''}`} />
        <h3 className="font-atom text-sm uppercase text-[#d3bb73]">W scenie</h3>
        <span className="ml-auto text-xs text-[#e5e4e2]/50">{total}</span>
      </button>
      {open && (
        <div className="min-h-0 space-y-0.5 overflow-y-auto">
          {!total && (
            <p className="px-1 py-1 text-xs text-[#e5e4e2]/50">
              {room ? 'Brak słupów, okien i drzwi — dodaj je z listy poniżej.' : 'Nic jeszcze nie dodano — wybierz element z „Dodaj” poniżej.'}
            </p>
          )}
          {sections.map((section) => {
            const expanded = !closed[section.id];
            return (
              <div key={section.id}>
                <button type="button" onClick={() => setClosed((c) => ({ ...c, [section.id]: expanded }))}
                  className="flex w-full items-center gap-1 rounded-md px-1 py-0.5 text-left text-xs font-medium uppercase tracking-wide text-[#e5e4e2]/70 hover:text-[#e5e4e2]">
                  <ChevronRight className={`h-3 w-3 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                  <span className="truncate">{section.label}</span>
                  <span className="ml-auto pl-1 normal-case text-[#e5e4e2]/40">{section.items.length}</span>
                </button>
                {expanded && section.items.map((item) => {
                  const info = sceneKindInfo(item.kind);
                  const top = groupPath(item)[0];
                  const group = top ? groupNames[top] || 'Grupa' : null;
                  const selected = chosen.has(item.id);
                  return (
                    <div key={item.id} className="group/row flex items-center">
                      <button type="button"
                        ref={(el) => { if (el) rows.current.set(item.id, el); else rows.current.delete(item.id); }}
                        onClick={(e) => click(e, item.id)} onDoubleClick={() => only(item.id)}
                        title={`${item.name} — ${info.label}${group ? ` · w grupie „${group}”` : ''}. Kliknij — zaznacz${group ? ' grupę' : ''}, Cmd/Ctrl/Shift — dodaj, dwuklik — sam element w kadrze.`}
                        className={`flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 pl-5 pr-1 text-left text-sm ${selected ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-[#e5e4e2] hover:bg-[#d3bb73]/10'}`}>
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: info.color }} />
                        <span className="truncate">{item.name}</span>
                        {/* Kłódka (u461): zablokowany element. */}
                        {item.locked && <Lock className="ml-auto h-3 w-3 shrink-0 text-[#d3bb73]/80" aria-label="Zablokowany" />}
                        {group && <Link2 className={`${item.locked ? '' : 'ml-auto '}h-3 w-3 shrink-0 text-[#e5e4e2]/40`} />}
                      </button>
                      <button type="button" aria-label="Pokaż w widoku" title="Pokaż w widoku (sam element)" onClick={() => only(item.id)}
                        className="shrink-0 p-1 text-[#e5e4e2]/40 opacity-0 hover:text-[#d3bb73] focus:opacity-100 group-hover/row:opacity-100">
                        <Crosshair className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
