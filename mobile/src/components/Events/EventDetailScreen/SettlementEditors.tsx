import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Label, SelectField, Segmented, Sheet, SheetActions, SmallButton, kit } from '../../Inquiries/InquiryKit';
import { openInCrmWeb } from '../../../navigation/navigationRef';
import { colors, glow, shade, spacing, tone } from '../../../theme';
import {
  COMMISSION_PAYMENT_LABELS,
  SETTLEMENT_CASH_HINT,
  SETTLEMENT_CASH_LABEL,
  SETTLEMENT_CATEGORY_HINTS,
  SETTLEMENT_CATEGORY_LABELS,
  SETTLEMENT_PAY_BASIS_LABELS,
  SETTLEMENT_PAY_FORMS,
  formatPercent,
  formatPln,
  parseSettlementHours,
  parseSettlementKm,
  settlementCrewCost,
  settlementCrewLineName,
  settlementCrewLineNote,
  settlementHoursInput,
  settlementMinutesLabel,
  settlementPayAmountLabel,
  settlementPayInput,
  settlementPayProfileInput,
  settlementTimeDayLabel,
  settlementTimeRange,
  settlementVehicleCost,
  settlementVehicleLineName,
  settlementVehicleLineNote,
  type CommissionPaymentMethod,
  type SettlementCategory,
  type SettlementCostPresets,
  type SettlementExternalCommission,
  type SettlementInternalCommission,
  type SettlementLine,
  type SettlementLineKind,
  type SettlementPayBasis,
  type SettlementPayCost,
  type SettlementPayForm,
  type SettlementRateBasis,
  type SettlementTimeEntries,
} from '../../../lib/eventSettlement';
import {
  COST_INVOICE_MAX,
  COST_INVOICE_PAGE,
  activeSettlementEmployees,
  fetchSettlementCostPresets,
  fetchSettlementPayCost,
  fetchSettlementTimeEntries,
  listCostInvoiceCandidates,
  listSellerCandidates,
  parseSettlementMoney,
  parseSettlementPercent,
  settlementMoneyInput,
  type CostInvoiceCandidate,
  type SellerCandidate,
  type SettlementRpc,
} from '../../../lib/eventSettlementApi';

/*
 * Okna edycji podsumowania eventu w aplikacji — 1:1 z CRM (src/components/crm/events/settlement/*): potwierdzenie z powodem,
 * kwota netto i notatka pozycji, pozycja dopisana ręcznie (kwota, pracownik z wynagrodzenia, pojazd z kosztem za km; gotówka z zysku), faktura kosztowa (wyszukiwanie, „Pokaż więcej”, skan dokumentu
 * spoza KSeF, część brutto, rodzaj kosztu), sprzedawca zewnętrzny (dodanie, stawka dla eventu) i sprzedawca eventu (udziały).
 * Zapis zawsze przez funkcję bazy (`run`) — baza pilnuje zasad i zwraca pełne podsumowanie; okna tylko sprawdzają wpis.
 */

const NOTE_LIMIT = 2000;
const ERROR_TEXT = tone('#ff9999');

/** Zapis funkcją bazy z oknem ładowania i komunikatem; `true` — zapisano (okno może się zamknąć). */
export type SettlementRun = (label: string, rpc: SettlementRpc, params: Record<string, unknown>, success?: string) => Promise<boolean>;

const settlementDay = (value: string | null | undefined) => {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <View style={styles.error} accessibilityRole="alert">
      <Feather name="alert-circle" size={15} color={ERROR_TEXT} />
      <Text style={[styles.errorText, kit.flex]}>{children}</Text>
    </View>
  );
}

function NoteInput({ value, onChange, placeholder, editable = true }: { value: string; onChange: (value: string) => void; placeholder?: string; editable?: boolean }) {
  return (
    <>
      <TextInput value={value} onChangeText={onChange} editable={editable} multiline maxLength={NOTE_LIMIT} placeholder={placeholder}
        placeholderTextColor={colors.text.tertiary} style={[kit.input, kit.multiline]} />
      <Text style={styles.counter}>{value.length}/{NOTE_LIMIT}</Text>
    </>
  );
}

function OptionRow({ value, onChange, label, hint, disabled = false }: { value: boolean; onChange: (value: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <View style={styles.option}>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ false: shade(0.4), true: glow(0.55) }}
        thumbColor={value ? colors.primary.gold : colors.text.secondary} accessibilityLabel={label} />
      <View style={kit.flex}>
        <Text style={kit.text}>{label}</Text>
        {hint ? <Text style={kit.muted}>{hint}</Text> : null}
      </View>
    </View>
  );
}

// MARK: Potwierdzenie

export type SettlementConfirm = {
  /** Zmiana klucza czyści wpisaną notatkę. */
  key: string;
  title: string;
  description?: string;
  body?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  note?: { label: string; required: boolean; placeholder?: string; initial?: string };
  option?: { label: string; hint?: string };
  run: (note: string, option: boolean) => Promise<boolean>;
};

