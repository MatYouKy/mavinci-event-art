import { supabase } from './supabase';

/*
 * Szybki wpis głosem (u354, docs/voice-capture.md) — to samo API co skrót Siri i Ustawienia w CRM / na Macu
 * (`/bridge/native/v1/voice`, token sesji pracownika). `capture` — tekst podyktowany mikrofonem klawiatury,
 * `choose` — wybór terminu po pytaniu, `keys` / `keyCreate` / `keyRevoke` — osobiste klucze skrótu.
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/voice`;

export type VoiceKind = 'meeting' | 'task' | 'inquiry';
export type VoiceReply = {
  status: 'created' | 'needs_choice' | 'failed';
  kind: VoiceKind | null;
  requestId: string | null;
  speech: string;
  question: string;
  options: string[];
  record: { kind: VoiceKind; id: string; title: string; url: string } | null;
};
export type ShortcutKey = { id: string; label: string; hint: string; createdAt: string; lastUsedAt: string | null };
export type ShortcutSetup = { url: string; steps: string[]; examples: string[] };

async function headers(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  return { Authorization: `Bearer ${session.access_token}`, 'x-mavinci-client': 'phone', Accept: 'application/json' };
}

async function parse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(body?.error || `Operacja nie powiodła się (HTTP ${response.status}).`);
  return body as T;
}

export async function voicePost<T>(op: string, body: Record<string, unknown>): Promise<T> {
  return parse<T>(await fetch(ENDPOINT, {
    method: 'POST',
    headers: { ...(await headers()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, op }),
  }));
}

export async function shortcutKeys(): Promise<{ keys: ShortcutKey[]; setup: ShortcutSetup }> {
  return parse(await fetch(`${ENDPOINT}?op=keys`, { headers: await headers() }));
}

export const VOICE_KIND_LABEL: Record<VoiceKind, string> = { meeting: 'Spotkanie', task: 'Zadanie', inquiry: 'Zapytanie' };
