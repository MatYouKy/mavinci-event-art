'use client';
import type { ReactNode } from 'react';
import { CreditCard as Edit, Loader2, Save } from 'lucide-react';

/** Sekcje karty pracownika z własną edycją (jak sekcje karty sprzętu w Magazynie na Macu). */
export type EmployeeSection = 'basic' | 'address' | 'website' | 'notes' | 'background';

/**
 * Karta z przyciskami „Edytuj”, a w edycji „Anuluj” i „Zapisz” w prawym górnym rogu — zapis obejmuje tylko pola tej sekcji.
 * Gdy edytowana jest inna sekcja, „Edytuj” jest nieaktywne (najpierw zapisz albo anuluj tamte zmiany).
 */
export default function EmployeeSectionFrame({
  section,
  editing,
  allowed,
  saving,
  onEdit,
  onCancel,
  onSave,
  editLabel = 'Edytuj',
  className = '',
  children,
}: {
  section: EmployeeSection;
  /** Edytowana sekcja karty pracownika (`null` — podgląd). */
  editing: EmployeeSection | null;
  allowed: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  editLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const active = editing === section;
  const blocked = editing !== null && !active;
  return (
    <div className={`relative ${className}`}>
      {children}
      {allowed && (
        <div className="absolute right-4 top-4 z-[120] flex items-center gap-2">
          {active ? (
            <>
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33]/90 px-3 py-1.5 text-xs text-[#e5e4e2] transition-colors hover:bg-[#1c1f33] disabled:opacity-50"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={onSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73] px-3 py-1.5 text-xs font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />}
                {saving ? 'Zapisywanie…' : 'Zapisz'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onEdit}
              disabled={blocked}
              title={blocked ? 'Najpierw zapisz albo anuluj zmiany w edytowanej sekcji' : 'Edytuj tę sekcję'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73]/15 px-3 py-1.5 text-xs text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Edit className="h-3.5 w-3.5" aria-hidden />
              {editLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
