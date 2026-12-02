'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Info,
  Minus,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useScheduleContext } from '@/app/(crm)/crm/events/[id]/components/tabs/useScheduleContext';
import {
  PREPARATION_STATUS_LABELS,
  firstOpenStep,
  parseEventPreparation,
  preparationIssues,
  preparationProgress,
  preparationSteps,
  type EventPreparation,
  type PreparationIssues,
  type PreparationStatus,
  type PreparationStep,
  type PreparationTab,
  type PreparationTone,
} from '@/lib/CRM/events/eventPreparation';

/*
 * „Przygotowanie eventu” (przycisk obok „Karty imprezy”) — kreator krok po kroku: ramy czasowe → sprzęt → stanowiska
 * i kierownik → ludzie → logistyka → kontrola i wysyłka. Panel z boku nie zasłania karty eventu i niczego nie blokuje:
 * każdy krok można otworzyć w dowolnej chwili, „Otwórz …” przełącza zakładkę eventu, a panel zostaje i odświeża stan
 * (zmiany w eventie, powrót do karty przeglądarki). Dane: `get_event_preparation`, kolizje z innymi eventami tego dnia —
 * `get_event_schedule_context` (te same zasady co Harmonogram).
 */

const STATUS_STYLE: Record<PreparationStatus, { circle: string; pill: string }> = {
  done: { circle: 'border-green-500 bg-green-500 text-[#1c1f33]', pill: 'border-green-500/30 bg-green-500/10 text-green-400' },
  attention: { circle: 'border-amber-500 bg-amber-500 text-[#1c1f33]', pill: 'border-amber-500/30 bg-amber-500/10 text-amber-400' },
  todo: { circle: 'border-[#d3bb73] bg-transparent text-[#d3bb73]', pill: 'border-[#d3bb73]/30 bg-[#d3bb73]/10 text-[#d3bb73]' },
  none: { circle: 'border-[#e5e4e2]/20 bg-transparent text-[#e5e4e2]/40', pill: 'border-[#e5e4e2]/15 bg-[#e5e4e2]/5 text-[#e5e4e2]/50' },
};

const TONE_STYLE: Record<PreparationTone, string> = {
  ok: 'text-green-400',
  warn: 'text-amber-400',
  bad: 'text-red-400',
  info: 'text-[#e5e4e2]/45',
};

