'use client';

import { supabase } from '@/lib/supabase/browser';
import type { WhiteboardDetail, WhiteboardSummary, WhiteboardVisibility } from '@/lib/whiteboards/whiteboardShared';

/** Klient API tablic (u562) — CRM i strona `/tablica/<id>` w aplikacjach (ta sama sesja Supabase w przeglądarce). */
const ENDPOINT = '/bridge/native/v1/whiteboards';

async function headers(json: boolean) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  return { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(json ? { 'Content-Type': 'application/json' } : {}) };
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja na tablicy nie powiodła się.');
  return payload as T;
}

export async function whiteboardGet<T>(op: string, params: Record<string, string> = {}): Promise<T> {
  const query = new URLSearchParams({ op, ...params });
  return parse<T>(await fetch(`${ENDPOINT}?${query}`, { headers: await headers(false), cache: 'no-store' }));
}

export async function whiteboardPost<T>(op: string, body: Record<string, unknown>, keepalive = false): Promise<T> {
  return parse<T>(await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }), keepalive }));
}

export type WhiteboardLinks = {
  meetings: Array<{ id: string; title: string; start: string | null }>;
  events: Array<{ id: string; name: string; date: string | null }>;
};

export const listWhiteboards = (params: Record<string, string> = {}) => whiteboardGet<{ boards: WhiteboardSummary[]; canCreate?: boolean }>('list', params);
export const loadWhiteboard = (id: string) => whiteboardGet<{ board: WhiteboardDetail; me: { id: string; name: string } }>('board', { id });
export const createWhiteboard = (body: { title?: string; visibility?: WhiteboardVisibility; meetingId?: string | null; eventId?: string | null; reuse?: boolean }) =>
  whiteboardPost<{ id: string; reused: boolean }>('create', body);

/** Tablica spotkania/eventu: otwiera istniejącą albo tworzy nową (przycisk „Tablica” przy spotkaniu i evencie). */
export async function openLinkedWhiteboard(link: { meetingId?: string; eventId?: string }) {
  const { id } = await createWhiteboard({ ...link, reuse: true });
  return `/crm/whiteboards/${id}`;
}

export const formatWhen = (value: string | null) => (value
  ? new Date(value).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '');
