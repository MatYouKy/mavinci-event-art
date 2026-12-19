'use client';
import { CheckCircle2 } from 'lucide-react';
import EventStepDialog from '../steps/EventStepDialog';
import {
  SETTLEMENT_FIX_HINTS,
  SETTLEMENT_FIX_TITLES,
  settlementFixBlocker,
  settlementFixLines,
  type EventSettlement,
  type SettlementFixKind,
  type SettlementLine,
} from '@/lib/events/settlement/eventSettlement';
import SettlementLineRow, { type AskConfirm } from './SettlementLineRow';
import type { SettlementMutate } from './useEventSettlement';
import SettlementLockNotice from './SettlementLockNotice';
import { secondaryButtonClass } from './settlementUi';

/** Pozycje z komunikatu podsumowania: rodzaj, klucze w chwili otwarcia i treść komunikatu (podpowiedź uwagi przy zwrocie). */
export type SettlementFixRequest = { kind: SettlementFixKind; keys: string[]; message: string };

const noop = () => undefined;

/**
 * Okno „Pokaż pozycje” (u520): tylko pozycje, których dotyczy komunikat („Potwierdź kwotę netto…”, „Ekipa bez stawki…”), z tymi
 * samymi czynnościami co na liście pozycji. Pozycje są z chwili otwarcia — po potwierdzeniu zostają w oknie z nowym stanem.
 * Gdy podsumowanie czeka na zatwierdzenie albo jest zatwierdzone, okno mówi, co zrobić, i daje ten przycisk.
 */
export default function SettlementFixDialog({
  eventId,
  settlement,
  fix,
  busy,
  mutate,
  askConfirm,
  onReturn,
  onReopen,
  onClose,
}: {
  eventId: string;
  settlement: EventSettlement;
  fix: SettlementFixRequest | null;
  busy: string | null;
  mutate: SettlementMutate;
  askConfirm: AskConfirm;
  onReturn: (note: string) => void;
  onReopen: () => void;
  onClose: () => void;
}) {
  if (!fix) return null;
  const lines = fix.keys
    .map(key => settlement.lines.find(line => line.key === key))
    .filter((line): line is SettlementLine => Boolean(line));
  const remaining = settlementFixLines(settlement.lines, fix.kind).length;
  const blocker = settlementFixBlocker(settlement);
  const disabled = Boolean(busy);

  return (
    <EventStepDialog open wide title={SETTLEMENT_FIX_TITLES[fix.kind]} description={fix.message} onClose={onClose} busy={disabled}>
      <div className="space-y-4">
        {blocker && (
          <SettlementLockNotice lock={blocker} disabled={disabled} onReturn={() => onReturn(fix.message)} onReopen={onReopen} />
        )}
        {!blocker && settlement.can_edit && remaining > 0 && <p className="text-sm text-[#e5e4e2]/70">{SETTLEMENT_FIX_HINTS[fix.kind]}</p>}
        {!blocker && settlement.can_edit && remaining === 0 && (
          <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-400/10 px-3 py-2.5 text-sm text-emerald-100">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            Gotowe — w tych pozycjach nie ma już nic do uzupełnienia.
          </p>
        )}
        {lines.length === 0 ? (
          <p className="text-sm text-[#e5e4e2]/55">Pozycje zmieniły się — odśwież podsumowanie.</p>
        ) : (
          <ul className="space-y-2">
            {lines.map(line => (
              <SettlementLineRow
                key={line.key}
                eventId={eventId}
                line={line}
                canEdit={settlement.can_edit}
                disabled={disabled}
                saving={busy === `line:${line.key}`}
                mutate={mutate}
                askConfirm={askConfirm}
                onEditManual={noop}
              />
            ))}
          </ul>
        )}
        <div className="flex justify-end pt-1">
          <button type="button" disabled={disabled} onClick={onClose} className={secondaryButtonClass} data-autofocus>
            Zamknij
          </button>
        </div>
      </div>
    </EventStepDialog>
  );
}
