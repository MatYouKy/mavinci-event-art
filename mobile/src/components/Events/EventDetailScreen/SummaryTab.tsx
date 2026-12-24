import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { colors, spacing, borderRadius, typography, tone, glow, shade, withAlpha } from '../../../theme';
import { NoticeScope, SmallButton, type useNotice } from '../../Inquiries/InquiryKit';
import { useContentWidth } from '../../../hooks/useTabletLayout';
import {
  COMMISSION_ENTRY_KIND_LABELS,
  COMMISSION_PAYMENT_LABELS,
  COMMISSION_SOURCE_LABELS,
  COMMISSION_STATUS_LABELS,
  type CommissionStatus,
  type EventSettlement,
  SALES_SHARE_SOURCE_LABELS,
  SETTLEMENT_FIX_HINTS,
  SETTLEMENT_LINE_LOCK_TEXT,
  SETTLEMENT_LOCK_TEXT,
  SETTLEMENT_CASH_LABEL,
  SETTLEMENT_CATEGORY_HINTS,
  SETTLEMENT_CATEGORY_LABELS,
  SETTLEMENT_SOURCE_LABELS,
  SETTLEMENT_STATUS_LABELS,
  SETTLEMENT_TOTAL_ROWS,
  externalCommissionLabel,
  SETTLEMENT_VERSION_ACTION_LABELS,
  type SettlementCategory,
  type SettlementExternalCommission,
  type SettlementLine,
  type SettlementLock,
  type SettlementStatus,
  type SettlementTotals,
  formatPercent,
  formatPln,
  internalCommissionLabel,
  settlementLineCanEdit,
  settlementApprovedDirectly,
  settlementFixBlocker,
  settlementFixLines,
  settlementLineNeedsAction,
  settlementLineReturnNote,
  settlementLinesBySection,
  settlementMessageFix,
  settlementSelfApproval,
  settlementTotalValue,
  settlementCashInHandTotal,
} from '../../../lib/eventSettlement';
import {
  SETTLEMENT_DATABASE_UPDATE_MESSAGE,
  costInvoiceCandidateFromDocument,
  saveEventSettlement,
  type CostInvoiceCandidate,
  type SettlementRpc,
} from '../../../lib/eventSettlementApi';
import { takeSettlementDocument } from '../../../lib/settlementDocumentBridge';
import {
  SettlementAddSellerSheet,
  SettlementConfirmSheet,
  SettlementCostInvoiceSheet,
  SettlementManualLineSheet,
  SettlementNetSheet,
  SettlementNoteSheet,
  SettlementSellerRateSheet,
  SettlementSharesSheet,
  type SettlementConfirm,
  type SettlementRun,
} from './SettlementEditors';

/*
 * Zakładka „Podsumowanie” eventu (RPC get_event_settlement, obszar „kwoty”) — na tablecie i telefonie to samo co w CRM i na Macu:
 * pozycje przychodów i kosztów netto (wliczenie, rodzaj kosztu, kwota netto, potwierdzenie, notatka, przywrócenie wartości
 * automatycznych), pozycje dopisane ręcznie, faktury kosztowe (z wyszukiwaniem, „Pokaż więcej” i skanem dokumentu spoza KSeF),
 * sprzedawcy zewnętrzni (dodanie, stawka dla eventu, usunięcie), sprzedawca eventu (udziały), obieg: wysłanie, zatwierdzenie,
 * zwrot do poprawy, ponowne otwarcie. Wszystkie kwoty, braki i uprawnienia (can_edit, can_submit…) pochodzą z bazy; każdy
 * zapis to funkcja bazy, która zwraca pełne podsumowanie (aplikacja niczego nie przelicza). Na tablecie dwie kolumny 6 : 4:
 * pozycje | obieg, wynik i sprzedawca eventu. Okno ładowania i komunikaty — `notice` ekranu eventu.
 */

/** Stan zakładki prowadzony przez ekran wydarzenia (odczyt razem z resztą ekranu i po pociągnięciu w dół). */
export type EventSummaryState = {
  /** Ostatnie poprawnie odczytane podsumowanie (zostaje widoczne przy chwilowym błędzie odświeżenia). */
  data: EventSettlement | null;
  status: 'idle' | 'ready' | 'missing' | 'denied' | 'error';
  message: string | null;
  loading: boolean;
};

/** Okno ładowania i komunikaty ekranu eventu (`useNotice`). */
export type SummaryNotice = ReturnType<typeof useNotice>;

const ERROR_TEXT = tone('#ff9999');
const WARNING_TEXT = tone('#fbbf24');
const INFO_TEXT = tone('#93c5fd');

export const SETTLEMENT_STATUS_COLORS: Record<SettlementStatus, string> = {
  draft: colors.primary.gold,
  submitted: tone('#60a5fa'),
  approved: tone('#4ade80'),
};

export const COMMISSION_STATUS_COLORS: Record<CommissionStatus, string> = {
  planned: colors.text.secondary,
  approved: colors.primary.gold,
  paid: tone('#4ade80'),
  cancelled: colors.text.tertiary,
};

/** Suma sekcji z bazy (suma pozycji wliczonych). */
const SECTION_TOTAL: Record<SettlementCategory, keyof SettlementTotals> = {
  revenue: 'revenue_net',
  subcontractor: 'subcontractor_net',
  direct_cost: 'direct_cost_net',
  team: 'team_net',
  external_commission: 'external_commission_lines',
};
const COST_SWITCH: SettlementCategory[] = ['subcontractor', 'direct_cost'];
/** Po błędzie tych czynności dane mogły się zmienić w międzyczasie — odczyt od nowa. */
const WORKFLOW: SettlementRpc[] = [
  'submit_event_settlement', 'approve_event_settlement', 'approve_event_settlement_directly', 'return_event_settlement', 'reopen_event_settlement',
];

/** Objaśnienie wiersza wyniku (wartości i nazwy — SETTLEMENT_TOTAL_ROWS ze wspólnego pliku). */
function totalHint(keys: (keyof SettlementTotals)[], totals: SettlementTotals): string | null {
  if (keys.includes('profit_before_external')) return 'Przychód netto − wykonawcy − koszty bezpośrednie − ekipa − narzuty.';
  if (keys.includes('external_commission_auto')) {
    return totals.external_commission_auto > 0 ? 'Stawka sprzedawcy × zysk netto; wypłata gotówką z zysku razem z podatkiem.' : null;
  }
  if (keys.includes('profit_net')) return 'Od tej kwoty liczą się prowizje sprzedawców zewnętrznych i pracowników.';
  if (keys.includes('internal_commissions_cost')) {
    return totals.internal_commissions !== totals.internal_commissions_cost ? `Kwota dla pracowników: ${formatPln(totals.internal_commissions)}` : null;
  }
  return null;
}

export function formatSettlementDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return withTime
    ? date.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const joinMeta = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

function Banner({ icon, color, children }: { icon: React.ComponentProps<typeof Feather>['name']; color: string; children: ReactNode }) {
  return (
    <View style={[styles.banner, { backgroundColor: withAlpha(color, 0.12) }]} accessibilityRole="alert">
      <Feather name={icon} size={15} color={color} style={styles.bulletIcon} />
      <Text style={[styles.bulletText, { color }]}>{children}</Text>
    </View>
  );
}

/** Przychód, zysk netto i prowizje pracowników — w oknach wysłania i zatwierdzenia. */
function KeyTotals({ totals }: { totals: SettlementTotals }) {
  return (
    <View style={styles.keyTotals}>
      {([['Przychód netto', totals.revenue_net], ['Zysk netto', totals.profit_net], ['Prowizje pracowników', totals.internal_commissions]] as const).map(([label, value]) => (
        <View key={label} style={styles.keyTotal}>
          <Text style={styles.meta}>{label}</Text>
          <Text style={[styles.totalValue, label === 'Zysk netto' && styles.gold]}>{formatPln(value)}</Text>
        </View>
      ))}
    </View>
  );
}