function StepMark({ step }: { step: PreparationStep }) {
  const style = STATUS_STYLE[step.status];
  return (
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${style.circle}`} aria-hidden="true">
      {step.status === 'done' ? (
        <Check className="h-4 w-4" />
      ) : step.status === 'attention' ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : step.status === 'none' ? (
        <Minus className="h-3.5 w-3.5" />
      ) : (
        step.number
      )}
    </span>
  );
}

function FactIcon({ tone }: { tone: PreparationTone }) {
  const className = `mt-0.5 h-3.5 w-3.5 shrink-0 ${TONE_STYLE[tone]}`;
  if (tone === 'ok') return <Check className={className} />;
  if (tone === 'warn') return <AlertTriangle className={className} />;
  if (tone === 'bad') return <XCircle className={className} />;
  return <Info className={className} />;
}

export default function EventPreparationWizard({
  eventId,
  open,
  onClose,
  refreshToken,
  canOpenTab,
  onOpenTab,
}: {
  eventId: string;
  open: boolean;
  onClose: () => void;
  /** Zmiana (np. aktywna zakładka eventu) — ponowny odczyt stanu. */
  refreshToken?: string;
  canOpenTab: (tab: PreparationTab) => boolean;
  onOpenTab: (tab: PreparationTab) => void;
}) {
  const [data, setData] = useState<EventPreparation | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const version = useRef(0);

  const load = useCallback(async () => {
    const current = ++version.current;
    setLoading(true);
    const { data: raw, error } = await supabase.rpc('get_event_preparation', { p_event_id: eventId });
    if (current !== version.current) return;
    setLoading(false);
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setData(parseEventPreparation(raw));
  }, [eventId]);

  // Odczyt przy otwarciu i po zmianie zakładki; zmiany w eventie (realtime) i powrót do karty przeglądarki — odświeżenie.
  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load, refreshToken]);

  useEffect(() => {
    if (!open || !eventId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, 600);
    };
    const filter = `event_id=eq.${eventId}`;
    let channel = supabase.channel(`event_preparation_${eventId}_${Math.random().toString(36).slice(2)}`);
    for (const table of ['event_phases', 'event_equipment', 'employee_assignments', 'event_vehicles', 'event_realizations', 'event_warehouse_handoffs']) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, schedule);
    }
    channel.subscribe();
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [open, eventId, load]);

  useEffect(() => {
    setData(null);
    setSelected(null);
  }, [eventId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Kolizje z innymi eventami tego dnia (te same zasady co Harmonogram).
  const contextKey = useMemo(
    () => (data ? [...data.spans.people, ...data.spans.vehicles].map((span) => `${span.id}:${span.start}:${span.end}`).join(',') : ''),
    [data],
  );
  const context = useScheduleContext(eventId, contextKey, open && Boolean(data));
  const issues = useMemo<PreparationIssues | null>(() => (data ? preparationIssues(data, context) : null), [data, context]);

  const steps = useMemo(() => (data ? preparationSteps(data, issues) : []), [data, issues]);
  const progress = preparationProgress(steps);
  const current = selected ?? (steps.length ? firstOpenStep(steps) : 0);

  if (!open) return null;

  const step = steps[current] ?? null;
  const go = (index: number) => {
    setSelected(Math.max(0, Math.min(steps.length - 1, index)));
    setShowHelp(false);
  };

  return (
    <aside
      className="fixed inset-y-0 right-0 z-[80] flex w-full max-w-[460px] flex-col border-l border-[#d3bb73]/20 bg-[#1c1f33] shadow-2xl"
      role="dialog"
      aria-label="Przygotowanie eventu"
    >
      <header className="flex items-start gap-3 border-b border-[#d3bb73]/10 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base text-[#e5e4e2]">Przygotowanie eventu</h2>
          <p className="mt-1 text-xs text-[#e5e4e2]/50">
            Krok po kroku, w dowolnej kolejności — nic nie blokuje, kreator podpowiada i prowadzi do właściwej zakładki.
          </p>
        </div>
        {steps.length > 0 && (
          <span className="shrink-0 rounded-full border border-[#d3bb73]/30 bg-[#d3bb73]/10 px-2.5 py-1 text-xs font-medium text-[#d3bb73]">
            {progress.done}/{progress.total} gotowe
          </span>
        )}
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg p-1.5 text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2]"
          title="Odśwież"
          aria-label="Odśwież stan przygotowania"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2]"
          title="Zamknij (Esc)"
          aria-label="Zamknij przygotowanie eventu"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {!data ? (
          <div className="p-6 text-center text-sm text-[#e5e4e2]/60">
            {failed ? (
              <>
                <p>Nie udało się wczytać stanu przygotowania.</p>
                <button type="button" onClick={() => void load()} className="mt-3 text-[#d3bb73] hover:underline">
                  Spróbuj ponownie
                </button>
              </>
            ) : (
              'Ładowanie…'
            )}
          </div>
        ) : (
          <ol className="space-y-1.5">
            {steps.map((item, index) => {
              const active = index === current;
              return (
                <li
                  key={item.key}
                  className={`rounded-xl border transition-colors ${
                    active ? 'border-[#d3bb73]/40 bg-[#0f1119]' : 'border-transparent hover:border-[#d3bb73]/15 hover:bg-[#0f1119]/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => go(index)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left"
                    aria-expanded={active}
                  >
                    <StepMark step={item} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`text-sm font-semibold ${item.status === 'none' ? 'text-[#e5e4e2]/50' : 'text-[#e5e4e2]'}`}>
                          {item.number}. {item.title}
                        </span>
                        <span className={`rounded-full border px-1.5 py-px text-[10px] font-medium ${STATUS_STYLE[item.status].pill}`}>
                          {PREPARATION_STATUS_LABELS[item.status]}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-xs text-[#e5e4e2]/55">{item.summary}</span>
                    </span>
                    <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-[#e5e4e2]/40 transition-transform ${active ? 'rotate-180' : ''}`} />
                  </button>

                  {active && (
                    <div className="space-y-3 px-3 pb-3 pl-[52px]">
                      {item.facts.length > 0 && (
                        <ul className="space-y-1.5">
                          {item.facts.map((fact, factIndex) => (
                            <li key={factIndex} className="flex items-start gap-2 text-xs text-[#e5e4e2]/80">
                              <FactIcon tone={fact.tone} />
                              <span>{fact.text}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {canOpenTab(item.tab) && (
                          <button
                            type="button"
                            onClick={() => onOpenTab(item.tab)}
                            className="rounded-lg bg-[#d3bb73] px-3 py-1.5 text-xs font-semibold text-[#1c1f33] hover:bg-[#d3bb73]/90"
                          >
                            Otwórz: {item.tabLabel}
                          </button>
                        )}
                        {item.key === 'control' && canOpenTab('team') && (
                          <button
                            type="button"
                            onClick={() => onOpenTab('team')}
                            className="rounded-lg border border-[#d3bb73]/30 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10"
                          >
                            Wyślij timeline: Zespół
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowHelp((value) => !value)}
                          className="flex items-center gap-1 text-xs text-[#e5e4e2]/50 hover:text-[#e5e4e2]"
                          aria-expanded={showHelp}
                        >
                          <CircleHelp className="h-3.5 w-3.5" />
                          Po co ten krok?
                        </button>
                      </div>
                      {showHelp && <p className="text-xs leading-relaxed text-[#e5e4e2]/60">{item.help}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {step && (
        <footer className="flex items-center justify-between gap-2 border-t border-[#d3bb73]/10 px-5 py-3">
          <button
            type="button"
            onClick={() => go(current - 1)}
            disabled={current === 0}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-[#e5e4e2]/70 hover:bg-[#d3bb73]/10 disabled:opacity-30"
          >
            <ArrowLeft className="h-4 w-4" />
            Wstecz
          </button>
          <span className="text-xs text-[#e5e4e2]/40">
            Krok {current + 1} z {steps.length}
          </span>
          <button
            type="button"
            onClick={() => go(current + 1)}
            disabled={current >= steps.length - 1}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-30"
          >
            Dalej
            <ArrowRight className="h-4 w-4" />
          </button>
        </footer>
      )}
    </aside>
  );
}
