/*
 * Nazwa nadawcy przy wysyłce ze skrzynki wspólnej (u500): klient widzi osobę, która pisze — „Mariusz Jegliński | MAVINCI”
 * <biuro@…> — a odpowiedzi dalej wracają do skrzynki wspólnej (CRM przypisuje je osobie wątku, docs/messages-threads.md).
 * Skrzynka osobista i systemowa oraz wysyłka bez pracownika (wiadomości systemowe serwera) — nazwa nadawcy skrzynki jak dotąd.
 *
 * Kopie funkcji (bez importów — wdrożenie funkcji może zawierać tylko index.ts), między znacznikami
 * „mailboxSenderName — kopia”: `supabase/functions/send-email/index.ts`, `supabase/functions/send-offer-email/index.ts`.
 * Zgodność pilnuje `tests/mail-sender-name.test.mts`.
 */
export function mailboxSenderName(
  account: { account_type?: string | null; from_name?: string | null },
  sender: { name?: string | null; surname?: string | null } | null | undefined,
): string {
  const clean = (value: unknown) => String(value ?? '').replace(/["<>\\\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  const person = sender ? clean(`${sender.name ?? ''} ${sender.surname ?? ''}`) : '';
  if (account.account_type !== 'shared' || !person) return String(account.from_name ?? '');
  const mailbox = clean(account.from_name);
  if (!mailbox || mailbox.toLowerCase() === person.toLowerCase()) return person.slice(0, 120);
  return `${person} | ${mailbox}`.slice(0, 120);
}
