import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MavinciWatch, type MavinciWatchStatus } from '../../modules/mavinci-watch';
import { shortcutKeys, voicePost, type ShortcutKey } from './voiceApi';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';

/*
 * Mavinci na Apple Watch (u362, docs/voice-capture.md): aplikacja na zegarek zapisuje spotkania, zadania i zapytania głosem
 * (`/bridge/public/voice`) osobistym kluczem „Apple Watch”. Zalogowana aplikacja na iPhonie tworzy ten klucz i przekazuje go
 * zegarkowi (moduł `modules/mavinci-watch`, WatchConnectivity) — sama, przy otwarciu aplikacji, gdy Mavinci jest na zegarku,
 * a zegarek nie ma klucza tego konta albo prosi o nowy; ręcznie — Ustawienia → „Siri i Apple Watch” → „Połącz zegarek”.
 * Nowy klucz wyłącza poprzednie klucze zegarka. Wylogowanie wyłącza klucz i odłącza zegarek; „Odłącz zegarek” w Ustawieniach
 * dodatkowo wyłącza łączenie samo (do „Połącz zegarek”).
 * Razem z kluczem zegarek dostaje osobną sesję tego konta (u365, `/bridge/native/v1/device-session` — jak rozszerzenie Plików)
 * do odczytu eventów i spotkań (`/bridge/native/v1/widgets`); odświeża ją sam, a przy odłączeniu wylogowuje.
 * Wymaga wersji aplikacji z aplikacją na zegarek (EAS Build); w starszej wersji, na iPadzie i na Androidzie nic nie robi.
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
/** Nazwa klucza zegarka na liście kluczy (CRM, Mac, telefon). */
export const WATCH_KEY_LABEL = 'Apple Watch';
const MAX_KEYS = 5;
/** Po nieudanej próbie (np. brak sieci) kolejna automatyczna najwcześniej po 5 minutach. */
const RETRY_AFTER = 5 * 60_000;
const REVOKE_TIMEOUT = 5_000;
const SESSION_TIMEOUT = 20_000;
/** Zegarek odłączony ręcznie przez to konto — bez łączenia samego. */
const offKey = (employeeId: string) => `mavinci_watch_off_${employeeId}`;

const native = Platform.OS === 'ios' ? MavinciWatch : null;

/** Moduł obecny (iPhone, wersja aplikacji z aplikacją na zegarek). */
export const watchSupported = Boolean(native);

export type WatchState = 'unsupported' | 'unpaired' | 'not_installed' | 'unlinked' | 'linked';
type WatchEmployee = { id: string; name?: string | null; nickname?: string | null };

export async function watchStatus(): Promise<MavinciWatchStatus | null> {
  if (!native) return null;
  try {
    return await native.status();
  } catch {
    return null;
  }
}

export function watchState(status: MavinciWatchStatus | null, employeeId: string | null | undefined): WatchState {
  if (!status?.supported) return 'unsupported';
  if (!status.paired) return 'unpaired';
  if (!status.installed) return 'not_installed';
  // Bez sesji (połączenie sprzed eventów i spotkań na zegarku) — połączenie od nowa.
  return status.linked && !!employeeId && status.employeeId === employeeId && !status.needsKey && status.hasSession !== false
    ? 'linked'
    : 'unlinked';
}

const revoke = (id: string) => voicePost('keyRevoke', { id });

/** Osobna sesja zegarka (to samo konto, własny token odświeżania). */
async function createWatchSession(): Promise<Record<string, unknown>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SESSION_TIMEOUT);
  try {
    const response = await fetch(`${CRM_URL}/bridge/native/v1/device-session`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'x-mavinci-client': 'phone', Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => ({}))) as { session?: Record<string, unknown>; error?: string };
    if (!response.ok || !body.session) throw new Error(body.error || `Serwer odpowiedział błędem (${response.status}).`);
    return body.session;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Serwer nie odpowiada. Spróbuj ponownie później.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Wylogowanie sesji, która nie trafiła na zegarek (błąd w trakcie łączenia). */
