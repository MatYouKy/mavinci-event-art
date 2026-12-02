import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  TEST_MODE_CRM_URL,
  currentTestMode,
  isTestModeToken,
  saveTestMode,
  setTestModeSwitching,
  testModeSwitching,
  type TestModeState,
} from './testMode';

/*
 * Tryb testowy „widok jako” w telefonie (`docs/test-mode.md`, stan: `testMode.ts`): lista pracowników i dziennik wejść
 * (`test_mode_targets`, `test_mode_history` — tylko administrator), wejście w widok pracownika (`/bridge/test-mode/start`
 * kluczem administratora → sesja zastępcza w kliencie Supabase) i wyjście (sesja administratora wraca, sesja testowa
 * kończy się na serwerze). Sprzedawców zewnętrznych (portal) sprawdza się w CRM w przeglądarce.
 */

type AvatarPosition = { posX: number; posY: number; scale: number };
export type TestModeTarget = {
  id: string;
  name: string | null;
  nickname: string | null;
  avatar_url: string | null;
  occupation: string | null;
  department: string | null;
  role?: string | null;
  access_level: string | null;
  permissions: number | null;
  /** Od migracji `20261202120000_test_mode_target_details.sql` (karta pracownika). */
  email?: string | null;
  phone?: string | null;
  avatar_metadata?: {
    desktop?: { src?: string; position?: AvatarPosition; objectFit?: string };
    mobile?: { src?: string; position?: AvatarPosition; objectFit?: string };
  } | null;
  permission_keys?: string[] | null;
  supervisor?: string | null;
  last_active_at?: string | null;
};

/** Nazwy uprawnień jak w CRM (`GET /bridge/native/v1/permission-labels` — `src/lib/permissionCatalog.ts`). */
export type TestModePermissionScope = { key: string; label: string; description: string };
export type TestModePermissionCatalog = { groups: Array<{ key: string; label: string; scopes: TestModePermissionScope[] }> };

export type TestModeHistoryRow = {
  id: string;
  admin: string | null;
  kind: 'employee' | 'seller';
  target: string;
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
  active: boolean;
};

const END_REASONS: Record<string, string> = {
  exit: 'Wyjście z trybu',
  expired: 'Wygasła',
  replaced: 'Zastąpiona nowym wejściem',
  rollback_unconfirmed: 'Przerwana (baza nie potwierdziła wycofania zapisu)',
};

export const testModeEndText = (row: TestModeHistoryRow) => (row.active ? 'Trwa' : END_REASONS[row.end_reason || ''] || 'Zakończona');

/** Działy jak w CRM (`teamAvailability.DEPARTMENTS`): pusty albo nieznany — Biuro. */
export const TEST_MODE_DEPARTMENTS: Array<{ value: string; label: string }> = [
  { value: 'management', label: 'Zarząd' },
  { value: 'sales', label: 'Sprzedaż' },
  { value: 'office', label: 'Biuro' },
  { value: 'warehouse', label: 'Magazyn' },
];
export const testModeDepartment = (value: string | null) =>
  value === 'management' || value === 'sales' || value === 'warehouse' ? value : 'office';

const databaseError = (error: { code?: string; message?: string }) => {
  if (error.code === 'PGRST202') return 'Tryb testowy wymaga migracji 20261202100000_crm_test_mode.sql.';
  if (error.code === '42501') return 'Tryb testowy jest dostępny tylko dla administratora.';
  return error.message || 'Nie udało się wczytać listy.';
};

/** Pracownicy do obejrzenia (aktywni, z kontem, bez administratorów i bez siebie) i liczba sprzedawców z portalem. */
export async function loadTestModeTargets(): Promise<{ employees: TestModeTarget[]; sellers: number }> {
  const { data, error } = await supabase.rpc('test_mode_targets');
  if (error) throw new Error(databaseError(error));
  const value = (data || {}) as { employees?: TestModeTarget[]; sellers?: unknown[] };
  return { employees: Array.isArray(value.employees) ? value.employees : [], sellers: Array.isArray(value.sellers) ? value.sellers.length : 0 };
}

/** Dziennik wejść (ostatnie sesje testowe administratorów). */
export async function loadTestModeHistory(): Promise<TestModeHistoryRow[]> {
  const { data, error } = await supabase.rpc('test_mode_history', { p_limit: 20 });
  if (error) return [];
  return Array.isArray(data) ? (data as TestModeHistoryRow[]) : [];
}

