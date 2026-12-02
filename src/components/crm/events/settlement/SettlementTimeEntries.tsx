'use client';
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Link2, Loader2, Lock, Unlink } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import {
  parseSettlementTimeEntries,
  settlementMinutesLabel,
  settlementTimeDayLabel,
  settlementTimeRange,
  type SettlementTimeEntries as TimeEntries,
} from '@/lib/events/settlement/eventSettlement';
import type { SettlementMutate } from './useEventSettlement';
import { isMissingRpc, secondaryButtonClass, settlementErrorMessage } from './settlementUi';

type LoadState = { status: 'loading' | 'ready' | 'error'; data: TimeEntries | null; error: string };

/**
 * „Nowa pozycja” → Pracownik: wpisy czasu pracy osoby z dnia przed eventem, dni eventu i dnia po nim
 * (event_settlement_time_entries) — ile ma wpisane w czas pracy i ile przypada na event, z powiązaniem wpisu z eventem
 * (event_settlement_link_time_entry; zwraca podsumowanie, więc pozycja „Ekipa” od razu się przelicza).
 */
export default function SettlementTimeEntries({
  eventId,
  employeeId,
  busy,
  mutate,
  reloadKey,
  onData,
}: {
  eventId: string;
  employeeId: string;
  busy: string | null;
  mutate: SettlementMutate;
  /** Zmiana wymusza ponowny odczyt (np. po zapisie wynagrodzenia). */
  reloadKey: number;
  onData: (data: TimeEntries | null) => void;
}) {
  const [state, setState] = useState<LoadState>({ status: 'loading', data: null, error: '' });
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let active = true;
    setState(current => ({ status: 'loading', data: current.data, error: '' }));
    void (async () => {
      const { data, error } = await supabase.rpc('event_settlement_time_entries', { p_event_id: eventId, p_employee_id: employeeId });
      if (!active) return;
      const parsed = error ? null : parseSettlementTimeEntries(data);
      if (!parsed) {
        setState({
          status: 'error',
          data: null,
          error: error
            ? isMissingRpc(error)
              ? 'Czas pracy wokół eventu wymaga aktualizacji bazy danych.'
              : settlementErrorMessage(error, 'Nie udało się wczytać czasu pracy.')
            : 'Nie udało się wczytać czasu pracy.',
        });
        onData(null);
        return;
      }
      setState({ status: 'ready', data: parsed, error: '' });
      onData(parsed);
    })();
    return () => {
      active = false;
    };
    // onData — funkcja rodzica; odczyt zależy tylko od eventu, osoby i odświeżeń.
  }, [eventId, employeeId, request, reloadKey]);

  const days = useMemo(() => {
    const groups = new Map<string, TimeEntries['entries']>();
    for (const entry of state.data?.entries ?? []) groups.set(entry.day, [...(groups.get(entry.day) ?? []), entry]);
    return [...groups.entries()];
  }, [state.data]);

  const link = async (entryId: string, next: boolean) => {
    const ok = await mutate(
      `time:${entryId}`,
      'event_settlement_link_time_entry',
      { p_event_id: eventId, p_entry_id: entryId, p_link: next },
      next ? 'Wpis powiązany z eventem.' : 'Wpis odpięty od eventu.',
    );
    if (ok) setRequest(current => current + 1);
  };

  const data = state.data;
  return (
    <div className="space-y-2 rounded-lg bg-white/[0.03] px-3 py-2.5 text-xs text-[#e5e4e2]/70 sm:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-[#e5e4e2]/90">Czas pracy wokół eventu</p>
        {data && (
          <p className="tabular-nums text-[#e5e4e2]/85">
            W czasie pracy: <span className="font-medium">{settlementMinutesLabel(data.total_minutes)}</span> · Na ten event:{' '}
            <span className="font-medium text-[#d3bb73]">{settlementMinutesLabel(data.event_minutes)}</span>
          </p>
        )}
      </div>
      {state.status === 'loading' && !data && (
        <p className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" aria-hidden />
          Wczytuję wpisy z dnia przed eventem, dni eventu i dnia po nim…
        </p>
      )}
      {state.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-red-200">
          <span className="flex-1">{state.error}</span>
          <button type="button" onClick={() => setRequest(current => current + 1)} className={secondaryButtonClass}>
            Spróbuj ponownie
          </button>
        </div>
      )}
      {data && (
        <>
          {days.length === 0 ? (
            <p>Brak zakończonych wpisów czasu pracy od dnia przed eventem do dnia po nim.</p>
          ) : (
            <div className="space-y-2">
              {days.map(([day, entries]) => (
                <div key={day}>
                  <p className="mb-1 text-[11px] uppercase tracking-wide text-[#e5e4e2]/45">{settlementTimeDayLabel(day, data)}</p>
                  <ul className="divide-y divide-white/5 rounded-md bg-black/20">
                    {entries.map(entry => {
                      const pending = busy === `time:${entry.id}`;
                      return (
                        <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5">
                          <span className="w-24 shrink-0 tabular-nums text-[#e5e4e2]/85">{settlementTimeRange(entry)}</span>
                          <span className="w-12 shrink-0 tabular-nums">{settlementMinutesLabel(entry.minutes)}</span>
                          <span className="min-w-0 flex-1 truncate" title={entry.description ?? undefined}>
                            {entry.title ?? (data.details ? 'Bez tytułu' : 'Wpis czasu pracy')}
                            {entry.description ? <span className="text-[#e5e4e2]/45"> — {entry.description}</span> : null}
                          </span>
                          {entry.linked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                              Powiązany z eventem
                            </span>
                          ) : entry.other_event ? (
                            <span className="text-[#e5e4e2]/45">Inny event{entry.other_event_name ? `: ${entry.other_event_name}` : ''}</span>
                          ) : entry.window_minutes > 0 ? (
                            <span className="text-[#d3bb73]/85">W godzinach eventu: {settlementMinutesLabel(entry.window_minutes)}</span>
                          ) : null}
                          {entry.locked ? (
                            <span className="inline-flex items-center gap-1 text-[#e5e4e2]/40" title={entry.locked_reason ?? undefined}>
                              <Lock className="h-3.5 w-3.5" aria-hidden />
                              Bez zmian
                            </span>
                          ) : data.can_link && !entry.other_event ? (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => void link(entry.id, !entry.linked)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10 disabled:opacity-50"
                            >
                              {pending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              ) : entry.linked ? (
                                <Unlink className="h-3.5 w-3.5" aria-hidden />
                              ) : (
                                <Link2 className="h-3.5 w-3.5" aria-hidden />
                              )}
                              {entry.linked ? 'Odepnij' : 'Powiąż z eventem'}
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-[#e5e4e2]/45">
            Na event liczy się cały wpis powiązany z eventem, a z wpisu bez eventu — część w godzinach eventu (tak samo liczy pozycja
            „Ekipa”). Powiąż przygotowanie i powrót z dnia przed i po evencie, jeśli były pracą przy tym evencie.
            {!data.can_link ? ' Wpisy wiąże się, gdy podsumowanie jest w szkicu.' : ''}
          </p>
        </>
      )}
    </div>
  );
}
