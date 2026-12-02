import { supabase } from './supabase';
import { CRM_URL } from './eventCardApi';
import { mailAddresses } from './mailThreads';
import type { MessageSalesContext } from './messageSalesContext';
import type { MailSafetyReport, MailSafetySummary } from './mailSafety';

/*
 * Poczta w aplikacji — to samo API co Wiadomości na Macu i strona `/crm/messages` (`/bridge/native/v1/messages`,
 * `messagesQueries.ts`, token sesji pracownika, RLS jak w CRM): skrzynki i nieprzeczytane, foldery (Odebrane, Wysłane, Wszystkie,
 * Kosz, Formularz), wyszukiwanie, treść (HTML przygotowany na serwerze), przeczytana / gwiazdka, kosz (poczta przez serwer
 * pocztowy — `/bridge/messages/trash`, jak w Thunderbirdzie), załączniki (`/bridge/messages/attachments`), wysyłka (odpowiedź,
 * odpowiedź wszystkim, przekazanie z załącznikami oryginału, nowa wiadomość; stopka skrzynki i cytat dodaje serwer, wysyłka teraz
 * albo o wybranej porze), przypisanie, zadanie, powiązanie z zapytaniem, pobranie poczty, „oznacz wszystkie jako odczytane”,
 * kolejność skrzynek, Spam (oznaczenie z blokadą nadawcy, „To nie spam”, zablokowani nadawcy) i ocena bezpieczeństwa
 * wiadomości (`safety` na liście, `safetyReport` w treści — `mailSafety.ts`).
 */

const ENDPOINT = `${CRM_URL}/bridge/native/v1/messages`;

export type MailFolder = 'all' | 'received' | 'sent' | 'drafts' | 'spam' | 'trash' | 'contact_form';
export type MailType = 'received' | 'sent' | 'contact_form' | 'draft';

export type MailAccount = {
  id: string;
  email_address: string;
  account_name: string;
  from_name?: string | null;
  account_type: 'personal' | 'shared' | 'system';
  can_send: boolean;
  display_name?: string | null;
  employee_id?: string | null;
  is_default?: boolean | null;
};

export type MailInfo = {
  accounts: MailAccount[];
  hasContactFormAccess: boolean;
  isAdmin: boolean;
  canManage: boolean;
  canView: boolean;
  canCreateTasks: boolean;
  employeeId: string;
  unread: { total: number; contactForm: number; byAccount: Record<string, number> };
  trashMailboxIds: string[];
  mailboxOrder: string[];
  mutedMailboxIds: string[];
};

export type MailItem = {
  id: string;
  type: MailType;
  from: string;
  to: string;
  subject: string;
  subjectLabel?: string;
  preview: string;
  date: string;
  isRead: boolean;
  isStarred: boolean;
  status?: string;
  assigned_to?: string | null;
  assigned_employee?: { name: string; surname: string } | null;
  email_account_id?: string;
  isDeleted?: boolean;
  messageId?: string | null;
  threadRefs?: string[];
  sales?: MessageSalesContext;
  /** Odebrana w Spamie (od kiedy) — usuwana automatycznie po 60 dniach. */
  spamAt?: string | null;
  spamReason?: 'manual' | 'sender' | 'domain' | null;
  /** Oznaki oszustwa z nadawcy i tematu; brak — nic podejrzanego. */
  safety?: MailSafetySummary | null;
};

export type MailAttachment = { id: string; filename: string; content_type: string | null; size_bytes: number | null; storage_path: string };

export type MailDetail = MailItem & {
  body: string;
  /** Dokument HTML do podglądu (obrazy stopki, bez skryptów) — `null`: wiadomość bez HTML. */
  html: string | null;
  plain: boolean;
  /** Adres odpowiedzi (Reply-To albo nadawca; wysłana — jej adresaci). */
  replyAddress: string;
  cc: string | null;
  employeeId: string | null;
  phone?: string | null;
  attachments?: MailAttachment[];
  attachmentsError?: string;
  /** Pełna ocena bezpieczeństwa odebranej wiadomości (nadawca, treść, linki, załączniki). */
  safetyReport?: MailSafetyReport;
};

