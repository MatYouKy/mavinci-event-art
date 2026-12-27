'use client';

import { supabase } from '@/lib/supabase/browser';
import type { WeeklyPayload } from '@/lib/weekly/weeklyShared';

/** Klient API weekly (u563). */
const ENDPOINT = '/bridge/native/v1/weekly';

async function headers(json: boolean) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  return { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(json ? { 'Content-Type': 'application/json' } : {}) };
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja nie powiodła się.');
  return payload as T;
}

export async function loadWeekly(week?: string): Promise<WeeklyPayload> {
  const query = new URLSearchParams({ op: 'overview', ...(week ? { week } : {}) });
  return parse<WeeklyPayload>(await fetch(`${ENDPOINT}?${query}`, { headers: await headers(false), cache: 'no-store' }));
}

export async function weeklyPost<T = { ok: true }>(op: string, body: Record<string, unknown>): Promise<T> {
  return parse<T>(await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) }));
}

export const formatDay = (value: string | null, withTime = false) => {
  if (!value) return '';
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return date.toLocaleString('pl-PL', withTime
    ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
};
