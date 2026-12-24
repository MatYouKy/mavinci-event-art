import { requiresKrsForLegalForm } from '@/lib/organizations/organizationLegalForm';

export type GUSRegistrySource = 'gus' | 'mf_whitelist' | 'krs' | 'ceidg';

/** Odpowiedź jednego rejestru (`/bridge/gus/company`): dane, brak podmiotu, błąd albo pominięty (np. brak klucza). */
export interface GUSRegistryCheck {
  source: GUSRegistrySource;
  status: 'ok' | 'not_found' | 'error' | 'skipped';
  note: string;
}

export interface GUSCompanyData {
  nip: string;
  name: string;
  source?: GUSRegistrySource;
  dataSources?: GUSRegistrySource[];
  registryChecks?: GUSRegistryCheck[];
  /** Rejestr, z którego pochodzi wartość pola. */
  fieldSources?: Partial<Record<'name' | 'regon' | 'krs' | 'legalForm' | 'address' | 'postalCode' | 'city' | 'country' | 'email' | 'phone' | 'website' | 'representation', GUSRegistrySource>>;
  /** Wpis KRS wykreślony (np. po przekształceniu) — dane pochodzą od następcy (`krs`). */
  formerKrs?: string;
  regon?: string;
  address?: string;
  addressParts?: { street: string; buildingNumber: string; apartmentNumber: string };
  city?: string;
  postalCode?: string;
  country?: string;
  voivodeship?: string;
  alias?: string;
  email?: string;
  phone?: string;
  website?: string;
  krs?: string;
  legalForm?: string;
  legalFormName?: string;
  legalFormSource?: 'gus' | 'krs' | 'ceidg' | 'inference';
  businessType?: 'company' | 'hotel' | 'restaurant' | 'venue' | 'freelancer' | 'other';
  registryEntityType?: string;
  registryName?: string;
  registryNumber?: string;
  representationType?: 'sole' | 'joint' | 'joint_with_proxy' | 'proxy' | 'other';
  representationRule?: string;
  representationBasis?: string;
  representationVerifiedAt?: string;
  vatStatus?: string;
  registrationDate?: string;
  workingAddress?: string;
  residenceAddress?: string;
  bankAccountCount?: number;
  hasVirtualAccounts?: boolean;
  representatives?: Array<{
    firstName: string;
    lastName: string;
    fullName: string;
    title: string;
    kind?: 'board_member' | 'proxy' | 'representative' | 'partner';
    authorization?: string;
  }>;
  partners?: Array<{
    firstName: string;
    lastName: string;
    fullName: string;
    title: string;
  }>;
  registryRoles?: Array<{
    kind: 'board_member' | 'proxy';
    title: string;
    authorization?: string;
    fullName?: string;
    nameAvailable: boolean;
  }>;
}

export const registrySourceLabels: Record<GUSRegistrySource, string> = {
  gus: 'GUS (REGON)',
  mf_whitelist: 'Biała lista VAT',
  krs: 'KRS',
  ceidg: 'CEIDG',
};

/** Krótko przy polu formularza: skąd wartość. */
export const registrySourceShortLabels: Record<GUSRegistrySource, string> = {
  gus: 'z GUS',
  mf_whitelist: 'z białej listy',
  krs: 'z KRS',
  ceidg: 'z CEIDG',
};

/** Pola formularza organizacji uzupełniane z rejestrów (kolumna → pole odpowiedzi i jego źródło). */
const registryFormFields: Record<string, [keyof GUSCompanyData, keyof NonNullable<GUSCompanyData['fieldSources']> | null]> = {
  name: ['name', 'name'],
  alias: ['alias', null],
  legal_form: ['legalForm', 'legalForm'],
  krs: ['krs', 'krs'],
  regon: ['regon', 'regon'],
  address: ['address', 'address'],
  postal_code: ['postalCode', 'postalCode'],
  city: ['city', 'city'],
  country: ['country', 'country'],
  email: ['email', 'email'],
  phone: ['phone', 'phone'],
  website: ['website', 'website'],
};

export const registryFieldLabels: Record<string, string> = {
  name: 'Nazwa pełna',
  alias: 'Alias',
  legal_form: 'Forma prawna',
  krs: 'KRS',
  regon: 'REGON',
  address: 'Adres',
  postal_code: 'Kod pocztowy',
  city: 'Miasto',
  country: 'Kraj',
  email: 'E-mail',
  phone: 'Telefon',
  website: 'Strona www',
};

