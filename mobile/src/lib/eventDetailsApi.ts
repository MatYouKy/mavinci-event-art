import { eventCardAction, eventCardGet, eventCardPost, eventCardQuery } from './eventCardApi';

/*
 * Edycja szczegółów i statusu eventu w telefonie i na tablecie — to samo API serwera CRM co Mac (`/bridge/native/v1/events/card`):
 * karta z uprawnieniami (`flags` — jak `EventDetailPageClient`), dane Szczegółów (`op=details`: firma, sale, potwierdzenie),
 * zapisy pól (`op=update` — termin, lokalizacja z salami, opis, notatki), status (`detailsStatus` — statusy magazynu ustawia
 * magazyn), kategoria, firma realizująca, sale, potwierdzenie e-mail dla klienta, klient i osoby kontaktowe, nowa lokalizacja
 * z wyszukiwarką miejsc Google (moduł `details`). Uprawnienia i walidacje — serwer i RLS jak w CRM.
 */

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const one = (value: any) => (Array.isArray(value) ? value[0] ?? null : value ?? null);

export type DetailsFlags = {
  isAdmin: boolean;
  isCreator: boolean;
  canEventManage: boolean;
  canOffers: boolean;
  canViewCommercials: boolean;
  canViewCommercialDocs: boolean;
  canViewClient: boolean;
};

export type DetailsPage = {
  flags: DetailsFlags;
  event: {
    id: string;
    name: string;
    status: string;
    start: string | null;
    end: string | null;
    locationId: string | null;
    description: string;
    notes: string;
    categoryId: string | null;
    companyId: string | null;
    companyName: string | null;
    clientType: 'business' | 'individual';
    organizationName: string | null;
  };
  location: { id: string; name: string; city: string | null; address: string | null } | null;
  contactName: string | null;
  categories: Array<{ id: string; name: string; color: string | null }>;
};

/** Karta eventu z uprawnieniami (null — widok innego sprzedawcy albo brak dostępu). */
export async function loadDetailsPage(eventId: string): Promise<DetailsPage | null> {
  const reply = await eventCardGet<{ page?: any }>(eventId, 'page');
  const page = reply.page;
  if (!page || page.kind !== 'full') return null;
  const flags = page.flags || {};
  const event = page.event || {};
  const company = one(event.my_company);
  const organization = one(event.organization);
  const contact = page.contact || null;
  return {
    flags: {
      isAdmin: flags.isAdmin === true, isCreator: flags.isCreator === true, canEventManage: flags.canEventManage === true,
      canOffers: flags.canOffers === true, canViewCommercials: flags.canViewCommercials === true,
      canViewCommercialDocs: flags.canViewCommercialDocs === true, canViewClient: flags.canViewClient === true,
    },
    event: {
      id: String(event.id || eventId), name: String(event.name || ''), status: String(event.status || 'inquiry'),
      start: text(event.event_date), end: text(event.event_end_date), locationId: text(event.location_id),
      description: String(event.description || ''), notes: String(event.notes || ''), categoryId: text(event.category_id),
      companyId: text(event.my_company_id), companyName: text(company?.legal_name) || text(company?.name),
      clientType: event.client_type === 'individual' ? 'individual' : 'business',
      organizationName: text(organization?.alias) || text(organization?.name),
    },
    location: page.location?.id ? {
      id: String(page.location.id), name: String(page.location.name || ''), city: text(page.location.city),
      address: text(page.location.formatted_address) || text(page.location.address),
    } : null,
    contactName: contact ? text(contact.full_name) || [contact.first_name, contact.last_name].filter(Boolean).join(' ') || null : null,
    categories: ((page.categories || []) as any[]).map((item) => ({ id: String(item.id), name: String(item.name || ''), color: text(item.color) })),
  };
}

export type DetailsExtras = {
  company: { id: string; name: string | null; legalName: string | null } | null;
  rooms: { locationId: string; error: boolean; rooms: Array<{ id: string; name: string; notes: string | null }>; selected: string[]; stage: string | null } | null;
  confirmation: { historyError: boolean; delivery: { recipient: string; sentAt: string } | null } | null;
};

