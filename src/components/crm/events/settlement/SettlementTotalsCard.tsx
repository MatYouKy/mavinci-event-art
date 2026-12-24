'use client';
import {
  SETTLEMENT_TOTAL_ROWS,
  formatPln,
  settlementCashInHandTotal,
  settlementTotalValue,
  type SettlementLine,
  type SettlementTotals,
} from '@/lib/events/settlement/eventSettlement';

/** „1 pozycja”, „3 pozycje”, „5 pozycji”. */
function positionsLabel(n: number): string {
  if (n === 1) return '1 pozycja';
  const tens = n % 100;
  return n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14) ? `${n} pozycje` : `${n} pozycji`;
}

/** Objaśnienia wierszy (wartości i nazwy — wspólne z aplikacją: SETTLEMENT_TOTAL_ROWS). */
function rowHint(keys: (keyof SettlementTotals)[], totals: SettlementTotals): string | null {
  if (keys.includes('profit_before_external')) return 'Przychód netto − wykonawcy − koszty bezpośrednie − ekipa − narzuty.';
  if (keys.includes('external_commission_auto')) {
    return totals.external_commission_auto > 0 ? 'Stawka sprzedawcy × zysk netto; wypłata gotówką z zysku razem z podatkiem.' : null;
  }
  if (keys.includes('profit_net')) return 'Od tej kwoty liczą się prowizje sprzedawców zewnętrznych i pracowników.';
  if (keys.includes('internal_commissions_cost')) return `Kwota dla pracowników: ${formatPln(totals.internal_commissions)}`;
  return null;
}

/** Wynik podsumowania — wyłącznie wartości policzone przez bazę (totals z get_event_settlement). */
export default function SettlementTotalsCard({ totals, forecast, lines = [] }: {
  totals: SettlementTotals;
  forecast: boolean;
  /** Pozycje podsumowania — suma gotówki do wypłaty na rękę (u543). */
  lines?: SettlementLine[];
}) {
  const cash = settlementCashInHandTotal(lines);
  return (
    <section aria-labelledby="settlement-totals-heading" className="rounded-xl bg-white/5 p-4 sm:p-5">
      <h3 id="settlement-totals-heading" className="font-medium text-[#e5e4e2]">
        Wynik eventu
      </h3>
      {forecast && <p className="mt-0.5 text-xs text-sky-200/80">Prognoza — przychód z oferty lub kalkulacji.</p>}
      <dl className="mt-3 space-y-1">
        {SETTLEMENT_TOTAL_ROWS.map(row => {
          const hint = rowHint(row.keys, totals);
          return (
            <div
              key={row.label}
              className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg px-3 py-2 ${
                row.strong ? 'bg-[#d3bb73]/10' : 'bg-white/[0.02]'
              }`}
            >
              <dt className={`min-w-0 text-sm ${row.strong ? 'font-medium text-[#d3bb73]' : 'text-[#e5e4e2]/80'}`}>
                {row.label}
                {hint && <span className="block text-[11px] font-normal text-[#e5e4e2]/45">{hint}</span>}
              </dt>
              <dd className={`text-right tabular-nums ${row.strong ? 'text-base font-semibold text-[#d3bb73]' : 'text-sm text-[#e5e4e2]'}`}>
                {formatPln(settlementTotalValue(totals, row.keys))}
              </dd>
            </div>
          );
        })}
      </dl>
      {cash.count > 0 && (
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg border border-[#d3bb73]/25 px-3 py-2">
          <p className="min-w-0 text-sm text-[#e5e4e2]/80">
            Gotówka do wypłaty na rękę
            <span className="block text-[11px] text-[#e5e4e2]/45">
              {positionsLabel(cash.count)} „gotówka z zysku” — tyle trzeba przygotować w gotówce (koszt firmy z podatkami jest wyżej).
            </span>
          </p>
          <p className="text-right text-sm font-semibold tabular-nums text-[#d3bb73]">{formatPln(cash.total)}</p>
        </div>
      )}
    </section>
  );
}
