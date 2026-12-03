import { supabase } from '@/lib/supabase/browser';

/* Klient API poradników w CRM — to samo API co Mac (`/bridge/native/v1/articles`, token sesji, `x-mavinci-client: web`). */

const ENDPOINT = '/bridge/native/v1/articles';

async function headers(json: boolean) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw Object.assign(new Error('Sesja wygasła. Zaloguj się ponownie.'), { status: 401 });
  return { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(json ? { 'Content-Type': 'application/json' } : {}) };
}

async function parse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body?.error || 'Operacja nie powiodła się.'), { status: response.status });
  return body as T;
}

export const articlesGet = async <T,>(op: string) =>
  parse<T>(await fetch(`${ENDPOINT}?op=${encodeURIComponent(op)}`, { headers: await headers(false), cache: 'no-store' }));

export const articlesPost = async <T,>(op: string, body: Record<string, unknown>) =>
  parse<T>(await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify({ ...body, op }) }));

export const uploadArticleCover = async (id: string, file: File) =>
  parse<{ coverUrl: string }>(await fetch(`${ENDPOINT}?op=cover&id=${encodeURIComponent(id)}`, {
    method: 'POST', headers: { ...(await headers(false)), 'Content-Type': file.type || 'application/octet-stream' }, body: file,
  }));
