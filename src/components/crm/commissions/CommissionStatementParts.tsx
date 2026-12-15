'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarRange, ChevronDown, ReceiptText } from 'lucide-react';
import SellerDatePicker from '@/app/(public)/seller/_components/SellerDatePicker';
import { formatPercent } from '@/lib/events/settlement/eventSettlement';
import { formatCommissionMoney } from '@/lib/CRM/events/eventCommission';
import {
  COMMISSION_STATEMENT_METHOD_LABELS,
  commissionsWord,
  dayLabel,
  monthLabel,
  statementPeriodLabel,
  toCents,
  warsawToday,
  type CommissionPeriod,
  type CommissionStatement,
  type CommissionStatementBreakdown,
  type CommissionStatementRates,
} from '@/lib/CRM/events/commissionStatements';

/*
 * Części rozliczeń prowizji (u498) dla `CommissionSettlementsPanel`: okres listy, wyliczenie (podgląd i zapisane rozliczenie)
 * i karta zapisanego rozliczenia. Opis: docs/commission-statements.md.
 */

const money = (cents: number) => formatCommissionMoney(cents / 100);
const chipClass = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs transition-colors';

/** Okres listy: wszystkie, miesiąc (z miesięcy eventów na liście) albo wszystkie do dnia. */
export function CommissionPeriodBar({ period, months, onChange }: {
  period: CommissionPeriod;
  months: string[];
  onChange: (period: CommissionPeriod) => void;
}) {
  const [untilValid, setUntilValid] = useState(true);
  const month = period.kind === 'month' ? period.month : months[0] ?? warsawToday().slice(0, 7);
  const until = period.kind === 'until' ? period.date : warsawToday();
  const option = (kind: CommissionPeriod['kind'], label: string, next: CommissionPeriod) => (
    <button type="button" aria-pressed={period.kind === kind} onClick={() => onChange(next)}
      className={`${chipClass} ${period.kind === kind ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'bg-white/5 text-white/55 hover:bg-white/10'}`}>{label}</button>
  );
  return <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Okres listy prowizji">
    <span className="flex items-center gap-1.5 pb-2 text-xs text-white/45"><CalendarRange className="h-4 w-4" />Okres</span>
    {option('all', 'Wszystkie', { kind: 'all' })}
    {option('month', 'Miesiąc', { kind: 'month', month })}
    {option('until', 'Nierozliczone do dnia', { kind: 'until', date: until })}
    {period.kind === 'month' && <select aria-label="Miesiąc" value={period.month} onChange={(event) => onChange({ kind: 'month', month: event.target.value })}
      className="rounded-lg border border-white/10 bg-[var(--brand-burgundy-950,#200711)] px-3 py-2 text-xs text-[#e5e4e2] outline-none focus:border-white/20">
      {months.map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}
    </select>}
    {period.kind === 'until' && <div className="w-44">
      <SellerDatePicker label="Do dnia (data eventu)" value={period.date} onValidityChange={setUntilValid}
        onChange={(value) => { if (value) onChange({ kind: 'until', date: value }); }} />
      {!untilValid && <span className="mt-1 block text-[11px] text-rose-200">Wpisz datę DD.MM.RRRR.</span>}
    </div>}
  </div>;
}

