import { pathLabel } from '@/lib/SEO/breadcrumbs';

/*
 * Kreator zapytania na stronie WWW (u352) — wspólne słowniki, walidacja i teksty dla formularza (przeglądarka) i serwera
 * (`/bridge/public/inquiry`, `/bridge/public/inquiry/estimate`). Krok 1: co i kiedy, krok 2: czego potrzebujesz (+ orientacyjne
 * widełki z asystenta), krok 3: kontakt. Bez obietnic terminu odpowiedzi.
 */

export const WIZARD_EVENT_TYPES = [
  { value: 'conference', label: 'Konferencja lub szkolenie' },
  { value: 'gala', label: 'Gala lub bankiet' },
  { value: 'corporate', label: 'Event firmowy lub integracja' },
  { value: 'themed_party', label: 'Wieczór tematyczny' },
  { value: 'quiz', label: 'Teleturniej lub quiz' },
  { value: 'concert', label: 'Koncert lub plener' },
  { value: 'private', label: 'Impreza prywatna lub studniówka' },
  { value: 'other', label: 'Inne wydarzenie' },
] as const;
export type WizardEventType = (typeof WIZARD_EVENT_TYPES)[number]['value'];

export const WIZARD_SCOPES = [
  { value: 'sound', label: 'Nagłośnienie i mikrofony' },
  { value: 'led', label: 'Ekran LED i prezentacje' },
  { value: 'light', label: 'Oświetlenie' },
  { value: 'streaming', label: 'Streaming i kamery' },
  { value: 'dj', label: 'DJ i oprawa muzyczna' },
  { value: 'host', label: 'Prowadzący lub konferansjer' },
  { value: 'quiz', label: 'Teleturniej lub quiz' },
  { value: 'casino', label: 'Kasyno eventowe' },
  { value: 'vr', label: 'Symulatory VR' },
  { value: 'decor', label: 'Dekoracje i aranżacja' },
  { value: 'organization', label: 'Organizacja całego wydarzenia' },
] as const;
export type WizardScope = (typeof WIZARD_SCOPES)[number]['value'];

export const DEFAULT_SCOPES: Record<WizardEventType, WizardScope[]> = {
  conference: ['sound', 'led'],
  gala: ['sound', 'light', 'led'],
  corporate: ['sound', 'dj'],
  themed_party: ['decor', 'dj', 'light'],
  quiz: ['quiz', 'sound'],
  concert: ['sound', 'light'],
  private: ['dj', 'sound', 'light'],
  other: [],
};

export const CONTACT_PREFERENCES = [
  { value: 'phone', label: 'Telefonicznie' },
  { value: 'email', label: 'E-mailem' },
  { value: 'any', label: 'Obojętnie' },
] as const;
export type ContactPreference = (typeof CONTACT_PREFERENCES)[number]['value'];

export const ESTIMATE_FEEDBACK = [
  { value: 'ok', label: 'Tak, to realny budżet' },
  { value: 'lower', label: 'Mamy mniejszy budżet' },
  { value: 'discuss', label: 'Wolę omówić' },
] as const;
export type EstimateFeedback = (typeof ESTIMATE_FEEDBACK)[number]['value'];

export type WizardPreset = { eventType?: WizardEventType; scopes?: WizardScope[]; city?: string; note?: string };

/** Dane wydarzenia do szacunku — bez danych osobowych. */
export type EstimateInput = {
  eventType: WizardEventType;
  date: string | null;
  city: string;
  guests: number | null;
  scopes: WizardScope[];
};

/** Odpowiedź asystenta widełek dla klienta (bez cen jednostkowych i produktów spoza szacunku). */
export type PublicEstimate = {
  id: string | null;
  status: 'ok' | 'no_basis' | 'disabled' | 'limited' | 'failed';
  shown: boolean;
  minNet: number | null;
  maxNet: number | null;
  summary: string;
  items: Array<{ name: string; quantity: string; optional: boolean }>;
  notes: string[];
  message: string;
};

export const typeLabel = (value: string) => WIZARD_EVENT_TYPES.find((item) => item.value === value)?.label || 'Wydarzenie';
export const scopeLabel = (value: string) => WIZARD_SCOPES.find((item) => item.value === value)?.label || value;
const isType = (value: unknown): value is WizardEventType => WIZARD_EVENT_TYPES.some((item) => item.value === value);
const isScope = (value: unknown): value is WizardScope => WIZARD_SCOPES.some((item) => item.value === value);

