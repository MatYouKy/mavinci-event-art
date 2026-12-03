'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import InquiryWizard from './InquiryWizard';
import type { WizardPreset } from '@/lib/website/inquiryWizard';

type Props = { open: boolean; onClose: () => void; preset?: WizardPreset; section?: string };

/** Okno kreatora zapytania (przycisk „Zapytaj o termin”, przyciski na podstronach). Esc i tło zamykają okno. */
export default function InquiryWizardDialog({ open, onClose, preset, section }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="inquiry-dialog-title"
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-2xl border border-[#d3bb73]/20 bg-[#1a0d16] p-5 text-white outline-none sm:rounded-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="inquiry-dialog-title" className="text-xl font-light text-white">Zapytaj o termin i orientacyjny koszt</h2>
            <p className="mt-1 text-sm text-white/60">Trzy krótkie kroki. Nie musisz znać wszystkich szczegółów.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Zamknij" className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <InquiryWizard preset={preset} section={section} compact />
      </div>
    </div>
  );
}