/** Wyliczenie rozliczenia: prowizje, potrącenia, kwota i — według sposobu — brutto/netto albo CIT i dywidenda. */
export function CommissionStatementBreakdownList({ breakdown, commissionsCents, offsetCents, rates, estimate = false }: {
  breakdown: CommissionStatementBreakdown;
  commissionsCents: number;
  offsetCents: number;
  /** Stawki składek i PIT (podgląd — z ustawień, zapisane rozliczenie — z rozliczenia). */
  rates: Partial<CommissionStatementRates>;
  /** Podgląd przed zapisem (potrącenia liczy ostatecznie baza). */
  estimate?: boolean;
}) {
  const b = breakdown;
  const rate = (value: number | null | undefined) => (value == null ? '' : ` (${formatPercent(value)})`);
  const row = (label: string, cents: number | null, tone: 'plain' | 'minus' | 'strong' | 'muted' = 'plain', sign = '') => cents == null ? null : (
    <div className={`flex items-baseline justify-between gap-4 ${tone === 'strong' ? 'border-t border-white/10 pt-1.5 text-sm font-semibold text-[#e5e4e2]' : tone === 'muted' ? 'text-white/40' : 'text-white/65'}`}>
      <dt>{label}</dt>
      <dd className={`whitespace-nowrap tabular-nums ${tone === 'minus' ? 'text-rose-200/90' : ''}`}>{sign}{money(cents)}</dd>
    </div>
  );
  const payout = <div className="flex items-baseline justify-between gap-4 rounded-lg bg-[#d3bb73]/10 px-3 py-2">
    <dt className="text-sm text-[#d3bb73]">{b.method === 'payroll' ? 'Na konto (szacunek netto)' : b.method === 'cash_dividend' ? 'Na rękę' : 'Do wypłaty'}</dt>
    <dd className="whitespace-nowrap text-lg font-semibold tabular-nums text-[#d3bb73]">{money(b.payoutCents)}</dd>
  </div>;
  return <dl className="space-y-1.5 text-xs">
    {row('Prowizje (nasze netto)', commissionsCents)}
    {offsetCents > 0 && row(estimate ? 'Potrącenia nadpłat (szacunek)' : 'Potrącenia nadpłat', offsetCents, 'minus', '−')}
    {offsetCents > 0 && row('Kwota rozliczenia', b.amountCents, 'strong')}
    {b.method === 'payroll' && <>
      {row('Brutto pracownika (= nasze netto)', b.grossCents, offsetCents > 0 ? 'plain' : 'strong')}
      {row(`Składki społeczne pracownika${rate(rates.employee_social_rate)}`, b.employeeSocialCents, 'minus', '−')}
      {row(`Składka zdrowotna${rate(rates.health_rate)}`, b.healthCents, 'minus', '−')}
      {row(`Zaliczka PIT${rate(rates.pit_rate)}`, b.pitCents, 'minus', '−')}
      {payout}
      {row(`Składki pracodawcy${rate(rates.employer_social_rate)}`, b.employerSocialCents, 'muted', '+')}
      {row('Koszt firmy (brutto + składki pracodawcy)', b.employerCostCents, 'muted')}
    </>}
    {b.method === 'cash_dividend' && <>
      {row(`CIT${rate(b.citRate)}`, b.citCents, 'minus', '−')}
      {row('Dywidenda (po CIT)', b.citCents == null ? null : b.amountCents - b.citCents)}
      {row(`Podatek od dywidendy${rate(b.dividendRate)}`, b.dividendTaxCents, 'minus', '−')}
      {payout}
    </>}
    {(b.method === 'invoice' || b.method === 'other') && payout}
  </dl>;
}

/** Wyliczenie zapisanego rozliczenia (kwoty z bazy). */
export function storedStatementBreakdown(statement: CommissionStatement): CommissionStatementBreakdown {
  const cents = (value: number | null) => (value == null ? null : toCents(value));
  return {
    method: statement.method,
    amountCents: toCents(statement.amount),
    grossCents: cents(statement.gross_amount),
    employeeSocialCents: cents(statement.employee_social_amount),
    healthCents: cents(statement.health_amount),
    pitCents: cents(statement.pit_amount),
    employerSocialCents: cents(statement.employer_social_amount),
    employerCostCents: cents(statement.employer_cost_amount),
    citRate: statement.cit_rate,
    citCents: cents(statement.cit_amount),
    dividendRate: statement.dividend_rate,
    dividendTaxCents: cents(statement.dividend_tax_amount),
    payoutCents: toCents(statement.payout_amount),
  };
}