export function SummaryTab({
  eventId,
  state,
  onReload,
  onUpdated,
  notice,
}: {
  eventId: string;
  state: EventSummaryState;
  /** Ponowny odczyt podsumowania z bazy. */
  onReload: () => void;
  /** Nowy stan po zapisie (wynik funkcji bazy). */
  onUpdated: (next: EventSettlement) => void;
  notice: SummaryNotice;
}) {
  const navigation = useNavigation<any>();
  const focused = useIsFocused();
  const wide = useContentWidth() >= 900;
  const [confirm, setConfirm] = useState<SettlementConfirm | null>(null);
  const [netLine, setNetLine] = useState<SettlementLine | null>(null);
  const [noteLine, setNoteLine] = useState<SettlementLine | null>(null);
  const [manual, setManual] = useState<SettlementLine | 'new' | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [preselected, setPreselected] = useState<CostInvoiceCandidate | null>(null);
  // Po pierwszym 42501 (brak dostępu do finansów eventu) przycisk „Dodaj fakturę kosztową” znika.
  const [invoiceForbidden, setInvoiceForbidden] = useState(false);
  const [addingSeller, setAddingSeller] = useState(false);
  const [rateFor, setRateFor] = useState<SettlementExternalCommission | null>(null);
  const [sharesOpen, setSharesOpen] = useState(false);
  // „Pokaż pozycje” przy komunikacie — pozycje, których dotyczy, rozwinięte pod nim (u520).
  const [openFix, setOpenFix] = useState<string | null>(null);
  const lock = useRef(false);
  const { data } = state;
  const canEditRef = useRef(false);
  canEditRef.current = data?.can_edit === true;

  useEffect(() => {
    setConfirm(null);
    setNetLine(null);
    setNoteLine(null);
    setManual(null);
    setInvoiceOpen(false);
    setPreselected(null);
    setInvoiceForbidden(false);
    setAddingSeller(false);
    setRateFor(null);
    setSharesOpen(false);
    setOpenFix(null);
  }, [eventId]);

  // Powrót ze skanera („Zeskanuj dokument spoza KSeF”) z nowym dokumentem — od razu przypisanie go do eventu.
  useEffect(() => {
    if (!focused) return;
    const documentId = takeSettlementDocument(eventId);
    if (!documentId) return;
    if (!canEditRef.current) {
      notice.notify('Dokument zapisany w Kosztach. Podsumowanie nie jest w wersji roboczej — przypiszesz go po ponownym otwarciu.');
      return;
    }
    let active = true;
    void (async () => {
      const candidate = await notice.run('Wczytuję zeskanowany dokument…', () => costInvoiceCandidateFromDocument(documentId));
      if (!active) return;
      if (!candidate) notice.notify('Dokument zapisany w Kosztach — znajdziesz go w „Dodaj fakturę kosztową” (szukaj po numerze albo kwocie).');
      setPreselected(candidate);
      setInvoiceOpen(true);
    })();
    return () => {
      active = false;
    };
    // `notice` zmienia się przy każdym renderze — wystarczy powrót na ekran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, eventId]);

  if (!data) {
    if (state.status === 'missing') {
      return (
        <View style={styles.notice} accessibilityRole="alert">
          <Feather name="database" size={16} color={colors.primary.gold} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noticeTitle}>{SETTLEMENT_DATABASE_UPDATE_MESSAGE}</Text>
            <Text style={styles.noticeText}>Podsumowanie eventu i prowizje będą dostępne po wdrożeniu migracji w bazie.</Text>
          </View>
        </View>
      );
    }
    if (state.status === 'denied') {
      return (
        <View style={styles.notice} accessibilityRole="alert">
          <Feather name="shield" size={16} color={colors.primary.gold} />
          <Text style={[styles.noticeText, { flex: 1 }]}>
            {state.message || 'Podsumowanie eventu widzi osoba z dostępem do kwot tego eventu.'}
          </Text>
        </View>
      );
    }
    if (state.status === 'error' && !state.loading) {
      return (
        <View style={styles.section}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {state.message || 'Nie udało się pobrać podsumowania eventu.'}
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={onReload}>
            <Text style={styles.link}>Spróbuj ponownie</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary.gold} />
      </View>
    );
  }

  const totals = data.totals;
  const canEdit = data.can_edit;
  const busy = Boolean(notice.busy);
  const statusColor = SETTLEMENT_STATUS_COLORS[data.status];
  const warnings = data.clawback
    ? data.warnings.filter((warning) => !warning.startsWith('Event anulowany po zatwierdzeniu') && !warning.startsWith('Wydarzenie anulowane po zatwierdzeniu'))
    : data.warnings;

  /** Zapis funkcją bazy (okno ładowania, komunikat); nowe podsumowanie z odpowiedzi staje się stanem zakładki. */
  const run: SettlementRun = async (label, rpc, params, success) => {
    if (lock.current) return false;
    lock.current = true;
    try {
      const reply = await notice.run(label, async () => ({ next: await saveEventSettlement(rpc, params) }), success);
      if (!reply) {
        if (WORKFLOW.includes(rpc)) onReload();
        return false;
      }
      if (reply.next) onUpdated(reply.next);
      else onReload();
      return true;
    } finally {
      lock.current = false;
    }
  };

  /** Zmiana pozycji (pola jak `p_line` w save_event_settlement_line); pozycja ręczna — z pełnymi danymi. */
  const saveLine = (line: SettlementLine, patch: Record<string, unknown>, message: string) => {
    const payload = line.source_type === 'manual'
      ? {
          source_type: 'manual', line_id: line.line_id, kind: line.kind, category: line.category, name: line.name,
          net_amount: line.net_amount, included: line.included, note: line.note ?? '', ...patch,
        }
      : { source_type: line.source_type, source_id: line.source_id, ...patch };
    return run('Zapisuję pozycję…', 'save_event_settlement_line', { p_event_id: eventId, p_line: payload }, message);
  };

  // Wyłączenie pozycji wliczanej automatycznie, wliczenie pominiętej i zmiana rodzaju kosztu zmieniają prowizje — z powodem.
  const toggleIncluded = (line: SettlementLine, next: boolean) => {
    const manualLine = line.source_type === 'manual';
    if (!next && !manualLine && line.auto_included) {
      setConfirm({
        key: `exclude:${line.key}`, title: 'Wyłącz pozycję z podsumowania', description: line.name, confirmLabel: 'Wyłącz pozycję',
        note: { label: 'Powód wyłączenia', required: true, initial: line.note ?? '', placeholder: 'Np. faktura dotyczy innego eventu' },
        run: (note) => saveLine(line, { included: false, note }, 'Pozycja wyłączona z podsumowania.'),
      });
      return;
    }
    if (next && !manualLine && !line.auto_included) {
      setConfirm({
        key: `include:${line.key}`, title: 'Wlicz pozycję do podsumowania', description: line.name, confirmLabel: 'Wlicz pozycję',
        body: line.auto_note ? <Text style={styles.meta}>System ją pominął: {line.auto_note}</Text> : undefined,
        note: { label: 'Powód wliczenia', required: true, initial: line.note ?? '', placeholder: 'Np. faktura końcowa dotyczy innego zakresu' },
        run: (note) => saveLine(line, { included: true, note }, 'Pozycja wliczona do podsumowania.'),
      });
      return;
    }
    void saveLine(line, { included: next }, next ? 'Pozycja wliczona do podsumowania.' : 'Pozycja wyłączona z podsumowania.');
  };

  // „Gotówka z zysku”: osobna pozycja „Koszt wypłaty gotówką”. Wyłączenie gotówki przewidzianej w ofercie obniża koszt — z powodem.
  const toggleCash = (line: SettlementLine, next: boolean) => {
    if (!next && line.source_type !== 'manual' && line.cash_default) {
      setConfirm({
        key: `cash:${line.key}`, title: 'Wyłączyć gotówkę z zysku?', description: line.name, confirmLabel: 'Wyłącz gotówkę',
        body: (
          <Text style={styles.meta}>
            W ofercie ten koszt jest wypłacany gotówką z zysku. Bez tego koszt wypłaty (CIT i podatek od dywidendy) nie doliczy się, a zysk i prowizje wzrosną.
          </Text>
        ),
        note: { label: 'Powód', required: true, initial: line.note ?? '', placeholder: 'Np. operator wystawi rachunek' },
        run: (note) => saveLine(line, { cash_payout: false, note }, 'Gotówka z zysku wyłączona.'),
      });
      return;
    }
    void saveLine(line, { cash_payout: next }, next ? 'Doliczono koszt wypłaty gotówką z zysku.' : 'Gotówka z zysku wyłączona.');
  };

  const changeCategory = (line: SettlementLine, category: SettlementCategory) => setConfirm({
    key: `category:${line.key}:${category}`,
    title: `Zmienić rodzaj kosztu na „${SETTLEMENT_CATEGORY_LABELS[category]}”?`,
    description: line.name,
    body: <Text style={styles.meta}>{SETTLEMENT_CATEGORY_HINTS[category]}</Text>,
    confirmLabel: 'Zmień rodzaj kosztu',
    note: { label: 'Powód zmiany rodzaju kosztu', required: true, initial: line.note ?? '', placeholder: 'Np. zespół muzyczny bez naszej marży — wykonawca zewnętrzny' },
    run: (note) => saveLine(line, { category, note }, `Rodzaj kosztu: ${SETTLEMENT_CATEGORY_LABELS[category].toLowerCase()}.`),
  });

  const resetLine = (line: SettlementLine) => setConfirm({
    key: `reset:${line.key}`, title: 'Przywrócić wartości automatyczne?', description: line.name, confirmLabel: 'Przywróć',
    body: (
      <Text style={styles.meta}>
        Zmiany tej pozycji (wliczenie, rodzaj kosztu, kwota netto, potwierdzenie, gotówka z zysku i notatka) zostaną usunięte — pozycja wróci do wartości z dokumentów.
      </Text>
    ),
    run: () => run('Przywracam wartości…', 'delete_event_settlement_line', { p_line_id: line.line_id }, 'Przywrócono wartości automatyczne.'),
  });

  const deleteManual = (line: SettlementLine) => setConfirm({
    key: `delete:${line.key}`, title: 'Usunąć pozycję?', description: line.name, confirmLabel: 'Usuń pozycję', danger: true,
    body: <Text style={styles.meta}>Pozycja dopisana ręcznie zniknie z podsumowania.</Text>,
    run: () => run('Usuwam pozycję…', 'delete_event_settlement_line', { p_line_id: line.line_id }, 'Pozycja usunięta.'),
  });

  // MARK: Obieg

  const submit = () => setConfirm({
    key: `submit:${data.source_key}`, title: 'Wysłać podsumowanie do zatwierdzenia?', confirmLabel: 'Wyślij do zatwierdzenia',
    description: 'Administrator dostanie powiadomienie. Do czasu decyzji podsumowania nie można zmieniać.',
    body: <KeyTotals totals={totals} />,
    note: { label: 'Notatka dla zatwierdzającego', required: false, placeholder: 'Np. koszt transportu potwierdzony z fakturą…' },
    run: (note) => run('Wysyłam podsumowanie…', 'submit_event_settlement',
      { p_event_id: eventId, p_note: note || null, p_expected_source_key: data.source_key }, 'Podsumowanie wysłane do zatwierdzenia.'),
  });
  // Administrator (u499): zatwierdza od razu z wersji roboczej, bez wysyłania do zatwierdzenia.
  const approveDirectly = () => setConfirm({
    key: `approve-direct:${data.source_key}`, title: 'Zatwierdzić podsumowanie?', confirmLabel: 'Zatwierdź',
    description: data.clawback
      ? 'Event jest anulowany — zatwierdzenie wyzeruje prowizje.'
      : 'Zatwierdzasz od razu, bez wysyłania do zatwierdzenia. Prowizje staną się „do wypłaty” z zamrożoną podstawą; późniejsza zmiana wymaga ponownego otwarcia.',
    body: <KeyTotals totals={totals} />,
    note: { label: 'Notatka', required: false, placeholder: 'Np. koszty potwierdzone z fakturami' },
    run: (note) => run('Zatwierdzam podsumowanie…', 'approve_event_settlement_directly',
      { p_event_id: eventId, p_expected_source_key: data.source_key, p_note: note || null }, 'Podsumowanie zatwierdzone — prowizje są do wypłaty.'),
  });
  const approve = () => setConfirm({
    key: `approve:${data.source_key}`, title: 'Zatwierdzić podsumowanie?', confirmLabel: 'Zatwierdź',
    description: data.clawback
      ? 'Event jest anulowany — zatwierdzenie wyzeruje prowizje.'
      : 'Prowizje staną się „do wypłaty” z zamrożoną podstawą. Późniejsza zmiana wymaga ponownego otwarcia.',
    body: (
      <>
        {data.clawback ? (
          <Banner icon="alert-triangle" color={ERROR_TEXT}>
            Niewypłacone prowizje zostaną anulowane, a wypłacone zamienią się w potrącenia z kolejnych prowizji tych osób.
          </Banner>
        ) : null}
        <KeyTotals totals={totals} />
      </>
    ),
    run: () => run('Zatwierdzam podsumowanie…', 'approve_event_settlement',
      { p_event_id: eventId, p_expected_source_key: data.source_key }, 'Podsumowanie zatwierdzone — prowizje są do wypłaty.'),
  });
  // `initial` — treść komunikatu z „Pokaż pozycje” jako podpowiedź uwagi (u520).
  const giveBack = (initial = '') => setConfirm({
    key: `return:${initial}`, title: 'Zwrócić podsumowanie do poprawy?', confirmLabel: 'Zwróć do poprawy', danger: true,
    description: 'Podsumowanie wróci do wersji roboczej. Osoba, która je wysłała, dostanie powiadomienie z Twoją uwagą.',
    note: { label: 'Co trzeba poprawić', required: true, placeholder: 'Np. brakuje faktury za nagłośnienie', initial },
    run: (note) => run('Zwracam podsumowanie…', 'return_event_settlement', { p_event_id: eventId, p_note: note }, 'Podsumowanie zwrócone do poprawy.'),
  });
  const reopen = () => setConfirm({
    key: 'reopen', title: 'Otworzyć podsumowanie ponownie?', confirmLabel: 'Otwórz ponownie', danger: true,
    description: 'Podsumowanie wróci do wersji roboczej. Po ponownym zatwierdzeniu wpisy bez wypłat przyjmą nowe kwoty, a po wypłacie powstanie dopłata albo potrącenie.',
    note: { label: 'Powód ponownego otwarcia', required: true, placeholder: 'Np. doszła faktura kosztowa po zatwierdzeniu' },
    option: {
      label: 'Przelicz stawki według aktualnych warunków',
      hint: 'Zwykle zatwierdzona prowizja zachowuje swoją stawkę. Zaznacz, gdy stawka była ustawiona błędnie i została już poprawiona przy pracowniku lub w kartotece sprzedawców. Dotyczy wszystkich osób w evencie.',
    },
    run: (note, refreshRates) => run('Otwieram podsumowanie…', 'reopen_event_settlement',
      { p_event_id: eventId, p_reason: note, p_refresh_rates: refreshRates },
      refreshRates ? 'Podsumowanie otwarte ponownie — stawki zostaną przeliczone.' : 'Podsumowanie otwarte ponownie.'),
  });
  const removeSeller = (item: SettlementExternalCommission) => setConfirm({
    key: `seller-remove:${item.partner_id}`, title: `Usunąć ${item.name} z podsumowania?`, confirmLabel: 'Usuń z podsumowania', danger: true,
    description: 'Prowizja tego sprzedawcy w evencie zostanie anulowana z powodem (historia zostaje). Możesz go dodać ponownie.',
    note: { label: 'Powód', required: true, placeholder: 'np. sprzedawca nie brał udziału w sprzedaży' },
    run: (note) => run('Usuwam sprzedawcę…', 'remove_event_settlement_seller',
      { p_event_id: eventId, p_sales_partner_id: item.partner_id, p_reason: note }, 'Sprzedawca usunięty z podsumowania.'),
  });

  /** Skaner dokumentu spoza KSeF — po zapisie w Kosztach wraca tu z dokumentem do przypisania. */
  const scanDocument = () => {
    setInvoiceOpen(false);
    // Okno musi się zamknąć przed przejściem na inny ekran (iOS).
    setTimeout(() => navigation.navigate('FinanceScan', { settlementEventId: eventId }), 350);
  };

  // Administrator zatwierdza od razu (u499) — zamiast „Wyślij do zatwierdzenia”; baza przed migracją — dotychczasowy obieg.
  const selfApproval = settlementSelfApproval(data);
  // Zatwierdzone od razu przez administratora — bez „Wysłane”, notatka przy zatwierdzeniu.
  const approvedDirectly = settlementApprovedDirectly(data);
  const canSubmit = data.can_submit && !selfApproval;
  const showSubmitHint = canEdit && !data.can_submit && data.status === 'draft';
  const hasWorkflow = canSubmit || selfApproval || data.can_approve || data.can_return || data.can_reopen || showSubmitHint;

  // Podsumowanie czeka na zatwierdzenie albo jest zatwierdzone — powód i przycisk nad listą pozycji i pod komunikatem;
  // pozycje do potwierdzenia dostają ten sam przycisk (u521).
  const lineLock = settlementFixBlocker(data);
  const unlock = (note: string) => {
    if (lineLock === 'return') giveBack(note);
    else if (lineLock === 'reopen') reopen();
  };
  /** Powód blokady pozycji i przycisk — `note` podpowiada uwagę przy zwrocie do poprawy. */
  const lockNotice = (note: string) => {
    if (!lineLock) return null;
    if (lineLock === 'waiting') return <Banner icon="info" color={INFO_TEXT}>{SETTLEMENT_LOCK_TEXT.waiting}</Banner>;
    return (
      <View style={{ gap: 6 }}>
        <Banner icon="lock" color={WARNING_TEXT}>{SETTLEMENT_LOCK_TEXT[lineLock]}</Banner>
        <View style={styles.actions}>
          {lineLock === 'return'
            ? <SmallButton label="Zwróć do poprawy" icon="corner-up-left" danger disabled={busy} onPress={() => giveBack(note)} />
            : <SmallButton label="Otwórz ponownie" icon="rotate-ccw" disabled={busy} onPress={reopen} />}
        </View>
      </View>
    );
  };

  /**
   * Pozycja z czynnościami — na liście pozycji i pod komunikatem („Pokaż pozycje”, u520). Na liście (`withLock`) pozycja
   * do potwierdzenia przy blokadzie dostaje przycisk odblokowania (u521); pod komunikatem jest on już nad pozycjami.
   */
  const lineCard = (line: SettlementLine, withLock = false) => (
    <LineCard key={line.key} line={line} canEdit={canEdit} disabled={busy}
      lock={withLock ? lineLock : null}
      onUnlock={unlock}
      onToggle={(next) => toggleIncluded(line, next)}
      onCash={(next) => toggleCash(line, next)}
      onCategory={(category) => changeCategory(line, category)}
      onConfirmNet={() => void saveLine(line, { confirmed: true }, 'Kwota netto potwierdzona.')}
      onNet={() => setNetLine(line)}
      onNote={() => setNoteLine(line)}
      onEditManual={() => setManual(line)}
      onDeleteManual={() => deleteManual(line)}
      onReset={() => resetLine(line)} />
  );

  /** Komunikat z „Pokaż pozycje” — pozycje, których dotyczy, z tymi samymi czynnościami albo to, co trzeba zrobić najpierw. */
  const message = (text: string, index: number, kindOf: 'issue' | 'warning') => {
    const kind = settlementMessageFix(text);
    const fixLines = kind ? settlementFixLines(data.lines, kind) : [];
    const open = openFix === text && fixLines.length > 0;
    return (
      <View key={`${kindOf}-${index}`} style={{ gap: 6 }}>
        <View style={styles.bulletRow}>
          <Feather name={kindOf === 'issue' ? 'alert-circle' : 'alert-triangle'} size={13} color={kindOf === 'issue' ? ERROR_TEXT : WARNING_TEXT}
            style={styles.bulletIcon} />
          <Text style={[styles.bulletText, kindOf === 'issue' && { color: ERROR_TEXT }]}>{text}</Text>
        </View>
        {kind && fixLines.length > 0 && (
          <View style={styles.actions}>
            <SmallButton label={open ? 'Ukryj pozycje' : fixLines.length === 1 ? 'Pokaż pozycję' : `Pokaż pozycje (${fixLines.length})`}
              icon={open ? 'chevron-up' : 'list'} onPress={() => setOpenFix(open ? null : text)} />
          </View>
        )}
        {open && kind && (
          <View style={{ gap: 6 }}>
            {lockNotice(text)}
            {!lineLock && canEdit && <Text style={styles.hint}>{SETTLEMENT_FIX_HINTS[kind]}</Text>}
            {fixLines.map((line) => lineCard(line))}
          </View>
        )}
      </View>
    );
  };

  // MARK: Sekcje

  const header = (
    <View style={styles.section}>
      <View style={styles.headRow}>
        <Text style={[styles.sectionTitle, styles.flex]}>Podsumowanie eventu</Text>
        <TouchableOpacity onPress={onReload} disabled={state.loading} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Odśwież podsumowanie">
          {state.loading ? <ActivityIndicator size="small" color={colors.primary.gold} /> : <Feather name="refresh-cw" size={17} color={colors.text.tertiary} />}
        </TouchableOpacity>
      </View>
      <View style={styles.chipRow}>
        <View style={[styles.chip, { backgroundColor: `${statusColor}26` }]}>
          <Text style={[styles.chipText, { color: statusColor }]}>{SETTLEMENT_STATUS_LABELS[data.status]}</Text>
        </View>
        {data.revision > 0 && <Text style={styles.meta}>wersja {data.revision}</Text>}
      </View>
      <Text style={styles.hint}>
        Przychody i koszty netto uzupełniają się same. Prowizje liczy baza — tutaj sprawdzasz, poprawiasz pozycje i
        {selfApproval || approvedDirectly ? ' zatwierdzasz.' : ' wysyłasz do zatwierdzenia.'}
      </Text>
      {!!data.submitted && !approvedDirectly && (
        <Text style={styles.meta}>{joinMeta(`Wysłane ${formatSettlementDate(data.submitted.at, true)}`, data.submitted.by_name)}</Text>
      )}
      {!!data.submitted?.note && !approvedDirectly && <Text style={styles.note}>{data.submitted.note}</Text>}
      {!!data.approved && (
        <Text style={styles.meta}>{joinMeta(`Zatwierdzone ${formatSettlementDate(data.approved.at, true)}`, data.approved.by_name)}</Text>
      )}
      {approvedDirectly && !!data.submitted?.note && <Text style={styles.note}>{data.submitted.note}</Text>}
      {!!data.returned && data.status === 'draft' && (
        <View style={styles.returned}>
          <Text style={[styles.meta, { color: WARNING_TEXT }]}>
            {joinMeta(`Zwrócone do poprawy ${formatSettlementDate(data.returned.at, true)}`, data.returned.by_name)}
          </Text>
          {!!data.returned.note && <Text style={styles.note}>{data.returned.note}</Text>}
        </View>
      )}
      {data.clawback && (
        <Banner icon="alert-triangle" color={ERROR_TEXT}>
          Event anulowano po zatwierdzeniu podsumowania. Ponowne zatwierdzenie wyzeruje prowizje: niewypłacone zostaną anulowane, a wypłacone
          zamienią się w potrącenia.
        </Banner>
      )}
      {data.stale && <Banner icon="alert-triangle" color={WARNING_TEXT}>Dane zmieniły się po zatwierdzeniu — otwórz ponownie, aby przeliczyć.</Banner>}
      {data.submitted_stale && <Banner icon="alert-triangle" color={WARNING_TEXT}>Dane zmieniły się po wysłaniu — zwróć do poprawy.</Banner>}
      {data.forecast && (
        <Banner icon="info" color={INFO_TEXT}>
          Przychód pochodzi z prognozy (oferta lub kalkulacja). Kwoty i prowizje zmienią się po wystawieniu faktury albo potwierdzeniu gotówki — do
          wysłania potrzebny jest rzeczywisty przychód.
        </Banner>
      )}
      {!data.finished && data.status === 'draft' && (
        <Banner icon="info" color={colors.primary.gold}>
          Event jeszcze się nie zakończył — prowizje są prognozą. Podsumowanie {selfApproval ? 'zatwierdzisz' : 'wyślesz'} po zakończeniu.
        </Banner>
      )}
      {state.status === 'error' && !!state.message && (
        <Text accessibilityRole="alert" style={styles.errorText}>{state.message}</Text>
      )}
      {data.issues.length > 0 && (
        <View style={styles.group}>
          <Text style={[styles.sectionTitle, { color: ERROR_TEXT }]}>
            {selfApproval || data.status === 'submitted' ? 'Do uzupełnienia przed zatwierdzeniem' : 'Do uzupełnienia przed wysłaniem'}
          </Text>
          {data.issues.map((issue, index) => message(issue, index, 'issue'))}
        </View>
      )}
      {warnings.length > 0 && (
        <View style={styles.group}>
          <Text style={[styles.sectionTitle, { color: WARNING_TEXT }]}>Uwagi</Text>
          {warnings.map((warning, index) => message(warning, index, 'warning'))}
        </View>
      )}
    </View>
  );

  const workflow = hasWorkflow ? (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Obieg podsumowania</Text>
      <View style={styles.actions}>
        {selfApproval && (
          <SmallButton label="Zatwierdź podsumowanie" icon="check-circle" primary disabled={busy || data.can_approve_direct !== true} onPress={approveDirectly} />
        )}
        {(canSubmit || (showSubmitHint && !selfApproval)) && (
          <SmallButton label="Wyślij do zatwierdzenia" icon="send" primary disabled={busy || !canSubmit} onPress={submit} />
        )}
        {data.can_approve && <SmallButton label="Zatwierdź" icon="check-circle" primary disabled={busy} onPress={approve} />}
        {data.can_return && <SmallButton label="Zwróć do poprawy" icon="corner-up-left" danger disabled={busy} onPress={() => giveBack()} />}
        {data.can_reopen && <SmallButton label="Otwórz ponownie" icon="rotate-ccw" disabled={busy} onPress={reopen} />}
      </View>
      {showSubmitHint && (
        <Text style={styles.hint}>
          {selfApproval
            ? 'Uzupełnij pozycje z listy „Do uzupełnienia przed zatwierdzeniem”, aby zatwierdzić podsumowanie.'
            : 'Uzupełnij pozycje z listy „Do uzupełnienia przed wysłaniem”, aby wysłać podsumowanie.'}
        </Text>
      )}
      {data.status === 'submitted' && data.can_return && !data.can_approve && !data.submitted_stale && (
        <Text style={styles.hint}>Zatwierdzenie jest niedostępne — sprawdź listę „Do uzupełnienia”.</Text>
      )}
    </View>
  ) : null;

  const cashInHand = settlementCashInHandTotal(data.lines);
  const result = (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Wynik eventu</Text>
      {data.forecast && <Text style={[styles.meta, { color: INFO_TEXT }]}>Prognoza — przychód z oferty lub kalkulacji.</Text>}
      {SETTLEMENT_TOTAL_ROWS.map((row) => {
        const value = settlementTotalValue(totals, row.keys);
        const hint = totalHint(row.keys, totals);
        return (
          <View key={row.label} style={[styles.totalRow, row.strong && styles.totalRowStrong]}>
            <View style={styles.flex}>
              <Text style={[styles.totalLabel, row.strong && styles.totalLabelStrong]}>{row.label}</Text>
              {!!hint && <Text style={styles.meta}>{hint}</Text>}
            </View>
            <Text style={[styles.totalValue, row.strong && styles.totalValueStrong, row.strong && value < 0 && { color: ERROR_TEXT }]}>{formatPln(value)}</Text>
          </View>
        );
      })}
      {cashInHand.count > 0 && (
        // Gotówka do wypłaty na rękę (u543): pozycje „gotówka z zysku” — koszt firmy z podatkami jest wyżej.
        <View style={styles.totalRow}>
          <View style={styles.flex}>
            <Text style={styles.totalLabel}>Gotówka do wypłaty na rękę</Text>
            <Text style={styles.meta}>Tyle trzeba przygotować w gotówce ({cashInHand.count} poz.) — koszt firmy z podatkami jest wyżej.</Text>
          </View>
          <Text style={[styles.totalValue, styles.gold]}>{formatPln(cashInHand.total)}</Text>
        </View>
      )}
    </View>
  );

  const lines = (
    <View style={styles.section}>
      <View style={styles.headRow}>
        <View style={styles.flex}>
          <Text style={styles.sectionTitle}>Przychody i koszty netto</Text>
          <Text style={styles.hint}>
            Pozycje z faktur, kosztów, logistyki, zleceń, czasu pracy i prowizji. Wyłączone pozycje zostają widoczne, ale nie liczą się do sum.
          </Text>
        </View>
      </View>
      {canEdit && (
        <View style={styles.actions}>
          {!invoiceForbidden && (
            <SmallButton label="Dodaj fakturę kosztową" icon="file-plus" disabled={busy} onPress={() => { setPreselected(null); setInvoiceOpen(true); }} />
          )}
          <SmallButton label="Dodaj pozycję" icon="plus" disabled={busy} onPress={() => setManual('new')} />
        </View>
      )}
      {lockNotice(data.issues.join(' '))}
      {settlementLinesBySection(data.lines).map((section) => (
        <View key={section.id} style={styles.group}>
          <View style={styles.groupHead}>
            <Text style={styles.groupTitle}>{section.label} ({section.lines.length})</Text>
            <Text style={styles.groupTotal}>{formatPln(totals[SECTION_TOTAL[section.id]])}</Text>
          </View>
          {section.lines.length === 0 ? <Text style={styles.empty}>Brak pozycji.</Text> : section.lines.map((line) => lineCard(line, true))}
        </View>
      ))}
    </View>
  );

  const shares = data.can_edit_shares ? (
    <View style={styles.section}>
      <View style={styles.headRow}>
        <View style={styles.flex}>
          <Text style={styles.sectionTitle}>Sprzedawca eventu</Text>
          <Text style={styles.hint}>Zapisuje się przy akceptacji oferty. Możesz zmienić osobę albo podzielić udziały (razem 100%).</Text>
        </View>
        <SmallButton label="Zmień" icon="user-check" disabled={busy} onPress={() => setSharesOpen(true)} />
      </View>
      {data.internal.length === 0 ? <Text style={styles.empty}>Brak zapisanego sprzedawcy.</Text> : data.internal.map((item) => (
        <View key={item.employee_id} style={styles.shareRow}>
          <Text style={[styles.cardTitle]}>{item.name}{item.client_owned ? '  · klient własny' : ''}</Text>
          <Text style={styles.cardAmount}>{formatPercent(item.share_percent)}</Text>
        </View>
      ))}
    </View>
  ) : null;

  const commissions = (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Prowizje</Text>
      <Text style={styles.hint}>
        Wszystkie prowizje liczymy od zysku netto — po kosztach i po koszcie prowizji sprzedawców zewnętrznych (gotówka z zysku razem z podatkiem).
        Pracownik: 5%, 10% gdy w dniu akceptacji oferty był opiekunem klienta. Sprzedawca zewnętrzny: % od zysku z jego karty albo ustalony dla tego eventu.
      </Text>
      <Text style={styles.groupTitle}>Sprzedawcy eventu (pracownicy)</Text>
      {data.internal.length === 0 ? <Text style={styles.empty}>Nie zapisano sprzedawcy eventu.</Text> : data.internal.map((item) => (
        <View key={item.employee_id || item.name} style={[styles.card, !item.enabled && styles.dimmed]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{item.name}  <Text style={styles.meta}>udział {formatPercent(item.share_percent)}</Text></Text>
            <View style={styles.amountCol}>
              <Text style={styles.cardAmount}>{formatPln(item.amount)}</Text>
              <Text style={styles.meta}>koszt firmy {formatPln(item.company_cost)}</Text>
            </View>
          </View>
          {item.client_owned && (
            <Text style={[styles.meta, styles.gold]}>
              Klient własny{item.client_label ? ` (${item.client_label})` : ''}{item.client_checked_at ? ` · sprawdzono ${formatSettlementDate(item.client_checked_at)}` : ''}
            </Text>
          )}
          {/* Administrator (właściciel) — bez prowizji, więc bez stawki i formy wypłaty (u519). */}
          {!(!item.enabled && item.is_admin && !item.blocked_reason) && (
            <>
              <Text style={styles.meta}>{internalCommissionLabel(item)}</Text>
              {!!item.rate_reason && <Text style={styles.meta}>{item.rate_reason}</Text>}
              <Text style={styles.meta}>
                {joinMeta(
                  SALES_SHARE_SOURCE_LABELS[item.source] || null,
                  item.retained ? 'stawka z zatwierdzonego rozliczenia' : null,
                  COMMISSION_PAYMENT_LABELS[item.payment_method] || null,
                  item.payment_method === 'payroll' && item.employer_social_rate != null ? `składki pracodawcy ${formatPercent(item.employer_social_rate)}` : null,
                )}
              </Text>
            </>
          )}
          {/* Administrator (właściciel) rozlicza się sam — bez prowizji, bez ostrzeżenia (u499). */}
          {!item.enabled && item.is_admin && !item.blocked_reason && <Text style={styles.meta}>Administrator — bez prowizji od sprzedaży.</Text>}
          {!item.enabled && (!item.is_admin || !!item.blocked_reason) && (
            <Text style={[styles.meta, { color: WARNING_TEXT }]}>{item.blocked_reason || 'Pracownik nie ma włączonej prowizji od sprzedaży.'}</Text>
          )}
          {item.enabled && !!item.blocked_reason && <Text style={[styles.meta, { color: WARNING_TEXT }]}>{item.blocked_reason}</Text>}
        </View>
      ))}

      <View style={styles.groupHead}>
        <Text style={styles.groupTitle}>Sprzedawcy zewnętrzni</Text>
        {canEdit && <SmallButton label="Dodaj sprzedawcę" icon="user-plus" disabled={busy} onPress={() => setAddingSeller(true)} />}
      </View>
      {data.external.length === 0 ? (
        <Text style={styles.empty}>
          Brak sprzedawców zewnętrznych w tym evencie.
          {canEdit ? ' Hotel lub agencja, która sprzedała event? Dodaj jej sprzedawcę — prowizja będzie kosztem w podsumowaniu.' : ''}
        </Text>
      ) : data.external.map((item) => (
        <View key={item.partner_id || item.name} style={[styles.card, !item.eligible && styles.dimmed]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{item.name}</Text>
            {item.eligible ? (
              <View style={styles.amountCol}>
                <Text style={styles.cardAmount}>{formatPln(item.amount)}</Text>
                <Text style={styles.meta}>koszt firmy {formatPln(item.company_cost)}</Text>
              </View>
            ) : null}
          </View>
          {!!COMMISSION_SOURCE_LABELS[item.source] && <Text style={styles.meta}>{COMMISSION_SOURCE_LABELS[item.source]}</Text>}
          {item.eligible ? (
            <>
              <Text style={styles.meta}>{externalCommissionLabel(item)}</Text>
              {!!item.rate_reason && <Text style={styles.meta}>{item.rate_reason}</Text>}
              {item.rate_override && item.card_rate != null && <Text style={styles.meta}>Karta sprzedawcy: {formatPercent(item.card_rate)}</Text>}
              {item.retained && <Text style={styles.meta}>Zmiana warunków w kartotece nie działa wstecz.</Text>}
              <Text style={styles.meta}>{COMMISSION_PAYMENT_LABELS[item.payment_method] || ''}</Text>
            </>
          ) : <Text style={[styles.meta, { color: WARNING_TEXT }]}>{item.skip_reason || 'Bez prowizji.'}</Text>}
          {canEdit && (
            <View style={styles.actions}>
              <SmallButton label={item.rate_override ? 'Zmień stawkę dla eventu' : 'Inna stawka dla eventu'} icon="edit-2" disabled={busy} onPress={() => setRateFor(item)} />
              {item.source === 'manual_partner' && <SmallButton label="Usuń z podsumowania" icon="trash-2" danger disabled={busy} onPress={() => removeSeller(item)} />}
            </View>
          )}
        </View>
      ))}

      <Text style={styles.groupTitle}>Zapisane prowizje</Text>
      {data.commissions.length === 0 ? <Text style={styles.empty}>Brak zapisanych prowizji.</Text> : data.commissions.map((row) => {
        const statusTone = COMMISSION_STATUS_COLORS[row.status] || colors.text.secondary;
        return (
          <View key={row.id} style={[styles.card, row.status === 'cancelled' && styles.dimmed]}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{row.beneficiary_name}</Text>
              <View style={styles.amountCol}>
                <Text style={[styles.cardAmount, row.entry_kind === 'deduction' && { color: ERROR_TEXT }]}>
                  {row.entry_kind === 'deduction' ? '−' : ''}{formatPln(row.amount)}
                </Text>
                {row.company_cost_amount != null && row.company_cost_amount !== row.amount && (
                  <Text style={styles.meta}>koszt firmy {formatPln(row.company_cost_amount)}</Text>
                )}
              </View>
            </View>
            <View style={styles.chipRow}>
              <View style={[styles.chip, { backgroundColor: `${statusTone}26` }]}>
                <Text style={[styles.chipText, { color: statusTone }]}>{COMMISSION_STATUS_LABELS[row.status] || row.status}</Text>
              </View>
              {row.entry_kind !== 'accrual' && (
                <Text style={[styles.meta, row.entry_kind === 'deduction' && { color: ERROR_TEXT }]}>{COMMISSION_ENTRY_KIND_LABELS[row.entry_kind]}</Text>
              )}
              {row.manual && <Text style={styles.meta}>wpis ręczny</Text>}
              {row.settlement_revision != null && <Text style={styles.meta}>wersja {row.settlement_revision}</Text>}
            </View>
            {!!row.base_description && <Text style={styles.meta}>{row.base_description}</Text>}
            {row.status === 'cancelled' && !!row.cancel_reason && <Text style={styles.meta}>{`Powód anulowania: ${row.cancel_reason}`}</Text>}
            {row.rate != null && <Text style={styles.meta}>{joinMeta(`Stawka ${formatPercent(row.rate)}`, row.rate_reason)}</Text>}
            {(row.paid_amount > 0 || row.offset_amount > 0) && (
              <Text style={styles.meta}>
                {joinMeta(
                  row.paid_amount > 0 ? `Wypłacono ${formatPln(row.paid_amount)}` : null,
                  row.offset_amount > 0 ? `rozliczono potrąceniem ${formatPln(row.offset_amount)}` : null,
                )}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );

  const history = data.versions.length > 0 ? (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Historia wersji</Text>
      {data.versions.map((version) => (
        <View key={version.id || `${version.revision}-${version.created_at}`} style={styles.versionRow}>
          <Text style={styles.versionTitle}>{joinMeta(SETTLEMENT_VERSION_ACTION_LABELS[version.action] || version.action, `wersja ${version.revision}`)}</Text>
          <Text style={styles.meta}>{joinMeta(formatSettlementDate(version.created_at, true), version.actor_name)}</Text>
          {!!version.totals && (
            <Text style={styles.meta}>
              {joinMeta(`Zysk netto ${formatPln(version.totals.profit_net)}`, `prowizje pracowników ${formatPln(version.totals.internal_commissions)}`)}
            </Text>
          )}
          {!!version.note && <Text style={styles.note}>{version.note}</Text>}
        </View>
      ))}
    </View>
  ) : null;

  return (
    <View>
      {header}
      {wide ? (
        <View style={styles.columns}>
          <View style={styles.mainColumn}>
            {lines}
            {commissions}
          </View>
          <View style={styles.sideColumn}>
            {workflow}
            {result}
            {shares}
            {history}
          </View>
        </View>
      ) : (
        <>
          {workflow}
          {result}
          {lines}
          {shares}
          {commissions}
          {history}
        </>
      )}

      <NoticeScope value={notice.scope}>
        <SettlementConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
        <SettlementNetSheet line={netLine} onClose={() => setNetLine(null)} save={saveLine} />
        <SettlementNoteSheet line={noteLine} onClose={() => setNoteLine(null)} save={saveLine} />
        <SettlementManualLineSheet target={canEdit ? manual : null} eventId={eventId} run={run} onClose={() => setManual(null)} />
        <SettlementCostInvoiceSheet visible={canEdit && invoiceOpen} eventId={eventId} preselected={preselected} run={run}
          onClose={() => { setInvoiceOpen(false); setPreselected(null); }} onForbidden={() => setInvoiceForbidden(true)} onScan={scanDocument} />
        <SettlementAddSellerSheet visible={canEdit && addingSeller} eventId={eventId} run={run} onClose={() => setAddingSeller(false)} />
        <SettlementSellerRateSheet seller={canEdit ? rateFor : null} eventId={eventId} run={run} onClose={() => setRateFor(null)} />
        <SettlementSharesSheet visible={data.can_edit_shares && sharesOpen} eventId={eventId} internal={data.internal} run={run} onClose={() => setSharesOpen(false)} />
      </NoticeScope>
    </View>
  );
}

/** Pozycja podsumowania z korektami (pola, które baza pozwala zmienić: `editable`). */
function LineCard({
  line, canEdit, disabled, onToggle, onCash, onCategory, onConfirmNet, onNet, onNote, onEditManual, onDeleteManual, onReset, lock = null, onUnlock,
}: {
  line: SettlementLine;
  /** Podsumowanie w wersji roboczej i osoba może je zmieniać (can_edit z bazy). */
  canEdit: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
  /** „Gotówka z zysku” (koszt eventu bez faktury, pozycja ręczna). */
  onCash: (next: boolean) => void;
  onCategory: (category: SettlementCategory) => void;
  onConfirmNet: () => void;
  onNet: () => void;
  onNote: () => void;
  onEditManual: () => void;
  onDeleteManual: () => void;
  onReset: () => void;
  /** Podsumowanie czeka na zatwierdzenie albo jest zatwierdzone — pozycja do potwierdzenia mówi, co zrobić (u521). */
  lock?: SettlementLock | null;
  /** Zwrot do poprawy (z podpowiedzią uwagi) albo ponowne otwarcie — zależnie od `lock`. */
  onUnlock?: (note: string) => void;
}) {
  const manual = line.source_type === 'manual';
  const can = (field: Parameters<typeof settlementLineCanEdit>[1]) => canEdit && settlementLineCanEdit(line, field);
  const showSuggested = line.auto && line.suggested_net != null && line.suggested_net !== line.net_amount;
  const showCategorySwitch = !manual && line.kind === 'cost' && can('category') && COST_SWITCH.includes(line.category);
  const showControls = canEdit && (can('included') || can('net') || can('note') || can('confirm') || can('cash') || showCategorySwitch || (manual && can('delete')) || (!manual && !!line.line_id));

  return (
    <View style={[styles.card, !line.included && styles.cardExcluded]}>
      <View style={[styles.cardHeader, !line.included && styles.dimmed]}>
        <View style={styles.flex}>
          <Text style={[styles.cardTitle, !line.included && styles.strike]}>{line.name}</Text>
          <Text style={styles.meta}>
            {joinMeta(line.detail, formatSettlementDate(line.date), SETTLEMENT_SOURCE_LABELS[line.source_type] || line.source_type)}
          </Text>
          {!!line.auto_note && <Text style={styles.metaSoft}>{line.auto_note}</Text>}
        </View>
        <View style={styles.amountCol}>
          <Text style={styles.cardAmount}>{formatPln(line.net_amount)} <Text style={styles.meta}>netto</Text></Text>
          {line.gross_amount != null && <Text style={styles.meta}>brutto {formatPln(line.gross_amount)}</Text>}
          {showSuggested && <Text style={[styles.meta, styles.gold]}>wyliczone: {formatPln(line.suggested_net)}</Text>}
        </View>
      </View>
      {(!line.included || line.needs_confirmation || (manual && line.kind === 'cost') || line.cash_payout) && (
        <View style={styles.chipRow}>
          {!line.included && (
            <View style={[styles.chip, { backgroundColor: `${colors.text.tertiary}33` }]}>
              <Text style={[styles.chipText, { color: colors.text.secondary }]}>Wyłączone z podsumowania</Text>
            </View>
          )}
          {line.needs_confirmation && (
            <View style={[styles.chip, { backgroundColor: `${WARNING_TEXT}26` }]}>
              <Text style={[styles.chipText, { color: WARNING_TEXT }]}>Do potwierdzenia netto</Text>
            </View>
          )}
          {manual && line.kind === 'cost' && (
            <View style={[styles.chip, { backgroundColor: shade(0.25) }]}>
              <Text style={[styles.chipText, { color: colors.text.secondary }]}>{SETTLEMENT_CATEGORY_LABELS[line.category] ?? line.category}</Text>
            </View>
          )}
          {line.cash_payout && (
            <View style={[styles.chip, { backgroundColor: glow(0.15) }]}>
              <Text style={[styles.chipText, styles.gold]}>{SETTLEMENT_CASH_LABEL}</Text>
            </View>
          )}
        </View>
      )}
      {line.source_changed && (
        <Text style={[styles.meta, { color: WARNING_TEXT }]}>
          {`Kwota źródła zmieniła się z ${formatPln(line.previous_source_net)} na ${formatPln(line.suggested_net)} — potwierdź ponownie.`}
          {canEdit && !can('confirm') && can('net') ? ' Wpisz kwotę ponownie („Zmień netto”) albo przywróć wartości automatyczne.' : ''}
        </Text>
      )}
      {!!line.note && <Text style={styles.note}>Notatka: {line.note}</Text>}
      {!!line.updated_by_name && (
        <Text style={styles.metaSoft}>Zmienione: {line.updated_by_name}{line.updated_at ? ` · ${formatSettlementDate(line.updated_at, true)}` : ''}</Text>
      )}
      {showControls && (
        <View style={styles.controls}>
          {can('included') && (
            <View style={styles.switchRow}>
              <Switch value={line.included} onValueChange={onToggle} disabled={disabled} trackColor={{ false: shade(0.4), true: glow(0.55) }}
                thumbColor={line.included ? colors.primary.gold : colors.text.secondary}
                accessibilityLabel={line.included ? 'Wyłącz pozycję z podsumowania' : 'Wlicz pozycję do podsumowania'} />
              <Text style={styles.switchLabel}>Wliczona</Text>
            </View>
          )}
          {can('cash') && (
            <View style={styles.switchRow}>
              <Switch value={line.cash_payout} onValueChange={onCash} disabled={disabled} trackColor={{ false: shade(0.4), true: glow(0.55) }}
                thumbColor={line.cash_payout ? colors.primary.gold : colors.text.secondary}
                accessibilityLabel={line.cash_payout ? 'Wyłącz gotówkę z zysku' : 'Włącz gotówkę z zysku — doliczy koszt wypłaty (CIT i dywidenda)'} />
              <Text style={styles.switchLabel}>{SETTLEMENT_CASH_LABEL}</Text>
            </View>
          )}
          {showCategorySwitch && (
            <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Rodzaj kosztu">
              {COST_SWITCH.map((category) => {
                const active = line.category === category;
                return (
                  <TouchableOpacity key={category} onPress={() => onCategory(category)} disabled={disabled || active}
                    style={[styles.segmentItem, active && styles.segmentActive]} accessibilityRole="radio" accessibilityState={{ checked: active }}>
                    <Text style={[styles.segmentText, active && styles.gold]}>{SETTLEMENT_CATEGORY_LABELS[category]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          {line.needs_confirmation && can('confirm') && <SmallButton label="Potwierdź netto" icon="check" primary disabled={disabled} onPress={onConfirmNet} />}
          {can('net') && !manual && <SmallButton label="Zmień netto" icon="edit-2" disabled={disabled} onPress={onNet} />}
          {can('note') && !manual && <SmallButton label={line.note ? 'Zmień notatkę' : 'Notatka'} icon="file-text" disabled={disabled} onPress={onNote} />}
          {manual && can('name') && <SmallButton label="Edytuj" icon="edit-2" disabled={disabled} onPress={onEditManual} />}
          {manual && can('delete') && <SmallButton label="Usuń" icon="trash-2" danger disabled={disabled} onPress={onDeleteManual} />}
          {!manual && !!line.line_id && <SmallButton label="Przywróć automatyczne" icon="rotate-ccw" disabled={disabled} onPress={onReset} />}
        </View>
      )}
      {!canEdit && !!lock && settlementLineNeedsAction(line) && (
        <View style={styles.actions}>
          <Feather name="lock" size={12} color={WARNING_TEXT} />
          <Text style={[styles.metaSoft, styles.flex]}>{SETTLEMENT_LINE_LOCK_TEXT[lock]}</Text>
          {lock !== 'waiting' && !!onUnlock && (
            <SmallButton label={lock === 'return' ? 'Zwróć do poprawy' : 'Otwórz ponownie'} icon={lock === 'return' ? 'corner-up-left' : 'rotate-ccw'}
              disabled={disabled} onPress={() => onUnlock(settlementLineReturnNote(line))} />
          )}
        </View>
      )}
      {showCategorySwitch && <Text style={styles.metaSoft}>{SETTLEMENT_CATEGORY_HINTS[line.category]}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: {
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
    gap: 6,
  },
  sectionTitle: {
    fontFamily: typography.fontFamilies.heading,
    fontSize: 12,
    fontWeight: '400',
    color: colors.primary.gold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, marginTop: -10 },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  // Pozycje i prowizje : obieg, wynik, sprzedawca eventu i historia = 6 : 4.
  mainColumn: { flex: 6, minWidth: 0, borderRightWidth: 1, borderRightColor: colors.border.default },
  sideColumn: { flex: 4, minWidth: 0 },
  loading: { padding: spacing.xl, alignItems: 'center' },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    margin: spacing.md,
    padding: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(211, 187, 115, 0.08)',
  },
  noticeTitle: { color: colors.text.primary, fontSize: 14, fontWeight: '600', marginBottom: 2 },
  noticeText: { fontSize: 13, lineHeight: 18, color: colors.text.secondary },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10 },
  chipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: borderRadius.sm },
  chipText: { fontSize: 11, fontWeight: typography.fontWeights.semibold },
  meta: { color: colors.text.secondary, fontSize: typography.fontSizes.xs, lineHeight: 17 },
  metaSoft: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs, lineHeight: 17 },
  note: { color: colors.text.secondary, fontSize: 13, fontStyle: 'italic', lineHeight: 18 },
  returned: { gap: 2 },
  errorText: { color: ERROR_TEXT, fontSize: 13, lineHeight: 18 },
  link: { color: colors.primary.gold, paddingVertical: 8 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletIcon: { marginTop: 2 },
  bulletText: { flex: 1, color: colors.text.secondary, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  totalRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 3 },
  totalRowStrong: { borderTopWidth: 1, borderTopColor: colors.border.default, paddingTop: 8, marginTop: 2 },
  totalLabel: { color: colors.text.secondary, fontSize: 13 },
  totalLabelStrong: { color: colors.text.primary, fontWeight: '700' },
  totalValue: { color: colors.text.primary, fontSize: 13, fontWeight: '500' },
  totalValueStrong: { color: colors.primary.gold, fontWeight: '700', fontSize: 14 },
  keyTotals: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.18) },
  keyTotal: { flexGrow: 1, flexBasis: 140, gap: 2 },
  gold: { color: colors.primary.gold },
  hint: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs, lineHeight: 16 },
  empty: { fontSize: 13, color: colors.text.tertiary },
  group: { gap: 6, marginTop: 6 },
  groupHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 8, paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 8, backgroundColor: shade(0.15),
  },
  groupTitle: { color: colors.text.primary, fontSize: 13, fontWeight: '600', marginTop: 4 },
  groupTotal: { color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  card: { padding: 12, borderRadius: borderRadius.md, backgroundColor: colors.background.tertiary, gap: 4 },
  cardExcluded: { backgroundColor: shade(0.12) },
  dimmed: { opacity: 0.55 },
  strike: { textDecorationLine: 'line-through' },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  cardTitle: { flex: 1, color: colors.text.primary, fontSize: 14, fontWeight: '500' },
  cardAmount: { color: colors.text.primary, fontSize: 14, fontWeight: '600', textAlign: 'right' },
  amountCol: { alignItems: 'flex-end', gap: 1, maxWidth: '45%' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38 },
  switchLabel: { color: colors.text.secondary, fontSize: 13 },
  segment: { flexDirection: 'row', padding: 2, borderRadius: 10, backgroundColor: shade(0.2) },
  segmentItem: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8 },
  segmentActive: { backgroundColor: glow(0.15) },
  segmentText: { color: colors.text.secondary, fontSize: 12 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: 10, borderRadius: 10, backgroundColor: colors.background.tertiary },
  versionRow: {
    gap: 2,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  versionTitle: { color: colors.text.primary, fontSize: 13, fontWeight: '600' },
});
