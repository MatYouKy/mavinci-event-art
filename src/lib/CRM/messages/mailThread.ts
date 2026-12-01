/*
 * Wątek wiadomości przy odpowiedzi i przekazaniu (jak Thunderbird) — wspólne dla CRM (Wiadomości, okno wiadomości) i serwera
 * aplikacji na Maca (`src/lib/native/messages.ts`). Wiadomość odebrana: `Message-ID` i `References` z nagłówków
 * (`received_emails.message_id`, `raw_headers.references`); wysłana: `sent_emails.message_id` i `email_references`.
 *
 * - Odpowiedź (także na własną wysłaną wiadomość — do jej adresatów, żeby dopisać coś w tym samym wątku): `In-Reply-To` =
 *   identyfikator wiadomości, `References` = jej `References` + identyfikator.
 * - Przekazanie: tylko `References` (bez `In-Reply-To`) — przekazana wiadomość zostaje w wątku (np. w korespondencji eventu
 *   i u odbiorców, którzy go znają), a nie jest odpowiedzią.
 *
 * Bez importów — działa w przeglądarce i na serwerze.
 */

type MailDetails = {
  type?: string | null;
  originalData?: Record<string, unknown> | null;
} | null | undefined;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function parseReferences(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean);
  const raw = text(value);
  if (!raw) return [];
  return raw.match(/<[^>]+>/g) || raw.split(/\s+/).filter(Boolean);
}

/** Identyfikator wiadomości i jej wcześniejsze `References` (pusto — wiadomość bez nagłówków, np. z formularza). */
export function mailThreadIds(details: MailDetails): { messageId: string | null; references: string[] } {
  if (!details || (details.type !== 'received' && details.type !== 'sent')) return { messageId: null, references: [] };
  const original = (details.originalData || {}) as Record<string, unknown>;
  const headers = (original.raw_headers && typeof original.raw_headers === 'object' ? original.raw_headers : {}) as Record<string, unknown>;
  const messageId = text(original.message_id) || null;
  const references = details.type === 'sent'
    ? parseReferences(original.email_references)
    : parseReferences(headers.references ?? headers.References);
  return { messageId, references };
}

/** Nagłówki wątku dla odpowiedzi (`reply`) albo przekazania (`forward`) — puste, gdy wiadomość nie ma identyfikatora. */
export function mailThreadHeaders(details: MailDetails, mode: 'reply' | 'forward'): { inReplyTo?: string; references?: string[] } {
  const { messageId, references } = mailThreadIds(details);
  if (!messageId) return references.length ? { references } : {};
  const chain = Array.from(new Set([...references, messageId]));
  return mode === 'reply' ? { inReplyTo: messageId, references: chain } : { references: chain };
}

/** Adresaci odpowiedzi: na wysłaną wiadomość — jej adresaci (jak Thunderbird przy własnej wiadomości), inaczej `fallback`. */
export function sentReplyRecipients(details: MailDetails, fallback: string): string {
  if (details?.type !== 'sent') return fallback;
  const original = (details.originalData || {}) as Record<string, unknown>;
  return text(original.to_address) || fallback;
}