/** Szczegóły: firma realizująca, sale obiektu, historia potwierdzenia e-mail (gdy można zmieniać status). */
export async function loadDetailsExtras(eventId: string, canManageStatus: boolean): Promise<DetailsExtras | null> {
  const reply = await eventCardGet<{ details?: any }>(eventId, 'details', { status: canManageStatus ? '1' : '0', equipment: '0' });
  const details = reply.details;
  if (!details) return null;
  return {
    company: details.company ? { id: String(details.company.id), name: text(details.company.name), legalName: text(details.company.legal_name) } : null,
    rooms: details.rooms ? {
      locationId: String(details.rooms.locationId), error: details.rooms.error === true,
      rooms: ((details.rooms.rooms || []) as any[]).map((room) => ({ id: String(room.id), name: String(room.name || ''), notes: text(room.notes) })),
      selected: ((details.rooms.selected || []) as any[]).map(String), stage: text(details.rooms.stage),
    } : null,
    confirmation: details.confirmation ? {
      historyError: details.confirmation.historyError === true,
      delivery: details.confirmation.delivery ? { recipient: String(details.confirmation.delivery.recipient || ''), sentAt: String(details.confirmation.delivery.sentAt || '') } : null,
    } : null,
  };
}

export const updateEventFields = (eventId: string, data: Record<string, unknown>) => eventCardPost<{ ok: boolean }>(eventId, 'update', { data });
export const setEventStatus = (eventId: string, status: string, previous: string) => eventCardPost<{ ok: boolean }>(eventId, 'detailsStatus', { status, previous });
export const setEventCategory = (eventId: string, categoryId: string | null) => eventCardPost<{ ok: boolean }>(eventId, 'category', { categoryId });
export const setEventCompany = (eventId: string, companyId: string) => eventCardPost<{ ok: boolean }>(eventId, 'company', { companyId });
export const saveEventRooms = (eventId: string, input: { locationId: string; ids: string[]; stage: string | null; originalIds: string[]; originalStage: string | null }) =>
  eventCardPost<{ ok: boolean }>(eventId, 'rooms', input);

export type RealizationCompany = { id: string; name: string; legalName: string | null; nip: string | null; email: string | null; logoUrl: string | null };
export async function realizationCompanies(eventId: string): Promise<RealizationCompany[]> {
  const reply = await eventCardGet<{ companies?: any[] }>(eventId, 'companies');
  return (reply.companies || []).map((row) => ({
    id: String(row.id), name: String(row.name || ''), legalName: text(row.legal_name), nip: text(row.nip), email: text(row.email), logoUrl: text(row.logo_url),
  }));
}

export type LocationOption = { id: string; name: string; address: string | null; city: string | null; postalCode: string | null; formattedAddress: string | null };
/** Tekst pola `location` jak `LocationSelector` w CRM: „Nazwa, Miasto, Kod”. */
export const locationLabel = (location: Pick<LocationOption, 'name' | 'city' | 'postalCode'>) =>
  [location.name, location.city, location.postalCode].filter((part) => part && String(part).trim()).join(', ');
const mapLocation = (row: any): LocationOption => ({
  id: String(row.id), name: String(row.name || ''), address: text(row.address), city: text(row.city), postalCode: text(row.postal_code), formattedAddress: text(row.formatted_address),
});
export async function eventLocations(eventId: string): Promise<LocationOption[]> {
  const reply = await eventCardGet<{ locations?: any[] }>(eventId, 'locations');
  return (reply.locations || []).map(mapLocation);
}

export type PlacePrediction = { placeId: string; main: string; secondary: string };
export async function searchPlaces(eventId: string, input: string, session: string): Promise<PlacePrediction[]> {
  const reply = await eventCardQuery<{ predictions?: any[] }>(eventId, 'details', 'placeSearch', { input, sessiontoken: session });
  return (reply.predictions || []).filter((row) => row?.placeId).map((row) => ({ placeId: String(row.placeId), main: String(row.main || ''), secondary: String(row.secondary || '') }));
}
export type PlaceDetails = {
  name: string; latitude: number | null; longitude: number | null; formattedAddress: string; placeId: string; googleMapsUrl: string;
  address: string; city: string; postalCode: string; country: string;
};
export const placeDetails = (eventId: string, placeId: string, session: string) =>
  eventCardQuery<PlaceDetails>(eventId, 'details', 'placeDetails', { placeId, sessiontoken: session });
/** Nowa lokalizacja (jak „Dodaj nową lokalizację” w CRM) — wybór dla eventu osobnym zapisem. */
export async function createLocation(eventId: string, place: PlaceDetails & { name: string }): Promise<LocationOption> {
  const reply = await eventCardAction<{ location: any }>(eventId, 'details', 'locationCreate', {
    name: place.name, address: place.address, city: place.city, postalCode: place.postalCode, country: place.country, latitude: place.latitude,
    longitude: place.longitude, googleMapsUrl: place.googleMapsUrl, placeId: place.placeId, formattedAddress: place.formattedAddress,
  });
  return mapLocation(reply.location);
}

