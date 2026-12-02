'use client';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import {
  SETTLEMENT_CASH_HINT,
  SETTLEMENT_CASH_LABEL,
  SETTLEMENT_CATEGORY_HINTS,
  SETTLEMENT_CATEGORY_LABELS,
  SETTLEMENT_PAY_BASIS_LABELS,
  SETTLEMENT_PAY_FORMS,
  formatPln,
  parseSettlementCostPresets,
  parseSettlementHours,
  parseSettlementKm,
  parseSettlementPayCost,
  settlementCrewCost,
  settlementCrewLineName,
  settlementCrewLineNote,
  settlementHoursInput,
  settlementMinutesLabel,
  settlementPayAmountLabel,
  settlementPayInput,
  settlementPayProfileInput,
  settlementVehicleCost,
  settlementVehicleLineName,
  settlementVehicleLineNote,
  type SettlementCategory,
  type SettlementCostPresets,
  type SettlementLine,
  type SettlementLineKind,
  type SettlementPayBasis,
  type SettlementPayCost,
  type SettlementPayForm,
  type SettlementRateBasis,
  type SettlementTimeEntries as TimeEntries,
} from '@/lib/events/settlement/eventSettlement';
import SettlementSwitch from './SettlementSwitch';
import SettlementTimeEntries from './SettlementTimeEntries';
import type { SettlementMutate } from './useEventSettlement';
import {
  isMissingRpc,
  moneyInputValue,
  parseMoneyInput,
  primaryButtonClass,
  secondaryButtonClass,
  settlementErrorMessage,
  settlementInputClass,
} from './settlementUi';

const COST_CATEGORIES: SettlementCategory[] = ['subcontractor', 'direct_cost', 'team', 'external_commission'];
const NOTE_LIMIT = 2000;

/** Sposób wpisania kosztu: kwota, pracownik (koszt firmy × godziny) albo pojazd (paliwo za km). */
type EntryMode = 'amount' | 'crew' | 'vehicle';
const ENTRY_MODES: { id: EntryMode; label: string }[] = [
  { id: 'amount', label: 'Kwota' },
  { id: 'crew', label: 'Pracownik' },
  { id: 'vehicle', label: 'Pojazd' },
];

type PresetsState = { status: 'idle' | 'loading' | 'ready' | 'error'; data: SettlementCostPresets | null; error: string };

const segmentClass = (active: boolean) =>
  `rounded-md px-3 py-1.5 text-sm transition-colors ${active ? 'bg-[#d3bb73]/20 text-[#d3bb73]' : 'text-[#e5e4e2]/60 hover:bg-white/5'}`;

/**
 * Pozycja dopisana ręcznie: rodzaj, kategoria kosztu, nazwa, netto, notatka i „Gotówka z zysku” (zapis: save_event_settlement_line).
 * Nowy koszt można wyliczyć: pracownik — zasada wynagrodzenia z Personelu (albo wpisana) i godziny, koszt firmy z ZUS / podatkami
 * albo z CIT i dywidendą (event_settlement_cost_presets, event_settlement_pay_cost); pojazd — km × paliwo netto za km.
 */