export type MailEmployee = { id: string; name: string; surname: string; email: string | null; avatarUrl: string | null };

/** Plik do wysłania (base64, jak przeglądarka i Mac). */
export type MailOutgoingFile = { filename: string; content: string; contentType: string };

export type MailDraft = {
  accountId: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  reply?: { id: string; type: MailType } | null;
  forward?: { id: string; type: MailType } | null;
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
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(body?.error || `Operacja nie powiodła się (HTTP ${response.status}).`);
  return body as T;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Sprawdź internet i spróbuj ponownie.');
  }
}

async function mailGet<T>(op: string, params: Record<string, string | number | null | undefined> = {}): Promise<T> {
  const query = Object.entries({ op, ...params })
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  return reply<T>(await request(`${ENDPOINT}?${query}`, { headers: await headers() }));
}

async function mailPost<T>(op: string, body: Record<string, unknown>): Promise<T> {
  return reply<T>(await request(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) }));
}

/** Trasy poczty CRM poza `/bridge/native/v1` (kosz IMAP, załączniki, „wszystkie odczytane”) — ten sam token. */
async function bridgePost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  return reply<T>(await request(`${CRM_URL}${path}`, { method: 'POST', headers: await headers(true), body: JSON.stringify(body) }));
}

// MARK: Odczyt

export const loadMailInfo = () => mailGet<MailInfo>('accounts');

/** Nieprzeczytane (suma bez skrzynek wyciszonych i z formularzem — jak licznik Wiadomości w CRM) — plakietka na pasku zakładek. */
export const loadMailUnread = () => mailGet<{ unread: MailInfo['unread'] }>('unread').then((data) => data.unread);

/** Wiadomości folderu (`account` — skrzynka, `all` albo `contact_form`), po 50. */
export const listMail = (account: string, folder: MailFolder, offset = 0) =>
  mailGet<{ messages: MailItem[]; hasMore: boolean }>('list', { account, folder, offset });

export const searchMail = (account: string, folder: MailFolder, query: string) =>
  mailGet<{ messages: MailItem[]; total: number }>('search', { account, folder, query });

export async function mailDetail(id: string, type: MailType): Promise<MailDetail> {
  const data = await mailGet<{ message: MailDetail }>('details', { id, type });
  return data.message;
}

/** Załączniki wiadomości — odebrane pobierane z serwera pocztowego przy pierwszym otwarciu (jak w CRM i na Macu). */
export async function mailAttachments(detail: Pick<MailDetail, 'id' | 'type' | 'attachments' | 'attachmentsError'>): Promise<{ files: MailAttachment[]; problem: string | null }> {
  if (detail.type !== 'received' && detail.type !== 'sent') return { files: detail.attachments || [], problem: detail.attachmentsError || null };
  try {
    const data = await bridgePost<{ attachments?: MailAttachment[]; syncError?: string }>(
      detail.type === 'sent' ? '/bridge/messages/sent-attachments' : '/bridge/messages/attachments', { messageId: detail.id },
    );
    return { files: data.attachments || detail.attachments || [], problem: data.syncError || null };
  } catch (cause) {
    return { files: detail.attachments || [], problem: cause instanceof Error ? cause.message : 'Nie udało się pobrać załączników. Spróbuj ponownie.' };
  }
}

/** Podpisany adres załącznika (2 min) — uprawnienia jak w CRM. */
export async function mailAttachmentUrl(path: string): Promise<string> {
  const data = await mailGet<{ url: string }>('attachment', { path });
  return data.url;
}

export const mailEmployees = (assignable: boolean) =>
  mailGet<{ employees: MailEmployee[] }>('employees', { purpose: assignable ? 'assign' : 'all' }).then((data) => data.employees);