export type ConfirmationPreview = { eventName: string; eventDate: string | null; recipientEmail: string | null; recipientName: string };
export async function confirmationPreview(eventId: string): Promise<ConfirmationPreview> {
  const reply = await eventCardGet<{ preview: any }>(eventId, 'confirmationPreview');
  const preview = reply.preview || {};
  return { eventName: String(preview.eventName || 'Wydarzenie'), eventDate: text(preview.eventDate), recipientEmail: text(preview.recipientEmail), recipientName: String(preview.recipientName || '') };
}
export const sendConfirmation = (eventId: string, expectedRecipientEmail: string) =>
  eventCardPost<{ recipientEmail?: string; historyRecorded?: boolean }>(eventId, 'sendConfirmation', { expectedRecipientEmail });

// ── Klient i osoby kontaktowe (`EditEventClientModal`) ─────────────────────────────────────────────────────────────

export type ClientPerson = { id: string; name: string; email: string | null; phone: string | null; position: string | null };
export type ClientEditor = {
  clientType: 'business' | 'individual';
  organizationId: string | null;
  contactPersonId: string | null;
  organizations: Array<{ id: string; name: string; alias: string | null }>;
  individuals: ClientPerson[];
  persons: Array<{ id: string; contactId: string; primary: boolean; role: string; contact: ClientPerson | null }>;
};
const mapPerson = (row: any): ClientPerson | null => (row?.id ? {
  id: String(row.id), name: String(row.name || 'Kontakt bez nazwy'), email: text(row.email), phone: text(row.phone), position: text(row.position),
} : null);

export async function loadClientEditor(eventId: string): Promise<ClientEditor> {
  const reply = await eventCardQuery<any>(eventId, 'details', 'clientEditor');
  return {
    clientType: reply.clientType === 'individual' ? 'individual' : 'business',
    organizationId: text(reply.organizationId), contactPersonId: text(reply.contactPersonId),
    organizations: ((reply.organizations || []) as any[]).map((row) => ({ id: String(row.id), name: String(row.name || ''), alias: text(row.alias) })),
    individuals: ((reply.individuals || []) as any[]).map(mapPerson).filter((row): row is ClientPerson => row !== null),
    persons: ((reply.persons || []) as any[]).map((row) => ({
      id: String(row.id), contactId: String(row.contactId), primary: row.primary === true, role: String(row.role || ''), contact: mapPerson(row.contact),
    })),
  };
}
export async function organizationContacts(eventId: string, organizationId: string): Promise<ClientPerson[]> {
  const reply = await eventCardQuery<{ contacts?: any[] }>(eventId, 'details', 'businessContacts', { organizationId });
  return (reply.contacts || []).map(mapPerson).filter((row): row is ClientPerson => row !== null);
}
export const clientAction = <T = { ok: boolean; id?: string }>(eventId: string, action: string, payload: Record<string, unknown>) =>
  eventCardAction<T>(eventId, 'details', action, payload);

// ── Statusy ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const EVENT_STATUSES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'inquiry', label: 'Zapytanie' }, { id: 'offer_to_send', label: 'Oferta do wysłania' }, { id: 'offer_sent', label: 'Oferta wysłana' },
  { id: 'offer_accepted', label: 'Oferta zaakceptowana' }, { id: 'in_preparation', label: 'W przygotowaniu' }, { id: 'ready_for_live', label: 'Gotowy do realizacji' },
  { id: 'in_progress', label: 'W trakcie' }, { id: 'completed', label: 'Zrealizowany' }, { id: 'cancelled', label: 'Anulowany' },
  { id: 'invoiced', label: 'Zafakturowany' }, { id: 'settled', label: 'Rozliczony' },
];
/** Statusy ustawiane przez magazyn (przyjęcie i gotowość) — nie z listy. */
export const WAREHOUSE_STATUSES = ['in_preparation', 'ready_for_live'];
/** Statusy, w których klient może dostać potwierdzenie realizacji e-mailem. */
export const CONFIRMATION_STATUSES = ['offer_accepted', 'in_preparation', 'ready_for_live', 'in_progress', 'completed', 'invoiced', 'settled'];
export const statusLabel = (status: string) => EVENT_STATUSES.find((item) => item.id === status)?.label || status;
