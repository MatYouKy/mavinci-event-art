'use client';
import { useId, useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import {
  EVENT_STEP_PROFILE_DESCRIPTIONS,
  EVENT_STEP_PROFILE_LABELS,
  EVENT_STEP_STAGE_LABELS,
  eventStepDeadlineEditable,
  eventStepErrorMessage,
  eventStepOwnerLabel,
  formatEventStepDate,
  type EventStep,
  type EventStepsSnapshot,
} from '@/lib/events/steps/eventSteps';
import { isoToLocalParts, localPartsToIso, stepInputClass } from './stepUi';

/*
 * „Terminy kroków” (zakładka Przegląd, w sekcji kroków realizacji): domyślne terminy z planu kroków (liczone od daty eventu)
 * i własne terminy dla tego eventu — bardziej albo mniej restrykcyjne. Zmienia autor eventu, sprzedawca albo administrator
 * (`can_set_deadlines`); zapis: RPC set_event_step_deadline (pusty termin = powrót do domyślnego). Mac — pasek boczny zakładki
 * Przegląd; telefon — terminy widać w krokach.
 */

type Draft = { date: string; time: string };

export default function EventStepDeadlines({
  snapshot,
  onSnapshot,
}: {
  snapshot: EventStepsSnapshot;
  onSnapshot: (next: EventStepsSnapshot) => void;
}) {
  const regionId = useId();
  const { showSnackbar } = useSnackbar();
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);

  const steps = useMemo(() => snapshot.steps.filter(eventStepDeadlineEditable), [snapshot]);
  const overridden = steps.filter(step => step.due_overridden).length;
  if (!snapshot.can_set_deadlines || steps.length === 0) return null;
  const profile = snapshot.step_profile;

  const draftOf = (step: EventStep): Draft => drafts[step.key] ?? isoToLocalParts(step.due_at);
  const changed = (step: EventStep) => {
    const draft = drafts[step.key];
    if (!draft) return false;
    const current = isoToLocalParts(step.due_at);
    return draft.date !== current.date || draft.time !== current.time;
  };

  const save = async (step: EventStep, dueAt: string | null) => {
    setSaving(step.key);
    setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('set_event_step_deadline', {
        p_event_id: snapshot.event_id,
        p_step_key: step.key,
        p_due_at: dueAt,
      });
      if (rpcError) throw rpcError;
      if (data && Array.isArray((data as EventStepsSnapshot).steps)) onSnapshot(data as EventStepsSnapshot);
      setDrafts(previous => {
        const next = { ...previous };
        delete next[step.key];
        return next;
      });
      showSnackbar(dueAt ? `Nowy termin: ${formatEventStepDate(dueAt)}.` : 'Przywrócono domyślny termin kroku.', 'success');
    } catch (failure) {
      setError({ key: step.key, message: eventStepErrorMessage(failure) });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="mt-4 rounded-lg bg-black/15 p-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen(value => !value)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#d3bb73]">
          <CalendarClock className="h-4 w-4" aria-hidden />
          Terminy kroków
        </span>
        <span className="flex items-center gap-2 text-xs text-[#e5e4e2]/50">
          {overridden > 0 ? `Własne: ${overridden}` : 'Domyślne'}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </span>
      </button>
      <div id={regionId} hidden={!open} className="mt-3 space-y-3">
        <p className="text-xs text-[#e5e4e2]/60">
          Terminy liczą się od daty eventu. Możesz ustawić własny termin kroku dla tego eventu — wcześniejszy albo późniejszy.
          Przypomnienie przychodzi dopiero po terminie.
          {profile && (
            <>
              {' '}
              Profil kroków kategorii: <span className="text-[#e5e4e2]/80">{EVENT_STEP_PROFILE_LABELS[profile]}</span> —{' '}
              {EVENT_STEP_PROFILE_DESCRIPTIONS[profile]}
            </>
          )}
        </p>
        <ul className="space-y-2">
          {steps.map(step => {
            const draft = draftOf(step);
            const busy = saving === step.key;
            const dirty = changed(step);
            const dateId = `${regionId}-${step.id}-date`;
            const timeId = `${regionId}-${step.id}-time`;
            return (
              <li key={step.id} className="rounded-md bg-white/[0.03] px-3 py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm text-[#e5e4e2]">{step.title}</p>
                    <p className="mt-0.5 text-xs text-[#e5e4e2]/55">
                      {EVENT_STEP_STAGE_LABELS[step.stage]} · {eventStepOwnerLabel(step)}
                      {step.default_due_at && (
                        <> · domyślnie {formatEventStepDate(step.default_due_at)}</>
                      )}
                      {step.due_overridden && <span className="text-[#d3bb73]"> · własny termin</span>}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor={dateId} className="sr-only">
                      Data terminu: {step.title}
                    </label>
                    <input
                      id={dateId}
                      type="date"
                      value={draft.date}
                      disabled={busy}
                      onChange={event => setDrafts(previous => ({ ...previous, [step.key]: { ...draft, date: event.target.value } }))}
                      className={`${stepInputClass} mt-0 w-auto`}
                    />
                  </div>
                  <div>
                    <label htmlFor={timeId} className="sr-only">
                      Godzina terminu: {step.title}
                    </label>
                    <input
                      id={timeId}
                      type="time"
                      value={draft.time}
                      disabled={busy}
                      onChange={event => setDrafts(previous => ({ ...previous, [step.key]: { ...draft, time: event.target.value } }))}
                      className={`${stepInputClass} mt-0 w-auto`}
                    />
                  </div>
                  {dirty && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const iso = localPartsToIso(draft.date, draft.time);
                        if (!iso) {
                          setError({ key: step.key, message: 'Podaj prawidłową datę terminu.' });
                          return;
                        }
                        void save(step, iso);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73] px-3 py-2 text-xs font-medium text-[#210811] hover:bg-[#d3bb73]/90 disabled:opacity-50"
                    >
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                      Zapisz termin
                    </button>
                  )}
                  {step.due_overridden && !dirty && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void save(step, null)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs text-[#e5e4e2]/85 hover:bg-white/10 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                      Przywróć domyślny
                    </button>
                  )}
                </div>
                {error?.key === step.key && (
                  <p role="alert" className="mt-2 text-xs text-red-300">
                    {error.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