/** Potwierdzenie czynności podsumowania z notatką (opcjonalną albo wymaganą — powód) i dodatkowym wyborem. */
export function SettlementConfirmSheet({ request, onClose }: { request: SettlementConfirm | null; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [option, setOption] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setNote(request?.note?.initial ?? '');
    setOption(false);
    setError('');
    // Nowe żądanie — nowa notatka (jak w CRM).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.key]);

  const close = () => {
    if (!saving) onClose();
  };
  const confirm = async () => {
    if (!request || saving) return;
    const trimmed = note.trim();
    if (request.note?.required && !trimmed) {
      setError(`Uzupełnij pole „${request.note.label}”.`);
      return;
    }
    setError('');
    setSaving(true);
    try {
      if (await request.run(trimmed, Boolean(request.option) && option)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={request !== null} title={request?.title ?? ''} onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={() => void confirm()} label={request?.confirmLabel ?? 'Zapisz'} saving={saving} danger={request?.danger} />}>
      {request?.description ? <Text style={kit.muted}>{request.description}</Text> : null}
      {request?.body}
      {request?.note ? (
        <>
          <Label>{request.note.label}{request.note.required ? ' *' : ' (opcjonalnie)'}</Label>
          <NoteInput value={note} onChange={(value) => { setNote(value); if (error) setError(''); }} placeholder={request.note.placeholder} editable={!saving} />
        </>
      ) : null}
      {request?.option ? <OptionRow value={option} onChange={setOption} label={request.option.label} hint={request.option.hint} disabled={saving} /> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Sheet>
  );
}

// MARK: Kwota netto i notatka pozycji

/** „Zmień netto”: kwota netto pozycji z powodem (wymaganym, gdy koszt niższy albo przychód wyższy niż w dokumentach). */
export function SettlementNetSheet({ line, onClose, save }: {
  line: SettlementLine | null;
  onClose: () => void;
  /** Zapis zmiany pozycji (pola jak `p_line` w save_event_settlement_line). */
  save: (line: SettlementLine, patch: Record<string, unknown>, message: string) => Promise<boolean>;
}) {
  const [net, setNet] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setNet(settlementMoneyInput(line?.net_amount));
    setReason(line?.note ?? '');
    setError('');
  }, [line?.key, line?.net_amount, line?.note]);

  const close = () => {
    if (!saving) onClose();
  };
  const submit = async (value: number | null) => {
    if (!line || saving) return;
    const amount = value ?? parseSettlementMoney(net);
    if (amount === null) {
      setError('Podaj kwotę netto (nie ujemną), np. 1250,00.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const ok = value !== null
        ? await save(line, { net_amount: value }, 'Przywrócono kwotę wyliczoną.')
        : await save(line, { net_amount: amount, note: reason.trim() }, 'Kwota netto zapisana i potwierdzona.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };
  const restorable = line && line.suggested_net != null && line.suggested_net !== line.net_amount ? line.suggested_net : null;

  return (
    <Sheet visible={line !== null} title="Kwota netto pozycji" onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={() => void submit(null)} label="Zapisz netto" saving={saving} />}>
      <Text style={kit.text}>{line?.name}</Text>
      {line?.gross_amount != null ? <Text style={kit.muted}>Brutto z dokumentu: {formatPln(line.gross_amount)}</Text> : null}
      <Label>Kwota netto (zł)</Label>
      <TextInput value={net} onChangeText={(value) => { setNet(value); if (error) setError(''); }} keyboardType="decimal-pad" editable={!saving}
        placeholder="0,00" placeholderTextColor={colors.text.tertiary} style={kit.input} autoFocus />
      <Label>Powód zmiany kwoty</Label>
      <Text style={kit.muted}>Wymagany, gdy koszt jest niższy albo przychód wyższy niż w dokumentach (zmienia podstawę prowizji).</Text>
      <NoteInput value={reason} onChange={setReason} placeholder="Np. faktura brutto 3 690 zł = 3 000 zł netto" editable={!saving} />
      {restorable !== null ? (
        <View style={kit.row}>
          <SmallButton label={`Przywróć wyliczone ${formatPln(restorable)}`} icon="rotate-ccw" disabled={saving} onPress={() => void submit(restorable)} />
        </View>
      ) : null}
      <Text style={kit.muted}>Zapisanie kwoty potwierdza netto tej pozycji.</Text>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Sheet>
  );
}

/** Notatka pozycji automatycznej. */
export function SettlementNoteSheet({ line, onClose, save }: {
  line: SettlementLine | null;
  onClose: () => void;
  save: (line: SettlementLine, patch: Record<string, unknown>, message: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setNote(line?.note ?? '');
  }, [line?.key, line?.note]);
  const close = () => {
    if (!saving) onClose();
  };
  const submit = async () => {
    if (!line || saving) return;
    setSaving(true);
    try {
      if (await save(line, { note: note.trim() }, 'Notatka zapisana.')) onClose();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet visible={line !== null} title="Notatka pozycji" subtitle={line?.name} onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={() => void submit()} label="Zapisz notatkę" saving={saving} />}>
      <NoteInput value={note} onChange={setNote} placeholder="Np. czego dotyczy korekta" editable={!saving} />
    </Sheet>
  );
}

// MARK: Pozycja dopisana ręcznie

const COST_CATEGORIES: SettlementCategory[] = ['subcontractor', 'direct_cost', 'team', 'external_commission'];

/** Sposób wpisania kosztu: kwota, pracownik (koszt firmy × godziny) albo pojazd (paliwo za km). */
type EntryMode = 'amount' | 'crew' | 'vehicle';
const ENTRY_MODES: { id: EntryMode; label: string }[] = [
  { id: 'amount', label: 'Kwota' },
  { id: 'crew', label: 'Pracownik' },
  { id: 'vehicle', label: 'Pojazd' },
];
const PAY_BASES: SettlementPayBasis[] = ['hourly', 'monthly', 'fixed'];

/**
 * Pozycja dopisana ręcznie: przychód albo koszt (rodzaj kosztu), nazwa, netto, notatka i „Gotówka z zysku”. Nowy koszt można
 * wyliczyć: pracownik — zasada wynagrodzenia z Personelu (albo wpisana) × godziny, koszt firmy liczy baza; pojazd — km × paliwo.
 */
/**
 * „Nowa pozycja” → Pracownik: wpisy czasu pracy osoby z dnia przed eventem, dni eventu i dnia po nim
 * (event_settlement_time_entries) — ile ma wpisane w czas pracy i ile przypada na event, z powiązaniem wpisu z eventem
 * (event_settlement_link_time_entry; zwraca podsumowanie, więc pozycja „Ekipa” od razu się przelicza). Jak `SettlementTimeEntries` w CRM.
 */
function SettlementTimeEntriesPanel({ eventId, employeeId, run, reloadKey, disabled, onData }: {
  eventId: string;
  employeeId: string;
  run: SettlementRun;
  reloadKey: number;
  disabled: boolean;
  onData: (data: SettlementTimeEntries | null) => void;
}) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; data: SettlementTimeEntries | null; error: string }>({
    status: 'loading', data: null, error: '',
  });
  const [request, setRequest] = useState(0);
  const [pending, setPending] = useState('');
  useEffect(() => {
    let active = true;
    setState((current) => ({ status: 'loading', data: current.data, error: '' }));
    fetchSettlementTimeEntries(eventId, employeeId).then(
      (data) => {
        if (!active) return;
        setState({ status: 'ready', data, error: '' });
        onData(data);
      },
      (reason: unknown) => {
        if (!active) return;
        setState({ status: 'error', data: null, error: reason instanceof Error ? reason.message : 'Nie udało się wczytać czasu pracy.' });
        onData(null);
      },
    );
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, employeeId, request, reloadKey]);

  const days = useMemo(() => {
    const groups = new Map<string, SettlementTimeEntries['entries']>();
    for (const entry of state.data?.entries ?? []) groups.set(entry.day, [...(groups.get(entry.day) ?? []), entry]);
    return [...groups.entries()];
  }, [state.data]);

  const link = async (entryId: string, next: boolean) => {
    setPending(entryId);
    try {
      const ok = await run(next ? 'Wiążę wpis z eventem…' : 'Odpinam wpis…', 'event_settlement_link_time_entry',
        { p_event_id: eventId, p_entry_id: entryId, p_link: next }, next ? 'Wpis powiązany z eventem.' : 'Wpis odpięty od eventu.');
      if (ok) setRequest((current) => current + 1);
    } finally {
      setPending('');
    }
  };

  const data = state.data;
  return (
    <View style={styles.summary}>
      <View style={styles.between}>
        <Text style={[kit.text, styles.strong]}>Czas pracy wokół eventu</Text>
        {state.status === 'loading' ? <ActivityIndicator color={colors.primary.gold} /> : null}
      </View>
      {data ? (
        <Text style={kit.text}>
          W czasie pracy: {settlementMinutesLabel(data.total_minutes)} · Na ten event:{' '}
          <Text style={styles.accentText}>{settlementMinutesLabel(data.event_minutes)}</Text>
        </Text>
      ) : null}
      {state.status === 'error' ? (
        <>
          <ErrorText>{state.error}</ErrorText>
          <SmallButton label="Spróbuj ponownie" icon="refresh-cw" disabled={disabled} onPress={() => setRequest((current) => current + 1)} />
        </>
      ) : null}
      {data && !days.length ? <Text style={kit.muted}>Brak zakończonych wpisów czasu pracy od dnia przed eventem do dnia po nim.</Text> : null}
      {data
        ? days.map(([day, entries]) => (
          <View key={day} style={styles.timeDay}>
            <Text style={styles.timeDayLabel}>{settlementTimeDayLabel(day, data).toUpperCase()}</Text>
            {entries.map((entry) => (
              <View key={entry.id} style={styles.timeRow}>
                <View style={styles.between}>
                  <Text style={kit.text}>{settlementTimeRange(entry)} · {settlementMinutesLabel(entry.minutes)}</Text>
                  {entry.linked ? <Text style={[kit.muted, styles.ok]}>Powiązany z eventem</Text> : null}
                </View>
                <Text style={kit.muted} numberOfLines={2}>
                  {entry.title ?? (data.details ? 'Bez tytułu' : 'Wpis czasu pracy')}{entry.description ? ` — ${entry.description}` : ''}
                </Text>
                {entry.other_event ? (
                  <Text style={kit.muted}>Inny event{entry.other_event_name ? `: ${entry.other_event_name}` : ''}</Text>
                ) : !entry.linked && entry.window_minutes > 0 ? (
                  <Text style={styles.accent}>W godzinach eventu: {settlementMinutesLabel(entry.window_minutes)}</Text>
                ) : null}
                {entry.locked ? (
                  <Text style={kit.muted}>{entry.locked_reason ?? 'Bez zmian.'}</Text>
                ) : data.can_link && !entry.other_event ? (
                  <TouchableOpacity onPress={() => void link(entry.id, !entry.linked)} disabled={disabled || Boolean(pending)} style={styles.linkRow}
                    accessibilityRole="button">
                    {pending === entry.id ? <ActivityIndicator color={colors.primary.gold} /> : (
                      <Feather name={entry.linked ? 'x-circle' : 'link'} size={15} color={colors.primary.gold} />
                    )}
                    <Text style={styles.link}>{entry.linked ? 'Odepnij od eventu' : 'Powiąż z eventem'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>
        ))
        : null}
      {data ? (
        <Text style={kit.muted}>
          Na event liczy się cały wpis powiązany z eventem, a z wpisu bez eventu — część w godzinach eventu (tak samo liczy pozycja „Ekipa”).
          Powiąż przygotowanie i powrót z dnia przed i po evencie, jeśli były pracą przy tym evencie.
          {data.can_link ? '' : ' Wpisy wiąże się, gdy podsumowanie jest w szkicu.'}
        </Text>
      ) : null}
    </View>
  );
}

export function SettlementManualLineSheet({ target, eventId, run, onClose }: {
  /** Edytowana pozycja ręczna, `'new'` — nowa, `null` — okno zamknięte. */
  target: SettlementLine | 'new' | null;
  eventId: string;
  run: SettlementRun;
  onClose: () => void;
}) {
  const line = target && target !== 'new' ? target : null;
  const [kind, setKind] = useState<SettlementLineKind>('cost');
  const [category, setCategory] = useState<SettlementCategory>('direct_cost');
  const [name, setName] = useState('');
  const [net, setNet] = useState('');
  const [note, setNote] = useState('');
  const [cash, setCash] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<EntryMode>('amount');
  const [presets, setPresets] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; data: SettlementCostPresets | null; error: string }>({
    status: 'idle', data: null, error: '',
  });
  const [presetsRequest, setPresetsRequest] = useState(0);
  const [employeeId, setEmployeeId] = useState('');
  const [custom, setCustom] = useState(false);
  const [basis, setBasis] = useState<SettlementPayBasis>('monthly');
  const [amount, setAmount] = useState('');
  const [rateBasis, setRateBasis] = useState<SettlementRateBasis>('net');
  // Domyślnie gotówka z zysku — wpisana kwota to wypłata na rękę, nie koszt firmy.
  const [payForm, setPayForm] = useState<SettlementPayForm>('cash');
  const [hours, setHours] = useState('');
  // Czas pracy wokół eventu: godziny na event podpowiadają się w polu, dopóki ich nie zmienisz.
  const [timeData, setTimeData] = useState<SettlementTimeEntries | null>(null);
  const [hoursTouched, setHoursTouched] = useState(false);
  const [timeReload, setTimeReload] = useState(0);
  const [payCost, setPayCost] = useState<{ cost: SettlementPayCost | null; loading: boolean; error: string }>({ cost: null, loading: false, error: '' });
  const [vehicleId, setVehicleId] = useState('');
  const [km, setKm] = useState('');
  const targetKey = target === 'new' ? 'new' : target?.key ?? '';
  useEffect(() => {
    setKind(line?.kind ?? 'cost');
    setCategory(line && line.kind === 'cost' && COST_CATEGORIES.includes(line.category) ? line.category : 'direct_cost');
    setName(line?.name ?? '');
    setNet(line ? settlementMoneyInput(line.net_amount) : '');
    setNote(line?.note ?? '');
    setCash(line?.cash_payout ?? false);
    setError('');
    setMode('amount');
    setEmployeeId('');
    setCustom(false);
    setAmount('');
    setHours('');
    setTimeData(null);
    setHoursTouched(false);
    setVehicleId('');
    setKm('');
    setPresets({ status: 'idle', data: null, error: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  const calculated = !line && target === 'new' && kind === 'cost' && mode !== 'amount';
  // Pracownicy i pojazdy wczytują się przy pierwszym wyborze „Pracownik” / „Pojazd” (i przy „Spróbuj ponownie”).
  useEffect(() => {
    if (calculated && presets.status === 'idle') setPresetsRequest((current) => current + 1);
  }, [calculated, presets.status]);
  useEffect(() => {
    if (presetsRequest === 0) return;
    let active = true;
    setPresets({ status: 'loading', data: null, error: '' });
    fetchSettlementCostPresets(eventId).then(
      (data) => { if (active) setPresets({ status: 'ready', data, error: '' }); },
      (reason: unknown) => {
        if (active) setPresets({ status: 'error', data: null, error: reason instanceof Error ? reason.message : 'Nie udało się wczytać pracowników i pojazdów.' });
      },
    );
    return () => { active = false; };
  }, [presetsRequest, eventId]);

  const employee = presets.data?.employees.find((item) => item.employee_id === employeeId) ?? null;
  const vehicle = presets.data?.vehicles.find((item) => item.vehicle_id === vehicleId) ?? null;
  const profileCost = employee && (employee.hourly_cost != null || employee.fixed_cost != null) ? employee : null;
  const useCustom = calculated && mode === 'crew' && Boolean(employee) && (custom || !profileCost);
  const amountValue = parseSettlementMoney(amount);

  // Koszt firmy dla wpisanej zasady — liczy baza (ZUS, podatki, CIT i dywidenda jak w Personelu).
  useEffect(() => {
    if (!useCustom || amountValue === null || amountValue <= 0) {
      setPayCost({ cost: null, loading: false, error: '' });
      return;
    }
    let active = true;
    setPayCost({ cost: null, loading: true, error: '' });
    const timer = setTimeout(() => {
      fetchSettlementPayCost(eventId, settlementPayInput(payForm, basis, amountValue, rateBasis)).then(
        (cost) => { if (active) setPayCost({ cost, loading: false, error: '' }); },
        (reason: unknown) => {
          if (active) setPayCost({ cost: null, loading: false, error: reason instanceof Error ? reason.message : 'Nie udało się policzyć kosztu firmy.' });
        },
      );
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [useCustom, amountValue, basis, rateBasis, payForm, eventId]);

  const crewCost = useCustom ? payCost.cost : profileCost;
  const fixed = useCustom ? basis === 'fixed' : profileCost?.fixed_cost != null;
  const hoursValue = parseSettlementHours(hours);
  const crewTotal = crewCost ? settlementCrewCost(crewCost, fixed ? null : hoursValue) : null;
  const kmValue = parseSettlementKm(km);
  const vehicleTotal = vehicle ? settlementVehicleCost(vehicle.cost_per_km_net, kmValue) : null;
  // Osoba w ekipie z wynagrodzeniem w Personelu: czas pracy na event liczy pozycja „Ekipa” — tu tylko praca spoza czasu pracy.
  const crewCounts = Boolean(employee && profileCost && (employee.in_crew || timeData?.in_crew));
  const eventHoursHint = timeData ? settlementMinutesLabel(timeData.event_minutes) : '';
  useEffect(() => {
    if (hoursTouched || fixed) return;
    setHours(crewCounts || !timeData ? '' : settlementHoursInput(timeData.event_minutes));
  }, [timeData, crewCounts, hoursTouched, fixed]);
  const canSaveProfile = useCustom && basis !== 'fixed' && Boolean(timeData?.can_save_profile) && employee?.source !== 'contract' && Boolean(payCost.cost);
  // Zasada z formularza jako wynagrodzenie w karcie pracownika (Umowy i rozliczenia) — koszt czasu pracy liczy wtedy „Ekipa”.
  const saveProfile = async () => {
    if (!employee || amountValue === null || amountValue <= 0) return setError('Podaj kwotę wynagrodzenia.');
    setError('');
    const ok = await run('Zapisuję wynagrodzenie…', 'event_settlement_save_pay_profile', {
      p_event_id: eventId,
      p_employee_id: employee.employee_id,
      p_pay: settlementPayProfileInput(payForm, basis, amountValue, rateBasis),
      p_expected_updated_at: timeData?.profile?.updated_at ?? null,
    }, `Wynagrodzenie zapisane w karcie pracownika (${employee.name} → Umowy i rozliczenia).`);
    if (!ok) return;
    setCustom(false);
    setHoursTouched(false);
    setPresets({ status: 'idle', data: null, error: '' });
    setTimeReload((current) => current + 1);
  };
  const employeeOptions = useMemo(() => {
    const list = presets.data?.employees ?? [];
    return [...list.filter((item) => item.in_crew), ...list.filter((item) => !item.in_crew)].map((item) => ({
      id: item.employee_id, label: item.name, detail: item.in_crew ? 'W ekipie eventu' : undefined,
    }));
  }, [presets.data]);
  const vehicleOptions = useMemo(() => (presets.data?.vehicles ?? []).map((item) => ({
    id: item.vehicle_id, label: item.name, detail: item.in_logistics ? 'W logistyce eventu' : undefined,
  })), [presets.data]);

  const changeMode = (next: EntryMode) => {
    setMode(next);
    setError('');
    if (next === 'crew') setCategory('team');
    if (next === 'vehicle') setCategory('direct_cost');
  };
  const joinNote = (auto: string) => [auto, note.trim()].filter(Boolean).join('\n').slice(0, NOTE_LIMIT);

  const close = () => {
    if (!saving) onClose();
  };
  const submit = async () => {
    if (!target || saving) return;
    let lineName = name.trim();
    let value: number | null = parseSettlementMoney(net);
    let lineNote = note.trim();
    let lineCategory: SettlementCategory = kind === 'revenue' ? 'revenue' : category;
    let lineCash = kind === 'cost' && cash;
    if (calculated && mode === 'crew') {
      if (!employee) return setError('Wybierz pracownika.');
      if (useCustom && payCost.loading) return setError('Chwila — liczę koszt firmy.');
      if (!crewCost) return setError(useCustom ? 'Podaj zasadę wynagrodzenia i kwotę — koszt firmy policzy się sam.' : 'Brak kosztu firmy dla tej osoby.');
      if (!fixed && hoursValue === null) {
        return setError(crewCounts
          ? `Czas pracy na ten event (${eventHoursHint || '0 h'}) liczy pozycja „Ekipa: ${employee.name}”. Wpisz tylko dodatkowe godziny spoza czasu pracy (np. 2) albo zamknij okno.`
          : 'Podaj liczbę godzin pracy w evencie (np. 8 albo 7,5) — albo powiąż wpisy czasu pracy z eventem.');
      }
      if (crewTotal === null) return setError('Nie udało się policzyć kosztu.');
      lineName = settlementCrewLineName(employee.name, hoursValue, fixed);
      value = crewTotal;
      lineNote = joinNote(settlementCrewLineNote(useCustom ? payCost.cost?.summary ?? '' : employee.summary, crewCost, hoursValue));
      lineCategory = 'team';
      // Koszt firmy z wynagrodzenia zawiera już ZUS / podatki albo CIT i dywidendę (wypłata z zysku).
      lineCash = false;
    } else if (calculated && mode === 'vehicle') {
      if (!vehicle) return setError('Wybierz pojazd.');
      if (vehicle.cost_per_km_net == null) return setError('Ten pojazd nie ma kosztu paliwa za km — wybierz „Kwota” i wpisz koszt.');
      if (kmValue === null) return setError('Podaj liczbę kilometrów (np. 120).');
      lineName = settlementVehicleLineName(vehicle.name, kmValue);
      value = vehicleTotal;
      lineNote = joinNote(settlementVehicleLineNote(vehicle, kmValue));
      lineCategory = 'direct_cost';
    } else {
      if (!lineName || lineName.length > 300) return setError('Podaj nazwę pozycji (do 300 znaków).');
      if (value === null) {
        return setError('Podaj kwotę netto (nie ujemną) z dokładnością do grosza, np. 1250,00. Korektę przychodu wystawia się fakturą korygującą.');
      }
    }
    if (value === null) return setError('Nie udało się policzyć kwoty.');
    setError('');
    setSaving(true);
    try {
      const ok = await run(line ? 'Zapisuję pozycję…' : 'Dodaję pozycję…', 'save_event_settlement_line', {
        p_event_id: eventId,
        p_line: {
          source_type: 'manual',
          ...(line?.line_id ? { line_id: line.line_id } : {}),
          kind,
          category: lineCategory,
          name: lineName.slice(0, 300),
          net_amount: value,
          included: line ? line.included : true,
          note: lineNote,
          cash_payout: lineCash,
        },
      }, line ? 'Pozycja zapisana.' : 'Pozycja dodana do podsumowania.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const presetsState = presets.status === 'error' ? (
    <>
      <ErrorText>{presets.error}</ErrorText>
      <SmallButton label="Spróbuj ponownie" icon="refresh-cw" disabled={saving} onPress={() => setPresets({ status: 'idle', data: null, error: '' })} />
    </>
  ) : presets.status !== 'ready' ? (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.primary.gold} />
      <Text style={kit.muted}>{mode === 'crew' ? 'Wczytuję pracowników i zasady wynagrodzenia…' : 'Wczytuję pojazdy i koszt paliwa…'}</Text>
    </View>
  ) : null;

  return (
    <Sheet visible={target !== null} title={line ? 'Edytuj pozycję dopisaną ręcznie' : 'Nowa pozycja'} onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={() => void submit()} label={line ? 'Zapisz pozycję' : 'Dodaj pozycję'} saving={saving} />}>
      <Label>Rodzaj</Label>
      <Segmented value={kind} onChange={(value) => { setKind(value); if (value === 'revenue') setMode('amount'); }}
        options={[{ id: 'revenue', label: 'Przychód' }, { id: 'cost', label: 'Koszt' }]} />
      {kind === 'cost' && !line ? (
        <>
          <Label>Wylicz koszt</Label>
          <Segmented value={mode} onChange={changeMode} options={ENTRY_MODES} />
        </>
      ) : null}
      {kind === 'cost' && !calculated ? (
        <>
          <Label>Rodzaj kosztu</Label>
          <SelectField value={category} onChange={(value) => setCategory(value as SettlementCategory)}
            options={COST_CATEGORIES.map((option) => ({ id: option, label: SETTLEMENT_CATEGORY_LABELS[option] }))} />
          <Text style={kit.muted}>{SETTLEMENT_CATEGORY_HINTS[category]}</Text>
        </>
      ) : null}
      {calculated && mode === 'crew' ? (
        presetsState ?? (
          <>
            <Label>Pracownik</Label>
            <SelectField value={employeeId} onChange={(value) => { setEmployeeId(value); setCustom(false); setError(''); setTimeData(null); setHoursTouched(false); setHours(''); }} options={employeeOptions}
              placeholder="Wybierz pracownika…" emptyText="Brak aktywnych pracowników." />
            {employee ? (
              <View style={styles.summary}>
                <Text style={kit.text}>{employee.summary}</Text>
                {employee.in_crew ? (
                  <Text style={styles.warning}>
                    Ta osoba jest już w ekipie eventu (pozycja „Ekipa: {employee.name}”). Dodaj tylko pracę, której tam nie ma — inaczej koszt policzy się dwa razy.
                  </Text>
                ) : null}
              </View>
            ) : null}
            {employee ? (
              <SettlementTimeEntriesPanel key={employee.employee_id} eventId={eventId} employeeId={employee.employee_id} run={run} reloadKey={timeReload}
                disabled={saving} onData={setTimeData} />
            ) : null}
            {profileCost ? (
              <OptionRow value={custom} onChange={setCustom} label="Inna zasada niż w Personelu" hint="Stawka, pensja albo ryczałt tylko dla tej pozycji" disabled={saving} />
            ) : null}
            {useCustom ? (
              <>
                <Label>Zasada wynagrodzenia</Label>
                <Segmented value={basis} onChange={setBasis} options={PAY_BASES.map((option) => ({ id: option, label: SETTLEMENT_PAY_BASIS_LABELS[option] }))} />
                <Label>Forma wypłaty</Label>
                <View style={styles.choices} accessibilityRole="radiogroup">
                  {SETTLEMENT_PAY_FORMS.map((option) => {
                    const active = payForm === option.id;
                    return (
                      <TouchableOpacity key={option.id} onPress={() => setPayForm(option.id)} disabled={saving} style={[styles.choice, active && styles.choiceActive]}
                        accessibilityRole="radio" accessibilityState={{ checked: active }}>
                        <Text style={[kit.text, active && styles.accentText]}>{option.label}</Text>
                        {active ? <Text style={kit.muted}>{option.hint}</Text> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Label>{settlementPayAmountLabel(payForm, basis)}</Label>
                <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!saving} style={kit.input}
                  placeholder={basis === 'monthly' ? 'Np. 5000' : basis === 'hourly' ? 'Np. 35' : 'Np. 600'} placeholderTextColor={colors.text.tertiary} />
                {payForm === 'employment' || payForm === 'mandate' ? (
                  <>
                    <Label>Kwota w umowie</Label>
                    <Segmented value={rateBasis} onChange={setRateBasis} options={[{ id: 'net', label: 'Netto (na rękę)' }, { id: 'gross', label: 'Brutto' }]} />
                  </>
                ) : null}
                {payCost.loading ? (
                  <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Liczę koszt firmy…</Text></View>
                ) : payCost.error ? (
                  <ErrorText>{payCost.error}</ErrorText>
                ) : (
                  <Text style={payCost.cost ? kit.text : kit.muted}>
                    {payCost.cost?.summary ?? 'Wpisz kwotę — koszt firmy (z ZUS / podatkami albo z CIT i dywidendą) policzy się sam.'}
                  </Text>
                )}
                {canSaveProfile && employee ? (
                  <>
                    <SmallButton label="Zapisz jako wynagrodzenie w karcie pracownika" icon="user-check" disabled={saving} onPress={() => void saveProfile()} />
                    <Text style={kit.muted}>
                      {basis === 'monthly' ? 'Pensja' : 'Stawka'} trafi do zakładki „Umowy i rozliczenia” pracownika{timeData?.profile ? ' (zastąpi obecne wynagrodzenie)' : ''}.
                      Czas pracy powiązany z eventem policzy wtedy pozycja „Ekipa: {employee.name}” — tej pozycji nie trzeba już dodawać.
                    </Text>
                  </>
                ) : null}
              </>
            ) : null}
            {employee && !fixed ? (
              <>
                <Label>{crewCounts ? 'Dodatkowe godziny (poza czasem pracy)' : 'Godziny pracy w evencie'}</Label>
                <TextInput value={hours} onChangeText={(value) => { setHours(value); setHoursTouched(true); }} keyboardType="decimal-pad" editable={!saving}
                  style={kit.input} placeholder={crewCounts ? 'Np. 2' : 'Np. 8'} placeholderTextColor={colors.text.tertiary} />
                <Text style={kit.muted}>
                  {crewCounts
                    ? `Czas pracy na ten event (${eventHoursHint || '0 h'}) liczy już pozycja „Ekipa: ${employee.name}” według wynagrodzenia z Personelu.`
                    : timeData
                      ? `Z czasu pracy na ten event: ${eventHoursHint} — możesz zmienić.`
                      : 'Wpisz godziny albo powiąż wpisy czasu pracy z eventem.'}
                </Text>
              </>
            ) : null}
            {employee && crewTotal !== null ? (
              <Text style={kit.text}>Koszt firmy w podsumowaniu: <Text style={styles.accentText}>{formatPln(crewTotal)}</Text> · Ekipa</Text>
            ) : null}
          </>
        )
      ) : null}
      {calculated && mode === 'vehicle' ? (
        presetsState ?? (
          <>
            <Label>Pojazd</Label>
            <SelectField value={vehicleId} onChange={(value) => { setVehicleId(value); setError(''); }} options={vehicleOptions}
              placeholder="Wybierz pojazd…" emptyText="Brak pojazdów floty." />
            {vehicle ? (
              <View style={styles.summary}>
                <Text style={kit.text}>{vehicle.summary}</Text>
                {vehicle.in_logistics ? (
                  <Text style={styles.warning}>
                    Pojazd jest w logistyce eventu{vehicle.logistics_net != null ? ` (${formatPln(vehicle.logistics_net)} netto)` : ''} — paliwo, opłaty i wynajem liczą się już w pozycjach „Logistyka”. Dodaj tylko dodatkowy przejazd.
                  </Text>
                ) : null}
              </View>
            ) : null}
            {vehicle && vehicle.cost_per_km_net != null ? (
              <>
                <Label>Kilometry</Label>
                <TextInput value={km} onChangeText={setKm} keyboardType="decimal-pad" editable={!saving} style={kit.input} placeholder="Np. 120"
                  placeholderTextColor={colors.text.tertiary} />
              </>
            ) : null}
            {vehicle && vehicleTotal !== null ? (
              <Text style={kit.text}>Paliwo: <Text style={styles.accentText}>{formatPln(vehicleTotal)}</Text> netto · Koszt bezpośredni</Text>
            ) : null}
          </>
        )
      ) : null}
      {!calculated ? (
        <>
          <Label>Nazwa</Label>
          <TextInput value={name} onChangeText={setName} maxLength={300} editable={!saving} style={kit.input} placeholderTextColor={colors.text.tertiary}
            placeholder={kind === 'revenue' ? 'Np. dopłata klienta gotówką' : 'Np. wynajem namiotu'} />
          <Label>Kwota netto (zł)</Label>
          <TextInput value={net} onChangeText={setNet} keyboardType="decimal-pad" editable={!saving} style={kit.input} placeholder="0,00"
            placeholderTextColor={colors.text.tertiary} />
          {kind === 'cost' ? (
            <OptionRow value={cash} onChange={setCash} label={SETTLEMENT_CASH_LABEL} disabled={saving}
              hint={`${SETTLEMENT_CASH_HINT} Nie włączaj, gdy kwota zawiera już ten koszt (np. wyliczona z wynagrodzenia „wypłata z zysku”).`} />
          ) : null}
        </>
      ) : null}
      <Label>{calculated ? 'Notatka (opcjonalnie — wyliczenie dopisze się samo)' : 'Notatka (opcjonalnie)'}</Label>
      <NoteInput value={note} onChange={setNote} editable={!saving} />
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Sheet>
  );
}

// MARK: Faktura kosztowa

type LinkCategory = 'subcontractor' | 'direct_cost';

/**
 * „Dodaj fakturę kosztową”: faktury działalności eventu (KSeF i spoza KSeF; numer, sprzedawca, NIP, pozycja albo kwota),
 * „Pokaż więcej faktur” (po 30, do 300), skan dokumentu spoza KSeF (`onScan` — skaner wraca z nowym dokumentem jako
 * `preselected`), potem część brutto, rodzaj kosztu i nazwa → link_event_cost_invoice.
 */
export function SettlementCostInvoiceSheet({ visible, eventId, preselected, run, onClose, onForbidden, onScan }: {
  visible: boolean;
  eventId: string;
  /** Dokument wybrany z góry (np. zeskanowany przed chwilą). */
  preselected: CostInvoiceCandidate | null;
  run: SettlementRun;
  onClose: () => void;
  /** Brak dostępu do finansów eventu (42501) — przycisk znika. */
  onForbidden: () => void;
  onScan: () => void;
}) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(COST_INVOICE_PAGE);
  const [candidates, setCandidates] = useState<CostInvoiceCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [forbidden, setForbidden] = useState('');
  const [selected, setSelected] = useState<CostInvoiceCandidate | null>(null);
  const [part, setPart] = useState('');
  const [category, setCategory] = useState<LinkCategory>('direct_cost');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const onForbiddenRef = useRef(onForbidden);
  onForbiddenRef.current = onForbidden;

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setLimit(COST_INVOICE_PAGE);
    setForbidden('');
    setSelected(preselected);
    setPart('');
    setCategory('direct_cost');
    setName('');
    setError(preselected && !(preselected.gross && preselected.gross > 0)
      ? 'Dokument nie ma kwoty brutto — uzupełnij ją w Finansach, aby przypisać go do eventu.' : '');
  }, [visible, preselected]);

  useEffect(() => {
    if (!visible || selected) return;
    const request = ++sequence.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      const result = await listCostInvoiceCandidates(eventId, search, limit);
      if (request !== sequence.current) return;
      setLoading(false);
      if (result.status !== 'ready') {
        setCandidates([]);
        if (result.status === 'forbidden') {
          setForbidden(result.message);
          onForbiddenRef.current();
        } else {
          setListError(result.message);
        }
        return;
      }
      setListError('');
      setCandidates(result.candidates);
    }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [visible, eventId, search, limit, selected]);

  const close = () => {
    if (!saving) onClose();
  };
  const submit = async () => {
    if (!selected || saving) return;
    let gross: number | null = null;
    if (part.trim()) {
      gross = parseSettlementMoney(part);
      if (gross === null || gross <= 0) {
        setError('Podaj dodatnią część brutto z dokładnością do grosza albo zostaw puste pole (cała pozostała kwota).');
        return;
      }
    }
    setError('');
    setSaving(true);
    try {
      const ok = await run('Przypisuję fakturę…', 'link_event_cost_invoice', {
        p_event_id: eventId,
        p_source: selected.source,
        p_invoice_id: selected.id,
        p_gross_amount: gross,
        p_category: category,
        p_name: name.trim() || null,
      }, 'Faktura kosztowa przypisana do eventu.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const footer = forbidden || !selected
    ? <TouchableOpacity onPress={close} style={kit.secondary} accessibilityRole="button"><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>
    : <SheetActions onCancel={close} onConfirm={() => void submit()} label="Przypisz fakturę" saving={saving} />;

  return (
    <Sheet visible={visible} title="Dodaj fakturę kosztową" width={720} onClose={close} footer={footer}>
      {forbidden ? <ErrorText>{forbidden}</ErrorText> : !selected ? (
        <>
          <Text style={kit.muted}>
            Faktury kosztowe działalności eventu, najbliższe dacie eventu i jeszcze nie w pełni przypisane. Szukaj po numerze, sprzedawcy,
            NIP, pozycji albo kwocie.
          </Text>
          <View style={styles.search}>
            <Feather name="search" size={16} color={colors.text.tertiary} />
            <TextInput value={search} onChangeText={(value) => { setSearch(value); setLimit(COST_INVOICE_PAGE); }} placeholder="Numer, sprzedawca, NIP, pozycja albo kwota…"
              placeholderTextColor={colors.text.tertiary} style={styles.searchInput} autoCorrect={false} />
          </View>
          <TouchableOpacity onPress={onScan} style={styles.linkRow} accessibilityRole="button">
            <Feather name="camera" size={15} color={colors.primary.gold} />
            <Text style={styles.link}>Nie ma jej na liście? Zeskanuj dokument spoza KSeF (odczyt AI) — wróci tu do przypisania</Text>
          </TouchableOpacity>
          {listError ? <ErrorText>{listError}</ErrorText> : null}
          {loading && !candidates.length ? (
            <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Szukam faktur…</Text></View>
          ) : !candidates.length && !listError ? (
            <Text style={[kit.muted, styles.empty]}>{search.trim() ? 'Brak faktur pasujących do wyszukiwania.' : 'Brak faktur kosztowych do przypisania.'}</Text>
          ) : (
            candidates.map((candidate) => (
              <TouchableOpacity key={`${candidate.source}:${candidate.id}`} onPress={() => { setSelected(candidate); setError(''); }} style={styles.pick}
                accessibilityRole="button">
                <View style={styles.pickHead}>
                  <View style={kit.flex}>
                    <Text style={kit.text}>{candidate.sellerName || 'Sprzedawca nieznany'}{candidate.sellerNip ? ` · NIP ${candidate.sellerNip}` : ''}</Text>
                    <Text style={kit.muted}>
                      {[candidate.number || 'bez numeru', settlementDay(candidate.issueDate), candidate.source === 'ksef' ? 'KSeF' : 'spoza KSeF'].filter(Boolean).join(' · ')}
                    </Text>
                    {candidate.firstItem ? <Text style={kit.muted} numberOfLines={2}>{candidate.firstItem}</Text> : null}
                  </View>
                  <View style={styles.amounts}>
                    <Text style={kit.text}>{formatPln(candidate.gross)} brutto</Text>
                    <Text style={kit.muted}>{formatPln(candidate.net)} netto</Text>
                    {candidate.allocated > 0 ? <Text style={styles.accent}>do przypisania: {formatPln(candidate.remainingGross)}</Text> : null}
                  </View>
                </View>
                {candidate.linkedToEvent ? <Text style={styles.warning}>Część tej faktury jest już przypisana do tego eventu</Text> : null}
              </TouchableOpacity>
            ))
          )}
          {!loading && candidates.length >= limit && limit < COST_INVOICE_MAX ? (
            <View style={kit.row}>
              <SmallButton label="Pokaż więcej faktur" icon="chevrons-down" onPress={() => setLimit((current) => Math.min(COST_INVOICE_MAX, current + COST_INVOICE_PAGE))} />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <TouchableOpacity onPress={() => { setSelected(null); setError(''); }} disabled={saving} style={styles.linkRow} accessibilityRole="button">
            <Feather name="arrow-left" size={15} color={colors.primary.gold} />
            <Text style={styles.link}>Wybierz inną fakturę</Text>
          </TouchableOpacity>
          <View style={styles.summary}>
            <Text style={kit.text}>{selected.sellerName || 'Sprzedawca nieznany'} · {selected.number || 'bez numeru'}</Text>
            <Text style={kit.muted}>{formatPln(selected.gross)} brutto · {formatPln(selected.net)} netto{selected.issueDate ? ` · ${settlementDay(selected.issueDate)}` : ''}</Text>
            <Text style={styles.accent}>Pozostało do przypisania: {formatPln(selected.remainingGross)} brutto</Text>
          </View>
          <Label>Część brutto dla tego eventu (opcjonalnie)</Label>
          <TextInput value={part} onChangeText={setPart} keyboardType="decimal-pad" editable={!saving} style={kit.input}
            placeholder={`Cała pozostała kwota (${formatPln(selected.remainingGross)})`} placeholderTextColor={colors.text.tertiary} />
          <Text style={kit.muted}>Puste pole = cała pozostała kwota. Netto pozycji wyliczy baza z faktury.</Text>
          <Label>Rodzaj kosztu</Label>
          <View style={styles.choices}>
            {(['subcontractor', 'direct_cost'] as LinkCategory[]).map((option) => {
              const active = category === option;
              return (
                <TouchableOpacity key={option} onPress={() => setCategory(option)} disabled={saving} style={[styles.choice, active && styles.choiceActive]}
                  accessibilityRole="radio" accessibilityState={{ checked: active }}>
                  <Text style={[kit.text, active && styles.accentText]}>{SETTLEMENT_CATEGORY_LABELS[option]}</Text>
                  <Text style={kit.muted}>{SETTLEMENT_CATEGORY_HINTS[option]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Label>Nazwa pozycji (opcjonalnie)</Label>
          <TextInput value={name} onChangeText={setName} maxLength={300} editable={!saving} style={kit.input}
            placeholder="Domyślnie: sprzedawca — pozycja — numer faktury" placeholderTextColor={colors.text.tertiary} />
          {error ? <ErrorText>{error}</ErrorText> : null}
        </>
      )}
    </Sheet>
  );
}

// MARK: Sprzedawcy zewnętrzni

const paymentLabel = (method: string | null | undefined) =>
  method ? COMMISSION_PAYMENT_LABELS[method as CommissionPaymentMethod] ?? method : '';

/**
 * „Dodaj sprzedawcę”: sprzedawca zewnętrzny (podpowiedzi: osoba kontaktowa, kontakt rozliczeniowy, pracownicy klienta),
 * stawka % od zysku z karty albo inna dla tego eventu (z powodem) → add_event_settlement_seller. Także dowolna osoba
 * z kontaktów (u548): stawka i sposób wypłaty → kartę sprzedawcy i warunki marki eventu zakłada baza
 * (add_event_settlement_contact_seller).
 */
const SELLER_PAYMENT_OPTIONS = (Object.keys(COMMISSION_PAYMENT_LABELS) as CommissionPaymentMethod[])
  .map((id) => ({ id, label: COMMISSION_PAYMENT_LABELS[id] }));

export function SettlementAddSellerSheet({ visible, eventId, run, onClose }: {
  visible: boolean; eventId: string; run: SettlementRun; onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<SellerCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [selected, setSelected] = useState<SellerCandidate | null>(null);
  const [customRate, setCustomRate] = useState(false);
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<CommissionPaymentMethod>('cash_dividend');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setSelected(null);
    setCustomRate(false);
    setRate('');
    setReason('');
    setMethod('cash_dividend');
    setError('');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const request = ++sequence.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await listSellerCandidates(eventId, search);
        if (request !== sequence.current) return;
        setListError('');
        setCandidates(rows);
      } catch (cause) {
        if (request !== sequence.current) return;
        setCandidates([]);
        setListError(cause instanceof Error ? cause.message : 'Nie udało się wczytać sprzedawców.');
      } finally {
        if (request === sequence.current) setLoading(false);
      }
    }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [visible, eventId, search]);

  const close = () => {
    if (!saving) onClose();
  };
  const fromContacts = selected?.kind === 'contact';
  const hasCardRate = Number(selected?.rate) > 0;
  const needsRate = selected ? !fromContacts && (customRate || !hasCardRate) : false;
  const submitContact = async (candidate: SellerCandidate) => {
    const value = parseSettlementPercent(rate);
    if (value === null || value <= 0) {
      setError('Podaj stawkę większą od 0% (najwyżej 100%, do 0,01).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const ok = await run('Dodaję sprzedawcę…', 'add_event_settlement_contact_seller', {
        p_event_id: eventId,
        p_contact_id: candidate.contactId,
        p_rate: value,
        p_payment_method: method,
      }, candidate.partnerId
        ? 'Sprzedawca dodany do podsumowania — stawka zapisana na jego karcie, prowizja przeliczona.'
        : 'Sprzedawca dodany do podsumowania — utworzono kartę sprzedawcy, prowizja przeliczona.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };
  const submit = async () => {
    if (!selected || saving) return;
    if (selected.kind === 'contact') {
      await submitContact(selected);
      return;
    }
    let value: number | null = null;
    if (needsRate) {
      value = parseSettlementPercent(rate);
      if (value === null || value <= 0) {
        setError('Podaj stawkę większą od 0% (najwyżej 100%, do 0,01).');
        return;
      }
      if (reason.trim().length < 3) {
        setError('Podaj powód stawki dla tego eventu (widoczny w historii prowizji).');
        return;
      }
    }
    setError('');
    setSaving(true);
    try {
      const ok = await run('Dodaję sprzedawcę…', 'add_event_settlement_seller', {
        p_event_id: eventId,
        p_sales_partner_id: selected.partnerId,
        p_rate: value,
        p_reason: value === null ? null : reason.trim(),
      }, 'Sprzedawca dodany do podsumowania — prowizja przeliczona.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const footer = selected
    ? <SheetActions onCancel={close} onConfirm={() => void submit()} label="Dodaj sprzedawcę" saving={saving} />
    : <TouchableOpacity onPress={close} style={kit.secondary} accessibilityRole="button"><Text style={kit.secondaryText}>Anuluj</Text></TouchableOpacity>;

  return (
    <Sheet visible={visible} title="Dodaj sprzedawcę zewnętrznego" width={680} onClose={close} footer={footer}>
      <Text style={kit.muted}>
        Prowizja sprzedawcy to % od zysku netto eventu — po kosztach i po koszcie samej prowizji. Sprzedawca zobaczy podsumowanie w portalu,
        gdy ma widoczne wynagrodzenie.
      </Text>
      {!selected ? (
        <>
          <View style={styles.search}>
            <Feather name="search" size={16} color={colors.text.tertiary} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Imię, nazwisko albo firma — sprzedawcy i kontakty…" placeholderTextColor={colors.text.tertiary}
              style={styles.searchInput} autoCorrect={false} />
          </View>
          {!search.trim() ? <Text style={kit.muted}>Podpowiedzi: osoba kontaktowa, kontakt rozliczeniowy i pracownicy klienta tego eventu.</Text> : null}
          {listError ? <ErrorText>{listError}</ErrorText> : null}
          {loading && !candidates.length ? (
            <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Szukam sprzedawców…</Text></View>
          ) : !candidates.length && !listError ? (
            <Text style={[kit.muted, styles.empty]}>
              {search.trim() ? 'Brak sprzedawców ani osób w kontaktach pasujących do wyszukiwania.'
                : 'Brak podpowiedzi dla tego eventu — wyszukaj sprzedawcę albo osobę z kontaktów.'}
            </Text>
          ) : (
            candidates.map((candidate) => {
              const disabled = candidate.inEvent || !candidate.ready;
              const contact = candidate.kind === 'contact';
              return (
                <View key={candidate.key} style={styles.pick}>
                  <TouchableOpacity disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }}
                    onPress={() => {
                      setSelected(candidate);
                      setCustomRate(false);
                      setRate(candidate.rate != null ? String(candidate.rate).replace('.', ',') : '');
                      setMethod('cash_dividend');
                      setError('');
                    }}>
                    <View style={styles.pickHead}>
                      <View style={kit.flex}>
                        <Text style={[kit.text, disabled && styles.dim]}>{candidate.name}{candidate.organization ? ` · ${candidate.organization}` : ''}</Text>
                        {candidate.suggestion ? <Text style={styles.accent}>{candidate.suggestion}</Text> : null}
                      </View>
                      <View style={styles.amounts}>
                        {candidate.inEvent ? <Text style={kit.muted}>Już w podsumowaniu</Text> : contact ? (
                          <Text style={candidate.ready ? kit.muted : styles.warning}>
                            {candidate.ready ? (candidate.partnerId ? 'Sprzedawca' : 'Z kontaktów') : 'Karta nieaktywna'}
                          </Text>
                        ) : candidate.ready ? (
                          <>
                            <Text style={kit.text}>{Number(candidate.rate) > 0 ? `${formatPercent(candidate.rate)} od zysku` : 'Stawka 0%'}</Text>
                            {candidate.paymentMethod ? <Text style={kit.muted}>{paymentLabel(candidate.paymentMethod)}</Text> : null}
                          </>
                        ) : <Text style={styles.warning}>Brak prowizji dla marki eventu</Text>}
                      </View>
                    </View>
                  </TouchableOpacity>
                  {contact && candidate.note && !candidate.inEvent ? <Text style={kit.muted}>{candidate.note}</Text> : null}
                  {!candidate.ready && !candidate.inEvent && candidate.partnerId ? (
                    <TouchableOpacity onPress={() => openInCrmWeb(`/crm/salespeople?seller=${encodeURIComponent(candidate.partnerId ?? '')}&section=settings`)}
                      accessibilityRole="link">
                      <Text style={styles.link}>
                        {contact ? 'Otwórz kartę sprzedawcy (CRM).' : 'Ustaw % od zysku na karcie sprzedawcy (CRM), potem wróć tutaj.'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })
          )}
        </>
      ) : (
        <>
          <TouchableOpacity onPress={() => setSelected(null)} disabled={saving} style={styles.linkRow} accessibilityRole="button">
            <Feather name="arrow-left" size={15} color={colors.primary.gold} />
            <Text style={styles.link}>Wybierz innego sprzedawcę</Text>
          </TouchableOpacity>
          <View style={styles.summary}>
            <Text style={kit.text}>{selected.name}{selected.organization ? ` · ${selected.organization}` : ''}</Text>
            <Text style={kit.muted}>
              {fromContacts
                ? selected.partnerId
                  ? 'Stawka i sposób wypłaty trafią na kartę sprzedawcy dla marki eventu.'
                  : 'Z kontaktów — powstanie karta sprzedawcy (bez portalu) z tą stawką dla marki eventu.'
                : `${hasCardRate ? `Karta sprzedawcy: ${formatPercent(selected.rate)} od zysku` : 'Karta sprzedawcy: stawka 0%'}${
                    selected.paymentMethod ? ` · ${paymentLabel(selected.paymentMethod)}` : ''}`}
            </Text>
          </View>
          {fromContacts ? (
            <>
              <Label>Stawka (% od zysku) *</Label>
              <TextInput value={rate} onChangeText={setRate} keyboardType="decimal-pad" editable={!saving} style={kit.input} placeholder="np. 10"
                placeholderTextColor={colors.text.tertiary} />
              <Label>Sposób wypłaty</Label>
              <SelectField value={method} onChange={(value) => setMethod(value as CommissionPaymentMethod)} options={SELLER_PAYMENT_OPTIONS}
                disabled={saving} />
            </>
          ) : null}
          {!fromContacts && hasCardRate ? (
            <OptionRow value={customRate} onChange={setCustomRate} label="Inna stawka dla tego eventu" hint="Karta sprzedawcy zostaje bez zmian." disabled={saving} />
          ) : null}
          {needsRate ? (
            <>
              <Label>Stawka (% od zysku)</Label>
              <TextInput value={rate} onChangeText={setRate} keyboardType="decimal-pad" editable={!saving} style={kit.input} placeholder="np. 10"
                placeholderTextColor={colors.text.tertiary} />
              <Label>Powód *</Label>
              <TextInput value={reason} onChangeText={setReason} maxLength={500} editable={!saving} style={kit.input}
                placeholder="np. uzgodnione z hotelem dla tej konferencji" placeholderTextColor={colors.text.tertiary} />
            </>
          ) : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
        </>
      )}
    </Sheet>
  );
}

/** Stawka sprzedawcy zewnętrznego tylko dla tego eventu (z powodem) albo powrót do stawki z karty. */
export function SettlementSellerRateSheet({ seller, eventId, run, onClose }: {
  seller: SettlementExternalCommission | null; eventId: string; run: SettlementRun; onClose: () => void;
}) {
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setRate(seller?.rate != null ? String(seller.rate).replace('.', ',') : '');
    setReason('');
    setError('');
  }, [seller?.partner_id, seller?.rate]);

  const close = () => {
    if (!saving) onClose();
  };
  const save = async (value: number | null) => {
    if (!seller || saving) return;
    setSaving(true);
    try {
      const ok = await run('Zapisuję stawkę…', 'set_event_settlement_seller_rate', {
        p_event_id: eventId,
        p_sales_partner_id: seller.partner_id,
        p_rate: value,
        p_reason: value === null ? null : reason.trim(),
      }, value === null ? 'Przywrócono stawkę z karty sprzedawcy.' : 'Stawka dla eventu zapisana — prowizja przeliczona.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };
  const submit = () => {
    const value = parseSettlementPercent(rate);
    if (value === null || value <= 0) {
      setError('Podaj stawkę większą od 0% (najwyżej 100%, do 0,01).');
      return;
    }
    if (reason.trim().length < 3) {
      setError('Podaj powód stawki dla tego eventu (widoczny w historii prowizji).');
      return;
    }
    setError('');
    void save(value);
  };

  return (
    <Sheet visible={seller !== null} title={`Stawka dla eventu — ${seller?.name ?? ''}`} onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={submit} label="Zapisz stawkę" saving={saving} />}>
      <Text style={kit.muted}>
        Karta sprzedawcy: {seller?.card_rate != null ? `${formatPercent(seller.card_rate)} od zysku` : 'brak stawki'}. Zmiana dotyczy tylko tego eventu.
      </Text>
      <Label>Stawka (% od zysku)</Label>
      <TextInput value={rate} onChangeText={setRate} keyboardType="decimal-pad" editable={!saving} style={kit.input} placeholderTextColor={colors.text.tertiary} />
      <Label>Powód *</Label>
      <TextInput value={reason} onChangeText={setReason} maxLength={500} editable={!saving} style={kit.input}
        placeholder="np. uzgodnione z hotelem dla tej konferencji" placeholderTextColor={colors.text.tertiary} />
      {seller?.rate_override ? (
        <View style={kit.row}>
          <SmallButton label="Wróć do stawki z karty" icon="rotate-ccw" disabled={saving} onPress={() => void save(null)} />
        </View>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Sheet>
  );
}

// MARK: Sprzedawca eventu (pracownicy)

type ClientOwnedChoice = 'keep' | 'yes' | 'no';
type ShareRow = { rowId: string; employeeId: string; percent: string; clientOwned: ClientOwnedChoice; current: boolean | null };
let rowCounter = 0;
const nextRowId = () => `share-${++rowCounter}`;

/**
 * „Sprzedawca eventu” (administrator): osoby i udziały (razem 100%), klient własny, powód → set_event_sales_shares.
 * Pusta lista — świadomie event bez sprzedawcy. Sumę pokazujemy na żywo jako podpowiedź; sprawdza ją baza.
 */
export function SettlementSharesSheet({ visible, eventId, internal, run, onClose }: {
  visible: boolean; eventId: string; internal: SettlementInternalCommission[]; run: SettlementRun; onClose: () => void;
}) {
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [employeesError, setEmployeesError] = useState('');
  const [rows, setRows] = useState<ShareRow[]>([]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setRows(internal.map((item) => ({
      rowId: nextRowId(), employeeId: item.employee_id, percent: String(item.share_percent).replace('.', ','), clientOwned: 'keep', current: item.client_owned,
    })));
    setReason('');
    setError('');
    let active = true;
    activeSettlementEmployees()
      .then((list) => { if (active) { setEmployees(list); setEmployeesError(''); } })
      .catch((cause: unknown) => { if (active) setEmployeesError(cause instanceof Error ? cause.message : 'Nie udało się wczytać listy pracowników.'); });
    return () => { active = false; };
    // Wiersze z podsumowania w chwili otwarcia okna.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const sumHundredths = useMemo(() => rows.reduce((sum, row) => {
    const value = parseSettlementPercent(row.percent);
    return sum + (value === null ? 0 : Math.round(value * 100));
  }, 0), [rows]);
  const invalidPercent = rows.some((row) => {
    const value = parseSettlementPercent(row.percent);
    return value === null || value === 0;
  });
  const noSeller = rows.length === 0;
  const sumOk = noSeller || (sumHundredths === 10000 && !invalidPercent);
  const employeeName = (employeeId: string) =>
    employees.find((item) => item.id === employeeId)?.name ?? internal.find((item) => item.employee_id === employeeId)?.name ?? 'Pracownik';
  const update = (rowId: string, patch: Partial<ShareRow>) => setRows((current) => current.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)));

  const close = () => {
    if (!saving) onClose();
  };
  const submit = async () => {
    if (saving) return;
    if (rows.some((row) => !row.employeeId)) {
      setError('Wybierz pracownika w każdym wierszu.');
      return;
    }
    if (new Set(rows.map((row) => row.employeeId)).size !== rows.length) {
      setError('Każdy pracownik może wystąpić raz.');
      return;
    }
    if (!sumOk) {
      setError('Udziały muszą być większe od zera i dawać razem 100%.');
      return;
    }
    if (reason.trim().length < 3) {
      setError('Podaj powód zmiany (widoczny w historii).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const shares = rows.map((row) => ({
        employee_id: row.employeeId,
        share_percent: parseSettlementPercent(row.percent),
        ...(row.clientOwned === 'keep' ? {} : { client_owned: row.clientOwned === 'yes' }),
      }));
      const ok = await run('Zapisuję sprzedawcę eventu…', 'set_event_sales_shares', { p_event_id: eventId, p_shares: shares, p_reason: reason.trim() },
        noSeller ? 'Zapisano: event bez sprzedawcy.' : 'Sprzedawca eventu zapisany — prowizje przeliczone.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} title="Sprzedawca eventu" width={720} onClose={close}
      footer={<SheetActions onCancel={close} onConfirm={() => void submit()} label="Zapisz sprzedawcę" saving={saving} />}>
      <Text style={kit.muted}>
        Zapisuje się przy akceptacji oferty. Możesz zmienić osobę albo podzielić udziały (razem 100%) — zmiana trafia do historii.
      </Text>
      {employeesError ? <Text style={styles.warning}>{employeesError}</Text> : null}
      {rows.map((row) => {
        const taken = new Set(rows.filter((other) => other.rowId !== row.rowId).map((other) => other.employeeId));
        const options = employees.filter((item) => !taken.has(item.id)).map((item) => ({ id: item.id, label: item.name }));
        if (row.employeeId && !options.some((option) => option.id === row.employeeId)) options.unshift({ id: row.employeeId, label: employeeName(row.employeeId) });
        return (
          <View key={row.rowId} style={styles.shareRow}>
            <View style={styles.between}>
              <Label>Pracownik</Label>
              <TouchableOpacity onPress={() => setRows((current) => current.filter((item) => item.rowId !== row.rowId))} disabled={saving}
                style={kit.iconButton} accessibilityRole="button" accessibilityLabel={`Usuń ${row.employeeId ? employeeName(row.employeeId) : 'wiersz'}`}>
                <Feather name="trash-2" size={17} color={colors.status.error} />
              </TouchableOpacity>
            </View>
            <SelectField value={row.employeeId} options={options} placeholder="Wybierz…" disabled={saving}
              onChange={(employeeId) => update(row.rowId, { employeeId, clientOwned: 'keep', current: null })} />
            <View style={styles.shareFields}>
              <View style={styles.shareField}>
                <Label>Udział (%)</Label>
                <TextInput value={row.percent} onChangeText={(percent) => update(row.rowId, { percent })} keyboardType="decimal-pad" editable={!saving}
                  style={kit.input} placeholderTextColor={colors.text.tertiary} />
              </View>
              <View style={[styles.shareField, styles.shareFieldWide]}>
                <Label>Klient własny</Label>
                <SelectField value={row.clientOwned} disabled={saving} onChange={(value) => update(row.rowId, { clientOwned: value as ClientOwnedChoice })}
                  options={[
                    { id: 'keep', label: row.current === null ? 'Wg opiekuna klienta' : `Bez zmian (${row.current ? 'tak' : 'nie'})` },
                    { id: 'yes', label: 'Tak — 10%' },
                    { id: 'no', label: 'Nie — 5%' },
                  ]} />
              </View>
            </View>
          </View>
        );
      })}
      <View style={styles.between}>
        <SmallButton label="Dodaj osobę" icon="plus" disabled={saving}
          onPress={() => setRows((current) => [...current, { rowId: nextRowId(), employeeId: '', percent: '', clientOwned: 'keep', current: null }])} />
        {noSeller ? <Text style={styles.warning}>Bez sprzedawcy</Text> : (
          <Text style={[kit.text, sumOk ? styles.ok : styles.warning]}>Razem: {formatPercent(sumHundredths / 100)}{sumOk ? '' : ' — musi być 100%'}</Text>
        )}
      </View>
      {noSeller ? (
        <Text style={styles.warning}>
          Zapisanie pustej listy oznacza świadomie event bez sprzedawcy — prowizja pracownika nie zostanie naliczona, a system nie przywróci
          sprzedawcy automatycznie.
        </Text>
      ) : null}
      <Label>Powód zmiany *</Label>
      <NoteInput value={reason} onChange={setReason} placeholder="Np. sprzedaż prowadzona wspólnie z…" editable={!saving} />
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  error: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs, padding: spacing.sm, borderRadius: 10, backgroundColor: 'rgba(239,68,68,0.1)',
  },
  errorText: { color: ERROR_TEXT, fontSize: 14, lineHeight: 19 },
  counter: { alignSelf: 'flex-end', color: colors.text.tertiary, fontSize: 11 },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.18) },
  search: {
    minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, borderRadius: 12,
    backgroundColor: shade(0.25), borderWidth: 1, borderColor: glow(0.1),
  },
  searchInput: { flex: 1, minHeight: 46, color: colors.text.primary, fontSize: 16 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  link: { flex: 1, color: colors.primary.gold, fontSize: 14 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  empty: { paddingVertical: spacing.lg, textAlign: 'center' },
  pick: { gap: 4, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.18) },
  pickHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  amounts: { alignItems: 'flex-end', gap: 2, maxWidth: '45%' },
  accent: { color: colors.primary.gold, fontSize: 13 },
  accentText: { color: colors.primary.gold },
  warning: { color: tone('#fbbf24'), fontSize: 13, lineHeight: 18 },
  ok: { color: tone('#4ade80') },
  dim: { opacity: 0.55 },
  summary: { gap: 3, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.18) },
  choices: { gap: spacing.xs },
  choice: { gap: 2, padding: spacing.sm, borderRadius: 12, borderWidth: 1, borderColor: glow(0.12) },
  choiceActive: { borderColor: colors.primary.gold, backgroundColor: glow(0.08) },
  shareRow: { gap: 4, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.15) },
  shareFields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  shareField: { flexGrow: 1, flexBasis: 120, gap: 4 },
  shareFieldWide: { flexBasis: 220 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  strong: { fontWeight: '600' },
  timeDay: { gap: 4, marginTop: spacing.xs },
  timeDayLabel: { color: colors.text.tertiary, fontSize: 11, letterSpacing: 0.5 },
  timeRow: { gap: 2, padding: spacing.sm, borderRadius: 10, backgroundColor: shade(0.22) },
});