export const mailInquiries = (query: string) =>
  mailGet<{ inquiries: Array<{ id: string; title: string }> }>('inquiries', { query }).then((data) => data.inquiries);

// MARK: Czynności

export const markMailRead = (item: Pick<MailItem, 'id' | 'type'>, isRead: boolean) =>
  mailPost<{ ok: boolean }>('read', { id: item.id, type: item.type, isRead });

/** Gwiazdka — serwer odwraca podany stan (`isStarred` — stan przed zmianą). */
export const toggleMailStar = (item: Pick<MailItem, 'id' | 'isStarred'>) => mailPost<{ ok: boolean }>('star', { id: item.id, isStarred: item.isStarred });

/** Kosz: poczta przez serwer pocztowy (widoczne też w Thunderbirdzie), formularz — kosz CRM. */
export async function trashMail(item: Pick<MailItem, 'id' | 'type'>, restore: boolean): Promise<void> {
  if (item.type === 'received' || item.type === 'sent') {
    const result = await bridgePost<{ ok?: boolean; error?: string }>('/bridge/messages/trash', { id: item.id, type: item.type, action: restore ? 'restore' : 'trash' });
    if (!result?.ok) throw new Error(result?.error || 'Nie potwierdzono zmiany. Ponów tę samą czynność.');
    await mailPost('touch', {}).catch(() => undefined);
    return;
  }
  await mailPost(restore ? 'restore' : 'trash', { id: item.id, type: item.type });
}

/** „Oznacz wszystkie jako odczytane” w skrzynce (partiami, także na serwerze pocztowym). Zwraca liczbę i braki na serwerze. */
export async function markAllMailRead(accountId: string, onProgress?: (count: number) => void): Promise<{ marked: number; missing: number }> {
  let cursor: string | null = null;
  let cutoff: string | null = null;
  let marked = 0;
  let missing = 0;
  for (let round = 0; round < 500; round += 1) {
    const body: Record<string, unknown> = { accountId, cursor };
    if (cutoff) body.cutoff = cutoff;
    const result: { ids?: string[]; missingOnServer?: number; cursor?: string | null; cutoff?: string } = await bridgePost('/bridge/messages/mark-all-read', body);
    if (!Array.isArray(result.ids)) throw new Error('Nie udało się oznaczyć wiadomości. Spróbuj ponownie.');
    marked += result.ids.length;
    missing += Number(result.missingOnServer) || 0;
    onProgress?.(marked);
    const next: string | null = result.cursor || null;
    if (next && next === cursor) throw new Error('Synchronizacja została przerwana. Spróbuj ponownie.');
    cursor = next;
    cutoff = result.cutoff || cutoff;
    if (!cursor) break;
  }
  await mailPost('touch', {}).catch(() => undefined);
  return { marked, missing };
}

// MARK: Spam

/** `address` — zablokuj adres nadawcy, `domain` — całą domenę, `none` — tylko ta wiadomość. */
export type MailSpamBlock = 'none' | 'address' | 'domain';
export type MailSpamSender = { id: string; email_account_id: string; kind: 'address' | 'domain'; value: string; created_at: string };

/** „Oznacz jako spam” — `feedback`: gotowy komunikat (ten sam co w CRM i na Macu). */
export const markMailSpam = (item: Pick<MailItem, 'id'>, block: MailSpamBlock) =>
  mailPost<{ ok: boolean; feedback: string }>('spam', { id: item.id, block });

/** „To nie spam” — wiadomość wraca do Odebranych, a nadawca zostaje odblokowany. */
export const unmarkMailSpam = (item: Pick<MailItem, 'id'>) =>
  mailPost<{ ok: boolean; feedback: string }>('notSpam', { id: item.id, unblock: true });

export const loadSpamSenders = (accountId: string) =>
  mailGet<{ senders: MailSpamSender[] }>('spamSenders', { account: accountId }).then((data) => data.senders || []);

export const unblockSpamSender = (id: string) => mailPost<{ ok: boolean; feedback: string }>('unblockSender', { id });

