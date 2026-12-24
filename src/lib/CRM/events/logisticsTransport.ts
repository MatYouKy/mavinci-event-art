// Auta z zakładki „Logistyka” eventu jako podpowiedź do kalkulacji (pozycje „Transport”) i do logistyki oferty (u544).
// Bez importów z bazy — wiersze `event_vehicles` + `vehicles` przychodzą z zapytania (web: klient Supabase, Mac: most natywny).

export type LogisticsVehicleRow = {
  id: string;
  vehicle_id: string | null;
  role: string | null;
  estimated_distance_km: number | string | null;
  fuel_cost_estimate: number | string | null;
  toll_cost_estimate: number | string | null;
  is_external: boolean | null;
  external_company_name: string | null;
  external_rental_cost: number | string | null;
  has_trailer: boolean | null;
  is_trailer_external: boolean | null;
  external_trailer_rental_cost: number | string | null;
  vehicle?: {
    id: string;
    name: string | null;
    brand: string | null;
    model: string | null;
    registration_number: string | null;
    category: string | null;
    average_fuel_consumption: number | string | null;
  } | null;
  driver?: { name: string | null; surname: string | null } | null;
};

export type LogisticsVehicle = {
  /** `event_vehicles.id`. */
  id: string;
  vehicleId: string | null;
  /** „ROBUR · WX 12345”. */
  label: string;
  /** „Transport ciężarowy” / „Transport osobowy” (nazwa pozycji dla klienta, jak przy wyborze pojazdu w kalkulacji). */
  itemName: string;
  roleLabel: string;
  driver: string | null;
  km: number | null;
  /** Koszt paliwa z logistyki (brutto — cena paliwa z AutoCentrum). */
  fuelGross: number | null;
  /** Paliwo netto za km (koszt brutto ÷ (1 + VAT paliwa) ÷ km). */
  ratePerKm: number | null;
  /** Spalanie z karty auta [l/100 km] i cena litra brutto z kosztu logistyki. */
  consumption: number | null;
  fuelPrice: number | null;
  toll: number | null;
  rental: number | null;
  rentalCompany: string | null;
  trailerRental: number | null;
};

export const LOGISTICS_ROLE_LABELS: Record<string, string> = {
  transport_equipment: 'Transport sprzętu',
  transport_crew: 'Transport ekipy',
  support: 'Wsparcie',
  other: 'Inne',
};

const PERSONAL_CATEGORIES = ['personal_car', 'bus', 'motorcycle'];

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const positive = (value: unknown): number | null => {
  const parsed = num(value);
  return parsed != null && parsed > 0 ? parsed : null;
};
const round = (value: number, digits: number) => {
  const k = 10 ** digits;
  return Math.round((value + Number.EPSILON) * k) / k;
};

/** Wiersze logistyki → auta z kosztami; `fuelVat` — VAT w cenie paliwa [%] (do stawki netto za km). */
export function logisticsVehicles(rows: LogisticsVehicleRow[], fuelVat = 23): LogisticsVehicle[] {
  return rows.map((row) => {
    const v = row.vehicle ?? null;
    const name = v ? v.name?.trim() || [v.brand, v.model].filter(Boolean).join(' ') || 'Pojazd' : row.is_external ? row.external_company_name?.trim() || 'Pojazd zewnętrzny' : 'Pojazd';
    const label = [name, v?.registration_number].filter(Boolean).join(' · ');
    const km = positive(row.estimated_distance_km);
    const fuelGross = positive(row.fuel_cost_estimate);
    const consumption = positive(v?.average_fuel_consumption);
    const ratePerKm = km && fuelGross ? round(fuelGross / (1 + fuelVat / 100) / km, 6) : null;
    const fuelPrice = km && fuelGross && consumption ? round(fuelGross / ((km * consumption) / 100), 2) : null;
    const crew = row.role === 'transport_crew' || (v?.category ? PERSONAL_CATEGORIES.includes(v.category) : false);
    const driver = row.driver ? [row.driver.name, row.driver.surname].filter(Boolean).join(' ').trim() || null : null;
    return {
      id: row.id,
      vehicleId: row.vehicle_id,
      label,
      itemName: crew ? 'Transport osobowy' : 'Transport ciężarowy',
      roleLabel: LOGISTICS_ROLE_LABELS[row.role ?? ''] ?? row.role ?? 'Transport',
      driver,
      km,
      fuelGross,
      ratePerKm,
      consumption,
      fuelPrice,
      toll: positive(row.toll_cost_estimate),
      rental: row.is_external ? positive(row.external_rental_cost) : null,
      rentalCompany: row.is_external ? row.external_company_name?.trim() || null : null,
      trailerRental: row.has_trailer && row.is_trailer_external ? positive(row.external_trailer_rental_cost) : null,
    };
  });
}

/** Coś do wyceny: kilometry z kosztem paliwa, opłaty albo wynajem. */
export const logisticsVehicleHasCost = (v: LogisticsVehicle) => v.ratePerKm != null || v.toll != null || v.rental != null || v.trailerRental != null;

