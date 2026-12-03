import { supabase } from './supabase';

/*
 * Strona → „Zgłoszenia w Google” w aplikacji (u349): lista stron do zgłoszenia na dziś, plan kolejnych dni, strony do poprawy
 * i harmonogram — to samo API co CRM i Mac (`/bridge/native/v1/website`, `op=seo` → pole `schedule`; token sesji pracownika,
 * `x-mavinci-client: phone`). Uprawnienia (edycja strony) sprawdza serwer i baza. Strony marek (u350): mavinci.pl i domeny
 * marek z „Moje firmy” — `site` w zapytaniu i w treści operacji (pusty — mavinci.pl).
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/website`;

export type SeoPlanItem = {
  url: string; path: string; label: string; reason: string; score: number; status: string;
  /** Zgłoszona dziś. */
  done: boolean;
  /** Już w indeksie Google. */
  indexed: boolean;
  requestedAt: string | null;
  /** Błędy i problemy: od kiedy. */
  since?: string | null;
};
/** Wpis dziennika harmonogramu (zgłoszenie, w indeksie, błąd strony, błąd sprawdzania, nieudana lista, faza). */
export type SeoIndexEvent = { id: string; at: string; kind: string; url: string | null; path: string | null; message: string; byName: string | null };
export type SeoScheduleStatus = 'none' | 'preparing' | 'ready' | 'failed';
export type SeoSchedule = {
  enabled: boolean; dailyLimit: number; sendHour: number; recipients: Array<{ id: string; name: string }>; notifyMe: boolean;
  canEdit: boolean; googleConnected: boolean;
  today: {
    day: string; status: SeoScheduleStatus; error: string | null; items: SeoPlanItem[]; source: string | null;
    createdByName: string | null; finishedAt: string | null; checked: number; skipped: number;
  };
  upcoming: Array<{ day: string; items: SeoPlanItem[] }>; remaining: number; daysNeeded: number; needsFix: SeoPlanItem[];
  /** active — są strony do zgłoszenia, submitted — wszystko zgłoszone (czekamy na Google), done — indeksowanie zakończone. */
  phase?: 'active' | 'submitted' | 'done';
  phaseAt?: string | null;
  summary?: { total: number; indexed: number; waiting: number; queue: number; errors: number };
  events?: SeoIndexEvent[];
};
export type SeoSiteOption = { key: string; name: string; origin: string; own: boolean };
/** Część odpowiedzi `op=seo` potrzebna w aplikacji (pełna lista adresów i lista kontrolna — w CRM i na Macu). */
export type SeoIndexState = {
  /** Domena wybranej strony marki i wszystkie strony marek. */
  site: string;
  sites: SeoSiteOption[];
  access: { canEdit: boolean };
  google: { connected: boolean; problem: string | null };
  inspectBase: string;
  dailyLimit: number;
  requestedToday: number;
  schedule: SeoSchedule | null;
  scheduleProblem: string | null;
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
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(body?.error || `Operacja nie powiodła się (HTTP ${response.status}).`);
  return body as T;
}

export async function seoGet<T>(op: 'seo' | 'seoPlanStatus', site = ''): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}?op=${op}${site ? `&site=${encodeURIComponent(site)}` : ''}`, { headers: await headers(false) });
  } catch {
    throw new Error('Brak połączenia. Spróbuj ponownie za chwilę.');
  }
  return parse<T>(response);
}

export async function seoPost<T>(body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers: await headers(true), body: JSON.stringify(body) });
  } catch {
    throw new Error('Brak połączenia. Spróbuj ponownie za chwilę.');
  }
  return parse<T>(response);
}

export const seoErrorMessage = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);

/** „strona” / „strony” / „stron”. */
export function seoPagesWord(count: number) {
  if (count === 1) return 'strona';
  const units = count % 10;
  const tens = count % 100;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? 'strony' : 'stron';
}

/** „Dziś — czwartek, 3 grudnia”, „Jutro — …”, „Sobota, 6 grudnia”. */
export function seoDayLabel(day: string, today: string) {
  const at = (value: string) => Date.parse(`${value}T12:00:00Z`);
  const name = new Date(at(day)).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const diff = Math.round((at(day) - at(today)) / 86_400_000);
  if (diff === 0) return `Dziś — ${name}`;
  if (diff === 1) return `Jutro — ${name}`;
  if (diff === 2) return `Pojutrze — ${name}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}
