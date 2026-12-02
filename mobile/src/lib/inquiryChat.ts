/*
 * Czat zapytania i pytania o postęp (`docs/inquiry-chat.md`). Rozmowa w Komunikatorze przypięta do zapytania: opiekun,
 * współpracownicy i osoby, które ją otworzyły albo zapytały o postęp. „Zapytaj o postęp…” — administrator, przełożony
 * i kierownik zespołu sprzedaży pytają opiekuna (albo współpracownika); pytanie czeka na odpowiedź w czacie zapytania.
 * Dane z bazy: `inquiry_chat(id, utwórz)` i `get_inquiry_status_requests()`. Wspólne dla CRM, natywnego API (Mac,
 * `/bridge/native/v1/inquiries`) i telefonu (kopia `mobile/src/lib/inquiryChat.ts` — `scripts/ci/check-shared-copies.mjs`).
 */

export type InquiryStatusRequest = {
  id: string;
  inquiryId: string;
  conversationId: string | null;
  askedBy: string;
  askedByName: string;
  askedTo: string;
  askedToName: string;
  question: string;
  createdAt: string;
  answeredAt: string | null;
  answerPreview: string | null;
};

export type InquiryChatTarget = {
  id: string;
  name: string;
  /** Opiekun zapytania (pozostali — współpracownicy). */
  owner: boolean;
  /** Bieżący pracownik może zapytać tę osobę o postęp. */
  canAsk: boolean;
};

export type InquiryChatInfo = {
  /** Rozmowa (pusta — nikt jeszcze nie otworzył czatu). */
  conversationId: string | null;
  /** Bieżący pracownik jest w rozmowie (dopiero wtedy liczby). */
  member: boolean;
  messages: number;
  unread: number;
  me: string | null;
  /** „Zapytaj o postęp…” dostępne (zapytanie nie jest zarchiwizowane, jest kogo zapytać). */
  canAsk: boolean;
  targets: InquiryChatTarget[];
  /** Otwarte pytania o postęp (od najstarszego). */
  requests: InquiryStatusRequest[];
  /** Ostatnie odpowiedzi (do 3, z 30 dni). */
  answered: InquiryStatusRequest[];
};

/** Domyślna treść pytania w oknie „Zapytaj o postęp”. */
export const INQUIRY_STATUS_QUESTION = 'Na jakim etapie jest to zapytanie i jaki jest następny krok?';

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** Pytanie o postęp z bazy (odporne na brak pól); bez identyfikatora — `null`. */
export function parseInquiryStatusRequest(raw: unknown): InquiryStatusRequest | null {
  const row = record(raw);
  if (!row || !text(row.id) || !text(row.inquiry_id)) return null;
  return {
    id: text(row.id),
    inquiryId: text(row.inquiry_id),
    conversationId: text(row.conversation_id) || null,
    askedBy: text(row.asked_by),
    askedByName: text(row.asked_by_name) || 'Pracownik',
    askedTo: text(row.asked_to),
    askedToName: text(row.asked_to_name) || 'Pracownik',
    question: text(row.question),
    createdAt: text(row.created_at),
    answeredAt: text(row.answered_at) || null,
    answerPreview: text(row.answer_preview) || null,
  };
}

/** Lista pytań o postęp (`get_inquiry_status_requests`). */
export function parseInquiryStatusRequests(raw: unknown): InquiryStatusRequest[] {
  return (Array.isArray(raw) ? raw : [])
    .map(parseInquiryStatusRequest)
    .filter((item): item is InquiryStatusRequest => Boolean(item));
}

/** Odpowiedź `inquiry_chat` → dane czatu zapytania. */
export function parseInquiryChat(raw: unknown): InquiryChatInfo {
  const row = record(raw) || {};
  const targets = (Array.isArray(row.targets) ? row.targets : [])
    .map(record)
    .filter((item): item is Record<string, unknown> => Boolean(item && text(item.id)))
    .map((item) => ({ id: text(item.id), name: text(item.name) || 'Pracownik', owner: item.owner === true, canAsk: item.can_ask === true }));
  return {
    conversationId: text(row.conversation_id) || null,
    member: row.member === true,
    messages: count(row.messages),
    unread: count(row.unread),
    me: text(row.me) || null,
    canAsk: row.can_ask === true && targets.some((target) => target.canAsk),
    targets,
    requests: parseInquiryStatusRequests(row.requests),
    answered: parseInquiryStatusRequests(row.answered),
  };
}

/** Czas oczekiwania: „od 5 min”, „od 2 h”, „od 1 dnia”, „od 3 dni”. */
export function inquiryStatusWaiting(createdAt: string, now: number = Date.now()): string {
  const at = new Date(createdAt).getTime();
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(1, Math.floor((now - at) / 60_000));
  if (minutes < 60) return `od ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `od ${hours} h`;
  const days = Math.floor(hours / 24);
  return `od ${days} ${days === 1 ? 'dnia' : 'dni'}`;
}

/** Otwarte pytanie z perspektywy pracownika: do niego, od niego albo między innymi osobami. */
export function inquiryStatusLabel(request: InquiryStatusRequest, me: string | null): string {
  if (me && request.askedTo === me) return `Czeka na Twoją odpowiedź — pyta ${request.askedByName}`;
  if (me && request.askedBy === me) return `Czekasz na odpowiedź: ${request.askedToName}`;
  return `Pytanie o postęp: ${request.askedByName} → ${request.askedToName}`;
}

/** Pytanie skierowane do bieżącego pracownika (wyróżnienie w lejku i w zapytaniu). */
export const inquiryStatusForMe = (request: InquiryStatusRequest, me: string | null) => Boolean(me && request.askedTo === me);

/** Otwarte pytania pogrupowane według zapytania (lejek). */
export function inquiryStatusByInquiry(requests: InquiryStatusRequest[]): Record<string, InquiryStatusRequest[]> {
  const grouped: Record<string, InquiryStatusRequest[]> = {};
  for (const request of requests) (grouped[request.inquiryId] ||= []).push(request);
  return grouped;
}
