'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Banknote, Check, ListChecks, Loader2, RefreshCw, Scissors, Search, X } from 'lucide-react';
import SellerDatePicker from '@/app/(public)/seller/_components/SellerDatePicker';
import CommissionEarningsChart from './CommissionEarningsChart';
import { CommissionPeriodBar, CommissionStatementBreakdownList, CommissionStatementCard } from './CommissionStatementParts';
import { buildCommissionSettlementStats } from '@/lib/CRM/events/commissionSettlementStats';
import { AUTOMATIC_COMMISSION_HINT, isAutomaticCommission, type CommissionSettlement, type CommissionSettlementsResponse, type CommissionSettlementAccountType } from '@/lib/CRM/events/commissionSettlements';
import { COMMISSION_ENTRY_KIND_LABELS, COMMISSION_SOURCE_LABELS, formatPercent } from '@/lib/events/settlement/eventSettlement';
import { supabase } from '@/lib/supabase/browser';
import { commissionPaymentLabels, commissionStatusLabels, formatCommissionMoney } from '@/lib/CRM/events/eventCommission';
import {
  COMMISSION_STATEMENT_METHODS,
  DEFAULT_COMMISSION_STATEMENT_RATES,
  commissionPeriodLabel,
  commissionPeriodRange,
  commissionStatementBreakdown,
  commissionsWord,
  defaultStatementReference,
  inCommissionPeriod,
  parseCommissionStatement,
  parseStatementRate,
  warsawDay,
  warsawToday,
  type CommissionPeriod,
  type CommissionStatementMethod,
} from '@/lib/CRM/events/commissionStatements';