/** Zapisane rozliczenie: data, opis, sposób, kwota dla osoby; rozwinięcie — wyliczenie i rozliczone eventy. */
export function CommissionStatementCard({ statement, open, onToggle, linkEvents }: {
  statement: CommissionStatement;
  open: boolean;
  onToggle: () => void;
  /** CRM — nazwy eventów prowadzą do eventu. */
  linkEvents: boolean;
}) {
  const breakdown = storedStatementBreakdown(statement);
  const period = statementPeriodLabel(statement.period_from, statement.period_to);
  const payoutLabel = statement.method === 'payroll' ? 'na konto ≈' : statement.method === 'cash_dividend' ? 'na rękę' : 'do wypłaty';
  const events = new Map<string, { name: string; date: string | null; eventId: string | null; paid: number; offset: number }>();
  for (const item of statement.items) {
    const entry = events.get(item.commission_id) ?? { name: item.event_name || 'Event', date: item.event_date, eventId: item.event_id, paid: 0, offset: 0 };
    if (item.kind === 'offset') entry.offset += toCents(item.amount); else entry.paid += toCents(item.amount);
    events.set(item.commission_id, entry);
  }
  const panelId = `commission-statement-${statement.id}`;
  return <article className="rounded-xl bg-white/[0.035]">
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId}
      className="flex w-full flex-wrap items-start justify-between gap-3 p-4 text-left">
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-sm font-medium text-[#e5e4e2]"><ReceiptText className="h-4 w-4 shrink-0 text-[#d3bb73]" />
          {dayLabel(statement.payment_date)} · {statement.reference || 'Rozliczenie prowizji'}</span>
        <span className="mt-1 block text-xs text-white/45">{[COMMISSION_STATEMENT_METHOD_LABELS[statement.method], period, statement.company_name,
          `${events.size} ${commissionsWord(events.size)}`].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="flex items-center gap-3">
        <span className="text-right">
          <span className="block text-sm font-semibold tabular-nums text-[#d3bb73]">{money(breakdown.payoutCents)}</span>
          <span className="block text-[10px] text-white/45">{payoutLabel} · z {money(breakdown.amountCents)}</span>
        </span>
        <ChevronDown className={`h-4 w-4 text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </span>
    </button>
    {open && <div id={panelId} className="grid gap-5 border-t border-white/5 p-4 lg:grid-cols-2">
      <CommissionStatementBreakdownList breakdown={breakdown} commissionsCents={toCents(statement.commissions_amount)}
        offsetCents={toCents(statement.offset_amount)} rates={statement.rates} />
      <div className="space-y-2 text-xs">
        <p className="text-[10px] uppercase tracking-wide text-white/40">Rozliczone eventy</p>
        <ul className="space-y-1.5">{[...events.entries()].map(([id, entry]) => <li key={id} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 text-white/70">{linkEvents && entry.eventId
            ? <Link href={`/crm/events/${entry.eventId}?tab=summary`} className="hover:text-[#d3bb73] hover:underline">{entry.name}</Link> : entry.name}
            {entry.date && <span className="text-white/40"> · {dayLabel(entry.date)}</span>}</span>
          <span className="whitespace-nowrap text-right tabular-nums text-white/70">{money(entry.paid)}
            {entry.offset > 0 && <span className="block text-[10px] text-white/40">potrącono {money(entry.offset)}</span>}</span>
        </li>)}</ul>
        {statement.method === 'payroll' && <p className="pt-1 text-[11px] leading-4 text-white/40">Netto to szacunek jak premia do pensji (ulga i koszty uzyskania w pensji). Dokładną kwotę liczy lista płac.</p>}
        {statement.note && <p className="whitespace-pre-wrap break-words pt-1 text-white/55">{statement.note}</p>}
        <p className="pt-1 text-white/35">Rozliczył(a): {statement.created_by_name || '—'}{statement.created_at ? ` · ${new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(new Date(statement.created_at))}` : ''}</p>
      </div>
    </div>}
  </article>;
}