/** Spam: odebrana wiadomość w skrzynce, którą osoba może porządkować (te same uprawnienia co kosz). */
export const canSpamMail = (info: MailInfo | null, item: Pick<MailItem, 'type' | 'email_account_id' | 'isDeleted'>) =>
  item.type === 'received' && !item.isDeleted && Boolean(item.email_account_id && info?.trashMailboxIds.includes(item.email_account_id));

/** Kolejność skrzynek osoby (ta sama w CRM i na Macu) — identyfikatory w nowej kolejności. */
export const saveMailboxOrder = (ids: string[]) => mailPost<{ ok: boolean }>('order', { ids });

/** Pobranie nowej poczty z serwera pocztowego dla skrzynki (zarządzanie wiadomościami). */
export const fetchMailbox = (accountId: string) => mailPost<{ ok: boolean; count: number; message: string }>('fetch', { accountId });

export const assignMail = (item: Pick<MailItem, 'id' | 'type' | 'assigned_to'>, assignee: string | null) =>
  mailPost<{ ok: boolean; message: string }>('assign', { id: item.id, type: item.type, assignee, current: item.assigned_to || null });

export const linkMailInquiry = (item: Pick<MailItem, 'id' | 'type'>, inquiryId: string, thread: boolean) =>
  mailPost<{ ok: boolean; id: string; message: string }>('link', { id: item.id, type: item.type, inquiryId, thread });

export const createMailTask = (item: Pick<MailItem, 'id' | 'type'>, task: {
  title: string; description: string; priority: 'low' | 'medium' | 'high' | 'urgent'; dueDate: string | null; assignee: string | null;
}) => mailPost<{ ok: boolean; id: string; message: string }>('task', { id: item.id, type: item.type, ...task });

function draftBody(draft: MailDraft): Record<string, unknown> {
  return {
    accountId: draft.accountId, subject: draft.subject, text: draft.text,
    ...(draft.reply ? { reply: draft.reply } : {}),
    ...(draft.forward ? { forward: draft.forward } : {}),
  };
}

/** Podgląd wiadomości ze stopką skrzynki i cytatem (dokument HTML). */
export const previewMail = (draft: MailDraft) => mailPost<{ html: string }>('preview', draftBody(draft)).then((data) => data.html || '');

/** Wysyłka teraz albo o podanej porze (`scheduledAt` — ISO). */
export const sendMail = (draft: MailDraft, attachments: MailOutgoingFile[], scheduledAt: string | null) =>
  mailPost<{ ok: boolean; scheduled?: boolean; scheduledAt?: string | null }>('send', {
    ...draftBody(draft), to: draft.to.trim(), cc: draft.cc.trim(), bcc: draft.bcc.trim(), attachments, scheduledAt,
  });

// MARK: Pomocnicze

/** Skrzynki, z których osoba może wysyłać (bez „Wszystkie konta” i „Formularz”). */
export const sendingAccounts = (info: MailInfo | null) =>
  (info?.accounts || []).filter((account) => account.can_send && account.id !== 'all' && account.id !== 'contact_form');

/** Skrzynki pocztowe osoby (bez kont specjalnych) w kolejności użytkownika (jak w CRM i na Macu). */
export function mailboxes(info: MailInfo | null): MailAccount[] {
  const list = (info?.accounts || []).filter((account) => account.id !== 'all' && account.id !== 'contact_form');
  const order = info?.mailboxOrder || [];
  if (!order.length) return list;
  const rank = (id: string) => {
    const index = order.indexOf(id);
    return index < 0 ? order.length : index;
  };
  return [...list].sort((a, b) => rank(a.id) - rank(b.id));
}

/** Kolejność domyślnego nadawcy (jak `sendingAccountRank` w CRM): własna domyślna, własna, przypisana osobista, wspólna, systemowa. */
function sendingRank(account: MailAccount, employeeId: string | null) {
  if (account.account_type === 'system') return 4;
  if (account.account_type === 'personal') {
    const own = !account.employee_id || !employeeId || account.employee_id === employeeId;
    return own ? (account.is_default ? 0 : 1) : 2;
  }
  return 3;
}

