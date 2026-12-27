import { supabase } from './supabase';

/*
 * Tablice (u562) w aplikacji: lista i nowa tablica przez API CRM (`/bridge/native/v1/whiteboards`), sama tablica — strona CRM
 * `/tablica/<id>` w WebView (to samo rysowanie na żywo co w CRM i na Macu). WebView dostaje osobną sesję tego samego konta
 * (`op=session`) — gdyby używał sesji aplikacji, odświeżanie tokenów w WebView wylogowywałoby aplikację.
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/whiteboards`;

export type WhiteboardVisibility = 'team' | 'private';
export type WhiteboardSummary = {
  id: string;
  title: string;
  visibility: WhiteboardVisibility;
  meeting: { id: string; title: string; start: string | null } | null;
  event: { id: string; name: string; date: string | null } | null;
  elements: number;
  updatedAt: string;
  updatedBy: string | null;
  createdBy: string | null;
  mine: boolean;
};

async function headers(json: boolean): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  return {
    Authorization: `Bearer ${session.access_token}`,
    'x-mavinci-client': 'phone',
    Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja na tablicy nie powiodła się.');
  return payload as T;
}

const post = async <T>(op: string, body: Record<string, unknown> = {}) =>
  parse<T>(await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) }));

export async function listWhiteboards(params: { q?: string; meetingId?: string; eventId?: string } = {}) {
  const query = new URLSearchParams({ op: 'list' });
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return parse<{ boards: WhiteboardSummary[] }>(await fetch(`${ENDPOINT}?${query}`, { headers: await headers(false) }));
}

export const createWhiteboard = (body: { title?: string; visibility?: WhiteboardVisibility; meetingId?: string; eventId?: string; reuse?: boolean }) =>
  post<{ id: string; reused: boolean }>('create', body);

export const archiveWhiteboard = (id: string) => post<{ ok: true }>('archive', { id });

/** Base64url bez zależności (tokeny to ASCII). */
function base64url(text: string) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i), b = text.charCodeAt(i + 1), c = text.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + (Number.isNaN(b) ? '' : chars[(n >> 6) & 63]) + (Number.isNaN(c) ? '' : chars[n & 63]);
  }
  return out;
}

/** Adres strony tablicy dla WebView: osobna sesja w części `#` (strona od razu ją usuwa z adresu). */
export async function whiteboardEmbedUrl(id: string): Promise<string> {
  const { session } = await post<{ session: { access_token?: string; refresh_token?: string } }>('session');
  if (!session?.access_token || !session?.refresh_token) throw new Error('Nie udało się przygotować dostępu do tablicy.');
  const token = base64url(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token }));
  return `${CRM_URL}/tablica/${encodeURIComponent(id)}?client=tablet#s=${token}`;
}

export const whiteboardWhen = (value: string | null) => (value
  ? new Date(value).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '');
