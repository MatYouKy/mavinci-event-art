import { supabase } from './supabase';
import { CRM_URL } from './eventCardApi';
import type { EquipmentVisualRecord } from './equipmentVisualProfile';

/*
 * Karta sprzętu w aplikacji — to samo API co Magazyn na Macu (`/bridge/native/v1/warehouse`, `src/lib/native/warehouse.ts`
 * i `warehouseOps.ts`): pełna karta jak `/crm/equipment/[id]` (dane, parametry, zakup, skład zestawu, jednostki, galeria, pliki,
 * historia zmian, wpis katalogu wizualizatora — `op=detail`), historia jednostki (`op=unitEvents`) oraz galeria dla zarządzających magazynem (dodanie zdjęcia,
 * zdjęcie główne, usunięcie). Token sesji pracownika i `x-mavinci-client: phone` — uprawnienia jak w CRM (RLS).
 */

const ENDPOINT = `${CRM_URL}/bridge/native/v1/warehouse`;

export type WarehouseUnit = {
  id: string;
  serial: string;
  status: string;
  locationId: string | null;
  locationName: string;
  notes: string;
  purchaseDate: string;
  lastServiceDate: string;
  repairDate: string;
  thumbnailUrl: string | null;
  createdAt: string | null;
};

export type WarehouseSpec = { key: string; value: string };

export type WarehouseComponent = {
  id: string;
  name: string;
  quantity: number;
  description: string;
  included: boolean;
  integral: boolean;
  optional: boolean;
  equipmentId: string | null;
  thumbnailUrl: string | null;
  specs: WarehouseSpec[];
};

export type WarehouseCompatible = {
  id: string;
  kind: 'kit' | 'cable' | 'equipment';
  targetId: string;
  name: string;
  brand: string;
  model: string;
  thumbnailUrl: string | null;
  type: 'required' | 'recommended' | 'optional';
  group: string;
  quantity: number;
  mode: 'fixed' | 'per_item';
  notes: string;
  order: number;
  available: number | null;
  unit: string;
  lengthMeters: number | null;
  kitItems: string[];
};

export type WarehouseImage = { id: string; url: string; title: string; primary: boolean; order: number; createdAt: string | null };
export type WarehouseFile = { id: string; name: string; path: string; url: string; size: number; mime: string; createdAt: string | null };
export type WarehouseHistoryEntry = {
  id: string;
  field: string;
  oldValue: string;
  newValue: string;
  type: string;
  at: string | null;
  author: string;
};

export type EquipmentDetailData = {
  id: string;
  name: string;
  brand: string;
  model: string;
  description: string;
  notes: string;
  thumbnailUrl: string | null;
  manualUrl: string;
  categoryId: string | null;
  locationId: string | null;
  weightKg: number | null;
  dimensions: { length: number | null; width: number | null; height: number | null } | null;
  cable: { lengthMeters: number | null; connectorIn: string; connectorOut: string } | null;
  cableStockQuantity: number;
  purchaseDate: string;
  purchasePrice: number | null;
  currentValue: number | null;
  depreciationRate: number | null;
  rentalPricePerDay: number | null;
  warrantyUntil: string;
  serialNumber: string;
  barcode: string;
  active: boolean;
  power: {
    watts: number | null;
    amps: number | null;
    volts: number | null;
    phase: 'single_phase' | 'three_phase';
    inputConnectorId: string | null;
    outputConnectorId: string | null;
    notes: string;
  };
  preCheckAvailable: boolean;
  requiresPreCheck: boolean;
  preCheckInstructions: string;
  flags: { simpleQuantity: boolean; requiresSerial: boolean; hideEvents: boolean; disableUnits: boolean; readOnly: boolean };
  counts: { images: number; files: number; components: number };
  units: WarehouseUnit[];
  components: WarehouseComponent[];
  compatible: WarehouseCompatible[];
  images: WarehouseImage[];
  files: WarehouseFile[];
  history: WarehouseHistoryEntry[];
  /** Katalog wizualizatora (zakładka „Wizualizacja”); `null` albo brak — sprzęt nie jest w katalogu. */
  visual?: EquipmentVisualRecord | null;
};

export type WarehouseUnitEvent = {
  id: string;
  type: string;
  description: string;
  imageUrl: string | null;
  oldStatus: string;
  newStatus: string;
  at: string | null;
  author: string;
};

/** Nazwy kategorii, lokalizacji i wtyków (karta pokazuje nazwy zamiast identyfikatorów). */
export type WarehouseNames = {
  categories: Map<string, { name: string; parentId: string | null }>;
  locations: Map<string, string>;
  connectors: Map<string, string>;
};

async function headers(json = false): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  return {
    Authorization: `Bearer ${session.access_token}`,
    'x-mavinci-client': 'phone',
    Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function reply<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!response.ok) throw new Error(body?.error || body?.message || `Operacja nie powiodła się (HTTP ${response.status}).`);
  return body as T;
}