export default function ManualLineForm({
  eventId,
  line,
  busy,
  mutate,
  onClose,
}: {
  eventId: string;
  /** Edytowana pozycja ręczna; null = nowa. */
  line: SettlementLine | null;
  busy: string | null;
  mutate: SettlementMutate;
  onClose: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState<SettlementLineKind>(line?.kind ?? 'cost');
  const [category, setCategory] = useState<SettlementCategory>(
    line && line.kind === 'cost' && COST_CATEGORIES.includes(line.category) ? line.category : 'direct_cost',
  );
  const [name, setName] = useState(line?.name ?? '');
  const [net, setNet] = useState(line ? moneyInputValue(line.net_amount) : '');
  const [note, setNote] = useState(line?.note ?? '');
  const [cash, setCash] = useState(line?.cash_payout ?? false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<EntryMode>('amount');
  const [presets, setPresets] = useState<PresetsState>({ status: 'idle', data: null, error: '' });
  const [presetsRequest, setPresetsRequest] = useState(0);
  // Pracownik
  const [employeeId, setEmployeeId] = useState('');
  const [custom, setCustom] = useState(false);
  const [basis, setBasis] = useState<SettlementPayBasis>('monthly');
  const [amount, setAmount] = useState('');
  const [rateBasis, setRateBasis] = useState<SettlementRateBasis>('net');
  // Domyślnie gotówka z zysku — najczęstsza forma wypłaty ekipy; wpisana kwota to wypłata na rękę, nie koszt firmy.
  const [payForm, setPayForm] = useState<SettlementPayForm>('cash');
  const [hours, setHours] = useState('');
  // Czas pracy wokół eventu: godziny na event podpowiadają się w polu, dopóki ich nie zmienisz.
  const [timeData, setTimeData] = useState<TimeEntries | null>(null);
  const [hoursTouched, setHoursTouched] = useState(false);
  const [timeReload, setTimeReload] = useState(0);
  const [payCost, setPayCost] = useState<{ cost: SettlementPayCost | null; loading: boolean; error: string }>({
    cost: null,
    loading: false,
    error: '',
  });
  // Pojazd
  const [vehicleId, setVehicleId] = useState('');
  const [km, setKm] = useState('');
  const saving = busy === 'manual';
  const calculated = !line && kind === 'cost' && mode !== 'amount';

  // Pracownicy i pojazdy wczytują się przy pierwszym wyborze „Pracownik” / „Pojazd” (i przy „Spróbuj ponownie”).
  useEffect(() => {
    if (calculated && presets.status === 'idle') setPresetsRequest(current => current + 1);
  }, [calculated, presets.status]);
  useEffect(() => {
    if (presetsRequest === 0) return;
    let active = true;
    setPresets({ status: 'loading', data: null, error: '' });
    void (async () => {
      const { data, error: rpcError } = await supabase.rpc('event_settlement_cost_presets', { p_event_id: eventId });
      if (!active) return;
      const parsed = rpcError ? null : parseSettlementCostPresets(data);
      if (!parsed) {
        setPresets({
          status: 'error',
          data: null,
          error: rpcError
            ? isMissingRpc(rpcError)
              ? 'Wyliczanie kosztu pracownika i pojazdu wymaga aktualizacji bazy danych.'
              : settlementErrorMessage(rpcError, 'Nie udało się wczytać pracowników i pojazdów.')
            : 'Nie udało się wczytać pracowników i pojazdów.',
        });
        return;
      }
      setPresets({ status: 'ready', data: parsed, error: '' });
    })();
    return () => {
      active = false;
    };
  }, [presetsRequest, eventId]);

  const employee = presets.data?.employees.find(item => item.employee_id === employeeId) ?? null;
  const vehicle = presets.data?.vehicles.find(item => item.vehicle_id === vehicleId) ?? null;
  const profileCost = employee && (employee.hourly_cost != null || employee.fixed_cost != null) ? employee : null;
  const useCustom = mode === 'crew' && Boolean(employee) && (custom || !profileCost);
  const amountValue = parseMoneyInput(amount);

  // Koszt firmy dla wpisanej zasady wynagrodzenia — liczy baza (ZUS, podatki, CIT i dywidenda jak w Personelu).
  useEffect(() => {
    if (!useCustom || amountValue === null || amountValue <= 0) {
      setPayCost({ cost: null, loading: false, error: '' });
      return;
    }
    let active = true;
    setPayCost({ cost: null, loading: true, error: '' });
    const timer = window.setTimeout(async () => {
      const { data, error: rpcError } = await supabase.rpc('event_settlement_pay_cost', {
        p_event_id: eventId,
        p_pay: settlementPayInput(payForm, basis, amountValue, rateBasis),
      });
      if (!active) return;
      const parsed = rpcError ? null : parseSettlementPayCost(data);
      setPayCost({
        cost: parsed,
        loading: false,
        error: parsed ? '' : settlementErrorMessage(rpcError, 'Nie udało się policzyć kosztu firmy.'),
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [useCustom, amountValue, basis, rateBasis, payForm, eventId]);

  const crewCost = useCustom ? payCost.cost : profileCost;
  const fixed = useCustom ? basis === 'fixed' : profileCost?.fixed_cost != null;
  const hoursValue = parseSettlementHours(hours);
  const crewTotal = crewCost ? settlementCrewCost(crewCost, fixed ? null : hoursValue) : null;
  const kmValue = parseSettlementKm(km);
  const vehicleTotal = vehicle ? settlementVehicleCost(vehicle.cost_per_km_net, kmValue) : null;

  // Osoba w ekipie z wynagrodzeniem w Personelu: czas pracy na event (powiązany i w godzinach eventu) liczy pozycja „Ekipa” —
  // tu tylko praca spoza czasu pracy. Bez wynagrodzenia (albo spoza ekipy) — godziny na event z czasu pracy wchodzą do tej pozycji.
  const crewCounts = Boolean(employee && profileCost && (employee.in_crew || timeData?.in_crew));
  const eventHoursHint = timeData ? settlementMinutesLabel(timeData.event_minutes) : '';
  useEffect(() => {
    if (hoursTouched || fixed) return;
    setHours(crewCounts || !timeData ? '' : settlementHoursInput(timeData.event_minutes));
  }, [timeData, crewCounts, hoursTouched, fixed]);
  const canSaveProfile =
    useCustom && basis !== 'fixed' && Boolean(timeData?.can_save_profile) && employee?.source !== 'contract' && Boolean(payCost.cost);

  // Zasada z formularza jako wynagrodzenie w karcie pracownika (Umowy i rozliczenia) — koszt czasu pracy liczy wtedy „Ekipa”.
  const saveProfile = async () => {
    if (!employee || amountValue === null || amountValue <= 0) return setError('Podaj kwotę wynagrodzenia.');
    setError('');
    const ok = await mutate(
      'profile',
      'event_settlement_save_pay_profile',
      {
        p_event_id: eventId,
        p_employee_id: employee.employee_id,
        p_pay: settlementPayProfileInput(payForm, basis, amountValue, rateBasis),
        p_expected_updated_at: timeData?.profile?.updated_at ?? null,
      },
      `Wynagrodzenie zapisane w karcie pracownika (${employee.name} → Umowy i rozliczenia).`,
    );
    if (!ok) return;
    setCustom(false);
    setHoursTouched(false);
    setPresets({ status: 'idle', data: null, error: '' });
    setTimeReload(current => current + 1);
  };

  const employees = useMemo(() => presets.data?.employees ?? [], [presets.data]);
  const crewFirst = useMemo(() => [...employees].sort((a, b) => Number(b.in_crew) - Number(a.in_crew)), [employees]);

  const changeMode = (next: EntryMode) => {
    setMode(next);
    setError('');
    if (next === 'crew') setCategory('team');
    if (next === 'vehicle') setCategory('direct_cost');
  };

  const joinNote = (auto: string) => [auto, note.trim()].filter(Boolean).join('\n').slice(0, NOTE_LIMIT);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    let lineName = name.trim();
    let value: number | null = parseMoneyInput(net);
    let lineNote = note.trim();
    let lineCategory: SettlementCategory = kind === 'revenue' ? 'revenue' : category;
    let lineCash = kind === 'cost' && cash;
    if (calculated && mode === 'crew') {
      if (!employee) return setError('Wybierz pracownika.');
      if (useCustom && payCost.loading) return setError('Chwila — liczę koszt firmy.');
      if (!crewCost) return setError(useCustom ? 'Podaj zasadę wynagrodzenia i kwotę — koszt firmy policzy się sam.' : 'Brak kosztu firmy dla tej osoby.');
      if (!fixed && hoursValue === null) {
        return setError(
          crewCounts
            ? `Czas pracy na ten event (${eventHoursHint || '0 h'}) liczy pozycja „Ekipa: ${employee.name}”. Wpisz tylko dodatkowe godziny spoza czasu pracy (np. 2) albo zamknij formularz.`
            : 'Podaj liczbę godzin pracy w evencie (np. 8 albo 7,5) — albo powiąż wpisy czasu pracy z eventem.',
        );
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
        return setError(
          'Podaj kwotę netto (nie ujemną) z dokładnością do grosza, np. 1250,00. Korektę przychodu wystawia się fakturą korygującą.',
        );
      }
    }
    if (value === null) return setError('Nie udało się policzyć kwoty.');
    setError('');
    const ok = await mutate(
      'manual',
      'save_event_settlement_line',
      {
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
      },
      line ? 'Pozycja zapisana.' : 'Pozycja dodana do podsumowania.',
    );
    if (ok) onClose();
  };

  const presetsBlock =
    presets.status === 'loading' || presets.status === 'idle' ? (
      <p className="flex items-center gap-2 text-xs text-[#e5e4e2]/60 sm:col-span-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" aria-hidden />
        Wczytuję {mode === 'crew' ? 'pracowników i zasady wynagrodzenia' : 'pojazdy i koszt paliwa'}…
      </p>
    ) : presets.status === 'error' ? (
      <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200 sm:col-span-2">
        <span className="flex-1">{presets.error}</span>
        <button
          type="button"
          disabled={saving}
          onClick={() => setPresets({ status: 'idle', data: null, error: '' })}
          className={secondaryButtonClass}
        >
          Spróbuj ponownie
        </button>
      </div>
    ) : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-lg bg-black/20 p-3 sm:p-4" aria-busy={saving}>
      <p className="text-sm font-medium text-[#e5e4e2]">{line ? 'Edytuj pozycję dopisaną ręcznie' : 'Nowa pozycja'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <span className="block text-xs text-[#e5e4e2]/60">Rodzaj</span>
          <div role="radiogroup" aria-label="Rodzaj pozycji" className="mt-1 inline-flex rounded-lg bg-white/5 p-0.5">
            {(['revenue', 'cost'] as SettlementLineKind[]).map(option => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={kind === option}
                disabled={saving}
                onClick={() => {
                  setKind(option);
                  if (option === 'revenue') setMode('amount');
                }}
                className={segmentClass(kind === option)}
              >
                {option === 'revenue' ? 'Przychód' : 'Koszt'}
              </button>
            ))}
          </div>
        </div>
        {kind === 'cost' && !line && (
          <div>
            <span className="block text-xs text-[#e5e4e2]/60">Wylicz koszt</span>
            <div role="radiogroup" aria-label="Sposób wpisania kosztu" className="mt-1 inline-flex rounded-lg bg-white/5 p-0.5">
              {ENTRY_MODES.map(option => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === option.id}
                  disabled={saving}
                  onClick={() => changeMode(option.id)}
                  className={segmentClass(mode === option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {kind === 'cost' && !calculated && (
          <label className="block text-xs text-[#e5e4e2]/60 sm:col-span-2">
            Rodzaj kosztu
            <select
              value={category}
              disabled={saving}
              onChange={event => setCategory(event.target.value as SettlementCategory)}
              aria-describedby={`${id}-hint`}
              className={`${settlementInputClass} mt-1 sm:max-w-sm`}
            >
              {COST_CATEGORIES.map(option => (
                <option key={option} value={option}>
                  {SETTLEMENT_CATEGORY_LABELS[option]}
                </option>
              ))}
            </select>
            <span id={`${id}-hint`} className="mt-1 block text-[11px] leading-relaxed text-[#e5e4e2]/40">
              {SETTLEMENT_CATEGORY_HINTS[category]}
            </span>
          </label>
        )}

        {calculated && mode === 'crew' && (
          <>
            {presetsBlock}
            {presets.status === 'ready' && (
              <>
                <label className="block text-xs text-[#e5e4e2]/60 sm:col-span-2">
                  Pracownik
                  <select
                    value={employeeId}
                    disabled={saving}
                    onChange={event => {
                      setEmployeeId(event.target.value);
                      setCustom(false);
                      setError('');
                      setTimeData(null);
                      setHoursTouched(false);
                      setHours('');
                    }}
                    className={`${settlementInputClass} mt-1 sm:max-w-sm`}
                  >
                    <option value="">Wybierz pracownika…</option>
                    {crewFirst.map(item => (
                      <option key={item.employee_id} value={item.employee_id}>
                        {item.name}
                        {item.in_crew ? ' — w ekipie eventu' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {employee && (
                  <div className="space-y-2 rounded-lg bg-white/[0.03] px-3 py-2.5 text-xs text-[#e5e4e2]/70 sm:col-span-2">
                    <p className="text-[#e5e4e2]/85">{employee.summary}</p>
                    {employee.in_crew && (
                      <p className="flex items-start gap-1.5 text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        Ta osoba jest już w ekipie eventu (pozycja „Ekipa: {employee.name}”). Dodaj tylko pracę, której tam nie ma —
                        inaczej koszt policzy się dwa razy.
                      </p>
                    )}
                    {profileCost && (
                      <SettlementSwitch
                        checked={custom}
                        onChange={setCustom}
                        label="Inna zasada niż w Personelu"
                        disabled={saving}
                        title="Wpisz stawkę, pensję albo ryczałt tylko dla tej pozycji"
                      />
                    )}
                  </div>
                )}
                {employee && (
                  <SettlementTimeEntries
                    eventId={eventId}
                    employeeId={employee.employee_id}
                    busy={busy}
                    mutate={mutate}
                    reloadKey={timeReload}
                    onData={setTimeData}
                  />
                )}
                {useCustom && (
                  <>
                    <div className="sm:col-span-2">
                      <span className="block text-xs text-[#e5e4e2]/60">Zasada wynagrodzenia</span>
                      <div role="radiogroup" aria-label="Zasada wynagrodzenia" className="mt-1 inline-flex flex-wrap rounded-lg bg-white/5 p-0.5">
                        {(['hourly', 'monthly', 'fixed'] as SettlementPayBasis[]).map(option => (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={basis === option}
                            disabled={saving}
                            onClick={() => setBasis(option)}
                            className={segmentClass(basis === option)}
                          >
                            {SETTLEMENT_PAY_BASIS_LABELS[option]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="block text-xs text-[#e5e4e2]/60">Forma wypłaty</span>
                      <div role="radiogroup" aria-label="Forma wypłaty" className="mt-1 inline-flex flex-wrap rounded-lg bg-white/5 p-0.5">
                        {SETTLEMENT_PAY_FORMS.map(option => (
                          <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={payForm === option.id}
                            disabled={saving}
                            onClick={() => setPayForm(option.id)}
                            className={segmentClass(payForm === option.id)}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      <span className="mt-1 block text-[11px] leading-relaxed text-[#e5e4e2]/45">
                        {SETTLEMENT_PAY_FORMS.find(option => option.id === payForm)?.hint}
                      </span>
                    </div>
                    <label className="block text-xs text-[#e5e4e2]/60">
                      {settlementPayAmountLabel(payForm, basis)}
                      <input
                        inputMode="decimal"
                        value={amount}
                        disabled={saving}
                        onChange={event => setAmount(event.target.value)}
                        placeholder={basis === 'monthly' ? 'Np. 5000' : basis === 'hourly' ? 'Np. 35' : 'Np. 600'}
                        className={`${settlementInputClass} mt-1`}
                      />
                    </label>
                    {(payForm === 'employment' || payForm === 'mandate') && (
                      <label className="block text-xs text-[#e5e4e2]/60">
                        Kwota w umowie
                        <select
                          value={rateBasis}
                          disabled={saving}
                          onChange={event => setRateBasis(event.target.value as SettlementRateBasis)}
                          className={`${settlementInputClass} mt-1`}
                        >
                          <option value="net">Netto (na rękę)</option>
                          <option value="gross">Brutto</option>
                        </select>
                      </label>
                    )}
                    <p className="text-xs text-[#e5e4e2]/60 sm:col-span-2" aria-live="polite">
                      {payCost.loading ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d3bb73]" aria-hidden />
                          Liczę koszt firmy…
                        </span>
                      ) : payCost.error ? (
                        <span className="text-red-200">{payCost.error}</span>
                      ) : payCost.cost ? (
                        <span className="text-[#e5e4e2]/85">{payCost.cost.summary}</span>
                      ) : (
                        'Wpisz kwotę — koszt firmy (z ZUS / podatkami albo z CIT i dywidendą) policzy się sam.'
                      )}
                    </p>
                    {canSaveProfile && (
                      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                        <button type="button" disabled={Boolean(busy)} onClick={() => void saveProfile()} className={secondaryButtonClass}>
                          {busy === 'profile' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                          Zapisz jako wynagrodzenie w karcie pracownika
                        </button>
                        <span className="flex-1 text-[11px] leading-relaxed text-[#e5e4e2]/45">
                          {basis === 'monthly' ? 'Pensja' : 'Stawka'} trafi do zakładki „Umowy i rozliczenia” pracownika
                          {timeData?.profile ? ' (zastąpi obecne wynagrodzenie)' : ''}. Czas pracy powiązany z eventem policzy wtedy pozycja
                          „Ekipa: {employee?.name}” — tej pozycji nie trzeba już dodawać.
                        </span>
                      </div>
                    )}
                  </>
                )}
                {employee && !fixed && (
                  <label className="block text-xs text-[#e5e4e2]/60">
                    {crewCounts ? 'Dodatkowe godziny (poza czasem pracy)' : 'Godziny pracy w evencie'}
                    <input
                      inputMode="decimal"
                      value={hours}
                      disabled={saving}
                      onChange={event => {
                        setHours(event.target.value);
                        setHoursTouched(true);
                      }}
                      placeholder={crewCounts ? 'Np. 2' : 'Np. 8'}
                      className={`${settlementInputClass} mt-1`}
                    />
                    <span className="mt-1 block text-[11px] leading-relaxed text-[#e5e4e2]/45">
                      {crewCounts
                        ? `Czas pracy na ten event (${eventHoursHint || '0 h'}) liczy już pozycja „Ekipa: ${employee.name}” według wynagrodzenia z Personelu.`
                        : timeData
                          ? `Z czasu pracy na ten event: ${eventHoursHint} — możesz zmienić.`
                          : 'Wpisz godziny albo powiąż wpisy czasu pracy z eventem.'}
                    </span>
                  </label>
                )}
                {employee && crewTotal !== null && (
                  <p className="self-end text-sm text-[#e5e4e2] sm:col-span-2">
                    Koszt firmy w podsumowaniu: <span className="font-medium tabular-nums text-[#d3bb73]">{formatPln(crewTotal)}</span>{' '}
                    <span className="text-xs text-[#e5e4e2]/45">· Ekipa</span>
                  </p>
                )}
              </>
            )}
          </>
        )}

        {calculated && mode === 'vehicle' && (
          <>
            {presetsBlock}
            {presets.status === 'ready' && (
              <>
                <label className="block text-xs text-[#e5e4e2]/60 sm:col-span-2">
                  Pojazd
                  <select
                    value={vehicleId}
                    disabled={saving}
                    onChange={event => {
                      setVehicleId(event.target.value);
                      setError('');
                    }}
                    className={`${settlementInputClass} mt-1 sm:max-w-sm`}
                  >
                    <option value="">Wybierz pojazd…</option>
                    {(presets.data?.vehicles ?? []).map(item => (
                      <option key={item.vehicle_id} value={item.vehicle_id}>
                        {item.name}
                        {item.in_logistics ? ' — w logistyce eventu' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {vehicle && (
                  <div className="space-y-1.5 rounded-lg bg-white/[0.03] px-3 py-2.5 text-xs text-[#e5e4e2]/70 sm:col-span-2">
                    <p className="text-[#e5e4e2]/85">{vehicle.summary}</p>
                    {vehicle.in_logistics && (
                      <p className="flex items-start gap-1.5 text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        Pojazd jest w logistyce eventu
                        {vehicle.logistics_net != null ? ` (${formatPln(vehicle.logistics_net)} netto)` : ''} — paliwo, opłaty i wynajem
                        liczą się już w pozycjach „Logistyka”. Dodaj tylko dodatkowy przejazd.
                      </p>
                    )}
                  </div>
                )}
                {vehicle && vehicle.cost_per_km_net != null && (
                  <label className="block text-xs text-[#e5e4e2]/60">
                    Kilometry
                    <input
                      inputMode="decimal"
                      value={km}
                      disabled={saving}
                      onChange={event => setKm(event.target.value)}
                      placeholder="Np. 120"
                      className={`${settlementInputClass} mt-1`}
                    />
                  </label>
                )}
                {vehicle && vehicleTotal !== null && (
                  <p className="self-end text-sm text-[#e5e4e2]">
                    Paliwo: <span className="font-medium tabular-nums text-[#d3bb73]">{formatPln(vehicleTotal)}</span>{' '}
                    <span className="text-xs text-[#e5e4e2]/45">netto · Koszt bezpośredni</span>
                  </p>
                )}
              </>
            )}
          </>
        )}

        {!calculated && (
          <>
            <label className="block text-xs text-[#e5e4e2]/60 sm:col-span-2">
              Nazwa
              <input
                value={name}
                maxLength={300}
                disabled={saving}
                onChange={event => setName(event.target.value)}
                placeholder={kind === 'revenue' ? 'Np. dopłata klienta gotówką' : 'Np. wynajem namiotu'}
                className={`${settlementInputClass} mt-1`}
              />
            </label>
            <label className="block text-xs text-[#e5e4e2]/60">
              Kwota netto (zł)
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={net}
                disabled={saving}
                onChange={event => setNet(event.target.value)}
                placeholder="0,00"
                className={`${settlementInputClass} mt-1`}
              />
            </label>
            {kind === 'cost' && (
              <div className="flex flex-col justify-end gap-1">
                <SettlementSwitch checked={cash} onChange={setCash} label={SETTLEMENT_CASH_LABEL} disabled={saving} title={SETTLEMENT_CASH_HINT} />
              </div>
            )}
            {kind === 'cost' && cash && (
              <p className="text-[11px] leading-relaxed text-[#e5e4e2]/45 sm:col-span-2">
                {SETTLEMENT_CASH_HINT} Nie włączaj, gdy kwota zawiera już ten koszt (np. wyliczona z wynagrodzenia „wypłata z zysku”).
              </p>
            )}
          </>
        )}
        <label className="block text-xs text-[#e5e4e2]/60 sm:col-span-2">
          Notatka <span className="text-[#e5e4e2]/35">(opcjonalnie{calculated ? ' — wyliczenie dopisze się samo' : ''})</span>
          <textarea
            rows={2}
            maxLength={NOTE_LIMIT}
            value={note}
            disabled={saving}
            onChange={event => setNote(event.target.value)}
            className={`${settlementInputClass} mt-1`}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={saving} onClick={onClose} className={secondaryButtonClass}>
          Anuluj
        </button>
        <button type="submit" disabled={Boolean(busy) || (calculated && presets.status !== 'ready')} className={primaryButtonClass}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {line ? 'Zapisz pozycję' : 'Dodaj pozycję'}
        </button>
      </div>
    </form>
  );
}