async function logoutWatchSession(deviceSession: Record<string, unknown>) {
  const token = typeof deviceSession.access_token === 'string' ? deviceSession.access_token : '';
  if (!token || !supabaseUrl) return;
  try {
    await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
    });
  } catch {
    // Bez sieci sesja zostaje nieużyta (token odświeżania nigdzie nie trafił).
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

/** Nowy klucz „Apple Watch” dla zegarka; poprzednie klucze zegarka wyłączone. Błąd — czytelny komunikat. */
export async function linkWatch(employee: WatchEmployee): Promise<void> {
  await AsyncStorage.removeItem(offKey(employee.id)).catch(() => undefined);
  if (!native) throw new Error('Ta wersja aplikacji nie łączy się z Apple Watch — zaktualizuj Mavinci.');
  const status = await native.status();
  if (!status.supported) throw new Error('Apple Watch łączy się tylko z iPhone’em.');
  if (!status.paired) throw new Error('Brak sparowanego Apple Watch.');
  if (!status.installed) throw new Error('Zainstaluj Mavinci na zegarku: aplikacja Watch na iPhonie → Mavinci → Instaluj.');
  const deviceSession = await createWatchSession();
  let createdId = '';
  let others: ShortcutKey[] = [];
  try {
    const { keys } = await shortcutKeys();
    const watchKeys = keys.filter((key) => key.label === WATCH_KEY_LABEL);
    // Limit kluczy — najpierw najstarszy klucz zegarka (nowy i tak go zastąpi).
    if (keys.length >= MAX_KEYS && watchKeys.length) await revoke(watchKeys[watchKeys.length - 1].id);
    const reply = await voicePost<{ key: string; id?: string; keys: ShortcutKey[] }>('keyCreate', { label: WATCH_KEY_LABEL });
    const created = reply.id
      ? reply.keys.find((key) => key.id === reply.id)
      : reply.keys.find((key) => key.label === WATCH_KEY_LABEL && key.hint === reply.key.slice(-4));
    if (!created) throw new Error('Nie udało się utworzyć klucza zegarka.');
    createdId = created.id;
    others = reply.keys.filter((key) => key.label === WATCH_KEY_LABEL && key.id !== created.id);
    await native.link({
      key: reply.key,
      keyId: created.id,
      employeeId: employee.id,
      origin: CRM_URL,
      name: employee.nickname || employee.name || '',
      session: JSON.stringify(deviceSession),
      connection: JSON.stringify({ url: supabaseUrl, publicKey: supabaseAnonKey, native: false, crm: CRM_URL }),
    });
  } catch (error) {
    if (createdId) await revoke(createdId).catch(() => undefined);
    await logoutWatchSession(deviceSession);
    throw error;
  }
  await Promise.allSettled(others.map((key) => revoke(key.id)));
}

let inflight: Promise<void> | null = null;
let failedAt = 0;

/**
 * Zegarek z Mavinci dostaje klucz tego konta — bez błędów (nieudana próba wraca po 5 minutach). Wywoływane przy powrocie
 * aplikacji na pierwszy plan (AuthContext).
 */
export function ensureWatchLink(employee: WatchEmployee | null | undefined): Promise<void> {
  if (!native || !employee?.id) return Promise.resolve();
  if (inflight) return inflight;
  if (failedAt && Date.now() - failedAt < RETRY_AFTER) return Promise.resolve();
  const run = (async () => {
    const status = await native.status();
    if (!status.supported || !status.paired || !status.installed) return;
    if (watchState(status, employee.id) === 'linked') return;
    if (await AsyncStorage.getItem(offKey(employee.id)).catch(() => null)) return;
    await linkWatch(employee);
    failedAt = 0;
  })()
    .catch((error) => {
      failedAt = Date.now();
      console.warn('[Apple Watch] Nie udało się połączyć zegarka:', error instanceof Error ? error.message : error);
    })
    .finally(() => {
      inflight = null;
    });
  inflight = run;
  return run;
}

/**
 * Odłączenie zegarka: klucz wyłączony na serwerze (gdy jest sesja), zegarek go usuwa. `manualFor` — „Odłącz zegarek”
 * w Ustawieniach: bez łączenia samego dla tego konta (wylogowanie — bez, po zalogowaniu zegarek połączy się sam).
 */
export async function unlinkWatch(manualFor?: string): Promise<void> {
  if (!native) return;
  if (manualFor) await AsyncStorage.setItem(offKey(manualFor), '1').catch(() => undefined);
  try {
    const status = await native.status();
    if (!status.linked) return;
    if (status.keyId) await withTimeout(revoke(status.keyId), REVOKE_TIMEOUT).catch(() => undefined);
    await native.unlink();
  } catch {
    // Odłączenie nie blokuje wylogowania.
  }
}
