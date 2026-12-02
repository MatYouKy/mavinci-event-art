import 'server-only';
import type { NativeContext } from './auth';
import { fail, inquiryId } from './inquiryWorkspace';
import { parseInquiryChat, parseInquiryStatusRequests } from '@/lib/CRM/inquiries/inquiryChat';

/*
 * Czat zapytania i pytania o postęp dla aplikacji na Maca (`docs/inquiry-chat.md`) — te same funkcje bazy co CRM i telefon,
 * tokenem pracownika: `inquiry_chat` (GET op=chat, POST op=chatOpen), `ask_inquiry_status` (POST op=statusAsk),
 * `close_inquiry_status_request` (POST op=statusClose) i `get_inquiry_status_requests` (GET op=statusRequests — lejek).
 */

type Row = Record<string, any>;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));

/** Błąd bazy → komunikat (brak funkcji — migracja jeszcze niewdrożona). */
function rpcFail(error: { message?: string; code?: string }, fallback: string): never {
  if (error.code === 'PGRST202' || error.code === '42883') fail('Czat zapytania wymaga aktualizacji bazy danych.');
  fail(error.message || fallback);
}

export async function inquiryChat(ctx: NativeContext, rawId: unknown) {
  const id = inquiryId(rawId);
  const { data, error } = await ctx.supabase.rpc('inquiry_chat', { p_inquiry_id: id, p_create: false });
  if (error) rpcFail(error, 'Nie udało się pobrać czatu zapytania.');
  return parseInquiryChat(data);
}

/** „Otwórz czat”: rozmowa powstaje przy pierwszym otwarciu, skład — opiekun, współpracownicy i otwierający. */
export async function openInquiryChat(ctx: NativeContext, body: Row) {
  const id = inquiryId(body.id);
  const { data, error } = await ctx.supabase.rpc('inquiry_chat', { p_inquiry_id: id, p_create: true });
  if (error) rpcFail(error, 'Nie udało się otworzyć czatu zapytania.');
  return { chat: parseInquiryChat(data) };
}

/** „Zapytaj o postęp…”: pytanie do czatu zapytania (domyślnie do opiekuna), czeka na odpowiedź. */
export async function askInquiryStatus(ctx: NativeContext, body: Row) {
  const id = inquiryId(body.id);
  const question = text(body.question).trim();
  if (question.length < 3) fail('Napisz pytanie (co najmniej 3 znaki).');
  if (question.length > 1000) fail('Pytanie może mieć najwyżej 1000 znaków.');
  const to = text(body.to);
  if (to && !UUID.test(to)) fail('Nieprawidłowa osoba.');
  const { data, error } = await ctx.supabase.rpc('ask_inquiry_status', { p_inquiry_id: id, p_question: question, p_to: to || null });
  if (error) rpcFail(error, 'Nie udało się zadać pytania.');
  const reply = (data || {}) as Row;
  const name = text(reply.asked_to_name);
  return {
    conversationId: text(reply.conversation_id) || null,
    requestId: text(reply.request_id) || null,
    message: name ? `Pytanie wysłane: ${name} — odpowiedź przyjdzie w czacie zapytania.` : 'Pytanie wysłane do czatu zapytania.',
  };
}

/** „Zamknij pytanie” (pytający albo pytany). */
export async function closeInquiryStatus(ctx: NativeContext, body: Row) {
  inquiryId(body.id);
  const requestId = text(body.requestId);
  if (!UUID.test(requestId)) fail('Nieprawidłowe pytanie.');
  const { error } = await ctx.supabase.rpc('close_inquiry_status_request', { p_request_id: requestId });
  if (error) rpcFail(error, 'Nie udało się zamknąć pytania.');
  return { message: 'Pytanie o postęp zamknięte.' };
}

/** Otwarte pytania o postęp widoczne dla pracownika (lejek). */
export async function inquiryStatusRequests(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.rpc('get_inquiry_status_requests');
  // Przed migracją lejek działa dalej — bez pytań o postęp.
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') return { requests: [] };
    rpcFail(error, 'Nie udało się pobrać pytań o postęp.');
  }
  return { requests: parseInquiryStatusRequests(data) };
}