/** Wartość pola formularza z rejestru i rejestr, z którego pochodzi; `null` — rejestry jej nie podały. */
export function registryFieldValue(data: GUSCompanyData | null | undefined, field: string) {
  const entry = registryFormFields[field];
  if (!data || !entry) return null;
  const value = String(data[entry[0]] ?? '').trim();
  if (!value || (field === 'krs' && !requiresKrsForLegalForm(data.legalForm))) return null;
  return { value, source: entry[1] ? data.fieldSources?.[entry[1]] : undefined };
}

/** Pola uzupełnione z rejestrów i pola, których rejestry nie podały (do karty przy formularzu). */
export function registryFieldSummary(data: GUSCompanyData) {
  const fields = Object.keys(registryFormFields).filter((field) => field !== 'krs' || requiresKrsForLegalForm(data.legalForm));
  return {
    filled: fields.filter((field) => registryFieldValue(data, field)),
    missing: fields.filter((field) => !registryFieldValue(data, field) && field !== 'alias' && field !== 'country'),
  };
}

const fieldsWord = (count: number) =>
  count === 1 ? 'pole' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'pola' : 'pól';

/** Komunikat po pobraniu danych z rejestrów (CRM — dodawanie i edycja organizacji). */
export function registryLookupSummary(data: GUSCompanyData) {
  const { filled } = registryFieldSummary(data);
  const sources = (data.dataSources?.length ? data.dataSources : data.source ? [data.source] : []).map((source) => registrySourceLabels[source] || source);
  return `Uzupełniono ${filled.length} ${fieldsWord(filled.length)} z rejestrów${sources.length ? ` (${sources.join(', ')})` : ''}`;
}

const normalizePersonName = (value?: string | null) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[Łł]/g, 'L')
    .toLocaleLowerCase('pl-PL')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function findExactRegistryRepresentativeContact<
  T extends {
    id: string;
    full_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
  },
>(data: GUSCompanyData, contacts: T[]) {
  const eligiblePeople = (data.representatives || []).filter((person) => {
    if (data.representationType === 'sole') return person.kind !== 'proxy';
    if (data.representationType === 'proxy') return person.kind === 'proxy';
    return false;
  });
  if (eligiblePeople.length !== 1) return null;

  const registryPerson = eligiblePeople[0];
  const expectedName = normalizePersonName(registryPerson.fullName);
  const matches = contacts.filter((contact) =>
    [
      contact.full_name,
      [contact.first_name, contact.last_name].filter(Boolean).join(' '),
    ].some((value) => normalizePersonName(value) === expectedName),
  );

  return matches.length === 1
    ? { contact: matches[0], title: registryPerson.title || null }
    : null;
}

export async function fetchCompanyDataFromGUS(nip: string, options: { signal?: AbortSignal } = {}): Promise<GUSCompanyData | null> {
  const cleanNip = nip.replace(/\D/g, '');

  if (cleanNip.length !== 10) {
    throw new Error('Nieprawidłowy format NIP');
  }

  const response = await fetch('/bridge/gus/company', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ nip: cleanNip }),
    signal: options.signal,
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Błąd podczas pobierania danych z GUS');
  }

  return data;
}

export function parseGoogleMapsUrl(url: string): { latitude: number; longitude: number } | null {
  try {
    if (url.includes('goo.gl') || url.includes('maps.app.goo.gl')) {
      throw new Error('Skrócone linki nie są obsługiwane. Otwórz link w przeglądarce, skopiuj pełny URL z paska adresu i wklej tutaj.');
    }

    const patterns = [
      /@(-?\d+\.\d+),(-?\d+\.\d+)/,
      /\?q=(-?\d+\.\d+),(-?\d+\.\d+)/,
      /place\/[^/]+\/@(-?\d+\.\d+),(-?\d+\.\d+)/,
      /ll=(-?\d+\.\d+),(-?\d+\.\d+)/,
      /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    ];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) {
        const latitude = parseFloat(match[1]);
        const longitude = parseFloat(match[2]);

        if (!isNaN(latitude) && !isNaN(longitude)) {
          return { latitude, longitude };
        }
      }
    }

    return null;
  } catch (error) {
    console.error('Error parsing Google Maps URL:', error);
    throw error;
  }
}
