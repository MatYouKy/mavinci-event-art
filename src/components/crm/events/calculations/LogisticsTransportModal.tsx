'use client';
import { useMemo, useState } from 'react';
import { Plus, Truck, X } from 'lucide-react';
import {
  logisticsCalcItems,
  logisticsVehicleHasCost,
  logisticsVehicleInCalculation,
  type LogisticsVehicle,
} from '@/lib/CRM/events/logisticsTransport';
import { fmt } from '../helpers/calculations/calculations.helper';
import type { CalcItem } from './EventCalculationsTab';

const button = 'rounded-lg px-3 py-2 text-sm disabled:opacity-40';

/**
 * Transport z zakładki „Logistyka” eventu (u544): auta z km, kosztem paliwa (stawka netto/km), opłatami i wynajmem — zaznaczone
 * trafiają do sekcji „Transport” kalkulacji. Pokazuje się po „Dodaj” w sekcji Transport (z wyborem „Dodaj ręcznie”) i z paska akcji.
 */
export default function LogisticsTransportModal({ vehicles, existingRefs, existingCount, onImport, onManual, onClose }: {
  vehicles: LogisticsVehicle[];
  existingRefs: Set<string>;
  existingCount: number;
  onImport: (items: CalcItem[]) => void | Promise<void>;
  /** „Dodaj ręcznie” — zwykłe okno dodawania pozycji transportu. */
  onManual?: () => void;
  onClose: () => void;
}) {
  const priced = useMemo(() => vehicles.filter(logisticsVehicleHasCost), [vehicles]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(priced.filter((v) => !logisticsVehicleInCalculation(v, existingRefs)).map((v) => v.id)),
  );
  const [busy, setBusy] = useState(false);
  const picked = priced.filter((v) => selected.has(v.id));
  const items = picked.flatMap((v) => logisticsCalcItems(v));
  const total = items.reduce((sum, it) => sum + it.quantity * it.days * it.unit_price, 0);

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const submit = async () => {
    if (!items.length || busy) return;
    setBusy(true);
    try {
      await onImport(items.map((it, index) => ({
        ...it,
        position: existingCount + index,
        editing: false,
        transport_estimate: null,
        power_watts: null,
        power_source_ref: null,
      })));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="logistics-transport-title">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <header className="flex items-start justify-between gap-3 border-b border-[#d3bb73]/10 p-5">
          <div>
            <h3 id="logistics-transport-title" className="flex items-center gap-2 text-lg font-light text-[#e5e4e2]">
              <Truck className="h-5 w-5 text-[#d3bb73]" />Transport z logistyki eventu
            </h3>
            <p className="mt-1 text-xs text-[#e5e4e2]/55">
              W zakładce „Logistyka” są auta z wyliczoną trasą. Zaznacz, które ująć w kalkulacji — paliwo wejdzie jako km × stawka netto/km
              (koszt paliwa z logistyki bez VAT 23%), opłaty i wynajem osobno. Kwoty możesz potem zmienić, np. doliczyć własną stawkę.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Zamknij" className="rounded-lg p-1 text-[#e5e4e2]/60 hover:text-[#e5e4e2]"><X className="h-5 w-5" /></button>
        </header>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-5">
          {priced.length === 0 && (
            <p className="rounded-lg bg-white/5 p-3 text-sm text-[#e5e4e2]/70">
              Auta w logistyce nie mają jeszcze kilometrów ani kosztów — uzupełnij trasę w zakładce „Logistyka” albo dodaj pozycję ręcznie.
            </p>
          )}
          {priced.map((v) => {
            const inCalc = logisticsVehicleInCalculation(v, existingRefs);
            const lines = logisticsCalcItems(v);
            return (
              <label key={v.id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${selected.has(v.id) ? 'border-[#d3bb73]/40 bg-[#d3bb73]/[0.06]' : 'border-white/5 bg-black/15'}`}>
                <input type="checkbox" checked={selected.has(v.id)} onChange={() => toggle(v.id)} disabled={busy} className="mt-1 accent-[#d3bb73]" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm text-[#e5e4e2]">{v.label}</p>
                    {inCalc && <span className="rounded bg-amber-400/15 px-2 py-0.5 text-[11px] text-amber-200">Już w kalkulacji</span>}
                  </div>
                  <p className="text-xs text-[#e5e4e2]/50">{[v.roleLabel, v.driver ? `kierowca: ${v.driver}` : null, v.rentalCompany ? `wynajem: ${v.rentalCompany}` : null].filter(Boolean).join(' · ')}</p>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-[#e5e4e2]/75">
                    {lines.map((it, index) => (
                      <li key={index} className="flex justify-between gap-3">
                        <span>
                          {it.name}
                          {it.unit === 'auto' && <span className="text-[#e5e4e2]/45"> · {fmt(it.days)} km × {it.unit_price.toLocaleString('pl-PL', { maximumFractionDigits: 4 })} zł/km</span>}
                        </span>
                        <span className="tabular-nums">{fmt(it.quantity * it.days * it.unit_price)} zł netto</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </label>
            );
          })}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d3bb73]/10 p-5">
          <p className="text-sm text-[#e5e4e2]/70">
            {items.length ? <>Pozycji: {items.length} · <span className="text-[#d3bb73]">{fmt(total)} zł netto</span></> : 'Nic nie zaznaczono'}
          </p>
          <div className="flex flex-wrap gap-2">
            {onManual && (
              <button type="button" onClick={onManual} disabled={busy} className={`${button} border border-white/10 text-[#e5e4e2]/80`}>
                <Plus className="mr-1 inline h-4 w-4" />Dodaj ręcznie
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy} className={`${button} text-[#e5e4e2]/70`}>Nie teraz</button>
            <button type="button" onClick={() => void submit()} disabled={busy || !items.length} className={`${button} bg-[#d3bb73] text-[#1c1f33]`}>
              Dodaj do kalkulacji
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
