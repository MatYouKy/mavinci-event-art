'use client';
import { Info, Lock, RotateCcw, Undo2 } from 'lucide-react';
import { SETTLEMENT_LOCK_TEXT, type SettlementLock } from '@/lib/events/settlement/eventSettlement';
import { dangerButtonClass, secondaryButtonClass } from './settlementUi';

/**
 * Dlaczego pozycji nie da się zmienić i przycisk, który to zmienia (u521) — nad listą pozycji i w oknie „Pokaż pozycje”.
 * Mac: `SettlementLock`, aplikacja: `lockNotice` w `SummaryTab`.
 */
export default function SettlementLockNotice({
  lock,
  disabled,
  onReturn,
  onReopen,
}: {
  lock: SettlementLock;
  disabled: boolean;
  onReturn: () => void;
  onReopen: () => void;
}) {
  if (lock === 'waiting') {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-white/[0.04] px-3 py-2.5 text-sm text-[#e5e4e2]/70">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
        {SETTLEMENT_LOCK_TEXT.waiting}
      </p>
    );
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-400/10 px-3 py-2.5 text-sm text-amber-100">
      <Lock className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{SETTLEMENT_LOCK_TEXT[lock]}</span>
      {lock === 'return' ? (
        <button type="button" disabled={disabled} onClick={onReturn} className={dangerButtonClass}>
          <Undo2 className="h-4 w-4" aria-hidden />
          Zwróć do poprawy
        </button>
      ) : (
        <button type="button" disabled={disabled} onClick={onReopen} className={secondaryButtonClass}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          Otwórz ponownie
        </button>
      )}
    </div>
  );
}