const CITY = /^[\p{L}\d][\p{L}\d .,'()/-]{1,79}$/u;
export const MAX_GUESTS = 10000;

/** Data YYYY-MM-DD od dziś do 3 lat naprzód (strefa Warszawy) albo null. */
export function wizardDate(value: unknown): string | null | false {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const limit = new Date(`${today}T12:00:00Z`);
  limit.setUTCFullYear(limit.getUTCFullYear() + 3);
  return value >= today && date <= limit ? value : false;
}

/** Walidacja kroku 1–2 (szacunek i wysłanie). */
export function normalizeEstimateInput(raw: unknown): { ok: true; input: EstimateInput } | { ok: false; error: string } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (!isType(body.eventType)) return { ok: false, error: 'Wybierz rodzaj wydarzenia.' };
  const date = wizardDate(body.date);
  if (date === false) return { ok: false, error: 'Podaj prawidłową datę wydarzenia albo zaznacz, że termin nie jest jeszcze znany.' };
  const city = typeof body.city === 'string' ? body.city.replace(/\s+/g, ' ').trim() : '';
  if (!CITY.test(city)) return { ok: false, error: 'Podaj miejscowość wydarzenia.' };
  let guests: number | null = null;
  if (body.guests !== null && body.guests !== undefined && body.guests !== '') {
    const value = Number(body.guests);
    if (!Number.isInteger(value) || value < 1 || value > MAX_GUESTS) return { ok: false, error: `Podaj liczbę gości od 1 do ${MAX_GUESTS} albo zostaw pole puste.` };
    guests = value;
  }
  const scopes = Array.isArray(body.scopes) ? Array.from(new Set(body.scopes.filter(isScope))) : [];
  if (!scopes.length) return { ok: false, error: 'Zaznacz, czego potrzebujesz — przynajmniej jedną pozycję.' };
  scopes.sort((a, b) => WIZARD_SCOPES.findIndex((item) => item.value === a) - WIZARD_SCOPES.findIndex((item) => item.value === b));
  return { ok: true, input: { eventType: body.eventType, date, city, guests, scopes } };
}

export const plDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');

/** Temat zapytania w CRM: „Konferencja lub szkolenie — Mrągowo, 14.05.2027, 120 os.” */
export function inquirySubject(input: EstimateInput): string {
  const parts = [input.city, plDate(input.date) || 'termin do ustalenia', input.guests ? `${input.guests} os.` : ''].filter(Boolean);
  return `${typeLabel(input.eventType)} — ${parts.join(', ')}`.slice(0, 250);
}

/** „12 500 zł” — odstęp tysięcy także w liczbach czterocyfrowych (Intl dla pl-PL go pomija), spacja nierozdzielająca. */
export const formatPln = (value: number) => `${String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0zł`;

/** „8 000 – 12 500 zł netto” albo „ok. 4 500 zł netto”. */
export function estimateRange(minNet: number | null, maxNet: number | null): string {
  if (minNet == null || maxNet == null) return '';
  if (Math.round(minNet) === Math.round(maxNet)) return `ok. ${formatPln(minNet)} netto`;
  return `${formatPln(minNet).replace('\u00a0zł', '')} – ${formatPln(maxNet)} netto`;
}

const PATH_PRESETS: Array<[RegExp, WizardPreset]> = [
  [/^\/oferta\/konferencje(\/|$)/, { eventType: 'conference', scopes: ['sound', 'led'] }],
  [/^\/oferta\/wieczory-tematyczne(\/|$)/, { eventType: 'themed_party', scopes: ['decor', 'dj', 'light'] }],
  [/^\/oferta\/quizy-teleturnieje(\/|$)/, { eventType: 'quiz', scopes: ['quiz', 'sound'] }],
  [/^\/oferta\/kasyno(\/|$)/, { eventType: 'corporate', scopes: ['casino'] }],
  [/^\/oferta\/integracje(\/|$)/, { eventType: 'corporate', scopes: ['sound', 'dj'] }],
  [/^\/oferta\/dj-eventowy(\/|$)/, { scopes: ['dj', 'sound'] }],
  [/^\/oferta\/streaming(\/|$)/, { scopes: ['streaming'] }],
  [/^\/oferta\/symulatory-vr(\/|$)/, { scopes: ['vr'] }],
  [/^\/oferta\/technika-sceniczna(\/|$)/, { scopes: ['sound', 'light', 'led'] }],
];

/** Strony ofert w miastach (`/oferta/<oferta>/<miasto>`); pozostałe podstrony trzeciego poziomu nie są miastami. */
const CITY_OFFERS = new Set(['konferencje', 'technika-sceniczna', 'kasyno', 'wieczory-tematyczne']);
const NOT_CITY = new Set(['zasady', 'motywy']);

