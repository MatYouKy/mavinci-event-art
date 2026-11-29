'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { eventStepErrorMessage, type EventStep, type EventStepsSnapshot } from '@/lib/events/steps/eventSteps';
import EventStepDialog from './EventStepDialog';

/*
 * Przyjęcie eventu do magazynu przez administratora w wyjątkowej sytuacji (urlop, choroba magazynu): przyjęcie zapisuje się
 * na administratora („Przyjął: …”), a wskazany pracownik magazynu zostaje opiekunem przygotowania — prowadzi dalsze kroki
 * magazynu, trafia do zespołu eventu i dostaje jedno powiadomienie. W trybie testowym („widok jako”) zapis idzie przez serwer
 * CRM (`/bridge/test-mode/admin-action`) jako administrator, nie jako oglądana osoba.
 */

type Candidate = { id: string; name: string | null; intake: boolean };

const TEST_MODE_ACTION = '/bridge/test-mode/admin-action';

async function testModeAction<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch(TEST_MODE_ACTION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as { error?: string; result?: T } | null;
  if (!response.ok || !data || data.error) throw new Error(data?.error || 'Nie udało się wykonać czynności.');
  return data.result as T;
}

export default function WarehouseAcceptForDialog({
  step,
  testMode,
  onClose,
  onAccepted,
}: {
  step: EventStep | null;
  /** Tryb testowy: administrator ogląda widok innej osoby — zapis przez serwer CRM jako administrator. */
  testMode: boolean;
  onClose: () => void;
  /** Po przyjęciu: świeży stan kroków (gdy serwer go zwrócił) albo odświeżenie panelu. */
  onAccepted: (snapshot: EventStepsSnapshot | null) => void;
}) {
  const id = useId();
  const { showSnackbar } = useSnackbar();
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [selected, setSelected] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const eventId = step?.event_id ?? null;

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setCandidates(null);
    setSelected('');
    setLoadError('');
    setError('');
    (async () => {
      try {
        const list = testMode
          ? await testModeAction<Candidate[]>({ op: 'warehouseCandidates', eventId })
          : await (async () => {
              const { data, error: rpcError } = await supabase.rpc('get_warehouse_intake_candidates', { p_event_id: eventId });
              if (rpcError) throw rpcError;
              return (data ?? []) as Candidate[];
            })();
        if (cancelled) return;
        setCandidates(list);
        if (list.length === 1) setSelected(list[0].id);
      } catch (failure) {
        if (!cancelled) setLoadError(eventStepErrorMessage(failure));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, testMode]);

  if (!step) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) {
      setError('Wybierz pracownika magazynu, który poprowadzi przygotowanie.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const caretaker = candidates?.find(item => item.id === selected)?.name ?? 'wskazany pracownik';
      if (testMode) {
        await testModeAction({ op: 'warehouseAcceptFor', eventId: step.event_id, caretakerId: selected });
        onAccepted(null);
      } else {
        const { data, error: rpcError } = await supabase.rpc('accept_warehouse_event_for', {
          p_event_id: step.event_id,
          p_caretaker_id: selected,
        });
        if (rpcError) throw rpcError;
        onAccepted(data && Array.isArray((data as EventStepsSnapshot).steps) ? (data as EventStepsSnapshot) : null);
      }
      showSnackbar(`Event przyjęty do magazynu. Przygotowanie prowadzi: ${caretaker}.`, 'success');
      onClose();
    } catch (failure) {
      setError(eventStepErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <EventStepDialog
      open
      title="Przyjmij do magazynu"
      description="Przyjęcie zapisze się na Ciebie. Wskazany pracownik magazynu zostanie opiekunem przygotowania — poprowadzi dalsze kroki magazynu i dostanie powiadomienie."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit} aria-busy={busy} className="space-y-4" noValidate>
        {loadError ? (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">
            {loadError}
          </p>
        ) : candidates === null ? (
          <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/65">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Wczytywanie pracowników magazynu…
          </p>
        ) : candidates.length === 0 ? (
          <p className="rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
            Nikt nie może poprowadzić przygotowania tego eventu. Nadaj uprawnienie „Przyjmowanie eventów w magazynie” w karcie
            pracownika magazynu.
          </p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm text-[#e5e4e2]/70">Opiekun przygotowania</legend>
            {candidates.map((candidate, index) => (
              <label
                key={candidate.id}
                htmlFor={`${id}-${candidate.id}`}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                  selected === candidate.id ? 'bg-[#d3bb73]/15 text-[#e5e4e2]' : 'bg-white/5 text-[#e5e4e2]/85 hover:bg-white/10'
                }`}
              >
                <input
                  id={`${id}-${candidate.id}`}
                  type="radio"
                  name={`${id}-caretaker`}
                  value={candidate.id}
                  checked={selected === candidate.id}
                  disabled={busy}
                  data-autofocus={index === 0 ? true : undefined}
                  onChange={() => {
                    setSelected(candidate.id);
                    setError('');
                  }}
                  className="accent-[#d3bb73]"
                />
                <span className="min-w-0 flex-1 truncate">{candidate.name || 'Pracownik magazynu'}</span>
                {!candidate.intake && <span className="text-xs text-[#e5e4e2]/45">zarządzanie magazynem</span>}
              </label>
            ))}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg bg-white/5 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-white/10 disabled:opacity-50"
          >
            Anuluj
          </button>
          <button
            type="submit"
            disabled={busy || !candidates?.length}
            className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#210811] hover:bg-[#d3bb73]/90 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {busy ? 'Zapisywanie…' : 'Przyjmij do magazynu'}
          </button>
        </div>
      </form>
    </EventStepDialog>
  );
}