type Props = { mode: 'crm' | 'seller'; accountType?: CommissionSettlementAccountType; accountId?: string };
type ListView = 'open' | 'all' | 'history' | 'statements';
type PaymentDraft = { commissionId: string; amount: number; paymentDate: string; reference: string; note: string; idempotencyKey: string };
const fieldClass = 'w-full rounded-lg border border-white/10 bg-[var(--brand-burgundy-950,#200711)] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none placeholder:text-white/30 focus:border-white/20';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-[#d3bb73] transition-colors hover:bg-white/10 disabled:opacity-40';
const money = (amount: number) => formatCommissionMoney(Number(amount || 0));
// Daty eventów z bazy są znacznikami czasu — dzień w Polsce (ten sam w okresach listy i w rozliczeniu).
const dateLabel = (value: string | null) => {
  const day = warsawDay(value);
  return day ? day.split('-').reverse().join('.') : 'Data nie została zapisana';
};
const today = () => warsawToday();
const cents = (value: number) => Math.round(Number(value || 0) * 100);
const rateText = (value: number) => String(Math.round(value * 100) / 100).replace('.', ',');
/** Prowizja do rozliczenia: zatwierdzona, z kwotą do wypłaty, nie potrącenie, z ustaloną podstawą. */
const settleable = (row: CommissionSettlement) => row.can_manage && row.status === 'approved' && row.entry_kind !== 'deduction'
  && !row.automatic_waiting_for_offer && cents(Number(row.remaining_amount)) > 0;
/** Kolejność rozliczenia (jak w bazie): od najstarszego eventu. */
const byEventDate = (a: CommissionSettlement, b: CommissionSettlement) => (a.event_date || '\uffff').localeCompare(b.event_date || '\uffff')
  || (a.created_at || '').localeCompare(b.created_at || '') || a.id.localeCompare(b.id);
const amountFromText = (value: string): number | null => {
  const text = value.replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const parsed = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed / 100 : null;
};

export default function CommissionSettlementsPanel(props: Props) {
  return <SettlementsWorkspace key={`${props.mode}:${props.accountType || ''}:${props.accountId || ''}`} {...props} />;
}

function SettlementsWorkspace({ mode, accountType, accountId }: Props) {
  const pendingStorageKey = `commission-payment-pending:${mode}:${accountType || ''}:${accountId || ''}`;
  const [data, setData] = useState<CommissionSettlementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [brand, setBrand] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<ListView>('open');
  const [period, setPeriod] = useState<CommissionPeriod>({ kind: 'all' });
  // Rozliczenie zaznaczonych prowizji (u498): jeden zapis — potrącenia, wypłaty i zestawienie z wyliczeniem.
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [statementOpen, setStatementOpen] = useState(false);
  const [method, setMethod] = useState<CommissionStatementMethod>('payroll');
  const [citText, setCitText] = useState('');
  const [dividendText, setDividendText] = useState('');
  const [statementDate, setStatementDate] = useState(today);
  const [statementDateValid, setStatementDateValid] = useState(true);
  const [statementReference, setStatementReference] = useState('');
  const [statementNote, setStatementNote] = useState('');
  const [applyDeductions, setApplyDeductions] = useState(true);
  const [statementConfirmed, setStatementConfirmed] = useState(false);
  const [statementError, setStatementError] = useState('');
  const [statementUncertain, setStatementUncertain] = useState(false);
  const [openedStatement, setOpenedStatement] = useState('');
  const pendingStatement = useRef<Record<string, unknown> | null>(null);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [dateValid, setDateValid] = useState(true);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  // Potrącenie nadpłaty z innej prowizji tej samej osoby (settle_commission_deduction). Klucz operacji jest stały do zamknięcia formularza.
  const [deductionId, setDeductionId] = useState('');
  const [deductionTarget, setDeductionTarget] = useState('');
  const [deductionKey, setDeductionKey] = useState('');
  const [deductionError, setDeductionError] = useState('');
  const pendingPayment = useRef<PaymentDraft | null>(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ mode });
      if (mode === 'crm') {
        if (!accountType || !accountId) throw new Error('Brak wskazanego konta rozliczeń.');
        params.set('accountType', accountType);
        params.set('accountId', accountId);
      }
      const response = await fetch(`/bridge/commissions/settlements?${params}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.commissions)) throw new Error(result.error || 'Nie udało się wczytać rozliczeń.');
      if (request === sequence.current) setData(result as CommissionSettlementsResponse);
      return result as CommissionSettlementsResponse;
    } catch (failure) {
      if (request === sequence.current) {
        setData(null);
        setError(failure instanceof Error ? failure.message : 'Nie udało się wczytać rozliczeń.');
      }
      return null;
    } finally { if (request === sequence.current) setLoading(false); }
  }, [mode, accountType, accountId]);

  useEffect(() => {
    if (mode === 'crm') {
      try {
        const stored = sessionStorage.getItem(pendingStorageKey);
        if (stored) {
          const draft = JSON.parse(stored) as PaymentDraft;
          if (typeof draft.commissionId === 'string' && typeof draft.idempotencyKey === 'string' && Number.isFinite(draft.amount) && draft.amount > 0 && typeof draft.paymentDate === 'string') {
            pendingPayment.current = draft;
            setSelectedId(draft.commissionId);
            setAmount(draft.amount.toFixed(2).replace('.', ','));
            setPaymentDate(draft.paymentDate);
            setReference(draft.reference || '');
            setNote(draft.note || '');
            setConfirmed(true);
            setUncertain(true);
          }
        }
      } catch { /* A retry is never sent automatically on page load. */ }
    }
    void load();
    return () => { sequence.current += 1; };
  }, [load, mode, pendingStorageKey]);
  useEffect(() => { setPage(1); }, [query, brand, view, period]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!busy && !uncertain && !statementUncertain) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [busy, uncertain, statementUncertain]);

  const rows = data?.commissions || [];
  const brands = useMemo(() => {
    const result = new Map<string, string>();
    for (const row of rows) if (row.my_company_id) result.set(row.my_company_id, row.company_name || 'Marka bez nazwy');
    return [...result.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pl'));
  }, [rows]);
  const brandRows = useMemo(() => rows.filter(row => !brand || row.my_company_id === brand), [rows, brand]);
  const stats = useMemo(() => buildCommissionSettlementStats(brandRows), [brandRows]);
  const normalizedQuery = query.trim().toLocaleLowerCase('pl-PL');
  const matches = (row: CommissionSettlement) => !normalizedQuery || [row.event_name, row.beneficiary_name, row.company_name, dateLabel(row.event_date)].join(' ').toLocaleLowerCase('pl-PL').includes(normalizedQuery);
  // Okres listy: dzień eventu (naliczenia), dzień wypłaty (historia), dzień rozliczenia (rozliczenia).
  const periodRows = brandRows.filter(row => inCommissionPeriod(warsawDay(row.event_date), period));
  const filteredRows = periodRows.filter(row => matches(row) && (view !== 'open' || (row.status !== 'cancelled' && row.status !== 'paid' && (row.automatic_waiting_for_offer || Number(row.remaining_amount) > 0 || Number(row.to_offset ?? 0) > 0))));
  const payments = brandRows.flatMap(row => row.payments.map(payment => ({ row, payment })))
    .filter(({ payment }) => inCommissionPeriod(payment.payment_date, period))
    .filter(({ row, payment }) => matches(row) || [payment.reference, payment.note].join(' ').toLocaleLowerCase('pl-PL').includes(normalizedQuery))
    .sort((a, b) => (b.payment.payment_date || '').localeCompare(a.payment.payment_date || '') || (b.payment.recorded_at || '').localeCompare(a.payment.recorded_at || '') || a.payment.id.localeCompare(b.payment.id));
  const statementData = data?.statements ?? null;
  const rates = statementData?.rates ?? DEFAULT_COMMISSION_STATEMENT_RATES;
  const statements = (statementData?.statements ?? [])
    .filter(item => (!brand || item.my_company_id === brand) && inCommissionPeriod(item.payment_date, period))
    .filter(item => !normalizedQuery || [item.reference, item.note, item.company_name, dateLabel(item.payment_date), ...item.items.map(entry => entry.event_name)]
      .join(' ').toLocaleLowerCase('pl-PL').includes(normalizedQuery));
  const months = useMemo(() => {
    const result = new Set<string>([warsawToday().slice(0, 7)]);
    for (const row of rows) { const day = warsawDay(row.event_date); if (day) result.add(day.slice(0, 7)); }
    return [...result].sort().reverse();
  }, [rows]);
  const count = view === 'history' ? payments.length : view === 'statements' ? statements.length : filteredRows.length;
  // Sumy okresu (bez anulowanych): naliczone i zatwierdzone, wypłacone, do rozliczenia teraz (po otwartych potrąceniach), prognoza.
  const periodTotals = (() => {
    let earned = 0; let paid = 0; let payable = 0; let planned = 0;
    for (const row of periodRows) {
      if (row.status === 'cancelled' || row.automatic_waiting_for_offer) continue;
      const sign = row.entry_kind === 'deduction' ? -1 : 1;
      if (row.status === 'planned') { planned += sign * cents(Number(row.amount)); continue; }
      earned += sign * cents(Number(row.amount));
      if (row.entry_kind !== 'deduction') { paid += cents(Number(row.paid_amount)); payable += cents(Number(row.remaining_amount)); }
      else if (row.status === 'approved') payable -= cents(Number(row.to_offset ?? 0));
    }
    return { earned, paid, payable, planned };
  })();
  // Zaznaczanie do rozliczenia: tylko w CRM, gdy baza ma rozliczenia, prowizje gotowe do wypłaty.
  const selecting = mode === 'crm' && Boolean(data?.canManage) && statementData !== null && (view === 'open' || view === 'all');
  const chosen = rows.filter(row => checked.has(row.id) && settleable(row)).sort(byEventDate);
  const chosenCents = chosen.reduce((sum, row) => sum + cents(Number(row.remaining_amount)), 0);
  const chosenCompanies = new Set(chosen.map(row => row.my_company_id || ''));
  const visibleSettleable = filteredRows.filter(settleable);
  const allVisibleChecked = visibleSettleable.length > 0 && visibleSettleable.every(row => checked.has(row.id));
  // Otwarte potrącenia tej samej marki — podgląd (ostatecznie liczy baza: ta sama osoba, sposób wypłaty albo event).
  const company = chosen[0]?.my_company_id ?? null;
  const openDeductions = rows.filter(row => row.can_manage && row.entry_kind === 'deduction' && row.status === 'approved'
    && cents(Number(row.to_offset ?? 0)) > 0 && (row.my_company_id ?? null) === company).sort(byEventDate);
  const offsetCents = (() => {
    if (!applyDeductions || !openDeductions.length) return 0;
    const left = new Map(chosen.map(row => [row.id, cents(Number(row.remaining_amount))]));
    let total = 0;
    for (const deduction of openDeductions) {
      let rest = cents(Number(deduction.to_offset ?? 0));
      for (const target of chosen) {
        if (rest <= 0) break;
        const targetLeft = left.get(target.id) || 0;
        if (targetLeft <= 0 || (target.payment_method !== deduction.payment_method && target.event_id !== deduction.event_id)) continue;
        const amount = Math.min(rest, targetLeft);
        rest -= amount;
        total += amount;
        left.set(target.id, targetLeft - amount);
      }
    }
    return total;
  })();
  const citRate = parseStatementRate(citText);
  const dividendRate = parseStatementRate(dividendText);
  const breakdown = commissionStatementBreakdown(chosenCents - offsetCents, method, rates, { citRate, dividendRate });
  const payrollAllowed = accountType === 'employee';
  const pages = Math.max(1, Math.ceil(count / 15));
  const currentPage = Math.min(page, pages);
  const selected = rows.find(row => row.id === selectedId);
  const deduction = rows.find(row => row.id === deductionId) || null;
  // Cel: zatwierdzona prowizja tej samej marki i sposobu wypłaty z kwotą do wypłaty. Baza potrąci mniejszą z kwot (może częściowo).
  const deductionTargets = deduction ? rows.filter(row => row.id !== deduction.id && row.can_manage && row.entry_kind !== 'deduction'
    && row.status === 'approved' && row.my_company_id === deduction.my_company_id && row.payment_method === deduction.payment_method
    && cents(Number(row.remaining_amount)) > 0) : [];

  const openPayment = (row: CommissionSettlement) => {
    if (busy || uncertain || statementUncertain || !row.can_manage || row.status !== 'approved' || row.entry_kind === 'deduction') return;
    setStatementOpen(false);
    setDeductionId('');
    pendingPayment.current = null;
    setSelectedId(row.id);
    setAmount(Number(row.remaining_amount).toFixed(2).replace('.', ','));
    setPaymentDate(today());
    setDateValid(true);
    setReference('');
    setNote('');
    setConfirmed(false);
    setFormError('');
    setNotice('');
  };
  const closePayment = () => {
    if (busy || uncertain) return;
    setSelectedId('');
    pendingPayment.current = null;
  };
  const openDeduction = (row: CommissionSettlement) => {
    if (busy || uncertain || statementUncertain || mode !== 'crm' || !row.can_manage || row.entry_kind !== 'deduction' || row.status !== 'approved' || Number(row.to_offset ?? 0) <= 0) return;
    setStatementOpen(false);
    setSelectedId('');
    pendingPayment.current = null;
    setDeductionId(row.id);
    setDeductionTarget('');
    setDeductionKey(crypto.randomUUID());
    setDeductionError('');
    setNotice('');
  };
  const settleDeduction = async () => {
    if (busy || !deduction || !deductionKey) return;
    if (!deductionTarget) { setDeductionError('Wybierz prowizję, z której potrącisz kwotę.'); return; }
    setBusy(true);
    setDeductionError('');
    try {
      const { data: result, error: rpcError } = await supabase.rpc('settle_commission_deduction', {
        p_deduction_id: deduction.id, p_target_id: deductionTarget, p_idempotency_key: deductionKey,
      });
      if (rpcError) {
        throw new Error(['PGRST202', '42883'].includes(rpcError.code || '')
          ? 'Potrącenia wymagają aktualizacji bazy danych.'
          : rpcError.message || 'Nie udało się zapisać potrącenia.');
      }
      setDeductionId('');
      setNotice(result?.duplicate
        ? 'To potrącenie było już zapisane — nie dodano duplikatu.'
        : `Potrącono ${money(Number(result?.amount ?? 0))} — zapis w rejestrze obu prowizji, bez przelewu.`);
      window.dispatchEvent(new Event('commission-settlements-changed'));
      await load();
    } catch (failure) {
      // Ponowienie użyje tego samego klucza operacji — baza nie zapisze potrącenia drugi raz.
      setDeductionError(failure instanceof Error ? failure.message : 'Nie udało się zapisać potrącenia.');
    } finally { setBusy(false); }
  };
  const approve = async (row: CommissionSettlement) => {
    // Wpisy z podsumowania stają się „do wypłaty” dopiero po zatwierdzeniu podsumowania wydarzenia.
    if (busy || uncertain || mode !== 'crm' || !row.can_manage || row.status !== 'planned' || row.automatic_waiting_for_offer || isAutomaticCommission(row)) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/bridge/commissions/settlements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', commissionId: row.id, expectedAmount: Number(row.amount) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nie udało się zatwierdzić prowizji.');
      setNotice('Prowizja zatwierdzona. Wypłatę zapisz dopiero po jej faktycznym wykonaniu.');
      await load();
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : 'Nie udało się zatwierdzić prowizji. Odśwież jej status przed ponowieniem.');
    } finally { setBusy(false); }
  };
  const savePayment = async () => {
    if (busy || mode !== 'crm') return;
    let payload = pendingPayment.current;
    if (!payload) {
      const value = amountFromText(amount);
      if (!selected?.can_manage || selected.status !== 'approved' || selected.automatic_waiting_for_offer || selected.entry_kind === 'deduction') { setFormError('Ta prowizja nie jest gotowa do rozliczenia. Odśwież dane.'); return; }
      if (value === null || cents(value) > cents(Number(selected.remaining_amount))) { setFormError('Podaj dodatnią kwotę nie większą niż pozostałe saldo, z maksymalnie dwoma miejscami po przecinku.'); return; }
      if (!dateValid || !paymentDate || paymentDate > today()) { setFormError('Wpisz prawidłową datę wykonanej wypłaty, nie późniejszą niż dzisiaj.'); return; }
      if (!confirmed) { setFormError('Potwierdź, że ta wypłata została już wykonana.'); return; }
      payload = { commissionId: selected.id, amount: value, paymentDate, reference: reference.trim(), note: note.trim(), idempotencyKey: crypto.randomUUID() };
      try { sessionStorage.setItem(pendingStorageKey, JSON.stringify(payload)); }
      catch { setFormError('Nie udało się zachować identyfikatora operacji w tej karcie. Zapis nie został wysłany — sprawdź dostępność pamięci przeglądarki.'); return; }
      pendingPayment.current = payload;
    }
    setBusy(true);
    setFormError('');
    let outcomeKnown = false;
    try {
      const response = await fetch('/bridge/commissions/settlements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        // Server errors can occur after a commit. Keep exactly the same request for a safe retry.
        if (response.status < 500 && result.error) {
          outcomeKnown = true;
          try { sessionStorage.removeItem(pendingStorageKey); } catch { /* Repeating the stored key remains idempotent. */ }
          pendingPayment.current = null;
          setUncertain(false);
        }
        throw new Error(result.error || 'Nie udało się potwierdzić zapisu wypłaty.');
      }
      if (!result.ok) throw new Error('Brak potwierdzenia zapisu wypłaty.');
      outcomeKnown = true;
      try { sessionStorage.removeItem(pendingStorageKey); } catch { /* Repeating the stored key remains idempotent. */ }
      pendingPayment.current = null;
      setUncertain(false);
      setSelectedId('');
      setNotice(result.duplicate ? 'Ta wypłata była już zapisana — nie dodano duplikatu.' : 'Wypłata zapisana. Saldo zostało pomniejszone, historia pozostaje dostępna.');
      window.dispatchEvent(new Event('commission-settlements-changed'));
      await load();
    } catch (failure) {
      if (!outcomeKnown) setUncertain(true);
      setFormError(failure instanceof Error ? failure.message : 'Nie udało się potwierdzić zapisu.');
    } finally { setBusy(false); }
  };

  const changePeriod = (next: CommissionPeriod) => {
    if (busy || statementUncertain) return;
    setPeriod(next);
    setChecked(new Set());
    setStatementOpen(false);
  };
  const toggleChecked = (row: CommissionSettlement) => {
    if (busy || statementOpen || !settleable(row)) return;
    setChecked(current => {
      const next = new Set(current);
      if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
      return next;
    });
  };
  const toggleAllVisible = () => {
    if (busy || statementOpen) return;
    setChecked(allVisibleChecked ? new Set() : new Set(visibleSettleable.map(row => row.id)));
  };
  const openStatement = () => {
    if (busy || uncertain || statementUncertain || !chosen.length) return;
    if (chosenCompanies.size > 1) { setNotice('Jedno rozliczenie obejmuje prowizje jednej marki — zaznacz prowizje jednej marki albo wybierz markę.'); return; }
    const methods = new Set(chosen.map(row => row.payment_method));
    const only = methods.size === 1 ? [...methods][0] : null;
    setMethod(only === 'cash_dividend' ? 'cash_dividend' : only === 'invoice' ? 'invoice' : payrollAllowed ? 'payroll' : 'other');
    setCitText(rateText(rates.cit_rate));
    setDividendText(rateText(rates.dividend_rate));
    setStatementDate(today());
    setStatementDateValid(true);
    setStatementReference(defaultStatementReference(period, today()));
    setStatementNote('');
    setApplyDeductions(true);
    setStatementConfirmed(false);
    setStatementError('');
    pendingStatement.current = null;
    setSelectedId('');
    setDeductionId('');
    setNotice('');
    setStatementOpen(true);
  };
  const closeStatement = () => {
    if (busy || statementUncertain) return;
    setStatementOpen(false);
    pendingStatement.current = null;
  };
  const saveStatement = async () => {
    if (busy || mode !== 'crm' || !accountType || !accountId) return;
    let payload = pendingStatement.current;
    if (!payload) {
      if (!chosen.length) { setStatementError('Zaznacz prowizje do rozliczenia.'); return; }
      if (chosenCompanies.size > 1) { setStatementError('Jedno rozliczenie obejmuje prowizje jednej marki.'); return; }
      if (method === 'payroll' && !payrollAllowed) { setStatementError('Rozliczenie z wynagrodzeniem dotyczy pracownika.'); return; }
      if (method === 'cash_dividend' && (citRate === null || dividendRate === null)) { setStatementError('Wpisz stawki CIT i podatku od dywidendy (0–99,99%).'); return; }
      if (!statementDateValid || !statementDate || statementDate > today()) { setStatementError('Wpisz prawidłową datę rozliczenia, nie późniejszą niż dzisiaj.'); return; }
      if (breakdown.amountCents <= 0) { setStatementError('Po potrąceniach nie zostaje nic do wypłaty.'); return; }
      if (!statementConfirmed) { setStatementError('Potwierdź rozliczenie.'); return; }
      const range = commissionPeriodRange(period);
      payload = {
        statementId: crypto.randomUUID(), accountType, accountId, commissionIds: chosen.map(row => row.id), method,
        paymentDate: statementDate, periodFrom: range.from, periodTo: range.to,
        reference: statementReference.trim(), note: statementNote.trim(),
        citRate: method === 'cash_dividend' ? citRate : null, dividendRate: method === 'cash_dividend' ? dividendRate : null,
        applyDeductions: openDeductions.length > 0 && applyDeductions, expectedAmount: chosenCents / 100,
      };
      pendingStatement.current = payload;
    }
    setBusy(true);
    setStatementError('');
    let outcomeKnown = false;
    try {
      const response = await fetch('/bridge/commissions/statements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        // Odrzucone przed zapisem (np. zmienione dane) — nic się nie zapisało, formularz zostaje do poprawy.
        if (response.status < 500 && result.error) {
          outcomeKnown = true;
          pendingStatement.current = null;
          setStatementUncertain(false);
        }
        throw new Error(result.error || 'Nie udało się potwierdzić zapisu rozliczenia.');
      }
      const statement = parseCommissionStatement(result.statement);
      if (!result.ok || !statement) throw new Error('Brak potwierdzenia zapisu rozliczenia.');
      outcomeKnown = true;
      pendingStatement.current = null;
      setStatementUncertain(false);
      setStatementOpen(false);
      setChecked(new Set());
      const items = new Set(statement.items.map(item => item.commission_id)).size;
      const payout = statement.method === 'payroll' ? `na konto ≈ ${money(statement.payout_amount)}` : statement.method === 'cash_dividend'
        ? `na rękę ${money(statement.payout_amount)}` : `do wypłaty ${money(statement.payout_amount)}`;
      setNotice(result.duplicate ? 'To rozliczenie było już zapisane — nie zapisano go drugi raz.'
        : `Rozliczono ${items} ${commissionsWord(items)}: ${money(statement.amount)} (${payout}). Prowizje są oznaczone jako wypłacone.`);
      setView('statements');
      setOpenedStatement(statement.id);
      window.dispatchEvent(new Event('commission-settlements-changed'));
      await load();
    } catch (failure) {
      if (!outcomeKnown) setStatementUncertain(true);
      setStatementError(failure instanceof Error ? failure.message : 'Nie udało się potwierdzić zapisu rozliczenia.');
    } finally { setBusy(false); }
  };

  return <section className="space-y-5 text-[#e5e4e2]">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-lg font-semibold"><Banknote className="h-5 w-5 text-[#d3bb73]" />Rozliczenia prowizji</h2>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-white/50">{mode === 'seller' ? 'Twoje naliczenia, zarejestrowane wypłaty i pozostałe saldo. Dane obejmują dostępne dla Ciebie marki.' : 'Zapisuj wykonane wypłaty w całości lub częściach. Ten rejestr nie wykonuje przelewów bankowych.'} Kwoty dotyczą wynagrodzenia osoby, nie kosztu podatkowego spółki.</p></div>
      <button type="button" disabled={busy || loading} onClick={() => void load()} className={buttonClass}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Odśwież</button>
    </header>
    {notice && <p role="status" className="rounded-lg bg-[#d3bb73]/10 p-3 text-sm text-[#d3bb73]">{notice}</p>}
    {error && <p role="alert" className="rounded-lg bg-rose-400/10 p-4 text-sm text-rose-200">{error} Saldo nie jest pokazywane jako zero — odśwież dane.</p>}
    {loading && !data && <p className="flex items-center gap-2 py-8 text-sm text-white/50"><Loader2 className="h-4 w-4 animate-spin" />Wczytuję rozliczenia…</p>}
    {statementUncertain && !statementOpen && <div role="alert" className="rounded-xl bg-amber-300/10 p-4 text-sm text-amber-200"><p>Odpowiedź na zapis rozliczenia jest niepewna. Nie rozliczaj tych prowizji ponownie jako nowego rozliczenia — ponowienie użyje tego samego identyfikatora i nie zapisze go drugi raz.</p><button type="button" disabled={busy} className={`${buttonClass} mt-3`} onClick={() => void saveStatement()}>{busy ? 'Sprawdzam…' : 'Ponów bezpiecznie zapis rozliczenia'}</button></div>}
    {uncertain && <div role="alert" className="rounded-xl bg-amber-300/10 p-4 text-sm text-amber-200"><p>Odpowiedź na zapis jest niepewna. Nie wpisuj tej wypłaty ponownie jako nowej i nie zamykaj strony. Ponowienie użyje tego samego identyfikatora i nie doda duplikatu.</p><button type="button" disabled={busy} className={`${buttonClass} mt-3`} onClick={() => void savePayment()}>{busy ? 'Sprawdzam…' : 'Ponów bezpiecznie zapis tej wypłaty'}</button></div>}
    {data && <>
      {brands.length > 1 && <label className="block max-w-xs text-xs text-white/55">Marka rozliczenia<select value={brand} onChange={event => setBrand(event.target.value)} className={`${fieldClass} mt-1.5`}><option value="">Wszystkie dostępne marki</option>{brands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
      <CommissionEarningsChart summary={stats} />
      <p className="text-xs leading-5 text-white/40">Podsumowanie obejmuje całą historię wybranej marki. Filtry listy nie zmieniają sum. Planowana prowizja nie jest jeszcze zatwierdzoną należnością do wypłaty.</p>
      {selected && mode === 'crm' && <form onSubmit={event => { event.preventDefault(); void savePayment(); }} className="rounded-xl bg-white/[0.045] p-5">
        <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Zapis wykonanej wypłaty</h3><p className="mt-1 text-sm text-[#d3bb73]">{selected.event_name || 'Event'} · {selected.beneficiary_name}</p><p className="mt-1 text-xs text-white/50">Naliczone: {money(Number(selected.amount))} · Wypłacone: {money(Number(selected.paid_amount))} · Pozostało: {money(Number(selected.remaining_amount))}</p></div><button type="button" aria-label="Zamknij formularz wypłaty" disabled={busy || uncertain} onClick={closePayment} className={buttonClass}><X className="h-4 w-4" /></button></div>
        <fieldset disabled={busy || uncertain} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="text-xs text-white/55">Kwota wypłacona (PLN)<input required inputMode="decimal" autoComplete="off" value={amount} onChange={event => setAmount(event.target.value)} className={`${fieldClass} mt-1.5`} /><span className="mt-1 block text-white/35">Może być mniejsza od pozostałego salda.</span></label>
          <SellerDatePicker value={paymentDate} onChange={setPaymentDate} onValidityChange={setDateValid} label="Data faktycznej wypłaty" />
          <label className="text-xs text-white/55">Numer przelewu / dokumentu (opcjonalnie)<input value={reference} maxLength={200} onChange={event => setReference(event.target.value)} className={`${fieldClass} mt-1.5`} placeholder="Np. numer referencyjny przelewu" /></label>
          <label className="text-xs text-white/55">Opis rozliczenia (opcjonalnie)<textarea value={note} maxLength={2000} onChange={event => setNote(event.target.value)} className={`${fieldClass} mt-1.5 resize-y`} rows={2} placeholder="Np. pierwsza część prowizji za realizację…" /><span className="mt-1 block text-white/35">Notatka wewnętrzna CRM.</span></label>
          <label className="flex items-start gap-2 text-xs leading-5 text-white/65 sm:col-span-2"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#d3bb73]" />Potwierdzam, że wskazana wypłata została wykonana. Zapisuję jej historię, nie zlecam przelewu.</label>
        </fieldset>
        {formError && <p role="alert" className="mt-3 text-sm text-rose-200">{formError}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy || uncertain} onClick={closePayment} className={buttonClass}>Anuluj</button><button type="submit" disabled={busy || uncertain || !confirmed} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2.5 text-sm font-medium text-[#211017] disabled:opacity-40">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Zapisz wykonaną wypłatę</button></div>
      </form>}
      {deduction && mode === 'crm' && <div className="rounded-xl bg-white/[0.045] p-5">
        <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Potrącenie z prowizji</h3><p className="mt-1 text-sm text-[#d3bb73]">{deduction.event_name || 'Event'} · {deduction.beneficiary_name}</p><p className="mt-1 text-xs text-white/50">Do potrącenia: {money(Number(deduction.to_offset ?? deduction.amount))}. Wybierz zatwierdzoną prowizję tej samej osoby, marki i sposobu wypłaty. Baza potrąci mniejszą z kwot — pozostałe potrącenie albo kwotę do wypłaty z wybranej prowizji. Zapis trafi do historii obu wpisów.</p></div><button type="button" aria-label="Zamknij formularz potrącenia" disabled={busy} onClick={() => setDeductionId('')} className={buttonClass}><X className="h-4 w-4" /></button></div>
        {deductionTargets.length === 0 ? <p className="text-sm text-white/55">Brak zatwierdzonej prowizji tej osoby (ta sama marka i sposób wypłaty) z kwotą do wypłaty. Potrącenie poczeka na kolejną prowizję.</p> : <fieldset disabled={busy} className="space-y-2"><legend className="sr-only">Prowizja do pomniejszenia</legend>{deductionTargets.map(row => <label key={row.id} className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg px-3 py-2 text-xs ${deductionTarget === row.id ? 'bg-[#d3bb73]/10' : 'bg-white/[0.03] hover:bg-white/[0.06]'}`}><span className="flex items-start gap-2"><input type="radio" name="deduction-target" value={row.id} checked={deductionTarget === row.id} onChange={() => { setDeductionTarget(row.id); setDeductionError(''); }} className="mt-0.5 accent-[#d3bb73]" /><span><span className="block text-[#e5e4e2]">{row.event_name || 'Event'}</span><span className="block text-white/45">{row.beneficiary_name}{row.event_date ? ` · ${dateLabel(row.event_date)}` : ''}</span></span></span><span className="whitespace-nowrap text-right text-[#d3bb73]">zostało {money(Number(row.remaining_amount))}</span></label>)}</fieldset>}
        {deductionError && <p role="alert" className="mt-3 text-sm text-rose-200">{deductionError}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={() => setDeductionId('')} className={buttonClass}>Anuluj</button><button type="button" disabled={busy || !deductionTarget} onClick={() => void settleDeduction()} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2.5 text-sm font-medium text-[#211017] disabled:opacity-40">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}Potrąć z wybranej prowizji</button></div>
      </div>}
      {statementOpen && mode === 'crm' && <form onSubmit={event => { event.preventDefault(); void saveStatement(); }} className="rounded-xl bg-white/[0.045] p-5">
        <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Rozliczenie prowizji</h3>
          <p className="mt-1 text-sm text-[#d3bb73]">{chosen.length} {commissionsWord(chosen.length)} · {money(chosenCents / 100)}{chosen[0]?.company_name ? ` · ${chosen[0].company_name}` : ''} · okres: {commissionPeriodLabel(period)}</p></div>
          <button type="button" aria-label="Zamknij rozliczenie" disabled={busy || statementUncertain} onClick={closeStatement} className={buttonClass}><X className="h-4 w-4" /></button></div>
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <fieldset disabled={busy || statementUncertain} className="min-w-0 space-y-4">
            <legend className="sr-only">Sposób i dane rozliczenia</legend>
            <div role="radiogroup" aria-label="Sposób rozliczenia" className="grid gap-2 sm:grid-cols-2">
              {COMMISSION_STATEMENT_METHODS.filter(item => !item.employeeOnly || payrollAllowed).map(item => <label key={item.id} className={`flex cursor-pointer items-start gap-2 rounded-lg px-3 py-2.5 text-xs ${method === item.id ? 'bg-[#d3bb73]/12 text-[#e5e4e2] ring-1 ring-[#d3bb73]/40' : 'bg-white/[0.03] text-white/65 hover:bg-white/[0.06]'}`}>
                <input type="radio" name="statement-method" value={item.id} checked={method === item.id} onChange={() => { setMethod(item.id); pendingStatement.current = null; }} className="mt-0.5 accent-[#d3bb73]" />
                <span><span className="block font-medium">{item.label}</span><span className="block text-white/45">{item.hint}</span></span>
              </label>)}
            </div>
            {method === 'cash_dividend' && <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs text-white/55">CIT (%)<input inputMode="decimal" value={citText} onChange={event => setCitText(event.target.value)} className={`${fieldClass} mt-1.5`} aria-invalid={citRate === null} /></label>
              <label className="text-xs text-white/55">Podatek od dywidendy (%)<input inputMode="decimal" value={dividendText} onChange={event => setDividendText(event.target.value)} className={`${fieldClass} mt-1.5`} aria-invalid={dividendRate === null} /></label>
            </div>}
            <div className="grid gap-4 sm:grid-cols-2">
              <SellerDatePicker value={statementDate} onChange={setStatementDate} onValidityChange={setStatementDateValid} label="Data rozliczenia (wypłaty)" />
              <label className="text-xs text-white/55">Opis rozliczenia<input value={statementReference} maxLength={200} onChange={event => setStatementReference(event.target.value)} className={`${fieldClass} mt-1.5`} placeholder="Np. Prowizje 11/2026" /></label>
            </div>
            <label className="block text-xs text-white/55">Notatka (opcjonalnie)<textarea value={statementNote} maxLength={2000} onChange={event => setStatementNote(event.target.value)} className={`${fieldClass} mt-1.5 resize-y`} rows={2} /></label>
            {openDeductions.length > 0 && <label className="flex items-start gap-2 text-xs leading-5 text-white/65"><input type="checkbox" checked={applyDeductions} onChange={event => setApplyDeductions(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#d3bb73]" />Najpierw potrąć otwarte nadpłaty tej osoby ({money(openDeductions.reduce((sum, row) => sum + cents(Number(row.to_offset ?? 0)), 0) / 100)})</label>}
            <label className="flex items-start gap-2 text-xs leading-5 text-white/65"><input type="checkbox" checked={statementConfirmed} onChange={event => setStatementConfirmed(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#d3bb73]" />Potwierdzam rozliczenie — zaznaczone prowizje zostaną oznaczone jako wypłacone z tą datą. Nie zlecam przelewu.</label>
          </fieldset>
          <div className="rounded-xl bg-black/15 p-4">
            <p className="mb-3 text-[10px] uppercase tracking-wide text-white/40">Wyliczenie</p>
            <CommissionStatementBreakdownList breakdown={breakdown} commissionsCents={chosenCents} offsetCents={offsetCents} rates={rates} estimate />
            {method === 'payroll' && <p className="mt-3 text-[11px] leading-4 text-white/40">Szacunek jak premia do pensji. Dokładną kwotę liczy lista płac.</p>}
          </div>
        </div>
        {statementError && <p role="alert" className="mt-3 text-sm text-rose-200">{statementError}</p>}
        {statementUncertain && <p role="alert" className="mt-3 text-sm text-amber-200">Odpowiedź jest niepewna — „Ponów bezpiecznie” sprawdzi zapis i nie rozliczy drugi raz.</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy || statementUncertain} onClick={closeStatement} className={buttonClass}>Anuluj</button>
          <button type="submit" disabled={busy || (!statementUncertain && (!statementConfirmed || breakdown.amountCents <= 0))} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2.5 text-sm font-medium text-[#211017] disabled:opacity-40">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{statementUncertain ? 'Ponów bezpiecznie' : 'Rozlicz i oznacz jako wypłacone'}</button></div>
      </form>}
      <CommissionPeriodBar period={period} months={months} onChange={changePeriod} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Widok rozliczeń" className="flex flex-wrap gap-2">{([{ id: 'open', label: 'Do rozliczenia' }, { id: 'all', label: 'Wszystkie naliczenia' }, { id: 'history', label: 'Historia wypłat' }, ...(statementData ? [{ id: 'statements', label: `Rozliczenia (${statementData.statements.length})` }] : [])] as { id: ListView; label: string }[]).map(item => <button type="button" key={item.id} onClick={() => setView(item.id)} aria-pressed={view === item.id} className={`${buttonClass} ${view === item.id ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'text-white/55'}`}>{item.label}</button>)}</nav>
        <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-white/35" /><input aria-label="Szukaj w rozliczeniach" value={query} onChange={event => setQuery(event.target.value)} placeholder={view === 'history' ? 'Event, opis lub numer wypłaty…' : view === 'statements' ? 'Opis rozliczenia lub event…' : 'Event lub beneficjent…'} className={`${fieldClass} pl-9`} /></div>
      </div>
      {period.kind !== 'all' && view !== 'history' && view !== 'statements' && <p className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-white/[0.025] px-4 py-2.5 text-xs text-white/55">
        <span>Okres: <span className="text-[#e5e4e2]">{commissionPeriodLabel(period)}</span> (data eventu)</span>
        <span>Naliczone: <span className="tabular-nums text-[#e5e4e2]">{money(periodTotals.earned / 100)}</span></span>
        <span>Wypłacone: <span className="tabular-nums text-emerald-300">{money(periodTotals.paid / 100)}</span></span>
        <span>Do rozliczenia: <span className="tabular-nums text-[#d3bb73]">{money(periodTotals.payable / 100)}</span></span>
        {periodTotals.planned !== 0 && <span>Planowane: <span className="tabular-nums text-white/70">{money(periodTotals.planned / 100)}</span></span>}
      </p>}
      {selecting && visibleSettleable.length > 0 && !statementOpen && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#d3bb73]/[0.07] px-4 py-3">
        <p className="text-xs text-white/65">{chosen.length ? <>Zaznaczono <span className="text-[#e5e4e2]">{chosen.length} {commissionsWord(chosen.length)}</span> · <span className="tabular-nums text-[#d3bb73]">{money(chosenCents / 100)}</span>{chosenCompanies.size > 1 && <span className="ml-2 text-rose-200">— różne marki, rozlicz osobno</span>}</> : `Do rozliczenia w tym widoku: ${visibleSettleable.length} ${commissionsWord(visibleSettleable.length)}. Zaznacz eventy, za które się rozliczacie.`}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={toggleAllVisible} className={buttonClass}><ListChecks className="h-4 w-4" />{allVisibleChecked ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}</button>
          <button type="button" disabled={busy || uncertain || statementUncertain || !chosen.length || chosenCompanies.size > 1} onClick={openStatement} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-3 py-2 text-xs font-medium text-[#211017] disabled:opacity-40"><Banknote className="h-4 w-4" />Rozlicz zaznaczone…</button>
        </div>
      </div>}
      {view === 'statements' ? <div className="space-y-2">{statements.slice((currentPage - 1) * 15, currentPage * 15).map(item => <CommissionStatementCard key={item.id} statement={item} linkEvents={mode === 'crm'}
        open={openedStatement === item.id} onToggle={() => setOpenedStatement(current => current === item.id ? '' : item.id)} />)}</div>
      : view === 'history' ? <div className="space-y-2">{payments.slice((currentPage - 1) * 15, currentPage * 15).map(({ row, payment }) => <article key={`${row.id}:${payment.id}`} className="rounded-xl bg-white/[0.035] p-4">
        <div className="flex flex-wrap justify-between gap-3"><div><p className="text-sm font-medium">{dateLabel(payment.payment_date)} · {row.event_name || 'Event'}</p><p className="mt-1 text-xs text-white/45">{row.beneficiary_name}{row.company_name ? ` · ${row.company_name}` : ''}</p></div><p className={`whitespace-nowrap text-right text-sm font-semibold ${payment.is_offset || payment.source === 'offset' ? 'text-white/60' : 'text-emerald-300'}`}>{money(Number(payment.amount))}{(payment.is_offset || payment.source === 'offset') && <span className="block text-[10px] font-normal text-white/45">potrącenie, bez przelewu</span>}</p></div>
        {payment.reference && <p className="mt-2 break-words text-xs text-white/60">Numer przelewu / dokumentu: {payment.reference}</p>}
        {mode === 'crm' && payment.note && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-white/55">{payment.note}</p>}
        {payment.source === 'legacy' && <p className="mt-2 text-xs text-amber-200/75">Historyczne oznaczenie „wypłacona”.{payment.payment_date ? ' Data pochodzi z wcześniejszego zapisu statusu, nie z potwierdzenia bankowego.' : ' Nie uzupełniamy brakującej daty domyślnie.'} Brak osobnego zapisu przelewu.</p>}
      </article>)}</div> : <div className="overflow-x-auto rounded-xl bg-white/[0.025]">
        <table className="w-full text-left text-xs"><thead className="bg-white/[0.035] text-[10px] uppercase tracking-wide text-white/40"><tr>{selecting && <th className="w-10 py-3 pl-4"><input type="checkbox" aria-label="Zaznacz wszystkie do rozliczenia" checked={allVisibleChecked} disabled={busy || statementOpen || !visibleSettleable.length} onChange={toggleAllVisible} className="h-4 w-4 accent-[#d3bb73]" /></th>}<th className="px-4 py-3 font-medium">Za co / kiedy</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 text-right font-medium">Naliczone</th><th className="px-3 py-3 text-right font-medium">Wypłacone</th><th className="px-3 py-3 text-right font-medium">Pozostało</th>{mode === 'crm' && <th className="px-4 py-3 text-right font-medium">Rozliczenie</th>}</tr></thead>
          <tbody className="divide-y divide-white/5">{filteredRows.slice((currentPage - 1) * 15, currentPage * 15).map(row => <tr key={row.id} className={checked.has(row.id) && settleable(row) ? 'bg-[#d3bb73]/[0.05]' : ''}>
            {selecting && <td className="py-3 pl-4 align-top">{settleable(row) ? <input type="checkbox" aria-label={`Rozlicz: ${row.event_name || 'Event'}`} checked={checked.has(row.id)} disabled={busy || statementOpen} onChange={() => toggleChecked(row)} className="h-4 w-4 accent-[#d3bb73]" /> : null}</td>}
            <td className="min-w-[190px] max-w-sm px-4 py-3"><p className="font-medium text-[#e5e4e2]">{mode === 'crm' ? <Link href={`/crm/events/${row.event_id}?tab=overview`} className="hover:text-[#d3bb73] hover:underline">{row.event_name || 'Event'}</Link> : row.event_name || 'Event'}</p><p className="mt-1 text-white/40">{row.event_date ? dateLabel(row.event_date) : 'Bez daty eventu'}{row.company_name ? ` · ${row.company_name}` : ''}</p><p className="mt-1 text-white/40">{row.beneficiary_name}</p><CommissionRowDetails row={row} mode={mode} />{row.due_date && <p className="mt-1 text-white/40">Termin rozliczenia: {dateLabel(row.due_date)}</p>}</td>
            <td className="px-3 py-3"><span className={`rounded-md px-2 py-1 ${row.entry_kind === 'deduction' && row.status === 'approved' ? 'bg-rose-400/10 text-rose-200' : row.status === 'paid' ? 'bg-emerald-300/10 text-emerald-300' : row.status === 'approved' ? 'bg-[#d3bb73]/10 text-[#d3bb73]' : 'bg-white/5 text-white/50'}`}>{row.entry_kind === 'deduction' ? (row.status === 'approved' ? 'Do potrącenia' : row.status === 'paid' ? 'Potrącone' : commissionStatusLabels[row.status]) : row.automatic_waiting_for_offer ? 'Oczekuje na podstawę' : Number(row.paid_amount) > 0 && row.status === 'approved' ? 'Częściowo wypłacona' : commissionStatusLabels[row.status]}</span><p className="mt-2 text-[10px] text-white/35">{commissionPaymentLabels[row.payment_method]}</p></td>
            <td className="whitespace-nowrap px-3 py-3 text-right">{row.automatic_waiting_for_offer ? 'Nieustalone' : `${row.entry_kind === 'deduction' ? '−' : ''}${money(Number(row.amount))}`}</td><td className="whitespace-nowrap px-3 py-3 text-right text-emerald-300">{row.entry_kind === 'deduction' ? <span className="text-white/55">potrącono {money(Number(row.offset_amount ?? row.paid_amount))}</span> : <>{money(Number(row.paid_amount))}{Number(row.offset_amount ?? 0) > 0 && <span className="block text-[10px] text-white/45">w tym potrącono {money(Number(row.offset_amount))}</span>}</>}</td><td className="whitespace-nowrap px-3 py-3 text-right text-[#d3bb73]">{row.automatic_waiting_for_offer ? '—' : row.entry_kind === 'deduction' ? (Number(row.to_offset ?? 0) > 0 ? <span className="text-rose-200">do potrącenia {money(Number(row.to_offset))}</span> : '—') : money(Number(row.remaining_amount))}</td>
            {mode === 'crm' && <td className="px-4 py-3 text-right"><CommissionRowAction row={row} disabled={busy || uncertain || statementUncertain || statementOpen || Boolean(selectedId) || Boolean(deductionId)} onApprove={() => void approve(row)} onPayout={() => openPayment(row)} onDeduct={() => openDeduction(row)} /></td>}
          </tr>)}</tbody></table>
      </div>}
      {count === 0 && <p className="rounded-lg bg-white/[0.02] px-4 py-8 text-center text-sm text-white/40">{normalizedQuery ? 'Brak wyników dla tego wyszukiwania.' : view === 'history' ? 'Brak zapisanych wypłat.' : view === 'statements' ? 'Brak rozliczeń w tym okresie.' : view === 'open' ? 'Brak nierozliczonych prowizji w tym zakresie.' : 'Brak naliczeń w tym zakresie.'}</p>}
      {pages > 1 && <div className="flex items-center justify-center gap-4 text-xs text-white/50"><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={buttonClass}>Poprzednie</button><span>{currentPage} / {pages} · {count} pozycji</span><button type="button" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)} className={buttonClass}>Następne</button></div>}
    </>}
  </section>;
}

/** Rodzaj wpisu, źródło, podstawa i stawka (pola z podsumowania wydarzenia; w portalu — tylko własne wiersze sprzedawcy). */
function CommissionRowDetails({ row, mode }: { row: CommissionSettlement; mode: 'crm' | 'seller' }) {
  const kind = row.entry_kind && row.entry_kind !== 'accrual' ? row.entry_kind : null;
  const source = row.automatic_source ? COMMISSION_SOURCE_LABELS[row.automatic_source] || null : null;
  const hasRate = !kind && row.rate != null && Number(row.rate) > 0 && row.base_amount != null;
  const automatic = isAutomaticCommission(row);
  if (!kind && !source && !row.base_description && !hasRate && !row.rate_reason && !(mode === 'crm' && automatic)) return null;
  return <div className="mt-1.5 space-y-0.5">
    {(kind || source) && <p className="flex flex-wrap gap-1.5">{kind && <span className={`rounded-md px-1.5 py-0.5 text-[10px] ${kind === 'deduction' ? 'bg-rose-400/15 text-rose-200' : 'bg-emerald-300/15 text-emerald-200'}`}>{COMMISSION_ENTRY_KIND_LABELS[kind]}</span>}{source && <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] text-white/55">{source}</span>}</p>}
    {row.base_description && <p className="text-white/55">{row.base_description}</p>}
    {hasRate && <p className="text-white/45">{formatPercent(Number(row.rate))} od {money(Number(row.base_amount))}{row.share_percent != null && Number(row.share_percent) !== 100 ? ` · udział ${formatPercent(Number(row.share_percent))}` : ''}</p>}
    {row.rate_reason && <p className="text-white/40">{row.rate_reason}</p>}
    {mode === 'crm' && automatic && <Link href={`/crm/events/${row.event_id}?tab=summary`} className="inline-block text-[#d3bb73] hover:underline">Wyliczenie: zakładka Podsumowanie</Link>}
  </div>;
}

/** Akcja wiersza: zatwierdzenie (tylko wpisy ręczne), wypłata (nigdy dla potrącenia), potrącenie z innej prowizji. */
function CommissionRowAction({ row, disabled, onApprove, onPayout, onDeduct }: {
  row: CommissionSettlement; disabled: boolean; onApprove: () => void; onPayout: () => void; onDeduct: () => void;
}) {
  if (row.entry_kind === 'deduction') {
    if (row.can_manage && row.status === 'approved' && Number(row.to_offset ?? 0) > 0) {
      return <button type="button" disabled={disabled} className={buttonClass} onClick={onDeduct}><Scissors className="h-3.5 w-3.5" />Potrąć z prowizji</button>;
    }
    return <span className="text-white/30">{row.status === 'paid' ? 'Potrącone' : '—'}</span>;
  }
  if (row.status === 'planned' && isAutomaticCommission(row)) {
    return <span className="ml-auto block max-w-[13rem] text-right text-[11px] leading-4 text-white/40">{AUTOMATIC_COMMISSION_HINT}</span>;
  }
  if (row.can_manage && !row.automatic_waiting_for_offer && Number(row.amount) > 0 && row.status === 'planned') {
    return <button type="button" disabled={disabled} className={buttonClass} onClick={onApprove}>Zatwierdź do wypłaty</button>;
  }
  if (row.can_manage && row.status === 'approved' && Number(row.remaining_amount) > 0) {
    return <button type="button" disabled={disabled} className={buttonClass} onClick={onPayout}>Zapisz wypłatę</button>;
  }
  return <span className="text-white/30">{row.automatic_waiting_for_offer ? 'Ustal podstawę w evencie' : row.status === 'paid' ? 'Rozliczona' : '—'}</span>;
}