async function get<T>(params: Record<string, string>): Promise<T> {
  const query = new URLSearchParams(params).toString();
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}?${query}`, { headers: await headers() });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Sprawdź internet i spróbuj ponownie.');
  }
  return reply<T>(response);
}

/** Karta sprzętu jak `/crm/equipment/[id]`. */
export const fetchEquipmentDetail = (id: string) => get<EquipmentDetailData>({ op: 'detail', id });

/** Historia jednostki (uszkodzenia, naprawy, serwis, notatki). */
export async function fetchUnitEvents(unitId: string): Promise<WarehouseUnitEvent[]> {
  const data = await get<{ events?: WarehouseUnitEvent[] }>({ op: 'unitEvents', id: unitId });
  return data.events ?? [];
}

/** Nazwy kategorii, lokalizacji i wtyków (odczyt bezpośrednio z bazy — RLS jak w CRM). */
export async function fetchWarehouseNames(): Promise<WarehouseNames> {
  const [categories, locations, connectors] = await Promise.all([
    supabase.from('warehouse_categories').select('id,name,parent_id'),
    supabase.from('storage_locations').select('id,name'),
    supabase.from('connector_types').select('id,name'),
  ]);
  return {
    categories: new Map(((categories.data ?? []) as { id: string; name: string; parent_id: string | null }[])
      .map((row) => [row.id, { name: row.name, parentId: row.parent_id }])),
    locations: new Map(((locations.data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name])),
    connectors: new Map(((connectors.data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name])),
  };
}

/** Czynność magazynu (np. `imagePrimary`, `imageDelete`) — zarządzanie magazynem. */
export async function warehouseAction(op: string, body: Record<string, unknown>): Promise<void> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Sprawdź internet i spróbuj ponownie.');
  }
  await reply<{ ok?: boolean }>(response);
}

/** Zdjęcie do galerii sprzętu (aparat albo galeria telefonu) — multipart jak „Dodaj zdjęcia” w CRM i na Macu. */
export async function uploadEquipmentPhoto(
  equipmentId: string,
  photo: { uri: string; name: string; mimeType: string },
): Promise<void> {
  const form = new FormData();
  // React Native wysyła plik z dysku telefonu po `uri` (bez wczytywania do pamięci).
  form.append('file', { uri: photo.uri, name: photo.name, type: photo.mimeType } as unknown as Blob);
  const auth = await headers();
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}?op=gallery&equipmentId=${encodeURIComponent(equipmentId)}`, {
      method: 'POST',
      headers: { Authorization: auth.Authorization, 'x-mavinci-client': 'phone', Accept: 'application/json' },
      body: form,
    });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Sprawdź internet i spróbuj ponownie.');
  }
  await reply<{ ok?: boolean }>(response);
}

// MARK: Etykiety i obliczenia (jak `WarehouseLabels` na Macu i karta w CRM)

export const UNIT_STATUS: Record<string, { label: string; color: string }> = {
  available: { label: 'Dostępny', color: '#4ade80' },
  damaged: { label: 'Uszkodzony', color: '#f87171' },
  in_service: { label: 'Serwis', color: '#fb923c' },
  retired: { label: 'Wycofany', color: '#9ca3af' },
  in_use: { label: 'W użyciu', color: '#60a5fa' },
  reserved: { label: 'Zarezerwowany', color: '#fbbf24' },
};
export const unitStatus = (status: string) => UNIT_STATUS[status] ?? { label: status || 'Nieznany', color: '#9ca3af' };

const EVENT_TYPES: Record<string, { label: string; color: string }> = {
  damage: { label: 'Uszkodzenie', color: '#f87171' },
  repair: { label: 'Naprawa', color: '#4ade80' },
  service: { label: 'Serwis', color: '#fb923c' },
  status_change: { label: 'Zmiana statusu', color: '#60a5fa' },
  note: { label: 'Notatka', color: '#b0b0b0' },
  inspection: { label: 'Inspekcja', color: '#b0b0b0' },
  sold: { label: 'Sprzedaż', color: '#c084fc' },
};
export const unitEventType = (type: string) => EVENT_TYPES[type] ?? { label: type, color: '#b0b0b0' };

export const COMPATIBILITY: Record<string, { label: string; color: string }> = {
  required: { label: 'Wymagany', color: '#f87171' },
  recommended: { label: 'Zalecany', color: '#60a5fa' },
  optional: { label: 'Opcjonalny', color: '#4ade80' },
};

const HISTORY_FIELDS: Record<string, string> = {
  name: 'Nazwa',
  warehouse_category_id: 'Kategoria',
  brand: 'Marka',
  model: 'Model',
  description: 'Opis',
  weight_kg: 'Waga (kg)',
  dimensions_cm: 'Wymiary (cm)',
  user_manual_url: 'Instrukcja obsługi',
  purchase_date: 'Data zakupu',
  purchase_price: 'Cena zakupu',
  rental_price_per_day: 'Cena wynajmu za dzień',
  serial_number: 'Numer seryjny',
  power_specs: 'Specyfikacja prądowa',
  requires_pre_check: 'Sprawdzenie przed wydaniem',
  pre_check_instructions: 'Instrukcja sprawdzenia',
  visual_profile: 'Wizualizacja',
};
export const historyField = (field: string) => HISTORY_FIELDS[field] ?? field;

/** `2026-12-01` → `01.12.2026`. */
export const dayLabel = (value: string | null | undefined) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return match ? `${match[3]}.${match[2]}.${match[1]}` : '';
};

export const dateTimeLabel = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('pl-PL', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
};

export const moneyLabel = (value: number | null | undefined) =>
  value == null ? '' : `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;

export const numberLabel = (value: number | null | undefined) =>
  value == null ? '' : value.toLocaleString('pl-PL', { maximumFractionDigits: 2 });

/** Rozmiar pliku jak `formatBytes` w CRM. */
export function fileSizeLabel(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${numberLabel(bytes / 1024 ** index)} ${units[index]}`;
}

/** Wartość bieżąca z amortyzacji jak `calculateCurrentValue` w CRM (domyślnie 10% rocznie). */
export function depreciatedValue(price: number | null, purchaseDate: string, rate: number | null): number | null {
  if (price == null || price <= 0) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(purchaseDate || '');
  if (!match) return null;
  const purchased = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const years = (Date.now() - purchased.getTime()) / (365.25 * 86_400_000);
  if (years <= 0) return price;
  return Math.max(0, price * (1 - (rate ?? 10) / 100) ** years);
}
