import { supabase } from './supabase';

/*
 * Karta eventu przez serwer CRM — to samo API co aplikacja na Maca (`/bridge/native/v1/events/card`, `src/lib/native/eventCard.ts`
 * i moduły zakładek `src/lib/native/event*.ts`), token sesji pracownika i `x-mavinci-client: phone`: uprawnienia, walidacje
 * i zapisy dokładnie jak w CRM (RLS). Zakładki (`op=tab`), odczyty pomocnicze (`op=tabQuery`), czynności zakładek
 * (`op=tabAction`), zapisy karty (`op=update`, `detailsStatus`, `rooms`…) i dozwolone RPC karty (`op=rpc`).
 * W trybie testowym („widok jako”) zapisy przez serwer są wyłączone (423) — komunikat z serwera.
 */

export const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/events/card`;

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
  const body = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!response.ok) throw new Error(body?.error || body?.message || `Operacja nie powiodła się (HTTP ${response.status}).`);
  return body as T;
}

/** GET karty: `op` i parametry (`eventId` zawsze). */
export async function eventCardGet<T>(eventId: string, op: string, params: Record<string, string | null | undefined> = {}): Promise<T> {
  const query = Object.entries({ op, eventId, ...params })
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}?${query}`, { headers: await headers() });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.');
  }
  return reply<T>(response);
}

/** POST karty (`op` w treści, event w `eventId`). */
export async function eventCardPost<T>(eventId: string, op: string, body: Record<string, unknown> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op, eventId }) });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.');
  }
  return reply<T>(response);
}

/** Dane zakładki karty (`op=tab`) — jak na Macu. */
export async function eventCardTab<T>(eventId: string, tab: string): Promise<T> {
  const result = await eventCardGet<{ hash: string; data?: T }>(eventId, 'tab', { tab });
  if (!result.data) throw new Error('Serwer CRM nie zwrócił danych zakładki.');
  return result.data;
}

/** Odczyt pomocniczy zakładki (`op=tabQuery`, np. katalog sprzętu, opcje faz). */
export const eventCardQuery = <T>(eventId: string, tab: string, query: string, params: Record<string, string | null | undefined> = {}) =>
  eventCardGet<T>(eventId, 'tabQuery', { tab, query, ...params });

/** Czynność zakładki (`op=tabAction`, np. dodanie sprzętu). */
export const eventCardAction = <T = { ok?: boolean; message?: string | null }>(eventId: string, tab: string, action: string, payload: Record<string, unknown> = {}) =>
  eventCardPost<T>(eventId, 'tabAction', { ...payload, tab, action });

/** Dozwolone RPC karty (`op=rpc`) — wynik w `data`. */
export async function eventCardRpc<T>(eventId: string, name: string, params: Record<string, unknown>): Promise<T> {
  const result = await eventCardPost<{ data: T }>(eventId, 'rpc', { name, params });
  return result.data;
}
