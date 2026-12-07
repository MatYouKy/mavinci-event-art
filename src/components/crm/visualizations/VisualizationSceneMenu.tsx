'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/*
 * Menu pod prawym przyciskiem na scenie edytora wizualizacji (jak `InboxContextMenu`): grupowanie, wyrównanie, rozmieszczanie,
 * powielanie, usuwanie zaznaczenia. Zamyka się kliknięciem obok, Esc, przewinięciem i zmianą rozmiaru okna.
 */

export type SceneMenuEntry =
  | { kind: 'header'; label: string }
  | { kind: 'item'; label: string; shortcut?: string; disabled?: boolean; danger?: boolean; onSelect: () => void }
  | { kind: 'separator' };

export default function VisualizationSceneMenu({ at, title, entries, onClose }: {
  at: { x: number; y: number };
  title: string;
  entries: SceneMenuEntry[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const done = () => close.current();
    const outside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) done();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        done();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keyboard);
    window.addEventListener('resize', done);
    window.addEventListener('scroll', done, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keyboard);
      window.removeEventListener('resize', done);
      window.removeEventListener('scroll', done, true);
    };
  }, []);

  const height = entries.length * 30 + 40;
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 300));
  const top = Math.max(8, Math.min(at.y, window.innerHeight - height));

  return createPortal(
    <div ref={menuRef} role="menu" aria-label={title}
      className="fixed z-[100] max-h-[calc(100vh-16px)] w-[288px] overflow-y-auto rounded-lg border border-white/10 bg-[#25283b] p-1.5 text-[#e5e4e2] shadow-xl"
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="truncate px-2.5 py-1 text-xs text-[#e5e4e2]/50">{title}</div>
      {entries.map((entry, index) => {
        if (entry.kind === 'separator') return <div key={index} className="my-1 border-t border-white/10" />;
        if (entry.kind === 'header') return <div key={index} className="px-2.5 pb-0.5 pt-1.5 text-[11px] uppercase tracking-wide text-[#d3bb73]/80">{entry.label}</div>;
        return (
          <button key={index} type="button" role="menuitem" disabled={entry.disabled}
            className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-white/5 focus:bg-white/10 focus:outline-none disabled:opacity-40 ${entry.danger ? 'text-red-300' : ''}`}
            onClick={() => { close.current(); entry.onSelect(); }}
          >
            <span>{entry.label}</span>
            {entry.shortcut && <span className="shrink-0 text-xs text-[#e5e4e2]/40">{entry.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
