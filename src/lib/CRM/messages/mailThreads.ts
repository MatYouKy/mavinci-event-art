/*
 * Wątki na liście wiadomości — jak w Thunderbirdzie: wiadomość, która zaczęła rozmowę, a pod nią odpowiedzi i przekazania.
 * Wspólne dla CRM (Wiadomości) i aplikacji mobilnej (kopia: `mobile/src/lib/mailThreads.ts`); aplikacja na Maca ma ten sam
 * algorytm w Swift (`MailThreads` w `desktop/mac/Sources/Mavinci/Messages/MessageModels.swift`).
 *
 * Wiadomości łączą się w wątek:
 * 1. po nagłówkach — `Message-ID` jednej jest w `In-Reply-To` / `References` drugiej (odpowiedzi i przekazania wysłane z CRM,
 *    kopie wiadomości wewnętrznych) albo obie mają ten sam `Message-ID` (wysłana i jej odebrana kopia);
 * 2. po temacie — wiadomość z „Re:”, „Odp:”, „Fwd:”, „PD:”… dołącza do wcześniejszej o tym samym temacie (do 90 dni) z tą samą
 *    osobą po drugiej stronie (adres spoza własnych skrzynek; przy wiadomości wewnętrznej — dowolny wspólny adres).
 *    Synchronizacja poczty przychodzącej nie zapisuje `In-Reply-To` / `References`, więc odpowiedzi klientów łączą się tak.
 *
 * Wątek: wiadomość najstarsza na górze, odpowiedzi pod nią od najstarszej; wątki od najnowszej wiadomości w wątku.
 * Bez importów — działa w przeglądarce, na serwerze i w React Native.
 */

export interface MailThreadItem {
  /** Klucz na liście (np. `received:<id>`) — unikalny. */
  key: string;
  type: string;
  date: string;
  subject?: string | null;
  from?: string | null;
  to?: string | null;
  /** `Message-ID` wiadomości. */
  messageId?: string | null;
  /** `In-Reply-To` i `References` (identyfikatory wcześniejszych wiadomości wątku). */
  threadRefs?: readonly string[] | null;
  isRead?: boolean;
}

export interface MailThread<T extends MailThreadItem> {
  /** Klucz wiadomości na górze wątku. */
  key: string;
  root: T;
  /** Pozostałe wiadomości wątku, od najstarszej. */
  replies: T[];
  /** Najnowsza wiadomość wątku (według niej wątek stoi na liście). */
  latest: T;
  /** Nieprzeczytane w całym wątku i wśród odpowiedzi. */
  unread: number;
  unreadReplies: number;
}

const THREAD_PREFIX = /^\s*(re|odp|fwd?|pd|aw|wg|sv|tr|rv)\s*(\[\d+\])?\s*:\s*/i;
const SUBJECT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/** `Message-ID` bez nawiasów i wielkości liter (`<a@b>` = `a@b`); pusto — brak. */
export function mailMessageId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  return (raw.match(/<([^>]+)>/)?.[1] ?? raw).trim().toLowerCase();
}

/** Temat wątku: bez „Re:”, „Odp:”, „Fwd:”, „PD:”… (także powtórzonych), spacji i wielkości liter. */
export function mailThreadSubject(subject: string | null | undefined): string {
  let value = (subject || '').trim();
  while (THREAD_PREFIX.test(value)) value = value.replace(THREAD_PREFIX, '').trim();
  return value.replace(/\s+/g, ' ').toLowerCase();
}

/** Temat odpowiedzi albo przekazania („Re: …”, „Fwd: …”). */
export const mailSubjectIsReply = (subject: string | null | undefined) => THREAD_PREFIX.test(subject || '');