/** Podpowiedź z podstrony: rodzaj, zakres i miasto z adresu (np. /oferta/konferencje/olsztyn → Olsztyn). */
export function presetFromPath(pathname: string | null | undefined): WizardPreset {
  const path = (pathname || '/').split(/[?#]/)[0];
  const preset = PATH_PRESETS.find(([pattern]) => pattern.test(path))?.[1] || {};
  const segments = path.split('/').filter(Boolean);
  const cityPage = segments.length === 3 && segments[0] === 'oferta' && CITY_OFFERS.has(segments[1]) && !NOT_CITY.has(segments[2]);
  const city = cityPage ? pathLabel(segments[2], () => '') : '';
  return { ...preset, ...(city ? { city } : {}) };
}

export type WizardContactInput = {
  name: string;
  company: string;
  email: string;
  phone: string;
  preference: ContactPreference;
  preferredTime: string;
  note: string;
  venue: string;
};

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
const PHONE = /^\+?[\d\s()-]{7,24}$/;
const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '');

/** Walidacja kroku 3 (kontakt). */
export function normalizeContact(raw: unknown): { ok: true; contact: WizardContactInput } | { ok: false; error: string } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const contact: WizardContactInput = {
    name: clean(body.name, 150).replace(/\s+/g, ' '),
    company: clean(body.company, 200).replace(/\s+/g, ' '),
    email: clean(body.email, 254).toLowerCase(),
    phone: clean(body.phone, 40),
    preference: CONTACT_PREFERENCES.some((item) => item.value === body.preference) ? (body.preference as ContactPreference) : 'any',
    preferredTime: clean(body.preferredTime, 120).replace(/\s+/g, ' '),
    note: clean(body.note, 3000),
    venue: clean(body.venue, 200).replace(/\s+/g, ' '),
  };
  if (contact.name.length < 2) return { ok: false, error: 'Podaj imię i nazwisko.' };
  if (!EMAIL.test(contact.email)) return { ok: false, error: 'Podaj prawidłowy adres e-mail.' };
  if (contact.phone && !PHONE.test(contact.phone)) return { ok: false, error: 'Podaj prawidłowy numer telefonu albo zostaw pole puste.' };
  if (contact.preference === 'phone' && !contact.phone) return { ok: false, error: 'Podaj numer telefonu, jeśli wolisz kontakt telefoniczny.' };
  return { ok: true, contact };
}

/** „Telefonicznie, najlepiej po 12:00” — preferowany kontakt w CRM. */
export function contactPreferenceText(contact: Pick<WizardContactInput, 'preference' | 'preferredTime'>): string {
  const label = CONTACT_PREFERENCES.find((item) => item.value === contact.preference)?.label || '';
  const head = contact.preference === 'any' ? 'Telefon lub e-mail' : label;
  return contact.preferredTime ? `${head}, ${contact.preferredTime}` : head;
}

/** Treść wiadomości w CRM (zapytanie, Wiadomości) — czytelny brief z kreatora. */
export function inquiryMessage(input: EstimateInput, contact: WizardContactInput, estimate: { range: string; feedback: string } | null): string {
  const lines = [
    `Rodzaj: ${typeLabel(input.eventType)}`,
    `Termin: ${plDate(input.date) || 'do ustalenia'}`,
    `Miejscowość: ${input.city}`,
    `Obiekt: ${contact.venue || 'do ustalenia'}`,
    `Liczba gości: ${input.guests ?? 'do ustalenia'}`,
    `Zakres: ${input.scopes.map(scopeLabel).join(', ')}`,
    `Preferowany kontakt: ${contactPreferenceText(contact)}`,
  ];
  if (estimate?.range) lines.push(`Widełki pokazane na stronie: ${estimate.range}${estimate.feedback ? ` · odpowiedź klienta: ${estimate.feedback}` : ''}`);
  if (contact.note) lines.push('', contact.note);
  return lines.join('\n');
}

export const feedbackLabel = (value: string | null | undefined) => ESTIMATE_FEEDBACK.find((item) => item.value === value)?.label || '';

/** Zdarzenie przeglądarki: otwórz kreator z dowolnego miejsca strony (przycisk na stronie, „Zapytaj o termin”). */
export const OPEN_INQUIRY_EVENT = 'mavinci:open-inquiry';
export function openInquiryWizard(preset: WizardPreset & { section?: string } = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_INQUIRY_EVENT, { detail: preset }));
}
