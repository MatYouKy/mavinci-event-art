'use client';

/*
 * Anulowanie wydarzenia (u574): przycisk „Anuluj wydarzenie” z oknem (powód, decyzja o kosztach wg umowy, co zostanie
 * zwolnione), a po anulowaniu — karta z powodem, decyzją o kosztach, listą zwolnionych osób, aut i podwykonawców
 * oraz „Przywróć wydarzenie” dla administratora. Logika i blokady w bazie: docs/event-cancellation.md.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Ban, Loader2, RotateCcw, Truck, Users, Wrench } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { systemLabel } from '@/lib/ui/systemLabels';
import EventStepDialog from '@/components/crm/events/steps/EventStepDialog';
import {
  EVENT_CANCEL_REASONS, cancelEvent, cancellationErrorMessage, cancellationFormError, fetchEventCancellation,
  parseCancellationFee, restoreCancelledEvent, setEventCancellationFee,
  type CancellationScope, type EventCancelFeeMode, type EventCancelReason, type EventCancellationState,
} from '@/lib/events/cancellation/eventCancellation';

const money = (value: number | null) =>
  value == null ? '—' : `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;
const dateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

const field = 'w-full rounded-lg border border-white/10 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none disabled:opacity-50';

function ScopeList({ scope, released }: { scope: CancellationScope; released: boolean }) {
  const verb = released ? 'Zwolniono' : 'Zostanie zwolnione';
  const nothing = !scope.team.length && !scope.vehicles.length && !scope.subcontractors.length && !scope.phase_assignments;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs uppercase tracking-wide text-[#e5e4e2]/45">{verb}</p>
      {nothing && <p className="text-[#e5e4e2]/60">Brak przypisanej ekipy, aut i podwykonawców.</p>}
      {scope.team.length > 0 && (
        <div className="flex gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
          <p className="text-[#e5e4e2]/80">Ekipa ({scope.team.length}): {scope.team.map((person) => person.name).join(', ')}
            {scope.phase_assignments > 0 && <span className="text-[#e5e4e2]/50"> · przydziały do etapów: {scope.phase_assignments}</span>}</p>
        </div>
      )}
      {scope.vehicles.length > 0 && (
        <div className="flex gap-2"><Truck className="mt-0.5 h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
          <p className="text-[#e5e4e2]/80">Auta: {scope.vehicles.map((v) => [v.name, v.registration, v.driver ? `kierowca ${v.driver}` : null].filter(Boolean).join(' · ')).join('; ')}</p>
        </div>
      )}
      {scope.subcontractors.length > 0 && (
        <div className="flex gap-2"><Wrench className="mt-0.5 h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
          <div className="text-[#e5e4e2]/80">
            <p>Podwykonawcy — {released ? 'poinformuj ich' : 'po anulowaniu poinformuj ich'} (system nie wysyła do nich wiadomości):</p>
            <ul className="mt-1 space-y-0.5 text-[#e5e4e2]/70">
              {scope.subcontractors.map((s, index) => (
                <li key={index}>{[s.company, s.task, s.contact, s.phone, s.email].filter(Boolean).join(' · ')}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {(scope.equipment_out || scope.contract_signed || scope.invoices > 0 || scope.milestones_open > 0 || scope.deposit_paid) && (
        <ul className="space-y-1 rounded-lg bg-amber-500/[0.07] px-3 py-2 text-xs text-amber-100/85">
          {scope.equipment_out && <li>Sprzęt jest poza magazynem — magazyn przyjmuje zwrot (checklista sprzętu).</li>}
          {scope.contract_signed && <li>Umowa jest podpisana — koszty anulowania ustal według jej warunków.</li>}
          {scope.invoices > 0 && <li>Wystawione dokumenty sprzedaży: {scope.invoices} — sprawdź, czy potrzebna jest korekta.</li>}
          {scope.deposit_paid ? <li>Wpłacone zaliczki: {money(scope.deposit_paid)}.</li> : null}
          {scope.milestones_open > 0 && <li>Niezapłacone pozycje harmonogramu płatności ({scope.milestones_open}) {released ? 'oznaczono' : 'zostaną oznaczone'} jako odstąpione.</li>}
        </ul>
      )}
    </div>
  );
}

function FeeFields({ mode, setMode, net, setNet, note, setNote, busy, allowUndecided }: {
  mode: EventCancelFeeMode; setMode: (v: EventCancelFeeMode) => void; net: string; setNet: (v: string) => void;
  note: string; setNote: (v: string) => void; busy: boolean; allowUndecided: boolean;
}) {
  const modes: EventCancelFeeMode[] = allowUndecided ? ['undecided', 'none', 'keep_deposit', 'fee'] : ['none', 'keep_deposit', 'fee'];
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm text-[#e5e4e2]/70">Koszty anulowania (według umowy)</legend>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {modes.map((value) => (
          <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${mode === value ? 'bg-[#d3bb73]/15 text-[#e5e4e2]' : 'bg-white/[0.03] text-[#e5e4e2]/70 hover:bg-white/[0.06]'}`}>
            <input type="radio" name="cancel-fee" value={value} checked={mode === value} onChange={() => setMode(value)} disabled={busy} className="accent-[#d3bb73]" />
            {systemLabel(value, 'eventCancelFee')}
          </label>
        ))}
      </div>
      {mode === 'fee' && (
        <label className="block text-sm text-[#e5e4e2]/70">Koszt anulowania netto (zł)
          <input inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} disabled={busy} placeholder="np. 1 500,00" className={`${field} mt-1`} />
        </label>
      )}
      {mode !== 'undecided' && mode !== 'none' && (
        <label className="block text-sm text-[#e5e4e2]/70">Podstawa (np. paragraf umowy, ustalenia z klientem)
          <input value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} maxLength={2000} className={`${field} mt-1`} />
        </label>
      )}
    </fieldset>
  );
}

export default function EventCancellationPanel({ eventId, status, onChanged }: {
  eventId: string;
  status: string;
  /** Po anulowaniu / przywróceniu — nowy status wydarzenia. */
  onChanged: (status: string) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [state, setState] = useState<EventCancellationState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState<'cancel' | 'restore' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reasonCode, setReasonCode] = useState<EventCancelReason | ''>('');
  const [reason, setReason] = useState('');
  const [feeMode, setFeeMode] = useState<EventCancelFeeMode>('undecided');
  const [feeNet, setFeeNet] = useState('');
  const [feeNote, setFeeNote] = useState('');
  const [restoreReason, setRestoreReason] = useState('');
  const [editingFee, setEditingFee] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await fetchEventCancellation(supabase, eventId));
      setLoadError('');
    } catch (cause) {
      setLoadError(cancellationErrorMessage(cause, 'Nie udało się sprawdzić anulowania.'));
    }
  }, [eventId]);

  useEffect(() => { void load(); }, [load, status]);

  if (!state) return loadError ? <p role="alert" className="text-xs text-amber-300">{loadError}</p> : null;

  const openCancel = () => {
    setReasonCode(''); setReason(''); setFeeMode('undecided'); setFeeNet(''); setFeeNote(''); setError('');
    setOpen('cancel');
  };

  const submitCancel = async () => {
    const problem = cancellationFormError({ reasonCode, reason, feeMode, feeNet, canDecideFee: state.can_decide_fee });
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const next = await cancelEvent(supabase, {
        eventId, reasonCode: reasonCode as EventCancelReason, reason,
        feeMode: state.can_decide_fee ? feeMode : 'undecided', feeNet: parseCancellationFee(feeNet), feeNote,
      });
      setState(next);
      setOpen(null);
      showSnackbar('Wydarzenie anulowane. Zespół, kierowcy i magazyn dostali powiadomienie.', 'success');
      onChanged(next.status);
    } catch (cause) {
      setError(cancellationErrorMessage(cause, 'Nie udało się anulować wydarzenia.'));
    } finally {
      setBusy(false);
    }
  };

  const submitFee = async () => {
    if (feeMode === 'undecided') { setError('Wybierz decyzję o kosztach anulowania.'); return; }
    if (feeMode === 'fee' && parseCancellationFee(feeNet) === null) { setError('Podaj koszt anulowania netto (większy od zera).'); return; }
    setBusy(true); setError('');
    try {
      setState(await setEventCancellationFee(supabase, { eventId, feeMode, feeNet: parseCancellationFee(feeNet), feeNote }));
      setEditingFee(false);
      showSnackbar('Zapisano decyzję o kosztach anulowania.', 'success');
    } catch (cause) {
      setError(cancellationErrorMessage(cause, 'Nie udało się zapisać decyzji.'));
    } finally {
      setBusy(false);
    }
  };

  const submitRestore = async () => {
    if (restoreReason.trim().length < 5) { setError('Opisz, dlaczego przywracasz wydarzenie (co najmniej 5 znaków).'); return; }
    setBusy(true); setError('');
    try {
      const next = await restoreCancelledEvent(supabase, eventId, restoreReason);
      setState(next);
      setOpen(null);
      showSnackbar('Wydarzenie przywrócone. Zaplanuj ponownie ekipę, auta i podwykonawców.', 'success');
      onChanged(next.status);
    } catch (cause) {
      setError(cancellationErrorMessage(cause, 'Nie udało się przywrócić wydarzenia.'));
    } finally {
      setBusy(false);
    }
  };

  const record = state.record;

  return (
    <>
      {!state.cancelled && state.can_cancel && (
        <button type="button" onClick={openCancel}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-500/[0.08] px-3 py-2 text-sm text-red-200/90 transition-colors hover:bg-red-500/15">
          <Ban className="h-4 w-4" aria-hidden /> Anuluj wydarzenie
        </button>
      )}
      {!state.cancelled && state.blocked && <p className="text-xs text-[#e5e4e2]/45">{state.blocked}</p>}

      {state.cancelled && (
        <section className="space-y-3 rounded-xl bg-red-500/[0.06] p-4" aria-label="Anulowanie wydarzenia">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" aria-hidden />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-red-100">Wydarzenie anulowane{record ? ` — ${systemLabel(record.reason_code, 'eventCancelReason')}` : ''}</p>
              {record && <p className="mt-1 break-words text-[#e5e4e2]/75">{record.reason}</p>}
              {record?.cancelled_at && <p className="mt-1 text-xs text-[#e5e4e2]/45">{record.cancelled_by ? `${record.cancelled_by} · ` : ''}{dateTime(record.cancelled_at)}</p>}
              {!record && <p className="mt-1 text-xs text-[#e5e4e2]/50">Anulowane przed wdrożeniem procesu anulowania — brak zapisu powodu.</p>}
            </div>
          </div>

          {record && (
            <div className="rounded-lg bg-black/15 px-3 py-2 text-sm">
              <p className="text-xs uppercase tracking-wide text-[#e5e4e2]/45">Koszty anulowania</p>
              {record.fee_mode ? (
                <p className="mt-1 text-[#e5e4e2]/85">
                  {systemLabel(record.fee_mode, 'eventCancelFee')}{record.fee_mode === 'fee' ? `: ${money(record.fee_net)} netto` : ''}
                  {record.fee_note && <span className="text-[#e5e4e2]/55"> · {record.fee_note}</span>}
                </p>
              ) : (
                <p className="mt-1 text-[#e5e4e2]/70">{record.fee_decided ? 'Decyzja zapisana (kwoty widzi administrator).' : 'Do decyzji administratora.'}</p>
              )}
              {record.fee_decided_by && record.fee_mode && <p className="text-xs text-[#e5e4e2]/45">{record.fee_decided_by} · {dateTime(record.fee_decided_at)}</p>}
              {(record.fee_mode === 'fee' || record.fee_mode === 'keep_deposit') && (
                <p className="mt-1 text-xs text-amber-100/80">Fakturę za anulowanie wystawia administrator w zakładce Finanse.</p>
              )}
              {state.can_decide_fee && !editingFee && (
                <button type="button" onClick={() => { setFeeMode(record.fee_mode && record.fee_mode !== 'undecided' ? record.fee_mode : 'none'); setFeeNet(record.fee_net ? String(record.fee_net).replace('.', ',') : ''); setFeeNote(record.fee_note ?? ''); setError(''); setEditingFee(true); }}
                  className="mt-2 text-xs text-[#d3bb73] hover:text-[#d3bb73]/80">{record.fee_mode === 'undecided' ? 'Zdecyduj o kosztach' : 'Zmień decyzję'}</button>
              )}
              {editingFee && (
                <div className="mt-3 space-y-3">
                  <FeeFields mode={feeMode} setMode={setFeeMode} net={feeNet} setNet={setFeeNet} note={feeNote} setNote={setFeeNote} busy={busy} allowUndecided={false} />
                  {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingFee(false)} disabled={busy} className="rounded-md px-3 py-1.5 text-xs text-[#e5e4e2]/60 hover:bg-white/5">Wróć</button>
                    <button type="button" onClick={submitFee} disabled={busy} className="inline-flex items-center gap-2 rounded-md bg-[#d3bb73]/15 px-3 py-1.5 text-xs font-medium text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-50">
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} Zapisz decyzję
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {record && <ScopeList scope={record.released} released />}
          {record?.restored_at && (
            <p className="text-xs text-[#e5e4e2]/50">Wcześniej przywrócone: {record.restored_by} · {dateTime(record.restored_at)} — {record.restore_reason}</p>
          )}

          {state.can_restore && (
            <button type="button" onClick={() => { setRestoreReason(''); setError(''); setOpen('restore'); }}
              className="inline-flex items-center gap-2 rounded-md bg-white/[0.05] px-3 py-1.5 text-xs text-[#e5e4e2]/80 hover:bg-white/10">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Przywróć wydarzenie
            </button>
          )}
        </section>
      )}

      <EventStepDialog open={open === 'cancel'} title="Anuluj wydarzenie" wide busy={busy} onClose={() => setOpen(null)}
        description="Anulowanie zwalnia ekipę, auta i podwykonawców, archiwizuje kroki realizacji i zwalnia rezerwacje sprzętu. Zespół, kierowcy, kierownik i magazyn dostaną powiadomienie.">
        <div className="space-y-4">
          <label className="block text-sm text-[#e5e4e2]/70">Powód
            <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value as EventCancelReason)} disabled={busy} className={`${field} mt-1`} data-autofocus>
              <option value="" disabled>Wybierz powód…</option>
              {EVENT_CANCEL_REASONS.map((value) => <option key={value} value={value}>{systemLabel(value, 'eventCancelReason')}</option>)}
            </select>
          </label>
          <label className="block text-sm text-[#e5e4e2]/70">Opis (kto, kiedy, co ustalono)
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} rows={3} maxLength={2000} className={`${field} mt-1`} />
          </label>
          {state.can_decide_fee ? (
            <FeeFields mode={feeMode} setMode={setFeeMode} net={feeNet} setNet={setFeeNet} note={feeNote} setNote={setFeeNote} busy={busy} allowUndecided />
          ) : (
            <p className="rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-[#e5e4e2]/60">O kosztach anulowania (zaliczka, kara z umowy) zdecyduje administrator — dostanie powiadomienie.</p>
          )}
          {state.preview && <ScopeList scope={state.preview} released={false} />}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setOpen(null)} disabled={busy} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/70 hover:bg-white/5">Wróć</button>
            <button type="button" onClick={submitCancel} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-red-500/20 px-4 py-2 text-sm font-medium text-red-100 hover:bg-red-500/30 disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Anuluj wydarzenie
            </button>
          </div>
        </div>
      </EventStepDialog>

      <EventStepDialog open={open === 'restore'} title="Przywróć wydarzenie" busy={busy} onClose={() => setOpen(null)}
        description="Wydarzenie wróci do poprzedniego statusu (stany magazynu — do „Oferta zaakceptowana”). Ekipę, auta i podwykonawców trzeba zaplanować ponownie — lista zwolnionych zostaje na karcie anulowania.">
        <div className="space-y-4">
          <label className="block text-sm text-[#e5e4e2]/70">Dlaczego przywracasz?
            <textarea value={restoreReason} onChange={(e) => setRestoreReason(e.target.value)} disabled={busy} rows={3} maxLength={2000} className={`${field} mt-1`} data-autofocus />
          </label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(null)} disabled={busy} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/70 hover:bg-white/5">Wróć</button>
            <button type="button" onClick={submitRestore} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73]/15 px-4 py-2 text-sm font-medium text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Przywróć
            </button>
          </div>
        </div>
      </EventStepDialog>
    </>
  );
}
