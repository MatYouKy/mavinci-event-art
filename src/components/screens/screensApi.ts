'use client';

import { supabase } from '@/lib/supabase/browser';
import { SCREEN_TOPIC, type ScreenMode, type ScreenSummary } from '@/lib/screens/screenShared';

/** Klient API ekranów TV (u564) dla CRM. */
const ENDPOINT = '/bridge/native/v1/screens';

async function headers(json: boolean) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  return { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(json ? { 'Content-Type': 'application/json' } : {}) };
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja na ekranie nie powiodła się.');
  return payload as T;
}

export async function listScreens() {
  return parse<{ screens: ScreenSummary[]; canManage: boolean }>(await fetch(`${ENDPOINT}?op=list`, { headers: await headers(false), cache: 'no-store' }));
}

export async function screensForBoard(boardId: string) {
  return parse<{ screens: Array<{ id: string; name: string; liveKey: string }> }>(
    await fetch(`${ENDPOINT}?op=forBoard&id=${encodeURIComponent(boardId)}`, { headers: await headers(false), cache: 'no-store' }));
}

export async function screensPost<T = { ok: true }>(op: string, body: Record<string, unknown>): Promise<T> {
  return parse<T>(await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) }));
}

/** Krótki sygnał na kanale ekranu (bez stałego połączenia — wysyłka przez REST Realtime). */
export async function pingScreen(liveKey: string, event: 'control' | 'weekly') {
  const topic = supabase.channel(SCREEN_TOPIC(liveKey), { config: { private: true } });
  try {
    await topic.send({ type: 'broadcast', event, payload: { at: Date.now() } });
  } finally {
    void supabase.removeChannel(topic);
  }
}

/** Przełączenie ekranu i natychmiastowy sygnał dla telewizora. */
export async function showOnScreen(id: string, mode: ScreenMode, extra: { boardId?: string; week?: string } = {}) {
  const { liveKey } = await screensPost<{ ok: true; liveKey: string }>('show', { id, mode, ...extra });
  await pingScreen(liveKey, 'control').catch(() => undefined);
  return liveKey;
}

/** Ekrany pokazujące weekly — odświeżenie po zmianie (odhaczony krok, notatki, cel). */
export async function pingWeeklyScreens() {
  try {
    const { screens } = await listScreens();
    await Promise.all(screens.filter((screen) => screen.mode === 'weekly').map((screen) => pingScreen(screen.liveKey, 'weekly')));
  } catch { /* ekran i tak odświeży się sam co minutę */ }
}