/** Słownik nazw uprawnień (bez danych pracowników); `null` — niedostępny (karta pokaże klucze). */
export async function loadPermissionLabels(): Promise<TestModePermissionCatalog | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const response = await fetch(`${TEST_MODE_CRM_URL}/bridge/native/v1/permission-labels`, { headers: headers(session.access_token) });
    const body = (await response.json().catch(() => null)) as TestModePermissionCatalog | null;
    return response.ok && body && Array.isArray(body.groups) ? body : null;
  } catch {
    return null;
  }
}

/** Uprawnienia pracownika w grupach jak w edytorze uprawnień CRM; nieznane (albo bez słownika) — „Inne”. */
export function testModePermissionGroups(keys: string[], catalog: TestModePermissionCatalog | null) {
  const owned = new Set(keys);
  const known = new Set<string>();
  const groups: Array<{ key: string; label: string; scopes: TestModePermissionScope[] }> = [];
  for (const group of catalog?.groups || []) {
    const scopes = group.scopes.filter((scope) => owned.has(scope.key) && !known.has(scope.key));
    scopes.forEach((scope) => known.add(scope.key));
    if (scopes.length) groups.push({ key: group.key, label: group.label, scopes });
  }
  const other = keys.filter((key) => !known.has(key));
  if (other.length) {
    groups.push({
      key: 'other',
      label: 'Inne',
      scopes: other.map((key) => ({
        key,
        label: key === 'admin' ? 'Pełny dostęp administratora' : catalog ? 'Dodatkowe uprawnienie' : key,
        description: key,
      })),
    });
  }
  return groups;
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'x-mavinci-client': 'phone',
});

/**
 * Zakończenie sesji testowej na serwerze (sesja oglądanej osoby unieważniona). Czekamy najwyżej 8 sekund — bez sieci serwer
 * i tak kończy ją po 8 godzinach albo przy następnym wejściu.
 */
async function closeOnServer(token: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    await fetch(`${TEST_MODE_CRM_URL}/bridge/test-mode/exit`, {
      method: 'POST',
      headers: headers(token),
      body: '{}',
      signal: controller.signal,
    });
  } catch {
    // Bez sieci albo przekroczony czas — patrz wyżej.
  } finally {
    clearTimeout(timer);
  }
}