/** Skrzynka na start okna wysyłki: wskazana (odpowiedź, przeglądana skrzynka), o ile nie systemowa; inaczej własna. */
export function preferredSender(info: MailInfo | null, preferred: Array<string | null | undefined>): string {
  const usable = sendingAccounts(info);
  for (const id of preferred) {
    const match = id ? usable.find((account) => account.id === id) : undefined;
    if (match && match.account_type !== 'system') return match.id;
  }
  const employeeId = info?.employeeId || null;
  return [...usable].sort((a, b) =>
    sendingRank(a, employeeId) - sendingRank(b, employeeId)
    || Number(Boolean(b.is_default)) - Number(Boolean(a.is_default))
    || a.email_address.localeCompare(b.email_address, 'pl'))[0]?.id || '';
}

export const canReplyMail = (info: MailInfo | null, item: Pick<MailItem, 'type' | 'email_account_id'>) =>
  sendingAccounts(info).length > 0
  && (item.type === 'contact_form' || sendingAccounts(info).some((account) => account.id === item.email_account_id));

export const canTrashMail = (info: MailInfo | null, item: Pick<MailItem, 'type' | 'email_account_id'>) =>
  item.type === 'contact_form' ? Boolean(info?.canManage)
    : Boolean(item.email_account_id && info?.trashMailboxIds.includes(item.email_account_id));

/** Skrzynka osoby (własna albo przypisana) — tylko wtedy otwarcie oznacza wiadomość jako przeczytaną (jak w CRM). */
export const ownsMailbox = (info: MailInfo | null, accountId: string | null | undefined) =>
  Boolean(accountId && mailboxes(info).some((account) => account.id === accountId));

const REPLY_PREFIX = /^\s*(re|odp)\s*:/i;
const FORWARD_PREFIX = /^\s*(fwd?|pd)\s*:/i;
export const replySubject = (subject: string) => (REPLY_PREFIX.test(subject) ? subject : `Re: ${subject.trim() || '(bez tematu)'}`);
export const forwardSubject = (subject: string) => (FORWARD_PREFIX.test(subject) ? subject : `Fwd: ${subject.trim() || '(bez tematu)'}`);

/**
 * „Odpowiedz wszystkim”: adresaci oryginału (Do i DW) poza własnymi skrzynkami i adresem, na który idzie odpowiedź — do DW.
 * Wysłana wiadomość: odpowiedź idzie do jej adresatów (Do), a DW zostaje jak w oryginale.
 */
export function replyAllCopies(detail: Pick<MailDetail, 'type' | 'to' | 'cc' | 'from'>, replyTo: string, own: Iterable<string>): string {
  const skip = new Set([...Array.from(own, (address) => address.toLowerCase()), ...mailAddresses(replyTo)]);
  const pool = detail.type === 'sent' ? mailAddresses(detail.cc) : [...mailAddresses(detail.to), ...mailAddresses(detail.cc)];
  return Array.from(new Set(pool.filter((address) => !skip.has(address)))).join(', ');
}

/** Lista adresów oddzielonych przecinkiem lub średnikiem — każdy z „@” (także „Jan Nowak <jan@firma.pl>”). */
export const validAddressList = (value: string) => {
  const parts = value.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => /[^\s@<]+@[^\s@>]+\.[^\s@>]+/.test(part));
};

/** „Jan Nowak <jan@firma.pl>” → „Jan Nowak”; sam adres — bez zmian. */
export function senderName(value: string | null | undefined): string {
  const text = (value || '').trim();
  const match = /^"?([^"<]+?)"?\s*<[^>]+>$/.exec(text);
  return (match?.[1] || text).trim();
}

export const mailSizeLabel = (bytes: number | null | undefined) => {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(value / 1024))} kB`;
};

/** Łączny limit załączników (jak w CRM i na Macu). */
export const MAX_MAIL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;
