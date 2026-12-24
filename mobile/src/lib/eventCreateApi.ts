import { supabase } from './supabase';
import type { LocationOption, PlaceDetails, PlacePrediction } from './eventDetailsApi';

/*
 * „Nowy event” w telefonie i na tablecie — to samo API co kreator na Macu i `EventWizard` w CRM (`/bridge/native/v1/events`,
 * `src/lib/native/eventCreate.ts`): dane formularza (`createSetup`: firmy realizujące, organizacje, osoby kontaktowe,
 * kategorie z marką, lokalizacje), sale obiektu (`rooms`), nietypowe dni (`specialDays`), wyszukiwarka miejsc Google
 * (`placeSearch`, `placeDetails`, `createLocation`), nowa osoba kontaktowa (`createContact`), zapis wydarzenia z walidacją
 * `eventWizardSchema` na serwerze (`create` — błędy pól w `fieldErrors`, szczegóły dla administratora w `save-error`) i budżet
 * z oferty utworzonej w kreatorze (`budgetFromOffer`). Token pracownika, `x-mavinci-client: phone`; RLS jak w CRM.
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/events`;

/** Błąd serwera z błędami pól formularza (`fieldErrors`). */
export class EventFormFailure extends Error {
  fieldErrors: Record<string, string>;
  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

async function headers(json = false): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  return {
    Authorization: `Bearer ${session.access_token}`, 'x-mavinci-client': 'phone', Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function request<T>(init: () => Promise<Response>): Promise<T> {
  let response: Response;
  try {
    response = await init();
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.');
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string; fieldErrors?: Record<string, unknown> }) | null;
  if (!response.ok) {
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(body?.fieldErrors || {})) if (value != null && String(value).trim()) fields[key] = String(value);
    throw new EventFormFailure(body?.error || `Operacja nie powiodła się (HTTP ${response.status}).`, fields);
  }
  return body as T;
}

const get = async <T,>(op: string, params: Record<string, string> = {}) => {
  const query = new URLSearchParams({ op, ...params }).toString();
  const head = await headers();
  return request<T>(() => fetch(`${ENDPOINT}?${query}`, { headers: head }));
};
const post = async <T,>(op: string, body: Record<string, unknown>) => {
  const head = await headers(true);
  return request<T>(() => fetch(ENDPOINT, { method: 'POST', headers: head, body: JSON.stringify({ ...body, op }) }));
};

const text = (value: unknown) => (value == null ? '' : String(value));
const optional = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

export type CreateContact = { id: string; name: string; type: string; organizationIds: string[] };
export type CreateSetup = {
  canCreate: boolean;
  /** `venueLocationId` — hotel: jego lokalizacja wpisuje się sama po wyborze klienta. */
  organizations: Array<{ id: string; name: string; alias: string | null; venueLocationId: string | null }>;
  contacts: CreateContact[];
  /** Kategoria z domyślną marką (np. Wesele → Event Rulers) i czy obowiązkową. */
  categories: Array<{ id: string; name: string; companyId: string | null; companyLocked: boolean }>;
  companies: Array<{ id: string; name: string; nip: string | null; isDefault: boolean }>;
  locations: LocationOption[];
};

const contactOf = (row: any): CreateContact => ({
  id: text(row?.id), name: text(row?.name), type: text(row?.type),
  organizationIds: Array.isArray(row?.organizationIds) ? row.organizationIds.map(String) : [],
});
const locationOf = (row: any): LocationOption => ({
  id: text(row?.id), name: text(row?.name), address: optional(row?.address), city: optional(row?.city), postalCode: optional(row?.postal_code),
  formattedAddress: optional(row?.formatted_address),
});

