'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import {
  mergeVisualizationEquipment, scopeLabel, type VisualizationEquipmentSource,
} from '@/lib/CRM/visualizations/visualizationEquipment';

/*
 * „Pobierz z wizualizacji” (u538): wizualizacje przypięte do eventu (wprost, przez ofertę albo zapytanie) z listą sprzętu
 * z ostatniego „Przelicz”. Zaznaczone trafiają do zakładki Sprzęt (checklista eventu) albo do kalkulacji — przez
 * `/bridge/native/v1/…` tokenem sesji, ta sama logika co w aplikacji na Maca (`eventEquipment.ts`, `eventCalculations.ts`).
 */

export type VisualizationEquipmentTarget =
  | { kind: 'equipment'; eventId: string }
  | { kind: 'calculation'; eventId: string | null; inquiryId: string | null; calculationId: string };

export interface VisualizationImportResult {
  level: 'success' | 'warning' | 'info' | 'error';
  message: string;
  conflicts?: { name: string; quantity: number; available: number }[];
}

async function call(input: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesja wygasła — zaloguj się ponownie.');
  const response = await fetch(input, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${session.access_token}`, 'X-Mavinci-Client': 'web' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Nie udało się wykonać operacji.');
  return payload;
}

const EVENT_CARD = '/bridge/native/v1/events/card';
const INQUIRIES = '/bridge/native/v1/inquiries';

async function loadSources(target: VisualizationEquipmentTarget): Promise<VisualizationEquipmentSource[]> {
  if (target.kind === 'calculation' && target.inquiryId) {
    const reply = await call(`${INQUIRIES}?${new URLSearchParams({ op: 'calcQuery', id: target.inquiryId, query: 'visualizations' })}`);
    return reply.visualizations || [];
  }
  const eventId = target.eventId as string;
  const tab = target.kind === 'equipment' ? 'equipment' : 'calculations';
  const reply = await call(`${EVENT_CARD}?${new URLSearchParams({ op: 'tabQuery', id: eventId, tab, query: 'visualizations' })}`);
  return reply.visualizations || [];
}

async function runImport(target: VisualizationEquipmentTarget, visualizationIds: string[]): Promise<VisualizationImportResult> {
  const json = (body: Record<string, unknown>) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (target.kind === 'calculation' && target.inquiryId) {
    return call(INQUIRIES, json({ op: 'calcAction', id: target.inquiryId, action: 'importVisualization', calculationId: target.calculationId, visualizationIds }));
  }
  return call(EVENT_CARD, json({
    op: 'tabAction', eventId: target.eventId, tab: target.kind === 'equipment' ? 'equipment' : 'calculations', action: 'importVisualization',
    visualizationIds, ...(target.kind === 'calculation' ? { calculationId: target.calculationId } : {}),
  }));
}

const VIA: Record<VisualizationEquipmentSource['via'], string> = { event: 'przypięta do eventu', offer: 'z oferty', inquiry: 'z zapytania' };

export default function VisualizationEquipmentModal({ target, onClose, onDone }: {
  target: VisualizationEquipmentTarget;
  onClose: () => void;
  /** Po imporcie — odświeżenie listy sprzętu / kalkulacji i komunikat. */
  onDone: (result: VisualizationImportResult) => void;
}) {
  const [sources, setSources] = useState<VisualizationEquipmentSource[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    loadSources(target).then((list) => {
      if (!active) return;
      setSources(list);
      // Domyślnie: przeliczone wizualizacje ze sprzętem z magazynu.
      setSelected(new Set(list.filter((source) => source.items.length).map((source) => source.id)));
      if (list.length === 1) setOpen(new Set([list[0].id]));
    }).catch((err) => active && setError(err instanceof Error ? err.message : 'Nie udało się pobrać wizualizacji.'));
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const picked = useMemo(() => (sources || []).filter((source) => selected.has(source.id)), [sources, selected]);
  const merged = useMemo(() => mergeVisualizationEquipment(picked), [picked]);
  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await runImport(target, picked.map((source) => source.id));
      onDone({ level: result.level || 'success', message: result.message || 'Dodano sprzęt z wizualizacji', conflicts: result.conflicts });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać sprzętu.');
    } finally {
      setBusy(false);
    }
  };

  const title = target.kind === 'equipment' ? 'Pobierz sprzęt z wizualizacji' : 'Dodaj sprzęt z wizualizacji do kalkulacji';
  const action = target.kind === 'equipment' ? 'Dodaj do sprzętu eventu' : 'Dodaj do kalkulacji';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/10 px-5 py-3">
          <h3 className="flex items-center gap-2 text-lg font-light text-[#e5e4e2]"><Boxes className="h-5 w-5 text-[#d3bb73]" />{title}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-[#e5e4e2]/60 hover:bg-[#0a0d1a] hover:text-[#e5e4e2]" aria-label="Zamknij">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-sm">
          <p className="text-xs leading-5 text-[#e5e4e2]/55">
            {target.kind === 'equipment'
              ? 'Lista sprzętu z ostatniego „Przelicz” każdej wizualizacji. Brakujące pozycje dojdą do sprzętu eventu (i checklisty), istniejące dostaną co najmniej tyle sztuk, ile wymaga wizualizacja — w granicach dostępności.'
              : 'Sprzęt z ostatniego „Przelicz” jako pozycje z magazynu z ceną wynajmu za dzień. Pozycja, która już jest w kalkulacji, dostanie tyle sztuk, ile wymaga wizualizacja — ponowne dodanie nie dubluje.'}
            {' '}Kilka wizualizacji (np. kilka sal) — sztuki się sumują.
          </p>
          {!sources && !error && <div className="flex items-center gap-2 py-8 text-[#e5e4e2]/60"><RefreshCw className="h-4 w-4 animate-spin" />Wczytuję wizualizacje…</div>}
          {sources && !sources.length && (
            <div className="rounded-lg bg-[#0f1119] p-4 text-[#e5e4e2]/65">
              Do tego {target.kind === 'calculation' && target.inquiryId ? 'zapytania' : 'eventu'} nie przypięto żadnej wizualizacji. Przypnij ją w wizualizacji („Event” albo „Oferta”) i użyj „Przelicz”.
            </div>
          )}
          {(sources || []).map((source) => {
            const checked = selected.has(source.id);
            const expanded = open.has(source.id);
            const label = scopeLabel(source.scope);
            return (
              <div key={source.id} className="rounded-lg border border-[#d3bb73]/10 bg-[#0f1119]">
                <div className="flex items-start gap-3 p-3">
                  <input type="checkbox" className="mt-1" checked={checked} disabled={!source.items.length}
                    onChange={() => setSelected((set) => toggle(set, source.id))} aria-label={`Wybierz ${source.name}`} />
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen((set) => toggle(set, source.id))}>
                    <div className="flex items-center gap-1.5 text-[#e5e4e2]">
                      {expanded ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                      <span className="truncate font-medium">{source.name}</span>
                      <span className="shrink-0 text-xs text-[#e5e4e2]/40">· {VIA[source.via]}</span>
                    </div>
                    <div className="mt-1 text-xs text-[#e5e4e2]/50">
                      {label && <>{label} · </>}
                      {source.builtAt ? `przeliczona ${new Date(source.builtAt).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'nie przeliczona'}
                      {' · '}{source.items.length} poz., {source.items.reduce((sum, line) => sum + line.count, 0)} szt.
                    </div>
                    {!source.items.length && <div className="mt-1 text-xs text-amber-300">Brak listy sprzętu — otwórz wizualizację i użyj „Przelicz”.</div>}
                    {source.items.length > 0 && !source.fresh && (
                      <div className="mt-1 flex items-center gap-1 text-xs text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" />Scena zmieniona po ostatnim „Przelicz” — lista może być nieaktualna.
                      </div>
                    )}
                  </button>
                </div>
                {expanded && source.items.length > 0 && (
                  <table className="w-full border-t border-[#d3bb73]/10 text-xs">
                    <tbody>
                      {source.items.map((line) => (
                        <tr key={line.equipmentId} className="border-b border-[#d3bb73]/5 last:border-0">
                          <td className="px-4 py-1.5 text-[#e5e4e2]/80">{line.name}</td>
                          <td className="w-20 px-4 py-1.5 text-right text-[#e5e4e2]">{line.count} szt.</td>
                          <td className={`w-36 px-4 py-1.5 text-right ${line.owned != null && line.count > line.owned ? 'text-amber-300' : 'text-[#e5e4e2]/40'}`}>
                            {line.owned != null ? `w magazynie ${line.owned}` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
          {error && <p className="rounded-lg bg-red-400/10 px-3 py-2 text-red-200">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#d3bb73]/10 px-5 py-3">
          <span className="text-xs text-[#e5e4e2]/55">
            {picked.length ? `Razem: ${merged.length} poz., ${merged.reduce((sum, line) => sum + line.count, 0)} szt.` : 'Zaznacz wizualizacje'}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/70 hover:bg-[#0a0d1a]">Anuluj</button>
            <button type="button" onClick={submit} disabled={busy || !merged.length}
              className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-50">
              {busy && <RefreshCw className="h-4 w-4 animate-spin" />}{action}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