/** Pozycja kalkulacji z logistyki (pola wspólne z `CalcItem` w CRM i z pozycją kalkulacji na Macu). */
export type LogisticsCalcItem = {
  category: 'transport';
  name: string;
  description: string;
  unit: string;
  quantity: number;
  days: number;
  unit_price: number;
  vat_rate: number;
  source: 'vehicle' | 'manual';
  /** Paliwo — `vehicles.id`; opłaty i wynajem — `event_vehicles.id` (rozpoznanie, że auto jest już w kalkulacji). */
  source_ref: string | null;
  source_label: string | null;
};

const kmText = (km: number) => `${round(km, 1).toLocaleString('pl-PL')} km`;

/**
 * Pozycje kalkulacji dla auta: paliwo (km × stawka netto/km, jednostka „auto”, kilometry w kolumnie „Km”), opłaty drogowe
 * i wynajem (kwoty z logistyki). Kwoty to koszt — w kalkulacji można je podnieść o własną stawkę.
 */
export function logisticsCalcItems(v: LogisticsVehicle, vat = 23): LogisticsCalcItem[] {
  const items: LogisticsCalcItem[] = [];
  if (v.km != null && v.ratePerKm != null) {
    items.push({
      category: 'transport', name: v.itemName, description: `Dojazd i powrót — ${kmText(v.km)}`, unit: 'auto', quantity: 1,
      days: round(v.km, 2), unit_price: v.ratePerKm, vat_rate: vat,
      source: v.vehicleId ? 'vehicle' : 'manual', source_ref: v.vehicleId ?? v.id, source_label: v.label,
    });
  }
  if (v.toll != null) {
    items.push({
      category: 'transport', name: 'Opłaty drogowe', description: v.itemName, unit: 'kpl', quantity: 1, days: 1,
      unit_price: v.toll, vat_rate: vat, source: 'manual', source_ref: v.id, source_label: v.label,
    });
  }
  if (v.rental != null) {
    items.push({
      category: 'transport', name: 'Wynajem pojazdu', description: v.itemName, unit: 'kpl', quantity: 1, days: 1,
      unit_price: v.rental, vat_rate: vat, source: 'manual', source_ref: v.id, source_label: v.label,
    });
  }
  if (v.trailerRental != null) {
    items.push({
      category: 'transport', name: 'Wynajem przyczepy', description: v.itemName, unit: 'kpl', quantity: 1, days: 1,
      unit_price: v.trailerRental, vat_rate: vat, source: 'manual', source_ref: v.id, source_label: v.label,
    });
  }
  return items;
}

/** Auto jest już w kalkulacji: pozycja z tym pojazdem albo z tym wpisem logistyki. */
export const logisticsVehicleInCalculation = (v: LogisticsVehicle, refs: Set<string>) =>
  (v.vehicleId != null && refs.has(v.vehicleId)) || refs.has(v.id);

/** Wiersz szacunku logistyki oferty (pola `LogisticsEstimateRow` bez `id`). */
export type LogisticsEstimateSuggestion = {
  kind: 'fuel' | 'other';
  name: string;
  quantity: number;
  units: number;
  rate: number;
  included_hours: number;
  consumption: number | null;
};

/**
 * Wiersze kalkulatora logistyki oferty dla auta: paliwo (dystans, spalanie z karty auta, cena litra z kosztu logistyki) albo —
 * bez spalania — koszt paliwa jako „Inny koszt”; opłaty drogowe i wynajem jako „Inny koszt”.
 */
export function logisticsEstimateRows(v: LogisticsVehicle): LogisticsEstimateSuggestion[] {
  const rows: LogisticsEstimateSuggestion[] = [];
  const short = (text: string) => text.slice(0, 120);
  if (v.km != null && v.fuelGross != null) {
    rows.push(v.consumption != null && v.fuelPrice != null
      ? { kind: 'fuel', name: short(`Paliwo — ${v.label}`), quantity: 1, units: round(v.km, 2), rate: v.fuelPrice, included_hours: 0, consumption: round(v.consumption, 2) }
      : { kind: 'other', name: short(`Paliwo — ${v.label} (${kmText(v.km)})`), quantity: 1, units: 1, rate: round(v.fuelGross, 2), included_hours: 0, consumption: null });
  }
  if (v.toll != null) rows.push({ kind: 'other', name: short(`Opłaty drogowe — ${v.label}`), quantity: 1, units: 1, rate: round(v.toll, 2), included_hours: 0, consumption: null });
  if (v.rental != null) rows.push({ kind: 'other', name: short(`Wynajem — ${v.label}`), quantity: 1, units: 1, rate: round(v.rental, 2), included_hours: 0, consumption: null });
  if (v.trailerRental != null) rows.push({ kind: 'other', name: short(`Wynajem przyczepy — ${v.label}`), quantity: 1, units: 1, rate: round(v.trailerRental, 2), included_hours: 0, consumption: null });
  return rows;
}

/** Zapytanie Supabase (`event_vehicles` z autem i kierowcą) — wspólne dla kalkulacji i oferty. */
export const LOGISTICS_VEHICLES_SELECT =
  'id, vehicle_id, role, estimated_distance_km, fuel_cost_estimate, toll_cost_estimate, is_external, external_company_name, external_rental_cost, ' +
  'has_trailer, is_trailer_external, external_trailer_rental_cost, ' +
  'vehicle:vehicles(id, name, brand, model, registration_number, category, average_fuel_consumption), ' +
  'driver:employees!event_vehicles_driver_id_fkey(name, surname)';
