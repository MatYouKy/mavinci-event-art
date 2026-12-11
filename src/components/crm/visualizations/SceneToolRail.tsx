'use client';

import { useRef, useState, type ComponentType, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import VisualizationHint from './VisualizationHint';

/** Przycisk paska narzędzi widoku (u495): nazwa, dymek, ikona i stan — `on` pominięte to przycisk akcji (np. „Cała sala”). */
export interface SceneTool {
  key: string;
  label: string;
  /** Dymek: nagłówek i opis. */
  title: string;
  text: string;
  Icon: ComponentType<{ className?: string }>;
  on?: boolean;
  onClick: () => void;
}

const WIDE_KEY = 'mavinci.visualizations.toolsWide';
/** Przeciągnięcie lewej krawędzi o tyle pikseli przełącza szerokość paska. */
const DRAG_STEP = 16;

function readWide(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(WIDE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Pasek narzędzi widoku wizualizacji (u495) — jak przybornik w Photoshopie: przyciski jeden pod drugim. Wąski — same ikony
 * (nazwa w dymku), rozciągnięty — ikony z nazwami: przeciągnięcie lewej krawędzi paska albo przycisk « / » na górze.
 * Ciemne tło marki, włączona warstwa — złote tło i ciemna ikona, czytelne na jasnej i ciemnej scenie. Szerokość zapamiętana
 * w przeglądarce (jak na Macu — `SceneToolRail`).
 */
export default function SceneToolRail({ groups }: { groups: SceneTool[][] }) {
  const [wide, setWideState] = useState(readWide);
  const drag = useRef<{ id: number; x: number } | null>(null);
  const setWide = (next: boolean) => {
    setWideState(next);
    try { window.localStorage.setItem(WIDE_KEY, next ? '1' : '0'); } catch { /* bez pamięci szerokości */ }
  };
  const onGripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX };
  };
  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    if (dx < -DRAG_STEP && !wide) setWide(true);
    if (dx > DRAG_STEP && wide) setWide(false);
  };
  const onGripEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const visible = groups.filter((group) => group.length > 0);

  return (
    <div className={`pointer-events-auto relative flex shrink-0 flex-col gap-0.5 rounded-xl border border-[#d3bb73]/30 bg-[#1c1f33]/95 p-1 shadow-lg transition-[width] duration-150 ${wide ? 'w-36' : 'w-10'}`}>
      <div aria-hidden onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripEnd} onPointerCancel={onGripEnd}
        title="Przeciągnij w lewo — ikony z nazwami, w prawo — same ikony"
        className="absolute inset-y-2 -left-1 w-2 cursor-ew-resize touch-none" />
      <VisualizationHint placement="left" title={wide ? 'Same ikony' : 'Ikony z nazwami'} text="Także przeciągnięciem lewej krawędzi paska."
        className="w-full">
        <button type="button" onClick={() => setWide(!wide)} aria-expanded={wide} aria-label={wide ? 'Same ikony' : 'Ikony z nazwami'}
          className="flex h-4 w-full items-center justify-center rounded text-[#e5e4e2]/50 hover:bg-white/10 hover:text-[#e5e4e2]">
          {wide ? <ChevronsRight className="h-3 w-3" /> : <ChevronsLeft className="h-3 w-3" />}
        </button>
      </VisualizationHint>
      {visible.map((group, index) => (
        <div key={group[0].key} className={`flex flex-col gap-0.5 ${index ? 'mt-0.5 border-t border-[#e5e4e2]/15 pt-1' : ''}`}>
          {group.map(({ key, label, title, text, Icon, on, onClick }) => (
            <VisualizationHint key={key} placement="left" title={title} text={text} className="w-full">
              <button type="button" onClick={onClick} aria-pressed={on} aria-label={label}
                className={`flex h-8 w-full items-center gap-2 rounded-lg text-xs ${wide ? 'px-2' : 'justify-center'} ${on
                  ? 'bg-[#d3bb73] font-medium text-[#1c1f33]' : 'text-[#e5e4e2]/85 hover:bg-white/10 hover:text-[#e5e4e2]'}`}>
                <Icon className="h-4 w-4 shrink-0" />
                {wide && <span className="truncate">{label}</span>}
              </button>
            </VisualizationHint>
          ))}
        </div>
      ))}
    </div>
  );
}