/** Wejście w widok pracownika; zwraca opis oglądanej osoby. */
export async function enterTestMode(employeeId: string): Promise<string> {
  if (currentTestMode() || testModeSwitching()) throw new Error('Tryb testowy jest już włączony — najpierw wyjdź z trybu.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  let response: Response;
  try {
    response = await fetch(`${TEST_MODE_CRM_URL}/bridge/test-mode/start`, {
      method: 'POST',
      headers: headers(session.access_token),
      body: JSON.stringify({ kind: 'employee', id: employeeId }),
    });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.');
  }
  const body = (await response.json().catch(() => null)) as {
    id?: string; label?: string; proxy?: string; expires_at?: number; error?: string;
    session?: { access_token?: string; refresh_token?: string };
  } | null;
  const placeholder = body?.session;
  if (!response.ok || !body?.id || !body.proxy?.startsWith('/') || !placeholder?.access_token || !placeholder.refresh_token) {
    throw new Error(body?.error || `Nie udało się włączyć trybu testowego (HTTP ${response.status}).`);
  }
  // Sesja administratora do przywrócenia — najświeższa (biblioteka mogła ją odświeżyć w trakcie wejścia; stary klucz odświeżania
  // byłby już zużyty i po wyjściu trzeba by logować się ponownie).
  const { data: { session: latest } } = await supabase.auth.getSession();
  const admin = latest && latest.user.id === session.user.id && !isTestModeToken(latest.access_token) ? latest : session;
  const next: TestModeState = {
    id: body.id,
    label: body.label || '',
    expiresAt: (body.expires_at || 0) * 1000,
    proxy: `${TEST_MODE_CRM_URL}${body.proxy}`,
    token: placeholder.access_token,
    admin: { access_token: admin.access_token, refresh_token: admin.refresh_token },
  };
  setTestModeSwitching(true);
  try {
    await saveTestMode(next);
    // Sesja zastępcza w kliencie Supabase — sprawdzenie (profil osoby) idzie już przez serwer CRM.
    const { error } = await supabase.auth.setSession({ access_token: placeholder.access_token, refresh_token: placeholder.refresh_token });
    if (error) {
      await saveTestMode(null);
      await supabase.auth.setSession(next.admin).catch(() => undefined);
      void closeOnServer(next.token);
      throw new Error('Nie udało się otworzyć widoku tej osoby. Spróbuj ponownie.');
    }
  } catch (error) {
    if (currentTestMode()) {
      await saveTestMode(null).catch(() => undefined);
      await supabase.auth.setSession(next.admin).catch(() => undefined);
      void closeOnServer(next.token);
    }
    throw error instanceof Error ? error : new Error('Nie udało się włączyć trybu testowego.');
  } finally {
    setTestModeSwitching(false);
  }
  return next.label;
}

/**
 * Czynność administratora, która w trybie testowym wykonuje się naprawdę i jako on sam (`/bridge/test-mode/admin-action`,
 * klucz zastępczy; `docs/test-mode.md` — wyjątek): przyjęcie eventu do magazynu ze wskazaniem opiekuna przygotowania.
 * Zapis idzie na administratora, nie na oglądaną osobę. Zwraca pole `result` odpowiedzi.
 */
export async function testModeAdminAction<T>(body: Record<string, unknown>): Promise<T> {
  const current = currentTestMode();
  if (!current) throw new Error('Tryb testowy nie jest włączony.');
  const { data: { session } } = await supabase.auth.getSession();
  let response: Response;
  try {
    response = await fetch(`${TEST_MODE_CRM_URL}/bridge/test-mode/admin-action`, {
      method: 'POST',
      headers: headers(session?.access_token || current.token),
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.');
  }
  const data = (await response.json().catch(() => null)) as { result?: T; error?: string } | null;
  if (!response.ok || !data || data.error) throw new Error(data?.error || `Serwer CRM nie wykonał czynności (HTTP ${response.status}).`);
  return data.result as T;
}

/** Wynik wyjścia: `restored` — wróciła sesja administratora; `signedOut` — nie dało się jej przywrócić (ekran logowania). */
export type TestModeExitResult = 'restored' | 'signedOut';

let exiting: Promise<TestModeExitResult> | null = null;

/**
 * Wyjście z trybu testowego, po kolei: sesja testowa kończy się na serwerze, zapytania znów idą do Supabase, wraca sesja
 * administratora zapisana przy wejściu (odświeżana, gdy wygasła). Gdy nie da się jej przywrócić (wygasła albo unieważniona),
 * klucz zastępczy nie zostaje w kliencie — wylogowanie i ekran logowania (zamiast konta bez profilu). Brak sieci przy
 * przywracaniu — tryb zostaje, błąd trafia do wywołującego („Spróbuj ponownie”).
 */
export function exitTestMode(): Promise<TestModeExitResult> {
  if (exiting) return exiting;
  const current = currentTestMode();
  if (!current) return Promise.resolve('restored');
  setTestModeSwitching(true);
  exiting = (async (): Promise<TestModeExitResult> => {
    let restored = false;
    let retry = false;
    try {
      await closeOnServer(current.token);
      await saveTestMode(null);
      const { data, error } = await supabase.auth.setSession(current.admin);
      restored = !error && Boolean(data.session) && !isTestModeToken(data.session?.access_token);
      retry = Boolean(error) && isAuthRetryableFetchError(error);
    } catch {
      restored = false;
    }
    try {
      if (retry) {
        // Bez połączenia — sesja administratora jest ważna, tylko nie dało się jej sprawdzić; tryb zostaje do ponownej próby.
        await saveTestMode(current);
        throw new Error('Brak połączenia — nie udało się wrócić do konta administratora. Spróbuj ponownie.');
      }
      if (!restored) {
        // Wylogowanie ma dotrzeć do aplikacji (ekran logowania) — już poza podmianą sesji.
        setTestModeSwitching(false);
        await saveTestMode(null).catch(() => undefined);
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        return 'signedOut';
      }
      return 'restored';
    } finally {
      setTestModeSwitching(false);
      exiting = null;
    }
  })();
  return exiting;
}

/** Komunikat po wyjściu z trybu (pasek, Ustawienia). */
export const testModeExitText = (result: TestModeExitResult) =>
  result === 'restored'
    ? 'Zakończono tryb testowy — wróciłeś do swojego widoku.'
    : 'Zakończono tryb testowy. Sesja administratora wygasła w tym czasie — zaloguj się ponownie.';