/** Adresy e-mail z pola nadawcy / adresatów („Jan <jan@firma.pl>, ola@firma.pl”), małymi literami, bez powtórzeń. */
export function mailAddresses(value: string | null | undefined): string[] {
  const found = (value || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return Array.from(new Set(found.map((address) => address.toLowerCase())));
}

/** „1 odpowiedź”, „3 odpowiedzi”. */
export const mailThreadRepliesLabel = (count: number) => `${count} ${count === 1 ? 'odpowiedź' : 'odpowiedzi'}`;

/** „1 nowa”, „3 nowe”, „5 nowych”. */
export function mailThreadUnreadLabel(count: number): string {
  const tens = count % 100, units = count % 10;
  const word = count === 1 ? 'nowa' : units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? 'nowe' : 'nowych';
  return `${count} ${word}`;
}

const time = (value: string) => {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Wątki z listy wiadomości (kolejność wejściowa nie ma znaczenia). Wersje robocze zawsze osobno.
 * `ownAddresses` — adresy skrzynek, które widzi osoba (nie są „drugą stroną” rozmowy).
 */
export function groupMailThreads<T extends MailThreadItem>(items: readonly T[], ownAddresses: Iterable<string> = []): MailThread<T>[] {
  const own = new Set(Array.from(ownAddresses, (address) => address.trim().toLowerCase()).filter(Boolean));
  const parent = items.map((_, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]];
      current = parent[current];
    }
    return current;
  };
  const join = (a: number, b: number) => {
    const left = find(a), right = find(b);
    if (left !== right) parent[Math.max(left, right)] = Math.min(left, right);
  };
  const threadable = (item: T) => item.type !== 'draft';

  // 1. Nagłówki: ten sam Message-ID albo Message-ID w In-Reply-To / References.
  const byId = new Map<string, number>();
  items.forEach((item, index) => {
    if (!threadable(item)) return;
    const id = mailMessageId(item.messageId);
    if (!id) return;
    const seen = byId.get(id);
    if (seen === undefined) byId.set(id, index);
    else join(seen, index);
  });
  items.forEach((item, index) => {
    if (!threadable(item)) return;
    for (const ref of item.threadRefs || []) {
      const match = byId.get(mailMessageId(ref));
      if (match !== undefined) join(index, match);
    }
  });

  // 2. Temat z „Re:” / „Fwd:” + ta sama druga strona rozmowy.
  const people = items.map((item) => new Set([...mailAddresses(item.from), ...mailAddresses(item.to)]));
  const bySubject = new Map<string, number[]>();
  items.forEach((item, index) => {
    if (!threadable(item)) return;
    const subject = mailThreadSubject(item.subject);
    if (!subject) return;
    const list = bySubject.get(subject);
    if (list) list.push(index);
    else bySubject.set(subject, [index]);
  });
  for (const group of bySubject.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => time(items[a].date) - time(items[b].date) || a - b);
    sorted.forEach((index, position) => {
      if (!mailSubjectIsReply(items[index].subject)) return;
      const mine = Array.from(people[index]);
      const external = mine.filter((address) => !own.has(address));
      const candidates = external.length ? external : mine;
      if (!candidates.length) return;
      for (let previous = position - 1; previous >= 0; previous -= 1) {
        const other = sorted[previous];
        if (time(items[index].date) - time(items[other].date) > SUBJECT_WINDOW_MS) break;
        if (candidates.some((address) => people[other].has(address))) {
          join(index, other);
          break;
        }
      }
    });
  }

  const groups = new Map<number, number[]>();
  items.forEach((_, index) => {
    const root = find(index);
    const list = groups.get(root);
    if (list) list.push(index);
    else groups.set(root, [index]);
  });
  const threads = Array.from(groups.values(), (list) => {
    const sorted = [...list].sort((a, b) => time(items[a].date) - time(items[b].date) || a - b);
    const ordered = sorted.map((index) => items[index]);
    const replies = ordered.slice(1);
    return {
      thread: {
        key: ordered[0].key,
        root: ordered[0],
        replies,
        latest: ordered[ordered.length - 1],
        unread: ordered.filter((item) => item.isRead === false).length,
        unreadReplies: replies.filter((item) => item.isRead === false).length,
      } as MailThread<T>,
      latest: time(items[sorted[sorted.length - 1]].date),
      first: Math.min(...list),
    };
  });
  threads.sort((a, b) => b.latest - a.latest || a.first - b.first);
  return threads.map((entry) => entry.thread);
}
