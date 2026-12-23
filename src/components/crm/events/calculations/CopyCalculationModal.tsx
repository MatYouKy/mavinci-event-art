'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Inbox, Loader2, Search } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import { supabase } from '@/lib/supabase/browser';
import {
  copyCalculationTo,
  copyFailureMessage,
  searchCalculationCopyTargets,
  type CalculationCopyTarget,
  type CopiedCalculation,
  type CopyTargetFilter,
} from '@/lib/CRM/calculations/calculationCopy';

/*
 * „Kopiuj do…” (u540): kalkulacja trafia do innego eventu albo zapytania z nazwą, notatkami i wszystkimi pozycjami
 * (bez PDF i akceptacji) — nowa kalkulacja na bazie podobnej. Lista: najnowsze zapytania i eventy, wyszukiwanie po nazwie,
 * miejscu i kliencie. Ten sam przebieg na Macu (`CalculationCopySheet`) i tablecie (`CalculationCopySheet.tsx`).
 */

const FILTERS: Array<{ id: CopyTargetFilter; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'inquiry', label: 'Zapytania' },
  { id: 'event', label: 'Eventy' },
];
const keyOf = (target: Pick<CalculationCopyTarget, 'kind' | 'id'>) => `${target.kind}:${target.id}`;

export default function CopyCalculationModal({
  calculation,
  excludeEventId = null,
  excludeInquiryId = null,
  onClose,
  onCopied,
}: {
  calculation: { id: string; name: string };
  excludeEventId?: string | null;
  excludeInquiryId?: string | null;
  onClose: () => void;
  /** Po kopii (okno już zamknięte); `open` — „Kopiuj i otwórz”. */
  onCopied: (target: CalculationCopyTarget, copied: CopiedCalculation, open: boolean) => void;
}) {
  const [filter, setFilter] = useState<CopyTargetFilter>('all');
  const [search, setSearch] = useState('');
  const [targets, setTargets] = useState<CalculationCopyTarget[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [copying, setCopying] = useState(false);
  // Jedna kopia na otwarcie okna — ponowienie po błędzie sieci nie tworzy drugiej.
  const requestId = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    setTargets(null);
    setProblem('');
    const timer = window.setTimeout(() => {
      searchCalculationCopyTargets(supabase, { search, filter, excludeEventId, excludeInquiryId })
        .then((list) => { if (active) setTargets(list); })
        .catch((error) => {
          console.error('Calculation copy targets:', error);
          if (active) { setTargets([]); setProblem('Nie udało się wyszukać eventów i zapytań.'); }
        });
    }, search.trim() ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search, filter, excludeEventId, excludeInquiryId]);

  const picked = useMemo(() => (targets ?? []).find((target) => keyOf(target) === selected) ?? null, [targets, selected]);
  const groups = useMemo(() => {
    const list = targets ?? [];
    return [
      { kind: 'inquiry' as const, title: 'Zapytania', items: list.filter((target) => target.kind === 'inquiry') },
      { kind: 'event' as const, title: 'Eventy', items: list.filter((target) => target.kind === 'event') },
    ].filter((group) => group.items.length);
  }, [targets]);

  const copy = async (open: boolean) => {
    if (!picked || copying) return;
    setCopying(true);
    setProblem('');
    try {
      const copied = await copyCalculationTo(supabase, calculation.id, picked, requestId.current);
      onClose();
      onCopied(picked, copied, open);
    } catch (error) {
      console.error('Calculation copy:', error);
      setProblem(copyFailureMessage(error));
    } finally {
      setCopying(false);
    }
  };

  return (
    <>
      <Modal open onClose={() => { if (!copying) onClose(); }} title="Kopiuj kalkulację" scrollBody>
        <div className="space-y-4">
          <p className="truncate text-sm text-[#e5e4e2]/60" title={calculation.name}>{calculation.name}</p>
          <div className="flex flex-wrap items-center gap-3">
            <div role="tablist" aria-label="Rodzaj" className="flex rounded-lg bg-[#0f1119] p-1">
              {FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === option.id}
                  onClick={() => setFilter(option.id)}
                  className={`rounded-md px-3 py-1.5 text-sm transition-colors ${filter === option.id ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70 hover:text-[#e5e4e2]'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#e5e4e2]/35" />
              <input
                autoFocus
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Szukaj po nazwie, miejscu lub kliencie…"
                className="w-full rounded-lg bg-[#0f1119] py-2 pl-9 pr-3 text-sm text-[#e5e4e2] outline-none placeholder:text-[#e5e4e2]/30 focus:ring-1 focus:ring-[#d3bb73]/40"
              />
            </div>
          </div>

          <div className="max-h-[45vh] min-h-[160px] space-y-4 overflow-y-auto pr-1">
            {targets === null ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#e5e4e2]/50">
                <Loader2 className="h-4 w-4 animate-spin" /> Wyszukiwanie…
              </div>
            ) : !groups.length ? (
              <p className="py-10 text-center text-sm text-[#e5e4e2]/50">
                {search.trim() ? 'Brak eventów i zapytań pasujących do wyszukiwania.' : 'Brak eventów i zapytań.'}
              </p>
            ) : (
              groups.map((group) => (
                <div key={group.kind} className="space-y-1.5">
                  {filter === 'all' && <h3 className="text-xs uppercase tracking-wide text-[#e5e4e2]/40">{group.title}</h3>}
                  {group.items.map((target) => {
                    const active = keyOf(target) === selected;
                    const Icon = target.kind === 'event' ? CalendarDays : Inbox;
                    return (
                      <button
                        key={keyOf(target)}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelected(keyOf(target))}
                        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${active ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-transparent bg-[#0f1119] hover:border-[#d3bb73]/30'}`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/40'}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-[#e5e4e2]">{target.name}</span>
                          {target.detail && <span className="block truncate text-xs text-[#e5e4e2]/50">{target.detail}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {problem && <p role="alert" className="text-sm text-red-400">{problem}</p>}

          <div className="flex flex-wrap justify-end gap-2 border-t border-[#d3bb73]/10 pt-4">
            <button type="button" onClick={onClose} disabled={copying} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/70 hover:text-[#e5e4e2] disabled:opacity-50">
              Anuluj
            </button>
            <button
              type="button"
              onClick={() => void copy(true)}
              disabled={!picked || copying}
              className="rounded-lg border border-[#d3bb73]/40 px-4 py-2 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50"
            >
              Kopiuj i otwórz
            </button>
            <button
              type="button"
              onClick={() => void copy(false)}
              disabled={!picked || copying}
              className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-50"
            >
              Kopiuj
            </button>
          </div>
        </div>
      </Modal>
      <FullScreenLoader show={copying} title="Kopiowanie kalkulacji" description="Przenoszę pozycje do wybranego miejsca. Proszę chwilę poczekać…" />
    </>
  );
}
