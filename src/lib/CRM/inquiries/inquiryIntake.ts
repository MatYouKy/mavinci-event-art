/*
 * Kiedy zapytanie wpłynęło i jak trafiło do lejka (u536). Wspólne dla strony, aplikacji na Maca (przez `native/inquiries.ts`)
 * i mobile. Bez importów — działa w przeglądarce, na serwerze i w testach.
 *
 * „Wpłynęło” = data wiadomości klienta (`inquiry_details.source_message_date`: formularz, webhook, e-mail), a bez niej —
 * data dodania do lejka (`tasks.created_at`). „Dodane do lejka” pokazujemy osobno, gdy różni się od wpłynięcia albo
 * zapytanie dodał człowiek.
 */

export type InquiryIntakeDetails = {
  source_kind?: string | null;
  source_message_type?: string | null;
  source_message_date?: string | null;
} | null | undefined;

export type InquiryIntake = {
  /** Kiedy klient wysłał wiadomość (albo dodanie do lejka, gdy daty wiadomości brak). */
  receivedAt: string | null;
  /** Kiedy zapytanie trafiło do lejka. */
  addedAt: string | null;
  /** Jak trafiło: „Automatycznie z formularza”, „AI z poczty”, „Dodał(a): Jan Kowalski”… */
  addedBy: string;
  /** Pokazać „Dodane do lejka” osobno (różnica > 10 min albo dodał człowiek). */
  showAdded: boolean;
};

const AUTOMATIC: Record<string, string> = {
  webhook: 'Automatycznie ze strony',
  contact_form: 'Automatycznie z formularza',
  email_ai: 'Automatycznie z poczty (AI)',
};

const valid = (value?: string | null) => (value && !Number.isNaN(new Date(value).getTime()) ? value : null);

export function inquiryIntake(
  details: InquiryIntakeDetails,
  createdAt?: string | null,
  creatorName?: string | null,
): InquiryIntake {
  const kind = details?.source_kind || details?.source_message_type || 'manual';
  const addedAt = valid(createdAt);
  const receivedAt = valid(details?.source_message_date) || addedAt;
  const automatic = AUTOMATIC[kind];
  const person = (creatorName || '').trim();
  const addedBy = automatic
    || (person ? `${kind === 'email_manual' ? 'Z poczty, dodał(a)' : 'Dodał(a)'}: ${person}` : 'Dodane ręcznie');
  const gap = receivedAt && addedAt ? Math.abs(new Date(addedAt).getTime() - new Date(receivedAt).getTime()) : 0;
  return { receivedAt, addedAt, addedBy, showAdded: Boolean(addedAt) && (!automatic || gap > 10 * 60_000) };
}

/** Krótka data na karcie lejka: „08.12, 21:41” (z rokiem, gdy inny niż bieżący). */
export function inquiryShortDate(value: string, now: Date = new Date()) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleString('pl-PL', {
    day: '2-digit', month: '2-digit', ...(sameYear ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit',
    timeZone: 'Europe/Warsaw',
  });
}

/** „3 dni temu”, „dziś”, „wczoraj” — ile czeka zapytanie. */
export function inquiryAge(value: string, now: Date = new Date()) {
  const days = Math.floor((now.getTime() - new Date(value).getTime()) / 86_400_000);
  if (days <= 0) return 'dziś';
  if (days === 1) return 'wczoraj';
  return `${days} dni temu`;
}