export async function createSetup(): Promise<CreateSetup> {
  const raw = await get<any>('createSetup');
  return {
    canCreate: raw.canCreate === true,
    organizations: ((raw.organizations || []) as any[]).map((row) => ({
      id: text(row.id), name: text(row.name), alias: optional(row.alias), venueLocationId: optional(row.venueLocationId),
    })),
    contacts: ((raw.contacts || []) as any[]).map(contactOf),
    categories: ((raw.categories || []) as any[]).map((row) => ({
      id: text(row.id), name: text(row.name), companyId: optional(row.companyId), companyLocked: row.companyLocked === true,
    })),
    companies: ((raw.companies || []) as any[]).map((row) => ({ id: text(row.id), name: text(row.name), nip: optional(row.nip), isDefault: row.isDefault === true })),
    locations: ((raw.locations || []) as any[]).map(locationOf),
  };
}

export type LocationRooms = { error: boolean; rooms: Array<{ id: string; name: string; notes: string | null }> };
export async function locationRooms(locationId: string): Promise<LocationRooms> {
  const raw = await get<any>('rooms', { locationId });
  return {
    error: raw.error === true,
    rooms: ((raw.rooms || []) as any[]).map((row) => ({ id: text(row.id), name: text(row.name), notes: optional(row.notes) })),
  };
}

export type SpecialDays = { days: Array<{ date: string; tone: 'danger' | 'warning' | 'info'; message: string }>; more: number };
export async function specialDays(from: string, to: string): Promise<SpecialDays> {
  const raw = await get<any>('specialDays', { from, to });
  return {
    days: ((raw.days || []) as any[]).map((row) => ({
      date: text(row.date), tone: row.tone === 'danger' || row.tone === 'warning' ? row.tone : 'info', message: text(row.message),
    })),
    more: Number(raw.more) || 0,
  };
}

export async function searchPlaces(input: string, session: string): Promise<PlacePrediction[]> {
  const raw = await get<{ predictions?: any[] }>('placeSearch', { input, sessiontoken: session });
  return (raw.predictions || []).filter((row) => row?.placeId).map((row) => ({ placeId: String(row.placeId), main: String(row.main || ''), secondary: String(row.secondary || '') }));
}

/** Miejsce z Map Google → nowa lokalizacja (jak „Dodaj nową lokalizację” w CRM). */
export async function addPlace(prediction: PlacePrediction, session: string): Promise<LocationOption> {
  const details = await get<PlaceDetails>('placeDetails', { placeId: prediction.placeId, sessiontoken: session });
  const reply = await post<{ location: any }>('createLocation', {
    name: details.name || prediction.main, address: details.address, city: details.city, postalCode: details.postalCode, country: details.country,
    latitude: details.latitude, longitude: details.longitude, googleMapsUrl: details.googleMapsUrl, placeId: details.placeId, formattedAddress: details.formattedAddress,
  });
  return locationOf(reply.location);
}

export async function createContact(input: { firstName: string; lastName: string; email: string; phone: string; clientType: string; organizationId: string }) {
  const reply = await post<{ contact: any }>('createContact', {
    first_name: input.firstName, last_name: input.lastName, email: input.email, phone: input.phone, clientType: input.clientType, organization_id: input.organizationId,
  });
  return contactOf(reply.contact);
}

export type EventDraft = {
  id?: string;
  name: string;
  clientType: string;
  my_company_id: string;
  organization_id: string;
  contact_person_id: string;
  category_id: string;
  event_date: string;
  event_end_date: string;
  location: string;
  location_id: string;
  location_room_ids: string[];
  stage_room_id: string | null;
  budget: string;
  status: string;
  description: string;
};

/** „Utwórz event” / „Zapisz zmiany” — identyfikator i uwaga serwera (np. brak przypisania do zespołu). */
export async function saveEvent(draft: EventDraft): Promise<{ id: string; notice: string | null }> {
  const reply = await post<{ id: string; notice?: string | null }>('create', draft);
  return { id: text(reply.id), notice: optional(reply.notice) };
}

/** Budżet wydarzenia z oferty utworzonej w kreatorze (`loadEquipmentFromOffer`). */
export async function budgetFromOffer(eventId: string): Promise<boolean> {
  try {
    const reply = await post<{ updated?: boolean }>('budgetFromOffer', { id: eventId });
    return reply.updated === true;
  } catch {
    return false;
  }
}
